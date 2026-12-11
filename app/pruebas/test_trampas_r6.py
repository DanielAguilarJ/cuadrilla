"""Núcleo r12: las fallas del motor que encontraron las trampas (revision/r6-trampas.md).

  python -m unittest app/pruebas/test_trampas_r6.py

Falla 4: el comprobante dice de dónde salió cada precio. Falla 2: un encargo que falla no deja nada a medias.
Falla 1 (la parte del motor): una pieza devuelta que vuelve idéntica no gasta más rondas. Falla 3: «desde $450».
"""

from __future__ import annotations

import asyncio
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_ux_r5 import nuevo_motor  # noqa: E402

from backend import comparar  # noqa: E402
from backend.estado import poner_tarea  # noqa: E402
from backend.herramientas import ErrorHerramienta  # noqa: E402


def correr(coro):
    return asyncio.run(coro)


# -- falla 4 -------------------------------------------------------------------------------------------
class PruebasFuenteDelPrecio(unittest.TestCase):
    """t6: los precios del esquite grande y del elote preparado salieron de la respuesta, no del menú."""

    PLAN = [{"nombre": "Elote hervido", "precio": 25}, {"nombre": "Esquite grande", "precio": 45},
            {"nombre": "Elote preparado", "precio": 35}]
    LEIDOS = [{"nombre": "Elote hervido", "precio": 25}, {"nombre": "Esquite grande", "precio": 45},
              {"nombre": "Elote preparado", "precio": 35}]
    DICHOS = [("En tu menú no alcanzo a leer el precio del esquite grande, y el elote preparado dice «pregunte». "
               "¿Cuánto cuesta cada uno?", "El esquite grande a $45 y el elote preparado a $35.")]

    def evidencias(self, dichos):
        cot = comparar.cotejar(self.LEIDOS, self.PLAN, None, "tu menú", dichos)
        self.assertEqual(cot["dudas"], [])
        return [f["evidencia"] for f in cot["filas"]]

    def test_lo_que_dijo_la_persona_no_se_presenta_como_leido_en_el_menu(self):
        ev = self.evidencias(self.DICHOS)
        self.assertEqual(ev[0], "El revisor leyó $25 en tu menú: es el mismo precio de tu página.")
        self.assertEqual(ev[1], "Tú nos dijiste $45: es el mismo precio de tu página.")
        self.assertEqual(ev[2], "Tú nos dijiste $35: es el mismo precio de tu página.")

    def test_sin_respuestas_sigue_como_antes(self):
        ev = self.evidencias(None)
        self.assertTrue(all(x.startswith("El revisor leyó $") and "en tu menú" in x for x in ev), ev)

    def test_una_respuesta_con_otro_precio_no_cuenta(self):
        ev = self.evidencias([("¿Cuánto cuesta el esquite grande?", "A $50")])
        self.assertEqual(ev[1], "El revisor leyó $45 en tu menú: es el mismo precio de tu página.")

    def test_el_motor_le_pasa_las_respuestas_al_jefe(self):
        m = nuevo_motor()
        e = correr(m.almacen.crear("Mis elotes", None, (b"\x89PNG\r\n\x1a\n" + b"0" * 64, "png")))
        eid = e["id"]

        def fn(e):
            e["negocio"] = {"tipo": "comida", "nombre": "Elotes Don Beto", "productos": self.PLAN, "whatsapp": "525500000000"}
            e["conversacion"].append({"pregunta": self.DICHOS[0][0], "respuesta": self.DICHOS[0][1], "origen": "jefe"})
            e["relectura"] = {"clave": m._clave_fuente(e), "productos": self.LEIDOS}
        correr(m.almacen.cambiar(eid, fn))
        self.assertTrue(correr(m._cotejar(eid)))
        filas = m.almacen.obtener(eid)["cotejo"]["filas"]
        self.assertEqual(filas[1]["evidencia"], "Tú nos dijiste $45: es el mismo precio de tu página.")


# -- falla 2 -------------------------------------------------------------------------------------------
class HerrFalsa:
    """Herramientas falsas: borrar_pagina responde lo que se le diga y anota las llamadas."""

    def __init__(self, borrar=None, error=None):
        self.llamadas, self.borrar, self.error = [], borrar or {"borrado": True}, error

    async def correr(self, nombre, entrada):
        self.llamadas.append((nombre, entrada))
        if self.error:
            raise ErrorHerramienta(self.error)
        return dict(self.borrar, nombre_sitio=entrada.get("nombre_sitio")), 0.1


