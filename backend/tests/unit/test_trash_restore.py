"""单元测试：回收站恢复与彻底删除。"""

import uuid
from datetime import UTC, datetime
from unittest.mock import Mock

import pytest
from sqlalchemy.dialects import postgresql

from app.core.errors import AppError
from app.models.collection import Collection
from app.models.document import Document
from app.models.user import User
from app.services import trash


def _deleted_document_row() -> tuple[Document, Collection]:
    collection = Collection(
        id=uuid.uuid4(), user_id=uuid.uuid4(), name="资料集", index_version=1
    )
    document = Document(
        id=uuid.uuid4(),
        collection_id=collection.id,
        filename="说明.md",
        format="md",
        checksum="a" * 64,
        version=1,
        storage_path="uploads/说明.md",
        is_current=False,
        is_enabled=False,
        deleted_at=datetime.now(UTC),
    )
    return document, collection


def test_restore_document_rejects_active_checksum_conflict(
    tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    document, collection = _deleted_document_row()
    stored = tmp_path / "说明.md"
    stored.write_text("正文", encoding="utf-8")
    monkeypatch.setattr(trash.storage, "stored_path", lambda _path: stored)
    db = Mock()
    db.execute.return_value.first.return_value = (document, collection)
    db.scalar.return_value = Document(id=uuid.uuid4(), checksum=document.checksum)
    user = User(id=collection.user_id)

    with pytest.raises(AppError) as exc:
        trash.restore(db, user, trash.KIND_DOCUMENT, document.id)

    assert exc.value.code == "DUPLICATE_FILE"
    assert exc.value.status_code == 409
    assert document.deleted_at is not None
    db.commit.assert_not_called()


def test_restore_historical_document_does_not_displace_current_version(
    tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    document, collection = _deleted_document_row()
    stored = tmp_path / "说明.md"
    stored.write_text("旧版正文", encoding="utf-8")
    monkeypatch.setattr(trash.storage, "stored_path", lambda _path: stored)
    current = Document(
        id=uuid.uuid4(),
        checksum="b" * 64,
        is_current=True,
        supersedes_id=document.id,
    )
    db = Mock()
    db.execute.return_value.first.return_value = (document, collection)
    db.scalar.side_effect = [None, current]
    user = User(id=collection.user_id)

    trash.restore(db, user, trash.KIND_DOCUMENT, document.id)

    assert document.deleted_at is None
    assert document.is_current is False
    assert current.is_current is True
    db.commit.assert_called_once()


def test_restore_only_document_makes_it_current_again(
    tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    document, collection = _deleted_document_row()
    stored = tmp_path / "说明.md"
    stored.write_text("正文", encoding="utf-8")
    monkeypatch.setattr(trash.storage, "stored_path", lambda _path: stored)
    db = Mock()
    db.execute.return_value.first.return_value = (document, collection)
    db.scalar.return_value = None
    user = User(id=collection.user_id)

    trash.restore(db, user, trash.KIND_DOCUMENT, document.id)

    assert document.deleted_at is None
    assert document.is_current is True
    assert document.is_enabled is True
    db.commit.assert_called_once()


def test_conversation_dependency_excludes_soft_deleted_collections() -> None:
    from app.api import deps

    db = Mock()
    db.scalar.return_value = None

    with pytest.raises(AppError):
        deps.require_conversation(uuid.uuid4(), User(id=uuid.uuid4()), db)

    statement = db.scalar.call_args.args[0]
    sql = str(statement.compile(dialect=postgresql.dialect()))
    assert "collections.deleted_at IS NULL" in sql


def test_collection_search_excludes_soft_deleted_collections() -> None:
    from app.services import search

    db = Mock()
    db.execute.return_value.all.return_value = []

    search._search_collections(db, User(id=uuid.uuid4()), "资料", 10)

    statement = db.execute.call_args.args[0]
    sql = str(statement.compile(dialect=postgresql.dialect()))
    assert "collections.deleted_at IS NULL" in sql
