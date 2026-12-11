#!/usr/bin/env node
// Servidor falso de Cuadrilla: sigue el contrato v1 de la API local
// (docs/contrato-api.md) para probar el panel, el puente y el MCP sin el
// núcleo. No arma nada de verdad: avanza por estados con un reloj. Las tareas
// tienen los ids, roles y títulos del núcleo (app/backend/estado.py) y los
// textos de ejemplo son los del diseño v1 (Tamales Doña Chayo).
//
//   node puente/servidor-falso.mjs            # http://127.0.0.1:8790
//   FALSO_PUERTO=8790 FALSO_PASO_MS=2500 node puente/servidor-falso.mjs
//
// Un texto con «falla» termina en fallo; uno con «tarjeta» o «cobrar», en rechazo
// (rechazado: true); uno con «sin plan», en fallo del jefe sin rechazo (rechazado:
// false, como motor.py cuando el jefe no arma plan); uno con «sin subir» entrega
// el cartel y las publicaciones solo en la Mac. Uno con «estética» es un negocio de
// servicio con cita (Estética Lupita, como herramientas/pruebas/demo-estetica.json), y
// uno con «revisa el precio» trae una pregunta del revisor (pregunta.de: "revisor"). Uno
// con «sin cuota» se detiene en la página como cuando Kiro corta por cuota (sin_cuota: true).

import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'

const PUERTO = Number(process.env.FALSO_PUERTO || 8790)
const PASO = Number(process.env.FALSO_PASO_MS || 2500)
const SITIO = 'https://example.com/' // un https que existe, para probar deska.openUrl
const encargos = new Map()

const ahora = () => new Date().toISOString()

// Como TAREAS_FIJAS de app/backend/estado.py (nucleo 7dc0a50).
const FIJAS = {
  jefe: ['jefe', 'Entender tu encargo'],
  pagina: ['pagina', 'Tu página'],
  cartel: ['cartel', 'Cartel con QR'],
  posts: ['redes', '3 publicaciones'],
  revisor: ['revisor', 'Tu comprobante'],
}

function poner(e, id, estado, detalle) {
  let t = e.tareas.find((x) => x.id === id)
  if (!t) {
    t = { id, rol: FIJAS[id][0], titulo: FIJAS[id][1], estado: 'pendiente', detalle: 'Esperando su turno', actualizado: ahora() }
    e.tareas.push(t)
  }
  if (estado) t.estado = estado
  if (detalle) t.detalle = detalle
  t.actualizado = ahora()
}

function nuevoEncargo({ texto, whatsapp }) {
  const id = 'enc_' + randomBytes(5).toString('hex')
  const e = {
    id, texto, estado: 'recibido', tareas: [], pregunta: null, entrega: null, creado: ahora(), actualizado: ahora(),
    whatsapp: whatsapp ? String(whatsapp).replace(/\D/g, '').slice(-10) : null,
    paso: 0,
    falla: /falla/i.test(texto),
    rechazo: /tarjeta|cobrar/i.test(texto),
    sinPlan: /sin plan/i.test(texto),
    sinSubir: /sin subir/i.test(texto),
    sinCuota: /sin cuota/i.test(texto),
    servicio: /est[eé]tica/i.test(texto),
    preguntaRevisor: /revisa el precio/i.test(texto),
  }
  poner(e, 'jefe', 'pendiente', 'Esperando su turno')
  encargos.set(id, e)
  programar(e)
  return e
}

