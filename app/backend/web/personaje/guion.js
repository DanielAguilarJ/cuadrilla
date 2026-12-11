// Cuadrilla · personaje · guion. Convierte lo que la App ya recibe del motor (el encargo y su rastro,
// docs/contrato-api.md) en acciones, en el mismo orden en que pasaron. Si no llega un evento, nadie actúa.
// Sin DOM: lo usan personaje.js en el navegador y pruebas/guion.test.mjs en Node.

const PIEZAS = ['pagina', 'cartel', 'posts'];
const ROL_DE_TAREA = { jefe: 'jefe', pagina: 'pagina', cartel: 'cartel', posts: 'posts', redes: 'posts', revisor: 'revisor' };
const ETIQUETA = { pagina: 'Página', cartel: 'Cartel', posts: 'Posts', revisor: 'Revisor' };
const PRENDA_POR_TIPO = { comida: 'paliacate', servicio: 'gorra' };
const PRENDA_TEXTO = { sombrero: 'el sombrero', gorra: 'la gorra', paliacate: 'el paliacate' };
// Orden dentro del mismo segundo: la herramienta causa el cambio de estado, no al revés.
const ORDEN_FUENTE = { h: 0, d: 1, e: 2 };

const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : NaN; };
function leerJson(s) {
  if (s && typeof s === 'object') return s;
  try { return JSON.parse(String(s || '')); } catch (_) { return null; }
}
// La salida del rastro llega recortada con «…» cuando es larga: se lee el dato suelto.
function dato(s, clave) {
  const j = leerJson(s);
  if (j && clave in j) return j[clave];
  const r = new RegExp('"' + clave + '"\\s*:\\s*(true|false|-?\\d+(?:\\.\\d+)?|"[^"]*")').exec(String(s || ''));
  if (!r) return undefined;
  try { return JSON.parse(r[1]); } catch (_) { return undefined; }
}
const juntar = (n) => (n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1]);
const lista = (piezas) => juntar(piezas.map((p) => ({ pagina: 'la página', cartel: 'el cartel', posts: 'los posts' }[p] || p)));
// Para la línea de abajo: sin direcciones largas de máquina.
const sinDirecciones = (t) => !/https?:\/\/|\.pages\.dev|127\.0\.0\.1|\/Users\//.test(t);

// De qué pieza habla una prueba del comprobante.
function piezaDePrueba(nombre) {
  const n = String(nombre || '').toLowerCase();
  if (/cartel|qr|pdf/.test(n)) return 'cartel';
  if (/post|redes|publicaci/.test(n)) return 'posts';
  return 'pagina';
}

// ---------------------------------------------------------------------------------------------
// Guion: recibe instantáneas (encargo y/o rastro) y devuelve solo las acciones nuevas, en orden.
function Guion(opciones) {
  this.nombreJefe = () => (opciones && opciones.nombreJefe && opciones.nombreJefe()) || 'El jefe';
  this.reiniciar(null);
}
Guion.prototype.reiniciar = function (id) {
  this.id = id;
  this.vistos = new Set();      // claves de eventos ya convertidos en acción (los repetidos no actúan dos veces)
  this.estado = null;           // último estado del encargo que ya actuó
  this.ultima = null;           // última acción emitida
  this.devueltas = new Set();   // piezas devueltas que aún no se rehacen
  this.hechas = new Set();      // piezas que ya se hicieron una vez
  this.tipo = null;
  this.planeo = 0;              // veces que el encargo entró a «planeando»
  this.ultimoRol = null;        // rol de la última herramienta (para saber quién pregunta)
  this.desconocidos = 0;        // eventos que llegaron y no tienen acción
  this.conFoto = false;
};

