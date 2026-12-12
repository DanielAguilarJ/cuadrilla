// Pruebas del guion (rastro -> acciones). Corren con Node 24, sin dependencias:
//   node --test app/backend/web/personaje/pruebas/guion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Guion, lugarDeFicha, limpiarAjuste, prendaPara, piezaDePrueba, COLORES } from '../guion.js';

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
  assert.deepEqual(limpiarAjuste({ nombre: '  <b>Lupita</b> con un nombre larguísimo  ', color: 'morado', prenda: 'casco' }), { nombre: 'bLupita/b con un n', quien: 'jefe', color: 'anil', peinado: 'corto', prenda: 'auto' });
  assert.deepEqual(limpiarAjuste({ nombre: 'Doña Chayo', quien: 'jefa', color: 'turquesa', peinado: 'trenzas', prenda: 'gorra' }), { nombre: 'Doña Chayo', quien: 'jefa', color: 'turquesa', peinado: 'trenzas', prenda: 'gorra' });
  // Los colores que ya llevan Lupe, Toño, Rosa y Don Beto no se ofrecen (r6, punto 8): un ajuste viejo vuelve a añil.
  ['nopal', 'grana', 'rosa'].forEach((c) => assert.equal(limpiarAjuste({ color: c }).color, 'anil'));
  const usados = ['#3C7A4A', '#B0302A', '#D23A78', '#2B2622'];
  Object.values(COLORES).forEach(([, hex]) => assert.ok(!usados.includes(hex.toUpperCase()), hex));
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

// ---- r2 (revision/r6-personaje.md) ----------------------------------------------------------------

test('punto 1: cada frase nombra a su muñeca en tercera persona, sin «Página:» ni «bloque por bloque»', () => {
  const acc = correr(fixture('preguntas'));
  const de = (t) => acc.find((a) => a.tipo === t).texto;
  assert.equal(de('armar_pagina'), 'Lupe arma tu página.');
  assert.equal(de('imprimir_cartel'), 'Toño imprime tu cartel con el código QR.');
  assert.equal(de('escribir_posts'), 'Rosa escribe 3 publicaciones para tus redes.');
  assert.match(de('repartir'), /tu página a Lupe, tu cartel a Toño y tus posts a Rosa/);
  acc.forEach((a) => assert.ok(!/^(Página|Cartel|Posts|Revisor):|bloque por bloque/.test(a.texto), a.texto));
  const dev = correr(fixture('devolucion')).find((a) => a.tipo === 'devolver');
  assert.equal(dev.texto, 'Don Beto le devuelve tu cartel a Toño para que lo rehaga.');
});

test('punto 3: «trabajar» mueve solo a quien tiene una pieza pendiente o devuelta', () => {
  const tr = correr(fixture('devolucion')).filter((a) => a.tipo === 'trabajar');
  assert.deepEqual(tr.map((a) => a.actores), [['pagina', 'cartel', 'posts'], ['cartel']]);
  const g = nuevo();
  g.recibir({ encargo: { id: 's', estado: 'planeando', tareas: [] }, rastro: { id: 's', historial: [{ estado: 'planeando', cuando: '2026-12-11T06:00:00Z' }], herramientas: [{ n: 1, rol: 'jefe', tarea: 'jefe', herramienta: 'cuadrilla_guardar_plan', inicio: '2026-12-11T06:00:01Z', resultado: 'ok', salida: '{"piezas": ["pagina"]}' }] } });
  const [t] = g.recibir({ encargo: { id: 's', estado: 'trabajando', tareas: [] } });
  assert.deepEqual(t.actores, ['pagina']);
});