// Cada paso cambia el encargo. 'espera' se detiene hasta la respuesta; 'fin' termina.
const PASOS = [
  (e) => { e.estado = 'planeando'; poner(e, 'jefe', 'trabajando', 'Está leyendo tu encargo y repartiendo el trabajo.') },
  (e) => {
    if (e.rechazo) {
      e.estado = 'fallo'
      poner(e, 'jefe', 'fallo', 'Nos pediste cobrar con tarjeta desde tu página. La cuadrilla no maneja cobros ni dinero.')
      return 'fin'
    }
    if (e.sinPlan) {
      e.estado = 'fallo'
      poner(e, 'jefe', 'fallo', 'El jefe no logró armar un plan con tu encargo.')
      return 'fin'
    }
    for (const id of ['pagina', 'cartel', 'posts', 'revisor']) poner(e, id)
    if (e.whatsapp && e.preguntaRevisor) {
      e.estado = 'necesita_tu_ayuda'
      e.pregunta = { texto: '¿Cuánto cuesta «Corte de dama»? En tu texto dice $150 y yo leí $180.', opciones: ['$150', '$180', 'Otro precio'], de: 'revisor' }
      return 'espera'
    }
    if (e.whatsapp) return
    e.estado = 'necesita_tu_ayuda'
    e.pregunta = {
      texto: '¿A qué número de WhatsApp te mandan los pedidos? Lo necesitamos para que el botón de tu página te mande los pedidos a ti.',
      opciones: [],
      de: 'jefe',
    }
    return 'espera'
  },
  (e) => {
    e.estado = 'trabajando'
    poner(e, 'jefe', 'lista', 'Repartió el trabajo entre 3 ayudantes y el revisor.')
    poner(e, 'pagina', 'trabajando', e.servicio ? 'Está poniendo tus 5 servicios con su precio y el botón de WhatsApp.' : 'Está poniendo tus 6 productos con su precio y el botón de WhatsApp.')
    poner(e, 'cartel', 'pendiente', 'Espera la dirección de tu página para hacer el código QR.')
    poner(e, 'posts', 'pendiente', 'Espera la dirección de tu página.')
  },
  (e) => {
    if (e.sinCuota) {
      // Como motor.py cuando Kiro corta un turno por cuota (SIN_CUOTA, núcleo r8 y r9).
      e.estado = 'fallo'
      poner(e, 'pagina', 'fallo', 'La cuadrilla llegó a su límite de trabajo por ahora. Tu encargo está bien: vuelve a intentarlo más tarde.')
      return 'fin'
    }
    if (e.falla) {
      e.estado = 'fallo'
      poner(e, 'pagina', 'fallo', 'Tu página no se pudo publicar en internet. Lo intentamos 3 veces y no respondió.')
      return 'fin'
    }
    poner(e, 'pagina', 'revisando', 'El revisor la está abriendo para ver que funcione.')
    poner(e, 'cartel', 'trabajando', 'Está haciendo un cartel tamaño carta para pegar en tu puesto.')
    poner(e, 'posts', 'trabajando', 'Está escribiendo 3 publicaciones para tu estado de WhatsApp y para Facebook.')
  },
  (e) => {
    poner(e, 'pagina', 'lista', 'Ya está en internet y abre bien.')
    poner(e, 'cartel', 'lista', 'Listo para imprimir. Su código QR lleva a tu página.')
    poner(e, 'posts', 'lista', 'Las 3 llevan imagen, texto y el enlace a tu página.')
    e.estado = 'revisando'
    poner(e, 'revisor', 'trabajando', 'Está comprobando tu página.')
  },
  (e) => {
    poner(e, 'revisor', 'lista', 'Comprobó 6 de 6 pruebas.')
    e.estado = 'listo'
    const base = `http://127.0.0.1:${PUERTO}/archivos/${e.id}`
    // Como _entregar de app/backend/motor.py (nucleo 7dc0a50): cada pieza se sube junto a la
    // página (url, https) y guarda la copia de la Mac (url_local). Un texto con «sin subir»
    // deja las piezas solo en la Mac, como cuando la subida falla.
    // Cada publicación trae su texto con el WhatsApp (docs/contrato-api.md, 11-dic 00:45), como la API real.
    const pieza = (titulo, archivo, tipo) => ({
      titulo, tipo, url: e.sinSubir ? `${base}/${archivo}` : `${SITIO}piezas/${archivo}`, url_local: `${base}/${archivo}`,
      ...(tipo === 'png' ? { texto: `${titulo}. Haz tu pedido por WhatsApp al ${e.whatsapp}: ${SITIO}` } : {}),
    })
    // Servicio con cita: como el comprobante de herramientas/comprobar en servicio (oficios-r3.md).
    const servicio = e.servicio ? {
      nombre: 'Estética Lupita',
      precios: { prueba: 'Servicios y precios', resultado: 'ok', evidencia: 'Encontramos en tu página tus 5 servicios, con los mismos precios y su duración.' },
      boton: 'Agenda por WhatsApp',
    } : null
    e.entrega = {
      resumen: `«${servicio ? servicio.nombre : 'Tamales Doña Chayo'}» ya tiene su página en internet. Tus clientes ven lo que vendes con su precio y te piden por WhatsApp. También tienes tu cartel para imprimir y 3 publicaciones.`,
      enlaces: [{ titulo: 'Tu página', url: SITIO }],
      archivos: [
        pieza('Cartel con QR para imprimir', 'cartel.pdf', 'pdf'),
        pieza('Vista del cartel', 'cartel.png', 'vista'),
        // Núcleo r11: cada publicación se llama por su tema, como titulo_post de motor.py.
        pieza('Presentación', 'post-1.png', 'png'),
        pieza(servicio ? 'Servicios y precios' : 'Tus precios', 'post-2.png', 'png'),
        pieza('Horario y dónde', 'post-3.png', 'png'),
      ],
      comprobante: [
        { prueba: 'Tu página abre', resultado: 'ok', evidencia: `La abrimos desde internet y respondió bien (código 200): ${SITIO}` },
        servicio ? servicio.precios : { prueba: 'Tus 6 productos están con su precio', resultado: 'ok', evidencia: 'Encontramos en tu página los 6 productos de tu menú, con los mismos precios.' },
        { prueba: 'El botón de WhatsApp lleva a tu número', resultado: 'ok', evidencia: `El botón «${servicio ? servicio.boton : 'Pedir por WhatsApp'}» abre wa.me/52${e.whatsapp}, el número que nos diste. No mandamos ningún mensaje.` },
        { prueba: 'El código QR del cartel lleva a tu página', resultado: 'ok', evidencia: `Leímos el código QR del PDF y lleva a ${SITIO}` },
        { prueba: 'El cartel se imprime en una hoja carta', resultado: 'ok', evidencia: 'El PDF tiene 1 página tamaño carta (21.6 × 27.9 cm).' },
        { prueba: 'Tus 3 publicaciones llevan tu enlace', resultado: 'ok', evidencia: 'Las 3 imágenes están listas y cada texto trae la dirección de tu página.' },
      ],
    }
    return 'fin'
  },
]

