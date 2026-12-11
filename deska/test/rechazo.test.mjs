// Prueba de esRechazo (deska/app.js) sin navegador: app.js necesita el DOM y
// el SDK de Deska, así que se toma solo la línea de esa función.
//
//   node --test deska/test/rechazo.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const fuente = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
const linea = fuente.match(/^const esRechazo = (.*)$/m)
assert.ok(linea, 'app.js define esRechazo en una línea')
const esRechazo = new Function(`return ${linea[1]}`)()

const soloJefe = (detalle) => [{ id: 'jefe', rol: 'jefe', titulo: 'Entender tu encargo', estado: 'fallo', detalle }]

test('rechazado: true muestra el rechazo', () => {
  assert.equal(esRechazo({ estado: 'fallo', rechazado: true, tareas: soloJefe('La cuadrilla no maneja cobros.') }), true)
})

test('un fallo del jefe con rechazado: false es fallo, no rechazo', () => {
  assert.equal(esRechazo({ estado: 'fallo', rechazado: false, tareas: soloJefe('El jefe no logró armar un plan con tu encargo.') }), false)
})

test('un fallo de otra pieza no es rechazo', () => {
  const tareas = [...soloJefe('Repartió el trabajo.'), { id: 'pagina', rol: 'pagina', estado: 'fallo' }]
  assert.equal(esRechazo({ estado: 'fallo', rechazado: false, tareas }), false)
})

test('sin el campo (núcleo viejo) se usa la heurística de antes', () => {
  assert.equal(esRechazo({ estado: 'fallo', tareas: soloJefe('No podemos.') }), true)
  assert.equal(esRechazo({ estado: 'listo', tareas: soloJefe('') }), false)
})
