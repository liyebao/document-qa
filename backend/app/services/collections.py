"""资料集读写、索引重建与软删除。"""

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from sqlalchemy import and_, bindparam, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.session import SessionLocal
from app.models.chunk import Chunk
from app.models.collection import (
    REINDEX_STATUS_CANCELED,
    REINDEX_STATUS_CANCELING,
    REINDEX_STATUS_FAILED,
    REINDEX_STATUS_RUNNING,
    REINDEX_STATUS_SUCCEEDED,
    Collection,
)
from app.models.document import (
    DOCUMENT_STATUS_PROCESSING,
    DOCUMENT_STATUS_READY,
    Document,
)
from app.models.user import User
from app.schemas.collection import CollectionSummary
from app.services import embeddings, locks, model_provider
from app.services.parsers.base import normalize_text

logger = logging.getLogger(__name__)


def list_collections(db: Session, user: User) -> list[CollectionSummary]:
    processing_count = func.count(Document.id).filter(
        Document.status == DOCUMENT_STATUS_PROCESSING
    )
    last_uploaded_at = func.max(Document.created_at)
    stmt = (
        select(
            Collection,
            func.count(Document.id),
            processing_count,
            last_uploaded_at,
        )
        .outerjoin(
            Document,
            and_(
                Document.collection_id == Collection.id,
                Document.deleted_at.is_(None),
                Document.is_current.is_(True),
                Document.is_enabled.is_(True),
            ),
        )
        .where(Collection.user_id == user.id, Collection.deleted_at.is_(None))
        .group_by(Collection.id)
        .order_by(func.coalesce(last_uploaded_at, Collection.created_at).desc())
    )
    return [
        CollectionSummary(
            id=collection.id,
            name=collection.name,
            embedding_provider=collection.embedding_provider,
            embedding_model=collection.embedding_model,
            embedding_dimension=collection.embedding_dimension,
            index_version=collection.index_version,
            reindex_status=collection.reindex_status,
            reindex_started_at=collection.reindex_started_at,
            reindex_finished_at=collection.reindex_finished_at,
            reindex_error=collection.reindex_error,
            reindex_chunk_count=collection.reindex_chunk_count,
            reindex_progress=collection.reindex_progress,
            reindex_progress_stage=collection.reindex_progress_stage,
            reindex_progress_file=collection.reindex_progress_file,
            created_at=collection.created_at,
            last_uploaded_at=uploaded_at,
            document_count=count,
            processing_count=processing,
        )
        for collection, count, processing, uploaded_at in db.execute(stmt).all()
    ]


def create_collection(db: Session, user: User, name: str) -> Collection:
    collection = Collection(user_id=user.id, name=normalize_text(name))
    db.add(collection)
    db.commit()
    db.refresh(collection)
    return collection


def rename_collection(db: Session, collection: Collection, name: str) -> Collection:
    collection.name = normalize_text(name)
    db.commit()
    db.refresh(collection)
    return collection


def delete_collection(db: Session, collection: Collection) -> None:
    """移入回收站：文件、片段与向量都保留，恢复后立即可用。"""
    collection.deleted_at = datetime.now(UTC)
    db.commit()


def _resolve_reindex_config(
    db: Session, collection: Collection, provider_key: str | None
):
    if provider_key:
        config = model_provider.get_user_config(db, collection.user_id, provider_key)
        if config is None:
            raise AppError(
                "MODEL_NOT_CONFIGURED", "尚未配置该服务商，请先在模型设置中保存", 422
            )
    else:
        config = model_provider.preferred_embedding_config(db, collection.user_id)
    if config is None or not config.embedding_model:
        raise AppError(
            "MODEL_NOT_CONFIGURED",
            "请先在模型设置中配置支持 Embedding 的服务商（如 OpenAI、百炼或硅基流动）",
            422,
        )
    return config


