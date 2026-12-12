// Las acciones armar_cartel y ver_cartel en Node, con un SDK de Deska falso (storage y files en memoria) y un lienzo
// falso que pinta de verdad los rectángulos (el QR va módulo por módulo con fillRect) y anota los textos. El QR se lee
// con el mismo jsQR del panel, así la prueba ve si el QR dibujado lleva a la URL.
//
//   node --test deska-cartel/test/acciones.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import QRCode from '../vendor/qrcode.mjs'
import { crearAcciones, CLAVE } from '../acciones.mjs'
import { ANCHO, ALTO } from '../cartel.mjs'

const jsQR = createRequire(import.meta.url)('../vendor/jsQR.js')
const panel = JSON.parse(readFileSync(new URL('../panel.json', import.meta.url), 'utf8'))
const salida = panel.agent.actions.find((a) => a.name === 'ver_cartel').output

function gris(color) {
  const m = /^#([0-9a-f]{6})$/i.exec(color || '')
  if (!m) return 128
  const n = parseInt(m[1], 16)
  return Math.round(0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255))
}

// Un lienzo que solo rellena rectángulos (lo demás lo anota), con la forma que el panel espera de lienzo().
function lienzoFalso(textos) {
  return (ancho, alto) => {
    const data = new Uint8ClampedArray(ancho * alto * 4)
    const ctx = {
      fillStyle: '#000000', strokeStyle: '#000000', font: '10px sans-serif', lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic',
      fillRect(x, y, w, h) {
        const g = gris(this.fillStyle)
        for (let j = Math.max(0, Math.round(y)); j < Math.min(alto, Math.round(y + h)); j++) {
          for (let i = Math.max(0, Math.round(x)); i < Math.min(ancho, Math.round(x + w)); i++) {
            const k = (j * ancho + i) * 4
            data[k] = data[k + 1] = data[k + 2] = g
            data[k + 3] = 255
          }
        }
      },
      fillText(t, x, y) { textos.push({ t, x, y, font: this.font }) },
      measureText(t) { return { width: t.length * Number(/(\d+)px/.exec(this.font)[1]) * 0.55 } },
      strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, setLineDash() {},
    }
    const pixeles = () => ({ data, width: ancho, height: alto })
    return { ctx, pixeles, aBlob: async () => ({ type: 'image/png', size: data.length, pixeles: pixeles() }) }
  }
}

function deskaFalso() {
  const guardado = new Map()
  const archivos = new Map()
  let n = 0
  return {
    guardado, archivos,
    storage: { get: async (k) => (guardado.has(k) ? structuredClone(guardado.get(k)) : null), set: async (k, v) => { guardado.set(k, structuredClone(v)); return true } },
    files: {
      put: async (blob) => { const id = `f${++n}`; archivos.set(id, blob); return { id, type: blob.type, size: blob.size, createdAt: Date.now() } },
      get: async (id) => archivos.get(id) || null,
      remove: async (id) => { archivos.delete(id); return true },
    },
  }
}

function montar() {
  const deska = deskaFalso()
  const textos = []
  const acciones = crearAcciones({ deska, QRCode, jsQR, lienzo: lienzoFalso(textos), pixelesDe: async (b) => b.pixeles })
  return { deska, textos, run: (a, i) => acciones.run(a, i) }
}

const URL_DEMO = 'https://cuadrilla-demo-tamales.pages.dev/'
const TAMALES = {
  nombre: 'Tamales Doña Chayo', url: URL_DEMO, tipo: 'comida', whatsapp: '52 55 0000 0000',
  productos: ['Tamal verde de pollo', 'Tamal rojo de puerco', 'Tamal de rajas con queso', 'Tamal de dulce', 'Champurrado'],
  precios: [25, 25, 25, 22, 25],
}

