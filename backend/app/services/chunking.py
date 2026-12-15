"""切片：标题层级、表格行、重叠与面包屑。"""

import hashlib
import re
from dataclasses import dataclass

from app.services.parsers.base import TextBlock

_SENTENCE_BOUNDARY = re.compile(r"(?<=[。！？!?；;\n])")
_CJK = re.compile(r"[\u4e00-\u9fff]")
_LATIN_WORD = re.compile(r"[A-Za-z0-9_]+")
_TABLE_LINE = re.compile(r"^\|.*\|$")
_TABLE_SEPARATOR = re.compile(r"^\|[\s:|-]+\|$")


@dataclass(frozen=True)
class ChunkData:
    text: str
    search_text: str
    heading_path: str
    page_start: int | None
    page_end: int | None
    ordinal: int
    fingerprint: str


def estimate_tokens(text: str) -> int:
    """粗略 token 估算：中文按字计，英文按词计，标点按半个计。"""
    cjk = len(_CJK.findall(text))
    latin = len(_LATIN_WORD.findall(text))
    punctuation = len(re.findall(r"[，。；：！？、,.;:!?]", text))
    return cjk + latin + punctuation // 2


def _slice_by_token_budget(text: str, target_tokens: int) -> list[str]:
    """按估算 token 数切片，而不是把 target_tokens 直接当字符数用。

    中英文混排时字符数与 token 数比例不同；用当前文本的比例换算切分步长，
    避免英文长句被切得比目标短 5–6 倍。
    """
    total = estimate_tokens(text)
    if total <= target_tokens:
        return [text]
    step = max(1, int(len(text) * target_tokens / max(total, 1)))
    pieces = []
    for index in range(0, len(text), step):
        piece = text[index : index + step].strip()
        if piece:
            pieces.append(piece)
    return pieces


def _is_table_text(text: str) -> bool:
    """判断一段文本是不是 Markdown 表格（解析器没标 kind 时的兜底）。"""

    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if len(lines) < 3:
        return False
    if not all(_TABLE_LINE.match(line) for line in lines):
        return False
    return any(_TABLE_SEPARATOR.match(line) for line in lines[:2])


def _split_table_text(text: str, target_tokens: int) -> list[str]:
    """按行切表格，并把表头复制进每一片。

    表格一旦按句子/字符切，行会被劈成两半、表头只留在第一片，模型拿到
    ``| DMC-1000 | 24000 | 20 | 40 |`` 这种没有列名的碎片就只能瞎猜。
    所以这里只允许在行边界切开，且每片都重新带上表头与分隔行。
    """

    lines = [line for line in text.splitlines() if line.strip()]
    if len(lines) < 3 or not _TABLE_SEPARATOR.match(lines[1].strip()):
        return _split_long_text(text, target_tokens)

    header, separator, body = lines[0], lines[1], lines[2:]
    header_tokens = estimate_tokens(header) + estimate_tokens(separator)

    pieces: list[str] = []
    current: list[str] = []
    current_tokens = header_tokens
    for row in body:
        row_tokens = estimate_tokens(row)
        if current and current_tokens + row_tokens > target_tokens:
            pieces.append("\n".join([header, separator, *current]))
            current = []
            current_tokens = header_tokens
        current.append(row)
        current_tokens += row_tokens
    if current:
        pieces.append("\n".join([header, separator, *current]))
    return pieces or [text]


def _split_long_text(text: str, target_tokens: int) -> list[str]:
    if estimate_tokens(text) <= target_tokens:
        return [text]

    pieces: list[str] = []
    current = ""
    for sentence in _SENTENCE_BOUNDARY.split(text):
        if not sentence:
            continue
        if estimate_tokens(current) + estimate_tokens(sentence) > target_tokens and current:
            pieces.append(current.strip())
            current = ""
        if estimate_tokens(sentence) > target_tokens:
            pieces.extend(_slice_by_token_budget(sentence, target_tokens))
            continue
        current += sentence
    if current.strip():
        pieces.append(current.strip())
    return [piece for piece in pieces if piece]


def _tail_text(text: str, max_tokens: int) -> str:
    tail: list[str] = []
    total = 0
    for sentence in reversed([item for item in _SENTENCE_BOUNDARY.split(text) if item.strip()]):
        tokens = estimate_tokens(sentence)
        if total + tokens > max_tokens:
            break
        tail.insert(0, sentence)
        total += tokens
    return "".join(tail).strip()


def _buffer_tokens(blocks: list[TextBlock]) -> int:
    return sum(estimate_tokens(block.text) for block in blocks)


def _breadcrumb(
    document_title: str, heading_path: str, pages: list[int]
) -> str:
    """检索用的元数据面包屑：文档 → 章节 → 页码。

    只把正文送进向量时，「违约金按 0.5%/日 计算」这种句子离开原文就失去
    归属；带上文档名与完整章节路径后，向量能聚到同一主题，BM25 也能靠
    「第 05 章」「安全与权限」这些头部词命中。
    """

    parts: list[str] = []
    if document_title:
        parts.append(f"【文档】{document_title}")
    if heading_path:
        parts.append(f"【章节】{heading_path}")
    if pages:
        start, end = min(pages), max(pages)
        label = str(start) if start == end else f"{start}–{end}"
        parts.append(f"【位置】第 {label} 页")
    return "｜".join(parts)


def _leaf_heading(heading_path: str) -> str:
    """章节路径的最后一级：切片里只标当前小节名，避免整条路径反复出现。"""
    parts = [part.strip() for part in (heading_path or "").split(">") if part.strip()]
    return parts[-1] if parts else ""


_ARTICLE_HEADING = re.compile(r"^第\s*[〇零一二三四五六七八九十百千0-9]+\s*条")
_STRUCTURE_HEADING = re.compile(r"^第\s*[〇零一二三四五六七八九十百千0-9]+\s*(章|节|篇|部分)")


