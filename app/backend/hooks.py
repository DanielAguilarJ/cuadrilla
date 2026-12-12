"""Entradas de la App dentro del gateway de Kiro Crew (backend.hooks).

- on_startup: arma el almacén, las herramientas, el motor y la API local (127.0.0.1).
- register_routes: la ruta que atiende las agentTools (POST /herramientas-agente).
- on_shutdown: para la API y el motor.

Ajustes en <data_dir>/ajustes.json (todos opcionales):
  puerto (5492), herramientas_dir, modelo ("claude-opus-5.5"), modelo_texto,
  max_concurrent (2), cartel_espera_url (false), tiempo_turno (600). El sitio de cada encargo
  lo fija el motor (uno por encargo); un nombre_sitio_fijo viejo en ajustes.json se ignora.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from aiohttp import web

from . import validar
from .api import Servidor
from .estado import Almacen
from .herramientas import Herramientas
from .motor import EN_MARCHA as _vivo
from .motor import Motor

log = logging.getLogger("cuadrilla")
AJUSTES_BASE = {
    "puerto": 5492,
    "modelo": "claude-opus-5.5",
    "modelo_texto": "",
    "max_concurrent": 2,
    "cartel_espera_url": False,
    "tiempo_turno": 600,
}


@dataclass(frozen=True)
class Route:
    method: str
    path: str
    handler: Callable[..., Any]


def leer_ajustes(data_dir: Path) -> dict[str, Any]:
    ajustes = dict(AJUSTES_BASE)
    try:
        datos = json.loads((data_dir / "ajustes.json").read_text(encoding="utf-8"))
        if isinstance(datos, dict):
            ajustes.update({k: v for k, v in datos.items() if k in AJUSTES_BASE or k == "herramientas_dir"})
    except (OSError, ValueError):
        pass
    if not ajustes.get("herramientas_dir"):
        ajustes["herramientas_dir"] = str(Path(__file__).resolve().parents[2] / "herramientas")
    return ajustes


class TurnosApp:
    """Turnos de agente de la App: un pool con tope de concurrencia."""

    def __init__(self, ctx: Any, max_concurrent: int) -> None:
        turns = getattr(ctx, "turns", None)
        if turns is None or getattr(turns, "pool", None) is None:
            raise RuntimeError("Kiro Crew no ofrece ctx.turns.pool: revisa permissions.agentTurns")
        self.pool = turns.pool(max_concurrent=max_concurrent)

    async def run(self, prompt: str, *, agent: str, label: str, work_dir: Path,
                  tools: list[str], model: str, timeout_secs: int) -> Any:
        return await self.pool.run(prompt, agent=agent, label=label, work_dir=work_dir,
                                   tools=tools, model=model, timeout_secs=timeout_secs)


async def on_startup(ctx: Any) -> None:
    data_dir = Path(ctx.data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    ajustes = leer_ajustes(data_dir)
    puerto = int(ajustes["puerto"])
    almacen = Almacen(data_dir)
    herr = Herramientas(Path(ajustes["herramientas_dir"]), tmpdir=data_dir / "tmp", raiz=almacen.dir,
                        registro=data_dir / "identidades.json")
    motor = Motor(almacen, herr, TurnosApp(ctx, int(ajustes["max_concurrent"])), ajustes,
                  f"http://127.0.0.1:{puerto}")
    servidor = Servidor(motor, puerto)
    await servidor.arrancar()
    motor.arrancar()
    _vivo.update(motor=motor, servidor=servidor)
    log.info("Cuadrilla lista en http://127.0.0.1:%s (herramientas: %s)", puerto, ajustes["herramientas_dir"])


async def on_shutdown(ctx: Any) -> None:
    servidor, motor = _vivo.pop("servidor", None), _vivo.pop("motor", None)
    if servidor is not None:
        await servidor.parar()
    if motor is not None:
        await motor.parar()


def _esquemas() -> dict[str, dict[str, Any]]:
    """Herramienta -> inputSchema, leídos del app.json que se instaló con este código."""
    manifiesto = json.loads((Path(__file__).resolve().parents[1] / "app.json").read_text(encoding="utf-8"))
    return {t["name"]: t["inputSchema"] for t in manifiesto["agentTools"]["tools"]}


# M6: lista cerrada. Kiro Crew no le dice a una App de terceros qué agente llama: strictSession,
# que daría la sesión, hace que ignore todas sus agentTools (apps/app_agent_tools.py). Por eso no
# hay revisión de rol aquí; cada herramienta exige el estado y la fase del encargo (motor.py).
ESQUEMAS = _esquemas()


async def herramientas_agente(request: web.Request, ctx: Any) -> web.Response:
    motor = _vivo.get("motor")
    if motor is None:
        return web.json_response({"ok": False, "error": "Cuadrilla no ha terminado de arrancar"})
    try:
        cuerpo = await request.json()
    except ValueError:
        cuerpo = None
    if not isinstance(cuerpo, dict) or not isinstance(cuerpo.get("tool"), str):
        return web.json_response({"ok": False, "error": "cuerpo inválido"}, status=400)
    nombre = cuerpo["tool"]
    if nombre not in ESQUEMAS:
        return web.json_response({"ok": False, "error": f"herramienta desconocida: {nombre[:64]}"}, status=400)
    args = cuerpo.get("arguments", {})
    motivo = validar.argumentos(ESQUEMAS[nombre], args)
    if motivo:
        return web.json_response({"ok": False, "error": motivo}, status=400)
    return web.json_response(await motor.herramienta_agente(nombre, args))


def register_routes(ctx: Any) -> list[Route]:
    return [Route("POST", "/herramientas-agente", herramientas_agente)]
