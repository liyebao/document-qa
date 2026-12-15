"""单元测试：引用标记解析与落库。"""

from app.services.answering import _finalize_text, validate_citations


def test_validate_citations_keeps_valid_indices() -> None:
    cleaned, used = validate_citations("结论一[1]，结论二[2]，再次引用[1]。", total=2)
    assert used == [1, 2]
    assert "[1]" in cleaned
    assert "[2]" in cleaned


def test_validate_citations_removes_out_of_range_indices() -> None:
    cleaned, used = validate_citations("有依据的结论[1]，编造的来源[5]。", total=2)
    assert used == [1]
    assert "[5]" not in cleaned
    assert "编造的来源" in cleaned


def test_validate_citations_without_markers() -> None:
    cleaned, used = validate_citations("当前资料无法确认。", total=3)
    assert cleaned == "当前资料无法确认。"
    assert used == []


def test_validate_citations_without_candidates() -> None:
    """本轮没有任何候选片段时，任何编号都是编造的，必须全部剔除。"""
    cleaned, used = validate_citations("结论[1]，另一个结论[2]。", total=0)
    assert used == []
    assert "[1]" not in cleaned
    assert "[2]" not in cleaned
    assert "结论" in cleaned


def test_validate_citations_drops_only_invalid_indices() -> None:
    cleaned, used = validate_citations("有依据[1]，编造[9]，越界[0]。", total=1)
    assert used == [1]
    assert "[9]" not in cleaned
    assert "[0]" not in cleaned
    assert "[1]" in cleaned


def test_validate_citations_keeps_text_when_refusing_with_fake_citation() -> None:
    """拒答又带编造引用：编号剔除，拒答正文必须原样保留。"""
    cleaned, used = validate_citations("当前资料无法确认[3]。", total=2)
    assert used == []
    assert cleaned == "当前资料无法确认。"


def test_code_preserves_indentation_and_subscripts():
    code = "示例 `items[1]`\n```python\n    x = data[0]\n    y = data[2]\n```"
    assert validate_citations(code + "\n来源 [3]", 3) == (code + "\n来源 [3]", [3])
    assert _finalize_text(code + "\n来源 [3]", "示例", 3) == (code + "\n来源 [3]", [3], "completed")


def test_partial_answer_retains_citation_and_refusal_has_no_spurious_sources():
    partial = "一期预算为128万元 [1]。二期预算当前资料无法确认。"
    assert _finalize_text(partial, "预算分别是？", 1) == (partial, [1], "completed")
    for suffix in ["依据：\n- 一期预算是128万元 [1]", "以上信息来自当前资料集中的《预算》。"]:
        refusal = "当前资料无法确认设计师是谁。"
        assert _finalize_text(refusal + "\n\n" + suffix, "设计师是谁？", 1) == (
            refusal, [], "insufficient"
        )


def test_omitted_bullets_do_not_create_unused_citations():
    answer = "依据：\n" + "\n".join(f"- 内容 [{n}]" for n in range(1, 9))
    text, used, _ = _finalize_text(answer, "说明", 8)
    assert "[7]" not in text
    assert used == [1, 2, 3, 4, 5, 6]


def test_partial_refusal_does_not_cite_unrelated_files_for_absence():
    answer = "一期预算128万元 [1]。设计师无法确认。\n依据：\n- 预算 [1]。"
    extra = "\n- 其余资料涉及交接和培训，均未提及设计师 [2][3]。"
    assert _finalize_text(answer + extra, "预算和设计师分别是？", 3) == (
        answer, [1], "completed"
    )
    assert _finalize_text(answer + extra, "哪些资料未提及设计师？", 3)[1] == [1, 2, 3]
