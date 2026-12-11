"""Estado de los encargos: un JSON por encargo en la carpeta de datos de la App.

Cada cambio se escribe completo con archivo temporal + os.replace, para que un lector
nunca vea un archivo a medias. Un solo proceso (el gateway) escribe, así que basta un
asyncio.Lock para ordenar los cambios.
"""

from __future__ import annotations

import asyncio
import json
import os
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

ESTADOS = ("recibido", "planeando", "trabajando", "revisando", "listo", "necesita_tu_ayuda", "fallo")
ESTADOS_TAREA = ("pendiente", "trabajando", "revisando", "lista", "fallo")
TERMINALES = ("listo", "fallo")

# id de tarea -> (rol, titulo). Los roles y títulos son los del diseño v1 (LEEME.md).
TAREAS_FIJAS = {
    "jefe": ("jefe", "Entender tu encargo"),
    "pagina": ("pagina", "Tu página"),
    "cartel": ("cartel", "Cartel con QR"),
    "posts": ("redes", "3 publicaciones"),
    "revisor": ("revisor", "Tu comprobante"),
}


def ahora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def nueva_tarea(tid: str, detalle: str = "Esperando su turno") -> dict[str, Any]:
    rol, titulo = TAREAS_FIJAS[tid]
    return {
        "id": tid,
        "rol": rol,
        "titulo": titulo,
        "estado": "pendiente",
        "detalle": detalle,
        "actualizado": ahora(),
    }


