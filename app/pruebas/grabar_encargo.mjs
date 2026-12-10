// Hace un encargo real desde la App, como lo haría una persona, y lo graba en video (sin audio).
// Pantalla de celular de 390 x 844; el video sale del mismo tamaño (Playwright graba a tamaño CSS).
// Uso: node app/pruebas/grabar_encargo.mjs --foto menu.png --carpeta <carpeta> [--base http://127.0.0.1:5492]
//        [--whatsapp 5500000000] [--salida encargo.json] [--limite 1800]
// Usa playwright-core de herramientas/node_modules y el Chrome instalado (no baja navegadores).
// Solo responde la pregunta del WhatsApp; si el jefe pregunta otra cosa, la anota y termina.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { chromium } = createRequire(join(raiz, 'herramientas', 'package.json'))('playwright-core');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith('--') ? [...acc, [v.slice(2), a[i + 1]]] : acc), []));
const base = (args.base || 'http://127.0.0.1:5492').replace(/\/$/, '');
const carpeta = resolve(args.carpeta || '.');
const limite = Number(args.limite || 1800) * 1000;
const whatsapp = args.whatsapp || '5500000000';
const TEXTO = 'Quiero vender mis tamales en línea. Vendo en Santa María la Ribera, de lunes a sábado de 7 a 11 de la mañana. Aquí va la foto de mi menú.';

const MX = 'America/Mexico_City';
const hora = () => new Date().toLocaleTimeString('es-MX', { timeZone: MX, hour12: false });
const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: MX, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date()).map((p) => [p.type, p.value]));
const sello = `${partes.year}${partes.month}${partes.day}-${partes.hour}${partes.minute}`;
const log = (m) => console.log(`${hora()} ${m}`);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (ruta) => (await fetch(base + ruta)).json();

async function desplazar(pagina, veces) {
  for (let i = 0; i < veces; i++) {
    await pagina.evaluate(() => window.scrollBy({ top: 320, behavior: 'smooth' }));
    await espera(900);
  }
}

mkdirSync(carpeta, { recursive: true });
const navegador = await chromium.launch({ channel: 'chrome', headless: true });
let codigo = 1;
let eid = '';
try {
  const ctx = await navegador.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: 'es-MX', timezoneId: MX, recordVideo: { dir: carpeta, size: { width: 390, height: 844 } },
  });
  const pagina = await ctx.newPage();
  const errores = [];
  pagina.on('pageerror', (e) => errores.push(String(e)));
  try {
    await pagina.goto(base + '/#/', { waitUntil: 'load' });
    await pagina.locator('#texto').waitFor();
    await espera(1500);
    await pagina.locator('#texto').pressSequentially(TEXTO, { delay: 25 });
    if (args.foto) await pagina.locator('#foto').setInputFiles(resolve(args.foto));
    await espera(2000);
    await pagina.locator('#enviar').click();
    await pagina.waitForURL(/#\/e\/[\w-]+/, { timeout: 30000 });
    eid = pagina.url().match(/#\/e\/([\w-]+)/)[1];
    log(`encargo ${eid} creado desde la App`);
    const t0 = Date.now();
    let ultimo = '';
    let respondidas = 0;
    while (Date.now() - t0 < limite) {
      const e = await api(`/api/encargos/${eid}`);
      const foto = e.estado + '|' + e.tareas.map((t) => `${t.id}:${t.estado}:${t.detalle}`).join('|');
      if (foto !== ultimo) {
        log(`[${Math.round((Date.now() - t0) / 1000)} s] ${e.estado}`);
        for (const t of e.tareas) console.log(`           ${t.rol.padEnd(8)} ${t.estado.padEnd(10)} ${t.detalle}`);
        ultimo = foto;
      }
      if (e.estado === 'necesita_tu_ayuda' && e.pregunta) {
        log(`PREGUNTA: ${JSON.stringify(e.pregunta)}`);
        const tel = pagina.locator('#tel');
        await espera(2500);
        if (respondidas < 2 && await tel.isVisible()) {
          await tel.pressSequentially(whatsapp, { delay: 90 });
          await espera(1200);
          await pagina.locator('#formPregunta button[type="submit"]').click();
          respondidas++;
          log(`respondió el WhatsApp (${whatsapp}) desde la App`);
          await espera(3000);
        } else {
          log('la pregunta no es el WhatsApp: se deja sin responder');
          codigo = 3;
          await espera(5000);
          break;
        }
      }
      if (e.estado === 'listo') {
        await espera(4000);
        await desplazar(pagina, 4);
        await espera(1500);
        await pagina.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
        await espera(1000);
        await pagina.locator('#c-ver').click();
        await pagina.locator('#e-piezas').waitFor();
        await espera(4000);
        await desplazar(pagina, 6);
        await espera(3000);
        codigo = 0;
        break;
      }
      if (e.estado === 'fallo') {
        await espera(6000);
        await desplazar(pagina, 3);
        await espera(2000);
        codigo = 2;
        break;
      }
      await espera(2000);
    }
    if (errores.length) log('ERRORES JS: ' + errores.join(' | '));
  } finally {
    const video = pagina.video();
    await ctx.close();
    if (video) {
      // Si la grabación falla, el encargo sigue: solo se anota.
      const destino = join(carpeta, `encargo-real-${sello}.webm`);
      try { renameSync(await video.path(), destino); log(`video: ${destino}`); }
      catch (err) { log(`la grabación falló: ${err.message}`); }
    }
  }
} finally {
  await navegador.close();
}
if (eid) {
  const e = await api(`/api/encargos/${eid}`);
  const ra = await api(`/api/encargos/${eid}/rastro`);
  log(`FIN ${e.estado}`);
  console.log('ENTREGA: ' + JSON.stringify(e.entrega, null, 1));
  if (args.salida) writeFileSync(args.salida, JSON.stringify({ encargo: e, rastro: ra }, null, 1));
}
process.exit(codigo);