// *e* es lo que la App tiene en cada sondeo: {encargo, rastro}, o solo uno de los dos.
Guion.prototype.recibir = function (e) {
  if (!e || typeof e !== 'object') { this.desconocidos++; return []; }
  let encargo = null, rastro = null;
  if (e.encargo || e.rastro) { encargo = e.encargo || null; rastro = e.rastro || null; }
  else if (Array.isArray(e.herramientas) || Array.isArray(e.historial)) rastro = e;
  else if (typeof e.estado === 'string' && (Array.isArray(e.tareas) || e.id)) encargo = e;
  else { this.desconocidos++; return []; }
  const id = (encargo && encargo.id) || (rastro && rastro.id) || this.id;
  const salida = [];
  if (id && this.id && id !== this.id) { this.reiniciar(id); salida.push(this.accion('nuevo', 'n:' + id, [], 'Llegó otro encargo. La cuadrilla limpia la mesa.')); }
  if (id) this.id = id;
  // Si es lo primero que vemos de este encargo (la App montó a mitad del camino), lo que ya pasó
  // se pone quieto: solo el paso actual se actúa.
  const fresco = this.vistos.size === 0;
  if (encargo) {
    if (typeof encargo.texto === 'string') this.conFoto = /foto|men[uú]/i.test(encargo.texto);
    if (encargo.tipo) this.tipo = encargo.tipo;
  }
  const propias = [];
  if (rastro) propias.push(...this.desdeRastro(rastro, encargo));
  if (encargo && typeof encargo.estado === 'string') {
    const a = this.desdeEstado(encargo.estado, 'E:' + encargo.estado + ':' + (encargo.actualizado || ''), encargo);
    if (a) propias.push(a);
  }
  const hechas = propias.filter(Boolean);
  if (fresco) hechas.slice(0, -1).forEach((a) => { a.pasada = true; });
  return salida.concat(hechas);
};

Guion.prototype.accion = function (tipo, clave, actores, texto, datos) {
  const a = { tipo, clave, actores, texto, datos: datos || {} };
  this.ultima = a;
  return a;
};

Guion.prototype.desdeRastro = function (r, encargo) {
  const items = [];
  (Array.isArray(r.herramientas) ? r.herramientas : []).forEach((h, i) => {
    if (h && typeof h === 'object') items.push({ f: 'h', t: ms(h.inicio), i: Number.isFinite(h.n) ? h.n : i, clave: 'h:' + (h.n ?? i) + ':' + (h.herramienta || '') + ':' + (h.inicio || ''), h });
  });
  (Array.isArray(r.devoluciones) ? r.devoluciones : []).forEach((d, i) => {
    if (d && typeof d === 'object') items.push({ f: 'd', t: ms(d.cuando), i, clave: 'd:' + d.tarea + ':' + d.cuando, d });
  });
  (Array.isArray(r.historial) ? r.historial : []).forEach((x, i) => {
    if (x && typeof x === 'object') items.push({ f: 'e', t: ms(x.cuando), i, clave: 'e:' + i + ':' + x.estado + ':' + x.cuando, x });
  });
  const nuevos = items.filter((it) => !this.vistos.has(it.clave));
  nuevos.sort((a, b) => {
    const ta = Number.isFinite(a.t) ? a.t : Infinity, tb = Number.isFinite(b.t) ? b.t : Infinity;
    if (Math.floor(ta / 1000) !== Math.floor(tb / 1000)) return ta - tb;
    if (a.f !== b.f) return ORDEN_FUENTE[a.f] - ORDEN_FUENTE[b.f];
    return a.i - b.i;
  });
  const comps = Array.isArray(r.comprobantes) ? r.comprobantes : [];
  const salida = [];
  // Las devoluciones del mismo momento y motivo son una sola acción («devuelve página, cartel y posts»).
  for (let k = 0; k < nuevos.length; k++) {
    const it = nuevos[k];
    this.vistos.add(it.clave);
    if (it.f === 'h') salida.push(this.desdeHerramienta(it.h, comps));
    else if (it.f === 'e') salida.push(this.desdeEstado(it.x.estado, it.clave, encargo, r));
    else {
      const grupo = [it.d];
      while (k + 1 < nuevos.length && nuevos[k + 1].f === 'd' && nuevos[k + 1].d.cuando === it.d.cuando && nuevos[k + 1].d.motivo === it.d.motivo) {
        k++; this.vistos.add(nuevos[k].clave); grupo.push(nuevos[k].d);
      }
      salida.push(this.desdeDevolucion(grupo));
    }
  }
  return salida.filter(Boolean);
};