def encargo_publicado(m):
    """Como t5 al agotar las rondas: página publicada, cartel hecho, posts devueltos, revisor esperando."""
    e = correr(m.almacen.crear("Mi estética", None, None))
    eid = e["id"]
    url = "https://cuadrilla-estetica-rosy-dd5c95b6.pages.dev/"

    def fn(e):
        e["estado"] = "revisando"
        e["piezas"] = ["pagina", "cartel", "posts"]
        poner_tarea(e, "jefe", "lista", "Repartió el trabajo.")
        poner_tarea(e, "pagina", "revisando", "Ya está en internet. El revisor la está abriendo para ver que funcione.")
        poner_tarea(e, "cartel", "revisando", "El revisor está leyendo el código QR del cartel.")
        poner_tarea(e, "posts", "trabajando", "El revisor te la regresó para rehacerla. La está haciendo otra vez.")
        poner_tarea(e, "revisor", "revisando", "Devolvió una pieza y espera a que la rehagan para comprobarla otra vez.")
        e["archivos"].update({"url": url, "nombre_sitio": "cuadrilla-estetica-rosy-dd5c95b6",
                              "hecho_pagina": True, "hecho_cartel": True})
        e["comprobantes"].append({"cuando": "x", "todo_ok": False, "comprobante": [
            {"prueba": "Tu página abre", "resultado": "ok", "evidencia": "200"},
            {"prueba": "Tus 3 publicaciones llevan tu enlace", "resultado": "fallo", "evidencia": "la 3 casi en blanco"}]})
    correr(m.almacen.cambiar(eid, fn))
    return eid, url


class PruebasFalloSinNadaAMedias(unittest.TestCase):
    MOTIVO = "El revisor revisó tres veces y algo seguía sin funcionar."

    def fallar(self, herr):
        m = nuevo_motor()
        m.herr = herr
        eid, url = encargo_publicado(m)
        correr(m._fallar(eid, self.MOTIVO, "revisor"))
        return m.almacen.obtener(eid), url

    def test_quita_la_pagina_y_lo_dice(self):
        herr = HerrFalsa()
        e, _ = self.fallar(herr)
        self.assertEqual(herr.llamadas, [("borrar_pagina", {"nombre_sitio": "cuadrilla-estetica-rosy-dd5c95b6"})])
        esperado = self.MOTIVO + " Quitamos tu página de internet: no quedó nada publicado a tu nombre."
        self.assertEqual(e["motivo_fallo"], esperado)
        estados = {t["id"]: (t["estado"], t["detalle"]) for t in e["tareas"]}
        self.assertEqual(estados["revisor"], ("fallo", esperado))
        # La App dice «Tu página sí quedó publicada» si la página está en «lista» o «revisando».
        self.assertEqual(estados["pagina"], ("fallo", esperado))
        self.assertEqual(estados["posts"], ("fallo", esperado))
        self.assertEqual(estados["cartel"], ("lista", "Lo hizo, pero no se entregó porque el encargo se detuvo."))
        self.assertEqual(estados["jefe"], ("lista", "Repartió el trabajo."))
        self.assertFalse([t for t in e["tareas"] if t["estado"] in ("trabajando", "revisando")])
        self.assertEqual(e["archivos"].get("url"), None)
        self.assertEqual(e["entrega"]["resumen"], esperado)
        self.assertTrue(any(r["herramienta"] == "borrar_pagina" for r in e["rastro"]))

    def test_si_el_borrado_falla_dice_que_sigue_en_internet_y_que_le_falto(self):
        e, url = self.fallar(HerrFalsa(error="wrangler no tiene sesión de Cloudflare en esta Mac."))
        esperado = (self.MOTIVO + f" Tu página sigue en internet, en {url}, pero no está terminada: le faltó «Tus 3 "
                    "publicaciones llevan tu enlace».")
        self.assertEqual(e["motivo_fallo"], esperado)
        estados = {t["id"]: (t["estado"], t["detalle"]) for t in e["tareas"]}
        self.assertEqual(estados["revisor"], ("fallo", esperado))
        self.assertEqual(estados["pagina"], ("lista", f"Sigue en internet, en {url}, pero no está terminada."))
        self.assertEqual(e["archivos"]["url"], url)
        self.assertFalse([t for t in e["tareas"] if t["estado"] in ("trabajando", "revisando")])
        # Lo técnico del error, solo al rastro.
        self.assertNotIn("wrangler", e["motivo_fallo"])
        self.assertTrue(any("wrangler" in r["salida"] for r in e["rastro"]))

    def test_si_borrar_dice_que_no_borro_tampoco_promete(self):
        e, url = self.fallar(HerrFalsa(borrar={"borrado": False, "nota": "No existe un proyecto con ese nombre."}))
        # «No existe»: ya no está en internet, así que sí se puede decir.
        self.assertIn("no quedó nada publicado", e["motivo_fallo"])
        e, url = self.fallar(HerrFalsa(borrar={"borrado": False, "nota": "otra cosa"}))
        self.assertIn(f"Tu página sigue en internet, en {url}", e["motivo_fallo"])

    def test_sin_pagina_publicada_no_llama_a_borrar_y_el_motivo_no_cambia(self):
        m = nuevo_motor()
        herr = HerrFalsa()
        m.herr = herr
        e = correr(m.almacen.crear("Vendo tamales", None, None))
        correr(m.almacen.cambiar(e["id"], lambda e: poner_tarea(e, "jefe", "trabajando", "Está leyendo tu encargo.")))
        correr(m._fallar(e["id"], "El jefe no logró armar un plan con tu encargo.", "jefe"))
        e = m.almacen.obtener(e["id"])
        self.assertEqual(herr.llamadas, [])
        self.assertEqual(e["motivo_fallo"], "El jefe no logró armar un plan con tu encargo.")

    def test_el_sitio_del_video_nunca_se_borra(self):
        m = nuevo_motor()
        herr = HerrFalsa()
        m.herr = herr
        eid, _ = encargo_publicado(m)
        correr(m.almacen.cambiar(eid, lambda e: e["archivos"].update(nombre_sitio="cuadrilla-demo-tamales")))
        correr(m._fallar(eid, self.MOTIVO, "revisor"))
        self.assertEqual(herr.llamadas, [])
        self.assertIn("Tu página sigue en internet", m.almacen.obtener(eid)["motivo_fallo"])