def _structural_key(heading_path: str) -> str:
    """章节路径里最近一个「章/节/条」级标题，用来决定要不要切块。

    条内分项（``（三）……``）也会进 heading_path，但它不是独立知识点：
    在这里切开会让同一条被劈成两块，前半截列到（二）、后半截从（三）开始，
    于是「第三十三条是什么」和「第1和第33条是什么」两个问法看到的内容不一样。
    """
    parts = [part.strip() for part in (heading_path or "").split(">") if part.strip()]
    for part in reversed(parts):
        if _ARTICLE_HEADING.match(part) or _STRUCTURE_HEADING.match(part):
            return part
    return parts[-1] if parts else ""


def _make_chunk(
    blocks: list[TextBlock], ordinal: int, *, document_title: str = ""
) -> ChunkData:
    # 标题必须进正文：只放在 heading_path 里时，合并后的块看不到小节名，
    # 模型就答不出「第三个误解」这类按小节指代的问题。
    parts: list[str] = []
    previous_heading = ""
    for block in blocks:
        body = block.text.strip()
        if not body:
            continue
        leaf = _leaf_heading(block.heading_path)
        # 正文自己就以小节名开头时（Markdown 标题被保留成段落），不再重复加标记。
        already_labelled = bool(leaf) and (body.startswith(leaf) or leaf in body[:40])
        if leaf and leaf != previous_heading and not already_labelled:
            parts.append(f"【{leaf}】")
            previous_heading = leaf
        parts.append(body)
    text = "\n\n".join(parts).strip()
    heading_path = next(
        (block.heading_path for block in blocks if block.heading_path), ""
    )
    pages = [block.page for block in blocks if block.page is not None]
    if document_title:
        breadcrumb = _breadcrumb(
            document_title,
            heading_path,
            pages,
        )
        # search_text 只用于检索；text 保持原文，引用快照与答案都以它为准。
        search_text = f"{breadcrumb}\n{text}" if breadcrumb else text
    else:
        search_text = f"{heading_path}\n{text}".strip() if heading_path else text
    return ChunkData(
        text=text,
        search_text=search_text,
        heading_path=heading_path,
        page_start=min(pages) if pages else None,
        page_end=max(pages) if pages else None,
        ordinal=ordinal,
        fingerprint=hashlib.sha256(text.encode("utf-8")).hexdigest(),
    )


def chunk_blocks(
    blocks: list[TextBlock],
    *,
    target_tokens: int = 800,
    min_tokens: int = 600,
    overlap_tokens: int = 80,
    heading_split_tokens: int | None = None,
    document_title: str = "",
) -> list[ChunkData]:
    """沿标题、段落和句子边界切片，保留来源元数据与少量重叠。

    ``heading_split_tokens`` 用于按页组织的文档（如幻灯片）：只要标题变了就切
    新块，不必等缓冲区攒到 ``min_tokens``，避免一页一个知识点被拼进同一块。
    ``document_title`` 会写进每块的检索面包屑（文档名 + 章节路径 + 页码），
    让脱离原文的片段仍然带着归属。
    """
    heading_threshold = min_tokens if heading_split_tokens is None else heading_split_tokens
    expanded: list[TextBlock] = []
    for block in blocks:
        text = block.text.strip()
        if not text:
            continue
        is_table = block.kind == "table" or _is_table_text(text)
        pieces = (
            _split_table_text(text, target_tokens)
            if is_table
            else _split_long_text(text, target_tokens)
        )
        for piece in pieces:
            expanded.append(
                TextBlock(
                    text=piece,
                    page=block.page,
                    heading_path=block.heading_path,
                    kind="table" if is_table else block.kind,
                )
            )

    chunks: list[ChunkData] = []
    buffer: list[TextBlock] = []

    for block in expanded:
        if buffer:
            heading_changed = (
                block.heading_path
                and buffer[-1].heading_path
                and block.heading_path != buffer[-1].heading_path
            )
            structural_change = heading_changed and _structural_key(
                block.heading_path
            ) != _structural_key(buffer[-1].heading_path)
            # 完整段落在页末结束时就地切分，避免引用带上无关页。
            # 跨页断句仍保留上下文，同标题的幻灯片也按页分开。
            previous = buffer[-1]
            page_break = (
                previous.page is not None
                and block.page is not None
                and previous.page != block.page
                and (
                    heading_threshold <= 0
                    or previous.kind == "table"
                    or previous.text.endswith(("。", "！", "？", ".", "!", "?"))
                )
            )
            # 幻灯片等按页组织的资料（阈值 0）任何标题变化都切；法律条文这类长文本
            # 只在条/章级变化时切，分项不切，保证同一条落在同一块里。
            if page_break or (
                heading_changed
                and _buffer_tokens(buffer) >= heading_threshold
                and (structural_change or heading_threshold <= 0)
            ):
                chunks.append(_make_chunk(buffer, len(chunks), document_title=document_title))
                buffer = []
            elif (
                buffer
                and _buffer_tokens(buffer) + estimate_tokens(block.text) > target_tokens
            ):
                chunks.append(_make_chunk(buffer, len(chunks), document_title=document_title))
                last = buffer[-1]
                # 表格重叠不能只截尾巴：少了表头的几行数据比没有更误导。
                tail = "" if last.kind == "table" else _tail_text(last.text, overlap_tokens)
                buffer = (
                    [TextBlock(text=tail, page=last.page, heading_path=last.heading_path)]
                    if tail
                    else []
                )
        buffer.append(block)

    if buffer and any(block.text.strip() for block in buffer):
        chunks.append(_make_chunk(buffer, len(chunks), document_title=document_title))

    return chunks
