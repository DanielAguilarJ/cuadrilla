"""Núcleo r10: al cortar una herramienta trabada no queda vivo nada de lo que abrió.

El 11-dic, armar_pagina se trabó con su Chrome abierto. El motor la cortó a los 180 s con proc.kill(), que
mata solo el proceso de node, y su Chrome siguió vivo con PPID 1 (entregas/nucleo-r9.md, sección 6).
Playwright abre Chrome *detached*, en su propio grupo de procesos. La herramienta falsa de aquí hace lo
mismo: un hijo detached que abre un nieto (como Chrome y sus ayudantes) y un hijo normal, y se cuelga.

Sin red, sin Chrome y sin agentes. Uso: python -m unittest discover -s app/pruebas -p test_cortar.py
"""

import asyncio
import atexit
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend import herramientas as h  # noqa: E402

# Cada proceso deja su pid en PRUEBA_PIDS/<pid> y se queda esperando para siempre.
ESPERA = "require('fs').writeFileSync(process.env.PRUEBA_PIDS + '/' + process.pid, ''); setInterval(() => {}, 1000)"
TRABADA = f"""
import {{ spawn }} from 'node:child_process';
import {{ writeFileSync }} from 'node:fs';
const espera = {ESPERA!r};
// Como Playwright con Chrome: un hijo en su propio grupo (detached) que abre un nieto.
spawn(process.execPath, ['-e', `require('child_process').spawn(process.execPath, ['-e', ${{JSON.stringify(espera)}}], {{ stdio: 'ignore' }}); ${{espera}}`], {{ detached: true, stdio: 'ignore' }});
spawn(process.execPath, ['-e', espera], {{ stdio: 'ignore' }});
writeFileSync(process.env.PRUEBA_PIDS + '/' + process.pid, '');
setInterval(() => {{}}, 1000);
"""


def vivo(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    # Un zombi todavía responde a kill(0); cuenta como muerto.
    estado = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    return bool(estado) and not estado.startswith("Z")


class PruebasCortar(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())  # en TMPDIR, que está en el proyecto
        atexit.register(shutil.rmtree, self.d, True)
        (self.d / "herr" / "armar_pagina").mkdir(parents=True)
        (self.d / "herr" / "armar_pagina" / "index.mjs").write_text(TRABADA, encoding="utf-8")
        self.pids_dir = self.d / "pids"
        self.pids_dir.mkdir()
        os.environ["PRUEBA_PIDS"] = str(self.pids_dir)
        self.antes = h.TIEMPO_MAX.get("armar_pagina")
        h.TIEMPO_MAX["armar_pagina"] = 3

    def tearDown(self):
        os.environ.pop("PRUEBA_PIDS", None)
        if self.antes is None:
            h.TIEMPO_MAX.pop("armar_pagina", None)
        else:
            h.TIEMPO_MAX["armar_pagina"] = self.antes
        for pid in self.pids():  # nada queda vivo aunque la prueba falle (por ejemplo, en la inversión)
            try:
                os.kill(pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass

    def pids(self) -> list[int]:
        return [int(p.name) for p in self.pids_dir.iterdir()]

    def nada_vivo(self):
        pids = self.pids()
        self.assertEqual(len(pids), 4, "la herramienta, sus 2 hijos y el nieto dejan su pid")
        fin = time.monotonic() + 5
        while any(vivo(p) for p in pids) and time.monotonic() < fin:
            time.sleep(0.1)
        self.assertEqual([p for p in pids if vivo(p)], [], "procesos de la herramienta que siguen vivos")

    def test_al_pasarse_del_tope_no_queda_ningun_proceso_suyo(self):
        herr = h.Herramientas(self.d / "herr")
        with self.assertRaises(h.ErrorHerramienta) as e:
            asyncio.run(herr.correr("armar_pagina", {}))
        self.assertEqual(str(e.exception), "armar_pagina tardó demasiado y la detuve")
        self.nada_vivo()

    def test_si_el_motor_deja_de_esperarla_tampoco(self):
        herr = h.Herramientas(self.d / "herr")

        async def ir():
            tarea = asyncio.create_task(herr.correr("armar_pagina", {}))
            fin = time.monotonic() + 3
            while len(self.pids()) < 4 and time.monotonic() < fin:
                await asyncio.sleep(0.05)
            tarea.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await tarea

        asyncio.run(ir())
        self.nada_vivo()


class PruebasAvisoArmar(unittest.TestCase):
    """Si armar_pagina no pudo hacer og.png (Chrome no respondió dos veces), el agente lo lee en «aviso»."""

    def armar(self, salida):
        from types import SimpleNamespace
        from backend.estado import Almacen
        from backend.hooks import AJUSTES_BASE
        from backend.motor import Motor

        class HerrFalsas:
            async def correr(self, nombre, entrada):
                return salida, 0.1

        d = tempfile.mkdtemp()
        atexit.register(shutil.rmtree, d, True)
        m = Motor(Almacen(Path(d)), HerrFalsas(), SimpleNamespace(), dict(AJUSTES_BASE), "http://127.0.0.1:1")

        async def ir():
            e = await m.almacen.crear("Quiero vender mis tamales a $25", "5500000000", None)

            def fn(e):
                e["negocio"] = {"tipo": "comida", "nombre": "Tamales Doña Chayo", "productos": [{"nombre": "Tamal", "precio": 25}],
                                "whatsapp": "525500000000"}
                e["piezas"], e["archivos"], e["estado"] = ["pagina"], {}, "trabajando"
            await m.almacen.cambiar(e["id"], fn)
            return await m._h_armar_pagina(e["id"], {})
        return asyncio.run(ir())

    def test_el_aviso_llega_al_agente(self):
        aviso = "No pude hacer la imagen para compartir (og.png): Chrome no respondió en 30 s, dos veces."
        r = self.armar({"carpeta": "x", "archivos": ["index.html"], "aviso": aviso})
        self.assertIs(r["ok"], True)
        self.assertEqual(r["aviso"], aviso)

    def test_sin_aviso_no_hay_campo(self):
        self.assertNotIn("aviso", self.armar({"carpeta": "x", "archivos": ["index.html", "og.png"]}))


if __name__ == "__main__":
    unittest.main()
