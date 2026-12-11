// armar_pagina: arma un sitio estático de una página para un negocio, pensado primero para celular.
// Entrada: {"negocio": {...}, "carpeta_salida": "<ruta>"}  Salida: {"carpeta", "archivos"}
import { mkdirSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import {
  correr, exigir, texto, validarNegocio, enlaceWhatsapp, enlaceMapa, mensajePedido,
  precioTexto, esc, ESTILO, abrirChrome, palabras, traerPublica, rutaLocal, leerArchivo, escribirArchivo,
} from '../lib/comun.mjs';

const TIPOS_FOTO = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const MAX_FOTO = 6 * 1024 * 1024;

// Copia la foto dentro del sitio para no depender de servidores de terceros.
async function traerFoto(origen, carpeta, i) {
  if (!origen) return '';
  mkdirSync(join(carpeta, 'fotos'), { recursive: true });
  if (/^https?:\/\//i.test(origen)) {
    // Solo https a internet pública, también en cada redirección (ver traerPublica).
    const { respuesta: r } = await traerPublica(origen, { signal: AbortSignal.timeout(20000) }, 'La foto');
    exigir(r.ok, `No pude bajar la foto ${origen} (HTTP ${r.status}).`);
    const tipo = (r.headers.get('content-type') || '').split(';')[0];
    const ext = Object.keys(TIPOS_FOTO).find((e) => TIPOS_FOTO[e] === tipo);
    exigir(ext, `La foto ${origen} no es JPG, PNG ni WebP (${tipo || 'sin tipo'}).`);
    const buf = Buffer.from(await r.arrayBuffer());
    exigir(buf.length <= MAX_FOTO, `La foto ${origen} pesa más de 6 MB.`);
    const nombre = `fotos/producto-${i + 1}${ext === '.jpeg' ? '.jpg' : ext}`;
    escribirArchivo(join(carpeta, nombre), buf, 'La foto copiada');
    return nombre;
  }
  const ruta = rutaLocal(origen, 'La foto');
  exigir(existsSync(ruta), `No encuentro la foto ${origen}.`);
  const ext = extname(ruta).toLowerCase();
  exigir(TIPOS_FOTO[ext], `La foto ${origen} no es JPG, PNG ni WebP.`);
  exigir(statSync(ruta).size <= MAX_FOTO, `La foto ${origen} pesa más de 6 MB.`);
  const nombre = `fotos/producto-${i + 1}${ext === '.jpeg' ? '.jpg' : ext}`;
  const datos = leerArchivo(origen, 'La foto');
  exigir(datos.length <= MAX_FOTO, `La foto ${origen} pesa más de 6 MB.`);
  escribirArchivo(join(carpeta, nombre), datos, 'La foto copiada');
  return nombre;
}

const ICONO_WA = `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2.2a9.7 9.7 0 0 0-8.4 14.6L2.3 21.7l5-1.3A9.7 9.7 0 1 0 12 2.2Zm0 17.6c-1.5 0-2.9-.4-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A7.9 7.9 0 1 1 12 19.8Zm4.4-5.9c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1l-.8.9c-.1.2-.3.2-.5.1a6.5 6.5 0 0 1-3.2-2.8c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 5 5 0 0 0 1 2.6 11.3 11.3 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6.5-.1 1.4-.6 1.6-1.1.2-.6.2-1 .1-1.1l-.6-.3Z"/></svg>`;
const ICONO_MAPA = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg>`;
const ICONO_RELOJ = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm.8-12.5h-1.6v5.3l4.4 2.7.8-1.3-3.6-2.2V7.5Z"/></svg>`;

function favicon(nombre) {
  const letra = esc((nombre.match(/\p{L}|\p{N}/u) || ['C'])[0].toUpperCase());
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${ESTILO.chile}"/><text x="32" y="44" font-family="Georgia,serif" font-size="38" font-weight="700" text-anchor="middle" fill="${ESTILO.masa}">${letra}</text></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

// Solo para servicio: la duración de cada servicio. Comida no lleva nada de esto, así sale igual que antes.
const CSS_SERVICIO = `
.duracion{display:inline-flex;align-items:center;gap:6px;color:var(--hoja);font-weight:700;font-size:15px;margin-top:-4px}
.destacados small{display:block;font-size:14px;color:var(--suave);font-weight:400;margin-top:1px}`;

function duracionHtml(n, p) {
  return n.tipo === 'servicio' && p.duracion ? `\n          <p class="duracion">${ICONO_RELOJ}<span>${esc(p.duracion)}</span></p>` : '';
}

function htmlPagina(n, fotos) {
  const w = palabras(n);
  const general = enlaceWhatsapp(n.whatsapp, mensajePedido(n));
  const descripcionMeta = n.descripcion || n.eslogan || w.descripcionMeta(n.nombre);
  const tarjetas = n.productos.map((p, i) => {
    const enlace = enlaceWhatsapp(n.whatsapp, mensajePedido(n, p));
    const foto = fotos[i]
      ? `<img class="foto" src="${esc(fotos[i])}" alt="${esc(p.nombre)}" loading="lazy" width="800" height="600">`
      : '';
    return `
      <li class="producto${fotos[i] ? ' con-foto' : ''}">
        ${foto}
        <div class="producto-cuerpo">
          <div class="producto-cabeza">
            <h3>${esc(p.nombre)}</h3>
            <p class="precio">${esc(precioTexto(p.precio))}</p>
          </div>${duracionHtml(n, p)}
          ${p.descripcion ? `<p class="producto-desc">${esc(p.descripcion)}</p>` : ''}
          <a class="boton boton-wa" data-producto="${esc(p.nombre)}" href="${esc(enlace)}" target="_blank" rel="noopener">${ICONO_WA}<span>${w.boton}</span></a>
        </div>
      </li>`;
  }).join('');

  const datos = [];
  if (n.horario) datos.push(`<div class="dato">${ICONO_RELOJ}<div><p class="dato-titulo">Horario</p><p>${esc(n.horario)}</p></div></div>`);
  if (n.direccion) datos.push(`<div class="dato">${ICONO_MAPA}<div><p class="dato-titulo">Dónde estamos</p><p>${esc(n.direccion)}</p><a class="enlace-mapa" href="${esc(enlaceMapa(n.direccion))}" target="_blank" rel="noopener">Ver en el mapa</a></div></div>`);

  return `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(n.nombre)}${n.eslogan ? ' · ' + esc(n.eslogan) : ''}</title>
<meta name="description" content="${esc(descripcionMeta)}">
<meta name="theme-color" content="${ESTILO.chile}">
<meta property="og:type" content="website">
<meta property="og:locale" content="es_MX">
<meta property="og:title" content="${esc(n.nombre)}">
<meta property="og:description" content="${esc(descripcionMeta)}">
<meta property="og:image" content="og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(n.nombre)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="og.png">
<link rel="icon" href="${favicon(n.nombre)}">
<style>
:root{--masa:${ESTILO.masa};--papel:${ESTILO.papel};--chile:${ESTILO.chile};--hoja:${ESTILO.hoja};--tinta:${ESTILO.tinta};--suave:${ESTILO.suave};--serif:${ESTILO.serif};--sans:${ESTILO.sans}}
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-text-size-adjust:100%}
body{font-family:var(--sans);color:var(--tinta);background:var(--papel);line-height:1.5;font-size:17px;padding-bottom:88px}
a{color:inherit}
.envoltura{width:100%;max-width:1080px;margin:0 auto;padding:0 20px}
.papel-picado{height:22px;background:radial-gradient(circle at 12px 0,transparent 11px,var(--chile) 12px) 0 0/24px 22px repeat-x;opacity:.92}
header.portada{background:var(--masa);padding:36px 0 40px;position:relative}
.marca{font-family:var(--sans);font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:var(--hoja);font-weight:700;margin-bottom:14px}
h1{font-family:var(--serif);font-size:clamp(40px,11vw,76px);line-height:1.02;font-weight:700;letter-spacing:-.01em;color:var(--tinta);text-wrap:balance}
.eslogan{font-family:var(--serif);font-style:italic;font-size:clamp(20px,5.2vw,28px);color:var(--chile);margin-top:10px;line-height:1.25;text-wrap:balance}
.descripcion{margin-top:18px;max-width:34em;color:var(--suave);font-size:17px}
.acciones{margin-top:26px;display:flex;flex-wrap:wrap;gap:12px}
.boton{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:12px 22px;border-radius:999px;font-weight:700;font-size:16px;text-decoration:none;transition:transform .15s ease,background-color .15s ease}
.boton:active{transform:scale(.98)}
.boton:focus-visible,.enlace-mapa:focus-visible{outline:3px solid var(--chile);outline-offset:3px}
.boton-wa{background:var(--hoja);color:#fff}
.boton-wa:hover{background:#244a2e}
.boton-claro{background:transparent;color:var(--tinta);box-shadow:inset 0 0 0 2px var(--tinta)}
section{padding:44px 0 8px}
h2{font-family:var(--serif);font-size:clamp(30px,7.5vw,44px);line-height:1.1;margin-bottom:6px}
.sub{color:var(--suave);margin-bottom:22px}
.menu{list-style:none;display:grid;gap:16px;grid-template-columns:1fr}
.producto{background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 0 0 1px rgba(42,26,18,.08);display:flex;flex-direction:column}
.foto{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:var(--masa)}
.producto-cuerpo{padding:18px 18px 20px;display:flex;flex-direction:column;gap:10px;flex:1}
.producto-cabeza{display:flex;align-items:baseline;justify-content:space-between;gap:14px}
h3{font-family:var(--serif);font-size:23px;line-height:1.2}
.precio{font-family:var(--serif);font-weight:700;font-size:24px;color:var(--chile);white-space:nowrap}
.producto-desc{color:var(--suave);font-size:16px}
.producto .boton{margin-top:auto;width:100%}
.datos{display:grid;gap:14px;grid-template-columns:1fr}
.dato{display:flex;gap:14px;align-items:flex-start;background:var(--masa);border-radius:18px;padding:18px}
.dato svg{flex:none;margin-top:3px;color:var(--chile)}
.dato-titulo{font-weight:700;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--hoja);margin-bottom:2px}
.enlace-mapa{display:inline-block;margin-top:8px;font-weight:700;color:var(--chile);text-underline-offset:3px;min-height:24px}
footer{padding:40px 0 24px;color:var(--suave);font-size:14px;text-align:center}
.barra{position:fixed;left:0;right:0;bottom:0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:rgba(255,249,236,.96);box-shadow:0 -1px 0 rgba(42,26,18,.1);z-index:5}
.barra .boton{width:100%;max-width:520px;margin:0 auto;display:flex}
@media (min-width:720px){
  .menu{grid-template-columns:repeat(2,1fr)}
  .datos{grid-template-columns:repeat(2,1fr)}
  header.portada{padding:64px 0 72px}
}
.portada-rejilla{display:block}
.destacados{display:none}
@media (max-width:519px){.acciones .boton{width:100%}}
@media (min-width:1024px){
  body{padding-bottom:0}
  .portada-rejilla{display:grid;grid-template-columns:1.4fr 1fr;gap:56px;align-items:center}
  .destacados{display:block;background:var(--papel);border-radius:22px;padding:22px 28px;box-shadow:0 0 0 1px rgba(42,26,18,.08)}
  .destacados p{font-weight:700;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--hoja);margin-bottom:6px}
  .destacados ul{list-style:none}
  .destacados li{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:2px dashed rgba(42,26,18,.14);font-size:18px}
  .destacados li:last-child{border:0}
  .destacados b{font-family:var(--serif);color:var(--chile);font-size:20px}
  .menu{grid-template-columns:repeat(3,1fr)}
  .barra{display:none}
}
@media (prefers-reduced-motion:reduce){.boton{transition:none}}${n.tipo === 'servicio' ? CSS_SERVICIO : ''}
</style>
</head>
<body>
<div class="papel-picado" aria-hidden="true"></div>
<header class="portada">
  <div class="envoltura portada-rejilla">
   <div>
    <p class="marca">${w.marca}</p>
    <h1>${esc(n.nombre)}</h1>
    ${n.eslogan ? `<p class="eslogan">${esc(n.eslogan)}</p>` : ''}
    ${n.descripcion ? `<p class="descripcion">${esc(n.descripcion)}</p>` : ''}
    <div class="acciones">
      <a class="boton boton-wa" href="${esc(general)}" target="_blank" rel="noopener">${ICONO_WA}<span>${w.boton}</span></a>
      <a class="boton boton-claro" href="#${w.ancla}">${w.verLista}</a>
    </div>
   </div>
   <aside class="destacados" aria-label="${w.destacados}"><p>${w.destacados}</p><ul>${n.productos.slice(0, 4).map((p) => `<li><span>${esc(p.nombre)}${n.tipo === 'servicio' && p.duracion ? `<small>${esc(p.duracion)}</small>` : ''}</span><b>${esc(precioTexto(p.precio))}</b></li>`).join('')}</ul></aside>
  </div>
</header>
<main>
  <section id="${w.ancla}">
    <div class="envoltura">
      <h2>${w.seccion}</h2>
      <p class="sub">${w.subSeccion}</p>
      <ul class="menu">${tarjetas}
      </ul>
    </div>
  </section>
  ${datos.length ? `<section id="visitanos"><div class="envoltura"><h2>Visítanos</h2><p class="sub">${w.subVisitanos}</p><div class="datos">${datos.join('')}</div></div></section>` : ''}
</main>
<footer><div class="envoltura">${esc(n.nombre)} · Página hecha con Cuadrilla</div></footer>
<div class="barra"><a class="boton boton-wa" href="${esc(general)}" target="_blank" rel="noopener">${ICONO_WA}<span>${w.boton}</span></a></div>
</body>
</html>
`;
}

function htmlOg(n) {
  const productos = n.productos.slice(0, 3).map((p) => `<li><span>${esc(p.nombre)}</span><b>${esc(precioTexto(p.precio))}</b></li>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
body{width:1200px;height:630px;background:${ESTILO.masa};font-family:${ESTILO.sans};color:${ESTILO.tinta};display:flex;flex-direction:column;overflow:hidden}
.picado{height:34px;background:radial-gradient(circle at 18px 0,transparent 17px,${ESTILO.chile} 18px) 0 0/36px 34px repeat-x}
.cuerpo{flex:1;display:grid;grid-template-columns:1.25fr 1fr;gap:56px;padding:56px 72px;align-items:center}
.marca{font-size:20px;letter-spacing:.16em;text-transform:uppercase;color:${ESTILO.hoja};font-weight:700;margin-bottom:18px}
h1{font-family:${ESTILO.serif};font-size:84px;line-height:1;font-weight:700}
.eslogan{font-family:${ESTILO.serif};font-style:italic;font-size:34px;color:${ESTILO.chile};margin-top:18px;line-height:1.2}
ul{list-style:none;background:${ESTILO.papel};border-radius:24px;padding:20px 30px}
li{display:flex;justify-content:space-between;gap:20px;padding:16px 0;font-size:28px;border-bottom:2px dashed rgba(42,26,18,.15)}
li:last-child{border:0}
li b{font-family:${ESTILO.serif};color:${ESTILO.chile}}
</style></head><body><div class="picado"></div><div class="cuerpo"><div><p class="marca">${palabras(n).marca}</p><h1>${esc(n.nombre)}</h1>${n.eslogan ? `<p class="eslogan">${esc(n.eslogan)}</p>` : ''}</div><ul>${productos}</ul></div></body></html>`;
}

function listar(carpeta, base = carpeta) {
  return readdirSync(carpeta, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listar(join(carpeta, e.name), base) : [relative(base, join(carpeta, e.name))]).sort();
}

correr(async (entrada) => {
  const negocio = validarNegocio(entrada.negocio);
  const destino = texto(entrada.carpeta_salida);
  exigir(destino, 'Falta "carpeta_salida".');
  const carpeta = rutaLocal(destino, 'La carpeta de salida');
  mkdirSync(carpeta, { recursive: true });

  const fotos = [];
  for (let i = 0; i < negocio.productos.length; i++) fotos.push(await traerFoto(negocio.productos[i].foto, carpeta, i));

  escribirArchivo(join(carpeta, 'index.html'), htmlPagina(negocio, fotos), 'La página');

  const navegador = await abrirChrome();
  try {
    const pagina = await navegador.newPage({ viewport: { width: 1200, height: 630 } });
    await pagina.setContent(htmlOg(negocio), { waitUntil: 'load' });
    escribirArchivo(join(carpeta, 'og.png'), await pagina.screenshot(), 'La imagen para compartir');
  } finally {
    await navegador.close();
  }
  return { carpeta, archivos: listar(carpeta) };
});
