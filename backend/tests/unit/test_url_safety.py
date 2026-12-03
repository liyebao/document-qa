"""单元测试：URL 抓取的内网地址拦截。"""

import ipaddress
import socket

import httpx
import pytest

from app.core.errors import AppError
from app.services.sources import build_markdown_filename, validate_url
from app.services.sources import url as url_module
from app.services.sources.url import _is_public_ip, fetch_page


def _dns_info(address: str, port: int) -> tuple[int, int, int, str, tuple[str, int]]:
    family = socket.AF_INET6 if ":" in address else socket.AF_INET
    return family, socket.SOCK_STREAM, 6, "", (address, port)


_ARTICLE_BODY = "统一开放的交通运输市场是有效衔接供需、促进国民经济循环畅通的重要基础。" * 8

def test_validate_url_rejects_non_http_schemes() -> None:
    for url in ("file:///etc/passwd", "ftp://example.com/a", "javascript:alert(1)"):
        with pytest.raises(AppError) as exc:
            validate_url(url)
        assert exc.value.code == "INVALID_URL"


def test_validate_url_rejects_local_and_private_hosts() -> None:
    for url in (
        "http://localhost/a",
        "http://127.0.0.1/a",
        "http://10.0.0.5/a",
        "http://192.168.1.10:8080/a",
        "http://169.254.169.254/latest/meta-data",
        "http://[::1]/a",
    ):
        with pytest.raises(AppError) as exc:
            validate_url(url)
        assert exc.value.code in {"URL_FORBIDDEN", "INVALID_URL"}


def test_validate_url_rejects_userinfo() -> None:
    with pytest.raises(AppError) as exc:
        validate_url("http://user:secret@example.com/a")
    assert exc.value.code == "INVALID_URL"


def test_build_markdown_filename_strips_path_characters() -> None:
    assert build_markdown_filename("报告/2026:预算") == "报告 2026 预算.md"
    assert build_markdown_filename("") == "网页.md"


def test_cgnat_and_reserved_addresses_are_not_public() -> None:
    for value in ("100.64.0.1", "198.18.0.1", "169.254.169.254", "::ffff:127.0.0.1"):
        assert not _is_public_ip(ipaddress.ip_address(value))


def test_public_address_is_allowed() -> None:
    assert _is_public_ip(ipaddress.ip_address("8.8.8.8"))