function programar(e) {
  setTimeout(() => {
    const paso = PASOS[e.paso]
    if (!paso) return
    const r = paso(e)
    e.actualizado = ahora()
    if (r === 'espera') return
    e.paso += 1
    if (r !== 'fin') programar(e)
  }, PASO)
}

// negocio: como vista_publica de app/backend/estado.py (núcleo r6), desde que el jefe guarda el plan.
function negocioPublico(e) {
  if (!e.whatsapp || ['recibido', 'planeando'].includes(e.estado) || e.rechazo || e.sinPlan) return null
  return e.servicio
    ? { nombre: 'Estética Lupita', tipo: 'servicio', productos: [{ nombre: 'Corte de dama', precio: 150 }], whatsapp: `52${e.whatsapp}` }
    : { nombre: 'Tamales Doña Chayo', tipo: 'comida', productos: [{ nombre: 'Tamal verde de pollo', precio: 25 }], whatsapp: `52${e.whatsapp}` }
}

function publico(e) {
  const { whatsapp, paso, falla, rechazo, sinPlan, sinSubir, sinCuota, servicio, preguntaRevisor, ...resto } = e
  return { ...resto, negocio: negocioPublico(e), rechazado: rechazo && e.estado === 'fallo', sin_cuota: sinCuota && e.estado === 'fallo' }
}

function enviar(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

async function leer(req) {
  let texto = ''
  for await (const trozo of req) {
    texto += trozo
    if (texto.length > 8 * 1024 * 1024) throw new Error('muy grande')
  }
  return texto ? JSON.parse(texto) : {}
}

const servidor = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local')
  try {
    if (req.method === 'POST' && url.pathname === '/api/encargos') {
      const d = await leer(req)
      if (typeof d.texto !== 'string' || !d.texto.trim()) return enviar(res, 400, { error: 'falta texto' })
      const e = nuevoEncargo({ texto: d.texto.trim(), whatsapp: d.whatsapp })
      console.log(`[falso] nuevo ${e.id}: ${e.texto}`)
      return enviar(res, 201, { id: e.id, estado: e.estado })
    }
    if (req.method === 'GET' && url.pathname === '/api/encargos') {
      const lista = [...encargos.values()]
        .sort((a, b) => b.creado.localeCompare(a.creado))
        .map(({ id, texto, estado, creado }) => ({ id, texto, estado, creado }))
      return enviar(res, 200, lista)
    }
    const m = url.pathname.match(/^\/api\/encargos\/([^/]+)(\/respuesta)?$/)
    const e = m && encargos.get(m[1])
    if (m && !e) return enviar(res, 404, { error: 'no existe' })
    if (m && !m[2] && req.method === 'GET') return enviar(res, 200, publico(e))
    if (m && m[2] && req.method === 'POST') {
      const d = await leer(req)
      if (typeof d.respuesta !== 'string' || !d.respuesta.trim()) return enviar(res, 400, { error: 'falta respuesta' })
      if (!e.pregunta) return enviar(res, 409, { error: 'no hay pregunta' })
      console.log(`[falso] respuesta ${e.id}: ${d.respuesta}`)
      if (e.pregunta.de !== 'revisor') e.whatsapp = d.respuesta.replace(/\D/g, '').slice(-10) || d.respuesta.trim()
      e.pregunta = null
      e.estado = 'trabajando'
      e.paso += 1
      e.actualizado = ahora()
      programar(e)
      return enviar(res, 200, { ok: true })
    }
    enviar(res, 404, { error: 'ruta desconocida' })
  } catch (err) {
    enviar(res, 400, { error: String(err.message || err) })
  }
})

servidor.listen(PUERTO, '127.0.0.1', () => console.log(`[falso] contrato v1 en http://127.0.0.1:${PUERTO} (paso ${PASO} ms)`))
