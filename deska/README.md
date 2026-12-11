# Panel de Cuadrilla para Deska

Un panel de comunidad para [Deska](https://deska.dev). Desde el escritorio de Deska la persona pide un trabajo en palabras simples, ve a su cuadrilla (jefe, trabajadores, revisor) avanzar en vivo, contesta la pregunta del jefe y abre la entrega con su comprobante.

## Cómo llega a Cuadrilla

Un panel de Deska solo puede hablar por https con los sitios que declara, y nunca con `localhost`. Por eso el camino es:

```
panel (Deska)  ──https──▶  relevo (Cloudflare Worker)  ◀──https──  puente (tu Mac)  ──▶  API local de Cuadrilla
```

- `panel.json` declara un solo sitio en `network`: `cuadrilla-relevo.worldbrain.workers.dev`.
- Permisos: `open-url` (abrir la página entregada en el navegador) y `notify` (avisar cuando el jefe pregunta o cuando el encargo está listo). El panel funciona sin ellos.
- Este id (`cuadrilla`) **nunca** declara `agent`: un id que tuvo `agent` ya no puede declarar `network`. Las acciones para agentes van por el MCP local de [`../mcp`](../mcp).
- No hay secretos dentro del paquete. Al emparejar, el relevo le da al panel un token que se guarda en `deska.storage`; se borra con «Desconectar este panel» o desde el puente.

## Instalarlo mientras no esté publicado

Necesitas Deska 1.26.0 o más nueva (escritorio).

1. En tu Mac, arranca Cuadrilla y el puente (ver [`../puente`](../puente)).
2. En Deska abre **Marketplace › Yours › My panels › Create a panel** y elige **Load a folder**.
3. Escoge esta carpeta, `deska/` (la que tiene `panel.json`). Queda en **Loaded folders** como «Cuadrilla · Ready».
4. Pulsa **Add to canvas**: el panel aparece en tu escritorio. Escribe el código de 8 letras de la ventana «Conectar Cuadrilla con Deska», que el puente abre solo en macOS mientras ningún panel se haya conectado desde esa Mac (si se cerró: `http://127.0.0.1:8791`), y pulsa **Conectar**.
5. Para abrir tu página, Deska pregunta una vez «Open …?» antes de mandarla a tu navegador.

## Probarlo sin Deska

Con la herramienta de vista previa de [deska-panels-examples](https://github.com/0xPasho/deska-panels-examples) (MIT):

```sh
git clone --depth 1 https://github.com/0xPasho/deska-panels-examples.git
node deska-panels-examples/tools/preview/server.mjs ruta/a/cuadrilla/deska
# abre http://127.0.0.1:5170/?panel=cuadrilla
```

## Archivos

- `panel.json`: el manifiesto.
- `index.html`, `app.js`, `app.css`: la página. Sigue los tokens de tema de Deska (`--deska-*`).
- `icon.svg`: el icono.
- `screenshots/`: capturas para enviarlo a revisión (falta tomarlas dentro de Deska).
