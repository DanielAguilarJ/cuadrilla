"""Cotejo del revisor: su propia lectura de la fuente contra la lectura del jefe (el plan).

La fuente es lo que dio la persona: la foto de su menú, su texto y sus respuestas. El
revisor la lee otra vez sin ver el plan y guarda su lectura (cuadrilla_guardar_lectura).
Aquí se empareja producto por producto. Lo que no coincide no lo decide nadie más que la
persona: se le pregunta (motor.py) y su respuesta queda como confirmada.
"""

from __future__ import annotations

import difflib
import json
from decimal import Decimal
from typing import Any

from .validar import dice_desde, leer_precio, normalizar_nombre, precios_desde, precios_escritos

# Parecido mínimo entre dos nombres para tomarlos como el mismo producto
# («Champurrado, vaso de medio litro» y «Champurrado (vaso de medio litro)»).
PARECIDO_MINIMO = 0.75
# Palabras que solas no nombran un producto («de», «con»…): un nombre dentro de otro necesita algo más.
_PALABRAS_VACIAS = frozenset({"de", "del", "la", "el", "los", "las", "con", "y", "en", "a", "al"})
MAX_PRODUCTOS = 60


normalizar = normalizar_nombre  # el mismo con que validar.productos rechaza un producto repetido


def precio(valor: Any) -> Decimal | None:
    """El precio como número, con el parser estricto de validar (M-2): «$1,250» es 1250 y lo
    ambiguo («2 x 25») es None, que en el cotejo y en las respuestas lleva a preguntarle a la persona."""
    return leer_precio(valor)[0]


def pesos(d: Decimal | None) -> str:
    if d is None:
        return "sin precio"
    return f"${int(d)}" if d == d.to_integral_value() else f"${d}"


def _n(d: Decimal | None) -> int | float | None:
    """Un precio que se guarda en el estado (JSON): número simple o None."""
    return None if d is None else numero(d)


def numero(d: Decimal) -> int | float:
    """El precio como lo guarda el plan (validar.productos): entero si no tiene centavos."""
    return int(d) if d == d.to_integral_value() else float(d)


def lectura(texto_json: str) -> tuple[list[dict[str, Any]] | None, str]:
    """La lista que guardó el revisor: [{"nombre", "precio"}], precio null si no se lee."""
    try:
        datos = json.loads(texto_json)
    except (ValueError, TypeError):
        return None, "productos no es JSON válido"
    if not isinstance(datos, list):
        return None, "productos debe ser una lista"
    if len(datos) > MAX_PRODUCTOS:
        return None, f"hay más de {MAX_PRODUCTOS} productos"
    limpios = []
    for i, p in enumerate(datos, 1):
        if not isinstance(p, dict) or not str(p.get("nombre") or "").strip():
            return None, f"el producto {i} no tiene nombre"
        d = precio(p.get("precio"))
        item = {"nombre": str(p["nombre"]).strip()[:80], "precio": numero(d) if d else None}
        if d and isinstance(p.get("precio"), str) and precios_desde(p["precio"]):
            item["desde"] = True  # «desde $450»: el revisor no leyó un precio fijo (r6-trampas, falla 3)
        limpios.append(item)
    return limpios, ""


def _emparejar(a: list[dict], b: list[dict]) -> dict[int, int]:
    """Pares índice de *a* -> índice de *b*: primero nombres iguales, luego el más parecido."""
    na, nb = [normalizar(p["nombre"]) for p in a], [normalizar(p["nombre"]) for p in b]
    pares: dict[int, int] = {}
    libres_b = set(range(len(b)))
    for i in range(len(a)):
        j = next((j for j in sorted(libres_b) if na[i] == nb[j]), None)
        if j is not None:
            pares[i] = j
            libres_b.discard(j)
    candidatos = sorted(
        ((difflib.SequenceMatcher(None, na[i], nb[j]).ratio(), i, j)
         for i in range(len(a)) if i not in pares for j in libres_b),
        reverse=True,
    )
    for r, i, j in candidatos:
        if r < PARECIDO_MINIMO:
            break
        if i not in pares and j in libres_b:
            pares[i] = j
            libres_b.discard(j)
    _pasada_dentro(pares, na, nb, libres_b)
    return pares


