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
import signal
import subprocess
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


def _descendientes(pid: int) -> list[int]:
    """Los procesos que cuelgan de *pid* (hijos, nietos…), leídos de ps."""
    try:
        salida = subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    hijos: dict[int, list[int]] = {}
    for linea in salida.splitlines():
        partes = linea.split()
        if len(partes) == 2 and partes[0].isdigit() and partes[1].isdigit():
            hijos.setdefault(int(partes[1]), []).append(int(partes[0]))
    vistos: list[int] = []
    pila = [pid]
    while pila:
        for h in hijos.get(pila.pop(), []):
            if h not in vistos:
                vistos.append(h)
                pila.append(h)
    return vistos


def _cortar(proc: asyncio.subprocess.Process) -> None:
    """Corta la herramienta y todo lo que abrió (núcleo r10). Playwright abre Chrome *detached*, en su propio
    grupo, así que no basta el grupo de node: antes de matarlo se buscan sus descendientes, que si no quedan
    huérfanos (el 11-dic, un Chrome de armar_pagina siguió vivo con PPID 1; entregas/nucleo-r9.md).
    shortcut: un proceso que nazca entre el ps y el kill se escapa; son milisegundos y la herramienta ya está trabada."""
    for pid in _descendientes(proc.pid):
        try:
            os.kill(pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    try:
        os.killpg(proc.pid, signal.SIGKILL)  # node y lo que siga en su grupo (start_new_session)
    except (ProcessLookupError, PermissionError):
        pass


class Herramientas:
    def __init__(self, carpeta: Path, tmpdir: Path | None = None, raiz: Path | None = None,
                 registro: Path | None = None) -> None:
        self.carpeta = Path(carpeta)
        self.tmpdir = tmpdir
        # B1, rutas: las herramientas solo leen y escriben dentro de *raiz* (la carpeta de los encargos).
        # Va en el entorno y no en el JSON, para que ningún agente la cambie (herramientas/lib/comun.mjs).
        self.raiz = raiz
        # El registro de las identidades ya dadas en esta instalación (identidad() en herramientas/lib/comun.mjs):
        # un JSON en la carpeta de datos de la App, nunca en el repo. También va en el entorno, no en el JSON.
        self.registro = registro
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
        if self.registro is not None:
            env["CUADRILLA_REGISTRO_IDENTIDADES"] = str(self.registro)
        else:
            env.pop("CUADRILLA_REGISTRO_IDENTIDADES", None)
        inicio = time.monotonic()
        proc = await asyncio.create_subprocess_exec(
            _node(),
            str(script),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=str(self.carpeta.parent),
            env=env,
            start_new_session=True,  # su propio grupo, para cortarla con todo lo que abra
        )
        try:
            out, err = await asyncio.wait_for(
                proc.communicate(json.dumps(entrada, ensure_ascii=False).encode("utf-8")),
                timeout=TIEMPO_MAX.get(nombre, 180),
            )
        except asyncio.TimeoutError:
            _cortar(proc)
            await proc.wait()
            raise ErrorHerramienta(f"{nombre} tardó demasiado y la detuve")
        except asyncio.CancelledError:  # el motor dejó de esperarla (encargo cortado): tampoco queda nada vivo
            _cortar(proc)
            await proc.wait()
            raise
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
