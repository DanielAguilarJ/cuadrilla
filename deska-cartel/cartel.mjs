// El cartel con QR, dibujado en un <canvas> del panel: sin red, sin Chrome y sin Playwright. Sigue el diseño de
// herramientas/cartel_qr/index.mjs (htmlCartel): hoja carta, marco, nombre, «Escanea para pedir», un QR de 3.8 in,
// hasta 3 precios con punteado, «y N más en la página» y el WhatsApp. No es el PDF del encargo: es un dibujo nuevo.
import { texto, leerPrecio, precioTexto, numeroWhatsapp, numeroLegible, palabras, TIPOS_NEGOCIO } from './comun.mjs'

export const ANCHO = 1275 // carta (8.5 × 11 in) a 150 puntos por pulgada
export const ALTO = 1650
export const PRECIOS_EN_CARTEL = 3
const PULGADA = 150
const PT = PULGADA / 72
// Colores del negocio, los mismos de la App (app/backend/web/estilos.css, --negocio): barro y rosa.
const COLOR = { comida: '#9A3B0C', servicio: '#9B1B5A' }
const TINTA = '#201C18'
const SUAVE = '#5C554C'
const LINEA = '#CFC7BA'
const SERIF = 'Georgia, "Times New Roman", serif'
const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

// Solo https, con host de verdad y sin usuario ni contraseña: el QR lleva a la página del negocio y a nada más.
export function esHttps(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.')
  } catch {
    return false
  }
}

// Lo que manda el agente, ya revisado por Deska con el esquema de panel.json. Aquí va lo que el esquema no puede
// decir (sin pattern): la URL, el WhatsApp y que productos y precios vengan en pares. null si algo no sirve.
export function validar(entrada) {
  const e = entrada || {}
  const nombre = texto(e.nombre)
  const url = texto(e.url)
  if (!nombre || !esHttps(url)) return null
  const nombres = Array.isArray(e.productos) ? e.productos.map(texto) : []
  const precios = Array.isArray(e.precios) ? e.precios : []
  if (nombres.length !== precios.length || nombres.some((n) => !n)) return null
  const productos = []
  for (let i = 0; i < nombres.length; i++) {
    const r = leerPrecio(precios[i])
    if (r.resultado !== 'ok') return null
    productos.push({ nombre: nombres[i], precio: r.precio })
  }
  let whatsapp = ''
  if (texto(e.whatsapp)) {
    try { whatsapp = numeroWhatsapp(e.whatsapp) } catch { return null }
  }
  const tipo = TIPOS_NEGOCIO.includes(e.tipo) ? e.tipo : 'comida'
  return { nombre, url, tipo, eslogan: texto(e.eslogan), whatsapp, productos }
}

// Parte un texto en renglones que caben en `ancho` con la letra que tiene ctx.
function renglones(ctx, t, ancho) {
  const salida = []
  let linea = ''
  for (const palabra of t.split(/\s+/).filter(Boolean)) {
    const prueba = linea ? `${linea} ${palabra}` : palabra
    if (linea && ctx.measureText(prueba).width > ancho) {
      salida.push(linea)
      linea = palabra
    } else linea = prueba
  }
  if (linea) salida.push(linea)
  return salida
}

// Recorta con «…» hasta que quepa.
function recortar(ctx, t, ancho) {
  if (ctx.measureText(t).width <= ancho) return t
  let s = t
  while (s.length > 1 && ctx.measureText(s + '…').width > ancho) s = s.slice(0, -1)
  return s.trimEnd() + '…'
}

