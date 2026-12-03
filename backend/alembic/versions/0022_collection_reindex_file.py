"""add collection reindex current file

Revision ID: 0022_collection_reindex_file
Revises: 0021_document_reindex_progress
Create Date: 2026-12-03

重建进度只显示「处理 1/8 个文件」，用户看不出正在处理哪一份；
记录当前文件名，前端在进度条上方显示。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0022_collection_reindex_file"
down_revision: str | None = "0021_document_reindex_progress"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "collections",
        sa.Column("reindex_progress_file", sa.String(length=255), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("collections", "reindex_progress_file")
