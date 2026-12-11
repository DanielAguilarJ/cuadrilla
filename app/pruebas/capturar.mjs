// Capturas de las pantallas de la App a 390 px (celular) y 1280 px, con el Chrome instalado.
// Uso: node app/pruebas/capturar.mjs <base> <carpeta> nombre=#/ruta [nombre=#/ruta ...]
// Usa playwright-core de herramientas/node_modules (no baja navegadores). Un navegador a la vez.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { chromium } = createRequire(join(raiz, 'herramientas', 'package.json'))('playwright-core');
const [base, carpeta, ...rutas] = process.argv.slice(2);
mkdirSync(carpeta, { recursive: true });
const navegador = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [ancho, alto, movil, oscuro] of [[390, 844, true, false], [1280, 800, false, false], [390, 844, true, true]]) {
    const ctx = await navegador.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: movil ? 2 : 1,
      isMobile: movil, colorScheme: oscuro ? 'dark' : 'light', locale: 'es-MX', timezoneId: 'America/Mexico_City' });
    const errores = [];
    for (const r of rutas) {
      const corte = r.indexOf('='); // solo el primer «=»: la ruta puede traer ?v=opciones
      const [nombre, hash] = [r.slice(0, corte), r.slice(corte + 1)];
      const pagina = await ctx.newPage();
      pagina.on('pageerror', (e) => errores.push(String(e)));
      await pagina.goto(base + '/' + hash, { waitUntil: 'load' });
      await pagina.waitForTimeout(2500);
      const archivo = join(carpeta, `${nombre}-${ancho}${oscuro ? '-oscuro' : ''}.png`);
      await pagina.screenshot({ path: archivo, fullPage: true });
      console.log(archivo);
      await pagina.close();
    }
    if (errores.length) console.log('ERRORES JS:', errores.join(' | '));
    await ctx.close();
  }
} finally {
  await navegador.close();
}
