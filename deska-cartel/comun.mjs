// Copia de funciones puras de herramientas/lib/comun.mjs, sin cambiar una letra: ese archivo importa node:fs,
// node:dns y node:net y no carga en un panel. deska-cartel/test/comun.test.mjs falla si dejan de ser iguales.
// Para volver a copiarlas, deska-cartel/test/extraer.mjs saca cada una con su texto exacto.

export function exigir(cond, mensaje) {
  if (!cond) throw new Error(mensaje);
}

export function texto(v) {
  return typeof v === 'string' ? v.trim() : '';
}

export const TIPOS_NEGOCIO = ['comida', 'servicio'];

export const PALABRAS = {
  comida: {
    marca: 'Pedidos por WhatsApp',
    boton: 'Pedir por WhatsApp',
    pedir: 'Pedir',
    ancla: 'menu',
    seccion: 'Menú',
    indicacion: 'Toca «Pedir» y se abre WhatsApp con tu pedido ya escrito; solo pones cuántos.',
    descripcionMeta: (nombre, lugar) => `Menú y precios de ${nombre}${lugar ? `, en ${lugar}` : ''}. Pedidos por WhatsApp.`,
    llamadoCartel: 'Escanea para pedir',
    tituloLista: 'Menú',
    llamado: 'Pide por WhatsApp desde la página',
    cosas: 'productos',
    cosa: 'producto',
    mensaje: 'pedido',
    pedidos: 'los pedidos',
  },
  servicio: {
    marca: 'Citas por WhatsApp',
    boton: 'Agendar por WhatsApp',
    pedir: 'Agendar',
    ancla: 'servicios',
    seccion: 'Servicios',
    indicacion: 'Toca «Agendar» y se abre WhatsApp para pedir tu cita.',
    descripcionMeta: (nombre, lugar) => `Servicios y precios de ${nombre}${lugar ? `, en ${lugar}` : ''}. Citas por WhatsApp.`,
    llamadoCartel: 'Escanea para agendar',
    tituloLista: 'Servicios y precios',
    llamado: 'Agenda tu cita por WhatsApp desde la página',
    cosas: 'servicios',
    cosa: 'servicio',
    mensaje: 'cita',
    pedidos: 'las citas',
  },
};

export function numeroLegible(n) {
  if (n.startsWith('52') && n.length === 12) return `${n.slice(2, 4)} ${n.slice(4, 8)} ${n.slice(8)}`;
  return '+' + n;
}

export function palabras(negocio) {
  return PALABRAS[negocio.tipo] || PALABRAS.comida;
}

export function numeroWhatsapp(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  exigir(d, 'Falta negocio.whatsapp.');
  const n = d.length === 10 ? '52' + d : d;
  exigir(n.length >= 11 && n.length <= 15, `El WhatsApp "${v}" no parece un número con lada (10 dígitos en México o 11 a 15 con lada de país).`);
  return n;
}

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

export function precioTexto(p) {
  const [entero, centavos] = p.toFixed(2).split('.');
  const conMiles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return '$' + (Number.isInteger(p) ? conMiles : `${conMiles}.${centavos}`);
}
