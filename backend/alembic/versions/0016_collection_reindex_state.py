"""persist collection reindex state

Revision ID: 0016_collection_reindex_state
Revises: 0015_user_display_name
Create Date: 2026-12-02

重建索引改成后台任务后，运行状态必须落库：刷新页面、切换页面或重启进程后
前端仍能读到当前进度与最近一次结果。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0016_collection_reindex_state"
down_revision: str | None = "0015_user_display_name"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "collections",
        sa.Column(
            "reindex_status",
            sa.String(length=16),
            nullable=False,
            server_default="idle",
        ),
    )
    op.add_column(
        "collections",
        sa.Column("reindex_started_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "collections",
        sa.Column("reindex_finished_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column("collections", sa.Column("reindex_error", sa.Text(), nullable=True))
    op.add_column(
        "collections",
        sa.Column("reindex_chunk_count", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("collections", "reindex_chunk_count")
    op.drop_column("collections", "reindex_error")
    op.drop_column("collections", "reindex_finished_at")
    op.drop_column("collections", "reindex_started_at")
    op.drop_column("collections", "reindex_status")
