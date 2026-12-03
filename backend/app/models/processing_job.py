"""processing_job 表：解析/索引后台任务状态。"""

import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

JOB_STATUS_PENDING = "pending"
JOB_STATUS_RUNNING = "running"
JOB_STATUS_SUCCEEDED = "succeeded"
JOB_STATUS_FAILED = "failed"

JOB_KIND_INGEST = "ingest"
JOB_KIND_REINDEX = "reindex"

ACTIVE_JOB_STATUSES = (JOB_STATUS_PENDING, JOB_STATUS_RUNNING)


class ProcessingJob(Base):
    """基于数据库的轻量任务队列；用 SKIP LOCKED 支持多 worker 消费。

    ingest 任务按 document_id 关联文件，reindex 任务按 collection_id 关联资料集。
    """

    __tablename__ = "processing_jobs"
    __table_args__ = (
        Index(
            "ix_processing_jobs_claim",
            "run_after",
            postgresql_where=text("status = 'pending'"),
        ),
        Index(
            "uq_processing_jobs_active",
            "document_id",
            unique=True,
            postgresql_where=text(
                "status IN ('pending', 'running') AND kind = 'ingest'"
            ),
        ),
        Index(
            "uq_processing_jobs_reindex_active",
            "collection_id",
            unique=True,
            postgresql_where=text(
                "status IN ('pending', 'running') AND kind = 'reindex'"
            ),
        ),
        CheckConstraint(
            "(kind = 'ingest' AND document_id IS NOT NULL AND collection_id IS NULL) "
            "OR (kind = 'reindex' AND collection_id IS NOT NULL AND document_id IS NULL)",
            name="ck_processing_jobs_target",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    document_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("documents.id", ondelete="CASCADE"),
        index=True,
        nullable=True,
    )
    collection_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("collections.id", ondelete="CASCADE"),
        index=True,
        nullable=True,
    )
    kind: Mapped[str] = mapped_column(String(16), default=JOB_KIND_INGEST)
    status: Mapped[str] = mapped_column(String(16), default=JOB_STATUS_PENDING)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3)
    provider_key: Mapped[str | None] = mapped_column(String(50))
    # 仅重建任务使用：null 表示全量重建，否则只重算这些文档的片段。
    document_ids: Mapped[list[str] | None] = mapped_column(JSON)
    run_after: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    locked_by: Mapped[str | None] = mapped_column(String(128))
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
