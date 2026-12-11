// r7 del panel de Deska, sin navegador:
// 1. La línea de los precios releídos nombra la foto solo si el encargo la trae. El puente no sube la foto; lo dice
//    el revisor, que nombra lo que leyó (app/backend/motor.py, _fuente).
// 2. La tarea cortada por la pausa por cuota no lleva el borde ni el icono rojos de una falla.
//
//   node --test deska/test/foto-y-pausa.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const app = leer('../app.js')
const css = leer('../app.css')
const motor = leer('../../app/backend/motor.py')
const comparar = leer('../../app/backend/comparar.py')

const bloque = app.match(/\/\/ --- pruebas en palabras -+\n([^]*?)\n\/\/ --- fin de las pruebas en palabras/)
assert.ok(bloque, 'app.js tiene el bloque de las pruebas en palabras')
const { lineaPrecios } = new Function(`${bloque[1]}\nreturn { lineaPrecios }`)()

// Un encargo como lo sube el puente: la tarea del revisor y el comprobante, con las frases que escribe el núcleo.
const encargo = (fuente, filas = true) => ({
  estado: 'listo',
  tareas: [{ id: 'revisor', rol: 'revisor', estado: 'lista', detalle: fuente ? `Comprobó 12 de 12 pruebas. El revisor volvió a leer ${fuente}: 3 de 3 precios coinciden.` : 'Comprobó 12 de 12 pruebas.' }],
  entrega: { comprobante: [
    { prueba: 'Productos y precios', resultado: 'ok', evidencia: 'Encontramos en tu página tus 3 productos, con los mismos precios.' },
    ...(filas && fuente ? [{ prueba: 'Precio: Tamal verde', resultado: 'ok', evidencia: `El revisor leyó $25 en ${fuente}: es el mismo precio de tu página.` }] : []),
    { prueba: 'Precio: Tamal de dulce', resultado: 'ok', evidencia: 'Tú confirmaste $22.' },
  ] },
})

test('el núcleo nombra la fuente así: «tu mensaje» sin foto; «tu menú» o «tu lista de precios» con foto', () => {
  assert.match(motor, /if not e\.get\("foto"\):\n\s+return "tu mensaje"\n\s+return "tu lista de precios" if cls\._servicio\(e\) else "tu menú"/)
  assert.match(motor, /detalle \+= " " \+ comparar\.frase\(e\["cotejo"\], self\._fuente\(e\)\)/, 'el detalle final del revisor lleva la fuente')
  assert.match(comparar, /texto = f"El revisor volvió a leer \{fuente\}: /)
  // Núcleo r12 (8a7e163): un precio que dijo la persona es «Tú nos dijiste $45», sin fuente; los demás siguen
  // «El revisor leyó $25 en <fuente>».
  assert.match(comparar, /de = "Tú nos dijiste" if _dicho\(p\["nombre"\], lp, dichos\) else "El revisor leyó"/)
  assert.match(comparar, /en = "" if de == "Tú nos dijiste" else f" en \{fuente\}"/)
  assert.match(comparar, /"evidencia": f"\{de\} \{pesos\(lp\)\}\{en\}: es el mismo precio de tu página\."/)
})

test('un encargo sin foto (el del panel) no habla de una foto', () => {
  assert.equal(lineaPrecios(encargo('tu mensaje')), 'El revisor volvió a leer cada precio en tu mensaje:')
  assert.equal(lineaPrecios(encargo('tu mensaje', false)), 'El revisor volvió a leer cada precio en tu mensaje:', 'basta el detalle del revisor')
})

test('un encargo con foto (hecho en la App) sí la nombra', () => {
  assert.equal(lineaPrecios(encargo('tu menú')), 'El revisor volvió a leer cada precio en tu mensaje y tu foto:')
  assert.equal(lineaPrecios(encargo('tu lista de precios')), 'El revisor volvió a leer cada precio en tu mensaje y tu foto:')
})

test('sin la frase del revisor no se dice dónde leyó, y menos una foto', () => {
  assert.equal(lineaPrecios(encargo(null)), 'El revisor volvió a leer cada precio:')
  assert.equal(lineaPrecios({}), 'El revisor volvió a leer cada precio:')
  assert.equal(lineaPrecios(undefined), 'El revisor volvió a leer cada precio:')
})

test('la línea que se pinta es la de lineaPrecios, no una fija', () => {
  assert.match(app, /const linea = lineaPrecios\(d\)/)
  assert.match(app, /h\('p', \{ class: 'terciario' \}, linea\)/)
  assert.equal((app.match(/en tu mensaje y tu foto/g) || []).length, 1, 'la foto solo sale en la rama con foto')
})

const linea = app.match(/^const esPausa = (.*)$/m)
const lineaEstado = app.match(/^const estadoTarea = (.*)$/m)
assert.ok(linea && lineaEstado, 'app.js define esPausa y estadoTarea en una línea')
const estadoTarea = new Function(`const esPausa = ${linea[1]}\nreturn ${lineaEstado[1]}`)()

test('en pausa, la tarea cortada se marca «pausa» y no «fallo»; sin sin_cuota sigue siendo fallo', () => {
  const pausa = { estado: 'fallo', sin_cuota: true }
  assert.equal(estadoTarea(pausa, { estado: 'fallo' }), 'pausa')
  assert.equal(estadoTarea(pausa, { estado: 'lista' }), 'lista')
  assert.equal(estadoTarea(pausa, { estado: 'pendiente' }), 'pendiente')
  assert.equal(estadoTarea({ estado: 'fallo' }, { estado: 'fallo' }), 'fallo')
  assert.equal(estadoTarea({ estado: 'fallo', sin_cuota: false }, { estado: 'fallo' }), 'fallo')
  assert.match(app, /'data-estado': estadoTarea\(d, t\)/)
})

test('el estilo de pausa es el de espera, sin rojo', () => {
  const reglas = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1].trim(), cuerpo: m[2] }))
  for (const r of reglas.filter((x) => /data-estado="pausa"/.test(x.sel))) {
    assert.doesNotMatch(r.cuerpo, /--(fallo|tinte-fallo)/, `«${r.sel}» no usa los colores de falla`)
  }
  const caja = reglas.find((x) => x.sel.includes('.tarea[data-estado="pausa"] .icono-caja'))
  assert.ok(caja, 'la caja del icono en pausa tiene estilo')
  assert.ok(caja.sel.includes('.tarea[data-estado="pendiente"] .icono-caja'), 'es la misma regla que la tarea en espera')
  assert.ok(!reglas.some((x) => /data-estado="pausa"/.test(x.sel) && /border-color/.test(x.cuerpo)), 'la tarjeta en pausa no cambia el borde')
})
