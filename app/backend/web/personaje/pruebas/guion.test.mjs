// Pruebas del guion (rastro -> acciones). Corren con Node 24, sin dependencias:
//   node --test app/backend/web/personaje/pruebas/guion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Guion, limpiarAjuste, prendaPara, piezaDePrueba } from '../guion.js';

const fixture = (n) => JSON.parse(fs.readFileSync(new URL(`../fixtures/${n}.json`, import.meta.url)));
const nuevo = () => new Guion({ nombreJefe: () => 'Chuy' });
const ms = (iso) => Date.parse(iso);

// Reproduce un fixture como la App: un sondeo por cada hora del rastro, con el rastro hasta esa hora.
function sondeos(f) {
  const r = f.rastro, ts = new Set();
  r.herramientas.forEach((h) => ts.add(ms(h.inicio)));
  r.devoluciones.forEach((d) => ts.add(ms(d.cuando)));
  r.historial.forEach((h) => ts.add(ms(h.cuando)));
  return [...ts].sort((a, b) => a - b).map((t) => {
    const hist = r.historial.filter((h) => ms(h.cuando) <= t);
    const estado = hist[hist.length - 1].estado;
    const fin = estado === 'listo' || estado === 'fallo';
    return {
      encargo: { id: f.encargo.id, estado, texto: f.encargo.texto, tipo: f.encargo.tipo, rechazado: f.encargo.rechazado, tareas: [], actualizado: hist[hist.length - 1].cuando },
      rastro: fin ? null : { id: f.encargo.id, herramientas: r.herramientas.filter((h) => ms(h.inicio) <= t), devoluciones: r.devoluciones.filter((d) => ms(d.cuando) <= t), comprobantes: r.comprobantes.filter((c) => ms(c.cuando) <= t), historial: hist, motivo_fallo: r.motivo_fallo },
    };
  });
}
const correr = (f, g = nuevo()) => sondeos(f).flatMap((s) => g.recibir(s));

test('el encargo con dos preguntas da cada paso real, en orden', () => {
  const tipos = correr(fixture('preguntas')).map((a) => a.tipo);
  assert.deepEqual(tipos, [
    'recibir', 'leer_foto', 'preguntar', 'leer_respuesta', 'repartir', 'trabajar', 'armar_pagina', 'publicar_pagina',
    'imprimir_cartel', 'escribir_posts', 'revisar', 'leer_menu', 'preguntar', 'devolver', 'trabajar', 'armar_pagina',
    'publicar_pagina', 'imprimir_cartel', 'escribir_posts', 'revisar', 'sellar', 'subir_piezas', 'listo',
  ]);
});

test('la segunda pregunta es del revisor y la devolución viene de la respuesta de la persona', () => {
  const acc = correr(fixture('preguntas'));
  const preguntas = acc.filter((a) => a.tipo === 'preguntar');
  assert.deepEqual(preguntas.map((a) => a.datos.quien), ['jefe', 'revisor']);
  const dev = acc.find((a) => a.tipo === 'devolver');
  assert.equal(dev.datos.origen, 'persona');
  assert.deepEqual(dev.datos.piezas, ['pagina', 'cartel', 'posts']);
  const rehechas = acc.filter((a) => a.datos.rehacer).map((a) => a.tipo);
  assert.deepEqual(rehechas, ['armar_pagina', 'imprimir_cartel', 'escribir_posts']);
});

test('con devolución del revisor: marca en rojo el cartel, lo devuelve y se rehace solo el cartel', () => {
  const acc = correr(fixture('devolucion'));
  const tipos = acc.map((a) => a.tipo);
  const iMarca = tipos.indexOf('marcar'), iDev = tipos.indexOf('devolver');
  assert.ok(iMarca > 0 && iDev === iMarca + 1, tipos.join(','));
  assert.equal(acc[iMarca].datos.marcas.cartel, 'fallo');
  assert.equal(acc[iMarca].datos.marcas.pagina, 'ok');
  assert.deepEqual(acc[iDev].datos.piezas, ['cartel']);
  assert.equal(acc[iDev].datos.origen, 'revisor');
  const despues = acc.slice(iDev + 1);
  assert.ok(despues.some((a) => a.tipo === 'imprimir_cartel' && a.datos.rehacer));
  assert.ok(!despues.some((a) => a.tipo === 'armar_pagina'), 'la página no se rehace');
  // las dos herramientas con error del rastro real son tropiezos, no avances
  assert.equal(tipos.filter((t) => t === 'tropiezo').length, 2);
  assert.equal(tipos[tipos.length - 1], 'listo');
});

