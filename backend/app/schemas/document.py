"""文件的请求/响应结构（含预览片段）。"""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    collection_id: uuid.UUID
    filename: str
    format: str
    checksum: str
    version: int
    status: str
    progress: int = 0
    progress_stage: str | None = None
    reindex_status: str | None = None
    reindex_progress: int = 0
    reindex_progress_stage: str | None = None
    reindex_error: str | None = None
    failure_reason: str | None
    source_type: str
    source_url: str | None
    fetched_at: datetime | None
    is_enabled: bool
    is_current: bool
    created_at: datetime


class DocumentUpdate(BaseModel):
    is_enabled: bool


class TextDocumentCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=200_000)

    @field_validator("title", "content")
    @classmethod
    def _strip_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("标题和内容不能为空")
        return cleaned


class ChunkSnippet(BaseModel):
    chunk_id: uuid.UUID
    ordinal: int
    source_location: str
    text: str


class ChunkContextOut(BaseModel):
    document_id: uuid.UUID
    document_name: str
    format: str
    chunk: ChunkSnippet
    previous: ChunkSnippet | None = None
    next: ChunkSnippet | None = None


class DocumentPreviewBlock(BaseModel):
    chunk_id: uuid.UUID
    ordinal: int
    source_location: str
    text: str


class DocumentPreviewOut(BaseModel):
    """按片段顺序返回解析文本，供抽屉内预览与引用定位。

    浏览器无法内联渲染 Office / EPUB，用文本预览替代"下载后才能看"；
    片段过多时截断，避免几百页的文档把响应撑到几十兆。
    """

    document_id: uuid.UUID
    document_name: str
    format: str
    truncated: bool = False
    blocks: list[DocumentPreviewBlock]


class UrlDocumentCreate(BaseModel):
    url: str = Field(min_length=1, max_length=2048)

    @field_validator("url")
    @classmethod
    def _strip_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("网址不能为空")
        return cleaned
