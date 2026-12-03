"""回收站条目与列表结构。"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

TrashKind = Literal["collection", "document", "conversation"]


class TrashItemOut(BaseModel):
    id: uuid.UUID
    kind: TrashKind
    name: str
    detail: str
    collection_id: uuid.UUID | None = None
    collection_name: str | None = None
    deleted_at: datetime


class TrashOut(BaseModel):
    items: list[TrashItemOut]
