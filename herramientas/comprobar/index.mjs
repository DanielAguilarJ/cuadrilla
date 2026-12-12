// comprobar: el revisor. Corre cada prueba sobre lo entregado y deja su evidencia en una frase simple.
// Entrada: {"negocio", "url", "pdf", "posts", "piezas"?}  Salida: {"comprobante": [{"prueba", "resultado", "evidencia"}], "todo_ok"}
// "piezas" (opcional) es la lista del plan: pagina, cartel, posts. Si no viene, se revisan las tres.
// Lo que lee de la página está en herramientas/README.md, «Lo que lee el revisor»: .producto h3, .precio,
// .duracion y a.boton-wa[data-producto]. Quien cambie esas clases cambia esta prueba en el mismo commit.
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import {
  correr, exigir, texto, validarNegocio, palabras, precioTexto, precioDe, abrirChrome, exigirUrl, traerPublica, rutaLocal,
  leerArchivo, leerPrecio, mensajePedido, productosDelPost, numeroLegible,
} from '../lib/comun.mjs';

const PIEZAS = ['pagina', 'cartel', 'posts'];
const POSTS_MINIMOS = 3;
// Un post de verdad tiene al menos 2 % de puntos que no son el color de fondo y 16 colores. Medido el 11-dic (Páginas
// r5) en los posts que arman las herramientas, de comida y de servicio, en claro y en oscuro: van de 2,8 % (el post 3
// oscuro de un servicio con solo «Col. Roma») a 37 %; con 4 % se rechazaba el post 3 de la estética, que se lee
// completo (r6-trampas, falla 1). Una imagen en blanco da 0 % y 1 color; una barra sola, de 1,4 % a 5,6 % según su
// alto, pero con 2 colores, así que la frena el mínimo de colores (las letras de verdad dan de 24 a 78).
const CONTENIDO_MINIMO = 0.02;
const COLORES_MINIMOS = 16;
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function desescapar(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function leerQr(png) {
  if (!png) return null;
  const r = jsQR(new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), png.width, png.height);
  return r ? r.data : null;
}

// Qué tipo de imagen es, por sus primeros bytes (no por el nombre ni por lo que diga el servidor).
function tipoImagen(b) {
  if (b.length >= 8 && b.subarray(0, 8).equals(FIRMA_PNG)) return 'PNG';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'JPG';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'WebP';
  return '';
}

// Dibuja la primera página del PDF con sips (viene con macOS). Es el lector real: si sips no lo puede abrir, el PDF
// no sirve para imprimir. Lo dibuja a 2200 px de alto (unos 200 ppp, como sale impreso): a los 72 ppp que usa sips
// por omisión, jsQR no leyó el QR del cartel de Tamales que un celular sí lee en papel. Devuelve el PNG leído o null.
// jsQR también falla con algunos tamaños de módulo (el QR de 3.8 in con una dirección de 29 letras, a 2200 px), así
// que el QR se busca después en el mismo PDF dibujado a 1800 px (r6-paginas 6). Los dos dibujos son del PDF.
function pdfAPng(pdf, carpeta, alto = 2200) {
  const salida = join(carpeta, `pagina-1-${alto}.png`);
  try {
    execFileSync('sips', ['-s', 'format', 'png', '-Z', String(alto), pdf, '--out', salida], { stdio: 'ignore', timeout: 30000 });
    return existsSync(salida) ? PNG.sync.read(readFileSync(salida)) : null; // carpeta temporal propia (mkdtemp)
  } catch {
    return null;
  }
}

