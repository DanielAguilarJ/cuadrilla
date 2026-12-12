#!/usr/bin/env node
// Puente local de Cuadrilla.
//
// Corre en la Mac junto a Cuadrilla. Cada pocos segundos le pregunta al relevo
// (cuadrilla-relevo, un Cloudflare Worker) si el panel de Deska pidió algo,
// lo hace con la API local de Cuadrilla (contrato v1) y sube al relevo el
// estado de los encargos. No abre ningún puerto hacia fuera: solo sale.
//
// También sirve una página solo en 127.0.0.1 con el código para emparejar el
// panel. Uso:
//
//   node puente/puente.mjs                  # arranca el puente
//   node puente/puente.mjs --crear-secreto  # crea el secreto del puente (una vez)
//
// Variables (todas opcionales):
//   RELEVO_URL              https://cuadrilla-relevo.worldbrain.workers.dev
//   CUADRILLA_API           http://127.0.0.1:5492   (la API local de Cuadrilla, app/backend/hooks.py)
//   PUENTE_SECRETO_ARCHIVO  ~/.cuadrilla/puente-secreto
//   PUENTE_PUERTO           8791                    (página local del código)
//   PUENTE_DATOS            ~/.cuadrilla            (pedidos ya hechos)
//   PUENTE_ABRIR            open en macOS           (con qué abrir la página del código; vacío: no la abre)

import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const RELEVO = (process.env.RELEVO_URL || 'https://cuadrilla-relevo.worldbrain.workers.dev').replace(/\/$/, '')
const API = (process.env.CUADRILLA_API || 'http://127.0.0.1:5492').replace(/\/$/, '')
const DATOS = process.env.PUENTE_DATOS || join(homedir(), '.cuadrilla')
const SECRETO_ARCHIVO = process.env.PUENTE_SECRETO_ARCHIVO || join(DATOS, 'puente-secreto')
const PUERTO = Number(process.env.PUENTE_PUERTO || 8791)
// shortcut: solo macOS trae `open`; en otro sistema la página no se abre sola y queda la dirección en la consola.
const ABRIR = process.env.PUENTE_ABRIR ?? (process.platform === 'darwin' ? 'open' : '')
const EMPAREJADO_ARCHIVO = join(DATOS, 'puente-emparejado')
const RAPIDO_MS = 2500
const MEDIO_MS = 5000
const LENTO_MS = 10000
const MAX_ENCARGOS = 15
const FINALES = new Set(['listo', 'fallo'])

if (process.argv.includes('--crear-secreto')) {
  if (existsSync(SECRETO_ARCHIVO)) {
    console.log(`Ya existe ${SECRETO_ARCHIVO}; no lo cambio.`)
  } else {
    mkdirSync(dirname(SECRETO_ARCHIVO), { recursive: true, mode: 0o700 })
    writeFileSync(SECRETO_ARCHIVO, randomBytes(32).toString('base64url'), { mode: 0o600 })
    console.log(`Secreto creado en ${SECRETO_ARCHIVO}. Súbelo al Worker una vez:`)
    console.log(`  cd relevo && npx wrangler secret put PUENTE_SECRETO < "${SECRETO_ARCHIVO}"`)
  }
  process.exit(0)
}

let secreto
try {
  secreto = readFileSync(SECRETO_ARCHIVO, 'utf8').trim()
} catch {
  console.error(`No encuentro el secreto del puente en ${SECRETO_ARCHIVO}.`)
  console.error('Créalo con: node puente/puente.mjs --crear-secreto')
  process.exit(1)
}

// --- estado del puente ---------------------------------------------------------

const HECHOS_ARCHIVO = join(DATOS, 'puente-hechos.json')
let hechos = {} // n del pedido -> resultado, para no repetir un encargo si el puente se reinicia
try { hechos = JSON.parse(readFileSync(HECHOS_ARCHIVO, 'utf8')) } catch {}
function guardarHechos() {
  const ultimos = Object.keys(hechos).map(Number).sort((a, b) => b - a).slice(0, 200)
  hechos = Object.fromEntries(ultimos.map((n) => [n, hechos[n]]))
  try {
    mkdirSync(DATOS, { recursive: true, mode: 0o700 })
    writeFileSync(HECHOS_ARCHIVO, JSON.stringify(hechos))
  } catch (err) {
    console.warn('[puente] no pude guardar los pedidos hechos:', err.message)
  }
}

