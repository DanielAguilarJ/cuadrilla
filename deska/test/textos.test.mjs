// a1 y b10 de revision/r5-plan-ux.md en el panel de Deska:
// - a1: en Deska el dictado web no funciona (Electron), así que no hay botón de dictar; hay una
//   línea de ayuda para el dictado del sistema de macOS junto al campo del encargo.
// - b10: la nota de la pregunta dice que lo demás lo decide la cuadrilla, no «el jefe».
//
//   node --test deska/test/textos.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8')

test('junto al campo del encargo está la ayuda para dictar', () => {
  const campo = html.indexOf('id="texto"')
  const ayuda = html.indexOf('Para dictar, oprime dos veces la tecla Fn de tu Mac.')
  assert.ok(campo > 0 && ayuda > campo, 'la línea va después del campo del encargo')
  assert.ok(ayuda < html.indexOf('Hacer mi encargo'), 'y antes del botón «Hacer mi encargo»')
  assert.match(html, /<textarea id="texto"[^>]*aria-describedby="ayuda-dictar"/)
})

test('no hay botón de dictar ni dictado web', () => {
  assert.doesNotMatch(html, /dictar<\/button>|id="b-dictar"|id="dictar"/i)
  assert.doesNotMatch(app, /SpeechRecognition/)
})

test('la nota de la pregunta dice «tu cuadrilla»', () => {
  assert.ok(html.includes('Solo te preguntamos lo que únicamente tú sabes. Todo lo demás lo decide tu cuadrilla.'))
  assert.ok(!html.includes('Todo lo demás lo decide el jefe.'))
})