function normalizar(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

// Pide la página revisando cada redirección (solo https y fuera de la red local, ver traerPublica).
async function traerPagina(url) {
  try {
    const { respuesta, url: final } = await traerPublica(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Cuadrilla-revisor/1.0' } }, 'La página');
    return { estado: respuesta.status, tipo: respuesta.headers.get('content-type') || '', html: await respuesta.text(), base: final };
  } catch (e) {
    return { error: e.cause?.code || e.message, codigo: e.cause?.code || (e.name === 'TimeoutError' ? 'TIMEOUT' : '') };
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
    const dom = await pagina.evaluate(() => {
      const visible = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      return {
        texto: document.body ? document.body.innerText : '',
        tarjetas: [...document.querySelectorAll('.producto')].map((el) => ({
          visible: visible(el),
          nombre: el.querySelector('h3')?.innerText ?? '',
          precio: el.querySelector('.precio')?.innerText ?? '',
          duracion: el.querySelector('.duracion')?.innerText ?? '',
        })),
        // Todos los enlaces a WhatsApp, y de cada uno si es el botón de un producto (a.boton-wa[data-producto]).
        enlaces: [...document.querySelectorAll('a[href]')].filter((a) => /wa\.me/i.test(a.getAttribute('href')))
          .map((a) => ({ href: a.getAttribute('href'), producto: a.matches('.boton-wa[data-producto]') ? a.dataset.producto : null, visible: visible(a) })),
      };
    });
    return { ...dom, externos: [...externos] };
  } finally {
    await navegador.close();
  }
}

// Los textos de cada evidencia son los de entregas/ui-r1-textos.md (R1 a R10), en palabras de la persona. Los nombres
// de «prueba» no cambian: la pantalla de la App los usa como clave para traducirlos y plegar las técnicas.
const sinHttps = (u) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');

function pruebaAbre(neg, url, pagina, dom, c) {
  if (pagina.error) {
    // Un código de red (ENOTFOUND, ECONNREFUSED…) es «internet todavía no la conoce»; un motivo nuestro va dicho tal cual.
    const evidencia = pagina.codigo || /^[A-Z0-9_]+$/.test(pagina.error)
      ? `No pudimos abrir tu página (${sinHttps(url)}). Puede que internet todavía no la conozca.`
      : `No pudimos abrir tu página: ${String(pagina.error).replace(/\.$/, '')}.`;
    c.push({ prueba: 'La página abre', resultado: 'fallo', evidencia });
    return;
  }
  const tieneNombre = !!dom && normalizar(dom.texto).includes(neg.nombre);
  const esHtml = /^text\/html\b/i.test(pagina.tipo);
  let evidencia;
  if (pagina.estado !== 200) evidencia = 'Intentamos abrir tu página y no abrió.';
  else if (!esHtml) evidencia = 'La dirección abre, pero no muestra una página.';
  else if (!tieneNombre) evidencia = `Tu página abre, pero no muestra el nombre «${neg.nombre}».`;
  else evidencia = `Abrimos tu página desde internet (${sinHttps(url)}) y se ve el nombre «${neg.nombre}».`;
  c.push({ prueba: 'La página abre', resultado: pagina.estado === 200 && esHtml && tieneNombre ? 'ok' : 'fallo', evidencia });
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
    if (i < 0) { problemas.push(`no encontramos «${p.nombre}» en tu página`); continue; }
    usadas.add(i);
    const t = visibles[i];
    const visto = leerPrecio(t.precio); // M-2: las mismas reglas que el motor; «$1,250» es 1250
    if (visto.resultado === 'ambiguo') problemas.push(`«${p.nombre}» dice ${t.precio}, que no es un solo precio claro`);
    else if (visto.precio === null || Math.abs(visto.precio - p.precio) > 0.005) problemas.push(`«${p.nombre}» dice ${t.precio || 'sin precio'} en tu página y debe decir ${precioTexto(p.precio)}`);
    if (neg.tipo === 'servicio' && p.duracion && t.duracion !== p.duracion) problemas.push(`«${p.nombre}» no dice cuánto dura (${p.duracion})`);
  }
  const sobran = visibles.filter((_, j) => !usadas.has(j)).map((t) => t.nombre || '(sin nombre)');
  if (sobran.length) problemas.push(`tu página muestra ${sobran.length} que no ${sobran.length === 1 ? 'es tuyo' : 'son tuyos'}: ${sobran.slice(0, 3).join(', ')}`);
  const ej = neg.productos[0];
  const n = neg.productos.length;
  const tus = n === 1 ? `está tu ${w.cosa}` : `están tus ${n} ${w.cosas}`;
  c.push({
    prueba,
    resultado: problemas.length ? 'fallo' : 'ok',
    evidencia: problemas.length
      ? `De tus ${n} ${w.cosas}: ${problemas.slice(0, 4).join('; ')}${problemas.length > 4 ? ` y ${problemas.length - 4} más` : ''}.`
      // r6-trampas, falla 5: «y cuánto dura» solo si cada servicio trae su duración, que es cuando la página la muestra.
      : `En tu página ${tus} con su nombre y su precio${neg.tipo === 'servicio' && neg.productos.every((x) => x.duracion) ? ' y cuánto dura' : ''} (por ejemplo ${ej.nombre} a ${precioTexto(ej.precio)}${neg.tipo === 'servicio' && ej.duracion ? `, ${ej.duracion}` : ''}).`,
  });
}

function corto(s, n = 110) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// M-3: cada enlace wa.me debe llevar, letra por letra, uno de los mensajes que arma la página (el general o el de
// un producto, con su nombre, su precio y las palabras de su tipo de negocio). Solo se tolera la codificación.
// Y cada producto debe tener su botón visible (a.boton-wa[data-producto]) con su mensaje.
function pruebaWhatsapp(neg, html, enlaces, c) {
  const esperados = new Map([[mensajePedido(neg), null], ...neg.productos.map((p) => [mensajePedido(neg, p), p])]);
  const malos = [];
  const otrosNumeros = new Set();
  const ajenos = [];
  const delProducto = new Map(); // nombre -> mensajes de sus botones visibles
  const nombres = new Set(neg.productos.map((p) => p.nombre));
  for (const e of enlaces) {
    const m = e.href.match(/^https:\/\/wa\.me\/(\d{11,15})\?text=([^#\s]+)$/);
    if (!m) { malos.push(e.href); continue; }
    if (m[1] !== neg.whatsapp) otrosNumeros.add(m[1]);
    let mensaje;
    try { mensaje = decodeURIComponent(m[2].replace(/\+/g, '%20')).normalize('NFC'); } catch { malos.push(e.href); continue; }
    if (e.producto != null && e.visible && nombres.has(e.producto)) delProducto.set(e.producto, [...(delProducto.get(e.producto) || []), mensaje]);
    else if (!esperados.has(mensaje)) ajenos.push(mensaje);
  }
  const sinBoton = [];
  const malMensaje = [];
  for (const p of neg.productos) {
    const propios = delProducto.get(p.nombre) || [];
    const esperado = mensajePedido(neg, p);
    if (!propios.length) sinBoton.push(p.nombre);
    else if (!propios.every((t) => t === esperado)) malMensaje.push(`el botón de «${p.nombre}» manda «${corto(propios.find((t) => t !== esperado))}» y debía mandar «${corto(esperado)}»`);
  }
  const ok = enlaces.length > 0 && !malos.length && !otrosNumeros.size && !sinBoton.length && !malMensaje.length && !ajenos.length;
  const w = palabras(neg);
  let evidencia;
  // R4: los botones de cada producto dicen «Pedir» (o «Agendar») y el general «Pedir por WhatsApp», así que la frase
  // habla de «los botones de WhatsApp» y no repite una etiqueta que no todos llevan.
  if (ok) evidencia = `Los ${enlaces.length} botones de WhatsApp de tu página llevan a tu número (${numeroLegible(neg.whatsapp)}) y el de cada ${w.cosa} manda su nombre y su precio (por ejemplo «${corto(mensajePedido(neg, neg.productos[0]).trim(), 140)}»).`;
  else {
    const partes = [];
    if (!enlaces.length) partes.push('tu página no tiene ningún botón de WhatsApp');
    if (malos.length) partes.push(`${malos.length === 1 ? 'un botón no abre' : `${malos.length} botones no abren`} WhatsApp bien (por ejemplo ${malos[0].slice(0, 80)})`);
    if (otrosNumeros.size) partes.push(`hay botones que llevan a otro número (${[...otrosNumeros].map(numeroLegible).join(', ')}) y no al tuyo (${numeroLegible(neg.whatsapp)})`);
    if (sinBoton.length) partes.push(`${sinBoton.join(', ')} no ${sinBoton.length === 1 ? 'tiene' : 'tienen'} su botón`);
    partes.push(...malMensaje.slice(0, 2));
    if (malMensaje.length > 2) partes.push(`y ${malMensaje.length - 2} botones más con el mensaje equivocado`);
    if (ajenos.length) partes.push(`${ajenos.length === 1 ? 'un botón manda' : `${ajenos.length} botones mandan`} un mensaje que no es el de tu página ni el de ningún ${w.cosa} (por ejemplo «${corto(ajenos[0])}»)`);
    evidencia = `Revisamos ${enlaces.length === 1 ? 'el botón' : `los ${enlaces.length} botones`} de WhatsApp de tu página: ${partes.join('; ')}.`;
  }
  c.push({ prueba: 'Botones de WhatsApp', resultado: ok ? 'ok' : 'fallo', evidencia });
  const formularios = (html.match(/<form\b/gi) || []).length;
  c.push({ prueba: 'Sin formularios', resultado: formularios ? 'fallo' : 'ok', evidencia: formularios ? `Tu página tiene un formulario; ${w.pedidos} deben ir solo por WhatsApp.` : `Tu página no pide datos: ${w.pedidos} se mandan por WhatsApp.` });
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
    evidencia: recursos.length ? `Tu página carga ${recursos.length === 1 ? '1 cosa' : `${recursos.length} cosas`} de otros sitios, por ejemplo ${recursos[0].slice(0, 120)}.` : 'Todo lo que se ve en tu página sale de tu propia página, sin depender de otros sitios.',
  });
}

// La imagen para compartir debe ser una imagen de verdad: Pages responde 200 con la portada (HTML) a cualquier ruta
// que no existe, así que no basta el 200 (r5-plan-ux, punto 18). Se revisan el tipo y los primeros bytes.
async function pruebaOg(html, base, c) {
  const m = html.match(/<meta\b[^>]*property="og:image"[^>]*content="([^"]+)"/i);
  const sinImagen = (porque) => c.push({ prueba: 'Vista previa al compartir', resultado: 'fallo', evidencia: `Al compartir tu enlace no se vería ninguna imagen: ${porque}.` });
  if (!m) { sinImagen('tu página no dice cuál es'); return; }
  const img = new URL(desescapar(m[1]), base).href;
  try {
    const { respuesta: r } = await traerPublica(img, { signal: AbortSignal.timeout(20000) }, 'La imagen para compartir');
    const tipo = r.headers.get('content-type') || '';
    const clase = r.status === 200 ? tipoImagen(Buffer.from(await r.arrayBuffer())) : '';
    if (r.status !== 200) sinImagen(`la imagen (${sinHttps(img)}) no abre`);
    else if (!tipo.startsWith('image/') || !clase) sinImagen(`lo que llega en ${sinHttps(img)} no es una imagen`);
    else c.push({ prueba: 'Vista previa al compartir', resultado: 'ok', evidencia: 'Al compartir tu enlace en WhatsApp o Facebook se ve la imagen de tu negocio.' });
  } catch (e) {
    sinImagen(`no pudimos abrir la imagen (${e.cause?.code || e.message})`);
  }
}

// A-1 (revision/r5-codigo.md): lo que se imprime es el PDF, así que el cartel solo se aprueba si el PDF se puede
// abrir con un lector real y su QR se lee en el PDF mismo. La vista PNG de al lado no se mira: no aprueba nada.
function pruebaPdf(pdf, url, c) {
  if (!pdf || !existsSync(pdf)) {
    c.push({ prueba: 'Cartel en PDF', resultado: 'fallo', evidencia: 'No encontramos el PDF de tu cartel.' });
    c.push({ prueba: 'QR del cartel', resultado: 'fallo', evidencia: 'Sin el PDF del cartel no hay código QR que leer.' });
    return;
  }
  const b = leerArchivo(pdf, 'El PDF');
  const latin = b.toString('latin1');
  const paginas = (latin.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
  const carta = /\/MediaBox\s*\[\s*0\s+0\s+612(\.0+)?\s+792(\.0+)?\s*\]/.test(latin);
  const esPdf = latin.startsWith('%PDF-') && paginas >= 1;
  const corta = sinHttps(url);

  const tmp = mkdtempSync(join(tmpdir(), 'cuadrilla-qr-'));
  try {
    // sips dibuja una copia de los mismos bytes que se revisaron arriba, no la ruta, que podría cambiar mientras tanto.
    const copia = join(tmp, 'cartel.pdf');
    writeFileSync(copia, b);
    const dibujo = esPdf ? pdfAPng(copia, tmp) : null;
    let evidencia;
    if (!esPdf) evidencia = 'El archivo de tu cartel no es un PDF.';
    else if (!dibujo) evidencia = 'El archivo de tu cartel dice ser un PDF, pero no se pudo abrir para imprimirlo.';
    else if (!carta) evidencia = 'Tu cartel no es tamaño carta (8.5 x 11 pulgadas), que es el papel que se usa aquí.';
    else if (paginas !== 1) evidencia = `Tu cartel tiene ${paginas} hojas y debe ser de 1.`;
    else evidencia = 'Tu cartel es un PDF de 1 hoja tamaño carta y se abre bien para imprimirlo.';
    c.push({ prueba: 'Cartel en PDF', resultado: esPdf && carta && dibujo && paginas === 1 ? 'ok' : 'fallo', evidencia });

    // sips lo abrió (o no) con el lector real; el QR se lee en ese dibujo del PDF, nunca en la imagen de muestra.
    const leido = dibujo ? (leerQr(dibujo) ?? leerQr(pdfAPng(copia, tmp, 1800))) : null;
    let qr;
    if (!dibujo) qr = 'No pudimos leer el código QR porque el PDF de tu cartel no se pudo abrir. La imagen de muestra no cuenta: lo que se imprime es el PDF.';
    else if (leido === null) qr = 'Abrimos el PDF de tu cartel y no encontramos un código QR que se pueda leer.';
    else qr = leido === url ? `Leímos el código QR del cartel y lleva a tu página (${corta}).` : `El código QR del cartel lleva a ${sinHttps(leido) === corta ? leido : sinHttps(leido)}, no a tu página (${corta}).`;
    c.push({ prueba: 'QR del cartel', resultado: leido === url ? 'ok' : 'fallo', evidencia: qr });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Qué parte de la imagen no es el color de fondo (el más común) y cuántos colores tiene, mirando 1 de cada 3 px.
function contenidoVisual(png) {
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

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PRECIO_EN_TEXTO = /\$\s?\d[\d.,]*\d|\$\s?\d/g;

// M-3: el texto del post debe nombrar cada producto que le toca (productosDelPost) con SU precio, y no traer
// ningún otro precio. El eslogan y la descripción son de la persona y no cuentan como precios.
function revisarTextoPost(neg, t, lleva, i) {
  const problemas = [];
  for (const p of lleva) {
    // r11 t5 falla 3: un precio «desde» se escribe «Tinte: desde $450», como lo arma posts (precioDe).
    const linea = new RegExp(`(?:^|[\\n•] ?)${escRe(p.nombre)}(?: \\([^)\\n]*\\))?(?::| a) ${escRe(precioDe(p, false))}(?![\\d]|[.,]\\d)`);
    if (linea.test(t)) continue;
    const dice = t.match(new RegExp(`${escRe(p.nombre)}[^\\n$]*(\\$\\s?[\\d.,]*\\d)`));
    problemas.push(dice ? `el texto de la publicación ${i + 1} dice «${p.nombre}» a ${dice[1]} y debe decir ${precioDe(p, false)}` : `el texto de la publicación ${i + 1} no trae «${p.nombre}» con su precio (${precioDe(p, false)})`);
  }
  let sinDatos = t;
  // La descripción de un producto también es de la persona: la de un «desde» repite su precio («Desde $450, …»).
  for (const propio of [neg.eslogan, neg.descripcion, ...lleva.map((p) => p.descripcion)]) if (propio) sinDatos = sinDatos.split(propio).join('');
  const precios = (sinDatos.match(PRECIO_EN_TEXTO) || []).length;
  if (!problemas.length && precios > lleva.length) problemas.push(`el texto de la publicación ${i + 1} trae ${precios - lleva.length} precio${precios - lleva.length === 1 ? '' : 's'} que no ${precios - lleva.length === 1 ? 'es' : 'son'} de tu ${palabras(neg).cosas === 'servicios' ? 'lista' : 'menú'}`);
  return problemas;
}

function pruebaPosts(neg, posts, url, c) {
  const lista = (Array.isArray(posts) ? posts : []).map((p) => (typeof p === 'string' ? { png: p, texto: '' } : p || {}));
  if (!lista.length) { c.push({ prueba: 'Posts para redes', resultado: 'fallo', evidencia: 'No llegó ninguna publicación.' }); return; }
  const problemas = [];
  if (lista.length < POSTS_MINIMOS) problemas.push(`llegaron ${lista.length} y se entregan al menos ${POSTS_MINIMOS}`);
  lista.forEach((p, i) => {
    const ruta = texto(p.png);
    if (!ruta || !existsSync(rutaLocal(ruta, `La imagen del post ${i + 1}`))) { problemas.push(`la publicación ${i + 1} no tiene imagen`); return; }
    const b = leerArchivo(ruta, `La imagen del post ${i + 1}`);
    if (tipoImagen(b) !== 'PNG') problemas.push(`la imagen de la publicación ${i + 1} no es PNG${tipoImagen(b) ? ` (es ${tipoImagen(b)})` : ''}`);
    else {
      try {
        const png = PNG.sync.read(b);
        if (png.width !== 1080 || png.height !== 1080) problemas.push(`la imagen de la publicación ${i + 1} mide ${png.width}x${png.height} y debe medir 1080x1080`);
        const { parte, colores } = contenidoVisual(png);
        if (parte < CONTENIDO_MINIMO || colores < COLORES_MINIMOS) problemas.push(`la publicación ${i + 1} está casi en blanco (${(parte * 100).toFixed(1)} % de contenido, ${colores} colores)`);
      } catch { problemas.push(`la imagen de la publicación ${i + 1} está dañada`); }
    }
    if (typeof p.texto === 'string' && p.texto && !p.texto.includes(url)) problemas.push(`el texto de la publicación ${i + 1} no trae la dirección de tu página`);
    if (typeof p.texto === 'string' && !p.texto.trim()) problemas.push(`la publicación ${i + 1} no trae texto`);
    else if (typeof p.texto === 'string') {
      const lleva = productosDelPost(neg, i);
      problemas.push(...revisarTextoPost(neg, p.texto, lleva, i));
    }
  });
  c.push({
    prueba: 'Posts para redes',
    resultado: problemas.length ? 'fallo' : 'ok',
    evidencia: problemas.length ? `De tus ${lista.length} publicaciones: ${problemas.slice(0, 4).join('; ')}${problemas.length > 4 ? ` y ${problemas.length - 4} más` : ''}.`
      : `Tus ${lista.length} publicaciones tienen imagen, cada texto lleva la dirección de tu página y los precios son los de tu ${neg.tipo === 'servicio' ? 'lista de servicios' : 'menú'}.`,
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
      pruebaWhatsapp(negocio, pagina.html, dom.enlaces, comprobante);
      pruebaTerceros(pagina.html, pagina.base, dom.externos, comprobante);
      await pruebaOg(pagina.html, pagina.base, comprobante);
    } else {
      const porque = 'No lo pudimos revisar porque tu página no abrió.';
      comprobante.push({ prueba: negocio.tipo === 'servicio' ? 'Servicios y precios' : 'Productos y precios', resultado: 'fallo', evidencia: porque });
      comprobante.push({ prueba: 'Botones de WhatsApp', resultado: 'fallo', evidencia: porque });
    }
  }
  if (pide.has('cartel')) pruebaPdf(texto(entrada.pdf) ? rutaLocal(texto(entrada.pdf), 'El PDF') : '', url, comprobante);
  if (pide.has('posts')) pruebaPosts(negocio, entrada.posts, url, comprobante);
  return { comprobante, todo_ok: comprobante.every((p) => p.resultado === 'ok') };
});