const estado = {
  codigo: null,
  expira: null,
  codigoDesde: 0,
  relevo: { ok: false, mensaje: 'Sin conectar todavía', cuando: null },
  api: { ok: false, mensaje: 'Sin conectar todavía', cuando: null },
  ultimaSubida: null,
  apagado: false,
}
let pendientes = [] // resultados por reportar al relevo
let ultimoEspejo = '' // JSON del último espejo subido
const detallesFinales = new Map() // id -> detalle de un encargo ya terminado

// --- HTTP con tiempo límite ----------------------------------------------------

async function pedir(url, { metodo = 'GET', cuerpo, token, ms = 10000 } = {}) {
  const control = new AbortController()
  const reloj = setTimeout(() => control.abort(), ms)
  try {
    const res = await fetch(url, {
      method: metodo,
      signal: control.signal,
      headers: {
        ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    })
    const texto = await res.text()
    let datos = null
    try { datos = texto ? JSON.parse(texto) : null } catch { datos = { texto } }
    return { status: res.status, ok: res.ok, datos }
  } finally {
    clearTimeout(reloj)
  }
}

const alRelevo = (ruta, cuerpo) => pedir(RELEVO + ruta, { metodo: 'POST', cuerpo, token: secreto })

// --- leer Cuadrilla ------------------------------------------------------------

// Al relevo sube solo lo que el panel muestra (deska/app.js). Lo demás que dé la API
// (url_local, la vista del cartel, campos nuevos del núcleo) no sale de la Mac.
const soloCampos = (o, campos) => Object.fromEntries(campos.filter((k) => o && o[k] !== undefined).map((k) => [k, o[k]]))
// El WhatsApp de la persona no sale de la Mac (núcleo r6): del negocio solo suben tipo y nombre, y en los textos un
// número de 10 dígitos o más (la evidencia del botón de WhatsApp lo cita) queda en sus últimos 4.
// Solo en los textos: los ids y las fechas también son cifras. Igual que mcp/cuadrilla-mcp.mjs.
const TELEFONO = /\+?\(?\d(?:[\s().-]{0,2}\d){9,}/g
const tapar = (s) => (typeof s === 'string' ? s.replace(TELEFONO, (m) => '…' + m.replace(/\D/g, '').slice(-4)) : s)
// El nombre va tapado como los textos (si alguien escribió su número en él) y con el tope de 80 del contrato.
function negocioParaElPanel(n) {
  if (!n) return null
  const nombre = typeof n.nombre === 'string' && n.nombre.trim() ? tapar(n.nombre.trim()).slice(0, 80) : null
  if (!n.tipo && !nombre) return null
  return { ...(n.tipo ? { tipo: n.tipo } : {}), ...(nombre ? { nombre } : {}) }
}
function paraElPanel(d) {
  const e = d.entrega
  const negocio = negocioParaElPanel(d.negocio)
  return {
    ...soloCampos(d, ['id', 'texto', 'estado', 'rechazado', 'sin_cuota', 'creado', 'actualizado']),
    texto: tapar(d.texto),
    // Núcleo r9: el tipo (el panel dice citas o pedidos). Deska r11 (r9-impeccable N12, decisión del coordinador del
    // 11-dic, 17:00): también el nombre, que ya es público en su página, para que el panel diga para quién trabaja.
    // Los productos y el WhatsApp no salen.
    ...(negocio ? { negocio } : {}),
    tareas: (d.tareas || []).map((t) => ({ ...soloCampos(t, ['id', 'rol', 'titulo', 'estado', 'detalle', 'actualizado']), detalle: tapar(t.detalle) })),
    pregunta: d.pregunta ? { texto: tapar(d.pregunta.texto), opciones: (d.pregunta.opciones || []).map(tapar), ...(d.pregunta.de ? { de: d.pregunta.de } : {}) } : null,
    entrega: e ? {
      resumen: tapar(e.resumen),
      enlaces: (e.enlaces || []).map((x) => soloCampos(x, ['titulo', 'url'])),
      archivos: (e.archivos || []).filter((a) => a.tipo !== 'vista').map((a) => ({ ...soloCampos(a, ['titulo', 'url', 'tipo']), titulo: tapar(a.titulo) })),
      comprobante: (e.comprobante || []).map((c) => ({ ...soloCampos(c, ['prueba', 'resultado', 'evidencia']), evidencia: tapar(c.evidencia) })),
    } : null,
  }
}

async function leerEspejo() {
  const lista = await pedir(`${API}/api/encargos`)
  if (!lista.ok || !Array.isArray(lista.datos)) throw new Error(`GET /api/encargos respondió ${lista.status}`)
  const encargos = [...lista.datos].sort((a, b) => String(b.creado).localeCompare(String(a.creado))).slice(0, MAX_ENCARGOS)
    .map((e) => ({ ...soloCampos(e, ['id', 'texto', 'estado', 'creado']), texto: tapar(e.texto) }))
  const detalles = {}
  for (const e of encargos) {
    const guardado = detallesFinales.get(e.id)
    if (guardado && guardado.estado === e.estado) {
      detalles[e.id] = guardado
      continue
    }
    const d = await pedir(`${API}/api/encargos/${encodeURIComponent(e.id)}`)
    if (!d.ok || !d.datos) continue
    detalles[e.id] = paraElPanel(d.datos)
    if (FINALES.has(d.datos.estado)) detallesFinales.set(e.id, detalles[e.id])
  }
  return { encargos, detalles }
}

// --- hacer lo que pidió el panel -----------------------------------------------

async function hacer(pedido) {
  if (hechos[pedido.n]) return hechos[pedido.n]
  let r
  try {
    if (pedido.tipo === 'encargar') {
      const cuerpo = { texto: pedido.datos.texto }
      if (pedido.datos.whatsapp) cuerpo.whatsapp = pedido.datos.whatsapp
      const res = await pedir(`${API}/api/encargos`, { metodo: 'POST', cuerpo, ms: 30000 })
      r = res.status === 201 && res.datos && res.datos.id
        ? { n: pedido.n, ok: true, id: res.datos.id }
        : { n: pedido.n, ok: false, error: `Cuadrilla respondió ${res.status}` }
    } else if (pedido.tipo === 'responder') {
      const { id, respuesta } = pedido.datos
      const res = await pedir(`${API}/api/encargos/${encodeURIComponent(id)}/respuesta`, { metodo: 'POST', cuerpo: { respuesta }, ms: 30000 })
      r = res.ok ? { n: pedido.n, ok: true, id } : { n: pedido.n, ok: false, id, error: `Cuadrilla respondió ${res.status}` }
    } else {
      r = { n: pedido.n, ok: false, error: `Pedido desconocido: ${pedido.tipo}` }
    }
  } catch (err) {
    // Sin respuesta de Cuadrilla: no lo marcamos como hecho, se reintenta en la próxima vuelta.
    console.warn(`[puente] pedido ${pedido.n} sin hacer: ${err.message}`)
    return null
  }
  hechos[pedido.n] = r
  guardarHechos()
  console.log(`[puente] pedido ${pedido.n} (${pedido.tipo}) -> ${r.ok ? 'hecho' : r.error}`)
  return r
}

// --- la vuelta -----------------------------------------------------------------

async function vuelta() {
  let espejo = null
  try {
    const leido = await leerEspejo()
    estado.api = { ok: true, mensaje: `${leido.encargos.length} encargos`, cuando: new Date().toISOString() }
    const texto = JSON.stringify(leido)
    if (texto !== ultimoEspejo) espejo = leido
  } catch (err) {
    estado.api = { ok: false, mensaje: `No responde ${API}: ${err.message}`, cuando: new Date().toISOString() }
  }

  const enviados = pendientes
  const inicio = Date.now()
  let res
  try {
    res = await alRelevo('/v1/puente/sincronizar', { ...(espejo ? { espejo } : {}), resultados: enviados })
  } catch (err) {
    estado.relevo = { ok: false, mensaje: `Sin conexión con el relevo: ${err.message}`, cuando: new Date().toISOString() }
    return false
  }
  if (!res.ok) {
    estado.relevo = { ok: false, mensaje: `El relevo respondió ${res.status} ${res.datos && res.datos.error ? res.datos.error : ''}`, cuando: new Date().toISOString() }
    return false
  }
  estado.relevo = { ok: true, mensaje: 'Conectado', cuando: new Date().toISOString() }
  estado.apagado = Boolean(res.datos.apagado)
  // Solo si la vuelta empezó después de pedir el código: una respuesta vieja no borra uno nuevo.
  if (res.datos.codigoVigente === false && estado.codigo && estado.codigoDesde < inicio) {
    // Sin haber vencido: un panel lo usó (o se gastaron sus 5 intentos). Desde ahí el puente ya no abre la página al arrancar.
    if (new Date(estado.expira) > new Date()) marcarEmparejado()
    console.log('[puente] el código ya se usó o venció; pide uno nuevo en la página del puente')
    estado.codigo = null
    estado.expira = null
  }
  pendientes = pendientes.filter((r) => !enviados.includes(r))
  if (espejo) {
    ultimoEspejo = JSON.stringify(espejo)
    estado.ultimaSubida = new Date().toISOString()
  }

  const cola = Array.isArray(res.datos.cola) ? res.datos.cola : []
  // Un pedido solo puede venir de un panel emparejado (el relevo pide su token): también cuenta, para una Mac que
  // emparejó antes de que el puente guardara la marca.
  if (cola.length) marcarEmparejado()
  for (const pedido of cola) {
    const r = await hacer(pedido)
    if (r && !pendientes.some((p) => p.n === r.n)) pendientes.push(r)
  }
  const subido = ultimoEspejo ? JSON.parse(ultimoEspejo) : { detalles: {} }
  const estados = Object.values(subido.detalles).map((d) => d.estado)
  return {
    cambio: Boolean(espejo) || cola.length > 0,
    trabajando: estados.some((e) => !FINALES.has(e) && e !== 'necesita_tu_ayuda'),
    esperando: estados.includes('necesita_tu_ayuda'),
  }
}

let quietas = 0
async function ciclo() {
  let r = null
  try {
    r = await vuelta()
  } catch (err) {
    console.warn('[puente] vuelta fallida:', err.message)
  }
  quietas = r && r.cambio ? 0 : quietas + 1
  // Rápido mientras la cuadrilla trabaja o algo acaba de cambiar; mediano si el
  // jefe espera una respuesta (llega por el relevo); lento si no pasa nada.
  let espera = LENTO_MS
  if (pendientes.length) espera = 200
  else if ((r && r.trabajando) || quietas < 12) espera = RAPIDO_MS
  else if (r && r.esperando) espera = MEDIO_MS
  setTimeout(ciclo, espera)
}

async function nuevoCodigo() {
  const res = await alRelevo('/v1/puente/codigo', {})
  if (!res.ok) throw new Error(`El relevo respondió ${res.status}`)
  estado.codigo = res.datos.codigo
  estado.expira = res.datos.expira
  estado.codigoDesde = Date.now()
  console.log(`[puente] código para emparejar el panel: ${estado.codigo} (vence ${new Date(estado.expira).toLocaleTimeString('es-MX')})`)
  return res.datos
}

// r9-impeccable N1: la persona no escribe la dirección de la página del código. Mientras ningún panel se haya
// conectado desde esta Mac, el puente la abre él mismo en el navegador al arrancar. Sin shell: la URL va como argumento.
function marcarEmparejado() {
  if (existsSync(EMPAREJADO_ARCHIVO)) return
  try {
    mkdirSync(DATOS, { recursive: true, mode: 0o700 })
    writeFileSync(EMPAREJADO_ARCHIVO, new Date().toISOString())
  } catch (err) {
    console.warn('[puente] no pude guardar que el panel ya se conectó:', err.message)
  }
}
function abrirPagina() {
  if (!ABRIR || existsSync(EMPAREJADO_ARCHIVO)) return
  execFile(ABRIR, [`http://127.0.0.1:${PUERTO}/`], (err) => {
    if (err) console.warn('[puente] no pude abrir la página del código:', err.message)
  })
}

// --- página local (solo 127.0.0.1) ---------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// «4:40 a.m.» como la hora del panel. es-MX ya termina en punto con «a.m.»/«p.m.»: no se le pone otro (Deska r12).
function venceA(fecha) {
  const h = new Date(fecha).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
  return `Sirve una vez y vence a las ${h}${h.endsWith('.') ? '' : '.'}`
}

function pagina() {
  const vigente = estado.codigo && new Date(estado.expira) > new Date()
  const linea = (nombre, s) => `<li><b>${nombre}:</b> <span class="${s.ok ? 'ok' : 'mal'}">${esc(s.mensaje)}</span></li>`
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Conectar Cuadrilla con Deska</title>
<meta http-equiv="refresh" content="5">
<style>body{font:16px system-ui;margin:40px auto;max-width:560px;padding:0 20px;color:#222}
.codigo{font:600 44px ui-monospace,monospace;letter-spacing:4px;background:#f3efe6;padding:18px;border-radius:12px;text-align:center}
.ok{color:#17803d}.mal{color:#b3261e}button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #888;background:#fff}</style></head>
<body><h1>Conectar Cuadrilla con Deska</h1>
<p>Para conectar el panel de Deska, escribe este código en el panel:</p>
<p class="codigo">${vigente ? esc(estado.codigo) : '—'}</p>
<p>${vigente ? esc(venceA(estado.expira)) : 'No hay código vigente.'}</p>
<p><button id="nuevo" type="button">Pedir un código nuevo</button></p>
<script>document.getElementById('nuevo').onclick = async () => {
  const r = await fetch('/codigo', { method: 'POST', headers: { 'x-cuadrilla-local': '1' } })
  if (!r.ok) alert('No pude pedir el código (' + r.status + ').')
  location.reload()
}</script>
<ul>${linea('Relevo', estado.relevo)}${linea('Cuadrilla', estado.api)}
<li><b>Relevo encendido:</b> ${estado.apagado ? '<span class="mal">no</span>' : '<span class="ok">sí</span>'}</li></ul>
</body></html>`
}

const HOSTS = new Set([`127.0.0.1:${PUERTO}`, `localhost:${PUERTO}`])
const ORIGENES = new Set([`http://127.0.0.1:${PUERTO}`, `http://localhost:${PUERTO}`])

// Pedir un código nuevo invalida el que se muestra, así que solo vale desde esta
// misma página: un Origin propio (o Sec-Fetch-Site same-origin si no viene) y un
// encabezado propio, que un formulario de otra web no puede mandar sin preflight.
function deEstaPagina(req) {
  const origen = req.headers.origin
  const mismo = origen ? ORIGENES.has(origen) : req.headers['sec-fetch-site'] === 'same-origin'
  return mismo && req.headers['x-cuadrilla-local'] === '1'
}

const local = createServer(async (req, res) => {
  // Ninguna otra página puede mostrar esta dentro de un marco, tampoco en las respuestas de error.
  res.setHeader('content-security-policy', "frame-ancestors 'none'")
  res.setHeader('x-frame-options', 'DENY')
  // Solo esta Mac: el Host fijo frena que una página ajena lea el código por rebinding de DNS.
  if (!HOSTS.has(req.headers.host || '')) {
    res.writeHead(403).end()
    return
  }
  try {
    if (req.method === 'POST' && req.url === '/codigo') {
      if (!deEstaPagina(req)) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Pide el código desde la página del puente.')
        return
      }
      await nuevoCodigo()
      res.writeHead(204).end()
      return
    }
    if (req.method === 'GET' && req.url === '/codigo.json') {
      // Sin CORS a propósito: lo puede leer el servidor de Cuadrilla, no una página web.
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ codigo: estado.codigo, expira: estado.expira, relevo: estado.relevo, api: estado.api }))
      return
    }
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(pagina())
      return
    }
    res.writeHead(404).end()
  } catch (err) {
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end(`No pude pedir el código: ${err.message}`)
  }
})

local.listen(PUERTO, '127.0.0.1', async () => {
  console.log(`[puente] relevo ${RELEVO}`)
  console.log(`[puente] Cuadrilla ${API}`)
  console.log(`[puente] código en http://127.0.0.1:${PUERTO}/`)
  try {
    await nuevoCodigo()
    abrirPagina()
  } catch (err) {
    console.warn('[puente] sin código todavía:', err.message)
  }
  ciclo()
})
