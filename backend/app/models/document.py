"""document 表：文件元信息、状态、版本与软删除。"""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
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

DOCUMENT_STATUS_PROCESSING = "processing"
DOCUMENT_STATUS_READY = "ready"
DOCUMENT_STATUS_FAILED = "failed"

DOCUMENT_SOURCE_UPLOAD = "upload"
DOCUMENT_SOURCE_URL = "url"
DOCUMENT_SOURCE_TEXT = "text"


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (
        Index(
            "uq_documents_collection_checksum",
            "collection_id",
            "checksum",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    collection_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("collections.id", ondelete="CASCADE"), index=True
    )
    filename: Mapped[str] = mapped_column(String(255))
    format: Mapped[str] = mapped_column(String(16))
    checksum: Mapped[str] = mapped_column(String(64), index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(32), default=DOCUMENT_STATUS_PROCESSING)
    # 入库进度：只用于 processing 状态的界面反馈，ready 固定 100。
    progress: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0")
    )
    progress_stage: Mapped[str | None] = mapped_column(String(32))
    # 重建索引时按文件独立记录进度；未参与重建时为空。
    reindex_status: Mapped[str | None] = mapped_column(String(16))
    reindex_progress: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0")
    )
    reindex_progress_stage: Mapped[str | None] = mapped_column(String(32))
    reindex_error: Mapped[str | None] = mapped_column(Text)
    failure_reason: Mapped[str | None] = mapped_column(Text)
    storage_path: Mapped[str] = mapped_column(String(512))
    source_type: Mapped[str] = mapped_column(
        String(16), default=DOCUMENT_SOURCE_UPLOAD, server_default=DOCUMENT_SOURCE_UPLOAD
    )
    source_url: Mapped[str | None] = mapped_column(Text)
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    is_current: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    supersedes_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("documents.id", ondelete="SET NULL"), index=True
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
