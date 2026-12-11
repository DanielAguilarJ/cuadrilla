// Convierte un encargo real (GET /api/encargos/<id> y /rastro, guardados en dos archivos) en un fixture
// para demo.html, sin rutas, tokens, correos, ids de sesión ni números reales. Solo se queda lo que el
// guion lee. Uso:
//   node pruebas/sanear-fixture.mjs <encargo.json> <rastro.json> <caso> "<título>" > fixtures/<caso>.json
import fs from 'node:fs';

const [, , rutaE, rutaR, caso, titulo] = process.argv;
const e = JSON.parse(fs.readFileSync(rutaE, 'utf8'));
const r = JSON.parse(fs.readFileSync(rutaR, 'utf8'));

const DEMO = 'https://cuadrilla-demo-tamales.pages.dev/';
function limpio(t) {
  return String(t ?? '')
    .replace(/https?:\/\/127\.0\.0\.1[^\s,;)«»]*/g, 'la vista previa de esta computadora')
    .replace(/https?:\/\/[\w.-]*pages\.dev\/?[^\s,;)«»]*/g, DEMO)
    .replace(/https?:\/\/[^\s,;)«»]+/g, DEMO)
    .replace(/\/Users\/[^\s"',;)]+/g, '(archivo)')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(correo)')
    .replace(/\+?\d[\d ]{9,}\d/g, '55 0000 0000')
    .replace(/\b\d{8}-[0-9a-f]{6,}\b/g, 'demo');
}
const SALIDA = {
  cuadrilla_guardar_plan: ['productos', 'piezas'],
  cuadrilla_guardar_lectura: ['productos', 'con_precio'],
  cuadrilla_posts: ['posts'],
  cuadrilla_comprobar: ['todo_ok', 'pruebas', 'fallas'],
};
const leer = (s) => { try { return JSON.parse(s); } catch (_) { return {}; } };
const entradaDe = (h) => {
  if (h.herramienta === 'cuadrilla_guardar_plan') { const m = /"tipo"\s*:\s*"(\w+)"/.exec(h.entrada || ''); return JSON.stringify(m ? { tipo: m[1] } : {}); }
  if (h.herramienta === 'cuadrilla_posts') { const m = /"cantidad"\s*:\s*(\d+)/.exec(h.entrada || ''); return JSON.stringify(m ? { cantidad: +m[1] } : {}); }
  return '{}';
};
const salidaDe = (h) => {
  const s = leer(h.salida), claves = SALIDA[h.herramienta] || [], o = {};
  claves.forEach((k) => { if (k in s) o[k] = Array.isArray(s[k]) ? s[k].map(limpio) : s[k]; });
  return JSON.stringify(o);
};

const id = 'demo-' + caso;
const fixture = {
  caso, titulo,
  nota: 'Rastro real de Cuadrilla, saneado con pruebas/sanear-fixture.mjs: sin rutas, enlaces propios, correos, ids ni números reales.',
  encargo: { id, texto: limpio(e.texto), tipo: e.tipo, rechazado: e.rechazado === true, creado: e.creado },
  ficha: e.tipo ? {
    nombre: 'Tamales Doña Chayo', tipo: e.tipo,
    productos: [['Tamal verde de pollo', '$25'], ['Tamal rojo de puerco', '$25'], ['Tamal de rajas con queso', '$25'], ['Tamal de dulce', '$22'], ['Guajolota', '$35'], ['Champurrado', '$25']].map(([nombre, precio]) => ({ nombre, precio })),
  } : null,
  rastro: {
    id,
    herramientas: r.herramientas.map((h) => ({ n: h.n, rol: h.rol, tarea: h.tarea, herramienta: h.herramienta, inicio: h.inicio, fin: h.fin, resultado: h.resultado, entrada: entradaDe(h), salida: salidaDe(h) })),
    devoluciones: r.devoluciones.map((d) => ({ tarea: d.tarea, motivo: limpio(d.motivo), cuando: d.cuando, ...(d.origen ? { origen: d.origen } : {}) })),
    comprobantes: r.comprobantes.map((c) => ({ cuando: c.cuando, todo_ok: c.todo_ok, comprobante: c.comprobante.map((f) => ({ prueba: limpio(f.prueba), resultado: f.resultado, evidencia: limpio(f.evidencia) })) })),
    historial: r.historial,
    turnos: r.turnos.map((t) => ({ rol: t.rol, tarea: t.tarea, inicio: t.inicio, fin: t.fin, error: t.error ? 'el turno no pudo trabajar' : '' })),
    motivo_fallo: limpio(r.motivo_fallo),
  },
};
process.stdout.write(JSON.stringify(fixture, null, 1) + '\n');
