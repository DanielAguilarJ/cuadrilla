// Panel de Cuadrilla para Deska.
//
// Habla solo con el relevo (cuadrilla-relevo), el único host de network en
// panel.json. El relevo guarda la cola de pedidos y el espejo de los encargos;
// el puente que corre en la Mac de la persona los mueve a la API local.
// El token que da el emparejamiento vive en deska.storage: no hay secretos
// dentro del paquete.
//
// Los textos de estados y mensajes son los del diseño v1 de la App
// (diseno/v1/LEEME.md), para que el panel y la App digan lo mismo.

const RELEVO = 'https://cuadrilla-relevo.worldbrain.workers.dev'
const RAPIDO_MS = 3000
const LENTO_MS = 15000
const ERROR_MS = 10000
const FINALES = new Set(['listo', 'fallo'])
const ACTIVOS = new Set(['recibido', 'planeando', 'trabajando', 'revisando'])

// Titular según el estado del encargo (diseño v1, pantalla b).
const TITULARES = {
  recibido: 'Recibimos tu encargo',
  planeando: 'El jefe está repartiendo el trabajo',
  trabajando: 'La cuadrilla está trabajando',
  revisando: 'El revisor está comprobando todo',
  listo: 'Tu encargo está listo',
  necesita_tu_ayuda: 'Necesitamos algo de ti',
  fallo: 'No pudimos terminar tu encargo',
}
// Pastilla corta de la lista de encargos (solo del panel; el diseño no la define).
const CHIPS = {
  recibido: 'Recibido', planeando: 'Repartiendo', trabajando: 'Trabajando', revisando: 'En revisión',
  listo: 'Listo', necesita_tu_ayuda: 'Necesitamos algo de ti', fallo: 'Detenido',
}
const PASTILLAS = { pendiente: 'En espera', trabajando: 'Trabajando', revisando: 'En revisión', lista: 'Lista', fallo: 'Falló' }
// Los roles que manda el núcleo (app/backend/estado.py, TAREAS_FIJAS).
const ROLES = { jefe: 'Jefe', pagina: 'Página', cartel: 'Cartel', redes: 'Redes', revisor: 'Revisor' }
const MESES3 = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']

const $ = (id) => document.getElementById(id)
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
const nombreRol = (t) => ROLES[t.rol] || capital(t.rol || '')
const esHttps = (url) => typeof url === 'string' && url.startsWith('https://')
// Rechazo del jefe: el núcleo manda rechazado (docs/contrato-api.md, 10-dic 17:05). Un fallo del jefe
// también deja una sola tarea, así que la heurística vieja solo corre con un núcleo que no manda el campo.
const esRechazo = (d) => (d.rechazado !== undefined ? d.rechazado === true : d.estado === 'fallo' && (d.tareas || []).length === 1 && d.tareas[0].rol === 'jefe')
// M-1 (revision/r5-codigo.md): el núcleo encadena preguntas sin pasar por pregunta: null (dos dudas del revisor,
// o «Otro precio» y luego el precio libre), así que «Respuesta enviada» vale solo para la pregunta que se contestó.
// La identidad lleva la hora del encargo: el núcleo la cambia al poner otra pregunta, aunque sea igual a la anterior.
const firmaPregunta = (d) => (d && d.pregunta ? JSON.stringify([d.pregunta.de || '', d.pregunta.texto || '', d.pregunta.opciones || [], d.actualizado || '']) : '')
const sigueEnviada = (firma, d) => firma !== undefined && firma !== '' && firma === firmaPregunta(d)

function h(tag, props = {}, ...hijos) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v)
  }
  for (const hijo of hijos.flat()) if (hijo != null && hijo !== false) el.append(hijo)
  return el
}

function fecha(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}
// El panel está en español; la hora también, sin importar el idioma de Deska: «3:22 p.m.»
const hora = (iso) => { const d = fecha(iso); return d ? d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }) : '' }
const dia = (iso) => { const d = fecha(iso); return d ? d.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }) : '' }

