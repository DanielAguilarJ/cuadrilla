// Saca de un archivo de JavaScript el texto exacto de una declaración de primer nivel: `function x`, `const X = …`,
// con o sin `export`. Lo usan la prueba de comun.test.mjs y quien vuelva a copiar las funciones de
// herramientas/lib/comun.mjs a deska-cartel/comun.mjs.
export function extraer(fuente, nombre) {
  const m = fuente.match(new RegExp(`^(?:export )?(?:function ${nombre}\\(|const ${nombre} = )`, 'm'))
  if (!m) return null
  const inicio = m.index
  const resto = fuente.slice(inicio)
  // Una línea que termina en «;» o sin llave abierta es una declaración de una línea.
  const primera = resto.split('\n')[0]
  if (!/[{[(]\s*$/.test(primera)) return primera.replace(/^export /, '')
  const fin = resto.search(/\n[}\]]\)?;?\n/)
  if (fin < 0) return null
  return resto.slice(0, fin + resto.slice(fin).indexOf('\n', 1)).replace(/^export /, '')
}

// Lo que deska-cartel/comun.mjs copia de herramientas/lib/comun.mjs, en este orden.
export const COPIADAS = ['exigir', 'texto', 'TIPOS_NEGOCIO', 'PALABRAS', 'numeroLegible', 'palabras', 'numeroWhatsapp',
  'NUMERO_PRECIO', 'decimalDe', 'leerPrecio', 'precioTexto']