test('un encargo que falla termina con el jefe encogiéndose de hombros', () => {
  const acc = correr(fixture('error'));
  assert.deepEqual(acc.map((a) => a.tipo), ['recibir', 'leer_foto', 'fallo']);
});

test('un rechazo es distinto de un fallo', () => {
  const g = nuevo();
  g.recibir({ encargo: { id: 'r1', estado: 'planeando', tareas: [] } });
  const [a] = g.recibir({ encargo: { id: 'r1', estado: 'fallo', rechazado: true, tareas: [] } });
  assert.equal(a.tipo, 'rechazo');
});

test('eventos repetidos no actúan dos veces', () => {
  const f = fixture('preguntas'), g = nuevo();
  const s = sondeos(f);
  const primera = s.flatMap((x) => g.recibir(x)).length;
  const otraVez = s.flatMap((x) => g.recibir(x)).length;
  assert.ok(primera > 10);
  assert.equal(otraVez, 0);
});

test('eventos desconocidos no mueven a nadie', () => {
  const g = nuevo();
  assert.deepEqual(g.recibir(null), []);
  assert.deepEqual(g.recibir('hola'), []);
  assert.deepEqual(g.recibir({ tipo: 'algo_nuevo' }), []);
  g.recibir({ encargo: { id: 'x', estado: 'trabajando', tareas: [] } });
  const acc = g.recibir({ rastro: { id: 'x', herramientas: [{ n: 1, rol: 'trabajador', tarea: 'pagina', herramienta: 'cuadrilla_herramienta_nueva', inicio: '2026-12-11T06:00:00Z', resultado: 'ok' }], historial: [] } });
  assert.deepEqual(acc, []);
  const raro = g.recibir({ encargo: { id: 'x', estado: 'estado_raro', tareas: [] } });
  assert.deepEqual(raro, []);
  assert.ok(g.desconocidos >= 5);
});

test('montada a mitad: lo que ya pasó llega como «pasado» y solo el paso actual se actúa', () => {
  const f = fixture('preguntas'), s = sondeos(f);
  const g = nuevo();
  const acc = g.recibir(s[11]); // el sondeo 12: el revisor pregunta
  assert.ok(acc.length > 5);
  assert.ok(acc.slice(0, -1).every((a) => a.pasada));
  const ultima = acc[acc.length - 1];
  assert.equal(ultima.tipo, 'preguntar');
  assert.ok(!ultima.pasada);
});

test('un encargo nuevo limpia la mesa', () => {
  const g = nuevo();
  g.recibir({ encargo: { id: 'a', estado: 'listo', tareas: [] } });
  const acc = g.recibir({ encargo: { id: 'b', estado: 'recibido', tareas: [] } });
  assert.equal(acc[0].tipo, 'nuevo');
  assert.equal(acc[1].tipo, 'recibir');
});

test('el estado que llega por el historial y por el encargo actúa una sola vez', () => {
  const g = nuevo();
  g.recibir({ encargo: { id: 'z', estado: 'recibido', tareas: [] } });
  const a = g.recibir({ encargo: { id: 'z', estado: 'revisando', tareas: [] }, rastro: { id: 'z', herramientas: [], historial: [{ estado: 'revisando', cuando: '2026-12-11T06:00:00Z' }] } });
  assert.deepEqual(a.map((x) => x.tipo), ['revisar']);
});

test('la línea no muestra direcciones de máquina', () => {
  const acc = correr(fixture('devolucion'));
  acc.forEach((a) => assert.ok(!/https?:|127\.0|\/Users/.test(a.texto), a.texto));
});

test('ajustes de «Tu cuadrilla»: se limpian y el jefe se viste según el negocio', () => {
  assert.deepEqual(limpiarAjuste({ nombre: '  <b>Lupita</b> con un nombre larguísimo  ', color: 'morado', prenda: 'casco' }), { nombre: 'bLupita/b con un n', color: 'anil', prenda: 'auto' });
  assert.equal(prendaPara({ prenda: 'auto' }, 'comida'), 'paliacate');
  assert.equal(prendaPara({ prenda: 'auto' }, 'servicio'), 'gorra');
  assert.equal(prendaPara({ prenda: 'auto' }, null), 'sombrero');
  assert.equal(prendaPara({ prenda: 'gorra' }, 'comida'), 'gorra');
});

test('cada prueba del comprobante va a su pieza', () => {
  assert.equal(piezaDePrueba('QR del cartel'), 'cartel');
  assert.equal(piezaDePrueba('Posts para redes'), 'posts');
  assert.equal(piezaDePrueba('Botones de WhatsApp'), 'pagina');
  assert.equal(piezaDePrueba('Precio: Tamal de dulce'), 'pagina');
});