def _pasada_dentro(pares: dict[int, int], na: list[str], nb: list[str], libres_b: set[int]) -> None:
    """Un nombre dentro del otro (c0061a6): el menú dice «Tamales: … de dulce» y una lectura pone
    «De dulce» y la otra «Tamal de dulce» (encargo real 20261211-738761e3, 00:42). Solo si es el único
    candidato de los dos lados, para no juntar «De dulce» con «Atole de dulce» habiendo también
    «Tamal de dulce». Cambia *pares* y *libres_b*."""
    def dentro(x: str, y: str) -> bool:
        corto, largo = sorted((x, y), key=len)
        return bool(set(corto.split()) - _PALABRAS_VACIAS) and f" {corto} " in f" {largo} "
    libres_a = [i for i in range(len(na)) if i not in pares]
    for i in libres_a:
        js = [j for j in libres_b if dentro(na[i], nb[j])]
        if len(js) == 1 and [k for k in libres_a if k not in pares and dentro(na[k], nb[js[0]])] == [i]:
            pares[i] = js[0]
            libres_b.discard(js[0])


def _mismos(plan: list[dict], leidos: list[dict], pares: dict[int, int], confirmados: dict[str, Any]) -> dict[int, int]:
    """Núcleo r6, parte 4: plan -> lectura que pueden ser el mismo producto con otro nombre.

    De los que quedaron sin pareja y sin confirmar, uno del plan y uno de la lectura con el mismo
    precio, cuando ninguno de los dos tiene otro candidato a ese precio. Se pregunta una sola vez si son
    el mismo, en vez de «¿Vendes A?» y «¿Vendes B?», que terminaban con el producto dos veces.
    """
    usados = set(pares.values())
    sueltos_a = [i for i, p in enumerate(plan) if i not in pares and normalizar(p["nombre"]) not in confirmados]
    sueltos_b = [j for j, q in enumerate(leidos) if j not in usados and normalizar(q["nombre"]) not in confirmados]
    precio_a = {i: precio(plan[i].get("precio")) for i in sueltos_a}
    precio_b = {j: precio(leidos[j].get("precio")) for j in sueltos_b}
    mismos = {}
    for i in sueltos_a:
        if precio_a[i] is None:
            continue
        js = [j for j in sueltos_b if precio_b[j] == precio_a[i]]
        if len(js) == 1 and [k for k in sueltos_a if precio_a[k] == precio_a[i]] == [i]:
            mismos[i] = js[0]
    return mismos


def _dicho(nombre: str, valor: Decimal, dichos: list[tuple[str, str]] | None) -> bool:
    """Núcleo r12 (r6-trampas, falla 4): si el precio salió de una respuesta de la persona al jefe.

    Cuenta cuando la pregunta o la respuesta nombran el producto y la respuesta trae ese precio
    («El esquite grande a $45 y el elote preparado a $35.»).
    """
    clave = normalizar(nombre)
    # Un «desde 450» en la respuesta no es un precio fijo que ella dio (falla 3).
    return bool(clave) and any(
        f" {clave} " in f" {normalizar(p + ' ' + r)} " and valor in precios_escritos(r) and valor not in precios_desde(r)
        for p, r in dichos or [])


