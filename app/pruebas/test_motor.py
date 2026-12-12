"""Pruebas del motor sin agentes ni red. Uso: python -m unittest discover -s app/pruebas

- Rechazo y fallo: un encargo que el jefe rechaza trae rechazado=true; uno en el que el
  jefe no pudo trabajar (sin sesión, por ejemplo) es un fallo con rechazado=false.
- La ruta de las agentTools encuentra el motor aunque Kiro Crew cargue hooks.py una vez
  por gancho (on_startup y routes reciben copias distintas del archivo).
"""

import asyncio
import importlib.util
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from types import SimpleNamespace

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend.estado import Almacen, vista_publica  # noqa: E402
from backend.herramientas import Herramientas  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402


class TurnosFalsos:
    """El jefe rechaza (rechazar=True) o su turno no arranca, como sin sesión de Kiro."""

    def __init__(self, rechazar: bool) -> None:
        self.rechazar = rechazar
        self.motor = None

    async def run(self, prompt, *, agent, label, work_dir, tools, model, timeout_secs):
        if not self.rechazar:
            raise RuntimeError("AcpAuthRequired: Not signed in to Kiro.")
        eid = prompt.split("Encargo ", 1)[1].split(".", 1)[0]
        await self.motor.herramienta_agente("cuadrilla_rechazar", {
            "encargo_id": eid, "motivo": "No podemos publicar algo que se haga pasar por otra marca."})
        return SimpleNamespace(reply="Lo rechacé.", credits=0, turns=1, stopped="")


def encargo_con(rechazar: bool) -> dict:
    async def correr():
        with tempfile.TemporaryDirectory() as d:  # en TMPDIR
            almacen = Almacen(Path(d))
            turnos = TurnosFalsos(rechazar)
            motor = Motor(almacen, Herramientas(APP.parent / "herramientas", tmpdir=Path(d) / "tmp"),
                          turnos, dict(AJUSTES_BASE), "http://127.0.0.1:1")
            turnos.motor = motor
            e = await almacen.crear("quiero vender mis tamales en línea", "5500000000", None)
            await motor.procesar(e["id"])
            return vista_publica(almacen.obtener(e["id"]))
    return asyncio.run(correr())


class PruebasRechazoYFallo(unittest.TestCase):
    def test_rechazo_del_jefe_trae_rechazado(self):
        v = encargo_con(rechazar=True)
        self.assertEqual(v["estado"], "fallo")
        self.assertIs(v["rechazado"], True)
        self.assertIn("otra marca", v["tareas"][0]["detalle"])

    def test_jefe_que_no_pudo_trabajar_es_fallo_y_no_rechazo(self):
        v = encargo_con(rechazar=False)
        self.assertEqual(v["estado"], "fallo")
        self.assertIs(v["rechazado"], False)
        self.assertEqual([(t["id"], t["estado"]) for t in v["tareas"]], [("jefe", "fallo")])


