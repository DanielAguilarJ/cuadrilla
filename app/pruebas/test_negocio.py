"""El negocio del encargo en la API local (núcleo r6, parte 6).

GET /api/encargos/{id} trae `negocio`: {nombre, tipo, productos: [{nombre, precio}], whatsapp}
como lo guardó cuadrilla_guardar_plan, o null antes del plan. El WhatsApp solo sale por la API
local: el puente y el conector lo quitan (puente/test, mcp/test).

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

PRODUCTOS = [{"nombre": "Tamal verde de pollo", "precio": 25, "descripcion": "Con salsa verde."},
             {"nombre": "Champurrado", "precio": 25.5, "descripcion": ""}]


def motor_y_almacen():
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    almacen = Almacen(Path(d))
    return Motor(almacen, SimpleNamespace(), SimpleNamespace(), dict(AJUSTES_BASE), "http://127.0.0.1:1"), almacen


class PruebasNegocioPublico(unittest.TestCase):
    def test_antes_del_plan_es_null_y_despues_trae_lo_que_guardo_el_jefe(self):
        motor, almacen = motor_y_almacen()

        async def correr():
            e = await almacen.crear("Vendo tamales: verde de pollo a $25 y champurrado a $25.50.", "55 1234 5678", None)
            antes = vista_publica(almacen.obtener(e["id"]))["negocio"]
            await almacen.cambiar(e["id"], lambda e: e.__setitem__("estado", "planeando"))
            r = await motor.herramienta_agente("cuadrilla_guardar_plan", {
                "encargo_id": e["id"], "tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "",
                "descripcion": "", "productos": json.dumps(PRODUCTOS), "piezas": ["pagina"],
                "whatsapp": "55 1234 5678", "resumen": ""})
            return antes, r, vista_publica(almacen.obtener(e["id"]))["negocio"]
        antes, r, despues = asyncio.run(correr())
        self.assertIsNone(antes)
        self.assertTrue(r.get("ok"), r)
        self.assertEqual(despues, {"nombre": "Tamales Doña Chayo", "tipo": "comida",
                                   "productos": [{"nombre": "Tamal verde de pollo", "precio": 25},
                                                 {"nombre": "Champurrado", "precio": 25.5}],
                                   "whatsapp": "525512345678"})


if __name__ == "__main__":
    unittest.main()
