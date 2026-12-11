"""Validaciones puras (sin E/S) de lo que llega de afuera o de un agente."""

from __future__ import annotations

import base64
import binascii
import json
import re
from typing import Any

PIEZAS_VALIDAS = ("pagina", "cartel", "posts")
FOTO_MAX_BYTES = 8 * 1024 * 1024
TEXTO_MAX = 4000

_MAGIAS = (
    (b"\xff\xd8\xff", "jpg"),
    (b"\x89PNG\r\n\x1a\n", "png"),
)


def solo_digitos(texto: str) -> str:
    return re.sub(r"\D", "", texto or "")


def normalizar_whatsapp(texto: str) -> str | None:
    """Número en forma internacional sin signos (52 + 10 dígitos para México), o None."""
    d = solo_digitos(texto)
    if len(d) == 10:
        d = "52" + d
    if d.startswith("521") and len(d) == 13:
        d = "52" + d[3:]
    if not 11 <= len(d) <= 15:
        return None
    return d


# Un número escrito: dígitos con espacios, guiones, puntos o paréntesis entre ellos, y un + opcional.
_NUMERO_ESCRITO = re.compile(r"\+?\(?\d[\d\s\-().]*\d")


def whatsapp_dado_por_la_persona(numero: str, fuentes: list[str]) -> bool:
    """El número debe venir de la persona: aparece en su texto, su campo o una respuesta.

    M3: compara el número completo ya normalizado (país incluido) con cada número que la persona
    escribió, no solo los últimos 10 dígitos. Así «55 0000 0000» y «+52 55 0000 0000» son el
    mismo, y «+1 55 0000 0000» es otro.
    shortcut: un número pegado a otra cifra («55 0000 0000 12») no se reconoce y el jefe lo pregunta.
    """
    n = normalizar_whatsapp(numero)
    if n is None:
        return False
    for f in fuentes:
        for escrito in _NUMERO_ESCRITO.findall(f or ""):
            if normalizar_whatsapp(escrito) == n:
                return True
    return False


def _precio_valido(p: Any) -> bool:
    if isinstance(p, bool):
        return False
    if isinstance(p, (int, float)):
        return p > 0
    if isinstance(p, str):
        return bool(re.search(r"\d", p))
    return False


def productos(texto_json: str) -> tuple[list[dict[str, Any]] | None, str]:
    """Lista de productos validada, o (None, motivo)."""
    try:
        datos = json.loads(texto_json)
    except (ValueError, TypeError):
        return None, "productos no es JSON válido"
    if not isinstance(datos, list) or not datos:
        return None, "productos debe ser una lista con al menos un producto"
    if len(datos) > 40:
        return None, "hay más de 40 productos"
    limpios = []
    for i, p in enumerate(datos, 1):
        if not isinstance(p, dict):
            return None, f"el producto {i} no es un objeto"
        nombre = str(p.get("nombre") or "").strip()
        if not nombre:
            return None, f"el producto {i} no tiene nombre"
        precio = p.get("precio")
        if not _precio_valido(precio):
            return None, (
                f"falta el precio de «{nombre}». No lo inventes: pregúntaselo a la persona "
                "con cuadrilla_preguntar"
            )
        if isinstance(precio, str):
            m = re.search(r"\d+(?:[.,]\d+)?", precio)
            precio = float(m.group(0).replace(",", ".")) if m else precio
            if isinstance(precio, float) and precio.is_integer():
                precio = int(precio)
        limpios.append(
            {
                "nombre": nombre[:80],
                "precio": precio,
                "descripcion": str(p.get("descripcion") or "").strip()[:300],
            }
        )
    return limpios, ""


def piezas(lista: list[str]) -> tuple[list[str] | None, str]:
    vistas = []
    for p in lista or []:
        p = str(p).strip().lower()
        if p not in PIEZAS_VALIDAS:
            return None, f"pieza desconocida: {p!r}; usa pagina, cartel o posts"
        if p not in vistas:
            vistas.append(p)
    if not vistas:
        return None, "elige al menos una pieza"
    if ("cartel" in vistas or "posts" in vistas) and "pagina" not in vistas:
        return None, "el cartel y los posts necesitan la página publicada; agrega pagina"
    return [p for p in PIEZAS_VALIDAS if p in vistas], ""


def foto(b64: str) -> tuple[bytes | None, str, str]:
    """(bytes, extensión, motivo). Acepta base64 puro o un data URL de JPG o PNG."""
    if not isinstance(b64, str) or not b64.strip():
        return None, "", "la foto está vacía"
    if b64.startswith("data:"):
        _, _, b64 = b64.partition(",")
    if len(b64) > FOTO_MAX_BYTES * 4 // 3 + 16:
        return None, "", "la foto pesa más de 8 MB"
    try:
        datos = base64.b64decode(b64, validate=False)
    except (binascii.Error, ValueError):
        return None, "", "la foto no es base64 válido"
    if len(datos) > FOTO_MAX_BYTES:
        return None, "", "la foto pesa más de 8 MB"
    for magia, ext in _MAGIAS:
        if datos.startswith(magia):
            return datos, ext, ""
    if datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return datos, "webp", ""
    return None, "", "la foto debe ser JPG, PNG o WebP"


def nombre_sitio(nombre: str, encargo_id: str) -> str:
    """cuadrilla-<negocio>-<8 letras del id>: uno por encargo, y se lee el nombre del negocio."""
    base = re.sub(r"[^a-z0-9]+", "-", _sin_acentos(nombre.lower())).strip("-")[:30].strip("-")
    sufijo = re.sub(r"[^a-z0-9]", "", encargo_id.rsplit("-", 1)[-1].lower())[:8] or "0"
    return f"cuadrilla-{base or 'negocio'}-{sufijo}"


def _sin_acentos(t: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")