def _reindex_chunks(
    db: Session,
    collection_id: uuid.UUID,
    document_ids: list[uuid.UUID] | None = None,
) -> list[Chunk]:
    statement = (
        select(Chunk)
        .join(Document, Chunk.document_id == Document.id)
        .where(
            Document.collection_id == collection_id,
            Document.status == DOCUMENT_STATUS_READY,
            Document.deleted_at.is_(None),
            Document.is_current.is_(True),
        )
    )
    if document_ids:
        statement = statement.where(Document.id.in_(document_ids))
    return list(
        db.scalars(statement.order_by(Chunk.document_id, Chunk.ordinal)).all()
    )


def _validate_reindex_targets(
    db: Session, collection_id: uuid.UUID, document_ids: list[uuid.UUID]
) -> None:
    """选中的文件必须属于该资料集、当前版本且已处理完成。"""
    rows = db.scalars(
        select(Document.id).where(
            Document.collection_id == collection_id,
            Document.id.in_(document_ids),
            Document.status == DOCUMENT_STATUS_READY,
            Document.deleted_at.is_(None),
            Document.is_current.is_(True),
        )
    ).all()
    if len(set(rows)) != len(document_ids):
        raise AppError(
            "DOCUMENT_NOT_READY",
            "选中的文件不存在、未处理完成或不属于该资料集",
            409,
        )


def cancel_reindex(db: Session, collection: Collection) -> Collection:
    """请求停止重建：置为 canceling，worker 在下一个文件边界收尾。"""
    if collection.reindex_status != REINDEX_STATUS_RUNNING:
        raise AppError("REINDEX_NOT_RUNNING", "当前没有正在进行的重建任务", 409)
    collection.reindex_status = REINDEX_STATUS_CANCELING
    collection.reindex_progress_stage = "正在停止…"
    db.commit()
    db.refresh(collection)
    return collection


def prepare_reindex(
    db: Session,
    collection: Collection,
    provider_key: str | None,
    document_ids: list[uuid.UUID] | None = None,
) -> None:
    """快速校验并把资料集原子标记为 running，实际向量计算交给后台任务。"""
    if collection.reindex_status == REINDEX_STATUS_RUNNING:
        raise AppError("REINDEX_IN_PROGRESS", "该资料集正在重建索引，请稍后再试", 409)

    selected = list(dict.fromkeys(document_ids)) if document_ids else None
    config = _resolve_reindex_config(db, collection, provider_key)
    if selected:
        _validate_reindex_targets(db, collection.id, selected)
        # 只重算部分文件时必须沿用现有向量空间；换模型只能全量重建。
        if (
            not collection.embedding_model
            or config.provider_key != collection.embedding_provider
            or config.embedding_model != collection.embedding_model
        ):
            raise AppError(
                "REINDEX_MODEL_CHANGE_REQUIRES_FULL",
                "按文件重建不能更换 Embedding 模型，请改用全量重建",
                422,
            )
    documents = _reindex_target_documents(db, collection.id, selected)
    if not documents or not _reindex_chunks(db, collection.id, selected):
        raise AppError(
            "REINDEX_EMPTY", "当前资料集没有可重建索引的片段，请先上传并处理文件", 409
        )
    # 入队前先把目标文件标成排队，前端刷新后立刻能看到各自的等待进度。
    for document in documents:
        document.reindex_status = "queued"
        document.reindex_progress = 0
        document.reindex_progress_stage = "排队等待"
        document.reindex_error = None

    claimed = db.execute(
        update(Collection)
        .where(
            Collection.id == collection.id,
            or_(
                Collection.reindex_status.is_(None),
                Collection.reindex_status != REINDEX_STATUS_RUNNING,
            ),
        )
        .values(
            reindex_status=REINDEX_STATUS_RUNNING,
            reindex_started_at=datetime.now(UTC),
            reindex_finished_at=None,
            reindex_error=None,
            reindex_chunk_count=None,
            reindex_progress=0,
            reindex_progress_stage="排队等待",
            reindex_progress_file=None,
        )
    )
    if (claimed.rowcount or 0) != 1:
        db.rollback()
        raise AppError("REINDEX_IN_PROGRESS", "该资料集正在重建索引，请稍后再试", 409)
    # 与任务入队放在同一事务里：入队失败时 running 状态也会一起回滚。
    db.flush()


