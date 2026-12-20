#!/usr/bin/env python3
"""Foreground process supervisor for running all 8 FastAPI microservices + Next.js locally.

Keeps all 9 independent processes running cleanly under one supervisor and terminates
all children cleanly on Ctrl+C / SIGTERM.
"""

from __future__ import annotations

import pathlib
import signal
import subprocess
import sys
import time

import httpx

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
PYTHON_EXE = str(REPO_ROOT / ".venv" / "Scripts" / "python.exe")
RUNNER_PY = str(REPO_ROOT / "scripts" / "local" / "run_service.py")
LOG_DIR = REPO_ROOT / "logs"

SERVICES = [
    ("auth-service", 8001),
    ("user-service", 8002),
    ("product-service", 8003),
    ("cart-service", 8004),
    ("order-service", 8005),
    ("inventory-service", 8006),
    ("payment-service", 8007),
    ("notification-service", 8008),
]


def main() -> int:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    children: list[tuple[str, subprocess.Popen, object]] = []

    def shutdown(*_args) -> None:
        print("\nShutting down all CloudMart local services...", flush=True)
        for name, proc, fh in children:
            if proc.poll() is None:
                proc.terminate()
        time.sleep(1.0)
        for name, proc, fh in children:
            if proc.poll() is None:
                proc.kill()
            try:
                fh.close()
            except Exception:
                pass
        raise SystemExit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    for name, port in SERVICES:
        svc_dir = str(REPO_ROOT / "backend" / name)
        log_fh = open(LOG_DIR / f"{name}.log", "w", encoding="utf-8")
        proc = subprocess.Popen(
            [PYTHON_EXE, RUNNER_PY, svc_dir, str(port)],
            cwd=svc_dir,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
        )
        children.append((name, proc, log_fh))
        print(f"Launched {name:<22} -> http://127.0.0.1:{port} (PID {proc.pid})", flush=True)

    fe_log = open(LOG_DIR / "frontend.log", "w", encoding="utf-8")
    fe_proc = subprocess.Popen(
        ["cmd.exe", "/c", "npm run start"],
        cwd=str(REPO_ROOT / "frontend"),
        stdout=fe_log,
        stderr=subprocess.STDOUT,
    )
    children.append(("frontend", fe_proc, fe_log))
    print(f"Launched {'frontend':<22} -> http://localhost:3000 (PID {fe_proc.pid})", flush=True)

    # Wait up to 25 seconds for all 9 services to become ready
    client = httpx.Client(timeout=3.0, trust_env=False)
    targets = [("frontend", "http://127.0.0.1:3000/api/healthz")] + [
        (name, f"http://127.0.0.1:{port}/health/ready") for name, port in SERVICES
    ]
    ready_set: set[str] = set()
    deadline = time.monotonic() + 25.0

    while time.monotonic() < deadline and len(ready_set) < len(targets):
        for name, url in targets:
            if name in ready_set:
                continue
            try:
                r = client.get(url)
                if r.status_code == 200:
                    ready_set.add(name)
                    print(f"[READY] {name:<22} ({url})", flush=True)
            except Exception:
                pass
        if len(ready_set) < len(targets):
            time.sleep(0.5)

    client.close()
    if len(ready_set) == len(targets):
        print("\n=== ALL 9 SERVICES READY! Open http://localhost:3000 ===", flush=True)
    else:
        missing = [n for n, _ in targets if n not in ready_set]
        print(f"\nWARNING: Services not yet ready: {missing}. Check logs/.", flush=True)

    while True:
        time.sleep(5)


if __name__ == "__main__":
    raise SystemExit(main())