Guion.prototype.desdeHerramienta = function (h, comps) {
  const nombre = String(h.herramienta || '').replace(/^cuadrilla_/, '');
  const pieza = ROL_DE_TAREA[h.tarea] || null;
  const jefe = this.nombreJefe();
  if (h.rol) this.ultimoRol = h.rol;
  if (h.resultado && h.resultado !== 'ok') {
    const quien = pieza && pieza !== 'jefe' ? pieza : 'jefe';
    const que = { armar_pagina: 'al armar tu página', publicar_pagina: 'al subir tu página', cartel_qr: 'al imprimir tu cartel', posts: 'al hacer tus posts', comprobar: 'al revisar', guardar_plan: 'al guardar el plan' }[nombre] || 'en un paso';
    return this.accion('tropiezo', 'x:' + h.n, [quien], `${quien === 'jefe' ? jefe : ETIQUETA[quien] || jefe}: algo falló ${que}. Lo intenta otra vez.`, { pieza: PIEZAS.includes(quien) ? quien : null });
  }
  const rehacer = (p) => { const r = this.devueltas.has(p) || (this.hechas.has(p) && p !== 'pagina'); this.devueltas.delete(p); this.hechas.add(p); return r; };
  switch (nombre) {
    case 'preguntar':
      return this.accion('preguntar', 'q:' + h.n, ['jefe'], `${jefe} alza la mano: tiene una pregunta para ti.`, { quien: 'jefe' });
    case 'guardar_plan': {
      const entrada = String(h.entrada || '');
      const tipo = dato(entrada, 'tipo') || this.tipo || null;
      if (tipo) this.tipo = tipo;
      let piezas = dato(h.salida, 'piezas');
      if (!Array.isArray(piezas) || !piezas.length) piezas = PIEZAS.slice();
      piezas = piezas.filter((p) => PIEZAS.includes(p));
      const n = dato(h.salida, 'productos');
      return this.accion('repartir', 'h:' + h.n, ['jefe', ...piezas], `${jefe} armó el plan${Number.isFinite(n) ? ` con ${n} productos` : ''} y reparte el trabajo: ${lista(piezas)}.`, { piezas, tipo });
    }
    case 'armar_pagina': {
      const r = this.devueltas.has('pagina');
      this.devueltas.delete('pagina'); this.hechas.add('pagina');
      return this.accion('armar_pagina', 'h:' + h.n, ['pagina'], r ? 'Página: vuelve a armar tu página con el cambio.' : 'Página: arma tu página, bloque por bloque.', { rehacer: r });
    }
    case 'publicar_pagina':
      if (h.rol === 'motor') return this.accion('subir_piezas', 'h:' + h.n, ['cartel', 'posts'], 'La cuadrilla sube tu cartel y tus posts junto a tu página, para que los puedas compartir.', {});
      return this.accion('publicar_pagina', 'h:' + h.n, ['pagina'], 'Página: sube tu página a internet.', {});
    case 'cartel_qr': {
      const r = rehacer('cartel');
      return this.accion('imprimir_cartel', 'h:' + h.n, ['cartel'], r ? 'Cartel: vuelve a imprimir tu cartel con el código QR.' : 'Cartel: imprime tu cartel con el código QR.', { rehacer: r });
    }
    case 'posts': {
      const r = rehacer('posts');
      let n = dato(h.salida, 'posts');
      if (!Number.isFinite(n)) n = dato(h.entrada, 'cantidad');
      if (!Number.isFinite(n)) n = 3;
      n = Math.max(1, Math.min(5, n));
      return this.accion('escribir_posts', 'h:' + h.n, ['posts'], `Posts: ${r ? 'vuelve a escribir' : 'escribe'} ${n} publicaciones para tus redes.`, { n, rehacer: r });
    }
    case 'guardar_lectura': {
      const n = dato(h.salida, 'productos');
      return this.accion('leer_menu', 'h:' + h.n, ['revisor'], `Revisor: vuelve a leer tu menú con su lupa${Number.isFinite(n) ? ` (${n} productos)` : ''} para comparar los precios.`, {});
    }
    case 'comprobar': {
      const fin = ms(h.fin), ini = ms(h.inicio);
      let comp = comps.find((c) => { const t = ms(c.cuando); return t >= ini - 1000 && t <= fin + 3000; });
      let todoOk = dato(h.salida, 'todo_ok');
      let pruebas = dato(h.salida, 'pruebas');
      let fallas = dato(h.salida, 'fallas');
      if (comp) {
        if (typeof todoOk !== 'boolean') todoOk = !!comp.todo_ok;
        const filas = Array.isArray(comp.comprobante) ? comp.comprobante : [];
        if (!Number.isFinite(pruebas)) pruebas = filas.length;
        if (!Array.isArray(fallas)) fallas = filas.filter((f) => f.resultado !== 'ok').map((f) => f.prueba);
      }
      if (!Array.isArray(fallas)) fallas = [];
      if (typeof todoOk !== 'boolean') todoOk = fallas.length === 0;
      const marcas = {};
      PIEZAS.forEach((p) => { marcas[p] = 'ok'; });
      fallas.forEach((f) => { marcas[piezaDePrueba(f)] = 'fallo'; });
      if (todoOk) return this.accion('sellar', 'h:' + h.n, ['revisor'], `Revisor: comprobó ${Number.isFinite(pruebas) ? pruebas + ' pruebas' : 'cada pieza'} con su lupa y sella todo con la palomita azul.`, { marcas });
      const malas = PIEZAS.filter((p) => marcas[p] === 'fallo');
      const n = fallas.length || 1;
      return this.accion('marcar', 'h:' + h.n, ['revisor'], `Revisor: ${n === 1 ? '1 prueba no pasó' : n + ' pruebas no pasaron'}${fallas[0] ? ` («${fallas[0]}»)` : ''}. Marca en rojo ${lista(malas)}.`, { marcas });
    }
    case 'devolver':
      return null; // la devolución misma llega en rastro.devoluciones, con su motivo: ahí actúa
    default:
      this.desconocidos++;
      return null; // herramienta sin acción propia: nadie finge hacer algo
  }
};

