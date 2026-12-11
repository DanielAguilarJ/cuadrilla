// armar_pagina: arma un sitio estático de una página para un negocio, pensado primero para celular.
// Entrada: {"negocio": {...}, "carpeta_salida": "<ruta>"}  Salida: {"carpeta", "archivos"}
// Las clases que lee el revisor (.producto h3, .precio, .duracion, a.boton-wa[data-producto]) están en
// herramientas/README.md, «Lo que lee el revisor». Quien las cambie cambia comprobar en el mismo commit.
import { mkdirSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import {
  correr, exigir, texto, validarNegocio, enlaceWhatsapp, enlaceMapa, mensajePedido, precioTexto, esc, abrirChrome,
  palabras, traerPublica, rutaLocal, leerArchivo, escribirArchivo, numeroLegible, escHora, barrio, direccionConDetalle,
  identidad, selloCss, formaSello, adornoCss, sello,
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
const ICONO_MAPA = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="none" stroke="currentColor" stroke-width="1.8" d="M12 21s-6.5-6.6-6.5-11.5a6.5 6.5 0 0 1 13 0C18.5 14.4 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;
const ICONO_RELOJ = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.2V12l3.2 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;

// El ícono de la pestaña es el sello del negocio: su inicial sobre su campo, con la forma de su acomodo.
function favicon(id) {
  const p = id.p;
  const rx = { cuadro: 13, redondo: 32, hoja: 24 }[formaSello(id)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${rx}" fill="${p.campo}"/><text x="32" y="45" font-family="Georgia,serif" font-size="38" font-weight="700" text-anchor="middle" fill="${p.sobreCampo}">${esc(id.inicial)}</text></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

// El nombre como logotipo de letras: más chico cuanto más largo, para que no quede una palabra sola en un renglón.
function tamNombre(nombre) {
  const largo = Math.max(...nombre.split(/\s+/).map((x) => x.length), Math.ceil(nombre.length / 2));
  return largo > 16 ? 'clamp(34px,9vw,64px)' : largo > 11 ? 'clamp(40px,11vw,76px)' : 'clamp(46px,13vw,92px)';
}

function filaProducto(n, w, p, foto) {
  const enlace = enlaceWhatsapp(n.whatsapp, mensajePedido(n, p));
  const duracion = n.tipo === 'servicio' && p.duracion ? `<span class="duracion">${ICONO_RELOJ}<span>${esc(p.duracion)}</span></span>` : '';
  return `
      <li class="producto${foto ? ' con-foto' : ''}">
        ${foto ? `<img class="foto" src="${esc(foto)}" alt="${esc(p.nombre)}" loading="lazy" width="96" height="96">` : ''}
        <div class="producto-texto">
          <h3>${esc(p.nombre)}</h3>
          <p class="cuanto"><span class="precio">${esc(precioTexto(p.precio))}</span>${duracion}</p>${p.descripcion ? `\n          <p class="producto-desc">${esc(p.descripcion)}</p>` : ''}
        </div>
        <a class="boton-wa pedir" data-producto="${esc(p.nombre)}" href="${esc(enlace)}" target="_blank" rel="noopener">${ICONO_WA}<span>${w.pedir}<span class="sr"> ${esc(p.nombre)} por WhatsApp</span></span></a>
      </li>`;
}

// r8-impeccable P-F1 y P-F3: el encabezado va sobre el color pleno de la paleta (campo), sin filete doble ni papel
// picado, que va solo en el cartel. Sin comentarios dentro del CSS: la página de un servicio no dice «papel picado».
// Páginas r6: el acomodo de la página, sin cambiar lo que dice ni las clases que lee el revisor. bloque es el de
// siempre; los tres sirven a 390 y a 1280 px.
const ACOMODO_CSS = {
  bloque: '',
  // Todo al centro, como la carta de una fonda; en escritorio la lista va en una sola columna de 720 px.
  centrado: `.portada-rejilla{text-align:center}
.portada-rejilla>div{margin-inline:auto}
.nombre,.descripcion{margin-inline:auto}
.hechos{justify-items:center}
.hechos li{justify-content:center;text-align:left}
section.lista .envoltura>h2,.indicacion{text-align:center}
.menu{max-width:720px;margin-inline:auto}
@media (min-width:900px){.hechos{justify-content:center}.menu{display:block}}`,
  // En el celular, cada producto en su tarjeta de color hoja. En escritorio, el encabezado es una columna fija a la
  // izquierda, de toda la altura, y la lista corre a la derecha en una columna.
  columnas: `.menu{border-top:0;display:grid;gap:10px}
.producto{background:var(--hoja);border:0;border-radius:14px;padding:14px 16px}
@media (min-width:900px){
  body.acomodo-columnas{display:grid;grid-template-columns:minmax(360px,38%) 1fr;align-items:start}
  body.acomodo-columnas>header.portada{grid-row:1/span 2;position:sticky;top:0;min-height:100vh;display:flex;align-items:center;padding:56px 0}
  body.acomodo-columnas>header.portada::after{display:none}
  .portada-rejilla{padding:0 44px}
  .nombre{font-size:clamp(44px,4.6vw,72px)}
  body.acomodo-columnas>main,body.acomodo-columnas>footer{grid-column:2}
  section.lista .envoltura,footer .envoltura{max-width:720px;margin:0;padding:0 56px}
  .menu{display:grid;grid-template-columns:1fr;gap:12px}
}`,
};

function htmlPagina(n, fotos) {
  const w = palabras(n);
  const id = identidad(n);
  const p = id.p;
  const general = enlaceWhatsapp(n.whatsapp, mensajePedido(n));
  const descripcionMeta = n.descripcion || n.eslogan || w.descripcionMeta(n.nombre, barrio(n.direccion));
  const filas = n.productos.map((x, i) => filaProducto(n, w, x, fotos[i])).join('');
  const hechos = [];
  if (n.horario) hechos.push(`<li>${ICONO_RELOJ}<span><span class="sr">Horario: </span>${escHora(n.horario)}</span></li>`);
  const mapa = direccionConDetalle(n.direccion) ? ` · <a class="enlace-mapa" href="${esc(enlaceMapa(n.direccion))}" target="_blank" rel="noopener">Ver en el mapa</a>` : '';
  if (n.direccion) hechos.push(`<li>${ICONO_MAPA}<span><span class="sr">Dirección: </span>${esc(n.direccion)}${mapa}</span></li>`);
  const boton = `<a class="boton boton-wa" href="${esc(general)}" target="_blank" rel="noopener">${ICONO_WA}<span>${w.boton}</span></a>`;

  return `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(n.nombre)}${n.eslogan ? ' · ' + esc(n.eslogan) : ''}</title>
<meta name="description" content="${esc(descripcionMeta)}">
<meta name="theme-color" content="${p.campo}">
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
<link rel="icon" href="${favicon(id)}">
<style>
:root{--fondo:${p.fondo};--hoja:${p.hoja};--tinta:${p.tinta};--suave:${p.suave};--precio:${p.precio};--accion:${p.accion};--accion-honda:${p.accionHonda};--sobre-accion:${p.sobreAccion};--linea:${p.linea};--campo:${p.campo};--sobre-campo:${p.sobreCampo};--titulo:${p.titulo};--producto:${p.producto};--letra:${p.letra}}
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-text-size-adjust:100%}
body{font-family:var(--letra);color:var(--tinta);background:var(--fondo);line-height:1.5;font-size:17px;padding-bottom:96px}
a{color:inherit}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.envoltura{width:100%;max-width:1040px;margin:0 auto;padding:0 22px}
header.portada{background:var(--campo);color:var(--sobre-campo);padding:40px 0 38px}
${selloCss('sello', p, { tam: 52, forma: formaSello(id), fondo: p.sobreCampo, tinta: p.campo })}
.portada .sello{margin-bottom:20px}
${adornoCss('header.portada', p, id.adorno)}
.nombre{font-family:var(--titulo);font-weight:${p.pesoTitulo};font-size:${tamNombre(n.nombre)};line-height:.98;letter-spacing:-.012em;text-wrap:balance;max-width:12em}
.eslogan{font-family:var(--titulo);font-style:italic;font-size:clamp(20px,5.6vw,28px);line-height:1.25;margin-top:16px;text-wrap:balance}
.descripcion{margin-top:12px;max-width:34em}
.hechos{list-style:none;margin-top:20px;display:grid;gap:8px;font-size:16px}
.hechos li{display:flex;gap:10px;align-items:flex-start}
.hechos svg{flex:none;margin-top:3px}
.enlace-mapa{font-weight:700;text-underline-offset:3px;white-space:nowrap}
.boton{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:54px;padding:14px 26px;border-radius:12px;font-weight:700;font-size:17px;text-decoration:none;background:var(--accion);color:var(--sobre-accion)}
.boton:hover{background:var(--accion-honda)}
a:focus-visible{outline:3px solid var(--precio);outline-offset:3px;border-radius:6px}
.portada .boton{display:none;margin-top:26px;background:var(--sobre-campo);color:var(--accion)}
.portada .boton:hover{background:var(--hoja)}
.portada a:focus-visible{outline-color:var(--sobre-campo)}
section.lista{padding:${id.adorno === 'recto' ? 30 : 46}px 0 12px}
h2{font-family:var(--titulo);font-weight:${p.pesoTitulo};font-size:clamp(28px,7vw,40px);line-height:1.1}
.indicacion{color:var(--suave);font-size:15px;margin-top:6px}
.menu{list-style:none;margin-top:16px;border-top:2px solid var(--tinta)}
.producto{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;align-items:center;padding:15px 0 16px;border-bottom:1px solid var(--linea)}
.producto.con-foto{grid-template-columns:64px minmax(0,1fr) auto}
.foto{display:block;width:64px;height:64px;object-fit:cover;border-radius:10px;background:var(--hoja)}
.producto h3{font-family:var(--producto);font-weight:${p.pesoProducto};font-size:20px;line-height:1.25;text-wrap:pretty}
.cuanto{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;margin-top:3px}
.precio{font-size:20px;font-weight:750;line-height:1.25;color:var(--precio);font-variant-numeric:tabular-nums;white-space:nowrap}
.duracion{display:inline-flex;align-items:center;gap:5px;color:var(--suave);font-size:15px;font-weight:600}
.duracion svg{width:15px;height:15px;align-self:center}
.producto-desc{color:var(--suave);font-size:15px;line-height:1.4;margin-top:4px}
.pedir{display:inline-flex;align-items:center;gap:6px;min-height:44px;min-width:44px;padding:8px 14px;border:1.5px solid var(--accion);border-radius:10px;color:var(--accion);font-weight:700;font-size:15px;text-decoration:none;white-space:nowrap}
.pedir svg{width:17px;height:17px}
.pedir:hover{background:var(--accion);color:var(--sobre-accion)}
footer{margin-top:28px;padding:26px 0 30px;border-top:1px solid var(--linea);color:var(--suave);font-size:15px}
footer b{color:var(--tinta)}
footer p+p{margin-top:4px}
.barra{position:fixed;left:0;right:0;bottom:0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:var(--fondo);border-top:1px solid var(--linea);z-index:5}
.barra .boton{display:flex;width:100%;max-width:520px;margin:0 auto}
@media (min-width:900px){
  body{padding-bottom:0}
  .barra{display:none}
  header.portada{padding:72px 0 56px}
  .portada-rejilla>div{max-width:760px}
  .portada-rejilla>div+div{margin-top:28px}
  .portada .boton{display:inline-flex}
  .portada .sello{width:64px;height:64px;font-size:37px;margin-bottom:26px}
  .hechos{margin-top:0;display:flex;flex-wrap:wrap;gap:10px 36px}
  section.lista{padding-top:${id.adorno === 'recto' ? 52 : 68}px}
  .menu{display:grid;grid-template-columns:1fr 1fr;column-gap:56px}
}
${ACOMODO_CSS[id.acomodo]}
@media (prefers-reduced-motion:no-preference){.boton,.pedir{transition:background-color .15s ease,color .15s ease}}
@media print{
  body{background:#fff;padding:0;font-size:12pt}
  .barra,.portada .boton,.pedir{display:none}
  header.portada{background:none;color:var(--tinta);padding:0 0 12pt}
  header.portada::after,.portada .sello{display:none}
  .producto{break-inside:avoid}
  .enlace-mapa{display:none}
}
</style>
</head>
<body class="acomodo-${id.acomodo}">
${/* r6-paginas 9: en escritorio, una sola columna de 760 px como una portada impresa; los datos y el botón van
debajo del eslogan. El comentario va fuera del HTML: la página de un servicio no puede decir esa palabra. */ ''}<header class="portada">
  <div class="envoltura portada-rejilla">
    <div>
      ${sello('sello', n)}
      <h1 class="nombre">${esc(n.nombre)}</h1>
      ${n.eslogan ? `<p class="eslogan">${esc(n.eslogan)}</p>` : ''}
      ${n.descripcion ? `<p class="descripcion">${esc(n.descripcion)}</p>` : ''}
    </div>
    <div>
      ${hechos.length ? `<ul class="hechos">${hechos.join('')}</ul>` : ''}
      ${boton}
    </div>
  </div>
</header>
<main>
  <section class="lista" id="${w.ancla}" aria-labelledby="titulo-lista">
    <div class="envoltura">
      <h2 id="titulo-lista">${w.seccion}</h2>
      <p class="indicacion">${w.indicacion}</p>
      <ul class="menu">${filas}
      </ul>
    </div>
  </section>
</main>
<footer><div class="envoltura"><p><b>${esc(n.nombre)}</b> · WhatsApp ${esc(numeroLegible(n.whatsapp))}</p><p>Página hecha con Cuadrilla</p></div></footer>
<div class="barra">${boton}</div>
</body>
</html>
`;
}

// La vista previa al compartir el enlace (1200 x 630): el nombre como logotipo y lo que la persona dio.
function htmlOg(n) {
  const id = identidad(n);
  const p = id.p;
  const w = palabras(n);
  const datos = [n.horario, n.direccion].filter(Boolean).map((d) => `<p>${escHora(d)}</p>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
body{width:1200px;height:630px;background:${p.campo};font-family:${p.letra};color:${p.sobreCampo};display:flex;flex-direction:column;overflow:hidden}
.cuerpo{flex:1;display:flex;flex-direction:column;justify-content:center;padding:64px 88px}
h1{font-family:${p.titulo};font-weight:${p.pesoTitulo};font-size:${n.nombre.length > 24 ? 84 : 112}px;line-height:.98;letter-spacing:-.012em;max-width:1000px}
.eslogan{font-family:${p.titulo};font-style:italic;font-size:40px;margin-top:26px}
.pie{margin-top:auto;display:flex;justify-content:space-between;align-items:flex-end;gap:40px;font-size:26px}
.pie b{font-size:28px}
${selloCss('sello', p, { tam: 72, forma: formaSello(id), fondo: p.sobreCampo, tinta: p.campo })}
.sello{margin-bottom:26px}
</style></head><body><div class="cuerpo">${sello('sello', n)}<h1>${esc(n.nombre)}</h1>${n.eslogan ? `<p class="eslogan">${esc(n.eslogan)}</p>` : ''}
<div class="pie"><div>${datos}</div><b>${w.marca}</b></div></div></body></html>`;
}

function listar(carpeta, base = carpeta) {
  return readdirSync(carpeta, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listar(join(carpeta, e.name), base) : [relative(base, join(carpeta, e.name))]).sort();
}

async function armar(entrada) {
  const negocio = validarNegocio(entrada.negocio);
  const destino = texto(entrada.carpeta_salida);
  exigir(destino, 'Falta "carpeta_salida".');
  const carpeta = rutaLocal(destino, 'La carpeta de salida');
  mkdirSync(carpeta, { recursive: true });

  const fotos = [];
  for (let i = 0; i < negocio.productos.length; i++) fotos.push(await traerFoto(negocio.productos[i].foto, carpeta, i));

  escribirArchivo(join(carpeta, 'index.html'), htmlPagina(negocio, fotos), 'La página');

  const aviso = await imagenParaCompartir(negocio, join(carpeta, 'og.png'));
  return { carpeta, archivos: listar(carpeta), ...(aviso ? { aviso } : {}) };
}

// La imagen para compartir (og.png) con Chrome. El 11-dic este paso se trabó dos veces, 25 min en una prueba y
// 180 s en una simulada (entregas/nucleo-r9.md, sección 6); no se sabe por qué. Por eso tiene su propio tope y
// Chrome se cierra siempre. Si se pasa del tope, se intenta una vez más con un Chrome nuevo; si vuelve a pasarse,
// la página queda sin og.png y la salida lo dice en "aviso". No se esconde: index.html sigue pidiendo og.png, así
// que comprobar marca «Vista previa al compartir» en fallo y el revisor lo ve. Otro error (sin Chrome) falla como antes.
const TOPE_OG_MS = Number(process.env.CUADRILLA_TOPE_OG_MS) || 30000; // la variable es solo para las pruebas
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function imagenParaCompartir(negocio, ruta) {
  for (let intento = 1; intento <= 2; intento++) {
    let navegador = null, vencido = false, reloj;
    const abriendo = abrirChrome();
    const trabajo = (async () => {
      navegador = await abriendo;
      const pagina = await navegador.newPage({ viewport: { width: 1200, height: 630 } });
      await pagina.setContent(htmlOg(negocio), { waitUntil: 'load' });
      const png = await pagina.screenshot();
      if (!vencido) escribirArchivo(ruta, png, 'La imagen para compartir');
    })();
    const tope = new Promise((_, no) => { reloj = setTimeout(() => { vencido = true; no(new TopeOg()); }, TOPE_OG_MS); });
    try {
      await Promise.race([trabajo, tope]);
      return null;
    } catch (e) {
      if (!(e instanceof TopeOg)) throw e;
    } finally {
      clearTimeout(reloj);
      trabajo.catch(() => {}); // si siguió después del tope, su error ya no importa
      // close() con 5 s; si Chrome ni así responde, o si ni terminó de abrir, Playwright lo mata con SIGKILL cuando
      // esta herramienta termina (su manejador de 'exit'), y si la herramienta se traba, el núcleo corta todo su árbol.
      if (navegador) await Promise.race([navegador.close().catch(() => {}), espera(5000)]);
      else abriendo.then((b) => b.close().catch(() => {}), () => {});
    }
  }
  return `No pude hacer la imagen para compartir (og.png): Chrome no respondió en ${TOPE_OG_MS / 1000} s, dos veces. ` +
    'La página está armada, pero al compartir el enlace no se vería su imagen. Vuelve a armar la página para intentarlo otra vez.';
}

class TopeOg extends Error {}

correr(armar);
