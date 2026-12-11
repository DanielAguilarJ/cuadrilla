// Panel «Cuadrilla Cartel»: el cartel con QR de la página de un negocio, hecho en este equipo y sin internet.
// Lo arman y lo revisan los agentes de Deska con las acciones de panel.json; la persona lo ve, lo guarda o lo copia.
// Sin red: nada de fetch. La página puede arrancar oculta (deska.place === 'connector') solo para contestar.
import QRCode from './vendor/qrcode.mjs'
import { crearAcciones, CLAVE } from './acciones.mjs'

const $ = (id) => document.getElementById(id)
const jsQR = globalThis.jsQR // vendor/jsQR.js, cargado antes que este módulo

function lienzo(ancho, alto) {
  const c = document.createElement('canvas')
  c.width = ancho
  c.height = alto
  const ctx = c.getContext('2d', { willReadFrequently: true })
  return {
    ctx,
    aBlob: () => new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('toBlob'))), 'image/png')),
    pixeles: () => ctx.getImageData(0, 0, ancho, alto),
  }
}

async function pixelesDe(blob) {
  const bmp = await createImageBitmap(blob)
  const l = lienzo(bmp.width, bmp.height)
  l.ctx.drawImage(bmp, 0, 0)
  bmp.close()
  return l.pixeles()
}

const acciones = crearAcciones({ deska, QRCode, jsQR, lienzo, pixelesDe, alCambiar: () => pintar() })

// Antes de deska.ready(): la llamada que hizo arrancar la página oculta ya está esperando.
deska.on('agent.action', async ({ callId, action, input }) => {
  const r = await acciones.run(action, input)
  await deska.agent.respond(callId, r).catch((err) => console.warn(action, err.code))
})

// --- en pantalla ------------------------------------------------------------------

let urlImagen = null
let blobActual = null

function decir(t) {
  $('aviso').textContent = t
}

async function pintar() {
  if (deska.place === 'connector') return
  const c = await deska.storage.get(CLAVE)
  const blob = c && c.archivo ? await deska.files.get(c.archivo) : null
  $('vacio').hidden = !!blob
  $('cartel').hidden = !blob
  if (urlImagen) URL.revokeObjectURL(urlImagen)
  urlImagen = null
  blobActual = blob
  if (!blob) return
  urlImagen = URL.createObjectURL(blob)
  $('imagen').src = urlImagen
  $('imagen').alt = `Cartel con QR de ${c.nombre}`
  $('nombre').textContent = c.nombre
  $('url').textContent = c.url
  $('qr').textContent = c.qr_coincide ? 'El QR lleva a esta página: lo leímos en la imagen.' : 'El QR no se pudo leer en la imagen.'
  $('qr').dataset.bien = c.qr_coincide ? 'si' : 'no'
  decir('')
}

$('b-guardar').addEventListener('click', async () => {
  if (!blobActual) return
  try {
    const ok = await deska.files.save(blobActual, `cartel-${$('nombre').textContent}`.slice(0, 100))
    decir(ok ? 'Guardado.' : '')
  } catch (err) {
    decir(err.code === 'not_focused' ? 'Toca el panel y vuelve a intentarlo.' : 'No se pudo guardar.')
  }
})

$('b-copiar').addEventListener('click', async () => {
  if (!blobActual) return
  try {
    await deska.clipboard.writeImage(blobActual)
    decir('Imagen copiada: pégala en WhatsApp o donde quieras.')
  } catch (err) {
    decir(err.code === 'not_focused' ? 'Toca el panel y vuelve a intentarlo.' : 'No se pudo copiar.')
  }
})

// Otra copia del panel (o la página oculta que contestó a un agente) guardó un cartel nuevo.
deska.on('storage', ({ key }) => {
  if (key === CLAVE) pintar()
})

await deska.ready()
// Como el panel cuadrilla (deska/app.js): Deska dice el modo en deska.theme.mode.
const ponerModo = () => {
  const modo = deska.theme && deska.theme.mode
  document.documentElement.dataset.modo = modo || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}
ponerModo()
deska.on('theme', ponerModo)
pintar()
