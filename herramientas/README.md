# Herramientas de Cuadrilla

Las herramientas que llaman los agentes de Cuadrilla para encargos como «quiero vender mis tamales en línea» o «quiero que me agenden citas en mi estética»: armar la página, publicarla, hacer el cartel con QR, los posts y el comprobante del revisor. Sirven para dos tipos de negocio: comida (pedidos) y servicio con cita. Todo el código se escribió el 10 y el 11 de diciembre de 2026, durante el Deskathon.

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

Campos agregados al contrato (opcionales, nada se quitó ni se renombró): `publicar_pagina` devuelve también `nombre_sitio` (el nombre final, con prefijo) y `url_despliegue`; `borrar_pagina` devuelve `nombre_sitio` y una `nota` cuando no había nada que borrar; `negocio.etiquetas` (lista de palabras) se sigue aceptando pero ya no se usa: los textos de los posts llevan solo el hashtag del nombre, y la lista no repite el horario ni la dirección, que van en el post 3 (r6-paginas 7); `negocio.tipo` y `productos[].duracion` (abajo); `comprobar` recibe `piezas`.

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
- En comida, el botón de cada producto manda «Hola, Tamales Doña Chayo. Quiero pedir: Tamal verde de pollo ($25). Cantidad: » y el general «Hola, Tamales Doña Chayo. Quiero pedir: », los dos con un espacio al final: WhatsApp deja el cursor ahí y el cliente solo escribe cuántos. Los arma `mensajePedido`, la misma función con la que `comprobar` los coteja.
- `tipo` es opcional: `"comida"` (si no viene) o `"servicio"` (negocios con cita: estética, barbería, uñas, consultorio). Otro valor es un error. Servicio cambia las palabras: el botón dice «Agendar por WhatsApp» (y «Agendar» en cada servicio), el mensaje prellenado pide una cita («Hola, Estética Lupita. Quiero agendar una cita para: Corte de dama ($180). ¿Qué días y horarios tienen libres?»), la sección se llama «Servicios», el cartel dice «Escanea para agendar» y los posts hablan de citas. Todas las palabras de cada tipo están juntas en `PALABRAS`, en `lib/comun.mjs`. Ninguna describe al negocio: lo que dice cómo es el negocio sale solo de lo que dio la persona, y si no lo dio, no hay frase. La prueba «Sin relleno» guarda la lista cerrada de todo lo que la página y los posts dicen por su cuenta; una frase nueva la rompe.
- `productos[].duracion` es opcional: un texto corto como `"45 min"` (hasta 30 letras; un número se toma como minutos). Solo se muestra en servicio: junto al precio con un reloj, en el post de la lista y en el texto de cada servicio («Corte de dama (45 min): $180»).
- `direccion` y `horario` son opcionales y se copian tal cual. Del primer pedazo de la dirección que es claramente un barrio (`barrio()` en `lib/comun.mjs`: «Col. Centro», «Santa María la Ribera», nunca una calle, una seña ni la ciudad sola) sale «Estamos en …» en la presentación de los posts y en la descripción para compartir. Si no se distingue, no se pone.
- `whatsapp` acepta espacios, guiones y `+`. Un número de 10 dígitos se toma como de México y se le pone `52`.
- `precio` es un número o un texto que se lee con las mismas reglas que `app/backend/validar.py` (`leerPrecio`, casos en `app/pruebas/vectores-precio.json`): `"$1,250"` es 1250, `"1,250.50"` es 1250.50, `"25,50"` y `"25.50"` son 25.50. Un precio ambiguo (`"2 x 25"`, `"25 o 30"`) es un error, igual que uno vacío o de $0. En pantalla sale con coma de miles: `$1,250`.
- `foto` es opcional: una ruta local o una URL `https` a un JPG, PNG o WebP de hasta 6 MB. `armar_pagina` la copia dentro del sitio, así que la página no carga nada de otros servidores. `posts` solo usa fotos locales. Nunca se usan fotos de banco ni hechas por IA: solo las que dio la persona.

Los ejemplos completos están en `pruebas/demo-tamales.json` (comida, sin `tipo`) y `pruebas/demo-estetica.json` (servicio, con duraciones). Los dos números son ficticios. `pruebas/referencia/tamales/` guarda la página y los textos de los posts de Tamales. Una prueba (a6) exige que el diseño nuevo conserve sus datos: los mismos productos con sus precios, los mismos `wa.me`, las clases que lee el revisor, nada de terceros y `comprobar` en verde. El diseño puede cambiar; los datos no.

