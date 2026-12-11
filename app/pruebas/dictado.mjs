// Dictado de la App (app/backend/web/cuadrilla.js, «Dictado») con un SpeechRecognition FALSO: el navegador no oye
// nada, la prueba dicta las frases y los errores. Corre contra la API falsa (api_falsa.mjs) en el Chrome instalado.
// Uso: node app/pruebas/dictado.mjs              las pruebas (sale con 1 si una falla)
//      node app/pruebas/dictado.mjs --invertir   cada prueba contra una copia de web/ rota a propósito: debe fallar
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RAIZ, servirFalsa } from './api_falsa.mjs';

const { chromium } = createRequire(join(RAIZ, 'herramientas', 'package.json'))('playwright-core');
const WEB = join(RAIZ, 'app', 'backend', 'web');

// El reconocedor falso. window.__voz guarda cada instancia; la prueba la maneja con decir(), fallar() y callar().
function vozFalsa(sinApi) {
  if (window !== window.top) return;
  delete window.SpeechRecognition; delete window.webkitSpeechRecognition;
  if (sinApi) return;
  window.__voz = { instancias: [] };
  class Falso {
    constructor() { this.lang = ''; this.continuous = false; this.interimResults = false; this.vivo = false; window.__voz.instancias.push(this); }
    start() { this.vivo = true; this.config = { lang: this.lang, continuous: this.continuous, interimResults: this.interimResults }; }
    stop() { if (!this.vivo) return; this.vivo = false; this.parado = true; setTimeout(() => this.onend && this.onend(), 10); }
    abort() { this.stop(); }
    decir(partes) {
      const results = partes.map(([t, fin]) => Object.assign([{ transcript: t, confidence: 0.9 }], { isFinal: fin }));
      this.onresult && this.onresult({ resultIndex: 0, results });
    }
    fallar(error) { this.onerror && this.onerror({ error }); this.vivo = false; setTimeout(() => this.onend && this.onend(), 10); }
    callar() { this.vivo = false; this.onend && this.onend(); }
  }
  window.SpeechRecognition = Falso;
  window.webkitSpeechRecognition = Falso;
}
const ultima = (p, js) => p.evaluate(`(() => { const r = window.__voz.instancias.at(-1); ${js} })()`);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const BOTON = '[data-dictado="texto"] [data-dictar]';
const ESTADO = '[data-dictado="texto"] .dictado-estado';

