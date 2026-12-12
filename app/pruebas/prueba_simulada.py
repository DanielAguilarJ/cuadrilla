"""Prueba de punta a punta del motor con turnos SIMULADOS y herramientas REALES.

No usa agentes ni Kiro Crew: un «turno» simulado llama a las mismas herramientas de
agente que llamaría el agente. Sirve para probar la API v1, el estado, el ciclo del
revisor y el rastro sin gastar cuota. Publica de verdad en Cloudflare Pages, en el sitio
que el motor fija para el encargo (cuadrilla-<negocio>-<id>), y al final lo borra.

Uso (desde la raíz del repo, con un Python que tenga aiohttp):
  python app/pruebas/prueba_simulada.py [--puerto 5493] [--precio-distinto 28]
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
# --pool y --turno imitan la App: un pool de N lugares (max_concurrent) y lo que tarda un agente.
POOL = 0
TURNO = 0.0
# --pausa-pregunta: segundos antes de contestar la pregunta del revisor (para capturar esa pantalla).
PAUSA_PREGUNTA = 0.0
PRECIO_DISTINTO = 0
# --demo: tamales (comida, el del video) o estetica (servicio con cita y duración, de oficios r3).
DEMOS = {
    "tamales": ("demo-tamales.json", "quiero vender mis tamales en línea", "55 0000 0000"),
    "estetica": ("demo-estetica.json", "quiero que mis clientas me pidan cita en línea", "55 0000 0001"),
}
DEMO_ELEGIDA = "tamales"
NEG: dict = {}


def texto_encargo() -> str:
    """Lo que escribe la persona: su encargo y su lista con precios. Sin foto, el jefe solo puede
    guardar precios que ella escribió (núcleo r6, parte 1)."""
    lista = "; ".join(f"{p['nombre']} ${p['precio']}" for p in NEG["productos"])
    return f"{DEMOS[DEMO_ELEGIDA][1]}. Vendo: {lista}."


def cargar_demo(nombre: str) -> None:
    global NEG, DEMO_ELEGIDA
    DEMO_ELEGIDA = nombre
    demo = json.loads((RAIZ / "herramientas/pruebas" / DEMOS[nombre][0]).read_text(encoding="utf-8"))
    NEG = demo.get("negocio", demo)


class TurnosSimulados:
    """Hace lo que haría cada agente, llamando a las herramientas de agente reales."""

    def __init__(self) -> None:
        self.motor: Motor | None = None
        self.cuenta = 0
        self.pool = asyncio.Semaphore(POOL) if POOL else None

    async def run(self, prompt, **kw):
        if self.pool is None:
            return await self._run(prompt, **kw)
        async with self.pool:
            await asyncio.sleep(TURNO)
            return await self._run(prompt, **kw)

    async def _run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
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
        if agent == "cuadrilla-revisor" and "Turno de relectura" in prompt:
            # El revisor «lee» el menú por su cuenta; con --precio-distinto lee mal un precio.
            leidos = [{"nombre": p["nombre"], "precio": p["precio"]} for p in NEG["productos"]]
            if PRECIO_DISTINTO:
                leidos[-1]["precio"] = PRECIO_DISTINTO
            r = await h("cuadrilla_guardar_lectura", {"encargo_id": eid, "productos": json.dumps(leidos, ensure_ascii=False)})
            assert r["ok"], r
            return SimpleNamespace(reply="Leí el menú.", credits=0, turns=1, stopped="")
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
        return {"encargo_id": eid, "tipo": NEG.get("tipo", "comida"), "nombre": NEG["nombre"], "eslogan": NEG["eslogan"],
                "descripcion": NEG["descripcion"], "productos": json.dumps(NEG["productos"], ensure_ascii=False),
                "whatsapp": numero, "direccion": NEG.get("direccion", ""), "horario": NEG.get("horario", ""),
                "piezas": ["pagina", "cartel", "posts"], "resumen": "Página, cartel y 3 posts."}


async def principal(puerto: int, datos: Path, quedarse: int = 0) -> int:
    ajustes = dict(AJUSTES_BASE, puerto=puerto, modelo="simulado")
    almacen = Almacen(datos)
    turnos = TurnosSimulados()
    base = f"http://127.0.0.1:{puerto}"
    motor = Motor(almacen, Herramientas(RAIZ / "herramientas", tmpdir=datos / "tmp", raiz=almacen.dir,
                                        registro=datos / "identidades.json"), turnos, ajustes, base)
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
            r = await s.post(f"{base}/api/encargos", json={"texto": texto_encargo()})
            cuerpo = await r.json()
            revisar(r.status == 201 and cuerpo.get("estado") == "recibido", f"POST /api/encargos -> 201 recibido: {r.status} {cuerpo}")
            eid = cuerpo["id"]
            vistos: list[str] = []
            preguntas_revisor: list[str] = []
            respondido = False
            while time.monotonic() - t0 < 600:
                d = await (await s.get(f"{base}/api/encargos/{eid}")).json()
                if not vistos or vistos[-1] != d["estado"]:
                    vistos.append(d["estado"])
                    print(f"  [{time.monotonic() - t0:6.1f}s] {d['estado']}: " +
                          "; ".join(f"{t['id']}={t['estado']}" for t in d["tareas"]))
                if d["estado"] == "necesita_tu_ayuda" and (d["pregunta"] or {}).get("de") == "revisor" \
                        and d["pregunta"]["texto"] not in preguntas_revisor:
                    # La persona elige el precio que leyó el revisor: así se rehacen las tres piezas.
                    await asyncio.sleep(LENTO * 3 + PAUSA_PREGUNTA)
                    preguntas_revisor.append(d["pregunta"]["texto"])
                    print(f"  pregunta del revisor: {d['pregunta']}")
                    # Cada opción dice de dónde sale el precio («$28, así lo leyó el revisor»): se toca la del precio.
                    elegido = next((o for o in d["pregunta"]["opciones"] if o.startswith(f"${PRECIO_DISTINTO},")), "")
                    revisar(bool(elegido) and "Otro precio" in d["pregunta"]["opciones"],
                            f"el revisor pregunta con los dos precios: {d['pregunta']['opciones']}")
                    r = await s.post(f"{base}/api/encargos/{eid}/respuesta", json={"respuesta": elegido or f"${PRECIO_DISTINTO}"})
                    revisar(r.status == 200, f"POST respuesta al revisor -> 200: {r.status}")
                elif d["estado"] == "necesita_tu_ayuda" and not respondido:
                    await asyncio.sleep(LENTO * 3)
                    revisar(d["pregunta"] and "WhatsApp" in d["pregunta"]["texto"], "el jefe pregunta el WhatsApp")
                    r = await s.post(f"{base}/api/encargos/{eid}/respuesta", json={"respuesta": DEMOS[DEMO_ELEGIDA][2]})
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
            if PRECIO_DISTINTO:
                # Se pregunta antes de comprobar; al rehacer, el cartel ya usa la dirección publicada.
                revisar(len(preguntas_revisor) == 1, f"el revisor preguntó 1 vez: {preguntas_revisor}")
                rehechas = sorted(x["tarea"] for x in ra["devoluciones"] if x.get("origen") == "persona")
                revisar(rehechas == ["cartel", "pagina", "posts"], f"se rehicieron página, cartel y posts: {rehechas}")
                ultimo = NEG["productos"][-1]["nombre"]
                fila = next((f for f in (comp[-1]["comprobante"] if comp else []) if f["prueba"] == f"Precio: {ultimo}"), {})
                revisar(fila.get("evidencia") == f"Tú confirmaste ${PRECIO_DISTINTO}.", f"el comprobante dice lo que confirmó la persona: {fila}")
            else:
                # Mejora 9 (r4-jurado-1): la página se publica primero, así que el QR del cartel ya lleva a
                # la página publicada y el revisor no tiene que devolver nada.
                for c in comp:
                    for f in c["comprobante"]:
                        if f["resultado"] == "fallo":
                            print(f"  comprobante con fallo: {f['prueba']} | {f['evidencia']}")
                revisar(len(comp) == 1 and comp[0]["todo_ok"], f"un solo comprobante y todo ok ({[c['todo_ok'] for c in comp]})")
                qr = next((f for f in (comp[0]["comprobante"] if comp else []) if f["prueba"] == "QR del cartel"), {})
                revisar(qr.get("resultado") == "ok", f"el QR del cartel lleva a la página publicada: {qr.get('evidencia')}")
            precios = [f for f in (comp[-1]["comprobante"] if comp else []) if f["prueba"].startswith("Precio: ")]
            revisar(len(precios) == len(NEG["productos"]) and all(f["resultado"] == "ok" for f in precios),
                    f"una prueba de precio por producto, todas ok ({len(precios)})")
            neg = almacen.obtener(eid)["negocio"]
            revisar(neg.get("tipo") == NEG.get("tipo", "comida"), f"el plan guarda tipo {neg.get('tipo')}")
            nombre_prueba = "Servicios y precios" if NEG.get("tipo") == "servicio" else "Productos y precios"
            de_comprobar = [f for f in (comp[-1]["comprobante"] if comp else []) if f["prueba"] == nombre_prueba]
            revisar(len(de_comprobar) == 1 and de_comprobar[0]["resultado"] == "ok",
                    f"comprobar revisó en la página cada nombre y precio: {de_comprobar}")
            if NEG.get("tipo") == "servicio":
                revisar(all(p.get("duracion") for p in neg["productos"]), "cada servicio guarda su duración")
                jefe = next(t for t in d["tareas"] if t["id"] == "jefe")
                revisar("servicios con precio" in jefe["detalle"], f"el jefe habla de servicios: {jefe['detalle']}")
            revisor = next(t for t in d["tareas"] if t["id"] == "revisor")
            revisar("El revisor volvió a leer tu mensaje" in revisor["detalle"], f"el revisor dice que releyó: {revisor['detalle']}")
            usadas = {x["herramienta"] for x in ra["herramientas"]}
            for nombre in ("cuadrilla_preguntar", "cuadrilla_guardar_plan", "cuadrilla_armar_pagina",
                           "cuadrilla_publicar_pagina", "cuadrilla_cartel_qr", "cuadrilla_posts",
                           "cuadrilla_comprobar", "cuadrilla_guardar_lectura"):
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
            sitio = almacen.obtener(eid)["archivos"].get("nombre_sitio")
            revisar(bool(sitio) and sitio != "cuadrilla-demo-tamales", f"publicó en su propio sitio: {sitio}")
            despliegue = (d.get("entrega") or {}).get("url_despliegue")
            revisar(bool(despliegue), f"la entrega trae url_despliegue: {despliegue}")
            if quedarse:
                print(f"  servidor abierto {quedarse} s en {base}/#/e/{eid}", flush=True)
                await asyncio.sleep(quedarse)
            if sitio and sitio != "cuadrilla-demo-tamales":
                borrado, _ = await motor.herr.correr("borrar_pagina", {"nombre_sitio": sitio})
                print(f"  sitio de prueba {sitio} borrado: {borrado}")
    finally:
        await servidor.parar()
        await motor.parar()
    print("RESULTADO:", "todo bien" if not fallas else f"{len(fallas)} fallas")
    return 0 if not fallas else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--puerto", type=int, default=5493)
    ap.add_argument("--datos", default="")
    ap.add_argument("--quedarse", type=int, default=0, help="segundos que el servidor sigue abierto al final")
    ap.add_argument("--lento", type=float, default=0, help="segundos de espera en cada turno simulado")
    ap.add_argument("--pausa-pregunta", type=float, default=0, help="segundos antes de contestar al revisor")
    ap.add_argument("--pool", type=int, default=0, help="lugares del pool de turnos, como max_concurrent (0: sin tope)")
    ap.add_argument("--turno", type=float, default=0, help="segundos que tarda cada turno simulado, dentro del pool")
    ap.add_argument("--demo", choices=sorted(DEMOS), default="tamales")
    ap.add_argument("--precio-distinto", type=int, default=0,
                    help="el revisor lee este precio en el último producto: se le pregunta a la persona")
    a = ap.parse_args()
    LENTO = a.lento
    POOL, TURNO, PAUSA_PREGUNTA = a.pool, a.turno, a.pausa_pregunta
    PRECIO_DISTINTO = a.precio_distinto
    cargar_demo(a.demo)
    datos = Path(a.datos) if a.datos else Path(tempfile.mkdtemp(prefix="cuadrilla-sim-"))
    print("datos en", datos)
    sys.exit(asyncio.run(principal(a.puerto, datos, a.quedarse)))
