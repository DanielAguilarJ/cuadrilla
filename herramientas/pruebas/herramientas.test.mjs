// Pruebas de las 6 herramientas, sin agente: npm test (dentro de herramientas/).
// Las de publicar y borrar en Cloudflare solo corren con CUADRILLA_PRUEBA_PUBLICAR=1 (npm run test:publicar).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { RAIZ, nombreSitio, numeroWhatsapp, tamanoPng } from '../lib/comun.mjs';

const DEMO = JSON.parse(readFileSync(join(RAIZ, 'pruebas', 'demo-tamales.json'), 'utf8'));
const NUMERO = '525500000000'; // ficticio
let tmp;
let servidor;
let urlLocal;

function herramienta(nombre, entrada) {
  return new Promise((resolver, rechazar) => {
    const p = spawn(process.execPath, [join(RAIZ, nombre, 'index.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] });
    let salida = '';
    p.stdout.on('data', (d) => (salida += d));
    p.on('error', rechazar);
    p.on('close', (codigo) => {
      try { resolver({ codigo, json: JSON.parse(salida) }); } catch { rechazar(new Error(`${nombre} no devolvió JSON: ${salida.slice(0, 300)}`)); }
    });
    p.stdin.end(typeof entrada === 'string' ? entrada : JSON.stringify(entrada));
  });
}

function leerQr(ruta) {
  const png = PNG.sync.read(readFileSync(ruta));
  return jsQR(new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), png.width, png.height)?.data ?? null;
}

const TIPOS = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg' };

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'cuadrilla-pruebas-'));
  // Foto de prueba hecha aquí mismo: un PNG liso de 800x600.
  const foto = new PNG({ width: 800, height: 600 });
  for (let i = 0; i < foto.data.length; i += 4) foto.data.set([214, 160, 60, 255], i);
  writeFileSync(join(tmp, 'foto.png'), PNG.sync.write(foto));
  // Servidor local para que comprobar haga GET sin publicar nada.
  servidor = createServer((req, res) => {
    const ruta = join(tmp, 'sitio', decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!ruta.startsWith(join(tmp, 'sitio')) || !existsSync(ruta)) { res.writeHead(404).end('no'); return; }
    res.writeHead(200, { 'content-type': TIPOS[extname(ruta)] || 'application/octet-stream' }).end(readFileSync(ruta));
  });
  await new Promise((s) => servidor.listen(0, '127.0.0.1', s));
  urlLocal = `http://127.0.0.1:${servidor.address().port}/`;
});

after(() => {
  servidor?.close();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

test('lib: nombres de sitio siempre con prefijo cuadrilla- y números con lada', () => {
  assert.equal(nombreSitio('Tamales Doña Chayo'), 'cuadrilla-tamales-dona-chayo');
  assert.equal(nombreSitio('silla-verde'), 'cuadrilla-silla-verde');
  assert.equal(nombreSitio('cuadrilla-demo'), 'cuadrilla-demo');
  assert.throws(() => nombreSitio('¡¡ !!'));
  assert.equal(numeroWhatsapp('55 0000 0000'), NUMERO);
  assert.equal(numeroWhatsapp('+52 55 0000 0000'), NUMERO);
  assert.throws(() => numeroWhatsapp('1234'));
});

test('armar_pagina: arma index.html, og.png y copia la foto', async () => {
  const negocio = structuredClone(DEMO);
  negocio.productos[0].foto = join(tmp, 'foto.png');
  const { codigo, json } = await herramienta('armar_pagina', { negocio, carpeta_salida: join(tmp, 'sitio') });
  assert.equal(codigo, 0, JSON.stringify(json));
  assert.deepEqual(json.archivos, ['fotos/producto-1.png', 'index.html', 'og.png']);
  const html = readFileSync(join(json.carpeta, 'index.html'), 'utf8');
  const enlaces = html.match(/href="https:\/\/wa\.me\/525500000000\?text=[^"]+"/g) || [];
  assert.equal(enlaces.length, DEMO.productos.length + 2, 'un botón por producto, uno arriba y la barra fija');
  assert.doesNotMatch(html, /<form/i);
  assert.match(html, /property="og:image" content="og\.png"/);
  assert.match(html, /Calle de los Tamales 123/);
  assert.match(html, /google\.com\/maps\/search/);
  assert.match(html, /Lunes a sábado/);
  assert.doesNotMatch(html, /<(script|link)[^>]+(src|href)="https?:/i, 'ningún recurso de terceros');
  assert.deepEqual(tamanoPng(join(json.carpeta, 'og.png')), { ancho: 1200, alto: 630 });
});

test('armar_pagina: sin WhatsApp falla con exit 1 y {"error"}', async () => {
  const negocio = structuredClone(DEMO);
  delete negocio.whatsapp;
  const { codigo, json } = await herramienta('armar_pagina', { negocio, carpeta_salida: join(tmp, 'x') });
  assert.equal(codigo, 1);
  assert.match(json.error, /whatsapp/i);
  const r2 = await herramienta('armar_pagina', 'esto no es json');
  assert.equal(r2.codigo, 1);
  assert.match(r2.json.error, /JSON/);
});

test('cartel_qr: PDF carta y vista PNG con QR legible', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const { codigo, json } = await herramienta('cartel_qr', { negocio: DEMO, url, ruta_pdf: join(tmp, 'cartel', 'cartel.pdf') });
  assert.equal(codigo, 0, JSON.stringify(json));
  const pdf = readFileSync(json.pdf, 'latin1');
  assert.ok(pdf.startsWith('%PDF-'));
  assert.match(pdf, /\/MediaBox \[0 0 612 792\]/);
  assert.equal(leerQr(json.png_vista), url);
});

test('posts: 3 PNG de 1080x1080 con texto que lleva la URL', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const { codigo, json } = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'posts'), cantidad: 3 });
  assert.equal(codigo, 0, JSON.stringify(json));
  assert.equal(json.posts.length, 3);
  for (const p of json.posts) {
    assert.deepEqual(tamanoPng(p.png), { ancho: 1080, alto: 1080 });
    assert.ok(p.texto.includes(url));
  }
  assert.equal(leerQr(json.posts[2].png), url, 'el post «Así de fácil pides» lleva el QR');
  const mal = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'posts'), cantidad: 0 });
  assert.equal(mal.codigo, 1);
});

