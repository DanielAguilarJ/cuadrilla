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
  // B15 (revision/r7-uso.md): la tecla Fn depende de los ajustes de cada Mac; se nombra el Dictado del sistema.
  // r9-impeccable N6 (Deska r11): sin mandarla a configurar la Mac.
  const ayuda = html.indexOf('<p id="ayuda-dictar" class="terciario ayuda">Si tu Mac tiene el Dictado encendido, también puedes dictar aquí.</p>')
  assert.ok(campo > 0 && ayuda > campo, 'la línea va después del campo del encargo')
  assert.ok(ayuda < html.indexOf('Hacer mi encargo'), 'y antes del botón «Hacer mi encargo»')
  assert.match(html, /<textarea id="texto"[^>]*aria-describedby="ayuda-dictar"/)
  assert.doesNotMatch(html, /tecla Fn/)
  assert.doesNotMatch(html.replace(/<!--[^]*?-->/g, ''), /Ajustes del Sistema|Teclado ›/)
})

test('«lo que únicamente tú sabes» se dice una sola vez, en la pregunta', () => {
  assert.equal(html.split('únicamente tú sabes').length - 1, 1)
  const pregunta = html.indexOf('id="d-pregunta"')
  assert.ok(pregunta > 0 && html.indexOf('únicamente tú sabes') > pregunta, 'va en la tarjeta de la pregunta')
})

test('no hay botón de dictar ni dictado web', () => {
  assert.doesNotMatch(html, /dictar<\/button>|id="b-dictar"|id="dictar"/i)
  assert.doesNotMatch(app, /SpeechRecognition/)
})

test('la nota de la pregunta dice «tu cuadrilla»', () => {
  assert.ok(html.includes('Solo te preguntamos lo que únicamente tú sabes. Todo lo demás lo decide tu cuadrilla.'))
  assert.ok(!html.includes('Todo lo demás lo decide el jefe.'))
})
