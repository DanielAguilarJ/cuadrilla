// Capturas y medidas de la demo con el Chrome instalado (playwright-core, canal chrome; no baja navegadores).
// Uso: node pruebas/capturas.mjs <url-base-de-personaje/> <carpeta-salida> [lista de tomas separadas por coma]
// Toma: ancho,alto,tema,caso,hasta,espera_ms,nombre[,extra]   (extra: reducido | sinwebgl | vestidor | lenta4x)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [, , base, salida, ...resto] = process.argv;
fs.mkdirSync(salida, { recursive: true });
const tomas = resto.join(' ').split(';').map((s) => s.trim()).filter(Boolean).map((s) => {
  const [w, h, tema, caso, hasta, espera, nombre, extra] = s.split(',').map((x) => x.trim());
  return { w: +w, h: +h, tema, caso, hasta: +hasta, espera: +espera, nombre, extra: extra || '' };
});
const navegador = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const informe = [];
try {
  for (const t of tomas) {
    const ctx = await navegador.newContext({
      viewport: { width: t.w, height: t.h }, deviceScaleFactor: t.w <= 430 ? 2 : 1,
      colorScheme: t.tema === 'oscuro' ? 'dark' : 'light', reducedMotion: t.extra === 'reducido' ? 'reduce' : 'no-preference',
    });
    const pg = await ctx.newPage();
    const errores = [];
    pg.on('pageerror', (e) => errores.push(String(e)));
    pg.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(m.text()); });
    if (t.extra === 'lenta4x') { const cdp = await ctx.newCDPSession(pg); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
    const url = `${base}demo.html?caso=${t.caso}${t.hasta ? `&hasta=${t.hasta}` : ''}${t.extra === 'sinwebgl' ? '&sinwebgl=1' : ''}`;
    const t0 = Date.now();
    await pg.goto(url, { waitUntil: 'load' });
    await pg.waitForTimeout(t.espera);
    if (t.extra === 'vestidor') {
      await pg.click('#vestidor');
      await pg.waitForTimeout(500);
      await pg.fill('input[name=nombre]', 'Doña Chayo');
      await pg.locator('label.cp-op', { hasText: 'Jefa' }).click();
      await pg.locator('label.cp-op', { hasText: 'Turquesa' }).click();
      await pg.locator('label.cp-op', { hasText: 'Trenzas' }).click();
      await pg.locator('label.cp-op', { hasText: 'Sombrero' }).click();
      await pg.evaluate(() => { const h = document.querySelector('#cp-vestidor'); if (h) h.scrollTop = 0; });
      await pg.waitForTimeout(1200);
    }
    const ruta = path.join(salida, t.nombre + '.png');
    await pg.screenshot({ path: ruta, fullPage: false });
    const m = await pg.evaluate(() => (window.CuadrillaPersonaje ? window.CuadrillaPersonaje.medidas() : null));
    const linea = await pg.evaluate(() => { const l = document.querySelector('.cp-linea'); return l ? l.textContent : ''; });
    const lienzos = await pg.evaluate(() => document.querySelectorAll('canvas.cp-lienzo').length);
    informe.push({ nombre: t.nombre, url, ms: Date.now() - t0, linea, lienzos, medidas: m, errores });
    await ctx.close();
  }
} finally {
  await navegador.close();
}
fs.writeFileSync(path.join(salida, 'informe.json'), JSON.stringify(informe, null, 1));
console.log(JSON.stringify(informe.map((i) => ({ n: i.nombre, linea: i.linea, lienzos: i.lienzos, err: i.errores.slice(0, 3), m: i.medidas && { fps: i.medidas.fpsMediana, p95: i.medidas.p95ms, primer: i.medidas.primerCuadroMs, carga: i.medidas.cargaMs, modo: i.medidas.modo, acc: i.medidas.acciones, cola: i.medidas.enCola, desc: i.medidas.desconocidos, error: i.medidas.error } })), null, 1));
