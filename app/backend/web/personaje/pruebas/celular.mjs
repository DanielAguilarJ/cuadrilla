// Pruebas a 390 px (el video final se graba en tamaño celular), con veredicto y una secuencia de capturas:
// 1) en el reparto la cámara se acerca a quien recibe cada nota, en orden (página, cartel, posts);
// 2) Don Beto se ve entero en todo su camino al sellar: ninguna muñeca más cercana lo tapa.
// Uso: node pruebas/celular.mjs <url-base-de-personaje/> <carpeta-salida>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [, , base, salida] = process.argv;
fs.mkdirSync(salida, { recursive: true });
const TAPADO_MAX = 0.1; // parte de su silueta que puede quedar detrás de otra muñeca
const nav = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const fallas = [];
const r = {};
async function pagina() {
  const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const pg = await ctx.newPage();
  const errores = [];
  pg.on('pageerror', (e) => errores.push(String(e)));
  return { ctx, pg, errores };
}
const sonda = (pg) => pg.evaluate(() => Object.assign({ linea: document.querySelector('.cp-linea').textContent }, CuadrillaPersonaje._sonda()));
try {
  { // 1) reparto: el encargo desde el principio, como lo ve la persona
    const { ctx, pg, errores } = await pagina();
    await pg.goto(base + 'demo.html?caso=preguntas');
    const muestras = []; let previo = '', n = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 16000) {
      const s = await sonda(pg).catch(() => null);
      if (s && s.foco) {
        s.t = Date.now() - t0; muestras.push(s);
        if (s.foco !== previo && /^jefe\+/.test(s.foco)) { await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `reparto-${++n}-${s.foco.replace('jefe+', '')}.png`) }); }
        previo = s.foco;
        if (/se ponen a trabajar/.test(s.linea)) break;
      }
      await pg.waitForTimeout(60);
    }
    const general = Math.max(...muestras.filter((s) => s.foco === 'general').map((s) => s.d));
    const orden = [];
    muestras.forEach((s) => { const p = s.foco.replace('jefe+', ''); if (/^jefe\+/.test(s.foco) && orden[orden.length - 1] !== p) orden.push(p); });
    const cerca = {};
    ['pagina', 'cartel', 'posts'].forEach((p) => {
      cerca[p] = muestras.some((s) => s.foco === 'jefe+' + p && Math.abs(s.centro[p]) < 0.8 && s.d < general * 0.9);
    });
    r.reparto = { orden, cerca, distanciaGeneral: general, muestras: muestras.length, errores };
    if (orden.join() !== 'pagina,cartel,posts') fallas.push('reparto: orden de la cámara ' + (orden.join() || 'ninguno'));
    Object.entries(cerca).forEach(([p, ok]) => { if (!ok) fallas.push('reparto: la cámara no se acercó a ' + p); });
    await ctx.close();
  }
  { // 2) Don Beto sella las tres piezas (montada justo en ese paso del rastro)
    const { ctx, pg, errores } = await pagina();
    await pg.goto(base + 'demo.html?caso=preguntas&hasta=17');
    let peor = { parte: 0 }, n = 0, ultima = 0, vistas = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 9000) {
      const s = await sonda(pg).catch(() => null);
      if (s && s.foco && /sello de «Revisado»/.test(s.linea)) {
        vistas++;
        if (s.tapado.parte > TAPADO_MAX) (r.tapados = r.tapados || []).push(Object.assign({ t: Date.now() - t0 }, s.tapado));
        if (s.tapado.parte > peor.parte) peor = Object.assign({ t: Date.now() - t0, foco: s.foco }, s.tapado);
        if (Date.now() - ultima > 650) { ultima = Date.now(); await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `don-beto-${String(++n).padStart(2, '0')}.png`) }); }
      }
      await pg.waitForTimeout(60);
    }
    r.donBeto = { peor, muestras: vistas, capturas: n, errores };
    if (!vistas) fallas.push('donBeto: no llegó el paso de sellar');
    if (peor.parte > TAPADO_MAX) fallas.push(`donBeto: ${peor.quien} le tapa ${Math.round(peor.parte * 100)} %`);
    await ctx.close();
  }
} finally { await nav.close(); }
console.log(JSON.stringify(r, null, 1));
if (fallas.length) { console.log('FALLA: ' + fallas.join(' | ')); process.exit(1); }
console.log('OK: celular con veredicto en verde');
