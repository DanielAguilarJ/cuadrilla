"""Núcleo r6, parte 2: salida segura del jefe cuando la foto no llegó o no se lee.

- En su prompt fijo (app/agents/jefe.json): si la persona dice que manda foto y no hay imagen, o no
  se lee, pregunta con un texto fijo en vez de adivinar.
- En el prompt de cada turno (motor._prompt_jefe): si el texto habla de una foto y el encargo no
  trae ninguna, se lo dice con todas sus letras.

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

from backend.estado import Almacen  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

PREGUNTA = "«No pude ver bien tu foto. ¿Me la mandas otra vez o me escribes tus productos con su precio?»"
JPG = b"\xff\xd8\xff\xe0" + b"0" * 32


def prompt(texto, foto=False):
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    m = Motor(Almacen(Path(d)), SimpleNamespace(), SimpleNamespace(), dict(AJUSTES_BASE), "http://127.0.0.1:1")
    e = asyncio.run(m.almacen.crear(texto, "5500000000", (JPG, "jpg") if foto else None))
    return m._prompt_jefe(e, recordatorio=False)


class PruebasFotoAusente(unittest.TestCase):
    def test_el_prompt_fijo_tiene_la_salida_segura(self):
        p = json.loads((APP / "agents" / "jefe.json").read_text(encoding="utf-8"))["prompt"]
        self.assertIn(PREGUNTA, p)
        self.assertIn("no adivines", p)

    def test_dice_que_manda_foto_y_no_llego(self):
        for texto in ("Te mando la foto de mi menú", "Aquí va mi menú en una imagen", "adjunto mi lista de precios",
                      "Quiero vender mis tamales. Aquí va la FOTO."):
            with self.subTest(texto=texto):
                p = prompt(texto)
                self.assertIn("no llegó ninguna foto", p)
                self.assertIn(PREGUNTA, p)

    def test_con_foto_o_sin_mencionarla_no_se_dice(self):
        self.assertNotIn("no llegó ninguna foto", prompt("Te mando la foto de mi menú", foto=True))
        self.assertNotIn("no llegó ninguna foto", prompt("Quiero vender tamales: verde $25"))


if __name__ == "__main__":
    unittest.main()
