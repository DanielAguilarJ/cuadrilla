// cuadrilla-relevo: el relevo HTTPS entre el panel de Deska y el puente local.
//
// El panel no puede hablar con localhost, y la Mac no acepta conexiones de
// fuera. Este Worker solo guarda dos cosas en un Durable Object:
//   - la cola de pedidos del panel (encargar, responder), que el puente recoge;
//   - el espejo del estado de los encargos, que el puente sube y el panel lee.
// No reenvía peticiones a ningún otro sitio: no es un proxy.

// Quién puede llamar desde un navegador. Un panel de Deska corre en un marco de origen
// opaco y manda Origin: null, y Deska pide que la API conteste * porque una lista de
// orígenes no le sirve (deska.dev/docs/panel-sandbox, «CORS»). Por eso * solo llega a
// Origin: null (Deska) y a localhost (la vista previa del panel); cualquier otra web
// recibe 403 antes de tocar nada. Sin Origin (el puente, curl) no aplica CORS.
// shortcut: una página puede fabricar Origin: null con un iframe sandbox; los topes por
// token y los 5 intentos por código son el freno ahí. Cambiar si Deska da un origen propio.
const ORIGEN_LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/
const origenPermitido = (origen) => origen === null || origen === 'null' || ORIGEN_LOCAL.test(origen)

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
}

const LIMITE_PANEL = 16 * 1024 // bytes del cuerpo de un pedido del panel
const LIMITE_PUENTE = 512 * 1024 // bytes del espejo que sube el puente
const CODIGO_VIGENCIA_MS = 15 * 60 * 1000
const CODIGO_INTENTOS = 5
const MAX_TOKENS = 10
const MAX_PEDIDOS = 50
const PUENTE_CONECTADO_MS = 45 * 1000
// Caducidad: los pedidos se borran 24 h después de creados, y el espejo de los encargos
// 24 h después de la última visita del puente (mientras el puente corre, sigue vivo).
const CADUCIDAD_MS = 24 * 3600 * 1000
const LIMPIEZA_CADA_MS = 3600 * 1000
const ALFABETO = 'ABCDEFGHJKMNPQRSTVWXYZ23456789' // sin 0/O, 1/I/L ni U
const ID_ENCARGO = /^[A-Za-z0-9_-]{1,64}$/

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...CORS,
      ...extra,
    },
  })
}

const error = (status, codigo, mensaje, extra) => json(status, { error: codigo, mensaje }, extra)

async function sha256(texto) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function aleatorio(n, alfabeto) {
  const bytes = crypto.getRandomValues(new Uint8Array(n))
  // 256 % 30 sesga apenas; para un código de un solo uso con 5 intentos basta.
  return [...bytes].map((b) => alfabeto[b % alfabeto.length]).join('')
}

function tokenNuevo() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function bearer(request) {
  const h = request.headers.get('authorization') || ''
  return h.startsWith('Bearer ') ? h.slice(7).trim() : ''
}

async function leerJson(request, limite) {
  const largo = Number(request.headers.get('content-length') || 0)
  if (largo > limite) return { mal: error(413, 'muy_grande', `El cuerpo pasa de ${limite} bytes.`) }
  const texto = await request.text()
  if (texto.length > limite) return { mal: error(413, 'muy_grande', `El cuerpo pasa de ${limite} bytes.`) }
  try {
    const datos = JSON.parse(texto || '{}')
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw new Error('no es objeto')
    return { datos }
  } catch {
    return { mal: error(400, 'json_invalido', 'Manda un objeto JSON.') }
  }
}

const esTexto = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.length <= max

