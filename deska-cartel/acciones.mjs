// Las dos acciones del panel para los agentes de Deska (panel.json, agent.actions). Todo pasa en este equipo:
// el panel no declara network, así que no alcanza ningún sitio (deska.dev/docs/panel-mcp, «What a panel with an MCP
// may reach»). Lo que el navegador da (canvas, PNG, leer pixeles) llega de fuera, para probarlo en Node.
//
//   crearAcciones({ deska, QRCode, jsQR, lienzo, pixelesDe, alCambiar })
//     lienzo(ancho, alto) -> { ctx, aBlob(): Promise<Blob>, pixeles(): { data, width, height } }
//     pixelesDe(blob)     -> Promise<{ data, width, height }>   (lee la imagen guardada)
import { ANCHO, ALTO, validar, dibujar } from './cartel.mjs'
import { precioTexto } from './comun.mjs'

export const CLAVE = 'cartel'
const URL_MAX = 300 // el maxLength de url y qr_dice en panel.json

export function crearAcciones({ deska, QRCode, jsQR, lienzo, pixelesDe, alCambiar }) {
  const leerQr = (p) => {
    const r = jsQR(p.data, p.width, p.height)
    return r ? r.data : ''
  }

  // armar_cartel (write): dibuja, guarda el PNG en deska.files y el resumen en deska.storage. Solo el último cartel:
  // el anterior se borra, así el panel no junta archivos.
  async function armar(entrada) {
    const d = validar(entrada)
    if (!d) return { ok: false, error: 'invalid' }
    const modulos = QRCode.create(d.url, { errorCorrectionLevel: 'M' }).modules
    const l = lienzo(ANCHO, ALTO)
    const { precios } = dibujar(l.ctx, d, modulos)
    const qrDice = leerQr(l.pixeles()) // lo que dice el QR ya dibujado, no el texto que llegó
    const guardado = await deska.files.put(await l.aBlob())
    const antes = await deska.storage.get(CLAVE)
    // Los productos que salen en el cartel, en texto, para el agente que no ve la imagen.
    const lista = d.productos.slice(0, precios).map((p) => `${p.nombre} ${precioTexto(p.precio)}`)
    const cartel = {
      nombre: d.nombre, url: d.url, tipo: d.tipo, precios, lista, archivo: guardado.id,
      qr_coincide: qrDice === d.url, revision: ((antes && antes.revision) || 0) + 1, hecho: Date.now(),
    }
    await deska.storage.set(CLAVE, cartel)
    if (antes && antes.archivo && antes.archivo !== guardado.id) await deska.files.remove(antes.archivo).catch(() => {})
    if (alCambiar) alCambiar(cartel)
    return { ok: true, revision: String(cartel.revision) }
  }

  // ver_cartel (read): vuelve a leer el QR en la imagen guardada, para que «qr_coincide» diga lo que hay en el PNG.
  async function ver() {
    const c = await deska.storage.get(CLAVE)
    const blob = c && c.archivo ? await deska.files.get(c.archivo) : null
    if (!blob) return { hay: false }
    const qrDice = leerQr(await pixelesDe(blob))
    return {
      hay: true, nombre: c.nombre, url: c.url, qr_dice: qrDice.slice(0, URL_MAX),
      qr_coincide: qrDice === c.url, precios: c.precios, imagen: c.archivo,
      // Un cartel armado antes de que existiera «lista» no la trae: mejor no decir nada que decir que no hay productos.
      ...(Array.isArray(c.lista) ? { lista: c.lista } : {}),
    }
  }

  return {
    async run(accion, entrada) {
      try {
        if (accion === 'armar_cartel') return await armar(entrada)
        if (accion === 'ver_cartel') return await ver()
      } catch (err) {
        console.warn(accion, err)
        if (accion === 'ver_cartel') return { hay: false }
      }
      return { ok: false, error: 'failed' }
    },
  }
}