// Direcciones dentro de la evidencia van en mono.
function conDirecciones(texto) {
  const partes = String(texto || '').split(/((?:https?:\/\/)?(?:[\w-]+\.)+(?:pages\.dev|workers\.dev)\S*|https?:\/\/\S+|wa\.me\/\S+)/g)
  return partes.map((p, i) => (i % 2 ? h('code', {}, p) : p))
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
const respondidas = new Map() // id -> firmaPregunta de la pregunta con respuesta en camino
const escribiendo = new Set() // ids donde la persona eligió «Escribir otra respuesta»
let ultimaCache = null
let ultimoTitulo = null
let vistos = new Map() // id -> { estado, tareas: Map(id -> estado) }, para anunciar cambios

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
  el.textContent = datos.puente && datos.puente.visto ? `Tu Mac no responde desde las ${hora(datos.puente.visto)}` : 'Tu Mac no ha respondido'
  el.classList.add('mal')
}

function titulo() {
  if (!datos || !token) return
  const ayuda = datos.encargos.filter((e) => e.estado === 'necesita_tu_ayuda').length
  const activos = datos.encargos.filter((e) => ACTIVOS.has(e.estado)).length
  const t = ayuda ? TITULARES.necesita_tu_ayuda : activos ? TITULARES.trabajando : init.panel.name
  if (t === ultimoTitulo) return
  ultimoTitulo = t
  deska.setTitle(t).catch(() => {})
}

// Avisa con deska.notify cuando un encargo pasa a pedir ayuda o a estar listo.
async function avisar(antes, ahora) {
  if (!antes || !init.permissions.includes('notify')) return
  const previo = new Map(antes.encargos.map((e) => [e.id, e.estado]))
  const e = ahora.encargos.find((x) => previo.has(x.id) && previo.get(x.id) !== x.estado && (x.estado === 'necesita_tu_ayuda' || x.estado === 'listo'))
  if (!e) return
  try { await deska.notify({ title: TITULARES[e.estado], body: e.texto.slice(0, 200) }) } catch (err) { console.warn(err.code) }
}

// Una sola región aria-live: «Página: Lista. Cartel: Trabajando» y el titular nuevo.
function anunciar(d) {
  const antes = vistos.get(d.id)
  const ahora = { estado: d.estado, tareas: new Map((d.tareas || []).map((t) => [t.id, t.estado])) }
  vistos.set(d.id, ahora)
  if (!antes) return
  const partes = (d.tareas || []).filter((t) => antes.tareas.get(t.id) !== t.estado).map((t) => `${nombreRol(t)}: ${PASTILLAS[t.estado] || t.estado}`)
  if (antes.estado !== d.estado) partes.push(titularDe(d))
  if (partes.length) $('anuncio').textContent = partes.join('. ')
}

const titularDe = (d) => (esRechazo(d) ? 'Este encargo no lo podemos hacer' : TITULARES[d.estado] || d.estado)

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
    for (const [id, f] of respondidas) if (!sigueEnviada(f, datos.detalles[id])) respondidas.delete(id)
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

function irA(nueva) {
  vista = nueva
  dibujar()
  window.scrollTo(0, 0)
}

async function pedir(texto) {
  const r = await relevo('/v1/encargos', { metodo: 'POST', cuerpo: { texto } })
  if (datos) datos.pedidos.push({ n: r.pedido, tipo: 'encargar', estado: 'en_cola', texto, creado: new Date().toISOString() })
  sondear()
  return r
}

// --- vistas ---------------------------------------------------------------------