test('r8 A-F1: en «trabajando» la escena dice lo mismo que la App (api_falsa: página trabajando, cartel y posts pendientes)', () => {
  const g = nuevo();
  const tareas = (pg, ca, po) => [{ id: 'pagina', rol: 'pagina', estado: pg }, { id: 'cartel', rol: 'cartel', estado: ca }, { id: 'posts', rol: 'redes', estado: po }];
  g.recibir({ encargo: { id: 'w', estado: 'planeando', tareas: tareas('pendiente', 'pendiente', 'pendiente'), actualizado: '1' } });
  const [t] = g.recibir({ encargo: { id: 'w', estado: 'trabajando', tareas: tareas('trabajando', 'pendiente', 'pendiente'), actualizado: '2' } });
  assert.deepEqual(t.actores, ['pagina']);
  assert.ok(!/Toño|Rosa/.test(t.texto), t.texto);
  assert.deepEqual(g.recibir({ encargo: { id: 'w', estado: 'trabajando', tareas: tareas('trabajando', 'pendiente', 'pendiente'), actualizado: '2' } }), []);
  const [u] = g.recibir({ encargo: { id: 'w', estado: 'trabajando', tareas: tareas('lista', 'trabajando', 'pendiente'), actualizado: '3' } });
  assert.deepEqual(u.actores, ['cartel']);
  assert.equal(u.texto, 'Toño se pone a trabajar en tu cartel.');
  // montada a mitad del encargo: actúa solo quien trabaja ahora, y esa primera línea presenta a la cuadrilla
  const m = nuevo();
  const [v] = m.recibir({ encargo: { id: 'w', estado: 'trabajando', tareas: tareas('trabajando', 'pendiente', 'pendiente') } });
  assert.deepEqual(v.actores, ['pagina']);
  assert.ok(v.presenta);
});

test('r7 (integracion-personaje.md): la devolución concuerda con la pieza y no termina en «..»', () => {
  const g = nuevo();
  const [a] = g.recibir({ tipo: 'devuelta', tarea: 'pagina', rol: 'pagina', origen: 'revisor', motivo: 'La página abre: Intentamos abrir tu página y no abrió.' });
  assert.equal(a.texto, 'Don Beto le devuelve tu página a Lupe para que la rehaga: La página abre: Intentamos abrir tu página y no abrió.');
  const [b] = g.recibir({ tipo: 'devuelta', tarea: 'cartel', rol: 'cartel', origen: 'revisor', motivo: 'El QR no abre.' });
  assert.match(b.texto, /a Toño para que lo rehaga: El QR no abre\.$/);
  const [c] = g.recibir({ tipo: 'devuelta', tarea: 'posts', rol: 'redes', origen: 'revisor', motivo: '' });
  assert.match(c.texto, /tus posts a Rosa para que los rehaga\.$/);
  [a, b, c].forEach((x) => assert.ok(!/\.\.$/.test(x.texto), x.texto));
});

test('r7 (integracion-personaje.md): montada a mitad del encargo, la ficha va quieta y la línea dice lo de ahora', () => {
  const nada = () => false, todo = () => true;
  const tipos = (...t) => t.map((tipo) => ({ tipo }));
  // la ficha a tiempo: antes del reparto se actúa; con el reparto aún en la cola, también (va antes)
  assert.equal(lugarDeFicha(tipos('recibir', 'leer_foto'), nada), -1);
  assert.equal(lugarDeFicha(tipos('leer_foto', 'repartir'), todo), -1);
  assert.equal(lugarDeFicha(tipos('leer_foto', 'repartir', 'trabajar'), nada), 2);
  // montada en «devuelto»: el guion da solo lo de ahora, sin reparto; aunque esté en la cola, la ficha es de antes
  const g = nuevo();
  const acc = g.recibir({ encargo: { id: 'dv', estado: 'trabajando', tareas: [{ id: 'pagina', rol: 'pagina', estado: 'trabajando' }] } })
    .concat(g.recibir({ tipo: 'devuelta', tarea: 'pagina', rol: 'pagina', origen: 'revisor', motivo: 'No abre.' }));
  assert.ok(!acc.some((x) => x.tipo === 'repartir'));
  assert.equal(lugarDeFicha(acc, todo), 0);
  assert.equal(lugarDeFicha(tipos('listo'), todo), 0); // ya terminado (falla 4, caso parecido)
});