def _reindex_target_documents(
    db: Session,
    collection_id: uuid.UUID,
    document_ids: list[uuid.UUID] | None = None,
) -> list[Document]:
    statement = select(Document).where(
        Document.collection_id == collection_id,
        Document.status == DOCUMENT_STATUS_READY,
        Document.deleted_at.is_(None),
        Document.is_current.is_(True),
    )
    if document_ids:
        statement = statement.where(Document.id.in_(document_ids))
    return list(
        db.scalars(statement.order_by(Document.created_at, Document.id)).all()
    )


def _set_document_reindex(
    db: Session,
    document: Document,
    value: int,
    stage: str,
    *,
    status: str | None = None,
    error: str | None = None,
) -> None:
    document.reindex_progress = max(0, min(100, value))
    document.reindex_progress_stage = stage
    if status is not None:
        document.reindex_status = status
    if error is not None:
        document.reindex_error = error
    db.commit()


def _reindex_document(
    db: Session,
    collection: Collection,
    document: Document,
    config,
    *,
    allow_dimension_change: bool,
) -> int:
    """重算一份文件的片段；其他文件在队列中等待，保证同时只处理一个文件。"""
    chunks = list(
        db.scalars(
            select(Chunk)
            .where(Chunk.document_id == document.id)
            .order_by(Chunk.ordinal)
        ).all()
    )
    if not chunks:
        _set_document_reindex(
            db, document, 100, "无片段", status="succeeded"
        )
        return 0

    _set_document_reindex(
        db, document, 5, "向量化中", status="running"
    )
    last_embed_progress = 5

    def embed_progress(done: int, total: int) -> None:
        nonlocal last_embed_progress
        if total <= 0:
            return
        percent = 5 + int(75 * done / total)
        if done >= total or percent >= last_embed_progress + 5:
            last_embed_progress = percent
            _set_document_reindex(
                db, document, percent, f"向量化 {done}/{total}"
            )

    vectors = embeddings.embed_texts(
        config,
        [chunk.search_text or chunk.text for chunk in chunks],
        on_progress=embed_progress,
    )
    if len(vectors) != len(chunks):
        raise AppError("MODEL_PROVIDER_ERROR", "Embedding 返回数量与片段数量不一致", 502)
    dimension = len(vectors[0]) if vectors else 0
    if dimension == 0 or any(len(vector) != dimension for vector in vectors):
        raise AppError("MODEL_PROVIDER_ERROR", "Embedding 返回的向量维度不一致", 502)
    if (
        collection.embedding_dimension is not None
        and collection.embedding_dimension != dimension
        and not allow_dimension_change
    ):
        raise AppError(
            "MODEL_PROVIDER_ERROR",
            "当前 Embedding 模型维度与资料集已建立的索引不一致，请全量重建",
            422,
        )
    collection.embedding_dimension = dimension
    _set_document_reindex(db, document, 85, "写入索引")

    # 用 Core UPDATE 写入新向量，避免 ORM 在刷新时比较不同维度的旧/新向量。
    # 按文件逐份 executemany 提交，单份文件内部仍是一次批量更新。
    # 必须对 __table__ 构造 UPDATE：传 ORM 实体时 Session.execute 会走
    # “按主键批量更新”分支，要求参数字典里带 id 字段，否则直接报错。
    chunk_table = Chunk.__table__
    db.execute(
        chunk_table.update()
        .where(chunk_table.c.id == bindparam("chunk_id"))
        .values(embedding=bindparam("chunk_embedding")),
        [
            {"chunk_id": chunk.id, "chunk_embedding": vector}
            for chunk, vector in zip(chunks, vectors, strict=True)
        ],
    )
    _set_document_reindex(db, document, 100, "重建完成", status="succeeded")
    return len(chunks)


