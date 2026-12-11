// El texto de «Tu página» en la entrega dice citas o pedidos según negocio.tipo, que el puente sube
// desde el núcleo r9 (2e9e84e). Las frases son las de la App (app/backend/web/cuadrilla.js:722).
//
//   node --test deska/test/tipo.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
const laApp = readFileSync(new URL('../../app/backend/web/cuadrilla.js', import.meta.url), 'utf8')
const linea = app.match(/^const textoPagina = (.*)$/m)
assert.ok(linea, 'app.js define textoPagina en una línea')
const textoPagina = new Function(`return ${linea[1]}`)()

test('una estética dice citas; un negocio de comida dice pedidos; las dos como la App', () => {
  const servicio = textoPagina({ negocio: { tipo: 'servicio' } })
  const comida = textoPagina({ negocio: { tipo: 'comida' } })
  assert.equal(servicio, 'Mándala a tus clientes. Desde ahí ven tus servicios y te piden cita por WhatsApp.')
  assert.equal(comida, 'Mándala a tus clientes. Desde ahí ven lo que vendes y te piden por WhatsApp.')
  assert.ok(laApp.includes(servicio) && laApp.includes(comida), 'la App dice lo mismo')
})

test('sin negocio.tipo queda el texto que sirve para los dos', () => {
  for (const d of [{}, { negocio: null }, { negocio: {} }, undefined]) {
    assert.equal(textoPagina(d), 'Mándala a tus clientes. Desde ahí ven lo que ofreces y te escriben por WhatsApp.')
  }
  assert.match(app, /h\('p', \{ class: 'secundario' \}, textoPagina\(d\)\)/)
})