### Identidad de cada negocio (sin campo nuevo)

`identidad(negocio)` en `lib/comun.mjs` le da a cada negocio su propia identidad, que comparten su página, su cartel y sus posts. El agente no la elige, la persona no configura nada y el contrato no cambia. Solo cambia cómo se ve, nunca lo que dice.

Primero la familia, por el tipo y el rubro. En comida, cada producto vota por la familia cuyas palabras lleva (maíz primero, así «Guajolota (torta de tamal)» es maíz); con empate o sin votos queda maíz. El nombre del negocio no vota. En servicio, belleza si el nombre o los servicios dicen estética, salón, barbería, corte, tinte, uñas…; si no, oficios.

| Familia | Cuándo | Paletas |
|---|---|---|
| maíz | tamal, atole, champurrado, elote, gordita, sope, quesadilla…, o sin otra que gane | `comida` (maíz y chile), `nopal`, `maizazul`, `mole`, `calabaza` |
| carbón | taco, pastor, suadero, carnitas, birria, torta, gringa… | `carbon`, `tabique`, `humo`, `brasa`, `agave` |
| rosa | agua, jamaica, nieve, paleta, postre, pastel, fresa… | `rosa`, `jamaica`, `limon`, `mango`, `tamarindo` |
| canela | pan, concha, cuernito, bolillo, café, chocolate… | `canela`, `cafe`, `piloncillo`, `trigo`, `cacao` |
| belleza | estética, salón, barbería, corte, tinte, uñas… | `belleza`, `ciruela`, `salvia`, `terracota`, `noche` |
| oficios | cualquier otro servicio con cita | `servicio`, `grafito`, `pino`, `ladrillo`, `marino` |

Dentro de la familia, cada pieza sale de un hash del tipo, el nombre y los nombres de los productos (sin mayúsculas, acentos ni espacios de más, y los productos en orden), así que el mismo negocio da siempre lo mismo:

- **Paleta:** una de las 5 de su familia (30 en total). Cada una trae un `campo`, el color pleno del encabezado de la página, de la vista al compartir y del post 1, con su `sobreCampo` para el texto encima.
- **Acomodo de la página:** `bloque` (el de siempre), `centrado` (todo al centro y la lista en una columna de 720 px) o `columnas` (cada producto en su tarjeta; en escritorio, el encabezado es una columna fija a la izquierda). Los tres sirven a 390 y a 1280 px.
- **Letras:** uno de 6 pares por familia, de los 14 que trae la Mac (Iowan Old Style, SuperClarendon, Hoefler Text, Gill Sans, Rockwell, Futura, Baskerville, Charter, Optima, Cochin, Didot, Bodoni 72, Avenir Next y Seravek), con respaldo en Georgia o la letra del sistema. El texto corrido va siempre en la del sistema. Nada se baja de la red.
- **Adorno:** el borde de abajo del encabezado de la página y de la cabecera del post 2: toldo (solo comida), arco, ola o recto. El papel picado va solo en el cartel de comida.
- **Sello:** la inicial del negocio en sus colores, en forma de cuadro, redondo u hoja. Va arriba del nombre en la página, la vista al compartir y el post 1, junto al nombre en los demás posts, junto al WhatsApp en el cartel y como ícono de la pestaña. Es un `::before` con `aria-hidden`: no es texto de la página.

La firma es `paleta/acomodo/letras/adorno/sello` y hay de 810 a 1080 por familia. No hay registro de las ya dadas, así que dos negocios de la misma familia pueden coincidir con probabilidad de 1/810 a 1/1080; la prueba «r6 firmas» exige que 13 negocios parecidos salgan todos distintos.

Contraste WCAG de cada pareja de texto (página, campo, cartel en blanco y post 3 al revés): 5:1 o más en las 30 paletas; la prueba b1 lo mide. El papel picado es un SVG propio dentro del cartel.

### Lo que lee el revisor (no cambiar sin cambiar `comprobar`)

`comprobar` lee la página publicada por estas clases. Quien cambie una cambia `comprobar/index.mjs` y su prueba en el mismo commit. Después del viernes 11 a las 15:00 no se cambian.

