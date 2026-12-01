"""HTML 文档解析。

两条抽取路径，按结构完整度择优：

1. **DOM 顺序解析**（``blocks_from_html``，纯标准库）：保持文档顺序，用
   <h1>–<h6> 维护 ``heading_path``，表格整块转成 Markdown 表。结构信息最全，
   是默认主路径。
2. **trafilatura → Markdown → Markdown 分块器**：与网页导入共用同一套参数，
   正文去噪最干净，但输出是纯文本，标题层级与表名容易丢。

因此先跑 DOM；只有当 DOM 明显不如 trafilatura（字符数不到其一半）时才退回
Markdown 路径。解析完对比原始 ``<h1>``–``<h6>`` 标签数与解析出的标题数，
差值过大时打告警——这类「标题静默丢失」正是回答找不到章节的根因。

与「网页导入」的关系：上传 HTML 存的是原始 .html 文件，抓取时保留标记；
网页导入 ``POST /collections/{id}/documents/url`` 存的是抓取 + 抽取后的 .md。
两条路径解析入口不同（parse_html 处理本地文件，网页导入直接把正文写入 .md）。
"""

import logging
import re
from pathlib import Path

from app.services.parsers.base import ParseError, TextBlock
from app.services.parsers.html_text import (
    blocks_from_html,
    decode_html,
    extract_markdown,
)
from app.services.parsers.markdown import blocks_from_markdown_text

logger = logging.getLogger(__name__)

_HEADING_TAG = re.compile(r"<h[1-6][\s>]", re.IGNORECASE)


def _chars(blocks: list[TextBlock]) -> int:
    return sum(len(block.text) for block in blocks)


def _has_headings(blocks: list[TextBlock]) -> bool:
    return any(block.heading_path for block in blocks)


def _choose_blocks(
    dom_blocks: list[TextBlock], md_blocks: list[TextBlock]
) -> list[TextBlock]:
    if not dom_blocks:
        return md_blocks
    if not md_blocks:
        return dom_blocks
    dom_chars, md_chars = _chars(dom_blocks), _chars(md_blocks)
    # DOM 有标题层级时优先用它；只有正文量明显偏少（页面带导航/侧栏）才退回
    # trafilatura 的去噪结果。
    if _has_headings(dom_blocks) and dom_chars >= md_chars * 0.5:
        return dom_blocks
    return md_blocks if md_chars > dom_chars else dom_blocks


def parse_html(data: bytes | Path) -> list[TextBlock]:
    raw = data if isinstance(data, bytes) else Path(data).read_bytes()
    html = decode_html(raw)
    if not html.strip():
        raise ParseError("HTML 文件为空")

    dom_blocks = blocks_from_html(html)
    markdown = extract_markdown(html)
    md_blocks = blocks_from_markdown_text(markdown) if markdown.strip() else []
    blocks = _choose_blocks(dom_blocks, md_blocks)
    if not blocks:
        raise ParseError("未从 HTML 中提取到正文（可能是纯脚本渲染的页面）")

    tag_count = len(_HEADING_TAG.findall(html))
    if tag_count >= 3 and not _has_headings(blocks):
        logger.warning(
            "HTML 结构标题未识别：原始 <h1>-<h6> %d 个，解析结果标题全空；"
            "检索将无法按章节定位",
            tag_count,
        )
    return blocks
