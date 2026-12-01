"""soft delete for collections and conversations

Revision ID: 0013_soft_delete
Revises: 0012_message_retrieval_trace
Create Date: 2026-11-28

删除的资料集与会话先进回收站：保留文件、向量与消息，恢复时整份还原；
彻底删除时才清文件并依赖外键级联清空片段与消息。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0013_soft_delete"
down_revision: str | None = "0012_message_retrieval_trace"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "collections",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "conversations",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_collections_deleted_at", "collections", ["deleted_at"])
    op.create_index("ix_conversations_deleted_at", "conversations", ["deleted_at"])


def downgrade() -> None:
    op.drop_index("ix_conversations_deleted_at", table_name="conversations")
    op.drop_index("ix_collections_deleted_at", table_name="collections")
    op.drop_column("conversations", "deleted_at")
    op.drop_column("collections", "deleted_at")
