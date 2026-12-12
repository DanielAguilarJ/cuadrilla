// posts: imágenes PNG de 1080x1080 para redes, cada una con su texto listo para copiar.
// Entrada: {"negocio", "url", "carpeta_salida", "cantidad"}  Salida: {"posts": [{"png", "texto"}], "portada_productos"}
// Qué productos lleva cada texto lo decide productosDelPost (lib/comun.mjs), la misma regla con la que comprobar los
// revisa. 1: presentación, con el número de WhatsApp en grande. 2: la lista con precios. 3: horario y dónde, si la
// persona los dio, sin QR; si no, ya es el primer producto. Después, un producto por post.
// Nada se dibuja como botón: un post no se puede tocar (r5-plan-ux, b12). Sin emojis.
// Sin papel picado ni filete doble (r8-impeccable P-F1 y P-F3): el papel picado va solo en el cartel, que sí es papel.
import { mkdirSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import {
  correr, exigir, texto, validarNegocio, esc, precioTexto, precioDe, conChrome, palabras, rutaLocal, leerArchivo, escribirArchivo,
  paleta, numeroLegible, identidad, selloCss, formaSello, adornoCss, sello, productosDelPost, postDeLugar, escHora, barrio,
} from '../lib/comun.mjs';

const ICONO_MAPA = `<svg aria-hidden="true" viewBox="0 0 24 24" width="40" height="40"><path fill="none" stroke="currentColor" stroke-width="1.8" d="M12 21s-6.5-6.6-6.5-11.5a6.5 6.5 0 0 1 13 0C18.5 14.4 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;

const TIPOS = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function fotoDatos(ruta) {
  if (!ruta || /^https?:/i.test(ruta)) return ''; // shortcut: solo fotos locales; las remotas las baja armar_pagina.
  const r = rutaLocal(ruta, 'La foto');
  const tipo = TIPOS[extname(r).toLowerCase()];
  if (!tipo || !existsSync(r)) return '';
  return `data:${tipo};base64,${leerArchivo(ruta, 'La foto').toString('base64')}`;
}

function base(p, fondo) {
  return `*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1080px;overflow:hidden}
body{font-family:${p.letra};color:${p.tinta};background:${fondo};display:flex;flex-direction:column}
.c{flex:1;display:flex;flex-direction:column;padding:96px 96px 84px;min-height:0}
.t{font-family:${p.titulo};font-weight:${p.pesoTitulo}}
.chico{font-size:28px;color:${p.suave}}
.url{font-size:28px;font-weight:600;color:${p.suave}}`;
}

// Más chico cuanto más larga la palabra más larga, para que el nombre no se corte ni deje una sílaba sola.
function tamNombre(nombre, grande) {
  const largo = Math.max(...nombre.split(/\s+/).map((x) => x.length), Math.ceil(nombre.length / 2));
  return Math.round(largo > 16 ? grande * 0.62 : largo > 11 ? grande * 0.8 : grande);
}

// La presentación lleva solo lo que la persona dio: nombre, eslogan, descripción y su barrio (copiado de su dirección).
// r8-impeccable P-F1: sobre el color pleno de su paleta (campo) y sin filete. P-F7: todo va junto y centrado en el
// cuadro, así que con poco texto no queda un hueco entre el eslogan y el barrio («safe»: si no cabe, se pega arriba).
function diseñoPresentacion(n, url) {
  const p = paleta(n);
  const w = palabras(n);
  const lugar = barrio(n.direccion);
  return `<style>${base(p, p.campo)}
