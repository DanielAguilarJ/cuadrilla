"""Pruebas del revisor que relee la fuente (paso 1), del jefe sin fs_read (A3) y de los campos
de oficios. Sin red, sin node y sin agentes. Uso: python -m unittest discover -s app/pruebas
"""

import asyncio
import atexit
import shutil
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend import comparar, validar  # noqa: E402
from backend.estado import Almacen, vista_publica  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
PLAN = [{"nombre": "Tamal verde de pollo", "precio": 25, "descripcion": ""},
        {"nombre": "Tamal de dulce", "precio": 99, "descripcion": ""}]


class HerrFalsas:
    def __init__(self):
        self.llamadas = []

    async def correr(self, nombre, entrada):
        self.llamadas.append((nombre, entrada))
        return {"comprobante": [{"prueba": "La página abre", "resultado": "ok", "evidencia": "200"}],
                "todo_ok": True}, 0.1


class TurnosFalsos:
    """Relectura: guarda *lectura*. Comprobación: corre comprobar. Jefe: no hace nada."""

    def __init__(self, lectura):
        self.lectura = lectura
        self.motor = None
        self.vistos = []

    async def run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
        self.vistos.append({"agente": agent, "prompt": prompt, "tools": tools})
        eid = prompt.split("Encargo ", 1)[1].split(".", 1)[0]
        h = self.motor.herramienta_agente
        if "Turno de relectura" in prompt:
            await h("cuadrilla_guardar_lectura", {"encargo_id": eid, "productos": json.dumps(self.lectura)})
        elif "Turno de comprobación" in prompt:
            await h("cuadrilla_comprobar", {"encargo_id": eid})
        return SimpleNamespace(reply="hecho", credits=0, turns=1, stopped="")


def en_revision(lectura, plan=PLAN, foto=True):
    """Corre la revisión de un encargo ya trabajado y devuelve (motor, eid, turnos, herr, carpeta)."""
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    almacen = Almacen(Path(d))
    herr, turnos = HerrFalsas(), TurnosFalsos(lectura)
    motor = Motor(almacen, herr, turnos, dict(AJUSTES_BASE), "http://127.0.0.1:1")
    turnos.motor = motor

    async def correr():
        e = await almacen.crear("Quiero vender mis tamales", "5500000000", (PNG, "png") if foto else None)

        def fn(e):
            e["negocio"] = {"tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "ESLOGAN DEL JEFE",
                            "descripcion": "DESCRIPCION DEL JEFE", "productos": [dict(p) for p in plan],
                            "whatsapp": "525500000000"}
            e["piezas"] = ["pagina", "cartel", "posts"]
            e["archivos"] = {"url": "https://cuadrilla-prueba.pages.dev/", "pdf": "", "posts": []}
            e["estado"] = "trabajando"
        await almacen.cambiar(e["id"], fn)
        await motor._revisar(e["id"])
        return e["id"]
    eid = asyncio.run(correr())
    return motor, eid, turnos, herr


