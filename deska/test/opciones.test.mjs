// B13 de revision/r7-uso.md: en la pregunta del revisor, «Otro precio» repetía «Escribir otra respuesta».
// Como la App (app/backend/web/cuadrilla.js:565), no sale como botón; la API lo conserva.
//
//   node --test deska/test/opciones.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
const linea = app.match(/^const opcionesVisibles = (.*)$/m)
assert.ok(linea, 'app.js define opcionesVisibles en una línea')
const opcionesVisibles = new Function(`return ${linea[1]}`)()

test('«Otro precio» no sale como botón; las demás opciones sí', () => {
  assert.deepEqual(opcionesVisibles(['$150', '$180', 'Otro precio']), ['$150', '$180'])
  assert.deepEqual(opcionesVisibles(['Sí, a $22', ' otro precio ', 'No lo vendo']), ['Sí, a $22', 'No lo vendo'])
  assert.deepEqual(opcionesVisibles(undefined), [])
})

test('la pregunta usa las opciones visibles, y «Escribir otra respuesta» sigue', () => {
  assert.match(app, /const opciones = opcionesVisibles\(d\.pregunta\.opciones\)/)
  assert.match(app, /\$\('b-otra'\)\.hidden = enviada \|\| !opciones\.length \|\| otra/)
})
