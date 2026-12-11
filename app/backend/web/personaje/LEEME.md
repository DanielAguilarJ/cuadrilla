# Personaje: tu cuadrilla, en figuras de madera

Módulo autocontenido que la App monta en la pantalla «La cuadrilla está trabajando». Muestra a la cuadrilla como juguetes de madera torneada y pintada sobre una mesa de taller: el jefe, tres trabajadores (Página, Cartel y Posts) y el revisor. Cada paso real del encargo se ve como una acción. Debajo va una línea en palabras simples de lo que pasa de verdad.

Nada se mueve si no llega un evento. Si no hay WebGL, se ve una imagen fija y la línea sigue igual. Si algo falla, la App sigue igual: ninguna llamada lanza error.

## Cómo la carga la App

```html
<script type="module" src="/web/personaje/personaje.js"></script>
```

Corre después de `cuadrilla.js`. Cuando está listo pone `window.CuadrillaPersonaje` y lanza `window.dispatchEvent(new Event('cuadrilla-personaje-listo'))`:

```js
function conPersonaje(f) {
  if (window.CuadrillaPersonaje) f(window.CuadrillaPersonaje);
  else window.addEventListener('cuadrilla-personaje-listo', () => f(window.CuadrillaPersonaje), { once: true });
}
```

El servidor sirve esta carpeta en `GET /web/personaje/<ruta>` (con subcarpetas, `.js` como `text/javascript`). Esa ruta la pone el núcleo; este módulo no toca el servidor. La escena (`escena.js` y `vendor/three.min.js`) se baja aparte, después, con `import()`.

## API

La que se le dio al chat de la App, sin cambios. Se agregaron `desmontar`, `ajuste` y `medidas`.

| Llamada | Qué hace |
|---|---|
| `montar(contenedor, {tipo})` | Pone la escena y la línea dentro de `contenedor`. `tipo` es `'comida'` o `'servicio'` si ya se sabe. Montar otra vez quita la anterior: siempre queda una sola. Si se monta a mitad de un encargo, la escena se recompone quieta y no repite lo que ya pasó. |
| `evento(e)` | Lo que la App ya tiene en cada sondeo: `{encargo, rastro}` (los dos de `docs/contrato-api.md`; `rastro` puede ser `null`). También acepta solo el encargo o solo el rastro. Devuelve cuántas acciones nuevas salieron. Lo repetido no actúa dos veces y lo desconocido no mueve a nadie. Desde r2 acepta también los avisos sueltos que manda hoy `cuadrilla.js` (`{tipo:'encargo', estado}`, `{tipo:'tarea', id, rol, estado}`, `{tipo:'paso', tarea, rol, hecho, resultado}`, `{tipo:'devuelta', tarea, rol}`): los junta por sondeo y los ordena (tareas, pasos, devueltas y al final el estado). Con avisos no hay comprobante ni motivo, así que el revisor revisa sin sellar hasta «listo» y una devuelta no lleva «NO PASA». La forma `{encargo, rastro}` da la escena completa: se recomienda pasar esa en cada sondeo. |
| `estado(...)` | Pasa por el mismo guion: si el evento ya dijo ese estado, no se repite. `'esperando'` solo actúa antes del primer evento. |
| `ficha({nombre, tipo, productos:[{nombre, precio}], whatsapp})` | El momento «se arma para ti»: el jefe anota en su libreta, aparece el letrero con el nombre del negocio y se viste para ese negocio. La ficha en HTML la dibuja la App. La ficha **no** se guarda en el navegador y el número de WhatsApp nunca se muestra. |
| `estado('esperando' \| 'pregunta' \| 'listo' \| 'error')` | Pose directa, por si la App la quiere fijar. No repite si ya está así. |
| `abrirVestidor()` | Abre la hoja «Tu cuadrilla». |
| `desmontar()` | Quita la escena y libera WebGL. |
| `ajuste()` | Lo que la persona eligió: `{nombre, color, prenda}`. |
| `medidas()` | Datos para pruebas: acciones, eventos desconocidos, tiempo al primer cuadro, cuadros por segundo, prenda y letrero. |

En `refrescar()` de la App basta con una línea, después de pedir el encargo y el rastro:

```js
conPersonaje((P) => P.evento({ encargo: e, rastro }));
```

Cuando el encargo termina en `fallo`, la App hoy no pide el rastro. Si lo pide, la línea dice el motivo («no logró armar un plan con tu encargo») en vez de «no pudimos terminar tu encargo».

## Quién es quién (r2)

