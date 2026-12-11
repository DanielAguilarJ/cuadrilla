// posts: imágenes PNG de 1080x1080 para redes, cada una con su texto listo para copiar.
// Entrada: {"negocio", "url", "carpeta_salida", "cantidad"}  Salida: {"posts": [{"png", "texto"}], "portada_productos"}
import { mkdirSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import QRCode from 'qrcode';
import {
  correr, exigir, texto, validarNegocio, esc, precioTexto, ESTILO, abrirChrome, palabras, rutaLocal, leerArchivo, escribirArchivo,
} from '../lib/comun.mjs';

const TIPOS = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function fotoDatos(ruta) {
  if (!ruta || /^https?:/i.test(ruta)) return ''; // shortcut: solo fotos locales; las remotas las baja armar_pagina.
  const r = rutaLocal(ruta, 'La foto');
  const tipo = TIPOS[extname(r).toLowerCase()];
  if (!tipo || !existsSync(r)) return '';
  return `data:${tipo};base64,${leerArchivo(ruta, 'La foto').toString('base64')}`;
}

const BASE = `*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1080px;overflow:hidden}
body{font-family:${ESTILO.sans};color:${ESTILO.tinta};background:${ESTILO.masa};display:flex;flex-direction:column}
.picado{height:44px;flex:none;background:radial-gradient(circle at 24px 0,transparent 23px,${ESTILO.chile} 24px) 0 0/48px 44px repeat-x}
.marca{font-size:26px;letter-spacing:.16em;text-transform:uppercase;color:${ESTILO.hoja};font-weight:700}
.serif{font-family:${ESTILO.serif}}
.pie{display:flex;align-items:center;justify-content:space-between;gap:24px;font-size:30px;font-weight:700}
.pastilla{background:${ESTILO.hoja};color:#fff;border-radius:999px;padding:20px 36px;font-size:32px;font-weight:700;white-space:nowrap}
.url{color:${ESTILO.suave};font-size:28px;font-weight:600}`;

function tamNombre(nombre, grande, chico) {
  return nombre.length > 26 ? chico : nombre.length > 16 ? Math.round((grande + chico) / 2) : grande;
}

// Un nombre de más de 12 letras ya ocupa dos renglones: la lista empieza con 2 productos (comida y
// servicio). Además, ajustarPortada mide en Chrome y quita productos mientras la lista tape el eslogan
// o se salga del cuadro (letras anchas, eslogan largo).
function diseñoPortada(n, url) {
  return `<style>${BASE}
.c{flex:1;display:flex;flex-direction:column;padding:90px 90px 80px}
h1{font-size:${tamNombre(n.nombre, 150, 96)}px;line-height:.98;font-weight:700;margin-top:28px;text-wrap:balance}
.es{font-style:italic;font-size:52px;color:${ESTILO.chile};margin-top:30px;line-height:1.15;text-wrap:balance}
.lista{margin-top:auto;margin-bottom:56px;background:${ESTILO.papel};border-radius:28px;padding:10px 40px}
.lista div{display:flex;justify-content:space-between;gap:24px;padding:20px 0;font-size:34px;border-bottom:3px dashed rgba(42,26,18,.14)}
.lista div:last-child{border:0}
.lista b{font-family:${ESTILO.serif};color:${ESTILO.chile};font-size:38px}</style>
<div class="picado"></div><div class="c"><p class="marca">${palabras(n).marca}</p>
<h1 class="serif">${esc(n.nombre)}</h1>${n.eslogan ? `<p class="es serif">${esc(n.eslogan)}</p>` : ''}
<div class="lista">${n.productos.slice(0, n.nombre.length > 12 ? 2 : 3).map((p) => `<div><span>${esc(p.nombre)}</span><b>${esc(precioTexto(p.precio))}</b></div>`).join('')}</div>
<div class="pie" style="margin-top:0"><span class="pastilla">${palabras(n).pastilla}</span><span class="url">${esc(url)}</span></div></div>`;
}

// En servicio, la duración va junto al nombre («Corte de dama · 45 min»). En comida no se agrega nada.
function conDuracion(n, p) {
  return n.tipo === 'servicio' && p.duracion ? ` <small>· ${esc(p.duracion)}</small>` : '';
}

function diseñoMenu(n, url) {
  const w = palabras(n);
  const lista = n.productos.slice(0, 6);
  const fila = lista.length > 5 ? 34 : 38;
  return `<style>${BASE}
body{background:${ESTILO.papel}}
.c{flex:1;display:flex;flex-direction:column;padding:72px 90px 70px}
h2{font-size:96px;line-height:1;margin-top:18px}
ul{list-style:none;margin-top:38px}
li{display:flex;justify-content:space-between;align-items:baseline;gap:30px;padding:${lista.length > 5 ? 18 : 24}px 0;border-bottom:3px dashed rgba(42,26,18,.16);font-size:${fila}px}
li:last-child{border:0}
li b{font-family:${ESTILO.serif};color:${ESTILO.chile};font-size:${fila + 6}px}
.pie{margin-top:auto}${n.tipo === 'servicio' ? `\nli small{font-size:${fila - 8}px;color:${ESTILO.suave};font-weight:600;white-space:nowrap}` : ''}</style>
<div class="picado"></div><div class="c"><p class="marca">${esc(n.nombre)}</p><h2 class="serif">${w.tituloLista}</h2>
<ul>${lista.map((p) => `<li><span>${esc(p.nombre)}${conDuracion(n, p)}</span><b>${esc(precioTexto(p.precio))}</b></li>`).join('')}</ul>
<div class="pie"><span class="pastilla">${w.pastilla}</span><span class="url">${esc(url)}</span></div></div>`;
}

function diseñoComoPedir(n, url, svgQr) {
  return `<style>${BASE}
body{background:${ESTILO.hoja};color:#fff}
.picado{background:radial-gradient(circle at 24px 0,transparent 23px,${ESTILO.masa} 24px) 0 0/48px 44px repeat-x}
.c{flex:1;display:grid;grid-template-columns:1fr 400px;gap:60px;align-items:center;padding:70px 90px}
.marca{color:${ESTILO.masa}}
h2{font-size:92px;line-height:1;margin-top:20px}
ol{list-style:none;margin-top:44px;counter-reset:p}
li{counter-increment:p;display:flex;gap:22px;align-items:center;font-size:36px;margin-bottom:26px;line-height:1.2}
li::before{content:counter(p);flex:none;width:62px;height:62px;border-radius:50%;background:${ESTILO.masa};color:${ESTILO.tinta};font-family:${ESTILO.serif};font-weight:700;font-size:34px;display:flex;align-items:center;justify-content:center}
.qr{background:#fff;border-radius:32px;padding:26px}
.qr svg{display:block;width:100%;height:auto}
.hor{grid-column:1/-1;font-size:30px;color:${ESTILO.masa};border-top:2px solid rgba(246,231,193,.35);padding-top:28px}</style>
<div class="picado"></div><div class="c"><div><p class="marca">${esc(n.nombre)}</p><h2 class="serif">${palabras(n).tituloPasos}</h2>
<ol>${palabras(n).pasos.map((p) => `<li>${esc(p)}</li>`).join('')}</ol></div>
<div class="qr">${svgQr}</div>
<p class="hor">${n.horario ? esc(n.horario) + '<br>' : ''}<span style="white-space:nowrap;font-weight:700">${esc(url)}</span></p></div>`;
}

function diseñoProducto(n, url, p) {
  const foto = fotoDatos(p.foto);
  const dur = n.tipo === 'servicio' && p.duracion;
  return `<style>${BASE}
.c{flex:1;display:flex;flex-direction:column;padding:${foto ? 56 : 90}px 90px 70px}
.f{width:100%;height:430px;object-fit:cover;border-radius:28px;margin-top:26px}
h2{font-size:${foto ? 84 : tamNombre(p.nombre, 128, 92)}px;line-height:1;margin-top:${foto ? 30 : 34}px;text-wrap:balance}
.precio{font-family:${ESTILO.serif};font-weight:700;color:${ESTILO.chile};font-size:${foto ? 70 : 110}px;margin-top:18px}
.d{font-size:36px;color:${ESTILO.suave};margin-top:14px;line-height:1.3}
.pie{margin-top:auto}${dur ? `\n.dur{font-size:40px;font-weight:700;color:${ESTILO.hoja};margin-top:10px}` : ''}</style>
<div class="picado"></div><div class="c"><p class="marca">${esc(n.nombre)}</p>
${foto ? `<img class="f" src="${foto}" alt="">` : ''}
<h2 class="serif">${esc(p.nombre)}</h2><p class="precio">${esc(precioTexto(p.precio))}</p>${dur ? `<p class="dur">Dura ${esc(p.duracion)}</p>` : ''}${p.descripcion ? `<p class="d">${esc(p.descripcion)}</p>` : ''}
<div class="pie"><span class="pastilla">${palabras(n).pastilla}</span><span class="url">${esc(url)}</span></div></div>`;
}

// Quita renglones de la lista de la portada (deja al menos 1) mientras quede a menos de 16 px del
// eslogan (o del nombre) o el pie se coma más de la mitad del margen de abajo (80 px).
// Devuelve cuántos renglones quedaron.
async function ajustarPortada(pagina) {
  return pagina.evaluate(() => {
    const lista = document.querySelector('.lista');
    const arriba = document.querySelector('.es') || document.querySelector('h1');
    const pie = document.querySelector('.pie');
    if (!lista || !arriba || !pie) return 0;
    const choca = () => lista.getBoundingClientRect().top < arriba.getBoundingClientRect().bottom + 16
      || pie.getBoundingClientRect().bottom > 1080 - 40;
    while (lista.children.length > 1 && choca()) lista.lastElementChild.remove();
    return lista.children.length;
  });
}

function etiqueta(nombre) {
  return '#' + nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '');
}

