"""per-document reindex progress

Revision ID: 0021_document_reindex_progress
Revises: 0020_reindex_document_ids
Create Date: 2026-12-03

重建索引按文件逐个执行，每个文件独立记录排队/执行/完成状态与进度。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0021_document_reindex_progress"
down_revision: str | None = "0020_reindex_document_ids"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column("reindex_status", sa.String(length=16), nullable=True),
    )
    op.add_column(
        "documents",
        sa.Column(
            "reindex_progress",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.add_column(
        "documents",
        sa.Column("reindex_progress_stage", sa.String(length=32), nullable=True),
    )
    op.add_column(
        "documents",
        sa.Column("reindex_error", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("documents", "reindex_error")
    op.drop_column("documents", "reindex_progress_stage")
    op.drop_column("documents", "reindex_progress")
    op.drop_column("documents", "reindex_status")
