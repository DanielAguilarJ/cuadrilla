# Cuadrilla

> README provisional (ronda 2 del Deskathon, 10 de diciembre de 2026). La rama de integración y por defecto es `nucleo`.

Una persona común escribe lo que necesita (o manda una foto, por ejemplo su menú escrito a mano) y una cuadrilla de agentes se lo entrega terminado:

- un **jefe** que entiende el encargo, lee la foto y reparte el trabajo; solo pregunta lo que únicamente la persona puede dar (su WhatsApp, un precio que no se lee),
- **trabajadores** que usan herramientas reales (armar la página, publicarla, hacer el cartel con QR, hacer los posts),
- un **revisor** que comprueba cada pieza con evidencia y devuelve la que no pasa, hasta que todo sale bien.

La persona ve al equipo trabajar en frases simples. Encargo del video: «quiero vender mis tamales en línea» -> página publicada con pedidos por WhatsApp + cartel con QR en PDF + 3 posts, con su comprobante.

## Sobre qué está hecho

Cuadrilla es una **App de Kiro Crew** ([kirodotdev/KiroCrew](https://github.com/kirodotdev/KiroCrew), licencia Apache-2.0). Kiro Crew es una dependencia fijada al commit `c3f67348d86ae3b01079a37ac092bf1a1aeb8618` de su rama `main` y **no** está copiado en este repositorio; tampoco cambiamos su núcleo. Todo el código de este repositorio se escribió durante el Deskathon, desde el jueves 10 de diciembre de 2026.

| Carpeta | Qué es | Rama de origen |
|---|---|---|
| `app/` | La App de Kiro Crew: manifiesto, agentes (jefe, trabajador, revisor), backend con la API de encargos, el estado, el motor y la página de depuración | `nucleo` |
| `herramientas/` | Las herramientas que usan los trabajadores y el revisor (scripts de node) | `herramientas` |
| `docs/` | Contratos congelados (`docs/contrato-api.md`) | `nucleo` |
| panel de Deska | El panel que habla con Cuadrilla | `panel-deska` |

## Cómo funciona por dentro

- Los agentes son **turnos de la App** (`permissions.agentTurns`, `ctx.turns.pool` con `max_concurrent=2`), un encargo a la vez. No tienen shell: cada uno solo ve las herramientas de la App que le tocan (`agentTools`).
- Las herramientas de la App corren `node herramientas/<nombre>/index.mjs` con JSON por stdin; nunca pasa texto del encargo por un shell.
- El estado de cada encargo es un JSON en la carpeta de datos de la App. El motor solo marca «listo» cuando el último comprobante de `comprobar` trae todas las pruebas en `ok`.
- El cartel se hace en paralelo con la publicación de la página. Si la página aún no está publicada, el cartel usa la dirección de la vista previa; el revisor compara el QR con la URL publicada, lo marca en fallo con su evidencia y devuelve el cartel, que se rehace con la URL correcta. Se apaga con `cartel_espera_url: true` en `ajustes.json`.
- Cada llamada a herramienta queda en un rastro (qué, cuándo, cuánto tardó, qué entró y qué produjo).

## Contrato

La API local y las herramientas siguen el contrato v1 en [`docs/contrato-api.md`](docs/contrato-api.md). Está congelado. La API escucha en `http://127.0.0.1:5492`; la página de depuración está en `/`. Extra al contrato: `GET /api/encargos/{id}/rastro` devuelve el rastro de herramientas, los turnos, los comprobantes y el historial de estados.

## Cómo correrlo

Pendiente de completar al cerrar la ronda 2. Prueba sin agentes (turnos simulados, herramientas reales):

```bash
cd herramientas && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install && cd ..
python app/pruebas/prueba_simulada.py   # Python con aiohttp, por ejemplo el venv de Kiro Crew
python -m unittest discover -s app/pruebas -p 'test_*.py'
```