test('r9 (ui-r3.md §4): con el encargo más allá del plan, la ficha que llega después de evento() va quieta', () => {
  const todo = () => true;
  const tipos = (...t) => t.map((tipo) => ({ tipo }));
  // montada en revisando, servicio, devuelto o devuelto-precio: lo de ahora es el reparto (aún en curso) o nada nuevo
  ['trabajando', 'revisando'].forEach((estado) => {
    assert.equal(lugarDeFicha(tipos('leer_foto', 'repartir'), todo, estado), 1, estado);
    assert.equal(lugarDeFicha(tipos('recibir', 'leer_foto'), todo, estado), 1, estado);
    assert.equal(lugarDeFicha([], todo, estado), 0, estado);
  });
  assert.equal(lugarDeFicha(tipos('leer_foto', 'repartir'), todo, 'necesita_tu_ayuda'), 1);
  // en vivo, la ficha que llega mientras el jefe planea sí se actúa («se arma para ti»)
  assert.equal(lugarDeFicha(tipos('leer_foto', 'repartir'), todo, 'planeando'), -1);
  assert.equal(lugarDeFicha(tipos('recibir', 'leer_foto'), todo, 'planeando'), -1);
  assert.equal(lugarDeFicha(tipos('preguntar'), todo, 'necesita_tu_ayuda'), -1); // la pregunta del jefe antes del plan
  // con el guion de verdad: montado en revisando (rastro con el plan y el estado), la ficha no se actúa
  const g = nuevo();
  const acc = g.recibir({ encargo: { id: 'rv', estado: 'revisando', tareas: [{ id: 'pagina', rol: 'pagina', estado: 'lista' }] } });
  assert.ok(lugarDeFicha(acc, todo, g.estado) >= 0, JSON.stringify(acc.map((a) => a.tipo)));
});

test('punto 3: «listo» y el sello solo llevan las piezas del plan', () => {
  const g = nuevo();
  const h = (n, herramienta, extra) => Object.assign({ n, rol: 'trabajador', tarea: 'pagina', herramienta, inicio: `2026-12-11T06:00:0${n}Z`, fin: `2026-12-11T06:00:0${n}Z`, resultado: 'ok' }, extra);
  const herramientas = [
    h(1, 'cuadrilla_guardar_plan', { rol: 'jefe', tarea: 'jefe', salida: '{"piezas": ["pagina"]}' }),
    h(2, 'cuadrilla_armar_pagina'),
    h(3, 'cuadrilla_comprobar', { rol: 'revisor', tarea: 'revisor', salida: '{"todo_ok": true, "pruebas": 6, "fallas": []}' }),
  ];
  const acc = g.recibir({ encargo: { id: 'p', estado: 'recibido', tareas: [] }, rastro: { id: 'p', herramientas: [], historial: [] } })
    .concat(g.recibir({ encargo: { id: 'p', estado: 'revisando', tareas: [] }, rastro: { id: 'p', herramientas, historial: [] } }))
    .concat(g.recibir({ encargo: { id: 'p', estado: 'listo', tareas: [] } }));
  assert.deepEqual(acc.find((a) => a.tipo === 'sellar').datos.marcas, { pagina: 'ok' });
  assert.deepEqual(acc.find((a) => a.tipo === 'listo').datos.piezas, ['pagina']);
});

test('r11: Don Beto vuelve a leer «tu menú» solo si el encargo traía foto', () => {
  const leer = (texto, tipo, salida) => {
    const g = nuevo();
    const h = { n: 1, rol: 'revisor', tarea: 'revisor', herramienta: 'cuadrilla_guardar_lectura', inicio: '2026-12-12T10:50:01Z', fin: '2026-12-12T10:50:02Z', resultado: 'ok', salida };
    const acc = g.recibir({ encargo: { id: 'm', estado: 'recibido', texto, tipo, tareas: [] }, rastro: { id: 'm', herramientas: [], historial: [] } })
      .concat(g.recibir({ encargo: { id: 'm', estado: 'revisando', texto, tipo, tareas: [] }, rastro: { id: 'm', herramientas: [h], historial: [] } }));
    return acc.find((a) => a.tipo === 'leer_menu').texto;
  };
  // La estética de r11 (t5), escrita y sin foto: el motor pone «foto»: false en el rastro.
  assert.equal(leer('Tengo una estética. Corte de dama $150, tinte desde $450, uñas acrílicas $300 y planchado $200.', 'servicio', '{"productos": 4, "con_precio": 4, "foto": false}'),
    'Don Beto vuelve a leer tu mensaje con su lupa (4 servicios) para comparar los precios.');
  assert.equal(leer('Tamales Doña Chayo', 'comida', '{"productos": 6, "con_precio": 6, "foto": true}'),
    'Don Beto vuelve a leer tu menú con su lupa (6 productos) para comparar los precios.');
  assert.match(leer('Estética Rosy', 'servicio', '{"productos": 4, "con_precio": 4, "foto": true}'), /vuelve a leer tu lista de precios con su lupa \(4 servicios\)/);
  // Un rastro de antes de este cambio, sin «foto»: se adivina por el texto, como «lee tu encargo y la foto de tu menú».
  assert.match(leer('Te mando la foto de mi menú', 'comida', '{"productos": 6, "con_precio": 6}'), /vuelve a leer tu menú/);
  assert.match(leer('Vendo tamales verdes a $25', 'comida', '{"productos": 1, "con_precio": 1}'), /vuelve a leer tu mensaje/);
});

