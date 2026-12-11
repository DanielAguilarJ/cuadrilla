// comprobar: el revisor. Corre cada prueba sobre lo entregado y deja su evidencia en una frase simple.
// Entrada: {"negocio", "url", "pdf", "posts", "piezas"?}  Salida: {"comprobante": [{"prueba", "resultado", "evidencia"}], "todo_ok"}
// "piezas" (opcional) es la lista del plan: pagina, cartel, posts. Si no viene, se revisan las tres.
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import {
  correr, exigir, texto, validarNegocio, tamanoPng, palabras, precioTexto, abrirChrome, exigirUrl, traerPublica, rutaLocal,
} from '../lib/comun.mjs';

const PIEZAS = ['pagina', 'cartel', 'posts'];
const POSTS_MINIMOS = 3;
// Un post de verdad tiene al menos 4 % de puntos que no son el color de fondo y 16 colores (los medidos van de 9 % a 34 %).
// Una imagen en blanco da 0 % y una sola barra sobre el fondo, 1,3 %.
const CONTENIDO_MINIMO = 0.04;
const COLORES_MINIMOS = 16;

function desescapar(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function leerQr(rutaPng) {
  const png = PNG.sync.read(readFileSync(rutaPng));
  const r = jsQR(new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), png.width, png.height);
  return r ? r.data : null;
}

// Dibuja la primera página del PDF con sips (viene con macOS) para leer el QR del PDF mismo.
function pdfAPng(pdf, carpeta) {
  const salida = join(carpeta, 'pagina-1.png');
  try {
    execFileSync('sips', ['-s', 'format', 'png', pdf, '--out', salida], { stdio: 'ignore', timeout: 30000 });
    return existsSync(salida) ? salida : null;
  } catch {
    return null;
  }
}

