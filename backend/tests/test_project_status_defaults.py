"""As migrations 0039 e 0040 semeiam os mesmos status que o codigo."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

from app.modules.tasks.domain.project_status_defaults import DEFAULTS

VERSIONS = Path(__file__).resolve().parents[1] / "alembic" / "versions"


def _padroes(arquivo: str):
    spec = importlib.util.spec_from_file_location("m", VERSIONS / arquivo)
    assert spec is not None and spec.loader is not None
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo.PADROES


@pytest.mark.parametrize(
    "arquivo", ["0039_status_de_projeto_por_time.py", "0040_projeto_vivo_exige_status.py"]
)
def test_migration_seeds_the_same_defaults_as_the_code(arquivo: str) -> None:
    esperado = tuple(
        (d.legacy.value, d.name, d.color, d.semantic.value, i, d.is_default_target)
        for i, d in enumerate(DEFAULTS)
    )
    assert _padroes(arquivo) == esperado
