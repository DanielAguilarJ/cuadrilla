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
import { RAIZ, nombreSitio, numeroWhatsapp, tamanoPng, validarNegocio, esRedLocal, leerPrecio, precioTexto, abrirChrome, barrio, numeroLegible, mensajePedido, direccionConDetalle } from '../lib/comun.mjs';

const DEMO = JSON.parse(readFileSync(join(RAIZ, 'pruebas', 'demo-tamales.json'), 'utf8'));
const ESTETICA = JSON.parse(readFileSync(join(RAIZ, 'pruebas', 'demo-estetica.json'), 'utf8'));
// Salida de Tamales con el diseño de r5 (fijada una vez, el 11 de diciembre). Tiene los mismos productos, precios y
// wa.me que la de antes del campo tipo; a6 compara esos datos, no los bytes, para que el diseño pueda cambiar.
const REFERENCIA = join(RAIZ, 'pruebas', 'referencia', 'tamales');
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

// Lo que dice el QR de la imagen, o null. jsQR a veces cree ver un QR en las letras y lo «lee» vacío (pasó con el
// pie del post 2 de Gorditas, Páginas r6): eso no es un QR, así que las pruebas de «sin QR» aceptan null o ''.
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
    if (!ruta.startsWith(tmp + '/') || !/^sitio[a-z0-9-]*\//.test(ruta.slice(tmp.length + 1)) || !existsSync(ruta)) { res.writeHead(404).end('no'); return; }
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
  assert.ok(!leerQr(json.posts[2].png), 'el post 3 ya no lleva QR: se ve en el mismo celular con el que habría que escanearlo (r6-4)');
  const mal = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'posts'), cantidad: 0 });
  assert.equal(mal.codigo, 1);
});

test('posts (b12): sin emojis, la presentación no repite el menú y el tercero dice horario y dónde, solo si la persona los dio', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const p = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'posts-b12'), cantidad: 5 });
  assert.equal(p.codigo, 0, JSON.stringify(p.json));
  assert.equal(p.json.portada_productos, 0, 'la presentación ya no lleva lista de productos');
  for (const post of p.json.posts) {
    assert.doesNotMatch(post.texto, /\p{Extended_Pictographic}/u, 'sin emojis');
    assert.doesNotMatch(post.texto, /Muy fácil/);
  }
  assert.match(p.json.posts[0].texto, /al 55 0000 0000/, 'la presentación da el número');
  assert.doesNotMatch(p.json.posts[0].texto, /\$/, 'y ningún precio: la lista va en el segundo');
  assert.match(p.json.posts[2].texto, /^Horario: Lunes a sábado.*\nDónde estamos: Calle de los Tamales 123/);
  assert.match(p.json.posts[3].texto, /^Tamal verde de pollo: \$25\. Salsa de tomate verde/);
  // Sin horario ni dirección, el tercero no inventa nada ni repite el número del primero: es el primer producto (r6-4).
  const sin = await herramienta('posts', { negocio: { ...DEMO, horario: '', direccion: '' }, url, carpeta_salida: join(tmp, 'posts-b12-sin'), cantidad: 3 });
  assert.doesNotMatch(sin.json.posts[2].texto, /Horario|Dónde/);
  assert.match(sin.json.posts[2].texto, /^Tamal verde de pollo: \$25\./);
  assert.ok(!leerQr(sin.json.posts[2].png));
});

test('lib: el barrio se copia de la dirección, nunca se adivina', () => {
  assert.equal(barrio('Santa María la Ribera, Ciudad de México'), 'Santa María la Ribera');
  assert.equal(barrio('Calle de los Tamales 123, Col. Centro, Ciudad de México'), 'Col. Centro');
  assert.equal(barrio('Av. Revolución 1500, San Ángel, CDMX'), 'San Ángel');
  assert.equal(barrio('Mercado de Jamaica, local 45, CDMX'), 'Mercado de Jamaica');
  // Sin un pedazo que sea claramente el barrio, no hay barrio: una calle, una seña o la ciudad sola no cuentan.
  for (const d of ['Calle Hidalgo, esquina Morelos, Puebla', 'Frente a la iglesia, San Juan', 'Av. Juárez 10, CDMX', 'Ciudad de México', '', undefined]) assert.equal(barrio(d), '', String(d));
});

test('r6-2: «Ver en el mapa» solo sale si la dirección trae algo más que el barrio y la ciudad', async () => {
  for (const d of ['Calle de los Tamales 123, Col. Centro, Ciudad de México', 'Mercado de Jamaica, local 45, CDMX', 'Frente a la iglesia, San Juan', 'Av. Juárez 10']) assert.equal(direccionConDetalle(d), true, d);
  for (const d of ['Santa María la Ribera, Ciudad de México', 'Coyoacán, CDMX', 'Col. Doctores, Ciudad de México', 'Ciudad de México', 'Tepito', '']) assert.equal(direccionConDetalle(d), false, d);
  const solo = await herramienta('armar_pagina', { negocio: { ...DEMO, direccion: 'Santa María la Ribera, Ciudad de México' }, carpeta_salida: join(tmp, 'sitio-r6-2') });
  const html = readFileSync(join(solo.json.carpeta, 'index.html'), 'utf8');
  assert.match(html, /Santa María la Ribera, Ciudad de México<\/span>/, 'la dirección se escribe igual');
  assert.doesNotMatch(html, /google\.com\/maps|Ver en el mapa/, 'sin enlace que mande a toda la colonia');
});

// Todo lo que la página y los posts dicen por su cuenta, con los datos de la persona como {marcas}. Si una plantilla
// agrega una frase que no sale de la persona («hechos con cariño», «la mejor calidad»), esta prueba falla y hay que
// decidir a propósito si esa frase va (Daniel: nunca relleno).
const FRASES_PROPIAS = new Set([
  // página (también lo que lee un lector de pantalla)
  'Menú', 'Servicios', 'Pedir', 'Agendar', 'Pedir por WhatsApp', 'Agendar por WhatsApp', '{producto} por WhatsApp',
  'Toca «Pedir» y se abre WhatsApp con tu pedido ya escrito; solo pones cuántos.', 'Toca «Agendar» y se abre WhatsApp para pedir tu cita.',
  'Horario:', 'Dirección:', '{direccion} · Ver en el mapa', '{nombre} · WhatsApp {numero}', 'Página hecha con Cuadrilla',
  'Menú y precios de {nombre}. Pedidos por WhatsApp.', 'Menú y precios de {nombre}, en {barrio}. Pedidos por WhatsApp.',
  'Servicios y precios de {nombre}. Citas por WhatsApp.', 'Servicios y precios de {nombre}, en {barrio}. Citas por WhatsApp.',
  '{nombre} · {eslogan}',
  // textos de los posts
  'Estamos en {barrio}.', 'Menú de {nombre}:', 'Servicios y precios de {nombre}:', '• {producto}: {precio}', '• {producto} ({duracion}): {precio}',
  'Haz tu pedido por WhatsApp al {numero} o desde nuestra página: {url}', 'Agenda tu cita por WhatsApp al {numero} o desde nuestra página: {url}',
  'Haz tu pedido por WhatsApp desde nuestra página: {url}', 'Agenda tu cita por WhatsApp desde nuestra página: {url}',
  'Pídelo por WhatsApp desde nuestra página: {url}', 'Horario: {horario}', 'Dónde estamos: {direccion}',
  '{producto}: {precio}.', '{producto}: {precio}. {detalle}', '{producto} ({duracion}): {precio}.', '{producto} ({duracion}): {precio}. {detalle}',
]);

function conMarcas(texto, original, url) {
  const n = validarNegocio(structuredClone(original));
  const pares = [[n.descripcion, '{descripcion}'], [n.eslogan, '{eslogan}'], [n.direccion, '{direccion}'], [n.horario, '{horario}'],
    [barrio(n.direccion), '{barrio}'], [n.nombre, '{nombre}'], [url, '{url}'], [url.replace(/^https:\/\//, '').replace(/\/$/, ''), '{url}'],
    [numeroLegible(n.whatsapp), '{numero}']];
  for (const p of n.productos) pares.push([p.nombre, '{producto}'], [p.descripcion, '{detalle}'], [p.duracion, '{duracion}'], [precioTexto(p.precio), '{precio}']);
  // Solo el hashtag del nombre cuenta como dato de la persona (r6-paginas 7); cualquier otro sale como frase ajena.
  const tag = '#' + n.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '');
  let t = texto.replace(/\u00a0/g, ' ').split(tag).join('{etiqueta}');
  for (const [dato, marca] of pares.filter(([d]) => d).sort((a, b) => b[0].length - a[0].length)) t = t.split(dato).join(marca);
  return [...new Set(t.split('\n').map((x) => x.trim().replace(/(\{etiqueta\} ?)+/g, '{etiquetas}').trim()).filter(Boolean))];
}

test('Sin relleno: fuera de los datos de la persona, la página y los posts solo dicen cómo pedir', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const minimo = { nombre: 'Gorditas La Güera', productos: [{ nombre: 'Gordita de chicharrón', precio: 20 }, { nombre: 'Agua de jamaica', precio: 15 }], whatsapp: '55 0000 0002' };
  const barberia = { nombre: 'Barbería El Güero', tipo: 'servicio', productos: [{ nombre: 'Corte', precio: 120, duracion: '30 min' }], whatsapp: '55 0000 0003' };
  const navegador = await abrirChrome();
  try {
    for (const [caso, negocio] of [['mínimo', minimo], ['servicio mínimo', barberia], ['Tamales', DEMO], ['estética', ESTETICA]]) {
      const carpeta = join(tmp, 'sin-relleno', caso.replace(/\W/g, ''));
      const pagina = await herramienta('armar_pagina', { negocio, carpeta_salida: join(carpeta, 'sitio') });
      assert.equal(pagina.codigo, 0, JSON.stringify(pagina.json));
      const posts = await herramienta('posts', { negocio, url, carpeta_salida: join(carpeta, 'posts'), cantidad: 4 });
      assert.equal(posts.codigo, 0, JSON.stringify(posts.json));
      const p = await navegador.newPage({ viewport: { width: 390, height: 844 } });
      await p.goto(`file://${join(pagina.json.carpeta, 'index.html')}`);
      const visto = await p.evaluate(() => [document.title, document.querySelector('meta[name=description]').content, document.body.innerText].join('\n'));
      await p.close();
      const lineas = [...conMarcas(visto, negocio, url), ...conMarcas(posts.json.posts.map((x) => x.texto).join('\n'), negocio, url)];
      const ajenas = lineas.filter((l) => !/^(\{[a-z]+\}[\s.:]*)+$/.test(l) && !FRASES_PROPIAS.has(l));
      assert.deepEqual(ajenas, [], `${caso}: frases que no salen de la persona`);
      if (negocio === minimo || negocio === barberia) {
        // Sin eslogan, descripción, horario ni dirección, no hay ninguna frase sobre eso.
        assert.ok(!lineas.some((l) => /Horario|Dirección|Dónde|Estamos|\{(eslogan|descripcion|horario|direccion|barrio)\}/.test(l)), lineas.join(' | '));
      }
    }
  } finally {
    await navegador.close();
  }
});