const PRUEBAS = {
  'sin la API no hay botón': async ({ abrir }) => {
    const p = await abrir('#/', { sinApi: true });
    return !(await p.locator(BOTON).isVisible());
  },
  'en Electron no hay botón aunque exista la API': async ({ abrir }) => {
    const p = await abrir('#/', { electron: true });
    return (await p.evaluate(() => !!window.webkitSpeechRecognition)) && !(await p.locator(BOTON).isVisible());
  },
  'con la API sale «Dictar» y la nota de quién convierte la voz': async ({ abrir }) => {
    const p = await abrir('#/');
    const nota = (await p.locator('[data-dictado="texto"] .dictado-nota').textContent()).trim();
    return (await p.locator(BOTON).isVisible()) && (await p.locator(BOTON).innerText()).trim() === 'Dictar'
      && nota === 'Toca «Dictar» y habla: Chrome o Safari escriben tu voz en la caja.';
  },
  'arranca en es-MX, continuo y con texto parcial': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    const c = await ultima(p, 'return r.config;');
    return c && c.lang === 'es-MX' && c.continuous === true && c.interimResults === true;
  },
  'mientras escucha dice «Te escucho» y el botón dice «Terminar»': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    return (await p.locator(ESTADO).innerText()).startsWith('Te escucho')
      && (await p.locator(BOTON).innerText()).trim() === 'Terminar' && (await p.locator(BOTON).getAttribute('aria-pressed')) === 'true';
  },
  'el texto aparece mientras habla': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.decir([['quiero vender', false]]);");
    const a = await p.locator('#texto').inputValue();
    await ultima(p, "r.decir([['quiero vender mis tamales', true], [' en línea', false]]);");
    const b = await p.locator('#texto').inputValue();
    return a === 'quiero vender' && b === 'quiero vender mis tamales en línea';
  },
  'lo dictado entra donde está el cursor y no borra lo escrito': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator('#texto').fill('Hola. Gracias.');
    await p.evaluate(() => { const t = document.querySelector('#texto'); t.focus(); t.setSelectionRange(5, 5); });
    await p.locator(BOTON).click();
    await ultima(p, "r.decir([['vendo tamales', true]]);");
    return (await p.locator('#texto').inputValue()) === 'Hola. vendo tamales Gracias.';
  },
  'la caja sigue editable al dictar y después': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.decir([['tamales', true]]);");
    const durante = await p.locator('#texto').isEditable();
    await p.locator(BOTON).click();
    await espera(60);
    await p.locator('#texto').press('End');
    await p.locator('#texto').pressSequentially(' y atole');
    return durante && (await p.locator('#texto').inputValue()) === 'tamales y atole';
  },
  '«Terminar» deja de escuchar y pide revisar': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.decir([['quiero mi página', true]]);");
    await p.locator(BOTON).click();
    await espera(80);
    return (await ultima(p, 'return r.parado === true;'))
      && (await p.locator(ESTADO).innerText()) === 'Revisa lo que escribimos y corrígelo si hace falta.'
      && (await p.locator(BOTON).innerText()).trim() === 'Dictar';
  },
  'si escribe mientras dicta, deja de escuchar': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.decir([['hola', false]]);");
    await p.locator('#texto').press('End');
    await p.locator('#texto').pressSequentially('!');
    await espera(80);
    return (await ultima(p, 'return r.parado === true;')) && (await p.locator('#texto').inputValue()) === 'hola!';
  },
  ...Object.fromEntries([
    ['network', 'El dictado necesita internet y no respondió. Revisa tu conexión o escríbelo con el teclado.'],
    ['service-not-allowed', 'Este navegador no tiene el dictado activado. Puedes escribirlo con el teclado.'],
  ].map(([error, frase]) => [`«${error}» al primer intento quita el botón por la sesión y dice qué hacer`, async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, `r.fallar('${error}');`);
    await espera(60);
    const ahora = !(await p.locator(BOTON).isVisible()) && (await p.locator(ESTADO).innerText()) === frase;
    await p.reload(); await espera(500);
    return ahora && !(await p.locator(BOTON).isVisible());
  }])),
  // B3 (r7-uso): con el permiso negado el botón se queda (puede dar permiso y tocar otra vez) y dice cómo.
  '«not-allowed» deja el botón y dice cómo dar permiso al micrófono': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.fallar('not-allowed');");
    await espera(60);
    const ahora = (await p.locator(BOTON).isVisible()) && (await p.locator(ESTADO).innerText()) === 'No diste permiso al micrófono. Para dictar, toca el candado junto a la dirección, elige Permitir y toca «Dictar» otra vez. También puedes escribirlo.';
    await p.reload(); await espera(500);
    return ahora && (await p.locator(BOTON).isVisible());
  },
  '«no-speech» dice qué hacer y deja el botón': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.fallar('no-speech');");
    await espera(60);
    return (await p.locator(BOTON).isVisible()) && (await p.locator(ESTADO).innerText()) === 'No te oímos. Acércate al micrófono y toca «Dictar» otra vez.';
  },
  'si termina sin oír nada, lo dice': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, 'r.callar();');
    await espera(40);
    return (await p.locator(ESTADO).innerText()).startsWith('No te oímos.') && (await p.locator(BOTON).isVisible());
  },
  'un error después de que ya funcionó no quita el botón': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.decir([['hola', true]]);");
    await ultima(p, "r.fallar('network');");
    await espera(60);
    return (await p.locator(BOTON).isVisible()) && (await p.locator(ESTADO).innerText()).startsWith('El dictado necesita internet');
  },
  'el encargo dictado se manda tal cual': async ({ abrir, falsa }) => {
    const p = await abrir('#/');
    await p.locator(BOTON).click();
    await ultima(p, "r.decir([['quiero vender mis tamales en línea', true]]);");
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//);
    const ultimo = falsa.recibidos.filter((x) => x.ruta === '/api/encargos').at(-1);
    return ultimo && ultimo.cuerpo.texto === 'quiero vender mis tamales en línea';
  },
  'en «Escribir otra respuesta» se dicta y se manda': async ({ abrir, falsa }) => {
    const p = await abrir('#/e/pregunta-precio');
    await p.locator('#otra').click();
    const b = p.locator('[data-dictado="libre"] [data-dictar]');
    if (!(await b.isVisible())) return false;
    await b.click();
    await ultima(p, "r.decir([['treinta pesos', true]]);");
    const escrito = await p.locator('#libre').inputValue();
    await p.locator('#formPregunta button[type="submit"]').click();
    await espera(200);
    const ultimo = falsa.recibidos.filter((x) => x.ruta === '/api/encargos/pregunta-precio/respuesta').at(-1);
    return escrito === 'treinta pesos' && ultimo && ultimo.cuerpo.respuesta === 'treinta pesos';
  },
  'en el teléfono no hay dictado': async ({ abrir }) => {
    const p = await abrir('#/e/pregunta-tel');
    await p.locator('#tel').waitFor();
    return (await p.locator('#formPregunta [data-dictar]').count()) === 0;
  },
};

