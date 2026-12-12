// Cuadrilla · personaje · guion. Convierte lo que la App ya recibe del motor (el encargo y su rastro,
// docs/contrato-api.md) en acciones, en el mismo orden en que pasaron. Si no llega un evento, nadie actúa.
// Sin DOM: lo usan personaje.js en el navegador y pruebas/guion.test.mjs en Node.
//
// Acepta dos formas de evento:
//  1. {encargo, rastro}: lo que la App tiene en cada sondeo (o solo el encargo, o solo el rastro). Es la
//     forma completa: trae la hora de cada paso, el resultado del revisor y el motivo de un fallo.
//  2. Los avisos sueltos que manda hoy la App (cuadrilla.js, «Personaje 3D»): {tipo:'encargo', estado},
//     {tipo:'tarea', id, rol, estado}, {tipo:'paso', tarea, rol, hecho, resultado} y {tipo:'devuelta', tarea, rol}.

const PIEZAS = ['pagina', 'cartel', 'posts'];
const ROL_DE_TAREA = { jefe: 'jefe', pagina: 'pagina', cartel: 'cartel', posts: 'posts', redes: 'posts', revisor: 'revisor' };
// Cada muñeca tiene un nombre y un oficio fijos (la plaquita de su base dice lo mismo).
const NOMBRE = { pagina: 'Lupe', cartel: 'Toño', posts: 'Rosa', revisor: 'Don Beto' };
const OFICIO = { pagina: 'tu página', cartel: 'tu cartel', posts: 'tus posts', revisor: 'el revisor' };
const PRENDA_POR_TIPO = { comida: 'paliacate', servicio: 'gorra' };
const PRENDA_TEXTO = { sombrero: 'el sombrero', gorra: 'la gorra', paliacate: 'el paliacate' };
// Orden dentro del mismo segundo: la herramienta causa el cambio de estado, no al revés.
const ORDEN_FUENTE = { h: 0, d: 1, e: 2 };
// Lo que dice la App (cuadrilla.js, HECHO) de cada herramienta, al revés.
const HERRAMIENTA_DE_HECHO = {
  'Te hizo una pregunta': 'cuadrilla_preguntar', 'Repartió el trabajo': 'cuadrilla_guardar_plan', 'Armó tu página': 'cuadrilla_armar_pagina',
  'La subió a internet': 'cuadrilla_publicar_pagina', 'Subió tus piezas junto a tu página': 'publicar_pagina', 'Hizo tu cartel con su QR': 'cuadrilla_cartel_qr',
  'Hizo tus publicaciones': 'cuadrilla_posts', 'Volvió a leer tu mensaje y tu foto': 'cuadrilla_guardar_lectura', 'Comprobó cada pieza': 'cuadrilla_comprobar',
  'Regresó una pieza para rehacerla': 'cuadrilla_devolver',
};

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
const lista = (piezas) => juntar(piezas.map((p) => OFICIO[p] || p));
const nombres = (piezas) => juntar(piezas.map((p) => NOMBRE[p] || p));
// Para la línea de abajo: sin direcciones largas de máquina.
const sinDirecciones = (t) => !/https?:\/\/|\.pages\.dev|127\.0\.0\.1|\/Users\//.test(t);
const enOrden = (s) => PIEZAS.filter((p) => s.has(p));
const ACTIVA = (estado) => estado === 'trabajando' || estado === 'revisando';
// r8 A-F5: a 390 px las plaquitas no se leen, así que la primera línea que se ve dice quién es quién.
const presentacion = (jefe) => `${jefe} dirige; Lupe hace tu página, Toño tu cartel, Rosa tus posts y Don Beto revisa todo.`;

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
  this.plan = null;             // piezas del plan (Set), cuando el jefe lo guarda
  this.devueltas = new Set();   // piezas devueltas que aún no se rehacen
  this.hechas = new Set();      // piezas que ya se hicieron una vez
  this.enTrabajo = new Set();   // piezas que ya se pusieron a trabajar en este «trabajando»
  this.tareas = {};             // pieza -> estado de su tarea, si el encargo lo trae
  this.tipo = null;
  this.planeo = 0;              // veces que el encargo entró a «planeando»
  this.ultimoRol = null;        // rol de la última herramienta (para saber quién pregunta)
  this.motivo = '';             // el último motivo de fallo que se vio en el rastro
  this.desconocidos = 0;        // eventos que llegaron y no tienen acción
  this.nAviso = 0;              // contador de avisos sueltos de la App
  this.conFoto = false;
};

