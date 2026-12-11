# Puente local de Cuadrilla

Corre en la Mac junto a Cuadrilla. Cada 2.5 s mientras hay trabajo (5 s si el jefe espera una respuesta, 10 s si no pasa nada) le pregunta al relevo si el panel de Deska pidió algo, lo hace con la API local (contrato v1) y sube al relevo el estado de los últimos 15 encargos. Sube solo los campos que muestra el panel: la copia local de cada pieza (`url_local`), la vista del cartel y el negocio no salen de la Mac (del negocio sube solo `tipo`, para que el panel diga citas o pedidos, junto con `sin_cuota` para mostrar la pausa), y en los textos un número de 10 cifras o más (el WhatsApp que cita el revisor) queda en sus últimos 4 dígitos (`…5678`). `node --test puente/test/puente.test.mjs` lo prueba con un relevo falso en 127.0.0.1. Solo hace conexiones de salida: la Mac no abre ningún puerto hacia internet.

## Primera vez

```sh
node puente/puente.mjs --crear-secreto
cd relevo && npx wrangler secret put PUENTE_SECRETO < ~/.cuadrilla/puente-secreto
```

El secreto vive en `~/.cuadrilla/puente-secreto` (permisos 600) y en los secretos del Worker. Nunca va en el repositorio.

## Cada vez

```sh
node puente/puente.mjs
```

Abre `http://127.0.0.1:8791`: ahí está el código de 8 letras para emparejar el panel. Sirve una vez, vence en 15 minutos y se anula tras 5 intentos fallidos. El botón **Pedir un código nuevo** da otro.

La página solo responde en `127.0.0.1` y revisa el encabezado `Host`, para que una página web cualquiera no pueda leer el código. El servidor de Cuadrilla puede leerlo en `GET http://127.0.0.1:8791/codigo.json` para mostrarlo en su propia página. Un código nuevo solo se pide desde esa misma página (`POST /codigo` con `Origin` del puerto del puente y el encabezado `X-Cuadrilla-Local: 1`), y ninguna otra página puede mostrarla dentro de un marco (`frame-ancestors 'none'`, `X-Frame-Options: DENY`).

| Variable | Por omisión |
|---|---|
| `CUADRILLA_API` | `http://127.0.0.1:5492` (el puerto de la App, `app/backend/hooks.py`) |
| `RELEVO_URL` | `https://cuadrilla-relevo.worldbrain.workers.dev` |
| `PUENTE_SECRETO_ARCHIVO` | `~/.cuadrilla/puente-secreto` |
| `PUENTE_DATOS` | `~/.cuadrilla` (guarda qué pedidos ya hizo, para no repetirlos si se reinicia) |
| `PUENTE_PUERTO` | `8791` |

## Servidor falso y prueba de punta a punta

`servidor-falso.mjs` sigue el contrato v1 y avanza solo por los estados (pregunta el WhatsApp si no se lo dieron; un texto con «falla» termina en `fallo`).

```sh
node puente/servidor-falso.mjs &                           # http://127.0.0.1:8790
CUADRILLA_API=http://127.0.0.1:8790 node puente/puente.mjs &
node puente/probar-ciclo.mjs                               # hace con el relevo lo mismo que el panel
```

Sin el relevo publicado ni su secreto, con `relevo-local.mjs` (el mismo `relevo/src/index.js`, en memoria):

```sh
export PUENTE_DATOS="$PWD/.tmp/ciclo"                      # un secreto solo de prueba, aparte del de verdad
node puente/puente.mjs --crear-secreto
node puente/servidor-falso.mjs &                           # http://127.0.0.1:8790
node puente/relevo-local.mjs &                             # http://127.0.0.1:8792
RELEVO_URL=http://127.0.0.1:8792 CUADRILLA_API=http://127.0.0.1:8790 node puente/puente.mjs &
RELEVO_URL=http://127.0.0.1:8792 node puente/probar-ciclo.mjs
```
