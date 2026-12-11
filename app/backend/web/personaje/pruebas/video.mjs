// Graba la demo con el Chrome instalado (playwright-core + screencast de CDP, sin bajar el ffmpeg de
// Playwright): un encargo real de punta a punta. Deja cuadros JPEG y una lista para el ffmpeg del sistema.
// Uso: node pruebas/video.mjs <url-base-de-personaje/> <carpeta-salida> <caso> <vel> <segundos> [ancho alto tema]
// Después: ffmpeg -f concat -safe 0 -i <salida>/lista.txt -vf "fps=30,format=yuv420p" -c:v libx264 -crf 22 video.mp4
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [, , base, salida, caso = 'preguntas', vel = '1.5', seg = '45', w = '1280', h = '720', tema = 'claro'] = process.argv;
fs.mkdirSync(salida, { recursive: true });
const nav = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const ctx = await nav.newContext({ viewport: { width: +w, height: +h }, colorScheme: tema === 'oscuro' ? 'dark' : 'light' });
const pg = await ctx.newPage();
const cdp = await ctx.newCDPSession(pg);
const cuadros = [];
cdp.on('Page.screencastFrame', async (f) => {
  const n = cuadros.length;
  const nombre = `c${String(n).padStart(5, '0')}.jpg`;
  fs.writeFileSync(path.join(salida, nombre), Buffer.from(f.data, 'base64'));
  cuadros.push({ nombre, t: f.metadata.timestamp });
  try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (_) { /* ya cerró */ }
});
await pg.goto(`${base}demo.html?caso=${caso}&vel=${vel}`);
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: +w, maxHeight: +h, everyNthFrame: 1 });
await pg.waitForTimeout(+seg * 1000);
await cdp.send('Page.stopScreencast');
await ctx.close();
await nav.close();
// El screencast solo manda cuadros cuando la pantalla cambia: cada cuadro dura hasta el siguiente.
const lineas = [];
cuadros.forEach((c, i) => {
  const d = i + 1 < cuadros.length ? cuadros[i + 1].t - c.t : 1;
  lineas.push(`file '${c.nombre}'`, `duration ${Math.max(0.001, d).toFixed(3)}`);
});
if (cuadros.length) lineas.push(`file '${cuadros[cuadros.length - 1].nombre}'`);
fs.writeFileSync(path.join(salida, 'lista.txt'), lineas.join('\n') + '\n');
console.log(JSON.stringify({ cuadros: cuadros.length, segundos: cuadros.length ? cuadros[cuadros.length - 1].t - cuadros[0].t : 0 }));