// Las piezas que ya son de este encargo: las del plan, las que se hicieron y las que la App dice que hay.
Guion.prototype.piezasDelEncargo = function () {
  const s = new Set(this.plan || []);
  this.hechas.forEach((p) => s.add(p));
  Object.keys(this.tareas).forEach((p) => s.add(p));
  return enOrden(s);
};

Guion.prototype.leerTareas = function (encargo) {
  (encargo && Array.isArray(encargo.tareas) ? encargo.tareas : []).forEach((t) => {
    const p = ROL_DE_TAREA[t && (t.rol || t.id)];
    if (PIEZAS.includes(p)) this.tareas[p] = t.estado;
  });
};

// *e* es lo que la App tiene en cada sondeo: {encargo, rastro}, o solo uno de los dos, o un aviso suelto.
Guion.prototype.recibir = function (e) {
  if (!e || typeof e !== 'object') { this.desconocidos++; return []; }
  if (['encargo', 'tarea', 'paso', 'devuelta'].includes(e.tipo) && !e.encargo && !e.rastro) return this.desdeAviso(e);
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
    this.leerTareas(encargo);
  }
  if (rastro && rastro.motivo_fallo) this.motivo = String(rastro.motivo_fallo);
  const propias = [];
  if (rastro) propias.push(...this.desdeRastro(rastro, encargo));
  if (encargo && typeof encargo.estado === 'string') {
    const a = this.desdeEstado(encargo.estado, 'E:' + encargo.estado + ':' + (encargo.actualizado || ''), encargo, rastro);
    if (a) propias.push(a);
  }
  const entra = this.entran('T:' + ((encargo && encargo.actualizado) || this.vistos.size));
  if (entra) propias.push(entra);
  const hechas = propias.filter(Boolean);
  if (fresco) hechas.slice(0, -1).forEach((a) => { a.pasada = true; });
  return this.presentar(salida.concat(hechas));
};

// r8 A-F1: con el encargo en «trabajando», una tarea que pasa de pendiente a trabajando entra en ese momento.
Guion.prototype.entran = function (clave) {
  if (this.estado !== 'trabajando') return null;
  const nuevas = PIEZAS.filter((p) => ACTIVA(this.tareas[p]) && !this.enTrabajo.has(p));
  if (!nuevas.length) return null;
  nuevas.forEach((p) => this.enTrabajo.add(p));
  return this.accion('trabajar', clave + ':' + nuevas.join(','), nuevas, `${nombres(nuevas)} ${nuevas.length > 1 ? 'se ponen' : 'se pone'} a trabajar en ${lista(nuevas)}.`, { piezas: nuevas });
};

// r8 A-F5: la primera acción que se ve (no las pasadas) lleva quién es quién.
Guion.prototype.presentar = function (acciones) {
  if (this.presentado) return acciones;
  const a = acciones.find((x) => !x.pasada && x.tipo !== 'nuevo');
  if (a) { this.presentado = true; a.presenta = presentacion(this.nombreJefe()); }
  return acciones;
};

