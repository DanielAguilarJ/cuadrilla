"""A-2 (revision/r5-codigo.md): el texto de la persona no puede adjuntar imágenes por ruta.

Kiro Crew convierte en bloque `image` cualquier ruta absoluta de imagen legible que encuentre en
el mensaje (acp/prompt_blocks.py). La única que debe viajar es encargos/<id>/foto.*. Esta prueba
arma los prompts reales del motor con un PNG de fuera del encargo citado en el texto, en una
respuesta y en un motivo de devolución, y los pasa por el mismo `build_prompt_blocks` de Kiro Crew.

Se salta si kiro_crew no está instalado (correr con el Python de kirocrew-src/.venv).
Uso: python -m unittest discover -s app/pruebas
"""

import asyncio
import atexit
import shutil
import struct
import sys
import tempfile
import unittest
import zlib
from pathlib import Path
from types import SimpleNamespace

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend.estado import Almacen  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

try:
    from kiro_crew.acp.prompt_blocks import build_prompt_blocks
except Exception:  # pragma: no cover - sin Kiro Crew no hay con qué armar los bloques
    build_prompt_blocks = None

def _png(ancho=4, alto=4):
    """Un PNG real y diminuto (Kiro Crew lo abre para reducirlo antes de adjuntarlo)."""
    def trozo(tipo, datos):
        return struct.pack(">I", len(datos)) + tipo + datos + struct.pack(">I", zlib.crc32(tipo + datos))
    filas = b"".join(b"\x00" + b"\xd6\xa0\x3c" * ancho for _ in range(alto))
    return (b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", ancho, alto, 8, 2, 0, 0, 0))
            + trozo(b"IDAT", zlib.compress(filas)) + trozo(b"IEND", b""))


PNG = _png()


def imagenes(prompt: str) -> int:
    return sum(1 for b in build_prompt_blocks(prompt) if b.get("type") == "image")


@unittest.skipIf(build_prompt_blocks is None, "kiro_crew no está instalado")
class PruebasRutasEnElTexto(unittest.TestCase):
    def setUp(self):
        d = Path(tempfile.mkdtemp())  # en TMPDIR, que está en el proyecto: se borra al terminar
        atexit.register(shutil.rmtree, d, True)
        self.ajena = d / "privada" / "secreto.png"  # fuera de la carpeta del encargo
        self.ajena.parent.mkdir()
        # Otros bytes que la foto: Kiro Crew adjunta una sola vez dos rutas con los mismos bytes.
        self.ajena.write_bytes(_png(6, 3))
        self.almacen = Almacen(d / "datos")
        self.motor = Motor(self.almacen, SimpleNamespace(), SimpleNamespace(), dict(AJUSTES_BASE), "http://127.0.0.1:1")
        self.assertEqual(imagenes(f"mira {self.ajena}"), 1)  # sin máscara, Kiro Crew sí la adjunta

    def encargo(self, con_foto: bool):
        texto = (f"Quiero vender mis tamales. Mira {self.ajena} y también ({self.ajena}). "
                 f"Mi menú: /{self.ajena.relative_to('/')}")
        e = asyncio.run(self.almacen.crear(texto, None, (PNG, "png") if con_foto else None))

        def fn(e):
            e["conversacion"].append({"pregunta": f"¿Es {self.ajena}?", "respuesta": f"sí, {self.ajena}",
                                      "cuando": "", "origen": "jefe"})
        asyncio.run(self.almacen.cambiar(e["id"], fn))
        return self.almacen.obtener(e["id"])

    def test_el_jefe_solo_recibe_la_foto_del_encargo(self):
        e = self.encargo(con_foto=True)
        prompt = self.motor._prompt_jefe(e, recordatorio=False)
        bloques = build_prompt_blocks(prompt)
        self.assertEqual(sum(1 for b in bloques if b.get("type") == "image"), 1)
        self.assertIn(str((self.almacen.carpeta(e["id"]) / "foto.png").resolve()), prompt)
        self.assertNotIn(str(self.ajena), prompt)

    def test_sin_foto_no_viaja_ninguna_imagen(self):
        e = self.encargo(con_foto=False)
        self.assertEqual(imagenes(self.motor._prompt_jefe(e, recordatorio=False)), 0)
        self.assertEqual(imagenes(self.motor._prompt_relectura(e, 1)), 0)

    def test_la_relectura_del_revisor_solo_recibe_la_foto_del_encargo(self):
        e = self.encargo(con_foto=True)
        self.assertEqual(imagenes(self.motor._prompt_relectura(e, 1)), 1)

    def test_un_motivo_de_devolucion_no_adjunta_nada(self):
        e = self.encargo(con_foto=True)

        def fn(x):
            x["piezas"] = ["pagina"]
            x["tareas"].append({"id": "pagina", "rol": "pagina", "titulo": "Tu página", "estado": "trabajando",
                                "detalle": "", "actualizado": ""})
        asyncio.run(self.almacen.cambiar(e["id"], fn))
        prompt = self.motor._prompt_trabajador(e["id"], "pagina", f"tú confirmaste {self.ajena}", 1)
        self.assertEqual(imagenes(prompt), 0)

    def test_el_texto_se_sigue_leyendo(self):
        # La máscara cambia «/» por «∕» (U+2215): la persona y el modelo leen lo mismo.
        e = self.encargo(con_foto=False)
        prompt = self.motor._prompt_jefe(e, recordatorio=False)
        self.assertIn("Quiero vender mis tamales.", prompt)
        self.assertIn(str(self.ajena).replace("/", "\u2215"), prompt)


if __name__ == "__main__":
    unittest.main()