| Selector | Qué es | Qué revisa `comprobar` |
|---|---|---|
| `.producto` | cada producto o servicio, visible | que estén todos y ninguno de más |
| `.producto h3` | su nombre, tal cual | que sea el del negocio |
| `.producto .precio` | su precio, solo el número con `$` | que sea el del negocio (`leerPrecio`) |
| `.producto .duracion` | en servicio, cuánto dura | que sea la del negocio |
| `a.boton-wa[data-producto]` | el botón de ese producto; `data-producto` es su nombre | que exista, se vea y mande, letra por letra, `mensajePedido(negocio, producto)` |

Cualquier otro enlace a `wa.me` (el botón general de arriba y la barra del celular) debe mandar `mensajePedido(negocio)`.

Los nombres de las pruebas del comprobante (`La página abre`, `Productos y precios` o `Servicios y precios`, `Botones de WhatsApp`, `Cartel en PDF`, `QR del cartel`, `Posts para redes`, y las técnicas `Sin formularios`, `Sin recursos de terceros` y `Vista previa al compartir`) tampoco cambian: la App los usa como clave para traducirlos y plegar las técnicas. Las evidencias sí están en palabras de la persona (`entregas/ui-r1-textos.md`, R1 a R10).

## Cada herramienta

### armar_pagina

Sitio estático de una página, pensado primero para celular. Arriba, sobre el color pleno de su paleta (`campo`), el nombre como logotipo de letras, el eslogan y la descripción si la persona los dio, y el horario y la dirección solo si los dio; el botón general de arriba va al revés, claro sobre ese color. Sin filete doble ni papel picado. «Ver en el mapa» sale solo si la dirección trae algo más que el barrio y la ciudad (`direccionConDetalle`): con «Santa María la Ribera, Ciudad de México» el mapa mandaría a toda la colonia. Después, la lista como un menú impreso: cada producto con su nombre, su precio debajo y un botón discreto «Pedir» (en servicio, «Agendar», con la duración junto al precio). Un solo botón general «Pedir por WhatsApp»: en la barra fija del celular y arriba en escritorio. En escritorio el encabezado es una sola columna de 760 px: el horario, la dirección y el botón van debajo del eslogan, alineados con el nombre. Al pie, el nombre y el WhatsApp escrito. `og:image` de 1200x630 para compartir, del mismo color pleno. Los botones son `<a href="https://wa.me/<número>?text=<pedido>">`, nunca un `<form>`. Sin JavaScript, solo letras del sistema, nada de terceros, y al imprimir sale sin botones ni fondos. Abre Chrome para dibujar `og.png`.

```sh
echo '{"negocio": '"$(cat pruebas/demo-tamales.json)"', "carpeta_salida": "salida/sitio"}' | node armar_pagina/index.mjs
```

```json
{ "carpeta": "salida/sitio", "archivos": ["index.html", "og.png"] }
```

Si Chrome no hace `og.png` en 30 s dos veces seguidas, la herramienta no falla: deja la página armada sin `og.png` y la salida trae además `"aviso"`, que dice qué pasó y que hay que volver a armar la página. `comprobar` marca entonces «Vista previa al compartir» en fallo (detalle en `entregas/nucleo-r10.md`, sección 2).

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

PDF tamaño carta para imprimir al 100 %: hoja blanca (no gasta tinta en un fondo) con un marco de color a 0.4 pulgadas de la orilla, donde llega cualquier impresora de casa. Lleva el nombre (de 40 a 60 pt), el eslogan si lo hay, «Escanea para pedir» o «Escanea para agendar» a 34 pt, un QR de 3.8 pulgadas a la URL con su margen blanco, hasta 3 productos con su precio a 26 pt en una columna, unidos por un punteado oscuro que sí se imprime («y N más en la página»), el WhatsApp a 28 pt y el horario, si lo hay, en su propio renglón. Así los precios y el número se leen a unos 2 metros. Si un nombre, un eslogan o un horario largos no caben, el nombre baja de tamaño (hasta 30 pt) antes que los precios, el número o el QR. En comida, una tira de papel picado arriba. Al lado del PDF deja una vista PNG con el mismo nombre (1632x2112), que sirve para mostrarlo en pantalla y nunca para aprobarlo.

```sh
echo '{"negocio": '"$(cat pruebas/demo-tamales.json)"', "url": "https://cuadrilla-demo-tamales.pages.dev/", "ruta_pdf": "salida/cartel/cartel.pdf"}' | node cartel_qr/index.mjs
```

