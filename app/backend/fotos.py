"""Fotos de celular antes de guardarse (núcleo r6, parte 3).

Kiro Crew solo pega al mensaje del modelo imágenes PNG, JPG, GIF, WebP o BMP de hasta 10 MB
(acp/prompt_blocks.py), y una foto de iPhone llega como HEIC. Por eso una foto HEIC, o una de
más de DIRECTO_MAX bytes, se pasa aquí a JPEG con `sips` (viene en macOS), con LADO_MAX píxeles
de lado como máximo y sin agrandarla. Las demás se guardan como llegaron.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from pathlib import Path

LADO_MAX = 2000
DIRECTO_MAX = 3 * 1024 * 1024
TIEMPO_MAX = 60


class FotoIlegible(Exception):
    """La foto no se pudo abrir ni convertir."""


def _sips() -> str:
    ruta = shutil.which("sips") or "/usr/bin/sips"
    if not os.path.exists(ruta):
        # shortcut: fuera de macOS no hay sips; ahí una HEIC o una foto pesada no se acepta.
        raise FotoIlegible("no hay sips en esta máquina")
    return ruta


def _correr(*args: str) -> subprocess.CompletedProcess:
    try:
        return subprocess.run([_sips(), *args], capture_output=True, text=True, timeout=TIEMPO_MAX)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise FotoIlegible(str(exc)) from exc


def preparar(datos: bytes, ext: str) -> tuple[bytes, str]:
    """(bytes, extensión) listos para guardar. Lanza FotoIlegible si hacía falta convertir y no se pudo."""
    if ext != "heic" and len(datos) <= DIRECTO_MAX:
        return datos, ext
    with tempfile.TemporaryDirectory(prefix="cuadrilla-foto-") as d:
        entrada, salida = Path(d) / f"entrada.{ext}", Path(d) / "salida.jpg"
        entrada.write_bytes(datos)
        r = _correr("-g", "pixelWidth", "-g", "pixelHeight", str(entrada))
        lados = [int(l.split(":")[1]) for l in r.stdout.splitlines() if "pixel" in l and l.split(":")[1].strip().isdigit()]
        if r.returncode != 0 or len(lados) != 2:
            raise FotoIlegible("sips no pudo leer la foto")
        achicar = ["-Z", str(LADO_MAX)] if max(lados) > LADO_MAX else []  # -Z también agranda: solo si sobra
        r = _correr("-s", "format", "jpeg", "-s", "formatOptions", "85", *achicar, str(entrada), "--out", str(salida))
        if r.returncode != 0 or not salida.exists():
            raise FotoIlegible("sips no pudo convertir la foto")
        jpeg = salida.read_bytes()
    if not jpeg.startswith(b"\xff\xd8\xff"):
        raise FotoIlegible("sips no devolvió un JPEG")
    return jpeg, "jpg"
