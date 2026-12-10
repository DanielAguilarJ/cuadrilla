// comprobar: el revisor. Corre cada prueba sobre lo entregado y deja su evidencia en una frase simple.
// Entrada: {"negocio", "url", "pdf", "posts"}  Salida: {"comprobante": [{"prueba", "resultado", "evidencia"}], "todo_ok"}
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { correr, exigir, texto, validarNegocio, tamanoPng, palabras } from '../lib/comun.mjs';

function desescapar(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function textoVisible(html) {
  return desescapar(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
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

async function pruebaPagina(neg, url, c) {
  let r;
  try {
    r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Cuadrilla-revisor/1.0' } });
  } catch (e) {
    c.push({ prueba: 'La página abre', resultado: 'fallo', evidencia: `No pude abrir ${url}: ${e.cause?.code || e.message}.` });
    return null;
  }
  const html = await r.text();
  const tieneNombre = textoVisible(html).includes(neg.nombre);
  c.push({
    prueba: 'La página abre',
    resultado: r.status === 200 && tieneNombre ? 'ok' : 'fallo',
    evidencia: `Abrí ${url} y respondió ${r.status}${tieneNombre ? ` con el nombre «${neg.nombre}» a la vista` : `, pero no encontré el nombre «${neg.nombre}» en el texto`}.`,
  });
  return r.status === 200 ? { html, base: r.url || url } : null;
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
  c.push({ prueba: 'Sin formularios', resultado: formularios ? 'fallo' : 'ok', evidencia: formularios ? `La página tiene ${formularios} <form>; los pedidos deben ir en enlaces <a>.` : 'La página no tiene ningún <form>: los pedidos salen de enlaces normales.' });
}

function pruebaTerceros(html, base, c) {
  const host = new URL(base).host;
  const recursos = [...html.matchAll(/<(script|img|link|iframe|source|video|audio|embed)\b[^>]*\b(src|href|srcset)="([^"]+)"/gi)]
    .map((m) => desescapar(m[3])).filter((u) => /^(https?:)?\/\//i.test(u))
    .filter((u) => { try { return new URL(u, base).host !== host; } catch { return true; } });
  c.push({
    prueba: 'Sin recursos de terceros',
    resultado: recursos.length ? 'fallo' : 'ok',
    evidencia: recursos.length ? `La página carga ${recursos.length} archivos de otros sitios, por ejemplo ${recursos[0]}.` : 'Todo lo que carga la página (estilos, imágenes, íconos) viene del mismo sitio.',
  });
}

async function pruebaOg(html, base, c) {
  const m = html.match(/<meta\b[^>]*property="og:image"[^>]*content="([^"]+)"/i);
  if (!m) { c.push({ prueba: 'Vista previa al compartir', resultado: 'fallo', evidencia: 'La página no declara og:image.' }); return; }
  const img = new URL(desescapar(m[1]), base).href;
  try {
    const r = await fetch(img, { signal: AbortSignal.timeout(20000) });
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
  const ok = latin.startsWith('%PDF-') && paginas >= 1;
  c.push({
    prueba: 'Cartel en PDF',
    resultado: ok ? 'ok' : 'fallo',
    evidencia: ok ? `El PDF pesa ${Math.round(b.length / 1024)} KB y tiene ${paginas} página${paginas === 1 ? '' : 's'}${carta ? ' tamaño carta' : ''}.` : 'El archivo no es un PDF con páginas.',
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

function pruebaPosts(posts, url, c) {
  const lista = (Array.isArray(posts) ? posts : []).map((p) => (typeof p === 'string' ? { png: p, texto: '' } : p || {}));
  if (!lista.length) { c.push({ prueba: 'Posts para redes', resultado: 'fallo', evidencia: 'No llegó ningún post.' }); return; }
  const problemas = [];
  lista.forEach((p, i) => {
    const png = texto(p.png);
    if (!png || !existsSync(png)) { problemas.push(`el post ${i + 1} no tiene imagen`); return; }
    try {
      const { ancho, alto } = tamanoPng(png);
      if (ancho !== 1080 || alto !== 1080) problemas.push(`el post ${i + 1} mide ${ancho}x${alto}`);
    } catch { problemas.push(`el post ${i + 1} no es un PNG`); }
    if (typeof p.texto === 'string' && p.texto && !p.texto.includes(url)) problemas.push(`el texto del post ${i + 1} no trae la dirección de la página`);
    if (typeof p.texto === 'string' && !p.texto.trim()) problemas.push(`el post ${i + 1} no trae texto`);
  });
  c.push({
    prueba: 'Posts para redes',
    resultado: problemas.length ? 'fallo' : 'ok',
    evidencia: problemas.length ? `De ${lista.length} posts: ${problemas.join('; ')}.` : `Los ${lista.length} posts son PNG de 1080x1080 y cada texto trae la dirección de la página.`,
  });
}

correr(async (entrada) => {
  const negocio = validarNegocio(entrada.negocio);
  const url = texto(entrada.url);
  exigir(/^https?:\/\/\S+$/.test(url), 'Falta "url" o no empieza con http(s)://.');
  const comprobante = [];
  const pagina = await pruebaPagina(negocio, url, comprobante);
  if (pagina) {
    pruebaWhatsapp(negocio, pagina.html, comprobante);
    pruebaTerceros(pagina.html, pagina.base, comprobante);
    await pruebaOg(pagina.html, pagina.base, comprobante);
  } else {
    comprobante.push({ prueba: 'Botones de WhatsApp', resultado: 'fallo', evidencia: 'No revisé los botones porque la página no abrió.' });
  }
  pruebaPdf(texto(entrada.pdf) ? resolve(texto(entrada.pdf)) : '', url, comprobante);
  pruebaPosts(entrada.posts, url, comprobante);
  return { comprobante, todo_ok: comprobante.every((p) => p.resultado === 'ok') };
});