```json
{ "pdf": "salida/cartel/cartel.pdf", "png_vista": "salida/cartel/cartel.png" }
```

### posts

PNG de 1080x1080 con su texto listo para copiar (también queda en `post-N.txt`). `cantidad` va de 1 a 10 y vale 3 si no llega. Los tres primeros son: la presentación (el nombre, el eslogan y la descripción si la persona los dio, su barrio y el número de WhatsApp en grande), la lista con precios, y el horario y dónde están, con el número en grande. Si la persona no dio horario ni dirección, el tercero ya es el primer producto con su precio, en vez de repetir el número. Después, un producto por post (con su foto si es local). Ningún post lleva QR: quien lo ve lo ve en el mismo celular con el que tendría que escanearlo, y para eso está el cartel. La presentación va sobre el color pleno de su paleta (`campo`), y lo de arriba se centra en el espacio que deja el número, así que con poco texto no queda un hueco entre el eslogan y el barrio; sin eslogan ni descripción, el nombre y el número van juntos al centro. Ningún post lleva papel picado ni filete. Nada se dibuja como botón, porque un post no se toca, y los textos no llevan emojis. Cada producto se escribe «Nombre: $25» (en servicio, «Nombre (45 min): $180»); qué productos lleva cada texto lo decide `productosDelPost`, la misma regla con la que `comprobar` los revisa. `portada_productos` se queda en la salida por el contrato y vale 0: la presentación ya no lleva lista.

```sh
echo '{"negocio": '"$(cat pruebas/demo-tamales.json)"', "url": "https://cuadrilla-demo-tamales.pages.dev/", "carpeta_salida": "salida/posts", "cantidad": 3}' | node posts/index.mjs
```

```json
{
  "posts": [
    { "png": "salida/posts/post-1.png", "texto": "Tamales Doña Chayo: Recién salidos de la vaporera.\n…\nHaz tu pedido por WhatsApp al 55 0000 0000 o desde nuestra página: https://cuadrilla-demo-tamales.pages.dev/\n\n#TamalesDonaChayo #Tamales #CDMX" },
    { "png": "salida/posts/post-2.png", "texto": "Menú de Tamales Doña Chayo:\n• Tamal verde de pollo: $25\n…" },
    { "png": "salida/posts/post-3.png", "texto": "Horario: Lunes a sábado, de 7:00 a 11:00 a. m.\nDónde estamos: …\nHaz tu pedido por WhatsApp desde nuestra página: https://cuadrilla-demo-tamales.pages.dev/\n…" }
  ],
  "portada_productos": 0
}
```

### comprobar

El revisor. Cada prueba lleva `resultado` (`ok` o `fallo`) y su evidencia en una frase en palabras de la persona (textos R1 a R10 de `entregas/ui-r1-textos.md`). `todo_ok` es `true` solo si todas salen `ok`. Un fallo de las pruebas no es un error de la herramienta: termina con exit 0 y `todo_ok: false`.

`piezas` es opcional: la lista del plan, con algunas de `pagina`, `cartel` y `posts`. Solo corren las pruebas de esas piezas; si no viene, corren las de las tres. Un plan con solo `pagina` ya no falla por un PDF o unos posts que nadie pidió.