def cotejar(leidos: list[dict], plan: list[dict], confirmados: dict[str, Any] | None = None,
            fuente: str = "tu menú", dichos: list[tuple[str, str]] | None = None) -> dict[str, Any]:
    """Compara la lectura del revisor con los productos del plan.

    *confirmados* son las respuestas de la persona, por nombre normalizado del producto:
    {"precio": n} o {"no_vende": true}. Lo confirmado gana sobre las dos lecturas.

    Devuelve {"filas": pruebas del comprobante, "bien", "confirmados", "total",
    "dudas": [{"clave", "nombre", "tipo": "precio|sobra|falta|mismo", "leido", "plan"}]}; una duda
    "mismo" trae además "otro_clave" y "otro_nombre", el nombre que leyó el revisor.
    """
    confirmados = confirmados or {}
    pares = _emparejar(plan, leidos)
    mismos = _mismos(plan, leidos, pares, confirmados)
    usados = set(pares.values()) | set(mismos.values())
    filas, dudas, bien, conf = [], [], 0, 0
    for i, p in enumerate(plan):
        clave = normalizar(p["nombre"])
        prueba = f"Precio: {p['nombre']}"
        pp = precio(p.get("precio"))
        c = confirmados.get(clave)
        if c is not None:
            conf += 1
            filas.append({"prueba": prueba, "resultado": "ok",
                          "evidencia": f"Tú confirmaste {pesos(pp)}."})
            continue
        if i in mismos:
            q = leidos[mismos[i]]
            dudas.append({"clave": clave, "nombre": p["nombre"], "tipo": "mismo", "leido": _n(pp), "plan": _n(pp),
                          "otro_clave": normalizar(q["nombre"]), "otro_nombre": q["nombre"]})
            filas.append({"prueba": prueba, "resultado": "fallo",
                          "evidencia": f"El revisor leyó {q['nombre']} a {pesos(pp)} en {fuente}, y tu página iba a "
                                       f"decir {p['nombre']} a {pesos(pp)}: falta saber si son el mismo."})
            continue
        if i not in pares:
            dudas.append({"clave": clave, "nombre": p["nombre"], "tipo": "sobra", "leido": None, "plan": _n(pp)})
            filas.append({"prueba": prueba, "resultado": "fallo",
                          "evidencia": f"Tu página iba a llevar {p['nombre']} a {pesos(pp)}, pero el revisor no lo "
                                       f"encontró en {fuente}."})
            continue
        q = leidos[pares[i]]
        lp = precio(q.get("precio"))
        if lp is not None and lp == pp and q.get("desde") and not _dicho(p["nombre"], lp, dichos):
            # Núcleo r12 (r6-trampas, falla 3): «desde $450» no es «$450».
            if dice_desde(p.get("descripcion")):
                bien += 1
                filas.append({"prueba": prueba, "resultado": "ok",
                              "evidencia": f"El revisor leyó «desde {pesos(lp)}» en {fuente}, y tu página lo dice: "
                                           f"«{p['descripcion']}»."})
            else:
                dudas.append({"clave": clave, "nombre": p["nombre"], "tipo": "precio", "leido": _n(lp), "plan": _n(pp),
                              "desde": True})
                filas.append({"prueba": prueba, "resultado": "fallo",
                              "evidencia": f"El revisor leyó «desde {pesos(lp)}» en {fuente}, y tu página iba a decir "
                                           f"{pesos(pp)} como precio fijo."})
            continue
        if lp is not None and lp == pp:
            bien += 1
            de = "Tú nos dijiste" if _dicho(p["nombre"], lp, dichos) else "El revisor leyó"
            en = "" if de == "Tú nos dijiste" else f" en {fuente}"
            filas.append({"prueba": prueba, "resultado": "ok",
                          "evidencia": f"{de} {pesos(lp)}{en}: es el mismo precio de tu página."})
        else:
            dudas.append({"clave": clave, "nombre": p["nombre"], "tipo": "precio", "leido": _n(lp), "plan": _n(pp)})
            leyo = f"leyó {pesos(lp)}" if lp is not None else "no pudo leer el precio"
            filas.append({"prueba": prueba, "resultado": "fallo",
                          "evidencia": f"El revisor {leyo} en {fuente}, y tu página iba a decir {pesos(pp)}."})
    en_pagina = {normalizar(p["nombre"]) for p in plan}
    for j, q in enumerate(leidos):
        clave = normalizar(q["nombre"])
        # Un nombre que ya está en la página (el revisor lo leyó dos veces) no es un producto que falte.
        if j in usados or clave in confirmados or clave in en_pagina:
            continue
        lp = precio(q.get("precio"))
        dudas.append({"clave": clave, "nombre": q["nombre"], "tipo": "falta", "leido": _n(lp), "plan": None})
        filas.append({"prueba": f"Producto: {q['nombre']}", "resultado": "fallo",
                      "evidencia": f"El revisor leyó {q['nombre']}{f' a {pesos(lp)}' if lp is not None else ', sin precio,'} "
                                   f"en {fuente}, pero no está en tu página."})
    return {"filas": filas, "bien": bien, "confirmados": conf, "total": len(plan), "dudas": dudas}


def frase(cot: dict[str, Any], fuente: str = "tu menú") -> str:
    """Lo que la persona lee, por ejemplo «El revisor volvió a leer tu menú: 6 de 6 precios coinciden.»"""
    bien, conf, total, dudas = cot["bien"], cot["confirmados"], cot["total"], len(cot["dudas"])
    texto = f"El revisor volvió a leer {fuente}: {bien} de {total} precios coinciden"
    if conf:
        texto += f" y tú confirmaste {conf}"
    if dudas:
        texto += f". Falta aclarar {dudas}" if dudas > 1 else ". Falta aclarar 1"
    return texto + "."