test('punto 7: el fallo dice el motivo real, y sin cuota es una pausa', () => {
  const g = nuevo();
  g.recibir({ encargo: { id: 'f', estado: 'planeando', tareas: [] } });
  const [a] = g.recibir({ encargo: { id: 'f', estado: 'fallo', rechazado: false, tareas: [{ id: 'jefe', rol: 'jefe', estado: 'fallo', detalle: 'No encontré precios en tu foto.' }] } });
  assert.equal(a.tipo, 'fallo');
  assert.match(a.texto, /no encontré precios en tu foto\./);
  const g2 = nuevo();
  g2.recibir({ encargo: { id: 'q', estado: 'trabajando', tareas: [] } });
  const [b] = g2.recibir({ encargo: { id: 'q', estado: 'fallo', sin_cuota: true, tareas: [{ id: 'jefe', rol: 'jefe', estado: 'fallo', detalle: 'Cuadrilla se quedó sin turnos de Kiro por ahora. Tu encargo está bien: vuelve a intentarlo en un rato.' }] } });
  assert.equal(b.tipo, 'pausa');
  // r7, c5: sin jerga; el texto largo lo pone la pantalla de la App
  assert.equal(b.texto, 'Chuy y la cuadrilla hacen una pausa: llegaron a su límite de trabajo por ahora.');
  assert.ok(!/Kiro|turno/i.test(b.texto));
  assert.ok(!/encoge/.test(b.texto));
});

test('los avisos sueltos de la App (cuadrilla.js) también actúan, en orden y sin inventar resultados', () => {
  const g = nuevo();
  const r = (e) => g.recibir(e);
  const acc = [
    r({ tipo: 'encargo', estado: 'planeando' }),
    r({ tipo: 'tarea', id: 'pagina', rol: 'pagina', estado: 'pendiente' }), r({ tipo: 'tarea', id: 'posts', rol: 'redes', estado: 'pendiente' }),
    r({ tipo: 'paso', tarea: 'jefe', rol: 'jefe', hecho: 'Repartió el trabajo', resultado: 'ok' }),
    r({ tipo: 'tarea', id: 'pagina', rol: 'pagina', estado: 'trabajando' }),
    r({ tipo: 'encargo', estado: 'trabajando' }),
    r({ tipo: 'paso', tarea: 'pagina', rol: 'pagina', hecho: 'Armó tu página', resultado: 'ok' }),
    r({ tipo: 'tarea', id: 'pagina', rol: 'pagina', estado: 'lista' }),
    r({ tipo: 'tarea', id: 'posts', rol: 'redes', estado: 'trabajando' }),
    r({ tipo: 'tarea', id: 'posts', rol: 'redes', estado: 'trabajando' }),
    r({ tipo: 'paso', tarea: 'posts', rol: 'redes', hecho: 'Hizo tus publicaciones', resultado: 'ok' }),
    r({ tipo: 'encargo', estado: 'revisando' }),
    r({ tipo: 'paso', tarea: 'revisor', rol: 'revisor', hecho: 'Comprobó cada pieza', resultado: 'ok' }),
    r({ tipo: 'devuelta', tarea: 'posts', rol: 'redes' }),
    r({ tipo: 'paso', tarea: 'raro', rol: 'raro', hecho: 'Algo que no existe', resultado: 'ok' }),
    r({ tipo: 'encargo', estado: 'listo' }),
    r({ tipo: 'encargo', estado: 'listo' }),
  ].flat();
  // r8 A-F1: con la página en trabajando y los posts pendientes, solo Lupe trabaja; Rosa entra cuando su tarea cambia (una vez)
  assert.deepEqual(acc.map((a) => a.tipo), ['leer_foto', 'repartir', 'trabajar', 'armar_pagina', 'trabajar', 'escribir_posts', 'revisar', 'sellar', 'devolver', 'listo']);
  assert.deepEqual(acc[1].datos.piezas, ['pagina', 'posts']);
  assert.deepEqual(acc[2].actores, ['pagina']);
  assert.equal(acc[2].texto, 'Lupe se pone a trabajar en tu página.');
  assert.deepEqual(acc[4].actores, ['posts']);
  assert.deepEqual(acc[7].datos.marcas, {}); // sin comprobante no se sella nada
  assert.equal(acc[8].datos.origen, null);
  assert.deepEqual(acc[9].datos.piezas, ['pagina', 'posts']);
  // r8 A-F5: la primera línea que se ve dice quién es quién, y solo la primera
  assert.match(acc[0].presenta, /^Chuy dirige; Lupe hace tu página, Toño tu cartel, Rosa tus posts y Don Beto revisa todo\.$/);
  assert.equal(acc.filter((a) => a.presenta).length, 1);
  assert.equal(g.desconocidos, 1);
});