| Pieza | Prueba | Qué revisa |
|---|---|---|
| pagina | La página abre | GET a la URL (solo https a internet pública, también en cada redirección): responde 200, llega como `text/html` y el nombre del negocio está en el texto que se ve. |
| pagina | Productos y precios (en servicio: Servicios y precios) | Abre en Chrome, a 390 px, el mismo HTML que bajó (Chrome no sale a la red) y lee cada `.producto` visible: cada producto del negocio debe estar con su nombre y su precio (leído con `leerPrecio`, así «$25» y «$25.00» son iguales y «$1,250» es 1250), y en servicio con su duración. Falla si un precio cambió o es ambiguo, si falta un producto o si la página muestra uno que el negocio no tiene. |
| pagina | Botones de WhatsApp | Cada `wa.me` tiene el formato `https://wa.me/<número>?text=<mensaje>` y va al número del negocio; cada producto tiene su `a.boton-wa[data-producto]` visible, y cada mensaje es, letra por letra, el general o el de su producto (nombre, precio y las palabras de su tipo de negocio). Solo se tolera la codificación. |
| pagina | Sin formularios | La página no tiene `<form>`. |
| pagina | Sin recursos de terceros | Nada se carga de otro sitio: atributos de etiquetas (también `object data`, `poster` y cada candidato de `srcset`), `url()` e `@import` del CSS en `<style>` y en `style=""`, `meta refresh`, y cualquier petición a otro sitio que Chrome intente al abrir la página. |
| pagina | Vista previa al compartir | `og:image` existe, responde 200 como imagen y sus primeros bytes son de un PNG, JPG o WebP (Pages responde 200 con la portada a una ruta que no existe). |
| cartel | Cartel en PDF | Es un PDF de **1 hoja tamaño carta** y `sips`, el lector de PDF de macOS, lo puede abrir. Un archivo que solo trae las marcas de PDF pero no se abre es fallo. |
| cartel | QR del cartel | Dibuja el PDF mismo con `sips` a 2200 px de alto, lee su QR y lo compara con la URL. Si el PDF no se abre o no tiene QR, es fallo: la vista PNG de al lado no aprueba nada, porque lo que se imprime es el PDF. |
| posts | Posts para redes | Llegan al menos 3; cada imagen es un PNG de verdad de 1080x1080, no está en blanco (al menos 2 % de puntos distintos del fondo y 16 colores; los posts que arman las herramientas tienen de 2,8 % a 37 %, y una barra sola tiene 2 colores), cada texto trae la URL, y nombra cada producto que le toca (`productosDelPost`) con su precio, sin ningún precio de más. La imagen no se lee con OCR: se hace con los mismos datos que el texto. |

`posts` acepta la salida de la herramienta `posts` tal cual, o una lista de rutas PNG.

Cada archivo que se lee (el PDF, la imagen de cada post) o se escribe (index.html, og.png, fotos, cartel.pdf, cartel.png, post-N.png y .txt) pasa por `leerArchivo` o `escribirArchivo` de `lib/comun.mjs`: su ruta final se revisa con `CUADRILLA_RAIZ_ARCHIVOS` justo antes de abrirlo y se abre sin seguir un enlace simbólico. `publicar_pagina` no sube una carpeta que tenga enlaces simbólicos.

```sh
echo '{"negocio": …, "url": "https://cuadrilla-demo-tamales.pages.dev/", "pdf": "salida/cartel/cartel.pdf", "posts": [{"png": "salida/posts/post-1.png", "texto": "…"}]}' | node comprobar/index.mjs
```

```json
{
  "comprobante": [
    { "prueba": "La página abre", "resultado": "ok", "evidencia": "Abrimos tu página desde internet (cuadrilla-demo-tamales.pages.dev) y se ve el nombre «Tamales Doña Chayo»." },
    { "prueba": "Botones de WhatsApp", "resultado": "ok", "evidencia": "Los 7 botones de WhatsApp de tu página llevan a tu número (55 0000 0000) y el de cada producto manda su nombre y su precio (por ejemplo «Hola, Tamales Doña Chayo. Quiero pedir: Tamal verde de pollo ($25). Cantidad:»)." },
    { "prueba": "QR del cartel", "resultado": "ok", "evidencia": "Leímos el código QR del cartel y lleva a tu página (cuadrilla-demo-tamales.pages.dev)." }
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
npm test               # 28 pruebas sin red de Cloudflare (la 29.ª se salta)
npm run test:publicar  # las 29, incluida una publicación real que se borra al final
node pruebas/capturas.mjs <archivo-o-url> <carpeta>   # capturas a 390 y 1280 px para revisar a ojo
```

Necesita Node 22 o más nuevo y Google Chrome instalado (se usa con `playwright-core`, canal `chrome`; no baja navegadores). Si Chrome está en otro lugar, pon su ruta en `CUADRILLA_CHROME`. `comprobar` usa `sips` de macOS para leer el QR del PDF.

## Dependencias

- `playwright-core`: abrir Chrome para el PDF y los PNG.
- `qrcode`: dibujar el QR.
- `jsqr` y `pngjs`: leer el QR y los PNG en el revisor.
- `wrangler`: publicar y borrar en Cloudflare Pages.

`node_modules` pesa unos 308 MB; casi todo es wrangler y sus binarios (`@cloudflare` 151 MB, `cloudflare` 51 MB, `@img` 27 MB). Sin wrangler, las otras cinco herramientas necesitan unos 17 MB.
