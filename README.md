# Cuadrilla

> Pides algo para tu negocio con tus palabras, o mandas una foto de tu menú, y una cuadrilla de agentes te lo entrega terminado.
>
> Es para personas que venden y no programan: no hay tableros que aprender ni pasos técnicos.
>
> Recibes una página publicada con pedidos por WhatsApp, un cartel con QR para imprimir y tres publicaciones, con un comprobante de las pruebas.

Estado: Deskathon, 10 de diciembre de 2026. La rama de integración y por defecto es `nucleo`, y ya trae todo: la App, las herramientas, el panel de Deska, el puente, el relevo y el conector MCP. El ejemplo que usamos es «quiero vender mis tamales en línea».

## Qué entrega

- Una **página publicada** con el nombre, los productos y los precios que el jefe leyó del encargo o de la foto, y botones que abren WhatsApp con el pedido escrito. Si el negocio atiende con cita, el mensaje pide la cita.
- Un **cartel en PDF**, tamaño carta, con un QR que lleva a esa página, y una vista en PNG.
- **Tres posts** para redes, cada uno con imagen de 1080 × 1080 y su texto con la dirección.
- Un **comprobante**: cada prueba dice qué se revisó, si pasó y cuál es la evidencia. Si una pieza falla, el revisor la devuelve, su trabajador la rehace y se vuelve a comprobar. El motor no marca «listo» por lo que diga un agente.

