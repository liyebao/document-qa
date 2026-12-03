"""collection 表：资料集、索引版本与软删除时间。"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, Uuid, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

REINDEX_STATUS_IDLE = "idle"
REINDEX_STATUS_RUNNING = "running"
REINDEX_STATUS_SUCCEEDED = "succeeded"
REINDEX_STATUS_FAILED = "failed"
# 用户点「停止重建」后的中间态：worker 在文件边界看到它才真正收尾。
REINDEX_STATUS_CANCELING = "canceling"
REINDEX_STATUS_CANCELED = "canceled"


class Collection(Base):
    __tablename__ = "collections"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    embedding_provider: Mapped[str | None] = mapped_column(String(50))
    embedding_model: Mapped[str | None] = mapped_column(String(120))
    embedding_dimension: Mapped[int | None] = mapped_column(Integer)
    index_version: Mapped[int] = mapped_column(Integer, default=1)
    # 重建索引是后台长任务：状态落库后，刷新页面或离开页面都不会丢失进度。
    reindex_status: Mapped[str] = mapped_column(
        String(16), default=REINDEX_STATUS_IDLE, server_default=REINDEX_STATUS_IDLE
    )
    reindex_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reindex_finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reindex_error: Mapped[str | None] = mapped_column(Text)
    reindex_chunk_count: Mapped[int | None] = mapped_column(Integer)
    reindex_progress: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0")
    )
    reindex_progress_stage: Mapped[str | None] = mapped_column(String(32))
    reindex_progress_file: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # 软删除：进回收站后仍保留文件与向量，恢复时整份还原；彻底删除才清文件。
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), index=True
    )