// Cada inversión rompe a propósito lo que mide una prueba; con ella, esa prueba tiene que fallar.
const INVERSIONES = [
  ['sin la API no hay botón', 'cuadrilla.js', "if (!Reconocedor || /\\bElectron\\//.test(navigator.userAgent)) return false;", "if (/\\bElectron\\//.test(navigator.userAgent)) return false;"],
  ['en Electron no hay botón aunque exista la API', 'cuadrilla.js', "if (!Reconocedor || /\\bElectron\\//.test(navigator.userAgent)) return false;", 'if (!Reconocedor) return false;'],
  ['con la API sale «Dictar» y la nota de quién convierte la voz', 'index.html', 'Toca «Dictar» y habla: Chrome o Safari escriben tu voz en la caja.', 'Convierte tu voz en texto.'],
  ['arranca en es-MX, continuo y con texto parcial', 'cuadrilla.js', "r.lang = 'es-MX'; r.continuous = true;", "r.lang = 'es-MX'; r.continuous = false;"],
  ['mientras escucha dice «Te escucho» y el botón dice «Terminar»', 'cuadrilla.js', "etiqueta.textContent = escuchando ? 'Terminar' : 'Dictar';", "etiqueta.textContent = 'Dictar';"],
  ['el texto aparece mientras habla', 'cuadrilla.js', 'for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;', 'for (let i = 0; i < ev.results.length; i++) if (ev.results[i].isFinal) t += ev.results[i][0].transcript;'],
  ['lo dictado entra donde está el cursor y no borra lo escrito', 'cuadrilla.js', 'const antes = campo.value.slice(0, ini), despues = campo.value.slice(fin);', "const antes = campo.value, despues = '';"],
  ['la caja sigue editable al dictar y después', 'cuadrilla.js', 'dictadoActivo = r;\n      poner(true);', 'dictadoActivo = r;\n      campo.readOnly = true;\n      poner(true);'],
  ['«Terminar» deja de escuchar y pide revisar', 'cuadrilla.js', "if (oido) decir('Revisa lo que escribimos y corrígelo si hace falta.', 'listo');", "if (oido) decir('Listo.', 'listo');"],
  ['si escribe mientras dicta, deja de escuchar', 'cuadrilla.js', 'const alEscribir = () => { if (!propio) terminarDictado(); };', 'const alEscribir = () => {};'],
  ['«not-allowed» deja el botón y dice cómo dar permiso al micrófono', 'cuadrilla.js', "const FALLA_DE_ENTRADA = ['network', 'service-not-allowed',", "const FALLA_DE_ENTRADA = ['network', 'not-allowed', 'service-not-allowed',"],
  ['«network» al primer intento quita el botón por la sesión y dice qué hacer', 'cuadrilla.js', "const FALLA_DE_ENTRADA = ['network', 'service-not-allowed',", "const FALLA_DE_ENTRADA = ['service-not-allowed',"],
  ['«service-not-allowed» al primer intento quita el botón por la sesión y dice qué hacer', 'cuadrilla.js', "try { sessionStorage.setItem(SIN_DICTADO, '1'); }", 'try { /* sin recordar */ }'],
  ['«no-speech» dice qué hacer y deja el botón', 'cuadrilla.js', "if (FALLA_DE_ENTRADA.includes(error) && !dictadoFunciono) {", "if (!dictadoFunciono) {"],
  ['si termina sin oír nada, lo dice', 'cuadrilla.js', "else decir(DICTADO_ERROR['no-speech'], 'error');", "else decir('', '');"],
  ['un error después de que ya funcionó no quita el botón', 'cuadrilla.js', 'if (FALLA_DE_ENTRADA.includes(error) && !dictadoFunciono) {', 'if (FALLA_DE_ENTRADA.includes(error)) {'],
  ['el encargo dictado se manda tal cual', 'cuadrilla.js', 'campo.value = (nuevo + sepDespues + despues)', 'campo.placeholder = (nuevo + sepDespues + despues)'],
  ['en «Escribir otra respuesta» se dicta y se manda', 'cuadrilla.js', "montarDictado(f.querySelector('[data-dictado=\"libre\"]'), f.querySelector('#libre'));", ''],
  ['en el teléfono no hay dictado', 'cuadrilla.js', "h += `<p class=\"aviso-publico chico\">", "h += `<div class=\"dictado\" data-dictado=\"tel\"><button type=\"button\" data-dictar>Dictar</button></div><p class=\"aviso-publico chico\">"],
];