// ---- r3 (revision/r7-personaje.md) ----------------------------------------------------------------
// escena.js se puede importar en Node: sus medidas sin DOM se prueban aquí; lo que se ve, en navegador.mjs.
const E = await import('../escena.js');

test('r7 c1: la nota del reparto es unas 2.5 veces la de antes y queda adelante de su muñeca', () => {
  assert.ok(E.NOTA.lado / E.NOTA.antes >= 2.4, `${E.NOTA.lado} / ${E.NOTA.antes}`);
  const [x, , z] = E.puestoNota({ x: 1, z: -0.3 });
  assert.ok(z > -0.3 + 0.38 + 0.2, 'delante de la plaquita'); // la plaquita está a 0.38 del centro
  assert.ok(Math.abs(x - 1) <= 0.7 && Math.abs(x - 1) >= 0.6, 'junto a su plaquita, sin taparla (media plaquita mide 0.5 en escritorio)');
});

test('r7 (de r6): a 1280 la nota se corre lo que crece la plaquita, para no taparla', () => {
  const [xa] = E.puestoNota({ x: 1, z: -0.3 }), [xb] = E.puestoNota({ x: 1, z: -0.3 }, E.PLACA_ANCHO);
  // el hueco entre la orilla de la plaquita y la de la nota es el mismo en el celular y en escritorio
  assert.ok(Math.abs((xb - 1 - 0.5 * E.PLACA_ANCHO) - (xa - 1 - 0.5)) < 1e-9, `${xa} ${xb}`);
});

test('r8: en el reparto del celular la cámara mira por encima del atril de Lupe hasta la plaquita de Chuy', () => {
  const D = E.DISPOSICION.angosto;
  const placa = { y: 0.12, z: D.casa.jefe[1] + 0.38 }; // la plaquita va en la base, 0.38 adelante
  const atril = { y: 1.0, z: D.pieza.pagina[1] };      // lo alto de la tablita de la página
  const necesaria = Math.atan2(atril.y - placa.y, atril.z - placa.z);
  assert.ok(E.ELEV_REPARTO > necesaria + 0.1, `${E.ELEV_REPARTO} > ${necesaria.toFixed(2)} + 0.1`);
  assert.ok(0.4 < necesaria, 'con la elevación de antes (0.4) el atril sí la tapaba');
});

test('r8: al devolver, Don Beto queda delante de la pieza, sin nadie entre él y la cámara y sin tapar el sello', () => {
  ['angosto', 'ancho'].forEach((m) => {
    const D = E.DISPOSICION[m];
    ['pagina', 'cartel', 'posts'].forEach((p) => {
      const j = E.juntoDe(D, p);
      Object.entries(D.casa).forEach(([k, [x, z]]) => {
        if (k === 'revisor') return;
        assert.ok(z < j.z || Math.abs(x - j.x) > 0.56, `${m} ${p}: ${k} queda delante de Don Beto`);
      });
      assert.ok(Math.abs(j.x - D.pieza[p][0]) - 0.28 > 0.26, `${m} ${p}: tapa el sello`); // el sello mide 0.26 de radio
      assert.ok(Math.abs(j.x) + 0.28 < D.mesa.w / 2 && j.z < D.mesa.z + D.mesa.d / 2, `${m} ${p}: fuera de la mesa`);
    });
  });
  assert.equal(E.SELLO_ENTERO, true);
});

