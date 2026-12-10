# Herramientas de Cuadrilla

Las herramientas que llaman los agentes de Cuadrilla para encargos como «quiero vender mis tamales en línea» o «quiero que me agenden citas en mi estética»: armar la página, publicarla, hacer el cartel con QR, los posts y el comprobante del revisor. Sirven para dos tipos de negocio: comida (pedidos) y servicio con cita. Todo el código se escribió el 10 de diciembre de 2026, durante el Deskathon.

## Contrato (v1)

Cada herramienta es `node herramientas/<nombre>/index.mjs`. Lee un JSON por stdin y escribe un JSON por stdout. Si sale bien, termina con exit 0. Si falla, termina con exit 1 y escribe `{"error": "<qué pasó, en una frase>"}`.

| Herramienta | Entrada | Salida |
|---|---|---|
| `armar_pagina` | `{"negocio", "carpeta_salida"}` | `{"carpeta", "archivos"}` |
| `publicar_pagina` | `{"carpeta", "nombre_sitio"}` | `{"url", "nombre_sitio", "url_despliegue"}` |
| `cartel_qr` | `{"negocio", "url", "ruta_pdf"}` | `{"pdf", "png_vista"}` |
| `posts` | `{"negocio", "url", "carpeta_salida", "cantidad"}` | `{"posts": [{"png", "texto"}]}` |
| `comprobar` | `{"negocio", "url", "pdf", "posts", "piezas"?}` | `{"comprobante": [{"prueba", "resultado", "evidencia"}], "todo_ok"}` |
| `borrar_pagina` | `{"nombre_sitio"}` | `{"borrado", "nombre_sitio", "nota"?}` |

Campos agregados al contrato (opcionales, nada se quitó ni se renombró): `publicar_pagina` devuelve también `nombre_sitio` (el nombre final, con prefijo) y `url_despliegue`; `borrar_pagina` devuelve `nombre_sitio` y una `nota` cuando no había nada que borrar; `negocio.etiquetas` (lista de palabras) agrega hashtags a los posts; `negocio.tipo` y `productos[].duracion` (abajo); `comprobar` recibe `piezas`.

Las herramientas que abren direcciones por su cuenta (`comprobar` con la página y su `og:image`, `armar_pagina` con una `foto` remota) solo aceptan `https://` a internet pública, también en cada redirección: rechazan loopback, redes privadas, link-local (donde están los metadatos de la nube) e IPv6 local. Las pruebas sirven las páginas desde `127.0.0.1` y por eso ponen `CUADRILLA_PERMITIR_RED_LOCAL=1`; esa bandera va en el entorno, no en el JSON, para que ningún agente pueda encenderla.

### El negocio

```json
{
  "nombre": "Tamales Doña Chayo",
  "eslogan": "Recién salidos de la vaporera",
  "descripcion": "Tamales hechos a mano cada mañana.",
  "productos": [
    { "nombre": "Tamal verde de pollo", "precio": 25, "descripcion": "Salsa verde con pollo.", "foto": "/ruta/a/foto.jpg" }
  ],
  "whatsapp": "52 55 0000 0000",
  "direccion": "Calle de los Tamales 123, Col. Centro, Ciudad de México",
  "horario": "Lunes a sábado, de 7:00 a 11:00 a. m.",
  "etiquetas": ["Tamales", "CDMX"]
}
```

- `nombre`, `productos` (de 1 a 40, cada uno con `nombre` y `precio`) y `whatsapp` son obligatorios. Un precio vacío es un error, no `$0`.
- `tipo` es opcional: `"comida"` (si no viene) o `"servicio"` (negocios con cita: estética, barbería, uñas, consultorio). Otro valor es un error. Comida sale exactamente igual que antes de existir el campo. Servicio cambia solo palabras: el botón dice «Agenda por WhatsApp», el mensaje prellenado pide una cita («Hola, Estética Lupita. Quiero agendar una cita para: Corte de dama ($180). ¿Qué días y horarios tienen libres?»), la sección se llama «Servicios», el cartel dice «Escanea y agenda tu cita» y los posts hablan de citas. Todas las palabras de cada tipo están juntas en `PALABRAS`, en `lib/comun.mjs`.
- `productos[].duracion` es opcional: un texto corto como `"45 min"` (hasta 30 letras; un número se toma como minutos). Solo se muestra en servicio: en cada tarjeta con un reloj, en «Servicios y precios», en el post de la lista («Corte de dama · 45 min») y en el post de cada servicio.
- `whatsapp` acepta espacios, guiones y `+`. Un número de 10 dígitos se toma como de México y se le pone `52`.
- `precio` es un número (también acepta `"$25"`).
- `foto` es opcional: una ruta local o una URL `https` a un JPG, PNG o WebP de hasta 6 MB. `armar_pagina` la copia dentro del sitio, así que la página no carga nada de otros servidores. `posts` solo usa fotos locales.

