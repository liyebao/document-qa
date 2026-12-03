"""单元测试：并发摄取时的锁与状态。"""

import uuid
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from sqlalchemy.exc import SQLAlchemyError

from app.models.collection import Collection
from app.models.document import Document
from app.services import ingestion, locks


def test_ingestion_acquires_collection_lock_before_loading_document(
    monkeypatch,
) -> None:
    collection_id = uuid.uuid4()
    document_id = uuid.uuid4()
    db = Mock()
    db.scalar.return_value = collection_id
    events: list[str] = []

    @contextmanager
    def recording_lock(session, locked_collection_id):
        assert session is db
        assert locked_collection_id == collection_id
        events.append("locked")
        yield
        events.append("unlocked")

    monkeypatch.setattr(locks, "collection_index_lock", recording_lock)
    monkeypatch.setattr(
        ingestion,
        "_ingest_document_locked",
        lambda _db, _document_id: events.append("processed"),
    )

    ingestion._ingest_document(db, document_id)

    assert events == ["locked", "processed", "unlocked"]


def test_ingestion_returns_without_locking_missing_document() -> None:
    db = Mock()
    db.scalar.return_value = None

    ingestion._ingest_document(db, uuid.uuid4())

    db.get.assert_not_called()


def test_replacement_retires_concurrent_sibling_from_same_previous_version(
    tmp_path, monkeypatch
) -> None:
    collection = Collection(
        id=uuid.uuid4(),
        user_id=uuid.uuid4(),
        name="资料集",
        embedding_provider="openai",
        embedding_model="text-embedding-3-small",
        embedding_dimension=2,
        index_version=1,
    )
    previous_id = uuid.uuid4()
    document = Document(
        id=uuid.uuid4(),
        collection_id=collection.id,
        filename="说明.md",
        format="md",
        checksum="a" * 64,
        version=2,
        storage_path="说明.md",
        supersedes_id=previous_id,
        is_current=True,
    )
    previous = Document(
        id=previous_id,
        collection_id=collection.id,
        filename="说明.md",
        checksum="b" * 64,
        version=1,
        is_current=True,
    )
    stored = tmp_path / "说明.md"
    stored.write_text("新版正文", encoding="utf-8")
    db = Mock()
    db.get.side_effect = [document, collection, previous]
    db.execute.return_value = Mock()
    config = SimpleNamespace(provider_key="openai", embedding_model="text-embedding-3-small")
    monkeypatch.setattr(ingestion.storage, "stored_path", lambda _path: stored)
    monkeypatch.setattr(ingestion, "_resolve_embedding_config", lambda *_args: config)
    monkeypatch.setattr(
        ingestion.embeddings,
        "embed_texts",
        lambda *_args, **_kwargs: [[0.1, 0.2]],
    )

    ingestion._ingest_document_locked(db, document.id)

    document_updates = [
        call.args[0]
        for call in db.execute.call_args_list
        if getattr(call.args[0], "is_update", False)
        and call.args[0].table.name == "documents"
    ]
    assert document_updates
    assert previous.is_current is False
    assert document.is_current is True


def test_session_lock_uses_dedicated_connection_across_db_commits() -> None:
    db = Mock()
    lock_connection = Mock()
    db.get_bind.return_value.engine.connect.return_value = lock_connection

    with locks.collection_index_lock(db, uuid.uuid4()):
        db.commit()

    statements = [call.args[0] for call in lock_connection.execute.call_args_list]
    assert any("pg_advisory_lock" in str(item) for item in statements)
    assert "pg_advisory_unlock" in str(statements[-1])
    assert lock_connection.commit.call_count == 2
    lock_connection.close.assert_called_once_with()
    db.execute.assert_not_called()


def test_session_lock_is_released_after_commits() -> None:
    db = Mock()
    lock_connection = Mock()
    db.get_bind.return_value.engine.connect.return_value = lock_connection

    with locks.collection_index_lock(db, uuid.uuid4()):
        db.commit()

    statements = [call.args[0] for call in lock_connection.execute.call_args_list]
    assert any("pg_advisory_lock" in str(item) for item in statements)
    assert "pg_advisory_unlock" in str(statements[-1])


def test_session_lock_rolls_back_and_releases_after_error() -> None:
    db = Mock()
    lock_connection = Mock()
    db.get_bind.return_value.engine.connect.return_value = lock_connection

    with pytest.raises(RuntimeError):
        with locks.collection_index_lock(db, uuid.uuid4()):
            raise RuntimeError("failed")

    db.rollback.assert_called_once()
    statements = [call.args[0] for call in lock_connection.execute.call_args_list]
    assert "pg_advisory_unlock" in str(statements[-1])
    lock_connection.close.assert_called_once_with()


def test_session_lock_discards_connection_when_unlock_fails() -> None:
    db = Mock()
    lock_connection = Mock()
    db.get_bind.return_value.engine.connect.return_value = lock_connection
    lock_connection.execute.side_effect = [
        Mock(),
        Mock(),
        SQLAlchemyError("connection lost"),
    ]

    with locks.collection_index_lock(db, uuid.uuid4()):
        pass

    lock_connection.rollback.assert_called_once_with()
    lock_connection.invalidate.assert_called_once_with()
    lock_connection.close.assert_called_once_with()
