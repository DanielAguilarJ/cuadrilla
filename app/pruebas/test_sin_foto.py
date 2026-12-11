"""Núcleo r6, parte 1: sin foto, ningún precio del plan sale de la nada.

Si el encargo no trae foto, cada precio que guarda el jefe tiene que estar escrito en el texto
de la persona o en sus respuestas, leído con el lector estricto de M-2 (validar.leer_precio y
app/pruebas/vectores-precio.json). Si no, cuadrilla_guardar_plan no guarda el plan y el jefe
recibe un mensaje para preguntarle los precios con cuadrilla_preguntar.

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

from backend import validar  # noqa: E402
from backend.estado import Almacen  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

JPG = b"\xff\xd8\xff\xe0" + b"0" * 32
VECTORES = json.loads((Path(__file__).with_name("vectores-precio.json")).read_text(encoding="utf-8"))["casos"]


def guardar(texto, productos, foto=False, respuestas=(), whatsapp="5500000000"):
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    m = Motor(Almacen(Path(d)), SimpleNamespace(), SimpleNamespace(), dict(AJUSTES_BASE), "http://127.0.0.1:1")

    async def correr():
        e = await m.almacen.crear(texto, whatsapp, (JPG, "jpg") if foto else None)

        def fn(e):
            e["estado"] = "planeando"
            for r in respuestas:
                e["conversacion"].append({"pregunta": "¿Cuánto cuesta?", "respuesta": r, "cuando": "", "origen": "jefe"})
        await m.almacen.cambiar(e["id"], fn)
        r = await m.herramienta_agente("cuadrilla_guardar_plan", {
            "encargo_id": e["id"], "nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "",
            "productos": json.dumps(productos, ensure_ascii=False), "whatsapp": "5500000000",
            "piezas": ["pagina"], "resumen": "Página."})
        return r, m.almacen.obtener(e["id"])
    return asyncio.run(correr())


TAMALES = [{"nombre": "Tamal verde", "precio": 25}, {"nombre": "Champurrado", "precio": 30}]


class PruebasSinFoto(unittest.TestCase):
    def test_precios_inventados_no_se_guardan(self):
        r, e = guardar("Quiero vender mis tamales en línea", TAMALES)
        self.assertIs(r["ok"], False)
        self.assertIn("no hay foto", r["error"])
        self.assertIn("cuadrilla_preguntar", r["error"])
        self.assertIn("Tamal verde a $25", r["error"])
        self.assertIsNone(e["negocio"])

    def test_basta_que_falte_uno(self):
        r, _ = guardar("Tamal verde a $25. También vendo champurrado.", TAMALES)
        self.assertIs(r["ok"], False)
        self.assertIn("Champurrado a $30", r["error"])
        self.assertNotIn("Tamal verde a $25", r["error"])

    def test_los_que_escribio_si_se_guardan(self):
        r, e = guardar("Tamal verde $25 y champurrado 30 pesos", TAMALES)
        self.assertIs(r["ok"], True, r)
        self.assertEqual([p["precio"] for p in e["negocio"]["productos"]], [25, 30])

    def test_o_los_que_respondio(self):
        r, _ = guardar("Quiero vender mis tamales", TAMALES, respuestas=["el verde a 25 y el champurrado a $30"])
        self.assertIs(r["ok"], True, r)

    def test_el_whatsapp_no_cuenta_como_precio(self):
        # 55 0000 0000: el «55» del número no puede pasar por el precio de un producto de $55.
        r, _ = guardar("Mi WhatsApp es 55 0000 0000", [{"nombre": "Guajolota", "precio": 55}])
        self.assertIs(r["ok"], False)

    def test_con_foto_sigue_la_relectura(self):
        r, _ = guardar("Te mando mi menú", TAMALES, foto=True)
        self.assertIs(r["ok"], True, r)

    def test_se_lee_con_el_lector_de_m2(self):
        # Cada vector «ok» escrito por la persona deja guardar su precio; «$1,250» no es $1.25.
        for c in VECTORES:
            if c["resultado"] != "ok" or not isinstance(c["entrada"], str):
                continue
            with self.subTest(entrada=c["entrada"]):
                precio = validar.numero_precio(validar.leer_precio(c["entrada"])[0])
                r, _ = guardar(f"Pastel {c['entrada']}", [{"nombre": "Pastel", "precio": precio}])
                self.assertIs(r["ok"], True, r)
        r, _ = guardar("Pastel $1,250", [{"nombre": "Pastel", "precio": 1.25}])
        self.assertIs(r["ok"], False)


if __name__ == "__main__":
    unittest.main()
