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
// Pastilla corta de la lista de encargos (solo del panel; el diseño no la define): [clase, palabra, icono].
const CHIPS = {
  recibido: ['trabajando', 'Recibido'], planeando: ['trabajando', 'Repartiendo'], trabajando: ['trabajando', 'Trabajando'],
  revisando: ['revisando', 'En revisión', 'lupa'], listo: ['lista', 'Listo', 'check'],
  necesita_tu_ayuda: ['ayuda', 'Necesitamos algo de ti', 'alerta'], fallo: ['fallo', 'Detenido', 'x'],
}
// Pastilla de cada tarea, como la App (app/backend/web/cuadrilla.js, ESTADO_TAREA): [palabra, icono]; sin icono, tres puntos.
const PASTILLAS = { pendiente: ['En espera', 'espera'], trabajando: ['Trabajando'], revisando: ['En revisión', 'lupa'], lista: ['Lista', 'check'], fallo: ['Falló', 'x'] }
// Los roles que manda el núcleo (app/backend/estado.py, TAREAS_FIJAS), con el icono de la App: [etiqueta, icono].
const ROLES = { jefe: ['Jefe', 'jefe'], marca: ['Marca', 'marca'], pagina: ['Página', 'pagina'], cartel: ['Cartel', 'cartel'], redes: ['Redes', 'redes'], revisor: ['Revisor', 'revisor'] }
const MESES3 = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']

const $ = (id) => document.getElementById(id)
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
const nombreRol = (t) => (ROLES[t.rol] || [capital(t.rol || '')])[0]
const iconoRol = (t) => (ROLES[t.rol] || [null, 'lapiz'])[1]
// b10 (nucleo 8a92ef9): cada opción del revisor dice de dónde sale el precio («$28, lo escribiste tú»). Va el precio arriba y su origen abajo.
const partesOpcion = (o) => { const m = String(o).match(/^(\$\s?\d[\d.,]*),\s+(\D.*)$/); return m ? [m[1], m[2]] : [String(o), ''] }
const esHttps = (url) => typeof url === 'string' && url.startsWith('https://')
// Rechazo del jefe: el núcleo manda rechazado (docs/contrato-api.md, 10-dic 17:05). Un fallo del jefe
// también deja una sola tarea, así que la heurística vieja solo corre con un núcleo que no manda el campo.
const esRechazo = (d) => (d.rechazado !== undefined ? d.rechazado === true : d.estado === 'fallo' && (d.tareas || []).length === 1 && d.tareas[0].rol === 'jefe')
// M-1 (revision/r5-codigo.md): el núcleo encadena preguntas sin pasar por pregunta: null (dos dudas del revisor,
// o «Otro precio» y luego el precio libre), así que «Respuesta enviada» vale solo para la pregunta que se contestó.
// La identidad lleva la hora del encargo: el núcleo la cambia al poner otra pregunta, aunque sea igual a la anterior.
const firmaPregunta = (d) => (d && d.pregunta ? JSON.stringify([d.pregunta.de || '', d.pregunta.texto || '', d.pregunta.opciones || [], d.actualizado || '']) : '')
const sigueEnviada = (firma, d) => firma !== undefined && firma !== '' && firma === firmaPregunta(d)
// «Otro precio» ya lo da «Escribir otra respuesta»: no sale como botón (la API lo conserva), como la App (cuadrilla.js:565).
const opcionesVisibles = (opciones) => (opciones || []).filter((o) => !/^otro precio$/i.test(String(o).trim()))
// sin_cuota (núcleo 590be26): a Kiro se le acabaron los turnos. El encargo no estaba mal: es una pausa, no un fallo.
const esPausa = (d) => !!d && d.estado === 'fallo' && d.sin_cuota === true
// La tarea cortada por la pausa se pinta como una en espera, sin el borde ni el icono rojos de una falla (la App, cuadrilla.js:852).
const estadoTarea = (d, t) => (esPausa(d) && t.estado === 'fallo' ? 'pausa' : t.estado)
// Núcleo r9 (2e9e84e): el puente sube negocio.tipo. Con él la página dice citas o pedidos, como la App
// (cuadrilla.js:722); sin él (puente viejo, o antes del plan) queda el texto que sirve para los dos.
const textoPagina = (d) => { const tipo = d && d.negocio && d.negocio.tipo; return tipo === 'servicio' ? 'Mándala a tus clientes. Desde ahí ven tus servicios y te piden cita por WhatsApp.' : tipo === 'comida' ? 'Mándala a tus clientes. Desde ahí ven lo que vendes y te piden por WhatsApp.' : 'Mándala a tus clientes. Desde ahí ven lo que ofreces y te escriben por WhatsApp.' }
// r9-impeccable N12: desde Deska r11 el puente sube negocio.nombre (ya público en su página), y el subtítulo dice
// «Para Tamales Doña Chayo», como la App (cuadrilla.js:514). Sin nombre (antes del plan, o un puente viejo) no dice nada.
const nombreNegocio = (d) => (d && d.negocio && typeof d.negocio.nombre === 'string' ? d.negocio.nombre.trim() : '')
// r9-impeccable N8: lo que no se subió se dice como lo que pasó y qué hacer, sin explicar dónde corre cada cosa.
const textoLocal = (n) => (n === 1 ? 'Esta pieza no se pudo subir a internet. Ábrela en Cuadrilla, en tu Mac.' : 'Estas piezas no se pudieron subir a internet. Ábrelas en Cuadrilla, en tu Mac.')