// Lo que contesta un read tiene que pasar el output de panel.json, o Deska lo rechaza.
function cumpleSalida(r) {
  for (const k of salida.required) assert.ok(k in r, `falta ${k}`)
  for (const [k, v] of Object.entries(r)) {
    const s = salida.properties[k]
    assert.ok(s, `«${k}» no está en el output`)
    if (s.type === 'string') assert.ok(typeof v === 'string' && v.length <= s.maxLength, `${k}`)
    if (s.type === 'boolean') assert.equal(typeof v, 'boolean', k)
    if (s.type === 'integer') assert.ok(Number.isInteger(v) && v >= s.minimum && v <= s.maximum, k)
    if (s.type === 'array') {
      assert.ok(Array.isArray(v) && v.length <= s.maxItems, `${k}: hasta ${s.maxItems}`)
      for (const x of v) assert.ok(typeof x === 'string' && x.length <= s.items.maxLength, `${k}: «${x}»`)
    }
  }
}

test('ver_cartel sin cartel: hay es false', async () => {
  const { run } = montar()
  const r = await run('ver_cartel', {})
  assert.deepEqual(r, { hay: false })
  cumpleSalida(r)
})

test('armar_cartel dibuja el cartel de Tamales Doña Chayo y ver_cartel lee su QR en la imagen', async () => {
  const { deska, textos, run } = montar()
  assert.deepEqual(await run('armar_cartel', TAMALES), { ok: true, revision: '1' })
  assert.equal(deska.archivos.size, 1, 'un PNG en deska.files')
  const [id] = deska.archivos.keys()
  const blob = deska.archivos.get(id)
  assert.equal(blob.type, 'image/png')
  assert.equal(blob.pixeles.width, ANCHO)
  assert.equal(blob.pixeles.height, ALTO)
  const dichos = textos.map((x) => x.t)
  // El nombre va grande y puede partirse en renglones, como en el cartel del encargo.
  assert.ok(dichos.slice(0, 3).join(' ').startsWith('Tamales Doña Chayo'), 'arriba, el nombre')
  for (const t of ['Escanea para pedir', 'cuadrilla-demo-tamales.pages.dev', 'Tamal verde de pollo', 'Tamal de rajas con queso', '$25', 'y 2 más en la página', 'WhatsApp ', '55 0000 0000']) {
    assert.ok(dichos.includes(t), `el cartel dice «${t}»`)
  }
  assert.ok(!dichos.includes('Tamal de dulce'), 'solo los 3 primeros precios')
  const r = await run('ver_cartel', {})
  assert.deepEqual(r, {
    hay: true, nombre: 'Tamales Doña Chayo', url: URL_DEMO, qr_dice: URL_DEMO, qr_coincide: true, precios: 3, imagen: id,
    lista: ['Tamal verde de pollo $25', 'Tamal rojo de puerco $25', 'Tamal de rajas con queso $25'],
  })
  cumpleSalida(r)
})

test('ver_cartel da en texto los productos y precios que salen en el cartel, para un agente que no ve la imagen', async () => {
  const { textos, run } = montar()
  const estetica = {
    nombre: 'Estética Lupita', url: 'https://cuadrilla-pruebas-estetica.pages.dev/', tipo: 'servicio', whatsapp: '52 55 0000 0000',
    productos: ['Corte de dama', 'Tinte', 'Uñas acrílicas'], precios: [180, 650, 250],
  }
  await run('armar_cartel', estetica)
  const r = await run('ver_cartel', {})
  assert.deepEqual(r.lista, ['Corte de dama $180', 'Tinte $650', 'Uñas acrílicas $250'])
  // Cada precio de la lista es el mismo texto que el cartel dibujó.
  const dichos = textos.map((x) => x.t)
  for (const p of ['$180', '$650', '$250']) assert.ok(dichos.includes(p), `el cartel dibuja ${p}`)
  assert.equal(r.lista.length, r.precios)
  cumpleSalida(r)
})

