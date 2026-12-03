"""support collection reindex jobs

Revision ID: 0017_reindex_jobs
Revises: 0016_collection_reindex_state
Create Date: 2026-12-02

把重建索引接入持久化任务队列：processing_jobs 现在同时承载文件入库
(document_id) 与资料集重建 (collection_id) 两类任务。
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0017_reindex_jobs"
down_revision: str | None = "0016_collection_reindex_state"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "processing_jobs",
        sa.Column("collection_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "processing_jobs",
        sa.Column("provider_key", sa.String(length=50), nullable=True),
    )
    op.alter_column(
        "processing_jobs",
        "document_id",
        existing_type=sa.Uuid(),
        nullable=True,
    )
    op.create_foreign_key(
        "fk_processing_jobs_collection_id",
        "processing_jobs",
        "collections",
        ["collection_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_processing_jobs_collection_id",
        "processing_jobs",
        ["collection_id"],
    )
    op.drop_index("uq_processing_jobs_active", table_name="processing_jobs")
    op.create_index(
        "uq_processing_jobs_active",
        "processing_jobs",
        ["document_id"],
        unique=True,
        postgresql_where=sa.text(
            "status IN ('pending', 'running') AND kind = 'ingest'"
        ),
    )
    op.create_index(
        "uq_processing_jobs_reindex_active",
        "processing_jobs",
        ["collection_id"],
        unique=True,
        postgresql_where=sa.text(
            "status IN ('pending', 'running') AND kind = 'reindex'"
        ),
    )
    op.create_check_constraint(
        "ck_processing_jobs_target",
        "processing_jobs",
        "(kind = 'ingest' AND document_id IS NOT NULL AND collection_id IS NULL) "
        "OR (kind = 'reindex' AND collection_id IS NOT NULL AND document_id IS NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_processing_jobs_target", "processing_jobs", type_="check"
    )
    op.drop_index(
        "uq_processing_jobs_reindex_active", table_name="processing_jobs"
    )
    op.drop_index("uq_processing_jobs_active", table_name="processing_jobs")
    op.create_index(
        "uq_processing_jobs_active",
        "processing_jobs",
        ["document_id", "kind"],
        unique=True,
        postgresql_where=sa.text("status IN ('pending', 'running')"),
    )
    op.drop_index("ix_processing_jobs_collection_id", table_name="processing_jobs")
    op.drop_constraint(
        "fk_processing_jobs_collection_id", "processing_jobs", type_="foreignkey"
    )
    # 回滚后没有 collection_id 表达重建任务，先清掉这类任务再恢复非空约束。
    op.execute("DELETE FROM processing_jobs WHERE kind = 'reindex'")
    op.alter_column(
        "processing_jobs",
        "document_id",
        existing_type=sa.Uuid(),
        nullable=False,
    )
    op.drop_column("processing_jobs", "provider_key")
    op.drop_column("processing_jobs", "collection_id")