function textos(n, url, extra) {
  const servicio = n.tipo === 'servicio';
  const tags = [etiqueta(n.nombre), ...extra.map(etiqueta), servicio ? '#NegocioLocal' : '#HechoEnMexico'].filter((t, i, a) => t.length > 1 && a.indexOf(t) === i).join(' ');
  const menu = n.productos.slice(0, 6).map((p) => `• ${p.nombre}${servicio && p.duracion ? ` (${p.duracion})` : ''}: ${precioTexto(p.precio)}`).join('\n');
  const horario = n.horario ? `\nHorario: ${n.horario}` : '';
  if (servicio) return {
    portada: `${n.nombre}${n.eslogan ? ': ' + n.eslogan : ''}.\n${n.descripcion ? n.descripcion + '\n' : ''}Agenda tu cita por WhatsApp desde nuestra página 👉 ${url}\n\n${tags}`,
    menu: `Nuestros servicios 📋\n${menu}\n\nAgenda tu cita por WhatsApp aquí 👉 ${url}${horario}\n\n${tags}`,
    pedir: `¿Cómo agendar tu cita? Muy fácil:\n1. Entra a ${url} o escanea el código.\n2. Elige tu servicio.\n3. Toca «Agenda por WhatsApp» y te decimos qué horarios tenemos libres.${n.horario ? '\n' + horario : ''}${n.direccion ? `\nDirección: ${n.direccion}` : ''}\n\n${tags}`,
    producto: (p) => `${p.nombre}: ${precioTexto(p.precio)}${p.duracion ? `, dura ${p.duracion}` : ''}.${p.descripcion ? ' ' + p.descripcion : ''}\nAgenda tu cita por WhatsApp 👉 ${url}\n\n${tags}`,
  };
  return {
    portada: `${n.nombre}${n.eslogan ? ': ' + n.eslogan : ''}.\n${n.descripcion ? n.descripcion + '\n' : ''}Haz tu pedido por WhatsApp desde nuestra página 👉 ${url}\n\n${tags}`,
    menu: `Nuestro menú 📋\n${menu}\n\nPide por WhatsApp aquí 👉 ${url}${n.horario ? `\nHorario: ${n.horario}` : ''}\n\n${tags}`,
    pedir: `¿Cómo pedir? Muy fácil:\n1. Entra a ${url} o escanea el código.\n2. Elige lo que se te antoje.\n3. Toca «Pedir por WhatsApp» y listo.${n.horario ? `\n\nHorario: ${n.horario}` : ''}${n.direccion ? `\nDirección: ${n.direccion}` : ''}\n\n${tags}`,
    producto: (p) => `${p.nombre} a ${precioTexto(p.precio)}.${p.descripcion ? ' ' + p.descripcion : ''}\nPídelo por WhatsApp 👉 ${url}\n\n${tags}`,
  };
}

