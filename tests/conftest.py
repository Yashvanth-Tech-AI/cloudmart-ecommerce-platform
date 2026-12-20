"""Shared pytest fixtures for loading each independent microservice cleanly."""

from __future__ import annotations

import importlib
import pathlib
import sys
from typing import Any

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
SHARED_DIR = REPO_ROOT / "shared"
BACKEND_DIR = REPO_ROOT / "backend"

# Ensure ecommerce_shared is importable even before pip install -e
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


_SERVICE_CACHE: dict[str, dict[str, Any]] = {}


def load_service_modules(service_dir_name: str) -> dict[str, Any]:
    """Load an independent microservice's app package under an isolated namespace.

    Because each microservice is deployed independently as `app.*`, loading all 8
    in a single pytest process swaps `sys.path` and caches each loaded bundle once.
    """
    if service_dir_name in _SERVICE_CACHE:
        return _SERVICE_CACHE[service_dir_name]

    svc_path = str((BACKEND_DIR / service_dir_name).resolve())
    saved_app_modules = {k: v for k, v in sys.modules.items() if k == "app" or k.startswith("app.")}
    for k in list(saved_app_modules.keys()):
        del sys.modules[k]

    sys.path.insert(0, svc_path)
    try:
        config_mod = importlib.import_module("app.config")
        models_mod = importlib.import_module("app.models")
        main_mod = importlib.import_module("app.main")
        result = {"config": config_mod, "models": models_mod, "main": main_mod}
        if service_dir_name == "product-service":
            result["cache"] = importlib.import_module("app.cache")
        _SERVICE_CACHE[service_dir_name] = result
        return result
    finally:
        if svc_path in sys.path:
            sys.path.remove(svc_path)
        for k in [m for m in list(sys.modules.keys()) if m == "app" or m.startswith("app.")]:
            del sys.modules[k]
        sys.modules.update(saved_app_modules)


@pytest.fixture(scope="session")
def rsa_keys() -> tuple[str, str]:
    from ecommerce_shared.security.jwt import generate_rsa_keypair

    return generate_rsa_keypair()


async def init_app_db(app: Any, models_base: Any) -> None:
    async with app.state.db.write_engine.begin() as conn:
        await conn.run_sync(models_base.metadata.create_all)
