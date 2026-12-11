// API falsa para probar y capturar las pantallas de la persona (app/backend/web/) sin motor, sin agentes y sin
// publicar nada. Cada id de encargo es un estado fijo, con la forma del contrato v1 (docs/contrato-api.md) y del
// rastro (app/backend/api.py, «rastro»). Lo usan app/pruebas/capturar_pantallas.mjs, dictado.mjs y pantallas.mjs.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const T0 = Date.parse('2026-12-10T23:00:00Z'); // 17:00 en México
const t = (s) => new Date(T0 + s * 1000).toISOString().replace('.000Z', 'Z');
export const TEXTO = 'Quiero vender mis tamales en línea. Vendo en Santa María la Ribera, de lunes a sábado de 7 a 11 de la mañana.';

const tarea = (id, rol, titulo, estado, detalle, s = 60) => ({ id, rol, titulo, estado, detalle, actualizado: t(s) });
const JEFE_LEE = tarea('jefe', 'jefe', 'Entender tu encargo', 'trabajando', 'Está leyendo tu mensaje y tu foto.', 5);
const JEFE_LISTO = tarea('jefe', 'jefe', 'Entender tu encargo', 'lista', 'Leyó tu menú: 6 productos con precio. Repartió el trabajo entre 3 ayudantes y el revisor.', 70);
const PAG = {
  pendiente: tarea('pagina', 'pagina', 'Tu página', 'pendiente', 'Espera a que el jefe termine de repartir el trabajo.'),
  trabajando: tarea('pagina', 'pagina', 'Tu página', 'trabajando', 'Está poniendo tus 6 productos con su precio y el botón de WhatsApp.', 80),
  lista: tarea('pagina', 'pagina', 'Tu página', 'lista', 'Ya está en internet y abre bien.', 150),
  fallo: tarea('pagina', 'pagina', 'Tu página', 'fallo', 'Tu página no se pudo publicar en internet. Lo intentamos 3 veces y no respondió.', 400),
};
const CAR = {
  pendiente: tarea('cartel', 'cartel', 'Cartel con QR', 'pendiente', 'Espera la dirección de tu página para hacer el código QR.'),
  trabajando: tarea('cartel', 'cartel', 'Cartel con QR', 'trabajando', 'Está haciendo un cartel tamaño carta para pegar en tu puesto.', 160),
  // Como motor.py (REGRESADA, M6 de entregas/ui-r1-textos.md): el motivo técnico va solo a las devoluciones del rastro.
  devuelto: tarea('cartel', 'cartel', 'Cartel con QR', 'trabajando', 'El revisor te la regresó para rehacerla. La está haciendo otra vez.', 260),
  lista: tarea('cartel', 'cartel', 'Cartel con QR', 'lista', 'Listo para imprimir. Su código QR lleva a tu página.', 200),
};
const POS = {
  pendiente: tarea('posts', 'redes', '3 publicaciones', 'pendiente', 'Espera la dirección de tu página.'),
  trabajando: tarea('posts', 'redes', '3 publicaciones', 'trabajando', 'Está escribiendo 3 publicaciones para tu estado de WhatsApp y para Facebook.', 160),
  lista: tarea('posts', 'redes', '3 publicaciones', 'lista', 'Las 3 llevan imagen, texto y el enlace a tu página.', 210),
};
const REV = {
  pendiente: tarea('revisor', 'revisor', 'Tu comprobante', 'pendiente', 'Va a comprobar cada pieza antes de entregártela.'),
  trabajando: tarea('revisor', 'revisor', 'Tu comprobante', 'trabajando', 'Está comprobando tu página.', 220),
  lista: tarea('revisor', 'revisor', 'Tu comprobante', 'lista', 'Comprobó 15 de 15 pruebas. El revisor volvió a leer tu mensaje y tu foto: 6 de 6 precios coinciden.', 300),
};
const URL_PAG = 'https://cuadrilla-tamales-dona-chayo-0f3a9c21.pages.dev/';
const PRODUCTOS = [['Tamal verde de pollo', 25], ['Tamal rojo de puerco', 25], ['Tamal de rajas con queso', 25], ['Tamal de dulce', 22], ['Atole de arroz', 20], ['Champurrado', 25]];
// B16 (r7-uso): las evidencias en palabras, como las escribe hoy herramientas/comprobar (encargo real 20261211-65764e6c).
const COMPROBANTE = [
  ...PRODUCTOS.map(([n, p]) => ({ prueba: `Precio: ${n}`, resultado: 'ok', evidencia: `El revisor leyó $${p} en tu foto: es el mismo precio de tu página.` })),
  { prueba: 'La página abre', resultado: 'ok', evidencia: `Abrimos tu página desde internet (cuadrilla-tamales-dona-chayo-0f3a9c21.pages.dev) y se ve el nombre «Tamales Doña Chayo».` },
  { prueba: 'Productos y precios', resultado: 'ok', evidencia: 'En tu página están tus 6 productos con su nombre y su precio (por ejemplo Tamal verde de pollo a $25).' },
  { prueba: 'Botones de WhatsApp', resultado: 'ok', evidencia: 'Los 8 botones de WhatsApp de tu página llevan a tu número (55 0000 0000) y el de cada producto manda su nombre y su precio (por ejemplo «Hola, Tamales Doña Chayo. Quiero pedir: Tamal verde de pollo ($25). Cantidad:»).' },
  { prueba: 'Sin formularios', resultado: 'ok', evidencia: 'Tu página no pide datos: los pedidos se mandan por WhatsApp.' },
  { prueba: 'Sin recursos de terceros', resultado: 'ok', evidencia: 'Todo lo que se ve en tu página sale de tu propia página, sin depender de otros sitios.' },
  { prueba: 'Vista previa al compartir', resultado: 'ok', evidencia: 'Al compartir tu enlace en WhatsApp o Facebook se ve la imagen de tu negocio.' },
  { prueba: 'Cartel en PDF', resultado: 'ok', evidencia: 'Tu cartel es un PDF de 1 hoja tamaño carta y se abre bien para imprimirlo.' },
  { prueba: 'QR del cartel', resultado: 'ok', evidencia: 'Leímos el código QR del cartel y lleva a tu página (cuadrilla-tamales-dona-chayo-0f3a9c21.pages.dev).' },
  { prueba: 'Posts para redes', resultado: 'ok', evidencia: 'Tus 3 publicaciones tienen imagen, cada texto lleva la dirección de tu página y los precios son los de tu menú.' },
];
const QR_MAL = { prueba: 'QR del cartel', resultado: 'fallo', evidencia: 'Leímos el código QR del cartel y lleva a otra página (cuadrilla-demo-tamales.pages.dev), no a la tuya (cuadrilla-tamales-dona-chayo-0f3a9c21.pages.dev).' };
const archivos = (id) => [
  { titulo: 'Cartel con QR', tipo: 'pdf', url: URL_PAG + 'piezas/cartel.pdf', url_local: `/archivos/${id}/piezas/cartel.pdf` },
  { titulo: 'Vista del cartel', tipo: 'vista', url: URL_PAG + 'piezas/cartel.png', url_local: `/archivos/${id}/piezas/cartel.png` },
  ...[1, 2, 3].map((n) => ({ titulo: `Publicación ${n}`, tipo: 'png', url: URL_PAG + `piezas/post-${n}.png`, url_local: `/archivos/${id}/piezas/post-${n}.png`,
    texto: n === 1 ? 'Ya hay tamales de rajas con queso. Pide por WhatsApp: ' + URL_PAG : n === 2 ? 'Atole y champurrado calientitos desde las 7. ' + URL_PAG : '¿Fiesta? Pide un día antes, desde 20 piezas. ' + URL_PAG })),
];