class PruebasRelectura(unittest.TestCase):
    def test_si_coinciden_se_entrega_con_una_prueba_por_producto(self):
        lectura = [{"nombre": "Tamal verde de pollo", "precio": 25}, {"nombre": "Tamal de dulce", "precio": "$99"}]
        motor, eid, turnos, herr = en_revision(lectura)
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "listo")
        filas = e["entrega"]["comprobante"]
        self.assertEqual([f["prueba"] for f in filas[:2]], ["Precio: Tamal verde de pollo", "Precio: Tamal de dulce"])
        self.assertTrue(all(f["resultado"] == "ok" for f in filas))
        revisor = next(t for t in e["tareas"] if t["id"] == "revisor")
        self.assertIn("El revisor volvió a leer tu menú: 2 de 2 precios coinciden.", revisor["detalle"])
        # comprobar recibe la lectura del revisor como negocio y las piezas del plan.
        nombre, entrada = herr.llamadas[0]
        self.assertEqual(nombre, "comprobar")
        self.assertEqual(entrada["piezas"], ["pagina", "cartel", "posts"])
        self.assertEqual([p["precio"] for p in entrada["negocio"]["productos"]], [25, 99])

    def test_la_relectura_no_ve_la_lectura_del_jefe(self):
        motor, eid, turnos, _ = en_revision([{"nombre": "Tamal verde de pollo", "precio": 25},
                                             {"nombre": "Tamal de dulce", "precio": 22}])
        relectura = next(v for v in turnos.vistos if "Turno de relectura" in v["prompt"])
        self.assertEqual(relectura["agente"], "cuadrilla-revisor")
        self.assertEqual(relectura["tools"], ["@kirocrew-core/cuadrilla_guardar_lectura"])
        # Sin el id ni la ruta de la foto, que son al azar y pueden traer «99» por casualidad.
        sin_azar = relectura["prompt"].replace(str(motor.almacen.carpeta(eid).resolve()), "<carpeta>").replace(eid, "<id>")
        for del_jefe in ("99", "ESLOGAN DEL JEFE", "DESCRIPCION DEL JEFE", "Tamal de dulce"):
            self.assertNotIn(del_jefe, sin_azar)
        self.assertIn(str(motor.almacen.carpeta(eid).resolve() / "foto.png"), relectura["prompt"])

    def test_el_rastro_de_la_relectura_dice_si_habia_foto(self):
        # r11: con esto el personaje dice «tu menú» o «tu mensaje» (app/backend/web/personaje/guion.js, leer_menu).
        lectura = [{"nombre": "Tamal verde de pollo", "precio": 25}, {"nombre": "Tamal de dulce", "precio": 99}]
        for foto in (True, False):
            motor, eid, _, _ = en_revision(lectura, foto=foto)
            fila = next(f for f in motor.almacen.obtener(eid)["rastro"] if f["herramienta"] == "cuadrilla_guardar_lectura")
            self.assertEqual(json.loads(fila["salida"]), {"productos": 2, "con_precio": 2, "foto": foto})

    def test_precio_distinto_se_le_pregunta_a_la_persona_y_se_rehace_todo(self):
        motor, eid, _, herr = en_revision([{"nombre": "Tamal verde de pollo", "precio": 25},
                                           {"nombre": "Tamal de dulce", "precio": 22}])
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "necesita_tu_ayuda")
        self.assertEqual(herr.llamadas, [], "no se comprueba nada mientras hay una duda")
        p = vista_publica(e)["pregunta"]
        self.assertEqual(p["de"], "revisor")
        self.assertIn("¿Cuánto cuesta Tamal de dulce?", p["texto"])  # b10 de r5-plan-ux: sin comillas
        self.assertEqual(p["opciones"], ["$22, así lo leyó el revisor en tu foto", "$99, así lo leyó el jefe en tu foto",
                                         "Otro precio"])
        revisor = next(t for t in e["tareas"] if t["id"] == "revisor")
        self.assertIn("1 de 2 precios coinciden", revisor["detalle"])

        self.assertTrue(asyncio.run(motor.responder(eid, "$22")))
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "trabajando")
        self.assertEqual([p["precio"] for p in e["negocio"]["productos"]], [25, 22])
        self.assertEqual(sorted(e["motivos_rehacer"]), ["cartel", "pagina", "posts"])
        self.assertIn("Tamal de dulce a $22", e["motivos_rehacer"]["pagina"])
        self.assertEqual(motor.cola.qsize(), 1)

    def test_otro_precio_pide_el_precio_y_luego_rehace(self):
        motor, eid, _, _ = en_revision([{"nombre": "Tamal verde de pollo", "precio": 25},
                                        {"nombre": "Tamal de dulce", "precio": 22}])
        asyncio.run(motor.responder(eid, "Otro precio"))
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "necesita_tu_ayuda")
        self.assertEqual(e["pregunta"]["opciones"], [])
        self.assertNotIn("número", e["pregunta"]["texto"])  # si no, la App mostraría el campo de teléfono
        asyncio.run(motor.responder(eid, "30"))
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "trabajando")
        self.assertEqual(e["negocio"]["productos"][1]["precio"], 30)

    def test_si_confirma_lo_del_plan_no_se_rehace_nada(self):
        motor, eid, _, _ = en_revision([{"nombre": "Tamal verde de pollo", "precio": 25},
                                        {"nombre": "Tamal de dulce", "precio": 22}])
        asyncio.run(motor.responder(eid, "$99"))
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "revisando")
        self.assertNotIn("motivos_rehacer", e)
        asyncio.run(motor._revisar(eid))
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "listo")
        fila = next(f for f in e["entrega"]["comprobante"] if f["prueba"] == "Precio: Tamal de dulce")
        self.assertEqual((fila["resultado"], fila["evidencia"]), ("ok", "Tú confirmaste $99."))

    def test_mas_de_tres_dudas_pide_el_menu_escrito(self):
        plan = [{"nombre": f"Producto {i}", "precio": 10 + i, "descripcion": ""} for i in range(5)]
        lectura = [{"nombre": f"Producto {i}", "precio": 50 + i} for i in range(5)]
        motor, eid, _, _ = en_revision(lectura, plan)
        e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "necesita_tu_ayuda")
        self.assertEqual(e["pregunta"]["opciones"], [])
        self.assertIn("escribes tu menú", e["pregunta"]["texto"])
        self.assertIn("foto más clara", e["pregunta"]["texto"])
        asyncio.run(motor.responder(eid, "Producto 0 a 10 pesos, ..."))
        self.assertEqual(motor.almacen.obtener(eid)["estado"], "planeando")  # el jefe vuelve a planear