def _reindex_locked(
    db: Session,
    collection: Collection,
    provider_key: str | None,
    on_progress: Callable[[int, str], None] | None = None,
    document_ids: list[uuid.UUID] | None = None,
) -> tuple[Collection, int]:
    """持有资料集索引锁时逐个文件重算，其他文件排队等待。"""
    config = _resolve_reindex_config(db, collection, provider_key)
    documents = _reindex_target_documents(db, collection.id, document_ids)
    if not documents:
        raise AppError(
            "REINDEX_EMPTY", "当前资料集没有可重建索引的片段，请先上传并处理文件", 409
        )

    for document in documents:
        document.reindex_status = "queued"
        document.reindex_progress = 0
        document.reindex_progress_stage = "排队等待"
        document.reindex_error = None
    db.commit()
    if on_progress is not None:
        on_progress(5, f"排队 {len(documents)} 个文件")

    total_chunks = 0
    for index, document in enumerate(documents):
        # 取消是协作式的：只在文件边界检查，当前文件会跑完，避免半份文件写一半向量。
        db.refresh(collection)
        if collection.reindex_status == REINDEX_STATUS_CANCELING:
            _cancel_remaining_documents(db, collection, documents[index:])
            return collection, total_chunks
        # 先把当前文件名挂到资料集上：on_progress 里会 commit，前端刷新就能看到。
        collection.reindex_progress_file = document.filename
        _set_document_reindex(db, document, 5, "处理中", status="processing")
        if on_progress is not None:
            on_progress(
                int(5 + 90 * index / len(documents)),
                f"处理 {index + 1}/{len(documents)} 个文件",
            )
        try:
            total_chunks += _reindex_document(
                db,
                collection,
                document,
                config,
                allow_dimension_change=document_ids is None,
            )
        except Exception as error:
            message = (
                error.message
                if isinstance(error, AppError)
                else "重建索引失败，请稍后重试"
            )
            _set_document_reindex(
                db,
                document,
                document.reindex_progress or 0,
                "重建失败",
                status="failed",
                error=message,
            )
            raise
        if on_progress is not None:
            on_progress(
                int(5 + 95 * (index + 1) / len(documents)),
                f"已完成 {index + 1}/{len(documents)} 个文件",
            )

    collection.embedding_provider = config.provider_key
    collection.embedding_model = config.embedding_model
    collection.index_version = (collection.index_version or 0) + 1
    db.commit()
    db.refresh(collection)
    return collection, total_chunks


def reindex_collection(
    db: Session,
    collection: Collection,
    provider_key: str | None,
    document_ids: list[uuid.UUID] | None = None,
) -> tuple[Collection, int]:
    """同步入口（测试与内部调用）：抢不到索引锁时立即失败。"""
    if not locks.try_collection_index_lock(db, collection.id):
        raise AppError("REINDEX_IN_PROGRESS", "该资料集正在重建索引，请稍后再试", 409)
    return _reindex_locked(db, collection, provider_key, document_ids=document_ids)


def _cancel_remaining_documents(
    db: Session, collection: Collection, remaining: list[Document]
) -> None:
    """把还没轮到的文件标为已停止，并让资料集回到 canceled。"""
    for document in remaining:
        document.reindex_status = "canceled"
        document.reindex_progress_stage = "已停止"
    collection.reindex_status = REINDEX_STATUS_CANCELED
    collection.reindex_progress_stage = "已停止"
    collection.reindex_progress_file = None
    collection.reindex_finished_at = datetime.now(UTC)
    db.commit()


def _mark_reindex_failed(
    db: Session, collection_id: uuid.UUID, error: Exception
) -> None:
    collection = db.get(Collection, collection_id)
    if collection is None:
        return
    if isinstance(error, AppError):
        message = error.message
    else:
        message = "重建索引失败，请稍后重试"
    collection.reindex_status = REINDEX_STATUS_FAILED
    collection.reindex_error = message
    collection.reindex_progress_stage = "重建失败"
    collection.reindex_finished_at = datetime.now(UTC)
    db.execute(
        update(Document)
        .where(
            Document.collection_id == collection_id,
            Document.reindex_status.in_(("queued", "running")),
        )
        .values(
            reindex_status="failed",
            reindex_progress_stage="重建中断",
            reindex_error=message,
        )
    )
    db.commit()