test('r9: en la escena ancha, al sellar, la línea de vista pasa por encima de quien está delante del pasillo', () => {
  const D = E.DISPOSICION.ancho, ALTO = 1.4; // lo alto de una muñeca, con peinado
  const z = Math.max(...['pagina', 'cartel', 'posts'].map((k) => D.casa[k][1]));
  const libre = (z - D.pasillo) * Math.tan(E.ELEV_SELLO_ANCHO); // lo que sube la línea de vista entre el pasillo y la muñeca
  assert.ok(libre >= ALTO * 0.9, `${libre.toFixed(2)} >= ${ALTO * 0.9}`); // a lo más un 10 % de Don Beto queda detrás
  assert.ok(D.pasillo - 0.28 > D.mesa.z - D.mesa.d / 2, 'el pasillo queda sobre la mesa');
  assert.ok((z - -0.9) * Math.tan(D.elev) < ALTO * 0.9, 'con el pasillo y la cámara de antes sí lo tapaban');
});

test('r10 (N10): en el celular, al trabajar, la caja del encuadre lleva la tabla del nombre entera', () => {
  assert.equal(E.LETRERO_EN_TRABAJO, true);
  const D = E.DISPOSICION.angosto, fz = D.mesa.z + D.mesa.d / 2;
  const deLupe = [-3.0, -0.8, -0.05, 1.8, -0.2, 1.5]; // un acercamiento a Lupe, de su lado de la mesa
  const c = E.cajaConLetrero(deLupe, D);
  assert.ok(c[0] <= -E.LETRERO.ancho / 2 && c[1] >= E.LETRERO.ancho / 2, 'las dos orillas de la tabla');
  assert.ok(c[2] <= E.LETRERO.y - E.LETRERO.alto / 2 && c[5] >= fz, 'el frente y lo bajo de la tabla');
  assert.equal(c[0], -3.0, 'no achica la caja de quien trabaja');
  assert.ok(deLupe[1] < E.LETRERO.ancho / 2, 'sin el cambio la tabla quedaba fuera');
});

test('r7 c3: la caja del acercamiento crece un 15 % y no se mueve de centro', () => {
  assert.equal(E.MARGEN_FOCO, 1.15);
  const c = E.agrandarCaja([0, 2, 0, 1, -1, 1], E.MARGEN_FOCO);
  assert.ok(Math.abs((c[1] - c[0]) - 2.3) < 1e-9);
  assert.ok(Math.abs((c[0] + c[1]) / 2 - 1) < 1e-9);
  assert.ok(Math.abs((c[5] - c[4]) - 2.3) < 1e-9);
});

test('r7 c4: en escritorio las plaquitas un 40 % más grandes', () => {
  assert.equal(E.PLACA_ANCHO, 1.4);
});

// ---- r5: reglas de encuadre a 390 px (las usa _sonda(); celular.mjs las aplica en todo el recorrido) ----
test('r5: una cabeza en cuadro no se sale por la orilla; una fuera del cuadro no cuenta', () => {
  assert.equal(E.cabezaCortada({ x0: -0.2, x1: 0.2, y0: 0.5, y1: 0.9 }), false);
  assert.equal(E.cabezaCortada({ x0: -0.2, x1: 0.2, y0: 0.8, y1: 1.1 }), true); // Chuy, cortado arriba
  assert.equal(E.cabezaCortada({ x0: 0.85, x1: 1.05, y0: 0, y1: 0.2 }), true); // en la orilla derecha
  assert.equal(E.cabezaCortada({ x0: 1.1, x1: 1.4, y0: 0, y1: 0.2 }), false); // fuera del cuadro
});

test('r5: una pieza delante de una cara la tapa, aunque sea un asta delgada; detrás no', () => {
  const cara = { x0: -0.1, x1: 0.1, y0: 0.3, y1: 0.5, d: 6 };
  assert.equal(E.tapaCara(cara, { x0: -0.01, x1: 0.01, y0: 0, y1: 0.6, d: 5.5 }), true); // la banderita sobre Don Beto
  assert.equal(E.tapaCara(cara, { x0: -0.01, x1: 0.01, y0: 0, y1: 0.6, d: 6.5 }), false); // detrás de él
  assert.equal(E.tapaCara(cara, { x0: 0.2, x1: 0.4, y0: 0, y1: 0.6, d: 5 }), false); // a un lado
  assert.equal(E.tapaCara(cara, { x0: -0.1, x1: 0.1, y0: 0.0, y1: 0.302, d: 5 }), false); // apenas roza la barbilla
});
