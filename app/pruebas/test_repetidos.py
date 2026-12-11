"""Núcleo r6, parte 4: un producto que la persona confirmó no aparece dos veces en su página.

En el encargo real 20261211-738761e3 (00:42) el revisor leyó «De dulce» y el jefe «Tamal de dulce».
Sin emparejarlos hubo dos preguntas («¿Vendes Tamal de dulce…?» y «¿Vendes De dulce…?»), la persona
dijo que sí a las dos y la página publicó el producto dos veces. Ahora, si de cada lado queda uno
sin pareja con el mismo precio, se hace una sola pregunta: «¿De dulce y Tamal de dulce, de $22,
son el mismo?». La prueba usa la lectura de esa noche sin la pasada de c0061a6 (un nombre dentro
del otro) y otra variante que esa pasada no empareja («Pollo verde» y «Tamal verde de pollo»).

Sin red ni agentes. Uso: python -m unittest discover -s app/pruebas
"""

import asyncio
import atexit
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend import comparar, validar  # noqa: E402
from backend.estado import Almacen, vista_publica  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

# La relectura y el plan del encargo real 20261211-738761e3.
LEIDOS = [{"nombre": "Verde de pollo", "precio": 25}, {"nombre": "Rojo de puerco", "precio": 25},
          {"nombre": "Rajas con queso", "precio": 25}, {"nombre": "De dulce", "precio": 22},
          {"nombre": "Guajolota", "precio": 35}, {"nombre": "Champurrado", "precio": 25}]
PLAN = [{"nombre": "Tamal verde de pollo", "precio": 25, "descripcion": ""},
        {"nombre": "Tamal rojo de puerco", "precio": 25, "descripcion": ""},
        {"nombre": "Tamal de rajas con queso", "precio": 25, "descripcion": ""},
        {"nombre": "Tamal de dulce", "precio": 22, "descripcion": ""},
        {"nombre": "Guajolota", "precio": 35, "descripcion": ""},
        {"nombre": "Champurrado", "precio": 25, "descripcion": ""}]
SIN_C0061A6 = mock.patch.object(comparar, "_pasada_dentro", lambda *a, **k: None)
JPG = b"\xff\xd8\xff\xe0" + b"0" * 32


class HerrFalsas:
    async def correr(self, nombre, entrada):
        return {"comprobante": [{"prueba": "La página abre", "resultado": "ok", "evidencia": "200"}], "todo_ok": True}, 0.1


class TurnosFalsos:
    def __init__(self, lectura):
        self.lectura, self.motor = lectura, None

    async def run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
        eid = prompt.split("Encargo ", 1)[1].split(".", 1)[0]
        if "Turno de relectura" in prompt:
            await self.motor.herramienta_agente("cuadrilla_guardar_lectura",
                                                {"encargo_id": eid, "productos": json.dumps(self.lectura)})
        elif "Turno de comprobación" in prompt:
            await self.motor.herramienta_agente("cuadrilla_comprobar", {"encargo_id": eid})
        return SimpleNamespace(reply="hecho", credits=0, turns=1, stopped="")


def revisar(lectura=LEIDOS, plan=PLAN):
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    turnos = TurnosFalsos(lectura)
    motor = Motor(Almacen(Path(d)), HerrFalsas(), turnos, dict(AJUSTES_BASE), "http://127.0.0.1:1")
    turnos.motor = motor

    async def correr():
        e = await motor.almacen.crear("Quiero vender mis tamales. Aquí va la foto de mi menú.", "5500000000", (JPG, "jpg"))

        def fn(e):
            e["negocio"] = {"tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "",
                            "productos": [dict(p) for p in plan], "whatsapp": "525500000000"}
            e["piezas"] = ["pagina"]
            e["archivos"] = {"url": "https://cuadrilla-prueba.pages.dev/", "pdf": "", "posts": []}
            e["estado"] = "trabajando"
        await motor.almacen.cambiar(e["id"], fn)
        await motor._revisar(e["id"])
        return e["id"]
    return motor, asyncio.run(correr())


