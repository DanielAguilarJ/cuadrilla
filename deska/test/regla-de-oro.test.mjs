// La regla de oro de los dos paneles (revision/r9-deska-acciones.md, 1.4 y 1.5; deska.dev/docs/panel-manifest):
// - El panel «cuadrilla» (deska/) tiene red (el relevo) y NUNCA declara agent. Una vez que una versión de un id declara
//   agent, Deska no deja instalar, actualizar ni recargar en esa computadora una versión del mismo id con red.
// - El panel «cuadrilla-cartel» (deska-cartel/) tiene acciones para los agentes, así que no declara network, embeds,
//   signedInEmbeds, account ni open-url.
// Para la inversión, PANEL_CUADRILLA y PANEL_CARTEL apuntan a copias que nunca se cargan en Deska.
//
//   node --test deska/test/regla-de-oro.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => JSON.parse(readFileSync(ruta, 'utf8'))
const cuadrilla = leer(process.env.PANEL_CUADRILLA || new URL('../panel.json', import.meta.url))
const cartel = leer(process.env.PANEL_CARTEL || new URL('../../deska-cartel/panel.json', import.meta.url))

test('el panel cuadrilla, con red, no declara agent', () => {
  assert.equal(cuadrilla.id, 'cuadrilla')
  assert.ok(!('agent' in cuadrilla), 'deska/panel.json no lleva el campo agent')
  assert.ok(!(cuadrilla.permissions || []).includes('agent'), 'ni el permiso agent')
  assert.ok((cuadrilla.network || []).length > 0, 'y sigue con su red (el relevo)')
})

test('el panel cuadrilla-cartel, con acciones, no alcanza ningún sitio', () => {
  assert.equal(cartel.id, 'cuadrilla-cartel')
  assert.notEqual(cartel.id, cuadrilla.id, 'otro id: el de cuadrilla nunca lleva agent')
  for (const campo of ['network', 'embeds', 'signedInEmbeds']) assert.ok(!(campo in cartel), `deska-cartel/panel.json sin ${campo}`)
  for (const permiso of ['account', 'open-url']) assert.ok(!(cartel.permissions || []).includes(permiso), `sin el permiso ${permiso}`)
  assert.ok(cartel.permissions.includes('agent') && cartel.agent, 'y sí declara sus acciones')
})
