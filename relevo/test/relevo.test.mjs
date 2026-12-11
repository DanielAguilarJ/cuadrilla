// Pruebas del relevo sin Cloudflare: el Worker y su Durable Object con un
// almacén en memoria. No toca el Worker publicado.
//
//   node --test relevo/test/relevo.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker, { Relevo } from '../src/index.js'

// timingSafeEqual es de Cloudflare; Node no lo trae.
if (!crypto.subtle.timingSafeEqual) {
  crypto.subtle.timingSafeEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
}

class Almacen {
  constructor() { this.m = new Map(); this.alarma = null }
  async get(k) { return structuredClone(this.m.get(k)) }
  async put(k, v) {
    if (typeof k === 'object') for (const [a, b] of Object.entries(k)) this.m.set(a, structuredClone(b))
    else this.m.set(k, structuredClone(v))
  }
  async delete(k) { return this.m.delete(k) }
  async getAlarm() { return this.alarma }
  async setAlarm(t) { this.alarma = Number(t) }
}

const SECRETO = 'secreto-solo-de-prueba'

function montar(vars = {}) {
  const almacen = new Almacen()
  const env = { ENCENDIDO: 'si', TOPE_ENCARGOS_HORA: '2', PUENTE_SECRETO: SECRETO, ...vars }
  const relevo = new Relevo({ storage: almacen }, env)
  env.RELEVO = { idFromName: () => 'principal', get: () => relevo }
  const llamar = (ruta, { metodo = 'GET', cuerpo, token, origen, tipo = 'application/json' } = {}) => {
    const headers = {}
    if (cuerpo !== undefined) headers['content-type'] = tipo
    if (token) headers.authorization = `Bearer ${token}`
    if (origen !== undefined) headers.origin = origen
    const body = cuerpo === undefined ? undefined : typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)
    return worker.fetch(new Request(`https://relevo.test${ruta}`, { method: metodo, headers, body }), env)
  }
  const emparejar = async () => {
    const { codigo } = await (await llamar('/v1/puente/codigo', { metodo: 'POST', cuerpo: {}, token: SECRETO })).json()
    const { token } = await (await llamar('/v1/emparejar', { metodo: 'POST', cuerpo: { codigo }, origen: 'null' })).json()
    return token
  }
  return { almacen, relevo, llamar, emparejar }
}

test('una web cualquiera recibe 403 sin CORS y no gasta intentos del código', async () => {
  const { almacen, llamar } = montar()
  await llamar('/v1/puente/codigo', { metodo: 'POST', cuerpo: {}, token: SECRETO })
  const pre = await llamar('/v1/emparejar', { metodo: 'OPTIONS', origen: 'https://evil.example' })
  assert.equal(pre.status, 403)
  assert.equal(pre.headers.get('access-control-allow-origin'), null)
  const form = await llamar('/v1/emparejar', { metodo: 'POST', cuerpo: 'codigo=AAAA-AAAA', tipo: 'text/plain', origen: 'https://evil.example' })
  assert.equal(form.status, 403)
  assert.equal((await almacen.get('codigo')).intentos, 0)
})

test('el panel de Deska (Origin: null) y la vista previa en localhost sí pasan', async () => {
  const { llamar } = montar()
  for (const origen of ['null', 'http://localhost:5173', 'http://127.0.0.1:4173']) {
    const pre = await llamar('/v1/estado', { metodo: 'OPTIONS', origen })
    assert.equal(pre.status, 204, origen)
    assert.equal(pre.headers.get('access-control-allow-origin'), '*', origen)
    assert.equal(pre.headers.get('vary'), 'Origin')
  }
  const sinToken = await llamar('/v1/estado', { origen: 'null' })
  assert.equal(sinToken.status, 401)
})

