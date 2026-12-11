// Deska r11: hallazgos N1, N2, N6, N7, N8 y N12 de revision/r9-impeccable.md en el panel. Sin navegador: se sacan
// funciones de app.js y se corren con un DOM mínimo de mentira, o se lee el HTML. N6 y N1 (la página del código) también
// están en textos.test.mjs e impeccable.test.mjs; lo del puente, en puente/test/.
//
//   node --test deska/test/r11.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const fuente = leer('../app.js')
// Sin comentarios: los que explican el cambio citan los textos viejos.
const app = fuente.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
const html = leer('../index.html').replace(/<!--[^]*?-->/g, '')
const laAppJs = leer('../../app/backend/web/cuadrilla.js')

const constante = (nombre) => {
  const m = app.match(new RegExp(`^const ${nombre} = (.*)$`, 'm'))
  assert.ok(m, `app.js define ${nombre} en una línea`)
  return new Function(`return ${m[1]}`)()
}
const funcion = (nombre) => {
  const m = app.match(new RegExp(`^function ${nombre}\\([^]*?\\n\\}`, 'm'))
  assert.ok(m, `app.js define ${nombre}`)
  return m[0]
}
const esHttps = constante('esHttps')

// botonAbrir con un h() que guarda lo que recibe y un deska.openUrl que falla con el código dado.
function boton(url, fallo) {
  const copiar = []
  const h = (tag, props, ...hijos) => ({ tag, props, hijos })
  const deska = { openUrl: async () => { if (fallo) throw Object.assign(new Error(fallo), { code: fallo }) } }
  const crear = new Function('h', 'icono', 'esHttps', 'mostrarError', 'enlaceParaCopiar', 'deska', `${funcion('botonAbrir')}\nreturn botonAbrir`)
  const b = crear(h, () => null, esHttps, () => {}, (u) => copiar.push(u), deska)('Abrir mi página', url, 'principal')
  return { b, copiar }
}

test('N7: si Deska no abre el enlace, no se le pide cambiar permisos: queda el enlace seleccionado para copiarlo', async () => {
  const url = 'https://cuadrilla-tamales-abcd1234.pages.dev/'
  for (const codigo of ['permission_denied', 'host_error', 'rate_limited']) {
    const { b, copiar } = boton(url, codigo)
    await b.props.onclick()
    assert.deepEqual(copiar, [url], `con ${codigo} ofrece copiar el enlace`)
  }
  // Ella pulsó Cancelar o el clic no llegó: no hay error que mostrar. Y si abrió, tampoco.
  for (const codigo of ['declined', 'not_focused', null]) {
    const { b, copiar } = boton(url, codigo)
    await b.props.onclick()
    assert.deepEqual(copiar, [], `con ${codigo} no muestra nada`)
  }
  assert.doesNotMatch(html + app, /permisos del panel|Actívalo/)

  // enlaceParaCopiar de verdad, con un DOM de mentira: el aviso dice qué hacer y el enlace queda seleccionado.
  const hecho = { hidden: true }
  const el = { replaceChildren: (...x) => { hecho.hijos = x }, set hidden(v) { hecho.hidden = v } }
  const document = { createRange: () => ({ selectNodeContents(n) { this.nodo = n } }) }
  const window = { getSelection: () => ({ removeAllRanges() { hecho.limpio = true }, addRange(r) { hecho.seleccion = r.nodo } }) }
  const h = (tag, props, ...hijos) => ({ tag, hijos })
  new Function('$', 'h', 'document', 'window', `${funcion('enlaceParaCopiar')}\nreturn enlaceParaCopiar`)(() => el, h, document, window)(url)
  assert.equal(hecho.hijos[0], 'No se pudo abrir aquí. Copia el enlace y ábrelo en tu navegador: ')
  assert.deepEqual(hecho.hijos[1], { tag: 'code', hijos: [url] })
  assert.equal(hecho.hidden, false)
  assert.ok(hecho.limpio && hecho.seleccion === hecho.hijos[1], 'el enlace queda seleccionado, listo para ⌘C')
  assert.match(html, /<p id="e-abrir" class="aviso-error" role="alert" hidden><\/p>/, 'el aviso se anuncia')
})

