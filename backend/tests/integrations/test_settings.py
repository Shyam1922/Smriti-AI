"""Offline configuration tests using a synthetic environment and mock transport."""
import json
from types import SimpleNamespace

import httpx
import pytest
from pydantic import SecretStr

from backend.app.core import settings
from backend.app.integrations.sarvam.assessment import AssessmentError, assess_seed_answer
from backend.app.schemas.assessment import SeedAnswer


@pytest.fixture
def environment(monkeypatch):
    # Replace the module's OS reference so tests never consult the host credential.
    env = {}
    monkeypatch.setattr(settings, "os", SimpleNamespace(environ=env))
    return env


@pytest.mark.asyncio
@pytest.mark.parametrize("value", [
    None, "", "  ", " fake", "fake ", "fake key", "fake\tkey", "fake\r\nextra",
    "fake\x00key", "fake\x7f", "fake🌱",
])
async def test_invalid_configuration_prevents_dispatch(environment, value, caplog):
    if value is not None:
        environment["SARVAM_API_KEY"] = value
    environment["VITE_SARVAM_API_KEY"] = "fake-browser-value"
    with pytest.raises(settings.ConfigurationError) as caught:
        await assess_seed_answer(
            SeedAnswer(answer="Example"),
            api_key=settings.load_sarvam_api_key(),
            transport=httpx.MockTransport(lambda request: pytest.fail("Unexpected request")),
        )
    assert str(caught.value) == "SARVAM_API_KEY is missing or invalid"
    assert "fake" not in repr(caught.value) + caplog.text


def test_masked_key_and_no_stale_cache(environment, capsys, caplog):
    fake = "offline-placeholder_123+/="
    environment["SARVAM_API_KEY"] = fake
    key = settings.load_sarvam_api_key()
    assert isinstance(key, SecretStr)
    assert key.get_secret_value() == fake
    captured = capsys.readouterr()
    assert fake not in str(key) + repr(key) + captured.out + captured.err + caplog.text
    environment["SARVAM_API_KEY"] = "synthetic-replacement"
    assert settings.load_sarvam_api_key() != key
    environment.clear()
    with pytest.raises(settings.ConfigurationError):
        settings.load_sarvam_api_key()


@pytest.mark.asyncio
async def test_adapter_uses_header_and_hides_provider_error(environment, caplog):
    fake = "synthetic-only-value"
    environment["SARVAM_API_KEY"] = fake
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(403, json={"error": fake})

    with pytest.raises(AssessmentError) as caught:
        await assess_seed_answer(
            SeedAnswer(answer="Example"),
            api_key=settings.load_sarvam_api_key(),
            transport=httpx.MockTransport(respond),
        )
    request, = requests
    assert request.headers["api-subscription-key"] == fake
    assert fake not in str(request.url) + json.dumps(json.loads(request.content))
    assert caught.value.code == "unavailable"
    assert fake not in str(caught.value) + repr(caught.value) + caplog.text