# -- falla 1, la parte del motor ---------------------------------------------------------------------------
class PruebasPiezaQueVuelveIgual(unittest.TestCase):
    """t5: el post 3 salió igual tres veces (mismo 3,8 %) y el revisor lo devolvió tres veces."""

    def revisar(self, cambia):
        m = nuevo_motor()
        m.herr = HerrFalsa()
        e = correr(m.almacen.crear("Mi estética", None, None))
        eid = e["id"]
        png = m.almacen.carpeta(eid) / "posts" / "post-3.png"
        png.parent.mkdir(parents=True)
        png.write_bytes(b"post 3, casi en blanco")

        def fn(e):
            e["estado"] = "revisando"
            e["piezas"] = ["posts"]
            e["archivos"].update({"posts": [{"png": str(png), "texto": "Horario: martes a domingo"}], "hecho_posts": True})
            poner_tarea(e, "posts", "revisando", "El revisor está comprobando que lleven tu enlace.")
        correr(m.almacen.cambiar(eid, fn))
        revisiones, rehechas = [], []

        async def turno(eid, tid, rol, agente, prompt, herramientas, con_foto=False):
            revisiones.append(tid)

            def fn(e):  # el revisor encuentra lo mismo y devuelve los posts
                e["comprobantes"].append({"cuando": "x", "todo_ok": False, "comprobante": [
                    {"prueba": "Tus 3 publicaciones llevan tu enlace", "resultado": "fallo", "evidencia": "3.8 %"}]})
                e["devoluciones_pendientes"] = ["posts"]
                e["devoluciones"].append({"tarea": "posts", "motivo": "la 3 salió casi en blanco", "cuando": "x"})
            await m.almacen.cambiar(eid, fn)

        async def trabajar(eid, piezas, motivos=None, persona=False):
            rehechas.append(list(piezas))
            if cambia:
                png.write_bytes(f"post 3, vuelta {len(rehechas)}".encode())
            return True

        async def cotejar(eid):
            return True
        m._turno, m._trabajar, m._cotejar = turno, trabajar, cotejar
        correr(m._revisar(eid))
        return m.almacen.obtener(eid), revisiones, rehechas

    def test_si_vuelve_igual_deja_de_gastar_rondas_y_lo_dice(self):
        e, revisiones, rehechas = self.revisar(cambia=False)
        self.assertEqual((revisiones, rehechas), (["revisor"], [["posts"]]))
        self.assertEqual(e["estado"], "fallo")
        self.assertEqual(e["motivo_fallo"], "El revisor devolvió tus publicaciones y al rehacerlas salieron iguales. "
                                            "Dejamos de intentarlo, porque otra vuelta no las iba a cambiar.")
        self.assertEqual([t["estado"] for t in e["tareas"] if t["id"] == "posts"], ["fallo"])

    def test_si_cambia_sigue_con_sus_rondas(self):
        e, revisiones, rehechas = self.revisar(cambia=True)
        self.assertEqual(len(revisiones), 3)
        self.assertEqual(e["motivo_fallo"], "El revisor revisó tres veces y algo seguía sin funcionar.")


if __name__ == "__main__":
    unittest.main()