// La franja más alta de renglones sin nada dibujado entre lo primero y lo último del post, sin el papel picado.
function huecoMayor(ruta) {
  const png = PNG.sync.read(readFileSync(ruta));
  const k = (1075 * png.width + 540) * 4;
  const fondo = [png.data[k], png.data[k + 1], png.data[k + 2]];
  let mayor = 0, corrida = 0, empezo = false;
  for (let y = 80; y < png.height; y++) {
    let hay = false;
    for (let x = 0; x < png.width && !hay; x += 2) {
      const i = (y * png.width + x) * 4;
      hay = Math.abs(png.data[i] - fondo[0]) + Math.abs(png.data[i + 1] - fondo[1]) + Math.abs(png.data[i + 2] - fondo[2]) > 30;
    }
    if (hay) { if (empezo) mayor = Math.max(mayor, corrida); empezo = true; corrida = 0; } else corrida++;
  }
  return mayor;
}

test('r6-4: sin horario ni dirección el post 3 es un producto, ningún post lleva QR y el post 1 sin eslogan no deja hueco', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const minimo = { nombre: 'Gorditas La Güera', productos: [{ nombre: 'Gordita de chicharrón', precio: 20 }, { nombre: 'Agua de jamaica', precio: 15 }], whatsapp: '55 0000 0002' };
  const p = await herramienta('posts', { negocio: minimo, url, carpeta_salida: join(tmp, 'posts-r6-4'), cantidad: 4 });
  assert.equal(p.codigo, 0, JSON.stringify(p.json));
  const [uno, , tres, cuatro] = p.json.posts;
  assert.match(tres.texto, /^Gordita de chicharrón: \$20\./, 'el 3 es el primer producto, no el número otra vez');
  assert.match(cuatro.texto, /^Agua de jamaica: \$15\./, 'y el 4 el siguiente');
  assert.notEqual(tres.texto, uno.texto);
  for (const x of p.json.posts) assert.ok(!leerQr(x.png), 'un post se ve en el mismo celular: sin QR');
  // Antes había 344 px vacíos entre el nombre y el número; el bloque se centra.
  assert.ok(huecoMayor(uno.png) < 200, `hueco de ${huecoMayor(uno.png)} px en el post 1`);
  const c = await herramienta('comprobar', { negocio: minimo, url, posts: p.json.posts, piezas: ['posts'] });
  assert.equal(c.json.todo_ok, true, JSON.stringify(c.json.comprobante));
});

// Renglones vacíos entre lo último dibujado y el borde de abajo del marco, en la vista del cartel (816x1056 a escala 2).
// El marco termina a 0.4 in de la orilla con 5 pt de borde: su orilla de adentro cae en y = 2022. Si lo de adentro no
// cabe, el marco lo corta y la tinta llega hasta el borde (0 px); si cabe, queda su margen de 0.28 in (unos 54 px).
function margenAbajoDelCartel(ruta) {
  const png = PNG.sync.read(readFileSync(ruta));
  let ultimo = 0;
  for (let y = 120; y < 2014; y++) {
    for (let x = 110; x < png.width - 110; x += 2) {
      const i = (y * png.width + x) * 4;
      if (png.data[i] + png.data[i + 1] + png.data[i + 2] < 450) { ultimo = y; break; }
    }
  }
  return 2022 - ultimo;
}

test('r6-7: los textos de los posts llevan solo el hashtag del nombre y la lista no repite horario ni dirección', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  assert.deepEqual(DEMO.etiquetas?.length > 0, true, 'el demo trae etiquetas, que ya no se usan');
  const p = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'posts-r6-7'), cantidad: 4 });
  assert.equal(p.codigo, 0, JSON.stringify(p.json));
  for (const x of p.json.posts) assert.deepEqual(x.texto.match(/#\S+/g), ['#TamalesDonaChayo'], x.texto);
  assert.doesNotMatch(p.json.posts[1].texto, /Horario|Dónde estamos/, 'eso va en el post 3');
  assert.match(p.json.posts[2].texto, /^Horario: .*\nDónde estamos: /);
});

