"""PDF 解析：文本层、分页与表格。"""

import re
from io import BytesIO
from pathlib import Path

from pypdf import PdfReader

from app.services.parsers.base import ParseError, TextBlock, normalize_text
from app.services.parsers.headings import (
    collapse_article_prefix,
    collapse_repeated_text,
    is_inline_heading,
    push_heading,
)
from app.services.parsers.headings import heading_for as _heading_for
from app.services.parsers.headings import heading_path as _heading_path
from app.services.parsers.tables import blocks_from_rows

_PAGE_NUMBER = re.compile(r"^[-—–\s]*\d{1,4}[-—–\s]*$")
_PAGE_NUMBER_CN = re.compile(r"^第\s*\d+\s*页(?:\s*[/／]\s*共\s*\d+\s*页)?$")
# 打印/保存网页得到的 PDF，每页页眉是「日期 + 站点标题」、页脚是「URL + 页码」。
# 页脚页码会变，所以按去掉尾部页码后的文本统计重复，跨页出现才删。
_TRAILING_PAGE_MARK = re.compile(r"[\s　]+\d{1,2}\s*[/／-]\s*\d{1,2}$")
# 政府网页 PDF 会把「【第三十五条　理事长……】」这类目录锚点重复写进正文，
# 它和真正的条标题同文，留着会让同一句话在块里出现两遍。
_PAGE_ANCHOR = re.compile(r"^【\s*第\s*[〇零一二三四五六七八九十百千0-9]+\s*条[^】]*】$")
# PDF 抽出的表格是「用两个以上空格对齐的列」，没有真正的表格结构。
_COLUMN_SPLIT = re.compile(r"\s{2,}")
_TABLE_MIN_ROWS = 2
_TABLE_MIN_COLS = 3
_TABLE_CELL_MAX = 30
_HEADER_CELL_MAX = 10


def _table_rows(
    lines: list[str], start: int
) -> tuple[list[list[str]], int] | None:
    """从 ``start`` 起识别一个表格区域（连续多行、至少三列）。

    PDF 没有表格结构，只能靠对齐空格判断：列数不足、单元格过长或出现空行
    就当作普通正文，宁可漏判也不要把一句话切成表格。
    """
    rows: list[list[str]] = []
    index = start
    while index < len(lines):
        line = lines[index].strip()
        if not line:
            break
        cells = [cell for cell in (part.strip() for part in _COLUMN_SPLIT.split(line)) if cell]
        if len(cells) < _TABLE_MIN_COLS or any(len(cell) > _TABLE_CELL_MAX for cell in cells):
            break
        rows.append(cells)
        index += 1
    if len(rows) < _TABLE_MIN_ROWS:
        return None
    return rows, index


def _looks_like_header(row: list[str]) -> bool:
    filled = [cell for cell in row if cell]
    if len(filled) < 2:
        return False
    if any(len(cell) > _HEADER_CELL_MAX for cell in filled):
        return False
    return not any(cell.replace(".", "").replace("%", "").isdigit() for cell in filled)


def _line_key(line: str) -> str:
    """去掉尾部页码后的行文本，用来判断「这行是不是每页都出现」。"""
    return _TRAILING_PAGE_MARK.sub("", line.strip()).strip()


def _repeated_line_keys(pages: list[list[str]]) -> set[str]:
    """跨页重复出现的短行 = 页眉页脚，返回它们的归一化文本。

    只在三页以上才启用：两页文档里同一行出现两次很可能就是正文。
    """
    if len(pages) < 3:
        return set()
    counts: dict[str, int] = {}
    for lines in pages:
        for key in {_line_key(line) for line in lines if line.strip()}:
            counts[key] = counts.get(key, 0) + 1
    threshold = max(3, int(len(pages) * 0.4))
    return {key for key, count in counts.items() if count >= threshold and len(key) <= 120}


def _clean_page_lines(lines: list[str], repeated: set[str]) -> list[str]:
    """去掉跨页重复的页眉页脚和重复的目录锚点行。"""
    return [
        line
        for line in lines
        if not _PAGE_ANCHOR.match(line.strip()) and _line_key(line) not in repeated
    ]


