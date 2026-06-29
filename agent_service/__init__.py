"""
agent_service — local-only FastAPI wrapper around the hiring-agent modules.

Part of the LaTeX CV Optimizer. The service binds to loopback, requires an
``X-Agent-Token`` handshake, and exposes scoring/extraction/optimization
endpoints (added in later tasks). See ``app.create_app`` and ``__main__``.
"""

from agent_service.app import ProviderConfig, create_app, resolve_provider, router
from agent_service.app import check_provider_readiness

__all__ = [
    "create_app",
    "resolve_provider",
    "check_provider_readiness",
    "ProviderConfig",
    "router",
]
