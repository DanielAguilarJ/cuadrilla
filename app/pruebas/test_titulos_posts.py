"""Núcleo r11, punto 1 (deska-r8.md D-F7): cada publicación se llama por lo que de verdad hizo posts.

herramientas/posts/index.mjs hace, en orden: la presentación, la lista con precios, el horario y dónde (solo si la
persona dio alguno) y después un producto por post. posts no devuelve el tema, así que el motor sigue ese orden y lo
confirma con el texto que devolvió cada post; si no cuadra, queda «Publicación N».

  python -m unittest app/pruebas/test_titulos_posts.py
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_ux_r5 import nuevo_motor  # noqa: E402

from backend.motor import titulo_post  # noqa: E402

URL = "https://cuadrilla-tamales-dona-chayo-1234abcd.pages.dev/"
PIE = f"Haz tu pedido por WhatsApp desde nuestra página: {URL}\n\n#TamalesDonaChayo"
TAMALES = {
    "tipo": "comida", "nombre": "Tamales Doña Chayo", "eslogan": "Tamales de olla", "descripcion": "",
    "productos": [{"nombre": "Tamal verde", "precio": 25}, {"nombre": "Tamal de dulce", "precio": 22},
                  {"nombre": "Champurrado", "precio": 25}],
    "whatsapp": "525500000000",
}
# Los textos con la forma que les da textos() de herramientas/posts/index.mjs.
PRESENTACION = f"Tamales Doña Chayo: Tamales de olla.\nHaz tu pedido por WhatsApp al 55 0000 0000 o desde nuestra página: {URL}"
LISTA = f"Menú de Tamales Doña Chayo:\n• Tamal verde: $25\n• Tamal de dulce: $22\n• Champurrado: $25\n\n{PIE}"
DONDE = f"Horario: Lunes a sábado, de 7 a 11\nDónde estamos: Sabino 12, Santa María la Ribera\n{PIE}"
SOLO_HORARIO = f"Horario: Lunes a sábado, de 7 a 11\n{PIE}"


def producto(nombre, precio):
    return f"{nombre}: ${precio}.\nPídelo por WhatsApp desde nuestra página: {URL}\n\n#TamalesDonaChayo"


def titulos(negocio, textos):
    return [titulo_post(negocio, i, t) for i, t in enumerate(textos)]


class PruebasTituloDeCadaPost(unittest.TestCase):
    def test_comida_con_horario_y_direccion(self):
        n = {**TAMALES, "horario": "Lunes a sábado, de 7 a 11", "direccion": "Sabino 12, Santa María la Ribera"}
        self.assertEqual(titulos(n, [PRESENTACION, LISTA, DONDE]), ["Presentación", "Tus precios", "Horario y dónde"])

    def test_sin_horario_ni_direccion_el_tercero_es_el_primer_producto(self):
        # posts no hace «Horario y dónde» si la persona no lo dio: el tercero es un producto, y así se llama.
        self.assertEqual(titulos(TAMALES, [PRESENTACION, LISTA, producto("Tamal verde", 25)]),
                         ["Presentación", "Tus precios", "Tamal verde"])

    def test_solo_horario_no_promete_donde(self):
        n = {**TAMALES, "horario": "Lunes a sábado, de 7 a 11"}
        self.assertEqual(titulo_post(n, 2, SOLO_HORARIO), "Horario")
        n = {**TAMALES, "direccion": "Sabino 12"}
        self.assertEqual(titulo_post(n, 2, f"Dónde estamos: Sabino 12\n{PIE}"), "Dónde estamos")

    def test_una_estetica_con_cinco_posts(self):
        lupita = {"tipo": "servicio", "nombre": "Estética Lupita", "eslogan": "", "descripcion": "",
                  "productos": [{"nombre": "Corte", "precio": 150, "duracion": "45 min"},
                                {"nombre": "Tinte", "precio": 450}],
                  "whatsapp": "525511112222", "horario": "Martes a domingo, de 10 a 7"}
        textos = ["Estética Lupita.\nAgenda tu cita por WhatsApp al 55 1111 2222 o desde nuestra página: " + URL,
                  "Servicios y precios de Estética Lupita:\n• Corte (45 min): $150\n• Tinte: $450\n\nAgenda...",
                  "Horario: Martes a domingo, de 10 a 7\nAgenda tu cita por WhatsApp desde nuestra página: " + URL,
                  "Corte (45 min): $150.\nAgenda tu cita por WhatsApp desde nuestra página: " + URL,
                  "Tinte: $450.\nAgenda tu cita por WhatsApp desde nuestra página: " + URL]
        self.assertEqual(titulos(lupita, textos), ["Presentación", "Servicios y precios", "Horario", "Corte", "Tinte"])

    def test_si_el_texto_no_cuadra_no_se_inventa_el_tema(self):
        # Si posts cambiara su orden o sus textos, el título no promete un tema que el post no tiene.
        n = {**TAMALES, "horario": "Lunes a sábado, de 7 a 11"}
        self.assertEqual(titulos(n, [LISTA, PRESENTACION, producto("Tamal verde", 25), producto("Tamal de dulce", 22)]),
                         ["Publicación 1", "Publicación 2", "Publicación 3", "Publicación 4"])
        # Sin productos en el plan no hay lista que confirmar.
        self.assertEqual(titulo_post({**TAMALES, "productos": []}, 1, LISTA), "Publicación 2")

    def test_la_entrega_lleva_los_titulos(self):
        m = nuevo_motor()
        e = {"id": "20261211-0123456789abcdef", "foto": None, "piezas": ["posts"], "tareas": [], "cotejo": None,
             "negocio": TAMALES,
             "archivos": {"url": URL, "url_despliegue": "",
                          "posts": [{"png": "/x/post-1.png", "texto": PRESENTACION}, {"png": "/x/post-2.png", "texto": LISTA},
                                    {"png": "/x/post-3.png", "texto": producto("Tamal verde", 25)}]},
             "comprobantes": [{"comprobante": [{"prueba": "Posts para redes", "resultado": "ok", "evidencia": "3"}]}]}
        m._entregar(e)
        posts = [a for a in e["entrega"]["archivos"] if a["tipo"] == "png"]
        self.assertEqual([a["titulo"] for a in posts], ["Presentación", "Tus precios", "Tamal verde"])
        self.assertEqual(posts[1]["texto"], LISTA)


if __name__ == "__main__":
    unittest.main()