test('los errores del código mandan a la página «Conectar Cuadrilla con Deska», no al puente', async () => {
  // Núcleo r11 (deska-r8 D-F7): la página del puente se llama así ahora (puente/puente.mjs, pagina()).
  const { llamar } = montar()
  const vencido = await llamar('/v1/emparejar', { metodo: 'POST', cuerpo: { codigo: 'AAAA-AAAA' }, origen: 'null' })
  assert.equal(vencido.status, 410)
  await llamar('/v1/puente/codigo', { metodo: 'POST', cuerpo: {}, token: SECRETO })
  const mal = await llamar('/v1/emparejar', { metodo: 'POST', cuerpo: { codigo: 'ZZZZ-ZZZZ' }, origen: 'null' })
  assert.equal(mal.status, 403)
  for (const r of [await vencido.json(), await mal.json()]) {
    assert.match(r.mensaje, /en la página «Conectar Cuadrilla con Deska»\.$/, r.error)
    assert.doesNotMatch(r.mensaje, /puente/i, r.error)
  }
})

test('el tope de encargos por hora es por panel, no global', async () => {
  const { llamar, emparejar } = montar({ TOPE_ENCARGOS_HORA: '2' })
  const a = await emparejar()
  const b = await emparejar()
  const pedir = (token) => llamar('/v1/encargos', { metodo: 'POST', cuerpo: { texto: 'Quiero vender tamales' }, token, origen: 'null' })
  assert.equal((await pedir(a)).status, 202)
  assert.equal((await pedir(a)).status, 202)
  const tercero = await pedir(a)
  assert.equal(tercero.status, 429)
  assert.match((await tercero.json()).mensaje, /desde este panel/)
  assert.equal((await pedir(b)).status, 202, 'el otro panel sigue pudiendo pedir')
})

test('un pedido hecho ya no guarda el WhatsApp, y un pedido nuevo programa la limpieza', async () => {
  const { almacen, llamar, emparejar } = montar()
  const token = await emparejar()
  assert.equal(await almacen.getAlarm(), null)
  await llamar('/v1/encargos', { metodo: 'POST', cuerpo: { texto: 'Quiero vender tamales', whatsapp: '55 0000 0000' }, token, origen: 'null' })
  assert.ok((await almacen.getAlarm()) > Date.now(), 'hay alarma de limpieza')
  const sync = await llamar('/v1/puente/sincronizar', { metodo: 'POST', cuerpo: { resultados: [{ n: 1, ok: true, id: 'enc_1' }] }, token: SECRETO })
  assert.equal(sync.status, 200)
  const [p] = await almacen.get('pedidos')
  assert.equal(p.estado, 'hecho')
  assert.deepEqual(p.datos, { texto: 'Quiero vender tamales' })
})

test('la limpieza borra pedidos de más de 24 h y el espejo si el puente no vino en 24 h', async () => {
  const { almacen, relevo } = montar()
  const hace = (h) => Date.now() - h * 3600 * 1000
  await almacen.put('pedidos', [
    { n: 1, tipo: 'encargar', datos: { texto: 'viejo' }, estado: 'hecho', creado: new Date(hace(25)).toISOString() },
    { n: 2, tipo: 'encargar', datos: { texto: 'nuevo' }, estado: 'hecho', creado: new Date(hace(1)).toISOString() },
  ])
  await almacen.put('espejo', { encargos: [{ id: 'enc_1' }], detalles: {}, actualizado: new Date(hace(30)).toISOString() })
  await almacen.put('puenteVisto', hace(2))
  await relevo.alarm()
  assert.deepEqual((await almacen.get('pedidos')).map((p) => p.n), [2])
  assert.ok(await almacen.get('espejo'), 'con el puente visto hace 2 h, el espejo sigue')
  assert.ok((await almacen.getAlarm()) > Date.now(), 'queda otra limpieza programada')

  await almacen.put('puenteVisto', hace(25))
  await almacen.put('pedidos', [])
  almacen.alarma = null
  await relevo.alarm()
  assert.equal(await almacen.get('espejo'), undefined, 'con el puente sin venir 25 h, el espejo se borra')
  assert.equal(await almacen.getAlarm(), null, 'sin nada guardado no queda alarma')
})