// «negocio» de GET /api/encargos/{id} (núcleo, SHA de las 06:00 del 11-dic): el plan tal como lo guardó el jefe.
export const NEGOCIO = { nombre: 'Tamales Doña Chayo', tipo: 'comida', productos: PRODUCTOS.map(([nombre, precio]) => ({ nombre, precio })), whatsapp: '525500000000' };
export const NEGOCIO_ESTETICA = { nombre: 'Estética Lupita', tipo: 'servicio', whatsapp: '525500000001',
  productos: [{ nombre: 'Corte de cabello', precio: 150 }, { nombre: 'Tinte', precio: 450 }, { nombre: 'Manicure', precio: 180.5 }] };
function encargo(id, estado, tareas, extra = {}) {
  const e = { id, texto: TEXTO, estado, tareas, pregunta: null, entrega: null, rechazado: false, sin_cuota: false, tipo: estado === 'planeando' ? null : 'comida',
    creado: t(0), actualizado: t(300), ...extra };
  if (!('negocio' in extra)) e.negocio = e.tipo ? NEGOCIO : null;
  return e;
}
const PREGUNTA_TEL = { texto: '¿A qué número de WhatsApp te escriben tus clientes? Lo necesitamos para que el botón de tu página te mande los pedidos a ti.', opciones: [], de: 'jefe' };
// Como comparar.pregunta desde 8a92ef9: cada opción dice de dónde sale el precio.
const PREGUNTA_PRECIO = { texto: '¿Cuánto cuesta Champurrado? El revisor volvió a leer tu foto y encontró otro precio. Toca el correcto o escribe otro.',
  opciones: ['$28, lo escribiste tú', '$30, dice tu foto', 'Otro precio'], de: 'revisor' };
