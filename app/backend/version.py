"""Qué código corre: el commit con que se instaló la App y una huella de sus archivos.

/salud devuelve los dos. Se leen al importar este módulo, o sea al arrancar el backend:
si una actualización copia archivos nuevos y el backend no vuelve a arrancar, /salud
sigue diciendo los de antes. Para comprobar, se calcula huella() sobre el mismo commit
sacado de git (git archive <commit> app) y se compara con la que dice /salud.
"""

from __future__ import annotations

import hashlib
import time
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
SUFIJOS = (".py", ".html", ".js", ".css")


def huella(raiz: Path) -> str:
    """sha256 de app.json y del código de backend/ (sin __pycache__), en orden fijo."""
    h = hashlib.sha256()
    archivos = [raiz / "app.json"] + sorted(
        p for p in (raiz / "backend").rglob("*")
        if p.is_file() and p.suffix in SUFIJOS and "__pycache__" not in p.parts
    )
    for p in archivos:
        h.update(p.relative_to(raiz).as_posix().encode("utf-8") + b"\0" + p.read_bytes() + b"\0")
    return h.hexdigest()


def _commit(raiz: Path) -> str:
    """El commit que escribió quien instaló la App en app/COMMIT (fuera de git), o ""."""
    try:
        return (raiz / "COMMIT").read_text(encoding="utf-8").strip()[:40]
    except OSError:
        return ""


COMMIT = _commit(APP)
HUELLA = huella(APP)
ARRANQUE = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