// --- pruebas en palabras -------------------------------------------------------
// Nombres del revisor (herramientas/comprobar/index.mjs) dichos como la App (app/backend/web/cuadrilla.js:416-423).
// Las de arriba son las que la persona entiende; las técnicas que salieron bien van plegadas.
const PRUEBA_SIMPLE = {
  'La página abre': 'Tu página abre', 'Productos y precios': 'Tus productos están con su precio', 'Servicios y precios': 'Tus servicios están con su precio',
  'Botones de WhatsApp': 'El botón de WhatsApp lleva a tu número', 'QR del cartel': 'El código QR del cartel lleva a tu página',
  'Cartel en PDF': 'El cartel se imprime en una hoja carta', 'Posts para redes': 'Tus publicaciones están listas y llevan tu enlace',
}
const PRUEBA_TECNICA = {
  'Sin formularios': 'Tu página no pide datos en formularios', 'Sin recursos de terceros': 'Todo se carga desde tu propia página',
  'Vista previa al compartir': 'Al compartir tu enlace se ve una imagen',
}
// El núcleo agrega una fila por producto (app/backend/comparar.py): «Precio: X» o «Producto: X». Van dentro de la de productos.
const esPrecio = (f) => /^(Precio|Producto): /.test(f.prueba)
const nombrePrueba = (f) => PRUEBA_SIMPLE[f.prueba] || PRUEBA_TECNICA[f.prueba] || f.prueba
// { arriba: filas que se ven, tecnicas: las plegadas }. Cada fila trae su nombre en palabras y sus precios.
// Un nombre que no conocemos no se pliega: queda arriba tal cual.
function repartirPruebas(comp) {
  const precios = comp.filter(esPrecio)
  const arriba = []
  const tecnicas = []
  let puso = false
  for (const f of comp.filter((x) => !esPrecio(x))) {
    const productos = f.prueba === 'Productos y precios' || f.prueba === 'Servicios y precios'
    const fila = { ...f, nombre: nombrePrueba(f), precios: productos ? precios : [] }
    if (PRUEBA_TECNICA[f.prueba] && f.resultado === 'ok') tecnicas.push(fila)
    else { arriba.push(fila); if (productos) puso = true }
  }
  if (precios.length && !puso) {
    arriba.unshift({ prueba: 'Productos y precios', nombre: PRUEBA_SIMPLE['Productos y precios'], resultado: precios.every((f) => f.resultado === 'ok') ? 'ok' : 'fallo', evidencia: '', precios })
  }
  return { arriba, tecnicas }
}