export default {
  async fetch(request, env) {
    if (!origenPermitido(request.headers.get('origin'))) {
      return new Response(JSON.stringify({ error: 'origen', mensaje: 'Solo el panel de Cuadrilla en Deska.' }), {
        status: 403,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', Vary: 'Origin' },
      })
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    const url = new URL(request.url)
    if (url.pathname === '/' && request.method === 'GET') {
      return json(200, { servicio: 'cuadrilla-relevo', encendido: env.ENCENDIDO === 'si' })
    }
    if (env.ENCENDIDO !== 'si') return error(503, 'apagado', 'El relevo de Cuadrilla está apagado.')
    if (!url.pathname.startsWith('/v1/')) return error(404, 'no_existe', 'Ruta desconocida.')
    const stub = env.RELEVO.get(env.RELEVO.idFromName('principal'))
    return stub.fetch(request)
  },
}

export class Relevo {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.puenteVisto = 0 // en memoria: no gastamos una escritura en cada sondeo
  }

  async get(clave, porDefecto) {
    const v = await this.ctx.storage.get(clave)
    return v === undefined ? porDefecto : v
  }

  async fetch(request) {
    const url = new URL(request.url)
    const ruta = url.pathname
    const metodo = request.method
    try {
      if (ruta.startsWith('/v1/puente/')) {
        if (!(await this.esPuente(request))) return error(401, 'no_autorizado', 'Solo el puente de esta Mac.')
        if (metodo !== 'POST') return error(405, 'metodo', 'Usa POST.')
        if (ruta === '/v1/puente/sincronizar') return this.sincronizar(request)
        if (ruta === '/v1/puente/codigo') return this.nuevoCodigo()
        if (ruta === '/v1/puente/olvidar') return this.olvidarPaneles()
        if (ruta === '/v1/puente/interruptor') return this.interruptor(request)
        return error(404, 'no_existe', 'Ruta desconocida.')
      }

      if (ruta === '/v1/emparejar' && metodo === 'POST') return this.emparejar(request)

      if (await this.get('apagado', false)) return error(503, 'apagado', 'El puente apagó el relevo.')
      const token = await this.tokenDelPanel(request)
      if (!token) return error(401, 'sin_emparejar', 'Empareja el panel con el código de tu Mac.')

      if (ruta === '/v1/estado' && metodo === 'GET') return this.estado()
      if (ruta === '/v1/salir' && metodo === 'POST') return this.salir(token)
      if (ruta === '/v1/encargos' && metodo === 'POST') return this.encargar(request, token)
      const m = ruta.match(/^\/v1\/encargos\/([^/]+)(\/respuesta)?$/)
      if (m && ID_ENCARGO.test(m[1])) {
        if (!m[2] && metodo === 'GET') return this.detalle(m[1])
        if (m[2] && metodo === 'POST') return this.responder(m[1], request)
      }
      return error(404, 'no_existe', 'Ruta desconocida.')
    } catch (err) {
      console.error('relevo', err && err.stack ? err.stack : err)
      return error(500, 'interno', 'El relevo falló; intenta de nuevo.')
    }
  }

  // --- quién llama ---------------------------------------------------------

  async esPuente(request) {
    const secreto = this.env.PUENTE_SECRETO
    const dado = bearer(request)
    if (!secreto || !dado) return false
    const [a, b] = await Promise.all([sha256(secreto), sha256(dado)])
    const ea = new TextEncoder().encode(a)
    const eb = new TextEncoder().encode(b)
    return crypto.subtle.timingSafeEqual(ea, eb)
  }

  async tokenDelPanel(request) {
    const dado = bearer(request)
    if (!dado || dado.length > 100) return null
    const h = await sha256(dado)
    const tokens = await this.get('tokens', [])
    return tokens.some((t) => t.h === h) ? h : null
  }

  // --- emparejar -----------------------------------------------------------

  async nuevoCodigo() {
    const codigo = aleatorio(8, ALFABETO)
    const expira = Date.now() + CODIGO_VIGENCIA_MS
    await this.ctx.storage.put('codigo', { h: await sha256(codigo), expira, intentos: 0 })
    return json(200, { codigo: `${codigo.slice(0, 4)}-${codigo.slice(4)}`, expira: new Date(expira).toISOString() })
  }

  async emparejar(request) {
    const { datos, mal } = await leerJson(request, LIMITE_PANEL)
    if (mal) return mal
    const limpio = String(datos.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    const guardado = await this.get('codigo', null)
    if (!guardado || guardado.expira < Date.now()) {
      return error(410, 'codigo_vencido', 'Ese código ya no sirve. Pide uno nuevo en la página «Conectar Cuadrilla con Deska».')
    }
    if (limpio.length !== 8 || (await sha256(limpio)) !== guardado.h) {
      guardado.intentos += 1
      if (guardado.intentos >= CODIGO_INTENTOS) await this.ctx.storage.delete('codigo')
      else await this.ctx.storage.put('codigo', guardado)
      return error(403, 'codigo_incorrecto', 'El código no coincide. Revísalo en la página «Conectar Cuadrilla con Deska».')
    }
    await this.ctx.storage.delete('codigo') // un solo uso
    const token = tokenNuevo()
    const tokens = await this.get('tokens', [])
    tokens.push({ h: await sha256(token), creado: new Date().toISOString() })
    await this.ctx.storage.put('tokens', tokens.slice(-MAX_TOKENS))
    return json(200, { token })
  }

  async salir(h) {
    const tokens = await this.get('tokens', [])
    await this.ctx.storage.put('tokens', tokens.filter((t) => t.h !== h))
    return json(200, { ok: true })
  }

  async olvidarPaneles() {
    await this.ctx.storage.put('tokens', [])
    return json(200, { ok: true })
  }

  async interruptor(request) {
    const { datos, mal } = await leerJson(request, LIMITE_PANEL)
    if (mal) return mal
    if (typeof datos.encendido !== 'boolean') return error(400, 'datos', 'Manda {"encendido": true|false}.')
    await this.ctx.storage.put('apagado', !datos.encendido)
    return json(200, { encendido: datos.encendido })
  }

  // --- lo que pide el panel ------------------------------------------------

  async nuevoPedido(tipo, datosPedido) {
    const n = (await this.get('siguiente', 1))
    const pedidos = await this.get('pedidos', [])
    pedidos.push({ n, tipo, datos: datosPedido, estado: 'en_cola', creado: new Date().toISOString() })
    await this.ctx.storage.put({ siguiente: n + 1, pedidos: pedidos.slice(-MAX_PEDIDOS) })
    await this.programarLimpieza()
    return n
  }

  // --- caducidad -----------------------------------------------------------

  async programarLimpieza() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + LIMPIEZA_CADA_MS)
  }

  async alarm() {
    const limite = Date.now() - CADUCIDAD_MS
    const pedidos = (await this.get('pedidos', [])).filter((p) => Date.parse(p.creado) > limite)
    await this.ctx.storage.put('pedidos', pedidos)
    const visto = await this.get('puenteVisto', 0)
    const hayEspejo = (await this.get('espejo', null)) !== null
    if (hayEspejo && visto < limite) await this.ctx.storage.delete('espejo')
    await this.ctx.storage.delete('horas') // el tope global de antes de B2
    const hace1h = Date.now() - 3600 * 1000
    const porToken = Object.entries(await this.get('horasPorToken', {})).filter(([, ts]) => ts.some((t) => t > hace1h))
    await this.ctx.storage.put('horasPorToken', Object.fromEntries(porToken))
    if (pedidos.length || (hayEspejo && visto >= limite) || porToken.length) {
      await this.ctx.storage.setAlarm(Date.now() + LIMPIEZA_CADA_MS)
    }
  }

  async encargar(request, token) {
    const { datos, mal } = await leerJson(request, LIMITE_PANEL)
    if (mal) return mal
    if (!esTexto(datos.texto, 3, 2000)) return error(400, 'texto', 'Escribe qué necesitas (de 3 a 2000 letras).')
    if (datos.whatsapp !== undefined && !(typeof datos.whatsapp === 'string' && /^[+0-9 ()-]{0,24}$/.test(datos.whatsapp))) {
      return error(400, 'whatsapp', 'El WhatsApp solo lleva números, espacios y +.')
    }
    // El tope es por panel emparejado (hash de su token): un panel no gasta el cupo de los demás.
    const tope = Number(this.env.TOPE_ENCARGOS_HORA || 12)
    const hace1h = Date.now() - 3600 * 1000
    const porToken = await this.get('horasPorToken', {})
    const recientes = (porToken[token] || []).filter((t) => t > hace1h)
    if (recientes.length >= tope) {
      const espera = Math.ceil((recientes[0] + 3600 * 1000 - Date.now()) / 1000)
      return error(429, 'tope', `Ya van ${tope} encargos esta hora desde este panel. Intenta en unos minutos.`, { 'retry-after': String(espera) })
    }
    recientes.push(Date.now())
    const vivos = new Set((await this.get('tokens', [])).map((t) => t.h))
    const limpio = Object.fromEntries(
      Object.entries({ ...porToken, [token]: recientes }).filter(([h, ts]) => vivos.has(h) && ts.some((t) => t > hace1h)),
    )
    await this.ctx.storage.put('horasPorToken', limpio)
    const pedido = { texto: datos.texto.trim() }
    if (datos.whatsapp) pedido.whatsapp = datos.whatsapp
    const n = await this.nuevoPedido('encargar', pedido)
    return json(202, { pedido: n })
  }

  async responder(id, request) {
    const { datos, mal } = await leerJson(request, LIMITE_PANEL)
    if (mal) return mal
    if (!esTexto(datos.respuesta, 1, 1000)) return error(400, 'respuesta', 'Escribe tu respuesta (hasta 1000 letras).')
    const n = await this.nuevoPedido('responder', { id, respuesta: datos.respuesta.trim() })
    return json(202, { pedido: n })
  }

  async estado() {
    const espejo = await this.get('espejo', { encargos: [], detalles: {}, actualizado: null })
    const pedidos = (await this.get('pedidos', [])).map(({ n, tipo, estado, creado, id, error: e, datos }) => ({
      n,
      tipo,
      estado,
      creado,
      ...(id ? { id } : {}),
      ...(e ? { error: e } : {}),
      ...(tipo === 'encargar' ? { texto: datos.texto } : { id: datos.id }),
    }))
    const visto = this.puenteVisto || (await this.get('puenteVisto', 0))
    return json(200, {
      puente: { conectado: Date.now() - visto < PUENTE_CONECTADO_MS, visto: visto ? new Date(visto).toISOString() : null },
      encargos: espejo.encargos,
      detalles: espejo.detalles,
      pedidos,
      actualizado: espejo.actualizado,
    })
  }

  async detalle(id) {
    const espejo = await this.get('espejo', { detalles: {} })
    const d = espejo.detalles && espejo.detalles[id]
    return d ? json(200, d) : error(404, 'no_existe', 'Ese encargo no está en el espejo.')
  }

  // --- lo que hace el puente -----------------------------------------------

  async sincronizar(request) {
    const { datos, mal } = await leerJson(request, LIMITE_PUENTE)
    if (mal) return mal
    const ahora = Date.now()
    // Persistimos la última visita solo cada minuto para no escribir en cada sondeo.
    if (ahora - this.puenteVisto > 60 * 1000) await this.ctx.storage.put('puenteVisto', ahora)
    this.puenteVisto = ahora

    if (datos.espejo && typeof datos.espejo === 'object') {
      const { encargos, detalles } = datos.espejo
      if (Array.isArray(encargos) && detalles && typeof detalles === 'object') {
        await this.ctx.storage.put('espejo', { encargos, detalles, actualizado: new Date(ahora).toISOString() })
        await this.programarLimpieza()
      }
    }

    let pedidos = await this.get('pedidos', [])
    if (Array.isArray(datos.resultados) && datos.resultados.length) {
      const porN = new Map(datos.resultados.map((r) => [r.n, r]))
      pedidos = pedidos.map((p) => {
        const r = porN.get(p.n)
        if (!r || p.estado !== 'en_cola') return p
        return {
          ...p,
          // Hecho el pedido, el WhatsApp y la respuesta ya no hacen falta aquí: quedan el texto o el id.
          datos: p.tipo === 'encargar' ? { texto: p.datos.texto } : { id: p.datos.id },
          estado: r.ok ? 'hecho' : 'fallo',
          ...(r.id ? { id: String(r.id).slice(0, 64) } : {}),
          ...(r.error ? { error: String(r.error).slice(0, 300) } : {}),
        }
      })
      await this.ctx.storage.put('pedidos', pedidos)
    }

    const codigo = await this.get('codigo', null)
    return json(200, {
      cola: pedidos.filter((p) => p.estado === 'en_cola').map(({ n, tipo, datos: d }) => ({ n, tipo, datos: d })),
      apagado: await this.get('apagado', false),
      codigoVigente: Boolean(codigo && codigo.expira > ahora), // false si ya se usó, venció o se agotaron los intentos
    })
  }
}
