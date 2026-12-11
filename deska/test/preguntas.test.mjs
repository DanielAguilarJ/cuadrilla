// M-1 (revision/r5-codigo.md): una segunda pregunta seguida no puede quedar como «Respuesta enviada».
// El núcleo encadena preguntas sin pasar por pregunta: null (dos dudas del revisor seguidas, o
// «Otro precio» y luego el precio libre), así que «enviada» se decide por la identidad de la pregunta.
// Sin navegador: se toman de app.js solo las líneas de firmaPregunta y sigueEnviada, como en rechazo.test.mjs.
//
//   node --test deska/test/preguntas.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const fuente = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
const tomar = (nombre) => {
  const linea = fuente.match(new RegExp(`^const ${nombre} = (.*)$`, 'm'))
  assert.ok(linea, `app.js define ${nombre} en una línea`)
  return linea[1]
}
const { firmaPregunta, sigueEnviada } = new Function(
  `const firmaPregunta = ${tomar('firmaPregunta')}\nconst sigueEnviada = ${tomar('sigueEnviada')}\nreturn { firmaPregunta, sigueEnviada }`)()

// Lo que manda el núcleo (app/backend/comparar.py) en cada paso, por el puente.
const detalle = (pregunta, actualizado) => ({ id: '20261211-abc', estado: pregunta ? 'necesita_tu_ayuda' : 'revisando', pregunta, actualizado })
const duda = (producto, a, b) => ({
  de: 'revisor', texto: `¿Cuánto cuesta «${producto}»? El revisor volvió a leer tu menú y no le coincide el precio. Toca el precio correcto o escribe otro.`,
  opciones: [`$${a}`, `$${b}`, 'Otro precio'],
})
const libre = (producto) => ({ de: 'revisor', texto: `¿Cuánto cuesta «${producto}»? Escribe solo el precio, por ejemplo 25.`, opciones: [] })

// Lo que hace el panel: guarda la firma al responder y pregunta, con lo que llega después, si sigue enviada.
function cadena(pasos) {
  let firma
  return pasos.map(([d, responde]) => {
    const enviada = sigueEnviada(firma, d)
    if (!enviada) firma = undefined // sondear limpia la respuesta en camino
    if (responde) firma = firmaPregunta(d)
    return enviada
  })
}

test('mientras llega la respuesta, la misma pregunta sigue como enviada', () => {
  const d = detalle(duda('Champurrado', 28, 30), '2026-12-11T06:30:00Z')
  assert.deepEqual(cadena([[d, true], [d, false], [{ ...d }, false]]), [false, true, true])
})

test('dos dudas seguidas: la segunda se puede contestar', () => {
  const d1 = detalle(duda('Champurrado', 28, 30), '2026-12-11T06:30:00Z')
  const d2 = detalle(duda('Tamal de dulce', 20, 22), '2026-12-11T06:30:09Z')
  assert.deepEqual(cadena([[d1, true], [d1, false], [d2, false]]), [false, true, false])
})

test('«Otro precio» y luego el precio libre: el precio libre se puede contestar', () => {
  const d1 = detalle(duda('Champurrado', 28, 30), '2026-12-11T06:30:00Z')
  const d2 = detalle(libre('Champurrado'), '2026-12-11T06:30:09Z')
  assert.deepEqual(cadena([[d1, true], [d2, false]]), [false, false])
})

test('la misma pregunta otra vez (la respuesta no era un precio) se puede contestar', () => {
  const d1 = detalle(libre('Champurrado'), '2026-12-11T06:30:09Z')
  const d2 = detalle(libre('Champurrado'), '2026-12-11T06:30:21Z')
  assert.deepEqual(cadena([[d1, true], [d1, false], [d2, false]]), [false, true, false])
})

test('sin pregunta ya no hay nada enviado', () => {
  const d1 = detalle(duda('Champurrado', 28, 30), '2026-12-11T06:30:00Z')
  assert.deepEqual(cadena([[d1, true], [detalle(null, '2026-12-11T06:30:09Z'), false]]), [false, false])
  assert.equal(sigueEnviada(firmaPregunta(d1), undefined), false)
})