class PruebasJefeSinFsRead(unittest.TestCase):
    def test_el_agente_jefe_no_tiene_fs_read(self):
        spec = json.loads((APP / "agents" / "jefe.json").read_text(encoding="utf-8"))
        self.assertNotIn("fs_read", spec["tools"])
        self.assertNotIn("fs_read", spec["prompt"])

    def test_el_turno_del_jefe_lleva_la_foto_pegada_y_sin_fs_read(self):
        class Graba:
            vistos = []

            async def run(self, prompt, **kw):
                self.vistos.append((prompt, kw["tools"]))
                return SimpleNamespace(reply="", credits=0, turns=0, stopped="")

        async def correr():
            with tempfile.TemporaryDirectory() as d:
                almacen = Almacen(Path(d))
                motor = Motor(almacen, HerrFalsas(), Graba(), dict(AJUSTES_BASE), "http://127.0.0.1:1")
                e = await almacen.crear("Mi menú", "5500000000", (PNG, "png"))
                await motor.procesar(e["id"])
                return str(almacen.carpeta(e["id"]).resolve() / "foto.png")
        ruta = asyncio.run(correr())
        prompt, tools = Graba.vistos[0]
        self.assertNotIn("fs_read", tools)
        self.assertNotIn("fs_read", prompt)
        self.assertIn(ruta, prompt)  # la ruta absoluta hace que Kiro Crew pegue la imagen


