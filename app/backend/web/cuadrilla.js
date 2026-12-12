// Cuadrilla · pantallas de la persona, conectadas a la API v1 (docs/contrato-api.md).
// Textos: diseno/v1/LEEME.md y el pase de UX r1 (entregas/ui-r1.md, con la crítica revision/r5-plan-ux.md).
// El grabador del video (app/pruebas/grabar_encargo.mjs) usa #texto, #foto, #enviar, #tel, #formPregunta, .opcion,
// #otra, #libre, #c-ver y #e-piezas: no cambiarlos.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ZONA = 'America/Mexico_City';

  // rol -> [etiqueta, icono, cómo se nombra lo que hace]
  const ROLES = {
    jefe: ['Jefe', 'jefe', 'el reparto'], marca: ['Marca', 'marca', 'tu marca'], pagina: ['Página', 'pagina', 'tu página'],
    cartel: ['Cartel', 'cartel', 'tu cartel'], redes: ['Redes', 'redes', 'tus publicaciones'], revisor: ['Revisor', 'revisor', 'la revisión'],
  };
  const rolDe = (r) => ROLES[r] || [r.charAt(0).toUpperCase() + r.slice(1), 'lapiz', r];
  const etapaDe = (r) => (r === 'jefe' ? 'jefe' : r === 'revisor' ? 'revisor' : 'ayudantes');
  const ESTADO_TAREA = {
    pendiente: ['En espera', 'espera'], trabajando: ['Trabajando', null], revisando: ['En revisión', 'lupa'],
    lista: ['Lista', 'check'], fallo: ['Falló', 'x'],
  };
  const TITULAR = {
    recibido: 'Recibimos tu encargo', planeando: 'El jefe está repartiendo el trabajo', trabajando: 'La cuadrilla está trabajando',
    revisando: 'El revisor está comprobando todo', listo: 'Tu encargo está listo', necesita_tu_ayuda: 'Necesitamos algo de ti',
    fallo: 'No pudimos terminar tu encargo',
  };
  // Estado del encargo en «Tus encargos»: [palabra, clase de la pastilla, icono]
  const ESTADO_ENCARGO = {
    recibido: ['Trabajando', 'trabajando', 'reloj'], planeando: ['Trabajando', 'trabajando', 'reloj'], trabajando: ['Trabajando', 'trabajando', 'reloj'],
    revisando: ['En revisión', 'trabajando', 'lupa'], necesita_tu_ayuda: ['Te necesita', 'ayuda', 'pregunta'], listo: ['Listo', 'lista', 'check'],
    fallo: ['No se pudo', 'fallo', 'x'],
  };
  // Lo que hizo cada herramienta, en palabras (b5 de r5-plan-ux): nunca el nombre de la herramienta.
  const HECHO = {
    cuadrilla_preguntar: 'Te hizo una pregunta', cuadrilla_guardar_plan: 'Repartió el trabajo', cuadrilla_armar_pagina: 'Armó tu página',
    cuadrilla_publicar_pagina: 'La subió a internet', publicar_pagina: 'Subió tus piezas junto a tu página', cuadrilla_cartel_qr: 'Hizo tu cartel con su QR',
    cuadrilla_posts: 'Hizo tus publicaciones', cuadrilla_guardar_lectura: 'Volvió a leer tu mensaje y tu foto', cuadrilla_comprobar: 'Comprobó cada pieza',
    cuadrilla_devolver: 'Regresó una pieza para rehacerla',
  };
  const PANTALLAS = ['s-pedir', 's-trabajo', 's-pregunta', 's-comprobante', 's-entrega', 's-rechazado', 's-fallo'];

  // ---- utilidades ----------------------------------------------------------------
  // «5:05 p.m.» sin cortarse entre la hora y el «p.m.».
  const hora = (iso) => new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: ZONA }).replace(/\s/g, '\u00a0');
  const dia = (iso) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: ZONA });
  const fechaLarga = (iso) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: ZONA }) + ', ' + hora(iso);
  const diaHora = (iso) => (dia(iso) === dia(new Date().toISOString()) ? 'hoy' : dia(iso)) + ', ' + hora(iso);
  function fechaSello(iso) {
    const d = new Date(iso);
    const p = (o) => d.toLocaleDateString('es-MX', { ...o, timeZone: ZONA });
    return `${p({ day: '2-digit' })} ${p({ month: 'short' }).replace('.', '').toUpperCase()} ${p({ year: 'numeric' })}`;
  }
  const y = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1]);
  const direccion = (url) => String(url || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  // Direcciones dentro de la evidencia en letra de máquina. Se buscan en el texto crudo
  // y cada trozo se escapa por separado, para no partir una entidad HTML.
  const DIR = /(https?:\/\/[^\s,;)«»]+|wa\.me\/[^\s,;)«»]+|[\w.-]+\.pages\.dev[^\s,;)«»]*)/g;
  function conCodigo(t) {
    const s = String(t ?? '');
    let out = '', i = 0;
    for (const m of s.matchAll(DIR)) {
      let d = m[0], fin = m.index + d.length;
      if (d.endsWith('.')) { d = d.slice(0, -1); fin -= 1; }
      out += esc(s.slice(i, m.index)) + `<code>${esc(d)}</code>`;
      i = fin;
    }
    return out + esc(s.slice(i));
  }
  async function api(ruta, cuerpo) {
    let r;
    try {
      r = await fetch(ruta, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {});
    } catch (_) {
      throw Object.assign(new Error('sin conexión'), { red: true });
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || String(r.status)), { status: r.status });
    return d;
  }
  // Errores en palabras de la persona y con qué hacer (b9): nunca el texto del navegador ni el del servidor.
  function humano(err, que) {
    if (err && err.red) return 'No pudimos hablar con la cuadrilla. Revisa que Cuadrilla siga abierta en esta Mac y vuelve a intentarlo; lo que escribiste sigue aquí.';
    if (err && (err.status === 413 || /foto|imagen/i.test(err.message))) return 'No pudimos usar esa foto. Prueba con otra o toma una nueva.';
    if (que === 'respuesta') return 'No se mandó tu respuesta. Vuelve a intentarlo en un momento.';
    return 'Algo falló de nuestro lado. Vuelve a intentarlo en un momento; lo que escribiste sigue aquí.';
  }
  // B1 (r7-uso): un aviso que queda fuera de la pantalla se trae a la vista, o en el celular parece que el botón no hizo nada.
  function decirError(caja, t) {
    caja.textContent = t || ''; caja.hidden = !t;
    if (!t) return;
    const r = caja.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) caja.scrollIntoView({ block: 'center' });
  }
  const guardar = (id, datos) => { try { sessionStorage.setItem('cuadrilla:' + id, JSON.stringify(datos)); } catch (_) { /* sin espacio: no pasa nada */ } };
  const leer = (id) => { try { return JSON.parse(sessionStorage.getItem('cuadrilla:' + id) || 'null'); } catch (_) { return null; } };
  let pantallaActual = null;
  function mostrar(id, titulo) {
    PANTALLAS.forEach((p) => { $('#' + p).hidden = p !== id; });
    document.title = titulo ? `${titulo} · Cuadrilla` : 'Cuadrilla';
    // Al cambiar de pantalla, el foco va a su título: el lector de pantalla dice dónde está la persona.
    if (pantallaActual && pantallaActual !== id) {
      const h = $('#' + id + ' h1');
      if (h) h.focus({ preventScroll: true });
    }
    pantallaActual = id;
  }
  function anunciar(t) { if (t) $('#anuncio').textContent = t; }
  function cita(pantalla, e) {
    const m = $('#' + pantalla);
    m.querySelector('.cita-texto').textContent = e.texto;
    const img = m.querySelector('.foto-mini'), ver = img.closest('.foto-ver'), g = leer(e.id);
    // Sin miniatura si el navegador no sabe dibujar la foto (HEIC en Chrome); se pinta una sola vez por foto.
    img.onerror = () => { img.dataset.rota = '1'; ver.hidden = true; };
    const foto = (g && g.foto) || '';
    if (img.dataset.foto !== String(foto.length) + foto.slice(-32)) {
      img.dataset.foto = String(foto.length) + foto.slice(-32); img.dataset.rota = '';
      if (foto) img.src = foto;
    }
    ver.hidden = !foto || img.dataset.rota === '1';
  }
  // B12 (r7-uso): la miniatura abre la foto completa, para revisarla antes de contestar «$30, dice tu foto».
  document.querySelectorAll('.foto-ver').forEach((b) => b.addEventListener('click', () => {
    const d = $('#fotoGrande');
    d.querySelector('img').src = b.querySelector('img').src;
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }));

  // ---- Dictado --------------------------------------------------------------------
  // La API de voz del navegador (SpeechRecognition) en es-MX. El texto entra donde está el cursor mientras la persona
  // habla y queda editable. Electron (Deska) trae la API pero falla con «network», así que ahí no hay botón; y si el
  // primer intento falla con network, not-allowed o service-not-allowed, el botón se quita por esta sesión del navegador.
  const SIN_DICTADO = 'cuadrilla:sin-dictado';
  // B3 (r7-uso): «not-allowed» es la persona que dijo «Bloquear»; puede dar permiso y volver a tocar, así que el botón se queda.
  const FALLA_DE_ENTRADA = ['network', 'service-not-allowed', 'language-not-supported'];
  const DICTADO_ERROR = {
    'not-allowed': 'No diste permiso al micrófono. Para dictar, toca el candado junto a la dirección, elige Permitir y toca «Dictar» otra vez. También puedes escribirlo.',
    'service-not-allowed': 'Este navegador no tiene el dictado activado. Puedes escribirlo con el teclado.',
    'language-not-supported': 'Este navegador no dicta en español. Puedes escribirlo con el teclado.',
    network: 'El dictado necesita internet y no respondió. Revisa tu conexión o escríbelo con el teclado.',
    'no-speech': 'No te oímos. Acércate al micrófono y toca «Dictar» otra vez.',
    'audio-capture': 'No encontramos un micrófono. Conecta uno o escríbelo con el teclado.',
  };
  const Reconocedor = window.SpeechRecognition || window.webkitSpeechRecognition;
  const hayDictado = () => {
    if (!Reconocedor || /\bElectron\//.test(navigator.userAgent)) return false;
    try { return sessionStorage.getItem(SIN_DICTADO) !== '1'; } catch (_) { return true; }
  };
  let dictadoFunciono = false, dictadoActivo = null;
  function quitarDictado() {
    try { sessionStorage.setItem(SIN_DICTADO, '1'); } catch (_) { /* sin almacenamiento: se quita solo en esta pantalla */ }
    document.querySelectorAll('[data-dictar]').forEach((b) => { b.hidden = true; });
    document.querySelectorAll('.dictado-nota').forEach((n) => { n.hidden = true; });
  }
  function terminarDictado() { if (dictadoActivo) dictadoActivo.stop(); }
  // *caja*: el <div class="dictado"> con su botón, su estado y su nota; *campo*: el textarea o input donde se escribe.
  function montarDictado(caja, campo) {
    if (!caja || !campo || !hayDictado()) return;
    caja.hidden = false;
    const boton = caja.querySelector('[data-dictar]'), estado = caja.querySelector('.dictado-estado');
    const etiqueta = boton.querySelector('span'), icono = boton.querySelector('use');
    const decir = (t, tipo) => { estado.textContent = t; caja.dataset.aviso = tipo || ''; };
    function poner(escuchando) {
      caja.dataset.estado = escuchando ? 'escuchando' : '';
      etiqueta.textContent = escuchando ? 'Terminar' : 'Dictar';
      icono.setAttribute('href', escuchando ? '#i-detener' : '#i-microfono');
      boton.setAttribute('aria-pressed', escuchando ? 'true' : 'false');
    }
    poner(false);
    boton.addEventListener('click', () => {
      if (caja.dataset.estado === 'escuchando') { terminarDictado(); campo.focus(); return; }
      terminarDictado();
      // Lo que ya está escrito se conserva: lo dictado entra entre lo de antes y lo de después del cursor.
      const ini = campo.selectionStart ?? campo.value.length, fin = campo.selectionEnd ?? ini;
      const antes = campo.value.slice(0, ini), despues = campo.value.slice(fin);
      const sepAntes = antes && !/\s$/.test(antes) ? ' ' : '', sepDespues = despues && !/^\s/.test(despues) ? ' ' : '';
      let oido = '', error = '', propio = false;
      const r = new Reconocedor();
      r.lang = 'es-MX'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
      r.onresult = (ev) => {
        let t = '';
        for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
        oido = t.replace(/\s+/g, ' ').trim();
        if (!oido) return;
        dictadoFunciono = true;
        const nuevo = antes + sepAntes + oido;
        propio = true;
        campo.value = (nuevo + sepDespues + despues).slice(0, campo.maxLength > 0 ? campo.maxLength : undefined);
        campo.setSelectionRange(nuevo.length, nuevo.length);
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        propio = false;
      };
      r.onerror = (ev) => {
        error = ev.error || 'desconocido';
        if (error === 'aborted') return;
        if (FALLA_DE_ENTRADA.includes(error) && !dictadoFunciono) {
          quitarDictado();
          decir(DICTADO_ERROR[error], 'error');
          return;
        }
        decir(DICTADO_ERROR[error] || 'El dictado se detuvo. Toca «Dictar» otra vez o escríbelo con el teclado.', 'error');
      };
      r.onend = () => {
        if (dictadoActivo === r) dictadoActivo = null;
        campo.removeEventListener('input', alEscribir);
        poner(false);
        if (error && error !== 'aborted') return;
        if (oido) decir('Revisa lo que escribimos y corrígelo si hace falta.', 'listo');
        else decir(DICTADO_ERROR['no-speech'], 'error');
      };
      // Si la persona escribe mientras dicta, manda ella: se deja de escuchar y se queda lo que hay.
      const alEscribir = () => { if (!propio) terminarDictado(); };
      campo.addEventListener('input', alEscribir);
      dictadoActivo = r;
      poner(true);
      decir('Te escucho. Habla con calma; el texto va apareciendo en la caja.', 'escuchando');
      try { r.start(); } catch (_) { error = 'start'; quitarDictado(); decir('Este navegador no pudo empezar a dictar. Puedes escribirlo con el teclado.', 'error'); r.onend(); }
    });
  }

  // ---- Tus encargos (b8): la lista vive en este navegador (localStorage), sin cuentas ni servidor nuevo ----------
  const MIS = 'cuadrilla:mis-encargos';
  const misLeer = () => { try { const l = JSON.parse(localStorage.getItem(MIS) || '[]'); return Array.isArray(l) ? l.filter((x) => x && /^[\w-]+$/.test(x.id)) : []; } catch (_) { return []; } };
  const misGuardar = (l) => { try { localStorage.setItem(MIS, JSON.stringify(l.slice(0, 8))); } catch (_) { /* sin espacio: la lista no se guarda */ } };
  const misAgregar = (id, t, creado) => misGuardar([{ id, texto: String(t || '').slice(0, 300), creado }, ...misLeer().filter((x) => x.id !== id)]);
  async function pintarMis() {
    const l = misLeer(), sec = $('#misEncargos');
    if (!l.length) { sec.hidden = true; return; }
    let estados = null;
    try { estados = Object.fromEntries((await api('/api/encargos')).map((e) => [e.id, e.estado])); } catch (_) { /* sin conexión: la lista sin estado */ }
    const vivos = estados ? l.filter((x) => x.id in estados) : l;
    if (estados && vivos.length !== l.length) misGuardar(vivos);
    sec.hidden = !vivos.length;
    $('#misLista').innerHTML = vivos.map((x) => {
      const [palabra, clase, icono] = (estados && ESTADO_ENCARGO[estados[x.id]]) || ['', '', ''];
      return `<li><a class="mi-encargo" href="#/e/${x.id}"><span class="mi-texto">${esc(x.texto)}</span><span class="mi-pie">${palabra
        ? `<span class="estado e-${clase}"><svg class="i"><use href="#i-${icono}"/></svg>${palabra}</span>` : ''}<span class="chico suave">${x.creado ? esc(diaHora(x.creado)) : ''}</span></span>
        <svg class="i i-flecha"><use href="#i-flecha"/></svg></a></li>`;
    }).join('');
  }

  // ---- Lo que este navegador recuerda del negocio (localStorage), sin cuentas ni servidor nuevo ---------------
  // Sale del plan que guardó el jefe («negocio» en GET /api/encargos/{id}) o del WhatsApp que la persona respondió.
  // Solo se manda con un encargo mientras se ve en Pedir («Va con tu encargo lo que ya sabemos…»); «Empezar de cero»
  // lo olvida, y lo de encargos anteriores a ese momento ya no vuelve.
  const NEGOCIO = 'cuadrilla:negocio';
  const corto = (t, n) => (typeof t === 'string' ? t.trim().slice(0, n) : '');
  function limpiarNegocio(n) {
    if (!n || typeof n !== 'object') return null;
    const productos = (Array.isArray(n.productos) ? n.productos : []).slice(0, 40)
      .map((p) => ({ nombre: corto(p && p.nombre, 80), precio: p && (typeof p.precio === 'number' || typeof p.precio === 'string') ? p.precio : '' }))
      .filter((p) => p.nombre && p.precio !== '');
    const r = { nombre: corto(n.nombre, 80), tipo: ['comida', 'servicio'].includes(n.tipo) ? n.tipo : '', productos,
      whatsapp: /^\d{11,15}$/.test(String(n.whatsapp || '')) ? String(n.whatsapp) : '' };
    return r.nombre || r.whatsapp ? r : null;
  }
  const memoria = () => { try { return JSON.parse(localStorage.getItem(NEGOCIO) || 'null') || {}; } catch (_) { return {}; } };
  const recordado = () => limpiarNegocio(memoria());
  // *parte*: lo nuevo que se supo del encargo creado a las *creado* (se junta con lo que ya se recordaba).
  function recordar(parte, creado) {
    const m = memoria();
    if (m.desde && creado && Date.parse(creado) < Date.parse(m.desde)) return; // de antes de «Empezar de cero»
    const nuevo = limpiarNegocio({ ...(limpiarNegocio(m) || {}), ...parte });
    if (!nuevo) return;
    const s = JSON.stringify({ ...nuevo, desde: m.desde || '' });
    try { if (localStorage.getItem(NEGOCIO) !== s) localStorage.setItem(NEGOCIO, s); } catch (_) { /* sin espacio: no se recuerda */ }
  }
  const cosas = (n, k) => (n.tipo === 'servicio' ? (k === 1 ? 'servicio' : 'servicios') : (k === 1 ? 'producto' : 'productos'));
  const verTel = (w) => (/^52\d{10}$/.test(w) ? `${w.slice(2, 4)} ${w.slice(4, 8)} ${w.slice(8)}` : w ? '+' + w : '');
  const verPrecio = (p) => (typeof p === 'number' ? '$' + (Number.isInteger(p) ? p : p.toFixed(2)) : /^\$/.test(p) ? p : '$' + p);
  // El acento toma el color del tipo de negocio (estilos.css, «Acento por tipo de negocio»); sin tipo, el azul.
  function tono(tipo) {
    const t = ['comida', 'servicio'].includes(tipo) ? tipo : '';
    if ((document.documentElement.dataset.tipo || '') !== t) document.documentElement.dataset.tipo = t;
  }

  // ---- (a) Pedir -------------------------------------------------------------------
  const form = $('#form'), texto = $('#texto'), inputFoto = $('#foto'), errorPedir = $('#errorPedir');
  const AVISO = 'Tarda unos minutos. Si nos falta algo, como tu número de WhatsApp, te lo preguntamos.';
  function pintarRecuerdo() {
    const n = recordado();
    $('#recuerdo').hidden = !n;
    $('#saludo').hidden = !(n && n.nombre);
    if (n && n.nombre) $('#saludo b').textContent = n.nombre;
    if (n) {
      const partes = [];
      if (n.nombre) partes.push(`Para ${n.nombre}`);
      if (n.productos.length) partes.push(`${n.productos.length} ${cosas(n, n.productos.length)}`);
      if (n.whatsapp) partes.push(`WhatsApp ${verTel(n.whatsapp)}`);
      $('#recuerdoTexto').innerHTML = partes.map((x) => `<span class="dato">${esc(x)}</span>`).join('<span class="sep"> · </span>');
    }
    // Quien ya vino sabe cómo funciona: los ejemplos son para la primera vez.
    $('.ejemplos').hidden = !!n;
    $('#aviso').textContent = n && n.whatsapp ? 'Tarda unos minutos. Si nos falta algo, te lo preguntamos.' : AVISO;
    tono(n && n.tipo);
  }
  // Nada recordado se usa sin que se vea: solo lo que está a la vista en «Va con tu encargo…».
  function loQueSeVe() {
    const n = recordado(), x = {};
    if (!n || $('#recuerdo').hidden) return x;
    if (n.whatsapp) x.whatsapp = n.whatsapp;
    if (n.nombre) x.negocio = { nombre: n.nombre, ...(n.tipo ? { tipo: n.tipo } : {}), productos: n.productos.map(({ nombre, precio }) => ({ nombre, precio })) };
    return x;
  }
  $('#empezarCero').addEventListener('click', () => {
    try { localStorage.setItem(NEGOCIO, JSON.stringify({ desde: new Date().toISOString() })); } catch (_) { /* sin almacenamiento */ }
    pintarRecuerdo();
    texto.focus();
    anunciar('Listo, empezamos de cero. Ya no recordamos tu negocio en este navegador.');
  });
  let fotoDatos = null, ejemploConFoto = false, avisoFoto = '';
  montarDictado($('[data-dictado="texto"]'), texto);
  const conFoto = (si) => form.classList.toggle('con-foto', si);
  texto.addEventListener('input', () => decirError(errorPedir, ''));
  document.querySelectorAll('.ejemplo').forEach((b) => b.addEventListener('click', () => {
    texto.value = b.dataset.texto;
    decirError(errorPedir, '');
    ejemploConFoto = !!b.dataset.foto;
    // b6: el ejemplo de la foto abre el selector de fotos (cámara o galería); los otros dejan escribir.
    if (ejemploConFoto && !fotoDatos) inputFoto.click();
    else texto.focus();
  }));
  // La foto se reduce a 1600 px y JPEG antes de mandarla: pesa menos y se lee igual.
  function reducir(archivo) {
    return new Promise((ok, mal) => {
      const lector = new FileReader();
      lector.onerror = mal;
      lector.onload = () => {
        const img = new Image();
        // Una foto que este navegador no sabe abrir (la HEIC del iPhone en Chrome) va tal cual: la API la convierte
        // (app/backend/fotos.py, 40e1c7e). Si no es una imagen, la API la rechaza y aquí se dice en palabras.
        img.onerror = () => ok(lector.result);
        img.onload = () => {
          const lado = Math.max(img.width, img.height), k = Math.min(1, 1600 / lado);
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          ok(c.toDataURL('image/jpeg', 0.86));
        };
        img.src = lector.result;
      };
      lector.readAsDataURL(archivo);
    });
  }
  inputFoto.addEventListener('change', async () => {
    const f = inputFoto.files[0]; if (!f) return;
    if (f.size > 20 * 1024 * 1024) {
      inputFoto.value = ''; fotoDatos = null; conFoto(false);
      decirError(errorPedir, 'Esa foto pesa más de 20 MB. Prueba con otra o toma una nueva.'); return;
    }
    try {
      fotoDatos = await reducir(f);
      // Sin miniatura si el navegador no la sabe dibujar (HEIC en Chrome): un ícono de foto con el nombre del archivo.
      const mini = $('#fotoMini'), icono = $('#fotoIcono'), nombre = $('#fotoNombre');
      mini.hidden = false; icono.hidden = true; nombre.textContent = 'La cuadrilla la va a leer.';
      mini.onerror = () => { mini.hidden = true; icono.hidden = false; nombre.textContent = `${f.name}. La cuadrilla la va a leer.`; };
      mini.src = fotoDatos; conFoto(true); decirError(errorPedir, '');
      anunciar('Tu foto está lista.');
    } catch (_) {
      inputFoto.value = ''; fotoDatos = null; conFoto(false);
      decirError(errorPedir, 'No pudimos abrir esa foto. Prueba con otra o toma una nueva.');
    }
  });
  $('#quitarFoto').addEventListener('click', () => { inputFoto.value = ''; fotoDatos = null; conFoto(false); inputFoto.focus(); anunciar('Quitaste la foto.'); });
  // *extra*: el whatsapp y el negocio que la persona vio en Pedir (loQueSeVe), o los mismos del encargo que se repite.
  async function mandar(textoEncargo, foto, extra = {}) {
    const cuerpo = { texto: textoEncargo.trim() || 'Te mando una foto.', ...extra };
    if (foto) cuerpo.foto = foto;
    const d = await api('/api/encargos', cuerpo);
    guardar(d.id, { texto: cuerpo.texto, foto: foto || null, extra });
    misAgregar(d.id, cuerpo.texto, new Date().toISOString());
    location.hash = '#/e/' + d.id;
  }
  // «Te mando la foto…» sin foto: se avisa una vez; si vuelve a tocar sin cambiar nada, se manda igual.
  const diceFoto = (t) => /\b(te mando|aqu[ií] (va|est[aá])|te env[ií]o|adjunto)\b.{0,40}\bfoto\b/i.test(t);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    terminarDictado();
    if (!texto.value.trim() && !fotoDatos) {
      decirError(errorPedir, hayDictado() ? 'Escribe tu encargo, díctalo o manda una foto para empezar.' : 'Escribe tu encargo o manda una foto para empezar.');
      texto.focus({ preventScroll: true }); return;
    }
    if (!fotoDatos && (ejemploConFoto || diceFoto(texto.value)) && avisoFoto !== texto.value) {
      avisoFoto = texto.value;
      decirError(errorPedir, 'Falta tu foto: toca «Mandar una foto» y elige la de tu menú. Si no tienes, toca «Hacer mi encargo» otra vez.');
      inputFoto.focus({ preventScroll: true }); return;
    }
    const boton = $('#enviar');
    boton.disabled = true; boton.textContent = 'Mandando tu encargo…';
    decirError(errorPedir, '');
    try { await mandar(texto.value, fotoDatos, loQueSeVe()); }
    catch (e) { decirError(errorPedir, humano(e, 'encargo')); }
    finally { boton.disabled = false; boton.textContent = 'Hacer mi encargo'; }
  });
  function pantallaPedir(params) {
    mostrar('s-pedir');
    decirError(errorPedir, '');
    if (params.get('texto') !== null) texto.value = params.get('texto');
    $('#pistaRechazo').hidden = params.get('de') !== 'rechazo';
    pintarRecuerdo();
    pintarMis();
  }

  // ---- (b) Trabajando -----------------------------------------------------------------
  const molde = $('#t-tarea');
  let antes = {}, idPintado = null;
  function pastilla(estado) {
    const [t, icono] = ESTADO_TAREA[estado] || [estado, null];
    return icono ? `<svg class="i"><use href="#i-${icono}"/></svg>${t}` : `<span class="puntos" aria-hidden="true"><i></i><i></i><i></i></span>${t}`;
  }
  // Qué hizo cada tarea, con su hora. Un intento que falló y luego salió no se cuenta; si es el último, «lo intenta otra vez».
  // Si el encargo traía foto: la guardada en este navegador, o lo que dice el revisor, que con foto lee «tu menú» o «tu
  // lista de precios» y sin foto «tu mensaje» (motor.py, _fuente). La API no trae ese dato; sin señal, no se nombra la foto.
  const traiaFoto = (e, textos = []) => { const g = leer(e.id); return !!(g && g.foto) || textos.some((s) => /tu (menú|lista de precios|foto)/.test(s || '')); };
  function pasos(llamadas, conFoto) {
    const l = llamadas.filter((x, i) => x.resultado === 'ok' || !llamadas.slice(i + 1).some((z) => z.herramienta === x.herramienta && z.resultado === 'ok'));
    return l.slice(-3).map((x) => {
      const hecho = x.herramienta === 'cuadrilla_guardar_lectura' && !conFoto ? 'Volvió a leer tu mensaje' : HECHO[x.herramienta] || 'Trabajó en su parte';
      return `<li><time>${esc(hora(x.inicio))}</time>${x.resultado === 'ok' ? esc(hecho) : `${esc(hecho)}: no salió a la primera y lo intenta otra vez`}</li>`;
    }).join('');
  }
  function ahoraTexto(e) {
    if (e.estado === 'recibido') return 'Tu encargo está en la fila. El jefe lo toma en cuanto termine el anterior.';
    if (e.estado === 'planeando') return 'El jefe está leyendo tu encargo para ver qué hace cada ayudante.';
    if (e.estado === 'revisando') return 'El revisor abre tu página, lee el QR de tu cartel y revisa tus publicaciones. Si algo falla, se lo regresa al ayudante.';
    const nombre = (t) => rolDe(t.rol)[2];
    const haciendo = e.tareas.filter((t) => t.estado === 'trabajando' || t.estado === 'revisando').map(nombre);
    const despues = e.tareas.filter((t) => t.estado === 'pendiente').map(nombre);
    let s = haciendo.length ? `Ahora se ${haciendo.length > 1 || /^tus /.test(haciendo[0]) ? 'están' : 'está'} haciendo ${y(haciendo)}.` : '';
    if (despues.length) s += ` Después: ${y(despues)}.`;
    return s.trim();
  }
  // Pruebas en palabras de la persona (b4): las 6 que ella entiende arriba, las técnicas plegadas.
  const PRUEBA_SIMPLE = {
    'La página abre': 'Tu página abre', 'Productos y precios': 'Tus productos están con su precio', 'Servicios y precios': 'Tus servicios están con su precio',
    'Botones de WhatsApp': 'El botón de WhatsApp lleva a tu número', 'QR del cartel': 'El código QR del cartel lleva a tu página',
    'Cartel en PDF': 'El cartel se imprime en una hoja carta', 'Posts para redes': 'Tus publicaciones están listas y llevan tu enlace',
  };
  const PRUEBA_TECNICA = {
    'Sin formularios': 'Tu página no pide datos en formularios', 'Sin recursos de terceros': 'Todo se carga desde tu propia página',
    'Vista previa al compartir': 'Al compartir tu enlace se ve una imagen',
  };
  // Por qué el revisor regresó una pieza, dicho como falla (el nombre de la prueba dice lo que debía pasar).
  const FALLA = {
    'La página abre': 'tu página no abría', 'Productos y precios': 'faltaba un producto o un precio', 'Servicios y precios': 'faltaba un servicio o un precio',
    'Botones de WhatsApp': 'un botón de WhatsApp no llevaba a tu número', 'QR del cartel': 'el código QR no llevaba a tu página',
    'Cartel en PDF': 'el cartel no salió bien en PDF', 'Posts para redes': 'una publicación no estaba bien', 'Sin formularios': 'la página tenía un formulario',
    'Sin recursos de terceros': 'la página cargaba algo de otro sitio', 'Vista previa al compartir': 'faltaba la imagen para compartir',
  };
  const fallaDe = (prueba) => FALLA[prueba] || (/^Precio: /.test(prueba) ? `el precio de ${prueba.slice(8)} no coincidía` : 'no pasó una de sus pruebas');
  const esPrecio = (f) => /^(Precio|Producto): /.test(f.prueba);
  const nombrePrueba = (f) => PRUEBA_SIMPLE[f.prueba] || PRUEBA_TECNICA[f.prueba] || f.prueba;
  function filaPrueba(f, extra = '') {
    const ok = f.resultado === 'ok';
    return `<li data-resultado="${ok ? 'ok' : 'fallo'}"><span class="marca-prueba" aria-hidden="true"><svg class="i"><use href="#i-${ok ? 'check' : 'x'}"/></svg></span>
      <p class="prueba-nombre">${esc(nombrePrueba(f))}</p><p class="prueba-resultado">${ok ? 'Bien' : 'No funciona'}</p>
      <p class="prueba-evidencia">${conCodigo(f.evidencia)}</p>${extra}</li>`;
  }
  // Las pruebas de precio, una por producto, van dentro de «Tus productos están con su precio».
  function filaPrecio(f) {
    // Sin el punto que cierra la frase del núcleo: «Tú confirmaste $22.» da «$22» (como deska/app.js, precioDe).
    // r11 t5 falla 3: «El revisor leyó «desde $450» en tu mensaje…» (comparar.py) da «Desde $450», como la página.
    const ok = f.resultado === 'ok', nombre = f.prueba.replace(/^(Precio|Producto): /, ''), ev = String(f.evidencia),
      desde = ev.match(/«desde (\$\s?\d+(?:[.,]\d+)*)»/), precio = desde ? 'Desde ' + desde[1] : (ev.match(/\$\s?\d+(?:[.,]\d+)*/) || [''])[0];
    return `<li data-resultado="${ok ? 'ok' : 'fallo'}"><svg class="i i-chico" aria-hidden="true"><use href="#i-${ok ? 'check' : 'x'}"/></svg>
      <span class="precio-nombre">${esc(nombre)}${ok ? '' : `<span class="precio-mal">${esc(f.evidencia)}</span>`}</span>${ok && precio ? `<span class="precio-valor">${esc(precio)}</span>` : ''}
      <span class="oculto">${ok ? 'bien' : 'no funciona'}</span></li>`;
  }
  // Reparte un comprobante: [filas de arriba (HTML), filas técnicas (HTML), cuántas técnicas]
  function repartirPruebas(comp, conFoto) {
    const precios = comp.filter(esPrecio), resto = comp.filter((f) => !esPrecio(f));
    const subPrecios = precios.length ? `<div class="precios"><p class="chico suave">El revisor volvió a leer cada precio en tu mensaje${conFoto ? ' y tu foto' : ''}:</p><ul>${precios.map(filaPrecio).join('')}</ul></div>` : '';
    let arriba = '', tecnicas = '', n = 0, puso = false;
    for (const f of resto) {
      const productos = f.prueba === 'Productos y precios' || f.prueba === 'Servicios y precios';
      if (PRUEBA_SIMPLE[f.prueba] || f.resultado !== 'ok') { arriba += filaPrueba(f, productos ? subPrecios : ''); if (productos) puso = true; }
      else { tecnicas += filaPrueba(f); n++; }
    }
    if (subPrecios && !puso) arriba = filaPrueba({ prueba: 'Productos y precios', resultado: precios.every((f) => f.resultado === 'ok') ? 'ok' : 'fallo', evidencia: '' }, subPrecios) + arriba;
    return [arriba, tecnicas, n];
  }
  // El nombre del negocio (en el subtítulo) y la ficha de lo que entendió el jefe: solo con el plan guardado, nunca relleno.
  const negocioDe = (e) => (e.negocio && e.negocio.nombre ? limpiarNegocio(e.negocio) : null);
  // Devuelve lo que se anuncia cuando la ficha aparece.
  function pintarFicha(e) {
    const n = negocioDe(e), nueva = $('#ficha').hidden && !!n;
    $('#ficha').hidden = !n;
    if (!n) return '';
    $('#fichaModo').textContent = n.tipo === 'servicio' ? 'Citas' : 'Pedidos';
    $('#fichaFilaWhats').hidden = !n.whatsapp;
    $('#fichaWhats').textContent = verTel(n.whatsapp);
    const k = n.productos.length;
    $('#fichaSub').hidden = !k;
    $('#fichaSub').textContent = `Tus ${cosas(n, 2)} (${k})`;
    $('#fichaProductos').innerHTML = n.productos.map((p) => `<li><span>${esc(p.nombre)}</span><b>${esc(verPrecio(p.precio))}</b></li>`).join('');
    const mas = $('#fichaMas'), plegada = $('#fichaProductos').classList.contains('plegada');
    mas.hidden = k <= 3;
    mas.textContent = plegada ? `Ver tus ${k} ${cosas(n, k)}` : 'Ver menos';
    mas.setAttribute('aria-expanded', String(!plegada));
    return nueva ? `Tu cuadrilla para ${n.nombre}. El jefe entendió tu encargo.` : '';
  }
  let ultimaFicha = null;
  $('#fichaMas').addEventListener('click', () => { $('#fichaProductos').classList.toggle('plegada'); if (ultimaFicha) pintarFicha(ultimaFicha); });
  function pantallaTrabajo(e, rastro) {
    mostrar('s-trabajo', TITULAR[e.estado]); cita('s-trabajo', e); ultimaFicha = e;
    const fichaNueva = pintarFicha(e);
    const relevo = $('#relevo');
    if (idPintado !== e.id) { relevo.querySelectorAll('.tareas').forEach((l) => { l.innerHTML = ''; }); antes = {}; idPintado = e.id; $('#titular').dataset.estado = ''; }
    const avisos = fichaNueva ? [fichaNueva] : [];
    const listas = e.tareas.filter((t) => t.estado === 'lista').length;
    const titular = $('#titular');
    if (titular.dataset.estado && titular.dataset.estado !== e.estado) avisos.push(TITULAR[e.estado]);
    titular.dataset.estado = e.estado; titular.textContent = TITULAR[e.estado] || e.estado;
    const repartidas = e.tareas.length > 1;
    // A-F2 (r8-impeccable): sin rótulo encima del título; el nombre del negocio va en el subtítulo.
    const neg = negocioDe(e);
    $('#subtitulo').innerHTML = (neg ? `Para <b class="del-negocio">${esc(neg.nombre)}</b> · ` : '') + (repartidas
      ? `Empezó a las ${hora(e.creado)} · ${listas} de ${e.tareas.length} pasos listos`
      : `Empezó a las ${hora(e.creado)}`);
    $('#tramos').innerHTML = repartidas ? e.tareas.map((t) => `<span data-estado="${esc(t.estado)}"></span>`).join('') : '';
    $('#ahora').textContent = ahoraTexto(e);
    const llamadas = (rastro && rastro.herramientas) || [];
    const comps = (rastro && rastro.comprobantes) || [];
    const ultimo = comps[comps.length - 1];
    const devueltas = ((rastro && rastro.devoluciones) || []).filter(() => ultimo && !ultimo.todo_ok);
    e.tareas.forEach((t) => {
      const lista = relevo.querySelector(`[data-etapa="${etapaDe(t.rol)}"] .tareas`);
      let li = relevo.querySelector(`.tarea[data-id="${CSS.escape(t.id)}"]`);
      if (!li) { li = molde.content.firstElementChild.cloneNode(true); li.dataset.id = t.id; lista.append(li); }
      const [rol, icono] = rolDe(t.rol);
      li.querySelector('.tarea-rol').textContent = rol;
      li.querySelector('.icono-caja use').setAttribute('href', `#i-${icono}`);
      li.querySelector('.tarea-titulo').textContent = t.titulo;
      // Con una pieza regresada, la tarjeta ya dice el porqué en palabras (tarea-devuelta): el detalle solo dice qué pasa
      // ahora. Vale para el texto de M6 (motor.py, REGRESADA) y para el de antes, que traía el motivo técnico.
      const rehace = t.estado === 'trabajando' && /^El revisor (devolvió esta pieza para rehacerla:|te la regresó para rehacerla)/.test(t.detalle);
      li.querySelector('.tarea-detalle').textContent = rehace ? 'La está haciendo otra vez.' : t.detalle;
      li.querySelector('.estado').innerHTML = pastilla(t.estado);
      const suyas = llamadas.filter((x) => x.tarea === t.id);
      const p = li.querySelector('.tarea-pasos');
      p.hidden = !suyas.length; p.innerHTML = suyas.length ? pasos(suyas, traiaFoto(e, e.tareas.map((x) => x.detalle))) : '';
      // El revisor se lo regresó: se nota en la tarjeta del ayudante, con la prueba que no pasó.
      const dev = t.estado !== 'lista' && devueltas.filter((d) => d.tarea === t.id).pop();
      const pd = li.querySelector('.tarea-devuelta');
      // Con un precio que confirmó la persona, el detalle ya lo dice (M7: «La rehace con lo que confirmaste: …»).
      pd.hidden = !dev || dev.origen === 'persona';
      if (dev && dev.origen !== 'persona') pd.querySelector('span').textContent = `El revisor se lo regresó porque ${fallaDe(String(dev.motivo || '').split(':')[0].trim())}.`;
      li.classList.toggle('devuelta', !!dev);
      if (antes[t.id] && antes[t.id] !== t.estado) {
        avisos.push(`${rol}: ${(ESTADO_TAREA[t.estado] || [t.estado])[0]}`);
        if (t.estado === 'lista') { li.classList.remove('recien'); void li.offsetWidth; li.classList.add('recien'); }
      }
      li.dataset.estado = t.estado; antes[t.id] = t.estado;
    });
    relevo.querySelector('[data-etapa="ayudantes"] .tarea-hueco').hidden = e.tareas.some((t) => etapaDe(t.rol) === 'ayudantes');
    relevo.querySelector('[data-etapa="revisor"]').hidden = !e.tareas.some((t) => t.rol === 'revisor') && e.tareas.length < 2;
    // Lo que regresó el revisor, mientras se rehace: solo lo que no pasó.
    const hall = $('#hallazgos');
    const malas = ultimo && !ultimo.todo_ok ? ultimo.comprobante.filter((f) => f.resultado !== 'ok') : [];
    hall.hidden = !malas.length;
    if (malas.length) hall.querySelector('.pruebas').innerHTML = malas.map((f) => filaPrueba(f)).join('');
    anunciar(avisos.join('. '));
  }

  // ---- (c) Pregunta -------------------------------------------------------------------
  let preguntaPintada = null;
  // «$28, lo escribiste tú»: el precio en grande y de dónde sale en chico (b10). La coma queda en el texto del botón.
  function opcionHtml(o) {
    const m = String(o).match(/^(\$\s?\d[\d.,]*)\s*,\s*(.+)$/);
    const dentro = m ? `<b>${esc(m[1])}</b><span class="oculto">, </span><span class="opcion-origen">${esc(m[2])}</span>` : `<b>${esc(o)}</b>`;
    return `<button type="button" class="opcion" data-respuesta="${esc(o)}"><span class="opcion-texto">${dentro}</span><svg class="i i-flecha" aria-hidden="true"><use href="#i-flecha"/></svg></button>`;
  }
  function pantallaPregunta(e) {
    mostrar('s-pregunta', 'Necesitamos algo de ti'); cita('s-pregunta', e);
    const p = e.pregunta || { texto: '', opciones: [] };
    // Mientras la persona responde, nada avanza: lo que no está listo está «en espera».
    $('#enPausa').innerHTML = e.tareas.map((t) => {
      const rol = rolDe(t.rol)[0];
      if (t.estado === 'lista') return `<li class="l-ok"><svg class="i"><use href="#i-check"/></svg>${esc(rol)}: lista</li>`;
      return `<li class="l-pausa"><svg class="i"><use href="#i-pausa"/></svg>${esc(rol)}: en espera</li>`;
    }).join('');
    const clave = e.id + '|' + p.texto;
    if (preguntaPintada === clave) return;
    preguntaPintada = clave;
    const m = p.texto.match(/^[^?]*\?/);
    const grande = m ? m[0].trim() : p.texto, resto = m ? p.texto.slice(m[0].length).trim() : '';
    // «Otro precio» lo da ya «Escribir otra respuesta»: aquí no sale como botón (la API lo conserva).
    const opciones = (p.opciones || []).filter((o) => !/^otro precio$/i.test(String(o).trim()));
    const esTel = !(p.opciones || []).length && /whatsapp|tel[eé]fono|n[uú]mero/i.test(p.texto);
    // A-F2 (r8-impeccable): quién pregunta lo dice la cinta, no un rótulo encima de la pregunta.
    $('#p-quien').textContent = p.de === 'revisor' ? 'El revisor necesita algo de ti' : 'El jefe necesita algo de ti';
    let h = `<h1 class="titulo-grande" id="p-texto" tabindex="-1">${esc(grande)}</h1>${resto ? `<p class="pregunta-resto">${esc(resto)}</p>` : ''}`;
    if (esTel) {
      h += `<p class="aviso-publico chico"><svg class="i i-chico"><use href="#i-ojo"/></svg>Este número se va a ver en tu página y en tu cartel.</p>
        <label class="oculto" for="tel">Tu número de WhatsApp, 10 dígitos</label>
        <div class="campo-tel"><span aria-hidden="true">+52</span>
          <input id="tel" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="10 dígitos" maxlength="20" aria-describedby="ayudaTel"></div>
        <p class="ayuda-campo chico" id="ayudaTel">Escribe los 10 dígitos, sin el +52.</p>
        <div class="pregunta-acciones"><button class="boton boton-principal boton-ancho" type="submit">Usar este número</button></div>`;
    } else {
      if (opciones.length) {
        h += `<div class="opciones" role="group" aria-label="Elige una respuesta">${opciones.map(opcionHtml).join('')}</div>
          <button type="button" class="boton-texto" id="otra" aria-expanded="false" aria-controls="masRespuesta">Escribir otra respuesta</button>`;
      }
      h += `<div class="mas-respuesta" id="masRespuesta" ${opciones.length ? 'hidden' : ''}>
          <label class="${opciones.length ? 'oculto' : 'etiqueta-campo'}" for="libre">Tu respuesta</label>
          <input class="campo-texto" id="libre" type="text" maxlength="1000" placeholder="Escribe aquí tu respuesta">
          <div class="dictado dictado-respuesta" data-dictado="libre" hidden>
            <button type="button" class="boton-medio boton-dictar" data-dictar aria-describedby="dictadoNotaLibre"><svg class="i"><use href="#i-microfono"/></svg><span>Dictar</span></button>
            <p class="dictado-estado chico" role="status"></p>
            <p class="dictado-nota chico" id="dictadoNotaLibre">Toca «Dictar» y habla: Chrome o Safari escriben tu voz en la caja.</p>
          </div>
          <button class="boton boton-principal boton-ancho" type="submit">Mandar mi respuesta</button></div>`;
    }
    h += '<p class="error-caja" id="errorPregunta" role="alert" hidden></p>';
    const f = $('#formPregunta');
    terminarDictado();
    f.innerHTML = h;
    montarDictado(f.querySelector('[data-dictado="libre"]'), f.querySelector('#libre'));
    const errorP = $('#errorPregunta');
    const responder = async (r) => {
      terminarDictado();
      decirError(errorP, '');
      f.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try { await api(`/api/encargos/${e.id}/respuesta`, { respuesta: r }); preguntaPintada = null; anunciar('Respuesta mandada. La cuadrilla sigue.'); refrescar(); }
      catch (err) {
        f.querySelectorAll('button').forEach((b) => { b.disabled = false; b.removeAttribute('aria-pressed'); });
        if (err.status === 409) { preguntaPintada = null; refrescar(); return; } // ya se contestó: la pantalla sigue sola
        decirError(errorP, humano(err, 'respuesta'));
      }
    };
    f.onsubmit = (ev) => {
      ev.preventDefault();
      if (esTel) {
        const tel = $('#tel'), ayuda = $('#ayudaTel');
        let d = tel.value.replace(/\D/g, '');
        // N5 (r9-impeccable): como lo ve en su perfil de WhatsApp, «+52 55…» o «+52 1 55…», igual que en Deska. Ningún
        // número de 10 dígitos de México empieza con 1: «+52 1» con un dígito de menos no se toma por bueno.
        if (d.length === 12 && d.startsWith('52') && d[2] !== '1') d = d.slice(2);
        else if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
        if (d.length !== 10) {
          ayuda.textContent = d.length > 10 ? 'Sobran números: escribe solo los 10 dígitos de tu WhatsApp, sin el +52.' : 'Faltan números: escribe los 10 dígitos de tu WhatsApp.';
          ayuda.classList.add('ayuda-error');
          tel.setAttribute('aria-invalid', 'true'); tel.focus(); return;
        }
        recordar({ whatsapp: '52' + d }, e.creado); // la próxima vez se ve en Pedir y va con el encargo
        responder(d);
      } else {
        const libre = $('#libre'), v = libre.value.trim();
        if (v) responder(v);
        else { decirError(errorP, 'Escribe tu respuesta para mandarla.'); libre.focus(); }
      }
    };
    f.querySelectorAll('.opcion').forEach((b) => b.addEventListener('click', () => { b.setAttribute('aria-pressed', 'true'); responder(b.dataset.respuesta); }));
    const otra = $('#otra');
    if (otra) otra.addEventListener('click', () => { $('#masRespuesta').hidden = false; otra.setAttribute('aria-expanded', 'true'); $('#libre').focus(); });
  }

  // ---- (d) Comprobante ------------------------------------------------------------------
  function cuenta(comp) { return { ok: comp.filter((f) => f.resultado === 'ok').length, total: comp.length }; }
  function pantallaComprobante(e) {
    mostrar('s-comprobante', 'Comprobante del revisor');
    const comp = (e.entrega && e.entrega.comprobante) || [];
    const { ok, total } = cuenta(comp), malas = total - ok;
    $('#c-titulo').textContent = malas === 0 ? 'Revisé tu encargo y todo funciona'
      : malas === 1 ? 'Revisé tu encargo: 1 cosa no funciona' : `Revisé tu encargo: ${malas} cosas no funcionan`;
    $('#c-encargo').textContent = `«${e.texto}»`;
    $('#c-fecha').textContent = fechaLarga(e.actualizado);
    // B9 (r7-uso): el total cuenta cada precio releído, que se ven dentro de «Tus productos…».
    const nPrecios = comp.filter(esPrecio).length;
    // A-F6 (r8-impeccable): sin «pruebas» dentro de «pruebas»: «Todo bien: revisó 9 cosas y 6 precios».
    const nCosas = total - nPrecios, plural = (k, uno, varios) => `${k} ${k === 1 ? uno : varios}`;
    $('#c-resultado').textContent = (malas === 0 ? 'Todo bien' : `${ok} de ${total} bien`) + `: revisó ${plural(nCosas, 'cosa', 'cosas')}`
      + (nPrecios ? ` y ${plural(nPrecios, 'precio', 'precios')}` : '');
    // B11 (r7-uso): con algo que no funciona, qué puede hacer ella.
    const abre = comp.find((f) => f.prueba === 'La página abre');
    const queHacer = $('#c-que-hacer');
    queHacer.hidden = malas === 0;
    queHacer.textContent = (abre && abre.resultado === 'ok' ? 'Tu página sí sirve. ' : '') + 'Si quieres que lo arreglemos, haz otro encargo y dinos qué cambiar.';
    const [arriba, tecnicas, n] = repartirPruebas(comp, traiaFoto(e, [...comp.filter(esPrecio).map((f) => f.evidencia), ...e.tareas.map((t) => t.detalle)]));
    $('#c-pruebas').innerHTML = arriba;
    const det = $('#c-tecnicas');
    det.hidden = !n;
    $('#c-tecnicas-titulo').textContent = `Pruebas técnicas (${n})${n ? ' · todas bien' : ''}`;
    det.querySelector('.pruebas').innerHTML = tecnicas;
    const sello = $('#c-sello');
    sello.hidden = malas !== 0;
    const largo = new Date(e.actualizado).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: ZONA });
    sello.setAttribute('aria-label', `Sello: revisado, ${ok} de ${total}, ${largo}`);
    $('#c-sello-texto').innerHTML = `${ok} de ${total}<br>${esc(fechaSello(e.actualizado))}`;
    $('#c-ver').href = `#/e/${e.id}/entrega`;
  }
  // Al imprimir, el comprobante sale completo, con las pruebas técnicas abiertas. N13 (r9-impeccable): el botón dice
  // «Imprimir comprobante», porque «Guardar» la obligaba a saber elegir «Guardar como PDF» en el diálogo.
  $('#c-guardar').addEventListener('click', () => window.print());
  window.addEventListener('beforeprint', () => { $('#c-tecnicas').open = true; });

  // ---- (e) Entrega ------------------------------------------------------------------------
  async function compartir(titulo, url) {
    if (navigator.share) { try { await navigator.share({ title: titulo, url }); return; } catch (_) { return; } }
    window.open('https://wa.me/?text=' + encodeURIComponent(`${titulo} ${url}`), '_blank', 'noopener');
  }
  async function compartirArchivos(urls, titulo, respaldo) {
    try {
      const archivos = await Promise.all(urls.map(async (u, i) => {
        const b = await (await fetch(u)).blob();
        return new File([b], u.split('/').pop() || `archivo-${i + 1}`, { type: b.type });
      }));
      if (navigator.canShare && navigator.canShare({ files: archivos })) { await navigator.share({ title: titulo, files: archivos }); return; }
    } catch (_) { /* sin compartir archivos: se usa el respaldo */ }
    respaldo();
  }
  // Copiar con aviso (b15): portapapeles, o el método viejo; si nada sirve, se dice cómo copiarlo a mano.
  async function copiar(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (_) { /* sigue el método viejo */ }
    const a = document.createElement('textarea');
    a.value = t; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.append(a); a.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    a.remove();
    return ok;
  }
  function botonCopiar(b, t, listo, aviso) {
    b.addEventListener('click', async () => {
      const s = b.querySelector('span'), antes = s.textContent;
      const nota = aviso();
      if (await copiar(t)) {
        s.textContent = listo; nota.hidden = true; anunciar(listo);
        setTimeout(() => { s.textContent = antes; }, 2500);
      } else {
        nota.hidden = false;
      }
    });
  }
  // «El revisor volvió a leer tu menú: 6 de 6 precios coinciden.», del detalle final del revisor.
  function releyo(e) {
    const rev = e.tareas.find((t) => t.id === 'revisor');
    const i = rev ? rev.detalle.indexOf('El revisor volvió a leer') : -1;
    return i >= 0 ? rev.detalle.slice(i) + ' ' : '';
  }
  function pantallaEntrega(e) {
    mostrar('s-entrega', 'Tu encargo está listo'); verVestidor();
    const en = e.entrega || { resumen: '', enlaces: [], archivos: [], comprobante: [] };
    const { ok, total } = cuenta(en.comprobante || []);
    $('#e-marca span').textContent = `Revisado: ${ok} de ${total} pruebas bien`;
    $('#e-marca').href = `#/e/${e.id}`;
    $('#e-resumen').textContent = en.resumen;
    // Esta pantalla vive en la Mac: usa el enlace local (mismo origen, para descargar y compartir
    // el archivo); el https publicado es para Deska y para compartir fuera.
    const local = (a) => a && Object.assign({}, a, { url: a.url_local || a.url });
    const pdf = local(en.archivos.find((a) => a.tipo === 'pdf'));
    const vista = local(en.archivos.find((a) => a.tipo === 'vista'));
    const posts = en.archivos.filter((a) => a.tipo === 'png' || a.tipo === 'jpg').map(local);
    const servicio = e.tipo === 'servicio';
    // Sección d de r7-uso: con el plan, los textos dicen el negocio y su primer producto o servicio; sin él, los de siempre.
    const neg = negocioDe(e), uno = neg && neg.productos[0], k = neg ? neg.productos.length : 0;
    const mandala = neg && uno
      ? `Mándasela a tus clientes de ${neg.nombre}. Ahí ven tus ${k} ${cosas(neg, k)}, como ${uno.nombre} a ${verPrecio(uno.precio)}, y te piden ${servicio ? 'cita ' : ''}por WhatsApp.`
      : (servicio ? 'Mándala a tus clientes. Desde ahí ven tus servicios y te piden cita por WhatsApp.' : 'Mándala a tus clientes. Desde ahí ven lo que vendes y te piden por WhatsApp.');
    const publica = neg ? `Cualquiera con el enlace puede ver la página de ${neg.nombre}.` : 'Tu página es pública: cualquiera con el enlace la puede ver.';
    const llega = neg ? `la página de ${neg.nombre}` : 'tu página';
    let h = '';
    en.enlaces.forEach((l, i) => {
      h += `<section class="tarjeta pieza pieza-pagina" aria-labelledby="p-pagina-${i}">
        <div class="pieza-vista" aria-hidden="true"><div class="cel cel-real"><iframe src="${esc(l.url)}" title="" tabindex="-1" loading="lazy" sandbox=""></iframe></div></div>
        <div class="pila"><div><h2 id="p-pagina-${i}">${esc(l.titulo)}</h2><span class="direccion" id="dir-${i}">${esc(direccion(l.url))}</span></div>
          <p class="suave">${esc(mandala)}</p>
          <div class="botones">
            <a class="boton boton-principal boton-abrir" href="${esc(l.url)}" target="_blank" rel="noopener"><svg class="i"><use href="#i-abrir"/></svg>Abrir mi página</a>
            <button type="button" class="boton boton-secundario" data-compartir="${esc(l.url)}" data-titulo="${esc(l.titulo)}"><svg class="i"><use href="#i-compartir"/></svg>Compartir</button>
            <button type="button" class="boton boton-secundario" data-copiar="${esc(l.url)}" data-dir="dir-${i}"><svg class="i"><use href="#i-copiar"/></svg><span>Copiar enlace</span></button>
          </div>
          <p class="nota-copiar chico" role="alert" hidden>No se pudo copiar solo. Mantén presionada la dirección de arriba y elige «Copiar».</p>
          <p class="chico suave nota-icono"><svg class="i i-chico"><use href="#i-ojo"/></svg>${esc(publica)}</p></div>
        ${i === 0 ? '<figure class="de-tu-foto" hidden><img alt="La foto que mandaste"><figcaption>Con esta foto hicimos tu página.</figcaption></figure>' : ''}</section>`;
    });
    if (pdf) {
      h += `<section class="tarjeta pieza pieza-cartel" aria-labelledby="p-cartel">
        <div class="pieza-vista" aria-hidden="true">${vista ? `<img class="cartel-real" src="${esc(vista.url)}" alt="">` : ''}</div>
        <div><h2 id="p-cartel">Cartel con QR para imprimir</h2><p class="suave">Tamaño carta. Pégalo en tu ${servicio ? 'local' : 'puesto'}: quien escanee el código llega a ${esc(llega)}.</p></div>
        <div class="botones">
          <a class="boton boton-secundario" href="${esc(pdf.url)}" download><svg class="i"><use href="#i-descargar"/></svg>Descargar cartel (PDF)</a>
          <button type="button" class="boton boton-secundario" data-compartir-archivos="cartel"><svg class="i"><use href="#i-compartir"/></svg>Compartir</button>
        </div></section>`;
    }
    if (posts.length) {
      const n = posts.length, conTexto = posts.some((p) => p.texto);
      h += `<section class="tarjeta pieza pieza-posts" aria-labelledby="p-posts">
        <div><h2 id="p-posts">${n} publicaciones para tus redes</h2><p class="suave">Imágenes listas para subir.${conTexto ? ' Al compartir una, va con su texto.' : ''}</p></div>
        <ol class="lista-posts">${posts.map((p, i) => `<li class="post-uno">
          <img class="post-real" src="${esc(p.url)}" alt="Publicación ${i + 1}">
          ${p.texto ? `<p class="post-texto">${esc(p.texto)}</p>` : ''}
          <div class="botones">
            <button type="button" class="boton boton-secundario" data-compartir-post="${i}" aria-label="Compartir la publicación ${i + 1}"><svg class="i"><use href="#i-compartir"/></svg>Compartir</button>
          </div>
          <p class="post-aviso chico" role="status" hidden></p></li>`).join('')}</ol>
        <p class="posts-donde nota-icono chico"><svg class="i i-chico"><use href="#i-telefono"/></svg>Sirven para Facebook, Instagram y WhatsApp.</p></section>`;
    }
    const todoBien = total > 0 && ok === total;
    h += `<section class="tarjeta pieza pieza-comprobante" aria-labelledby="p-comp">
      <div class="comprobante-corto"><span class="marca-prueba" aria-hidden="true"><svg class="i"><use href="#i-revisor"/></svg></span>
        <div><h2 id="p-comp">El revisor comprobó ${ok} de ${total} pruebas</h2><p class="chico suave">${esc(releyo(e))}${todoBien
          ? 'La página abre, el botón lleva a tu WhatsApp y el QR lleva a tu página.' : 'Mira en el comprobante qué no funcionó.'}</p></div></div>
      <a class="boton boton-secundario" href="#/e/${esc(e.id)}">Ver comprobante</a></section>`;
    const cont = $('#e-piezas');
    cont.innerHTML = h;
    // De tu foto a tu página (r6-paginas, punto 10): la foto del encargo, de este navegador o la que ya sirve la App en
    // /archivos/<id>/foto.<ext>. Sin foto, no hay cuadro. shortcut: la API no dice la extensión y se prueba jpg (lo que
    // guarda casi siempre: la App manda JPEG y una HEIC queda en JPEG) y luego png; un campo con la dirección lo quitaría.
    const fig = cont.querySelector('.de-tu-foto');
    if (fig) {
      const g = leer(e.id), img = fig.querySelector('img');
      const fuentes = [...(g && g.foto ? [g.foto] : []), `/archivos/${e.id}/foto.jpg`, `/archivos/${e.id}/foto.png`];
      let k = 0;
      img.onload = () => { fig.hidden = false; fig.closest('.pieza').classList.add('con-foto'); };
      img.onerror = () => { k += 1; if (k < fuentes.length) img.src = fuentes[k]; else fig.remove(); };
      img.src = fuentes[0];
    }
    const pagina = en.enlaces[0];
    cont.querySelectorAll('[data-compartir]').forEach((b) => b.addEventListener('click', () => compartir(b.dataset.titulo, b.dataset.compartir)));
    cont.querySelectorAll('[data-copiar]').forEach((b) => botonCopiar(b, b.dataset.copiar, 'Enlace copiado', () => {
      // Si no se pudo copiar, la dirección queda seleccionada para copiarla a mano.
      const d = document.getElementById(b.dataset.dir), r = document.createRange();
      r.selectNodeContents(d); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      return b.closest('.pila').querySelector('.nota-copiar');
    }));
    // N3 (r9-impeccable): un solo «Compartir» por post, con su imagen y su texto. El archivo se prepara al pintar la
    // entrega, para que share() salga dentro del toque. Si el navegador no comparte archivos, el mismo toque baja la
    // imagen (primero, mientras dura el toque) y copia el texto. shortcut: en iPhone e Instagram el texto puede no llegar
    // con share(), por eso también se copia después; un celular de verdad lo confirmaría.
    const archivos = posts.map((p, i) => fetch(p.url).then((r) => (r.ok ? r.blob() : null))
      .then((b) => b && new File([b], p.url.split('/').pop() || `publicacion-${i + 1}.png`, { type: b.type || 'image/png' })).catch(() => null));
    const listos = [];
    archivos.forEach((a, i) => a.then((f) => { listos[i] = f; }));
    const avisar = (aviso, t) => { aviso.textContent = t; aviso.hidden = false; anunciar(t); };
    const aMano = async (p, i, aviso) => {
      const a = document.createElement('a');
      a.href = p.url; a.download = p.url.split('/').pop() || `publicacion-${i + 1}.png`;
      document.body.append(a); a.click(); a.remove();
      if (!p.texto) { avisar(aviso, 'Bajamos la imagen.'); return; }
      avisar(aviso, (await copiar(p.texto)) ? 'Copiamos el texto y bajamos la imagen.'
        : 'Bajamos la imagen. El texto no se pudo copiar solo: mantén presionado el texto y elige «Copiar».');
    };
    cont.querySelectorAll('[data-compartir-post]').forEach((b) => b.addEventListener('click', async () => {
      const i = Number(b.dataset.compartirPost), p = posts[i], aviso = b.closest('.post-uno').querySelector('.post-aviso');
      const f = listos[i] !== undefined ? listos[i] : await archivos[i];
      const datos = f && Object.assign({ files: [f], title: p.titulo || `Publicación ${i + 1}` }, p.texto ? { text: p.texto } : {});
      if (datos && navigator.canShare && navigator.canShare(datos)) {
        try { await navigator.share(datos); } catch (err) { if (!err || err.name !== 'AbortError') aMano(p, i, aviso); return; }
        if (p.texto && (await copiar(p.texto))) avisar(aviso, 'También copiamos el texto, por si tu app no lo pone.');
        return;
      }
      aMano(p, i, aviso);
    }));
    const respaldoPagina = () => pagina && compartir(pagina.titulo, pagina.url);
    cont.querySelectorAll('[data-compartir-archivos]').forEach((b) => b.addEventListener('click', () => {
      compartirArchivos([pdf.url], 'Cartel con QR para imprimir', respaldoPagina);
    }));
  }

  // ---- (f) Rechazo y fallo -----------------------------------------------------------------
  function pantallaRechazado(e) {
    mostrar('s-rechazado', 'Este encargo no lo podemos hacer');
    $('#r-motivo').textContent = e.tareas[0].detalle;
    $('#r-texto').textContent = `Tu encargo: «${e.texto}»`;
    $('#r-cambiar').href = '#/pedir?de=rechazo&texto=' + encodeURIComponent(e.texto);
  }
  function pantallaFallo(e) {
    // sin_cuota (núcleo 590be26): Kiro se quedó sin turnos. El encargo no estaba mal, así que no se ofrece cambiarlo,
    // y reintentar enseguida vuelve a fallar: el botón queda como secundario y el motivo dice «en un rato».
    const pausa = e.sin_cuota === true;
    const titulo = pausa ? 'Tu encargo quedó en pausa de nuestro lado' : 'No pudimos terminar tu encargo';
    $('#f-titulo').textContent = titulo;
    mostrar('s-fallo', titulo);
    $('#f-caja').classList.toggle('motivo-alcance', pausa);
    $('#f-cambiar').hidden = pausa;
    $('#f-otra').className = 'boton ' + (pausa ? 'boton-secundario' : 'boton-principal');
    const mala = e.tareas.find((t) => t.estado === 'fallo');
    $('#f-motivo').textContent = mala ? mala.detalle : 'Algo se detuvo y la cuadrilla no pudo seguir.';
    const comp = (e.entrega && e.entrega.comprobante) || [];
    $('#f-revisor').hidden = !comp.length;
    $('#f-pruebas').innerHTML = comp.filter((f) => f.resultado !== 'ok').map((f) => filaPrueba(f)).join('');
    $('#f-tareas').innerHTML = e.tareas.map((t) => {
      const [rol, icono] = rolDe(t.rol);
      let caja = 'icono-caja caja-espera', est = 'e-pendiente', ic = 'espera';
      let palabra = t.estado === 'pendiente' ? 'No empezó' : (ESTADO_TAREA[t.estado] || [t.estado])[0];
      if (t.estado === 'lista') { caja = 'icono-caja caja-ok'; est = 'e-lista'; ic = 'check'; palabra = 'Lista'; }
      if (t.estado === 'fallo' && pausa) { ic = 'pausa'; palabra = 'En pausa'; }
      else if (t.estado === 'fallo') { caja = 'icono-caja caja-fallo'; est = 'e-fallo'; ic = 'x'; palabra = 'Falló'; }
      return `<li><span class="${caja}"><svg class="i"><use href="#i-${icono}"/></svg></span>${esc(rol)}<span class="estado ${est}"><svg class="i"><use href="#i-${ic}"/></svg>${palabra}</span></li>`;
    }).join('');
    const pag = e.tareas.find((t) => t.rol === 'pagina');
    const publicada = pag && (pag.estado === 'lista' || pag.estado === 'revisando');
    // «Intentar otra vez» manda la foto guardada en este navegador: sin ella, no se promete la misma foto.
    const gf = leer(e.id), mismo = gf && gf.foto ? 'el mismo texto y la misma foto' : 'el mismo texto';
    $('#f-tranquila').textContent = (publicada ? 'Tu página sí quedó publicada.' : 'No se publicó nada a tu nombre.') + ` Si lo intentas otra vez, usamos ${mismo}.`;
    $('#f-cambiar').href = '#/pedir?texto=' + encodeURIComponent(e.texto);
    const errorF = $('#errorFallo');
    decirError(errorF, '');
    $('#f-otra').onclick = async () => {
      const g = leer(e.id) || { texto: e.texto, foto: null };
      const b = $('#f-otra');
      b.disabled = true;
      try { await mandar(g.texto, g.foto, g.extra || {}); } catch (err) { decirError(errorF, humano(err, 'encargo')); } finally { b.disabled = false; }
    };
  }

  // ---- Personaje 3D (app/backend/web/personaje/, de otro chat), opcional ------------------------------------
  // Llega como módulo después de este archivo: pone window.CuadrillaPersonaje y lanza «cuadrilla-personaje-listo».
  // Se monta al verse la pantalla de trabajo; si llega a mitad de un encargo recibe la ficha y el estado de ahora, sin
  // los eventos pasados. Sin el módulo no hay contenedor ni botón, y un error suyo nunca rompe estas pantallas.
  // En cada sondeo recibe lo que la App ya pidió, evento({encargo, rastro}) (personaje/LEEME.md, «API»): su guion no
  // repite lo visto y, si se monta a mitad, pone lo pasado quieto. ficha() va solo cuando cambia el plan. No se usa
  // estado(): el guion ya sabe si hay pregunta, listo o fallo, y «esperando» quiere decir «sin encargo todavía».
  // (entregas/ensayo-personaje.md, fallas 1 y 2)
  let pjRoto = false, pjMontado = false, pjFicha = '', pjUltimo = null;
  function pj(que, ...a) {
    const P = window.CuadrillaPersonaje;
    if (pjRoto || !P || typeof P[que] !== 'function') return;
    try { P[que](...a); } catch (_) { pjRoto = true; $('#personaje').hidden = true; }
  }
  function personaje(e, rastro) {
    pjUltimo = [e, rastro];
    $('#personaje').hidden = !window.CuadrillaPersonaje || pjRoto;
    if (!window.CuadrillaPersonaje || pjRoto) return;
    if (!pjMontado) {
      if (pantallaActual !== 's-trabajo') return; // se monta donde se ve
      pjMontado = true;
      pj('montar', $('#personajeEscena'), { tipo: e.tipo || null });
    }
    pj('evento', { encargo: e, rastro });
    const n = negocioDe(e);
    const ficha = n ? { nombre: n.nombre, tipo: n.tipo || null, productos: n.productos.map(({ nombre, precio }) => ({ nombre, precio })), whatsapp: n.whatsapp } : null;
    const f = JSON.stringify(ficha);
    if (ficha && f !== pjFicha) { pjFicha = f; pj('ficha', ficha); }
  }
  // Falla 6 (a): con el personaje a la vista, «listo» se queda 2.5 s en Trabajando para que se vea el festejo.
  const FESTEJO_MS = 2500;
  let festejado = '';
  const festejar = (e, m) => e.estado === 'listo' && !m[2] && pantallaActual === 's-trabajo' && idPintado === e.id && pjMontado && !pjRoto
    && !$('#personaje').hidden && festejado !== e.id;
  // N11 (r9-impeccable): «Vestir a tu cuadrilla» sale en la entrega, después de «Hacer otro encargo», y solo con el módulo.
  function verVestidor() { const P = window.CuadrillaPersonaje; $('#vestidor').hidden = pjRoto || !P || typeof P.abrirVestidor !== 'function'; }
  window.addEventListener('cuadrilla-personaje-listo', () => { verVestidor(); if (pjUltimo) personaje(...pjUltimo); });
  $('#vestidor').addEventListener('click', () => pj('abrirVestidor'));

  // ---- Ruta y sondeo ------------------------------------------------------------------------
  let reloj = null;
  async function refrescar() {
    clearTimeout(reloj);
    const [ruta, consulta] = location.hash.replace(/^#/, '').split('?');
    const params = new URLSearchParams(consulta || '');
    const m = (ruta || '').match(/^\/e\/([\w-]+)(\/entrega)?$/);
    if (!m) { $('#sinConexion').hidden = true; pantallaPedir(params); return; }
    const id = m[1];
    let e, rastro = null;
    try {
      e = await api(`/api/encargos/${id}`);
      if (!['listo', 'fallo'].includes(e.estado) || festejar(e, m)) rastro = await api(`/api/encargos/${id}/rastro`).catch(() => null);
    } catch (err) {
      if (err.status === 404) { location.hash = '#/'; return; }
      // Sin conexión con la App: se dice y se sigue intentando, sin perder la pantalla.
      $('#sinConexion').hidden = false;
      reloj = setTimeout(refrescar, 3000); return;
    }
    $('#sinConexion').hidden = true;
    if (!misLeer().some((x) => x.id === e.id)) misAgregar(e.id, e.texto, e.creado);
    const n = negocioDe(e);
    if (n) recordar(n, e.creado);
    tono(e.tipo || (n && n.tipo) || (recordado() || {}).tipo);
    if (festejar(e, m)) {
      festejado = e.id;
      pantallaTrabajo(e, rastro); personaje(e, rastro);
      reloj = setTimeout(refrescar, FESTEJO_MS); return;
    }
    if (e.estado === 'necesita_tu_ayuda') pantallaPregunta(e);
    else if (e.estado === 'listo') (m[2] ? pantallaEntrega : pantallaComprobante)(e);
    else if (e.estado === 'fallo') (e.rechazado === true ? pantallaRechazado : pantallaFallo)(e);
    else pantallaTrabajo(e, rastro);
    personaje(e, rastro);
    if (!['listo', 'fallo'].includes(e.estado)) reloj = setTimeout(refrescar, 2000);
  }
  window.addEventListener('hashchange', () => { terminarDictado(); preguntaPintada = null; window.scrollTo(0, 0); refrescar(); });
  refrescar();
})();
