// Pruebas de las 6 herramientas, sin agente: npm test (dentro de herramientas/).
// Las de publicar y borrar en Cloudflare solo corren con CUADRILLA_PRUEBA_PUBLICAR=1 (npm run test:publicar).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { RAIZ, nombreSitio, numeroWhatsapp, tamanoPng, validarNegocio, esRedLocal } from '../lib/comun.mjs';

const DEMO = JSON.parse(readFileSync(join(RAIZ, 'pruebas', 'demo-tamales.json'), 'utf8'));
const ESTETICA = JSON.parse(readFileSync(join(RAIZ, 'pruebas', 'demo-estetica.json'), 'utf8'));
const REFERENCIA = join(RAIZ, 'pruebas', 'referencia', 'tamales'); // salida de Tamales hecha con el código de antes del campo tipo
const NUMERO = '525500000000'; // ficticio
let tmp;
let servidor;
let urlLocal;

// Las pruebas sirven las páginas desde 127.0.0.1, así que encienden CUADRILLA_PERMITIR_RED_LOCAL salvo que se pida { local: false }.
// { raiz } pone CUADRILLA_RAIZ_ARCHIVOS, como hace el núcleo con la carpeta de los encargos (B1, rutas).
function herramienta(nombre, entrada, { local = true, raiz = '' } = {}) {
  const env = { ...process.env };
  if (local) env.CUADRILLA_PERMITIR_RED_LOCAL = '1';
  else delete env.CUADRILLA_PERMITIR_RED_LOCAL;
  if (raiz) env.CUADRILLA_RAIZ_ARCHIVOS = raiz;
  else delete env.CUADRILLA_RAIZ_ARCHIVOS;
  return new Promise((resolver, rechazar) => {
    const p = spawn(process.execPath, [join(RAIZ, nombre, 'index.mjs')], { stdio: ['pipe', 'pipe', 'inherit'], env });
    let salida = '';
    p.stdout.on('data', (d) => (salida += d));
    p.on('error', rechazar);
    p.on('close', (codigo, senal) => {
      try { resolver({ codigo, senal, json: JSON.parse(salida) }); } catch { rechazar(new Error(`${nombre} no devolvió JSON: ${salida.slice(0, 300)}`)); }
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
  // Servidor local para que comprobar haga GET sin publicar nada: /sitio/ es Tamales y /sitio-estetica/ la estética.
  servidor = createServer((req, res) => {
    const ruta = join(tmp, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!ruta.startsWith(tmp + '/') || !/^(sitio|sitio-estetica|sitio-alterado)\//.test(ruta.slice(tmp.length + 1)) || !existsSync(ruta)) { res.writeHead(404).end('no'); return; }
    res.writeHead(200, { 'content-type': TIPOS[extname(ruta)] || 'application/octet-stream' }).end(readFileSync(ruta));
  });
  await new Promise((s) => servidor.listen(0, '127.0.0.1', s));
  urlLocal = `http://127.0.0.1:${servidor.address().port}/sitio/`;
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

test('posts: con un nombre de 13 a 16 letras la lista de la portada no tapa el eslogan', async () => {
  // Antes, «Tacos El Güero» (14 letras) con 3 productos dejaba la lista pegada al eslogan (núcleo r3, 19:2x).
  const url = 'https://cuadrilla-demo.pages.dev/';
  const base = { eslogan: 'Los tacos de siempre, hechos al momento en tu esquina', descripcion: 'Tacos.', whatsapp: NUMERO,
    productos: [{ nombre: 'Taco al pastor', precio: 18 }, { nombre: 'Taco de suadero', precio: 18 },
      { nombre: 'Gringa de pastor', precio: 45 }, { nombre: 'Agua de horchata', precio: 25 }] };
  const largo = await herramienta('posts', { negocio: { ...base, nombre: 'Tacos El Güero' }, url, carpeta_salida: join(tmp, 'portada-14'), cantidad: 3 });
  assert.equal(largo.codigo, 0, JSON.stringify(largo.json));
  assert.equal(largo.json.portada_productos, 2);
  const corto = await herramienta('posts', { negocio: { ...base, nombre: 'Tacos Güero', eslogan: 'Al momento' }, url, carpeta_salida: join(tmp, 'portada-11'), cantidad: 3 });
  assert.equal(corto.json.portada_productos, 3);
});

test('B1: con CUADRILLA_RAIZ_ARCHIVOS ninguna ruta de entrada o salida sale de la carpeta de los encargos', async () => {
  const raiz = join(tmp, 'encargos-b1');
  mkdirSync(join(raiz, 'e1'), { recursive: true });
  writeFileSync(join(tmp, 'secreto.png'), readFileSync(join(tmp, 'foto.png')));
  symlinkSync(join(tmp, 'secreto.png'), join(raiz, 'e1', 'enlace.png'));
  const conRaiz = (nombre, entrada) => herramienta(nombre, entrada, { raiz });
  const url = 'https://cuadrilla-demo.pages.dev/';
  const fuera = [
    ['armar_pagina', { negocio: DEMO, carpeta_salida: join(tmp, 'afuera') }],
    ['armar_pagina', { negocio: { ...DEMO, productos: [{ ...DEMO.productos[0], foto: join(tmp, 'secreto.png') }] }, carpeta_salida: join(raiz, 'e1', 'pagina') }],
    ['armar_pagina', { negocio: { ...DEMO, productos: [{ ...DEMO.productos[0], foto: join(raiz, 'e1', 'enlace.png') }] }, carpeta_salida: join(raiz, 'e1', 'pagina') }],
    ['armar_pagina', { negocio: DEMO, carpeta_salida: join(raiz, 'e1', '..', '..', 'afuera') }],
    ['cartel_qr', { negocio: DEMO, url, ruta_pdf: join(tmp, 'afuera', 'cartel.pdf') }],
    ['posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'afuera'), cantidad: 3 }],
    ['publicar_pagina', { carpeta: join(tmp, 'sitio'), nombre_sitio: 'cuadrilla-prueba-b1' }],
    ['comprobar', { negocio: DEMO, url: urlLocal, pdf: join(tmp, 'cartel', 'cartel.pdf'), posts: [], piezas: ['cartel'] }],
  ];
  for (const [nombre, entrada] of fuera) {
    const { codigo, json } = await conRaiz(nombre, entrada);
    assert.equal(codigo, 1, `${nombre} debió fallar: ${JSON.stringify(json).slice(0, 200)}`);
    assert.match(json.error, /fuera de la carpeta de los encargos/, nombre);
  }
  const dentro = await conRaiz('cartel_qr', { negocio: DEMO, url, ruta_pdf: join(raiz, 'e1', 'cartel', 'cartel.pdf') });
  assert.equal(dentro.codigo, 0, JSON.stringify(dentro.json));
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
  for (const n of ['La página abre', 'Productos y precios', 'Botones de WhatsApp', 'Sin recursos de terceros', 'QR del cartel', 'Cartel en PDF', 'Posts para redes']) assert.ok(nombres.includes(n), n);
  assert.match(json.comprobante.find((x) => x.prueba === 'Productos y precios').evidencia, /las 5 tarjetas de productos.*«Tamal verde de pollo» a \$25/);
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

test('comprobar: si el PDF no se puede leer, la evidencia dice que el QR salió de la vista PNG', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const c = await herramienta('cartel_qr', { negocio: DEMO, url, ruta_pdf: join(tmp, 'roto-bueno', 'cartel.pdf') });
  assert.equal(c.codigo, 0, JSON.stringify(c.json));
  // Un PDF dañado que sips no puede dibujar, con la vista PNG buena al lado.
  mkdirSync(join(tmp, 'roto'), { recursive: true });
  writeFileSync(join(tmp, 'roto', 'cartel.pdf'), '%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF\n');
  writeFileSync(join(tmp, 'roto', 'cartel.png'), readFileSync(c.json.png_vista));
  const { json } = await herramienta('comprobar', { negocio: DEMO, url, pdf: join(tmp, 'roto', 'cartel.pdf'), posts: [] });
  const qr = json.comprobante.find((x) => x.prueba === 'QR del cartel');
  assert.equal(qr.resultado, 'ok', qr.evidencia);
  assert.match(qr.evidencia, /QR leído de la vista PNG/);
  assert.match(qr.evidencia, /el PDF no se pudo leer/);
  assert.doesNotMatch(qr.evidencia, /PDF mismo/, 'nunca dice que leyó el PDF si no lo hizo');
  // Sin vista PNG tampoco finge: dice que no pudo.
  rmSync(join(tmp, 'roto', 'cartel.png'));
  const sin = await herramienta('comprobar', { negocio: DEMO, url, pdf: join(tmp, 'roto', 'cartel.pdf'), posts: [] });
  const qr2 = sin.json.comprobante.find((x) => x.prueba === 'QR del cartel');
  assert.equal(qr2.resultado, 'fallo');
  assert.match(qr2.evidencia, /el PDF no se pudo leer y no hay vista PNG/);
});

test('lib: tipo comida por omisión o servicio, y duracion opcional', () => {
  assert.equal(validarNegocio(DEMO).tipo, 'comida');
  assert.equal(validarNegocio({ ...DEMO, tipo: '' }).tipo, 'comida');
  assert.equal(validarNegocio({ ...DEMO, tipo: ' Servicio ' }).tipo, 'servicio');
  assert.throws(() => validarNegocio({ ...DEMO, tipo: 'tienda' }), /comida.*servicio/);
  const n = validarNegocio(ESTETICA);
  assert.equal(n.tipo, 'servicio');
  assert.equal(n.productos[0].duracion, '45 min');
  const sinDuracion = validarNegocio({ ...ESTETICA, productos: [{ nombre: 'Corte', precio: 100 }, { nombre: 'Uñas', precio: 150, duracion: 40 }] });
  assert.equal(sinDuracion.productos[0].duracion, '');
  assert.equal(sinDuracion.productos[1].duracion, '40 min');
  assert.throws(() => validarNegocio({ ...ESTETICA, productos: [{ nombre: 'Corte', precio: 100, duracion: 'x'.repeat(31) }] }), /duración/);
  assert.throws(() => validarNegocio({ ...ESTETICA, productos: [{ nombre: 'Corte' }] }), /precio/, 'el precio sigue siendo obligatorio');
});

test('comida: Tamales sale idéntico a antes del campo tipo (página y textos de los posts)', async () => {
  const url = 'https://cuadrilla-oficios-tamales.pages.dev/';
  for (const [nombre, negocio] of [['sin-tipo', DEMO], ['tipo-comida', { ...DEMO, tipo: 'comida' }]]) {
    const a = await herramienta('armar_pagina', { negocio, carpeta_salida: join(tmp, 'igual', nombre, 'sitio') });
    assert.equal(a.codigo, 0, JSON.stringify(a.json));
    assert.equal(readFileSync(join(a.json.carpeta, 'index.html'), 'utf8'), readFileSync(join(REFERENCIA, 'index.html'), 'utf8'), `${nombre}: index.html cambió`);
    const p = await herramienta('posts', { negocio, url, carpeta_salida: join(tmp, 'igual', nombre, 'posts'), cantidad: 5 });
    assert.equal(p.codigo, 0, JSON.stringify(p.json));
    p.json.posts.forEach((post, i) => assert.equal(post.texto + '\n', readFileSync(join(REFERENCIA, `post-${i + 1}.txt`), 'utf8'), `${nombre}: texto del post ${i + 1} cambió`));
  }
});

test('servicio: la página de la estética agenda citas, con duración y precio', async () => {
  const { codigo, json } = await herramienta('armar_pagina', { negocio: ESTETICA, carpeta_salida: join(tmp, 'sitio-estetica') });
  assert.equal(codigo, 0, JSON.stringify(json));
  const html = readFileSync(join(json.carpeta, 'index.html'), 'utf8');
  const enlaces = [...html.matchAll(/href="https:\/\/wa\.me\/525500000001\?text=([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
  assert.equal(enlaces.length, ESTETICA.productos.length + 2);
  assert.ok(enlaces.every((t) => t.includes('agendar una cita')), 'cada mensaje pide una cita');
  assert.ok(enlaces.some((t) => t.includes('Corte de dama ($180)')));
  assert.equal((html.match(/<span>Agenda por WhatsApp<\/span>/g) || []).length, ESTETICA.productos.length + 2);
  for (const t of ['Citas por WhatsApp', '>Servicios<', 'Ver los servicios', 'Servicios y precios', '45 min', '2 h']) assert.ok(html.includes(t), t);
  for (const t of ['Pedir por WhatsApp', 'Menú', 'menú', 'pedido']) assert.ok(!html.includes(t), `no debe decir «${t}»`);
  assert.doesNotMatch(html, /<form/i);
});

test('servicio: cartel, posts y comprobar en verde con la estética', async () => {
  const url = urlLocal.replace('/sitio/', '/sitio-estetica/');
  const c = await herramienta('cartel_qr', { negocio: ESTETICA, url, ruta_pdf: join(tmp, 'estetica', 'cartel.pdf') });
  assert.equal(c.codigo, 0, JSON.stringify(c.json));
  assert.equal(leerQr(c.json.png_vista), url);
  const p = await herramienta('posts', { negocio: ESTETICA, url, carpeta_salida: join(tmp, 'estetica', 'posts'), cantidad: 4 });
  assert.equal(p.codigo, 0, JSON.stringify(p.json));
  assert.equal(p.json.posts.length, 4);
  assert.equal(leerQr(p.json.posts[2].png), url);
  assert.match(p.json.posts[0].texto, /Agenda tu cita por WhatsApp/);
  assert.match(p.json.posts[1].texto, /^Nuestros servicios/);
  assert.match(p.json.posts[1].texto, /Corte de dama \(45 min\): \$180/);
  assert.match(p.json.posts[2].texto, /«Agenda por WhatsApp»/);
  assert.match(p.json.posts[3].texto, /dura 45 min/);
  for (const post of p.json.posts) assert.doesNotMatch(post.texto, /\bpedido|\bpide\b|menú/i);
  const { codigo, json } = await herramienta('comprobar', { negocio: ESTETICA, url, pdf: c.json.pdf, posts: p.json.posts });
  assert.equal(codigo, 0, JSON.stringify(json));
  assert.deepEqual(json.comprobante.filter((x) => x.resultado !== 'ok'), []);
  assert.equal(json.todo_ok, true);
  const wa = json.comprobante.find((x) => x.prueba === 'Botones de WhatsApp').evidencia;
  assert.match(wa, /cada uno de los 5 servicios tiene su botón/);
  assert.match(wa, /text=<cita>/);
  assert.match(json.comprobante.find((x) => x.prueba === 'QR del cartel').evidencia, /el PDF mismo/);
  assert.match(json.comprobante.find((x) => x.prueba === 'Servicios y precios').evidencia, /con su duración.*«Corte de dama» a \$180, 45 min/);
});

test('comprobar: una página con precios cambiados o con CSS de otro sitio da todo_ok false', async () => {
  // Parte de la página buena de Tamales (la arma la prueba de armar_pagina) y la altera.
  const buena = readFileSync(join(tmp, 'sitio', 'index.html'), 'utf8');
  const alterada = buena.replace(/<p class="precio">[^<]*<\/p>/g, () => '<p class="precio">$1</p>')
    .replace('</style>', 'body{background:url(https://otro.example/fondo.png)}</style>');
  assert.notEqual(alterada, buena);
  mkdirSync(join(tmp, 'sitio-alterado'), { recursive: true });
  writeFileSync(join(tmp, 'sitio-alterado', 'index.html'), alterada);
  writeFileSync(join(tmp, 'sitio-alterado', 'og.png'), readFileSync(join(tmp, 'sitio', 'og.png')));
  const url = urlLocal.replace('/sitio/', '/sitio-alterado/');
  const { codigo, json } = await herramienta('comprobar', { negocio: DEMO, url, piezas: ['pagina'] });
  assert.equal(codigo, 0, JSON.stringify(json));
  assert.equal(json.todo_ok, false);
  const r = Object.fromEntries(json.comprobante.map((x) => [x.prueba, x]));
  assert.equal(r['Productos y precios'].resultado, 'fallo');
  assert.match(r['Productos y precios'].evidencia, /«Tamal verde de pollo» dice \$1 y el negocio dice \$25/);
  assert.equal(r['Sin recursos de terceros'].resultado, 'fallo');
  assert.match(r['Sin recursos de terceros'].evidencia, /otro\.example/);
  assert.equal(r['Botones de WhatsApp'].resultado, 'ok', 'los botones siguen bien: el fallo es solo lo que se ve');

  // Un producto de menos en el negocio: la página muestra uno que el negocio no tiene.
  const menos = { ...DEMO, productos: DEMO.productos.slice(0, 4) };
  const m = await herramienta('comprobar', { negocio: menos, url: urlLocal, piezas: ['pagina'] });
  const fila = m.json.comprobante.find((x) => x.prueba === 'Productos y precios');
  assert.equal(fila.resultado, 'fallo');
  assert.match(fila.evidencia, /muestra 1 que el negocio no tiene: Champurrado/);
});

test('comprobar: el cartel debe ser tamaño carta y llegan al menos 3 posts con diseño', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  mkdirSync(join(tmp, 'a4'), { recursive: true });
  writeFileSync(join(tmp, 'a4', 'cartel.pdf'), '%PDF-1.4\n1 0 obj << /Type /Page /MediaBox [0 0 595 842] >> endobj\n%%EOF\n');
  const blanco = new PNG({ width: 1080, height: 1080 });
  blanco.data.fill(255);
  writeFileSync(join(tmp, 'blanco.png'), PNG.sync.write(blanco));
  const p = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'pocos'), cantidad: 2 });
  const pocos = await herramienta('comprobar', { negocio: DEMO, url, pdf: join(tmp, 'a4', 'cartel.pdf'), posts: p.json.posts, piezas: ['cartel', 'posts'] });
  const r = Object.fromEntries(pocos.json.comprobante.map((x) => [x.prueba, x]));
  assert.deepEqual(Object.keys(r), ['Cartel en PDF', 'QR del cartel', 'Posts para redes'], 'sin la página no corre sus pruebas');
  assert.equal(r['Cartel en PDF'].resultado, 'fallo');
  assert.match(r['Cartel en PDF'].evidencia, /no es tamaño carta/);
  assert.equal(r['Posts para redes'].resultado, 'fallo');
  assert.match(r['Posts para redes'].evidencia, /llegaron 2 y se entregan al menos 3/);
  const enBlanco = Array.from({ length: 3 }, () => ({ png: join(tmp, 'blanco.png'), texto: `Mira ${url}` }));
  const b = await herramienta('comprobar', { negocio: DEMO, url, posts: enBlanco, piezas: ['posts'] });
  assert.equal(b.json.todo_ok, false);
  assert.match(b.json.comprobante[0].evidencia, /el post 1 está casi en blanco \(0\.0 % de contenido, 1 colores\)/);
});

test('comprobar: piezas elige qué se revisa; sin piezas se revisan las tres', async () => {
  const solo = await herramienta('comprobar', { negocio: DEMO, url: urlLocal, pdf: '', posts: [], piezas: ['pagina'] });
  assert.equal(solo.codigo, 0, JSON.stringify(solo.json));
  assert.equal(solo.json.todo_ok, true, JSON.stringify(solo.json.comprobante, null, 1));
  const nombres = solo.json.comprobante.map((x) => x.prueba);
  assert.deepEqual(nombres, ['La página abre', 'Productos y precios', 'Botones de WhatsApp', 'Sin formularios', 'Sin recursos de terceros', 'Vista previa al compartir']);
  const todas = await herramienta('comprobar', { negocio: DEMO, url: urlLocal, pdf: '', posts: [] });
  assert.ok(todas.json.comprobante.some((x) => x.prueba === 'Cartel en PDF' && x.resultado === 'fallo'), 'sin piezas, un PDF que falta es fallo');
  const mal = await herramienta('comprobar', { negocio: DEMO, url: urlLocal, piezas: ['pagina', 'video'] });
  assert.equal(mal.codigo, 1);
  assert.match(mal.json.error, /piezas/);
});

test('B1: sin la bandera de pruebas, solo https a internet pública', async () => {
  for (const [ip, local] of [['127.0.0.1', true], ['10.1.2.3', true], ['172.16.5.4', true], ['172.32.0.1', false], ['192.168.1.10', true],
    ['169.254.7.7', true], ['100.64.0.1', true], ['8.8.8.8', false], ['::1', true], ['fe80::1', true], ['fd00::1', true],
    ['::ffff:127.0.0.1', true], ['2606:4700::1111', false]]) assert.equal(esRedLocal(ip), local, ip);
  const http = await herramienta('comprobar', { negocio: DEMO, url: urlLocal, piezas: ['pagina'] }, { local: false });
  assert.equal(http.codigo, 1);
  assert.match(http.json.error, /debe empezar con https:\/\//);
  const puerto = new URL(urlLocal).port;
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const r = await herramienta('comprobar', { negocio: DEMO, url: `https://${host}:${puerto}/sitio/`, piezas: ['pagina'] }, { local: false });
    assert.equal(r.codigo, 0, `señal ${r.senal}: ${JSON.stringify(r.json)}`);
    assert.equal(r.json.comprobante[0].resultado, 'fallo');
    assert.match(r.json.comprobante[0].evidencia, /apunta a la red local/, host);
  }
  const foto = structuredClone(DEMO);
  // Una red privada; la de metadatos de la nube (link-local) cae en la misma regla, como muestra esRedLocal arriba.
  foto.productos[0].foto = 'https://10.0.0.5/foto.png';
  const a = await herramienta('armar_pagina', { negocio: foto, carpeta_salida: join(tmp, 'b1') }, { local: false });
  assert.equal(a.codigo, 1);
  assert.match(a.json.error, /La foto .* apunta a la red local \(10\.0\.0\.5\)/);
  foto.productos[0].foto = 'http://ejemplo.com/foto.png';
  const a2 = await herramienta('armar_pagina', { negocio: foto, carpeta_salida: join(tmp, 'b1') }, { local: false });
  assert.match(a2.json.error, /debe empezar con https:\/\//);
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
