"""Corre una herramienta del contrato v1: `node herramientas/<nombre>/index.mjs`.

JSON por stdin, JSON por stdout. exit 0 = resultado; exit 1 = {"error"}. La entrada se
pasa por stdin, nunca por la línea de comandos, así que ningún texto del encargo llega
a un shell.
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import time
from pathlib import Path
from typing import Any

NOMBRES = ("armar_pagina", "publicar_pagina", "cartel_qr", "posts", "comprobar", "borrar_pagina")
# Las que abren Chrome van de una en una (regla: un navegador a la vez).
CON_NAVEGADOR = ("armar_pagina", "cartel_qr", "posts", "comprobar")
TIEMPO_MAX = {"publicar_pagina": 240, "borrar_pagina": 120}
SALIDA_MAX = 2 * 1024 * 1024


class ErrorHerramienta(Exception):
    pass


def _node() -> str:
    return shutil.which("node") or next(
        (p for p in ("/opt/homebrew/bin/node", "/usr/local/bin/node") if os.path.exists(p)), "node"
    )


class Herramientas:
    def __init__(self, carpeta: Path, tmpdir: Path | None = None, raiz: Path | None = None) -> None:
        self.carpeta = Path(carpeta)
        self.tmpdir = tmpdir
        # B1, rutas: las herramientas solo leen y escriben dentro de *raiz* (la carpeta de los encargos).
        # Va en el entorno y no en el JSON, para que ningún agente la cambie (herramientas/lib/comun.mjs).
        self.raiz = raiz
        self._navegador = asyncio.Lock()

    def disponible(self, nombre: str) -> bool:
        return (self.carpeta / nombre / "index.mjs").is_file()

    async def correr(self, nombre: str, entrada: dict[str, Any]) -> tuple[dict[str, Any], float]:
        """(salida, segundos). Lanza ErrorHerramienta con el mensaje de la herramienta."""
        if nombre not in NOMBRES:
            raise ErrorHerramienta(f"herramienta desconocida: {nombre}")
        script = self.carpeta / nombre / "index.mjs"
        if not script.is_file():
            raise ErrorHerramienta(f"no encuentro {script}")
        if nombre in CON_NAVEGADOR:
            async with self._navegador:
                return await self._correr(script, nombre, entrada)
        return await self._correr(script, nombre, entrada)

    async def _correr(self, script: Path, nombre: str, entrada: dict[str, Any]) -> tuple[dict[str, Any], float]:
        env = dict(os.environ)
        env["PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD"] = "1"
        if self.tmpdir is not None:
            self.tmpdir.mkdir(parents=True, exist_ok=True)
            env["TMPDIR"] = str(self.tmpdir)
        if self.raiz is not None:
            Path(self.raiz).mkdir(parents=True, exist_ok=True)
            env["CUADRILLA_RAIZ_ARCHIVOS"] = str(self.raiz)
        else:
            env.pop("CUADRILLA_RAIZ_ARCHIVOS", None)
        inicio = time.monotonic()
        proc = await asyncio.create_subprocess_exec(
            _node(),
            str(script),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=str(self.carpeta.parent),
            env=env,
        )
        try:
            out, err = await asyncio.wait_for(
                proc.communicate(json.dumps(entrada, ensure_ascii=False).encode("utf-8")),
                timeout=TIEMPO_MAX.get(nombre, 180),
            )
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            raise ErrorHerramienta(f"{nombre} tardó demasiado y la detuve")
        segundos = round(time.monotonic() - inicio, 2)
        texto = out[:SALIDA_MAX].decode("utf-8", "replace").strip()
        try:
            datos = json.loads(texto) if texto else {}
        except ValueError:
            datos = {}
        if proc.returncode != 0:
            msg = datos.get("error") if isinstance(datos, dict) else None
            msg = msg or err[-500:].decode("utf-8", "replace").strip() or f"exit {proc.returncode}"
            raise ErrorHerramienta(str(msg)[:500])
        if not isinstance(datos, dict):
            raise ErrorHerramienta(f"{nombre} no devolvió un objeto JSON")
        return datos, segundos
