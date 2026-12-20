#!/usr/bin/env python3
"""Windows-safe Uvicorn launcher for an independent FastAPI microservice.

Explicitly runs Uvicorn on SelectorEventLoop on Windows so psycopg v3 async
connections work seamlessly (Uvicorn's default Windows loop uses ProactorEventLoop,
which psycopg v3 async does not support). No-op on Ubuntu Linux EC2.
"""

from __future__ import annotations

import asyncio
import os
import sys

import uvicorn


def main() -> None:
    if len(sys.argv) < 3:
        print("Usage: run_service.py <service_dir> <port>", file=sys.stderr)
        raise SystemExit(1)

    service_dir = sys.argv[1]
    port = int(sys.argv[2])

    os.chdir(service_dir)
    if service_dir not in sys.path:
        sys.path.insert(0, service_dir)

    config = uvicorn.Config("app.main:app", host="127.0.0.1", port=port, log_level="info")
    server = uvicorn.Server(config)

    if sys.platform.startswith("win"):
        asyncio.run(server.serve(), loop_factory=asyncio.SelectorEventLoop)
    else:
        server.run()


if __name__ == "__main__":
    main()
