#!/usr/bin/env node
// Servidor falso de Cuadrilla: sigue el contrato v1 de la API local
// (cuadrilla/docs/contrato-api.md) para probar el panel, el puente y el MCP
// mientras el núcleo no existe. No arma nada de verdad: avanza por estados
// con un reloj y entrega enlaces de ejemplo.
//
//   node puente/servidor-falso.mjs            # http://127.0.0.1:8790
//   FALSO_PUERTO=8790 FALSO_PASO_MS=2500 node puente/servidor-falso.mjs
//
// Un texto que contenga "falla" termina en estado "fallo", para probar ese caso.

import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'

const PUERTO = Number(process.env.FALSO_PUERTO || 8790)
const PASO = Number(process.env.FALSO_PASO_MS || 2500)
const encargos = new Map()

const ahora = () => new Date().toISOString()

function tarea(id, rol, titulo) {
  return { id, rol, titulo, estado: 'pendiente', detalle: 'En espera.', actualizado: ahora() }
}

function nuevoEncargo({ texto, whatsapp }) {
  const id = 'enc_' + randomBytes(5).toString('hex')
  const e = {
    id,
    texto,
    estado: 'recibido',
    tareas: [
      tarea('t1', 'jefe', 'Entender el encargo y repartirlo'),
      tarea('t2', 'trabajador', 'Armar y publicar la página'),
      tarea('t3', 'trabajador', 'Hacer el cartel con QR en PDF'),
      tarea('t4', 'trabajador', 'Escribir 3 posts'),
      tarea('t5', 'revisor', 'Comprobar cada pieza con evidencia'),
    ],
    pregunta: null,
    entrega: null,
    creado: ahora(),
    actualizado: ahora(),
    whatsapp: whatsapp || null,
    paso: 0,
    falla: /falla/i.test(texto),
  }
  encargos.set(id, e)
  programar(e)
  return e
}

function poner(e, idTarea, estado, detalle) {
  const t = e.tareas.find((x) => x.id === idTarea)
  t.estado = estado
  t.detalle = detalle
  t.actualizado = ahora()
}

// Cada paso es una función que cambia el encargo. Si devuelve 'espera', se
// detiene hasta que llegue una respuesta.
const PASOS = [
  (e) => { e.estado = 'planeando'; poner(e, 't1', 'trabajando', 'El jefe está leyendo tu encargo.') },
  (e) => {
    if (e.whatsapp) return
    e.estado = 'necesita_tu_ayuda'
    e.pregunta = {
      texto: '¿A qué número de WhatsApp quieres que te lleguen los pedidos?',
      opciones: ['55 1234 5678 (número de prueba)'],
    }
    poner(e, 't1', 'trabajando', 'El jefe necesita un dato que solo tú tienes.')
    return 'espera'
  },
  (e) => {
    e.estado = 'trabajando'
    poner(e, 't1', 'lista', `Repartió el trabajo. Los pedidos irán al ${e.whatsapp}.`)
    poner(e, 't2', 'trabajando', 'Está escribiendo la página con tus productos.')
  },
  (e) => {
    if (e.falla) {
      e.estado = 'fallo'
      poner(e, 't2', 'fallo', 'No se pudo publicar la página (fallo simulado).')
      return 'fin'
    }
    poner(e, 't2', 'revisando', 'Publicada; el revisor la está abriendo.')
    poner(e, 't3', 'trabajando', 'Está armando el cartel con el QR.')
    poner(e, 't4', 'trabajando', 'Está escribiendo los posts.')
  },
  (e) => {
    poner(e, 't2', 'lista', 'La página responde y el botón abre WhatsApp.')
    poner(e, 't3', 'lista', 'El PDF tiene el QR y apunta a tu página.')
    poner(e, 't4', 'lista', '3 posts listos con su imagen.')
    e.estado = 'revisando'
    poner(e, 't5', 'trabajando', 'Está comprobando cada pieza.')
  },
  (e) => {
    poner(e, 't5', 'lista', '5 pruebas, todas bien.')
    e.estado = 'listo'
    const sitio = 'https://example.com/'
    e.entrega = {
      resumen: 'Tu página de pedidos está publicada, con su cartel con QR y 3 posts para tus redes.',
      enlaces: [{ titulo: 'Tu página de pedidos', url: sitio }],
      // Como el núcleo (app/backend/motor.py), los archivos se sirven en la Mac y la página en https.
      archivos: [
        { titulo: 'Cartel con QR para imprimir (PDF)', url: `http://127.0.0.1:${PUERTO}/archivos/${e.id}/cartel.pdf`, tipo: 'pdf' },
        { titulo: 'Post 1', url: `http://127.0.0.1:${PUERTO}/archivos/${e.id}/post-1.png`, tipo: 'png' },
        { titulo: 'Post 2', url: `http://127.0.0.1:${PUERTO}/archivos/${e.id}/post-2.png`, tipo: 'png' },
        { titulo: 'Post 3', url: `http://127.0.0.1:${PUERTO}/archivos/${e.id}/post-3.png`, tipo: 'png' },
      ],
      comprobante: [
        { prueba: 'La página responde', resultado: 'ok', evidencia: 'HTTP 200 en 0.3 s' },
        { prueba: 'El botón abre WhatsApp con tu número', resultado: 'ok', evidencia: `wa.me/${String(e.whatsapp).replace(/\D/g, '')}` },
        { prueba: 'El QR del cartel lleva a tu página', resultado: 'ok', evidencia: `QR leído: ${sitio}` },
        { prueba: 'El cartel es un PDF de 1 página', resultado: 'ok', evidencia: 'PDF carta, 1 página' },
        { prueba: 'Hay 3 posts con imagen y texto', resultado: 'ok', evidencia: '3 PNG de 1080×1080' },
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

function publico(e) {
  const { whatsapp, paso, falla, ...resto } = e
  return resto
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
      e.whatsapp = d.respuesta.trim()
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
