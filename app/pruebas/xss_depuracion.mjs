// M1: una opción del jefe con comillas o atributos no ejecuta JavaScript en /depuracion.
// Sirve depuracion.html con una API falsa cuya pregunta trae opciones peligrosas, la abre en el
// Chrome instalado (playwright-core de herramientas/, sin bajar navegadores), enfoca y toca cada
// botón y comprueba que no corrió nada y que cada botón manda su texto tal cual.
// Uso: node app/pruebas/xss_depuracion.mjs   (sale con 1 si falla)
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { chromium } = createRequire(join(raiz, 'herramientas', 'package.json'))('playwright-core');
const html = readFileSync(join(raiz, 'app', 'backend', 'depuracion.html'), 'utf8');

const OPCIONES = [
  `x' autofocus onfocus='document.body.dataset.xss=1' a='`,
  `"><img src=x onerror="document.body.dataset.xss=2">`,
  `</button><script>document.body.dataset.xss=3</script>`,
  `$22`,
];
const encargo = {
  id: '20261210-prueba', texto: 'prueba', estado: 'necesita_tu_ayuda', tareas: [], entrega: null,
  pregunta: { texto: '¿Cuánto cuesta?', opciones: OPCIONES, de: 'jefe' }, creado: '2026-12-10T00:00:00Z',
  actualizado: '2026-12-10T00:00:00Z', rechazado: false,
};
const respuestas = [];
const servidor = createServer((req, res) => {
  const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html); }
  if (req.url === '/api/encargos') return json([{ id: encargo.id, texto: 'prueba', estado: encargo.estado, creado: encargo.creado }]);
  if (req.url === `/api/encargos/${encargo.id}`) return json(encargo);
  if (req.url === `/api/encargos/${encargo.id}/rastro`) return json({ herramientas: [], turnos: [], comprobantes: [], historial: [] });
  if (req.method === 'POST' && req.url === `/api/encargos/${encargo.id}/respuesta`) {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { respuestas.push(JSON.parse(b).respuesta); json({ id: encargo.id }); });
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${servidor.address().port}`;
const navegador = await chromium.launch({ channel: 'chrome', headless: true });
let fallas = 0;
try {
  const pagina = await navegador.newPage();
  await pagina.goto(base + '/', { waitUntil: 'load' });
  await pagina.locator('.enc').first().click();
  await pagina.waitForSelector('.pregunta button');
  const botones = pagina.locator('.pregunta p button');
  const n = await botones.count();
  for (let i = 0; i < n; i++) { await botones.nth(i).focus(); await botones.nth(i).click(); }
  await pagina.waitForTimeout(800);
  const xss = await pagina.evaluate(() => document.body.dataset.xss || '');
  const textos = await botones.allTextContents();
  const enLinea = await pagina.evaluate(() => [...document.querySelectorAll('#detalle *')]
    .filter((el) => [...el.attributes].some((a) => a.name.startsWith('on'))).length);
  const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FALLA ') + msg); if (!cond) fallas++; };
  ok(xss === '', `no corrió JavaScript de una opción (dataset.xss=${JSON.stringify(xss)})`);
  ok(enLinea === 0, `sin manejadores en línea en el detalle (${enLinea})`);
  ok(JSON.stringify(textos.slice(0, OPCIONES.length)) === JSON.stringify(OPCIONES), 'cada botón muestra su opción tal cual');
  ok(JSON.stringify(respuestas.slice(0, OPCIONES.length)) === JSON.stringify(OPCIONES), `cada botón manda su opción tal cual (${respuestas.length})`);
} finally {
  await navegador.close();
  servidor.close();
}
console.log(fallas ? `RESULTADO: ${fallas} fallas` : 'RESULTADO: todo bien');
process.exit(fallas ? 1 : 0);
