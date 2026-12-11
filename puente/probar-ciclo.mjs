#!/usr/bin/env node
// Prueba de punta a punta sin la interfaz: hace con el relevo lo mismo que el
// panel (emparejar, pedir, ver el estado, responder, ver la entrega). Necesita
// corriendo el servidor falso y el puente.
//
//   node puente/servidor-falso.mjs &  node puente/puente.mjs &
//   node puente/probar-ciclo.mjs

const RELEVO = (process.env.RELEVO_URL || 'https://cuadrilla-relevo.worldbrain.workers.dev').replace(/\/$/, '')
const PUENTE = `http://127.0.0.1:${process.env.PUENTE_PUERTO || 8791}`
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const inicio = Date.now()
const t = () => `${((Date.now() - inicio) / 1000).toFixed(1)} s`

async function pedir(ruta, { metodo = 'GET', cuerpo, token } = {}) {
  const res = await fetch(RELEVO + ruta, {
    method: metodo,
    headers: { ...(cuerpo ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  })
  return { status: res.status, datos: await res.json() }
}

function afirmar(cond, msg) {
  if (!cond) { console.error(`✗ ${msg}`); process.exit(1) }
  console.log(`✓ ${msg} (${t()})`)
}

async function esperar(token, prueba, msg, ms = 60000) {
  const fin = Date.now() + ms
  while (Date.now() < fin) {
    const { datos } = await pedir('/v1/estado', { token })
    const r = prueba(datos)
    if (r) return r
    await dormir(1500)
  }
  afirmar(false, msg)
}

// La página del puente no se deja enmarcar y solo ella pide códigos nuevos.
const portada = await fetch(`${PUENTE}/`)
afirmar(portada.headers.get('x-frame-options') === 'DENY' && /frame-ancestors 'none'/.test(portada.headers.get('content-security-policy') || ''),
  'la página del puente no se deja enmarcar')
const { codigo: codigoAntes } = await (await fetch(`${PUENTE}/codigo.json`)).json()
const ajena = await fetch(`${PUENTE}/codigo`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded', 'x-cuadrilla-local': '1' }, body: 'a=1' })
const sinEncabezado = await fetch(`${PUENTE}/codigo`, { method: 'POST', headers: { origin: PUENTE } })
const { codigo: codigoDespues } = await (await fetch(`${PUENTE}/codigo.json`)).json()
afirmar(ajena.status === 403 && sinEncabezado.status === 403 && codigoAntes === codigoDespues, 'otra web no puede pedir un código nuevo (403, el código no cambia)')
const propio = await fetch(`${PUENTE}/codigo`, { method: 'POST', headers: { origin: PUENTE, 'x-cuadrilla-local': '1' } })
afirmar(propio.status === 204, 'la página del puente sí pide un código nuevo (204)') // como el botón de la página
const { codigo } = await (await fetch(`${PUENTE}/codigo.json`)).json()
afirmar(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(codigo || ''), 'el puente muestra un código')

const malo = await pedir('/v1/emparejar', { metodo: 'POST', cuerpo: { codigo: 'ZZZZ-ZZZZ' } })
afirmar(malo.status === 403, 'un código equivocado se rechaza (403)')

const sinToken = await pedir('/v1/estado')
afirmar(sinToken.status === 401, 'sin emparejar no se lee nada (401)')

const par = await pedir('/v1/emparejar', { metodo: 'POST', cuerpo: { codigo: codigo.toLowerCase() } })
afirmar(par.status === 200 && par.datos.token, 'el código bueno da un token (minúsculas también sirven)')
const token = par.datos.token

const repetido = await pedir('/v1/emparejar', { metodo: 'POST', cuerpo: { codigo } })
afirmar(repetido.status === 410, 'el código no sirve dos veces (410)')

const nuevo = await pedir('/v1/encargos', { metodo: 'POST', token, cuerpo: { texto: 'Quiero vender mis tamales en línea' } })
afirmar(nuevo.status === 202 && nuevo.datos.pedido, `el pedido entra a la cola (n=${nuevo.datos.pedido})`)

const id = await esperar(token, (d) => {
  const p = d.pedidos.find((x) => x.n === nuevo.datos.pedido)
  return p && p.estado === 'hecho' && p.id
}, 'el puente hace el pedido y devuelve el id')
afirmar(true, `el encargo existe en Cuadrilla: ${id}`)

const pregunta = await esperar(token, (d) => d.detalles[id] && d.detalles[id].estado === 'necesita_tu_ayuda' && d.detalles[id].pregunta, 'el jefe pregunta')
afirmar(Boolean(pregunta.texto), `el jefe pregunta: «${pregunta.texto}»`)

const resp = await pedir(`/v1/encargos/${id}/respuesta`, { metodo: 'POST', token, cuerpo: { respuesta: pregunta.opciones[0] || '55 1234 5678' } })
afirmar(resp.status === 202, 'la respuesta entra a la cola')

const entrega = await esperar(token, (d) => d.detalles[id] && d.detalles[id].estado === 'listo' && d.detalles[id].entrega, 'llega la entrega', 90000)
afirmar(entrega.enlaces.length > 0 && entrega.enlaces.every((e) => e.url.startsWith('https://')), 'la entrega trae enlaces https')
afirmar(entrega.archivos.length > 0 && entrega.archivos.every((a) => a.url.startsWith('https://') && !('url_local' in a) && a.tipo !== 'vista'),
  `las ${entrega.archivos.length} piezas llegan con url https, sin url_local ni la vista (no salen de la Mac)`)
afirmar(entrega.comprobante.every((c) => c.resultado === 'ok'), `comprobante: ${entrega.comprobante.length} pruebas ok`)

const detalle = await pedir(`/v1/encargos/${id}`, { token })
afirmar(detalle.status === 200 && detalle.datos.id === id, 'GET /v1/encargos/{id} da el detalle')
afirmar(detalle.datos.rechazado === false, 'un encargo listo llega con rechazado: false')
const campos = Object.keys(detalle.datos).sort().join(',')
// Núcleo r9 (2e9e84e): el puente sube también sin_cuota y, del negocio, el tipo. Deska r11 (r9-impeccable N12): y el nombre.
afirmar(campos === 'actualizado,creado,entrega,estado,id,negocio,pregunta,rechazado,sin_cuota,tareas,texto', `el relevo guarda solo los campos del panel (${campos})`)
afirmar(Object.keys(detalle.datos.negocio).sort().join(',') === 'nombre,tipo' && detalle.datos.sin_cuota === false,
  `del negocio llegan solo el tipo y el nombre (${detalle.datos.negocio.tipo}, «${detalle.datos.negocio.nombre}»), y sin_cuota: false`)
// r9-impeccable N2 (decisión del coordinador): el texto de los posts lleva el WhatsApp y no llega al relevo.
afirmar(detalle.datos.entrega.archivos.every((a) => !('texto' in a)), 'las publicaciones llegan sin su texto')

// Rechazo del jefe y fallo del jefe: los dos dejan una sola tarea; solo el campo rechazado los distingue.
async function terminaEnFallo(texto) {
  const p = await pedir('/v1/encargos', { metodo: 'POST', token, cuerpo: { texto } })
  const idP = await esperar(token, (d) => { const x = d.pedidos.find((y) => y.n === p.datos.pedido); return x && x.estado === 'hecho' && x.id }, `entra «${texto}»`)
  return esperar(token, (d) => d.detalles[idP] && d.detalles[idP].estado === 'fallo' && d.detalles[idP], `«${texto}» termina en fallo`)
}
const rechazo = await terminaEnFallo('Quiero cobrar con tarjeta en mi página')
afirmar(rechazo.rechazado === true && rechazo.tareas.length === 1, 'el rechazo del jefe llega con rechazado: true')
const sinPlan = await terminaEnFallo('Quiero vender tamales sin plan')
afirmar(sinPlan.rechazado === false && sinPlan.tareas.length === 1, 'el fallo del jefe llega con rechazado: false')

// Servicio con cita y una pregunta del revisor: pregunta.de tiene que llegar al panel.
const est = await pedir('/v1/encargos', { metodo: 'POST', token, cuerpo: { texto: 'Tengo una estética, revisa el precio del corte', whatsapp: '55 0000 0000' } })
const idEst = await esperar(token, (d) => { const x = d.pedidos.find((y) => y.n === est.datos.pedido); return x && x.estado === 'hecho' && x.id }, 'entra la estética')
const pRev = await esperar(token, (d) => d.detalles[idEst] && d.detalles[idEst].pregunta, 'el revisor pregunta')
afirmar(pRev.de === 'revisor' && pRev.opciones.length === 3, `la pregunta llega con de: "revisor" (${pRev.opciones.join(', ')})`)
await pedir(`/v1/encargos/${idEst}/respuesta`, { metodo: 'POST', token, cuerpo: { respuesta: '$150' } })
const eEst = await esperar(token, (d) => d.detalles[idEst] && d.detalles[idEst].estado === 'listo' && d.detalles[idEst].entrega, 'llega la entrega de la estética', 90000)
// El WhatsApp no sale de la Mac (núcleo r6, e53f5b1): el puente deja el número en sus últimos 4 («wa.me/…0000»).
afirmar(eEst.comprobante.some((c) => c.prueba === 'Servicios y precios') && eEst.comprobante.some((c) => c.evidencia.includes('Agenda por WhatsApp') && c.evidencia.includes('wa.me/…0000')),
  'la estética llega con «Servicios y precios» y «Agenda por WhatsApp» al número recortado (wa.me/…0000)')
// Y el número entero (con o sin 52, espacios, guiones o paréntesis) no está en nada de lo que el puente subió de ella.
const numeroEntero = new RegExp('5500000000'.split('').join('[\\s().-]{0,2}'))
const { datos: estEst } = await pedir('/v1/estado', { token })
const subido = JSON.stringify([estEst.detalles[idEst], estEst.encargos.filter((x) => x.id === idEst), (await pedir(`/v1/encargos/${idEst}`, { token })).datos])
afirmar(!numeroEntero.test(subido), 'el número entero de la estética no aparece en nada de lo que subió el puente')

const salir = await pedir('/v1/salir', { metodo: 'POST', token })
const despues = await pedir('/v1/estado', { token })
afirmar(salir.status === 200 && despues.status === 401, 'al salir, el token deja de servir')

console.log(`Ciclo completo en ${t()}.`)