class Almacen:
    def __init__(self, raiz: Path) -> None:
        self.raiz = Path(raiz)
        self.dir = self.raiz / "encargos"
        self.dir.mkdir(parents=True, exist_ok=True)
        self._lock = asyncio.Lock()
        self._cache: dict[str, dict[str, Any]] = {}
        self._oyentes: list[Callable[[dict[str, Any]], None]] = []
        for p in sorted(self.dir.glob("*/estado.json")):
            try:
                e = json.loads(p.read_text(encoding="utf-8"))
                self._cache[e["id"]] = e
            except (OSError, ValueError, KeyError):
                continue

    # -- lectura -------------------------------------------------------------
    def carpeta(self, eid: str) -> Path:
        return self.dir / eid

    def obtener(self, eid: str) -> dict[str, Any] | None:
        e = self._cache.get(eid)
        return json.loads(json.dumps(e)) if e is not None else None

    def todos(self) -> list[dict[str, Any]]:
        return sorted(
            (json.loads(json.dumps(e)) for e in self._cache.values()),
            key=lambda e: e["creado"],
            reverse=True,
        )

    # -- escritura -----------------------------------------------------------
    def _guardar(self, e: dict[str, Any]) -> None:
        e["actualizado"] = ahora()
        carpeta = self.carpeta(e["id"])
        carpeta.mkdir(parents=True, exist_ok=True)
        tmp = carpeta / f".estado.{os.getpid()}.{secrets.token_hex(4)}.tmp"
        tmp.write_text(json.dumps(e, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, carpeta / "estado.json")
        self._cache[e["id"]] = e

    async def crear(self, texto: str, whatsapp: str | None, foto: tuple[bytes, str] | None,
                    negocio_dado: dict[str, Any] | None = None) -> dict[str, Any]:
        async with self._lock:
            # B3: 64 bits al azar; si el id ya existe (casi imposible), se saca otro.
            while True:
                eid = time.strftime("%Y%m%d") + "-" + secrets.token_hex(8)
                carpeta = self.carpeta(eid)
                if eid not in self._cache and not carpeta.exists():
                    break
            carpeta.mkdir(parents=True, exist_ok=False)
            ruta_foto = None
            if foto is not None:
                datos, ext = foto
                ruta_foto = f"foto.{ext}"
                (carpeta / ruta_foto).write_bytes(datos)
            e = {
                "id": eid,
                "texto": texto,
                "whatsapp_dado": whatsapp or None,
                # Núcleo r6, parte 8: lo que la App ya sabía del negocio (validar.negocio_dado), o None.
                "negocio_dado": negocio_dado or None,
                "foto": ruta_foto,
                "estado": "recibido",
                "tareas": [nueva_tarea("jefe", "Recibió tu encargo y va a empezar.")],
                "pregunta": None,
                "entrega": None,
                "creado": ahora(),
                "actualizado": ahora(),
                "conversacion": [],
                "negocio": None,
                "piezas": [],
                "resumen_jefe": "",
                "archivos": {},
                "comprobantes": [],
                "devoluciones": [],
                "devoluciones_pendientes": [],
                "rastro": [],
                "turnos": [],
                "motivo_fallo": "",
                "historial": [{"estado": "recibido", "cuando": ahora()}],
            }
            self._guardar(e)
            return json.loads(json.dumps(e))

    async def cambiar(self, eid: str, fn: Callable[[dict[str, Any]], Any]) -> Any:
        """Aplica fn sobre el encargo y lo guarda. Devuelve lo que fn devuelva."""
        async with self._lock:
            e = self._cache.get(eid)
            if e is None:
                raise KeyError(eid)
            antes = e["estado"]
            r = fn(e)
            if e["estado"] != antes:
                e.setdefault("historial", []).append({"estado": e["estado"], "cuando": ahora()})
            self._guardar(e)
            return r


# -- ayudas para fn de cambiar ---------------------------------------------------


def tarea(e: dict[str, Any], tid: str) -> dict[str, Any] | None:
    for t in e["tareas"]:
        if t["id"] == tid:
            return t
    return None


def poner_tarea(e: dict[str, Any], tid: str, estado: str | None = None, detalle: str | None = None) -> None:
    t = tarea(e, tid)
    if t is None:
        t = nueva_tarea(tid)
        e["tareas"].append(t)
    if estado is not None:
        assert estado in ESTADOS_TAREA, estado
        t["estado"] = estado
    if detalle is not None:
        t["detalle"] = detalle
    t["actualizado"] = ahora()


def negocio_publico(n: dict[str, Any] | None) -> dict[str, Any] | None:
    """El negocio como lo guardó cuadrilla_guardar_plan (y lo que la persona le confirmó al revisor).

    Lleva el WhatsApp: esta vista solo la sirve la API local. El puente y el conector no lo suben.
    """
    if not n:
        return None
    return {"nombre": n.get("nombre", ""), "tipo": n.get("tipo") or "comida",
            "productos": [{"nombre": p.get("nombre", ""), "precio": p.get("precio")} for p in n.get("productos") or []],
            "whatsapp": n.get("whatsapp", "")}


def vista_publica(e: dict[str, Any]) -> dict[str, Any]:
    """Lo que el contrato v1 expone de un encargo."""
    return {
        "id": e["id"],
        "texto": e["texto"],
        "estado": e["estado"],
        "tareas": [
            {k: t[k] for k in ("id", "rol", "titulo", "estado", "detalle", "actualizado")}
            for t in e["tareas"]
        ],
        "pregunta": e["pregunta"],
        "entrega": e["entrega"],
        "rechazado": bool(e.get("rechazado")),
        # Núcleo r8: el fallo fue porque Kiro se quedó sin cuota, no por el encargo; el motivo es el detalle.
        "sin_cuota": bool(e.get("sin_cuota")),
        # «comida» o «servicio» desde que el jefe guarda el plan (un plan viejo sin tipo es comida); antes, null.
        "tipo": ((e.get("negocio") or {}).get("tipo") or "comida") if e.get("negocio") else None,
        "negocio": negocio_publico(e.get("negocio")),
        "creado": e["creado"],
        "actualizado": e["actualizado"],
    }


def vista_lista(e: dict[str, Any]) -> dict[str, Any]:
    return {"id": e["id"], "texto": e["texto"], "estado": e["estado"], "creado": e["creado"]}