const herr = (tareaId, herramienta, s, resultado = 'ok') => ({ tarea: tareaId, herramienta, resultado, inicio: t(s), rol: tareaId === 'revisor' ? 'revisor' : 'trabajador' });

// id -> [encargo, rastro]
export function encargos() {
  const E = {};
  const pon = (id, e, rastro = {}) => { E[id] = [e, { id, herramientas: [], turnos: [], comprobantes: [], devoluciones: [], historial: [], motivo_fallo: '', ...rastro }]; };
  pon('recibido', encargo('recibido', 'recibido', [tarea('jefe', 'jefe', 'Entender tu encargo', 'pendiente', 'Va a leer tu encargo en cuanto tenga lugar.', 0)]));
  pon('planeando', encargo('planeando', 'planeando', [JEFE_LEE]));
  pon('pregunta-tel', encargo('pregunta-tel', 'necesita_tu_ayuda', [tarea('jefe', 'jefe', 'Entender tu encargo', 'trabajando', 'Te hizo una pregunta y espera tu respuesta.', 40)], { pregunta: PREGUNTA_TEL, tipo: null }));
  pon('trabajando', encargo('trabajando', 'trabajando', [JEFE_LISTO, PAG.trabajando, CAR.pendiente, POS.pendiente, REV.pendiente]),
    { herramientas: [herr('jefe', 'cuadrilla_guardar_plan', 66), herr('pagina', 'cuadrilla_armar_pagina', 82)] });
  // Un motor de antes del campo «negocio»: con tipo, sin plan a la vista. No debe haber ficha.
  pon('trabajando-sin-negocio', encargo('trabajando-sin-negocio', 'trabajando', [JEFE_LISTO, PAG.trabajando, CAR.pendiente, POS.pendiente, REV.pendiente], { negocio: null }));
  pon('servicio', encargo('servicio', 'trabajando', [
    tarea('jefe', 'jefe', 'Entender tu encargo', 'lista', 'Entendió tu encargo: 3 servicios con precio. Repartió el trabajo entre 3 ayudantes y el revisor.', 70),
    tarea('pagina', 'pagina', 'Tu página', 'trabajando', 'Está poniendo tus 3 servicios con su precio y el botón para pedir cita.', 80), CAR.pendiente, POS.pendiente, REV.pendiente],
  { tipo: 'servicio', negocio: NEGOCIO_ESTETICA, texto: 'Tengo una estética y quiero que mis clientas me encuentren y me escriban para hacer su cita. Corte $150, tinte $450, manicure $180.50' }));
  pon('trabajando-mas', encargo('trabajando-mas', 'trabajando', [JEFE_LISTO, PAG.lista, CAR.trabajando, POS.trabajando, REV.pendiente]),
    { herramientas: [herr('jefe', 'cuadrilla_guardar_plan', 66), herr('pagina', 'cuadrilla_armar_pagina', 82), herr('pagina', 'cuadrilla_publicar_pagina', 95), herr('cartel', 'cuadrilla_cartel_qr', 162, 'error')] });
  pon('revisando', encargo('revisando', 'revisando', [JEFE_LISTO, PAG.lista, CAR.lista, POS.lista, REV.trabajando]),
    { herramientas: [herr('revisor', 'cuadrilla_guardar_lectura', 215), herr('revisor', 'cuadrilla_comprobar', 222)] });
  pon('devuelto', encargo('devuelto', 'trabajando', [JEFE_LISTO, PAG.lista, CAR.devuelto, POS.lista,
    tarea('revisor', 'revisor', 'Tu comprobante', 'pendiente', 'Encontró 1 cosa que no funciona y se la regresa a quien la hizo para que la rehaga.', 250)]),
  { comprobantes: [{ cuando: t(245), todo_ok: false, comprobante: COMPROBANTE.map((f) => (f.prueba === 'QR del cartel' ? QR_MAL : f)) }],
    devoluciones: [{ tarea: 'cartel', motivo: 'QR del cartel: ' + QR_MAL.evidencia, origen: 'revisor' }] });
  // La persona confirmó un precio y la página se rehace (M7: el detalle ya dice con qué).
  pon('devuelto-precio', encargo('devuelto-precio', 'trabajando', [JEFE_LISTO,
    tarea('pagina', 'pagina', 'Tu página', 'trabajando', 'La rehace con lo que confirmaste: Champurrado a $28.', 270), CAR.lista, POS.lista, REV.pendiente]),
  { comprobantes: [{ cuando: t(245), todo_ok: false, comprobante: COMPROBANTE }], devoluciones: [{ tarea: 'pagina', motivo: 'Champurrado a $28', origen: 'persona' }] });
  pon('pregunta-precio', encargo('pregunta-precio', 'necesita_tu_ayuda', [JEFE_LISTO, PAG.lista, CAR.lista, POS.lista,
    tarea('revisor', 'revisor', 'Tu comprobante', 'trabajando', 'Volvió a leer tu foto y tiene una duda sobre un precio.', 230)], { pregunta: PREGUNTA_PRECIO }));
  const entrega = (id) => ({ resumen: '«Tamales Doña Chayo» ya tiene su página en internet. Tus clientes ven tus tamales con su precio y te piden por WhatsApp. También tienes tu cartel para imprimir y 3 publicaciones.',
    enlaces: [{ titulo: 'Tu página', url: URL_PAG }], archivos: archivos(id), comprobante: COMPROBANTE, url_despliegue: 'https://0f3a9c21.cuadrilla-tamales-dona-chayo-0f3a9c21.pages.dev' });
  pon('listo', encargo('listo', 'listo', [JEFE_LISTO, PAG.lista, CAR.lista, POS.lista, REV.lista], { entrega: entrega('listo') }));
  // Un encargo de antes de 8a92ef9: las publicaciones no traen texto.
  const viejo = entrega('listo-viejo');
  viejo.archivos = viejo.archivos.map(({ texto, ...a }) => a);
  pon('listo-viejo', encargo('listo-viejo', 'listo', [JEFE_LISTO, PAG.lista, CAR.lista, POS.lista, REV.lista], { entrega: viejo }));
  // Una prueba técnica que falla: nunca se pliega.
  const conFalla = entrega('listo-con-falla');
  conFalla.comprobante = COMPROBANTE.map((f) => (f.prueba === 'Vista previa al compartir' ? { ...f, resultado: 'fallo', evidencia: 'Al compartir tu enlace no se ve ninguna imagen de tu negocio.' } : f));
  pon('listo-con-falla', encargo('listo-con-falla', 'listo', [JEFE_LISTO, PAG.lista, CAR.lista, POS.lista, REV.lista], { entrega: conFalla }));
  pon('fallo', encargo('fallo', 'fallo', [JEFE_LISTO, PAG.fallo, CAR.pendiente, POS.pendiente, REV.pendiente], { entrega: null }));
  // Kiro cortó por límite de uso (núcleo 590be26, motor.py SIN_CUOTA, texto de r7-uso B5): fallo con sin_cuota y el motivo en la tarea cortada.
  pon('sin-cuota', encargo('sin-cuota', 'fallo', [JEFE_LISTO,
    tarea('pagina', 'pagina', 'Tu página', 'fallo', 'La cuadrilla llegó a su límite de trabajo por ahora. Tu encargo está bien: vuelve a intentarlo más tarde.', 120),
    CAR.pendiente, POS.pendiente, REV.pendiente], { entrega: null, sin_cuota: true }));
  pon('rechazado', encargo('rechazado', 'fallo', [tarea('jefe', 'jefe', 'Entender tu encargo', 'fallo', 'Nos pediste cobrar con tarjeta desde tu página. La cuadrilla no maneja cobros ni dinero.', 30)],
    { rechazado: true, tipo: null, texto: 'Quiero que mi página cobre con tarjeta y me deposite cada día.' }));
  return E;
}

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };
// Imágenes de relleno cuando no hay imágenes reales (--imagenes): un cuadro de color con su nombre.
const relleno = (texto, ancho, alto, fondo) => `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}" viewBox="0 0 ${ancho} ${alto}"><rect width="100%" height="100%" fill="${fondo}"/><text x="50%" y="50%" font-family="Georgia" font-size="${Math.round(ancho / 9)}" text-anchor="middle" fill="#2A1F14">${texto}</text></svg>`;

