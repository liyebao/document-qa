"""资料集的请求/响应结构。"""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _CollectionNamePayload(BaseModel):
    name: str = Field(min_length=1, max_length=100)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("资料集名称不能为空")
        return value


class CollectionCreate(_CollectionNamePayload):
    pass


class CollectionUpdate(_CollectionNamePayload):
    pass


class CollectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    embedding_provider: str | None
    embedding_model: str | None
    embedding_dimension: int | None
    index_version: int
    reindex_status: str = "idle"
    reindex_started_at: datetime | None = None
    reindex_finished_at: datetime | None = None
    reindex_error: str | None = None
    reindex_chunk_count: int | None = None
    reindex_progress: int = 0
    reindex_progress_stage: str | None = None
    reindex_progress_file: str | None = None
    created_at: datetime


class CollectionSummary(CollectionOut):
    document_count: int = 0
    # 正在解析/入库的文件数：列表页据此显示「N 份入库中」。
    processing_count: int = 0
    # 最近一次上传/替换文件的时间；没有文件时为空。
    last_uploaded_at: datetime | None = None


class CollectionReindexRequest(BaseModel):
    """可选指定服务商；不填时使用用户最近保存的 Embedding 配置。"""

    provider_key: str | None = Field(default=None, max_length=50)
    # 为空表示全量重建；有值时只重建这些文件（不能更换 Embedding 模型）。
    document_ids: list[uuid.UUID] | None = Field(default=None, max_length=500)
