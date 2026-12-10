// Panel de Cuadrilla para Deska.
//
// Habla solo con el relevo (cuadrilla-relevo), el único host de network en
// panel.json. El relevo guarda la cola de pedidos y el espejo de los encargos;
// el puente que corre en la Mac de la persona los mueve a la API local.
// El token que da el emparejamiento vive en deska.storage: no hay secretos
// dentro del paquete.

const RELEVO = 'https://cuadrilla-relevo.worldbrain.workers.dev'
const RAPIDO_MS = 3000
const LENTO_MS = 15000
const ERROR_MS = 10000
const FINALES = new Set(['listo', 'fallo'])

const ESTADOS = {
  recibido: 'Recibido. El jefe lo va a leer.',
  planeando: 'El jefe está planeando el trabajo.',
  trabajando: 'La cuadrilla está trabajando.',
  revisando: 'El revisor está comprobando cada pieza.',
  listo: 'Listo. Aquí está tu entrega.',
  necesita_tu_ayuda: 'El jefe necesita tu ayuda.',
  fallo: 'Algo falló y la cuadrilla se detuvo.',
}
const CORTOS = {
  recibido: 'Recibido', planeando: 'Planeando', trabajando: 'Trabajando', revisando: 'Revisando',
  listo: 'Listo', necesita_tu_ayuda: 'Te pregunta', fallo: 'Falló',
}
const TAREAS = { pendiente: 'En espera', trabajando: 'Trabajando', revisando: 'En revisión', lista: 'Lista', fallo: 'Falló' }
const ROLES = { jefe: 'Jefe', trabajador: 'Trabajador', revisor: 'Revisor' }

const $ = (id) => document.getElementById(id)

function h(tag, props = {}, ...hijos) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v)
  }
  for (const hijo of hijos.flat()) if (hijo != null) el.append(hijo)
  return el
}

function hora(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  // El panel está en español; la hora también, sin importar el idioma de Deska.
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
}

function mostrarError(id, texto) {
  const el = $(id)
  if (!el) return
  el.textContent = texto || ''
  el.hidden = !texto
}

// --- red ------------------------------------------------------------------------

class ErrorRelevo extends Error {
  constructor(status, codigo, mensaje) {
    super(mensaje)
    this.status = status
    this.codigo = codigo
  }
}

