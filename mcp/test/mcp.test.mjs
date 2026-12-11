// Prueba del MCP contra el servidor falso: node --test mcp/test/mcp.test.mjs
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const raiz = fileURLToPath(new URL('../../', import.meta.url))
const PUERTO = 8795
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
let falso, mcp, lineas, n = 0
const esperando = new Map()

before(async () => {
  falso = spawn(process.execPath, ['puente/servidor-falso.mjs'], { cwd: raiz, env: { ...process.env, FALSO_PUERTO: String(PUERTO), FALSO_PASO_MS: '80' } })
  await new Promise((ok) => falso.stdout.once('data', ok))
  mcp = spawn(process.execPath, ['mcp/cuadrilla-mcp.mjs'], { cwd: raiz, env: { ...process.env, CUADRILLA_API: `http://127.0.0.1:${PUERTO}` } })
  lineas = createInterface({ input: mcp.stdout })
  lineas.on('line', (l) => {
    const m = JSON.parse(l)
    esperando.get(m.id)?.(m)
    esperando.delete(m.id)
  })
})

after(() => {
  mcp.stdin.end()
  falso.kill()
})

function llamar(method, params) {
  const id = ++n
  return new Promise((ok) => {
    esperando.set(id, ok)
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
}
const herramienta = async (name, args) => (await llamar('tools/call', { name, arguments: args })).result

test('initialize y tools/list dan las 3 acciones', async () => {
  const ini = await llamar('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '0' } })
  assert.equal(ini.result.protocolVersion, '2025-06-18')
  assert.equal(ini.result.serverInfo.name, 'cuadrilla-mcp')
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  const lista = await llamar('tools/list', {})
  assert.deepEqual(lista.result.tools.map((t) => t.name), ['encargar', 'ver_estado', 'ver_entrega'])
})

test('una versión desconocida recibe la más nueva', async () => {
  const ini = await llamar('initialize', { protocolVersion: '1999-01-01', capabilities: {} })
  assert.equal(ini.result.protocolVersion, '2025-06-18')
})

test('encargar, ver_estado y ver_entrega contra el servidor falso', async () => {
  const r = await herramienta('encargar', { texto: 'Quiero vender mis tamales en línea', whatsapp: '55 1234 5678' })
  assert.equal(r.isError, undefined)
  const id = r.content[0].text.match(/Encargo (enc_[a-f0-9]+)/)[1]

  const temprano = await herramienta('ver_entrega', { id })
  assert.match(temprano.content[0].text, /todavía no tiene entrega/)

  const lista = await herramienta('ver_estado', {})
  assert.match(lista.content[0].text, new RegExp(id))

  let estado
  for (let i = 0; i < 60; i++) {
    estado = await herramienta('ver_estado', { id })
    if (/La entrega está lista/.test(estado.content[0].text)) break
    await dormir(100)
  }
  assert.match(estado.content[0].text, /revisor/)
  assert.match(estado.content[0].text, /La entrega está lista/)

  const entrega = await herramienta('ver_entrega', { id })
  assert.match(entrega.content[0].text, /6 de 6 pruebas bien/)
  const json = JSON.parse(entrega.content[0].text.slice(entrega.content[0].text.indexOf('{')))
  assert.ok(json.entrega.enlaces[0].url.startsWith('https://'))
})

test('el WhatsApp de la persona no sale por el conector', async () => {
  const r = await herramienta('encargar', { texto: 'Quiero vender mis tamales en línea. Mi WhatsApp es 55 8765 4321', whatsapp: '55 8765 4321' })
  const id = r.content[0].text.match(/Encargo (enc_[a-f0-9]+)/)[1]
  let estado
  for (let i = 0; i < 60; i++) {
    estado = await herramienta('ver_estado', { id })
    if (/La entrega está lista/.test(estado.content[0].text)) break
    await dormir(100)
  }
  const entrega = await herramienta('ver_entrega', { id })
  const json = JSON.parse(estado.content[0].text.slice(estado.content[0].text.indexOf('{')))
  // Control: el negocio sí llega, sin su número.
  assert.equal(json.negocio.nombre, 'Tamales Doña Chayo')
  assert.equal(json.negocio.whatsapp, undefined)
  for (const salida of [r, estado, entrega]) {
    const t = JSON.stringify(salida)
    for (const forma of ['5587654321', '55 8765 4321', '8765 4321', '87654321']) assert.ok(!t.includes(forma), `«${forma}» salió por el conector`)
  }
  assert.match(JSON.stringify(entrega), /…4321/)
})

test('ver_estado muestra la pregunta del jefe', async () => {
  const r = await herramienta('encargar', { texto: 'Quiero vender pan en línea' })
  const id = r.content[0].text.match(/Encargo (enc_[a-f0-9]+)/)[1]
  let estado
  for (let i = 0; i < 40; i++) {
    estado = await herramienta('ver_estado', { id })
    if (/El jefe pregunta/.test(estado.content[0].text)) break
    await dormir(100)
  }
  assert.match(estado.content[0].text, /WhatsApp/)
})

test('los errores llegan como isError, sin tumbar el servidor', async () => {
  assert.equal((await herramienta('ver_entrega', { id: 'no-existe' })).isError, true)
  assert.equal((await herramienta('ver_entrega', {})).isError, true)
  assert.equal((await herramienta('encargar', { texto: 'x' })).isError, true)
  assert.equal((await herramienta('ver_estado', { id: '../etc' })).isError, true)
  const desconocida = await llamar('tools/call', { name: 'borrar_todo', arguments: {} })
  assert.equal(desconocida.error.code, -32602)
  const metodo = await llamar('resources/list', {})
  assert.equal(metodo.error.code, -32601)
  assert.equal((await llamar('ping', {})).result && true, true)
})
