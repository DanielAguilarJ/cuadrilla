// r9-impeccable N1 (Deska r11): el puente abre solo la página del código mientras ningún panel se haya conectado
// desde esta Mac, para que la persona no tenga que escribir la dirección.
//
//   node --test puente/test/abrir.test.mjs
//
// Con un relevo falso en 127.0.0.1 y PUENTE_ABRIR apuntando a un guion que anota la dirección en vez de abrir el
// navegador. Nadie escucha en la API de Cuadrilla: el puente sigue hablando con el relevo. Sus datos van en una
// carpeta temporal; no toca la App de 5492, el relevo publicado ni ~/.cuadrilla.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = fileURLToPath(new URL('../../', import.meta.url))
const API = 8781 // nadie escucha aquí
const RELEVO = 8782
const PAGINA = 8783
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const modo = { usado: false, expira: () => Date.now() + 15 * 60000, cola: [] }
const pedidos = { codigo: 0, sincronizar: 0 }
let relevo, carpeta

before(async () => {
  carpeta = mkdtempSync(join(tmpdir(), 'puente-abrir-'))
  relevo = createServer(async (req, res) => {
    for await (const _ of req) { /* el cuerpo no importa */ }
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url.endsWith('/codigo')) {
      pedidos.codigo += 1
      res.end(JSON.stringify({ codigo: 'ABCD-2345', expira: new Date(modo.expira()).toISOString() }))
    } else {
      pedidos.sincronizar += 1
      // Como relevo/src/index.js: codigoVigente es false si el código ya se usó, venció o se agotaron los intentos.
      res.end(JSON.stringify({ cola: modo.cola, apagado: false, codigoVigente: !modo.usado }))
    }
  })
  await new Promise((ok) => relevo.listen(RELEVO, '127.0.0.1', ok))
})

after(() => {
  relevo?.close()
  rmSync(carpeta, { recursive: true, force: true })
})

// El guion que hace de navegador: anota cada dirección que el puente le pide abrir.
function guion(datos) {
  const abrir = join(datos, 'abrir.sh')
  if (!existsSync(abrir)) writeFileSync(abrir, `#!/bin/sh\necho "$1" >> "${join(datos, 'abiertas.txt')}"\n`, { mode: 0o755 })
  return abrir
}
function arrancar(datos, abrir = guion(datos)) {
  if (!existsSync(join(datos, 'secreto'))) writeFileSync(join(datos, 'secreto'), 'secreto-de-prueba', { mode: 0o600 })
  return spawn(process.execPath, ['puente/puente.mjs'], {
    cwd: raiz,
    env: {
      ...process.env, RELEVO_URL: `http://127.0.0.1:${RELEVO}`, CUADRILLA_API: `http://127.0.0.1:${API}`,
      PUENTE_DATOS: datos, PUENTE_SECRETO_ARCHIVO: join(datos, 'secreto'), PUENTE_PUERTO: String(PAGINA), PUENTE_ABRIR: abrir,
    },
  })
}
const abiertas = (datos) => {
  const f = join(datos, 'abiertas.txt')
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []
}
async function esperar(cond, ms = 9000) {
  for (const fin = Date.now() + ms; Date.now() < fin; await dormir(100)) if (cond()) return true
  return false
}
async function parar(p) {
  if (p.exitCode !== null) return
  p.kill()
  await new Promise((ok) => p.once('exit', ok))
}

test('la primera vez abre la página del código; cuando un panel usa el código, ya no la abre al arrancar', async () => {
  const datos = mkdtempSync(join(carpeta, 'a-'))
  const emparejado = join(datos, 'puente-emparejado')
  modo.usado = false
  modo.expira = () => Date.now() + 15 * 60000
  let p = arrancar(datos)
  try {
    assert.ok(await esperar(() => abiertas(datos).length === 1), 'abrió la página')
    assert.deepEqual(abiertas(datos), [`http://127.0.0.1:${PAGINA}/`], 'la página del código, en esta Mac')
    assert.ok(!existsSync(emparejado), 'todavía ningún panel se conectó')
    modo.usado = true // el panel escribió el código: el relevo ya no lo tiene, y no había vencido
    assert.ok(await esperar(() => existsSync(emparejado)), 'guardó que un panel ya se conectó')
  } finally {
    await parar(p)
  }
  modo.usado = false
  const antes = pedidos.codigo
  p = arrancar(datos)
  try {
    assert.ok(await esperar(() => pedidos.codigo > antes), 'al arrancar otra vez pidió su código')
    await dormir(800)
  } finally {
    await parar(p)
  }
  assert.equal(abiertas(datos).length, 1, 'y no volvió a abrir la página')
})

