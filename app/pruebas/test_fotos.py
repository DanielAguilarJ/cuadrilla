"""Núcleo r6, parte 3: fotos de celular.

Antes (medido a las 01:10, .tmp/r6/antes.txt): una foto HEIC de iPhone daba 400 «la foto debe ser
JPG, PNG o WebP», y una foto de 12,5 MB daba 400 «el cuerpo debe ser un objeto JSON», porque el
cuerpo pasaba del tope de 12 MB. Ahora la API acepta HEIC y fotos de hasta 20 MB, y el servidor las
convierte a JPEG con `sips` (macOS), con 2000 px de lado como máximo, antes de guardarlas. Así llegan
al modelo como imagen.

Se salta en una máquina sin `sips`. Uso: python -m unittest discover -s app/pruebas
"""

import asyncio
import base64
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path
from types import SimpleNamespace

from aiohttp.test_utils import TestClient, TestServer

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend.api import crear_app  # noqa: E402
from backend.estado import Almacen  # noqa: E402

try:
    from kiro_crew.acp.prompt_blocks import build_prompt_blocks
except Exception:  # pragma: no cover
    build_prompt_blocks = None

SIPS = shutil.which("sips")


def png(ancho, alto, ruido=False):
    """Un PNG real. Con *ruido* casi no se comprime, así pesa como una foto grande."""
    def trozo(tipo, datos):
        return struct.pack(">I", len(datos)) + tipo + datos + struct.pack(">I", zlib.crc32(tipo + datos))
    fila = (lambda: os.urandom(ancho * 3)) if ruido else (lambda: b"\xd6\xa0\x3c" * ancho)
    crudo = b"".join(b"\x00" + fila() for _ in range(alto))
    return (b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", ancho, alto, 8, 2, 0, 0, 0))
            + trozo(b"IDAT", zlib.compress(crudo, 1)) + trozo(b"IEND", b""))


def tamano(ruta):
    r = subprocess.run([SIPS, "-g", "pixelWidth", "-g", "pixelHeight", str(ruta)], capture_output=True, text=True)
    nums = [int(l.split(":")[1]) for l in r.stdout.splitlines() if "pixel" in l]
    return tuple(nums)


@unittest.skipIf(SIPS is None, "no hay sips (solo macOS)")
class PruebasFotosDeCelular(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())  # en TMPDIR, que está en el proyecto
        self.addCleanup(shutil.rmtree, self.dir, True)
        (self.dir / "menu.png").write_bytes(png(900, 1200))
        subprocess.run([SIPS, "-s", "format", "heic", str(self.dir / "menu.png"), "--out", str(self.dir / "menu.heic")],
                       capture_output=True, check=True)

    def subir(self, datos):
        async def correr():
            almacen = Almacen(self.dir / "datos")
            motor = SimpleNamespace(almacen=almacen, encolar=lambda eid: None, _en_curso=None, cola=asyncio.Queue())
            async with TestClient(TestServer(crear_app(motor, 5498), host="127.0.0.1", port=5498)) as c:
                r = await c.post("/api/encargos", json={"texto": "Te mando mi menú",
                                                        "foto": base64.b64encode(datos).decode()})
                cuerpo = await r.json()
            if r.status != 201:
                return r.status, cuerpo, None
            e = almacen.obtener(cuerpo["id"])
            return r.status, cuerpo, almacen.carpeta(e["id"]) / e["foto"]
        return asyncio.run(correr())

    def test_una_foto_heic_se_guarda_como_jpeg(self):
        datos = (self.dir / "menu.heic").read_bytes()
        self.assertEqual(datos[4:12], b"ftypheic")
        estado, cuerpo, ruta = self.subir(datos)
        self.assertEqual(estado, 201, cuerpo)
        self.assertEqual(ruta.name, "foto.jpg")
        self.assertTrue(ruta.read_bytes().startswith(b"\xff\xd8\xff"))
        self.assertEqual(tamano(ruta), (900, 1200))  # no se agranda

    @unittest.skipIf(build_prompt_blocks is None, "kiro_crew no está instalado")
    def test_la_foto_heic_llega_al_modelo_como_imagen(self):
        _, _, ruta = self.subir((self.dir / "menu.heic").read_bytes())
        bloques = build_prompt_blocks(f"La persona mandó una foto, que viene pegada a este mensaje: {ruta}.")
        self.assertEqual([b.get("mimeType") for b in bloques if b.get("type") == "image"], ["image/jpeg"])

    def test_una_foto_pesada_se_achica(self):
        datos = png(2400, 1800, ruido=True)  # unos 13 MB: más que el tope de 12 MB del cuerpo de antes
        self.assertGreater(len(datos), 12 * 1024 * 1024)
        estado, cuerpo, ruta = self.subir(datos)
        self.assertEqual(estado, 201, cuerpo)
        self.assertEqual(ruta.name, "foto.jpg")
        self.assertEqual(max(tamano(ruta)), 2000)
        self.assertLess(ruta.stat().st_size, len(datos))

    def test_una_foto_chica_queda_como_llegó(self):
        datos = png(400, 300)
        estado, _, ruta = self.subir(datos)
        self.assertEqual(estado, 201)
        self.assertEqual(ruta.read_bytes(), datos)

    def test_una_heic_rota_da_un_mensaje_claro(self):
        estado, cuerpo, _ = self.subir(b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64)
        self.assertEqual(estado, 400)
        self.assertEqual(cuerpo["error"], "No pude abrir esa foto. ¿Me la mandas otra vez como JPG o PNG?")

    def test_mas_de_20_mb_dice_cuanto_pesa(self):
        estado, cuerpo, _ = self.subir(b"\xff\xd8\xff" + b"0" * (21 * 1024 * 1024))
        self.assertIn(estado, (400, 413))
        self.assertIn("20 MB", cuerpo["error"])


if __name__ == "__main__":
    unittest.main()