correr(async (entrada) => {
  const negocio = validarNegocio(entrada.negocio);
  // Las fotos se leen tal como llegaron (rutas locales) porque validarNegocio las conserva.
  const url = texto(entrada.url);
  exigir(/^https?:\/\/\S+$/.test(url), 'Falta "url" o no empieza con http(s)://.');
  const destino = texto(entrada.carpeta_salida);
  exigir(destino, 'Falta "carpeta_salida".');
  const cantidad = entrada.cantidad === undefined ? 3 : Number(entrada.cantidad);
  exigir(Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 10, '"cantidad" debe ser un entero de 1 a 10.');
  const carpeta = rutaLocal(destino, 'La carpeta de salida');
  mkdirSync(carpeta, { recursive: true });

  const urlCorta = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const svgQr = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
  // Campo opcional agregado al contrato: negocio.etiquetas = ["Tamales", "CDMX"] para los hashtags.
  const extra = Array.isArray(entrada.negocio?.etiquetas) ? entrada.negocio.etiquetas.filter((e) => typeof e === 'string').slice(0, 6) : [];
  const t = textos(negocio, url, extra);
  const piezas = [
    { html: diseñoPortada(negocio, urlCorta), texto: t.portada, portada: true },
    { html: diseñoMenu(negocio, urlCorta), texto: t.menu },
    { html: diseñoComoPedir(negocio, urlCorta, svgQr), texto: t.pedir },
    ...negocio.productos.map((p) => ({ html: diseñoProducto(negocio, urlCorta, p), texto: t.producto(p) })),
  ];
  while (piezas.length < cantidad) piezas.push(...piezas.slice(3)); // más posts que productos: se repiten los destacados.

  const posts = [];
  let portada = 0; // renglones de productos que quedaron en la portada
  const navegador = await abrirChrome();
  try {
    const pagina = await navegador.newPage({ viewport: { width: 1080, height: 1080 }, deviceScaleFactor: 1 });
    for (let i = 0; i < cantidad; i++) {
      await pagina.setContent(`<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body>${piezas[i].html}</body></html>`, { waitUntil: 'load' });
      if (piezas[i].portada) portada = await ajustarPortada(pagina);
      const png = join(carpeta, `post-${i + 1}.png`);
      escribirArchivo(png, await pagina.screenshot(), `La imagen del post ${i + 1}`);
      escribirArchivo(join(carpeta, `post-${i + 1}.txt`), piezas[i].texto + '\n', `El texto del post ${i + 1}`);
      posts.push({ png, texto: piezas[i].texto });
    }
  } finally {
    await navegador.close();
  }
  return { posts, portada_productos: portada };
});
