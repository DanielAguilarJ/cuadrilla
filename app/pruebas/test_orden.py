"""Mejora 9 del jurado (revision/r4-jurado-1.md): la página se arma y se publica primero; el
cartel y los posts arrancan cuando ya existe su dirección, en vez de ocupar el pool esperándola.

Sin red: herramientas y turnos falsos que anotan cuándo empieza y termina cada uno.
Uso: python -m unittest discover -s app/pruebas
"""

import asyncio
import atexit
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend.estado import Almacen  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

NEGOCIO = {"tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "",
           "productos": [{"nombre": "Tamal", "precio": 25}], "whatsapp": "525500000000"}


class HerrFalsas:
    def __init__(self):
        self.qr = None

    async def correr(self, nombre, entrada):
        await asyncio.sleep(0.05)
        if nombre == "armar_pagina":
            Path(entrada["carpeta_salida"]).mkdir(parents=True, exist_ok=True)
            return {"carpeta": entrada["carpeta_salida"], "archivos": ["index.html"]}, 0.05
        if nombre == "publicar_pagina":
            await asyncio.sleep(0.3)  # publicar es lo lento
            n = entrada["nombre_sitio"]
            return {"url": f"https://{n}.pages.dev/", "nombre_sitio": n, "url_despliegue": ""}, 0.3
        if nombre == "cartel_qr":
            self.qr = entrada["url"]
            return {"pdf": entrada["ruta_pdf"], "png_vista": ""}, 0.05
        if nombre == "posts":
            return {"posts": [{"png": f"/x/post-{i}.png", "texto": "t"} for i in range(1, 4)]}, 0.05
        raise AssertionError(nombre)


class TurnosFalsos:
    def __init__(self):
        self.motor = None
        self.marcas = []  # (pieza, "inicio" | "fin", segundos)
        self.t0 = time.monotonic()

    async def run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
        eid = prompt.split("Encargo ", 1)[1].split(".", 1)[0]
        pieza = label.split("-", 1)[0]
        h = self.motor.herramienta_agente
        self.marcas.append((pieza, "inicio", time.monotonic() - self.t0))
        if pieza == "pagina":
            await h("cuadrilla_armar_pagina", {"encargo_id": eid})
            await h("cuadrilla_publicar_pagina", {"encargo_id": eid})
        elif pieza == "cartel":
            await h("cuadrilla_cartel_qr", {"encargo_id": eid})
        elif pieza == "posts":
            await h("cuadrilla_posts", {"encargo_id": eid, "cantidad": 3})
        self.marcas.append((pieza, "fin", time.monotonic() - self.t0))
        return SimpleNamespace(reply="hecho", credits=0, turns=1, stopped="")


def trabajar(piezas, archivos=None):
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    almacen, herr, turnos = Almacen(Path(d)), HerrFalsas(), TurnosFalsos()
    motor = Motor(almacen, herr, turnos, dict(AJUSTES_BASE), "http://127.0.0.1:1")
    turnos.motor = motor

    async def correr():
        e = await almacen.crear("Quiero vender mis tamales", "5500000000", None)

        def fn(e):
            e["negocio"] = dict(NEGOCIO)
            e["piezas"] = ["pagina", "cartel", "posts"]
            e["estado"] = "trabajando"
            e["archivos"].update(archivos or {})
        await almacen.cambiar(e["id"], fn)
        estados = []

        async def mirar():  # qué ve la persona mientras la página se publica
            while True:
                t = {x["id"]: x["estado"] for x in almacen.obtener(e["id"])["tareas"]}
                estados.append(t)
                await asyncio.sleep(0.02)
        vigia = asyncio.create_task(mirar())
        ok = await motor._trabajar(e["id"], piezas)
        vigia.cancel()
        return ok, estados
    ok, estados = asyncio.run(correr())
    return ok, turnos.marcas, herr, estados


class PruebasOrden(unittest.TestCase):
    def test_cartel_y_posts_empiezan_cuando_la_pagina_ya_esta_publicada(self):
        ok, marcas, herr, _ = trabajar(["pagina", "cartel", "posts"])
        self.assertTrue(ok)
        fin_pagina = next(t for p, que, t in marcas if p == "pagina" and que == "fin")
        for pieza in ("cartel", "posts"):
            inicio = next(t for p, que, t in marcas if p == pieza and que == "inicio")
            self.assertGreaterEqual(inicio, fin_pagina, f"{pieza} empezó antes de que la página estuviera publicada")
        # El QR del cartel ya lleva a la página publicada, no a la vista previa.
        self.assertTrue(herr.qr.startswith("https://") and herr.qr.endswith(".pages.dev/"), herr.qr)

    def test_mientras_tanto_el_cartel_y_los_posts_esperan(self):
        _, _, _, estados = trabajar(["pagina", "cartel", "posts"])
        mientras = [t for t in estados if t.get("pagina") == "trabajando"]
        self.assertTrue(mientras)
        self.assertTrue(all(t.get("cartel") == "pendiente" and t.get("posts") == "pendiente" for t in mientras), mientras[:3])

    def test_sin_pagina_que_rehacer_el_cartel_y_los_posts_van_juntos(self):
        ok, marcas, _, _ = trabajar(["cartel", "posts"], archivos={"url": "https://cuadrilla-x.pages.dev/"})
        self.assertTrue(ok)
        self.assertEqual(sorted(p for p, que, _ in marcas if que == "inicio"), ["cartel", "posts"])
        self.assertNotIn("pagina", [p for p, _, _ in marcas])


if __name__ == "__main__":
    unittest.main()
