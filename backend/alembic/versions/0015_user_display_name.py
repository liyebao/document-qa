"""add user display name

Revision ID: 0015_user_display_name
Revises: 0014_document_supersedes_index
Create Date: 2026-11-30
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0015_user_display_name"
down_revision: str | None = "0014_document_supersedes_index"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("display_name", sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "display_name")
