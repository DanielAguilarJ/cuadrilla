"""Núcleo r8: un turno que Kiro corta por límite de uso o de cuota (revision/r6-trampas.md, fallas 2 y 3).

El 11-dic a las 02:25 la trampa t3 falló con «You've reached your monthly usage limit … Retrying will
not help until the limit resets» en los dos turnos del jefe. El motor lanzó el segundo intento y la
persona leyó «El jefe no logró armar un plan con tu encargo.», como si hubiera pedido algo mal. Ahora no
hay segundo intento en ningún paso (jefe, ayudantes, relectura y revisor), el encargo falla con un motivo
propio y el error con su request_id va solo al rastro.

Núcleo r9 (revision/r7-uso.md, B5): el motivo ya no habla de «Kiro» ni de «turnos» ni promete «en un rato».
Tampoco dice «Tu encargo está guardado»: «Intentar otra vez» hace un encargo nuevo con lo que recuerda la
pestaña (sessionStorage); con la pestaña cerrada la App lo reenvía sin la foto, y el panel de Deska nunca la
manda (app/backend/web/cuadrilla.js en el clic de #f-otra; deska/app.js en el de b-reintentar). Dice «Tu
encargo está bien».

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

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend.estado import Almacen, vista_publica  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

SIN_CUOTA = "La cuadrilla llegó a su límite de trabajo por ahora. Tu encargo está bien: vuelve a intentarlo más tarde."
# El texto exacto del turno de t3 (revision/r6-trampas/t3/t3-rastro.json).
ERROR_CUOTA = ("You've reached your monthly usage limit. Please return next month to continue building. Retrying "
               "will not help until the limit resets. Check your plan's usage allowance, or switch to a model or "
               "account tier with remaining capacity. (request_id: 381f3b74-697d-4b5f-a842-92854b48a0a4)")
JPG = b"\xff\xd8\xff\xe0" + b"0" * 32
PLAN = [{"nombre": "Tamal verde", "precio": 25, "descripcion": ""}]


class AcpError(Exception):
    """Como el error que devuelve el turno de Kiro Crew."""


class HerrFalsas:
    async def correr(self, nombre, entrada):
        return {"comprobante": [{"prueba": "La página abre", "resultado": "ok", "evidencia": "200"}], "todo_ok": True}, 0.1


class TurnosFalsos:
    """Falla con *error* en los turnos cuya etiqueta empieza con *donde*; los demás hacen su parte."""

    def __init__(self, donde, error=ERROR_CUOTA, relee=True):
        self.donde, self.error, self.relee, self.motor, self.vistos = donde, error, relee, None, []

    async def run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
        self.vistos.append(label)
        eid = prompt.split("Encargo ", 1)[1].split(".", 1)[0]
        relectura = "Turno de relectura" in prompt
        etapa = "relectura" if relectura else label.split("-", 1)[0]
        if etapa in self.donde:
            raise AcpError(self.error)
        if relectura:
            await self.motor.herramienta_agente("cuadrilla_guardar_lectura",
                                                {"encargo_id": eid, "productos": json.dumps(PLAN)})
        return SimpleNamespace(reply="hecho", credits=0, turns=1, stopped="")


def correr(donde, estado="recibido", piezas=("pagina",), error=ERROR_CUOTA):
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    turnos = TurnosFalsos(donde, error)
    m = Motor(Almacen(Path(d)), HerrFalsas(), turnos, dict(AJUSTES_BASE), "http://127.0.0.1:1")
    turnos.motor = m

    async def ir():
        e = await m.almacen.crear("Quiero vender mis tamales. Aquí va la foto de mi menú.", "5500000000", (JPG, "jpg"))
        if estado != "recibido":
            def fn(e):
                e["negocio"] = {"tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "",
                                "productos": [dict(p) for p in PLAN], "whatsapp": "525500000000"}
                e["piezas"] = list(piezas)
                e["archivos"] = {"url": "https://cuadrilla-prueba.pages.dev/", "pdf": "", "posts": []}
                e["estado"] = estado
            await m.almacen.cambiar(e["id"], fn)
        await m.procesar(e["id"])
        return m.almacen.obtener(e["id"])
    return asyncio.run(ir()), turnos


class PruebasSinCuota(unittest.TestCase):
    def comprobar(self, e, tarea, turnos_esperados):
        v = vista_publica(e)
        self.assertEqual(e["estado"], "fallo")
        self.assertEqual(e["motivo_fallo"], SIN_CUOTA)
        self.assertEqual(next(t for t in v["tareas"] if t["id"] == tarea)["detalle"], SIN_CUOTA)
        # B5: palabras que la persona no entiende o que no son ciertas («guardado»: ver arriba).
        for jerga in ("Kiro", "turno", "en un rato", "guardado"):
            self.assertNotIn(jerga, e["motivo_fallo"])
        self.assertIs(v["rechazado"], False)
        self.assertIs(v["sin_cuota"], True)
        self.assertEqual(len(e["turnos"]), turnos_esperados)
        # Lo técnico solo en el rastro: ni en la vista pública (App, puente y conector la leen) ni en la entrega.
        publica = json.dumps(v, ensure_ascii=False)
        for tecnico in ("usage limit", "request_id", "381f3b74", "AcpError", "Retrying"):
            self.assertNotIn(tecnico, publica)
        self.assertIn("381f3b74-697d-4b5f-a842-92854b48a0a4", json.dumps(e["rastro"]))

    def test_jefe_un_solo_intento(self):
        e, turnos = correr({"jefe"})
        self.comprobar(e, "jefe", 1)
        self.assertEqual(len(turnos.vistos), 1)

    def test_ayudante_un_solo_intento(self):
        e, _ = correr({"pagina"}, estado="trabajando")
        self.comprobar(e, "pagina", 1)

    def test_ayudantes_en_paralelo_un_intento_cada_uno(self):
        # Con la página hecha, el cartel y los posts van juntos: los dos se cortan, ninguno repite.
        d_cartel = {"cartel", "posts"}
        e, turnos = correr(d_cartel, estado="trabajando", piezas=("cartel", "posts"))
        self.assertEqual(sorted(x.split("-")[0] for x in turnos.vistos), ["cartel", "posts"])
        self.comprobar(e, "cartel", 2)

    def test_el_otro_ayudante_termina_antes_del_fallo(self):
        # Los posts se cortan por cuota al instante y el cartel tarda: el fallo se escribe cuando el cartel
        # ya terminó, no mientras sigue trabajando (después ya nadie toca el encargo).
        d = tempfile.mkdtemp()
        atexit.register(shutil.rmtree, d, True)

        class Lentos(TurnosFalsos):
            async def run(self, prompt, **k):
                if k["label"].startswith("cartel"):
                    await asyncio.sleep(0.05)
                    self.vistos.append(k["label"])
                    return SimpleNamespace(reply="hecho", credits=0, turns=1, stopped="")
                return await super().run(prompt, **k)
        turnos = Lentos({"posts"})
        m = Motor(Almacen(Path(d)), HerrFalsas(), turnos, dict(AJUSTES_BASE), "http://127.0.0.1:1")
        turnos.motor = m

        async def ir():
            e = await m.almacen.crear("Quiero vender mis tamales.", "5500000000", None)

            def fn(e):
                e["negocio"] = {"tipo": "comida", "nombre": "Tamales", "eslogan": "", "descripcion": "",
                                "productos": [dict(p) for p in PLAN], "whatsapp": "525500000000"}
                e["piezas"] = ["cartel", "posts"]
                e["archivos"] = {"url": "https://cuadrilla-prueba.pages.dev/", "pdf": "", "posts": []}
                e["estado"] = "trabajando"
            await m.almacen.cambiar(e["id"], fn)
            await m.procesar(e["id"])
            return [t["tarea"] for t in m.almacen.obtener(e["id"])["turnos"]], m.almacen.obtener(e["id"])
        tareas, e = asyncio.run(ir())
        self.assertEqual(sorted(tareas), ["cartel", "cartel", "posts"])  # el cartel no se corta, sí termina
        self.assertEqual(e["motivo_fallo"], SIN_CUOTA)

    def test_relectura_un_solo_intento(self):
        e, _ = correr({"relectura"}, estado="revisando")
        self.comprobar(e, "revisor", 1)

    def test_revisor_un_solo_intento(self):
        e, turnos = correr({"revisor"}, estado="revisando")
        self.comprobar(e, "revisor", 2)  # la relectura (bien) y una sola comprobación
        self.assertEqual(len(turnos.vistos), 2)

    def test_tambien_con_quota_en_ingles(self):
        e, _ = correr({"jefe"}, error="Monthly quota exceeded for this account "
                                      "(request_id: 381f3b74-697d-4b5f-a842-92854b48a0a4)")
        self.comprobar(e, "jefe", 1)

    def test_otro_error_sigue_con_dos_intentos_y_su_motivo(self):
        # Control: un error que no es de cuota se reintenta como antes y conserva su motivo.
        e, turnos = correr({"jefe"}, error="AcpAuthRequired: Not signed in to Kiro.")
        self.assertEqual(e["estado"], "fallo")
        self.assertEqual(len(turnos.vistos), 2)
        self.assertEqual(e["motivo_fallo"], "El jefe no logró armar un plan con tu encargo.")
        self.assertIs(vista_publica(e)["sin_cuota"], False)


if __name__ == "__main__":
    unittest.main()