Cada muñeca tiene un nombre y un oficio fijos, escritos en una plaquita de madera en su base, y las frases los nombran en tercera persona: Lupe (tu página), Toño (tu cartel), Rosa (tus posts) y Don Beto (el revisor). El jefe o la jefa lleva el nombre que eligió la persona. Don Beto sella cada pieza con el sello verde «REVISADO» del recibo (círculo doble, girado) o con «NO PASA» en rojo, desde atrás de la mesa y de frente. «Trabajar» mueve solo a quien tiene una pieza pendiente o devuelta, y «listo» solo completa las piezas del plan o las que se hicieron. En el celular (escena de menos de 900 px) la cámara se acerca a quien trabaja y deja el plano general para repartir y para el final. Un fallo dice el motivo real (del rastro o del `detalle` de la tarea que falló); con `sin_cuota: true` el jefe hace una pausa, no se encoge de hombros. Las frases de la tabla de abajo son de r1; las de ahora están en `pruebas/guion.test.mjs`.

## Qué hace cada evento

El guion (`guion.js`) ordena lo nuevo por hora y, dentro del mismo segundo, pone primero la herramienta, luego la devolución y al final el cambio de estado.

| Lo que llega del motor | Acción en la mesa | Línea (ejemplo) |
|---|---|---|
| `historial` → `recibido` | El jefe recibe la hoja del encargo | «Llegó tu encargo. Chuy lo recibe.» |
| `historial` → `planeando` (la primera vez) | El jefe alza la hoja y la lee | «Chuy lee tu encargo y la foto de tu menú.» |
| herramienta `cuadrilla_preguntar`, o estado `necesita_tu_ayuda` | Alza la mano con una paleta «?». Si la pregunta es del revisor (`pregunta.de`, o el revisor fue el último en trabajar), la alza el revisor | «Chuy alza la mano: tiene una pregunta para ti.» |
| `planeando` otra vez | El jefe lee tu respuesta | «Chuy lee tu respuesta y sigue con el plan.» |
| `cuadrilla_guardar_plan` | Tres notas vuelan del jefe a Página, Cartel y Posts | «Chuy armó el plan con 6 productos y reparte el trabajo: la página, el cartel y los posts.» |
| `encargo.tipo` nuevo | El jefe se cambia lo que trae en la cabeza (si `ficha()` no llega antes) | «Chuy se pone el paliacate para tu cocina.» |
| `ficha()` | Anota en su libreta, sale el letrero con el nombre, se viste | «Chuy anotó tu negocio: «Tamales Doña Chayo», 6 productos. Se pone el paliacate para tu cocina.» |
| `trabajando` | Los tres trabajadores se inclinan sobre su pieza | «Página, Cartel y Posts se ponen a trabajar.» |
| `cuadrilla_armar_pagina` | Página acomoda bloques en su tablita con el mazo. Si se lo devolvieron, primero los quita | «Página: arma tu página, bloque por bloque.» |
| `cuadrilla_publicar_pagina` (trabajador) | Alza la tablita y sale una banderita | «Página: sube tu página a internet.» |
| `cuadrilla_cartel_qr` | Cartel baja la palanca y sale el cartel con su QR | «Cartel: imprime tu cartel con el código QR.» |
| `cuadrilla_posts` | Posts escribe y aparecen tantas tablitas como publicaciones | «Posts: escribe 3 publicaciones para tus redes.» |
| `revisando` | El revisor toma su lupa | «Revisor: toma su lupa para revisar cada pieza.» |
| `cuadrilla_guardar_lectura` | El revisor lee su copia del menú con la lupa | «Revisor: vuelve a leer tu menú con su lupa (6 productos)…» |
| `cuadrilla_comprobar`, todo bien | Camina pieza por pieza, mira con la lupa y sella: palomita azul | «Revisor: comprobó 16 pruebas con su lupa y sella todo con la palomita azul.» |
| `cuadrilla_comprobar`, con fallas | Igual, pero marca con tache rojo las piezas que fallaron | «Revisor: 1 prueba no pasó («QR del cartel»). Marca en rojo el cartel.» |
| `devoluciones[]` del revisor | La pieza se va para atrás y su trabajador niega con la cabeza | «Revisor: le devuelve el cartel a Cartel para que lo rehaga.» |
| `devoluciones[]` de la persona | El jefe lanza notas nuevas a las piezas que se rehacen | «Con tu respuesta, Chuy devuelve la página, el cartel y los posts para rehacerlos: …» |
| herramienta con `resultado` distinto de `ok` | Quien la usó niega con la cabeza | «Cartel: algo falló al imprimir tu cartel. Lo intenta otra vez.» |
| `publicar_pagina` del motor | El cartel y los posts dan un brinco hacia la página | «La cuadrilla sube tu cartel y tus posts junto a tu página…» |
| `listo` | Brincan todos, el jefe alza los brazos y cae papel picado | «¡Listo! Tu encargo está terminado y revisado.» |
| `fallo` | El jefe se encoge de hombros y los demás miran abajo | «Chuy se encoge de hombros: no logró armar un plan con tu encargo.» |
| `fallo` con `rechazado: true` | El jefe niega con la cabeza | «Chuy niega con la cabeza: este encargo no lo podemos hacer.» |
| otro `id` de encargo | La mesa se limpia | «Llegó otro encargo. La cuadrilla limpia la mesa.» |
| `cuadrilla_devolver` | Nada propio: la devolución actúa con su motivo | — |
| cualquier otra cosa | Nada; se cuenta en `medidas().desconocidos` | — |

