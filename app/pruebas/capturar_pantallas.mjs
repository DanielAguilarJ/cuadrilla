// Capturas de cada pantalla y estado de la App contra la API falsa (api_falsa.mjs): 390 y 1280 px, claro y oscuro.
// Ningún lado pasa de 2000 px: una página larga sale en tramos (-1, -2...). Chrome instalado, sin bajar navegadores.
// Uso: node app/pruebas/capturar_pantallas.mjs <carpeta> [--web carpeta] [--imagenes carpeta] [--menu foto] [--solo a,b]
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, extname } from 'node:path';
import { NEGOCIO, RAIZ, TEXTO, servirFalsa } from './api_falsa.mjs';

const { chromium } = createRequire(join(RAIZ, 'herramientas', 'package.json'))('playwright-core');
const args = process.argv.slice(2);
const carpeta = resolve(args[0] || '.');
const opt = Object.fromEntries(args.slice(1).reduce((acc, v, i, l) => (v.startsWith('--') ? [...acc, [v.slice(2), l[i + 1]]] : acc), []));
const solo = opt.solo ? opt.solo.split(',') : null;

// La foto del menú: la que se pase con --menu o un dibujo de relleno.
const MENU_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#FBF6EA"/>
<g font-family="Bradley Hand, Marker Felt, cursive" font-size="64" fill="#2A3A6A"><text x="90" y="170">Tamales Doña Chayo</text>
<text x="90" y="330">Verde de pollo  $25</text><text x="90" y="450">Rojo de puerco  $25</text><text x="90" y="570">Rajas con queso $25</text>
<text x="90" y="690">De dulce  $22</text><text x="90" y="810">Atole  $20</text><text x="90" y="930">Champurrado $25</text></g></svg>`;
const menu = opt.menu ? { name: 'menu' + extname(opt.menu), mimeType: extname(opt.menu) === '.png' ? 'image/png' : 'image/jpeg', buffer: readFileSync(opt.menu) }
  : { name: 'menu.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(MENU_SVG) };
const menuDatos = `data:${menu.mimeType};base64,${menu.buffer.toString('base64')}`;

// Reconocedor de voz falso que se queda escuchando con un texto a medias (para la captura del dictado).
const VOZ_FALSA = () => {
  class Falso {
    constructor() { this.lang = ''; this.continuous = false; this.interimResults = false; }
    start() {
      setTimeout(() => this.onstart && this.onstart(), 30);
      setTimeout(() => {
        const r = [{ transcript: 'quiero vender mis tamales en línea, vendo de lunes a sábado' }]; r.isFinal = false;
        this.onresult && this.onresult({ resultIndex: 0, results: [r] });
      }, 200);
    }
    stop() { setTimeout(() => this.onend && this.onend(), 30); }
    abort() { this.stop(); }
  }
  window.SpeechRecognition = Falso;
};
// Reconocedor falso al que la persona le negó el micrófono (B3 de r7-uso).
const VOZ_SIN_PERMISO = () => {
  class Falso {
    start() { setTimeout(() => { this.onerror && this.onerror({ error: 'not-allowed' }); this.onend && this.onend(); }, 60); }
    stop() {} abort() {}
  }
  window.SpeechRecognition = Falso;
};

const ESCENAS = [
  ['pedir', '#/'],
  ['pedir-foto', '#/', async (p) => { await p.locator('#foto').setInputFiles(menu); await p.waitForTimeout(600); }],
  ['pedir-vacio', '#/', async (p) => { await p.locator('#enviar').click(); }],
  ['pedir-sin-conexion', '#/', async (p) => {
    await p.route('**/api/encargos', (r) => (r.request().method() === 'POST' ? r.abort('connectionrefused') : r.continue()));
    await p.locator('#texto').fill(TEXTO); await p.locator('#enviar').click(); await p.waitForTimeout(500);
  }],
  ['pedir-dictando', '#/', async (p) => { const b = p.locator('[data-dictar]').first(); if (await b.count()) { await b.click(); await p.waitForTimeout(500); } }, VOZ_FALSA],
  ['pedir-tus-encargos', '#/', null, null, { 'cuadrilla:mis-encargos': JSON.stringify([
    { id: 'listo', texto: TEXTO, creado: '2026-12-10T23:00:00Z' }, { id: 'trabajando', texto: 'Tengo una estética y quiero que mis clientas me encuentren', creado: '2026-12-10T22:10:00Z' }]) }],
  ['pedir-sin-permiso', '#/', async (p) => { const b = p.locator('[data-dictar]').first(); if (await b.count()) { await b.click(); await p.waitForTimeout(500); } }, VOZ_SIN_PERMISO],
  ['pedir-desde-rechazo', '#/pedir?de=rechazo&texto=' + encodeURIComponent('Quiero mi página para vender mis tamales y cobrar con tarjeta')],
  ['pedir-foto-heic', '#/', async (p) => { await p.locator('#foto').setInputFiles({ name: 'IMG_2041.heic', mimeType: 'image/heic', buffer: Buffer.from('ftypheic') }); await p.waitForTimeout(600); }],
  // La segunda vez: este navegador recuerda el negocio (lo que guardó el jefe en el primer encargo).
  ['pedir-recordado', '#/', null, null, { 'cuadrilla:negocio': JSON.stringify(NEGOCIO), 'cuadrilla:mis-encargos': JSON.stringify([{ id: 'listo', texto: TEXTO, creado: '2026-12-10T23:00:00Z' }]) }],
  ['recibido', '#/e/recibido'],
  ['planeando', '#/e/planeando'],
  ['pregunta-tel', '#/e/pregunta-tel'],
  ['pregunta-tel-error', '#/e/pregunta-tel', async (p) => { await p.locator('#tel').fill('55 12'); await p.locator('#formPregunta button[type="submit"]').click(); }],
  ['trabajando', '#/e/trabajando'],
  ['trabajando-mas', '#/e/trabajando-mas'],
  ['servicio', '#/e/servicio'],
  // El lugar del personaje con un módulo falso que no dibuja nada: solo se ve el contenedor y el botón.
  ['trabajando-personaje', '#/e/trabajando', null, () => { window.CuadrillaPersonaje = { montar() {}, evento() {}, ficha() {}, estado() {}, abrirVestidor() {} }; }],
  ['revisando', '#/e/revisando'],
  ['devuelto', '#/e/devuelto'],
  ['pregunta-precio', '#/e/pregunta-precio'],
  ['pregunta-precio-otra', '#/e/pregunta-precio', async (p) => { await p.locator('#otra').click(); await p.waitForTimeout(300); }],
  ['pregunta-foto-grande', '#/e/pregunta-precio', async (p) => { await p.locator('#s-pregunta .foto-ver').click(); await p.waitForTimeout(300); }],
  ['comprobante', '#/e/listo'],
  ['comprobante-con-falla', '#/e/listo-con-falla'],
  ['comprobante-tecnicas', '#/e/listo', async (p) => { const s = p.locator('details.tecnicas summary'); if (await s.count()) await s.click(); }],
  ['entrega', '#/e/listo/entrega'],
  ['rechazado', '#/e/rechazado'],
  ['fallo', '#/e/fallo'],
  ['fallo-sin-cuota', '#/e/sin-cuota'],
].filter(([n]) => !solo || solo.includes(n));

const ESCALA1 = ['entrega'];
mkdirSync(carpeta, { recursive: true });
const falsa = await servirFalsa({ web: opt.web ? resolve(opt.web) : undefined, imagenes: opt.imagenes ? resolve(opt.imagenes) : '' });
const navegador = await chromium.launch({ channel: 'chrome', headless: true });
const errores = [];
try {
  // Chrome sin ventana con deviceScaleFactor emulado dibuja el iframe de otro sitio a 390/escala px por dentro (medido:
  // 390, 195 y 130 con escala 1, 2 y 3), y la vista de la página sale a medio ancho. Por eso la entrega sale también a
  // escala 1 en el celular («-escala1»): así se ve en un teléfono de verdad.
  for (const [ancho, alto, escala, oscuro, solo1] of [[390, 844, 2, false], [390, 844, 2, true], [1280, 800, 1, false], [1280, 800, 1, true],
    [390, 844, 1, false, ESCALA1], [390, 844, 1, true, ESCALA1]]) {
    const ctx = await navegador.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: escala, isMobile: ancho < 500, hasTouch: ancho < 500,
      colorScheme: oscuro ? 'dark' : 'light', locale: 'es-MX', timezoneId: 'America/Mexico_City' });
    for (const [nombre, hash, accion, initScript, almacen] of ESCENAS.filter(([n]) => !solo1 || solo1.includes(n))) {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errores.push(`${nombre}: ${e}`));
      p.on('dialog', (d) => { errores.push(`${nombre}: alert «${d.message()}»`); d.dismiss(); });
      // La foto del encargo vive en el navegador de la persona (sessionStorage), como en la App.
      await p.addInitScript(([datos, texto, extra]) => {
        if (window !== window.top) return; // la vista de la página va en un iframe sin origen propio
        for (const id of ['recibido', 'planeando', 'pregunta-tel', 'trabajando', 'trabajando-mas', 'revisando', 'devuelto', 'pregunta-precio', 'listo', 'fallo']) {
          sessionStorage.setItem('cuadrilla:' + id, JSON.stringify({ texto, foto: datos }));
        }
        // Cada escena empieza como la primera vez, salvo la que trae su propio recuerdo.
        localStorage.removeItem('cuadrilla:negocio');
        for (const [k, v] of Object.entries(extra || {})) localStorage.setItem(k, v);
      }, [menuDatos, TEXTO, almacen || null]);
      if (initScript) await p.addInitScript(initScript);
      // La vista previa de la entrega abre la página publicada: aquí se sirve la de referencia, sin salir a internet.
      await p.route(/^https:\/\/[\w-]+\.pages\.dev\//, (r) => r.fulfill({ path: join(RAIZ, 'herramientas', 'pruebas', 'referencia', 'tamales', 'index.html'), contentType: 'text/html; charset=utf-8' }));
      await p.goto(falsa.base + '/' + hash, { waitUntil: 'load' });
      await p.waitForTimeout(900);
      if (accion) await accion(p);
      await p.waitForTimeout(700);
      // Sin animaciones a medias en la captura.
      await p.addStyleTag({ content: '*,*::before,*::after{animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}' });
      const total = await p.evaluate(() => document.documentElement.scrollHeight);
      const tramo = Math.floor(2000 / escala);
      const base = `${nombre}-${ancho}${oscuro ? '-oscuro' : ''}${solo1 ? '-escala1' : ''}`;
      if (total <= tramo) {
        await p.screenshot({ path: join(carpeta, base + '.png'), fullPage: true });
      } else {
        for (let i = 0, y = 0; y < total; i++, y += tramo) {
          await p.screenshot({ path: join(carpeta, `${base}-${i + 1}.png`), fullPage: true, clip: { x: 0, y, width: ancho, height: Math.min(tramo, total - y) } });
        }
      }
      await p.close();
    }
    await ctx.close();
  }
} finally {
  await navegador.close();
  await falsa.cerrar();
}
console.log(`${ESCENAS.length} escenas x 4 en ${carpeta}`);
if (errores.length) { console.log('ERRORES:\n  ' + errores.join('\n  ')); process.exitCode = 1; }
