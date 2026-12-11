"""M-2 (revision/r5-codigo.md): un solo parser estricto de precios para el plan del jefe, la
relectura del revisor y las respuestas de la persona. Los casos viven en vectores-precio.json,
que también usará el parser de herramientas/comprobar.

Uso: python -m unittest discover -s app/pruebas
"""

import json
import sys
import unittest
from decimal import Decimal
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from backend import comparar, validar  # noqa: E402

VECTORES = json.loads((Path(__file__).with_name("vectores-precio.json")).read_text(encoding="utf-8"))["casos"]


class PruebasVectores(unittest.TestCase):
    def test_cada_vector(self):
        for c in VECTORES:
            with self.subTest(entrada=c["entrada"]):
                d, resultado = validar.leer_precio(c["entrada"])
                self.assertEqual(resultado, c["resultado"])
                self.assertEqual(d, None if c["esperado"] is None else Decimal(c["esperado"]))
                # comparar usa el mismo parser: lo que no es «ok» no tiene precio.
                self.assertEqual(comparar.precio(c["entrada"]), d)


class PruebasDondeSeUsa(unittest.TestCase):
    def test_el_plan_guarda_1250_y_no_1_25(self):
        p, motivo = validar.productos(json.dumps([{"nombre": "Pastel", "precio": "$1,250"},
                                                  {"nombre": "Rebanada", "precio": "1,250.50"},
                                                  {"nombre": "Café", "precio": "25,50"}]))
        self.assertEqual(motivo, "")
        self.assertEqual([x["precio"] for x in p], [1250, 1250.5, 25.5])

    def test_un_precio_ambiguo_en_el_plan_se_pregunta(self):
        p, motivo = validar.productos(json.dumps([{"nombre": "Tamal", "precio": "2 x 25"}]))
        self.assertIsNone(p)
        self.assertIn("pregúntaselo a la persona", motivo)
        self.assertIn("2 x 25", motivo)

    def test_1250_y_1_25_no_coinciden(self):
        cot = comparar.cotejar([{"nombre": "Pastel", "precio": "$1,250"}], [{"nombre": "Pastel", "precio": 1.25}])
        self.assertEqual(cot["bien"], 0)
        self.assertEqual(len(cot["dudas"]), 1)
        self.assertEqual(cot["dudas"][0]["leido"], 1250)

    def test_una_lectura_ambigua_del_revisor_va_a_pregunta(self):
        leidos, _ = comparar.lectura(json.dumps([{"nombre": "Tamal", "precio": "25 o 30"}]))
        self.assertIsNone(leidos[0]["precio"])
        cot = comparar.cotejar(leidos, [{"nombre": "Tamal", "precio": 25}])
        self.assertEqual(cot["dudas"][0]["tipo"], "precio")

    def test_una_respuesta_ambigua_pide_otra_vez_el_precio(self):
        self.assertEqual(comparar.respuesta("25 o 30"), {})
        self.assertEqual(comparar.respuesta("Sí, a $1,250"), {"precio": 1250})


if __name__ == "__main__":
    unittest.main()
