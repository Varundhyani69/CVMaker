"""
Configuration and settings for the local Agent_Service.

The Agent_Service is the local Python FastAPI process launched by the Electron
supervisor for the LaTeX CV Optimizer. It wraps the existing hiring-agent
modules (``models.py``, ``llm_utils.py``, ``prompt.py``, ``pdf.py``,
``evaluator.py``) behind a loopback-only HTTP API.

This module centralizes runtime settings:

- The loopback host and (ephemeral) port the service binds to.
- The Ollama context-window size, defaulted to a memory-friendly 8192 for this
  app (the root repo keeps its 32768 default). It is applied process-wide via
  the ``AGENT_NUM_CTX`` environment variable that ``models.OllamaProvider``
  reads.
- The per-process shared-secret token used for the ``X-Agent-Token`` handshake.

Locality (Requirement 1.4): the service binds only to ``127.0.0.1`` and never
performs outbound calls except to the user-selected local LLM provider.
"""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field

# Default loopback host. The service is local-only and never binds to a
# routable interface (Requirement 1.4).
DEFAULT_HOST = "127.0.0.1"

# Port 0 asks the OS for an ephemeral port; the actual bound port is read back
# at startup and emitted on stdout for the Electron supervisor to consume.
DEFAULT_PORT = 0

# Memory-optimized default context window for this app. The user's laptop has
# ~4GB VRAM / 8GB RAM, and the optimizer only ever handles one CV + one JD at a
# time, so an 8K context is plenty and saves significant memory versus the
# repo's 32K default.
DEFAULT_NUM_CTX = 8192

# Environment variable name shared with models.OllamaProvider.chat. The
# OllamaProvider reads AGENT_NUM_CTX (falling back to the legacy OLLAMA_NUM_CTX,
# then to 32768) so the agent_service can request a reduced context window.
AGENT_NUM_CTX_ENV = "AGENT_NUM_CTX"


def _resolve_num_ctx() -> int:
    """Resolve the Ollama context window size.

    Honors an externally provided ``AGENT_NUM_CTX`` if set and valid;
    otherwise falls back to this app's memory-friendly default (8192).
    """
    raw = os.getenv(AGENT_NUM_CTX_ENV)
    if raw is None:
        return DEFAULT_NUM_CTX
    try:
        value = int(raw)
        return value if value > 0 else DEFAULT_NUM_CTX
    except (TypeError, ValueError):
        return DEFAULT_NUM_CTX


@dataclass
class Settings:
    """Runtime settings for a single Agent_Service process."""

    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    num_ctx: int = field(default_factory=_resolve_num_ctx)
    # A fresh, unguessable token per process for the loopback handshake.
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))

    def apply_environment(self) -> None:
        """Apply settings that downstream modules read from the environment.

        ``models.OllamaProvider.chat`` reads ``AGENT_NUM_CTX`` directly, so we
        export the resolved value here to keep the whole process consistent.
        """
        os.environ[AGENT_NUM_CTX_ENV] = str(self.num_ctx)


def load_settings() -> Settings:
    """Build a :class:`Settings` instance and apply process-wide environment."""
    settings = Settings(
        host=os.getenv("AGENT_SERVICE_HOST", DEFAULT_HOST),
        port=int(os.getenv("AGENT_SERVICE_PORT", str(DEFAULT_PORT))),
    )
    settings.apply_environment()
    return settings