// El precio de una fila «Precio: X» del núcleo, sin el punto que cierra la frase («Tú confirmaste $22.» da «$22»).
const precioDe = (evidencia) => (String(evidencia || '').match(/\$\s?\d+(?:[.,]\d+)*/) || [''])[0]

// La línea sobre los precios releídos nombra la foto solo si el encargo la trae. El puente no sube la foto ni si la
// hay; lo dice el propio revisor, que nombra lo que leyó (app/backend/motor.py, _fuente): «tu mensaje» sin foto,
// «tu menú» o «tu lista de precios» con foto. Se busca en su detalle y en las filas de precio. Sin su frase, no se
// dice dónde leyó.
function lineaPrecios(d) {
  const rev = ((d && d.tareas) || []).find((t) => t.id === 'revisor')
  const filas = ((d && d.entrega && d.entrega.comprobante) || []).filter(esPrecio)
  const dijo = [rev && rev.detalle, ...filas.map((f) => f.evidencia)].join(' ')
  if (/\btu (menú|lista de precios)/.test(dijo)) return 'El revisor volvió a leer cada precio en tu mensaje y tu foto:'
  if (/\btu mensaje\b/.test(dijo)) return 'El revisor volvió a leer cada precio en tu mensaje:'
  return 'El revisor volvió a leer cada precio:'
}
// r9, como la App r3 (A-F6, cuadrilla.js, pantallaComprobante): «Todo bien: revisó 9 cosas y 6 precios», o
// «14 de 15 bien: …» si algo falló; singular para 1 y sin precios si no hay. Cada «Precio: X» cuenta como precio.
function resultadoDe(comp) {
  const ok = comp.filter((f) => f.resultado === 'ok').length
  const nPrecios = comp.filter(esPrecio).length
  const plural = (k, uno, varios) => `${k} ${k === 1 ? uno : varios}`
  return (ok === comp.length ? 'Todo bien' : `${ok} de ${comp.length} bien`) + `: revisó ${plural(comp.length - nPrecios, 'cosa', 'cosas')}`
    + (nPrecios ? ` y ${plural(nPrecios, 'precio', 'precios')}` : '')
}
// --- fin de las pruebas en palabras ---------------------------------------------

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

// Iconos del sprite de iconos.js (copia de app/backend/web/iconos.js).
const SVG = 'http://www.w3.org/2000/svg'
function icono(nombre) {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'i')
  svg.setAttribute('aria-hidden', 'true')
  const uso = document.createElementNS(SVG, 'use')
  uso.setAttribute('href', `#i-${nombre}`)
  svg.append(uso)
  return svg
}

// Pastilla de la App: icono y palabra, nunca solo color. Sin icono lleva los tres puntos de «Trabajando».
function pastilla(clase, palabra, nombreIcono) {
  const marca = nombreIcono ? icono(nombreIcono) : h('span', { class: 'puntos', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))
  return h('span', { class: `estado e-${clase}` }, marca, h('span', {}, palabra))
}
function pastillaTarea(estado) {
  const [palabra, nombreIcono] = PASTILLAS[estado] || [estado, 'espera']
  return pastilla(PASTILLAS[estado] ? estado : 'pendiente', palabra, nombreIcono)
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
    // r8: la persona no sabe qué es el relevo; estos textos salen en la pantalla de emparejar y en los avisos.
    if (!res.ok) throw new ErrorRelevo(res.status, datos && datos.error, (datos && datos.mensaje) || `Cuadrilla no respondió bien (${res.status}). Intenta otra vez en un momento.`)
    return datos
  } catch (err) {
    if (err instanceof ErrorRelevo) throw err
    throw new ErrorRelevo(0, 'red', 'No hay conexión con Cuadrilla. Revisa tu internet e intenta otra vez.')
  } finally {
    clearTimeout(reloj)
  }
}

// r8: el relevo (relevo/src/index.js, emparejar) dice «la página del puente»; en la pantalla de emparejar
// el panel lo dice con palabras de la persona, según el código de error.
const TEXTO_EMPAREJAR = {
  codigo_vencido: 'Ese código ya no sirve. Pide uno nuevo en tu Mac, en la misma ventana donde lo viste.',
  codigo_incorrecto: 'El código no coincide. Revísalo en tu Mac y escríbelo otra vez.',
}

