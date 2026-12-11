"""计数/全量类问题的原文补证。

top_k 片段只能证明“看到了某一条”，不能证明“总共只有这些条”。
这类问题按命中文档的完整片段序列补齐正文，再看首尾编号是否有缺口。
"""

import re
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.chunk import Chunk
from app.models.collection import Collection
from app.models.document import DOCUMENT_STATUS_READY, Document
from app.services import query_intent

# 只补命中过的文档，且限制总量，避免把整座资料库都塞进提示词。
MAX_FULL_SCAN_CHUNKS = 60

# 「多少/几 + 量词」覆盖绝大多数计数问法（多少家、几个、几份、多少项……），
# 只认「多少条」会漏掉「有多少家企业」这种换量词的说法。
_MEASURE_WORDS = "个家名位项种份条张台件户只篇章节行"
_FULL_SCAN_PATTERN = re.compile(
    rf"多少\s*[{_MEASURE_WORDS}]|几\s*[{_MEASURE_WORDS}]|"
    r"总数|数量|共计|总共|一共|合计|统计|总计|汇总|条数|"
    r"全部|所有|有哪些|最后一条|第一条|最高.{0,8}条|最低.{0,8}条|共.{0,4}页|多少页"
)

# 只给编号不问事的短问题（「第一条」「第13条」「第一条、第二条」）是查原文，
# 不是要数一共有多少条。这类问题一旦走全文补齐，整份资料都会塞进提示词，
# 小模型容易答偏成别的内容，真正要的那一条反而被淹没。


def needs_full_document(question: str) -> bool:
    """问题是否要求全量/计数结论，而不是单条事实。"""
    if query_intent.is_reference_only(question):
        return False
    return bool(_FULL_SCAN_PATTERN.search(question))


def fetch_spread_chunks(
    db: Session,
    *,
    collection_id: uuid.UUID,
    limit: int = 6,
    per_document: int = 2,
    document_ids: list[uuid.UUID] | None = None,
    formats: list[str] | None = None,
) -> list[tuple[Chunk, Document]]:
    """检索为空时按文件分散取片段：总结类问题至少能读到每份资料的开头。

    ``document_ids`` 是用户在界面上选定的检索范围，兜底不能越过它。
    """
    conditions = [
        Collection.id == collection_id,
        Document.status == DOCUMENT_STATUS_READY,
        Document.deleted_at.is_(None),
        Document.is_enabled.is_(True),
        Document.is_current.is_(True),
    ]
    if document_ids is not None:
        conditions.append(Document.id.in_(document_ids))
    if formats:
        conditions.append(Document.format.in_(formats))
    documents = list(
        db.scalars(
            select(Document)
            .join(Collection, Document.collection_id == Collection.id)
            .where(*conditions)
            .order_by(Document.created_at.desc())
            .limit(max(1, limit))
        ).all()
    )
    rows: list[tuple[Chunk, Document]] = []
    for document in documents:
        chunks = list(
            db.scalars(
                select(Chunk)
                .where(Chunk.document_id == document.id)
                .order_by(Chunk.ordinal.asc())
                .limit(per_document)
            ).all()
        )
        rows.extend((chunk, document) for chunk in chunks)
        if len(rows) >= limit:
            break
    return rows[:limit]


def fetch_document_chunks(
    db: Session,
    *,
    collection_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    limit: int = MAX_FULL_SCAN_CHUNKS,
) -> list[tuple[Chunk, Document]]:
    """按文档与片段序号取回命中文档的原文，权限与可用状态在 SQL 中过滤。"""
    if not document_ids:
        return []
    stmt = (
        select(Chunk, Document)
        .join(Document, Chunk.document_id == Document.id)
        .join(Collection, Document.collection_id == Collection.id)
        .where(
            Collection.id == collection_id,
            Document.id.in_(document_ids),
            Document.status == DOCUMENT_STATUS_READY,
            Document.deleted_at.is_(None),
            Document.is_enabled.is_(True),
            Document.is_current.is_(True),
        )
        .order_by(Document.id, Chunk.ordinal.asc())
        .limit(limit)
    )
    return list(db.execute(stmt).all())
