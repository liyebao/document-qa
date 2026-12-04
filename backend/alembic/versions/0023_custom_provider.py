"""add custom provider settings

Revision ID: 0023_custom_provider
Revises: 0022_collection_reindex_file
Create Date: 2026-12-04
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0023_custom_provider"
down_revision: str | None = "0022_collection_reindex_file"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "model_provider_configs",
        sa.Column("display_name", sa.String(length=100), nullable=True),
    )
    op.add_column(
        "model_provider_configs",
        sa.Column("base_url", sa.String(length=512), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("model_provider_configs", "base_url")
    op.drop_column("model_provider_configs", "display_name")
