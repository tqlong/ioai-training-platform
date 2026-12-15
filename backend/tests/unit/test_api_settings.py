import pytest

from ioai.entrypoints.api.settings import ApiSettings


def test_api_settings_feedback_throttle_defaults_and_env_override(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("IOAI_FEEDBACK_RATE_LIMIT", raising=False)
    monkeypatch.delenv("IOAI_FEEDBACK_RATE_WINDOW_SECONDS", raising=False)

    default_settings = ApiSettings.from_env()
    assert default_settings.feedback_rate_limit == 30
    assert default_settings.feedback_rate_window_seconds == 600

    monkeypatch.setenv("IOAI_FEEDBACK_RATE_LIMIT", "45")
    monkeypatch.setenv("IOAI_FEEDBACK_RATE_WINDOW_SECONDS", "900")
    custom_settings = ApiSettings.from_env()
    assert custom_settings.feedback_rate_limit == 45
    assert custom_settings.feedback_rate_window_seconds == 900


@pytest.mark.parametrize(
    ("limit", "window_seconds"),
    [(0, 600), (-1, 600), (30, 0), (30, -5)],
)
def test_api_settings_rejects_non_positive_feedback_throttle(
    limit: int, window_seconds: int
) -> None:
    with pytest.raises(ValueError):
        ApiSettings(
            feedback_rate_limit=limit,
            feedback_rate_window_seconds=window_seconds,
        )