def _blocks_from_page(
    text: str | list[str],
    page_number: int,
    stack: list[tuple[int, str]],
    table_state: dict[str, object] | None = None,
) -> list[TextBlock]:
    """把一页文本按标题边界切成多个块，标题路径写在块上。

    ``stack`` 跨页复用：章节标题只在出现的那一页写入，后续页的正文
    仍然继承该标题路径。``table_state`` 也跨页复用，用来把上一页表尾的
    表头带到下一页继续的表体上（跨页表格缝合）。
    """
    raw_lines = text if isinstance(text, list) else text.split("\n")
    lines = [
        collapse_article_prefix(collapse_repeated_text(line)) for line in raw_lines
    ]
    non_empty = [index for index, line in enumerate(lines) if line.strip()]
    edge_lines = set(non_empty[:2] + non_empty[-2:])
    blocks: list[TextBlock] = []
    buffer: list[str] = []
    state = table_state if table_state is not None else {}
    ends_with_table = False

    def flush() -> None:
        content = normalize_text("\n".join(buffer))
        if content:
            blocks.append(
                TextBlock(
                    text=content, page=page_number, heading_path=_heading_path(stack, content=content)
                )
            )
        buffer.clear()

    index = 0
    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        if not stripped:
            flush()
            # 空行不清除 table_state：表格后常跟一个空行，下一页仍是同一张表的延续。
            index += 1
            continue
        # 页眉页脚纯页码：只过滤页面首尾两行，避免误删正文表格里的数字。
        if index in edge_lines and (
            _PAGE_NUMBER.match(stripped) or _PAGE_NUMBER_CN.match(stripped)
        ):
            index += 1
            continue
        heading = _heading_for(stripped, stack)
        if heading is not None:
            flush()
            ends_with_table = False
            push_heading(stack, *heading)
            # 条内分项「（一）……」既是层级也是正文，丢掉会只剩后半句。
            if is_inline_heading(stripped):
                buffer.append(stripped)
            index += 1
            continue

        table = _table_rows(lines, index)
        if table is not None:
            rows, next_index = table
            flush()
            width = max(len(row) for row in rows)
            padded = [row + [""] * (width - len(row)) for row in rows]
            carry_header = state.get("header")
            carry_columns = state.get("columns")
            header: list[str] | None = None
            if isinstance(carry_header, list) and carry_columns == width:
                if not _looks_like_header(padded[0]):
                    # 上一页的表体延续到本页：把表头补回来，切片时每片都有表头。
                    header = list(carry_header)
            table_blocks = blocks_from_rows(
                [header, *padded] if header else padded,
                heading_path=_heading_path(stack),
            )
            blocks.extend(
                TextBlock(text=block.text, page=page_number, heading_path=block.heading_path, kind=block.kind)
                for block in table_blocks
            )
            state["header"] = (header or padded[0])
            state["columns"] = width
            ends_with_table = True
            index = next_index
            continue

        ends_with_table = False
        buffer.append(stripped)
        index += 1

    flush()
    if not ends_with_table:
        state.pop("header", None)
        state.pop("columns", None)
    return blocks


def _despace_sparse_text(text: str) -> str:
    """逐字定位的 PDF 会把 "abuse" 拆成 "a b u s e"、把中文拆成 "滥 用"。

    这类文本按空格切分后单字符占绝大多数，检索既命中不到原词，模型也数不清编号。
    只在单字符占多数时（逐字排版的扫描/转换件）才合并空格，正常 PDF 不受影响。
    """
    tokens = text.split()
    if not tokens:
        return text
    singles = sum(1 for token in tokens if len(token) == 1)
    if singles / len(tokens) < 0.4:
        return text
    text = re.sub(r"(?<=[\u4e00-\u9fff])[ \t]+(?=[\u4e00-\u9fff])", "", text)
    text = re.sub(r"(?<=[A-Za-z0-9])[ \t]+(?=[A-Za-z0-9])", "", text)
    text = re.sub(r"[ \t]+(?=[，。；：、！？）》」”])", "", text)
    text = re.sub(r"(?<=[（《「“])[ \t]+", "", text)
    return text


def parse_pdf(data: bytes | Path) -> list[TextBlock]:
    try:
        reader = PdfReader(BytesIO(data) if isinstance(data, bytes) else data)
    except Exception as exc:  # noqa: BLE001
        raise ParseError("PDF 文件损坏或格式不正确") from exc

    blocks: list[TextBlock] = []
    heading_stack: list[tuple[int, str]] = []
    table_state: dict[str, object] = {}
    pages: list[list[str]] = []
    for page_number, page in enumerate(reader.pages, start=1):
        try:
            text = page.extract_text() or ""
        except Exception as exc:  # noqa: BLE001
            raise ParseError(f"PDF 第 {page_number} 页文本提取失败") from exc
        if not text:
            pages.append([])
            continue
        pages.append(_despace_sparse_text(text).split("\n"))

    # 先扫一遍全篇统计重复行（页眉页脚），再逐页解析：只看单页无法判断哪行是页眉。
    repeated = _repeated_line_keys(pages)
    for page_number, lines in enumerate(pages, start=1):
        if not lines:
            continue
        kept = _clean_page_lines(lines, repeated)
        if not any(line.strip() for line in kept):
            continue
        blocks.extend(
            _blocks_from_page(kept, page_number, heading_stack, table_state)
        )

    if not blocks:
        raise ParseError("未从 PDF 中提取到文本，可能是扫描件或空文件")
    return blocks
