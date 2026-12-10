// Ayuda para revisar a ojo: toma capturas de página completa a 390 px y 1280 px.
// Uso: node pruebas/capturas.mjs <archivo-o-url> <carpeta-salida>
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { abrirChrome } from '../lib/comun.mjs';

const [origen, salida] = process.argv.slice(2);
if (!origen || !salida) {
  console.error('Uso: node pruebas/capturas.mjs <archivo-o-url> <carpeta-salida>');
  process.exit(1);
}
const url = /^https?:/.test(origen) ? origen : pathToFileURL(resolve(origen)).href;
mkdirSync(salida, { recursive: true });
const navegador = await abrirChrome();
try {
  for (const [ancho, alto, escala] of [[390, 844, 2], [1280, 800, 1]]) {
    const pagina = await navegador.newPage({ viewport: { width: ancho, height: alto }, deviceScaleFactor: escala, isMobile: ancho < 500, hasTouch: ancho < 500 });
    await pagina.goto(url, { waitUntil: 'load' });
    await pagina.screenshot({ path: join(salida, `captura-${ancho}-arriba.png`) });
    await pagina.screenshot({ path: join(salida, `captura-${ancho}-completa.png`), fullPage: true });
    await pagina.close();
  }
} finally {
  await navegador.close();
}
console.log('Capturas en', resolve(salida));
