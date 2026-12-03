"""partial reindex targets

Revision ID: 0020_reindex_document_ids
Revises: 0019_reindex_progress
Create Date: 2026-12-03

重建任务支持只处理选中的文件；null 表示全量重建。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0020_reindex_document_ids"
down_revision: str | None = "0019_reindex_progress"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "processing_jobs",
        sa.Column("document_ids", sa.JSON(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("processing_jobs", "document_ids")
