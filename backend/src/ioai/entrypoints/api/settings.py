from __future__ import annotations

import os
from dataclasses import dataclass

DEFAULT_ALLOWED_ORIGINS = (
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:3001",
    "http://localhost:3001",
)


@dataclass(frozen=True)
class ApiSettings:
    """Runtime settings for HTTP layer wiring."""

    project_name: str = "IOAI Training Platform"
    api_prefix: str = "/api/v1"
    debug: bool = False
    request_id_header: str = "x-request-id"
    environment: str = "development"
    allowed_origins: tuple[str, ...] = DEFAULT_ALLOWED_ORIGINS
    feedback_rate_limit: int = 30
    feedback_rate_window_seconds: int = 600

    def __post_init__(self) -> None:
        if not self.allowed_origins:
            raise ValueError("allowed origins require at least one local origin")
        if any(
            origin == "*" or not origin.startswith(("http://", "https://"))
            for origin in self.allowed_origins
        ):
            raise ValueError("allowed origins must use explicit http or https origins")
        if not self.environment.replace("-", "").replace("_", "").isalnum():
            raise ValueError("environment must be a bounded deployment label")
        if len(self.environment) > 32:
            raise ValueError("environment must be a bounded deployment label")
        if self.feedback_rate_limit < 1:
            raise ValueError("feedback rate limit must be a positive integer")
        if self.feedback_rate_window_seconds < 1:
            raise ValueError("feedback rate window must be a positive integer")

    @classmethod
    def from_env(cls) -> "ApiSettings":
        debug = os.getenv("IOAI_DEBUG", "false").lower() in {"1", "true", "yes"}
        configured_origins = os.getenv("IOAI_ALLOWED_ORIGINS")
        allowed_origins = (
            tuple(
                origin.strip().rstrip("/")
                for origin in configured_origins.split(",")
                if origin.strip()
            )
            if configured_origins is not None
            else DEFAULT_ALLOWED_ORIGINS
        )
        return cls(
            project_name=os.getenv("IOAI_PROJECT_NAME", cls.project_name),
            api_prefix=os.getenv("IOAI_API_PREFIX", cls.api_prefix),
            debug=debug,
            request_id_header=os.getenv(
                "IOAI_REQUEST_ID_HEADER", cls.request_id_header
            ),
            environment=os.getenv("IOAI_ENVIRONMENT", cls.environment),
            allowed_origins=allowed_origins,
            feedback_rate_limit=int(
                os.getenv("IOAI_FEEDBACK_RATE_LIMIT", str(cls.feedback_rate_limit))
            ),
            feedback_rate_window_seconds=int(
                os.getenv(
                    "IOAI_FEEDBACK_RATE_WINDOW_SECONDS",
                    str(cls.feedback_rate_window_seconds),
                )
            ),
        )