Los ejemplos completos están en `pruebas/demo-tamales.json` (comida, sin `tipo`) y `pruebas/demo-estetica.json` (servicio, con duraciones). Los dos números son ficticios. `pruebas/referencia/tamales/` guarda la página y los textos de los posts de Tamales hechos con el código de antes del campo `tipo`; una prueba exige que salgan idénticos.

## Cada herramienta

### armar_pagina

Sitio estático de una página, pensado primero para celular: portada con nombre, eslogan y botón de WhatsApp; menú con precio y un botón «Pedir por WhatsApp» por producto (en servicio: «Servicios» con duración y precio y un botón «Agenda por WhatsApp» por servicio); horario y dirección con enlace al mapa; barra fija abajo en el celular; `og:image` de 1200x630 para compartir. Los botones son `<a href="https://wa.me/<número>?text=<pedido>">`, nunca un `<form>`. Usa solo fuentes del sistema y no carga nada de terceros. Abre Chrome para dibujar `og.png`.

```sh
echo '{"negocio": '"$(cat pruebas/demo-tamales.json)"', "carpeta_salida": "salida/sitio"}' | node armar_pagina/index.mjs
```

```json
{ "carpeta": "salida/sitio", "archivos": ["index.html", "og.png"] }
```

### publicar_pagina

Publica la carpeta en Cloudflare Pages con `wrangler` (instalado aquí dentro), usando la sesión de wrangler de esta Mac. El nombre siempre lleva el prefijo `cuadrilla-` (si no lo trae, se lo pone) y se limpia a minúsculas, dígitos y guiones. Si el proyecto no existe, lo crea. Antes de subir, cambia `og:image` a una dirección completa y agrega `og:url`. Espera hasta 120 s a que la URL responda 200.

```sh
echo '{"carpeta": "salida/sitio", "nombre_sitio": "demo-tamales"}' | node publicar_pagina/index.mjs
```

```json
{
  "url": "https://cuadrilla-demo-tamales.pages.dev/",
  "nombre_sitio": "cuadrilla-demo-tamales",
  "url_despliegue": "https://758371fc.cuadrilla-demo-tamales.pages.dev"
}
```

Si wrangler no tiene sesión, falla con: «wrangler no tiene sesión de Cloudflare en esta Mac. Falta que la persona dueña de la cuenta corra "npx wrangler login" dentro de herramientas/ (permiso necesario: Cloudflare Pages, escritura).»

### cartel_qr

PDF tamaño carta para imprimir, con el nombre, el eslogan, un QR de 4.6 pulgadas a la URL, el WhatsApp y el horario. Al lado del PDF deja una vista PNG con el mismo nombre (1632x2112).

```sh
echo '{"negocio": '"$(cat pruebas/demo-tamales.json)"', "url": "https://cuadrilla-demo-tamales.pages.dev/", "ruta_pdf": "salida/cartel/cartel.pdf"}' | node cartel_qr/index.mjs
```

```json
{ "pdf": "salida/cartel/cartel.pdf", "png_vista": "salida/cartel/cartel.png" }
```

### posts

PNG de 1080x1080 con su texto listo para copiar (también queda en `post-N.txt`). `cantidad` va de 1 a 10 y vale 3 si no llega. Los tres primeros son: presentación del negocio, el menú con precios y «Así de fácil pides» con el QR. Del cuarto en adelante, un producto por post (con su foto si es local).

```sh
echo '{"negocio": '"$(cat pruebas/demo-tamales.json)"', "url": "https://cuadrilla-demo-tamales.pages.dev/", "carpeta_salida": "salida/posts", "cantidad": 3}' | node posts/index.mjs
```

```json
{
  "posts": [
    { "png": "salida/posts/post-1.png", "texto": "Tamales Doña Chayo: Recién salidos de la vaporera.\n…\n#TamalesDonaChayo #Tamales #CDMX #HechoEnMexico" },
    { "png": "salida/posts/post-2.png", "texto": "Nuestro menú 📋\n• Tamal verde de pollo: $25\n…" },
    { "png": "salida/posts/post-3.png", "texto": "¿Cómo pedir? Muy fácil:\n1. Entra a https://cuadrilla-demo-tamales.pages.dev/ o escanea el código.\n…" }
  ]
}
```

### comprobar

El revisor. Cada prueba lleva `resultado` (`ok` o `fallo`) y su evidencia en una frase simple. `todo_ok` es `true` solo si todas salen `ok`. Un fallo de las pruebas no es un error de la herramienta: termina con exit 0 y `todo_ok: false`.

`piezas` es opcional: la lista del plan, con algunas de `pagina`, `cartel` y `posts`. Solo corren las pruebas de esas piezas; si no viene, corren las de las tres. Un plan con solo `pagina` ya no falla por un PDF o unos posts que nadie pidió.

