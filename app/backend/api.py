"""API local v1 de Cuadrilla (docs/contrato-api.md) y página de depuración.

Escucha solo en 127.0.0.1. Defensas para un servicio sin contraseña en loopback:
- Host debe ser 127.0.0.1:<puerto> o localhost:<puerto> (frena el DNS rebinding).
- Si llega Origin, debe ser esta misma dirección (frena que otra página web mande
  encargos desde el navegador). Un cliente local (el puente de Deska, curl) no manda Origin.
- Los POST deben ser application/json, que el navegador no puede mandar a otro sitio
  sin preflight, y aquí no se responde a ningún preflight.
"""

from __future__ import annotations

import asyncio
import mimetypes
from pathlib import Path
from typing import Any

from aiohttp import web

from . import fotos, validar, version
from .estado import vista_lista, vista_publica

AQUI = Path(__file__).resolve().parent
# Una foto de 20 MB (validar.FOTO_MAX_BYTES) en base64 pesa unos 26,7 MB, más el texto.
MAX_CUERPO = 28 * 1024 * 1024
CARPETAS_PUBLICAS = ("pagina", "cartel", "posts")
# El personaje 3D de la App (núcleo r6, parte 7). La carpeta es del chat del personaje; si no existe, 404.
PERSONAJE = AQUI / "web" / "personaje"
# Con nosniff (guardia) el navegador no corre un módulo que no llegue como JavaScript, y el registro
# de tipos del sistema no siempre conoce .mjs.
TIPOS = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".webp": "image/webp"}
# Núcleo r9 (entregas/ensayo-personaje.md, falla 8): de web/personaje/ solo sale lo que usa la App;
# la demo, los fixtures, las pruebas y el LEEME de esa carpeta no se sirven.
SUFIJOS_PERSONAJE = (".js", ".css", ".webp")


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
        except web.HTTPRequestEntityTooLarge:
            raise
        except Exception:
            return None
        return datos if isinstance(datos, dict) else None

    async def crear(request: web.Request) -> web.Response:
        try:
            datos = await leer_json(request)
        except web.HTTPRequestEntityTooLarge:
            # Antes salía «el cuerpo debe ser un objeto JSON» con una foto grande (núcleo r6, parte 3).
            return web.json_response({"error": "la foto pesa más de 20 MB"}, status=413)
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
        negocio, motivo = validar.negocio_dado(datos.get("negocio"))
        if motivo:
            return web.json_response({"error": motivo}, status=400)
        foto = None
        if datos.get("foto") is not None:
            b, ext, motivo = validar.foto(datos["foto"])
            if b is None:
                return web.json_response({"error": motivo}, status=400)
            try:
                foto = await asyncio.to_thread(fotos.preparar, b, ext)  # HEIC o pesada: a JPEG
            except fotos.FotoIlegible:
                return web.json_response({"error": "No pude abrir esa foto. ¿Me la mandas otra vez como JPG o PNG?"},
                                         status=400)
        e = await almacen.crear(texto.strip(), (whatsapp or "").strip() or None, foto, negocio_dado=negocio)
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

    def partes(resto: str) -> list[str]:
        """Los segmentos de una ruta ya decodificada; 404 si alguno sube o es raro.

        aiohttp decodifica %2E%2E%2F antes de llegar aquí, así que «..» se busca después.
        """
        segs = resto.split("/") if resto else []
        if segs and segs[-1] == "":
            segs = segs[:-1]  # «pagina/» = la carpeta
        if any(s in ("", ".", "..") or "\\" in s or "\x00" in s for s in segs):
            raise web.HTTPNotFound()
        return segs

    def servir(base: Path, rel: str) -> web.StreamResponse:
        # El resultado debe quedar dentro de *base*, que siempre es la carpeta permitida.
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
        tipo = TIPOS.get(destino.suffix.lower()) or mimetypes.guess_type(destino.name)[0] or "application/octet-stream"
        if tipo.startswith("text/") or tipo.endswith("javascript"):
            tipo += "; charset=utf-8"
        return web.FileResponse(destino, headers={"Content-Type": tipo})

    async def vista(request: web.Request) -> web.StreamResponse:
        eid = request.match_info["id"]
        if almacen.obtener(eid) is None:
            raise web.HTTPNotFound()
        return servir(almacen.carpeta(eid) / "pagina", "/".join(partes(request.match_info.get("resto", ""))))

    async def archivos(request: web.Request) -> web.StreamResponse:
        eid = request.match_info["id"]
        e = almacen.obtener(eid)
        if e is None:
            raise web.HTTPNotFound()
        segs = partes(request.match_info.get("resto", ""))
        if len(segs) == 1 and segs[0] == e.get("foto"):
            return servir(almacen.carpeta(eid), segs[0])
        if len(segs) < 2 or segs[0] not in CARPETAS_PUBLICAS:
            raise web.HTTPNotFound()
        # Se resuelve contra la subcarpeta pública, no contra la del encargo (estado.json).
        return servir(almacen.carpeta(eid) / segs[0], "/".join(segs[1:]))

    async def pagina(request: web.Request) -> web.StreamResponse:
        return web.FileResponse(AQUI / "web" / "index.html", headers={"Content-Type": "text/html; charset=utf-8"})

    async def web_estatico(request: web.Request) -> web.StreamResponse:
        nombre = request.match_info["archivo"]
        if nombre not in ("estilos.css", "iconos.js", "cuadrilla.js"):
            raise web.HTTPNotFound()
        return servir(AQUI / "web", nombre)

    async def personaje(request: web.Request) -> web.StreamResponse:
        # Solo dentro de web/personaje/, con subcarpetas; «..» codificado o un enlace hacia fuera dan 404.
        segs = partes(request.match_info["resto"])
        if not segs or not segs[-1].lower().endswith(SUFIJOS_PERSONAJE):
            raise web.HTTPNotFound()
        return servir(PERSONAJE, "/".join(segs))

    async def depuracion(request: web.Request) -> web.StreamResponse:
        return web.FileResponse(AQUI / "depuracion.html", headers={"Content-Type": "text/html; charset=utf-8"})

    async def salud(request: web.Request) -> web.Response:
        # commit, huella y arranque: qué código corre de verdad (backend/version.py).
        return web.json_response({"ok": True, "en_curso": motor._en_curso, "en_cola": motor.cola.qsize(),
                                  "commit": version.COMMIT, "huella": version.HUELLA,
                                  "arranque": version.ARRANQUE})

    app = web.Application(middlewares=[guardia], client_max_size=MAX_CUERPO)
    app.router.add_get("/", pagina)
    app.router.add_get("/web/{archivo}", web_estatico)
    app.router.add_get("/web/personaje/{resto:.+}", personaje)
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
