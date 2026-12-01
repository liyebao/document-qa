"""index document version successors

Revision ID: 0014_document_supersedes_index
Revises: 0013_soft_delete
Create Date: 2026-11-30

恢复历史版本时要沿 supersedes_id 逐层查找当前后继；索引避免长版本链退化为全表扫描。
"""
from collections.abc import Sequence

from alembic import op

revision: str = "0014_document_supersedes_index"
down_revision: str | None = "0013_soft_delete"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index("ix_documents_supersedes_id", "documents", ["supersedes_id"])


def downgrade() -> None:
    op.drop_index("ix_documents_supersedes_id", table_name="documents")
