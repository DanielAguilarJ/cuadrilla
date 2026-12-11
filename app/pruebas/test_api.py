"""Pruebas de la API local sin red ni agentes. Uso: python -m unittest discover -s app/pruebas

A2: /archivos y /vista no dejan salir de pagina/, cartel/ y posts/, ni con «..» codificado.
"""

import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from aiohttp.test_utils import TestClient, TestServer

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend.api import crear_app  # noqa: E402
from backend.estado import Almacen  # noqa: E402

PUERTO = 5499
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32


async def con_cliente(prueba):
    with tempfile.TemporaryDirectory() as d:  # en TMPDIR
        almacen = Almacen(Path(d))
        e = await almacen.crear("quiero vender tamales", "5500000000", (PNG, "png"))
        carpeta = almacen.carpeta(e["id"])
        for sub, nombre in (("pagina", "index.html"), ("cartel", "cartel.pdf"), ("posts", "post-1.png")):
            (carpeta / sub).mkdir()
            (carpeta / sub / nombre).write_text(f"{sub} publico", encoding="utf-8")
        motor = SimpleNamespace(almacen=almacen, encolar=lambda eid: None, _en_curso=None,
                                cola=asyncio.Queue())
        servidor = TestServer(crear_app(motor, PUERTO), host="127.0.0.1", port=PUERTO)
        async with TestClient(servidor) as cliente:
            await prueba(cliente, e["id"])


class PruebasArchivos(unittest.TestCase):
    def test_no_sale_de_las_carpetas_publicas(self):
        malas = [
            "pagina/%2E%2E%2Festado.json", "pagina/%2e%2e/estado.json", "pagina/..%2festado.json",
            "cartel/%2E%2E%2Festado.json", "posts/%2e%2e%2f%2e%2e%2festado.json",
            "%2e%2e/estado.json", "estado.json", "pagina/%2E%2E%2Ffoto.png",
        ]

        async def prueba(c, eid):
            for ruta in malas:
                r = await c.get(f"/archivos/{eid}/{ruta}")
                cuerpo = await r.text()
                self.assertEqual(r.status, 404, f"{ruta} -> {r.status}")
                self.assertNotIn("whatsapp", cuerpo, ruta)
            for ruta in ("%2E%2E%2Festado.json", "..%2f..%2fencargos"):
                r = await c.get(f"/vista/{eid}/{ruta}")
                self.assertEqual(r.status, 404, f"vista {ruta} -> {r.status}")

        asyncio.run(con_cliente(prueba))

    def test_sirve_lo_publico(self):
        async def prueba(c, eid):
            for ruta, esperado in (("pagina/index.html", "pagina publico"), ("cartel/cartel.pdf", "cartel publico"),
                                   ("posts/post-1.png", "posts publico")):
                r = await c.get(f"/archivos/{eid}/{ruta}")
                self.assertEqual(r.status, 200, ruta)
                self.assertEqual(await r.text(), esperado)
            r = await c.get(f"/archivos/{eid}/foto.png")
            self.assertEqual(r.status, 200)
            r = await c.get(f"/vista/{eid}/")
            self.assertEqual(r.status, 200)

        asyncio.run(con_cliente(prueba))


class PruebasSalud(unittest.TestCase):
    def test_salud_dice_que_codigo_corre(self):
        # (b): /salud dice el commit instalado y la huella del código que cargó el backend al arrancar.
        from backend import version

        async def prueba(c, eid):
            r = await c.get("/salud")
            d = await r.json()
            self.assertEqual(r.status, 200)
            self.assertEqual(d["huella"], version.huella(APP))
            self.assertRegex(d["huella"], r"^[0-9a-f]{64}$")
            self.assertEqual(d["commit"], version.COMMIT)
            self.assertRegex(d["arranque"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")

        asyncio.run(con_cliente(prueba))

    def test_la_huella_cambia_si_cambia_el_codigo(self):
        from backend import version

        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            (raiz / "backend").mkdir()
            (raiz / "app.json").write_text("{}", encoding="utf-8")
            (raiz / "backend" / "motor.py").write_text("A = 1\n", encoding="utf-8")
            antes = version.huella(raiz)
            (raiz / "backend" / "__pycache__").mkdir()
            (raiz / "backend" / "__pycache__" / "motor.cpython-312.pyc").write_bytes(b"x")
            self.assertEqual(version.huella(raiz), antes)
            (raiz / "backend" / "motor.py").write_text("A = 2\n", encoding="utf-8")
            self.assertNotEqual(version.huella(raiz), antes)


if __name__ == "__main__":
    unittest.main()