test('un cartel guardado antes de «lista» no la inventa: ver_cartel la omite', async () => {
  const { deska, run } = montar()
  await run('armar_cartel', TAMALES)
  const { lista, ...viejo } = deska.guardado.get(CLAVE)
  assert.equal(lista.length, 3)
  deska.guardado.set(CLAVE, viejo)
  const r = await run('ver_cartel', {})
  assert.ok(!('lista' in r), 'sin lista guardada, no hay lista')
  assert.equal(r.precios, 3)
  cumpleSalida(r)
})

test('ver_cartel dice lo que hay en la imagen, no lo que se guardó como texto', async () => {
  const { deska, run } = montar()
  await run('armar_cartel', TAMALES)
  const c = deska.guardado.get(CLAVE)
  deska.guardado.set(CLAVE, { ...c, url: 'https://otra-pagina.pages.dev/' })
  const r = await run('ver_cartel', {})
  assert.equal(r.qr_dice, URL_DEMO)
  assert.equal(r.qr_coincide, false)
})

test('un cartel nuevo reemplaza al anterior: un solo archivo y la revisión sube', async () => {
  const { deska, textos, run } = montar()
  await run('armar_cartel', TAMALES)
  textos.length = 0
  const estetica = { nombre: 'Estética Lupita', url: 'https://cuadrilla-pruebas-estetica.pages.dev/', tipo: 'servicio' }
  assert.deepEqual(await run('armar_cartel', estetica), { ok: true, revision: '2' })
  assert.equal(deska.archivos.size, 1)
  const dichos = textos.map((x) => x.t)
  assert.ok(dichos.includes('Escanea para agendar'), 'servicio: «Escanea para agendar»')
  assert.ok(!dichos.includes('WhatsApp '), 'sin WhatsApp, sin pie')
  const r = await run('ver_cartel', {})
  assert.equal(r.nombre, 'Estética Lupita')
  assert.equal(r.precios, 0)
  assert.deepEqual(r.lista, [])
  assert.equal(r.qr_coincide, true)
})

test('lo que el esquema no puede revisar se revisa aquí: contesta invalid sin tocar nada', async () => {
  const { deska, run } = montar()
  for (const [que, entrada] of [
    ['http sin s', { ...TAMALES, url: 'http://cuadrilla-demo-tamales.pages.dev/' }],
    ['sin host con punto', { ...TAMALES, url: 'https://localhost/' }],
    ['con usuario', { ...TAMALES, url: 'https://yo:clave@cuadrilla-demo-tamales.pages.dev/' }],
    ['nombre vacío', { ...TAMALES, nombre: '   ' }],
    ['productos y precios de distinto largo', { ...TAMALES, precios: [25] }],
    ['un producto sin nombre', { ...TAMALES, productos: ['', 'b', 'c', 'd', 'e'] }],
    ['un WhatsApp que no es número', { ...TAMALES, whatsapp: '123' }],
  ]) {
    assert.deepEqual(await run('armar_cartel', entrada), { ok: false, error: 'invalid' }, que)
  }
  assert.equal(deska.archivos.size, 0)
  assert.equal(deska.guardado.size, 0)
})

test('un fallo del panel contesta failed (write) o hay: false (read), nunca otra forma', async () => {
  const deska = deskaFalso()
  deska.files.put = async () => { throw Object.assign(new Error('lleno'), { code: 'storage_full' }) }
  const acciones = crearAcciones({ deska, QRCode, jsQR, lienzo: lienzoFalso([]), pixelesDe: async (b) => b.pixeles })
  const viejo = console.warn
  console.warn = () => {}
  try {
    assert.deepEqual(await acciones.run('armar_cartel', TAMALES), { ok: false, error: 'failed' })
    deska.storage.get = async () => { throw new Error('x') }
    assert.deepEqual(await acciones.run('ver_cartel', {}), { hay: false })
  } finally {
    console.warn = viejo
  }
})
