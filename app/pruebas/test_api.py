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


if __name__ == "__main__":
    unittest.main()
