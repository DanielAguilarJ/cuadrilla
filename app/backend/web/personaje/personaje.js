// Cuadrilla · personaje. Módulo autocontenido que la App monta (ver LEEME.md).
//
// Entrada: <script type="module" src="/web/personaje/personaje.js">. Pone window.CuadrillaPersonaje y
// lanza el evento «cuadrilla-personaje-listo». La escena 3D (escena.js + Three.js) se baja aparte y
// después: la línea en palabras simples funciona aunque la escena no llegue o no haya WebGL.
// Ninguna llamada lanza error: si algo falla, la App sigue igual.
import { Guion, limpiarAjuste, prendaPara, COLORES, PRENDAS, PEINADOS, QUIEN, PRENDA_TEXTO, CLAVE } from './guion.js';

const BASE = new URL('.', import.meta.url).href;
const doc = document;

let ajuste = limpiarAjuste(null);
try { ajuste = limpiarAjuste(JSON.parse(localStorage.getItem(CLAVE) || 'null')); } catch (_) { /* sin almacenamiento */ }
const guion = new Guion({ nombreJefe: () => ajuste.nombre });
let prendaVista = prendaPara(ajuste, null); // la prenda que la cuadrilla ya anunció en la línea
const hechas = [];          // acciones ya entregadas a la escena, para recomponerla si se vuelve a montar
const cola = [];
let vista = null;           // {raiz, escenaCaja, linea, vivo, escena}
let tipo = null, tipoMontaje = null;
let ficha = null;           // solo en memoria: la ficha (y su WhatsApp) nunca se guarda en el navegador
let tocando = false, turno = 0, reloj = null, cargaEscena = null, enCurso = null;
const medidas = { montajes: 0, montado: 0, primerCuadroMs: null, cargaMs: null, webgl: null, error: '' };
const anotarError = (err) => { medidas.error = String((err && err.message) || err); };

