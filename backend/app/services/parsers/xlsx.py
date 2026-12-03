"""Excel（XLSX）解析：逐表逐行读取，合并单元格按左上角值展开到整块。"""

from datetime import date, datetime
from io import BytesIO
from pathlib import Path

from openpyxl import load_workbook

from app.services.parsers.base import ParseError, TextBlock
from app.services.parsers.tables import MAX_COLUMNS, blocks_from_rows

# 只有非只读模式能读到合并区域；超过这个大小的表退回只读，避免整表载入内存。
MERGED_READ_LIMIT = 20 * 1024 * 1024


def _cell_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else f"{value:g}"
    if isinstance(value, datetime | date):
        return value.isoformat()
    return str(value)


def _apply_merged_cells(
    rows: list[tuple[int, list[str]]], merged_ranges: object
) -> None:
    """合并单元格只有左上角有值：铺到同一区域的其它行，逐行问答才对得上。

    只按真实的 merge range 填充，不做「空白就补上一行」的猜测——后者会把
    本来有跳格的数据列（如专业要求）错误填满。
    """
    by_row = {row_number: values for row_number, values in rows}
    for cell_range in merged_ranges:
        first = by_row.get(cell_range.min_row)
        if first is None:
            continue
        column = cell_range.min_col - 1
        if column < 0 or column >= len(first):
            continue
        value = first[column]
        if not value:
            continue
        for row_number in range(cell_range.min_row + 1, cell_range.max_row + 1):
            values = by_row.get(row_number)
            if values is None:
                continue
            for index in range(cell_range.min_col - 1, min(cell_range.max_col, len(values))):
                if not values[index]:
                    values[index] = value


def parse_xlsx(data: bytes | Path) -> list[TextBlock]:
    size = len(data) if isinstance(data, bytes) else Path(data).stat().st_size
    source = BytesIO(data) if isinstance(data, bytes) else data
    read_only = size > MERGED_READ_LIMIT
    try:
        workbook = load_workbook(source, data_only=True, read_only=read_only)
    except Exception as exc:  # noqa: BLE001
        raise ParseError("XLSX 文件损坏或格式不正确") from exc

    blocks: list[TextBlock] = []
    try:
        for sheet in workbook.worksheets:
            rows: list[tuple[int, list[str]]] = []
            for row_number, row in enumerate(sheet.iter_rows(values_only=True), start=1):
                values = [_cell_text(value) for value in row[:MAX_COLUMNS]]
                if any(values):
                    rows.append((row_number, values))
            if not read_only:
                _apply_merged_cells(rows, sheet.merged_cells.ranges)
            blocks.extend(
                blocks_from_rows(
                    [values for _, values in rows], heading_path=sheet.title
                )
            )
    finally:
        workbook.close()

    if not blocks:
        raise ParseError("未从 XLSX 中提取到文本内容")
    return blocks
