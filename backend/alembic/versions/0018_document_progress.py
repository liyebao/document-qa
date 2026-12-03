"""document ingestion progress

Revision ID: 0018_document_progress
Revises: 0017_reindex_jobs
Create Date: 2026-12-03

给文件入库增加阶段进度，前端在「处理中」文件行内显示进度条。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0018_document_progress"
down_revision: str | None = "0017_reindex_jobs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column(
            "progress",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.add_column(
        "documents",
        sa.Column("progress_stage", sa.String(length=32), nullable=True),
    )
    op.execute(
        "UPDATE documents SET progress = 100, progress_stage = '已完成' "
        "WHERE status = 'ready'"
    )
    op.execute(
        "UPDATE documents SET progress = 0, progress_stage = '等待处理' "
        "WHERE status = 'processing'"
    )
    op.execute(
        "UPDATE documents SET progress_stage = '处理失败' WHERE status = 'failed'"
    )


def downgrade() -> None:
    op.drop_column("documents", "progress_stage")
    op.drop_column("documents", "progress")