// dibujar(ctx, datos, modulos): datos sale de validar(); modulos es la matriz del QR (QRCode.create(url).modules,
// con size y get(fila, columna)). Devuelve dónde quedó el QR, para las pruebas.
export function dibujar(ctx, d, modulos) {
  const w = palabras(d)
  const color = COLOR[d.tipo] || COLOR.comida
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, ANCHO, ALTO)

  // Marco a 0.4 in del borde, de 5 pt, en el color del negocio.
  const borde = Math.round(5 * PT)
  const m = Math.round(0.4 * PULGADA)
  ctx.strokeStyle = color
  ctx.lineWidth = borde
  ctx.strokeRect(m + borde / 2, m + borde / 2, ANCHO - 2 * m - borde, ALTO - 2 * m - borde)
  const izq = m + borde + Math.round(0.45 * PULGADA)
  const ancho = ANCHO - 2 * izq
  const centro = ANCHO / 2
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  // Arriba: el nombre (de 60 a 40 pt según lo largo, como htmlCartel; más chico si pasa de 3 renglones) y el eslogan.
  const largo = Math.max(...d.nombre.split(/\s+/).map((x) => x.length), Math.ceil(d.nombre.length / 2))
  let tam = (largo > 16 ? 40 : largo > 11 ? 50 : 60) * PT
  let lineas
  for (;;) {
    ctx.font = `700 ${Math.round(tam)}px ${SERIF}`
    lineas = renglones(ctx, d.nombre, ancho)
    if (lineas.length <= 3 || tam <= 28 * PT) break
    tam -= 4 * PT
  }
  lineas = lineas.slice(0, 3).map((l) => recortar(ctx, l, ancho))
  let y = m + borde + Math.round(0.3 * PULGADA)
  ctx.fillStyle = TINTA
  for (const l of lineas) {
    y += tam
    ctx.fillText(l, centro, y)
  }
  if (d.eslogan) {
    const t = 20 * PT
    ctx.font = `italic 400 ${Math.round(t)}px ${SERIF}`
    y += 0.16 * PULGADA
    for (const l of renglones(ctx, d.eslogan, ancho).slice(0, 2)) {
      y += t * 1.2
      ctx.fillText(recortar(ctx, l, ancho), centro, y)
    }
  }
  const arriba = y

  // Abajo: el WhatsApp sobre una raya, si lo dio.
  const abajo = ALTO - m - borde - Math.round(0.28 * PULGADA)
  let pie = abajo
  if (d.whatsapp) {
    const grande = 28 * PT
    pie = abajo - grande - 0.14 * PULGADA
    ctx.strokeStyle = LINEA
    ctx.lineWidth = Math.max(2, Math.round(PT))
    ctx.beginPath()
    ctx.moveTo(izq, pie)
    ctx.lineTo(ANCHO - izq, pie)
    ctx.stroke()
    const etiqueta = 'WhatsApp '
    ctx.font = `700 ${Math.round(grande)}px ${SANS}`
    const numero = numeroLegible(d.whatsapp)
    const anchoNumero = ctx.measureText(numero).width
    ctx.font = `400 ${Math.round(16 * PT)}px ${SANS}`
    const anchoEtiqueta = ctx.measureText(etiqueta).width
    const x0 = centro - (anchoEtiqueta + anchoNumero) / 2
    ctx.textAlign = 'left'
    ctx.fillStyle = SUAVE
    ctx.fillText(etiqueta, x0, abajo)
    ctx.font = `700 ${Math.round(grande)}px ${SANS}`
    ctx.fillStyle = TINTA
    ctx.fillText(numero, x0 + anchoEtiqueta, abajo)
    ctx.textAlign = 'center'
  }

  // En medio: el llamado, el QR, la dirección corta y hasta 3 precios, con el aire repartido.
  const llamado = 34 * PT
  const lado = Math.round(3.8 * PULGADA)
  const n = modulos.size + 6 // margen de 3 módulos, como cartel_qr (margin: 3)
  const px = Math.floor(lado / n)
  const qr = px * n
  const url = 12 * PT
  const precio = 26 * PT
  const lista = d.productos.slice(0, PRECIOS_EN_CARTEL)
  const resto = d.productos.length - lista.length
  const mas = resto > 0 ? 14 * PT * 1.4 : 0
  const alto = llamado + 0.02 * PULGADA + qr + url * 1.6 + lista.length * precio * 1.2 + mas
  const aire = Math.max(0, (pie - arriba - alto) / (lista.length ? 3 : 2))
  y = arriba + aire + llamado
  ctx.font = `700 ${Math.round(llamado)}px ${SERIF}`
  ctx.fillStyle = TINTA
  ctx.fillText(w.llamadoCartel, centro, y)

  // El QR, módulo por módulo, en negro sobre blanco y en píxeles enteros para que se lea nítido.
  const qx = Math.round(centro - qr / 2)
  const qy = Math.round(y + 0.02 * PULGADA + llamado * 0.25)
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(qx, qy, qr, qr)
  ctx.fillStyle = '#000000'
  for (let f = 0; f < modulos.size; f++) {
    for (let c = 0; c < modulos.size; c++) {
      if (modulos.get(f, c)) ctx.fillRect(qx + (c + 3) * px, qy + (f + 3) * px, px, px)
    }
  }
  y = qy + qr + url
  ctx.font = `400 ${Math.round(url)}px ${SANS}`
  ctx.fillStyle = SUAVE
  ctx.fillText(recortar(ctx, d.url.replace(/^https:\/\//, '').replace(/\/$/, ''), ancho), centro, y)

  if (lista.length) {
    y += aire
    const anchoLista = Math.min(ancho, Math.round(6.2 * PULGADA))
    const x0 = centro - anchoLista / 2
    const x1 = centro + anchoLista / 2
    for (const p of lista) {
      y += precio * 1.2
      const valor = precioTexto(p.precio)
      ctx.font = `700 ${Math.round(precio)}px ${SANS}`
      const anchoValor = ctx.measureText(valor).width
      ctx.font = `400 ${Math.round(precio)}px ${SANS}`
      const nombre = recortar(ctx, p.nombre, anchoLista - anchoValor - 0.4 * PULGADA)
      const anchoNombre = ctx.measureText(nombre).width
      ctx.textAlign = 'left'
      ctx.fillStyle = TINTA
      ctx.fillText(nombre, x0, y)
      // El punteado une el nombre con su precio.
      ctx.strokeStyle = SUAVE
      ctx.lineWidth = Math.max(2, Math.round(1.4 * PT))
      ctx.setLineDash([3, 7])
      ctx.beginPath()
      ctx.moveTo(x0 + anchoNombre + 0.1 * PULGADA, y - 4)
      ctx.lineTo(x1 - anchoValor - 0.1 * PULGADA, y - 4)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.textAlign = 'right'
      ctx.font = `700 ${Math.round(precio)}px ${SANS}`
      ctx.fillStyle = color
      ctx.fillText(valor, x1, y)
    }
    ctx.textAlign = 'center'
    if (resto > 0) {
      y += 14 * PT * 1.4
      ctx.font = `400 ${Math.round(14 * PT)}px ${SANS}`
      ctx.fillStyle = SUAVE
      ctx.fillText(`y ${resto} más en la página`, centro, y)
    }
  }
  return { qr: { x: qx, y: qy, lado: qr, modulo: px }, precios: lista.length }
}
