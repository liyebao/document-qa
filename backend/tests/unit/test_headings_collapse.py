"""单元测试：标题层级折叠规则。"""

from app.services.parsers.headings import (
    collapse_repeated_text,
    heading_for,
    heading_path,
    push_heading,
)


def test_collapses_line_duplicated_twice() -> None:
    assert (
        collapse_repeated_text("第四章　财产的管理和使用第四章　财产的管理和使用")
        == "第四章　财产的管理和使用"
    )


def test_keeps_normal_line_untouched() -> None:
    assert collapse_repeated_text("第一条 为了规范基金会的组织和活动") == "第一条 为了规范基金会的组织和活动"
    # 长度是奇数、或前后两半不同，一律原样返回。
    assert collapse_repeated_text("短行") == "短行"
    assert collapse_repeated_text("abcdefghij") == "abcdefghij"


def test_inline_item_dropped_from_path_for_following_blocks() -> None:
    stack = [(1, "第三章　基金财产的管理和使用"), (2, "（五）将受益人及其利害关系人")]
    # 正文不是从这一分项开始：分项不能继续充当章节名。
    assert heading_path(stack, content="第四十三条 基金会的财产及其他合法收入") == "第三章　基金财产的管理和使用"
    # 正文确实从分项开始：保留完整路径。
    assert heading_path(stack, content="（五）将受益人及其利害关系人向基金会捐赠") == (
        "第三章　基金财产的管理和使用 > （五）将受益人及其利害关系人"
    )


def test_heading_path_without_content_keeps_old_shape() -> None:
    stack = [(1, "第一章　总则"), (2, "（一）适用范围")]
    assert heading_path(stack) == "第一章　总则 > （一）适用范围"


def test_inline_items_stay_siblings_instead_of_nesting() -> None:
    stack: list[tuple[int, str]] = []
    for line in ["第二章　设立", "（一）有规范的名称", "（二）有固定的住所", "（三）有合法的财产"]:
        heading = heading_for(line, stack)
        assert heading is not None
        push_heading(stack, *heading)
    assert heading_path(stack) == "第二章　设立 > （三）有合法的财产"