En la corrida real del 10 de diciembre (`20261210-c02466`, de 17:02:41 a 17:09:32, hora de México), el revisor encontró que el QR del cartel llevaba a la vista previa local en vez de a la página publicada. Devolvió el cartel, se rehízo y la segunda revisión terminó con 8 de 8 pruebas en `ok`. Eso pasó en esa corrida, cuando el cartel y la página se hacían a la vez. Desde `4de19ac` la página se publica primero y el cartel se hace con la dirección ya publicada (ver [Cómo funciona por dentro](#cómo-funciona-por-dentro)). Fueron 6 min 51 s, 9 turnos de agente y 13 llamadas a herramientas. La página de demostración quedó en [cuadrilla-demo-tamales.pages.dev](https://cuadrilla-demo-tamales.pages.dev/) con un número de WhatsApp ficticio (`55 0000 0000`). El recorrido público de ese encargo, paso por paso y con cada llamada a herramienta, está en [cuadrilla-recorrido.pages.dev](https://cuadrilla-recorrido.pages.dev/).

## Tipos de negocio

- **Comida u otros productos con precio**: el botón dice «Quiero pedir…». Es el caso de la corrida real de arriba.
- **Servicio con cita** (estética, barbería, uñas, masajes, consultorio, clases): el botón dice «Quiero agendar una cita para…» y la página muestra la duración de cada servicio solo si la persona la dio o se lee en su foto (`02933a2`; `app/backend/validar.py:14`, `herramientas/lib/comun.mjs:167-174`). Cuadrilla no agenda ni confirma horarios: eso pasa en el chat de WhatsApp. Este tipo tiene su prueba con turnos simulados (`prueba_simulada.py --demo estetica`); la corrida real que citamos es de comida.

El jefe elige el tipo; si duda, usa comida. No prometemos otros tipos.

## Cómo funciona por dentro

```text
 Persona: texto o foto + WhatsApp
          │
          ▼
 App de Cuadrilla sobre Kiro Crew (API local en 127.0.0.1:5492)
          │
          ▼
 Jefe: lee la foto, pregunta solo lo que falta y guarda el plan
          │
          ▼
 Trabajador Página: armar_pagina, publicar_pagina   (primero, solo)
          │  la dirección ya publicada
          ├──────────────────────┐
          ▼                      ▼
 Trabajador Cartel          Trabajador Redes
 cartel_qr                  posts
          │                      │
          └───────────┬──────────┘
                      ▼
            Revisor: relee la fuente sin ver el plan,
            coteja cada producto y corre comprobar
                                  │
                     ┌────────────┴────────────┐
                     │ falla: devolver         │ todo ok:
                     │ y rehacer esa pieza     │ entregar
                     └────────────┬────────────┘
                                  ▼
              página + PDF con QR + 3 posts + comprobante

 Panel de Deska ──https──▶ relevo ◀──https── puente ──▶ API local
 Otro agente por MCP (stdio) ─────────────────────────▶ API local
```

La App registra tres agentes (`app/agents/jefe.json`, `app/agents/trabajador.json`, `app/agents/revisor.json`) y diez herramientas (`app/app.json`). Cada rol solo recibe las suyas:

| Quién | Herramientas | Qué hacen |
|---|---|---|
| Jefe | `cuadrilla_guardar_plan`, `cuadrilla_preguntar`, `cuadrilla_rechazar` | Guarda los datos leídos y las piezas; pregunta un dato que solo la persona sabe; rechaza un encargo que no se debe publicar. |
| Trabajador de página | `cuadrilla_armar_pagina`, `cuadrilla_publicar_pagina` | Construye el sitio estático y lo publica en Cloudflare Pages. |
| Trabajador de cartel | `cuadrilla_cartel_qr` | Genera el PDF y su vista PNG con el QR. |
| Trabajador de redes | `cuadrilla_posts` | Genera las imágenes y los textos de los posts. |
| Revisor | `cuadrilla_guardar_lectura`, `cuadrilla_comprobar`, `cuadrilla_devolver` | Relee la foto o el texto sin ver el plan y guarda su lectura; corre las pruebas sobre las piezas y devuelve una cuando su evidencia no pasa. |

Los agentes no tienen shell. El backend ejecuta `node herramientas/<nombre>/index.mjs` con `asyncio.create_subprocess_exec`, pasa la entrada como JSON por stdin y recibe JSON por stdout (`app/backend/herramientas.py`). Las herramientas de navegador se serializan para abrir un Chrome a la vez.

El estado de cada encargo es un JSON en la carpeta de datos de la App. El motor lleva los estados `recibido → planeando → trabajando → revisando → listo` (o `necesita_tu_ayuda` / `fallo`), permite dos intentos por turno y hasta tres rondas de revisión (`app/backend/motor.py:190-258`, `:336-382`). Cada llamada queda en un rastro con rol, herramienta, tiempos, entrada y resultado. El contrato congelado de API y herramientas está en [`docs/contrato-api.md`](docs/contrato-api.md).

Antes de comprobar, el revisor relee la fuente por su cuenta y `app/backend/comparar.py` coteja su lectura con la del jefe, con una prueba por producto en el comprobante. Si no coinciden, le pregunta a la persona (un producto por pregunta, hasta 3; con más, pide el menú escrito) y se rehacen las piezas (`app/backend/motor.py:259-335`). Esto entró en `02933a2`, después de la corrida del video, que no lo tuvo.

El orden de las piezas:

- **La página va primero y sola.** El cartel y los posts quedan en «pendiente», sin ocupar lugar en el pool, y empiezan cuando la página ya está publicada, con su dirección (`4de19ac`; `app/backend/motor.py:221-257`).
- **`publicar_pagina` espera a que la página exista de verdad.** Primero pregunta al DNS público (DoH de Cloudflare) hasta 60 s. Después exige 3 respuestas 200 seguidas en hasta 120 s (`herramientas/publicar_pagina/index.mjs:8-48`, `:77-79`).
- **Las herramientas no leen ni escriben fuera de la carpeta de los encargos.** El motor les pasa esa carpeta en la variable de entorno `CUADRILLA_RAIZ_ARCHIVOS`, que ningún agente puede cambiar. Toda ruta de entrada o de salida tiene que quedar dentro, también después de seguir enlaces simbólicos (`app/backend/herramientas.py:65-69`; `herramientas/lib/comun.mjs:51-71`).
- **Si la foto trae un teléfono, el jefe lo menciona en su pregunta y la persona escribe su WhatsApp.** El número solo vale si la persona lo escribe (`app/backend/motor.py:537-547`, `:718-722`; `app/backend/validar.py:43-60`).

Cada encargo publica en su propio sitio, `cuadrilla-<negocio>-<id>`, que fija el motor; el agente no lo elige. Ningún encargo puede publicar en `cuadrilla-demo-tamales` ni en el sitio de otro encargo (`b637725`; `app/backend/validar.py:215-219`, `app/backend/motor.py:794-804`). Cuando todo pasa, el motor sube el cartel y los posts junto a la página, bajo `/piezas/`, comprueba que los enlaces respondan y entrega las direcciones https con una copia local de respaldo (`app/backend/motor.py:431-492`).

## Cómo correrlo

**Lo comprobado** es la App corriendo en una instancia aislada de Kiro Crew de esta Mac, con los pasos de abajo. **La instalación completa desde cero en otra Mac está por probar**; si un paso depende de tu instalación de Kiro Crew, conserva esos nombres y ajusta solo las rutas.

### Requisitos

- macOS. La lectura del QR intenta usar el PDF mismo con `sips`; si no puede, usa la vista PNG y lo dice en la evidencia. En otro sistema esa parte queda por probar.
- [Kiro Crew](https://github.com/kirodotdev/KiroCrew) en el commit `c3f67348d86ae3b01079a37ac092bf1a1aeb8618` (`make build` desde su código). Cuadrilla no cambia su núcleo.
- Node 22 o más nuevo y Google Chrome instalado. Las herramientas usan el Chrome del sistema y no descargan otro navegador.
- Para las pruebas de Python: Python 3 con `aiohttp` (por ejemplo, el entorno virtual de Kiro Crew).
- Para publicar: una sesión de `wrangler` con permiso de escritura en Cloudflare Pages. Las herramientas solo crean nombres `cuadrilla-*`.

### Pasos

1. Clona este repositorio y entra en la rama `nucleo`.
2. Instala las dependencias de las herramientas:

   ```bash
   cd herramientas
   PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install
   ```

3. Arranca Kiro Crew **desde tu propia Terminal**, no desde un chat de agente: un gateway lanzado dentro de una sesión puede heredar su sandbox y no ver tu inicio de sesión. Para reproducir nuestra configuración de agentes, activa `agent.kas_bundle: true` en los ajustes de Kiro Crew e inicia sesión una vez:

   ```bash
   kirocrew kas login
   ```

4. Instala y habilita la App:

   ```bash
   kirocrew app install /ruta/a/cuadrilla/app
   ```

   Crea `<KIROCREW_HOME>/apps/cuadrilla/data/ajustes.json`:

   ```json
   {"herramientas_dir": "/ruta/a/cuadrilla/herramientas"}
   ```

   Habilita la App y aprueba sus diez herramientas en su página del tablero. Son permisos para publicar y borrar únicamente páginas `cuadrilla-*` en tu cuenta de Cloudflare. Después de un cambio de código:

   ```bash
   kirocrew app update cuadrilla --source /ruta/a/cuadrilla/app
   ```

5. Abre `http://127.0.0.1:5492/`. La pantalla para la persona está en `/` y la página de depuración en `/depuracion`.

Ajustes opcionales de `ajustes.json` (`app/backend/hooks.py:7-10`, `:31-38`): `puerto` (5492), `modelo` (`claude-opus-5.5`), `modelo_texto`, `max_concurrent` (2), `cartel_espera_url` (`false`) y `tiempo_turno` (600 segundos). Si no pones `herramientas_dir`, busca la carpeta `herramientas/` del repositorio. El sitio de cada encargo no es un ajuste: lo fija el motor.

### Pruebas

```bash
# Desde la raíz del repo. Turnos simulados, herramientas reales.
# Publica en el sitio propio del encargo (cuadrilla-<negocio>-<id>) y lo borra al final.
# No toca la página demo del video. Con --demo estetica prueba un servicio con cita.
# --pool N: lugares del pool de turnos, como max_concurrent (0, sin tope, por omisión).
# --turno S: segundos que tarda cada turno simulado dentro del pool.
# --pausa-pregunta S: segundos antes de contestar la pregunta del revisor.
# (app/pruebas/prueba_simulada.py:286-288)
python app/pruebas/prueba_simulada.py

# Pruebas unitarias del motor, del revisor, del sitio por encargo y de las validaciones.
python -m unittest discover -s app/pruebas -p 'test_*.py'

# Herramientas, sin publicar (17 pasan y la publicación real queda saltada; herramientas/README.md).
cd herramientas && npm test

# Las 18, incluida una publicación real que se borra al final.
cd herramientas && npm run test:publicar

# Panel y conector MCP.
node --test deska/test/rechazo.test.mjs
node --test mcp/test/mcp.test.mjs
```

Para un encargo real contra la App que ya está corriendo, que consume turnos de agente y publica:

```bash
python3 app/pruebas/encargo_real.py --foto /ruta/a/menu.png
```

Cada encargo real deja su propio sitio público. Para retirarlo, usa el nombre del sitio, que es la primera parte de la dirección de la página (por ejemplo, `cuadrilla-tamales-dona-chayo-abc123` para un encargo `20261210-abc123` de Tamales Doña Chayo):

```bash
echo '{"nombre_sitio":"cuadrilla-tamales-dona-chayo-abc123"}' | node herramientas/borrar_pagina/index.mjs
```

No uses esto con `cuadrilla-demo-tamales` si quieres conservar la página de la corrida del video.

`borrar_pagina` normaliza el nombre y le antepone `cuadrilla-`, así que no puede borrar un proyecto ajeno a ese prefijo (`herramientas/lib/comun.mjs:246-256`).

## Panel de Deska

El panel está en `nucleo`, carpeta [`deska/`](deska/), junto con el puente ([`puente/`](puente/)) y el relevo ([`relevo/`](relevo/)). Desde Deska se escribe un encargo, se contesta la pregunta del jefe, se ve al equipo avanzar y se abre la entrega.

**Lo comprobado:** el jueves 10 de diciembre, de 5:24 a 5:30 p.m., hora de México, se hizo un encargo real desde el panel dentro de Deska 2.10.0, por el relevo publicado y el puente, contra la App real. Es el encargo `20261210-c1234e`: la App lo registró a las 17:24:07, el jefe preguntó el WhatsApp en el panel, se le contestó con el número ficticio y quedó listo a las 17:30:31 con 8 de 8 pruebas en `ok`.

![El jefe pregunta el WhatsApp dentro del panel de Deska (encargo 20261210-c1234e, 17:25)](docs/img/deska-pregunta-del-jefe.png)

![El panel de Deska con las cinco tareas listas y el comprobante de 8 de 8 pruebas (17:31)](docs/img/deska-listo-8-de-8.png)

Dos cosas de esa corrida, para no exagerarla:

- Fue antes de `b637725`, así que publicó en `cuadrilla-demo-tamales` y reemplazó unos minutos la página del video. A las 17:41 se volvió a publicar sin cambios la página guardada del encargo `c02466`. Desde `b637725` cada encargo publica en su propio sitio.
- Al pulsar «Abrir mi página», Deska pidió confirmar y la dirección llegó a su función para abrir el navegador. En la prueba esa función se interceptó para no abrir una pestaña, así que no vimos el navegador abrirse.

Un panel no puede llamar a `localhost`; por eso hay un relevo HTTPS y un puente que solo hace conexiones de salida:

```text
panel (Deska) ──https──▶ relevo (Worker) ◀──https── puente (tu Mac) ──▶ 127.0.0.1:5492
```

El panel declara un solo sitio en `network` y los permisos `open-url` y `notify`; no guarda secretos. El relevo publicado es [cuadrilla-relevo.worldbrain.workers.dev](https://cuadrilla-relevo.worldbrain.workers.dev). El código de emparejamiento es de un uso, dura 15 minutos y se anula tras cinco intentos.

### Instalar el panel

Necesitas:

- Deska 1.26.0 o más nueva, de escritorio. Se probó en Deska 2.10.0.
- Node 20 o más nuevo.
- Cuadrilla corriendo en tu Mac, con los pasos de [Cómo correrlo](#cómo-correrlo).
- Una sesión de `wrangler` en tu cuenta de Cloudflare, para publicar tu propio relevo. El relevo publicado es del equipo: el puente necesita su secreto y ese secreto no se comparte.

Lo que se probó fue el relevo del equipo en la Mac del equipo. **Publicar un relevo propio y apuntar el panel a él está por probar.**

**Una sola vez**, desde la raíz del repositorio:

1. Crea el secreto del puente. Queda en `~/.cuadrilla/puente-secreto`, fuera del repositorio:

   ```bash
   node puente/puente.mjs --crear-secreto
   ```

2. Publica tu relevo y súbele ese secreto:

   ```bash
   cd relevo
   npm install
   npx wrangler deploy
   npx wrangler secret put PUENTE_SECRETO < ~/.cuadrilla/puente-secreto
   cd ..
   ```

   `wrangler deploy` imprime la dirección de tu Worker, algo como `https://cuadrilla-relevo.<tu-cuenta>.workers.dev`.

3. Pon esa dirección en el panel, en dos lugares: el dominio de `network` en `deska/panel.json` (sin `https://`) y la constante `RELEVO` en `deska/app.js:12`.
4. En Deska abre **Marketplace › Yours › My panels › Create a panel**, elige **Load a folder** y escoge la carpeta `deska/` (la que contiene `panel.json`). Debe aparecer como «Cuadrilla · Ready» en **Loaded folders**. No hay que enviar el panel a revisión para usarlo.

**Cada vez que lo uses:**

5. Con Cuadrilla corriendo, arranca el puente desde la raíz del repositorio y déjalo abierto:

   ```bash
   RELEVO_URL=https://cuadrilla-relevo.<tu-cuenta>.workers.dev node puente/puente.mjs
   ```

6. La primera vez, abre `http://127.0.0.1:8791` en tu navegador para ver el código de ocho letras. En Deska pulsa **Add to canvas**, escribe el código en el panel y pulsa **Conectar**. Arriba debe decir «Tu Mac, conectada». El panel guarda ese emparejamiento; «Desconectar este panel» lo borra.
7. Escribe tu encargo y pulsa **Hacer mi encargo**. Si el jefe pregunta algo, contéstalo en el panel. Cuando esté listo, **Abrir mi página** te pide confirmar en Deska.

Sin Deska, la vista previa de [deska-panels-examples](https://github.com/0xPasho/deska-panels-examples) sirve para probarlo:

```bash
git clone --depth 1 https://github.com/0xPasho/deska-panels-examples.git
node deska-panels-examples/tools/preview/server.mjs /ruta/a/cuadrilla/deska
# http://127.0.0.1:5170/?panel=cuadrilla
```

Detalle en [`deska/README.md`](deska/README.md), [`puente/README.md`](puente/README.md) y [`relevo/README.md`](relevo/README.md). El panel no manda foto; la entrada fotográfica se usa en la App.

## Conector MCP para otros agentes

`mcp/cuadrilla-mcp.mjs` es un servidor MCP local por stdio, sin dependencias (Node 20 o más nuevo). Expone tres acciones: `encargar`, `ver_estado` y `ver_entrega`. La dirección se configura con `CUADRILLA_API` (por omisión `http://127.0.0.1:5492`).

**Claude Code**

```bash
claude mcp add cuadrilla --scope user -e CUADRILLA_API=http://127.0.0.1:5492 -- node /ruta/a/cuadrilla/mcp/cuadrilla-mcp.mjs
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.cuadrilla]
command = "node"
args = ["/ruta/a/cuadrilla/mcp/cuadrilla-mcp.mjs"]
env = { CUADRILLA_API = "http://127.0.0.1:5492" }
```

**OpenCode** (`opencode.json` del proyecto)

```json
{
  "mcp": {
    "cuadrilla": {
      "type": "local",
      "command": ["node", "/ruta/a/cuadrilla/mcp/cuadrilla-mcp.mjs"],
      "environment": { "CUADRILLA_API": "http://127.0.0.1:5492" },
      "enabled": true
    }
  }
}
```

En Deska, una tarea usa los servidores MCP que carga su agente en esa cuenta y ese proyecto. Que aparezca en una tarea depende de esa configuración, no del panel. Pruebas locales: `node --test mcp/test/mcp.test.mjs`. Más formas de configuración en [`mcp/README.md`](mcp/README.md).

**Lo comprobado dentro de Deska contra la App real:** el jueves 10 de diciembre, a las 7:28 p.m., hora de México, se le pidió a un agente de OpenCode, con el modelo DeepSeek V4.1 Flash Free y dentro de una tarea de Deska, que usara solo `ver_estado`. Deska pidió permiso para la llamada a `cuadrilla_ver_estado` y se aprobó esa vez, a las 7:29 p.m. La acción recibió `{}` y devolvió los 6 encargos de la App real:

- 2 en `listo`: `20261210-c02466` y `20261210-c1234e`.
- 4 en `fallo`: intentos de esa misma tarde, creados entre las 3:41 y las 4:57 p.m.

A las 7:30 p.m. el agente contestó: «Hay 6 encargos: 2 están listos y 4 fallaron.» No llamó a ninguna otra herramienta. La App era la de `127.0.0.1:5492`, con el commit `b637725` en `/salud` antes y después.

![Deska pide permiso antes de que el agente de OpenCode llame a cuadrilla_ver_estado (19:28)](docs/img/deska-mcp-pide-permiso.png)

![La llamada aprobada y la respuesta del agente con los encargos de la App real (19:30)](docs/img/deska-mcp-respuesta-app-real.png)

Una prueba anterior, a las 5:47 p.m., con OpenCode 1.19.6, fue contra el servidor falso del puente (`puente/servidor-falso.mjs`). Dentro de Deska no se usaron `encargar` ni `ver_entrega`, y Claude Code y Codex no se probaron.

### Qué hay de los puntos extra

No damos por ganados los puntos de acciones para otros agentes. Lo que hay hoy:

- **Panel:** el ciclo completo dentro de Deska se probó contra un servidor falso, por el relevo real y contra la App real (`20261210-c1234e`, arriba). El panel no declara `agent`; este id declara `network`, y un id que tuvo `agent` ya no puede declarar `network`.
- **Acciones para otros agentes:** el MCP pasó sus pruebas y una prueba con el cliente oficial de MCP. Dentro de una tarea de Deska, un agente de OpenCode usó `ver_estado` contra la App real, con permiso aprobado en Deska (arriba). Que esa vía cuente para los puntos extra **espera respuesta de los organizadores**. No la simulamos.

## Problemas conocidos de los agentes que atacamos

No son garantías absolutas; cada defensa tiene su límite en la sección siguiente.

| Problema | Qué hace Cuadrilla | Dónde está |
|---|---|---|
| Un texto o una imagen intenta dar órdenes al agente | El jefe recibe el encargo como datos, con la instrucción de no obedecerlos. La foto va pegada a su mensaje y el jefe no tiene herramientas para abrir archivos. | `app/agents/jefe.json`; `app/backend/motor.py:209`, `:529-571` |
| El agente inventa el WhatsApp o un precio | El WhatsApp debe aparecer en el texto, el campo o una respuesta de la persona; si no, la validación lo rechaza. Un teléfono que solo está en la foto no vale: el jefe lo menciona y la persona lo escribe. Un producto sin precio válido también se rechaza y el jefe debe preguntar. El revisor relee la fuente y coteja cada producto y precio. | `app/backend/validar.py:27-60`, `:61-115`; `app/backend/comparar.py`; `app/backend/motor.py:259-335`, `:537-547`, `:718-722` |
| El agente ejecuta comandos o usa herramientas de más | Cada rol solo recibe sus herramientas de App; no hay shell. La ruta de herramientas solo acepta las de `app/app.json` y valida sus argumentos. Los procesos `node` reciben JSON por stdin, sin interpolar texto del encargo en una línea de comandos, y no salen de la carpeta de los encargos (`CUADRILLA_RAIZ_ARCHIVOS`). | `app/app.json`; `app/backend/hooks.py:126`; `app/backend/herramientas.py:18-21`, `:47-84`; `herramientas/lib/comun.mjs:51-71`; `app/backend/motor.py:29-44` |
| Un agente dice «listo» sin terminar | El motor solo entrega si el último comprobante tiene filas, `todo_ok` verdadero y todas en `ok`. Los turnos sin herramienta tienen un segundo intento; si no hay revisión o corrección, el encargo falla. | `app/backend/motor.py:190-258`, `:336-382`, `:892-923` |
| El cartel apunta a una dirección provisional | Desde `4de19ac` el cartel se hace con la dirección ya publicada. Si aun así el QR no coincide con la URL publicada, el revisor lo decodifica, devuelve el cartel, se rehace y se repiten todas las pruebas. Eso pasó en la corrida `c02466`, antes de ese cambio. | `herramientas/comprobar/index.mjs:233-256`; `app/backend/motor.py:221-257`, `:925-942` |
| Un rechazo se confunde con una falla del sistema | Solo `cuadrilla_rechazar` pone `rechazado: true`; el resto de fallos se muestran como falla nuestra. | `app/backend/motor.py:766-779`; `app/backend/estado.py:179`; `app/backend/web/cuadrilla.js:415` |
| Una herramienta borra o publica donde no debe | Publicar y borrar normalizan el nombre y exigen el prefijo `cuadrilla-`. El motor fija un sitio por encargo y no deja publicar en el de la demo ni en el de otro encargo. | `herramientas/lib/comun.mjs:246-256`; `herramientas/borrar_pagina/index.mjs:7-16`; `app/backend/motor.py:794-804` |

## Límites honestos

- **No hace «cualquier cosa»**. Hace dos tipos de negocio, productos con precio y servicios con cita, con 1 a 40 productos o servicios por encargo, y entrega página, cartel y posts. No agenda ni cobra. Otros giros no los presentamos como terminados.
- **El revisor relee, pero no es infalible**. Desde `02933a2` relee la foto o el texto sin ver el plan y coteja cada producto y precio con lo que leyó el jefe. Los dos son lecturas de un modelo sobre la misma foto: si ambos leen mal el mismo precio, pasa. La corrida del video fue antes de este cambio.
- **La defensa contra instrucciones escondidas es principalmente de prompt**. No hay un clasificador determinista de inyección ni de contenido. El jefe puede rechazar encargos ilegales, de odio, sexuales o de suplantación, pero ese filtro no es una garantía. Usa datos de demostración y no subas información sensible.
- **El QR se lee del PDF con `sips` en macOS**. Si eso falla y existe la vista PNG, se lee esa y la evidencia dice cuál se usó; no es lo mismo que leer el PDF.
- **El revisor comprueba el enlace `wa.me`, el número y el texto**, no que WhatsApp abra o entregue un mensaje en un teléfono. Tampoco envía mensajes, cobra ni publica en redes.
- **Publicar necesita la sesión de Cloudflare de quien instala**. Cada encargo deja un sitio público propio; retíralo con `borrar_pagina` cuando ya no lo necesites. La página demo usa un WhatsApp ficticio.
- **Un encargo a la vez**. El pool tiene dos turnos concurrentes por omisión. En la corrida `c02466`, cartel y redes ocuparon esos dos lugares mientras esperaban la URL, y la página tardó unos cinco minutos en empezar. Desde `4de19ac` la página va primero y el cartel y los posts esperan sin ocupar lugar. La corrida del video es de antes de ese cambio.
- **No hay memoria entre encargos ni «aprendizaje»**. El estado, las devoluciones y los comprobantes se guardan por encargo. Nada cambia automáticamente el siguiente trabajo.
- **El panel y el MCP no sustituyen a la App para la foto**. El panel no adjunta foto. El MCP toma texto y, si ya se conoce, WhatsApp. Dentro de una tarea de Deska solo se probó `ver_estado`.
- **La instalación en otra Mac y la prueba con una persona no programadora están por probar**. No las damos por hechas.

## Licencias y créditos

- **Kiro Crew**, [github.com/kirodotdev/KiroCrew](https://github.com/kirodotdev/KiroCrew), licencia **Apache-2.0**, es una dependencia fijada al commit `c3f67348d86ae3b01079a37ac092bf1a1aeb8618`. No está copiado en este repositorio y no modificamos su núcleo. Su licencia y sus avisos se conservan en ese proyecto.
- El código de Cuadrilla se escribió durante el Deskathon. El paquete `herramientas/package.json` declara licencia MIT. No hay código fuente de terceros copiado dentro del repo: las dependencias se instalan con npm y conservan sus licencias (`jsqr` Apache-2.0, `playwright-core` Apache-2.0, `pngjs` MIT, `qrcode` MIT, `wrangler` MIT o Apache-2.0). La vista previa de Deska se clona aparte desde `0xPasho/deska-panels-examples` (MIT); no forma parte de este repo.
- Las páginas que genera `armar_pagina` usan fuentes del sistema, no cargan scripts, estilos ni imágenes de terceros y no incluyen formularios.
- Las capturas de `docs/img/` son de la ventana de Deska, reducidas a 1200 px de ancho: `deska-pregunta-del-jefe.png` y `deska-listo-8-de-8.png` del encargo `20261210-c1234e`, y `deska-mcp-*.png` de la tarea de OpenCode de las 7:28 p.m.

## Enlaces

| Qué | Dirección |
|---|---|
| Código | [github.com/DanielAguilarJ/cuadrilla](https://github.com/DanielAguilarJ/cuadrilla) |
| Página de demostración | [cuadrilla-demo-tamales.pages.dev](https://cuadrilla-demo-tamales.pages.dev/) |
| Recorrido público del encargo `20261210-c02466` | [cuadrilla-recorrido.pages.dev](https://cuadrilla-recorrido.pages.dev/) |
| Panel y conector | rama `nucleo`, carpetas [`deska/`](deska/) y [`mcp/`](mcp/) |
| Relevo del panel | [cuadrilla-relevo.worldbrain.workers.dev](https://cuadrilla-relevo.worldbrain.workers.dev) |
| Video de 2 minutos | **pendiente** |
| Corrida real sin cortes, con reloj | **pendiente** |

Cuando existan, el video y la corrida sin cortes se enlazarán aquí y en la descripción de la entrega. No se publicará acceso directo a la Mac ni un formulario público que consuma cuota.