// --- estado del panel -----------------------------------------------------------

const init = await deska.ready()
// a11: los colores de Cuadrilla tienen su versión oscura (azul #9DB4FF). Deska dice el modo en deska.theme.mode.
const ponerModo = () => {
  const modo = deska.theme && deska.theme.mode
  document.documentElement.dataset.modo = modo || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}
ponerModo()
deska.on('theme', ponerModo)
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
  let estado = ['pendiente', 'Sin conectar', 'espera']
  if (token && fallos > 0) estado = ['fallo', 'Sin conexión', 'alerta']
  else if (token && !datos) estado = ['trabajando', 'Conectando…']
  else if (token && datos.puente && datos.puente.conectado) estado = ['lista', 'Tu Mac, conectada', 'check']
  else if (token) estado = ['fallo', datos.puente && datos.puente.visto ? `Tu Mac no responde desde las ${hora(datos.puente.visto)}` : 'Tu Mac no ha respondido', 'alerta']
  const el = $('conexion')
  const clave = estado.join('|')
  if (el.dataset.clave === clave) return // es role="status": no repetir el anuncio en cada sondeo
  el.dataset.clave = clave
  const nueva = pastilla(...estado)
  el.className = nueva.className
  el.replaceChildren(...nueva.childNodes)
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
  const partes = (d.tareas || []).filter((t) => antes.tareas.get(t.id) !== t.estado).map((t) => `${nombreRol(t)}: ${(PASTILLAS[t.estado] || [t.estado])[0]}`)
  if (antes.estado !== d.estado) partes.push(titularDe(d))
  if (partes.length) $('anuncio').textContent = partes.join('. ')
}

