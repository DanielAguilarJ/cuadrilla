// Pruebas en el Chrome instalado (playwright-core, canal chrome) contra demo.html servida en local.
// Uso: node pruebas/navegador.mjs <url-base-de-personaje/> <carpeta-salida> [--quieta <ruta quieta.webp>]
// Revisa: montar dos veces, eventos raros y repetidos, llamadas antes de montar, sin WebGL, reducir
// movimiento, y mide cuadros por segundo con la CPU frenada 4x y el tiempo al primer cuadro.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [, , base, salida, bandera, rutaQuieta, anchoQuieta] = process.argv;
fs.mkdirSync(salida, { recursive: true });
const nav = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const r = {};
const fallas = [];
async function pagina(opc = {}) {
  const ctx = await nav.newContext({ viewport: opc.viewport || { width: 1280, height: 760 }, reducedMotion: opc.reducido ? 'reduce' : 'no-preference', colorScheme: opc.tema || 'light', deviceScaleFactor: opc.dsf || 1 });
  const pg = await ctx.newPage();
  const errores = [];
  pg.on('pageerror', (e) => errores.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errores.push(m.text()); });
  if (opc.cpu) { const cdp = await ctx.newCDPSession(pg); await cdp.send('Emulation.setCPUThrottlingRate', { rate: opc.cpu }); }
  return { ctx, pg, errores };
}
try {
  if (bandera === '--quieta') {
    // La imagen fija para cuando no hay WebGL: la cuadrilla montada, sin ningún evento, fondo transparente.
    const { ctx, pg } = await pagina({ viewport: { width: Number(anchoQuieta) || 1240, height: 760 }, dsf: Number(anchoQuieta) < 800 ? 2 : 1 });
    await pg.goto(base + 'demo.html?sin=1'); await pg.waitForTimeout(1800);
    await pg.addStyleTag({ content: 'html,body,main,.cp-escena{background:transparent!important}.cp-escena{border:0!important}' });
    await pg.waitForTimeout(200);
    const png = await pg.locator('.cp-escena').screenshot({ omitBackground: true });
    const webp = await pg.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.84).split(',')[1];
    }, png.toString('base64'));
    fs.writeFileSync(rutaQuieta, Buffer.from(webp, 'base64'));
    r.quieta = { bytes: fs.statSync(rutaQuieta).size };
    await ctx.close();
  } else {
    { // montar dos veces: queda una sola escena y un solo lienzo
      const { ctx, pg, errores } = await pagina();
      await pg.goto(base + 'demo.html?caso=preguntas&hasta=6&dosveces=1'); await pg.waitForTimeout(2500);
      r.dosVeces = await pg.evaluate(() => ({ raices: document.querySelectorAll('.cp').length, lienzos: document.querySelectorAll('canvas').length, montajes: CuadrillaPersonaje.medidas().montajes }));
      // y volver a montar en otro lugar: la escena se recompone sin repetir lo pasado
      r.remontar = await pg.evaluate(async () => {
        const otra = document.createElement('div'); document.querySelector('main').append(otra);
        const antes = CuadrillaPersonaje.medidas().acciones;
        CuadrillaPersonaje.montar(otra, {});
        await new Promise((ok) => setTimeout(ok, 1200));
        return { raices: document.querySelectorAll('.cp').length, lienzos: document.querySelectorAll('canvas').length, accionesAntes: antes, accionesDespues: CuadrillaPersonaje.medidas().acciones, linea: otra.querySelector('.cp-linea').textContent };
      });
      await pg.screenshot({ path: path.join(salida, 'prueba-remontar.png'), fullPage: true });
      r.dosVeces.errores = errores;
      await ctx.close();
    }
    { // eventos raros, repetidos y llamadas antes de montar
      const { ctx, pg, errores } = await pagina();
      await pg.goto(base + 'demo.html?sin=1'); await pg.waitForTimeout(1500);
      r.raros = await pg.evaluate(async () => {
        const P = CuadrillaPersonaje, out = {};
        out.nulo = P.evento(null); out.texto = P.evento('hola'); out.desconocido = P.evento({ tipo: 'algo_nuevo' });
        out.estadoRaro = P.evento({ encargo: { id: 'q1', estado: 'otro_estado', tareas: [] } });
        out.estadoMalo = P.estado('bailando'); out.fichaMala = P.ficha(null);
        const snap = { encargo: { id: 'q1', estado: 'trabajando', tareas: [] }, rastro: { id: 'q1', historial: [{ estado: 'trabajando', cuando: '2026-12-11T06:00:00Z' }], herramientas: [{ n: 1, rol: 'trabajador', tarea: 'cartel', herramienta: 'cuadrilla_cartel_qr', inicio: '2026-12-11T06:00:01Z', resultado: 'ok' }] } };
        out.primera = P.evento(snap); out.repetida1 = P.evento(snap); out.repetida2 = P.evento(JSON.parse(JSON.stringify(snap)));
        out.listo1 = P.estado('listo'); out.listo2 = P.estado('listo');
        await new Promise((ok) => setTimeout(ok, 6000));
        out.medidas = P.medidas();
        out.linea = document.querySelector('.cp-linea').textContent;
        return out;
      });
      r.raros.errores = errores;
      // un negocio de citas: el jefe se pone la gorra y anota el nombre; la ficha no se guarda
      r.citas = await pg.evaluate(async () => {
        const P = CuadrillaPersonaje;
        P.evento({ encargo: { id: 'c1', estado: 'planeando', tareas: [] } });
        P.evento({ encargo: { id: 'c1', estado: 'trabajando', tipo: 'servicio', tareas: [] } });
        P.ficha({ nombre: 'Estética Lupita', tipo: 'servicio', productos: [{ nombre: 'Corte', precio: '$150' }, { nombre: 'Tinte', precio: '$480' }], whatsapp: '5500000000' });
        await new Promise((ok) => setTimeout(ok, 6000));
        const m = P.medidas();
        return { prenda: m.prenda, letrero: m.letrero, linea: document.querySelector('.cp-linea').textContent, guardaWhatsapp: JSON.stringify(localStorage).includes('5500000000'), guardaNegocio: JSON.stringify(localStorage).includes('Lupita') };
      });
      await pg.screenshot({ path: path.join(salida, 'citas-1280-claro.png') });
      await ctx.close();
    }
    { // los avisos sueltos de la App (cuadrilla.js) y estado() juntos: cada cosa actúa una vez, en orden
      const { ctx, pg, errores } = await pagina();
      await pg.goto(base + 'demo.html?sin=1'); await pg.waitForTimeout(1500);
      r.avisosApp = await pg.evaluate(async () => {
        const P = CuadrillaPersonaje, espera = (n) => new Promise((ok) => setTimeout(ok, n));
        const sondeo = (avisos, estado) => { avisos.forEach((a) => P.evento(a)); P.estado(estado); };
        const antes = P.medidas().acciones;
        sondeo([{ tipo: 'encargo', estado: 'planeando' }], 'esperando');
        // la App manda primero el estado y luego el paso que lo causó: el módulo los reordena
        sondeo([{ tipo: 'encargo', estado: 'trabajando' }, { tipo: 'tarea', id: 'pagina', rol: 'pagina', estado: 'trabajando' }, { tipo: 'paso', tarea: 'jefe', rol: 'jefe', hecho: 'Repartió el trabajo', resultado: 'ok' }], 'esperando');
        await espera(50);
        sondeo([{ tipo: 'paso', tarea: 'pagina', rol: 'pagina', hecho: 'Armó tu página', resultado: 'ok' }], 'esperando');
        sondeo([{ tipo: 'encargo', estado: 'listo' }], 'listo');
        P.estado('listo');
        await espera(9000);
        return { acciones: P.medidas().acciones - antes, linea: document.querySelector('.cp-linea').textContent, error: P.medidas().error };
      });
      r.avisosApp.errores = errores;
      await ctx.close();
    }
    { // r3 (ensayo-personaje.md, falla 4): montada a mitad, la ficha que llega después del reparto no tapa lo de ahora
      const { ctx, pg, errores } = await pagina();
      await pg.goto(base + 'demo.html?caso=devolucion&hasta=13'); await pg.waitForTimeout(1500); // antes del siguiente momento del rastro (2,3 s)
      r.fichaTarde = await pg.evaluate(() => ({ linea: document.querySelector('.cp-linea').textContent, letrero: CuadrillaPersonaje.medidas().letrero, enCola: CuadrillaPersonaje.medidas().enCola }));
      r.fichaTarde.errores = errores;
      await pg.screenshot({ path: path.join(salida, 'ficha-tarde-1280-claro.png') });
      await ctx.close();
      // y en el camino normal (la ficha llega con el reparto en curso), el jefe sí anota en su libreta
      const n = await pagina();
      await n.pg.goto(base + 'demo.html?caso=preguntas&hasta=4'); await n.pg.waitForTimeout(1500);
      r.fichaATiempo = await n.pg.evaluate(() => ({ linea: document.querySelector('.cp-linea').textContent, letrero: CuadrillaPersonaje.medidas().letrero }));
      r.fichaATiempo.errores = n.errores;
      // veredicto: con el arreglo la línea sigue en la devolución; sin él decía «Chuy anotó tu negocio…»
      if (!(/^Don Beto le devuelve tu cartel/.test(r.fichaTarde.linea) && r.fichaTarde.letrero === 'Tamales Doña Chayo')) fallas.push('fichaTarde: ' + r.fichaTarde.linea);
      if (!/^Chuy anotó tu negocio/.test(r.fichaATiempo.linea)) fallas.push('fichaATiempo: ' + r.fichaATiempo.linea);
      await n.ctx.close();
      // montada con el encargo ya entregado: el guion da solo el final (sin reparto) y la ficha tampoco se actúa
      const f = await pagina();
      await f.pg.goto(base + 'demo.html?caso=preguntas&hasta=99'); await f.pg.waitForTimeout(3000);
      r.fichaAlFinal = await f.pg.evaluate(() => ({ linea: document.querySelector('.cp-linea').textContent, letrero: CuadrillaPersonaje.medidas().letrero }));
      r.fichaAlFinal.errores = f.errores;
      if (/anotó tu negocio/.test(r.fichaAlFinal.linea) || r.fichaAlFinal.letrero !== 'Tamales Doña Chayo') fallas.push('fichaAlFinal: ' + r.fichaAlFinal.linea);
      await f.ctx.close();
    }
    for (const [nombre, vp] of [['r7-1280', { width: 1280, height: 760 }], ['r7-390', { width: 390, height: 844 }]]) { // r7: c1, c2 y c4
      const { ctx, pg, errores } = await pagina({ viewport: vp });
      await pg.goto(base + 'demo.html?caso=preguntas&hasta=4'); await pg.waitForTimeout(3300); // repartido y antes de que Lupe empiece
      const m = await pg.evaluate(() => CuadrillaPersonaje.medidas());
      r[nombre] = { notas: m.notas, selloPaginaDelante: m.selloPaginaDelante, placa: m.placa, modo: m.modo, errores };
      const colores = { pagina: '#3C7A4A', cartel: '#B0302A', posts: '#D23A78' };
      (m.notas || []).forEach((n) => {
        if (n.ancho < 0.55) fallas.push(`${nombre}: la nota de ${n.pieza} mide ${n.ancho}`);
        if (n.color !== colores[n.pieza]) fallas.push(`${nombre}: la nota de ${n.pieza} es ${n.color}`);
      });
      if (!m.selloPaginaDelante) fallas.push(`${nombre}: el sello de la página queda detrás`);
      const placa = nombre === 'r7-1280' ? 1.4 : 1;
      if (m.placa !== placa) fallas.push(`${nombre}: plaquita ${m.placa}, se esperaba ${placa}`);
      await pg.screenshot({ path: path.join(salida, `${nombre}-reparto.png`) });
      await ctx.close();
    }
    { // un fallo sin cuota: pausa, no fracaso
      const { ctx, pg, errores } = await pagina({ viewport: { width: 390, height: 844 } });
      await pg.goto(base + 'demo.html?sin=1'); await pg.waitForTimeout(1500);
      r.sinCuota = await pg.evaluate(async () => {
        const P = CuadrillaPersonaje;
        P.evento({ encargo: { id: 'k1', estado: 'planeando', tareas: [] } });
        P.evento({ encargo: { id: 'k1', estado: 'fallo', rechazado: false, sin_cuota: true, tareas: [{ id: 'jefe', rol: 'jefe', estado: 'fallo', detalle: 'Cuadrilla se quedó sin turnos de Kiro por ahora. Tu encargo está bien: vuelve a intentarlo en un rato.' }] } });
        P.estado('error');
        await new Promise((ok) => setTimeout(ok, 5000));
        return { linea: document.querySelector('.cp-linea').textContent, acciones: P.medidas().acciones };
      });
      r.sinCuota.errores = errores;
      await pg.screenshot({ path: path.join(salida, 'sin-cuota-390-claro.png') });
      await ctx.close();
      const s = await pagina();
      await s.pg.goto(base + 'demo.html?sin=1&montar=0');
      r.antesDeMontar = await s.pg.evaluate(() => { const P = CuadrillaPersonaje; P.desmontar(); return { evento: P.evento({ encargo: { id: 'w', estado: 'recibido', tareas: [] } }), ficha: P.ficha({ nombre: 'Prueba', tipo: 'servicio', productos: [] }), estado: P.estado('pregunta'), vestidor: typeof P.abrirVestidor }; });
      await s.ctx.close();
    }
    { // sin WebGL: imagen fija y la misma línea
      const { ctx, pg, errores } = await pagina({ viewport: { width: 390, height: 844 } });
      await pg.goto(base + 'demo.html?caso=preguntas&hasta=12&sinwebgl=1'); await pg.waitForTimeout(2500);
      r.sinWebgl = await pg.evaluate(() => ({ quieta: !!document.querySelector('.cp-quieta'), lienzos: document.querySelectorAll('canvas.cp-lienzo').length, linea: document.querySelector('.cp-linea').textContent, webgl: CuadrillaPersonaje.medidas().webgl }));
      r.sinWebgl.errores = errores;
      await pg.screenshot({ path: path.join(salida, 'sin-webgl-390.png') });
      await ctx.close();
    }
    { // reducir movimiento: la pose llega de una vez
      const { ctx, pg, errores } = await pagina({ reducido: true });
      await pg.goto(base + 'demo.html?caso=devolucion&hasta=12'); await pg.waitForTimeout(500);
      await pg.screenshot({ path: path.join(salida, 'reducido-1280-claro.png') });
      r.reducido = await pg.evaluate(() => ({ linea: document.querySelector('.cp-linea').textContent, m: CuadrillaPersonaje.medidas() }));
      r.reducido.errores = errores;
      await ctx.close();
    }
    for (const [nombre, vp] of [['fps4x-1280', { width: 1280, height: 760 }], ['fps4x-390', { width: 390, height: 844 }]]) { // CPU frenada 4x, encargo completo a doble velocidad
      const { ctx, pg, errores } = await pagina({ cpu: 4, viewport: vp });
      const t0 = Date.now();
      await pg.goto(base + 'demo.html?caso=preguntas&vel=2', { waitUntil: 'load' });
      const carga = Date.now() - t0;
      await pg.waitForTimeout(40000);
      r[nombre] = await pg.evaluate(() => CuadrillaPersonaje.medidas());
      r[nombre].cargaPaginaMs = carga; r[nombre].errores = errores;
      await ctx.close();
    }
  }
} finally { await nav.close(); }
fs.writeFileSync(path.join(salida, 'navegador.json'), JSON.stringify(r, null, 1));
console.log(JSON.stringify(r, null, 1));
if (fallas.length) { console.error('FALLA: ' + fallas.join(' | ')); process.exitCode = 1; } else console.error('OK: pruebas con veredicto en verde');
