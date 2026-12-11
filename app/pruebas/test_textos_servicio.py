"""Textos que ve la persona: en una estética (tipo servicio) hablan de servicios y citas, y en comida
quedan como siempre. Los encontró el chat de Deska (entregas/deska-r4.md, «Para el núcleo»).

Sin red ni agentes. Uso: python -m unittest discover -s app/pruebas
La pantalla de entrega de la App (cuadrilla.js) se prueba aparte en Chrome: app/pruebas/textos_servicio.mjs.
"""

import atexit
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

RESUMEN_COMIDA = ("«Tamales Doña Chayo» ya tiene su página en internet. Tus clientes ven lo que vendes con su "
                  "precio y te piden por WhatsApp. También tienes tu cartel para imprimir y 3 publicaciones.")
RESUMEN_SERVICIO = ("«Estética Lupita» ya tiene su página en internet. Tus clientes ven tus servicios con su "
                    "precio y te piden cita por WhatsApp. También tienes tu cartel para imprimir y 3 publicaciones.")


def motor():
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    return Motor(Almacen(Path(d)), SimpleNamespace(), SimpleNamespace(), dict(AJUSTES_BASE), "http://127.0.0.1:1")


def listo(tipo, nombre):
    """Un encargo ya revisado, justo antes de entregarse."""
    return {
        "id": "20261210-0123456789abcdef", "foto": None, "piezas": ["pagina", "cartel", "posts"],
        "negocio": {"tipo": tipo, "nombre": nombre}, "tareas": [], "cotejo": None,
        "archivos": {"url": "https://cuadrilla-x.pages.dev/", "pdf": "/x/cartel.pdf", "png_vista": "/x/cartel.png",
                     "posts": [{"png": f"/x/post-{i}.png"} for i in (1, 2, 3)], "url_despliegue": ""},
        "comprobantes": [{"comprobante": [{"prueba": "La página abre", "resultado": "ok", "evidencia": "200"}]}],
    }


class PruebasResumen(unittest.TestCase):
    def test_comida_dice_lo_de_siempre(self):
        e = listo("comida", "Tamales Doña Chayo")
        motor()._entregar(e)
        self.assertEqual(e["entrega"]["resumen"], RESUMEN_COMIDA)

    def test_servicio_habla_de_servicios_y_citas(self):
        e = listo("servicio", "Estética Lupita")
        motor()._entregar(e)
        self.assertEqual(e["entrega"]["resumen"], RESUMEN_SERVICIO)


class PruebasPreguntaWhatsapp(unittest.TestCase):
    """El jefe pregunta el WhatsApp antes de guardar el plan, así que el tipo aún no está en el
    encargo: el prompt le da las dos preguntas y él usa la del tipo que deduce."""

    def prompt(self, foto=False):
        e = {"id": "20261210-0123456789abcdef", "texto": "Tengo una estética", "whatsapp_dado": None,
             "conversacion": [], "foto": "foto.png" if foto else None}
        return motor()._prompt_jefe(e, recordatorio=False)

    def test_comida_conserva_la_pregunta_del_diseno(self):
        p = self.prompt()
        self.assertIn("«¿A qué número de WhatsApp te mandan los pedidos? Lo necesitamos para que el botón de tu "
                      "página te mande los pedidos a ti.»", p)

    def test_servicio_pregunta_por_las_citas(self):
        p = self.prompt()
        self.assertIn("Si es un servicio con cita", p)
        self.assertIn("«¿A qué número de WhatsApp te piden cita tus clientes? Lo necesitamos para que el botón "
                      "de tu página te mande las citas a ti.»", p)
        self.assertIn("¿A ese número de WhatsApp te piden cita?", p)


class PruebasVistaPublica(unittest.TestCase):
    def test_el_detalle_trae_el_tipo(self):
        base = {"id": "x", "texto": "t", "estado": "listo", "tareas": [], "pregunta": None, "entrega": None,
                "creado": "c", "actualizado": "a"}
        self.assertEqual(vista_publica({**base, "negocio": {"tipo": "servicio"}})["tipo"], "servicio")
        self.assertEqual(vista_publica({**base, "negocio": {"tipo": "comida"}})["tipo"], "comida")
        self.assertEqual(vista_publica({**base, "negocio": {"nombre": "viejo"}})["tipo"], "comida")
        self.assertIsNone(vista_publica({**base, "negocio": None})["tipo"])


if __name__ == "__main__":
    unittest.main()