test('N8: una pieza que no se subió dice qué pasó y qué hacer, sin «en la computadora donde corre»', () => {
  const textoLocal = constante('textoLocal')
  assert.equal(textoLocal(1), 'Esta pieza no se pudo subir a internet. Ábrela en Cuadrilla, en tu Mac.')
  assert.equal(textoLocal(3), 'Estas piezas no se pudieron subir a internet. Ábrelas en Cuadrilla, en tu Mac.')
  assert.match(app, /\$\('x-local'\)\.textContent = locales \? textoLocal\(locales\) : ''/)
  assert.match(app, /\$\('x-local'\)\.hidden = !locales/)
  assert.match(html, /<p id="x-local" class="terciario" hidden><\/p>/)
  // El botón de una pieza sin subir, apagado, dice cuál es.
  const { b } = boton('http://127.0.0.1:5492/archivos/x/cartel.pdf')
  assert.equal(b.props.disabled, true)
  assert.equal(b.hijos.at(-1), 'Abrir mi página · no se subió')
  assert.equal(b.props.title, 'No se pudo subir a internet. Ábrela en Cuadrilla, en tu Mac.')
  assert.doesNotMatch(html + app, /donde corre|Lo marcado «en tu Mac»|· en tu Mac/)
})

test('N2: los posts dicen que su texto está en la App de Cuadrilla', () => {
  assert.ok(app.includes("h('p', { class: 'secundario' }, 'Aquí abres la imagen de cada una. El texto de cada publicación está en la App de Cuadrilla, en tu Mac.')"))
  assert.doesNotMatch(app, /Imagen y texto listos/, 'ya no promete el texto en el panel')
  assert.doesNotMatch(app, /Copiar texto/, 'ni ofrece copiarlo: el puente no lo sube')
})

test('N12: el subtítulo dice para qué negocio trabaja, como la App', () => {
  const nombreNegocio = constante('nombreNegocio')
  assert.equal(nombreNegocio({ negocio: { tipo: 'comida', nombre: ' Tamales Doña Chayo ' } }), 'Tamales Doña Chayo')
  for (const d of [undefined, {}, { negocio: null }, { negocio: { tipo: 'comida' } }, { negocio: { nombre: 5 } }]) {
    assert.equal(nombreNegocio(d), '', `sin nombre: ${JSON.stringify(d)}`)
  }
  assert.match(laAppJs, /`Para <b class="del-negocio">\$\{esc\(neg\.nombre\)\}<\/b> · `/, 'la App dice «Para <nombre> · »')
  assert.match(app, /\$\('d-sub'\)\.replaceChildren\(\.\.\.\(negocio \? \['Para ', h\('b', \{\}, negocio\), ' · '\] : \[\]\), sub\)/)
  assert.doesNotMatch(app, /\$\('d-sub'\)\.textContent/, 'el nombre va como texto en un <b>, nunca como HTML')
})

test('N1 y N6: ningún texto nuevo explica cómo está armado el sistema', () => {
  const nuevos = [
    'En tu Mac se abre sola una ventana con un código de 8 letras. Escríbelo aquí.',
    'Si tu Mac tiene el Dictado encendido, también puedes dictar aquí.',
    constante('textoLocal')(1), constante('textoLocal')(2),
    'No se pudo abrir aquí. Copia el enlace y ábrelo en tu navegador: ',
    'Aquí abres la imagen de cada una. El texto de cada publicación está en la App de Cuadrilla, en tu Mac.',
  ]
  for (const t of nuevos) {
    assert.ok((html + app).includes(t), `el panel dice «${t}»`)
    assert.doesNotMatch(t, /puente|relevo|servidor|127\.0\.0\.1|permiso|Ajustes|localhost|corre/i, t)
  }
})
