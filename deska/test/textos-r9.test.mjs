// r9 del panel de Deska: los textos que la App cambió en su ronda r3 (entregas/ui-r3.md, tabla «Textos que
// cambiaron, para el panel de Deska»). Sin navegador: se sacan las funciones de app.js y se lee el HTML; donde se
// puede, se compara con app/backend/web/cuadrilla.js.
//
//   node --test deska/test/textos-r9.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const fuente = leer('../app.js')
// Para buscar textos y sacar funciones, sin comentarios: los que explican el cambio citan los textos viejos.
const app = fuente.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
const html = leer('../index.html').replace(/<!--[^]*?-->/g, '')
const laApp = leer('../../app/backend/web/cuadrilla.js')

const bloque = fuente.match(/\/\/ --- pruebas en palabras -+\n([^]*?)\n\/\/ --- fin de las pruebas en palabras/)
assert.ok(bloque, 'app.js tiene el bloque de las pruebas en palabras')
const { resultadoDe } = new Function(`${bloque[1]}\nreturn { resultadoDe }`)()

const linea = (nombre) => {
  const m = app.match(new RegExp(`^const ${nombre} = [^]*?\\n(?=\\n|//|const )`, 'm'))
  assert.ok(m, `app.js define ${nombre}`)
  return m[0]
}
const titulares = app.match(/^const TITULARES = \{[^]*?\n\}/m)
assert.ok(titulares, 'app.js define TITULARES')
const titularDe = new Function(`${titulares[0]}\n${linea('esRechazo')}\n${linea('esPausa')}\n${linea('titularDe')}\nreturn titularDe`)()

const fila = (prueba, ok = true) => ({ prueba, resultado: ok ? 'ok' : 'fallo', evidencia: '' })
const NUEVE = ['La página abre', 'Productos y precios', 'El botón de WhatsApp', 'El cartel', 'El QR', 'Las publicaciones',
  'Sin formularios', 'Sin recursos de terceros', 'Vista previa al compartir']
const SEIS = ['Tamal verde', 'Tamal rojo', 'Tamal de rajas', 'Tamal de dulce', 'Atole', 'Champurrado'].map((p) => `Precio: ${p}`)

test('comprobante: el resultado cuenta cosas y precios, como la App', () => {
  assert.match(laApp, /\(malas === 0 \? 'Todo bien' : `\$\{ok\} de \$\{total\} bien`\) \+ `: revisó \$\{plural\(nCosas, 'cosa', 'cosas'\)\}`/)
  const todo = [...NUEVE, ...SEIS].map((p) => fila(p))
  assert.equal(resultadoDe(todo), 'Todo bien: revisó 9 cosas y 6 precios')
  const una = todo.map((f, i) => (i === 12 ? { ...f, resultado: 'fallo' } : f))
  assert.equal(resultadoDe(una), '14 de 15 bien: revisó 9 cosas y 6 precios')
  assert.equal(resultadoDe([fila('La página abre'), fila('Precio: Corte')]), 'Todo bien: revisó 1 cosa y 1 precio')
  assert.equal(resultadoDe(NUEVE.slice(0, 3).map((p) => fila(p))), 'Todo bien: revisó 3 cosas', 'sin precios, solo las cosas')
  assert.match(app, /\$\('c-resultado'\)\.textContent = resultadoDe\(pruebas\)/)
  assert.doesNotMatch(app, /\$\{pruebas\.length\} pruebas bien`$/m, 'el «N de N pruebas bien» viejo del recibo')
})

test('comprobante: sin «Comprobante del revisor» encima del título; en un fallo, «Lo que encontró el revisor»', () => {
  assert.doesNotMatch(html + app, /Comprobante del revisor/)
  assert.match(html, /<p class="etiqueta" hidden><svg[^]*?<span id="c-etiqueta">Lo que encontró el revisor<\/span><\/p>/)
  assert.match(app, /\$\('c-etiqueta'\)\.closest\('p'\)\.hidden = d\.estado !== 'fallo'/)
})

test('pausa: un solo título, «Tu encargo quedó en pausa de nuestro lado»', () => {
  assert.match(laApp, /'Tu encargo quedó en pausa de nuestro lado'/)
  assert.equal(titularDe({ estado: 'fallo', rechazado: false, sin_cuota: true }), 'Tu encargo quedó en pausa de nuestro lado')
  assert.doesNotMatch(app, /'Pausa de nuestro lado'/)
})

test('rechazo y fallo: sin rótulo aparte; el subtítulo es la hora y el avance', () => {
  assert.equal(titularDe({ estado: 'fallo', rechazado: true }), 'Este encargo no lo podemos hacer')
  assert.equal(titularDe({ estado: 'fallo', rechazado: false }), 'No pudimos terminar tu encargo')
  assert.doesNotMatch(app, /El jefe de cuadrilla revisó tu encargo|'Encargo detenido'/)
  assert.match(app, /let sub = `Empezó a las \$\{hora\(d\.creado\)\}`/)
})

test('pregunta: el título dice quién la hace, como la cinta de la App, y no hay rótulo encima de la pregunta', () => {
  assert.match(laApp, /p\.de === 'revisor' \? 'El revisor necesita algo de ti' : 'El jefe necesita algo de ti'/)
  const d = (de) => ({ estado: 'necesita_tu_ayuda', pregunta: { texto: '¿Cuál es tu WhatsApp?', opciones: [], ...(de ? { de } : {}) } })
  assert.equal(titularDe(d('revisor')), 'El revisor necesita algo de ti')
  assert.equal(titularDe(d('jefe')), 'El jefe necesita algo de ti')
  assert.equal(titularDe(d()), 'El jefe necesita algo de ti', 'sin «de», pregunta el jefe (como la App)')
  assert.equal(titularDe({ estado: 'necesita_tu_ayuda', pregunta: null }), 'Necesitamos algo de ti')
  assert.doesNotMatch(html + app, /te pregunta:|id="p-quien"/)
  const pregunta = html.match(/<section id="d-pregunta"[^>]*>\s*([^\n]*)/)
  assert.ok(pregunta && pregunta[1].startsWith('<p id="p-texto" class="pregunta">'), 'la tarjeta abre con la pregunta')
})
