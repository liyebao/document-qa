"""把页码/章节/表格坐标转成可读的来源位置。"""

import re

from app.models.chunk import Chunk

_ARTICLE_IN_TEXT = re.compile(r"第\s*[〇零一二三四五六七八九十百千0-9]+\s*条")


def source_location(chunk: Chunk) -> str:
    """把片段位置格式化成用户可读的页码和章节路径。

    有标题路径时只取最后一级（“第3章 > 3.2 预算风险” → “3.2 预算风险”），
    避免引用卡片被过长的层级撑开。法规类资料优先显示条目跨度（一个块常常
    覆盖好几条）；都没有页码的资料（网页、表格）只显示章节；连章节都没有时
    退回片段序号——「第 3 段」至少能让用户回原文核对，而「正文」等于没给位置。
    """
    parts = [
        part
        for part in (_page_label(chunk), _article_span(chunk) or _section_label(chunk))
        if part
    ]
    if parts:
        return " · ".join(parts)
    ordinal = getattr(chunk, "ordinal", None)
    if ordinal is not None:
        return f"第 {ordinal + 1} 段"
    return "正文"


def _article_span(chunk: Chunk) -> str:
    """块内覆盖的条文范围：命中一条就报条号，跨多条报首尾。

    只写块首标题时，回答里讲第二十五条也会被标成第二十四条——用户回原文
    核对时找错地方，比不给位置更糟。
    """
    text = getattr(chunk, "text", "") or ""
    found: list[str] = []
    for match in _ARTICLE_IN_TEXT.finditer(text):
        value = match.group(0).replace(" ", "")
        if value not in found:
            found.append(value)
    if not found:
        return ""
    if len(found) == 1:
        return found[0]
    return f"{found[0]}~{found[-1]}"


def _page_label(chunk: Chunk) -> str:
    start = chunk.page_start
    if start is None:
        return ""
    end = chunk.page_end
    if end is not None and end != start:
        return f"第 {start}–{end} 页"
    return f"第 {start} 页"


def _section_label(chunk: Chunk) -> str:
    if not chunk.heading_path:
        return ""
    return chunk.heading_path.split(" > ")[-1].strip()[:40]