body,.chico,.url{color:${p.sobreCampo}}
.c{justify-content:safe center}
h1{font-size:${tamNombre(n.nombre, 150)}px;line-height:.96;letter-spacing:-.012em;text-wrap:balance}
.es{font-family:${p.titulo};font-style:italic;font-size:50px;line-height:1.18;margin-top:34px;text-wrap:balance}
.d{font-size:34px;line-height:1.36;margin-top:26px;max-width:860px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.lugar{margin-top:34px;display:flex;align-items:center;gap:14px;font-size:38px;font-weight:600}
.lugar svg{flex:none}
.abajo{margin-top:56px;border-top:2px solid ${p.sobreCampo};padding-top:30px}
.numero{font-size:76px;font-weight:800;letter-spacing:.01em;font-variant-numeric:tabular-nums;line-height:1.1;margin-top:6px}
.solo .abajo{margin-top:84px}
${selloCss('sello', p, { tam: 96, forma: formaSello(identidad(n)), fondo: p.sobreCampo, tinta: p.campo })}
.sello{margin-bottom:36px}</style>
<div class="c${n.eslogan || n.descripcion || lugar ? '' : ' solo'}"><div class="arriba">${sello('sello', n)}<h1 class="t">${esc(n.nombre)}</h1>${n.eslogan ? `<p class="es">${esc(n.eslogan)}</p>` : ''}${n.descripcion ? `<p class="d">${esc(n.descripcion)}</p>` : ''}
${lugar ? `<p class="lugar">${ICONO_MAPA}<span>${esc(lugar)}</span></p>` : ''}</div><div class="abajo"><p class="chico">${w.marca}</p><p class="numero">${esc(numeroLegible(n.whatsapp))}</p><p class="url">${esc(url)}</p></div></div>`;
}

function diseñoLista(n, url) {
  const p = paleta(n);
  const w = palabras(n);
  const lista = productosDelPost(n, 1);
  // Con 1 a 3 productos la lista va más grande, para que el post no se vea vacío (el revisor pide 4 % de dibujo).
  const fila = lista.length > 4 ? 36 : lista.length > 3 ? 42 : 54;
  return `<style>${base(p, p.fondo)}
.marca{font-family:${p.titulo};font-weight:${p.pesoTitulo};font-size:34px}
.cabeza{margin:-96px -96px 0;padding:76px 96px 40px;background:${p.campo};color:${p.sobreCampo}}
${adornoCss('.cabeza', p, identidad(n).adorno, 22)}
.marca{display:flex;align-items:center;gap:18px}
${selloCss('sello', p, { tam: 58, forma: formaSello(identidad(n)), fondo: p.sobreCampo, tinta: p.campo })}
h2{font-size:100px;line-height:1;margin-top:12px}
ul{list-style:none;margin-top:${identidad(n).adorno === 'recto' ? 36 : 54}px}
li{display:flex;align-items:baseline;gap:18px;padding:${lista.length > 4 ? 20 : lista.length > 3 ? 26 : 32}px 0;border-bottom:2px solid ${p.linea};font-size:${fila}px;line-height:1.2}
li span{min-width:0}
li small{font-size:${fila - 10}px;color:${p.suave};font-weight:600;white-space:nowrap}
li i{flex:1}
li b{color:${p.precio};font-size:${fila + 4}px;font-variant-numeric:tabular-nums;white-space:nowrap}
.pie{margin-top:auto;padding-top:26px}</style>
<div class="c"><div class="cabeza"><p class="marca">${sello('sello', n)}<span>${esc(n.nombre)}</span></p><h2 class="t">${w.tituloLista}</h2></div>
<ul>${lista.map((x) => `<li><span>${esc(x.nombre)}${n.tipo === 'servicio' && x.duracion ? ` <small>${esc(x.duracion)}</small>` : ''}</span><i></i><b>${esc(precioDe(x))}</b></li>`).join('')}</ul>
<div class="pie"><p class="chico">${w.llamado}</p><p class="url">${esc(url)}</p></div></div>`;
}

// Colores al revés (fondo de tinta) para que el tercero no se parezca a los otros dos. Solo se hace si la persona dio
// horario o dirección (postDeLugar). Sin QR (r6-paginas 4): quien ve el post lo ve en el mismo celular con el que
// tendría que escanearlo; el QR va en el cartel. Abajo, el número en grande.
function diseñoDonde(n, url) {
  const p = paleta(n);
  const w = palabras(n);
  const datos = [];
  if (n.horario) datos.push(`<div><p class="et">Horario</p><p class="dato">${escHora(n.horario)}</p></div>`);
  if (n.direccion) datos.push(`<div><p class="et">Dónde estamos</p><p class="dato">${esc(n.direccion)}</p></div>`);
  return `<style>${base(p, p.tinta)}
body{color:${p.hoja}}
.marca{font-family:${p.titulo};font-weight:${p.pesoTitulo};font-size:40px}
.marca{display:flex;align-items:center;gap:18px}
${selloCss('sello', p, { tam: 62, forma: formaSello(identidad(n)), fondo: p.hoja, tinta: p.tinta })}
.datos{display:grid;gap:40px;margin-top:56px}
.et{font-size:28px;color:${p.hoja};opacity:.78}
.dato{font-family:${p.titulo};font-weight:${p.pesoTitulo};font-size:${datos.length > 1 ? 54 : 66}px;line-height:1.12;margin-top:8px;text-wrap:balance}
.abajo{margin-top:auto;border-top:2px solid ${p.hoja};padding-top:28px}
.abajo .et{opacity:.78}
.numero{font-size:80px;font-weight:800;letter-spacing:.01em;font-variant-numeric:tabular-nums;line-height:1.1;margin-top:4px}
.abajo b{display:block;font-size:28px;font-weight:600;opacity:.86;word-break:break-all}</style>
<div class="c"><p class="marca">${sello('sello', n)}<span>${esc(n.nombre)}</span></p><div class="datos">${datos.join('')}</div>
<div class="abajo"><p class="et">${w.marca}</p><p class="numero">${esc(numeroLegible(n.whatsapp))}</p><b>${esc(url)}</b></div></div>`;
}

function diseñoProducto(n, url, x) {
  const p = paleta(n);
  const w = palabras(n);
  const foto = fotoDatos(x.foto);
  const dur = n.tipo === 'servicio' && x.duracion;
  return `<style>${base(p, p.hoja)}
.marca{font-family:${p.titulo};font-weight:${p.pesoTitulo};font-size:34px}
.marca{display:flex;align-items:center;gap:16px}
${selloCss('sello', p, { tam: 56, forma: formaSello(identidad(n)), fondo: p.campo, tinta: p.sobreCampo })}
.f{width:100%;height:400px;object-fit:cover;border-radius:16px;margin-top:30px}
h2{font-size:${foto ? 80 : tamNombre(x.nombre, 120)}px;line-height:1.02;margin-top:${foto ? 30 : 'auto'};text-wrap:balance}
.precio{font-weight:800;color:${p.precio};font-size:${foto ? 84 : 150}px;line-height:1;margin-top:22px;font-variant-numeric:tabular-nums}
.precio small{font-size:.45em}
.dur{font-size:40px;font-weight:700;color:${p.suave};margin-top:14px}
.d{font-size:34px;color:${p.suave};margin-top:14px;line-height:1.3}
.pie{margin-top:auto;padding-top:26px;border-top:2px solid ${p.tinta}}</style>
<div class="c"><p class="marca">${sello('sello', n)}<span>${esc(n.nombre)}</span></p>
${foto ? `<img class="f" src="${foto}" alt="">` : ''}
<h2 class="t">${esc(x.nombre)}</h2><p class="precio">${x.desde ? '<small>Desde</small> ' : ''}${esc(precioTexto(x.precio))}</p>${dur ? `<p class="dur">Dura ${esc(x.duracion)}</p>` : ''}${x.descripcion ? `<p class="d">${esc(x.descripcion)}</p>` : ''}
<div class="pie" style="${foto ? '' : 'margin-top:60px'}"><p class="chico">${w.llamado}</p><p class="url">${esc(url)}</p></div></div>`;
}

function etiqueta(nombre) {
  return '#' + nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '');
}

const punto = (s) => (/[.!?…]$/.test(s) ? s : s + '.');

// Los textos solo dicen lo que la persona dio y cómo pedir. Cada producto se escribe «Nombre: $25» (en servicio,
// «Nombre (45 min): $180»), que es como comprobar los busca.
function textos(n, url, extra) {
  const servicio = n.tipo === 'servicio';
  // r6-paginas 7: solo el hashtag del nombre. En un estado de WhatsApp o en Facebook los demás no sirven y se ven a
  // plantilla de redes; negocio.etiquetas se sigue aceptando (el contrato no cambia) y ya no se usa.
  void extra;
  const tags = etiqueta(n.nombre).length > 1 ? etiqueta(n.nombre) : '';
  const linea = (x) => `${x.nombre}${servicio && x.duracion ? ` (${x.duracion})` : ''}: ${precioDe(x, false)}`;
  const como = servicio ? 'Agenda tu cita por WhatsApp' : 'Haz tu pedido por WhatsApp';
  const presentacion = punto(`${n.nombre}${n.eslogan ? `: ${n.eslogan}` : ''}`);
  const datos = [n.horario && `Horario: ${n.horario}`, n.direccion && `Dónde estamos: ${n.direccion}`].filter(Boolean).join('\n');
  return {
    presentacion: `${presentacion}\n${n.descripcion ? punto(n.descripcion) + '\n' : ''}${barrio(n.direccion) ? `Estamos en ${barrio(n.direccion)}.\n` : ''}${como} al ${numeroLegible(n.whatsapp)} o desde nuestra página: ${url}\n\n${tags}`,
    lista: `${servicio ? 'Servicios y precios' : 'Menú'} de ${n.nombre}:\n${productosDelPost(n, 1).map((x) => `• ${linea(x)}`).join('\n')}\n\n${como} desde nuestra página: ${url}\n\n${tags}`,
    donde: `${datos ? datos + '\n' : ''}${como} desde nuestra página: ${url}\n\n${tags}`,
    producto: (x) => `${linea(x)}.${x.descripcion ? ' ' + punto(x.descripcion) : ''}\n${servicio ? 'Agenda tu cita por WhatsApp' : 'Pídelo por WhatsApp'} desde nuestra página: ${url}\n\n${tags}`,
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
  // Campo opcional agregado al contrato: negocio.etiquetas = ["Tamales", "CDMX"] para los hashtags.
  const extra = Array.isArray(entrada.negocio?.etiquetas) ? entrada.negocio.etiquetas.filter((e) => typeof e === 'string').slice(0, 6) : [];
  const t = textos(negocio, url, extra);
  const pieza = (i) => {
    if (i === 0) return { html: diseñoPresentacion(negocio, urlCorta), texto: t.presentacion };
    if (i === 1) return { html: diseñoLista(negocio, urlCorta), texto: t.lista };
    if (i === 2 && postDeLugar(negocio)) return { html: diseñoDonde(negocio, urlCorta), texto: t.donde };
    const [x] = productosDelPost(negocio, i); // un producto por post; si hay más posts que productos, se repiten en orden
    return { html: diseñoProducto(negocio, urlCorta, x), texto: t.producto(x) };
  };

  // Cada paso con Chrome tiene su tope (conChrome): un Chrome trabado ya no cuelga el encargo.
  const posts = await conChrome('Los posts', async (navegador, paso) => {
    const lista = [];
    const pagina = await paso(navegador.newPage({ viewport: { width: 1080, height: 1080 }, deviceScaleFactor: 1 }));
    for (let i = 0; i < cantidad; i++) {
      const { html, texto: txt } = pieza(i);
      await paso(pagina.setContent(`<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body>${html}</body></html>`, { waitUntil: 'load' }));
      const png = join(carpeta, `post-${i + 1}.png`);
      escribirArchivo(png, await paso(pagina.screenshot()), `La imagen del post ${i + 1}`);
      escribirArchivo(join(carpeta, `post-${i + 1}.txt`), txt + '\n', `El texto del post ${i + 1}`);
      lista.push({ png, texto: txt });
    }
    return lista;
  });
  // portada_productos queda en la salida por el contrato: la presentación ya no lleva lista de productos, así que es 0.
  return { posts, portada_productos: 0 };
});
