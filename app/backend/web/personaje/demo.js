// Demo: reproduce el rastro real (saneado) de un encargo como lo vería la App al sondear cada 2 s.
// Cada «momento» es una hora del rastro; en cada uno se arma lo que la App tendría en ese instante
// (el encargo y su rastro hasta esa hora) y se le pasa a CuadrillaPersonaje.evento(). Cuando aparece
// el plan guardado, se llama ficha(), como la App. Nada más mueve la escena.
//   ?caso=preguntas|devolucion|error   ?hasta=N (los primeros N momentos de golpe)   ?vel=2   ?dosveces=1
const q = new URLSearchParams(location.search);
const vel = Math.max(0.25, Math.min(8, Number(q.get('vel')) || 1));
const sel = document.getElementById('caso');
let corrida = 0, relojes = [];

const listo = () => new Promise((ok) => {
  if (window.CuadrillaPersonaje) ok(window.CuadrillaPersonaje);
  else window.addEventListener('cuadrilla-personaje-listo', () => ok(window.CuadrillaPersonaje), { once: true });
});
const ms = (iso) => Date.parse(iso);

function momentos(f) {
  const r = f.rastro, ts = new Set();
  r.herramientas.forEach((h) => ts.add(ms(h.inicio)));
  r.devoluciones.forEach((d) => ts.add(ms(d.cuando)));
  r.historial.forEach((h) => ts.add(ms(h.cuando)));
  return [...ts].sort((a, b) => a - b);
}
function instantanea(f, t, id) {
  const r = f.rastro;
  const hist = r.historial.filter((h) => ms(h.cuando) <= t);
  const herr = r.herramientas.filter((h) => ms(h.inicio) <= t);
  const conPlan = herr.some((h) => h.herramienta === 'cuadrilla_guardar_plan');
  const estado = hist.length ? hist[hist.length - 1].estado : 'recibido';
  const fin = estado === 'listo' || estado === 'fallo';
  // Como la API: desde el plan, el encargo trae una tarea por pieza (todas «lista» al terminar).
  const tareas = conPlan ? [['pagina', 'pagina'], ['cartel', 'cartel'], ['posts', 'redes']].map(([tid, rol]) => ({ id: tid, rol, estado: estado === 'listo' ? 'lista' : 'trabajando' })) : [];
  // y al fallar, la tarea del jefe con el motivo en su detalle (como la vista pública del encargo)
  if (estado === 'fallo') tareas.push({ id: 'jefe', rol: 'jefe', estado: 'fallo', detalle: r.motivo_fallo || '' });
  return {
    encargo: { id, texto: f.encargo.texto, estado, tipo: conPlan ? f.encargo.tipo : null, rechazado: f.encargo.rechazado, pregunta: null, tareas, creado: f.encargo.creado, actualizado: hist.length ? hist[hist.length - 1].cuando : f.encargo.creado },
    // Como la App: al terminar ya no pide el rastro, solo el encargo.
    rastro: fin ? null : {
      id, herramientas: herr,
      devoluciones: r.devoluciones.filter((d) => ms(d.cuando) <= t),
      comprobantes: r.comprobantes.filter((c) => ms(c.cuando) <= t),
      historial: hist, motivo_fallo: r.motivo_fallo,
    },
    conPlan,
  };
}

async function correr(caso) {
  const P = await listo();
  relojes.forEach(clearTimeout); relojes = [];
  const f = await (await fetch(`fixtures/${caso}.json`)).json();
  document.getElementById('caso-titulo').textContent = `Repetición de un encargo real: ${f.titulo.toLowerCase()}`;
  const id = `${f.encargo.id}-${++corrida}`;
  const ts = momentos(f);
  let fichaHecha = false;
  const dar = (t) => {
    const s = instantanea(f, t, id);
    P.evento({ encargo: s.encargo, rastro: s.rastro });
    if (s.conPlan && !fichaHecha && f.ficha) { fichaHecha = true; P.ficha(f.ficha); }
  };
  const hasta = Math.min(ts.length, Number(q.get('hasta')) || 0);
  if (hasta) {
    // Montada a mitad: la ficha ya estaba y el rastro llega de golpe; lo pasado se pone quieto.
    if (f.ficha && instantanea(f, ts[hasta - 1], id).conPlan) { fichaHecha = true; P.ficha(f.ficha); }
    dar(ts[hasta - 1]);
  }
  let espera = 600;
  for (let i = hasta; i < ts.length; i++) {
    const hueco = i ? (ts[i] - ts[i - 1]) / 1000 : 0;
    espera += (Math.min(4.2, Math.max(1.7, hueco / 3)) * 1000) / vel;
    relojes.push(setTimeout(() => dar(ts[i]), espera));
  }
}

(async () => {
  const P = await listo();
  const caja = document.getElementById('escenario');
  P.montar(caja, {});
  if (q.get('dosveces') === '1') P.montar(caja, {}); // montar dos veces: debe quedar una sola escena
  const caso = q.get('caso') || 'preguntas';
  sel.value = caso;
  sel.addEventListener('change', () => { history.replaceState(null, '', `?caso=${sel.value}`); correr(sel.value); });
  document.getElementById('otra').addEventListener('click', () => correr(sel.value));
  document.getElementById('vestidor').addEventListener('click', () => P.abrirVestidor());
  if (q.get('sin') !== '1') correr(caso); // ?sin=1: la cuadrilla montada, sin ningún evento
  window.__demo = { correr };
})();
