"""单元测试：XLSX 合并单元格按左上角值展开，稀疏列不被误填。"""

from io import BytesIO

from openpyxl import Workbook

from app.services.parsers.xlsx import parse_xlsx


def _workbook_bytes() -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["展位号", "用人单位名称", "专业要求"])
    sheet.append(["A01", "甲公司", "计算机"])
    sheet.append(["A02", "", ""])
    sheet.append(["A03", "", ""])
    # 只有 B2:B4 是合并单元格；C3/C4 是确实缺值，不能被填上。
    sheet.merge_cells("B2:B4")
    buffer = BytesIO()
    workbook.save(buffer)
    workbook.close()
    return buffer.getvalue()


def test_merged_cells_are_filled_row_by_row() -> None:
    blocks = parse_xlsx(_workbook_bytes())
    text = "\n".join(block.text for block in blocks)

    assert text.count("甲公司") == 3
    assert "| A02 | 甲公司 | |" in text
    assert "| A03 | 甲公司 | |" in text


def test_unmerged_blank_cells_stay_blank() -> None:
    blocks = parse_xlsx(_workbook_bytes())
    text = "\n".join(block.text for block in blocks)
    # 专业要求 只有第一行有值，后续空白不是合并，不能被上一行覆盖。
    assert "计算机" in text
    assert text.count("计算机") == 1