async function correr(web, solo = null) {
  const falsa = await servirFalsa({ web });
  const navegador = await chromium.launch({ channel: 'chrome', headless: true });
  const resultado = {};
  try {
    for (const [nombre, prueba] of Object.entries(PRUEBAS)) {
      if (solo && nombre !== solo) continue;
      const contextos = [];
      const abrir = async (hash, { sinApi = false, electron = false } = {}) => {
        const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-MX',
          ...(electron ? { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Deska/1.4.0 Chrome/130.0.0.0 Electron/33.2.0 Safari/537.36' } : {}) });
        contextos.push(ctx);
        await ctx.addInitScript(vozFalsa, sinApi);
        const p = await ctx.newPage();
        p.on('pageerror', (e) => { resultado[nombre + ' (error JS)'] = String(e); });
        await p.goto(falsa.base + '/' + hash, { waitUntil: 'load' });
        await espera(400);
        return p;
      };
      try { resultado[nombre] = !!(await prueba({ abrir, falsa })); } catch (e) { resultado[nombre] = false; resultado[nombre + ' (excepción)'] = String(e).split('\n')[0]; }
      for (const c of contextos) await c.close();
    }
  } finally {
    await navegador.close();
    await falsa.cerrar();
  }
  return resultado;
}

let fallas = 0;
if (process.argv.includes('--invertir')) {
  for (const [nombre, archivo, buscar, poner] of INVERSIONES) {
    const copia = mkdtempSync(join(tmpdir(), 'cuadrilla-web-'));
    cpSync(WEB, copia, { recursive: true });
    const ruta = join(copia, archivo), antes = readFileSync(ruta, 'utf8');
    if (!antes.includes(buscar)) { console.log(`  FALLA  la inversión de «${nombre}» no encontró el código que rompe`); fallas++; rmSync(copia, { recursive: true }); continue; }
    writeFileSync(ruta, antes.replace(buscar, poner));
    const r = await correr(copia, nombre);
    rmSync(copia, { recursive: true });
    const cayo = r[nombre] === false;
    console.log(`  ${cayo ? 'ok   ' : 'FALLA'}  rota a propósito, «${nombre}» ${cayo ? 'falla' : 'sigue pasando'}`);
    if (!cayo) fallas++;
  }
  const sinInversion = Object.keys(PRUEBAS).filter((n) => !INVERSIONES.some(([m]) => m === n));
  if (sinInversion.length) { console.log('  FALLA  pruebas sin inversión: ' + sinInversion.join(', ')); fallas++; }
} else {
  const r = await correr(WEB);
  for (const [nombre, ok] of Object.entries(r)) {
    if (typeof ok === 'string') { console.log(`         ${nombre}: ${ok}`); if (nombre.endsWith('(error JS)')) fallas++; continue; }
    console.log(`  ${ok ? 'ok   ' : 'FALLA'}  ${nombre}`);
    if (!ok) fallas++;
  }
}
console.log('RESULTADO:', fallas ? `${fallas} fallas` : 'todo bien');
process.exit(fallas ? 1 : 0);