function normalizar(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

// «$1,250.50 MXN» -> 1250.5. Devuelve null si no hay número.
function numeroPrecio(s) {
  const m = String(s ?? '').replace(/[\s,]/g, '').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// Pide la página revisando cada redirección (solo https y fuera de la red local, ver traerPublica).
async function traerPagina(url) {
  try {
    const { respuesta, url: final } = await traerPublica(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Cuadrilla-revisor/1.0' } }, 'La página');
    return { estado: respuesta.status, html: await respuesta.text(), base: final };
  } catch (e) {
    return { error: e.cause?.code || e.message };
  }
}

// Abre en Chrome el mismo HTML que bajó traerPagina, como lo ve una persona en un celular de 390 px.
// Chrome no sale a la red: la página se le entrega desde aquí y cualquier otra petición se corta y se anota.
async function leerDom(html, base) {
  const externos = new Set();
  const host = new URL(base).host;
  const navegador = await abrirChrome();
  try {
    const pagina = await navegador.newPage({ viewport: { width: 390, height: 844 } });
    let servida = false;
    await pagina.route('**/*', (ruta) => {
      const req = ruta.request();
      if (!servida && req.isNavigationRequest()) {
        servida = true;
        return ruta.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      }
      try { if (new URL(req.url()).host !== host) externos.add(req.url()); } catch { externos.add(req.url()); }
      return ruta.abort();
    });
    await pagina.goto(base, { waitUntil: 'load', timeout: 20000 });
    const dom = await pagina.evaluate(() => ({
      texto: document.body ? document.body.innerText : '',
      tarjetas: [...document.querySelectorAll('.producto')].map((el) => ({
        visible: el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
        nombre: el.querySelector('h3')?.innerText ?? '',
        precio: el.querySelector('.precio')?.innerText ?? '',
        duracion: el.querySelector('.duracion')?.innerText ?? '',
      })),
    }));
    return { ...dom, externos: [...externos] };
  } finally {
    await navegador.close();
  }
}

function pruebaAbre(neg, url, pagina, dom, c) {
  if (pagina.error) {
    c.push({ prueba: 'La página abre', resultado: 'fallo', evidencia: `No pude abrir ${url}: ${String(pagina.error).replace(/\.$/, '')}.` });
    return;
  }
  const tieneNombre = !!dom && normalizar(dom.texto).includes(neg.nombre);
  c.push({
    prueba: 'La página abre',
    resultado: pagina.estado === 200 && tieneNombre ? 'ok' : 'fallo',
    evidencia: `Abrí ${url} y respondió ${pagina.estado}${tieneNombre ? ` con el nombre «${neg.nombre}» a la vista` : `, pero no encontré el nombre «${neg.nombre}» en el texto`}.`,
  });
}

// Compara lo que la página MUESTRA con los datos del negocio: cada producto con su nombre y su precio, y en servicio
// también la duración. Una página con un precio cambiado, un producto de menos o uno de más sale en fallo.
function pruebaProductos(neg, dom, c) {
  const w = palabras(neg);
  const prueba = neg.tipo === 'servicio' ? 'Servicios y precios' : 'Productos y precios';
  const visibles = dom.tarjetas.filter((t) => t.visible).map((t) => ({ ...t, nombre: normalizar(t.nombre), precio: normalizar(t.precio), duracion: normalizar(t.duracion) }));
  const problemas = [];
  const usadas = new Set();
  for (const p of neg.productos) {
    const i = visibles.findIndex((t, j) => !usadas.has(j) && t.nombre === p.nombre);
    if (i < 0) { problemas.push(`no encontré «${p.nombre}» a la vista`); continue; }
    usadas.add(i);
    const t = visibles[i];
    const visto = numeroPrecio(t.precio);
    if (visto === null || Math.abs(visto - p.precio) > 0.005) problemas.push(`«${p.nombre}» dice ${t.precio || 'sin precio'} y el negocio dice ${precioTexto(p.precio)}`);
    if (neg.tipo === 'servicio' && p.duracion && t.duracion !== p.duracion) problemas.push(`«${p.nombre}» no muestra su duración (${p.duracion})`);
  }
  const sobran = visibles.filter((_, j) => !usadas.has(j)).map((t) => t.nombre || '(sin nombre)');
  if (sobran.length) problemas.push(`la página muestra ${sobran.length} que el negocio no tiene: ${sobran.slice(0, 3).join(', ')}`);
  const ej = neg.productos[0];
  c.push({
    prueba,
    resultado: problemas.length ? 'fallo' : 'ok',
    evidencia: problemas.length
      ? `De ${neg.productos.length} ${w.cosas}: ${problemas.slice(0, 4).join('; ')}${problemas.length > 4 ? ` y ${problemas.length - 4} más` : ''}.`
      : `Leí en la página las ${visibles.length} tarjetas de ${w.cosas} y cada una muestra el nombre y el precio del negocio${neg.tipo === 'servicio' ? ', con su duración' : ''} (por ejemplo «${ej.nombre}» a ${precioTexto(ej.precio)}${neg.tipo === 'servicio' && ej.duracion ? `, ${ej.duracion}` : ''}).`,
  });
}

function pruebaWhatsapp(neg, html, c) {
  const enlaces = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*wa\.me[^"]*)"/gi)].map((m) => desescapar(m[1]));
  const malos = [];
  const otrosNumeros = new Set();
  const mensajes = [];
  for (const e of enlaces) {
    const m = e.match(/^https:\/\/wa\.me\/(\d{11,15})\?text=([^#\s]+)$/);
    if (!m) { malos.push(e); continue; }
    if (m[1] !== neg.whatsapp) otrosNumeros.add(m[1]);
    try { mensajes.push(decodeURIComponent(m[2])); } catch { malos.push(e); }
  }
  const sinBoton = neg.productos.filter((p) => !mensajes.some((t) => t.includes(p.nombre))).map((p) => p.nombre);
  const ok = enlaces.length > 0 && !malos.length && !otrosNumeros.size && !sinBoton.length;
  const w = palabras(neg);
  let evidencia = `Encontré ${enlaces.length} botones de WhatsApp`;
  if (ok) evidencia += `, todos con el formato https://wa.me/<número>?text=<${w.mensaje}> y al número ${neg.whatsapp}; cada uno de los ${neg.productos.length} ${w.cosas} tiene su botón con su nombre en el mensaje.`;
  else {
    const partes = [];
    if (!enlaces.length) partes.push('ninguno en la página');
    if (malos.length) partes.push(`${malos.length} con formato equivocado (por ejemplo ${malos[0].slice(0, 80)})`);
    if (otrosNumeros.size) partes.push(`van a otro número (${[...otrosNumeros].join(', ')}) en vez de ${neg.whatsapp}`);
    if (sinBoton.length) partes.push(`sin botón propio: ${sinBoton.join(', ')}`);
    evidencia += ': ' + partes.join('; ') + '.';
  }
  c.push({ prueba: 'Botones de WhatsApp', resultado: ok ? 'ok' : 'fallo', evidencia });
  const formularios = (html.match(/<form\b/gi) || []).length;
  c.push({ prueba: 'Sin formularios', resultado: formularios ? 'fallo' : 'ok', evidencia: formularios ? `La página tiene ${formularios} <form>; ${w.pedidos} deben ir en enlaces <a>.` : `La página no tiene ningún <form>: ${w.pedidos} salen de enlaces normales.` });
}

// Todo lo que el HTML pide cargar: atributos de etiquetas, cada candidato de srcset, url() e @import del CSS
// (en <style> y en style="") y la dirección de un meta refresh. Los enlaces <a> no cuentan: no se cargan solos.
function recursosDelHtml(html) {
  const urls = [];
  for (const m of html.matchAll(/<(script|img|link|iframe|frame|source|video|audio|embed|object|track|input)\b([^>]*)>/gi)) {
    for (const a of m[2].matchAll(/\b(src|href|data|poster)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) urls.push(a[2] ?? a[3]);
    for (const a of m[2].matchAll(/\b(srcset|imagesrcset)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) urls.push(...(a[2] ?? a[3]).split(',').map((s) => s.trim().split(/\s+/)[0]));
  }
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1])
    .concat([...html.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => desescapar(m[1] ?? m[2])));
  for (const bloque of css) {
    for (const m of bloque.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) urls.push(m[2]);
    for (const m of bloque.matchAll(/@import\s+(['"])([^'"]+)\1/gi)) urls.push(m[2]);
  }
  for (const m of html.matchAll(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi)) {
    const destino = m[0].match(/url\s*=\s*['"]?([^"'>\s;]+)/i);
    if (destino) urls.push(destino[1]);
  }
  return urls.map((u) => desescapar(u.trim()));
}

function pruebaTerceros(html, base, externosVistos, c) {
  const host = new URL(base).host;
  const delHtml = recursosDelHtml(html).filter((u) => /^(https?:)?\/\//i.test(u))
    .filter((u) => { try { return new URL(u, base).host !== host; } catch { return true; } });
  const recursos = [...new Set([...delHtml, ...externosVistos])];
  c.push({
    prueba: 'Sin recursos de terceros',
    resultado: recursos.length ? 'fallo' : 'ok',
    evidencia: recursos.length ? `La página carga ${recursos.length} archivo${recursos.length === 1 ? '' : 's'} de otros sitios, por ejemplo ${recursos[0].slice(0, 120)}.` : 'Todo lo que carga la página (estilos, imágenes, íconos, también lo que pide el CSS) viene del mismo sitio.',
  });
}

async function pruebaOg(html, base, c) {
  const m = html.match(/<meta\b[^>]*property="og:image"[^>]*content="([^"]+)"/i);
  if (!m) { c.push({ prueba: 'Vista previa al compartir', resultado: 'fallo', evidencia: 'La página no declara og:image.' }); return; }
  const img = new URL(desescapar(m[1]), base).href;
  try {
    const { respuesta: r } = await traerPublica(img, { signal: AbortSignal.timeout(20000) }, 'La imagen para compartir');
    const tipo = r.headers.get('content-type') || '';
    const ok = r.status === 200 && tipo.startsWith('image/');
    c.push({ prueba: 'Vista previa al compartir', resultado: ok ? 'ok' : 'fallo', evidencia: `La imagen para compartir ${img} respondió ${r.status} (${tipo || 'sin tipo'}).` });
  } catch (e) {
    c.push({ prueba: 'Vista previa al compartir', resultado: 'fallo', evidencia: `No pude abrir la imagen para compartir ${img}: ${e.cause?.code || e.message}.` });
  }
}

function pruebaPdf(pdf, url, c) {
  if (!pdf || !existsSync(pdf)) {
    c.push({ prueba: 'Cartel en PDF', resultado: 'fallo', evidencia: `No encuentro el PDF ${pdf || '(sin ruta)'}.` });
    c.push({ prueba: 'QR del cartel', resultado: 'fallo', evidencia: 'Sin PDF no hay QR que leer.' });
    return;
  }
  const b = readFileSync(pdf);
  const latin = b.toString('latin1');
  const paginas = (latin.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
  const carta = /\/MediaBox\s*\[\s*0\s+0\s+612(\.0+)?\s+792(\.0+)?\s*\]/.test(latin);
  const esPdf = latin.startsWith('%PDF-') && paginas >= 1;
  c.push({
    prueba: 'Cartel en PDF',
    resultado: esPdf && carta ? 'ok' : 'fallo',
    evidencia: !esPdf ? 'El archivo no es un PDF con páginas.'
      : `El PDF pesa ${Math.round(b.length / 1024)} KB y tiene ${paginas} página${paginas === 1 ? '' : 's'}${carta ? ' tamaño carta' : ', pero no es tamaño carta (8.5 x 11 pulgadas), que es el que se imprime aquí'}.`,
  });

  const tmp = mkdtempSync(join(tmpdir(), 'cuadrilla-qr-'));
  try {
    // Primero el PDF mismo. Si no se puede, la vista PNG, y la evidencia lo dice: nunca afirma que leyó el PDF sin hacerlo.
    let leido = null;
    let fuente = '';
    let notaPdf = '';
    const desdePdf = pdfAPng(pdf, tmp);
    if (desdePdf) {
      leido = leerQr(desdePdf);
      if (leido) fuente = 'el PDF mismo';
      else notaPdf = 'en el PDF no encontré el QR';
    } else {
      notaPdf = 'el PDF no se pudo leer';
    }
    const vista = pdf.replace(/\.pdf$/i, '.png');
    if (!leido && existsSync(vista)) {
      leido = leerQr(vista);
      fuente = `la vista PNG del cartel (${notaPdf})`;
    }
    let evidencia;
    if (leido === null) evidencia = `No pude leer ningún QR en el cartel: ${notaPdf}${existsSync(vista) ? ' y tampoco en la vista PNG' : ' y no hay vista PNG'}.`;
    else if (fuente === 'el PDF mismo') evidencia = leido === url ? `Leí el QR en el PDF mismo y lleva a ${leido}, la misma dirección de la página.` : `El QR del PDF lleva a ${leido}, no a ${url}.`;
    else evidencia = leido === url ? `QR leído de la vista PNG del cartel, no del PDF: ${notaPdf}. Lleva a ${leido}, la misma dirección de la página.` : `El QR de ${fuente} lleva a ${leido}, no a ${url}.`;
    c.push({ prueba: 'QR del cartel', resultado: leido === url ? 'ok' : 'fallo', evidencia });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Qué parte de la imagen no es el color de fondo (el más común) y cuántos colores tiene, mirando 1 de cada 3 px.
function contenidoVisual(ruta) {
  const png = PNG.sync.read(readFileSync(ruta));
  const cuenta = new Map();
  let total = 0;
  for (let y = 0; y < png.height; y += 3) {
    for (let x = 0; x < png.width; x += 3) {
      const i = (y * png.width + x) * 4;
      const k = ((png.data[i] >> 4) << 8) | ((png.data[i + 1] >> 4) << 4) | (png.data[i + 2] >> 4);
      cuenta.set(k, (cuenta.get(k) || 0) + 1);
      total++;
    }
  }
  return { parte: 1 - Math.max(...cuenta.values()) / total, colores: cuenta.size };
}

function pruebaPosts(posts, url, c) {
  const lista = (Array.isArray(posts) ? posts : []).map((p) => (typeof p === 'string' ? { png: p, texto: '' } : p || {}));
  if (!lista.length) { c.push({ prueba: 'Posts para redes', resultado: 'fallo', evidencia: 'No llegó ningún post.' }); return; }
  const problemas = [];
  if (lista.length < POSTS_MINIMOS) problemas.push(`llegaron ${lista.length} y se entregan al menos ${POSTS_MINIMOS}`);
  lista.forEach((p, i) => {
    const png = texto(p.png) ? rutaLocal(texto(p.png), `La imagen del post ${i + 1}`) : '';
    if (!png || !existsSync(png)) { problemas.push(`el post ${i + 1} no tiene imagen`); return; }
    try {
      const { ancho, alto } = tamanoPng(png);
      if (ancho !== 1080 || alto !== 1080) problemas.push(`el post ${i + 1} mide ${ancho}x${alto}`);
      const { parte, colores } = contenidoVisual(png);
      if (parte < CONTENIDO_MINIMO || colores < COLORES_MINIMOS) problemas.push(`el post ${i + 1} está casi en blanco (${(parte * 100).toFixed(1)} % de contenido, ${colores} colores)`);
    } catch { problemas.push(`el post ${i + 1} no es un PNG`); }
    if (typeof p.texto === 'string' && p.texto && !p.texto.includes(url)) problemas.push(`el texto del post ${i + 1} no trae la dirección de la página`);
    if (typeof p.texto === 'string' && !p.texto.trim()) problemas.push(`el post ${i + 1} no trae texto`);
  });
  c.push({
    prueba: 'Posts para redes',
    resultado: problemas.length ? 'fallo' : 'ok',
    evidencia: problemas.length ? `De ${lista.length} posts: ${problemas.join('; ')}.` : `Los ${lista.length} posts son PNG de 1080x1080 con diseño (no en blanco) y cada texto trae la dirección de la página.`,
  });
}

correr(async (entrada) => {
  const negocio = validarNegocio(entrada.negocio);
  const url = texto(entrada.url);
  exigir(url, 'Falta "url".');
  exigirUrl(url, 'La dirección de la página');
  const piezas = entrada.piezas === undefined ? PIEZAS : entrada.piezas;
  exigir(Array.isArray(piezas) && piezas.length && piezas.every((p) => PIEZAS.includes(texto(p).toLowerCase())),
    '"piezas" debe ser una lista con algunas de: pagina, cartel, posts (o no venir, y entonces son las tres).');
  const pide = new Set(piezas.map((p) => texto(p).toLowerCase()));

  const comprobante = [];
  if (pide.has('pagina')) {
    const pagina = await traerPagina(url);
    const dom = pagina.estado === 200 ? await leerDom(pagina.html, pagina.base) : null;
    pruebaAbre(negocio, url, pagina, dom, comprobante);
    if (dom) {
      pruebaProductos(negocio, dom, comprobante);
      pruebaWhatsapp(negocio, pagina.html, comprobante);
      pruebaTerceros(pagina.html, pagina.base, dom.externos, comprobante);
      await pruebaOg(pagina.html, pagina.base, comprobante);
    } else {
      const porque = 'No lo revisé porque la página no abrió.';
      comprobante.push({ prueba: negocio.tipo === 'servicio' ? 'Servicios y precios' : 'Productos y precios', resultado: 'fallo', evidencia: porque });
      comprobante.push({ prueba: 'Botones de WhatsApp', resultado: 'fallo', evidencia: porque });
    }
  }
  if (pide.has('cartel')) pruebaPdf(texto(entrada.pdf) ? rutaLocal(texto(entrada.pdf), 'El PDF') : '', url, comprobante);
  if (pide.has('posts')) pruebaPosts(entrada.posts, url, comprobante);
  return { comprobante, todo_ok: comprobante.every((p) => p.resultado === 'ok') };
});
