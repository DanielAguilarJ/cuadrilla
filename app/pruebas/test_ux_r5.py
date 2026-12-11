"""Arreglos de la crítica de UX r5 (revision/r5-plan-ux.md) que son del núcleo:

- b2: el jefe no inventa relleno. Su prompt pide una o dos frases solo con lo que dijo la persona
  o se lee en su foto, y cuadrilla_guardar_plan rechaza las frases de relleno que ella no escribió.
- b7: cada publicación de la entrega trae su texto (campo «texto» en entrega.archivos).
- b10: en la pregunta del revisor cada opción dice de dónde sale el precio, y el nombre del
  producto va sin comillas angulares.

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

from backend import comparar  # noqa: E402
from backend.estado import Almacen  # noqa: E402
from backend.hooks import AJUSTES_BASE  # noqa: E402
from backend.motor import Motor  # noqa: E402

RELLENO = ("con cariño", "como en casa", "calidad", "el mejor sabor", "experiencia")


def nuevo_motor():
    d = tempfile.mkdtemp()  # en TMPDIR, que está en el proyecto: se borra al terminar
    atexit.register(shutil.rmtree, d, True)
    return Motor(Almacen(Path(d)), SimpleNamespace(), SimpleNamespace(), dict(AJUSTES_BASE), "http://127.0.0.1:1")


def guardar_plan(texto, descripcion, eslogan="", desc_producto=""):
    m = nuevo_motor()

    async def correr():
        # Sin foto el precio tiene que estar escrito (núcleo r6, parte 1): va al final del texto.
        e = await m.almacen.crear(f"{texto}. Tamal verde a $25.", "5500000000", None)
        await m.almacen.cambiar(e["id"], lambda e: e.__setitem__("estado", "planeando"))
        r = await m.herramienta_agente("cuadrilla_guardar_plan", {
            "encargo_id": e["id"], "nombre": "Tamales Doña Chayo", "eslogan": eslogan, "descripcion": descripcion,
            "productos": json.dumps([{"nombre": "Tamal verde", "precio": 25, "descripcion": desc_producto}]),
            "whatsapp": "5500000000", "piezas": ["pagina"], "resumen": "Página."})
        return r, m.almacen.obtener(e["id"])
    return asyncio.run(correr())


class PruebasRelleno(unittest.TestCase):
    def test_el_prompt_del_jefe_pide_solo_lo_que_dijo_la_persona(self):
        p = json.loads((APP / "agents" / "jefe.json").read_text(encoding="utf-8"))["prompt"]
        self.assertNotIn("cálida", p)
        self.assertIn("una o dos frases, solo con lo que la persona dijo o con lo que se lee en su foto", p)
        self.assertIn("Si no hay datos, deja la descripción vacía", p)
        self.assertIn("descripción de cada producto va vacía si la persona no la dio", p)
        for frase in RELLENO:
            self.assertIn(f"«{frase}»", p)

    def test_el_relleno_que_la_persona_no_escribio_se_rechaza(self):
        for frase in RELLENO:
            with self.subTest(frase=frase):
                r, e = guardar_plan("Vendo tamales en Santa María la Ribera", f"Tamales hechos {frase}.")
                self.assertIs(r["ok"], False)
                self.assertIn(f"«{frase}»", r["error"])
                self.assertIsNone(e["negocio"])
        r, _ = guardar_plan("Vendo tamales", "Tamales.", eslogan="Calidad y sabor")
        self.assertIs(r["ok"], False)
        r, _ = guardar_plan("Vendo tamales", "Tamales.", desc_producto="Un tamal de gran calidad")
        self.assertIs(r["ok"], False)

    def test_si_la_persona_lo_dijo_se_puede_usar(self):
        r, e = guardar_plan("Mis tamales los hago con cariño, como en casa", "Tamales hechos con cariño, como en casa.")
        self.assertIs(r["ok"], True, r)
        self.assertEqual(e["negocio"]["descripcion"], "Tamales hechos con cariño, como en casa.")

    def test_sin_datos_la_descripcion_va_vacia(self):
        r, e = guardar_plan("Vendo tamales", "")
        self.assertIs(r["ok"], True, r)
        self.assertEqual(e["negocio"]["descripcion"], "")
        self.assertEqual(e["negocio"]["productos"][0]["descripcion"], "")


class PruebasTextoDeLosPosts(unittest.TestCase):
    def test_cada_publicacion_trae_su_texto(self):
        m = nuevo_motor()
        e = {"id": "20261211-0123456789abcdef", "foto": None, "piezas": ["posts"], "tareas": [], "cotejo": None,
             "negocio": {"tipo": "comida", "nombre": "Tamales Doña Chayo"},
             "archivos": {"url": "https://x.pages.dev/", "url_despliegue": "",
                          "posts": [{"png": "/x/post-1.png", "texto": "Tamales calientitos 👉 https://x.pages.dev/"},
                                    {"png": "/x/post-2.png", "texto": "Nuestro menú"}]},
             "comprobantes": [{"comprobante": [{"prueba": "Posts para redes", "resultado": "ok", "evidencia": "3"}]}]}
        m._entregar(e)
        posts = [a for a in e["entrega"]["archivos"] if a["tipo"] == "png"]
        self.assertEqual([a["texto"] for a in posts], ["Tamales calientitos 👉 https://x.pages.dev/", "Nuestro menú"])
        self.assertEqual([a["titulo"] for a in posts], ["Publicación 1", "Publicación 2"])


class PruebasNombreDentroDeOtro(unittest.TestCase):
    """Encargo real 20261211-738761e3 (00:42): el revisor leyó «De dulce» y el jefe «Tamal de dulce».
    Sin emparejarlos, el revisor preguntó por los dos y la página publicó «De dulce» repetido."""

    LEIDOS = [{"nombre": "Verde de pollo", "precio": 25}, {"nombre": "Rojo de puerco", "precio": 25},
              {"nombre": "Rajas con queso", "precio": 25}, {"nombre": "De dulce", "precio": 22},
              {"nombre": "Guajolota", "precio": 35}, {"nombre": "Champurrado", "precio": 25}]
    PLAN = [{"nombre": "Tamal verde de pollo", "precio": 25}, {"nombre": "Tamal rojo de puerco", "precio": 25},
            {"nombre": "Tamal de rajas con queso", "precio": 25}, {"nombre": "Tamal de dulce", "precio": 22},
            {"nombre": "Guajolota", "precio": 35}, {"nombre": "Champurrado", "precio": 25}]

    def test_la_lectura_del_encargo_real_coincide_entera(self):
        cot = comparar.cotejar(self.LEIDOS, self.PLAN)
        self.assertEqual(cot["dudas"], [])
        self.assertEqual(cot["bien"], 6)

    def test_si_cabe_en_dos_no_se_adivina(self):
        plan = [{"nombre": "Tamal de dulce", "precio": 22}, {"nombre": "Atole de dulce", "precio": 20}]
        cot = comparar.cotejar([{"nombre": "De dulce", "precio": 22}], plan)
        self.assertEqual(cot["bien"], 0)
        self.assertTrue(cot["dudas"])

    def test_una_palabra_vacia_no_basta(self):
        cot = comparar.cotejar([{"nombre": "De", "precio": 22}], [{"nombre": "Tamal de dulce", "precio": 22}])
        self.assertEqual(cot["bien"], 0)


class PruebasOrigenDelPrecio(unittest.TestCase):
    def duda(self, leido=30, plan=28):
        return {"clave": "champurrado", "nombre": "Champurrado", "tipo": "precio", "leido": leido, "plan": plan}

    def test_lo_escribio_la_persona_y_lo_otro_dice_su_foto(self):
        p = comparar.pregunta(self.duda(), "tu menú", escrito="El champurrado lo doy a 28", hay_foto=True)
        self.assertEqual(p["opciones"], ["$28, lo escribiste tú", "$30, dice tu foto", "Otro precio"])
        self.assertTrue(p["texto"].startswith("¿Cuánto cuesta Champurrado?"))
        self.assertNotIn("«", p["texto"])

    def test_las_dos_de_la_foto_dicen_quien_las_leyo(self):
        p = comparar.pregunta(self.duda(), "tu menú", escrito="Te mando mi menú", hay_foto=True)
        self.assertEqual(p["opciones"], ["$28, así lo leyó el jefe en tu foto", "$30, así lo leyó el revisor en tu foto",
                                         "Otro precio"])

    def test_sin_foto(self):
        p = comparar.pregunta(self.duda(plan=30, leido=28), "tu mensaje", escrito="champurrado 30", hay_foto=False)
        self.assertEqual(p["opciones"], ["$28, así lo leyó el revisor", "$30, lo escribiste tú", "Otro precio"])

    def test_cada_opcion_se_entiende_como_su_precio(self):
        for o in ("$28, lo escribiste tú", "$30, dice tu foto", "$1,250, así lo leyó el jefe en tu foto"):
            self.assertIn("precio", comparar.respuesta(o), o)
        self.assertEqual(comparar.respuesta("$1,250, así lo leyó el jefe en tu foto"), {"precio": 1250})

    def test_las_otras_preguntas_tampoco_llevan_comillas(self):
        for d in ({"clave": "x", "nombre": "Champurrado", "tipo": "sobra", "leido": None, "plan": 30},
                  {"clave": "x", "nombre": "Champurrado", "tipo": "falta", "leido": 30, "plan": None}):
            self.assertNotIn("«", comparar.pregunta(d, "tu menú")["texto"])
        self.assertNotIn("«", comparar.pregunta_precio_libre("Champurrado")["texto"])


if __name__ == "__main__":
    unittest.main()
