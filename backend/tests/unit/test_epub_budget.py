"""单元测试：EPUB 解析的大小与章节预算。"""

import io
import zipfile
from pathlib import Path

import pytest

from app.services.parsers import ParseError
from app.services.parsers import epub as epub_module
from app.services.parsers.epub import parse_epub
from app.services.rendering import render_epub

_CONTAINER = b"""<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>"""
_OPF = b"""<package><manifest><item id="c1" href="one.xhtml"/><item id="c2" href="two.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>"""
_CHAPTER = "<html><body><p>EPUB正文</p></body></html>".encode()


def _epub(entries: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    return buffer.getvalue()


def _valid_entries() -> dict[str, bytes]:
    return {
        "META-INF/container.xml": _CONTAINER,
        "OEBPS/content.opf": _OPF,
        "OEBPS/one.xhtml": _CHAPTER,
        "OEBPS/two.xhtml": _CHAPTER,
    }


@pytest.mark.parametrize("metadata_name", ["META-INF/container.xml", "OEBPS/content.opf"])
def test_parse_epub_applies_entry_budget_to_metadata(
    monkeypatch: pytest.MonkeyPatch, metadata_name: str
) -> None:
    entries = _valid_entries()
    entries[metadata_name] = b"x" * 1025
    monkeypatch.setattr(epub_module, "_MAX_ENTRY_BYTES", 1024)

    with pytest.raises(ParseError, match="过大"):
        parse_epub(_epub(entries))


def test_parse_epub_total_budget_includes_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    entries = _valid_entries()
    # 仅章节总量低于此阈值；加上 container/OPF 后必须超限。
    monkeypatch.setattr(
        epub_module,
        "_MAX_TOTAL_BYTES",
        len(_CONTAINER) + len(_OPF) + 2 * len(_CHAPTER) - 1,
    )

    with pytest.raises(ParseError, match="总大小超过上限"):
        parse_epub(_epub(entries))


def test_render_epub_rejects_oversized_chapter(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "bomb.epub"
    path.write_bytes(_epub({"OEBPS/chapter.xhtml": b"x" * 1025}))
    monkeypatch.setattr(epub_module, "_MAX_ENTRY_BYTES", 1024)

    with pytest.raises(ParseError, match="过大"):
        render_epub(path)


def test_render_epub_enforces_total_budget_across_chapters(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "bomb.epub"
    path.write_bytes(
        _epub({"OEBPS/one.xhtml": _CHAPTER, "OEBPS/two.xhtml": _CHAPTER})
    )
    monkeypatch.setattr(epub_module, "_MAX_TOTAL_BYTES", 2 * len(_CHAPTER) - 1)

    with pytest.raises(ParseError, match="总大小超过上限"):
        render_epub(path)


def test_render_epub_rejects_corrupt_archive(tmp_path: Path) -> None:
    path = tmp_path / "broken.epub"
    path.write_bytes(b"not a zip archive")

    with pytest.raises(ParseError, match="损坏|加密"):
        render_epub(path)


def test_render_epub_rejects_encrypted_chapter(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "encrypted.epub"
    path.write_bytes(_epub({"OEBPS/chapter.xhtml": _CHAPTER}))

    def encrypted_read(*_args: object) -> bytes:
        raise RuntimeError("File is encrypted, password required")

    monkeypatch.setattr(epub_module._UnzipBudget, "read", encrypted_read)

    with pytest.raises(ParseError, match="损坏|加密"):
        render_epub(path)


def test_render_epub_keeps_existing_text_output(tmp_path: Path) -> None:
    path = tmp_path / "book.epub"
    path.write_bytes(_epub({"OEBPS/chapter.xhtml": _CHAPTER}))

    rendered = render_epub(path)

    assert "EPUB正文" in rendered
    assert "<pre>" in rendered