function dibujar() {
  conexion()
  titulo()
  const main = $('vista')
  if (main.dataset.vista !== vista.nombre) {
    main.replaceChildren($(`t-${vista.nombre}`).content.cloneNode(true))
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
        irA({ nombre: 'inicio' })
        sondear()
      } catch (err) {
        mostrarError('e-emparejar', err.message)
        boton.disabled = false
      }
    })
  },

  inicio() {
    if (vista.texto) $('texto').value = vista.texto
    for (const b of document.querySelectorAll('.ejemplo')) {
      b.addEventListener('click', () => { $('texto').value = b.textContent; $('texto').focus() })
    }
    $('f-encargo').addEventListener('submit', async (ev) => {
      ev.preventDefault()
      const boton = ev.submitter
      const texto = $('texto').value.trim()
      const vacio = texto.length < 3
      $('n-encargo').hidden = vacio
      if (vacio) return mostrarError('e-encargo', 'Escribe tu encargo para empezar.')
      boton.disabled = true
      mostrarError('e-encargo', '')
      try {
        await pedir(texto)
        $('texto').value = ''
        delete vista.texto
        dibujar()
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
    $('b-volver').addEventListener('click', () => irA({ nombre: 'inicio' }))
    $('b-otra').addEventListener('click', () => { escribiendo.add(vista.id); delete $('vista').dataset.firma; dibujar(); $('respuesta').focus() })
    $('f-respuesta').addEventListener('submit', (ev) => {
      ev.preventDefault()
      const texto = $('respuesta').value.trim()
      if (!texto) return mostrarError('e-respuesta', 'Escribe tu respuesta.')
      responder(texto, ev.submitter)
    })
    $('f-telefono').addEventListener('submit', (ev) => {
      ev.preventDefault()
      let digitos = $('telefono').value.replace(/\D/g, '')
      if (digitos.length === 12 && digitos.startsWith('52')) digitos = digitos.slice(2)
      if (digitos.length === 13 && digitos.startsWith('521')) digitos = digitos.slice(3)
      if (digitos.length !== 10) return mostrarError('e-respuesta', 'Faltan números: escribe los 10 dígitos de tu WhatsApp.')
      responder(digitos, ev.submitter)
    })
    $('b-otro').addEventListener('click', () => { irA({ nombre: 'inicio' }); $('texto').focus() })
    $('b-cambiar').addEventListener('click', () => {
      const d = datos && datos.detalles[vista.id]
      irA({ nombre: 'inicio', texto: d ? d.texto : '' })
      $('texto').focus()
    })
    $('b-whatsapp').addEventListener('click', () => {
      irA({ nombre: 'inicio', texto: 'Quiero mi página para que mis clientes me escriban por WhatsApp' })
      $('texto').focus()
    })
    $('b-reintentar').addEventListener('click', async (ev) => {
      const d = datos && datos.detalles[vista.id]
      if (!d) return
      ev.currentTarget.disabled = true
      try {
        await pedir(d.texto)
        irA({ nombre: 'inicio' })
      } catch (err) {
        if (err.status === 401) return olvidar(err.message)
        mostrarError('e-fallo', err.message)
        ev.currentTarget.disabled = false
      }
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
        h('button', { class: 'fila-encargo', type: 'button', onclick: () => irA({ nombre: 'encargo', id: e.id }) },
          h('span', { class: 'texto' }, e.texto),
          h('span', { class: `chip ${e.estado}` }, CHIPS[e.estado] || e.estado),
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
    const firma = JSON.stringify([d, sigueEnviada(respondidas.get(d.id), d), escribiendo.has(d.id)])
    if ($('vista').dataset.firma === firma) return
    $('vista').dataset.firma = firma
    anunciar(d)

    const tareas = d.tareas || []
    const rechazo = esRechazo(d)

    // Cabeza: el encargo y su titular
    $('d-texto').textContent = d.texto
    $('d-titular').textContent = titularDe(d)
    $('d-titular').className = `titular ${d.estado}`
    const listas = tareas.filter((t) => t.estado === 'lista').length
    let sub = `Empezó a las ${hora(d.creado)}`
    if (tareas.length > 1) sub += ` · ${listas} de ${tareas.length} tareas listas`
    if (rechazo) sub = 'El jefe de cuadrilla revisó tu encargo'
    else if (d.estado === 'fallo') sub = 'Encargo detenido'
    $('d-sub').textContent = sub
    $('d-nota').hidden = !ACTIVOS.has(d.estado)

    pintarPregunta(d)
    pintarFallo(d, rechazo)
    pintarComprobante(d)
    pintarEntrega(d)

    // Lo que hace cada quien
    $('d-hueco').hidden = !(tareas.length <= 1 && ACTIVOS.has(d.estado))
    $('d-tareas').replaceChildren(...tareas.map((t) => {
      const pastilla = d.estado === 'fallo' && t.estado === 'pendiente' ? 'No empezó' : PASTILLAS[t.estado] || t.estado
      return h('li', { class: `tarea ${t.estado}` },
        h('div', { class: 'tarea-cabeza' },
          h('span', { class: 'rol' }, nombreRol(t)),
          h('span', { class: `chip ${t.estado}` }, pastilla)),
        h('p', { class: 'tarea-titulo' }, t.titulo),
        h('p', { class: 'secundario' }, t.detalle || ''))
    }))
  },
}

function pintarPregunta(d) {
  const caja = $('d-pregunta')
  caja.hidden = !d.pregunta
  if (!d.pregunta) return
  const enviada = sigueEnviada(respondidas.get(d.id), d)
  // pregunta.de (nucleo, 10-dic 17:40): el revisor pregunta cuando su lectura de los precios no coincide con la del jefe.
  $('p-quien').textContent = d.pregunta.de === 'revisor' ? 'El revisor te pregunta:' : 'El jefe de cuadrilla te pregunta:'
  // La primera oración que termina en «?» va en grande; el resto, debajo.
  const m = String(d.pregunta.texto || '').match(/^([\s\S]*?\?)\s*([\s\S]*)$/)
  $('p-texto').textContent = m ? m[1] : d.pregunta.texto
  $('p-resto').textContent = m ? m[2] : ''
  $('p-resto').hidden = !(m && m[2])
  const opciones = d.pregunta.opciones || []
  const telefono = !opciones.length && /whatsapp|tel[eé]fono|n[uú]mero/i.test(d.pregunta.texto || '')
  const otra = escribiendo.has(d.id)
  $('p-opciones').replaceChildren(...opciones.map((o) =>
    h('button', { class: 'opcion', type: 'button', disabled: enviada, onclick: (ev) => responder(o, ev.currentTarget) }, o)))
  $('p-opciones').hidden = !opciones.length
  $('b-otra').hidden = enviada || !opciones.length || otra
  $('f-telefono').hidden = enviada || !telefono
  $('f-respuesta').hidden = enviada || telefono || (opciones.length > 0 && !otra)
  $('p-enviada').hidden = !enviada
}

function pintarFallo(d, rechazo) {
  const caja = $('d-fallo')
  caja.hidden = d.estado !== 'fallo'
  if (d.estado !== 'fallo') return
  const tareas = d.tareas || []
  const fallida = rechazo ? tareas[0] : tareas.find((t) => t.estado === 'fallo') || tareas[0]
  $('f-etiqueta').textContent = rechazo ? 'Por qué' : 'Qué pasó'
  $('f-detalle').textContent = (fallida && fallida.detalle) || ''
  $('f-puede').hidden = !rechazo
  $('b-reintentar').hidden = rechazo
  $('b-whatsapp').hidden = !rechazo
  const publicada = (d.entrega && (d.entrega.enlaces || []).length > 0) ||
    tareas.some((t) => (t.id === 'pagina' || t.rol === 'pagina') && t.estado === 'lista')
  // Desde el panel solo se reenvía el texto, así que no prometemos «la misma foto».
  $('f-nota').textContent = rechazo
    ? 'No se hizo ni se publicó nada con este encargo.'
    : publicada
      ? 'Tu página sí quedó publicada. Si lo intentas otra vez, usamos el mismo texto.'
      : 'No se publicó nada a tu nombre. Si lo intentas otra vez, usamos el mismo texto.'
}

function pintarComprobante(d) {
  const pruebas = (d.entrega && d.entrega.comprobante) || []
  const caja = $('d-comprobante')
  caja.hidden = !pruebas.length
  if (!pruebas.length) return
  const ok = pruebas.filter((p) => p.resultado === 'ok').length
  const malas = pruebas.length - ok
  $('c-etiqueta').textContent = d.estado === 'fallo' ? 'Lo que encontró el revisor' : 'Comprobante del revisor'
  $('c-titulo').textContent = !malas
    ? 'Revisé tu encargo y todo funciona'
    : malas === 1 ? 'Revisé tu encargo: 1 cosa no funciona' : `Revisé tu encargo: ${malas} cosas no funcionan`
  $('c-fecha').textContent = `${dia(d.actualizado)}, ${hora(d.actualizado)}`
  $('c-resultado').textContent = `${ok} de ${pruebas.length} pruebas bien`
  $('c-pruebas').replaceChildren(...pruebas.map((p) => {
    const bien = p.resultado === 'ok'
    return h('li', { class: bien ? 'ok' : 'fallo' },
      h('span', { class: 'marca-prueba', 'aria-hidden': 'true' }, bien ? '✓' : '✕'),
      h('div', {},
        h('div', { class: 'prueba-cabeza' }, h('span', { class: 'prueba' }, p.prueba), h('span', { class: 'resultado' }, bien ? 'Bien' : 'No funciona')),
        h('p', { class: 'evidencia' }, conDirecciones(p.evidencia))))
  }))
  const sello = $('c-sello')
  sello.hidden = malas > 0
  if (!malas) {
    const f = fecha(d.actualizado) || new Date()
    sello.setAttribute('aria-label', `Sello: revisado, ${ok} de ${pruebas.length}, ${dia(d.actualizado)}`)
    sello.replaceChildren(h('strong', {}, 'REVISADO'), h('span', {}, `${ok} de ${pruebas.length}`),
      h('span', {}, `${String(f.getDate()).padStart(2, '0')} ${MESES3[f.getMonth()]} ${f.getFullYear()}`))
  }
}

function pintarEntrega(d) {
  const e = d.entrega
  const caja = $('d-entrega')
  caja.hidden = !(e && d.estado === 'listo')
  if (caja.hidden) return
  const pruebas = e.comprobante || []
  const ok = pruebas.filter((p) => p.resultado === 'ok').length
  $('x-revisado').textContent = pruebas.length ? `Revisado: ${ok} de ${pruebas.length} pruebas bien` : ''
  $('x-resumen').textContent = e.resumen || ''
  // tipo «vista» es la imagen del cartel que la App usa de vista previa; no es una pieza aparte.
  const archivos = (e.archivos || []).filter((a) => a.tipo !== 'vista')
  const carteles = archivos.filter((a) => a.tipo === 'pdf')
  const imagenes = archivos.filter((a) => a.tipo === 'png' || a.tipo === 'jpg' || a.tipo === 'jpeg')
  const otros = archivos.filter((a) => !carteles.includes(a) && !imagenes.includes(a))
  const piezas = [
    ...(e.enlaces || []).map((l) => h('div', { class: 'pieza' },
      h('h3', {}, l.titulo || 'Tu página'),
      h('p', {}, h('code', {}, l.url)),
      // La API no dice si el negocio es de comida o de servicio con cita: el texto sirve para los dos.
      h('p', { class: 'secundario' }, 'Mándala a tus clientes. Desde ahí ven lo que ofreces y te escriben por WhatsApp.'),
      botonAbrir('Abrir mi página', l.url, 'principal'),
      h('p', { class: 'terciario' }, 'Tu página es pública: cualquiera con el enlace la puede ver.'))),
    ...carteles.map((a) => h('div', { class: 'pieza' },
      h('h3', {}, 'Cartel con QR para imprimir'),
      h('p', { class: 'secundario' }, 'Tamaño carta. Pégalo en tu negocio: quien lo escanee llega a tu página.'),
      botonAbrir('Descargar cartel (PDF)', a.url, 'secundaria'))),
    imagenes.length ? h('div', { class: 'pieza' },
      h('h3', {}, `${imagenes.length} publicaciones para tus redes`),
      h('p', { class: 'secundario' }, 'Imagen y texto listos para Facebook, Instagram o tu estado de WhatsApp.'),
      h('div', { class: 'botones' }, imagenes.map((a) => botonAbrir(a.titulo, a.url, 'secundaria')))) : null,
    otros.length ? h('div', { class: 'pieza' }, h('div', { class: 'botones' }, otros.map((a) => botonAbrir(a.titulo, a.url, 'secundaria')))) : null,
  ]
  $('x-piezas').replaceChildren(...piezas.filter(Boolean))
  $('x-local').hidden = !archivos.some((a) => !esHttps(a.url)) && (e.enlaces || []).every((l) => esHttps(l.url))
}

// deska.openUrl solo abre https y debe llamarse directo desde el clic. Lo que
// Cuadrilla sirve en http://127.0.0.1 queda como botón apagado «en tu Mac».
function botonAbrir(texto, url, clase) {
  const https = esHttps(url)
  return h('button', {
    class: clase,
    type: 'button',
    disabled: !https,
    title: https ? url : 'Está en tu Mac; ábrelo desde Cuadrilla.',
    onclick: async () => {
      mostrarError('e-abrir', '')
      try {
        await deska.openUrl(url)
      } catch (err) {
        if (err.code === 'permission_denied') mostrarError('e-abrir', 'Deska no deja a este panel abrir enlaces. Actívalo en los permisos del panel.')
        else if (err.code !== 'not_focused' && err.code !== 'declined') mostrarError('e-abrir', 'No se pudo abrir el enlace.')
      }
    },
  }, https ? texto : `${texto} · en tu Mac`)
}

async function responder(texto, boton) {
  const id = vista.id
  if (boton) boton.disabled = true
  mostrarError('e-respuesta', '')
  try {
    await relevo(`/v1/encargos/${encodeURIComponent(id)}/respuesta`, { metodo: 'POST', cuerpo: { respuesta: texto } })
    respondidas.set(id, firmaPregunta(datos && datos.detalles[id]))
    escribiendo.delete(id)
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