def _origen(valor: Decimal, quien: str, otro: Decimal | None, escritos: set[Decimal], hay_foto: bool) -> str:
    """De dónde sale un precio, en palabras de la persona (b10 de r5-plan-ux)."""
    if valor in escritos:
        return "lo escribiste tú"
    if hay_foto:
        # Si el otro precio lo escribió ella, este es el de su foto; si no, los dos se leyeron en la foto.
        return "dice tu foto" if otro is not None and otro in escritos else f"así lo leyó el {quien} en tu foto"
    return f"así lo leyó el {quien}"


def pregunta(d: dict[str, Any], fuente: str = "tu menú", escrito: str = "", hay_foto: bool = False) -> dict[str, Any]:
    """Una pregunta simple sobre un producto, con los dos precios como opciones.

    *escrito* es lo que escribió la persona (su texto y sus respuestas) y *hay_foto* si mandó foto:
    con eso cada opción dice de dónde sale («$28, lo escribiste tú», «$30, dice tu foto»).
    """
    n = d["nombre"]
    if d["tipo"] == "mismo":
        # Núcleo r6, parte 4: una sola pregunta para dos nombres del mismo precio.
        texto = f"¿{d['otro_nombre']} y {n}, de {pesos(precio(d['plan']))}, son el mismo?"
        return {"texto": texto, "opciones": ["Sí, es el mismo", "No, son dos distintos"]}
    if d["tipo"] == "precio" and d.get("desde"):
        # Núcleo r12 (r6-trampas, falla 3): la página solo muestra un precio fijo.
        p = pesos(precio(d["plan"]))
        texto = (f"¿Cuánto cuesta {n}? En {fuente} dice «desde {p}», y tu página solo puede mostrar un precio. "
                 "Toca el que va o escribe otro.")
        return {"texto": texto, "opciones": [p, "Otro precio"]}
    if d["tipo"] == "precio":
        escritos = precios_escritos(escrito)
        plan, leido = precio(d["plan"]), precio(d["leido"])
        quienes = sorted({x: q for x, q in ((plan, "jefe"), (leido, "revisor")) if x is not None}.items())
        opciones = [f"{pesos(x)}, {_origen(x, q, leido if q == 'jefe' else plan, escritos, hay_foto)}"
                    for x, q in quienes]
        texto = (f"¿Cuánto cuesta {n}? El revisor volvió a leer {fuente} y encontró otro precio. "
                 "Toca el correcto o escribe otro.")
        return {"texto": texto, "opciones": opciones + ["Otro precio"]}
    if d["tipo"] == "sobra":
        plan = pesos(precio(d["plan"]))
        texto = f"¿Vendes {n} a {plan}? El revisor no lo encontró en {fuente}."
        return {"texto": texto, "opciones": [f"Sí, a {plan}", "Otro precio", "No lo vendo"]}
    leido = pesos(precio(d["leido"])) if d["leido"] is not None else ""
    a = f" a {leido}" if leido else ""
    texto = f"¿Vendes {n}{a}? El revisor lo vio en {fuente}, pero no está en tu página."
    opciones = ([f"Sí, a {leido}"] if leido else []) + ["Otro precio", "No lo vendo"]
    return {"texto": texto, "opciones": opciones}


def pregunta_precio_libre(nombre: str) -> dict[str, Any]:
    # Sin la palabra «número»: la App mostraría el campo de teléfono (cuadrilla.js, esTel).
    return {"texto": f"¿Cuánto cuesta {nombre}? Escribe solo el precio, por ejemplo 25.", "opciones": []}


def pregunta_menu(n: int, fuente: str = "tu menú") -> dict[str, Any]:
    return {"texto": (f"¿Nos escribes tu menú con sus precios? El revisor volvió a leer {fuente} y no le "
                      f"coinciden {n} productos. También puedes pedir otra vez con una foto más clara."),
            "opciones": []}


def respuesta_mismo(texto: str) -> str:
    """A «¿A y B son el mismo?»: «mismo», «distintos» o "" si no se entiende."""
    t = normalizar(texto)
    if t.startswith("no") or "distint" in t or "diferent" in t:
        return "distintos"
    if t.startswith("si") or "mismo" in t:
        return "mismo"
    return ""


def respuesta(texto: str) -> dict[str, Any]:
    """Lo que la persona contestó: {"precio": n}, {"no_vende": True}, {"otro": True} o {}."""
    t = normalizar(texto)
    if t.startswith("no lo vendo") or t in ("no", "no vendo", "ya no lo vendo"):
        return {"no_vende": True}
    if t == "otro precio":
        return {"otro": True}
    d = precio(texto)
    return {"precio": numero(d)} if d is not None else {}
