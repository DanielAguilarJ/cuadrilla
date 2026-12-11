// panel.json de «Cuadrilla Cartel» contra las reglas que Deska revisa al cargar la carpeta (deska.dev/docs/panel-mcp,
// «Declaring actions» y «The schemas»; panel-manifest). Si algo de esto falla, «Load a folder» rechaza el paquete.
// Y lo que el sandbox no deja (panel-sandbox): sin fetch, sin eval ni new Function, sin scripts de fuera.
//
//   node --test deska-cartel/test/panel.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const panel = JSON.parse(process.env.PANEL_CARTEL ? readFileSync(process.env.PANEL_CARTEL, 'utf8') : leer('../panel.json'))
const INVISIBLE = /[\n\r\t\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/
const PROHIBIDAS = ['$ref', 'oneOf', 'anyOf', 'allOf', 'minLength', 'pattern', 'not', 'const', 'default']

// Revisa un nodo del esquema y devuelve su profundidad (la raíz cuenta 1).
function nodo(s, donde, salida) {
  for (const k of PROHIBIDAS) assert.ok(!(k in s), `${donde}: «${k}» no se permite`)
  assert.equal(typeof s.type, 'string', `${donde}: type es una sola palabra`)
  if (s.description !== undefined) assert.ok(s.description.length >= 1 && s.description.length <= 200 && !INVISIBLE.test(s.description), `${donde}.description`)
  if (s.type === 'object') {
    const props = s.properties || {}
    assert.ok(Object.keys(props).length <= 32, `${donde}: hasta 32 propiedades`)
    for (const r of s.required || []) assert.ok(r in props, `${donde}: required «${r}» está en properties`)
    let hondo = 1
    for (const [k, v] of Object.entries(props)) {
      assert.match(k, /^[A-Za-z][A-Za-z0-9_]{0,39}$/, `${donde}.${k}: nombre de propiedad`)
      hondo = Math.max(hondo, 1 + nodo(v, `${donde}.${k}`, salida))
    }
    return hondo
  }
  if (s.type === 'string') {
    assert.ok(Number.isInteger(s.maxLength) && s.maxLength >= 1 && s.maxLength <= 4000, `${donde}: maxLength de 1 a 4,000`)
    if (s.enum) {
      assert.ok(s.enum.length >= 1 && s.enum.length <= 50 && new Set(s.enum).size === s.enum.length, `${donde}: enum`)
      for (const v of s.enum) assert.ok(/^[A-Za-z0-9 ._-]{1,64}$/.test(v) && v.length <= s.maxLength, `${donde}: valor «${v}»`)
      assert.ok(!s.format, `${donde}: format no va con enum`)
    }
    if (s.format) assert.equal(s.format, salida ? 'deska-file' : 'deska-image', `${donde}: format`)
    return 1
  }
  if (s.type === 'array') {
    assert.ok(Number.isInteger(s.maxItems) && s.maxItems >= 1 && s.maxItems <= 100, `${donde}: maxItems de 1 a 100`)
    return 1 + nodo(s.items, `${donde}[]`, salida)
  }
  assert.ok(['number', 'integer', 'boolean'].includes(s.type), `${donde}: tipo «${s.type}»`)
  return 1
}

test('lo que pide un panel con acciones: el permiso agent, sdk 8 y textos dentro de sus topes', () => {
  assert.ok(panel.permissions.includes('agent') && panel.agent, 'el permiso agent y el objeto agent van juntos')
  assert.ok(panel.sdk >= 8, 'agent.summary pide "sdk": 8')
  assert.ok(panel.description.length <= 140, `description: ${panel.description.length} de 140`)
  assert.doesNotMatch(panel.name, /deska|dex/i, 'el nombre no se confunde con Deska')
  const { summary, actions } = panel.agent
  assert.deepEqual(Object.keys(panel.agent).sort(), ['actions', 'summary'])
  assert.ok(summary.trim().length >= 1 && summary.trim().length <= 200 && !INVISIBLE.test(summary), `summary: ${summary.length} de 200`)
  assert.ok(actions.length >= 1 && actions.length <= 16)
})

test('cada acción: nombre, descripción de hasta 300, read con output y write sin él, esquemas de hasta 4 niveles', () => {
  const nombres = new Set()
  for (const a of panel.agent.actions) {
    assert.deepEqual(Object.keys(a).filter((k) => !['name', 'description', 'kind', 'input', 'output'].includes(k)), [], `${a.name}: campos de más`)
    assert.match(a.name, /^[a-z][a-z0-9_]{0,39}$/)
    assert.ok(!nombres.has(a.name), `${a.name} repetida`)
    nombres.add(a.name)
    assert.ok(a.description.length >= 1 && a.description.length <= 300 && !INVISIBLE.test(a.description), `${a.name}: ${a.description.length} de 300`)
    assert.ok(['read', 'write'].includes(a.kind))
    assert.equal(a.input.type, 'object')
    assert.ok(nodo(a.input, `${a.name}.input`, false) <= 4, `${a.name}.input: hasta 4 niveles`)
    if (a.kind === 'read') {
      assert.equal(a.output.type, 'object', `${a.name}: un read lleva output`)
      assert.ok(nodo(a.output, `${a.name}.output`, true) <= 4, `${a.name}.output: hasta 4 niveles`)
    } else assert.ok(!('output' in a), `${a.name}: un write no lleva output`)
  }
  assert.deepEqual([...nombres], ['armar_cartel', 'ver_cartel'])
})

test('«Try an action» puede llenar armar_cartel: sin objetos dentro de listas', () => {
  // Su formulario llena textos, una opción de un enum, números y listas de textos o números (panel-mcp, «Try an action»).
  for (const [k, v] of Object.entries(panel.agent.actions[0].input.properties)) {
    if (v.type === 'array') assert.ok(['string', 'number'].includes(v.items.type), `${k}: lista de textos o números`)
    else assert.notEqual(v.type, 'object', `${k}: sin objetos anidados`)
  }
})

test('el sandbox: sin red, sin código armado con texto y sin scripts de fuera', () => {
  const html = leer('../index.html')
  for (const src of [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1])) {
    assert.ok(src === '/__deska/sdk.js' || !/^[a-z]+:|^\/\//i.test(src), `script local: ${src}`)
  }
  for (const archivo of ['../app.js', '../acciones.mjs', '../cartel.mjs', '../comun.mjs', '../vendor/qrcode.mjs', '../vendor/jsQR.js']) {
    const s = leer(archivo)
    assert.doesNotMatch(s, /\beval\(|\bnew Function\b/, `${archivo}: sin eval ni new Function`)
    assert.doesNotMatch(s, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|openUrl/, `${archivo}: sin red ni enlaces`)
  }
})

test('la página escucha agent.action antes de deska.ready()', () => {
  const app = leer('../app.js')
  const escucha = app.indexOf("deska.on('agent.action'")
  assert.ok(escucha > 0 && escucha < app.indexOf('await deska.ready()'))
  assert.match(app, /deska\.agent\.respond\(callId, r\)/)
  assert.match(app, /if \(deska\.place === 'connector'\) return/, 'oculta, no pinta')
})
