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

// b1 (r5-plan-ux): una paleta cerrada por tipo y rubro, elegida aquí y no por el agente, así que no hay campo nuevo
// en el contrato. Comida: maíz y chile, con papel picado. Belleza (estética, barbería, uñas): rosa viejo y tinta.
// Otro servicio con cita: azul y arena. Contraste WCAG medido en cada pareja de texto: de 5.3:1 a 15:1.
// campo y sobreCampo (r8-impeccable P-F1): el color pleno del encabezado de la página y del post 1, y el texto encima,
// para que no sean crema. picado (P-F3) quiere decir que el CARTEL lleva papel picado: la página y los posts ya no.
const LETRA = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
export const PALETAS = {
  comida: {
    fondo: '#FBF4E6', hoja: '#F3E3BF', tinta: '#2B1B12', suave: '#5E4636', precio: '#A8321E', accion: '#2F5D3A', accionHonda: '#244A2E', sobreAccion: '#FFFFFF', linea: '#E2CFA6', campo: '#A8321E', sobreCampo: '#FFFFFF',
    titulo: `"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`, pesoTitulo: 700, producto: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`, pesoProducto: 700,
    letra: LETRA, picado: true,
  },
  // Variantes de comida (r6-paginas 1), elegidas por las palabras de los productos en paleta(). Todas con papel
  // picado, que toma sus colores (precio y accion). Contraste medido en la prueba b1: 5:1 o más en cada pareja.
  carbon: {
    fondo: '#F6F2EE', hoja: '#E9E2DA', tinta: '#1F1A17', suave: '#564C45', precio: '#B0281A', accion: '#1F1A17', accionHonda: '#3A322D', sobreAccion: '#FFFFFF', linea: '#D9CFC4', campo: '#1F1A17', sobreCampo: '#FFFFFF',
    titulo: `Rockwell, "Roboto Slab", "Rockwell Nova", Georgia, serif`, pesoTitulo: 700, producto: `Rockwell, "Roboto Slab", Georgia, serif`, pesoProducto: 700,
    letra: LETRA, picado: true,
  },
  rosa: {
    fondo: '#FFF5F8', hoja: '#FBE1EA', tinta: '#3A1426', suave: '#6A4256', precio: '#A8144F', accion: '#17695D', accionHonda: '#10524A', sobreAccion: '#FFFFFF', linea: '#F0C6D5', campo: '#A8144F', sobreCampo: '#FFFFFF',
    titulo: `Futura, "Century Gothic", "Avenir Next", ${LETRA}`, pesoTitulo: 700, producto: `"Avenir Next", Avenir, ${LETRA}`, pesoProducto: 600,
    letra: LETRA, picado: true,
  },
  canela: {
    fondo: '#FAF3EA', hoja: '#EEDFCB', tinta: '#2E1D14', suave: '#5E4838', precio: '#8E4A1C', accion: '#5B3A22', accionHonda: '#46301C', sobreAccion: '#FFFFFF', linea: '#DECBB2', campo: '#8E4A1C', sobreCampo: '#FFFFFF',
    titulo: `Baskerville, "Libre Baskerville", "Baskerville Old Face", Georgia, serif`, pesoTitulo: 700, producto: `Baskerville, "Libre Baskerville", Georgia, serif`, pesoProducto: 700,
    letra: LETRA, picado: true,
  },
  belleza: {
    fondo: '#FBF6F4', hoja: '#F3E5E2', tinta: '#2A2230', suave: '#5F5260', precio: '#94395A', accion: '#2A2230', accionHonda: '#46394F', sobreAccion: '#FFFFFF', linea: '#E6D2CE', campo: '#2A2230', sobreCampo: '#F3E5E2',
    titulo: `Didot, "Bodoni 72", "Bodoni MT", "Noto Serif Display", Georgia, serif`, pesoTitulo: 400, producto: LETRA, pesoProducto: 600,
    letra: LETRA, picado: false,
  },
  servicio: {
    fondo: '#F7F3EA', hoja: '#ECE3D0', tinta: '#18222F', suave: '#4F5866', precio: '#1F4E8C', accion: '#1F4E8C', accionHonda: '#163A6A', sobreAccion: '#FFFFFF', linea: '#DCD1BA', campo: '#1F4E8C', sobreCampo: '#FFFFFF',
    titulo: `"Avenir Next", Avenir, Futura, "Segoe UI", Roboto, ${LETRA}`, pesoTitulo: 700, producto: `"Avenir Next", Avenir, ${LETRA}`, pesoProducto: 600,
    letra: LETRA, picado: false,
  },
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

export function paleta(n) {
  if (n.tipo !== 'servicio') {
    const votos = Object.fromEntries(VARIANTES_COMIDA.map(([k]) => [k, 0]));
    for (const p of n.productos) {
      const nombre = p.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const v = VARIANTES_COMIDA.find(([, re]) => re.test(nombre));
      if (v) votos[v[0]]++;
    }
    const mas = Math.max(...Object.values(votos));
    const ganan = Object.keys(votos).filter((k) => votos[k] === mas);
    return PALETAS[mas > 0 && ganan.length === 1 ? ganan[0] : 'comida'];
  }
  const todo = [n.nombre, n.descripcion, ...n.productos.map((p) => p.nombre)].join(' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return BELLEZA.test(todo) ? PALETAS.belleza : PALETAS.servicio;
}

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
  // r6-paginas 3: termina en «Cantidad: » y WhatsApp deja el cursor al final, así el cliente solo escribe el número.
  if (!producto) return `Hola, ${negocio.nombre}. Quiero pedir: `;
  return `Hola, ${negocio.nombre}. Quiero pedir: ${producto.nombre} (${precioTexto(producto.precio)}). Cantidad: `;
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