class PruebasRutaDeHerramientas(unittest.TestCase):
    def test_la_ruta_ve_el_motor_aunque_hooks_se_cargue_dos_veces(self):
        # Igual que kiro_crew.apps.module_loader: un paquete con nombre propio y el
        # archivo del gancho ejecutado otra vez para cada gancho que lo nombra.
        raiz, paquete = "_prueba_cuadrilla", "_prueba_cuadrilla.backend"
        for nombre, ruta in ((raiz, APP), (paquete, APP / "backend")):
            m = types.ModuleType(nombre)
            m.__path__ = [str(ruta)]
            sys.modules[nombre] = m

        def cargar_hooks():
            spec = importlib.util.spec_from_file_location(paquete + ".hooks", APP / "backend" / "hooks.py")
            m = importlib.util.module_from_spec(spec)
            sys.modules[spec.name] = m
            spec.loader.exec_module(m)
            return m

        try:
            de_arranque, de_rutas = cargar_hooks(), cargar_hooks()
            self.assertIsNot(de_arranque, de_rutas)

            class MotorFalso:
                async def herramienta_agente(self, nombre, args):
                    return {"ok": True, "llamada": nombre}

            de_arranque._vivo["motor"] = MotorFalso()  # lo que hace on_startup
            ruta = de_rutas.register_routes(None)[0]

            def llamar(cuerpo):
                class Peticion:
                    async def json(self):
                        return cuerpo
                r = asyncio.run(ruta.handler(Peticion(), None))
                return r.status, json.loads(r.body)

            self.assertEqual(llamar({"tool": "cuadrilla_preguntar", "arguments": {"encargo_id": "x", "pregunta": "¿Sí?"}}),
                             (200, {"ok": True, "llamada": "cuadrilla_preguntar"}))
            # M6: lista cerrada y argumentos según el esquema de app.json.
            malos = [
                {"tool": "cuadrilla_borrar_todo", "arguments": {"encargo_id": "x"}},
                {"tool": "cuadrilla_preguntar", "arguments": {"encargo_id": "x"}},
                {"tool": "cuadrilla_preguntar", "arguments": {"encargo_id": "x", "pregunta": "¿Sí?", "ruta": "/etc"}},
                {"tool": "cuadrilla_preguntar", "arguments": {"encargo_id": "x", "pregunta": "a" * 301}},
                {"tool": "cuadrilla_preguntar", "arguments": {"encargo_id": "x", "pregunta": "¿Sí?", "opciones": ["a"] * 5}},
                {"tool": "cuadrilla_devolver", "arguments": {"encargo_id": "x", "tarea": "jefe", "motivo": "m"}},
                {"tool": "cuadrilla_guardar_plan", "arguments": {"encargo_id": 7}},
                {"tool": "cuadrilla_preguntar", "arguments": "no es objeto"},
            ]
            for cuerpo in malos:
                estado, r = llamar(cuerpo)
                self.assertEqual(estado, 400, cuerpo)
                self.assertIs(r["ok"], False, cuerpo)
        finally:
            for k in [k for k in sys.modules if k == raiz or k.startswith(raiz + ".")]:
                del sys.modules[k]


class PruebasRaizDeArchivos(unittest.TestCase):
    """B1, rutas: el núcleo pone CUADRILLA_RAIZ_ARCHIVOS y las herramientas no salen de los encargos."""

    def test_una_ruta_fuera_de_los_encargos_se_rechaza(self):
        from backend.herramientas import ErrorHerramienta
        neg = {"nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "", "whatsapp": "525500000000",
               "productos": [{"nombre": "Tamal", "precio": 25}]}

        async def correr():
            with tempfile.TemporaryDirectory() as d:
                almacen = Almacen(Path(d) / "datos")
                herr = Herramientas(APP.parent / "herramientas", tmpdir=Path(d) / "tmp", raiz=almacen.dir)
                with self.assertRaises(ErrorHerramienta) as fuera:
                    await herr.correr("cartel_qr", {"negocio": neg, "url": "https://cuadrilla-x.pages.dev/",
                                                    "ruta_pdf": str(Path(d) / "afuera" / "cartel.pdf")})
                return str(fuera.exception)
        self.assertIn("fuera de la carpeta de los encargos", asyncio.run(correr()))


class PruebasRegistroDeIdentidades(unittest.TestCase):
    """Código final: el núcleo le da a las herramientas el registro de identidades de la instalación, en su carpeta de
    datos y no en el repo (identidad() en herramientas/lib/comun.mjs)."""

    def test_armar_pagina_anota_el_negocio_en_el_registro_de_la_carpeta_de_datos(self):
        neg = {"nombre": "Tamales Doña Chayo", "eslogan": "", "descripcion": "", "whatsapp": "525500000000",
               "productos": [{"nombre": "Tamal verde", "precio": 25}]}

        async def correr(registro):
            with tempfile.TemporaryDirectory() as d:
                almacen = Almacen(Path(d) / "datos")
                ruta = Path(d) / "datos" / "identidades.json" if registro else None
                herr = Herramientas(APP.parent / "herramientas", tmpdir=Path(d) / "tmp", raiz=almacen.dir, registro=ruta)
                await herr.correr("armar_pagina", {"negocio": neg, "carpeta_salida": str(almacen.dir / "e1" / "sitio")})
                return (json.loads(ruta.read_text()) if ruta else None), sorted(p.name for p in (Path(d) / "datos").iterdir())
        registro, archivos = asyncio.run(correr(True))
        self.assertEqual(list(registro), ["comida|tamales dona chayo|comida"])
        self.assertEqual(len(registro["comida|tamales dona chayo|comida"].split("/")), 5)
        self.assertIn("identidades.json", archivos)
        _, archivos = asyncio.run(correr(False))
        self.assertNotIn("identidades.json", archivos)


if __name__ == "__main__":
    unittest.main()