function hayWebGL() {
  try {
    const c = doc.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (_) { return false; }
}
function css() {
  if (doc.getElementById('cp-estilos')) return;
  const l = doc.createElement('link');
  l.id = 'cp-estilos'; l.rel = 'stylesheet'; l.href = BASE + 'personaje.css';
  doc.head.appendChild(l);
}
function vestido() {
  return { nombre: ajuste.nombre, quien: ajuste.quien, color: COLORES[ajuste.color][1], peinado: ajuste.peinado, prenda: prendaPara(ajuste, tipo), negocio: ficha && ficha.nombre };
}
const vivas = () => hechas.filter((a) => !cola.includes(a));
function ultimaFrase() {
  const a = vivas().pop();
  return a ? a.texto : `${ajuste.nombre} y la cuadrilla esperan tu encargo.`;
}

// ---- la línea en palabras simples (visible) y la región viva (lectores de pantalla) ----
// r8 A-F5: la primera línea que se ve lleva quién es quién (guion.js, presentar).
const conPresenta = (a) => (a.presenta ? `${a.texto} ${a.presenta}` : a.texto);
function decir(texto) {
  if (!vista || !texto) return;
  vista.linea.textContent = texto;
  clearTimeout(reloj);
  // Se anuncia lo que se queda 700 ms: una ráfaga de eventos se lee una vez, no en cascada.
  const v = vista;
  reloj = setTimeout(() => { if (vista === v) v.vivo.textContent = texto; }, 700);
}

// ---- la cola: cada acción se ve completa y en orden; si se juntan muchas, se aceleran ----
function encolar(acciones) {
  const pasadas = [];
  acciones.forEach((a) => {
    if (a.tipo === 'nuevo') { hechas.length = 0; cola.length = 0; if (vista && vista.escena) vista.escena.limpiar(); }
    hechas.push(a);
    if (a.pasada) pasadas.push(a); else cola.push(a);
  });
  if (hechas.length > 400) hechas.splice(0, hechas.length - 400);
  if (pasadas.length && vista) {
    if (vista.escena) vista.escena.recomponer(pasadas);
    if (!cola.length) decir(conPresenta(pasadas[pasadas.length - 1]));
  }
  siguiente();
}
function siguiente() {
  if (tocando || !vista) return;
  const a = cola.shift();
  if (!a) return;
  tocando = true; enCurso = a;
  decir(conPresenta(a));
  const prisa = Math.min(4, 1 + Math.max(0, cola.length - 1) * 0.6);
  const v = vista, mio = ++turno;
  const listo = () => { if (vista !== v || mio !== turno) return; tocando = false; enCurso = null; siguiente(); };
  if (v.escena) {
    try { v.escena.actuar(a, prisa, listo); return; } catch (err) { anotarError(err); }
  }
  // Sin escena (sin WebGL, o mientras carga): el texto se queda lo bastante para leerlo.
  setTimeout(listo, Math.max(500, 1600 / prisa));
}

function montar(contenedor, opciones) {
  try {
    if (!contenedor || !contenedor.appendChild) return false;
    desmontar();
    medidas.montajes++;
    css();
    if (opciones && (opciones.tipo === 'comida' || opciones.tipo === 'servicio')) { tipo = opciones.tipo; tipoMontaje = tipo; prendaVista = prendaPara(ajuste, tipo); }
    const raiz = doc.createElement('div');
    raiz.className = 'cp';
    raiz.innerHTML = '<div class="cp-escena" aria-hidden="true"></div><p class="cp-linea"></p><p class="cp-oculto" aria-live="polite"></p>';
    contenedor.appendChild(raiz);
    const v = vista = { raiz, escenaCaja: raiz.querySelector('.cp-escena'), linea: raiz.querySelector('.cp-linea'), vivo: raiz.querySelector('.cp-oculto'), escena: null };
    v.linea.textContent = ultimaFrase();
    medidas.montado = performance.now();
    const quieta = () => {
      if (vista !== v || v.escenaCaja.querySelector('.cp-quieta')) return;
      const img = doc.createElement('img');
      img.className = 'cp-quieta'; img.alt = '';
      img.src = BASE + (v.escenaCaja.clientWidth <= 900 ? 'quieta-angosta.webp' : 'quieta.webp');
      v.escenaCaja.appendChild(img);
      raiz.classList.add('cp-sin-3d');
    };
    medidas.webgl = hayWebGL();
    if (!medidas.webgl) { quieta(); siguiente(); return true; }
    const t0 = performance.now();
    if (!cargaEscena) cargaEscena = import(BASE + 'escena.js');
    cargaEscena.then((modulo) => {
      if (vista !== v) return;
      medidas.cargaMs = Math.round(performance.now() - t0);
      v.escena = modulo.crear(v.escenaCaja, {
        vestido: Object.assign(vestido(), { prenda: prendaPara(ajuste, tipoMontaje) }),
        alPrimerCuadro: () => { if (medidas.primerCuadroMs === null) medidas.primerCuadroMs = Math.round(performance.now() - medidas.montado); },
        alFallar: (err) => { anotarError(err); if (vista === v) { v.escena = null; quieta(); } },
      });
      if (!v.escena) { quieta(); return; }
      // Lo que ya pasó antes de montar se pone quieto, sin repetir la función.
      v.escena.recomponer(vivas());
      if (tocando) { turno++; tocando = false; enCurso = null; } // lo que estaba en curso sin escena ya se leyó
      siguiente();
    }).catch((err) => { anotarError(err); quieta(); siguiente(); });
    return true;
  } catch (err) { anotarError(err); return false; }
}

function desmontar() {
  try {
    if (!vista) return;
    const v = vista; vista = null; tocando = false; enCurso = null; turno++;
    clearTimeout(reloj);
    if (v.escena) v.escena.destruir();
    v.raiz.remove();
  } catch (err) { anotarError(err); }
}

// Los avisos sueltos de la App llegan en ráfaga en cada sondeo (encargo, tareas, pasos, devueltas, y luego
// estado()). Se juntan y se ordenan como pasaron: las tareas informan, los pasos causan el cambio de estado.
const PRIORIDAD = { tarea: 0, paso: 1, devuelta: 2, encargo: 3, estado: 4 };
const ESTADO_DE = { pregunta: 'necesita_tu_ayuda', listo: 'listo', error: 'fallo' };
const FINALES = ['listo', 'fallo', 'pausa', 'rechazo'];
let lote = [];
function aLote(e) {
  lote.push(e);
  if (lote.length === 1) queueMicrotask(procesarLote);
}
function procesarLote() {
  const l = lote; lote = [];
  l.map((e, i) => [e, i]).sort((a, b) => (PRIORIDAD[a[0].tipo] - PRIORIDAD[b[0].tipo]) || (a[1] - b[1])).forEach(([e]) => {
    try {
      if (e.tipo !== 'estado') { aplicar(guion.recibir(e)); return; }
      // estado(): solo si el guion aún no lo sabe por los eventos (la App manda los dos).
      if (e.nombre === 'esperando') {
        if (guion.estado === null && !hechas.some((a) => a.tipo === 'esperar')) encolar([{ tipo: 'esperar', clave: 's:esperando', actores: ['jefe'], texto: `${ajuste.nombre} y la cuadrilla esperan tu encargo.`, datos: {} }]);
        return;
      }
      aplicar(guion.recibir({ tipo: 'encargo', estado: ESTADO_DE[e.nombre] }));
    } catch (err) { anotarError(err); }
  });
}

function evento(e) {
  try {
    if (e && typeof e === 'object' && ['encargo', 'tarea', 'paso', 'devuelta'].includes(e.tipo) && !e.encargo && !e.rastro) { aLote(e); return 1; }
    return aplicar(guion.recibir(e));
  } catch (err) { anotarError(err); return 0; }
}

function aplicar(nuevas) {
  try {
    // El jefe se viste según el tipo de negocio, como un paso propio después del plan (no antes).
    if (guion.tipo && guion.tipo !== tipo) {
      tipo = guion.tipo;
      const p = prendaPara(ajuste, tipo);
      if (p !== prendaVista) {
        prendaVista = p;
        const i = nuevas.findIndex((a) => a.tipo === 'repartir');
        const v = { tipo: 'vestirse', clave: 'v:' + p, actores: ['jefe'], pasada: false, texto: `${ajuste.nombre} se pone ${PRENDA_TEXTO[p]} ${tipo === 'servicio' ? 'para tus citas' : 'para tu cocina'}.`, datos: { vestido: vestido() } };
        if (i >= 0) { v.pasada = !!nuevas[i].pasada; nuevas.splice(i + 1, 0, v); }
        else if (nuevas.length && nuevas[0].pasada) { v.pasada = true; nuevas.unshift(v); }
        else nuevas.push(v);
      }
    }
    if (nuevas.length) encolar(nuevas);
    return nuevas.length;
  } catch (err) { anotarError(err); return 0; }
}

function fichaPublica(d) {
  try {
    if (!d || typeof d !== 'object') return false;
    const nombre = String(d.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const productos = Array.isArray(d.productos) ? d.productos.length : 0;
    if (d.tipo === 'comida' || d.tipo === 'servicio') tipo = d.tipo;
    ficha = { nombre, tipo };
    const prenda = prendaPara(ajuste, tipo);
    // Si el cambio de ropa por el tipo de negocio aún espera en la cola, lo hace este momento.
    const pendiente = cola.findIndex((a) => a.tipo === 'vestirse');
    if (pendiente >= 0) { const [a] = cola.splice(pendiente, 1); hechas.splice(hechas.indexOf(a), 1); }
    const cambia = pendiente >= 0 || prenda !== prendaVista;
    prendaVista = prenda;
    const para = tipo === 'servicio' ? 'para tus citas' : 'para tu cocina';
    const texto = `${ajuste.nombre} anotó tu negocio${nombre ? `: «${nombre}»` : ''}${productos ? `, ${productos} ${productos === 1 ? 'producto' : 'productos'}` : ''}${d.whatsapp ? ' y tu WhatsApp' : ''}.${cambia ? ` Se pone ${PRENDA_TEXTO[prenda]} ${para}.` : ''}`;
    const a = { tipo: 'anotar', clave: 'f:' + nombre, actores: ['jefe'], texto, datos: { vestido: vestido() } };
    // Si el reparto ya pasó (la App montó a mitad del encargo), la ficha es de antes: el letrero y la ropa
    // se ponen quietos y la línea sigue diciendo lo que pasa ahora (ensayo-personaje.md, falla 4).
    const iReparto = hechas.findIndex((x) => x.tipo === 'repartir');
    // Montada con el encargo ya terminado, el guion da solo el final, sin reparto: la ficha también es de antes.
    const iFinal = hechas.findIndex((x) => FINALES.includes(x.tipo));
    const repartoPasado = iReparto >= 0 && !cola.includes(hechas[iReparto]) && hechas[iReparto] !== enCurso;
    if (repartoPasado || iFinal >= 0) {
      a.pasada = true;
      hechas.splice(repartoPasado ? iReparto + 1 : iFinal, 0, a);
      if (vista && vista.escena) vista.escena.recomponer([a], true);
      return true;
    }
    encolar([a]);
    return true;
  } catch (err) { anotarError(err); return false; }
}

// estado(): pasa por el mismo guion que los eventos, así un estado que ya llegó por evento no se actúa dos veces.
function estadoPublico(nombre) {
  try {
    if (nombre !== 'esperando' && !ESTADO_DE[nombre]) return false;
    aLote({ tipo: 'estado', nombre });
    return true;
  } catch (err) { anotarError(err); return false; }
}

// ---- «Tu cuadrilla»: vista previa en vivo (la misma escena) y guardado en este navegador ----
const sub = (a) => `Así se ve ${a.quien === 'jefa' ? 'tu jefa' : 'tu jefe'} de cuadrilla. Lo guardamos solo en este navegador.`;
function abrirVestidor() {
  try {
    css();
    const viejo = doc.getElementById('cp-vestidor');
    if (viejo) viejo.remove();
    const antes = Object.assign({}, ajuste);
    const d = doc.createElement('dialog');
    d.id = 'cp-vestidor'; d.className = 'cp-hoja';
    d.setAttribute('aria-labelledby', 'cp-hoja-titulo');
    const radios = (nombre, obj, actual, pinta) => Object.keys(obj).map((k) => {
      const [txt, color] = Array.isArray(obj[k]) ? obj[k] : [obj[k], null];
      return `<label class="cp-op"><input type="radio" name="${nombre}" value="${k}"${k === actual ? ' checked' : ''}>` +
        (pinta ? `<span class="cp-muestra" style="background:${color}"></span>` : '') + `<span>${txt}</span></label>`;
    }).join('');
    d.innerHTML = `<form method="dialog" class="cp-hoja-forma">
      <div class="cp-hoja-cabeza"><h2 id="cp-hoja-titulo" tabindex="-1" autofocus>Tu cuadrilla</h2><p data-sub>${sub(ajuste)}</p></div>
      <div class="cp-previa" aria-hidden="true"></div>
      <div class="cp-hoja-campos">
        <fieldset><legend>¿Jefa o jefe?</legend><div class="cp-ops">${radios('quien', QUIEN, ajuste.quien, false)}</div></fieldset>
        <label class="cp-campo"><span>Su nombre</span><input name="nombre" maxlength="18" autocomplete="off" spellcheck="false"></label>
        <fieldset><legend>Color</legend><div class="cp-ops">${radios('color', COLORES, ajuste.color, true)}</div></fieldset>
        <fieldset><legend>Peinado</legend><div class="cp-ops">${radios('peinado', PEINADOS, ajuste.peinado, false)}</div></fieldset>
        <fieldset><legend>En la cabeza</legend><div class="cp-ops">${radios('prenda', PRENDAS, ajuste.prenda, false)}</div></fieldset>
      </div>
      <div class="cp-botones"><button type="button" class="cp-boton cp-secundario" data-cancelar>Cancelar</button><button class="cp-boton cp-principal" value="listo">Guardar</button></div>
    </form>`;
    doc.body.appendChild(d);
    const f = d.querySelector('form');
    f.elements.nombre.value = ajuste.nombre;
    const previa = d.querySelector('.cp-previa');
    const escena = vista && vista.escena;
    if (escena) escena.prestar(previa);
    else { const img = doc.createElement('img'); img.className = 'cp-quieta'; img.src = BASE + 'quieta.webp'; img.alt = ''; previa.appendChild(img); }
    const leerForma = () => limpiarAjuste({ nombre: f.elements.nombre.value, quien: f.elements.quien.value, color: f.elements.color.value, peinado: f.elements.peinado.value, prenda: f.elements.prenda.value });
    const alCambiar = () => { ajuste = leerForma(); if (escena) escena.vestir(vestido()); d.querySelector('[data-sub]').textContent = sub(ajuste); };
    f.addEventListener('input', alCambiar);
    f.addEventListener('change', alCambiar);
    let guardar = false;
    f.addEventListener('submit', () => { guardar = true; });
    d.querySelector('[data-cancelar]').addEventListener('click', () => d.close());
    d.addEventListener('close', () => {
      if (guardar) {
        ajuste = leerForma();
        try { localStorage.setItem(CLAVE, JSON.stringify(ajuste)); } catch (_) { /* sin almacenamiento: dura esta visita */ }
      } else ajuste = antes;
      prendaVista = prendaPara(ajuste, tipo);
      if (escena) { escena.vestir(vestido()); escena.devolver(); }
      if (vista) vista.linea.textContent = guardar ? `Listo: ${ajuste.nombre} ya trae ${PRENDA_TEXTO[prendaPara(ajuste, tipo)]}.` : ultimaFrase();
      d.remove();
    });
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    return true;
  } catch (err) { anotarError(err); return false; }
}

window.CuadrillaPersonaje = {
  montar, evento, ficha: fichaPublica, estado: estadoPublico, abrirVestidor,
  // Agregados (no cambian lo de arriba):
  desmontar,
  ajuste: () => Object.assign({}, ajuste),
  _sonda: () => (vista && vista.escena ? vista.escena._sonda() : null), // solo para pruebas/navegador.mjs
  medidas: () => Object.assign({ desconocidos: guion.desconocidos, acciones: hechas.length, enCola: cola.length },
    medidas, vista && vista.escena ? vista.escena.medidas() : {}),
};
window.dispatchEvent(new Event('cuadrilla-personaje-listo'));
