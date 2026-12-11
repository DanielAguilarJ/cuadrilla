"""Textos que ve la persona y viven en el motor (a4 de r5-plan-ux, entregas/ui-r1-textos.md).

M1-M7 (motor.py) y C1-C4 (comparar.py): sin «el plan», sin «trabajador» ni «pieza», y sin el
nombre de una excepción, que va solo al rastro. Los nombres de `prueba` no cambian: la pantalla
los usa como clave.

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

from backend import comparar, motor as motor_mod  # noqa: E402
from backend.estado import Almacen, vista_publica  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

PLAN = [{"nombre": "Tamal verde", "precio": 25, "descripcion": ""},
        {"nombre": "Champurrado", "precio": 25, "descripcion": ""}]
JPG = b"\xff\xd8\xff\xe0" + b"0" * 32


class HerrFalsas:
    async def correr(self, nombre, entrada):
        return {"comprobante": [{"prueba": "La página abre", "resultado": "fallo", "evidencia": "404"}],
                "todo_ok": False}, 0.1


class TurnosFalsos:
    """Relee bien; al comprobar, falla una prueba y (si devolver) devuelve la página."""

    def __init__(self, lectura, devolver):
        self.lectura, self.devolver, self.motor, self.prompts = lectura, devolver, None, []

    async def run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
        self.prompts.append(prompt)
        eid = prompt.split("Encargo ", 1)[1].split(".", 1)[0]
        if "Turno de relectura" in prompt:
            await self.motor.herramienta_agente("cuadrilla_guardar_lectura",
                                                {"encargo_id": eid, "productos": json.dumps(self.lectura)})
        elif "Turno de comprobación" in prompt:
            await self.motor.herramienta_agente("cuadrilla_comprobar", {"encargo_id": eid})
            if self.devolver:
                await self.motor.herramienta_agente("cuadrilla_devolver", {
                    "encargo_id": eid, "tarea": "pagina", "motivo": "La página abre: respondió 404"})
        return SimpleNamespace(reply="hecho", credits=0, turns=1, stopped="")


def nuevo(lectura=PLAN, devolver=True):
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    turnos = TurnosFalsos(lectura, devolver)
    m = Motor(Almacen(Path(d)), HerrFalsas(), turnos, dict(AJUSTES_BASE), "http://127.0.0.1:1")
    turnos.motor = m
    return m, turnos


async def crear(m):
    e = await m.almacen.crear("Quiero vender mis tamales. Aquí va la foto de mi menú.", "5500000000", (JPG, "jpg"))

    def fn(e):
        e["negocio"] = {"tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "",
                        "productos": [dict(p) for p in PLAN], "whatsapp": "525500000000"}
        e["piezas"] = ["pagina"]
        e["archivos"] = {"url": "https://cuadrilla-prueba.pages.dev/", "pdf": "", "posts": []}
        e["estado"] = "trabajando"
    await m.almacen.cambiar(e["id"], fn)
    return e["id"]


class Detalles:
    """Cada detalle que el motor le pone a una tarea, en orden: [(tarea, estado, detalle)]."""

    def __enter__(self):
        self.vistos, original = [], motor_mod.poner_tarea

        def anotar(e, tid, estado, detalle=None, *a, **k):
            self.vistos.append((tid, estado, detalle))
            return original(e, tid, estado, detalle, *a, **k)
        self.parche = mock.patch.object(motor_mod, "poner_tarea", anotar)
        self.parche.start()
        return self

    def __exit__(self, *exc):
        self.parche.stop()

    def de(self, tid):
        return [d for t, _, d in self.vistos if t == tid]


class PruebasMotor(unittest.TestCase):
    def test_m1_la_excepcion_va_al_rastro_y_no_a_la_pantalla(self):
        m, _ = nuevo()

        async def correr():
            eid = await crear(m)

            async def roto(_eid):
                raise ValueError("algo interno")
            m.procesar = roto
            bucle = asyncio.create_task(m._bucle())
            m.encolar(eid)
            for _ in range(200):
                await asyncio.sleep(0.01)
                if m.almacen.obtener(eid)["estado"] == "fallo":
                    break
            bucle.cancel()
            return m.almacen.obtener(eid)
        e = asyncio.run(correr())
        self.assertEqual(e["motivo_fallo"],
                         "Algo se rompió de nuestro lado, no por tu encargo. Inténtalo otra vez en unos minutos.")
        v = vista_publica(e)
        self.assertNotIn("ValueError", json.dumps([v.get("motivo_fallo"), v["tareas"], v.get("entrega")],
                                                  ensure_ascii=False))
        self.assertIn("ValueError", json.dumps(e["rastro"], ensure_ascii=False))

    def test_m2_m5_m6_devolucion_y_ayudante_que_no_termina(self):
        m, _ = nuevo()
        with Detalles() as d:
            async def correr():
                eid = await crear(m)
                await m._revisar(eid)
                return m.almacen.obtener(eid)
            e = asyncio.run(correr())
        self.assertIn("Encontró 1 cosa que no funciona y se la regresa a quien la hizo para que la rehaga.",
                      d.de("revisor"))
        self.assertIn("El revisor te la regresó para rehacerla. La está haciendo otra vez.", d.de("pagina"))
        self.assertEqual(e["motivo_fallo"], "Un ayudante no pudo terminar su parte.")
        # El motivo técnico no va a ninguna tarjeta; queda en las devoluciones (rastro) y en el prompt.
        self.assertNotIn("respondió 404", json.dumps(d.vistos, ensure_ascii=False))
        self.assertIn("respondió 404", json.dumps(e["devoluciones"], ensure_ascii=False))

    def test_b17_las_publicaciones_dicen_donde_van(self):
        # revision/r7-uso.md, B17, y r9-impeccable N14: la misma frase que la entrega («Sirven para Facebook,
        # Instagram y WhatsApp.»). Los posts son cuadrados: en el estado de WhatsApp salen con franjas negras.
        self.assertEqual(motor_mod.DETALLE_INICIO["posts"],
                         "Está escribiendo 3 publicaciones para Facebook, Instagram y WhatsApp.")
        self.assertNotIn("estado", motor_mod.DETALLE_INICIO["posts"])

    def test_m5_en_plural(self):
        self.assertEqual(motor_mod.encontro(2), "Encontró 2 cosas que no funcionan y se las regresa a quien "
                                                 "las hizo para que las rehaga.")

    def test_m3_falla_sin_nadie_que_rehaga(self):
        m, _ = nuevo(devolver=False)

        async def correr():
            eid = await crear(m)
            await m._revisar(eid)
            return m.almacen.obtener(eid)
        self.assertEqual(asyncio.run(correr())["motivo_fallo"],
                         "El revisor encontró algo que no funciona y no se pudo rehacer.")

    def test_m4_tres_revisiones(self):
        m, _ = nuevo()

        async def rehecha(*a, **k):
            return True
        m._trabajar = rehecha

        async def correr():
            eid = await crear(m)
            await m._revisar(eid)
            return m.almacen.obtener(eid)
        self.assertEqual(asyncio.run(correr())["motivo_fallo"],
                         "El revisor revisó tres veces y algo seguía sin funcionar.")

    def test_m7_rehace_con_lo_que_confirmaste(self):
        lectura = PLAN + [{"nombre": "Atole de arroz", "precio": 20}]
        m, turnos = nuevo(lectura)
        with Detalles() as d:
            async def correr():
                eid = await crear(m)
                await m._revisar(eid)  # «¿También vendes Atole de arroz…?»
                assert m.almacen.obtener(eid)["estado"] == "necesita_tu_ayuda"
                await m.responder(eid, "Sí, a $20")
                await m.procesar(eid)
                return m.almacen.obtener(eid)
            e = asyncio.run(correr())
        self.assertIn("La rehace con lo que confirmaste: que también vendes Atole de arroz a $20.", d.de("pagina"))
        trabajo = [p for p in turnos.prompts if "Turno de relectura" not in p and "Turno de comprobación" not in p]
        self.assertTrue(any("tú confirmaste que también vendes Atole de arroz a $20" in p for p in trabajo))
        self.assertEqual(e["devoluciones"][-1]["motivo"], "tú confirmaste que también vendes Atole de arroz a $20")


class PruebasCotejo(unittest.TestCase):
    def evidencia(self, leidos, plan, prueba):
        cot = comparar.cotejar(leidos, plan, fuente="tu foto")
        return next(f["evidencia"] for f in cot["filas"] if f["prueba"] == prueba)

    def test_c1_no_lo_encontro(self):
        self.assertEqual(self.evidencia([], [{"nombre": "Guajolota", "precio": 35}], "Precio: Guajolota"),
                         "Tu página iba a llevar Guajolota a $35, pero el revisor no lo encontró en tu foto.")

    def test_c2_mismo_precio(self):
        self.assertEqual(self.evidencia([{"nombre": "Guajolota", "precio": 35}], [{"nombre": "Guajolota", "precio": 35}],
                                        "Precio: Guajolota"),
                         "El revisor leyó $35 en tu foto: es el mismo precio de tu página.")

    def test_c3_otro_precio(self):
        self.assertEqual(self.evidencia([{"nombre": "Guajolota", "precio": 30}], [{"nombre": "Guajolota", "precio": 35}],
                                        "Precio: Guajolota"),
                         "El revisor leyó $30 en tu foto, y tu página iba a decir $35.")

    def test_c4_no_esta_en_tu_pagina(self):
        self.assertEqual(self.evidencia([{"nombre": "Atole", "precio": 20}], [], "Producto: Atole"),
                         "El revisor leyó Atole a $20 en tu foto, pero no está en tu página.")

    def test_ninguna_evidencia_dice_el_plan(self):
        cot = comparar.cotejar([{"nombre": "Atole", "precio": 20}, {"nombre": "Guajolota", "precio": 30}],
                               [{"nombre": "Guajolota", "precio": 35}, {"nombre": "Pambazo", "precio": 30}])
        self.assertFalse([f for f in cot["filas"] if "plan" in f["evidencia"]])


if __name__ == "__main__":
    unittest.main()
