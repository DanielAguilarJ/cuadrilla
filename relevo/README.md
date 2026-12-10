# cuadrilla-relevo

Un Cloudflare Worker con un Durable Object (SQLite). Es el único sitio que el panel de Deska puede alcanzar. Guarda dos cosas y nada más: la cola de pedidos del panel y el espejo del estado de los encargos que sube el puente. No reenvía peticiones a ningún otro sitio.

Publicado en `https://cuadrilla-relevo.worldbrain.workers.dev`.

## Rutas

Todas responden JSON con `Access-Control-Allow-Origin: *` (el panel llama con `Origin: null`).

| Quién | Ruta | Qué hace |
|---|---|---|
| cualquiera | `GET /` | Salud: `{servicio, encendido}` |
| panel | `POST /v1/emparejar {codigo}` | Cambia el código de un uso por un token |
| panel (token) | `GET /v1/estado` | Puente conectado o no, encargos, detalles y pedidos en cola |
| panel (token) | `GET /v1/encargos/{id}` | El detalle de un encargo del espejo |
| panel (token) | `POST /v1/encargos {texto}` | Encola un encargo nuevo (202 `{pedido}`) |
| panel (token) | `POST /v1/encargos/{id}/respuesta {respuesta}` | Encola la respuesta a la pregunta del jefe |
| panel (token) | `POST /v1/salir` | Anula su token |
| puente (secreto) | `POST /v1/puente/sincronizar` | Sube el espejo y los resultados; recibe la cola |
| puente (secreto) | `POST /v1/puente/codigo` | Da un código nuevo para emparejar |
| puente (secreto) | `POST /v1/puente/olvidar` | Anula todos los tokens de paneles |
| puente (secreto) | `POST /v1/puente/interruptor {encendido}` | Apaga o enciende el relevo para los paneles |

## Límites

- Tope de 12 encargos por hora (`TOPE_ENCARGOS_HORA`), con 429 y `Retry-After`.
- Cuerpos de hasta 16 KB del panel y 512 KB del puente.
- Código de emparejamiento: 8 letras, un uso, 15 minutos, 5 intentos.
- Hasta 10 paneles emparejados; el más viejo sale al entrar el 11.

## Apagarlo

- Para los paneles, desde el puente: `POST /v1/puente/interruptor {"encendido": false}`.
- Todo el Worker: `npx wrangler deploy --var ENCENDIDO:no` (responde 503 a todo). Para volver, `npx wrangler deploy`.

## Publicarlo

```sh
cd relevo
npm install
npx wrangler deploy
npx wrangler secret put PUENTE_SECRETO < ~/.cuadrilla/puente-secreto
```