/**
 * Sirve web/ (o *web*, otra carpeta con los mismos 4 archivos, para las capturas de «antes») con la API falsa.
 * *imagenes*: carpeta opcional con cartel.jpg y post-1..3.jpg para que la entrega se vea con piezas reales.
 * Devuelve { base, recibidos, cerrar }. *recibidos* guarda cada POST con su cuerpo.
 */
export async function servirFalsa({ web = join(RAIZ, 'app', 'backend', 'web'), imagenes = '', puerto = 0 } = {}) {
  const E = encargos();
  const recibidos = [];
  const servidor = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const archivo = (ruta) => { res.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] || 'application/octet-stream' }); res.end(readFileSync(ruta)); };
    if (req.method === 'POST') {
      let cuerpo = '';
      req.on('data', (c) => { cuerpo += c; });
      req.on('end', () => {
        let d = null; try { d = JSON.parse(cuerpo); } catch { /* cuerpo raro */ }
        recibidos.push({ ruta: url.pathname, cuerpo: d });
        if (url.pathname === '/api/encargos') return json({ id: 'planeando', estado: 'recibido' }, 201);
        const m = url.pathname.match(/^\/api\/encargos\/([\w-]+)\/respuesta$/);
        if (m && E[m[1]]) return json({ id: m[1], estado: 'trabajando' });
        json({ error: 'no existe' }, 404);
      });
      return;
    }
    if (url.pathname === '/') return archivo(join(web, 'index.html'));
    const w = url.pathname.match(/^\/web\/(estilos\.css|iconos\.js|cuadrilla\.js)$/);
    if (w) return archivo(join(web, w[1]));
    // El personaje, como api.py (/web/personaje/<ruta>, SUFIJOS_PERSONAJE): solo .js, .css y .webp, sin «..». Sin la carpeta, 404.
    const pj = url.pathname.match(/^\/web\/personaje\/((?:[\w.-]+\/)*[\w-][\w.-]*\.(?:js|css|webp))$/);
    if (pj && !pj[1].split('/').includes('..') && existsSync(join(web, 'personaje', pj[1]))) {
      if (extname(pj[1]) === '.webp') { res.writeHead(200, { 'Content-Type': 'image/webp' }); return res.end(readFileSync(join(web, 'personaje', pj[1]))); }
      return archivo(join(web, 'personaje', pj[1]));
    }
    if (url.pathname === '/api/encargos') return json(Object.values(E).map(([e]) => ({ id: e.id, texto: e.texto, estado: e.estado, creado: e.creado })));
    const e = url.pathname.match(/^\/api\/encargos\/([\w-]+)(\/rastro)?$/);
    if (e) return E[e[1]] ? json(E[e[1]][e[2] ? 1 : 0]) : json({ error: 'no existe' }, 404);
    if (url.pathname.startsWith('/vista/')) return archivo(join(RAIZ, 'herramientas', 'pruebas', 'referencia', 'tamales', 'index.html'));
    // La foto del encargo, como api.py «archivos» (/archivos/<id>/foto.<ext>): solo jpg y, en «listo-viejo», ninguna.
    const f = url.pathname.match(/^\/archivos\/([\w-]+)\/foto\.(jpg|png)$/);
    if (f) {
      if (f[2] !== 'jpg' || f[1] === 'listo-viejo' || !E[f[1]]) { res.writeHead(404); return res.end(); }
      const real = imagenes && join(imagenes, 'menu.jpg');
      if (real && existsSync(real)) return archivo(real);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end(relleno('Menú', 900, 1200, '#FBF6EA'));
    }
    const a = url.pathname.match(/^\/archivos\/[\w-]+\/piezas\/(cartel\.pdf|cartel\.png|post-[123]\.png)$/);
    if (a) {
      const nombre = a[1];
      if (nombre === 'cartel.pdf') { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end('%PDF-1.4\n%falso\n'); }
      const real = imagenes && join(imagenes, nombre.replace('.png', '.jpg'));
      if (real && existsSync(real)) return archivo(real);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end(nombre === 'cartel.png' ? relleno('Cartel', 850, 1100, '#FFF8EA') : relleno(nombre.replace('.png', ''), 1080, 1080, '#F2C14E'));
    }
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => servidor.listen(puerto, '127.0.0.1', ok));
  return { base: `http://127.0.0.1:${servidor.address().port}`, recibidos, cerrar: () => new Promise((ok) => servidor.close(ok)) };
}

// Uso suelto: node app/pruebas/api_falsa.mjs [--puerto 5590] [--web carpeta] [--imagenes carpeta]
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, l) => (v.startsWith('--') ? [...acc, [v.slice(2), l[i + 1]]] : acc), []));
  const s = await servirFalsa({ web: a.web || undefined, imagenes: a.imagenes || '', puerto: Number(a.puerto || 5590) });
  console.log(`API falsa en ${s.base}/  (encargos: ${Object.keys(encargos()).join(', ')})`);
}
