"""Validaciones puras (sin E/S) de lo que llega de afuera o de un agente."""

from __future__ import annotations

import base64
import binascii
import json
import re
from decimal import Decimal, InvalidOperation
from typing import Any

PIEZAS_VALIDAS = ("pagina", "cartel", "posts")
FOTO_MAX_BYTES = 20 * 1024 * 1024  # una foto de celular sin achicar; fotos.preparar la deja en ~2 MB
TEXTO_MAX = 4000
TIPOS = ("comida", "servicio")
DURACION_MAX = 30  # el mismo tope que herramientas/lib/comun.mjs:117

_MAGIAS = (
    (b"\xff\xd8\xff", "jpg"),
    (b"\x89PNG\r\n\x1a\n", "png"),
)
# HEIC/HEIF (las fotos de iPhone): «ftyp» en el byte 4 y una de estas marcas en el 8.
_MARCAS_HEIC = frozenset({b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"})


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


# M-2 (revision/r5-codigo.md): un número escrito, con sus separadores («1,250.50», «25,5», «1.250»).
_NUMERO_PRECIO = re.compile(r"\d[\d.,]*\d|\d")


def _decimal_de(t: str) -> Decimal | None:
    """Un número con separadores, sin adivinar. None si su forma es ambigua."""
    separadores = [c for c in t if c in ",."]
    if not separadores:
        return Decimal(t)
    if len(set(separadores)) == 2:
        # Coma y punto: el último es el decimal (1 o 2 cifras) y el otro separa miles, en grupos de 3.
        miles, dec = (",", ".") if t.rfind(".") > t.rfind(",") else (".", ",")
        if t.count(dec) != 1:
            return None
        entero, centavos = t.split(dec)
        grupos = entero.split(miles)
        if not 1 <= len(centavos) <= 2 or not 1 <= len(grupos[0]) <= 3 or any(len(g) != 3 for g in grupos[1:]):
            return None
        return Decimal("".join(grupos) + "." + centavos)
    sep = separadores[0]
    grupos = t.split(sep)
    if len(grupos) == 2 and 1 <= len(grupos[1]) <= 2:
        return Decimal(grupos[0] + "." + grupos[1])  # «25,5», «25.50»: decimales
    if 1 <= len(grupos[0]) <= 3 and all(len(g) == 3 for g in grupos[1:]):
        return Decimal("".join(grupos))  # «1,250», «1.250», «1,250,000»: miles
    return None


def leer_precio(valor: Any) -> tuple[Decimal | None, str]:
    """El precio como Decimal con dos decimales y «ok», o (None, «falta» | «ambiguo»).

    Un solo parser para el plan del jefe, la relectura del revisor y las respuestas de la persona
    (M-2). Con una sola clase de separador, tres cifras después son miles y una o dos son
    decimales; con coma y punto, el último es el decimal. Más de un número («2 x 25», «25 o 30»)
    o cualquier otra forma es «ambiguo»: no se adivina, se le pregunta a la persona. Los casos
    están en app/pruebas/vectores-precio.json.
    «desde $450» se lee 450 aquí (el mismo vector que herramientas/); que no es un precio fijo lo dicen
    precios_desde y dice_desde, y el motor pregunta (núcleo r12, r6-trampas falla 3).
    """
    if isinstance(valor, bool) or valor is None:
        return None, "falta"
    if isinstance(valor, (int, float)):
        try:
            d = Decimal(str(valor))
        except InvalidOperation:
            return None, "falta"
    elif isinstance(valor, str):
        numeros = _NUMERO_PRECIO.findall(valor)
        if not numeros:
            return None, "falta"
        if len(numeros) > 1:
            return None, "ambiguo"
        d = _decimal_de(numeros[0])
        if d is None:
            return None, "ambiguo"
    else:
        return None, "falta"
    if not d.is_finite() or d <= 0:
        return None, "falta"
    return d.quantize(Decimal("0.01")), "ok"


# Un teléfono escrito: «55 0000 0000», «(55) 0000-0000», «5500000000», «+52 1 55 0000 0000». Sin saltos de
# línea entre las partes, y la lada de país solo con «+», para no comerse un precio que va antes («$25 55 …»).
_TELEFONO = re.compile(r"(?<!\d)(?:\+\d{1,3}[ -]?(?:1[ -]?)?)?\(?\d{2,3}\)?[ -]?\d{3,4}[ -]?\d{4}(?!\d)")


def normalizar_nombre(nombre: str) -> str:
    """El nombre de un producto para compararlo: sin acentos, en minúsculas y solo letras y cifras."""
    t = _sin_acentos(str(nombre or "").lower())
    return " ".join(re.sub(r"[^a-z0-9]+", " ", t).split())


# Núcleo r12 (r6-trampas, falla 3): «desde $450», «a partir de 450», «$450 en adelante», «300 o más».
_DESDE = re.compile(r"\b(?:desde|a ?partir de)\s*\$?\s*(\d[\d.,]*\d|\d)"
                    r"|(\d[\d.,]*\d|\d)\s*(?:pesos\s*|mxn\s*)?(?:en adelante|o mas)\b")


def precios_desde(texto: str) -> set[Decimal]:
    """Los precios que en *texto* van con «desde» o algo parecido: no son un precio fijo."""
    vistos = set()
    for m in _DESDE.finditer(_sin_acentos(str(texto or "").lower())):
        d = _decimal_de(m.group(1) or m.group(2))
        if d is not None and d > 0:
            vistos.add(d.quantize(Decimal("0.01")))
    return vistos


def dice_desde(texto: Any) -> bool:
    """Si un texto (un precio, una descripción) dice «desde» o algo parecido."""
    t = _sin_acentos(str(texto or "").lower()) if isinstance(texto, str) else ""
    return bool(precios_desde(t)) or bool(re.search(r"\b(desde|a ?partir de|en adelante)\b", t))


def precios_escritos(escrito: str) -> set[Decimal]:
    """Los precios que aparecen escritos en un texto de la persona, cada número con el lector de M-2.

    Antes se quitan los teléfonos (8 cifras o más, con espacios o guiones): del «55 0000 0000»
    del WhatsApp no sale un precio de $55.
    """
    sin_telefonos = _TELEFONO.sub(" ", escrito or "")
    vistos = set()
    for t in _NUMERO_PRECIO.findall(sin_telefonos):
        d = _decimal_de(t)
        if d is not None and d > 0:
            vistos.add(d.quantize(Decimal("0.01")))
    return vistos


def precios_sin_fuente(productos: list[dict[str, Any]], fuentes: list[str]) -> list[dict[str, Any]]:
    """Núcleo r6: sin foto, los productos del plan cuyo precio no escribió la persona en *fuentes*."""
    escritos = precios_escritos("\n".join(str(f or "") for f in fuentes))
    faltan = []
    for p in productos:
        d, _ = leer_precio(p.get("precio"))
        if d is None or d not in escritos:
            faltan.append(p)
    return faltan


# b2 (revision/r5-plan-ux.md): frases de relleno que hacen que una página parezca hecha en serie.
RELLENO = ("con cariño", "como en casa", "calidad", "el mejor sabor", "experiencia")


def relleno(texto: str, fuentes: list[str]) -> str:
    """La primera frase de RELLENO que hay en *texto* y que la persona no escribió en *fuentes*, o ""."""
    t = _sin_acentos(str(texto or "").lower())
    dicho = _sin_acentos(" ".join(str(f or "") for f in fuentes).lower())
    for frase in RELLENO:
        f = _sin_acentos(frase)
        if f in t and f not in dicho:
            return frase
    return ""


def numero_precio(d: Decimal) -> int | float:
    """El precio como lo guarda el plan: entero si no tiene centavos."""
    return int(d) if d == d.to_integral_value() else float(d)


def desde_sin_aclarar(nombre: str, d: Decimal) -> str:
    """El error para el jefe cuando un precio «desde» va a la página como precio fijo (r6-trampas, falla 3)."""
    n = f"${d:,.2f}".replace(".00", "")
    return (f"«{nombre}» dice «desde {n}», y tu página solo muestra un precio fijo. No lo adivines: pregúntale una "
            f"sola vez a la persona con cuadrilla_preguntar, por ejemplo «Dice «{nombre} desde {n}». ¿Qué precio "
            f"ponemos en tu página?», y usa el que diga. Si vuelve a decir «desde», pon ese número como precio y "
            f"escribe «Desde {n}» en la descripción del producto.")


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
        # Núcleo r6, parte 4: un producto no va dos veces en la página.
        if any(normalizar_nombre(nombre) == normalizar_nombre(x["nombre"]) for x in limpios):
            return None, f"«{nombre}» está dos veces en la lista de productos: deja uno solo"
        d, resultado = leer_precio(p.get("precio"))
        if resultado == "ambiguo":
            return None, (
                f"el precio de «{nombre}» («{str(p.get('precio'))[:40]}») no es un solo precio claro. "
                "No lo adivines: pregúntaselo a la persona con cuadrilla_preguntar"
            )
        if d is None:
            return None, (
                f"falta el precio de «{nombre}». No lo inventes: pregúntaselo a la persona "
                "con cuadrilla_preguntar"
            )
        if precios_desde(p.get("precio") if isinstance(p.get("precio"), str) else "") and \
                not dice_desde(p.get("descripcion")):
            return None, desde_sin_aclarar(nombre, d)
        precio = numero_precio(d)
        limpio = {
            "nombre": nombre[:80],
            "precio": precio,
            "descripcion": str(p.get("descripcion") or "").strip()[:300],
        }
        duracion = p.get("duracion")
        if isinstance(duracion, (int, float)) and not isinstance(duracion, bool) and duracion > 0:
            duracion = f"{duracion:g} min"  # un número son minutos, como en herramientas/
        if duracion is not None:
            if not isinstance(duracion, str) or len(duracion.strip()) > DURACION_MAX:
                return None, f"la duración de «{nombre}» debe ser un texto corto (hasta {DURACION_MAX} letras)"
            if duracion.strip():
                limpio["duracion"] = duracion.strip()
        limpios.append(limpio)
    return limpios, ""


def _valor(nombre: str, v: Any, s: dict[str, Any]) -> str:
    t = s.get("type")
    if t == "string":
        if not isinstance(v, str):
            return f"{nombre} debe ser texto"
        if "maxLength" in s and len(v) > s["maxLength"]:
            return f"{nombre} pasa de {s['maxLength']} caracteres"
        if "enum" in s and v not in s["enum"]:
            return f"{nombre} debe ser uno de: {', '.join(s['enum'])}"
    elif t in ("integer", "number"):
        if isinstance(v, bool) or not isinstance(v, int if t == "integer" else (int, float)):
            return f"{nombre} debe ser un número"
        if ("minimum" in s and v < s["minimum"]) or ("maximum" in s and v > s["maximum"]):
            return f"{nombre} está fuera de rango"
    elif t == "boolean":
        if not isinstance(v, bool):
            return f"{nombre} debe ser verdadero o falso"
    elif t == "array":
        if not isinstance(v, list):
            return f"{nombre} debe ser una lista"
        if "maxItems" in s and len(v) > s["maxItems"]:
            return f"{nombre} tiene más de {s['maxItems']} elementos"
        for i, x in enumerate(v):
            motivo = _valor(f"{nombre}[{i}]", x, s.get("items") or {})
            if motivo:
                return motivo
    else:
        return f"{nombre}: tipo no permitido"
    return ""


def argumentos(esquema: dict[str, Any], args: Any) -> str:
    """Revisa *args* contra el inputSchema de una agentTool (el subconjunto que usa app.json).

    Devuelve el motivo del rechazo, o "" si está bien. El gateway ya hace esta revisión;
    esta es la segunda, por si algo llega a la ruta por otro camino (M6).
    """
    if not isinstance(args, dict):
        return "los argumentos deben ser un objeto"
    props = esquema.get("properties") or {}
    for r in esquema.get("required") or []:
        if r not in args:
            return f"falta {r}"
    for k, v in args.items():
        if k not in props:
            return f"argumento no permitido: {k}"
        motivo = _valor(k, v, props[k])
        if motivo:
            return motivo
    return ""


NOMBRE_MAX = 80
PRODUCTOS_MAX = 40


def negocio_dado(valor: Any) -> tuple[dict[str, Any] | None, str]:
    """El `negocio` opcional de POST /api/encargos (núcleo r6, parte 8): lo que la App ya sabe.

    Devuelve (None, "") si no vino o viene vacío, (negocio, "") si pasa, o (None, motivo) para un 400.
    Los precios se leen con el mismo lector estricto de M-2; uno ambiguo no se adivina.
    """
    if valor is None:
        return None, ""
    if not isinstance(valor, dict):
        return None, "negocio debe ser un objeto {nombre, tipo, productos}"
    limpio: dict[str, Any] = {}
    nombre = valor.get("nombre")
    if nombre is not None:
        if not isinstance(nombre, str) or len(nombre.strip()) > NOMBRE_MAX:
            return None, f"negocio.nombre debe ser texto de hasta {NOMBRE_MAX} caracteres"
        if nombre.strip():
            limpio["nombre"] = nombre.strip()
    if valor.get("tipo") is not None:
        if valor["tipo"] not in TIPOS:
            return None, "negocio.tipo debe ser comida o servicio"
        limpio["tipo"] = valor["tipo"]
    lista = valor.get("productos")
    if lista is not None:
        if not isinstance(lista, list) or len(lista) > PRODUCTOS_MAX:
            return None, f"negocio.productos debe ser una lista de hasta {PRODUCTOS_MAX} productos"
        limpios: list[dict[str, Any]] = []
        for i, p in enumerate(lista, 1):
            n = p.get("nombre") if isinstance(p, dict) else None
            if not isinstance(n, str) or not n.strip() or len(n.strip()) > NOMBRE_MAX:
                return None, f"el producto {i} de negocio.productos necesita un nombre de hasta {NOMBRE_MAX} caracteres"
            n = n.strip()
            if any(normalizar_nombre(n) == normalizar_nombre(x["nombre"]) for x in limpios):
                return None, f"«{n}» está dos veces en negocio.productos"
            d, resultado = leer_precio(p.get("precio"))
            if d is None:
                if resultado == "ambiguo":
                    return None, f"el precio de «{n}» no es un solo precio claro: escríbelo como 25 o 25.50"
                return None, f"falta el precio de «{n}» (un número, como 25 o 25.50)"
            limpios.append({"nombre": n, "precio": numero_precio(d)})
        if limpios:
            limpio["productos"] = limpios
    return limpio or None, ""


def texto_negocio_dado(n: dict[str, Any] | None) -> str:
    """El negocio dado como texto, para contar sus precios como escritos por la persona."""
    if not n:
        return ""
    return "\n".join([n.get("nombre", "")] + [f"{p['nombre']}: {p['precio']}" for p in n.get("productos", [])])


def tipo(valor: Any) -> tuple[str | None, str]:
    """El tipo de negocio: «comida» (por omisión) o «servicio»."""
    t = str(valor or "").strip().lower()
    if not t:
        return "comida", ""
    if t in TIPOS:
        return t, ""
    return None, "tipo debe ser comida o servicio"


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
        return None, "", "la foto pesa más de 20 MB"
    try:
        datos = base64.b64decode(b64, validate=False)
    except (binascii.Error, ValueError):
        return None, "", "la foto no es base64 válido"
    if len(datos) > FOTO_MAX_BYTES:
        return None, "", "la foto pesa más de 20 MB"
    for magia, ext in _MAGIAS:
        if datos.startswith(magia):
            return datos, ext, ""
    if datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return datos, "webp", ""
    if datos[4:8] == b"ftyp" and datos[8:12] in _MARCAS_HEIC:
        return datos, "heic", ""  # foto de iPhone: fotos.preparar la pasa a JPEG
    return None, "", "la foto debe ser JPG, PNG, WebP o HEIC"


def nombre_sitio(nombre: str, encargo_id: str) -> str:
    """cuadrilla-<negocio>-<8 letras del id>: uno por encargo, y se lee el nombre del negocio."""
    base = re.sub(r"[^a-z0-9]+", "-", _sin_acentos(nombre.lower())).strip("-")[:30].strip("-")
    sufijo = re.sub(r"[^a-z0-9]", "", encargo_id.rsplit("-", 1)[-1].lower())[:8] or "0"
    return f"cuadrilla-{base or 'negocio'}-{sufijo}"


def _sin_acentos(t: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")
