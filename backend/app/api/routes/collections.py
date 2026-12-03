"""资料集接口：列表、创建、重命名、删除与重建索引。"""


from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, reindex_rate_limit, require_collection
from app.db.session import get_db
from app.models.collection import Collection
from app.models.processing_job import JOB_KIND_REINDEX
from app.models.user import User
from app.schemas.collection import (
    CollectionCreate,
    CollectionOut,
    CollectionReindexRequest,
    CollectionSummary,
    CollectionUpdate,
)
from app.schemas.conversation import ConversationCreate, ConversationOut
from app.services import collections, conversations, jobs

router = APIRouter(prefix="/api/collections", tags=["collections"])


@router.get("", response_model=list[CollectionSummary])
def list_collections(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[CollectionSummary]:
    return collections.list_collections(db, user)


@router.post("", response_model=CollectionOut, status_code=201)
def create_collection(
    payload: CollectionCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CollectionOut:
    collection = collections.create_collection(db, user, payload.name)
    return CollectionOut.model_validate(collection)


@router.get("/{collection_id}", response_model=CollectionOut)
def get_collection(collection: Collection = Depends(require_collection)) -> CollectionOut:
    return CollectionOut.model_validate(collection)


@router.patch("/{collection_id}", response_model=CollectionOut)
def rename_collection(
    payload: CollectionUpdate,
    collection: Collection = Depends(require_collection),
    db: Session = Depends(get_db),
) -> CollectionOut:
    updated = collections.rename_collection(db, collection, payload.name)
    return CollectionOut.model_validate(updated)


@router.delete("/{collection_id}", status_code=204)
def delete_collection(
    collection: Collection = Depends(require_collection), db: Session = Depends(get_db)
) -> Response:
    collections.delete_collection(db, collection)
    return Response(status_code=204)


@router.post(
    "/{collection_id}/reindex",
    response_model=CollectionOut,
    status_code=202,
)
def reindex_collection(
    payload: CollectionReindexRequest,
    collection: Collection = Depends(require_collection),
    db: Session = Depends(get_db),
    _: None = Depends(reindex_rate_limit),
) -> CollectionOut:
    """标记 running 并写入持久化队列，由 worker / 进程内 runner 执行。"""
    collections.prepare_reindex(
        db, collection, payload.provider_key, payload.document_ids
    )
    jobs.enqueue(
        db,
        collection_id=collection.id,
        kind=JOB_KIND_REINDEX,
        provider_key=payload.provider_key,
        document_ids=payload.document_ids,
        # 重建索引会真实调用 Embedding 服务，失败时不自动重试，避免反复计费；
        # 服务重启导致的未完成任务由启动逻辑重新入队，不消耗重试次数。
        max_attempts=1,
    )
    db.commit()
    db.refresh(collection)
    return CollectionOut.model_validate(collection)


@router.post(
    "/{collection_id}/reindex/cancel",
    response_model=CollectionOut,
    status_code=202,
)
def cancel_reindex(
    collection: Collection = Depends(require_collection),
    db: Session = Depends(get_db),
) -> CollectionOut:
    """请求停止正在跑的重建任务；已完成的文件保留新索引。"""
    return CollectionOut.model_validate(collections.cancel_reindex(db, collection))


@router.get("/{collection_id}/conversations", response_model=list[ConversationOut])
def list_conversations(
    collection: Collection = Depends(require_collection), db: Session = Depends(get_db)
) -> list[ConversationOut]:
    return [
        ConversationOut.model_validate(item)
        for item in conversations.list_conversations(db, collection)
    ]


@router.post("/{collection_id}/conversations", response_model=ConversationOut, status_code=201)
def create_conversation(
    payload: ConversationCreate,
    collection: Collection = Depends(require_collection),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConversationOut:
    conversation = conversations.create_conversation(db, user, collection, payload.title)
    return ConversationOut.model_validate(conversation)