def run_reindex(
    collection_id: uuid.UUID,
    provider_key: str | None,
    document_ids: list[uuid.UUID] | None = None,
) -> None:
    """后台任务：等待索引锁后重算向量，并把成功/失败状态写回资料集。"""
    db = SessionLocal()
    try:
        collection = db.get(Collection, collection_id)
        if collection is None:
            return
        with locks.collection_index_lock(db, collection_id):
            try:
                collection = db.get(Collection, collection_id)
                if collection is None:
                    return
                # 排队期间用户已经点了停止：不要再把它重置成 running。
                if collection.reindex_status in (
                    REINDEX_STATUS_CANCELING,
                    REINDEX_STATUS_CANCELED,
                ):
                    _cancel_remaining_documents(
                        db,
                        collection,
                        list(
                            db.scalars(
                                select(Document).where(
                                    Document.collection_id == collection.id,
                                    Document.reindex_status.in_(("queued", "running")),
                                )
                            ).all()
                        ),
                    )
                    return
                # 可能是第一次执行，也可能是重启/失败后的队列重试：统一重置为 running。
                collection.reindex_status = REINDEX_STATUS_RUNNING
                collection.reindex_started_at = datetime.now(UTC)
                collection.reindex_finished_at = None
                collection.reindex_error = None
                collection.reindex_chunk_count = None
                collection.reindex_progress = 5
                collection.reindex_progress_stage = "准备重建"
                collection.reindex_progress_file = None
                db.commit()

                def on_progress(value: int, stage: str) -> None:
                    collection.reindex_progress = max(0, min(100, value))
                    collection.reindex_progress_stage = stage
                    db.commit()

                _, count = _reindex_locked(
                    db,
                    collection,
                    provider_key,
                    on_progress=on_progress,
                    document_ids=document_ids,
                )
                if collection.reindex_status == REINDEX_STATUS_CANCELED:
                    # 取消流程已在 _reindex_locked 里落库，这里不能再改成成功。
                    db.commit()
                    return
                collection.reindex_status = REINDEX_STATUS_SUCCEEDED
                collection.reindex_finished_at = datetime.now(UTC)
                collection.reindex_error = None
                collection.reindex_chunk_count = count
                collection.reindex_progress = 100
                collection.reindex_progress_stage = "重建完成"
                collection.reindex_progress_file = None
                db.commit()
            except Exception as error:
                db.rollback()
                logger.exception("重建索引失败 collection=%s", collection_id)
                _mark_reindex_failed(db, collection_id, error)
                raise
    finally:
        db.close()


def mark_stale_reindexes_failed() -> int:
    """启动时把上次进程中断遗留的 running 状态标记为失败，允许重新发起。"""
    db = SessionLocal()
    try:
        running_ids = list(
            db.scalars(
                select(Collection.id).where(
                    Collection.reindex_status == REINDEX_STATUS_RUNNING
                )
            ).all()
        )
        if running_ids:
            db.execute(
                update(Document)
                .where(
                    Document.collection_id.in_(running_ids),
                    Document.reindex_status.in_(("queued", "running")),
                )
                .values(
                    reindex_status="failed",
                    reindex_progress_stage="重建中断",
                    reindex_error="服务重启导致重建中断，请重新发起重建索引",
                )
            )
        result = db.execute(
            update(Collection)
            .where(Collection.reindex_status == REINDEX_STATUS_RUNNING)
            .values(
                reindex_status=REINDEX_STATUS_FAILED,
                reindex_error="服务重启导致重建中断，请重新发起重建索引",
                reindex_progress_stage="重建中断",
                reindex_finished_at=datetime.now(UTC),
            )
        )
        db.commit()
        count = result.rowcount or 0
        if count:
            logger.info("已将 %s 个中断的索引重建任务标记为失败", count)
        return count
    finally:
        db.close()


def get_collection_or_error(
    db: Session, collection_id: uuid.UUID, user: User
) -> Collection:
    collection = db.scalar(
        select(Collection).where(
            Collection.id == collection_id,
            Collection.user_id == user.id,
            Collection.deleted_at.is_(None),
        )
    )
    if collection is None:
        raise AppError("NOT_FOUND", "资料集不存在", 404)
    return collection
