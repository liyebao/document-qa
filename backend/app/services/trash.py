"""回收站：删除的资料集、文件与会话先软删除，可恢复或彻底删除。

软删除只打时间戳，文件、片段、向量与消息都留在原处，恢复后立即可用；
只有「彻底删除」才清磁盘文件并依赖外键级联清空片段与消息。
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.collection import Collection
from app.models.conversation import Conversation
from app.models.document import Document
from app.models.user import User
from app.services import locks, storage

KIND_COLLECTION = "collection"
KIND_DOCUMENT = "document"
KIND_CONVERSATION = "conversation"


def _collection_counts(db: Session, ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    """一次查出回收站里每份资料集剩余的文件数与会话数。"""
    if not ids:
        return {}
    documents = dict(
        db.execute(
            select(Document.collection_id, func.count(Document.id))
            .where(
                Document.collection_id.in_(ids),
                Document.deleted_at.is_(None),
                Document.is_current.is_(True),
            )
            .group_by(Document.collection_id)
        ).all()
    )
    conversations = dict(
        db.execute(
            select(Conversation.collection_id, func.count(Conversation.id))
            .where(
                Conversation.collection_id.in_(ids),
                Conversation.deleted_at.is_(None),
            )
            .group_by(Conversation.collection_id)
        ).all()
    )
    return {
        collection_id: (
            int(documents.get(collection_id, 0)),
            int(conversations.get(collection_id, 0)),
        )
        for collection_id in ids
    }


def list_trash(db: Session, user: User) -> list[dict]:
    """按删除时间倒序列出回收站内容；已随资料集一起删除的条目不再单独出现。"""
    items: list[dict] = []

    collections = list(
        db.scalars(
            select(Collection)
            .where(
                Collection.user_id == user.id,
                Collection.deleted_at.isnot(None),
            )
            .order_by(Collection.deleted_at.desc())
        ).all()
    )
    counts = _collection_counts(db, [collection.id for collection in collections])
    for collection in collections:
        documents, conversations = counts.get(collection.id, (0, 0))
        items.append(
            {
                "id": collection.id,
                "kind": KIND_COLLECTION,
                "name": collection.name,
                "detail": f"{documents} 份文件 · {conversations} 个会话",
                "collection_id": None,
                "collection_name": None,
                "deleted_at": collection.deleted_at,
            }
        )

    document_rows = db.execute(
        select(Document, Collection)
        .join(Collection, Collection.id == Document.collection_id)
        .where(
            Collection.user_id == user.id,
            Collection.deleted_at.is_(None),
            Document.deleted_at.isnot(None),
        )
        .order_by(Document.deleted_at.desc())
    ).all()
    for document, collection in document_rows:
        items.append(
            {
                "id": document.id,
                "kind": KIND_DOCUMENT,
                "name": document.filename,
                "detail": f"{collection.name} · {document.format.upper()}",
                "collection_id": collection.id,
                "collection_name": collection.name,
                "deleted_at": document.deleted_at,
            }
        )

    conversation_rows = db.execute(
        select(Conversation, Collection)
        .join(Collection, Collection.id == Conversation.collection_id)
        .where(
            Conversation.user_id == user.id,
            Collection.deleted_at.is_(None),
            Conversation.deleted_at.isnot(None),
        )
        .order_by(Conversation.deleted_at.desc())
    ).all()
    for conversation, collection in conversation_rows:
        items.append(
            {
                "id": conversation.id,
                "kind": KIND_CONVERSATION,
                "name": conversation.title,
                "detail": collection.name,
                "collection_id": collection.id,
                "collection_name": collection.name,
                "deleted_at": conversation.deleted_at,
            }
        )

    items.sort(key=lambda item: item["deleted_at"], reverse=True)
    return items


def _deleted_collection(db: Session, user: User, item_id: uuid.UUID) -> Collection:
    collection = db.scalar(
        select(Collection).where(
            Collection.id == item_id,
            Collection.user_id == user.id,
            Collection.deleted_at.isnot(None),
        )
    )
    if collection is None:
        raise AppError("NOT_FOUND", "回收站中没有这份资料集", 404)
    return collection


def _deleted_document(db: Session, user: User, item_id: uuid.UUID) -> tuple[Document, Collection]:
    row = db.execute(
        select(Document, Collection)
        .join(Collection, Collection.id == Document.collection_id)
        .where(
            Document.id == item_id,
            Collection.user_id == user.id,
            Document.deleted_at.isnot(None),
        )
    ).first()
    if row is None:
        raise AppError("NOT_FOUND", "回收站中没有这份文件", 404)
    return row[0], row[1]


def _deleted_conversation(
    db: Session, user: User, item_id: uuid.UUID
) -> tuple[Conversation, Collection]:
    row = db.execute(
        select(Conversation, Collection)
        .join(Collection, Collection.id == Conversation.collection_id)
        .where(
            Conversation.id == item_id,
            Conversation.user_id == user.id,
            Conversation.deleted_at.isnot(None),
        )
    ).first()
    if row is None:
        raise AppError("NOT_FOUND", "回收站中没有这个会话", 404)
    return row[0], row[1]


def _require_live_collection(collection: Collection) -> None:
    if collection.deleted_at is not None:
        raise AppError(
            "COLLECTION_IN_TRASH",
            "所属资料集还在回收站，请先恢复资料集",
            409,
        )


def _current_successor_id(db: Session, document: Document) -> uuid.UUID | None:
    successors = (
        select(
            Document.id.label("id"),
            Document.supersedes_id.label("supersedes_id"),
            Document.is_current.label("is_current"),
            Document.deleted_at.label("deleted_at"),
        )
        .where(Document.supersedes_id == document.id)
        .cte(recursive=True)
    )
    successors = successors.union_all(
        select(
            Document.id,
            Document.supersedes_id,
            Document.is_current,
            Document.deleted_at,
        ).join(successors, Document.supersedes_id == successors.c.id)
    )
    return db.scalar(
        select(successors.c.id)
        .where(successors.c.is_current.is_(True), successors.c.deleted_at.is_(None))
        .limit(1)
    )


def restore(db: Session, user: User, kind: str, item_id: uuid.UUID) -> None:
    """恢复一条回收站内容；所属资料集仍在回收站时先提示恢复资料集。"""
    if kind == KIND_COLLECTION:
        collection = _deleted_collection(db, user, item_id)
        collection.deleted_at = None
    elif kind == KIND_DOCUMENT:
        document, collection = _deleted_document(db, user, item_id)
        _require_live_collection(collection)
        if not storage.stored_path(document.storage_path).is_file():
            # 旧版本删除文件时会清理磁盘文件，这类条目恢复后没有原文可读。
            raise AppError(
                "ITEM_FILE_MISSING",
                "原文件已被清理，无法恢复；请彻底删除后重新上传",
                409,
            )
        locks.lock_collection_index(db, collection.id)
        duplicate = db.scalar(
            select(Document.id).where(
                Document.collection_id == collection.id,
                Document.checksum == document.checksum,
                Document.deleted_at.is_(None),
                Document.id != document.id,
            )
        )
        if duplicate is not None:
            raise AppError(
                "DUPLICATE_FILE",
                "资料集中已存在内容相同的文件，无法恢复这份文件",
                409,
            )
        current_successor = _current_successor_id(db, document)
        document.deleted_at = None
        document.is_current = current_successor is None
        document.is_enabled = True
        if document.is_current and document.supersedes_id is not None:
            previous = db.get(Document, document.supersedes_id)
            if previous is not None and previous.deleted_at is None:
                previous.is_current = False
    elif kind == KIND_CONVERSATION:
        conversation, collection = _deleted_conversation(db, user, item_id)
        _require_live_collection(collection)
        conversation.deleted_at = None
    else:
        raise AppError("INVALID_KIND", "不支持的回收站类型", 422)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            "DUPLICATE_FILE", "资料集中已存在内容相同的文件，无法恢复", 409
        ) from exc


def purge(db: Session, user: User, kind: str, item_id: uuid.UUID) -> None:
    """彻底删除：清磁盘文件并依赖外键级联清空片段、消息与引用。"""
    if kind == KIND_COLLECTION:
        collection = _deleted_collection(db, user, item_id)
        paths = list(
            db.scalars(
                select(Document.storage_path).where(
                    Document.collection_id == collection.id
                )
            ).all()
        )
        db.delete(collection)
        db.commit()
        for path in paths:
            storage.delete_stored_file(str(storage.stored_path(path)))
        return
    if kind == KIND_DOCUMENT:
        document, _collection = _deleted_document(db, user, item_id)
        path = document.storage_path
        db.delete(document)
        db.commit()
        storage.delete_stored_file(str(storage.stored_path(path)))
        return
    if kind == KIND_CONVERSATION:
        conversation, _collection = _deleted_conversation(db, user, item_id)
        db.delete(conversation)
        db.commit()
        return
    raise AppError("INVALID_KIND", "不支持的回收站类型", 422)
