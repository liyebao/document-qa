"""单元测试：CSV 预览的流式读取与各项上限。"""

import time
from pathlib import Path

import pytest

from app.services.parsers.base import ParseError
from app.services.rendering import (
    _MAX_COLUMNS,
    _MAX_FIELD_CHARS,
    _MAX_ROWS,
    render_csv,
)


def _write(tmp_path: Path, name: str, content: str, encoding: str = "utf-8") -> Path:
    path = tmp_path / name
    path.write_bytes(content.encode(encoding))
    return path


def test_render_csv_renders_header_and_rows(tmp_path: Path) -> None:
    path = _write(tmp_path, "basic.csv", "姓名,金额\n甲,100\n乙,200\n")

    html = render_csv(path)

    assert "<th>姓名</th>" in html
    assert "<td>甲</td>" in html
    assert "仅显示前" not in html


def test_render_csv_stops_after_row_limit(tmp_path: Path) -> None:
    rows = "\n".join(f"行{i},值{i}" for i in range(_MAX_ROWS + 50))
    path = _write(tmp_path, "long.csv", f"序号,内容\n{rows}\n")

    html = render_csv(path)

    assert f"仅显示前 {_MAX_ROWS} 行" in html
    # 表头占一行，所以最后一条被渲染的数据行是 行798。
    assert f"行{_MAX_ROWS - 2}" in html
    assert f"行{_MAX_ROWS - 1}" not in html


def test_render_csv_handles_many_short_rows_quickly(tmp_path: Path) -> None:
    """5 万行极短行：流式读取只缓存前 800 行，不应把整份文件解码进内存。"""
    rows = "\n".join("a,b" for _ in range(50_000))
    path = _write(tmp_path, "many.csv", f"甲,乙\n{rows}\n")

    started = time.monotonic()
    html = render_csv(path)
    elapsed = time.monotonic() - started

    assert f"仅显示前 {_MAX_ROWS} 行" in html
    assert elapsed < 5.0


def test_render_csv_truncates_too_many_columns(tmp_path: Path) -> None:
    header = ",".join(f"列{i}" for i in range(_MAX_COLUMNS + 10))
    row = ",".join(f"值{i}" for i in range(_MAX_COLUMNS + 10))
    path = _write(tmp_path, "wide.csv", f"{header}\n{row}\n")

    html = render_csv(path)

    assert f"共 {_MAX_COLUMNS + 10} 列" in html
    assert f"仅显示前 {_MAX_COLUMNS} 列" in html
    assert f"值{_MAX_COLUMNS}" not in html


def test_render_csv_truncates_oversized_field(tmp_path: Path) -> None:
    path = _write(tmp_path, "big_cell.csv", f"内容\n{'甲' * (_MAX_FIELD_CHARS + 100)}\n")

    html = render_csv(path)

    assert "…" in html
    assert "甲" * (_MAX_FIELD_CHARS + 1) not in html


def test_render_csv_reads_gb18030(tmp_path: Path) -> None:
    path = _write(tmp_path, "gb.csv", "姓名,城市\n张三,北京\n", encoding="gb18030")

    html = render_csv(path)

    assert "张三" in html
    assert "北京" in html


def test_render_csv_rejects_unknown_encoding(tmp_path: Path) -> None:
    path = tmp_path / "broken.csv"
    path.write_bytes(b"\xff\xfe\x00\x00\xff\xff")

    with pytest.raises(ParseError) as exc:
        render_csv(path)

    assert "编码" in str(exc.value)


def test_render_csv_returns_empty_marker_for_empty_file(tmp_path: Path) -> None:
    path = _write(tmp_path, "empty.csv", "")

    assert "（空文件）" in render_csv(path)


def test_render_csv_survives_unclosed_quote(tmp_path: Path) -> None:
    path = _write(tmp_path, "quote.csv", '姓名,备注\n甲,"没有收尾的引号\n')

    html = render_csv(path)

    assert "<th>姓名</th>" in html
    assert "没有收尾的引号" in html
