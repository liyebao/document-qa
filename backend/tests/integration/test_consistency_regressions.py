"""集成测试：删除、恢复与索引一致性的回归。"""

import os
import threading
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        not os.environ.get("TEST_DATABASE_URL"),
        reason="需要设置 TEST_DATABASE_URL 指向带 pgvector 的测试数据库",
    ),
]


@pytest.fixture(scope="module")
def client():
    import app.models  # noqa: F401
    from app.db.base import Base
    from app.db.session import engine

    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        Base.metadata.drop_all(connection)
        Base.metadata.create_all(connection)

    from app.main import app

    with TestClient(app) as test_client:
        yield test_client

    with engine.begin() as connection:
        Base.metadata.drop_all(connection)


def _collection(client: TestClient, name: str) -> str:
    response = client.post("/api/collections", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_restore_checksum_conflict_returns_409_instead_of_500(client: TestClient) -> None:
    collection_id = _collection(client, f"恢复冲突-{uuid.uuid4().hex}")
    content = "# 相同内容\n\n这份文件只会入库一次。".encode()
    first = client.post(
        f"/api/collections/{collection_id}/documents",
        files={"file": ("same.md", content, "text/markdown")},
    )
    assert first.status_code == 202, first.text
    first_id = first.json()["id"]
    deleted = client.delete(f"/api/documents/{first_id}")
    assert deleted.status_code == 204, deleted.text

    duplicate = client.post(
        f"/api/collections/{collection_id}/documents",
        files={"file": ("same.md", content, "text/markdown")},
    )
    assert duplicate.status_code == 202, duplicate.text

    restored = client.post(f"/api/trash/document/{first_id}/restore")
    assert restored.status_code == 409, restored.text
    assert restored.json()["error"]["code"] == "DUPLICATE_FILE"


def test_deleted_collection_hides_conversation_and_search_result(
    client: TestClient,
) -> None:
    collection_id = _collection(client, f"已删除资料集-{uuid.uuid4().hex}")
    conversation = client.post(
        f"/api/collections/{collection_id}/conversations", json={}
    )
    assert conversation.status_code == 201, conversation.text
    conversation_id = conversation.json()["id"]
    deleted = client.delete(f"/api/collections/{collection_id}")
    assert deleted.status_code == 204, deleted.text

    detail = client.get(f"/api/conversations/{conversation_id}")
    assert detail.status_code == 404, detail.text
    search = client.get("/api/search", params={"q": "已删除资料集"})
    assert search.status_code == 200, search.text
    assert all(item["collection_id"] != collection_id for item in search.json()["items"])


def test_reindex_cannot_overlap_ingestion_embedding(
    client: TestClient, tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.config import get_settings
    from app.core.errors import AppError
    from app.db.session import SessionLocal
    from app.models.collection import Collection
    from app.models.document import DOCUMENT_STATUS_READY, Document
    from app.services import collections, ingestion
    from app.services.local_user import get_local_user

    monkeypatch.setattr(get_settings(), "upload_dir", tmp_path)
    with SessionLocal() as db:
        user = get_local_user(db)
        collection = Collection(user_id=user.id, name=f"并发索引-{uuid.uuid4().hex}")
        db.add(collection)
        db.flush()
        document = ingestion.create_document(
            db, collection, "locked.md", "# 锁\n\n索引重建必须等待入库完成。".encode()
        )
        collection_id = collection.id
        document_id = document.id

    started = threading.Event()
    release = threading.Event()
    errors: list[BaseException] = []

    def blocked_embedding(_config, _texts, **_kwargs):
        started.set()
        if not release.wait(10):
            raise RuntimeError("测试未在时限内释放入库任务")
        return [[0.1, 0.2, 0.3, 0.4]]

    def ingest() -> None:
        try:
            ingestion.run_ingestion(document_id)
        except BaseException as exc:
            errors.append(exc)

    config = SimpleNamespace(provider_key="openai", embedding_model="text-embedding-test")
    monkeypatch.setattr(ingestion, "_resolve_embedding_config", lambda *_args: config)
    monkeypatch.setattr(
        collections.model_provider, "preferred_embedding_config", lambda *_args: config
    )
    monkeypatch.setattr(ingestion.embeddings, "embed_texts", blocked_embedding)
    worker = threading.Thread(target=ingest)
    worker.start()
    try:
        assert started.wait(5), "入库任务未进入 Embedding 阶段"
        with SessionLocal() as db:
            locked_collection = db.get(Collection, collection_id)
            with pytest.raises(AppError) as exc:
                collections.reindex_collection(db, locked_collection, "openai")
            assert exc.value.code == "REINDEX_IN_PROGRESS"
    finally:
        release.set()
        worker.join(10)

    assert not worker.is_alive()
    assert not errors
    with SessionLocal() as db:
        stored = db.get(Document, document_id)
        stored_collection = db.get(Collection, collection_id)
        assert stored.status == DOCUMENT_STATUS_READY
        assert stored_collection.embedding_dimension == 4
        collections.reindex_collection(db, stored_collection, None)
        assert stored_collection.index_version == 2
