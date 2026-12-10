"""单元测试：引用标记解析与落库。"""

from app.services.answering import validate_citations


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
