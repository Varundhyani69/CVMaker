"""
Entrypoint for the local Agent_Service: ``python -m agent_service``.

Binds a loopback socket on an ephemeral port (port 0 -> OS-assigned), reads
back the real port, hands the bound socket to uvicorn, and lets the app's
lifespan hook emit the ``agent_ready`` JSON line (port + token) on stdout for
the Electron supervisor to consume.
"""

from __future__ import annotations

import asyncio
import socket

import uvicorn

from agent_service.app import create_app
from agent_service.config import load_settings


def _bind_ephemeral_socket(host: str, port: int) -> socket.socket:
    """Bind a TCP socket to ``host:port`` (port 0 => OS picks an ephemeral one)."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((host, port))
    return sock


def main() -> None:
    settings = load_settings()

    sock = _bind_ephemeral_socket(settings.host, settings.port)
    # Capture the real bound port (when configured port was 0).
    settings.port = sock.getsockname()[1]

    app = create_app(settings)
    # Make the real port available to the lifespan hook.
    app.state.bound_port = settings.port

    config = uvicorn.Config(app, log_level="warning")
    server = uvicorn.Server(config)

    # Serve on the pre-bound socket so the port we already discovered is the
    # one actually used.
    asyncio.run(server.serve(sockets=[sock]))


if __name__ == "__main__":
    main()
