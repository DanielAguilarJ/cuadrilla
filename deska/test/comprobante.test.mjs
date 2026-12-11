// B2 de revision/r7-uso.md en el panel de Deska, sin navegador (app.js necesita el DOM y el SDK de
// Deska, así que se toma solo su bloque puro): el comprobante dice las pruebas en palabras, como la
// App, con los nombres que de verdad manda el revisor, y pliega las técnicas.
//
//   node --test deska/test/comprobante.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const app = leer('../app.js')
const html = leer('../index.html')
const comprobar = leer('../../herramientas/comprobar/index.mjs')
const laApp = leer('../../app/backend/web/cuadrilla.js')

const bloque = app.match(/\/\/ --- pruebas en palabras -+\n([^]*?)\n\/\/ --- fin de las pruebas en palabras/)
assert.ok(bloque, 'app.js tiene el bloque de las pruebas en palabras')
const { PRUEBA_SIMPLE, PRUEBA_TECNICA, repartirPruebas } = new Function(`${bloque[1]}\nreturn { PRUEBA_SIMPLE, PRUEBA_TECNICA, repartirPruebas }`)()

// Los nombres que manda el revisor, leídos de su código: prueba: '…' y el de productos o servicios (:137).
const deComprobar = [...new Set([...comprobar.matchAll(/prueba: '([^']+)'/g), ...comprobar.matchAll(/\? '(Servicios y precios)' : '(Productos y precios)'/g)].flatMap((m) => m.slice(1)))]

test('el panel conoce cada nombre de prueba que manda el revisor', () => {
  for (const n of ['La página abre', 'Productos y precios', 'Servicios y precios', 'Botones de WhatsApp', 'Sin formularios',
    'Sin recursos de terceros', 'Vista previa al compartir', 'Cartel en PDF', 'QR del cartel', 'Posts para redes']) {
    assert.ok(deComprobar.includes(n), `comprobar manda «${n}»`)
  }
  for (const n of deComprobar) assert.ok(PRUEBA_SIMPLE[n] || PRUEBA_TECNICA[n], `«${n}» tiene su frase en el panel`)
})

test('las frases son las mismas de la App', () => {
  const objeto = (fuente, nombre) => new Function(`return ${fuente.match(new RegExp(`const ${nombre} = (\\{[^]*?\\});?\\n`))[1]}`)()
  assert.deepEqual(PRUEBA_SIMPLE, objeto(laApp, 'PRUEBA_SIMPLE'))
  assert.deepEqual(PRUEBA_TECNICA, objeto(laApp, 'PRUEBA_TECNICA'))
})

// Un comprobante como el de la App real: los nombres del revisor y las filas de precio del núcleo (comparar.py).
const bien = (prueba, evidencia = 'Bien.') => ({ prueba, resultado: 'ok', evidencia })
const real = [
  bien('La página abre'), bien('Productos y precios'), bien('Botones de WhatsApp'), bien('Sin formularios'),
  bien('Sin recursos de terceros'), bien('Vista previa al compartir'), bien('Cartel en PDF'), bien('QR del cartel'),
  bien('Posts para redes'), bien('Precio: Tamal verde', 'El revisor leyó $25 en tu mensaje: es el mismo precio de tu página.'),
  { prueba: 'Precio: Tamal de dulce', resultado: 'fallo', evidencia: 'El revisor leyó $20 en tu mensaje, y tu página iba a decir $22.' },
]

test('arriba van las 6 que la persona entiende, en palabras; las técnicas van plegadas', () => {
  const { arriba, tecnicas } = repartirPruebas(real)
  assert.deepEqual(arriba.map((f) => f.nombre), [
    'Tu página abre', 'Tus productos están con su precio', 'El botón de WhatsApp lleva a tu número',
    'El cartel se imprime en una hoja carta', 'El código QR del cartel lleva a tu página', 'Tus publicaciones están listas y llevan tu enlace',
  ])
  assert.deepEqual(tecnicas.map((f) => f.nombre), ['Tu página no pide datos en formularios', 'Todo se carga desde tu propia página', 'Al compartir tu enlace se ve una imagen'])
  for (const f of [...arriba, ...tecnicas]) assert.doesNotMatch(f.nombre, /^(Sin |Botones |QR |Posts |Cartel en |Vista previa )/, `«${f.nombre}» no es el nombre técnico`)
})

test('los precios van dentro de la de productos, y en una estética dentro de la de servicios', () => {
  const productos = repartirPruebas(real).arriba.find((f) => f.prueba === 'Productos y precios')
  assert.deepEqual(productos.precios.map((f) => f.prueba), ['Precio: Tamal verde', 'Precio: Tamal de dulce'])
  const estetica = repartirPruebas([bien('Servicios y precios'), bien('Precio: Corte de dama')]).arriba
  assert.equal(estetica.length, 1)
  assert.equal(estetica[0].nombre, 'Tus servicios están con su precio')
  assert.equal(estetica[0].precios.length, 1)
  // Sin la fila de productos (la quitó el núcleo o no llegó), los precios igual quedan juntos arriba.
  const sueltos = repartirPruebas([bien('La página abre'), bien('Precio: Tamal verde')]).arriba
  assert.equal(sueltos[0].nombre, 'Tus productos están con su precio')
  assert.equal(sueltos[0].precios.length, 1)
})

test('una técnica que falló no se esconde, y un nombre desconocido queda arriba tal cual', () => {
  const { arriba, tecnicas } = repartirPruebas([{ prueba: 'Sin formularios', resultado: 'fallo', evidencia: 'Tu página tiene un formulario.' }, bien('Tu página abre')])
  assert.deepEqual(arriba.map((f) => f.nombre), ['Tu página no pide datos en formularios', 'Tu página abre'])
  assert.equal(tecnicas.length, 0)
})

test('el recibo pinta los nombres en palabras y el pliegue «Pruebas técnicas (N)»', () => {
  assert.match(app, /h\('p', \{ class: 'prueba-nombre' \}, f\.nombre\)/)
  assert.doesNotMatch(app, /'prueba-nombre' \}, p\.prueba\)/)
  assert.match(app, /`Pruebas técnicas \(\$\{tecnicas\.length\}\) · todas bien`/)
  assert.match(html, /<details id="c-tecnicas" class="tecnicas" hidden>[^]*?id="c-tecnicas-titulo"[^]*?id="c-tecnicas-lista"/)
})

test('el precio de cada producto sale sin el punto que cierra la frase del núcleo', () => {
  const { precioDe } = new Function(`${bloque[1]}\nreturn { precioDe }`)()
  // Las frases de app/backend/comparar.py que terminan justo en el precio.
  const comparar = leer('../../app/backend/comparar.py')
  assert.match(comparar, /"evidencia": f"Tú confirmaste \{pesos\(pp\)\}\."/)
  assert.equal(precioDe('Tú confirmaste $22.'), '$22')
  assert.equal(precioDe('Tú confirmaste $22.50.'), '$22.50')
  assert.equal(precioDe('El revisor leyó $25 en tu mensaje: es el mismo precio de tu página.'), '$25')
  assert.equal(precioDe('El revisor leyó $1,200 en tu foto.'), '$1,200')
  assert.equal(precioDe('sin precio'), '')
  assert.match(app, /const precio = precioDe\(f\.evidencia\)/)
})
