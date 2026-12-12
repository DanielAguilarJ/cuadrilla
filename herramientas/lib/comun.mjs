// Piezas compartidas por las herramientas de Cuadrilla.
// Contrato: cada herramienta lee JSON por stdin y escribe JSON por stdout.
// Exit 0 si salió bien; exit 1 con {"error": "..."} si falló.
import { readFileSync, writeFileSync, existsSync, realpathSync, openSync, closeSync, constants, renameSync, rmSync } from 'node:fs';
import { basename, delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { createHash } from 'node:crypto';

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

// Solo dicen qué hacer o qué es cada cosa. Nada de lo que diga cómo es el negocio sale de aquí: eso lo da la persona
// (nombre, eslogan, descripción, horario, dirección) y si no lo dio, no hay frase (r5-plan-ux, b2).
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

// Identidad de cada negocio (Páginas r6, pedido de Daniel): la página, el cartel y los posts de un negocio comparten
// una, y dos negocios distintos reciben identidades distintas. Se elige aquí, determinista, con los datos del negocio
// (tipo, nombre y nombres de los productos), y no la decide el agente ni hay campo nuevo en el contrato. Solo cambia
// cómo se ve: paleta, acomodo de la página, par de letras, adorno y el sello con la inicial. Nada de lo que dice.
//
// Primero la familia, por el rubro (r6-paginas 1): en comida, por las palabras de los productos (maíz, carbón, rosa,
// canela); en servicio, belleza u oficios. Dentro de la familia, cada pieza de la identidad sale de un hash del negocio.
// Cada familia tiene 5 paletas x 3 acomodos x 6 pares de letras x 3 o 4 adornos x 3 sellos = de 810 a 1080 identidades.
// shortcut: no hay registro de las identidades ya dadas, así que dos negocios de la misma familia coinciden con
// probabilidad de 1/810 a 1/1080; para garantizarlo haría falta que el núcleo guarde las ya usadas.
const LETRA = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
const c = (fondo, hoja, tinta, suave, precio, accion, accionHonda, linea, campo, sobreCampo = '#FFFFFF') =>
  ({ fondo, hoja, tinta, suave, precio, accion, accionHonda, sobreAccion: '#FFFFFF', linea, campo, sobreCampo });
// Contraste WCAG medido en la prueba b1: 5:1 o más en cada pareja de texto de cada paleta. campo y sobreCampo son el
// color pleno del encabezado y del post 1 y el texto encima (r8-impeccable P-F1). picado: el CARTEL lleva papel picado.
export const PALETAS = {
  // Maíz: tamal, atole, elote, gordita…
  comida: { ...c('#FBF4E6', '#F3E3BF', '#2B1B12', '#5E4636', '#A8321E', '#2F5D3A', '#244A2E', '#E2CFA6', '#A8321E'), picado: true },
  nopal: { ...c('#F4F6EE', '#E3EAD3', '#1B2617', '#4A5543', '#8E2F1B', '#2E5A34', '#23462A', '#CFD9BC', '#2E5A34'), picado: true },
  maizazul: { ...c('#F6F5F1', '#E5E3EE', '#1C1A33', '#4E4B63', '#9A3412', '#2D3A7C', '#222C60', '#D3D0E2', '#2D3A7C'), picado: true },
  mole: { ...c('#F8F2EA', '#EBDDCB', '#2A1810', '#5A4334', '#9A3412', '#4A2418', '#361A11', '#DCC9B3', '#4A2418'), picado: true },
  calabaza: { ...c('#FBF5EC', '#F1E2CC', '#2B1A0E', '#5C4532', '#9A3F0C', '#2F5D3A', '#244A2E', '#E2CDB0', '#8F4209'), picado: true },
  // Carbón: tacos, tortas, birria…
  carbon: { ...c('#F6F2EE', '#E9E2DA', '#1F1A17', '#564C45', '#B0281A', '#1F1A17', '#3A322D', '#D9CFC4', '#1F1A17'), picado: true },
  tabique: { ...c('#FAF4F0', '#F0E0D6', '#2A1712', '#5C4238', '#8C2A16', '#2A1712', '#47302A', '#E2CBBE', '#8C2A16'), picado: true },
  humo: { ...c('#F4F4F2', '#E6E6E1', '#1E2427', '#4A5257', '#A8261A', '#2E3B3F', '#222C30', '#D4D5CF', '#2E3B3F'), picado: true },
  brasa: { ...c('#F7F1EE', '#EADDD7', '#221613', '#544440', '#A0281A', '#221613', '#3A2A26', '#DACAC3', '#7A1F12'), picado: true },
  agave: { ...c('#F4F5EF', '#E3E6D6', '#1D2214', '#4B5240', '#A0281A', '#3D4A2A', '#2E3820', '#CFD3BD', '#3D4A2A'), picado: true },
  // Rosa: aguas, nieves, postres…
  rosa: { ...c('#FFF5F8', '#FBE1EA', '#3A1426', '#6A4256', '#A8144F', '#17695D', '#10524A', '#F0C6D5', '#A8144F'), picado: true },
  jamaica: { ...c('#FBF3F6', '#F2DDE6', '#2E0F1E', '#5E3A4B', '#7A1640', '#17695D', '#10524A', '#E6C5D3', '#6B1438'), picado: true },
  limon: { ...c('#F1F7F5', '#DCEDE8', '#0F2A26', '#3D5B56', '#A8144F', '#146356', '#0E4D43', '#C3E0D9', '#146356'), picado: true },
  mango: { ...c('#FEF6EC', '#F8E4C8', '#2E1A08', '#5E452C', '#A8144F', '#17695D', '#10524A', '#EDD2AB', '#9A4400'), picado: true },
  tamarindo: { ...c('#FAF4EF', '#EEE0D5', '#2A170D', '#5A4436', '#A8144F', '#6B3A1E', '#552D17', '#DFCBBC', '#6B3A1E'), picado: true },
  // Canela: pan, café, chocolate…
  canela: { ...c('#FAF3EA', '#EEDFCB', '#2E1D14', '#5E4838', '#8E4A1C', '#5B3A22', '#46301C', '#DECBB2', '#8E4A1C'), picado: true },
  cafe: { ...c('#F7F2EC', '#EADFD2', '#241710', '#54443A', '#8A4A1E', '#3B2619', '#553A28', '#DACBBA', '#3B2619'), picado: true },
  piloncillo: { ...c('#FAF5EA', '#EFE3C8', '#2A1E0C', '#5A4A30', '#7C4A0C', '#6A3F0A', '#523008', '#DECDA6', '#6A3F0A'), picado: true },
  trigo: { ...c('#FAF6EC', '#EFE6CC', '#26200C', '#575032', '#8A4A1E', '#6E5410', '#55410C', '#DFD3AE', '#6E5410'), picado: true },
  cacao: { ...c('#F8F3F3', '#EBDFE0', '#26171C', '#57464C', '#8A4A1E', '#4B2E39', '#3A232C', '#DCCACD', '#4B2E39'), picado: true },
  // Belleza: estética, barbería, uñas…
  belleza: { ...c('#FBF6F4', '#F3E5E2', '#2A2230', '#5F5260', '#94395A', '#2A2230', '#46394F', '#E6D2CE', '#2A2230', '#F3E5E2'), picado: false },
  ciruela: { ...c('#FAF5F8', '#EFE2EA', '#2B1A27', '#5C4A57', '#7E2E62', '#5A2350', '#451A3E', '#E2CFDA', '#5A2350'), picado: false },
  salvia: { ...c('#F4F6F3', '#E2E9E3', '#1E2A24', '#4A5850', '#8C3B4E', '#2F4A3E', '#233A30', '#CBD8CE', '#2F4A3E', '#F2EEE6'), picado: false },
  terracota: { ...c('#FBF5F2', '#F2E3DD', '#2A1A16', '#5C4943', '#94395A', '#7E3626', '#64291D', '#E4CFC7', '#7E3626'), picado: false },
  noche: { ...c('#F5F6F9', '#E4E7EF', '#151B2C', '#464D5F', '#94395A', '#1E2A44', '#151F35', '#D1D6E2', '#1E2A44', '#F1EEE8'), picado: false },
  // Oficios y otros servicios con cita.
  servicio: { ...c('#F7F3EA', '#ECE3D0', '#18222F', '#4F5866', '#1F4E8C', '#1F4E8C', '#163A6A', '#DCD1BA', '#1F4E8C'), picado: false },
  grafito: { ...c('#F5F5F3', '#E7E7E3', '#1C1F22', '#4B5157', '#9A4A0A', '#2D3439', '#1F2529', '#D5D6D1', '#2D3439'), picado: false },
  pino: { ...c('#F2F6F4', '#DFE9E4', '#12261E', '#3F5750', '#1C5C48', '#1C5C48', '#134537', '#C6D8D0', '#1C5C48'), picado: false },
  ladrillo: { ...c('#F8F4EF', '#ECE2D6', '#221A14', '#544A42', '#8C3A1E', '#8C3A1E', '#6E2D17', '#DBCDBD', '#8C3A1E'), picado: false },
  marino: { ...c('#F4F6F8', '#E2E8EE', '#12202E', '#435262', '#1F4E8C', '#16324F', '#0F263D', '#CCD6E0', '#16324F'), picado: false },
};

// Pares de letras (títulos y nombres de productos), todos de las que trae la Mac, con respaldo en Georgia o la letra
// del sistema en otros equipos; nada se baja de la red. El texto corrido siempre va en la letra del sistema.
const L = (titulo, pesoTitulo, producto = titulo, pesoProducto = pesoTitulo) => ({ titulo, pesoTitulo, producto, pesoProducto });
export const LETRAS = {
  iowan: L(`"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`, 700),
  clarendon: L(`SuperClarendon, Rockwell, "Roboto Slab", Georgia, serif`, 700, LETRA, 600),
  hoefler: L(`"Hoefler Text", Baskerville, Georgia, serif`, 700),
  gill: L(`"Gill Sans", "Gill Sans MT", Seravek, ${LETRA}`, 600),
  rockwell: L(`Rockwell, "Roboto Slab", "Rockwell Nova", Georgia, serif`, 700),
  futura: L(`Futura, "Century Gothic", "Avenir Next", ${LETRA}`, 700, `"Avenir Next", Avenir, ${LETRA}`, 600),
  baskerville: L(`Baskerville, "Libre Baskerville", "Baskerville Old Face", Georgia, serif`, 700),
  charter: L(`Charter, "Bitstream Charter", Georgia, serif`, 700, LETRA, 600),
  optima: L(`Optima, Candara, "Segoe UI", ${LETRA}`, 600),
  cochin: L(`Cochin, Baskerville, Georgia, serif`, 700, LETRA, 600),
  didot: L(`Didot, "Bodoni 72", "Bodoni MT", "Noto Serif Display", Georgia, serif`, 400, LETRA, 600),
  bodoni: L(`"Bodoni 72", "Bodoni MT", Didot, Georgia, serif`, 700, `"Avenir Next", Avenir, ${LETRA}`, 500),
  avenir: L(`"Avenir Next", Avenir, Futura, "Segoe UI", Roboto, ${LETRA}`, 700, `"Avenir Next", Avenir, ${LETRA}`, 600),
  seravek: L(`Seravek, "Gill Sans", ${LETRA}`, 700, `Seravek, ${LETRA}`, 600),
};

// El acomodo de la página (los tres sirven a 390 y a 1280 px) y el adorno del borde de abajo del encabezado.
export const ACOMODOS = ['bloque', 'centrado', 'columnas'];
export const SELLOS = ['cuadro', 'redondo', 'hoja'];
const FAMILIAS = {
  comida: { paletas: ['comida', 'nopal', 'maizazul', 'mole', 'calabaza'], letras: ['iowan', 'clarendon', 'hoefler', 'gill', 'charter', 'cochin'], adornos: ['toldo', 'recto', 'arco', 'ola'] },
  carbon: { paletas: ['carbon', 'tabique', 'humo', 'brasa', 'agave'], letras: ['rockwell', 'clarendon', 'futura', 'gill', 'avenir', 'seravek'], adornos: ['toldo', 'recto', 'arco', 'ola'] },
  rosa: { paletas: ['rosa', 'jamaica', 'limon', 'mango', 'tamarindo'], letras: ['futura', 'optima', 'cochin', 'seravek', 'avenir', 'bodoni'], adornos: ['toldo', 'recto', 'arco', 'ola'] },
  canela: { paletas: ['canela', 'cafe', 'piloncillo', 'trigo', 'cacao'], letras: ['baskerville', 'hoefler', 'iowan', 'charter', 'cochin', 'gill'], adornos: ['toldo', 'recto', 'arco', 'ola'] },
  belleza: { paletas: ['belleza', 'ciruela', 'salvia', 'terracota', 'noche'], letras: ['didot', 'bodoni', 'optima', 'cochin', 'avenir', 'baskerville'], adornos: ['recto', 'arco', 'ola'] },
  servicio: { paletas: ['servicio', 'grafito', 'pino', 'ladrillo', 'marino'], letras: ['avenir', 'futura', 'charter', 'seravek', 'gill', 'rockwell'], adornos: ['recto', 'arco', 'ola'] },
};

const BELLEZA = /\b(estetica|salon|belleza|barber|peluquer|corte|tinte|unas|manicur|pedicur|peinado|maquillaje|ceja|pestana|depilac|spa|keratina|alaciado|mechas|barba)/;

// Comida: cada producto vota por la primera variante cuyas palabras lleva (en este orden, así «Guajolota (torta de
// tamal)» es maíz). Gana la de más votos; con empate o sin votos queda maíz (comida), la de siempre. Solo cuentan los
// nombres de los productos, que son datos de la persona: el nombre del negocio no («Doña» se lee «dona»).
const VARIANTES_COMIDA = [
  ['comida', /\b(tamal|atole|champurrado|elote|esquite|gordita|tlacoyo|sope|huarache|quesadilla|tlayuda|tortilla|memela|pambazo|guajolota|maiz|tostada|enchilada)/],
  ['carbon', /\b(taco|taquito|pastor|suadero|carnitas|birria|barbacoa|asada|arrachera|gringa|torta|hamburgues|alambre|campechan|tripa|longaniza|chorizo|cecina|pozole)/],
  ['rosa', /\b(agua|jamaica|horchata|nieve|helado|paleta|raspado|postre|pastel|gelatina|flan|fresa|chamoy|frappe|malteada|licuado)/],
  ['canela', /\b(pan\b|panes\b|panader|concha|cuernito|cuerno|bolillo|telera|churro|galleta|cafe|chocolate|canela|empanada|oreja|polvoron)/],
];

const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// La familia del negocio: comida, carbon, rosa o canela en comida; belleza o servicio en servicio.
export function familia(n) {
  if (n.tipo !== 'servicio') {
    const votos = Object.fromEntries(VARIANTES_COMIDA.map(([k]) => [k, 0]));
    for (const p of n.productos) {
      const v = VARIANTES_COMIDA.find(([, re]) => re.test(normal(p.nombre)));
      if (v) votos[v[0]]++;
    }
    const mas = Math.max(...Object.values(votos));
    const ganan = Object.keys(votos).filter((k) => votos[k] === mas);
    return mas > 0 && ganan.length === 1 ? ganan[0] : 'comida';
  }
  return BELLEZA.test(normal([n.nombre, n.descripcion, ...n.productos.map((p) => p.nombre)].join(' '))) ? 'belleza' : 'servicio';
}

// SHA-256 (node:crypto), los primeros 48 bits. Con un FNV-1a de 32 bits, «Tamales Doña Chayo» y «Gorditas La Güera»
// coincidían en el resto de dividir entre 60 en dos de las cinco sales, y así compartían 4 de las 5 piezas.
function hash(s) {
  return parseInt(createHash('sha256').update(s).digest('hex').slice(0, 12), 16);
}

const PIEZAS = ['paleta', 'acomodo', 'letras', 'adorno', 'sello'];
const firmaDe = (c) => PIEZAS.map((k) => c[k]).join('/');
const listasDe = (F) => [F.paletas, ACOMODOS, F.letras, F.adornos, SELLOS];

// La vuelta 0 es la identidad de siempre; cada vuelta más es otra elección con su propia sal, igual de al azar.
function candidata(F, base, vuelta) {
  const s = vuelta ? `|${vuelta}` : '';
  return Object.fromEntries(listasDe(F).map((lista, i) => [PIEZAS[i], lista[hash(`${PIEZAS[i]}${s}|${base}`) % lista.length]]));
}

// Registro de identidades (código final, 12 dic): en una misma instalación, un negocio nuevo nunca recibe la firma que
// ya se le dio a OTRO. CUADRILLA_REGISTRO_IDENTIDADES es un JSON en la carpeta de datos de la App, {"<negocio>":
// "<firma>"}; lo pone app/backend/herramientas.py, así que ningún agente lo cambia, y nunca va en el repo. El negocio
// es su tipo, su nombre sin mayúsculas, acentos ni espacios de más, y su familia: si repite, aunque cambie su menú,
// conserva la suya. Sin registro (las pruebas, otra herramienta) sale la de siempre. Solo cambia la de un negocio
// nuevo cuya identidad de siempre ya tenga otro: entonces toma la primera vuelta libre, que no depende de la hora.
// shortcut: un negocio a la vez, como el motor (las herramientas con Chrome van de una en una, herramientas.py); dos
// instalaciones no se ven entre sí, y los negocios de antes de esta versión no están en el registro.
const VUELTAS = 2000;
function leerRegistro(ruta) {
  let t;
  try { t = readFileSync(ruta, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  let r = null;
  try { r = JSON.parse(t); } catch { /* abajo */ }
  // Dañado no se pisa: se perderían las identidades ya dadas.
  exigir(r && typeof r === 'object' && !Array.isArray(r), `El registro de identidades (${ruta}) no se puede leer; no lo sobrescribo.`);
  return r;
}
function guardarRegistro(ruta, r) {
  const tmp = `${ruta}.${process.pid}.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, JSON.stringify(r, null, 1) + '\n', { flag: 'wx' });
  renameSync(tmp, ruta); // de una vez: quien lo lee ve el de antes o el nuevo, nunca uno a medias
}
function claveRegistrada(ruta, F, f, n, base) {
  const negocio = [n.tipo === 'servicio' ? 'servicio' : 'comida', normal(n.nombre), f].join('|');
  const r = leerRegistro(ruta);
  const suya = typeof r[negocio] === 'string' ? r[negocio].split('/') : [];
  if (suya.length === 5 && listasDe(F).every((lista, i) => lista.includes(suya[i]))) return Object.fromEntries(PIEZAS.map((k, i) => [k, suya[i]]));
  const ajenas = new Set(Object.entries(r).filter(([k]) => k !== negocio).map(([, v]) => v));
  let clave = null;
  for (let v = 0; v < VUELTAS && !clave; v++) { const c = candidata(F, base, v); if (!ajenas.has(firmaDe(c))) clave = c; }
  // Casi llena (más de 800 negocios de una familia): se recorren todas en orden.
  const total = listasDe(F).reduce((a, l) => a * l.length, 1);
  for (let i = 0; i < total && !clave; i++) {
    let x = i;
    const c = Object.fromEntries(listasDe(F).map((lista, j) => { const e = lista[x % lista.length]; x = Math.floor(x / lista.length); return [PIEZAS[j], e]; }));
    if (!ajenas.has(firmaDe(c))) clave = c;
  }
  exigir(clave, 'Ya no quedan identidades libres para un negocio de esta familia en esta instalación.');
  guardarRegistro(ruta, { ...r, [negocio]: firmaDe(clave) });
  return clave;
}

export function identidad(n) {
  const f = familia(n);
  const F = FAMILIAS[f];
  // El mismo negocio da siempre lo mismo: sin mayúsculas, acentos ni espacios de más, y los productos en orden.
  const base = [n.tipo === 'servicio' ? 'servicio' : 'comida', normal(n.nombre), ...n.productos.map((p) => normal(p.nombre)).sort()].join('|');
  const ruta = process.env.CUADRILLA_REGISTRO_IDENTIDADES || '';
  const clave = ruta ? claveRegistrada(ruta, F, f, n, base) : candidata(F, base, 0);
  return {
    familia: f,
    ...clave,
    firma: firmaDe(clave),
    inicial: (n.nombre.match(/\p{L}|\p{N}/u) || ['C'])[0].toUpperCase(),
    p: { ...PALETAS[clave.paleta], ...LETRAS[clave.letras], letra: LETRA },
  };
}

// Los colores y las letras del negocio, como antes; el resto de la identidad está en identidad().
export function paleta(n) {
  return identidad(n).p;
}

// El sello: la inicial del negocio, con la letra de su título y en sus colores (fondo y tinta, para ponerlo al revés
// sobre el campo). La letra va en un ::before con data-inicial: no es texto de la página, no la lee un lector de
// pantalla (aria-hidden) y no cuenta en «Sin relleno». Su forma (cuadro, redondo u hoja) es parte de la identidad.
// unidad: 'px' en la página y los posts, 'in' en el cartel.
export const formaSello = (id) => id.sello;
export function selloCss(clase, p, { tam, forma, fondo, tinta, unidad = 'px' }) {
  const u = (x) => `${Math.round(x * 1000) / 1000}${unidad}`;
  const radio = forma === 'redondo' ? '50%' : forma === 'cuadro' ? u(tam * 0.2) : `${u(tam * 0.5)} ${u(tam * 0.5)} ${u(tam * 0.5)} ${u(tam * 0.08)}`;
  return `.${clase}{display:inline-flex;align-items:center;justify-content:center;flex:none;width:${u(tam)};height:${u(tam)};border-radius:${radio};background:${fondo};color:${tinta};font-family:${p.titulo};font-weight:${p.pesoTitulo};font-style:normal;font-size:${u(tam * 0.58)};line-height:1;letter-spacing:0}
.${clase}::before{content:attr(data-inicial)}`;
}
// El adorno del borde de abajo de un bloque de color (el encabezado de la página y la cabecera del post 2): toldo (el
// festón de una lona de puesto, solo en comida), arco, ola o recto. Es un SVG propio del color del campo, sin nada de
// otro sitio. Va en ::after, así que no mueve nada ni se lee. La ola se pasa 2 unidades de cada orilla de su cuadro
// para que, al repetirse, no quede una raya clara entre un cuadro y el siguiente.
export function adornoCss(selector, p, adorno, alto = 18) {
  const f = p.campo;
  const forma = {
    toldo: [`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="18" viewBox="0 0 40 18"><path fill="${f}" d="M0 0H40A20 18 0 0 1 0 0Z"/></svg>`, `0 0/${Math.round(alto * 40 / 18)}px ${alto}px repeat-x`],
    arco: [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 10" preserveAspectRatio="none"><path fill="${f}" d="M0 0H100Q50 20 0 0Z"/></svg>`, '0 0/100% 100% no-repeat'],
    ola: [`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="14" viewBox="0 0 80 14"><path fill="${f}" d="M-2 0H82V5H80Q70 12 60 5T40 5T20 5T0 5H-2Z"/></svg>`, `0 0/${Math.round(alto * 80 / 14)}px ${alto}px repeat-x`],
  }[adorno];
  if (!forma) return '';
  return `${selector}{position:relative}
${selector}::after{content:"";position:absolute;left:0;right:0;top:100%;height:${alto}px;background:url("data:image/svg+xml,${encodeURIComponent(forma[0])}") ${forma[1]};pointer-events:none}`;
}
export const sello = (clase, n) => `<span class="${clase}" aria-hidden="true" data-inicial="${esc(identidad(n).inicial)}"></span>`;

// Papel picado (solo el cartel de comida, r8-impeccable P-F3): una tira de banderitas de papel colgadas de un hilo, en chile y verde, con sus cortes.
// Es un SVG propio en un data: URL, así que no carga nada de otro sitio. alto en px de CSS (el tile es de 72 x 46).
export function papelPicado(p, alto = 46) {
  const corte = (x) => `<path d="M${x + 14} 12l5 7-5 7-5-7z"/><circle cx="${x + 7}" cy="26" r="2.2"/><circle cx="${x + 21}" cy="26" r="2.2"/><circle cx="${x + 14}" cy="31" r="1.6"/>`;
  const bandera = (x, color) => `<path fill="${color}" d="M${x} 4H${x + 28}V33L${x + 24.5} 38L${x + 21} 33L${x + 17.5} 38L${x + 14} 33L${x + 10.5} 38L${x + 7} 33L${x + 3.5} 38L${x} 33Z"/><g fill="${p.hoja}">${corte(x)}</g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="46" viewBox="0 0 72 46"><path d="M0 4H72" stroke="${p.tinta}" stroke-width="1.4"/>${bandera(4, p.precio)}${bandera(40, p.accion)}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0/${Math.round(alto * 72 / 46)}px ${alto}px repeat-x`;
}

// El texto escapado para HTML, sin cortar «7:00 p. m.» ni «a. m.» en dos renglones.
export function escHora(s) {
  return esc(s).replace(/(\d) ?([ap])\. ?m\./gi, '$1&nbsp;$2.&nbsp;m.');
}

// El barrio, tal como lo escribió la persona en su dirección, o '' si no se distingue. Se copia, no se adivina:
// «Santa María la Ribera, Ciudad de México» da «Santa María la Ribera»; «Calle 5 de Mayo 12, Col. Centro, CDMX» da
// «Col. Centro». El último pedazo es la ciudad y nunca cuenta; uno con números o que empieza como calle tampoco.
const PREFIJO_BARRIO = /^(col\.|colonia|barrio|bo\.|fracc\.|fraccionamiento|pueblo|unidad|u\. ?h\.|mercado)\s/i;
const PREFIJO_CALLE = /^(calle|c\.|av\.|avenida|calz\.|calzada|blvd\.|bulevar|boulevard|privada|priv\.|cerrada|callejón|andador|esquina|esq\.|entre|carretera|camino|eje|circuito|periférico|viaducto|local|puesto|interior|int\.|núm\.|no\.|frente|junto|enfrente|atrás|cerca|a un lado|a una cuadra|sobre)\s/i;
export function barrio(direccion) {
  const partes = String(direccion || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (partes.length < 2) return '';
  const candidatos = partes.slice(0, -1);
  const conPrefijo = candidatos.find((x) => PREFIJO_BARRIO.test(x + ' ') && !/\d/.test(x));
  if (conPrefijo) return conPrefijo;
  return candidatos.find((x) => !/\d/.test(x) && !PREFIJO_CALLE.test(x + ' ') && x.length <= 40) || '';
}

// r6-paginas 2: «Ver en el mapa» solo sirve si la dirección dice algo más que el barrio y la ciudad (una calle, un
// número, un mercado o una seña). «Santa María la Ribera, Ciudad de México» manda a toda la colonia: sin enlace.
export function direccionConDetalle(direccion) {
  const partes = String(direccion || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (partes.length === 1) return /\d/.test(partes[0]) || PREFIJO_CALLE.test(partes[0] + ' ');
  const lugar = barrio(direccion);
  return partes.slice(0, -1).some((x) => x !== lugar);
}

// 52 55 0000 0000 se lee «55 0000 0000»; otro país, con su lada.
export function numeroLegible(n) {
  if (n.startsWith('52') && n.length === 12) return `${n.slice(2, 4)} ${n.slice(4, 8)} ${n.slice(8)}`;
  return '+' + n;
}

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
    const desde = esDesde(precio, typeof p.precio === 'string' ? p.precio : '', p.descripcion);
    return { nombre: texto(p.nombre), precio, desde, descripcion: texto(p.descripcion), foto: texto(p.foto), duracion };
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

// Un precio «desde» (revision/r11-tomas-finales.md, t5 falla 3). El motor solo acepta «desde $450» si el jefe lo
// escribe en la descripción del producto («Desde $450, depende del largo del cabello.»), así que el producto es
// «desde» si su descripción lo dice con ese mismo precio, o si su precio llegó escrito así. Las mismas formas que
// _DESDE en app/backend/validar.py: «desde $450», «a partir de 450», «$450 en adelante», «300 o más».
const DESDE = /\b(?:desde|a ?partir de)\s*\$?\s*(\d[\d.,]*\d|\d)|(\d[\d.,]*\d|\d)\s*(?:pesos\s*|mxn\s*)?(?:en adelante|o mas)\b/g;
export function esDesde(precio, ...textos) {
  return textos.some((t) => [...normal(t).matchAll(DESDE)].some((m) => {
    const d = decimalDe(m[1] || m[2]);
    return d !== null && Math.abs(Number(d) - precio) < 0.005;
  }));
}

// El precio como lo dice cada pieza: «$450», o «Desde $450» si no es fijo (al empezar un renglón) y «desde $450»
// dentro de una frase. El cartel, los posts, el mensaje de WhatsApp y comprobar usan este.
export function precioDe(producto, inicio = true) {
  const t = precioTexto(producto.precio);
  return producto.desde ? `${inicio ? 'Desde' : 'desde'} ${t}` : t;
}

export function mensajePedido(negocio, producto) {
  if (negocio.tipo === 'servicio') {
    if (!producto) return `Hola, ${negocio.nombre}. Quiero agendar una cita.`;
    return `Hola, ${negocio.nombre}. Quiero agendar una cita para: ${producto.nombre} (${precioDe(producto, false)}). ¿Qué días y horarios tienen libres?`;
  }
  // r6-paginas 3: termina en «Cantidad: » y WhatsApp deja el cursor al final, así el cliente solo escribe el número.
  if (!producto) return `Hola, ${negocio.nombre}. Quiero pedir: `;
  return `Hola, ${negocio.nombre}. Quiero pedir: ${producto.nombre} (${precioDe(producto, false)}). Cantidad: `;
}

// Los productos que el TEXTO del post i (desde 0) lleva con su precio. posts arma los textos con esta regla y
// comprobar la usa para revisarlos (M-3): 1 presentación, sin precios; 2 la lista; 3 horario y dónde, sin precios;
// del 4 en adelante, un producto cada uno, y si hay más posts que productos se repiten en orden. Sin horario ni
// dirección no hay post 3 de lugar (repetiría el número del 1, r6-paginas 4): el 3 ya es el primer producto.
export function postDeLugar(n) {
  return Boolean(n.horario || n.direccion);
}
export function productosDelPost(n, i) {
  if (i === 1) return n.productos.slice(0, 6);
  const primero = postDeLugar(n) ? 3 : 2;
  if (i >= primero) return [n.productos[(i - primero) % n.productos.length]];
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

// Núcleo r10 y Páginas r6 (entregas/nucleo-r12.md): cada paso con Chrome (abrirlo, abrir la página, dibujar y
// capturar) tiene su tope, como la imagen para compartir de armar_pagina. Si uno se pasa, se cierra ese Chrome y se
// intenta una vez más con uno nuevo; si vuelve a pasarse, la herramienta falla con un error claro en vez de colgar el
// encargo. close() tiene 5 s; si Chrome ni así responde, o si ni terminó de abrir, Playwright lo mata cuando la
// herramienta termina (su manejador de 'exit'). trabajo(navegador, paso) envuelve cada espera en paso().
export const TOPE_CHROME_MS = Number(process.env.CUADRILLA_TOPE_CHROME_MS) || 30000; // la variable es solo para las pruebas
class TopeChrome extends Error {}
export async function conChrome(que, trabajo) {
  for (let intento = 1; intento <= 2; intento++) {
    const relojes = new Set();
    const paso = (promesa) => {
      let reloj;
      const tope = new Promise((_, no) => { reloj = setTimeout(() => no(new TopeChrome()), TOPE_CHROME_MS); relojes.add(reloj); });
      return Promise.race([promesa, tope]).finally(() => { clearTimeout(reloj); relojes.delete(reloj); });
    };
    const abriendo = abrirChrome();
    let navegador = null;
    const corriendo = (async () => { navegador = await paso(abriendo); return trabajo(navegador, paso); })();
    try {
      return await corriendo;
    } catch (e) {
      if (!(e instanceof TopeChrome)) throw e;
    } finally {
      for (const r of relojes) clearTimeout(r);
      if (navegador) await Promise.race([navegador.close().catch(() => {}), new Promise((s) => setTimeout(s, 5000))]);
      else abriendo.then((b) => b.close().catch(() => {}), () => {});
    }
  }
  throw new Error(`${que}: Chrome no respondió en ${TOPE_CHROME_MS / 1000} s, dos veces. Vuelve a intentarlo.`);
}
