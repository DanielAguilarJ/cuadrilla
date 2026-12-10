"""Prueba de punta a punta del motor con turnos SIMULADOS y herramientas REALES.

No usa agentes ni Kiro Crew: un «turno» simulado llama a las mismas herramientas de
agente que llamaría el agente. Sirve para probar la API v1, el estado, el ciclo del
revisor y el rastro sin gastar cuota. Publica de verdad en Cloudflare Pages con el
sitio fijo de pruebas (cuadrilla-pruebas-tamales) salvo que se pase otro nombre.

Uso (desde la raíz del repo, con un Python que tenga aiohttp):
  python app/pruebas/prueba_simulada.py [--puerto 5493] [--sitio cuadrilla-pruebas-tamales]
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace

import aiohttp

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "app"))

from backend.api import Servidor  # noqa: E402
from backend.estado import Almacen  # noqa: E402
from backend.herramientas import Herramientas  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

LENTO = 0.0
DEMO = json.loads((RAIZ / "herramientas/pruebas/demo-tamales.json").read_text(encoding="utf-8"))
NEG = DEMO.get("negocio", DEMO)


class TurnosSimulados:
    """Hace lo que haría cada agente, llamando a las herramientas de agente reales."""

    def __init__(self) -> None:
        self.motor: Motor | None = None
        self.cuenta = 0

    async def run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
        self.cuenta += 1
        await asyncio.sleep(LENTO)  # --lento: para ver y capturar cada estado
        m = self.motor
        eid = prompt.split("Encargo ", 1)[1].split(".", 1)[0]
        h = m.herramienta_agente
        llamadas = 0
        if agent == "cuadrilla-jefe":
            e = m.almacen.obtener(eid)
            respuestas = [c["respuesta"] for c in e["conversacion"] if c.get("respuesta")]
            numero = e["whatsapp_dado"] or (respuestas[-1] if respuestas else None)
            if not numero:
                await h("cuadrilla_preguntar", {"encargo_id": eid, "pregunta": "¿A qué número de WhatsApp te escriben tus clientes?"})
                return SimpleNamespace(reply="Le pregunté su WhatsApp.", credits=0, turns=1, stopped="")
            # Primero intenta inventar un número: la herramienta debe rechazarlo.
            r = await h("cuadrilla_guardar_plan", self._plan(eid, "55 1234 9999"))
            assert r["ok"] is False and "no lo dio la persona" in r["error"], r
            r = await h("cuadrilla_guardar_plan", self._plan(eid, numero))
            assert r["ok"], r
            return SimpleNamespace(reply="Repartí el trabajo.", credits=0, turns=2, stopped="")
        if agent == "cuadrilla-trabajador":
            pieza = label.split("-", 1)[0]
            if pieza == "pagina":
                await h("cuadrilla_armar_pagina", {"encargo_id": eid})
                await h("cuadrilla_publicar_pagina", {"encargo_id": eid})
                llamadas = 2
            elif pieza == "cartel":
                await h("cuadrilla_cartel_qr", {"encargo_id": eid})
                llamadas = 1
            else:
                await h("cuadrilla_posts", {"encargo_id": eid, "cantidad": 3})
                llamadas = 1
            return SimpleNamespace(reply=f"Hice {pieza}.", credits=0, turns=llamadas, stopped="")
        if agent == "cuadrilla-revisor":
            r = await h("cuadrilla_comprobar", {"encargo_id": eid})
            for f in r.get("comprobante", []):
                if f["resultado"] == "fallo":
                    p = f["prueba"].lower()
                    pieza = "cartel" if ("qr" in p or "pdf" in p or "cartel" in p) else "posts" if "post" in p else "pagina"
                    await h("cuadrilla_devolver", {"encargo_id": eid, "tarea": pieza,
                                                   "motivo": f"{f['prueba']}: {f['evidencia']}"[:280]})
            return SimpleNamespace(reply="Revisé.", credits=0, turns=1, stopped="")
        raise AssertionError(agent)

    def _plan(self, eid, numero):
        return {"encargo_id": eid, "nombre": NEG["nombre"], "eslogan": NEG["eslogan"],
                "descripcion": NEG["descripcion"], "productos": json.dumps(NEG["productos"], ensure_ascii=False),
                "whatsapp": numero, "direccion": NEG.get("direccion", ""), "horario": NEG.get("horario", ""),
                "piezas": ["pagina", "cartel", "posts"], "resumen": "Página, cartel y 3 posts."}


async def principal(puerto: int, sitio: str, datos: Path, quedarse: int = 0) -> int:
    ajustes = dict(AJUSTES_BASE, puerto=puerto, nombre_sitio_fijo=sitio, modelo="simulado")
    almacen = Almacen(datos)
    turnos = TurnosSimulados()
    base = f"http://127.0.0.1:{puerto}"
    motor = Motor(almacen, Herramientas(RAIZ / "herramientas", tmpdir=datos / "tmp"), turnos, ajustes, base)
    turnos.motor = motor
    servidor = Servidor(motor, puerto)
    await servidor.arrancar()
    motor.arrancar()
    fallas: list[str] = []

    def revisar(cond, msg):
        print(("  ok   " if cond else "  FALLA ") + msg)
        if not cond:
            fallas.append(msg)

    try:
        async with aiohttp.ClientSession() as s:
            # Defensas de la API
            r = await s.post(f"{base}/api/encargos", data="texto=x", headers={"Content-Type": "application/x-www-form-urlencoded"})
            revisar(r.status == 415, f"POST sin JSON se rechaza (415): {r.status}")
            r = await s.post(f"{base}/api/encargos", json={"texto": "x"}, headers={"Origin": "https://malo.example"})
            revisar(r.status == 403, f"POST desde otro origen se rechaza (403): {r.status}")
            r = await s.get(f"{base}/api/encargos", headers={"Host": "evil.example"})
            revisar(r.status == 421, f"Host ajeno se rechaza (421): {r.status}")
            r = await s.post(f"{base}/api/encargos", json={"texto": "x", "foto": "bm8gZXMgdW5hIGZvdG8="})
            revisar(r.status == 400, f"foto que no es imagen se rechaza (400): {r.status}")
            r = await s.post(f"{base}/api/encargos", json={})
            revisar(r.status == 400, f"sin texto se rechaza (400): {r.status}")

            t0 = time.monotonic()
            r = await s.post(f"{base}/api/encargos", json={"texto": "quiero vender mis tamales en línea"})
            cuerpo = await r.json()
            revisar(r.status == 201 and cuerpo.get("estado") == "recibido", f"POST /api/encargos -> 201 recibido: {r.status} {cuerpo}")
            eid = cuerpo["id"]
            vistos: list[str] = []
            respondido = False
            while time.monotonic() - t0 < 600:
                d = await (await s.get(f"{base}/api/encargos/{eid}")).json()
                if not vistos or vistos[-1] != d["estado"]:
                    vistos.append(d["estado"])
                    print(f"  [{time.monotonic() - t0:6.1f}s] {d['estado']}: " +
                          "; ".join(f"{t['id']}={t['estado']}" for t in d["tareas"]))
                if d["estado"] == "necesita_tu_ayuda" and not respondido:
                    await asyncio.sleep(LENTO * 3)
                    revisar(d["pregunta"] and "WhatsApp" in d["pregunta"]["texto"], "el jefe pregunta el WhatsApp")
                    r = await s.post(f"{base}/api/encargos/{eid}/respuesta", json={"respuesta": "55 0000 0000"})
                    revisar(r.status == 200, f"POST respuesta -> 200: {r.status}")
                    respondido = True
                if d["estado"] in ("listo", "fallo"):
                    break
                await asyncio.sleep(0.5)
            segundos = round(time.monotonic() - t0, 1)
            r = await s.post(f"{base}/api/encargos/{eid}/respuesta", json={"respuesta": "otra"})
            revisar(r.status == 409, f"responder fuera de turno -> 409: {r.status}")
            d = await (await s.get(f"{base}/api/encargos/{eid}")).json()
            ra = await (await s.get(f"{base}/api/encargos/{eid}/rastro")).json()
            lista = await (await s.get(f"{base}/api/encargos")).json()
            revisar(any(x["id"] == eid for x in lista), "GET /api/encargos lista el encargo")
            print("  estados vistos por sondeo:", " -> ".join(vistos))
            historial = [h["estado"] for h in ra["historial"]]
            print("  historial del encargo:", " -> ".join(historial))
            for est in ("recibido", "planeando", "necesita_tu_ayuda", "trabajando", "revisando", "listo"):
                revisar(est in historial, f"pasó por {est}")
            comp = ra["comprobantes"]
            revisar(len(comp) >= 2 and not comp[0]["todo_ok"] and comp[-1]["todo_ok"],
                    f"primer comprobante con fallo y el último todo ok ({[c['todo_ok'] for c in comp]})")
            if comp:
                for f in comp[0]["comprobante"]:
                    if f["resultado"] == "fallo":
                        print(f"  1.er comprobante, fallo: {f['prueba']} | {f['evidencia']}")
            revisar(any(x["tarea"] == "cartel" for x in ra["devoluciones"]), "el revisor devolvió el cartel")
            usadas = {x["herramienta"] for x in ra["herramientas"]}
            for nombre in ("cuadrilla_preguntar", "cuadrilla_guardar_plan", "cuadrilla_armar_pagina",
                           "cuadrilla_publicar_pagina", "cuadrilla_cartel_qr", "cuadrilla_posts",
                           "cuadrilla_comprobar", "cuadrilla_devolver"):
                revisar(nombre in usadas, f"rastro tiene {nombre}")
            en = d.get("entrega") or {}
            revisar(bool(en.get("enlaces")) and en["enlaces"][0]["url"].startswith("https://"), f"entrega con URL pública: {en.get('enlaces')}")
            revisar(sum(1 for a in en.get("archivos", []) if a["tipo"] == "png") == 3, "entrega con 3 posts")
            roles = {t["id"]: t["rol"] for t in d["tareas"]}
            revisar(roles == {"jefe": "jefe", "pagina": "pagina", "cartel": "cartel", "posts": "redes", "revisor": "revisor"},
                    f"cada tarea manda su rol: {roles}")
            subida = [x for x in ra["herramientas"] if x["herramienta"] == "publicar_pagina" and x["rol"] == "motor"]
            revisar(len(subida) == 1 and subida[0]["resultado"] == "ok", f"el motor subió las piezas junto a la página: {subida}")
            pagina = en["enlaces"][0]["url"] if en.get("enlaces") else ""
            for a in en.get("archivos", []):
                revisar(a["url"].startswith(pagina + "piezas/") and a["url"] != a["url_local"],
                        f"archivo {a['titulo']} con enlace https junto a la página: {a['url']}")
                for cual in ("url", "url_local"):
                    rr = await s.get(a[cual])
                    revisar(rr.status == 200, f"archivo {a['titulo']} ({cual}) responde 200")
            print(f"  duró {segundos} s, {turnos.cuenta} turnos simulados, {len(ra['herramientas'])} llamadas a herramientas")
            if quedarse:
                print(f"  servidor abierto {quedarse} s en {base}/#/e/{eid}", flush=True)
                await asyncio.sleep(quedarse)
    finally:
        await servidor.parar()
        await motor.parar()
    print("RESULTADO:", "todo bien" if not fallas else f"{len(fallas)} fallas")
    return 0 if not fallas else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--puerto", type=int, default=5493)
    # cuadrilla-demo-tamales guarda la corrida del video (10-dic 17:09) y no se vuelve a publicar.
    ap.add_argument("--sitio", default="cuadrilla-pruebas-tamales")
    ap.add_argument("--datos", default="")
    ap.add_argument("--quedarse", type=int, default=0, help="segundos que el servidor sigue abierto al final")
    ap.add_argument("--lento", type=float, default=0, help="segundos de espera en cada turno simulado")
    a = ap.parse_args()
    LENTO = a.lento
    datos = Path(a.datos) if a.datos else Path(tempfile.mkdtemp(prefix="cuadrilla-sim-"))
    print("datos en", datos)
    sys.exit(asyncio.run(principal(a.puerto, a.sitio, datos, a.quedarse)))