// r9, como la App r3 (entregas/ui-r3.md): la pausa en un solo título, y en una pregunta el título dice quién la hace
// (la App lo pone en la cinta; el panel no tiene cinta desde r8, D-F3). La lista, el título de Deska y el aviso
// siguen con «Necesitamos algo de ti»: ahí no llega quién pregunta.
const titularDe = (d) => (esRechazo(d) ? 'Este encargo no lo podemos hacer'
  : esPausa(d) ? 'Tu encargo quedó en pausa de nuestro lado'
    : d.estado === 'necesita_tu_ayuda' && d.pregunta ? (d.pregunta.de === 'revisor' ? 'El revisor necesita algo de ti' : 'El jefe necesita algo de ti')
      : TITULARES[d.estado] || d.estado)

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
        mostrarError('e-emparejar', TEXTO_EMPAREJAR[err.codigo] || err.message)
        boton.disabled = false
      }
    })
  },

  inicio() {
    if (vista.texto) $('texto').value = vista.texto
    for (const b of document.querySelectorAll('.ejemplo')) {
      b.addEventListener('click', () => { $('texto').value = b.dataset.texto; $('texto').focus() })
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
      ...enCola.slice().reverse().map((p) => h('li', { class: 'fila-encargo espera', title: p.estado === 'fallo' ? p.error || '' : null },
        h('span', { class: 'texto' }, p.texto),
        p.estado === 'fallo' ? pastilla('fallo', 'No se pudo pedir', 'x') : pastilla('pendiente', 'Enviando a tu Mac…', 'reloj'))),
      ...datos.encargos.map((e) => h('li', {},
        h('button', { class: 'fila-encargo', type: 'button', onclick: () => irA({ nombre: 'encargo', id: e.id }) },
          h('span', { class: 'texto' }, e.texto),
          pastilla(...(esPausa(datos.detalles[e.id]) ? ['pendiente', 'En pausa', 'pausa'] : CHIPS[e.estado] || ['pendiente', e.estado, 'espera'])),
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
    // D-F6 (r8-impeccable): «pasos listos», como la App (cuadrilla.js, B8 de r7-uso.md).
    if (tareas.length > 1) sub += ` · ${listas} de ${tareas.length} pasos listos`
    // r9: sin «El jefe de cuadrilla revisó tu encargo», «Pausa de nuestro lado» ni «Encargo detenido»: la App r3
    // quitó esos rótulos; el título ya dice qué pasó y aquí queda la hora y el avance.
    const negocio = nombreNegocio(d)
    $('d-sub').replaceChildren(...(negocio ? ['Para ', h('b', {}, negocio), ' · '] : []), sub)
    $('d-nota').hidden = !ACTIVOS.has(d.estado)

    pintarPregunta(d)
    pintarFallo(d, rechazo)
    pintarComprobante(d)
    pintarEntrega(d)

    // Lo que hace cada quien
    $('d-hueco').hidden = !(tareas.length <= 1 && ACTIVOS.has(d.estado))
    $('d-tareas').replaceChildren(...tareas.map((t) => h('li', { class: 'tarea', 'data-estado': estadoTarea(d, t) },
      h('div', { class: 'tarea-cabeza' },
        h('span', { class: 'icono-caja' }, icono(iconoRol(t))),
        h('span', { class: 'tarea-rol' }, nombreRol(t)),
        d.estado === 'fallo' && t.estado === 'pendiente' ? pastilla('pendiente', 'No empezó', 'espera')
          : esPausa(d) && t.estado === 'fallo' ? pastilla('pendiente', 'En pausa', 'pausa') : pastillaTarea(t.estado)),
      h('p', { class: 'tarea-titulo' }, t.titulo),
      h('p', { class: 'tarea-detalle' }, t.detalle || ''))))
  },
}

function pintarPregunta(d) {
  const caja = $('d-pregunta')
  caja.hidden = !d.pregunta
  if (!d.pregunta) return
  const enviada = sigueEnviada(respondidas.get(d.id), d)
  // pregunta.de (nucleo, 10-dic 17:40): el revisor pregunta cuando su lectura de los precios no coincide con la del jefe.
  // La primera oración que termina en «?» va en grande; el resto, debajo.
  const m = String(d.pregunta.texto || '').match(/^([\s\S]*?\?)\s*([\s\S]*)$/)
  $('p-texto').textContent = m ? m[1] : d.pregunta.texto
  $('p-resto').textContent = m ? m[2] : ''
  $('p-resto').hidden = !(m && m[2])
  const opciones = opcionesVisibles(d.pregunta.opciones)
  const telefono = !(d.pregunta.opciones || []).length && /whatsapp|tel[eé]fono|n[uú]mero/i.test(d.pregunta.texto || '')
  const otra = escribiendo.has(d.id)
  $('p-opciones').replaceChildren(...opciones.map((o) => {
    const [arriba, origen] = partesOpcion(o)
    // Se responde con la opción entera, como la manda el núcleo.
    return h('button', { class: 'opcion', type: 'button', disabled: enviada, 'aria-label': origen ? o : null, onclick: (ev) => responder(o, ev.currentTarget) },
      h('span', {}, arriba), origen ? h('span', { class: 'origen' }, capital(origen)) : null)
  }))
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
  // En pausa (sin_cuota) el encargo no estaba mal: no se ofrece cambiarlo, y reintentar enseguida vuelve a
  // fallar, así que «Intentar otra vez» queda como secundario. Igual que la App (c4d1ddd).
  const pausa = esPausa(d)
  $('f-etiqueta').textContent = rechazo ? 'Por qué' : 'Qué pasó'
  $('f-detalle').textContent = (fallida && fallida.detalle) || ''
  $('f-puede').hidden = !rechazo
  $('b-reintentar').hidden = rechazo
  $('b-reintentar').className = pausa ? 'secundaria' : 'principal'
  $('b-cambiar').hidden = pausa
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
  // r9, como la App r3: sin «Comprobante del revisor» encima del título (el sello lo dice). En un fallo no hay
  // sello, y queda «Lo que encontró el revisor», que la App también conserva.
  $('c-etiqueta').closest('p').hidden = d.estado !== 'fallo'
  $('c-titulo').textContent = !malas
    ? 'Revisé tu encargo y todo funciona'
    : malas === 1 ? 'Revisé tu encargo: 1 cosa no funciona' : `Revisé tu encargo: ${malas} cosas no funcionan`
  $('c-encargo').textContent = d.texto
  $('c-fecha').textContent = `${dia(d.actualizado)}, ${hora(d.actualizado)}`
  $('c-resultado').textContent = resultadoDe(pruebas)
  // Una fila por prueba, como el recibo de la App: círculo con palomita o equis, nombre en palabras, resultado y evidencia.
  const { arriba, tecnicas } = repartirPruebas(pruebas)
  const linea = lineaPrecios(d)
  $('c-pruebas').replaceChildren(...arriba.map((f) => filaPrueba(f, linea)))
  $('c-tecnicas').hidden = !tecnicas.length
  $('c-tecnicas-titulo').textContent = `Pruebas técnicas (${tecnicas.length}) · todas bien`
  $('c-tecnicas-lista').replaceChildren(...tecnicas.map((f) => filaPrueba(f, linea)))
  const sello = $('c-sello')
  sello.hidden = malas > 0
  if (!malas) {
    const f = fecha(d.actualizado) || new Date()
    sello.setAttribute('aria-label', `Sello: revisado, ${ok} de ${pruebas.length}, ${dia(d.actualizado)}`)
    $('c-sello-texto').replaceChildren(`${ok} de ${pruebas.length}`, h('br'),
      `${String(f.getDate()).padStart(2, '0')} ${MESES3[f.getMonth()]} ${f.getFullYear()}`)
  }
}

function filaPrueba(f, linea) {
  const bien = f.resultado === 'ok'
  return h('li', { 'data-resultado': bien ? 'ok' : 'fallo' },
    h('span', { class: 'marca-prueba', 'aria-hidden': 'true' }, icono(bien ? 'check' : 'x')),
    h('p', { class: 'prueba-nombre' }, f.nombre),
    h('p', { class: 'prueba-resultado' }, bien ? 'Bien' : 'No funciona'),
    f.evidencia ? h('p', { class: 'prueba-evidencia' }, conDirecciones(f.evidencia)) : null,
    f.precios.length ? h('div', { class: 'precios' },
      h('p', { class: 'terciario' }, linea),
      h('ul', {}, f.precios.map(filaPrecio))) : null)
}

// Un producto dentro de «Tus productos están con su precio»: nombre y precio, o lo que no cuadró.
function filaPrecio(f) {
  const bien = f.resultado === 'ok'
  const precio = precioDe(f.evidencia)
  return h('li', { 'data-resultado': bien ? 'ok' : 'fallo' },
    icono(bien ? 'check' : 'x'),
    h('span', { class: 'precio-nombre' }, f.prueba.replace(/^(Precio|Producto): /, ''), bien ? null : h('span', { class: 'precio-mal' }, f.evidencia)),
    bien && precio ? h('span', { class: 'precio-valor' }, precio) : null,
    h('span', { class: 'sr' }, bien ? 'bien' : 'no funciona'))
}

function pintarEntrega(d) {
  const e = d.entrega
  const caja = $('d-entrega')
  caja.hidden = !(e && d.estado === 'listo')
  if (caja.hidden) return
  const pruebas = e.comprobante || []
  const ok = pruebas.filter((p) => p.resultado === 'ok').length
  $('x-revisado').textContent = pruebas.length ? `Revisado: ${ok} de ${pruebas.length} pruebas bien` : ''
  $('x-revisado').closest('p').hidden = !pruebas.length
  $('x-resumen').textContent = e.resumen || ''
  // tipo «vista» es la imagen del cartel que la App usa de vista previa; no es una pieza aparte.
  const archivos = (e.archivos || []).filter((a) => a.tipo !== 'vista')
  const carteles = archivos.filter((a) => a.tipo === 'pdf')
  const imagenes = archivos.filter((a) => a.tipo === 'png' || a.tipo === 'jpg' || a.tipo === 'jpeg')
  const otros = archivos.filter((a) => !carteles.includes(a) && !imagenes.includes(a))
  const piezas = [
    ...(e.enlaces || []).map((l) => h('div', { class: 'pieza' },
      cabezaPieza('pagina', l.titulo || 'Tu página'),
      h('p', {}, h('code', {}, l.url)),
      h('p', { class: 'secundario' }, textoPagina(d)),
      botonAbrir('Abrir mi página', l.url, 'principal', 'abrir'),
      h('p', { class: 'terciario' }, 'Tu página es pública: cualquiera con el enlace la puede ver.'))),
    ...carteles.map((a) => h('div', { class: 'pieza' },
      cabezaPieza('cartel', 'Cartel con QR para imprimir'),
      h('p', { class: 'secundario' }, 'Tamaño carta. Pégalo en tu negocio: quien lo escanee llega a tu página.'),
      botonAbrir('Descargar cartel (PDF)', a.url, 'secundaria', 'descargar'))),
    imagenes.length ? h('div', { class: 'pieza' },
      cabezaPieza('redes', `${imagenes.length} publicaciones para tus redes`),
      // r9-impeccable N2: el texto de los posts lleva el WhatsApp y no pasa por el relevo (decisión del coordinador,
      // 11-dic 17:00); el panel dice dónde está.
      h('p', { class: 'secundario' }, 'Aquí abres la imagen de cada una. El texto de cada publicación está en la App de Cuadrilla, en tu Mac.'),
      h('div', { class: 'botones' }, imagenes.map((a) => botonAbrir(a.titulo, a.url, 'secundaria')))) : null,
    otros.length ? h('div', { class: 'pieza' }, h('div', { class: 'botones' }, otros.map((a) => botonAbrir(a.titulo, a.url, 'secundaria')))) : null,
  ]
  $('x-piezas').replaceChildren(...piezas.filter(Boolean))
  const locales = [...archivos, ...(e.enlaces || [])].filter((x) => !esHttps(x.url)).length
  $('x-local').textContent = locales ? textoLocal(locales) : ''
  $('x-local').hidden = !locales
}

const cabezaPieza = (nombreIcono, titulo) => h('div', { class: 'pieza-cabeza' }, h('span', { class: 'icono-caja' }, icono(nombreIcono)), h('h3', {}, titulo))

// deska.openUrl solo abre https y debe llamarse directo desde el clic. Una pieza que no se subió
// (Cuadrilla la sirve en http://127.0.0.1) queda como botón apagado «no se subió» (r9-impeccable N8).
function botonAbrir(texto, url, clase, nombreIcono) {
  const https = esHttps(url)
  return h('button', {
    class: clase,
    type: 'button',
    disabled: !https,
    title: https ? url : 'No se pudo subir a internet. Ábrela en Cuadrilla, en tu Mac.',
    onclick: async () => {
      mostrarError('e-abrir', '')
      try {
        await deska.openUrl(url)
      } catch (err) {
        if (err.code !== 'not_focused' && err.code !== 'declined') enlaceParaCopiar(url)
      }
    },
  }, nombreIcono ? icono(nombreIcono) : null, https ? texto : `${texto} · no se subió`)
}

// r9-impeccable N7: si Deska no abre el enlace (sin el permiso open-url u otro error), no se le pide cambiar permisos:
// va el enlace ya seleccionado para copiarlo con el teclado, que funciona en cualquier panel (deska.clipboard pediría
// el permiso clipboard-write, y navigator.clipboard está cerrado en Deska; deska.dev/docs/panel-sdk).
function enlaceParaCopiar(url) {
  const el = $('e-abrir')
  if (!el) return
  const enlace = h('code', {}, url)
  el.replaceChildren('No se pudo abrir aquí. Copia el enlace y ábrelo en tu navegador: ', enlace)
  el.hidden = false
  const rango = document.createRange()
  rango.selectNodeContents(enlace)
  const seleccion = window.getSelection()
  seleccion.removeAllRanges()
  seleccion.addRange(rango)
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
