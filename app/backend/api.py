"""API local v1 de Cuadrilla (docs/contrato-api.md) y página de depuración.

Escucha solo en 127.0.0.1. Defensas para un servicio sin contraseña en loopback:
- Host debe ser 127.0.0.1:<puerto> o localhost:<puerto> (frena el DNS rebinding).
- Si llega Origin, debe ser esta misma dirección (frena que otra página web mande
  encargos desde el navegador). Un cliente local (el puente de Deska, curl) no manda Origin.
- Los POST deben ser application/json, que el navegador no puede mandar a otro sitio
  sin preflight, y aquí no se responde a ningún preflight.
"""

from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Any

from aiohttp import web

from . import validar
from .estado import vista_lista, vista_publica

AQUI = Path(__file__).resolve().parent
MAX_CUERPO = 12 * 1024 * 1024
CARPETAS_PUBLICAS = ("pagina", "cartel", "posts")


def crear_app(motor: Any, puerto: int) -> web.Application:
    permitidos_host = {f"127.0.0.1:{puerto}", f"localhost:{puerto}"}
    permitidos_origen = {f"http://{h}" for h in permitidos_host}

    @web.middleware
    async def guardia(request: web.Request, handler):
        if request.host not in permitidos_host:
            return web.json_response({"error": "host no permitido"}, status=421)
        origen = request.headers.get("Origin")
        if origen is not None and origen not in permitidos_origen:
            return web.json_response({"error": "origen no permitido"}, status=403)
        if request.method == "POST" and request.content_type != "application/json":
            return web.json_response({"error": "manda Content-Type: application/json"}, status=415)
        if request.method not in ("GET", "HEAD", "POST"):
            return web.json_response({"error": "método no permitido"}, status=405)
        resp = await handler(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Cache-Control", "no-store")
        return resp

    almacen = motor.almacen

    async def leer_json(request: web.Request) -> dict[str, Any] | None:
        try:
            datos = await request.json()
        except Exception:
            return None
        return datos if isinstance(datos, dict) else None

    async def crear(request: web.Request) -> web.Response:
        datos = await leer_json(request)
        if datos is None:
            return web.json_response({"error": "el cuerpo debe ser un objeto JSON"}, status=400)
        texto = datos.get("texto")
        if not isinstance(texto, str) or not texto.strip():
            return web.json_response({"error": "falta texto"}, status=400)
        if len(texto) > validar.TEXTO_MAX:
            return web.json_response({"error": f"texto pasa de {validar.TEXTO_MAX} caracteres"}, status=400)
        whatsapp = datos.get("whatsapp")
        if whatsapp is not None and (not isinstance(whatsapp, str) or len(whatsapp) > 32):
            return web.json_response({"error": "whatsapp debe ser texto de hasta 32 caracteres"}, status=400)
        foto = None
        if datos.get("foto") is not None:
            b, ext, motivo = validar.foto(datos["foto"])
            if b is None:
                return web.json_response({"error": motivo}, status=400)
            foto = (b, ext)
        e = await almacen.crear(texto.strip(), (whatsapp or "").strip() or None, foto)
        motor.encolar(e["id"])
        return web.json_response({"id": e["id"], "estado": e["estado"]}, status=201)

    async def lista(request: web.Request) -> web.Response:
        return web.json_response([vista_lista(e) for e in almacen.todos()])

    async def detalle(request: web.Request) -> web.Response:
        e = almacen.obtener(request.match_info["id"])
        if e is None:
            return web.json_response({"error": "no existe"}, status=404)
        return web.json_response(vista_publica(e))

    async def rastro(request: web.Request) -> web.Response:
        # Extra al contrato v1: el rastro de herramientas y turnos para mostrarlo en pantalla.
        e = almacen.obtener(request.match_info["id"])
        if e is None:
            return web.json_response({"error": "no existe"}, status=404)
        return web.json_response({
            "id": e["id"],
            "herramientas": e["rastro"],
            "turnos": e["turnos"],
            "comprobantes": e["comprobantes"],
            "devoluciones": e["devoluciones"],
            "historial": e.get("historial", []),
            "motivo_fallo": e.get("motivo_fallo", ""),
        })

    async def responder(request: web.Request) -> web.Response:
        eid = request.match_info["id"]
        if almacen.obtener(eid) is None:
            return web.json_response({"error": "no existe"}, status=404)
        datos = await leer_json(request)
        r = (datos or {}).get("respuesta")
        if not isinstance(r, str) or not r.strip() or len(r) > 1000:
            return web.json_response({"error": "falta respuesta (texto de hasta 1000 caracteres)"}, status=400)
        if not await motor.responder(eid, r.strip()):
            return web.json_response({"error": "este encargo no está esperando una respuesta"}, status=409)
        e = almacen.obtener(eid)
        return web.json_response({"id": eid, "estado": e["estado"]})

    def servir(base: Path, rel: str) -> web.StreamResponse:
        base = base.resolve()
        destino = (base / rel).resolve()
        if destino.is_dir():
            destino = destino / "index.html"
        try:
            destino.relative_to(base)
        except ValueError:
            raise web.HTTPNotFound()
        if not destino.is_file():
            raise web.HTTPNotFound()
        tipo = mimetypes.guess_type(destino.name)[0] or "application/octet-stream"
        if tipo.startswith("text/") or tipo.endswith("javascript"):
            tipo += "; charset=utf-8"
        return web.FileResponse(destino, headers={"Content-Type": tipo})

    async def vista(request: web.Request) -> web.StreamResponse:
        eid = request.match_info["id"]
        if almacen.obtener(eid) is None:
            raise web.HTTPNotFound()
        return servir(almacen.carpeta(eid) / "pagina", request.match_info.get("resto", ""))

    async def archivos(request: web.Request) -> web.StreamResponse:
        eid = request.match_info["id"]
        e = almacen.obtener(eid)
        resto = request.match_info.get("resto", "")
        primera = resto.split("/", 1)[0]
        if e is None or (primera not in CARPETAS_PUBLICAS and resto != e.get("foto")):
            raise web.HTTPNotFound()
        return servir(almacen.carpeta(eid), resto)

    async def pagina(request: web.Request) -> web.StreamResponse:
        return web.FileResponse(AQUI / "web" / "index.html", headers={"Content-Type": "text/html; charset=utf-8"})

    async def web_estatico(request: web.Request) -> web.StreamResponse:
        nombre = request.match_info["archivo"]
        if nombre not in ("estilos.css", "iconos.js", "cuadrilla.js"):
            raise web.HTTPNotFound()
        return servir(AQUI / "web", nombre)

    async def depuracion(request: web.Request) -> web.StreamResponse:
        return web.FileResponse(AQUI / "depuracion.html", headers={"Content-Type": "text/html; charset=utf-8"})

    async def salud(request: web.Request) -> web.Response:
        return web.json_response({"ok": True, "en_curso": motor._en_curso, "en_cola": motor.cola.qsize()})

    app = web.Application(middlewares=[guardia], client_max_size=MAX_CUERPO)
    app.router.add_get("/", pagina)
    app.router.add_get("/web/{archivo}", web_estatico)
    app.router.add_get("/depuracion", depuracion)
    app.router.add_get("/salud", salud)
    app.router.add_post("/api/encargos", crear)
    app.router.add_get("/api/encargos", lista)
    app.router.add_get("/api/encargos/{id}", detalle)
    app.router.add_get("/api/encargos/{id}/rastro", rastro)
    app.router.add_post("/api/encargos/{id}/respuesta", responder)
    app.router.add_get("/vista/{id}/{resto:.*}", vista)
    app.router.add_get("/archivos/{id}/{resto:.+}", archivos)
    return app


class Servidor:
    def __init__(self, motor: Any, puerto: int) -> None:
        self.puerto = puerto
        self.app = crear_app(motor, puerto)
        self._runner: web.AppRunner | None = None

    async def arrancar(self) -> None:
        self._runner = web.AppRunner(self.app, access_log=None)
        await self._runner.setup()
        await web.TCPSite(self._runner, "127.0.0.1", self.puerto).start()

    async def parar(self) -> None:
        if self._runner is not None:
            await self._runner.cleanup()
            self._runner = None