El que actúa lleva un aro en el acento de la App (`--anil`) y los demás bajan un tono.

## «Tu cuadrilla»

Jefa o jefe, su nombre, el color (Añil, Cempasúchil, Turquesa o Barro: no se ofrecen los que ya llevan las demás), el peinado (Corto, Trenzas o Chongo) y lo que trae en la cabeza (Según mi negocio, Sombrero, Gorra o Paliacate). La plaquita de su base dice su nombre y «la jefa» o «el jefe». La vista previa es la misma escena, de cerca y solo con el jefe, y cambia mientras eliges. Se guarda con «Guardar» en `localStorage` (`cuadrilla:personaje`), solo eso. «Según mi negocio» viste al jefe con paliacate si es comida, con gorra si son citas y con sombrero mientras no se sabe.

## Movimiento y accesibilidad

Se siguen las reglas de la skill living-ui: tiempo real con `dt` acotado a 1/30 s, cada valor sigue a su objetivo y nunca salta, el sello cae con un golpe que crece de más una vez y se asienta, hay un solo bucle que se duerme cuando todo se asienta (en espera la escena no gasta nada) y no se anima fuera de pantalla. Si la pestaña se oculta, la acción en curso se termina de una vez. Con `prefers-reduced-motion: reduce` cada pose llega de una vez y la línea es la misma. La escena es `aria-hidden`: lo que cuenta es la línea, que se anuncia en una región `aria-live="polite"` cuando se queda 700 ms. La hoja es un `<dialog>` con etiquetas y grupos con `legend`, y el color nunca va sin su nombre.

La escena mide de 360 a 1280 px. Arriba de 900 px de ancho va en una fila (proporción 5:2). Entre 520 y 900 px va en dos filas (16:9), y abajo de 520 px también (3:2).

## Archivos

- `personaje.js`: la entrada y la API pública, la cola y la hoja «Tu cuadrilla».
- `guion.js`: encargo y rastro → acciones. Sin DOM.
- `escena.js`: la escena 3D. Todo modelado y pintado en código (canvas), sin modelos, imágenes ni fuentes de fuera.
- `personaje.css`: toma colores y letras de las variables de `estilos.css`, con respaldo.
- `vendor/three.min.js`: Three.js r187 (MIT), solo lo que usa la escena. Se arma desde `vendor/three-entrada.js`. El aviso está en `vendor/LICENSE-three.txt`.
- `quieta.webp` y `quieta-angosta.webp`: la imagen fija sin WebGL. Se hacen con `pruebas/navegador.mjs --quieta`.
- `demo.html` y `demo.js`: reproducen un encargo real como lo vería la App. Usan `?caso=preguntas|devolucion|error`, `?hasta=N` (los primeros N momentos de golpe), `?vel=2`, `?dosveces=1`, `?sin=1` (sin eventos) y `?sinwebgl=1`.
- `fixtures/`: tres rastros reales, saneados con `pruebas/sanear-fixture.mjs` (sin rutas, enlaces propios, correos, ids ni números reales).
- `pruebas/guion.test.mjs`: `node --test app/backend/web/personaje/pruebas/guion.test.mjs` (Node 24, sin dependencias).
- `pruebas/navegador.mjs`, `pruebas/capturas.mjs`, `pruebas/video.mjs`: con `playwright-core` y el Chrome instalado. `playwright-core` no está en el repo; se instala aparte en una carpeta temporal.
- `package.json`: solo `"type": "module"`, para que Node lea `guion.js` como módulo.

## Three.js

`vendor/three.min.js` se arma con esbuild desde three@0.187.0 de npm:

```sh
npx esbuild vendor/three-entrada.js --bundle --minify --format=esm --legal-comments=inline \
  --alias:three=<ruta a node_modules>/three/build/three.module.js --outfile=vendor/three.min.js
```

## Créditos

- Three.js, MIT, © 2010-2026 three.js authors (`vendor/LICENSE-three.txt`).
- Las reglas de movimiento son de la skill living-ui de Kiro Crew, que a su vez cita ideas de [anatomy](https://github.com/wheresryan22/anatomy) (MIT). No se copió código de la skill: los helpers de la escena (`seguir`, `ventana`, `ola`) se escribieron aquí.
- Todo lo demás se escribió para Cuadrilla durante el Deskathon.