test('un código que venció sin usarse no cuenta como panel conectado', async () => {
  const datos = mkdtempSync(join(carpeta, 'b-'))
  modo.usado = true // el relevo ya no lo tiene...
  modo.expira = () => Date.now() - 1000 // ...porque venció
  const p = arrancar(datos)
  try {
    assert.ok(await esperar(() => abiertas(datos).length === 1), 'abrió la página')
    const vueltas = pedidos.sincronizar
    assert.ok(await esperar(() => pedidos.sincronizar >= vueltas + 2), 'el puente habló con el relevo después')
  } finally {
    await parar(p)
  }
  assert.ok(!existsSync(join(datos, 'puente-emparejado')), 'no lo marcó como conectado')
})

test('un pedido del panel también cuenta como panel conectado (una Mac que emparejó antes de r11)', async () => {
  const datos = mkdtempSync(join(carpeta, 'd-'))
  modo.usado = false
  modo.expira = () => Date.now() + 15 * 60000
  // Solo un panel con token puede dejar un pedido. La API no responde, así que el pedido se queda sin hacer.
  modo.cola = [{ n: 1, tipo: 'responder', datos: { id: 'enc_prueba', respuesta: 'sí' } }]
  const p = arrancar(datos)
  try {
    assert.ok(await esperar(() => existsSync(join(datos, 'puente-emparejado'))), 'guardó que un panel ya se conectó')
  } finally {
    await parar(p)
    modo.cola = []
  }
})

// Deska r12, visto en la ventana: decía «vence a las 04:40 a.m..», con dos puntos, porque es-MX ya termina «a.m.».
test('la página del código dice la hora como el panel, sin punto doble', async () => {
  const datos = mkdtempSync(join(carpeta, 'e-'))
  modo.usado = false
  for (const [hora, minuto] of [[4, 40], [16, 5]]) {
    const d = new Date()
    d.setHours(hora, minuto, 0, 0)
    if (d <= new Date()) d.setDate(d.getDate() + 1) // vigente
    modo.expira = () => d.getTime()
    const p = arrancar(datos, '')
    try {
      let html = ''
      for (const fin = Date.now() + 9000; Date.now() < fin && !/vence a las/.test(html); await dormir(150)) {
        html = await fetch(`http://127.0.0.1:${PAGINA}/`).then((r) => r.text()).catch(() => '')
      }
      const linea = (html.match(/<p>(Sirve una vez[^<]*)<\/p>/) || [])[1]
      assert.ok(linea, 'la página dice cuándo vence el código')
      assert.doesNotMatch(linea, /\.\.$/, `sin punto doble: «${linea}»`)
      assert.match(linea, new RegExp(`vence a las ${hora % 12 || 12}:${String(minuto).padStart(2, '0')}\\s[ap]\\.\\s?m\\.$`), `«${linea}»`)
    } finally {
      await parar(p)
    }
  }
})

test('con PUENTE_ABRIR vacío no abre nada', async () => {
  const datos = mkdtempSync(join(carpeta, 'c-'))
  modo.usado = false
  modo.expira = () => Date.now() + 15 * 60000
  guion(datos) // el guion existe, pero el puente no debe usarlo
  const antes = pedidos.codigo
  const p = arrancar(datos, '')
  try {
    assert.ok(await esperar(() => pedidos.codigo > antes), 'pidió su código')
    await dormir(800)
  } finally {
    await parar(p)
  }
  assert.equal(abiertas(datos).length, 0)
})