test('comprobar: todo ok con lo que arman las otras herramientas', async () => {
  const c = await herramienta('cartel_qr', { negocio: DEMO, url: urlLocal, ruta_pdf: join(tmp, 'local', 'cartel.pdf') });
  const p = await herramienta('posts', { negocio: DEMO, url: urlLocal, carpeta_salida: join(tmp, 'local'), cantidad: 3 });
  const { codigo, json } = await herramienta('comprobar', { negocio: DEMO, url: urlLocal, pdf: c.json.pdf, posts: p.json.posts });
  assert.equal(codigo, 0, JSON.stringify(json));
  const fallos = json.comprobante.filter((x) => x.resultado !== 'ok');
  assert.deepEqual(fallos, []);
  assert.equal(json.todo_ok, true);
  const nombres = json.comprobante.map((x) => x.prueba);
  for (const n of ['La página abre', 'Botones de WhatsApp', 'QR del cartel', 'Cartel en PDF', 'Posts para redes']) assert.ok(nombres.includes(n), n);
  assert.match(json.comprobante.find((x) => x.prueba === 'QR del cartel').evidencia, /el PDF mismo/);
});

test('comprobar: detecta número equivocado, QR a otra URL, post mal medido y página caída', async () => {
  const otro = structuredClone(DEMO);
  otro.whatsapp = '52 55 1111 1111';
  const c = await herramienta('cartel_qr', { negocio: DEMO, url: 'https://otra.example/', ruta_pdf: join(tmp, 'mal', 'cartel.pdf') });
  const chico = new PNG({ width: 100, height: 100 });
  writeFileSync(join(tmp, 'chico.png'), PNG.sync.write(chico));
  const { codigo, json } = await herramienta('comprobar', { negocio: otro, url: urlLocal, pdf: c.json.pdf, posts: [{ png: join(tmp, 'chico.png'), texto: 'sin url' }] });
  assert.equal(codigo, 0);
  assert.equal(json.todo_ok, false);
  const r = Object.fromEntries(json.comprobante.map((x) => [x.prueba, x]));
  assert.equal(r['Botones de WhatsApp'].resultado, 'fallo');
  assert.match(r['Botones de WhatsApp'].evidencia, /otro número/);
  assert.equal(r['QR del cartel'].resultado, 'fallo');
  assert.equal(r['Posts para redes'].resultado, 'fallo');
  assert.match(r['Posts para redes'].evidencia, /100x100/);

  const caida = await herramienta('comprobar', { negocio: DEMO, url: urlLocal + 'no-existe/', pdf: join(tmp, 'nada.pdf'), posts: [] });
  assert.equal(caida.json.todo_ok, false);
  assert.equal(caida.json.comprobante[0].resultado, 'fallo');
});

test('publicar_pagina y borrar_pagina: validan la entrada antes de tocar Cloudflare', async () => {
  mkdirSync(join(tmp, 'vacia'), { recursive: true });
  const p = await herramienta('publicar_pagina', { carpeta: join(tmp, 'vacia'), nombre_sitio: 'prueba' });
  assert.equal(p.codigo, 1);
  assert.match(p.json.error, /index\.html/);
  const b = await herramienta('borrar_pagina', { nombre_sitio: '' });
  assert.equal(b.codigo, 1);
  assert.match(b.json.error, /nombre_sitio/);
});

test('publicar_pagina, comprobar y borrar_pagina en Cloudflare (real)', { skip: process.env.CUADRILLA_PRUEBA_PUBLICAR !== '1' && 'pon CUADRILLA_PRUEBA_PUBLICAR=1 para publicar de verdad' }, async () => {
  const nombre = `cuadrilla-prueba-${Date.now().toString(36)}`;
  const a = await herramienta('armar_pagina', { negocio: DEMO, carpeta_salida: join(tmp, 'real') });
  assert.equal(a.codigo, 0);
  const pub = await herramienta('publicar_pagina', { carpeta: a.json.carpeta, nombre_sitio: nombre });
  assert.equal(pub.codigo, 0, JSON.stringify(pub.json));
  assert.match(pub.json.url, /^https:\/\/cuadrilla-prueba-[a-z0-9-]+\.pages\.dev\/$/);
  try {
    const c = await herramienta('cartel_qr', { negocio: DEMO, url: pub.json.url, ruta_pdf: join(tmp, 'real-cartel', 'cartel.pdf') });
    const ps = await herramienta('posts', { negocio: DEMO, url: pub.json.url, carpeta_salida: join(tmp, 'real-posts'), cantidad: 3 });
    const r = await herramienta('comprobar', { negocio: DEMO, url: pub.json.url, pdf: c.json.pdf, posts: ps.json.posts });
    assert.equal(r.json.todo_ok, true, JSON.stringify(r.json.comprobante, null, 1));
  } finally {
    const b = await herramienta('borrar_pagina', { nombre_sitio: nombre });
    assert.equal(b.codigo, 0, JSON.stringify(b.json));
    assert.equal(b.json.borrado, true);
  }
  const otra = await herramienta('borrar_pagina', { nombre_sitio: nombre });
  assert.equal(otra.json.borrado, false);
});
