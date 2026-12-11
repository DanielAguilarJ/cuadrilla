// El puente no sube el WhatsApp de la persona: node --test puente/test/puente.test.mjs
//
// Corre el puente de verdad contra el servidor falso de Cuadrilla (que, como la API del
// núcleo, trae negocio.whatsapp) y contra un relevo falso en 127.0.0.1 que guarda todo
// lo que le suben. No toca la App de 5492 ni el relevo publicado, y su secreto y sus
// datos van en una carpeta temporal.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = fileURLToPath(new URL('../../', import.meta.url))
const FALSO = 8796
const RELEVO = 8797
const PAGINA = 8798
const NUMERO = '5512345678'
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const subidas = [] // cuerpos que el puente le mandó al relevo
let falso, puente, relevo, datos

before(async () => {
  datos = mkdtempSync(join(tmpdir(), 'puente-prueba-'))
  writeFileSync(join(datos, 'secreto'), 'secreto-de-prueba', { mode: 0o600 })
  relevo = createServer(async (req, res) => {
    let cuerpo = ''
    for await (const trozo of req) cuerpo += trozo
    subidas.push(cuerpo)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(req.url.endsWith('/codigo') ? { codigo: '123456', expira: Date.now() + 60000 } : { cola: [] }))
  })
  await new Promise((ok) => relevo.listen(RELEVO, '127.0.0.1', ok))
  falso = spawn(process.execPath, ['puente/servidor-falso.mjs'], { cwd: raiz, env: { ...process.env, FALSO_PUERTO: String(FALSO), FALSO_PASO_MS: '60' } })
  await new Promise((ok) => falso.stdout.once('data', ok))
  puente = spawn(process.execPath, ['puente/puente.mjs'], {
    cwd: raiz,
    env: {
      ...process.env, RELEVO_URL: `http://127.0.0.1:${RELEVO}`, CUADRILLA_API: `http://127.0.0.1:${FALSO}`,
      PUENTE_DATOS: datos, PUENTE_SECRETO_ARCHIVO: join(datos, 'secreto'), PUENTE_PUERTO: String(PAGINA),
      PUENTE_ABRIR: '', // que la prueba no abra el navegador (eso lo prueba abrir.test.mjs)
    },
  })
})

after(() => {
  puente?.kill()
  falso?.kill()
  relevo?.close()
  rmSync(datos, { recursive: true, force: true })
})

test('el espejo que sube el puente no trae el WhatsApp de negocio', async () => {
  // El encargo se hace en la Mac (desde la App), no desde el panel: el número solo lo tiene la API local.
  const r = await fetch(`http://127.0.0.1:${FALSO}/api/encargos`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ texto: 'Quiero vender mis tamales en línea. Mi WhatsApp es 55 1234 5678', whatsapp: `55 ${NUMERO.slice(2, 6)} ${NUMERO.slice(6)}` }),
  })
  const { id } = await r.json()
  let local
  for (let i = 0; i < 50; i++) {
    local = await (await fetch(`http://127.0.0.1:${FALSO}/api/encargos/${id}`)).json()
    if (local.estado === 'listo') break
    await dormir(60)
  }
  // Control: la API local sí da el número, así que hay algo que el puente podría filtrar.
  assert.equal(local.negocio.whatsapp, `52${NUMERO}`)

  // Espera un espejo con el encargo ya listo (después del plan, con negocio en la API local).
  let espejo
  for (let i = 0; i < 80 && !espejo; i++) {
    espejo = subidas.map((s) => JSON.parse(s).espejo).find((x) => x && x.detalles[id] && x.detalles[id].estado === 'listo')
    await dormir(100)
  }
  assert.ok(espejo, 'el puente no subió el encargo listo')
  // Núcleo r9 y Deska r11 (r9-impeccable N12): del negocio suben el tipo y el nombre; nunca el número ni los productos.
  assert.ok(local.negocio.productos.length > 0, 'control: la API local sí da los productos')
  assert.deepEqual(espejo.detalles[id].negocio, { tipo: 'comida', nombre: 'Tamales Doña Chayo' })
  assert.equal(espejo.detalles[id].sin_cuota, false)
  for (const s of subidas) assert.ok(!s.includes('Tamal verde de pollo'), 'un producto salió al relevo')
  // r9-impeccable N2 (decisión del coordinador): el texto de los posts lleva el WhatsApp y no sube.
  assert.ok(local.entrega.archivos.filter((a) => a.tipo === 'png').every((a) => a.texto.includes(NUMERO)), 'control: la API local da el texto con el número')
  const posts = espejo.detalles[id].entrega.archivos.filter((a) => a.tipo === 'png')
  assert.equal(posts.length, 3)
  for (const a of posts) assert.deepEqual(Object.keys(a).sort(), ['tipo', 'titulo', 'url'])
  // Ni en negocio ni dentro de un texto: la evidencia del botón de WhatsApp lo cita.
  for (const s of subidas) {
    for (const forma of [NUMERO, '55 1234 5678', '1234 5678', '12345678']) {
      assert.ok(!s.includes(forma), `«${forma}» salió al relevo: ${s.slice(s.indexOf(forma) - 80, s.indexOf(forma) + 20)}`)
    }
  }
  // La evidencia sigue diciendo algo: solo se tapan los primeros dígitos.
  assert.match(JSON.stringify(espejo.detalles[id].entrega.comprobante), /…5678/)
})

test('la pausa por cuota llega al panel con sin_cuota y el tipo de una estética', async () => {
  // Núcleo r9: el panel de Deska necesita sin_cuota para mostrar la pausa, y negocio.tipo para decir citas.
  const r = await fetch(`http://127.0.0.1:${FALSO}/api/encargos`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ texto: 'Mi estética, sin cuota', whatsapp: '55 8765 4321' }),
  })
  const { id } = await r.json()
  let espejo
  for (let i = 0; i < 80 && !espejo; i++) {
    espejo = subidas.map((s) => JSON.parse(s).espejo).find((x) => x && x.detalles[id] && x.detalles[id].estado === 'fallo')
    await dormir(100)
  }
  assert.ok(espejo, 'el puente no subió el encargo en pausa')
  const d = espejo.detalles[id]
  assert.equal(d.sin_cuota, true)
  assert.equal(d.rechazado, false)
  assert.deepEqual(d.negocio, { tipo: 'servicio', nombre: 'Estética Lupita' })
  assert.match(d.tareas.find((t) => t.estado === 'fallo').detalle, /^La cuadrilla llegó a su límite de trabajo por ahora\./)
  for (const s of subidas) assert.ok(!s.includes('8765 4321') && !s.includes('5587654321'), 'el número salió al relevo')
})

test('la página del código se llama «Conectar Cuadrilla con Deska»', async () => {
  // Núcleo r11 (deska-r8 D-F7): el panel ya no dice «puente», así que la página a la que llega la persona tampoco.
  let html = ''
  for (let i = 0; i < 50 && !html; i++) {
    html = await fetch(`http://127.0.0.1:${PAGINA}/`).then((r) => r.text(), () => '')
    if (!html) await dormir(100)
  }
  assert.match(html, /<title>Conectar Cuadrilla con Deska<\/title>/)
  assert.match(html, /<h1>Conectar Cuadrilla con Deska<\/h1>/)
  assert.doesNotMatch(html, /Puente de Cuadrilla/)
})