Guion.prototype.desdeDevolucion = function (grupo) {
  const piezas = [];
  grupo.forEach((d) => { const p = ROL_DE_TAREA[d.tarea]; if (PIEZAS.includes(p) && !piezas.includes(p)) piezas.push(p); });
  if (!piezas.length) { this.desconocidos++; return null; }
  piezas.forEach((p) => this.devueltas.add(p));
  const motivo = String(grupo[0].motivo || '').trim();
  const conMotivo = motivo && motivo.length <= 110 && sinDirecciones(motivo) ? `: ${motivo}` : '';
  const clave = 'd:' + piezas.join(',') + ':' + grupo[0].cuando;
  if (grupo[0].origen === 'persona') {
    return this.accion('devolver', clave, ['jefe', ...piezas], `Con tu respuesta, ${this.nombreJefe()} devuelve ${lista(piezas)} para rehacer${piezas.length > 1 ? 'los' : 'lo'}${conMotivo}.`, { piezas, origen: 'persona' });
  }
  const quien = juntar(piezas.map((p) => ETIQUETA[p]));
  return this.accion('devolver', clave, ['revisor', ...piezas], `Revisor: le devuelve ${lista(piezas)} a ${quien} para que ${piezas.length > 1 ? 'los rehagan' : 'lo rehaga'}${conMotivo}.`, { piezas, origen: 'revisor' });
};