// Los avisos sueltos de la App: no traen hora ni resultado del revisor, así que se actúa lo que dicen y nada más.
Guion.prototype.desdeAviso = function (e) {
  const n = ++this.nAviso;
  if (e.tipo === 'tarea') {
    const p = ROL_DE_TAREA[e.rol || e.id];
    if (PIEZAS.includes(p)) this.tareas[p] = e.estado;
    const a = this.entran('A:' + n); // solo actúa si entra a trabajar ahora; lo demás, con su paso
    return this.presentar(a ? [a] : []);
  }
  if (e.tipo === 'encargo') {
    if (typeof e.estado !== 'string') { this.desconocidos++; return []; }
    const encargo = { estado: e.estado, rechazado: e.rechazado === true, sin_cuota: e.sin_cuota === true, pregunta: e.pregunta || null, tareas: e.tareas || [] };
    this.leerTareas(encargo);
    const a = this.desdeEstado(e.estado, 'A:' + n, encargo, e.motivo ? { motivo_fallo: e.motivo } : null);
    return this.presentar(a ? [a] : []);
  }
  if (e.tipo === 'paso') {
    const herramienta = e.herramienta || HERRAMIENTA_DE_HECHO[e.hecho];
    if (!herramienta) { this.desconocidos++; return []; }
    const rol = herramienta === 'publicar_pagina' ? 'motor' : e.rol === 'jefe' || e.rol === 'revisor' ? e.rol : 'trabajador';
    const a = this.desdeHerramienta({ n: 'A' + n, rol, tarea: e.tarea || e.rol, herramienta, resultado: e.resultado || 'ok', entrada: '{}', salida: '{}', sinResultado: true }, []);
    return this.presentar(a ? [a] : []);
  }
  const a = this.desdeDevolucion([{ tarea: e.tarea || e.rol, cuando: 'A' + n, motivo: e.motivo || '', origen: e.origen || null }]);
  return this.presentar(a ? [a] : []);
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
      // En el rastro, una devolución sin «origen» es del revisor (el motor solo marca las de la persona).
      salida.push(this.desdeDevolucion(grupo.map((d) => Object.assign({}, d, { origen: d.origen || 'revisor' }))));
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
    return this.accion('tropiezo', 'x:' + h.n, [quien], `${quien === 'jefe' ? jefe : NOMBRE[quien] || jefe} tuvo un problema ${que}.`, { pieza: PIEZAS.includes(quien) ? quien : null });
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
      if (!Array.isArray(piezas) || !piezas.length) piezas = Object.keys(this.tareas); // los avisos de la App: las tareas que creó el plan
      if (!piezas.length) piezas = PIEZAS.slice();
      piezas = enOrden(new Set(piezas.map((p) => ROL_DE_TAREA[p] || p)));
      this.plan = new Set(piezas);
      const n = dato(h.salida, 'productos');
      const reparto = juntar(piezas.map((p) => `${OFICIO[p]} a ${NOMBRE[p]}`));
      return this.accion('repartir', 'h:' + h.n, ['jefe', ...piezas], `${jefe} armó el plan${Number.isFinite(n) ? ` con ${n} productos` : ''} y reparte el trabajo: ${reparto}.`, { piezas, tipo });
    }
    case 'armar_pagina': {
      const r = this.devueltas.has('pagina');
      this.devueltas.delete('pagina'); this.hechas.add('pagina');
      return this.accion('armar_pagina', 'h:' + h.n, ['pagina'], r ? 'Lupe vuelve a armar tu página con el cambio.' : 'Lupe arma tu página.', { rehacer: r });
    }
    case 'publicar_pagina':
      if (h.rol === 'motor') {
        const subidas = this.piezasDelEncargo().filter((p) => p !== 'pagina');
        if (!subidas.length) return null;
        return this.accion('subir_piezas', 'h:' + h.n, subidas, `La cuadrilla sube ${lista(subidas)} junto a tu página, para que los puedas compartir.`, { piezas: subidas });
      }
      return this.accion('publicar_pagina', 'h:' + h.n, ['pagina'], 'Lupe sube tu página a internet.', {});
    case 'cartel_qr': {
      const r = rehacer('cartel');
      return this.accion('imprimir_cartel', 'h:' + h.n, ['cartel'], r ? 'Toño vuelve a imprimir tu cartel con el código QR.' : 'Toño imprime tu cartel con el código QR.', { rehacer: r });
    }
    case 'posts': {
      const r = rehacer('posts');
      let n = dato(h.salida, 'posts');
      if (!Number.isFinite(n)) n = dato(h.entrada, 'cantidad');
      if (!Number.isFinite(n)) n = 3;
      n = Math.max(1, Math.min(5, n));
      return this.accion('escribir_posts', 'h:' + h.n, ['posts'], `Rosa ${r ? 'vuelve a escribir' : 'escribe'} ${n} publicaciones para tus redes.`, { n, rehacer: r });
    }
    case 'guardar_lectura': {
      const n = dato(h.salida, 'productos');
      // r11: sin foto no hay menú que releer. El motor dice en el rastro si el encargo traía foto («foto», como
      // _fuente en motor.py); un rastro de antes no lo dice, y entonces se adivina por el texto, como en leer_foto.
      const foto = dato(h.salida, 'foto');
      const fuente = !(typeof foto === 'boolean' ? foto : this.conFoto) ? 'tu mensaje' : this.tipo === 'servicio' ? 'tu lista de precios' : 'tu menú';
      return this.accion('leer_menu', 'h:' + h.n, ['revisor'], `Don Beto vuelve a leer ${fuente} con su lupa${Number.isFinite(n) ? ` (${n} ${this.tipo === 'servicio' ? 'servicios' : 'productos'})` : ''} para comparar los precios.`, {});
    }
    case 'comprobar': {
      const piezas = this.piezasDelEncargo();
      if (h.sinResultado) {
        // Sin el comprobante no se sabe qué pasó: camina con la lupa y no sella nada. Sella «listo» o marca «devuelta».
        return this.accion('sellar', 'h:' + h.n, ['revisor'], 'Don Beto comprueba cada pieza con su lupa.', { marcas: {}, piezas });
      }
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
      // Solo se sella lo que existe: las piezas del plan o las que se hicieron.
      const marcas = {};
      piezas.forEach((p) => { marcas[p] = 'ok'; });
      fallas.forEach((f) => { const p = piezaDePrueba(f); if (p in marcas) marcas[p] = 'fallo'; });
      if (todoOk) return this.accion('sellar', 'h:' + h.n, ['revisor'], `Don Beto comprobó ${Number.isFinite(pruebas) ? pruebas + ' pruebas' : 'cada pieza'} con su lupa y le pone a cada pieza su sello de «Revisado».`, { marcas, piezas });
      const malas = piezas.filter((p) => marcas[p] === 'fallo');
      const n = fallas.length || 1;
      return this.accion('marcar', 'h:' + h.n, ['revisor'], `Don Beto: ${n === 1 ? '1 prueba no pasó' : n + ' pruebas no pasaron'}${fallas[0] ? ` («${fallas[0]}»)` : ''}. Marca «No pasa» en ${lista(malas)}.`, { marcas, piezas });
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
  piezas.forEach((p) => { this.devueltas.add(p); this.enTrabajo.delete(p); });
  // El motivo del núcleo ya trae su punto: se le quita para no terminar en «..» (integracion-personaje.md).
  const motivo = String(grupo[0].motivo || '').trim().replace(/[\s.]+$/, '');
  const conMotivo = motivo && motivo.length <= 110 && sinDirecciones(motivo) ? `: ${motivo}` : '';
  const clave = 'd:' + piezas.join(',') + ':' + grupo[0].cuando;
  // el pronombre concuerda con la pieza: tu página → la, tu cartel → lo, tus posts → los
  const los = piezas.length > 1 || piezas[0] === 'posts' ? 'los' : piezas[0] === 'pagina' ? 'la' : 'lo';
  if (grupo[0].origen === 'persona') {
    return this.accion('devolver', clave, ['jefe', ...piezas], `Con tu respuesta, ${this.nombreJefe()} le pide a ${nombres(piezas)} que rehagan ${lista(piezas)}${conMotivo}.`.replace(/a (\S+) que rehagan/, (m, x) => (piezas.length === 1 ? `a ${x} que rehaga` : m)), { piezas, origen: 'persona' });
  }
  if (grupo[0].origen === 'revisor' || conMotivo) {
    return this.accion('devolver', clave, ['revisor', ...piezas], `Don Beto le devuelve ${lista(piezas)} a ${nombres(piezas)} para que ${piezas.length > 1 ? 'los rehagan' : los + ' rehaga'}${conMotivo}.`, { piezas, origen: 'revisor' });
  }
  // Un aviso de la App sin motivo ni origen: se sabe qué vuelve, no quién lo pidió.
  return this.accion('devolver', clave, piezas, `Hay que rehacer ${lista(piezas)}: ${piezas.length > 1 ? 'vuelven' : 'vuelve'} con ${nombres(piezas)}.`, { piezas, origen: null });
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
      return this.accion('preguntar', clave, [de], de === 'revisor' ? 'Don Beto alza la mano: quiere confirmar un precio contigo.' : `${jefe} alza la mano: tiene una pregunta para ti.`, { quien: de });
    }
    case 'trabajando': {
      // r8 A-F1: si el encargo trae el estado de cada tarea, trabaja solo quien la tiene en
      // «trabajando» o «revisando», como dice la App; las pendientes esperan y entran al cambiar (entran()).
      // Sin estados de tarea: lo devuelto, y del plan lo que aún no se hace.
      const conTareas = PIEZAS.filter((p) => p in this.tareas);
      let quienes;
      if (conTareas.length) quienes = conTareas.filter((p) => ACTIVA(this.tareas[p]));
      else {
        const s = new Set(this.devueltas);
        const base = this.plan ? [...this.plan] : [];
        base.forEach((p) => { if (!this.hechas.has(p)) s.add(p); });
        quienes = enOrden(s);
      }
      this.enTrabajo = new Set(quienes);
      if (!quienes.length) return this.accion('trabajar', clave, [], 'La cuadrilla sigue con tu encargo.', { piezas: [] });
      return this.accion('trabajar', clave, quienes, `${nombres(quienes)} ${quienes.length > 1 ? 'se ponen' : 'se pone'} a trabajar en ${lista(quienes)}.`, { piezas: quienes });
    }
    case 'revisando':
      return this.accion('revisar', clave, ['revisor'], 'Don Beto toma su lupa para revisar cada pieza.', {});
    case 'listo': {
      if (encargo) Object.keys(this.tareas).forEach((p) => { if (this.tareas[p] === 'lista') this.hechas.add(p); });
      const piezas = this.piezasDelEncargo();
      return this.accion('listo', clave, ['jefe', ...piezas, 'revisor'], '¡Listo! Tu encargo está terminado y revisado.', { piezas });
    }
    case 'fallo': {
      const rechazado = encargo && encargo.rechazado === true;
      const tareaMala = encargo && Array.isArray(encargo.tareas) ? encargo.tareas.find((t) => t && t.estado === 'fallo' && t.detalle) : null;
      const detalle = tareaMala ? String(tareaMala.detalle) : '';
      if (rechazado) {
        const por = detalle && sinDirecciones(detalle) && detalle.length <= 160 ? ` ${detalle}` : '';
        return this.accion('rechazo', clave, ['jefe'], `${jefe} niega con la cabeza: este encargo no lo podemos hacer.${por}`, {});
      }
      if (encargo && encargo.sin_cuota === true) {
        // No es un fracaso de la persona: es una pausa de nuestro lado.
        // Sin jerga (r7, c5): el texto largo con qué hacer lo pone la pantalla de la App.
        return this.accion('pausa', clave, ['jefe'], `${jefe} y la cuadrilla hacen una pausa: llegaron a su límite de trabajo por ahora.`, {});
      }
      if (rastro && rastro.motivo_fallo) this.motivo = String(rastro.motivo_fallo);
      const motivo = [this.motivo, detalle].find((m) => m && sinDirecciones(m) && m.length <= 200) || '';
      const dicho = motivo ? motivo.replace(/^el jefe /i, '').replace(/\.?$/, '.').replace(/^./, (c) => c.toLowerCase()) : 'no pudimos terminar tu encargo.';
      return this.accion('fallo', clave, ['jefe'], `${jefe} se encoge de hombros: ${dicho} Puedes intentarlo otra vez con más detalle de tu negocio.`, { motivo });
    }
    default:
      this.desconocidos++;
      return null;
  }
};

