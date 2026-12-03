"""单元测试：PPTX 表格提取。"""

from io import BytesIO

from pptx import Presentation
from pptx.util import Inches

from app.services.parsers.pptx import parse_pptx


def _presentation_with_table(rows: list[list[str]]) -> bytes:
    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[5])
    slide.shapes.title.text = "参会企业职位一览"
    shape = slide.shapes.add_table(
        rows=len(rows),
        cols=len(rows[0]),
        left=Inches(0.5),
        top=Inches(2),
        width=Inches(8),
        height=Inches(0.4) * len(rows),
    )
    for row_index, row in enumerate(rows):
        for column_index, cell in enumerate(row):
            shape.table.cell(row_index, column_index).text = cell
    buffer = BytesIO()
    presentation.save(buffer)
    return buffer.getvalue()


def test_pptx_table_with_header_becomes_markdown_table():
    data = _presentation_with_table(
        [
            ["企业名称", "招聘岗位", "需求人数"],
            ["深圳某某科技有限公司", "后端开发", "3"],
            ["广州某某信息技术有限公司", "算法工程师", "2"],
        ]
    )
    blocks = parse_pptx(data)
    tables = [block for block in blocks if block.kind == "table"]
    assert len(tables) == 1
    text = tables[0].text
    assert text.startswith("| 企业名称 | 招聘岗位 | 需求人数 |")
    assert "| --- |" in text
    assert "深圳某某科技有限公司" in text
    assert tables[0].heading_path == "参会企业职位一览"


def test_pptx_table_without_header_stays_flat_text():
    data = _presentation_with_table(
        [
            ["1", "2", "3"],
            ["4", "5", "6"],
        ]
    )
    blocks = parse_pptx(data)
    assert [block for block in blocks if block.kind == "table"] == []
    joined = "\n".join(block.text for block in blocks)
    assert "1 | 2 | 3" in joined


def test_pptx_long_table_repeats_header_per_chunk():
    rows = [["序号", "事项", "负责人"]] + [
        [str(index), f"第{index}项工作内容", f"负责人{index}"] for index in range(1, 61)
    ]
    blocks = parse_pptx(_presentation_with_table(rows))
    tables = [block for block in blocks if block.kind == "table"]
    assert len(tables) == 2
    for table in tables:
        assert table.text.startswith("| 序号 | 事项 | 负责人 |")
    assert "第60项工作内容" in tables[-1].text
