"""Manda un encargo real a la API local de Cuadrilla y lo sigue hasta «listo» o «fallo».

Solo usa la API v1 (http://127.0.0.1:5492). Responde la pregunta del jefe con el
número que se le pase (por defecto el de relleno 55 0000 0000). Escribe cada cambio
con la hora de México y al final guarda el encargo completo y su rastro en --salida.

Uso: python3 app/pruebas/encargo_real.py --foto menu.png [--texto ...] [--whatsapp 5500000000]
Solo biblioteca estándar.
"""

import argparse
import base64
import json
import time
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

MX = ZoneInfo("America/Mexico_City")
TEXTO = ("Quiero vender mis tamales en línea. Vendo en Santa María la Ribera, de lunes a sábado "
         "de 7 a 11 de la mañana. Aquí va la foto de mi menú.")


def hora() -> str:
    return datetime.now(MX).strftime("%H:%M:%S")


def pedir(base: str, ruta: str, cuerpo=None):
    datos = json.dumps(cuerpo).encode() if cuerpo is not None else None
    req = urllib.request.Request(base + ruta, data=datos, method="POST" if datos else "GET",
                                 headers={"Content-Type": "application/json"} if datos else {})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status, json.loads(r.read() or b"null")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:5492")
    ap.add_argument("--texto", default=TEXTO)
    ap.add_argument("--foto", default="")
    ap.add_argument("--whatsapp", default="5500000000")
    ap.add_argument("--limite", type=int, default=1800, help="segundos máximos")
    ap.add_argument("--salida", default="")
    a = ap.parse_args()
    cuerpo = {"texto": a.texto}
    if a.foto:
        with open(a.foto, "rb") as f:
            cuerpo["foto"] = "data:image/png;base64," + base64.b64encode(f.read()).decode()
    t0 = time.monotonic()
    st, r = pedir(a.base, "/api/encargos", cuerpo)
    print(f"{hora()} POST /api/encargos -> {st} {r}", flush=True)
    eid = r["id"]
    ultimo = None
    respondidas = 0
    while time.monotonic() - t0 < a.limite:
        _, e = pedir(a.base, f"/api/encargos/{eid}")
        foto = (e["estado"], tuple((t["id"], t["estado"], t["detalle"]) for t in e["tareas"]))
        if foto != ultimo:
            print(f"{hora()} [{time.monotonic() - t0:6.0f}s] {e['estado']}", flush=True)
            for t in e["tareas"]:
                print(f"           {t['rol']:8} {t['estado']:10} {t['detalle']}", flush=True)
            ultimo = foto
        if e["estado"] == "necesita_tu_ayuda" and e["pregunta"] and respondidas < 3:
            print(f"{hora()} PREGUNTA: {e['pregunta']}", flush=True)
            st, r = pedir(a.base, f"/api/encargos/{eid}/respuesta", {"respuesta": a.whatsapp})
            print(f"{hora()} POST respuesta {a.whatsapp!r} -> {st} {r}", flush=True)
            respondidas += 1
        if e["estado"] in ("listo", "fallo"):
            break
        time.sleep(2)
    _, ra = pedir(a.base, f"/api/encargos/{eid}/rastro")
    print(f"{hora()} FIN {e['estado']} en {time.monotonic() - t0:.0f} s", flush=True)
    print("ENTREGA:", json.dumps(e.get("entrega"), ensure_ascii=False, indent=1), flush=True)
    if a.salida:
        with open(a.salida, "w", encoding="utf-8") as f:
            json.dump({"encargo": e, "rastro": ra}, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
