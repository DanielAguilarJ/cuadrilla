// deska-cartel/comun.mjs copia funciones puras de herramientas/lib/comun.mjs (que no carga en un panel). Esta prueba
// falla si alguna deja de ser igual letra por letra, y pasa los mismos casos de precio que el motor y las herramientas.
//
//   node --test deska-cartel/test/comun.test.mjs

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { extraer, COPIADAS } from './extraer.mjs'
import { leerPrecio, precioTexto, numeroWhatsapp, numeroLegible } from '../comun.mjs'

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const original = leer(process.env.COMUN_ORIGINAL || '../../herramientas/lib/comun.mjs')
const copia = leer('../comun.mjs')

test('cada función copiada sigue igual a la de herramientas/lib/comun.mjs', () => {
  for (const nombre of COPIADAS) {
    const a = extraer(original, nombre)
    const b = extraer(copia, nombre)
    assert.ok(a, `herramientas/lib/comun.mjs ya no tiene ${nombre}`)
    assert.ok(b, `deska-cartel/comun.mjs no tiene ${nombre}`)
    assert.equal(b, a, `${nombre} cambió en herramientas/lib/comun.mjs: vuelve a copiarla`)
  }
})

test('la copia no importa nada: carga en el panel, sin node:fs ni red', () => {
  assert.doesNotMatch(copia, /^\s*import\b/m)
  assert.doesNotMatch(copia, /\bfetch\(|\bnew Function\b|\beval\(/)
})

test('los precios se leen como en el motor (app/pruebas/vectores-precio.json)', () => {
  const { casos } = JSON.parse(leer('../../app/pruebas/vectores-precio.json'))
  assert.ok(casos.length >= 5)
  for (const c of casos) {
    const r = leerPrecio(c.entrada)
    assert.equal(r.resultado, c.resultado, `leerPrecio(${JSON.stringify(c.entrada)})`)
    assert.equal(r.precio === null ? null : r.precio.toFixed(2), c.esperado, `leerPrecio(${JSON.stringify(c.entrada)})`)
  }
  for (const [n, t] of [[25, '$25'], [25.5, '$25.50'], [1250, '$1,250']]) assert.equal(precioTexto(n), t)
})

test('el WhatsApp ficticio de la demo se escribe como en el cartel del encargo', () => {
  assert.equal(numeroLegible(numeroWhatsapp('52 55 0000 0000')), '55 0000 0000')
  assert.equal(numeroLegible(numeroWhatsapp('55 0000 0000')), '55 0000 0000')
  assert.throws(() => numeroWhatsapp('123'))
})