Guion.prototype.desdeEstado = function (estado, clave, encargo, rastro) {
  if (this.vistos.has(clave) && clave.startsWith('E:')) return null;
  this.vistos.add(clave);
  if (estado === this.estado) return null; // el mismo estado otra vez (por historial y por el encargo): no actúa dos veces
  const antes = this.estado;
  this.estado = estado;
  const jefe = this.nombreJefe();
  switch (estado) {
    case 'recibido':
      return this.accion('recibir', clave, ['jefe'], `Llegó tu encargo. ${jefe} lo recibe.`, {});
    case 'planeando':
      this.planeo++;
      if (this.planeo > 1 || antes === 'necesita_tu_ayuda') return this.accion('leer_respuesta', clave, ['jefe'], `${jefe} lee tu respuesta y sigue con el plan.`, {});
      return this.accion('leer_foto', clave, ['jefe'], this.conFoto ? `${jefe} lee tu encargo y la foto de tu menú.` : `${jefe} lee tu encargo.`, {});
    case 'necesita_tu_ayuda': {
      // ¿Quién pregunta? Lo dice el encargo («de»); si no viene, quien trabajó al último.
      let de = encargo && encargo.estado === 'necesita_tu_ayuda' && encargo.pregunta && encargo.pregunta.de;
      if (!de) de = this.ultimoRol === 'revisor' ? 'revisor' : 'jefe';
      if (this.ultima && this.ultima.tipo === 'preguntar' && de === 'jefe') return null; // la herramienta «preguntar» ya alzó la mano
      return this.accion('preguntar', clave, [de], de === 'revisor' ? 'Revisor: alza la mano. Quiere confirmar un precio contigo.' : `${jefe} alza la mano: tiene una pregunta para ti.`, { quien: de });
    }
    case 'trabajando':
      return this.accion('trabajar', clave, PIEZAS.slice(), 'Página, Cartel y Posts se ponen a trabajar.', {});
    case 'revisando':
      return this.accion('revisar', clave, ['revisor'], 'Revisor: toma su lupa para revisar cada pieza.', {});
    case 'listo':
      return this.accion('listo', clave, ['jefe', 'pagina', 'cartel', 'posts', 'revisor'], '¡Listo! Tu encargo está terminado y revisado.', {});
    case 'fallo': {
      const rechazado = encargo && encargo.rechazado === true;
      if (rechazado) return this.accion('rechazo', clave, ['jefe'], `${jefe} niega con la cabeza: este encargo no lo podemos hacer.`, {});
      const motivo = (rastro && rastro.motivo_fallo) || '';
      return this.accion('fallo', clave, ['jefe'], `${jefe} se encoge de hombros: ${motivo && sinDirecciones(motivo) ? motivo.replace(/^el jefe /i, "").replace(/^./, (c) => c.toLowerCase()) : 'no pudimos terminar tu encargo.'}`, {});
    }
    default:
      this.desconocidos++;
      return null;
  }
};

// ---------------------------------------------------------------------------------------------
// Lo que la persona elige en «Tu cuadrilla». Se guarda en este navegador.
const CLAVE = 'cuadrilla:personaje';
const COLORES = {
  anil: ['Añil', '#2A4FA8'], grana: ['Grana', '#B0302A'], nopal: ['Nopal', '#3C7A4A'],
  cempa: ['Cempasúchil', '#E39A12'], rosa: ['Rosa mexicano', '#D23A78'],
};
const PRENDAS = { auto: 'Según mi negocio', sombrero: 'Sombrero', gorra: 'Gorra', paliacate: 'Paliacate' };
const AJUSTE_BASE = { nombre: 'Chuy', color: 'anil', prenda: 'auto' };
function limpiarAjuste(a) {
  const r = Object.assign({}, AJUSTE_BASE);
  if (a && typeof a === 'object') {
    if (typeof a.nombre === 'string' && a.nombre.trim()) r.nombre = a.nombre.replace(/[<>]/g, '').trim().slice(0, 18);
    if (COLORES[a.color]) r.color = a.color;
    if (PRENDAS[a.prenda]) r.prenda = a.prenda;
  }
  return r;
}
const prendaPara = (ajuste, tipo) => (ajuste.prenda !== 'auto' ? ajuste.prenda : PRENDA_POR_TIPO[tipo] || 'sombrero');

export { Guion, limpiarAjuste, prendaPara, piezaDePrueba, COLORES, PRENDAS, PRENDA_TEXTO, CLAVE };