def test_fetch_pins_validated_ip_and_preserves_host_and_sni(monkeypatch: pytest.MonkeyPatch) -> None:
    dns_calls: list[str] = []

    def fake_dns(hostname: str, port: int, *, type: int) -> list[object]:
        dns_calls.append(hostname)
        # 第二次解析若发生就会变成内网地址，模拟 DNS rebinding。
        address = "93.184.216.34" if len(dns_calls) == 1 else "127.0.0.1"
        return [_dns_info(address, port)]

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "93.184.216.34"
        assert request.headers["host"] == "example.com:8443"
        assert request.extensions["sni_hostname"] == "example.com"
        assert request.url.path == "/report"
        return httpx.Response(200, text="<html><body><p>报告正文</p></body></html>")

    real_client = httpx.Client

    def client_with_mock_transport(**kwargs: object) -> httpx.Client:
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(**kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", fake_dns)
    monkeypatch.setattr(url_module.httpx, "Client", client_with_mock_transport)
    monkeypatch.setattr(url_module.trafilatura, "extract", lambda *_args, **_kwargs: _ARTICLE_BODY)

    page = fetch_page("https://example.com:8443/report")

    assert page.content == _ARTICLE_BODY
    assert page.final_url == "https://example.com:8443/report"
    assert dns_calls == ["example.com"]


def test_fetch_tries_other_validated_addresses_after_connect_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dns_calls: list[str] = []
    seen: list[str] = []

    def fake_dns(hostname: str, port: int, *, type: int) -> list[object]:
        dns_calls.append(hostname)
        return [_dns_info("93.184.216.34", port), _dns_info("8.8.8.8", port)]

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.host)
        if request.url.host == "93.184.216.34":
            raise httpx.ConnectError("first address is unreachable", request=request)
        return httpx.Response(200, text="<html><body><p>备用地址正文</p></body></html>")

    real_client = httpx.Client

    def client_with_mock_transport(**kwargs: object) -> httpx.Client:
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(**kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", fake_dns)
    monkeypatch.setattr(url_module.httpx, "Client", client_with_mock_transport)
    monkeypatch.setattr(url_module.trafilatura, "extract", lambda *_args, **_kwargs: _ARTICLE_BODY)

    page = fetch_page("https://example.com/report")

    assert page.content == _ARTICLE_BODY
    assert seen == ["93.184.216.34", "8.8.8.8"]
    assert dns_calls == ["example.com"]


def test_fetch_uses_idna_ascii_for_host_and_sni(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_dns(_hostname: str, port: int, *, type: int) -> list[object]:
        return [_dns_info("93.184.216.34", port)]

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["host"] == "xn--bcher-kva.example"
        assert request.extensions["sni_hostname"] == "xn--bcher-kva.example"
        return httpx.Response(200, text="<html><body><p>国际化域名正文</p></body></html>")

    real_client = httpx.Client

    def client_with_mock_transport(**kwargs: object) -> httpx.Client:
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(**kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", fake_dns)
    monkeypatch.setattr(url_module.httpx, "Client", client_with_mock_transport)
    monkeypatch.setattr(url_module.trafilatura, "extract", lambda *_args, **_kwargs: _ARTICLE_BODY)

    page = fetch_page("https://bücher.example/report")

    assert page.content == _ARTICLE_BODY


def test_fetch_repins_and_revalidates_every_redirect(monkeypatch: pytest.MonkeyPatch) -> None:
    dns_calls: list[str] = []
    seen: list[tuple[str, str, str | None]] = []

    def fake_dns(hostname: str, port: int, *, type: int) -> list[object]:
        dns_calls.append(hostname)
        address = {"one.example": "93.184.216.34", "two.example": "8.8.8.8"}[hostname]
        return [_dns_info(address, port)]

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.host, request.headers["host"], request.extensions.get("sni_hostname")))
        if len(seen) == 1:
            return httpx.Response(302, headers={"location": "https://two.example/next"})
        return httpx.Response(200, text="<html><body><p>第二跳正文</p></body></html>")

    real_client = httpx.Client

    def client_with_mock_transport(**kwargs: object) -> httpx.Client:
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(**kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", fake_dns)
    monkeypatch.setattr(url_module.httpx, "Client", client_with_mock_transport)
    monkeypatch.setattr(url_module.trafilatura, "extract", lambda *_args, **_kwargs: _ARTICLE_BODY)

    page = fetch_page("https://one.example/start")

    assert page.final_url == "https://two.example/next"
    assert dns_calls == ["one.example", "two.example"]
    assert seen == [
        ("93.184.216.34", "one.example", "one.example"),
        ("8.8.8.8", "two.example", "two.example"),
    ]


def test_redirect_to_private_address_is_rejected_before_request(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    def fake_dns(hostname: str, port: int, *, type: int) -> list[object]:
        address = "93.184.216.34" if hostname == "one.example" else "127.0.0.1"
        return [_dns_info(address, port)]

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(302, headers={"location": "http://two.example/private"})
        return httpx.Response(200, text="不应访问")

    real_client = httpx.Client

    def client_with_mock_transport(**kwargs: object) -> httpx.Client:
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(**kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", fake_dns)
    monkeypatch.setattr(url_module.httpx, "Client", client_with_mock_transport)

    with pytest.raises(AppError) as exc:
        fetch_page("https://one.example/start")

    assert exc.value.code == "URL_FORBIDDEN"
    assert calls == 1


def test_navigation_only_pages_are_rejected() -> None:
    """只抓到导航/页眉的网页不能当作正文入库。"""
    from app.services.sources.url import _looks_like_navigation

    nav = "首页 | 简 | 繁 | EN | 登录 个人中心 退出 | 邮箱 | 无障碍 EN https://www.gov.cn/"
    assert _looks_like_navigation(nav)

    article = (
        "中共中央办公厅 国务院办公厅关于加快建设统一开放的交通运输市场的意见。"
        "统一开放的交通运输市场是有效衔接供需、促进国民经济循环畅通的重要基础。"
        "为深化综合交通运输体系改革，经党中央、国务院同意，现提出如下意见。"
    )
    assert not _looks_like_navigation(article)
