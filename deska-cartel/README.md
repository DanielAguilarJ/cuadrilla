# Cuadrilla Cartel (panel de Deska con acciones para agentes)

Hace en tu equipo el cartel con QR de la página de un negocio, tamaño carta, listo para imprimir. Lo arman y lo revisan los agentes de Deska con dos acciones:

- **`armar_cartel`** (escribe): dibuja el cartel con el nombre del negocio, un QR grande a la URL https de su página, hasta 3 productos con su precio y su WhatsApp, si se lo dan. Guarda el PNG en el panel y reemplaza el cartel anterior. No publica nada.
- **`ver_cartel`** (lee): devuelve la imagen del último cartel y lo que dice su QR, leído de la imagen con jsQR. También dice si ese QR coincide con la URL, y da en texto cada producto con su precio (`lista`), para el agente que no ve imágenes.

**Trabaja sin internet.** El panel no declara `network`, así que no alcanza ningún sitio. Todo pasa en tu equipo: dibuja en un `<canvas>`, guarda en `deska.files` y `deska.storage`, y lee el QR con jsQR. Desde el panel puedes guardar la imagen o copiarla para pegarla en WhatsApp.

El cartel es un dibujo nuevo hecho en el panel. Sigue el diseño del cartel que entrega Cuadrilla (`herramientas/cartel_qr/`), pero no es el mismo PDF.

## Cómo cargarlo

1. En Deska, abre **Build a panel**: Marketplace › Yours › My panels › Create a panel.
2. Elige **Load a folder** y escoge esta carpeta, `deska-cartel/`.
3. Para probarlo, ve a **Try an action** debajo de la carpeta, elige una acción, llena el formulario y pulsa **Run**. Funciona con el panel abierto o cerrado: si está cerrado, Deska abre su página oculta para contestar.
4. Desde una tarea supervisada, pídele al agente algo como: «Haz con el panel Cuadrilla Cartel el cartel de Tamales Doña Chayo para https://cuadrilla-demo-tamales.pages.dev/ y luego revísalo». Como es una carpeta cargada, el agente usa `panels_connected` y `panel_action`. Si el panel está instalado, también tiene `cuadrilla_cartel__armar_cartel` y `cuadrilla_cartel__ver_cartel`.

`ver_cartel` es una lectura: Deska pone la tarea en Supervised hasta que termine ese turno.

## Dos paneles, dos ids

- El panel `cuadrilla` (`../deska/`) tiene red, para hacer encargos por el relevo, y **nunca** declara `agent`. Si una versión de un id declara `agent`, Deska ya no deja recargar en esa computadora una versión del mismo id con red (deska.dev/docs/panel-manifest).
- Este panel tiene otro id, `cuadrilla-cartel`, y no declara `network`, `embeds`, `signedInEmbeds`, `account` ni `open-url`.
- `deska/test/regla-de-oro.test.mjs` falla si alguno de los dos cambia eso.
- Los dos paneles no se hablan. Quien lleva los datos de uno al otro es el agente: lee la entrega con el conector `mcp/` y se la pasa a `armar_cartel`.

## Pruebas

```sh
node --test deska-cartel/test/*.test.mjs deska/test/regla-de-oro.test.mjs
```

Corren sin navegador, con un SDK de Deska falso. Revisan las reglas de `panel.json` que Deska aplica al cargar la carpeta, las dos acciones con un QR dibujado y leído de verdad, y que las funciones copiadas de `herramientas/lib/comun.mjs` en `comun.mjs` sigan iguales.

## Código de terceros (en `vendor/`)

- `qrcode.mjs`: [qrcode](https://github.com/soldair/node-qrcode) 1.5.4, MIT (`LICENSE-qrcode.txt`). Lleva dentro [dijkstrajs](https://github.com/tcort/dijkstrajs) 1.0.3, MIT (`LICENSE-dijkstrajs.txt`). Está empaquetado con esbuild 0.28.2 desde `qrcode/lib/browser.js`, sin cambios.
- `jsQR.js`: [jsQR](https://github.com/cozmo/jsQR) 1.4.0, Apache-2.0 (`LICENSE-jsQR.txt`). Es su `dist/jsQR.js`, sin cambios.