// La ficha llega cuando el jefe anota el negocio, antes de repartir. Si ya hay una acción de después
// (el reparto o cualquier paso posterior, como al montarse en «devuelto»), la ficha es de antes: va quieta
// en ese lugar y no tapa la línea de lo que pasa ahora. Devuelve dónde ponerla, o -1 si se actúa ahora.
// *pendiente(a)*: la acción aún no se ve (en la cola o en curso).
const ANTES_DE_ANOTAR = ['recibir', 'leer_foto', 'preguntar', 'leer_respuesta', 'nuevo', 'anotar', 'vestirse'];
// r9 (ui-r3.md §4): *estado* es el del encargo según el guion. Si ya va más allá del plan (trabajando, revisando,
// listo, fallo, o una pregunta con el reparto ya hecho), la ficha también es de antes aunque llegue después de
// evento(): la línea sigue diciendo lo que pasa ahora (servicio, revisando, devuelto y devuelto-precio).
const MAS_ALLA_DEL_PLAN = ['trabajando', 'revisando', 'listo', 'fallo'];
function lugarDeFicha(acciones, pendiente, estado) {
  const i = acciones.findIndex((a) => !ANTES_DE_ANOTAR.includes(a.tipo));
  const avanzado = MAS_ALLA_DEL_PLAN.includes(estado) || (estado === 'necesita_tu_ayuda' && i >= 0);
  if (i < 0) return avanzado ? Math.max(0, acciones.length - 1) : -1; // antes de la última, que es la de ahora
  if (acciones[i].tipo === 'repartir' && pendiente(acciones[i])) return avanzado ? i : -1; // el reparto aún no se ve: la ficha va antes
  return acciones[i].tipo === 'repartir' ? i + 1 : i;
}

