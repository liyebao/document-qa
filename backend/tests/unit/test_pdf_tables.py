"""单元测试：PDF 表格识别与还原。"""

from app.services.parsers.pdf import _blocks_from_page

_TABLE_PAGE_1 = """第五章　参会企业
企业名称        招聘岗位      需求人数
深圳某某科技    后端开发      3
广州某某信息    算法工程师    2
"""

_TABLE_PAGE_2 = """广州某某信息    前端开发      1
东莞某某实业    测试工程师    4
"""

_PROSE_PAGE = """本章说明参会企业与岗位需求的对应关系。
企业提交需求后由学校统一汇总，学生按岗位投递简历。
"""


def test_pdf_table_region_becomes_table_block():
    blocks = _blocks_from_page(_TABLE_PAGE_1, 1, [], {})
    tables = [block for block in blocks if block.kind == "table"]
    assert len(tables) == 1
    assert tables[0].text.startswith("| 企业名称 | 招聘岗位 | 需求人数 |")
    assert "深圳某某科技" in tables[0].text
    assert tables[0].heading_path == "第五章　参会企业"


def test_pdf_cross_page_table_repeats_header():
    state: dict[str, object] = {}
    first = _blocks_from_page(_TABLE_PAGE_1, 1, [], state)
    assert first, "第一页应解析出内容"
    second = _blocks_from_page(_TABLE_PAGE_2, 2, [], state)
    tables = [block for block in second if block.kind == "table"]
    assert len(tables) == 1
    # 第二页原文没有表头，缝合后应补上第一页的表头。
    assert tables[0].text.startswith("| 企业名称 | 招聘岗位 | 需求人数 |")
    assert "东莞某某实业" in tables[0].text


def test_pdf_prose_is_not_treated_as_table():
    state: dict[str, object] = {}
    blocks = _blocks_from_page(_PROSE_PAGE, 1, [], state)
    assert [block for block in blocks if block.kind == "table"] == []
    assert "参会企业" in blocks[0].text
    assert "header" not in state


def test_pdf_new_page_table_header_is_not_duplicated():
    state: dict[str, object] = {}
    _blocks_from_page(_TABLE_PAGE_1, 1, [], state)
    next_page = """岗位名称    学历要求      薪资范围
运维工程师  本科          8k-12k
"""
    blocks = _blocks_from_page(next_page, 2, [], state)
    tables = [block for block in blocks if block.kind == "table"]
    assert len(tables) == 1
    assert tables[0].text.startswith("| 岗位名称 | 学历要求 | 薪资范围 |")
    assert "企业名称" not in tables[0].text
