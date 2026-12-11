// Piezas compartidas por las herramientas de Cuadrilla.
// Contrato: cada herramienta lee JSON por stdin y escribe JSON por stdout.
// Exit 0 si salió bien; exit 1 con {"error": "..."} si falló.
import { readFileSync, writeFileSync, existsSync, realpathSync, openSync, closeSync, constants } from 'node:fs';
import { basename, delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function leerEntrada() {
  const trozos = [];
  for await (const t of process.stdin) trozos.push(t);
  const texto = Buffer.concat(trozos).toString('utf8').trim();
  if (!texto) throw new Error('No llegó ninguna entrada por stdin (se esperaba JSON).');
  try {
    return JSON.parse(texto);
  } catch {
    throw new Error('La entrada no es JSON válido.');
  }
}

// Escribe el JSON y deja que el proceso termine solo con su código. No llama a process.exit() al vaciar stdout:
// en Node 24.7 eso a veces termina en SIGSEGV con el JSON ya escrito (medido: 9 de 60 veces; sin la llamada, 0 de 60),
// y quien llama ve un fallo que no hubo. Si algo queda abierto (un socket keep-alive), el respaldo cierra a los 5 s.
function terminar(json, codigo) {
  process.exitCode = codigo;
  process.stdout.write(json + '\n', () => setTimeout(() => process.exit(), 5000).unref());
}

// Corre una herramienta: lee, ejecuta y escribe el resultado con el formato del contrato.
export async function correr(fn) {
  try {
    const entrada = await leerEntrada();
    const salida = await fn(entrada);
    terminar(JSON.stringify(salida, null, 2), 0);
  } catch (e) {
    terminar(JSON.stringify({ error: e?.message || String(e) }), 1);
  }
}

export function exigir(cond, mensaje) {
  if (!cond) throw new Error(mensaje);
}

export function texto(v) {
  return typeof v === 'string' ? v.trim() : '';
}

// B1, rutas locales: con CUADRILLA_RAIZ_ARCHIVOS (el núcleo pone ahí la carpeta de los encargos), cada
// ruta de entrada o de salida debe quedar dentro, también después de seguir enlaces simbólicos. Va en
// el entorno y no en el JSON, para que ningún agente la cambie. Devuelve la ruta real, que es la que se usa.
// shortcut: sin la variable no se limita nada (pruebas a mano y la App instalada antes de nucleo r3);
// exigirla cuando ya no quede instalada una App que no la ponga.
export function rutaLocal(ruta, que = 'La ruta') {
  const r = resolve(ruta);
  const raices = (process.env.CUADRILLA_RAIZ_ARCHIVOS || '').split(delimiter).filter(Boolean);
  if (!raices.length) return r;
  let base = r;
  const resto = [];
  while (!existsSync(base) && dirname(base) !== base) { resto.unshift(basename(base)); base = dirname(base); }
  const real = join(realpathSync(base), ...resto);
  const dentro = raices.some((raiz) => {
    let x;
    try { x = realpathSync(resolve(raiz)); } catch { return false; }
    return real === x || real.startsWith(x + sep);
  });
  exigir(dentro, `${que} (${ruta}) está fuera de la carpeta de los encargos.`);
  return real;
}

// M-4 (revision/r5-codigo.md): cada archivo que una herramienta lee o escribe se revisa justo antes de abrirlo,
// también los derivados (index.html, og.png, cartel.png, post-N.*), y se abre sin seguir un enlace simbólico en el
// último componente (O_NOFOLLOW). Un enlace roto pasa por rutaLocal como si no existiera; aquí se rechaza.
// shortcut: las carpetas de en medio se revisan con rutaLocal un instante antes de abrir, no se abren con O_NOFOLLOW;
// basta mientras nadie más que el núcleo escriba en la carpeta de los encargos.
function abrirSinEnlace(ruta, banderas, que, original) {
  try {
    return openSync(ruta, banderas | constants.O_NOFOLLOW, 0o644);
  } catch (e) {
    if (e.code === 'ELOOP' || e.code === 'EMLINK') throw new Error(`${que} (${original}) es un enlace simbólico; no lo sigo.`);
    throw e;
  }
}

export function escribirArchivo(ruta, datos, que = 'El archivo') {
  const r = rutaLocal(ruta, que);
  const fd = abrirSinEnlace(r, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC, que, ruta);
  try { writeFileSync(fd, datos); } finally { closeSync(fd); }
  return r;
}

export function leerArchivo(ruta, que = 'El archivo') {
  const r = rutaLocal(ruta, que);
  const fd = abrirSinEnlace(r, constants.O_RDONLY, que, ruta);
  try { return readFileSync(fd); } finally { closeSync(fd); }
}

// Tipos de negocio. "comida" es el de siempre y vale por omisión; "servicio" es para negocios con cita
// (estética, barbería, uñas, consultorio). Cada tipo cambia solo palabras, nunca la forma de los datos.
export const TIPOS_NEGOCIO = ['comida', 'servicio'];

export const PALABRAS = {
  comida: {
    marca: 'Pedidos por WhatsApp',
    boton: 'Pedir por WhatsApp',
    pastilla: 'Pide por WhatsApp',
    verLista: 'Ver el menú',
    ancla: 'menu',
    seccion: 'Menú',
    subSeccion: 'Elige lo que se te antoje y mándanos tu pedido por WhatsApp.',
    destacados: 'Lo más pedido',
    subVisitanos: 'También puedes pasar por tu pedido.',
    descripcionMeta: (nombre) => `Pide a ${nombre} por WhatsApp.`,
    llamadoCartel: 'Escanea y haz tu pedido',
    tituloLista: 'Nuestro menú',
    tituloPasos: 'Así de fácil pides',
    pasos: ['Escanea el código o entra a la página', 'Elige lo que se te antoje', 'Toca «Pedir por WhatsApp»'],
    cosas: 'productos',
    mensaje: 'pedido',
    pedidos: 'los pedidos',
  },
  servicio: {
    marca: 'Citas por WhatsApp',
    boton: 'Agenda por WhatsApp',
    pastilla: 'Agenda por WhatsApp',
    verLista: 'Ver los servicios',
    ancla: 'servicios',
    seccion: 'Servicios',
    subSeccion: 'Elige tu servicio y agenda tu cita por WhatsApp.',
    destacados: 'Servicios y precios',
    subVisitanos: 'Aquí te atendemos, con cita para que no esperes.',
    descripcionMeta: (nombre) => `Agenda tu cita en ${nombre} por WhatsApp.`,
    llamadoCartel: 'Escanea y agenda tu cita',
    tituloLista: 'Nuestros servicios',
    tituloPasos: 'Así de fácil agendas',
    pasos: ['Escanea el código o entra a la página', 'Elige tu servicio', 'Toca «Agenda por WhatsApp»'],
    cosas: 'servicios',
    mensaje: 'cita',
    pedidos: 'las citas',
  },
};

export function palabras(negocio) {
  return PALABRAS[negocio.tipo] || PALABRAS.comida;
}

// Revisa el negocio que llega del agente y devuelve una copia limpia.
export function validarNegocio(n) {
  exigir(n && typeof n === 'object', 'Falta "negocio".');
  const nombre = texto(n.nombre);
  exigir(nombre, 'Falta negocio.nombre.');
  const tipo = n.tipo == null || n.tipo === '' ? 'comida' : String(n.tipo).trim().toLowerCase();
  exigir(TIPOS_NEGOCIO.includes(tipo), `negocio.tipo debe ser "comida" o "servicio" (o no venir, y entonces es comida); llegó "${n.tipo}".`);
  exigir(Array.isArray(n.productos) && n.productos.length > 0, 'negocio.productos debe traer al menos un producto.');
  exigir(n.productos.length <= 40, 'negocio.productos trae más de 40 productos.');
  const productos = n.productos.map((p, i) => {
    exigir(p && texto(p.nombre), `Al producto ${i + 1} le falta el nombre.`);
    const { precio, resultado } = leerPrecio(p.precio);
    exigir(resultado !== 'ambiguo', `El precio de "${p.nombre}" («${String(p.precio).slice(0, 40)}») no es un solo precio claro.`);
    exigir(resultado === 'ok', `Al producto "${p.nombre}" le falta el precio.`); // vacío o $0 no es un precio
    // duracion: texto corto como «45 min». Si llega un número, son minutos.
    const duracion = typeof p.duracion === 'number' && Number.isFinite(p.duracion) ? `${p.duracion} min` : texto(p.duracion);
    exigir(duracion.length <= 30, `La duración de "${p.nombre}" es muy larga: usa un texto corto, como «45 min».`);
    return { nombre: texto(p.nombre), precio, descripcion: texto(p.descripcion), foto: texto(p.foto), duracion };
  });
  return {
    tipo,
    nombre,
    eslogan: texto(n.eslogan),
    descripcion: texto(n.descripcion),
    productos,
    whatsapp: numeroWhatsapp(n.whatsapp),
    direccion: texto(n.direccion),
    horario: texto(n.horario),
  };
}

// Deja solo dígitos con lada de país. Un número de 10 dígitos se toma como de México (52).
export function numeroWhatsapp(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  exigir(d, 'Falta negocio.whatsapp.');
  const n = d.length === 10 ? '52' + d : d;
  exigir(n.length >= 11 && n.length <= 15, `El WhatsApp "${v}" no parece un número con lada (10 dígitos en México o 11 a 15 con lada de país).`);
  return n;
}

// M-2 (revision/r5-codigo.md): el mismo parser estricto que app/backend/validar.py (leer_precio), con los casos de
// app/pruebas/vectores-precio.json. Con una sola clase de separador, tres cifras después son miles y una o dos son
// decimales; con coma y punto, el último es el decimal y los grupos de antes son de tres. Más de un número o
// cualquier otra forma es «ambiguo». Devuelve {precio, resultado}: precio con dos decimales y «ok», o null con
// «falta» (sin precio, 0 o menos) o «ambiguo».
const NUMERO_PRECIO = /\d[\d.,]*\d|\d/g;

function decimalDe(t) {
  const seps = [...t].filter((c) => c === ',' || c === '.');
  if (!seps.length) return t;
  if (new Set(seps).size === 2) {
    const [miles, dec] = t.lastIndexOf('.') > t.lastIndexOf(',') ? [',', '.'] : ['.', ','];
    if (t.split(dec).length !== 2) return null;
    const [entero, centavos] = t.split(dec);
    const grupos = entero.split(miles);
    if (centavos.length < 1 || centavos.length > 2 || grupos[0].length < 1 || grupos[0].length > 3 || grupos.slice(1).some((g) => g.length !== 3)) return null;
    return grupos.join('') + '.' + centavos;
  }
  const grupos = t.split(seps[0]);
  if (grupos.length === 2 && grupos[1].length >= 1 && grupos[1].length <= 2) return grupos[0] + '.' + grupos[1]; // «25,5», «25.50»
  if (grupos[0].length >= 1 && grupos[0].length <= 3 && grupos.slice(1).every((g) => g.length === 3)) return grupos.join(''); // «1,250»
  return null;
}

export function leerPrecio(valor) {
  let n;
  if (typeof valor === 'number') n = valor;
  else if (typeof valor === 'string') {
    const numeros = valor.match(NUMERO_PRECIO) || [];
    if (!numeros.length) return { precio: null, resultado: 'falta' };
    if (numeros.length > 1) return { precio: null, resultado: 'ambiguo' };
    const d = decimalDe(numeros[0]);
    if (d === null) return { precio: null, resultado: 'ambiguo' };
    n = Number(d);
  } else return { precio: null, resultado: 'falta' };
  if (!Number.isFinite(n) || n <= 0) return { precio: null, resultado: 'falta' };
  return { precio: Math.round(n * 100) / 100, resultado: 'ok' };
}

// «$25», «$25.50», «$1,250»: con coma de miles, como se escribe en México, y que leerPrecio lee igual.
export function precioTexto(p) {
  const [entero, centavos] = p.toFixed(2).split('.');
  const conMiles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return '$' + (Number.isInteger(p) ? conMiles : `${conMiles}.${centavos}`);
}

export function mensajePedido(negocio, producto) {
  if (negocio.tipo === 'servicio') {
    if (!producto) return `Hola, ${negocio.nombre}. Quiero agendar una cita.`;
    return `Hola, ${negocio.nombre}. Quiero agendar una cita para: ${producto.nombre} (${precioTexto(producto.precio)}). ¿Qué días y horarios tienen libres?`;
  }
  if (!producto) return `Hola, ${negocio.nombre}. Quiero hacer un pedido.`;
  return `Hola, ${negocio.nombre}. Quiero pedir: ${producto.nombre} (${precioTexto(producto.precio)}). ¿Cuántos tienen disponibles?`;
}

// Los productos que el TEXTO del post i (desde 0) lleva con su precio. posts arma los textos con esta regla y
// comprobar la usa para revisarlos (M-3): 1 presentación y 3 cómo pedir, sin precios; 2 la lista; del 4 en adelante,
// un producto cada uno, y si hay más posts que productos se repiten en orden.
export function productosDelPost(n, i) {
  if (i === 1) return n.productos.slice(0, 6);
  if (i >= 3) return [n.productos[(i - 3) % n.productos.length]];
  return [];
}

export function enlaceWhatsapp(numero, mensaje) {
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
}

// Direcciones que las herramientas abren por su cuenta (la página que revisa comprobar, su og:image, la foto que baja
// armar_pagina): solo https y solo internet pública. CUADRILLA_PERMITIR_RED_LOCAL=1 acepta http y la red local; es
// solo para las pruebas, que sirven las páginas desde 127.0.0.1. Va en una variable de entorno y no en la entrada JSON
// para que ningún agente pueda encenderla.
export function permitirRedLocal() {
  return process.env.CUADRILLA_PERMITIR_RED_LOCAL === '1';
}

// Revisa la forma de la dirección sin tocar la red. Devuelve el URL.
export function exigirUrl(url, que) {
  let u = null;
  try { u = new URL(url); } catch { /* abajo */ }
  exigir(u && /^https?:$/.test(u.protocol) && !/\s/.test(url), `${que} «${url}» no es una dirección http(s):// válida.`);
  exigir(u.protocol === 'https:' || permitirRedLocal(), `${que} «${url}» debe empezar con https://.`);
  return u;
}

const RED_LOCAL = new BlockList();
for (const [red, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) RED_LOCAL.addSubnet(red, bits, 'ipv4');
for (const [red, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) RED_LOCAL.addSubnet(red, bits, 'ipv6');

export function esRedLocal(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); // IPv4 escrita como IPv6
  if (v4) return RED_LOCAL.check(v4[1], 'ipv4');
  return RED_LOCAL.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

// fetch que revisa la dirección y cada redirección antes de pedirla: https y fuera de la red local (loopback, redes
// privadas, link-local con los metadatos de la nube, IPv6 local). Devuelve {respuesta, url} con la dirección final.
// shortcut: revisa el DNS antes de pedir y no fija la IP revisada; un DNS que cambie entre la revisión y la petición
// podría colarse. Si algún día estas herramientas atienden a desconocidos, conectar a la IP ya revisada.
export async function traerPublica(url, opciones = {}, que = 'La dirección') {
  let actual = url;
  for (let salto = 0; salto <= 5; salto++) {
    const u = exigirUrl(actual, salto ? `${que} redirigió a` : que);
    if (!permitirRedLocal()) {
      const host = u.hostname.replace(/^\[|\]$/g, '');
      const ips = isIP(host) ? [host] : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
      const local = ips.find(esRedLocal);
      exigir(!local, `${que} «${actual}» apunta a la red local (${local}); solo se aceptan direcciones públicas de internet.`);
    }
    const respuesta = await fetch(actual, { ...opciones, redirect: 'manual' });
    const destino = respuesta.headers.get('location');
    if (respuesta.status >= 300 && respuesta.status < 400 && destino) {
      actual = new URL(destino, actual).href;
      continue;
    }
    return { respuesta, url: actual };
  }
  throw new Error(`${que} «${url}» redirige más de 5 veces.`);
}

export function enlaceMapa(direccion) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}`;
}

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Nombre de sitio de Cloudflare Pages: minúsculas, dígitos y guiones, siempre con prefijo cuadrilla-.
export function nombreSitio(v) {
  let s = String(v ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  exigir(s, 'Falta "nombre_sitio".');
  if (!s.startsWith('cuadrilla-')) s = 'cuadrilla-' + s;
  s = s.slice(0, 58).replace(/-$/, '');
  exigir(s.length > 'cuadrilla-'.length, 'El nombre del sitio quedó vacío después del prefijo cuadrilla-.');
  return s;
}

// Lee ancho y alto de un PNG desde su cabecera IHDR.
export function tamanoPng(ruta) {
  const b = readFileSync(ruta);
  exigir(b.length > 24 && b.toString('latin1', 1, 4) === 'PNG', `${ruta} no es un PNG.`);
  return { ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20) };
}

// Paleta y tipografía comunes a página, cartel y posts (fuentes del sistema, sin terceros).
export const ESTILO = {
  masa: '#F6E7C1',
  papel: '#FFF9EC',
  chile: '#B3261E',
  hoja: '#2F5D3A',
  tinta: '#2A1A12',
  suave: '#6B5444',
  serif: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif`,
  sans: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`,
};

// Abre el Chrome instalado (sin bajar navegadores). Siempre cerrar con navegador.close().
export async function abrirChrome() {
  const { chromium } = await import('playwright-core');
  const opciones = { headless: true };
  if (process.env.CUADRILLA_CHROME) opciones.executablePath = process.env.CUADRILLA_CHROME;
  else opciones.channel = 'chrome';
  try {
    return await chromium.launch(opciones);
  } catch (e) {
    throw new Error('No pude abrir Google Chrome. Instálalo o pon su ruta en CUADRILLA_CHROME. Detalle: ' + String(e.message).split('\n')[0]);
  }
}
