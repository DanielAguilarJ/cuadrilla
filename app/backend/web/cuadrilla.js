// Cuadrilla · pantallas del diseño v1 conectadas a la API v1 (docs/contrato-api.md).
// Textos de la interfaz: diseno/v1/LEEME.md, palabra por palabra. Los textos nuevos del
// núcleo están anotados en entregas/nucleo-r2.md.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ZONA = 'America/Mexico_City';

  const ROLES = {
    jefe: ['Jefe', 'jefe'], marca: ['Marca', 'marca'], pagina: ['Página', 'pagina'],
    cartel: ['Cartel', 'cartel'], redes: ['Redes', 'redes'], revisor: ['Revisor', 'revisor'],
  };
  const rolDe = (r) => ROLES[r] || [r.charAt(0).toUpperCase() + r.slice(1), 'lapiz'];
  const ESTADO_TAREA = {
    pendiente: ['En espera', 'espera'], trabajando: ['Trabajando', null], revisando: ['En revisión', 'lupa'],
    lista: ['Lista', 'check'], fallo: ['Falló', 'x'],
  };
  const TITULAR = {
    recibido: 'Recibimos tu encargo', planeando: 'El jefe está repartiendo el trabajo', trabajando: 'La cuadrilla está trabajando',
    revisando: 'El revisor está comprobando todo', listo: 'Tu encargo está listo', necesita_tu_ayuda: 'Necesitamos algo de ti',
    fallo: 'No pudimos terminar tu encargo',
  };
  const PANTALLAS = ['s-pedir', 's-trabajo', 's-pregunta', 's-comprobante', 's-entrega', 's-rechazado', 's-fallo'];

  // ---- utilidades ----------------------------------------------------------------
  const hora = (iso) => new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: ZONA });
  const fechaLarga = (iso) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: ZONA }) + ', ' + hora(iso);
  function fechaSello(iso) {
    const d = new Date(iso);
    const p = (o) => d.toLocaleDateString('es-MX', { ...o, timeZone: ZONA });
    return `${p({ day: '2-digit' })} ${p({ month: 'short' }).replace('.', '').toUpperCase()} ${p({ year: 'numeric' })}`;
  }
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
    const r = await fetch(ruta, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {});
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || String(r.status)), { status: r.status });
    return d;
  }
  const guardar = (id, datos) => { try { sessionStorage.setItem('cuadrilla:' + id, JSON.stringify(datos)); } catch (_) { /* sin espacio: no pasa nada */ } };
  const leer = (id) => { try { return JSON.parse(sessionStorage.getItem('cuadrilla:' + id) || 'null'); } catch (_) { return null; } };
  function mostrar(id) {
    PANTALLAS.forEach((p) => { $('#' + p).hidden = p !== id; });
    document.title = 'Cuadrilla';
  }
  function anunciar(t) { if (t) $('#anuncio').textContent = t; }
  function cita(pantalla, e) {
    const m = $('#' + pantalla);
    m.querySelector('.cita-texto').textContent = e.texto;
    const img = m.querySelector('.foto-mini'), g = leer(e.id);
    img.hidden = !(g && g.foto);
    if (g && g.foto) img.src = g.foto;
  }

  // ---- Dictado --------------------------------------------------------------------
  // La API de voz del navegador (SpeechRecognition) en es-MX. El texto entra donde está el cursor mientras la persona
  // habla y queda editable. Electron (Deska) trae la API pero falla con «network», así que ahí no hay botón; y si el
  // primer intento falla con network, not-allowed o service-not-allowed, el botón se quita por esta sesión del navegador.
  const SIN_DICTADO = 'cuadrilla:sin-dictado';
  const FALLA_DE_ENTRADA = ['network', 'not-allowed', 'service-not-allowed', 'language-not-supported'];
  const DICTADO_ERROR = {
    'not-allowed': 'Tu navegador no dejó usar el micrófono. Puedes escribirlo con el teclado.',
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

  // ---- (a) Pedir -------------------------------------------------------------------
  const form = $('#form'), texto = $('#texto'), inputFoto = $('#foto'), aviso = $('#aviso');
  montarDictado($('[data-dictado="texto"]'), texto);
  let fotoDatos = null;
  const AVISO_NOTA = aviso.textContent;
  const conFoto = (si) => form.classList.toggle('con-foto', si);
  document.querySelectorAll('.ejemplo').forEach((b) => b.addEventListener('click', () => {
    texto.value = b.dataset.texto; texto.focus();
    if (b.dataset.foto) $('#fotoBoton').focus();
  }));
  // La foto se reduce a 1600 px y JPEG antes de mandarla: pesa menos y se lee igual.
  function reducir(archivo) {
    return new Promise((ok, mal) => {
      const lector = new FileReader();
      lector.onerror = mal;
      lector.onload = () => {
        const img = new Image();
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
    fotoDatos = await reducir(f);
    $('#fotoMini').src = fotoDatos; conFoto(true);
  });
  $('#quitarFoto').addEventListener('click', () => { inputFoto.value = ''; fotoDatos = null; conFoto(false); });
  async function mandar(textoEncargo, foto) {
    const cuerpo = { texto: textoEncargo.trim() || 'Te mando una foto.' };
    if (foto) cuerpo.foto = foto;
    const d = await api('/api/encargos', cuerpo);
    guardar(d.id, { texto: cuerpo.texto, foto: foto || null });
    location.hash = '#/e/' + d.id;
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    terminarDictado();
    if (!texto.value.trim() && !fotoDatos) {
      aviso.textContent = 'Escribe tu encargo o manda una foto para empezar.'; aviso.style.color = 'var(--fallo)'; texto.focus(); return;
    }
    const boton = $('#enviar'); boton.disabled = true;
    try { await mandar(texto.value, fotoDatos); }
    catch (e) { aviso.textContent = e.message; aviso.style.color = 'var(--fallo)'; }
    finally { boton.disabled = false; }
  });
  function pantallaPedir(params) {
    mostrar('s-pedir');
    aviso.textContent = AVISO_NOTA; aviso.style.color = '';
    if (params.get('texto') !== null) texto.value = params.get('texto');
  }

  // ---- (b) Trabajando -----------------------------------------------------------------
  const lista = $('#tareas'), molde = $('#t-tarea');
  let antes = {}, idPintado = null;
  function pastilla(estado) {
    const [t, icono] = ESTADO_TAREA[estado] || [estado, null];
    return icono ? `<svg class="i"><use href="#i-${icono}"/></svg>${t}` : `<span class="puntos" aria-hidden="true"><i></i><i></i><i></i></span>${t}`;
  }
  function filaPrueba(f) {
    const ok = f.resultado === 'ok';
    return `<li data-resultado="${ok ? 'ok' : 'fallo'}"><span class="marca-prueba" aria-hidden="true"><svg class="i"><use href="#i-${ok ? 'check' : 'x'}"/></svg></span>
      <p class="prueba-nombre">${esc(f.prueba)}</p><p class="prueba-resultado">${ok ? 'Bien' : 'No funciona'}</p>
      <p class="prueba-evidencia">${conCodigo(f.evidencia)}</p></li>`;
  }
  function pantallaTrabajo(e, rastro) {
    mostrar('s-trabajo'); cita('s-trabajo', e);
    if (idPintado !== e.id) { lista.innerHTML = ''; antes = {}; idPintado = e.id; $('#titular').dataset.estado = ''; }
    const avisos = [];
    const listas = e.tareas.filter((t) => t.estado === 'lista').length;
    const titular = $('#titular');
    if (titular.dataset.estado && titular.dataset.estado !== e.estado) avisos.push(TITULAR[e.estado]);
    titular.dataset.estado = e.estado; titular.textContent = TITULAR[e.estado] || e.estado;
    const repartidas = e.tareas.length > 1;
    $('#subtitulo').textContent = repartidas
      ? `Empezó a las ${hora(e.creado)} · ${listas} de ${e.tareas.length} tareas listas`
      : `Empezó a las ${hora(e.creado)}`;
    $('#tramos').innerHTML = repartidas ? e.tareas.map((t) => `<span data-estado="${esc(t.estado)}"></span>`).join('') : '';
    const llamadas = (rastro && rastro.herramientas) || [];
    e.tareas.forEach((t) => {
      let li = lista.querySelector(`[data-id="${CSS.escape(t.id)}"]`);
      if (!li) { li = molde.content.firstElementChild.cloneNode(true); li.dataset.id = t.id; lista.append(li); }
      const [rol, icono] = rolDe(t.rol);
      li.querySelector('.tarea-rol').textContent = rol;
      li.querySelector('.icono-caja use').setAttribute('href', `#i-${icono}`);
      li.querySelector('.tarea-titulo').textContent = t.titulo;
      li.querySelector('.tarea-detalle').textContent = t.detalle;
      li.querySelector('.estado').innerHTML = pastilla(t.estado);
      // Rastro: las herramientas reales que usó esta tarea, con su hora.
      const suyas = llamadas.filter((x) => x.tarea === t.id);
      const h = li.querySelector('.tarea-herramientas');
      h.hidden = !suyas.length;
      h.textContent = suyas.length ? 'Herramientas: ' + suyas.map((x) => `${x.herramienta.replace(/^cuadrilla_/, '')}${x.resultado === 'ok' ? '' : ' (error)'} ${hora(x.inicio)}`).join(' · ') : '';
      if (antes[t.id] && antes[t.id] !== t.estado) {
        avisos.push(`${rol}: ${(ESTADO_TAREA[t.estado] || [t.estado])[0]}`);
        if (t.estado === 'lista') { li.classList.remove('recien'); void li.offsetWidth; li.classList.add('recien'); }
      }
      li.dataset.estado = t.estado; antes[t.id] = t.estado;
    });
    lista.querySelectorAll('.tarea-hueco').forEach((x) => x.remove());
    if (e.tareas.length < 2) lista.insertAdjacentHTML('beforeend', '<li class="tarea-hueco">Las tareas van a aparecer aquí en cuanto el jefe reparta el trabajo.</li>');
    // Lo que encontró el revisor: el último comprobante con fallas, mientras se rehace.
    const comps = (rastro && rastro.comprobantes) || [];
    const ultimo = comps[comps.length - 1];
    const hall = $('#hallazgos');
    hall.hidden = !(ultimo && !ultimo.todo_ok);
    if (!hall.hidden) hall.querySelector('.pruebas').innerHTML = ultimo.comprobante.map(filaPrueba).join('');
    anunciar(avisos.join('. '));
  }

  // ---- (c) Pregunta -------------------------------------------------------------------
  let preguntaPintada = null;
  function pantallaPregunta(e) {
    mostrar('s-pregunta'); cita('s-pregunta', e);
    const p = e.pregunta || { texto: '', opciones: [] };
    // Mientras la persona responde, nada avanza: lo que no está listo está «en espera», como en el
    // diseño (pregunta.html). Antes, con la pregunta del revisor, salía «Página: trabajando» con el ícono de pausa.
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
    // «Otro precio» lo da ya «Escribir otra respuesta» del diseño: aquí no sale como botón (la API lo conserva).
    const opciones = (p.opciones || []).filter((o) => !/^otro precio$/i.test(String(o).trim()));
    const esTel = !(p.opciones || []).length && /whatsapp|tel[eé]fono|n[uú]mero/i.test(p.texto);
    let h = `<p class="antetitulo">${p.de === 'revisor' ? 'El revisor te pregunta:' : 'El jefe de cuadrilla te pregunta:'}</p>
      <h1 class="titulo-grande" id="p-texto" style="margin-top:8px">${esc(grande)}</h1>${resto ? `<p>${esc(resto)}</p>` : ''}`;
    if (esTel) {
      h += `<p class="aviso-publico chico"><svg class="i i-chico"><use href="#i-ojo"/></svg>Este número se va a ver en tu página y en tu cartel.</p>
        <label class="oculto" for="tel">Tu número de WhatsApp, 10 dígitos</label>
        <div class="campo-tel"><span aria-hidden="true">+52</span>
          <input id="tel" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="10 dígitos" maxlength="14"></div>
        <p class="ayuda-campo chico" id="ayudaTel">Escribe los 10 dígitos, sin el +52.</p>
        <div class="pregunta-acciones"><button class="boton boton-principal boton-ancho" type="submit">Usar este número</button></div>`;
    } else {
      if (opciones.length) {
        h += `<div class="opciones" role="group" aria-label="Elige una respuesta">${opciones.map((o) =>
          `<button type="button" class="opcion" data-respuesta="${esc(o)}">${esc(o)}<svg class="i i-flecha"><use href="#i-flecha"/></svg></button>`).join('')}</div>
          <button type="button" class="boton-texto" id="otra" style="margin-top:8px" aria-expanded="false" aria-controls="masRespuesta">Escribir otra respuesta</button>`;
      }
      h += `<div class="mas-respuesta" id="masRespuesta" ${opciones.length ? 'hidden' : ''}>
          <label class="oculto" for="libre">Tu respuesta</label>
          <input class="campo-texto" id="libre" type="text" maxlength="1000" placeholder="Escribe aquí tu respuesta">
          <div class="dictado dictado-respuesta" data-dictado="libre" hidden>
            <button type="button" class="boton-dictar" data-dictar aria-describedby="dictadoNotaLibre"><svg class="i"><use href="#i-microfono"/></svg><span>Dictar</span></button>
            <p class="dictado-estado chico" role="status"></p>
            <p class="dictado-nota chico" id="dictadoNotaLibre">Tu navegador convierte tu voz en texto.</p>
          </div>
          <button class="boton boton-principal boton-ancho" type="submit" style="margin-top:12px">Mandar mi respuesta</button></div>`;
    }
    const f = $('#formPregunta');
    terminarDictado();
    f.innerHTML = h;
    montarDictado(f.querySelector('[data-dictado="libre"]'), f.querySelector('#libre'));
    const responder = async (r) => {
      terminarDictado();
      try { await api(`/api/encargos/${e.id}/respuesta`, { respuesta: r }); preguntaPintada = null; refrescar(); }
      catch (err) { alert(err.message); }
    };
    f.onsubmit = (ev) => {
      ev.preventDefault();
      if (esTel) {
        const tel = $('#tel'), ayuda = $('#ayudaTel'), d = tel.value.replace(/\D/g, '');
        if (d.length !== 10) {
          ayuda.textContent = 'Faltan números: escribe los 10 dígitos de tu WhatsApp.'; ayuda.style.color = 'var(--fallo)';
          tel.setAttribute('aria-invalid', 'true'); tel.focus(); return;
        }
        responder(d);
      } else {
        const v = $('#libre').value.trim(); if (v) responder(v);
      }
    };
    f.querySelectorAll('.opcion').forEach((b) => b.addEventListener('click', () => { b.setAttribute('aria-pressed', 'true'); responder(b.dataset.respuesta); }));
    const otra = $('#otra');
    if (otra) otra.addEventListener('click', () => { $('#masRespuesta').hidden = false; otra.setAttribute('aria-expanded', 'true'); $('#libre').focus(); });
  }

  // ---- (d) Comprobante ------------------------------------------------------------------
  function cuenta(comp) { return { ok: comp.filter((f) => f.resultado === 'ok').length, total: comp.length }; }
  function pantallaComprobante(e) {
    mostrar('s-comprobante');
    const comp = (e.entrega && e.entrega.comprobante) || [];
    const { ok, total } = cuenta(comp), malas = total - ok;
    $('#c-titulo').textContent = malas === 0 ? 'Revisé tu encargo y todo funciona'
      : malas === 1 ? 'Revisé tu encargo: 1 cosa no funciona' : `Revisé tu encargo: ${malas} cosas no funcionan`;
    $('#c-encargo').textContent = `«${e.texto}»`;
    $('#c-fecha').textContent = fechaLarga(e.actualizado);
    $('#c-resultado').textContent = `${ok} de ${total} pruebas bien`;
    $('#c-pruebas').innerHTML = comp.map(filaPrueba).join('');
    const sello = $('#c-sello');
    sello.hidden = malas !== 0;
    const largo = new Date(e.actualizado).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: ZONA });
    sello.setAttribute('aria-label', `Sello: revisado, ${ok} de ${total}, ${largo}`);
    $('#c-sello-texto').innerHTML = `${ok} de ${total}<br>${esc(fechaSello(e.actualizado))}`;
    $('#c-ver').href = `#/e/${e.id}/entrega`;
  }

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
  function descargar(urls) {
    urls.forEach((u, i) => setTimeout(() => {
      const a = document.createElement('a'); a.href = u; a.download = u.split('/').pop() || ''; document.body.append(a); a.click(); a.remove();
    }, i * 400));
  }
  // «El revisor volvió a leer tu menú: 6 de 6 precios coinciden.», del detalle final del revisor.
  function releyo(e) {
    const rev = e.tareas.find((t) => t.id === 'revisor');
    const i = rev ? rev.detalle.indexOf('El revisor volvió a leer') : -1;
    return i >= 0 ? rev.detalle.slice(i) + ' ' : '';
  }
  function pantallaEntrega(e) {
    mostrar('s-entrega');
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
    let h = '';
    en.enlaces.forEach((l, i) => {
      h += `<section class="tarjeta pieza pieza-pagina" aria-labelledby="p-pagina-${i}">
        <div class="pieza-vista" aria-hidden="true"><div class="cel cel-real"><iframe src="${esc(l.url)}" title="" tabindex="-1" loading="lazy" sandbox=""></iframe></div></div>
        <div class="pila"><div><h2 id="p-pagina-${i}">${esc(l.titulo)}</h2><span class="direccion">${esc(direccion(l.url))}</span></div>
          <p class="suave">${e.tipo === 'servicio' ? 'Mándala a tus clientes. Desde ahí ven tus servicios y te piden cita por WhatsApp.' : 'Mándala a tus clientes. Desde ahí ven lo que vendes y te piden por WhatsApp.'}</p>
          <div class="botones">
            <a class="boton boton-principal" href="${esc(l.url)}" target="_blank" rel="noopener" style="flex-basis:100%"><svg class="i"><use href="#i-abrir"/></svg>Abrir mi página</a>
            <button type="button" class="boton boton-secundario" data-compartir="${esc(l.url)}" data-titulo="${esc(l.titulo)}"><svg class="i"><use href="#i-compartir"/></svg>Compartir</button>
            <button type="button" class="boton boton-secundario" data-copiar="${esc(l.url)}"><svg class="i"><use href="#i-copiar"/></svg><span>Copiar enlace</span></button>
          </div>
          <p class="chico suave"><svg class="i i-chico" style="display:inline;vertical-align:-3px;margin-right:6px"><use href="#i-ojo"/></svg>Tu página es pública: cualquiera con el enlace la puede ver.</p></div></section>`;
    });
    if (pdf) {
      h += `<section class="tarjeta pieza pieza-cartel" aria-labelledby="p-cartel">
        <div class="pieza-vista" aria-hidden="true">${vista ? `<img class="cartel-real" src="${esc(vista.url)}" alt="">` : ''}</div>
        <div><h2 id="p-cartel">Cartel con QR para imprimir</h2><p class="suave" style="margin-top:4px">Tamaño carta. Pégalo en tu negocio: quien lo escanee llega a tu página.</p></div>
        <div class="botones">
          <a class="boton boton-secundario" href="${esc(pdf.url)}" download><svg class="i"><use href="#i-descargar"/></svg>Descargar cartel (PDF)</a>
          <button type="button" class="boton boton-secundario" data-compartir-archivos="cartel"><svg class="i"><use href="#i-compartir"/></svg>Compartir</button>
        </div></section>`;
    }
    if (posts.length) {
      const n = posts.length;
      h += `<section class="tarjeta pieza pieza-posts" aria-labelledby="p-posts">
        <div class="pieza-vista" aria-hidden="true"><div class="fila-posts">${posts.map((p) => `<img class="post-real" src="${esc(p.url)}" alt="">`).join('')}</div></div>
        <div><h2 id="p-posts">${n} publicaciones para tus redes</h2><p class="suave" style="margin-top:4px">Imagen y texto listos para Facebook, Instagram o tu estado de WhatsApp.</p></div>
        <div class="botones">
          <button type="button" class="boton boton-secundario" data-descargar-posts><svg class="i"><use href="#i-descargar"/></svg>Descargar las ${n}</button>
          <button type="button" class="boton boton-secundario" data-compartir-archivos="posts"><svg class="i"><use href="#i-compartir"/></svg>Compartir</button>
        </div></section>`;
    }
    h += `<section class="tarjeta pieza pieza-comprobante" aria-labelledby="p-comp">
      <div class="comprobante-corto"><span class="marca-prueba" aria-hidden="true"><svg class="i"><use href="#i-revisor"/></svg></span>
        <div><h2 id="p-comp">El revisor comprobó ${ok} de ${total} pruebas</h2><p class="chico suave">${esc(releyo(e))}La página abre, el botón lleva a tu WhatsApp y el QR lleva a tu página.</p></div></div>
      <a class="boton boton-secundario" href="#/e/${esc(e.id)}">Ver comprobante</a></section>`;
    const cont = $('#e-piezas');
    cont.innerHTML = h;
    const pagina = en.enlaces[0];
    cont.querySelectorAll('[data-compartir]').forEach((b) => b.addEventListener('click', () => compartir(b.dataset.titulo, b.dataset.compartir)));
    cont.querySelectorAll('[data-copiar]').forEach((b) => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copiar); } catch (_) { return; }
      const s = b.querySelector('span'); s.textContent = 'Enlace copiado'; setTimeout(() => { s.textContent = 'Copiar enlace'; }, 2000);
    }));
    const respaldoPagina = () => pagina && compartir(pagina.titulo, pagina.url);
    cont.querySelectorAll('[data-compartir-archivos]').forEach((b) => b.addEventListener('click', () => {
      const urls = b.dataset.compartirArchivos === 'cartel' ? [pdf.url] : posts.map((p) => p.url);
      compartirArchivos(urls, b.dataset.compartirArchivos === 'cartel' ? 'Cartel con QR para imprimir' : 'Publicaciones para tus redes', respaldoPagina);
    }));
    const dp = cont.querySelector('[data-descargar-posts]');
    if (dp) dp.addEventListener('click', () => descargar(posts.map((p) => p.url)));
  }

  // ---- (f) Rechazo y fallo -----------------------------------------------------------------
  function pantallaRechazado(e) {
    mostrar('s-rechazado');
    $('#r-motivo').textContent = e.tareas[0].detalle;
    $('#r-texto').textContent = `Tu encargo: «${e.texto}»`;
    $('#r-cambiar').href = '#/pedir?texto=' + encodeURIComponent(e.texto);
  }
  function pantallaFallo(e) {
    mostrar('s-fallo');
    const mala = e.tareas.find((t) => t.estado === 'fallo');
    $('#f-motivo').textContent = mala ? mala.detalle : '';
    const comp = (e.entrega && e.entrega.comprobante) || [];
    $('#f-revisor').hidden = !comp.length;
    $('#f-pruebas').innerHTML = comp.map(filaPrueba).join('');
    $('#f-tareas').innerHTML = e.tareas.map((t) => {
      const [rol, icono] = rolDe(t.rol);
      let caja = 'class="icono-caja caja-espera"', est = 'e-pendiente', ic = 'espera';
      let palabra = t.estado === 'pendiente' ? 'No empezó' : (ESTADO_TAREA[t.estado] || [t.estado])[0];
      if (t.estado === 'lista') { caja = 'class="icono-caja" style="background:var(--tinte-ok);color:var(--ok)"'; est = 'e-lista'; ic = 'check'; palabra = 'Lista'; }
      if (t.estado === 'fallo') { caja = 'class="icono-caja" style="background:var(--tinte-fallo);color:var(--fallo)"'; est = 'e-fallo'; ic = 'x'; palabra = 'Falló'; }
      return `<li><span ${caja}><svg class="i"><use href="#i-${icono}"/></svg></span>${esc(rol)}<span class="estado ${est}"><svg class="i"><use href="#i-${ic}"/></svg>${palabra}</span></li>`;
    }).join('');
    const pag = e.tareas.find((t) => t.rol === 'pagina');
    const publicada = pag && (pag.estado === 'lista' || pag.estado === 'revisando');
    $('#f-tranquila').textContent = publicada
      ? 'Tu página sí quedó publicada. Si lo intentas otra vez, usamos el mismo texto y la misma foto.'
      : 'No se publicó nada a tu nombre. Si lo intentas otra vez, usamos el mismo texto y la misma foto.';
    $('#f-cambiar').href = '#/pedir?texto=' + encodeURIComponent(e.texto);
    $('#f-otra').onclick = async () => {
      const g = leer(e.id) || { texto: e.texto, foto: null };
      try { await mandar(g.texto, g.foto); } catch (err) { alert(err.message); }
    };
  }

  // ---- Ruta y sondeo ------------------------------------------------------------------------
  let reloj = null;
  async function refrescar() {
    clearTimeout(reloj);
    const [ruta, consulta] = location.hash.replace(/^#/, '').split('?');
    const params = new URLSearchParams(consulta || '');
    const m = (ruta || '').match(/^\/e\/([\w-]+)(\/entrega)?$/);
    if (!m) { pantallaPedir(params); return; }
    const id = m[1];
    let e, rastro = null;
    try {
      e = await api(`/api/encargos/${id}`);
      if (!['listo', 'fallo'].includes(e.estado)) rastro = await api(`/api/encargos/${id}/rastro`).catch(() => null);
    } catch (err) {
      if (err.status === 404) { location.hash = '#/'; return; }
      reloj = setTimeout(refrescar, 3000); return;
    }
    if (e.estado === 'necesita_tu_ayuda') pantallaPregunta(e);
    else if (e.estado === 'listo') (m[2] ? pantallaEntrega : pantallaComprobante)(e);
    else if (e.estado === 'fallo') (e.rechazado === true ? pantallaRechazado : pantallaFallo)(e);
    else pantallaTrabajo(e, rastro);
    if (!['listo', 'fallo'].includes(e.estado)) reloj = setTimeout(refrescar, 2000);
  }
  window.addEventListener('hashchange', () => { terminarDictado(); preguntaPintada = null; window.scrollTo(0, 0); refrescar(); });
  refrescar();
})();
