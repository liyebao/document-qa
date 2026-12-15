"""单元测试：服务商规格与模型白名单。"""

import httpx
import pytest

from app.core.errors import AppError
from app.services import model_provider
from app.services.model_provider import get_provider_spec, list_providers


def test_provider_list_exposes_expected_capabilities() -> None:
    providers = {item.key: item for item in list_providers()}

    assert providers["openai"].requires_api_key is True
    assert providers["ollama"].requires_api_key is False
    assert providers["deepseek"].embedding_models == []
    assert providers["openai"].embedding_models
    assert providers["openai"].chat_models
    assert providers["siliconflow"].rerank_models
    assert providers["openai"].rerank_models == []


def test_unknown_provider_is_rejected() -> None:
    with pytest.raises(AppError) as exc:
        get_provider_spec("not-exist")
    assert exc.value.code == "UNSUPPORTED_PROVIDER"


@pytest.mark.parametrize("stream", [False, True])
def test_chat_does_not_resubmit_after_read_timeout(monkeypatch, stream):
    calls = []

    def handler(request):
        calls.append(request)
        raise httpx.ReadTimeout("waiting for model", request=request)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        monkeypatch.setattr(model_provider, "_http_client", lambda: client)
        monkeypatch.setattr(model_provider, "_max_attempts", lambda: 3)
        monkeypatch.setattr(model_provider, "_sleep_backoff", lambda _: None)
        args = (get_provider_spec("ollama"), "", "qwen3:4b", [])
        with pytest.raises(AppError) as exc:
            if stream:
                list(model_provider.chat_completion_stream(*args))
            else:
                model_provider.chat_completion(*args)
        assert exc.value.status_code == 504
        assert len(calls) == 1


def test_chat_retries_rate_limit(monkeypatch):
    responses = iter([
        httpx.Response(429),
        httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]}),
    ])
    with httpx.Client(transport=httpx.MockTransport(lambda _: next(responses))) as client:
        monkeypatch.setattr(model_provider, "_http_client", lambda: client)
        monkeypatch.setattr(model_provider, "_max_attempts", lambda: 2)
        monkeypatch.setattr(model_provider, "_sleep_backoff", lambda _: None)
        spec = get_provider_spec("ollama")
        assert model_provider.chat_completion(spec, "", "qwen3:4b", []) == "ok"
