"""Pruebas de las validaciones puras. Uso: python -m unittest discover -s app/pruebas"""

import base64
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend import validar  # noqa: E402


class PruebasValidar(unittest.TestCase):
    def test_whatsapp_normaliza(self):
        self.assertEqual(validar.normalizar_whatsapp("55 0000 0000"), "525500000000")
        self.assertEqual(validar.normalizar_whatsapp("+52 1 55 0000 0000"), "525500000000")
        self.assertIsNone(validar.normalizar_whatsapp("123"))

    def test_whatsapp_debe_venir_de_la_persona(self):
        self.assertTrue(validar.whatsapp_dado_por_la_persona("525500000000", ["mi número es 55-0000-0000"]))
        self.assertFalse(validar.whatsapp_dado_por_la_persona("525512349999", ["quiero vender tamales", ""]))

    def test_whatsapp_compara_el_numero_completo(self):
        # M3: mismos 10 dígitos con otro prefijo no es el número que dio la persona.
        si = validar.whatsapp_dado_por_la_persona
        self.assertFalse(si("15500000000", ["5500000000"]))
        self.assertFalse(si("445500000000", ["mi número es 55 0000 0000"]))
        self.assertFalse(si("525500000000", ["mi número es 1 55 0000 0000"]))
        self.assertTrue(si("5215500000000", ["5500000000"]))  # 52 1: el prefijo viejo de celular en México
        self.assertTrue(si("15500000000", ["mi número es +1 550 000 0000"]))
        self.assertTrue(si("+52 55 0000 0000", ["+52 1 55 0000 0000"]))
        self.assertTrue(si("525500000000", ["55 0000 0000 y quiero 12 tamales"]))
        self.assertTrue(si("525500000000", ["tel: (55) 0000-0000."]))

    def test_productos_sin_precio_se_preguntan(self):
        p, motivo = validar.productos(json.dumps([{"nombre": "Tamal verde", "precio": ""}]))
        self.assertIsNone(p)
        self.assertIn("No lo inventes", motivo)
        p, _ = validar.productos(json.dumps([{"nombre": "Tamal", "precio": "$25"}]))
        self.assertEqual(p[0]["precio"], 25)

    def test_piezas(self):
        self.assertEqual(validar.piezas(["posts", "pagina", "cartel"])[0], ["pagina", "cartel", "posts"])
        self.assertIsNone(validar.piezas(["cartel"])[0])
        self.assertIsNone(validar.piezas(["virus"])[0])

    def test_foto(self):
        png = b"\x89PNG\r\n\x1a\n" + b"0" * 10
        datos, ext, _ = validar.foto("data:image/png;base64," + base64.b64encode(png).decode())
        self.assertEqual((datos, ext), (png, "png"))
        self.assertIsNone(validar.foto(base64.b64encode(b"hola").decode())[0])

    def test_nombre_sitio(self):
        self.assertEqual(validar.nombre_sitio("Tamales Doña Chayo", "abc123"), "cuadrilla-tamales-dona-chayo-abc123")


if __name__ == "__main__":
    unittest.main()