class PruebasWhatsappDeLaFoto(unittest.TestCase):
    """C (r4-jurado-1): un teléfono que se ve en la foto no basta; la persona tiene que escribirlo."""

    def test_el_jefe_pregunta_citando_el_de_la_foto_y_solo_vale_el_que_escribe(self):
        class Graba:
            vistos = []

            async def run(self, prompt, **kw):
                self.vistos.append(prompt)
                return SimpleNamespace(reply="", credits=0, turns=0, stopped="")

        plan = {"nombre": "Tamales Doña Chayo", "eslogan": "e", "descripcion": "d",
                "productos": json.dumps([{"nombre": "Tamal", "precio": 25}]), "piezas": ["pagina"],
                "whatsapp": "55 1234 5678"}

        async def correr():
            with tempfile.TemporaryDirectory() as d:
                almacen = Almacen(Path(d))
                motor = Motor(almacen, HerrFalsas(), Graba(), dict(AJUSTES_BASE), "http://127.0.0.1:1")
                e = await almacen.crear("Quiero vender mis tamales, te mando mi menú", None, (PNG, "png"))
                await almacen.cambiar(e["id"], lambda e: e.__setitem__("estado", "planeando"))
                prompt = motor._prompt_jefe(almacen.obtener(e["id"]), recordatorio=False)
                # El 55 1234 5678 solo está en la foto: guardar el plan con él se rechaza.
                antes = await motor.herramienta_agente("cuadrilla_guardar_plan", {"encargo_id": e["id"], **plan})
                await motor.herramienta_agente("cuadrilla_preguntar", {
                    "encargo_id": e["id"], "pregunta": "En tu foto vemos el 55 1234 5678. ¿A ese número de "
                    "WhatsApp te mandan los pedidos? Escríbelo aquí, o escribe el que uses."})
                await motor.responder(e["id"], "sí, el 55 1234 5678")
                await almacen.cambiar(e["id"], lambda e: e.__setitem__("estado", "planeando"))
                despues = await motor.herramienta_agente("cuadrilla_guardar_plan", {"encargo_id": e["id"], **plan})
                await motor.parar()
                return prompt, antes, despues
        prompt, antes, despues = asyncio.run(correr())
        self.assertIn("solo vale si la persona lo escribe", prompt)
        self.assertIn("En tu foto vemos el", prompt)
        self.assertIs(antes["ok"], False)
        self.assertIn("no lo dio la persona", antes["error"])
        self.assertIs(despues["ok"], True, despues)
        spec = json.loads((APP / "agents" / "jefe.json").read_text(encoding="utf-8"))
        self.assertIn("aunque se vea en su foto", spec["prompt"])


class PruebasOficios(unittest.TestCase):
    def test_tipo(self):
        self.assertEqual(validar.tipo(None), ("comida", ""))
        self.assertEqual(validar.tipo("Servicio"), ("servicio", ""))
        self.assertIsNone(validar.tipo("tienda")[0])

    def test_duracion(self):
        p, _ = validar.productos(json.dumps([{"nombre": "Corte", "precio": 120, "duracion": "45 min"}]))
        self.assertEqual(p[0]["duracion"], "45 min")
        p, _ = validar.productos(json.dumps([{"nombre": "Corte", "precio": 120, "duracion": 45}]))
        self.assertEqual(p[0]["duracion"], "45 min")  # un número son minutos, como en herramientas/
        p, _ = validar.productos(json.dumps([{"nombre": "Corte", "precio": 120, "duracion": "x" * 30}]))
        self.assertEqual(len(p[0]["duracion"]), 30)
        p, motivo = validar.productos(json.dumps([{"nombre": "Corte", "precio": 120, "duracion": "x" * 31}]))
        self.assertIsNone(p)
        self.assertIn("duración", motivo)
        p, _ = validar.productos(json.dumps([{"nombre": "Tamal", "precio": 25}]))
        self.assertNotIn("duracion", p[0])


class PruebasComparar(unittest.TestCase):
    def test_empareja_nombres_parecidos_y_precios_en_otra_forma(self):
        cot = comparar.cotejar([{"nombre": "Champurrado (vaso de medio litro)", "precio": "25 pesos"}],
                               [{"nombre": "Champurrado, vaso de medio litro", "precio": 25}])
        self.assertEqual((cot["bien"], cot["dudas"]), (1, []))

    def test_producto_de_mas_y_de_menos_son_dudas(self):
        cot = comparar.cotejar([{"nombre": "Atole", "precio": 20}],
                               [{"nombre": "Tamal de dulce", "precio": 22}])
        self.assertEqual(sorted(d["tipo"] for d in cot["dudas"]), ["falta", "sobra"])

    def test_respuestas(self):
        self.assertEqual(comparar.respuesta("$22"), {"precio": 22})
        self.assertEqual(comparar.respuesta("Sí, a $25"), {"precio": 25})
        self.assertEqual(comparar.respuesta("No lo vendo"), {"no_vende": True})
        self.assertEqual(comparar.respuesta("Otro precio"), {"otro": True})
        self.assertEqual(comparar.respuesta("no sé"), {})


if __name__ == "__main__":
    unittest.main()
