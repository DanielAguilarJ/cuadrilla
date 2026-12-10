// Piezas compartidas por las herramientas de Cuadrilla.
// Contrato: cada herramienta lee JSON por stdin y escribe JSON por stdout.
// Exit 0 si salió bien; exit 1 con {"error": "..."} si falló.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

// Corre una herramienta: lee, ejecuta y escribe el resultado con el formato del contrato.
export async function correr(fn) {
  try {
    const entrada = await leerEntrada();
    const salida = await fn(entrada);
    // Esperar a que stdout se vacíe antes de salir: con una tubería, process.exit puede cortar el JSON.
    process.stdout.write(JSON.stringify(salida, null, 2) + '\n', () => process.exit(0));
  } catch (e) {
    process.stdout.write(JSON.stringify({ error: e?.message || String(e) }) + '\n', () => process.exit(1));
  }
}

export function exigir(cond, mensaje) {
  if (!cond) throw new Error(mensaje);
}

export function texto(v) {
  return typeof v === 'string' ? v.trim() : '';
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
    const bruto = String(p.precio ?? '').replace(/[$,\s]/g, '');
    exigir(bruto, `Al producto "${p.nombre}" le falta el precio.`); // sin esto, un precio vacío salía como $0
    const precio = Number(bruto);
    exigir(Number.isFinite(precio) && precio >= 0, `El precio del producto "${p.nombre}" no es un número.`);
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

export function precioTexto(p) {
  return '$' + (Number.isInteger(p) ? String(p) : p.toFixed(2));
}

export function mensajePedido(negocio, producto) {
  if (negocio.tipo === 'servicio') {
    if (!producto) return `Hola, ${negocio.nombre}. Quiero agendar una cita.`;
    return `Hola, ${negocio.nombre}. Quiero agendar una cita para: ${producto.nombre} (${precioTexto(producto.precio)}). ¿Qué días y horarios tienen libres?`;
  }
  if (!producto) return `Hola, ${negocio.nombre}. Quiero hacer un pedido.`;
  return `Hola, ${negocio.nombre}. Quiero pedir: ${producto.nombre} (${precioTexto(producto.precio)}). ¿Cuántos tienen disponibles?`;
}

export function enlaceWhatsapp(numero, mensaje) {
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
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
