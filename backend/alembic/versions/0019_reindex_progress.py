"""collection reindex progress

Revision ID: 0019_reindex_progress
Revises: 0018_document_progress
Create Date: 2026-12-03

给资料集重建索引增加阶段进度，重建提示条内显示进度与推动小人。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0019_reindex_progress"
down_revision: str | None = "0018_document_progress"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "collections",
        sa.Column(
            "reindex_progress",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.add_column(
        "collections",
        sa.Column("reindex_progress_stage", sa.String(length=32), nullable=True),
    )
    op.execute(
        "UPDATE collections SET reindex_progress = 100, "
        "reindex_progress_stage = '已完成' WHERE reindex_status = 'succeeded'"
    )
    op.execute(
        "UPDATE collections SET reindex_progress = 0, "
        "reindex_progress_stage = '等待重建' WHERE reindex_status = 'running'"
    )
    op.execute(
        "UPDATE collections SET reindex_progress_stage = '重建失败' "
        "WHERE reindex_status = 'failed'"
    )


def downgrade() -> None:
    op.drop_column("collections", "reindex_progress_stage")
    op.drop_column("collections", "reindex_progress")
