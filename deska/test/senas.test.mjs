// a11 de revision/r5-plan-ux.md: el panel respeta el tema de Deska y lleva las señas de la App
// (diseno/v1/LEEME.md): glifo con la palomita azul, titular en serif, pastillas con icono y palabra,
// iconos de cada rol, comprobante como recibo, cuerpo de 15 px, los 3 ejemplos y el azul oscuro.
//
//   node --test deska/test/senas.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const html = leer('../index.html')
const css = leer('../app.css')
const app = leer('../app.js')
const iconos = leer('../iconos.js')
const iconosApp = leer('../../app/backend/web/iconos.js')

const simbolos = (fuente) => Object.fromEntries([...fuente.matchAll(/^\s+(\w+): '([^']*)'/gm)].map((m) => [m[1], m[2]]))
const delPanel = simbolos(iconos)
const deLaApp = simbolos(iconosApp)

test('los iconos del panel son los de la App, sin cambios', () => {
  assert.ok(Object.keys(delPanel).length >= 20)
  for (const [nombre, trazo] of Object.entries(delPanel)) assert.equal(trazo, deLaApp[nombre], `«${nombre}» igual que en app/backend/web/iconos.js`)
  assert.match(html, /<body>\s*<!--[^]*?-->\s*<script src="iconos.js"><\/script>/, 'el sprite se carga al empezar el body')
})

// ROLES, PASTILLAS y CHIPS tal como están en app.js (cada una es un objeto literal que termina en su propia línea).
const constante = (nombre) => new Function(`return ${app.match(new RegExp(`^const ${nombre} = (\\{[^]*?\\})$`, 'm'))[1]}`)()

test('cada icono que usa el panel existe en el sprite', () => {
  const usados = new Set([
    ...[...html.matchAll(/href="#i-(\w+)"/g)].map((m) => m[1]),
    ...[...app.matchAll(/icono\('(\w+)'\)/g)].map((m) => m[1]),
    ...Object.values(constante('ROLES')).map((v) => v[1]), // [etiqueta, icono]
    ...Object.values(constante('PASTILLAS')).map((v) => v[1]).filter(Boolean), // [palabra, icono]
    ...Object.values(constante('CHIPS')).map((v) => v[2]).filter(Boolean), // [clase, palabra, icono]
    ...[...app.matchAll(/\[null, '(\w+)'\]/g)].map((m) => m[1]), // icono de un rol desconocido
    ...[...app.matchAll(/pastilla\('\w+', '[^']*', '(\w+)'\)/g)].map((m) => m[1]),
    ...[...app.matchAll(/cabezaPieza\('(\w+)'/g)].map((m) => m[1]),
    ...[...app.matchAll(/'(?:principal|secundaria)', '(\w+)'\)/g)].map((m) => m[1]), // botonAbrir(texto, url, clase, icono)
  ])
  for (const r of ['jefe', 'pagina', 'cartel', 'redes', 'revisor', 'check', 'x', 'lupa', 'espera', 'alerta', 'abrir', 'descargar', 'lapiz']) assert.ok(usados.has(r), `usa #i-${r}`)
  for (const n of usados) assert.ok(n in delPanel, `#i-${n} está en iconos.js`)
})

test('glifo de la App: dos puntos de tinta y el círculo azul con palomita', () => {
  assert.match(html, /class="marca"[^]*?<circle class="m-punto"[^]*?<circle class="m-punto"[^]*?<circle class="m-sello"[^]*?class="m-check"/)
  assert.match(css, /\.marca \.m-sello \{ fill: var\(--anil\); \}/)
})

test('titular en serif, cuerpo de 15 px y el azul de Cuadrilla en claro y en oscuro', () => {
  assert.match(css, /--letra-titulo: ui-serif/)
  assert.match(css, /\.titular \{ font: 600 \d+px\/[\d.]+ var\(--letra-titulo\)/)
  assert.match(css, /--t-cuerpo: 15px/)
  assert.match(css, /body \{[^}]*font: 400 var\(--t-cuerpo\)/)
  assert.match(css, /:root \{[^}]*--anil: #1F43A0/)
  assert.match(css, /:root\[data-modo="dark"\] \{[^}]*--anil: #9DB4FF/)
  assert.match(app, /dataset\.modo = modo/, 'app.js pone el modo de Deska en data-modo')
  assert.match(app, /deska\.on\('theme', ponerModo\)/, 'y lo cambia cuando la persona cambia el tema')
  // Fondo y texto siguen siendo los de Deska.
  assert.match(css, /body \{[^}]*background: var\(--deska-bg/)
  assert.match(css, /body \{[^}]*color: var\(--deska-text/)
})

test('el comprobante es un recibo: corte punteado arriba, abajo y entre partes, y sello', () => {
  assert.match(css, /\.recibo::before, \.recibo::after \{[^}]*dotted/)
  assert.match(css, /\.corte \{[^}]*dashed/)
  assert.match(html, /id="d-comprobante" class="tarjeta recibo"[^]*?<hr class="corte">[^]*?id="c-pruebas"[^]*?<hr class="corte">[^]*?class="sello"/)
  assert.match(css, /\.sello \{[^}]*rotate\(-8deg\)/)
})

test('los 3 ejemplos en el orden de la App; el 2.º sin foto y con los precios escritos', () => {
  const ejemplos = [...html.matchAll(/class="ejemplo" data-texto="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(ejemplos, [
    'Quiero vender mis tamales en línea',
    'Este es mi menú: tamal verde $25, rojo $25 y de dulce $22. Quiero mi página para que me pidan.',
    'Tengo una estética y quiero que mis clientas me encuentren y me escriban',
  ])
  assert.doesNotMatch(html, /type="file"/, 'el panel no manda fotos')
  assert.doesNotMatch(html, /data-texto="[^"]*foto/i, 'ningún ejemplo promete una foto')
})

test('cada opción del revisor muestra el precio arriba y de dónde salió abajo', () => {
  const linea = app.match(/^const partesOpcion = (.*)$/m)
  assert.ok(linea, 'app.js define partesOpcion en una línea')
  const partesOpcion = new Function(`return ${linea[1]}`)()
  assert.deepEqual(partesOpcion('$28, lo escribiste tú'), ['$28', 'lo escribiste tú'])
  assert.deepEqual(partesOpcion('$1,250, así lo leyó el jefe en tu foto'), ['$1,250', 'así lo leyó el jefe en tu foto'])
  assert.deepEqual(partesOpcion('$1,250'), ['$1,250', ''])
  assert.deepEqual(partesOpcion('Otro precio'), ['Otro precio', ''])
  assert.deepEqual(partesOpcion('Sí, a $22'), ['Sí, a $22', ''])
  assert.match(app, /responder\(o, ev\.currentTarget\)/, 'se responde con la opción entera')
})
