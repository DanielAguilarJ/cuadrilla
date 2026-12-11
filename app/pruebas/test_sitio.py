"""Cada encargo publica en su propio sitio y nadie publica en el del video.

Sin red: las herramientas son falsas y anotan con qué nombre se publicó.
Uso: python -m unittest discover -s app/pruebas
"""

import asyncio
import atexit
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend.estado import Almacen  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402


class HerrFalsas:
    def __init__(self):
        self.publicados = []

    async def correr(self, nombre, entrada):
        if nombre == "armar_pagina":
            Path(entrada["carpeta_salida"]).mkdir(parents=True, exist_ok=True)
            return {"carpeta": entrada["carpeta_salida"], "archivos": ["index.html"]}, 0.1
        if nombre == "publicar_pagina":
            self.publicados.append(entrada["nombre_sitio"])
            n = entrada["nombre_sitio"]
            return {"url": f"https://{n}.pages.dev/", "nombre_sitio": n,
                    "url_despliegue": f"https://abc123.{n}.pages.dev"}, 0.1
        raise AssertionError(nombre)


def publicar(n_encargos=2, ajustes=None, preparar=None):
    """Arma y publica la página de *n_encargos* encargos; devuelve (herr, motor, ids, respuestas)."""
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    almacen, herr = Almacen(Path(d)), HerrFalsas()
    motor = Motor(almacen, herr, SimpleNamespace(), dict(AJUSTES_BASE, **(ajustes or {})), "http://127.0.0.1:1")

    async def correr():
        ids, respuestas = [], []
        for _ in range(n_encargos):
            e = await almacen.crear("Quiero vender mis tamales", "5500000000", None)

            def fn(e):
                e["negocio"] = {"tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "",
                                "productos": [{"nombre": "Tamal", "precio": 25}], "whatsapp": "525500000000"}
                e["piezas"] = ["pagina"]
                e["estado"] = "trabajando"
                if preparar:
                    preparar(e)
            await almacen.cambiar(e["id"], fn)
            await motor.herramienta_agente("cuadrilla_armar_pagina", {"encargo_id": e["id"]})
            respuestas.append(await motor.herramienta_agente("cuadrilla_publicar_pagina", {"encargo_id": e["id"]}))
            ids.append(e["id"])
        return ids, respuestas
    ids, respuestas = asyncio.run(correr())
    return herr, motor, ids, respuestas


class PruebasSitio(unittest.TestCase):
    def test_dos_encargos_seguidos_no_comparten_sitio(self):
        herr, motor, ids, _ = publicar(2, ajustes={"nombre_sitio_fijo": "cuadrilla-pruebas-tamales"})
        self.assertEqual(len(herr.publicados), 2)
        self.assertNotEqual(herr.publicados[0], herr.publicados[1])
        for n in herr.publicados:
            self.assertTrue(n.startswith("cuadrilla-tamales-dona-chayo-"), n)
        # La dirección del despliegue queda en la entrega como evidencia.
        a = motor.almacen.obtener(ids[0])["archivos"]
        self.assertEqual(a["url_despliegue"], f"https://abc123.{herr.publicados[0]}.pages.dev")

    def test_el_sitio_del_video_se_rechaza(self):
        for ajustes, preparar in (({"nombre_sitio_fijo": "cuadrilla-demo-tamales"}, None),
                                  (None, lambda e: e["archivos"].__setitem__("nombre_sitio", "cuadrilla-demo-tamales"))):
            herr, _, _, respuestas = publicar(1, ajustes=ajustes, preparar=preparar)
            self.assertNotIn("cuadrilla-demo-tamales", herr.publicados)

    def test_no_publica_en_el_sitio_de_otro_encargo(self):
        herr, motor, ids, _ = publicar(1)
        ajeno = herr.publicados[0]

        async def segundo():  # un segundo encargo del mismo almacén que trae el sitio del primero
            e = await motor.almacen.crear("otro", "5500000000", None)

            def fn(e):
                e["negocio"] = {"tipo": "comida", "nombre": "Otro", "eslogan": "", "descripcion": "",
                                "productos": [{"nombre": "Tamal", "precio": 25}], "whatsapp": "525500000000"}
                e["piezas"] = ["pagina"]
                e["estado"] = "trabajando"
                e["archivos"]["nombre_sitio"] = ajeno
            await motor.almacen.cambiar(e["id"], fn)
            await motor.herramienta_agente("cuadrilla_armar_pagina", {"encargo_id": e["id"]})
            return await motor.herramienta_agente("cuadrilla_publicar_pagina", {"encargo_id": e["id"]})
        r = asyncio.run(segundo())
        self.assertIs(r["ok"], False)
        self.assertEqual(herr.publicados, [ajeno])


if __name__ == "__main__":
    unittest.main()
