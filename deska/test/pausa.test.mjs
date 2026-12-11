// Pausa por cuota en el panel, como la App en c4d1ddd. El núcleo (590be26, docs/contrato-api.md, 11-dic 02:35)
// manda sin_cuota: true cuando a Kiro se le acabaron los turnos: el encargo no estaba mal.
//
//   node --test deska/test/pausa.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
const linea = app.match(/^const esPausa = (.*)$/m)
assert.ok(linea, 'app.js define esPausa en una línea')
const esPausa = new Function(`return ${linea[1]}`)()

test('es pausa solo con sin_cuota: true en un encargo detenido', () => {
  assert.equal(esPausa({ estado: 'fallo', rechazado: false, sin_cuota: true }), true)
  assert.equal(esPausa({ estado: 'fallo', rechazado: false, sin_cuota: false }), false)
  assert.equal(esPausa({ estado: 'fallo', rechazado: false }), false, 'sin el campo (el puente de hoy no lo sube) es fallo')
  assert.equal(esPausa({ estado: 'listo', sin_cuota: true }), false)
  assert.equal(esPausa(undefined), false)
})

test('en pausa: sus textos, sin «Cambiar mi encargo» e «Intentar otra vez» como secundario', () => {
  // r9: el título de la App r3, sin rótulo aparte (lo prueba textos-r9.test.mjs).
  assert.match(app, /esPausa\(d\) \? 'Tu encargo quedó en pausa de nuestro lado'/)
  assert.match(app, /\$\('b-cambiar'\)\.hidden = pausa/)
  assert.match(app, /\$\('b-reintentar'\)\.className = pausa \? 'secundaria' : 'principal'/)
  assert.match(app, /pastilla\('pendiente', 'En pausa', 'pausa'\)/, 'la tarea cortada dice «En pausa», no «Falló»')
})