// ---------------------------------------------------------------------------------------------
// Lo que la persona elige en «Tu cuadrilla». Se guarda en este navegador.
// Sin los colores que ya llevan Lupe (nopal), Toño (grana), Rosa (rosa mexicano) y Don Beto (negro).
const CLAVE = 'cuadrilla:personaje';
const COLORES = {
  anil: ['Añil', '#2A4FA8'], cempa: ['Cempasúchil', '#E39A12'], turquesa: ['Turquesa', '#1E8C8A'], barro: ['Barro', '#9A5631'],
};
const PRENDAS = { auto: 'Según mi negocio', sombrero: 'Sombrero', gorra: 'Gorra', paliacate: 'Paliacate' };
const PEINADOS = { corto: 'Corto', trenzas: 'Trenzas', chongo: 'Chongo' };
const QUIEN = { jefe: 'Jefe', jefa: 'Jefa' };
const AJUSTE_BASE = { nombre: 'Chuy', quien: 'jefe', color: 'anil', peinado: 'corto', prenda: 'auto' };
function limpiarAjuste(a) {
  const r = Object.assign({}, AJUSTE_BASE);
  if (a && typeof a === 'object') {
    if (typeof a.nombre === 'string' && a.nombre.trim()) r.nombre = a.nombre.replace(/[<>]/g, '').trim().slice(0, 18);
    if (QUIEN[a.quien]) r.quien = a.quien;
    if (COLORES[a.color]) r.color = a.color;
    if (PEINADOS[a.peinado]) r.peinado = a.peinado;
    if (PRENDAS[a.prenda]) r.prenda = a.prenda;
  }
  return r;
}
const prendaPara = (ajuste, tipo) => (ajuste.prenda !== 'auto' ? ajuste.prenda : PRENDA_POR_TIPO[tipo] || 'sombrero');

export { Guion, lugarDeFicha, limpiarAjuste, prendaPara, piezaDePrueba, COLORES, PRENDAS, PEINADOS, QUIEN, PRENDA_TEXTO, CLAVE, NOMBRE, OFICIO };