test('r6-6: el cartel lleva 3 precios a 26 pt y el WhatsApp a 28 pt sin salirse del marco, y el QR de 3.8 in se lee en el PDF', async () => {
  const url = 'https://cuadrilla-demo-tamales.pages.dev/';
  const largo = {
    ...DEMO,
    nombre: 'Antojitos y Tamales Doña Chayo de Santa María',
    eslogan: 'Calientitos desde las 7 de la mañana, de lunes a sábado',
    horario: 'Lunes a viernes de 7:00 a. m. a 11:00 a. m., sábados y domingos de 8:00 a. m. a 1:00 p. m.',
  };
  for (const [nombre, negocio] of [['demo', DEMO], ['largo', largo]]) {
    const c = await herramienta('cartel_qr', { negocio, url, ruta_pdf: join(tmp, `cartel-r6-6-${nombre}`, 'cartel.pdf') });
    assert.equal(c.codigo, 0, JSON.stringify(c.json));
    const margen = margenAbajoDelCartel(c.json.png_vista);
    assert.ok(margen >= 30, `${nombre}: lo de adentro llega a ${margen} px del borde de abajo; no cabe en el marco`);
    const r = await herramienta('comprobar', { negocio, url, pdf: c.json.pdf, piezas: ['cartel'] });
    assert.equal(r.json.todo_ok, true, `${nombre}: ${JSON.stringify(r.json.comprobante)}`);
  }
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
  assert.match(json.comprobante.find((x) => x.prueba === 'Productos y precios').evidencia, /En tu página están tus 5 productos con su nombre y su precio \(por ejemplo Tamal verde de pollo a \$25\)/);
  assert.match(json.comprobante.find((x) => x.prueba === 'QR del cartel').evidencia, /Leímos el código QR del cartel y lleva a tu página/);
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

test('A-1: un PDF que no se puede abrir nunca se aprueba, aunque la vista PNG de al lado tenga el QR bueno', async () => {
  // Antes esta prueba exigía «ok» leyendo el QR de la vista PNG (revision/r5-codigo.md, A-1). Lo que se imprime es el PDF.
  const url = 'https://cuadrilla-demo.pages.dev/';
  const c = await herramienta('cartel_qr', { negocio: DEMO, url, ruta_pdf: join(tmp, 'roto-bueno', 'cartel.pdf') });
  assert.equal(c.codigo, 0, JSON.stringify(c.json));
  // La sonda del revisor: un PDF que trae las tres marcas que se buscan en los bytes, pero que sips no puede dibujar,
  // con la vista PNG buena al lado.
  mkdirSync(join(tmp, 'roto'), { recursive: true });
  writeFileSync(join(tmp, 'roto', 'cartel.pdf'), '%PDF-1.4\n1 0 obj << /Type /Page /MediaBox [0 0 612 792] >> endobj\n%%EOF\n');
  writeFileSync(join(tmp, 'roto', 'cartel.png'), readFileSync(c.json.png_vista));
  assert.equal(leerQr(join(tmp, 'roto', 'cartel.png')), url, 'la vista PNG sí tiene el QR bueno');
  const { json } = await herramienta('comprobar', { negocio: DEMO, url, pdf: join(tmp, 'roto', 'cartel.pdf'), posts: [], piezas: ['cartel'] });
  assert.equal(json.todo_ok, false);
  const r = Object.fromEntries(json.comprobante.map((x) => [x.prueba, x]));
  assert.equal(r['Cartel en PDF'].resultado, 'fallo', r['Cartel en PDF'].evidencia);
  assert.match(r['Cartel en PDF'].evidencia, /no se pudo abrir/);
  assert.equal(r['QR del cartel'].resultado, 'fallo', r['QR del cartel'].evidencia);
  assert.match(r['QR del cartel'].evidencia, /La imagen de muestra no cuenta: lo que se imprime es el PDF/);
  assert.doesNotMatch(r['QR del cartel'].evidencia, /Leímos/, 'nunca dice que leyó el QR si no lo hizo');
  // El PDF bueno, con la misma vista al lado, sí pasa: el QR se lee en el PDF mismo.
  const bueno = await herramienta('comprobar', { negocio: DEMO, url, pdf: c.json.pdf, posts: [], piezas: ['cartel'] });
  assert.equal(bueno.json.todo_ok, true, JSON.stringify(bueno.json.comprobante));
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

test('r6-3: el pedido de cada producto termina en «Cantidad: » y el cliente solo escribe cuántos; la cita no cambia', async () => {
  const n = validarNegocio(DEMO);
  assert.equal(mensajePedido(n, n.productos[0]), 'Hola, Tamales Doña Chayo. Quiero pedir: Tamal verde de pollo ($25). Cantidad: ');
  assert.equal(mensajePedido(n), 'Hola, Tamales Doña Chayo. Quiero pedir: ');
  const e = validarNegocio(ESTETICA);
  assert.match(mensajePedido(e, e.productos[0]), /^Hola, Estética Lupita\. Quiero agendar una cita para: Corte de dama \(\$180\)\. ¿Qué días y horarios tienen libres\?$/);
  // Y la página manda eso mismo, con el espacio final: cada botón de producto y los dos generales.
  const a = await herramienta('armar_pagina', { negocio: DEMO, carpeta_salida: join(tmp, 'sitio-r6-3') });
  const textos = [...readFileSync(join(a.json.carpeta, 'index.html'), 'utf8').matchAll(/href="https:\/\/wa\.me\/\d+\?text=([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
  assert.equal(textos.filter((t) => t.endsWith('). Cantidad: ')).length, DEMO.productos.length);
  assert.equal(textos.filter((t) => t === 'Hola, Tamales Doña Chayo. Quiero pedir: ').length, 2);
  assert.ok(!textos.some((t) => /disponibles/.test(t)), 'ya no le pregunta a la dueña cuántos tiene');
});

// a6 (r5-plan-ux): antes esta prueba exigía que Tamales saliera idéntico byte a byte, y cualquier rediseño la
// rompía. Ahora el diseño puede cambiar, pero no los datos: los mismos productos con sus precios y los mismos wa.me
// que la referencia (pruebas/referencia/tamales), las clases que lee el revisor, nada de terceros y comprobar en verde.
const productosDe = (h) => [...h.matchAll(/<h3>([^<]*)<\/h3>[\s\S]*?class="precio">([^<]*)</g)].map((m) => `${m[1]} = ${m[2]}`);
const enlacesWa = (h) => [...h.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)].map((m) => m[1]).sort();
const lineasLista = (t) => [...t.matchAll(/^• (.+): (\$[\d.,]+)$/gm)].map((m) => `${m[1]} = ${m[2]}`);

test('a6: comida (con y sin tipo) cambia de diseño pero no de datos, y el revisor la sigue leyendo', async () => {
  const ref = readFileSync(join(REFERENCIA, 'index.html'), 'utf8');
  assert.equal(productosDe(ref).length, DEMO.productos.length, 'la referencia trae los 5 productos');
  for (const [nombre, negocio] of [['sin-tipo', DEMO], ['tipo-comida', { ...DEMO, tipo: 'comida' }]]) {
    const carpeta = `sitio-a6-${nombre}`;
    const a = await herramienta('armar_pagina', { negocio, carpeta_salida: join(tmp, carpeta) });
    assert.equal(a.codigo, 0, JSON.stringify(a.json));
    const html = readFileSync(join(a.json.carpeta, 'index.html'), 'utf8');
    assert.deepEqual(productosDe(html), productosDe(ref), `${nombre}: los mismos productos con los mismos precios`);
    assert.deepEqual(enlacesWa(html), enlacesWa(ref), `${nombre}: los mismos wa.me, al mismo número y con los mismos mensajes`);
    for (const p of DEMO.productos) {
      assert.match(html, new RegExp(`<li class="producto[^"]*">[\\s\\S]*?<h3>${p.nombre}</h3>[\\s\\S]*?class="precio">\\$${p.precio}<[\\s\\S]*?<a class="boton-wa[^"]*" data-producto="${p.nombre}"`), `${nombre}: ${p.nombre} con las clases del revisor`);
    }
    assert.doesNotMatch(html, /<(script|link|img|iframe|source)[^>]+(src|href)="(https?:)?\/\//i, 'ningún recurso de terceros');
    assert.doesNotMatch(html, /<script/i, 'ni JavaScript');
    const c = await herramienta('comprobar', { negocio, url: urlLocal.replace('/sitio/', `/${carpeta}/`), piezas: ['pagina'] });
    assert.equal(c.json.todo_ok, true, `${nombre}: ${JSON.stringify(c.json.comprobante.filter((x) => x.resultado !== 'ok'))}`);
  }
  // Los posts: la lista lleva los mismos productos y precios que la de la referencia, y comprobar los aprueba.
  const url = 'https://cuadrilla-oficios-tamales.pages.dev/';
  const p = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'posts-a6'), cantidad: 5 });
  assert.deepEqual(lineasLista(p.json.posts[1].texto), lineasLista(readFileSync(join(REFERENCIA, 'post-2.txt'), 'utf8')));
  const c = await herramienta('comprobar', { negocio: DEMO, url, posts: p.json.posts, piezas: ['posts'] });
  assert.equal(c.json.todo_ok, true, JSON.stringify(c.json.comprobante));
});

test('r6-9: en escritorio, el horario, la dirección y el botón van debajo del eslogan, en una columna con el nombre', async () => {
  // Páginas r6: lo mismo en los tres acomodos. En «centrado» van al centro del nombre; en «columnas», el encabezado es
  // una columna a la izquierda de la lista. Ninguno se desborda a 390 ni a 1280 px.
  const { identidad } = await import('../lib/comun.mjs');
  const porAcomodo = {};
  for (let i = 0; Object.keys(porAcomodo).length < 3 && i < 60; i++) {
    const n = { ...ESTETICA, nombre: i ? `Estética Lupita ${i}` : ESTETICA.nombre };
    porAcomodo[identidad(validarNegocio(structuredClone(n))).acomodo] ??= n;
  }
  assert.deepEqual(Object.keys(porAcomodo).sort(), ['bloque', 'centrado', 'columnas']);
  const navegador = await abrirChrome();
  try {
    for (const [acomodo, negocio] of Object.entries(porAcomodo)) {
      const a = await herramienta('armar_pagina', { negocio, carpeta_salida: join(tmp, `sitio-r6-9-${acomodo}`) });
      for (const ancho of [390, 1280]) {
        const p = await navegador.newPage({ viewport: { width: ancho, height: 800 } });
        await p.goto(`file://${join(a.json.carpeta, 'index.html')}`);
        const m = await p.evaluate(() => {
          const caja = (s) => document.querySelector(s).getBoundingClientRect().toJSON();
          return { ancho: document.documentElement.scrollWidth, nombre: caja('h1.nombre'), eslogan: caja('.portada .eslogan'), hechos: caja('.portada .hechos'), boton: caja('.portada .boton'), portada: caja('header.portada'), lista: caja('section.lista') };
        });
        await p.close();
        assert.ok(m.ancho <= ancho, `${acomodo} a ${ancho}: la página mide ${m.ancho} px de ancho`);
        if (ancho < 900) continue;
        const centro = (c) => c.left + c.width / 2;
        assert.ok(m.hechos.top >= m.eslogan.bottom, `${acomodo}: los datos van debajo del eslogan, no a su lado`);
        assert.ok(m.boton.top >= m.hechos.bottom, `${acomodo}: el botón debajo de los datos`);
        assert.ok(m.hechos.right - m.hechos.left <= 762, `${acomodo}: en una columna de 760 px como mucho`);
        if (acomodo === 'centrado') assert.ok(Math.abs(centro(m.boton) - centro(m.nombre)) < 2, 'centrado: el botón al centro del nombre');
        else assert.ok(Math.abs(m.hechos.left - m.nombre.left) < 2 && Math.abs(m.boton.left - m.nombre.left) < 2, `${acomodo}: alineados a la izquierda con el nombre`);
        if (acomodo === 'columnas') assert.ok(m.portada.right <= m.lista.left + 1 && m.portada.top <= m.lista.top, 'columnas: el encabezado es una columna a la izquierda de la lista');
      }
    }
  } finally {
    await navegador.close();
  }
});

test('r6-11: el aviso de demostración de la estética va al final del archivo y no sale en la página ni en los posts', async () => {
  assert.ok(ESTETICA.aviso.startsWith('Negocio de demostración'), 'el aviso sigue en el archivo de demo');
  assert.doesNotMatch(ESTETICA.descripcion, /demostración|ficticio/);
  const a = await herramienta('armar_pagina', { negocio: ESTETICA, carpeta_salida: join(tmp, 'sitio-r6-11') });
  const p = await herramienta('posts', { negocio: ESTETICA, url: 'https://cuadrilla-demo.pages.dev/', carpeta_salida: join(tmp, 'posts-r6-11'), cantidad: 3 });
  assert.doesNotMatch(readFileSync(join(a.json.carpeta, 'index.html'), 'utf8'), /demostración|ficticio/);
  for (const x of p.json.posts) assert.doesNotMatch(x.texto, /demostración|ficticio/);
});

// r8-impeccable: los píxeles de una imagen PNG, para ver qué se dibujó sin leer su HTML.
function pixeles(ruta) {
  const png = PNG.sync.read(readFileSync(ruta));
  const color = (x, y) => { const i = (y * png.width + x) * 4; return '#' + [0, 1, 2].map((k) => png.data[i + k].toString(16).padStart(2, '0')).join('').toUpperCase(); };
  return { png, color };
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const cerca = (a, b, d = 40) => rgb(a).reduce((s, v, i) => s + Math.abs(v - rgb(b)[i]), 0) <= d;

test('r8 P-F4: el aviso de demostración de Tamales va en su propio campo y no sale en la página ni en los posts', async () => {
  assert.ok(DEMO.aviso.startsWith('Negocio de demostración'), 'el aviso sigue en el archivo de demo');
  assert.doesNotMatch(DEMO.descripcion, /demostración|ficticio/);
  const a = await herramienta('armar_pagina', { negocio: DEMO, carpeta_salida: join(tmp, 'sitio-r8-4') });
  assert.equal(a.codigo, 0, JSON.stringify(a.json));
  assert.doesNotMatch(readFileSync(join(a.json.carpeta, 'index.html'), 'utf8'), /demostración|ficticio/);
  const p = await herramienta('posts', { negocio: DEMO, url: 'https://cuadrilla-demo.pages.dev/', carpeta_salida: join(tmp, 'posts-r8-4'), cantidad: 3 });
  for (const x of p.json.posts) assert.doesNotMatch(x.texto, /demostración|ficticio/);
});

test('r8 P-F1, P-F3 y P-F7: los posts sin papel picado, el post 1 sobre el color pleno de su paleta y sin hueco', async () => {
  const { paleta } = await import('../lib/comun.mjs');
  const campoDe = (x) => paleta(validarNegocio(structuredClone(x))).campo;
  const url = 'https://cuadrilla-demo.pages.dev/';
  // Como el negocio del video: sin descripción, con eslogan y barrio. Y el demo, con descripción.
  const video = { ...DEMO, descripcion: '', eslogan: 'Calientitos desde las 7', direccion: 'Santa María la Ribera, Ciudad de México' };
  for (const [caso, negocio, campo] of [['demo', DEMO, campoDe(DEMO)], ['video', video, campoDe(video)], ['estética', ESTETICA, campoDe(ESTETICA)]]) {
    const p = await herramienta('posts', { negocio, url, carpeta_salida: join(tmp, `posts-r8-${caso.replace(/\W/g, '')}`), cantidad: 3 });
    assert.equal(p.codigo, 0, JSON.stringify(p.json));
    for (const [i, x] of p.json.posts.entries()) {
      // Los primeros 60 px de cada post son de un solo color: ahí iba la tira de papel picado, de 66 px.
      const { png, color } = pixeles(x.png);
      const fondo = color(0, 0);
      let distintos = 0;
      for (let y = 0; y < 60; y++) for (let x2 = 0; x2 < png.width; x2 += 3) if (color(x2, y) !== fondo) distintos++;
      assert.equal(distintos, 0, `${caso}, post ${i + 1}: la franja de arriba trae dibujo (papel picado)`);
      if (i < 2) assert.equal(fondo, campo, `${caso}: el post ${i + 1} va (o empieza) sobre el campo de su paleta, no en crema`);
    }
    const hueco = huecoMayor(p.json.posts[0].png);
    assert.ok(hueco < 150, `${caso}: hueco de ${hueco} px en el post 1 (P-F7)`);
  }
});

test('r8 P-F1 y P-F3: la página y su vista al compartir van sobre el color pleno de la paleta, sin filete ni papel picado', async () => {
  const { paleta } = await import('../lib/comun.mjs');
  for (const f of ['armar_pagina', 'cartel_qr', 'posts']) assert.doesNotMatch(readFileSync(join(RAIZ, f, 'index.mjs'), 'utf8'), /class="filete"|\.filete\{/, `${f}: sin filete doble`);
  const css = (h) => `rgb(${rgb(h).join(', ')})`;
  const navegador = await abrirChrome();
  try {
    for (const [caso, negocio, pal] of [['Tamales', DEMO, paleta(validarNegocio(structuredClone(DEMO)))], ['estética', ESTETICA, paleta(validarNegocio(structuredClone(ESTETICA)))]]) {
      const a = await herramienta('armar_pagina', { negocio, carpeta_salida: join(tmp, `sitio-r8-1-${caso.replace(/\W/g, '')}`) });
      assert.equal(a.codigo, 0, JSON.stringify(a.json));
      const html = readFileSync(join(a.json.carpeta, 'index.html'), 'utf8');
      assert.ok(!html.includes('class="picado"'), `${caso}: la página sin papel picado`);
      const p = await navegador.newPage({ viewport: { width: 1280, height: 800 } });
      await p.goto(`file://${join(a.json.carpeta, 'index.html')}`);
      const m = await p.evaluate(() => {
        const h = getComputedStyle(document.querySelector('header.portada'));
        const b = getComputedStyle(document.querySelector('.portada .boton'));
        return { fondo: h.backgroundColor, color: h.color, boton: b.backgroundColor, textoBoton: b.color };
      });
      await p.close();
      assert.deepEqual(m, { fondo: css(pal.campo), color: css(pal.sobreCampo), boton: css(pal.sobreCampo), textoBoton: css(pal.accion) }, `${caso}: el encabezado sobre su campo, con el botón al revés`);
      // La vista al compartir: del mismo campo y sin la tira de arriba.
      const { png, color } = pixeles(join(a.json.carpeta, 'og.png'));
      assert.equal(color(0, 0), pal.campo, `${caso}: la vista al compartir sobre el campo`);
      let distintos = 0;
      for (let y = 0; y < 50; y++) for (let x = 0; x < png.width; x += 3) if (color(x, y) !== pal.campo) distintos++;
      assert.equal(distintos, 0, `${caso}: la vista al compartir sin papel picado`);
    }
  } finally {
    await navegador.close();
  }
});

test('r8 P-F3 y P-F5: el cartel conserva su papel picado y el punteado de cada precio se imprime', async () => {
  const { paleta } = await import('../lib/comun.mjs');
  // Nombres cortos y sin eslogan, para que el punteado sea lo único que cruza la hoja entre el nombre y el precio.
  const corto = { ...DEMO, eslogan: '', productos: [{ nombre: 'Atole', precio: 10 }, { nombre: 'Elote', precio: 12 }, { nombre: 'Sope', precio: 15 }] };
  const c = await herramienta('cartel_qr', { negocio: corto, url: 'https://cuadrilla-demo.pages.dev/', ruta_pdf: join(tmp, 'cartel-r8', 'cartel.pdf') });
  assert.equal(c.codigo, 0, JSON.stringify(c.json));
  const { png, color } = pixeles(c.json.png_vista);
  // El papel picado: arriba, dentro del marco (de y = 92 a 165 en la vista a escala 2), banderitas verdes de maíz.
  let verdes = 0;
  for (let y = 92; y < 165; y++) for (let x = 120; x < png.width - 120; x += 2) if (cerca(color(x, y), paleta(validarNegocio(structuredClone(corto))).accion)) verdes++;
  assert.ok(verdes > 300, `el cartel de comida sigue con papel picado (${verdes} px verdes)`);
  // El punteado: renglones con más de 120 puntos oscuros entre 2.6 y 6.3 pulgadas. En el color de las rayas (1.5:1
  // sobre blanco) ningún punto pasa de claro, así que no había ni uno.
  const renglones = [];
  for (let y = 0; y < png.height; y++) {
    let puntos = 0, corrida = 0;
    for (let x = 499; x <= 1210; x++) {
      const i = (y * png.width + x) * 4;
      if (png.data[i] + png.data[i + 1] + png.data[i + 2] < 450) corrida++;
      else { if (corrida > 0 && corrida <= 6) puntos++; corrida = 0; }
    }
    if (puntos > 120) renglones.push(y);
  }
  const lineas = renglones.filter((y, i) => i === 0 || y - renglones[i - 1] > 4).length;
  assert.equal(lineas, 3, `un punteado oscuro por cada uno de los 3 precios (renglones: ${renglones.join(',')})`);
});

test('servicio: la página de la estética agenda citas, con duración y precio', async () => {
  const { codigo, json } = await herramienta('armar_pagina', { negocio: ESTETICA, carpeta_salida: join(tmp, 'sitio-estetica') });
  assert.equal(codigo, 0, JSON.stringify(json));
  const html = readFileSync(join(json.carpeta, 'index.html'), 'utf8');
  const enlaces = [...html.matchAll(/href="https:\/\/wa\.me\/525500000001\?text=([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
  assert.equal(enlaces.length, ESTETICA.productos.length + 2);
  assert.ok(enlaces.every((t) => t.includes('agendar una cita')), 'cada mensaje pide una cita');
  assert.ok(enlaces.some((t) => t.includes('Corte de dama ($180)')));
  assert.equal((html.match(/<span>Agendar por WhatsApp<\/span>/g) || []).length, 2, 'el botón general arriba y en la barra');
  assert.equal((html.match(/<span>Agendar<span class="sr">/g) || []).length, ESTETICA.productos.length, 'y uno discreto por servicio');
  for (const t of ['>Servicios<', 'Toca «Agendar»', '45 min', '2 h']) assert.ok(html.includes(t), t);
  for (const t of ['Pedir', 'Menú', 'menú', 'pedido', 'papel picado', 'class="picado"']) assert.ok(!html.includes(t), `no debe decir «${t}»`);
  assert.doesNotMatch(html, /<form/i);
});

// Páginas r6 (pedido de Daniel): cada negocio recibe su propia identidad. 13 negocios parecidos a propósito, de comida
// y de servicio (dos taquerías con el mismo menú, dos tamalerías, dos estéticas, dos plomerías…): ninguna firma se
// repite, ni siquiera sin el sello, la identidad llega igual a la página, y el mismo negocio da siempre lo mismo.
test('r6 firmas: dos negocios distintos nunca salen iguales y el mismo negocio sale siempre igual', async () => {
  const { identidad } = await import('../lib/comun.mjs');
  const { NEGOCIOS_PARECIDOS } = await import('./firmas.mjs');
  assert.ok(NEGOCIOS_PARECIDOS.length >= 8 && NEGOCIOS_PARECIDOS.some((x) => x.tipo === 'servicio') && NEGOCIOS_PARECIDOS.some((x) => !x.tipo));
  const id = (x) => identidad(validarNegocio(structuredClone(x)));
  const firmas = new Map();
  const principales = new Map();
  const paginas = new Map();
  for (const negocio of NEGOCIOS_PARECIDOS) {
    const i = id(negocio);
    const sinSello = [i.paleta, i.acomodo, i.letras, i.adorno].join('/');
    assert.ok(!firmas.has(i.firma), `${negocio.nombre} sale igual que ${firmas.get(i.firma)} (${i.firma})`);
    assert.ok(!principales.has(sinSello), `${negocio.nombre} sale igual que ${principales.get(sinSello)} salvo el sello (${sinSello})`);
    firmas.set(i.firma, negocio.nombre);
    principales.set(sinSello, negocio.nombre);
    // La identidad llega a la página: sus colores, sus letras, su acomodo y su sello.
    const carpeta = join(tmp, 'r6-firmas', negocio.nombre.normalize('NFD').replace(/[^A-Za-z]/g, ''));
    const a = await herramienta('armar_pagina', { negocio, carpeta_salida: carpeta });
    assert.equal(a.codigo, 0, JSON.stringify(a.json));
    const html = readFileSync(join(carpeta, 'index.html'), 'utf8');
    for (const t of [`--campo:${i.p.campo}`, `--titulo:${i.p.titulo}`, `<body class="acomodo-${i.acomodo}">`, `data-inicial="${i.inicial}"`]) assert.ok(html.includes(t), `${negocio.nombre}: la página no trae ${t}`);
    const huella = [html.match(/--campo:#\w+/)[0], html.match(/--titulo:[^;]+/)[0], html.match(/acomodo-\w+/)[0], html.match(/\.sello\{[^}]*border-radius:[^;]+/)[0]].join('|');
    assert.ok(!paginas.has(huella + i.adorno), `${negocio.nombre}: su página sale igual que la de ${paginas.get(huella + i.adorno)}`);
    paginas.set(huella + i.adorno, negocio.nombre);
  }
  // Y no solo distintos: dos negocios de la misma familia comparten 2 de las 5 piezas como mucho. Con el hash de 32
  // bits de antes, Tamales Doña Chayo y Gorditas La Güera compartían paleta, letras, adorno y sello.
  const piezas = ['paleta', 'acomodo', 'letras', 'adorno', 'sello'];
  const todos = NEGOCIOS_PARECIDOS.map((x) => [x.nombre, id(x)]);
  for (const [i, [na, a]] of todos.entries()) for (const [nb, b] of todos.slice(i + 1)) {
    if (a.familia !== b.familia) continue;
    const iguales = piezas.filter((k) => a[k] === b[k]);
    assert.ok(iguales.length <= 2, `${na} y ${nb} se parecen demasiado: comparten ${iguales.join(', ')}`);
  }
  // El mismo negocio, escrito de otra forma (mayúsculas, espacios, acentos, productos en otro orden), es el mismo.
  const [tacos] = NEGOCIOS_PARECIDOS;
  const otraForma = { ...tacos, nombre: '  TACOS   el guero ', productos: [...tacos.productos].reverse() };
  assert.deepEqual(id(otraForma), id(tacos));
  assert.deepEqual(id(tacos), id(structuredClone(tacos)));
  // Y armar la página dos veces da el mismo HTML.
  const dos = await herramienta('armar_pagina', { negocio: tacos, carpeta_salida: join(tmp, 'r6-firmas', 'otra-vez') });
  assert.equal(readFileSync(join(dos.json.carpeta, 'index.html'), 'utf8'), readFileSync(join(tmp, 'r6-firmas', 'TacosElGuero', 'index.html'), 'utf8'));
});

// Código final (12 dic): sin registro, dos negocios pueden repetir identidad (entregas/paginas-r6.md, prueba de firmas).
// Con el registro de la instalación, que el núcleo pone en CUADRILLA_REGISTRO_IDENTIDADES, nunca.
test('registro de identidades: un negocio nuevo nunca recibe la de otro, y el mismo negocio conserva la suya', async () => {
  const { identidad } = await import('../lib/comun.mjs');
  const ruta = (k) => join(tmp, 'registro', `identidades-${k}.json`);
  mkdirSync(join(tmp, 'registro'), { recursive: true });
  const con = (r, fn) => {
    const antes = process.env.CUADRILLA_REGISTRO_IDENTIDADES;
    process.env.CUADRILLA_REGISTRO_IDENTIDADES = r;
    try { return fn(); } finally { if (antes === undefined) delete process.env.CUADRILLA_REGISTRO_IDENTIDADES; else process.env.CUADRILLA_REGISTRO_IDENTIDADES = antes; }
  };
  const sin = (n) => con('', () => identidad(n).firma);
  // 120 tamalerías inventadas, todas de maíz: sin registro, varias repiten la firma de otra.
  const lista = Array.from({ length: 120 }, (_, i) => ({ tipo: 'comida', nombre: `Tamalería ${i + 1}`, productos: [{ nombre: 'Tamal verde' }, { nombre: 'Atole' }] }));
  const deSiempre = lista.map(sin);
  assert.ok(new Set(deSiempre).size < lista.length, 'sin registro alguna se repite; si no, esta prueba no prueba nada');
  const j = deSiempre.findIndex((x, k) => deSiempre.indexOf(x) < k);
  const [a, b] = [lista[deSiempre.indexOf(deSiempre[j])], lista[j]];

  const firmas = con(ruta(1), () => lista.map((n) => identidad(n).firma));
  assert.equal(new Set(firmas).size, lista.length, 'con registro ninguna se repite');
  // Solo cambia la de quien habría repetido una ya dada; el primero conserva la de siempre.
  firmas.forEach((x, k) => assert.ok(x === deSiempre[k] || firmas.slice(0, k).includes(deSiempre[k]), lista[k].nombre));
  assert.equal(firmas[0], deSiempre[0]);
  // a y b chocan sin registro; en una instalación donde a llegó primero, b recibe otra.
  assert.equal(sin(a), sin(b));
  assert.notEqual(con(ruta(6), () => { identidad(a); return identidad(b).firma; }), sin(a), `${b.nombre} ya no recibe la de ${a.nombre}`);
  // El mismo negocio, si repite (escrito de otra forma o con otro menú de la misma familia), conserva la suya.
  con(ruta(1), () => {
    assert.equal(identidad({ ...b, nombre: `  ${b.nombre.toUpperCase()} ` }).firma, firmas[j]);
    assert.equal(identidad({ ...b, productos: [...b.productos, { nombre: 'Tamal de rajas' }] }).firma, firmas[j]);
    assert.equal(identidad(a).firma, firmas[lista.indexOf(a)]);
  });
  // Determinista: otra instalación con los mismos negocios en el mismo orden da las mismas.
  assert.deepEqual(con(ruta(2), () => lista.map((n) => identidad(n).firma)), firmas);
  // Tamales Doña Chayo, el de las pruebas, conserva la de siempre en una instalación nueva.
  const tamales = validarNegocio(structuredClone(DEMO));
  assert.equal(con(ruta(3), () => identidad(tamales).firma), sin(tamales));
  // El registro guarda cada negocio por tipo, nombre y familia, en el archivo que le dan.
  const guardado = JSON.parse(readFileSync(ruta(1), 'utf8'));
  assert.equal(Object.keys(guardado).length, lista.length);
  assert.equal(guardado['comida|tamaleria 1|comida'], firmas[0]);
  // Un registro dañado no se pisa: la herramienta falla y lo dice.
  writeFileSync(ruta(4), '{no es json');
  assert.throws(() => con(ruta(4), () => identidad(a)), /registro de identidades .* no se puede leer/);
  assert.equal(readFileSync(ruta(4), 'utf8'), '{no es json');

  // Las herramientas usan el registro que les pone el núcleo: la página de b sale con la suya, no con la de a.
  const conPagina = (negocio, k) => con(ruta(5), () => herramienta('armar_pagina', { negocio: { ...DEMO, ...negocio, productos: negocio.productos.map((p) => ({ ...p, precio: 25 })) }, carpeta_salida: join(tmp, 'registro', `sitio-${k}`) }));
  assert.equal((await conPagina(a, 'a')).codigo, 0);
  const pb = await conPagina(b, 'b');
  assert.equal(pb.codigo, 0, JSON.stringify(pb.json));
  const r5 = JSON.parse(readFileSync(ruta(5), 'utf8'));
  const llave = (x) => `comida|${x.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}|comida`;
  const [fa, fb] = [r5[llave(a)], r5[llave(b)]];
  assert.ok(fa && fb && fa !== fb, JSON.stringify(r5));
  assert.equal(fa, sin(a));
  assert.ok(readFileSync(join(tmp, 'registro', 'sitio-b', 'index.html'), 'utf8').includes(`<body class="acomodo-${fb.split('/')[1]}">`));
});

test('b1: cada tipo y rubro tiene su paleta cerrada, y el papel picado es solo de comida', async () => {
  const { paleta, PALETAS, papelPicado, familia } = await import('../lib/comun.mjs');
  // Páginas r6: cada negocio toma una de las 5 paletas de su familia; la familia sale del tipo y del rubro.
  const FAM = { comida: ['comida', 'nopal', 'maizazul', 'mole', 'calabaza'], carbon: ['carbon', 'tabique', 'humo', 'brasa', 'agave'], rosa: ['rosa', 'jamaica', 'limon', 'mango', 'tamarindo'], canela: ['canela', 'cafe', 'piloncillo', 'trigo', 'cacao'], belleza: ['belleza', 'ciruela', 'salvia', 'terracota', 'noche'], servicio: ['servicio', 'grafito', 'pino', 'ladrillo', 'marino'] };
  const enFamilia = (n, fam) => { assert.equal(familia(n), fam, n.nombre); assert.ok(FAM[fam].some((k) => paleta(n).campo === PALETAS[k].campo && paleta(n).precio === PALETAS[k].precio), `${n.nombre}: su paleta es de ${fam}`); };
  enFamilia(validarNegocio(DEMO), 'comida');
  enFamilia(validarNegocio(ESTETICA), 'belleza');
  enFamilia(validarNegocio({ ...ESTETICA, nombre: 'Barbería El Chino', productos: [{ nombre: 'Afeitado', precio: 90 }] }), 'belleza');
  const plomero = validarNegocio({ tipo: 'servicio', nombre: 'Plomería Hernández', whatsapp: NUMERO, productos: [{ nombre: 'Destape de drenaje', precio: 450 }] });
  enFamilia(plomero, 'servicio');
  enFamilia(validarNegocio({ ...DEMO, nombre: 'Tortas El Corte' }), 'comida');
  const picados = Object.fromEntries(Object.entries(PALETAS).map(([k, p]) => [k, p.picado]));
  for (const [fam, ks] of Object.entries(FAM)) for (const k of ks) assert.equal(picados[k], fam !== 'belleza' && fam !== 'servicio', `${k}: papel picado solo en comida`);
  assert.equal(Object.keys(PALETAS).length, 30, 'las 30 paletas curadas');
  // r6-paginas 1: dentro de comida, la familia sale de las palabras de los productos. Tamales y Gorditas siguen en maíz.
  const comida = (nombre, productos) => validarNegocio({ nombre, whatsapp: NUMERO, productos: productos.map((x, i) => ({ nombre: x, precio: 10 + i })) });
  enFamilia(comida('Tacos El Güero', ['Taco de pastor', 'Taco de suadero', 'Gringa de pastor', 'Refresco']), 'carbon');
  enFamilia(comida('Nieves Doña Mary', ['Nieve de limón', 'Paleta de fresa', 'Agua de jamaica, litro']), 'rosa');
  enFamilia(comida('Panadería La Espiga', ['Concha', 'Cuernito', 'Café de olla']), 'canela');
  enFamilia(comida('Gorditas La Güera', ['Gordita de chicharrón', 'Gordita de queso', 'Agua de jamaica']), 'comida');
  enFamilia(comida('Tamales Doña Chayo', ['Tamal verde', 'Guajolota (torta de tamal)', 'Café de olla']), 'comida');
  enFamilia(comida('La Esquina', ['Refresco', 'Agua de jamaica', 'Torta de milanesa']), 'comida');
  enFamilia(comida('Doña Pan', ['Refresco']), 'comida');
  // Contraste WCAG de cada pareja de texto de cada paleta: 5:1 o más (la página, el cartel en blanco y el post 3 al revés).
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const razon = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const [k, p] of Object.entries(PALETAS)) {
    const pares = [];
    for (const t of ['tinta', 'suave', 'precio', 'accion']) for (const f of ['fondo', 'hoja']) pares.push([`${t}/${f}`, p[t], p[f]]);
    pares.push(['sobreCampo/campo', p.sobreCampo, p.campo], ['accion/sobreCampo (botón del encabezado)', p.accion, p.sobreCampo], ['sobreAccion/accion', p.sobreAccion, p.accion], ['sobreAccion/accionHonda', p.sobreAccion, p.accionHonda], ['hoja/tinta', p.hoja, p.tinta], ['precio/blanco', p.precio, '#FFFFFF'], ['suave/blanco (cartel)', p.suave, '#FFFFFF']);
    for (const [par, a, b] of pares) assert.ok(razon(a, b) >= 5, `${k} ${par}: ${razon(a, b).toFixed(2)}:1`);
  }
  // El papel picado de cada paleta de comida lleva sus colores, no los de maíz.
  for (const k of Object.keys(PALETAS).filter((x) => PALETAS[x].picado && x !== 'comida')) {
    const picado = decodeURIComponent(papelPicado(PALETAS[k]));
    assert.ok(picado.includes(PALETAS[k].precio) && picado.includes(PALETAS[k].accion), k);
    if (PALETAS[k].accion !== PALETAS.comida.accion) assert.ok(!picado.includes(PALETAS.comida.accion), `${k} no usa el verde de maíz`);
  }
  const a = await herramienta('armar_pagina', { negocio: plomero, carpeta_salida: join(tmp, 'sitio-plomero') });
  const html = readFileSync(join(a.json.carpeta, 'index.html'), 'utf8');
  assert.match(html, new RegExp(`--precio:${paleta(plomero).precio}`));
  assert.ok(!html.includes('class="picado"'));
});

test('servicio: cartel, posts y comprobar en verde con la estética', async () => {
  const url = urlLocal.replace('/sitio/', '/sitio-estetica/');
  const c = await herramienta('cartel_qr', { negocio: ESTETICA, url, ruta_pdf: join(tmp, 'estetica', 'cartel.pdf') });
  assert.equal(c.codigo, 0, JSON.stringify(c.json));
  assert.equal(leerQr(c.json.png_vista), url);
  const p = await herramienta('posts', { negocio: ESTETICA, url, carpeta_salida: join(tmp, 'estetica', 'posts'), cantidad: 4 });
  assert.equal(p.codigo, 0, JSON.stringify(p.json));
  assert.equal(p.json.posts.length, 4);
  assert.ok(!leerQr(p.json.posts[2].png), 'el post 3 ya no lleva QR (r6-4)');
  assert.match(p.json.posts[0].texto, /Agenda tu cita por WhatsApp al 55 0000 0001/);
  assert.match(p.json.posts[1].texto, /^Servicios y precios de Estética Lupita:/);
  assert.match(p.json.posts[1].texto, /• Corte de dama \(45 min\): \$180/);
  assert.match(p.json.posts[2].texto, /^Horario: Martes a domingo/);
  assert.match(p.json.posts[3].texto, /^Corte de dama \(45 min\): \$180\./);
  for (const post of p.json.posts) assert.doesNotMatch(post.texto, /\bpedido|\bpide\b|menú/i);
  const { codigo, json } = await herramienta('comprobar', { negocio: ESTETICA, url, pdf: c.json.pdf, posts: p.json.posts });
  assert.equal(codigo, 0, JSON.stringify(json));
  assert.deepEqual(json.comprobante.filter((x) => x.resultado !== 'ok'), []);
  assert.equal(json.todo_ok, true);
  const wa = json.comprobante.find((x) => x.prueba === 'Botones de WhatsApp').evidencia;
  assert.match(wa, /^Los 7 botones de WhatsApp de tu página llevan a tu número \(55 0000 0001\) y el de cada servicio manda su nombre y su precio \(por ejemplo «Hola, Estética Lupita\. Quiero agendar una cita para: Corte de dama \(\$180\)/);
  assert.match(json.comprobante.find((x) => x.prueba === 'QR del cartel').evidencia, /Leímos el código QR del cartel y lleva a tu página/);
  assert.match(json.comprobante.find((x) => x.prueba === 'Servicios y precios').evidencia, /y cuánto dura \(por ejemplo Corte de dama a \$180, 45 min\)/);
});

// Cuántos pixeles cambian entre dos PNG del mismo tamaño.
function pixelesDistintos(a, b) {
  const [x, y] = [PNG.sync.read(readFileSync(a)), PNG.sync.read(readFileSync(b))];
  assert.equal(`${x.width}x${x.height}`, `${y.width}x${y.height}`);
  let n = 0;
  for (let i = 0; i < x.data.length; i += 4) if (x.data.readUInt32BE(i) !== y.data.readUInt32BE(i)) n++;
  return n;
}

test('r11 t5 falla 3: un precio «desde» dice «desde» en el cartel, el post de precios y el mensaje de WhatsApp, y comprobar lo acepta', async () => {
  // Como lo deja el motor: el precio es el número y la descripción dice el «desde» (app/backend/validar.py, desde_sin_aclarar).
  const conDesde = { ...ESTETICA, productos: ESTETICA.productos.map((p) => (p.nombre === 'Tinte completo' ? { ...p, descripcion: 'Desde $650, depende del largo del cabello.' } : p)) };
  const n = validarNegocio(conDesde);
  assert.deepEqual(n.productos.map((p) => p.desde), [false, false, true, false, false]);
  assert.ok(!validarNegocio(ESTETICA).productos.some((p) => p.desde), 'sin «desde» ningún precio cambia');
  const uno = (p) => validarNegocio({ ...ESTETICA, productos: [{ nombre: 'Tinte', ...p }] }).productos[0].desde;
  assert.equal(uno({ precio: 'desde $450' }), true);
  assert.equal(uno({ precio: 450, descripcion: '$450 en adelante, según el largo.' }), true);
  assert.equal(uno({ precio: 450, descripcion: 'Desde $300 el corto, $450 el largo.' }), false, 'el «desde» es de otro precio');
  assert.equal(uno({ precio: 450, descripcion: 'Con la misma receta desde 1990.' }), false);
  assert.equal(mensajePedido(n, n.productos[2]), 'Hola, Estética Lupita. Quiero agendar una cita para: Tinte completo (desde $650). ¿Qué días y horarios tienen libres?');
  assert.equal(mensajePedido(n, n.productos[0]), 'Hola, Estética Lupita. Quiero agendar una cita para: Corte de dama ($180). ¿Qué días y horarios tienen libres?');
  const pastel = validarNegocio({ ...DEMO, productos: [{ nombre: 'Pastel', precio: 300, descripcion: 'A partir de $300, según el tamaño.' }] });
  assert.equal(mensajePedido(pastel, pastel.productos[0]), 'Hola, Tamales Doña Chayo. Quiero pedir: Pastel (desde $300). Cantidad: ');

  // La página: el botón del tinte manda «(desde $650)».
  const a = await herramienta('armar_pagina', { negocio: conDesde, carpeta_salida: join(tmp, 'sitio-desde') });
  assert.equal(a.codigo, 0, JSON.stringify(a.json));
  const html = readFileSync(join(a.json.carpeta, 'index.html'), 'utf8');
  assert.ok(html.includes(encodeURIComponent('Tinte completo (desde $650).')), 'el WhatsApp del tinte dice «desde»');
  assert.ok(html.includes(encodeURIComponent('Corte de dama ($180).')));
  const url = urlLocal.replace('/sitio/', '/sitio-desde/');

  // El cartel y el post de precios cambian solo por el «desde»: la descripción no sale en ninguno de los dos.
  const cartel = {};
  const posts = {};
  for (const [k, negocio] of [['desde', conDesde], ['fijo', ESTETICA]]) {
    cartel[k] = await herramienta('cartel_qr', { negocio, url, ruta_pdf: join(tmp, `cartel-${k}`, 'cartel.pdf') });
    assert.equal(cartel[k].codigo, 0, JSON.stringify(cartel[k].json));
    posts[k] = await herramienta('posts', { negocio, url, carpeta_salida: join(tmp, `posts-${k}`), cantidad: k === 'desde' ? 6 : 2 });
    assert.equal(posts[k].codigo, 0, JSON.stringify(posts[k].json));
  }
  assert.ok(pixelesDistintos(cartel.desde.json.png_vista, cartel.fijo.json.png_vista) > 500, 'el cartel del tinte dice «Desde $650»');
  assert.ok(pixelesDistintos(posts.desde.json.posts[1].png, posts.fijo.json.posts[1].png) > 500, 'la imagen del post de precios dice «Desde $650»');
  const p = posts.desde.json.posts;
  assert.match(p[1].texto, /\n• Tinte completo \(2 h\): desde \$650\n/);
  assert.match(p[1].texto, /\n• Corte de dama \(45 min\): \$180\n/);
  assert.match(p[5].texto, /^Tinte completo \(2 h\): desde \$650\. Desde \$650, depende del largo del cabello\.\n/);

  // comprobar acepta las piezas con «desde» y rechaza un post que lo pierde.
  const ok = await herramienta('comprobar', { negocio: conDesde, url, pdf: cartel.desde.json.pdf, posts: p });
  assert.deepEqual(ok.json.comprobante.filter((x) => x.resultado !== 'ok'), []);
  assert.equal(ok.json.todo_ok, true);
  const sinDesde = p.map((x, i) => (i === 1 ? { ...x, texto: x.texto.replace(': desde $650', ': $650') } : x));
  const mal = await herramienta('comprobar', { negocio: conDesde, url, pdf: cartel.desde.json.pdf, posts: sinDesde, piezas: ['posts'] });
  assert.equal(mal.json.todo_ok, false);
  assert.match(JSON.stringify(mal.json.comprobante), /dice «Tinte completo» a \$650 y debe decir desde \$650/);
});

test('comprobar: una página con precios cambiados o con CSS de otro sitio da todo_ok false', async () => {
  // Parte de la página buena de Tamales (la arma la prueba de armar_pagina) y la altera.
  const buena = readFileSync(join(tmp, 'sitio', 'index.html'), 'utf8');
  const alterada = buena.replace(/<span class="precio">[^<]*<\/span>/g, () => '<span class="precio">$1</span>')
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
  assert.match(r['Productos y precios'].evidencia, /«Tamal verde de pollo» dice \$1 en tu página y debe decir \$25/);
  assert.equal(r['Sin recursos de terceros'].resultado, 'fallo');
  assert.match(r['Sin recursos de terceros'].evidencia, /otro\.example/);
  assert.equal(r['Botones de WhatsApp'].resultado, 'ok', 'los botones siguen bien: el fallo es solo lo que se ve');

  // Un producto de menos en el negocio: la página muestra uno que el negocio no tiene.
  const menos = { ...DEMO, productos: DEMO.productos.slice(0, 4) };
  const m = await herramienta('comprobar', { negocio: menos, url: urlLocal, piezas: ['pagina'] });
  const fila = m.json.comprobante.find((x) => x.prueba === 'Productos y precios');
  assert.equal(fila.resultado, 'fallo');
  assert.match(fila.evidencia, /tu página muestra 1 que no es tuyo: Champurrado/);
});

test('comprobar: el cartel debe ser tamaño carta y llegan al menos 3 posts con diseño', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  // Un PDF A4 de verdad (que sips sí abre), hecho con el mismo Chrome.
  mkdirSync(join(tmp, 'a4'), { recursive: true });
  const navegador = await abrirChrome();
  try {
    const pagina = await navegador.newPage();
    await pagina.setContent('<p>Cartel A4</p>');
    writeFileSync(join(tmp, 'a4', 'cartel.pdf'), await pagina.pdf({ format: 'A4' }));
    // Y uno carta de 2 hojas: el cartel es de 1 (R8, «Tu cartel es un PDF de 1 hoja tamaño carta»).
    await pagina.setContent('<p style="height:20in">Cartel largo</p>');
    mkdirSync(join(tmp, 'dos-hojas'), { recursive: true });
    writeFileSync(join(tmp, 'dos-hojas', 'cartel.pdf'), await pagina.pdf({ format: 'Letter' }));
  } finally {
    await navegador.close();
  }
  const dos = await herramienta('comprobar', { negocio: DEMO, url, pdf: join(tmp, 'dos-hojas', 'cartel.pdf'), piezas: ['cartel'] });
  assert.match(porPrueba(dos.json)['Cartel en PDF'].evidencia, /^Tu cartel tiene 2 hojas y debe ser de 1\.$/);
  assert.equal(porPrueba(dos.json)['Cartel en PDF'].resultado, 'fallo');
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
  assert.match(b.json.comprobante[0].evidencia, /la publicación 1 está casi en blanco \(0\.0 % de contenido, 1 colores\)/);
});

// r6-trampas, falla 1: el post 3 de la estética (fondo oscuro, poco texto, 3,8 %) se lee completo y el revisor lo
// devolvía tres veces. Un post ralo pero legible pasa; uno en blanco, una barra sola o un parche chico siguen fallando.
test('r5-1: un post ralo pero legible pasa y uno casi en blanco sigue fallando', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const rosy = { tipo: 'servicio', nombre: 'Estética Rosy', whatsapp: '55 0000 0009', horario: '', direccion: 'Col. Roma', productos: [{ nombre: 'Corte de dama', precio: 150 }, { nombre: 'Tinte', precio: 450 }, { nombre: 'Uñas acrílicas', precio: 300 }, { nombre: 'Planchado', precio: 200 }] };
  const barberia = { nombre: 'Barbería El Güero', tipo: 'servicio', productos: [{ nombre: 'Corte', precio: 120, duracion: '30 min' }], whatsapp: '55 0000 0003' };
  // Los más ralos que arman hoy las herramientas: el post 3 oscuro con solo «Col. Roma» (2,9 %) y el claro de un
  // servicio con un producto (3,8 %).
  for (const [caso, negocio] of [['Rosy', rosy], ['barbería', barberia]]) {
    const p = await herramienta('posts', { negocio, url, carpeta_salida: join(tmp, `posts-r5-1-${caso.replace(/\W/g, '')}`), cantidad: 4 });
    assert.equal(p.codigo, 0, JSON.stringify(p.json));
    const c = await herramienta('comprobar', { negocio, url, posts: p.json.posts, piezas: ['posts'] });
    assert.equal(c.json.todo_ok, true, `${caso}: ${JSON.stringify(c.json.comprobante)}`);
  }
  // Imágenes sin contenido: una barra de 30 px (2,8 % pero 2 colores) y un parche de ruido de 90 x 90 px (muchos
  // colores pero 0,7 %). Cada una va con dos posts buenos, para que la única falla sea esa.
  const buenos = (await herramienta('posts', { negocio: barberia, url, carpeta_salida: join(tmp, 'posts-r5-1-buenos'), cantidad: 3 })).json.posts;
  const barra = new PNG({ width: 1080, height: 1080 });
  barra.data.fill(255);
  for (let y = 500; y < 530; y++) for (let x = 0; x < 1080; x++) barra.data.fill(60, (y * 1080 + x) * 4, (y * 1080 + x) * 4 + 3);
  const ruido = new PNG({ width: 1080, height: 1080 });
  ruido.data.fill(255);
  for (let y = 500; y < 590; y++) for (let x = 500; x < 590; x++) for (let k = 0; k < 3; k++) ruido.data[(y * 1080 + x) * 4 + k] = (x * 37 + y * 91 + k * 53) % 256;
  for (const [nombre, png, evidencia] of [['barra', barra, /la publicación 3 está casi en blanco \(2\.8 % de contenido, 2 colores\)/], ['ruido', ruido, /la publicación 3 está casi en blanco \(0\.7 % de contenido, \d+ colores\)/]]) {
    writeFileSync(join(tmp, `r5-1-${nombre}.png`), PNG.sync.write(png));
    const posts = [...buenos.slice(0, 2), { png: join(tmp, `r5-1-${nombre}.png`), texto: buenos[2].texto }];
    const c = await herramienta('comprobar', { negocio: barberia, url, posts, piezas: ['posts'] });
    assert.equal(c.json.todo_ok, false, `${nombre}: ${JSON.stringify(c.json.comprobante)}`);
    assert.match(c.json.comprobante[0].evidencia, evidencia, nombre);
  }
});

// r6-trampas, falla 5: el comprobante de un servicio sin duraciones decía «y cuánto dura».
test('r5-5: «y cuánto dura» solo cuando cada servicio trae su duración', async () => {
  const rosy = { tipo: 'servicio', nombre: 'Estética Rosy', whatsapp: '55 0000 0009', productos: [{ nombre: 'Corte de dama', precio: 150 }, { nombre: 'Tinte', precio: 450 }] };
  for (const [caso, negocio, dice] of [['sin duraciones', rosy, false], ['con duraciones', ESTETICA, true]]) {
    const carpeta = `sitio-r5-5-${dice ? 'con' : 'sin'}`;
    const a = await herramienta('armar_pagina', { negocio, carpeta_salida: join(tmp, carpeta) });
    assert.equal(a.codigo, 0, JSON.stringify(a.json));
    const c = await herramienta('comprobar', { negocio, url: urlLocal.replace('/sitio/', `/${carpeta}/`), piezas: ['pagina'] });
    const prueba = c.json.comprobante.find((x) => x.prueba === 'Servicios y precios');
    assert.equal(prueba.resultado, 'ok', `${caso}: ${prueba.evidencia}`);
    if (dice) assert.match(prueba.evidencia, /y cuánto dura \(por ejemplo Corte de dama a \$180, 45 min\)/, caso);
    else assert.equal(prueba.evidencia, 'En tu página están tus 2 servicios con su nombre y su precio (por ejemplo Corte de dama a $150).', caso);
  }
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

// Una copia de una página buena (la arman las pruebas de armar_pagina) con un cambio, servida en /<nombre>/.
function sitioAlterado(nombre, cambiar, de = 'sitio') {
  const buena = readFileSync(join(tmp, de, 'index.html'), 'utf8');
  const alterada = cambiar(buena);
  assert.notEqual(alterada, buena, `${nombre}: el cambio no se aplicó`);
  mkdirSync(join(tmp, nombre), { recursive: true });
  writeFileSync(join(tmp, nombre, 'index.html'), alterada);
  writeFileSync(join(tmp, nombre, 'og.png'), readFileSync(join(tmp, de, 'og.png')));
  return urlLocal.replace('/sitio/', `/${nombre}/`);
}

const porPrueba = (json) => Object.fromEntries(json.comprobante.map((x) => [x.prueba, x]));

test('M-3: un mensaje de WhatsApp con otro precio, sin precio o de otro tipo de negocio da todo_ok false', async () => {
  // El botón de «Tamal verde de pollo» manda $1; lo que se ve en la tarjeta sigue en $25.
  const precio = await herramienta('comprobar', { negocio: DEMO, url: sitioAlterado('sitio-wa-precio', (h) => h.replace('(%2425)', '(%241)')), piezas: ['pagina'] });
  let r = porPrueba(precio.json);
  assert.equal(precio.json.todo_ok, false);
  assert.equal(r['Productos y precios'].resultado, 'ok', 'lo que se ve no cambió');
  assert.equal(r['Botones de WhatsApp'].resultado, 'fallo');
  assert.match(r['Botones de WhatsApp'].evidencia, /el botón de «Tamal verde de pollo» manda «[^»]*\(\$1\)[^»]*» y debía mandar «[^»]*\(\$25\)/);
  // El mensaje de «Tamal de dulce» sin su precio.
  const sinPrecio = await herramienta('comprobar', { negocio: DEMO, url: sitioAlterado('sitio-wa-sin-precio', (h) => h.replace('%20(%2422)', '')), piezas: ['pagina'] });
  r = porPrueba(sinPrecio.json);
  assert.equal(r['Botones de WhatsApp'].resultado, 'fallo');
  assert.match(r['Botones de WhatsApp'].evidencia, /el botón de «Tamal de dulce» manda/);
  // Un botón general con un mensaje inventado.
  const general = await herramienta('comprobar', { negocio: DEMO, url: sitioAlterado('sitio-wa-general', (h) => h.replace('Quiero%20pedir%3A%20"', 'Quiero%20pedir%3A%20Todo%20a%20%2410."')), piezas: ['pagina'] });
  assert.match(porPrueba(general.json)['Botones de WhatsApp'].evidencia, /un botón manda un mensaje que no es el de tu página ni el de ningún producto \(por ejemplo «[^»]*Todo a \$10\.»\)/);
  // La estética: un botón que «pide» en vez de agendar una cita.
  const tipo = await herramienta('comprobar', {
    negocio: ESTETICA,
    url: sitioAlterado('sitio-wa-tipo', (h) => h.replace('Quiero%20agendar%20una%20cita%20para%3A%20Corte%20de%20dama', 'Quiero%20pedir%3A%20Corte%20de%20dama'), 'sitio-estetica'),
    piezas: ['pagina'],
  });
  r = porPrueba(tipo.json);
  assert.equal(tipo.json.todo_ok, false);
  assert.match(r['Botones de WhatsApp'].evidencia, /el botón de «Corte de dama» manda «[^»]*Quiero pedir/);
});

test('M-3: el texto de un post con otro precio, sin un producto o con un precio de más da todo_ok false', async () => {
  const url = 'https://cuadrilla-demo.pages.dev/';
  const p = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(tmp, 'posts-m3'), cantidad: 4 });
  assert.equal(p.codigo, 0, JSON.stringify(p.json));
  const bien = await herramienta('comprobar', { negocio: DEMO, url, posts: p.json.posts, piezas: ['posts'] });
  assert.equal(bien.json.todo_ok, true, JSON.stringify(bien.json.comprobante));
  assert.match(bien.json.comprobante[0].evidencia, /^Tus 4 publicaciones tienen imagen, cada texto lleva la dirección de tu página y los precios son los de tu menú\.$/);
  const cambiar = (i, f) => p.json.posts.map((x, j) => (j === i ? { ...x, texto: f(x.texto) } : x));
  for (const [posts, espera] of [
    [cambiar(1, (t) => t.replace('Tamal verde de pollo: $25', () => 'Tamal verde de pollo: $1')), /el texto de la publicación 2 dice «Tamal verde de pollo» a \$1 y debe decir \$25/],
    [cambiar(1, (t) => t.replace('Champurrado: $30', () => 'Champurrado: $300')), /dice «Champurrado» a \$300/],
    [cambiar(1, (t) => t.replace(/[^\n]*Champurrado: \$30\n/, '')), /no trae «Champurrado» con su precio \(\$30\)/],
    [cambiar(1, (t) => t.replace('\n\n', () => '\n• Tamal de mole: $40\n\n')), /trae 1 precio que no es de tu menú/],
    [cambiar(3, (t) => t.replace('Tamal verde de pollo: $25', () => 'Tamal verde de pollo: $20')), /el texto de la publicación 4 dice «Tamal verde de pollo» a \$20/],
  ]) {
    assert.notDeepEqual(posts, p.json.posts, `la mutación ${espera} no se aplicó`);
    const { json } = await herramienta('comprobar', { negocio: DEMO, url, posts, piezas: ['posts'] });
    assert.equal(json.todo_ok, false, String(espera));
    assert.match(json.comprobante[0].evidencia, espera);
  }
});

test('M-4: ningún archivo que se escribe sigue un enlace simbólico en su último componente', async () => {
  const raiz = join(tmp, 'encargos-m4');
  const afuera = join(tmp, 'afuera-m4');
  mkdirSync(afuera, { recursive: true });
  const url = 'https://cuadrilla-demo.pages.dev/';
  const pagina = (d) => ({ negocio: DEMO, carpeta_salida: d });
  const cartel = (d) => ({ negocio: DEMO, url, ruta_pdf: join(d, 'cartel.pdf') });
  const posts = (d) => ({ negocio: DEMO, url, carpeta_salida: d, cantidad: 3 });
  const casos = [['armar_pagina', 'index.html', pagina], ['armar_pagina', 'og.png', pagina], ['armar_pagina', 'fotos/producto-1.png', pagina],
    ['cartel_qr', 'cartel.pdf', cartel], ['cartel_qr', 'cartel.png', cartel], ['posts', 'post-1.png', posts], ['posts', 'post-2.txt', posts]];
  let n = 0;
  for (const [nombre, archivo, entrada] of casos) {
    for (const roto of [false, true]) {
      const d = join(raiz, `e${++n}`, 'pieza');
      mkdirSync(join(d, 'fotos'), { recursive: true });
      const destino = join(afuera, `blanco-${n}`);
      if (!roto) writeFileSync(destino, 'no me toques');
      symlinkSync(destino, join(d, archivo));
      const e = entrada(d);
      if (archivo.startsWith('fotos/')) {
        // La foto de la persona está dentro del encargo; la copia que hace armar_pagina es la que es un enlace.
        writeFileSync(join(raiz, `e${n}`, 'foto.png'), readFileSync(join(tmp, 'foto.png')));
        e.negocio = { ...DEMO, productos: [{ ...DEMO.productos[0], foto: join(raiz, `e${n}`, 'foto.png') }] };
      }
      const { codigo, json } = await herramienta(nombre, e, { raiz });
      const como = `${nombre} con ${archivo} como enlace ${roto ? 'roto' : 'a un archivo de afuera'}`;
      assert.equal(codigo, 1, `${como} debió fallar: ${JSON.stringify(json).slice(0, 200)}`);
      assert.match(json.error, roto ? /es un enlace simbólico; no lo sigo/ : /fuera de la carpeta de los encargos/, como);
      if (roto) assert.ok(!existsSync(destino), `${como}: creó un archivo afuera`);
      else assert.equal(readFileSync(destino, 'utf8'), 'no me toques', `${como}: escribió afuera`);
    }
  }
  // Sin CUADRILLA_RAIZ_ARCHIVOS (pruebas a mano) tampoco se escribe a través de un enlace.
  const sin = join(tmp, 'sin-raiz-m4');
  mkdirSync(sin, { recursive: true });
  writeFileSync(join(afuera, 'sin-raiz'), 'no me toques');
  symlinkSync(join(afuera, 'sin-raiz'), join(sin, 'index.html'));
  const s = await herramienta('armar_pagina', pagina(sin));
  assert.equal(s.codigo, 1);
  assert.match(s.json.error, /es un enlace simbólico/);
  assert.equal(readFileSync(join(afuera, 'sin-raiz'), 'utf8'), 'no me toques');
});

test('M-4: comprobar no lee un post que es un enlace a afuera, y publicar_pagina no sube una carpeta con enlaces', async () => {
  const raiz = join(tmp, 'encargos-m4b');
  mkdirSync(raiz, { recursive: true });
  const url = 'https://cuadrilla-demo.pages.dev/';
  const p = await herramienta('posts', { negocio: DEMO, url, carpeta_salida: join(raiz, 'e1', 'posts'), cantidad: 3 }, { raiz });
  assert.equal(p.codigo, 0, JSON.stringify(p.json));
  rmSync(p.json.posts[0].png);
  symlinkSync(join(tmp, 'foto.png'), p.json.posts[0].png);
  const c = await herramienta('comprobar', { negocio: DEMO, url, posts: p.json.posts, piezas: ['posts'] }, { raiz });
  assert.equal(c.codigo, 1, JSON.stringify(c.json));
  assert.match(c.json.error, /La imagen del post 1 .* está fuera de la carpeta de los encargos/);
  // publicar_pagina: una pieza que es un enlace publicaría en internet un archivo de afuera. Falla antes de tocar Cloudflare.
  const a = await herramienta('armar_pagina', { negocio: DEMO, carpeta_salida: join(raiz, 'e1', 'pagina') }, { raiz });
  assert.equal(a.codigo, 0, JSON.stringify(a.json));
  mkdirSync(join(raiz, 'e1', 'pagina', 'piezas'));
  symlinkSync(join(tmp, 'foto.png'), join(raiz, 'e1', 'pagina', 'piezas', 'cartel.png'));
  for (const opciones of [{ raiz }, {}]) {
    const pub = await herramienta('publicar_pagina', { carpeta: join(raiz, 'e1', 'pagina'), nombre_sitio: 'cuadrilla-pruebas-m4' }, opciones);
    assert.equal(pub.codigo, 1);
    assert.match(pub.json.error, /tiene un enlace simbólico \(piezas\/cartel\.png\); no publico nada/);
  }
});

test('M-2: los precios se leen con las mismas reglas que el motor (app/pruebas/vectores-precio.json)', async () => {
  const ruta = join(RAIZ, '..', 'app', 'pruebas', 'vectores-precio.json');
  // Fuera del repo completo (herramientas/ sola) quedan los casos de la revisión.
  const casos = existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')).casos : [
    { entrada: '$1,250', resultado: 'ok', esperado: '1250.00' }, { entrada: '1,250.50', resultado: 'ok', esperado: '1250.50' },
    { entrada: '25,50', resultado: 'ok', esperado: '25.50' }, { entrada: '25.50', resultado: 'ok', esperado: '25.50' },
    { entrada: '2 x 25', resultado: 'ambiguo', esperado: null }];
  assert.ok(casos.length >= 5);
  for (const c of casos) {
    const r = leerPrecio(c.entrada);
    assert.equal(r.resultado, c.resultado, `leerPrecio(${JSON.stringify(c.entrada)})`);
    assert.equal(r.precio === null ? null : r.precio.toFixed(2), c.esperado, `leerPrecio(${JSON.stringify(c.entrada)})`);
  }
  // Lo que escriben las herramientas se lee igual: ida y vuelta.
  for (const [n, t] of [[25, '$25'], [25.5, '$25.50'], [1250, '$1,250'], [1250.5, '$1,250.50'], [1250000, '$1,250,000']]) {
    assert.equal(precioTexto(n), t);
    assert.equal(leerPrecio(t).precio, n, t);
  }
  const con = (precio) => validarNegocio({ ...DEMO, productos: [{ nombre: 'Pastel', precio }] }).productos[0].precio;
  assert.equal(con('25,50'), 25.5, 'antes salía 2550');
  assert.equal(con('$1,250'), 1250);
  assert.throws(() => con('2 x 25'), /no es un solo precio claro/);
  assert.throws(() => con('$0'), /le falta el precio/);

  // comprobar: «$1,250» en la página es 1250; «$1.25» no; y «$22,00» es 22, como lo lee el motor.
  const caro = { ...DEMO, productos: [{ nombre: 'Pastel de tres leches', precio: '$1,250' }, ...DEMO.productos.slice(1)] };
  const a = await herramienta('armar_pagina', { negocio: caro, carpeta_salida: join(tmp, 'sitio-caro') });
  assert.equal(a.codigo, 0, JSON.stringify(a.json));
  const bien = await herramienta('comprobar', { negocio: caro, url: urlLocal.replace('/sitio/', '/sitio-caro/'), piezas: ['pagina'] });
  assert.equal(bien.json.todo_ok, true, JSON.stringify(bien.json.comprobante));
  assert.match(porPrueba(bien.json)['Productos y precios'].evidencia, /por ejemplo Pastel de tres leches a \$1,250/);
  const mil = await herramienta('comprobar', { negocio: caro, url: sitioAlterado('sitio-caro-mal', (h) => h.replace('class="precio">$1,250<', () => 'class="precio">$1.25<'), 'sitio-caro'), piezas: ['pagina'] });
  assert.match(porPrueba(mil.json)['Productos y precios'].evidencia, /«Pastel de tres leches» dice \$1\.25 en tu página y debe decir \$1,250/);
  const duda = await herramienta('comprobar', { negocio: caro, url: sitioAlterado('sitio-caro-duda', (h) => h.replace('class="precio">$1,250<', () => 'class="precio">$1,2500<'), 'sitio-caro'), piezas: ['pagina'] });
  assert.match(porPrueba(duda.json)['Productos y precios'].evidencia, /dice \$1,2500, que no es un solo precio claro/);
  const coma = await herramienta('comprobar', { negocio: DEMO, url: sitioAlterado('sitio-coma', (h) => h.replace('class="precio">$22<', () => 'class="precio">$22,00<')), piezas: ['pagina'] });
  assert.equal(porPrueba(coma.json)['Productos y precios'].resultado, 'ok', porPrueba(coma.json)['Productos y precios'].evidencia);
});

test('18: comprobar revisa el tipo de cada pieza, no solo que responda 200', async () => {
  // Pages responde 200 con la portada a una ruta que no existe: una og.png que en realidad es HTML no es una imagen.
  const url = sitioAlterado('sitio-og-html', (h) => h.replace('<title>', '<title> '));
  writeFileSync(join(tmp, 'sitio-og-html', 'og.png'), readFileSync(join(tmp, 'sitio', 'index.html')));
  const og = await herramienta('comprobar', { negocio: DEMO, url, piezas: ['pagina'] });
  const fila = porPrueba(og.json)['Vista previa al compartir'];
  assert.equal(fila.resultado, 'fallo');
  assert.match(fila.evidencia, /^Al compartir tu enlace no se vería ninguna imagen: lo que llega en .*og\.png no es una imagen\.$/);
  // La misma página servida como un archivo cualquiera (application/octet-stream) no es una página web.
  mkdirSync(join(tmp, 'sitio-bin'), { recursive: true });
  writeFileSync(join(tmp, 'sitio-bin', 'pagina.bin'), readFileSync(join(tmp, 'sitio', 'index.html')));
  const bin = await herramienta('comprobar', { negocio: DEMO, url: urlLocal.replace('/sitio/', '/sitio-bin/pagina.bin'), piezas: ['pagina'] });
  assert.equal(bin.json.comprobante[0].resultado, 'fallo');
  assert.match(bin.json.comprobante[0].evidencia, /^La dirección abre, pero no muestra una página\.$/);
  // Un post que es un JPG con nombre .png.
  const p = await herramienta('posts', { negocio: DEMO, url: 'https://cuadrilla-demo.pages.dev/', carpeta_salida: join(tmp, 'posts-18'), cantidad: 3 });
  writeFileSync(p.json.posts[2].png, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000)]));
  const j = await herramienta('comprobar', { negocio: DEMO, url: 'https://cuadrilla-demo.pages.dev/', posts: p.json.posts, piezas: ['posts'] });
  assert.match(j.json.comprobante[0].evidencia, /la imagen de la publicación 3 no es PNG \(es JPG\)/);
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
