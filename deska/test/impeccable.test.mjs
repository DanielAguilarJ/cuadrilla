// r8 del panel de Deska: hallazgos D-F1 a D-F6 de revision/r8-impeccable.md (sección 4) y la pantalla de
// emparejar con palabras de la persona. Sin navegador: se lee el HTML, el CSS y el JS del panel, y donde la
// App ya corrigió un texto se compara con el suyo (app/backend/web/).
//
//   node --test deska/test/impeccable.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const html = leer('../index.html')
const css = leer('../app.css')
const app = leer('../app.js')
const laApp = leer('../../app/backend/web/index.html')
const laAppJs = leer('../../app/backend/web/cuadrilla.js')
const relevo = leer('../../relevo/src/index.js')

const plantilla = (id) => {
  const m = html.match(new RegExp(`<template id="${id}">([^]*?)</template>`))
  assert.ok(m, `index.html tiene la plantilla ${id}`)
  return m[1]
}
// Lo que lee la persona: sin comentarios ni etiquetas.
const visible = (s) => s.replace(/<!--[^]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

test('D-F1: la entrega va antes del comprobante y «Revisado» lleva al comprobante', () => {
  const t = plantilla('t-encargo')
  const entrega = t.indexOf('id="d-entrega"')
  const comprobante = t.indexOf('id="d-comprobante"')
  assert.ok(entrega > 0 && comprobante > 0, 'están las dos tarjetas')
  assert.ok(entrega < comprobante, '«Abrir mi página» queda arriba del recibo')
  assert.match(t, /<a id="x-marca" class="enlace-revisado" href="#d-comprobante">[^]*?<span id="x-revisado"><\/span><\/a>/)
  assert.match(t, /id="d-comprobante"[^>]*tabindex="-1"/, 'el comprobante recibe el foco al seguir el enlace')
  // La barra de arriba es fija (position: sticky): sin este margen, el inicio del recibo queda debajo de ella.
  assert.match(css, /\.barra \{[^}]*position: sticky/)
  assert.match(css, /^#d-comprobante \{ scroll-margin-top: \d+px; \}/m)
  assert.match(app, /\$\('x-revisado'\)\.closest\('p'\)\.hidden = !pruebas\.length/, 'sin pruebas se oculta la línea entera')
})

test('D-F2: la portada dice qué se entrega, con la línea de la App sin la foto', () => {
  const m = laApp.match(/<p>(Te hacemos tu página[^<]*)<\/p>/)
  assert.ok(m, 'la App tiene su línea de portada')
  const esperada = m[1].replace(' o manda una foto de tu menú', '')
  assert.notEqual(esperada, m[1], 'la línea de la App sigue ofreciendo la foto, que el panel no manda')
  assert.ok(plantilla('t-inicio').includes(`<p class="secundario">${esperada}</p>`))
  assert.doesNotMatch(visible(plantilla('t-inicio')), /foto|lo hace, lo revisa y te lo entrega/)
})

test('D-F3: primero el estado y después el encargo; la pregunta sin cinta que repite el titular', () => {
  const t = plantilla('t-encargo')
  const titular = t.indexOf('id="d-titular"')
  assert.ok(titular > 0 && titular < t.indexOf('id="d-sub"'))
  assert.ok(t.indexOf('id="d-sub"') < t.indexOf('>Tu encargo<'), 'el avance va antes de «Tu encargo»')
  assert.ok(t.indexOf('>Tu encargo<') < t.indexOf('id="d-texto"'))
  assert.doesNotMatch(html, /class="cinta"/)
  assert.doesNotMatch(css, /\.cinta\b/)
  assert.doesNotMatch(visible(html), /Necesitamos algo de ti/, 'lo dice solo el titular (app.js, titularDe)')
  assert.match(app, /necesita_tu_ayuda: 'Necesitamos algo de ti'/)
  assert.match(css, /^\.cita \{[^}]*font: 400 var\(--t-cuerpo\)\/[\d.]+ var\(--letra\);/m, 'la cita a 15 px y sin serif')
  assert.match(css, /--t-cuerpo: 15px;/)
})

test('D-F4: la raya y el aire van entre pruebas, no entre los precios de una prueba', () => {
  assert.match(css, /^\.pruebas > li \+ li \{/m)
  assert.doesNotMatch(css, /\.pruebas li \+ li/)
})

test('D-F5: el pie del recibo dice lo que hizo el revisor, como la App', () => {
  const m = laApp.match(/<p>(El revisor hizo cada prueba[^<]*)<\/p>/)
  assert.ok(m && m[1].includes('Abrió cada enlace, pero no mandó ningún mensaje por ti.'), 'la App ya tiene la frase nueva')
  assert.ok(html.includes(`<p>${m[1]}</p>`))
  assert.doesNotMatch(html, /Comprueba los enlaces/)
})

test('D-F6: «pasos listos», como la App', () => {
  assert.match(laAppJs, /de \$\{e\.tareas\.length\} pasos listos/)
  assert.match(app, /de \$\{tareas\.length\} pasos listos/)
  assert.doesNotMatch(app, /tareas listas/)
})

test('emparejar: sin «puente» ni «relevo»; la ventana del código se abre sola y la dirección queda de respaldo', () => {
  const texto = visible(plantilla('t-emparejar'))
  assert.doesNotMatch(texto, /puente|relevo/i)
  // r9-impeccable N1 (Deska r11): el puente abre la ventana; la persona no tiene que escribir la dirección.
  assert.match(plantilla('t-emparejar'), /<p class="secundario">En tu Mac se abre sola una ventana con un código de 8 letras\. Escríbelo aquí\.<\/p>/)
  const ayuda = plantilla('t-emparejar').match(/<p id="ayuda-codigo"[^>]*>([^]*?)<\/p>/)
  assert.ok(ayuda, 'está la ayuda del código')
  assert.match(visible(ayuda[1]), /^Cada código sirve una vez y dura 15 minutos; en esa misma ventana puedes pedir otro\. Si cerraste la ventana, /)
  assert.equal(texto.split('127.0.0.1:8791').length - 1, 1, 'la dirección sale una sola vez')
  assert.ok(visible(ayuda[1]).includes('127.0.0.1:8791'), 'y solo en la ayuda, de respaldo')
  assert.match(plantilla('t-emparejar'), /<form id="f-emparejar"[^>]*aria-describedby="ayuda-codigo"/)
})

test('emparejar: los errores del relevo se dicen con palabras de la persona', () => {
  const m = app.match(/const TEXTO_EMPAREJAR = (\{[^]*?\n\})/)
  assert.ok(m, 'app.js tiene TEXTO_EMPAREJAR')
  const textos = new Function(`return ${m[1]}`)()
  for (const codigo of ['codigo_vencido', 'codigo_incorrecto']) {
    // El relevo manda ese código con su propio mensaje (desde núcleo r11, 2ffb8c3, ya sin «puente»); el panel usa el suyo.
    assert.match(relevo, new RegExp(`error\\(\\d+, '${codigo}', '[^']+'\\)`), `el relevo sigue mandando ${codigo}`)
    assert.ok(textos[codigo], `el panel tiene texto para ${codigo}`)
    assert.doesNotMatch(textos[codigo], /puente|relevo/i)
  }
  assert.match(app, /mostrarError\('e-emparejar', TEXTO_EMPAREJAR\[err\.codigo\] \|\| err\.message\)/)
  assert.doesNotMatch(app, /'Sin relevo'|conexión con el relevo|El relevo respondió/)
})