class PruebasUnaSolaPregunta(unittest.TestCase):
    def test_la_lectura_de_esa_noche_sin_c0061a6_da_una_sola_pregunta(self):
        with SIN_C0061A6:
            cot = comparar.cotejar(LEIDOS, PLAN, fuente="tu menú")
        self.assertEqual(cot["bien"], 5)
        self.assertEqual([d["tipo"] for d in cot["dudas"]], ["mismo"])
        p = comparar.pregunta(cot["dudas"][0], "tu menú")
        self.assertEqual(p["texto"], "¿De dulce y Tamal de dulce, de $22, son el mismo?")
        self.assertEqual(p["opciones"], ["Sí, es el mismo", "No, son dos distintos"])
        fila = next(f for f in cot["filas"] if f["resultado"] == "fallo")
        self.assertEqual(fila["prueba"], "Precio: Tamal de dulce")
        self.assertNotIn("el plan", fila["evidencia"])

    def test_pollo_verde_y_tamal_verde_de_pollo(self):
        leidos = [dict(x) for x in LEIDOS]
        leidos[0] = {"nombre": "Pollo verde", "precio": 25}
        cot = comparar.cotejar(leidos, PLAN)
        self.assertEqual([(d["tipo"], d["otro_nombre"], d["nombre"]) for d in cot["dudas"]],
                         [("mismo", "Pollo verde", "Tamal verde de pollo")])

    def test_si_hay_dos_candidatos_no_se_juntan(self):
        leidos = [{"nombre": "Pollo verde", "precio": 25}, {"nombre": "Mole", "precio": 25}]
        cot = comparar.cotejar(leidos, [{"nombre": "Tamal verde de pollo", "precio": 25}])
        self.assertEqual(sorted(d["tipo"] for d in cot["dudas"]), ["falta", "falta", "sobra"])

    def test_con_precio_distinto_no_se_pregunta_si_son_el_mismo(self):
        cot = comparar.cotejar([{"nombre": "Pollo verde", "precio": 28}], [{"nombre": "Tamal verde de pollo", "precio": 25}])
        self.assertEqual(sorted(d["tipo"] for d in cot["dudas"]), ["falta", "sobra"])

    def test_una_lectura_con_un_producto_dos_veces_no_pregunta_si_tambien_lo_vende(self):
        leidos = LEIDOS + [{"nombre": "Guajolota", "precio": 35}]
        cot = comparar.cotejar(leidos, PLAN)
        self.assertEqual(cot["dudas"], [])

    def test_las_respuestas(self):
        for t in ("Sí, es el mismo", "si", "es el mismo", "Sí"):
            self.assertEqual(comparar.respuesta_mismo(t), "mismo", t)
        for t in ("No, son dos distintos", "no", "son distintos", "No, son diferentes"):
            self.assertEqual(comparar.respuesta_mismo(t), "distintos", t)
        self.assertEqual(comparar.respuesta_mismo("quién sabe"), "")


class PruebasEnElMotor(unittest.TestCase):
    def test_es_el_mismo_no_repite_ni_rehace(self):
        with SIN_C0061A6:
            motor, eid = revisar()
            e = motor.almacen.obtener(eid)
            self.assertEqual(e["estado"], "necesita_tu_ayuda")
            self.assertEqual(vista_publica(e)["pregunta"]["texto"], "¿De dulce y Tamal de dulce, de $22, son el mismo?")
            self.assertTrue(asyncio.run(motor.responder(eid, "Sí, es el mismo")))
            e = motor.almacen.obtener(eid)
            self.assertEqual(e["estado"], "revisando")  # nada que rehacer
            self.assertEqual([p["nombre"] for p in e["negocio"]["productos"]], [p["nombre"] for p in PLAN])
            asyncio.run(motor._revisar(eid))
            e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "listo")
        nombres = [validar.normalizar_nombre(p["nombre"]) for p in e["negocio"]["productos"]]
        self.assertEqual(len(nombres), len(set(nombres)))
        self.assertNotIn("de dulce", nombres)

    def test_son_dos_distintos_agrega_el_otro(self):
        with SIN_C0061A6:
            motor, eid = revisar()
            asyncio.run(motor.responder(eid, "No, son dos distintos"))
            e = motor.almacen.obtener(eid)
        self.assertEqual(e["estado"], "trabajando")
        self.assertEqual([p["nombre"] for p in e["negocio"]["productos"]][-1], "De dulce")


class PruebasPlanSinRepetidos(unittest.TestCase):
    def test_el_plan_no_puede_traer_un_producto_dos_veces(self):
        p, motivo = validar.productos(json.dumps([{"nombre": "Tamal de dulce", "precio": 22},
                                                  {"nombre": "tamal  de DULCE", "precio": 22}]))
        self.assertIsNone(p)
        self.assertIn("dos veces", motivo)


if __name__ == "__main__":
    unittest.main()