| Pieza | Prueba | Qué revisa |
|---|---|---|
| pagina | La página abre | GET a la URL (solo https a internet pública, también en cada redirección): responde 200 y el nombre del negocio está en el texto que se ve. |
| pagina | Productos y precios (en servicio: Servicios y precios) | Abre en Chrome, a 390 px, el mismo HTML que bajó (Chrome no sale a la red) y lee cada tarjeta visible: cada producto del negocio debe estar con su nombre y su precio (comparados como números, así «$25» y «$25.00» son iguales), y en servicio con su duración. Falla si un precio cambió, si falta un producto o si la página muestra uno que el negocio no tiene. |
| pagina | Botones de WhatsApp | Cada `wa.me` tiene el formato `https://wa.me/<número>?text=<mensaje>`, va al número del negocio y cada producto tiene su botón con su nombre en el mensaje. |
| pagina | Sin formularios | La página no tiene `<form>`. |
| pagina | Sin recursos de terceros | Nada se carga de otro sitio: atributos de etiquetas (también `object data`, `poster` y cada candidato de `srcset`), `url()` e `@import` del CSS en `<style>` y en `style=""`, `meta refresh`, y cualquier petición a otro sitio que Chrome intente al abrir la página. |
| pagina | Vista previa al compartir | `og:image` existe y responde 200 con una imagen. |
| cartel | Cartel en PDF | Es un PDF con al menos 1 página y **tamaño carta**; otro tamaño es fallo. |
| cartel | QR del cartel | Lee el QR del PDF mismo (lo dibuja con `sips`, que trae macOS) y lo compara con la URL. Si no puede, lo lee de la vista PNG y la evidencia lo dice con palabras: «QR leído de la vista PNG del cartel, no del PDF: el PDF no se pudo leer». Nunca dice que leyó el PDF si no lo hizo. |
| posts | Posts para redes | Llegan al menos 3; cada PNG mide 1080x1080, no está en blanco (al menos 4 % de puntos distintos del fondo y 16 colores; los posts reales tienen de 9 % a 34 %) y cada texto trae la URL. |

`posts` acepta la salida de la herramienta `posts` tal cual, o una lista de rutas PNG.

```sh
echo '{"negocio": …, "url": "https://cuadrilla-demo-tamales.pages.dev/", "pdf": "salida/cartel/cartel.pdf", "posts": [{"png": "salida/posts/post-1.png", "texto": "…"}]}' | node comprobar/index.mjs
```

```json
{
  "comprobante": [
    { "prueba": "La página abre", "resultado": "ok", "evidencia": "Abrí https://cuadrilla-demo-tamales.pages.dev/ y respondió 200 con el nombre «Tamales Doña Chayo» a la vista." },
    { "prueba": "Botones de WhatsApp", "resultado": "ok", "evidencia": "Encontré 7 botones de WhatsApp, todos con el formato https://wa.me/<número>?text=<pedido> y al número 525500000000; cada uno de los 5 productos tiene su botón con su nombre en el mensaje." },
    { "prueba": "QR del cartel", "resultado": "ok", "evidencia": "Leí el QR en el PDF mismo y lleva a https://cuadrilla-demo-tamales.pages.dev/, la misma dirección de la página." }
  ],
  "todo_ok": true
}
```

El revisor comprueba el enlace de WhatsApp, no que WhatsApp abra en un teléfono.

### borrar_pagina

Borra un proyecto de Pages. Solo puede borrar nombres `cuadrilla-*`: el nombre pasa por la misma limpieza que en `publicar_pagina`, así que `"silla-verde"` se vuelve `"cuadrilla-silla-verde"` y nunca toca otro proyecto.

```sh
echo '{"nombre_sitio": "cuadrilla-demo-tamales"}' | node borrar_pagina/index.mjs
```

```json
{ "borrado": true, "nombre_sitio": "cuadrilla-demo-tamales" }
```

## Instalar y probar

```sh
cd herramientas
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install
npm test               # 17 pruebas sin red de Cloudflare (la 18.ª se salta)
npm run test:publicar  # las 18, incluida una publicación real que se borra al final
node pruebas/capturas.mjs <archivo-o-url> <carpeta>   # capturas a 390 y 1280 px para revisar a ojo
```

Necesita Node 22 o más nuevo y Google Chrome instalado (se usa con `playwright-core`, canal `chrome`; no baja navegadores). Si Chrome está en otro lugar, pon su ruta en `CUADRILLA_CHROME`. `comprobar` usa `sips` de macOS para leer el QR del PDF.

## Dependencias

- `playwright-core`: abrir Chrome para el PDF y los PNG.
- `qrcode`: dibujar el QR.
- `jsqr` y `pngjs`: leer el QR y los PNG en el revisor.
- `wrangler`: publicar y borrar en Cloudflare Pages.

`node_modules` pesa unos 308 MB; casi todo es wrangler y sus binarios (`@cloudflare` 151 MB, `cloudflare` 51 MB, `@img` 27 MB). Sin wrangler, las otras cinco herramientas necesitan unos 17 MB.