async function relevo(ruta, { metodo = 'GET', cuerpo, ms = 8000 } = {}) {
  const control = new AbortController()
  const reloj = setTimeout(() => control.abort(), ms)
  try {
    const res = await fetch(RELEVO + ruta, {
      method: metodo,
      signal: control.signal,
      headers: {
        ...(cuerpo ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    })
    const datos = await res.json().catch(() => null)
    if (!res.ok) throw new ErrorRelevo(res.status, datos && datos.error, (datos && datos.mensaje) || `El relevo respondió ${res.status}.`)
    return datos
  } catch (err) {
    if (err instanceof ErrorRelevo) throw err
    throw new ErrorRelevo(0, 'red', 'No hay conexión con el relevo de Cuadrilla.')
  } finally {
    clearTimeout(reloj)
  }
}

// --- estado del panel -----------------------------------------------------------

const init = await deska.ready()
let token = await deska.storage.get('token')
let datos = (await deska.storage.get('cache')) || null // último /v1/estado, para dibujar al instante
let vista = token ? { nombre: 'inicio' } : { nombre: 'emparejar' }
let reloj = null
let fallos = 0
let respondidas = new Set() // ids con respuesta en camino
let ultimaCache = null
let ultimoTitulo = null

deska.on('storage', ({ key, value }) => {
  // Otra copia del panel se emparejó o se desconectó.
  if (key === 'token' && value !== token) {
    token = value
    vista = token ? { nombre: 'inicio' } : { nombre: 'emparejar' }
    dibujar()
    sondear()
  }
})

function conexion() {
  const el = $('conexion')
  el.className = 'pastilla'
  if (!token) { el.textContent = 'Sin conectar'; return }
  if (fallos > 0) { el.textContent = 'Sin relevo'; el.classList.add('mal'); return }
  if (!datos) { el.textContent = 'Conectando…'; return }
  if (datos.puente && datos.puente.conectado) { el.textContent = 'Tu Mac, conectada'; el.classList.add('bien'); return }
  el.textContent = datos.puente && datos.puente.visto ? `Tu Mac no responde desde ${hora(datos.puente.visto)}` : 'Tu Mac no ha respondido'
  el.classList.add('mal')
}

function titulo() {
  if (!datos || !token) return
  const activos = datos.encargos.filter((e) => !FINALES.has(e.estado))
  const ayuda = datos.encargos.filter((e) => e.estado === 'necesita_tu_ayuda').length
  const t = (ayuda ? `${ayuda} te pregunta${ayuda > 1 ? 'n' : ''}` : activos.length ? `${activos.length} en marcha` : null) || init.panel.name
  if (t === ultimoTitulo) return
  ultimoTitulo = t
  deska.setTitle(t).catch(() => {})
}

// Avisa con deska.notify cuando un encargo pasa a pedir ayuda o a estar listo.
async function avisar(antes, ahora) {
  if (!antes || !init.permissions.includes('notify')) return
  const previo = new Map(antes.encargos.map((e) => [e.id, e.estado]))
  const cambios = ahora.encargos.filter((e) => previo.has(e.id) && previo.get(e.id) !== e.estado && (e.estado === 'necesita_tu_ayuda' || e.estado === 'listo'))
  if (!cambios.length) return
  const e = cambios[0]
  const title = e.estado === 'listo' ? 'Tu encargo está listo' : 'El jefe te pregunta algo'
  try { await deska.notify({ title, body: e.texto.slice(0, 200) }) } catch (err) { console.warn(err.code) }
}

// --- sondeo ---------------------------------------------------------------------

async function sondear() {
  clearTimeout(reloj)
  reloj = null
  if (!token || !deska.visible) return
  let espera = LENTO_MS
  try {
    const nuevo = await relevo('/v1/estado')
    await avisar(datos, nuevo)
    datos = nuevo
    fallos = 0
    for (const id of respondidas) if (!(datos.detalles[id] && datos.detalles[id].pregunta)) respondidas.delete(id)
    // Guardamos solo si cambió algo además de la hora de la última visita del puente.
    const firma = JSON.stringify([datos.encargos, datos.detalles, datos.pedidos])
    if (firma !== ultimaCache) {
      ultimaCache = firma
      deska.storage.set('cache', datos).catch((err) => console.warn(err.code))
    }
    const activo = datos.pedidos.some((p) => p.estado === 'en_cola') || datos.encargos.some((e) => !FINALES.has(e.estado))
    espera = activo ? RAPIDO_MS : LENTO_MS
  } catch (err) {
    if (err.status === 401) return olvidar('Este panel se desconectó. Empareja de nuevo con el código de tu Mac.')
    fallos += 1
    espera = ERROR_MS
  }
  dibujar()
  if (deska.visible) reloj = setTimeout(sondear, espera)
}

deska.on('visibility', ({ visible }) => {
  if (visible) sondear()
  else { clearTimeout(reloj); reloj = null }
})

async function olvidar(motivo) {
  token = null
  datos = null
  vista = { nombre: 'emparejar', error: motivo }
  await deska.storage.remove('token').catch(() => {})
  await deska.storage.remove('cache').catch(() => {})
  dibujar()
}

// --- vistas ---------------------------------------------------------------------

function dibujar() {
  conexion()
  titulo()
  const main = $('vista')
  const plantilla = $(`t-${vista.nombre}`)
  if (main.dataset.vista !== vista.nombre) {
    main.replaceChildren(plantilla.content.cloneNode(true))
    main.dataset.vista = vista.nombre
    delete main.dataset.firma
    montar[vista.nombre]()
  }
  refrescar[vista.nombre]()
}

const montar = {
  emparejar() {
    $('f-emparejar').addEventListener('submit', async (ev) => {
      ev.preventDefault()
      const boton = ev.submitter
      boton.disabled = true
      mostrarError('e-emparejar', '')
      try {
        const r = await relevo('/v1/emparejar', { metodo: 'POST', cuerpo: { codigo: $('codigo').value } })
        token = r.token
        await deska.storage.set('token', token)
        vista = { nombre: 'inicio' }
        dibujar()
        sondear()
      } catch (err) {
        mostrarError('e-emparejar', err.message)
        boton.disabled = false
      }
    })
  },

  inicio() {
    $('f-encargo').addEventListener('submit', async (ev) => {
      ev.preventDefault()
      const boton = ev.submitter
      const texto = $('texto').value.trim()
      if (texto.length < 3) return mostrarError('e-encargo', 'Escribe un poco más de lo que necesitas.')
      boton.disabled = true
      mostrarError('e-encargo', '')
      try {
        const r = await relevo('/v1/encargos', { metodo: 'POST', cuerpo: { texto } })
        $('texto').value = ''
        if (datos) datos.pedidos.push({ n: r.pedido, tipo: 'encargar', estado: 'en_cola', texto, creado: new Date().toISOString() })
        dibujar()
        sondear()
      } catch (err) {
        if (err.status === 401) return olvidar(err.message)
        mostrarError('e-encargo', err.message)
      } finally {
        boton.disabled = false
      }
    })
    $('b-salir').addEventListener('click', async () => {
      try { await relevo('/v1/salir', { metodo: 'POST' }) } catch {}
      olvidar('')
    })
  },

  encargo() {
    $('b-volver').addEventListener('click', () => { vista = { nombre: 'inicio' }; dibujar() })
    $('f-respuesta').addEventListener('submit', (ev) => {
      ev.preventDefault()
      responder($('respuesta').value.trim(), ev.submitter)
    })
  },
}

const refrescar = {
  emparejar() {
    if (vista.error !== undefined) {
      mostrarError('e-emparejar', vista.error)
      delete vista.error
    }
  },

  inicio() {
    const lista = $('lista')
    if (!datos) {
      lista.replaceChildren(h('li', { class: 'vacio' }, 'Cargando tus encargos…'))
      return
    }
    const enCola = datos.pedidos.filter((p) => p.tipo === 'encargar' && p.estado !== 'hecho')
    // Redibujar solo si algo cambió, para no quitarle el foco a quien navega con teclado.
    const firma = JSON.stringify([enCola, datos.encargos])
    if (lista.dataset.firma === firma) return
    lista.dataset.firma = firma
    const filas = [
      ...enCola.slice().reverse().map((p) => h('li', { class: 'fila-encargo espera' },
        h('span', { class: 'texto' }, p.texto),
        p.estado === 'fallo'
          ? h('span', { class: 'chip fallo', title: p.error || '' }, 'No se pudo pedir')
          : h('span', { class: 'chip' }, 'Enviando a tu Mac…'))),
      ...datos.encargos.map((e) => h('li', {},
        h('button', { class: 'fila-encargo', type: 'button', onclick: () => { vista = { nombre: 'encargo', id: e.id }; dibujar() } },
          h('span', { class: 'texto' }, e.texto),
          h('span', { class: `chip ${e.estado}` }, CORTOS[e.estado] || e.estado),
          h('span', { class: 'hora' }, hora(e.creado))))),
    ]
    lista.replaceChildren(...(filas.length ? filas : [h('li', { class: 'vacio' }, 'Todavía no pides nada. Escribe arriba lo que necesitas.')]))
  },

  encargo() {
    const d = datos && datos.detalles[vista.id]
    if (!d) {
      $('d-texto').textContent = 'Este encargo ya no está en la lista.'
      return
    }
    const firma = JSON.stringify([d, respondidas.has(d.id)])
    if ($('vista').dataset.firma === firma) return
    $('vista').dataset.firma = firma
    $('d-texto').textContent = d.texto
    const estado = $('d-estado')
    estado.textContent = ESTADOS[d.estado] || d.estado
    estado.className = `estado-grande ${d.estado}`

    // Pregunta del jefe
    const caja = $('d-pregunta')
    caja.hidden = !d.pregunta
    if (d.pregunta) {
      const enviada = respondidas.has(d.id)
      $('p-texto').textContent = d.pregunta.texto
      $('p-opciones').replaceChildren(...(d.pregunta.opciones || []).map((o) =>
        h('button', { class: 'opcion', type: 'button', disabled: enviada, onclick: (ev) => responder(o, ev.currentTarget) }, o)))
      $('f-respuesta').hidden = enviada
      $('p-enviada').hidden = !enviada
    }

    // Entrega
    const entrega = $('d-entrega')
    entrega.hidden = !d.entrega
    if (d.entrega) {
      $('x-resumen').textContent = d.entrega.resumen || ''
      $('x-enlaces').replaceChildren(...(d.entrega.enlaces || []).map((l) => botonAbrir(l.titulo, l.url, 'principal')))
      const archivos = d.entrega.archivos || []
      $('x-archivos').replaceChildren(...archivos.map((a) => {
        const local = !esHttps(a.url)
        return h('li', {}, botonAbrir(local ? `${a.titulo} · en tu Mac` : a.titulo, a.url, 'archivo'),
          a.tipo ? h('span', { class: 'tipo' }, a.tipo.toUpperCase()) : null)
      }))
      $('x-local').hidden = !archivos.some((a) => !esHttps(a.url))
      $('x-comprobante').replaceChildren(...(d.entrega.comprobante || []).map((c) =>
        h('li', { class: c.resultado === 'ok' ? 'ok' : 'fallo' },
          h('span', { class: 'marca-prueba', 'aria-hidden': 'true' }, c.resultado === 'ok' ? '✓' : '✗'),
          h('span', {}, h('span', { class: 'sr' }, c.resultado === 'ok' ? 'Pasó: ' : 'Falló: '), c.prueba,
            h('span', { class: 'evidencia' }, c.evidencia || '')))))
    }

    // Tareas
    $('d-tareas').replaceChildren(...(d.tareas || []).map((t) => h('li', { class: `tarea ${t.estado}` },
      h('div', { class: 'tarea-cabeza' },
        h('span', { class: 'rol' }, ROLES[t.rol] || t.rol),
        h('span', { class: `chip ${t.estado}` }, TAREAS[t.estado] || t.estado)),
      h('p', { class: 'tarea-titulo' }, t.titulo),
      h('p', { class: 'secundario' }, t.detalle || ''))))
  },
}

const esHttps = (url) => typeof url === 'string' && url.startsWith('https://')

// deska.openUrl solo abre https y debe llamarse directo desde el clic. Los
// archivos que Cuadrilla sirve en http://127.0.0.1 quedan como botón apagado.
function botonAbrir(texto, url, clase) {
  const https = esHttps(url)
  return h('button', {
    class: clase,
    type: 'button',
    disabled: !https,
    title: https ? url : 'Este archivo está en tu Mac; ábrelo desde Cuadrilla.',
    onclick: async () => {
      mostrarError('e-abrir', '')
      try {
        await deska.openUrl(url)
      } catch (err) {
        if (err.code === 'permission_denied') mostrarError('e-abrir', 'Deska no deja a este panel abrir enlaces. Actívalo en Permisos del panel.')
        else if (err.code !== 'not_focused' && err.code !== 'declined') mostrarError('e-abrir', 'No se pudo abrir el enlace.')
      }
    },
  }, texto)
}

async function responder(texto, boton) {
  if (!texto) return mostrarError('e-respuesta', 'Escribe tu respuesta.')
  const id = vista.id
  if (boton) boton.disabled = true
  mostrarError('e-respuesta', '')
  try {
    await relevo(`/v1/encargos/${encodeURIComponent(id)}/respuesta`, { metodo: 'POST', cuerpo: { respuesta: texto } })
    respondidas.add(id)
    dibujar()
    sondear()
  } catch (err) {
    if (err.status === 401) return olvidar(err.message)
    mostrarError('e-respuesta', err.message)
    if (boton) boton.disabled = false
  }
}

dibujar()
sondear()
