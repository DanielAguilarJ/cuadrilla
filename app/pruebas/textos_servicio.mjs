// La pantalla de entrega de la App dice «servicios» y «cita» cuando el encargo es de tipo servicio,
// y la frase de siempre en comida (entregas/deska-r4.md, «Para el núcleo»).
// Sirve la App (index.html y web/) con una API falsa, abre la entrega en el Chrome instalado
// (playwright-core de herramientas/, sin bajar navegadores) y lee el texto de la tarjeta de la página.
// Uso: node app/pruebas/textos_servicio.mjs   (sale con 1 si falla)
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const web = join(raiz, 'app', 'backend', 'web');
const { chromium } = createRequire(join(raiz, 'herramientas', 'package.json'))('playwright-core');

const encargo = (id, tipo, nombre) => ({
  id, texto: 'prueba', estado: 'listo', tipo, rechazado: false, pregunta: null,
  creado: '2026-12-10T00:00:00Z', actualizado: '2026-12-10T00:05:00Z',
  tareas: [{ id: 'jefe', rol: 'jefe', titulo: 'Entender tu encargo', estado: 'lista', detalle: 'listo', actualizado: '2026-12-10T00:05:00Z' }],
  entrega: { resumen: `«${nombre}» ya tiene su página en internet.`, enlaces: [{ titulo: 'Tu página', url: 'about:blank' }],
    archivos: [], comprobante: [{ prueba: 'La página abre', resultado: 'ok', evidencia: '200' }], url_despliegue: '' },
});
const ENCARGOS = {
  '20261210-comida': encargo('20261210-comida', 'comida', 'Tamales Doña Chayo'),
  '20261210-servicio': encargo('20261210-servicio', 'servicio', 'Estética Lupita'),
};
const TIPOS = { '.js': 'text/javascript', '.css': 'text/css' };
const servidor = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(readFileSync(join(web, 'index.html'))); }
  const w = url.pathname.match(/^\/web\/(estilos\.css|iconos\.js|cuadrilla\.js)$/);
  if (w) { res.writeHead(200, { 'Content-Type': TIPOS[w[1].slice(w[1].lastIndexOf('.'))] }); return res.end(readFileSync(join(web, w[1]))); }
  const e = url.pathname.match(/^\/api\/encargos\/([\w-]+)$/);
  if (e && ENCARGOS[e[1]]) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(ENCARGOS[e[1]])); }
  if (url.pathname === '/api/encargos') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('[]'); }
  res.writeHead(404); res.end();
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${servidor.address().port}`;
const navegador = await chromium.launch({ channel: 'chrome', headless: true });
let fallas = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FALLA ') + msg); if (!cond) fallas++; };
try {
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 } });
  const esperado = {
    '20261210-comida': 'Mándala a tus clientes. Desde ahí ven lo que vendes y te piden por WhatsApp.',
    '20261210-servicio': 'Mándala a tus clientes. Desde ahí ven tus servicios y te piden cita por WhatsApp.',
  };
  for (const [id, frase] of Object.entries(esperado)) {
    const pagina = await ctx.newPage();
    await pagina.goto(`${base}/#/e/${id}/entrega`, { waitUntil: 'load' });
    await pagina.locator('#e-piezas .pieza-pagina p.suave').first().waitFor({ timeout: 10000 });
    const texto = (await pagina.locator('#e-piezas .pieza-pagina p.suave').first().textContent()).trim();
    ok(texto === frase, `${ENCARGOS[id].tipo}: «${texto}»`);
    await pagina.close();
  }
} finally {
  await navegador.close();
  servidor.close();
}
console.log(fallas ? `RESULTADO: ${fallas} fallas` : 'RESULTADO: todo bien');
process.exit(fallas ? 1 : 0);
