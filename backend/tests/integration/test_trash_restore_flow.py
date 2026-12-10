"""集成测试：删除后检索排除、回收站恢复与恢复冲突。"""

import os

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


@pytest.fixture(autouse=True)
def _clean_user_data(client):
    from app.core.ratelimit import (
        ask_limiter,
        reindex_limiter,
        settings_limiter,
        upload_limiter,
    )
    from app.db.session import engine

    with engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE TABLE processing_jobs, citations, messages, conversations, "
                "chunks, chunk_terms, documents, collections, model_provider_configs "
                "RESTART IDENTITY CASCADE"
            )
        )
    for limiter in (ask_limiter, upload_limiter, reindex_limiter, settings_limiter):
        limiter.reset()
    yield


def _prepare(client: TestClient, monkeypatch) -> tuple[str, str, str]:
    """保存模型配置、建资料集、上传一个 Markdown 文件并返回 (资料集, 文件, 会话)。"""
    saved = client.post(
        "/api/settings/model-providers",
        json={
            "provider_key": "openai",
            "api_key": "sk-test-1234567890",
            "embedding_model": "text-embedding-3-small",
            "chat_model": "gpt-4o-mini",
        },
    )
    assert saved.status_code == 200, saved.text

    collection_id = client.post("/api/collections", json={"name": "回收站资料"}).json()[
        "id"
    ]

    monkeypatch.setattr(
        "app.services.embeddings.embed_texts",
        lambda _config, texts, **_kwargs: [[0.1, 0.2, 0.3, 0.4] for _ in texts],
    )

    upload = client.post(
        f"/api/collections/{collection_id}/documents",
        files={
            "file": (
                "note.md",
                "# 项目风险\n\n项目存在进度风险，需要提前准备资源。".encode(),
                "text/markdown",
            )
        },
    )
    assert upload.status_code == 202, upload.text
    document_id = upload.json()["id"]

    conversation_id = client.post(
        f"/api/collections/{collection_id}/conversations", json={}
    ).json()["id"]
    return collection_id, document_id, conversation_id


def _stub_answer(monkeypatch) -> None:
    def fake_chat_with_tools(*_args, **_kwargs):
        return {
            "content": "",
            "tool_calls": [
                {
                    "id": "call_1",
                    "type": "function",
                    "function": {
                        "name": "search_documents",
                        "arguments": '{"query":"项目风险"}',
                    },
                }
            ],
        }

    monkeypatch.setattr(
        "app.services.model_provider.chat_with_tools", fake_chat_with_tools
    )
    monkeypatch.setattr(
        "app.services.model_provider.chat_completion",
        lambda *args, **kwargs: "项目存在进度风险[1]。",
    )


def _ask(client: TestClient, conversation_id: str, question: str) -> dict:
    response = client.post(
        f"/api/conversations/{conversation_id}/messages", json={"content": question}
    )
    assert response.status_code == 200, response.text
    return response.json()["assistant_message"]


def test_deleted_document_leaves_retrieval_and_restore_brings_it_back(
    client: TestClient, monkeypatch
) -> None:
    _collection_id, document_id, conversation_id = _prepare(client, monkeypatch)
    _stub_answer(monkeypatch)

    answered = _ask(client, conversation_id, "项目风险是什么？")
    assert answered["status"] == "completed"
    assert answered["citations"]

    deleted = client.delete(f"/api/documents/{document_id}")
    assert deleted.status_code == 204

    # 删除后必须从检索中排除：没有候选片段时只能拒答。
    after_delete = _ask(client, conversation_id, "还有哪些风险？")
    assert after_delete["status"] == "insufficient"

    trash = client.get("/api/trash").json()["items"]
    assert any(item["id"] == document_id and item["kind"] == "document" for item in trash)

    restored = client.post(f"/api/trash/document/{document_id}/restore")
    assert restored.status_code == 204, restored.text

    # 恢复后重新可检索。
    after_restore = _ask(client, conversation_id, "项目风险是什么？")
    assert after_restore["status"] == "completed"
    assert after_restore["citations"]
    assert after_restore["citations"][0]["document_id"] == document_id


def test_restore_conflicts_with_duplicate_content(
    client: TestClient, monkeypatch
) -> None:
    collection_id, document_id, _conversation_id = _prepare(client, monkeypatch)

    assert client.delete(f"/api/documents/{document_id}").status_code == 204

    # 重新上传内容完全相同的文件，回收站里的旧条目就不能再恢复。
    duplicate = client.post(
        f"/api/collections/{collection_id}/documents",
        files={
            "file": (
                "copy.md",
                "# 项目风险\n\n项目存在进度风险，需要提前准备资源。".encode(),
                "text/markdown",
            )
        },
    )
    assert duplicate.status_code == 202, duplicate.text

    conflict = client.post(f"/api/trash/document/{document_id}/restore")
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["error"]["code"] == "DUPLICATE_FILE"


def test_purge_removes_item_from_trash(client: TestClient, monkeypatch) -> None:
    _collection_id, document_id, _conversation_id = _prepare(client, monkeypatch)

    assert client.delete(f"/api/documents/{document_id}").status_code == 204
    assert client.delete(f"/api/trash/document/{document_id}").status_code == 204

    items = client.get("/api/trash").json()["items"]
    assert all(item["id"] != document_id for item in items)
    # 彻底删除后既不能恢复，也不能重新下载原文。
    assert client.post(f"/api/trash/document/{document_id}/restore").status_code == 404
    assert client.get(f"/api/documents/{document_id}/file").status_code == 404
