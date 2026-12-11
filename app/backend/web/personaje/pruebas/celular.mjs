// Pruebas a 390 px (el video final se graba en tamaño celular), con veredicto y una secuencia de capturas:
// 1) en el reparto la cámara se acerca a quien recibe cada nota, en orden (página, cartel, posts);
// 2) Don Beto se ve entero en todo su camino al sellar: ninguna muñeca más cercana lo tapa;
// 3) en TODO el recorrido (r5) ninguna figura en cuadro tiene la cabeza cortada por la orilla y ninguna
//    pieza ni utilería queda sobre una cara (reglas cabezaCortada y tapaCara de escena.js, vía _sonda()).
// Uso: node pruebas/celular.mjs <url-base-de-personaje/> <carpeta-salida> [<url-base-2/> <carpeta-2> ...]
// Con varias parejas las corre en el mismo Chrome, una tras otra (p. ej. antes y después de un cambio).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const parejas = [];
for (let i = 2; i + 1 < process.argv.length; i += 2) parejas.push([process.argv[i], process.argv[i + 1]]);
const TAPADO_MAX = 0.1; // parte de su silueta que puede quedar detrás de otra muñeca
const nav = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu'] });
const sonda = (pg) => pg.evaluate(() => Object.assign({ linea: document.querySelector('.cp-linea').textContent }, CuadrillaPersonaje._sonda()));

async function correr(base, salida) {
  fs.mkdirSync(salida, { recursive: true });
  const fallas = [];
  const r = {};
  async function pagina() {
    const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const pg = await ctx.newPage();
    const errores = [];
    pg.on('pageerror', (e) => errores.push(String(e)));
    return { ctx, pg, errores };
  }
  // r5: lo que la sonda marque en cualquier muestra queda anotado, con una captura de la primera vez
  const encuadre = { muestras: 0, conFalla: 0, cortadas: {}, tapadas: {}, ejemplos: [] };
  async function vigilar(pg, s, tramo, t) {
    encuadre.muestras++;
    // r6: una cabeza cortada mientras la cámara va de un encuadre a otro se cuenta aparte y no es falla;
    // con la cámara asentada sí. Lo que tapa una cara cuenta siempre.
    if (s.mueve) {
      encuadre.enMovimiento = encuadre.enMovimiento || { muestras: 0, cortadas: {} };
      encuadre.enMovimiento.muestras++;
      s.cortadas.forEach((k) => { encuadre.enMovimiento.cortadas[k] = (encuadre.enMovimiento.cortadas[k] || 0) + 1; });
    }
    const claves = [...(s.mueve ? [] : [...s.cortadas.map((k) => 'cortada:' + k), ...(s.fuera || []).map((k) => 'fuera:' + k)]), ...s.tapadas.map((x) => `cara:${x.quien}<-${x.cosa}`)];
    if (!claves.length) return;
    encuadre.conFalla++;
    for (const c of claves) {
      const bolsa = /^(cortada|fuera):/.test(c) ? encuadre.cortadas : encuadre.tapadas;
      if (!bolsa[c]) {
        bolsa[c] = 0;
        const archivo = `falla-${Object.keys(encuadre.cortadas).length + Object.keys(encuadre.tapadas).length}-${c.replace(/[^a-z]+/gi, '-')}.png`;
        encuadre.ejemplos.push({ clave: c, tramo, t, linea: s.linea, foco: s.foco, captura: archivo });
        await pg.locator('.cp-escena').screenshot({ path: path.join(salida, archivo) });
      }
      bolsa[c]++;
    }
  }
  { // 1) reparto: el encargo desde el principio, como lo ve la persona
    const { ctx, pg, errores } = await pagina();
    await pg.goto(base + 'demo.html?caso=preguntas');
    const muestras = []; let previo = '', n = 0; const placasReparto = {};
    const t0 = Date.now();
    while (Date.now() - t0 < 16000) {
      const s = await sonda(pg).catch(() => null);
      if (s && s.foco) {
        s.t = Date.now() - t0; muestras.push(s);
        await vigilar(pg, s, 'reparto', s.t);
        // r8: en el acercamiento, con la cámara asentada, ni la plaquita de Chuy ni la de quien recibe quedan tapadas
        if (/^jefe\+/.test(s.foco)) { // r9: con la cámara en movimiento, se mide donde va a quedar (placasDestino)
          const p = s.foco.replace('jefe+', '');
          ((s.mueve ? s.placasDestino : s.placas) || []).filter((t) => t.quien === 'jefe' || t.quien === p).forEach((t) => {
            const c = `plaquita de ${t.quien} tapada por ${t.cosa}`;
            if (!placasReparto[c]) pg.locator('.cp-escena').screenshot({ path: path.join(salida, `falla-placa-${t.quien}.png`) }).catch(() => {});
            placasReparto[c] = (placasReparto[c] || 0) + 1;
          });
        }
        if (s.foco !== previo && /^jefe\+/.test(s.foco)) { await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `reparto-${++n}-${s.foco.replace('jefe+', '')}.png`) }); }
        previo = s.foco;
        if (/se ponen? a trabajar/.test(s.linea)) break;
      }
      await pg.waitForTimeout(60);
    }
    const general = Math.max(...muestras.filter((s) => s.foco === 'general').map((s) => s.d));
    const orden = [];
    muestras.forEach((s) => { const p = s.foco.replace('jefe+', ''); if (/^jefe\+/.test(s.foco) && orden[orden.length - 1] !== p) orden.push(p); });
    const cerca = {};
    ['pagina', 'cartel', 'posts'].forEach((p) => {
      cerca[p] = muestras.some((s) => s.foco === 'jefe+' + p && Math.abs(s.centro[p]) < 0.8 && s.d < general * 0.9);
    });
    r.reparto = { orden, cerca, distanciaGeneral: general, muestras: muestras.length, placas: placasReparto, errores };
    Object.entries(placasReparto).forEach(([c, k]) => fallas.push(`reparto: ${c} en ${k} muestras`));
    if (orden.join() !== 'pagina,cartel,posts') fallas.push('reparto: orden de la cámara ' + (orden.join() || 'ninguno'));
    Object.entries(cerca).forEach(([p, ok]) => { if (!ok) fallas.push('reparto: la cámara no se acercó a ' + p); });
    await ctx.close();
  }
  { // 2) Don Beto sella las tres piezas (montada justo en ese paso del rastro)
    const { ctx, pg, errores } = await pagina();
    await pg.goto(base + 'demo.html?caso=preguntas&hasta=17');
    let peor = { parte: 0 }, n = 0, ultima = 0, vistas = 0, asentadas = 0; const sello = { fuera: {}, corrida: 0 };
    const t0 = Date.now();
    while (Date.now() - t0 < 9000) {
      const s = await sonda(pg).catch(() => null);
      if (s && s.foco && /sello de «Revisado»/.test(s.linea)) {
        vistas++;
        await vigilar(pg, s, 'sellar', Date.now() - t0);
        if (s.tapado.parte > peor.parte) peor = Object.assign({ t: Date.now() - t0, foco: s.foco }, s.tapado);
        // r8: con la cámara asentada, toda la cuadrilla entera en cuadro y sin mesa vacía de un solo lado
        if (!s.mueve) {
          asentadas++;
          s.cuerposFuera.forEach((k) => { sello.fuera[k] = (sello.fuera[k] || 0) + 1; });
          const corrida = (s.mesa.x1 < 0.9 && s.mesa.x0 < -1) || (s.mesa.x0 > -0.9 && s.mesa.x1 > 1);
          if (corrida) { sello.corrida++; sello.mesa = s.mesa; }
        }
        if (Date.now() - ultima > 650) { ultima = Date.now(); await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `don-beto-${String(++n).padStart(2, '0')}.png`) }); }
      }
      await pg.waitForTimeout(60);
    }
    r.donBeto = { peor, muestras: vistas, capturas: n, asentadas, sello, errores };
    if (!asentadas) fallas.push('donBeto: la cámara nunca se asentó al sellar');
    Object.entries(sello.fuera).forEach(([k, c]) => fallas.push(`sellar: ${k} no queda entero en cuadro en ${c} muestras`));
    if (sello.corrida) fallas.push(`sellar: el cuadro se corre y sobra mesa de un lado en ${sello.corrida} muestras (${JSON.stringify(sello.mesa)})`);
    if (!vistas) fallas.push('donBeto: no llegó el paso de sellar');
    if (peor.parte > TAPADO_MAX) fallas.push(`donBeto: ${peor.quien} le tapa ${Math.round(peor.parte * 100)} %`);
    await ctx.close();
  }
  // 3) el recorrido entero, a doble velocidad: el encargo con preguntas y el que tiene una devolución
  const letrero = { muestras: 0, fuera: 0, capturas: 0, ultima: 0, ejemplo: null };
  for (const caso of ['preguntas', 'devolucion']) {
    const { ctx, pg, errores } = await pagina();
    await pg.goto(base + `demo.html?caso=${caso}&vel=2`);
    const t0 = Date.now(); let n = 0, ultima = 0, fin = false;
    while (Date.now() - t0 < 75000) {
      const s = await sonda(pg).catch(() => null);
      if (s && s.foco) {
        await vigilar(pg, s, caso, Date.now() - t0);
        // r10 (N10): con alguien trabajando y la cámara asentada, la tabla del nombre se ve entera
        if (s.trabajan && s.trabajan.length && !s.mueve && s.letreroFuera !== null) {
          letrero.muestras++;
          if (s.letreroFuera) {
            if (!letrero.fuera) await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `falla-letrero-${caso}.png`) });
            letrero.fuera++; letrero.ejemplo = letrero.ejemplo || { caso, linea: s.linea, foco: s.foco };
          } else if (letrero.capturas < 4 && Date.now() - letrero.ultima > 1500) {
            letrero.capturas++; letrero.ultima = Date.now();
            await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `trabaja-390-${caso}-${letrero.capturas}.png`) });
          }
        }
        if (Date.now() - ultima > 4000) { ultima = Date.now(); await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `recorrido-${caso}-${String(++n).padStart(2, '0')}.png`) }); }
        if (/^¡Listo!/.test(s.linea)) { if (fin) break; fin = true; await pg.waitForTimeout(1500); continue; }
      }
      await pg.waitForTimeout(90);
    }
    r['recorrido-' + caso] = { llegoAlFinal: fin, ms: Date.now() - t0, errores };
    if (!fin) fallas.push(`recorrido ${caso}: no llegó a «¡Listo!»`);
    await ctx.close();
  }
  r.encuadre = encuadre;
  r.letrero390 = { muestras: letrero.muestras, fuera: letrero.fuera, ejemplo: letrero.ejemplo };
  if (!letrero.muestras) fallas.push('letrero 390: ninguna muestra con alguien trabajando y la tabla puesta');
  if (letrero.fuera) fallas.push(`letrero 390: la tabla del nombre sale cortada en ${letrero.fuera} de ${letrero.muestras} muestras de trabajo`);
  { // control a 1280 px (sin veredicto): el reparto y el sellado en escritorio
    const ctx = await nav.newContext({ viewport: { width: 1280, height: 760 } }); const pg = await ctx.newPage();
    await pg.goto(base + "demo.html?caso=preguntas&hasta=3"); await pg.waitForFunction(() => /reparte/.test(document.querySelector(".cp-linea").textContent), null, { timeout: 15000 }).catch(() => {});
    await pg.waitForTimeout(900); await pg.screenshot({ path: path.join(salida, "control-1280-reparto.png") });
    { // r8, con veredicto: la nota de Lupe ya posada a 1280 no tapa su plaquita
      let s = null; const t0 = Date.now();
      while (Date.now() - t0 < 8000) { s = await sonda(pg).catch(() => null); if (s && !s.mueve && !/reparte/.test(s.linea)) break; if (s && !s.mueve && Date.now() - t0 > 3500) break; await pg.waitForTimeout(120); }
      await pg.screenshot({ path: path.join(salida, 'nota-lupe-posada-1280.png') });
      const tapa = s ? s.placas.filter((t) => t.quien === 'pagina' && /^nota:/.test(t.cosa)) : null;
      r.notaLupe1280 = { linea: s && s.linea, mueve: s && s.mueve, placas: s && s.placas };
      if (!s) fallas.push('1280: sin sonda para la nota de Lupe');
      else if (tapa.length) fallas.push('1280: la nota posada tapa la plaquita de Lupe');
    }
    await pg.goto(base + "demo.html?caso=preguntas&hasta=18"); await pg.waitForTimeout(1200); await pg.screenshot({ path: path.join(salida, "control-1280-sellado.png") });
    // r7 (r8 A-F1), con veredicto: a 1280, en la demo y en una caja como la de la App (más angosta, 16:9),
    // quien trabaja queda entero en cuadro con la cámara asentada, en todo el recorrido.
    for (const [nombre, estilo] of [['demo', ''], ['caja-app', '.cp { max-width: 760px; }'], ['caja-app-604', '.cp { max-width: 604px; }']]) {
      await pg.goto(base + 'demo.html?caso=devolucion&vel=2');
      if (estilo) await pg.addStyleTag({ content: estilo });
      const t0 = Date.now(); let fin = false, n = 0; const fuera = {}; const tabla = { muestras: 0, fuera: 0 };
      while (Date.now() - t0 < 75000) {
        const s = await sonda(pg).catch(() => null);
        if (s && !s.mueve) (s.fuera || []).forEach((k) => {
          if (!fuera[k]) pg.locator('.cp-escena').screenshot({ path: path.join(salida, `fuera-1280-${nombre}-${k}.png`) }).catch(() => {});
          fuera[k] = (fuera[k] || 0) + 1;
        });
        if (s && !s.mueve && s.trabajan && s.trabajan.length && s.letreroFuera !== null) { tabla.muestras++; if (s.letreroFuera) tabla.fuera++; } // r10
        if (s && s.trabajan && s.trabajan.length && n < 3 && !s.mueve) { n++; await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `trabaja-1280-${nombre}-${n}.png`) }); await pg.waitForTimeout(1500); }
        if (s && /^¡Listo!/.test(s.linea)) { fin = true; break; }
        await pg.waitForTimeout(90);
      }
      r['trabaja-1280-' + nombre] = { fuera, tabla, llegoAlFinal: fin };
      if (tabla.fuera) fallas.push(`1280 ${nombre}: la tabla del nombre sale cortada en ${tabla.fuera} de ${tabla.muestras} muestras de trabajo`);
      if (!fin) fallas.push(`1280 ${nombre}: no llegó a «¡Listo!»`);
      Object.entries(fuera).forEach(([k, c]) => fallas.push(`1280 ${nombre}: ${k} trabaja fuera del cuadro en ${c} muestras`));
    }
    // r8, con veredicto: a 1280, en la devolución, nadie tapa a Don Beto más de 10 % y el «No pasa» se ve
    // del tamaño de los «Revisado» (en la demo y en la caja de la App, que mide unos 604 px)
    for (const [nombre, estilo, ancho] of [['demo', '', 1280], ['caja-app', '.cp { max-width: 604px; }', 1280], ['demo-1440', '', 1440], ['demo-1920', '', 1920]]) {
      await pg.setViewportSize({ width: ancho, height: ancho === 1280 ? 760 : 1000 }); await pg.goto(base + 'demo.html?caso=devolucion');
      if (estilo) await pg.addStyleTag({ content: estilo });
      const t0 = Date.now(); let peor = { parte: 0 }, n = 0, vio = false; const px = { revisado: 0, no_pasa: 0 };
      while (Date.now() - t0 < 70000) {
        const s = await sonda(pg).catch(() => null);
        if (s && !s.mueve) Object.values(s.sellos || {}).forEach((x) => { px[x.tipo] = Math.max(px[x.tipo], x.px); });
        if (s && /le devuelve|Marca «No pasa»/.test(s.linea)) {
          vio = true;
          if (!s.mueve && s.tapado.parte > peor.parte) peor = Object.assign({ foco: s.foco }, s.tapado);
          if (n < 2 && !s.mueve) { n++; await pg.locator('.cp-escena').screenshot({ path: path.join(salida, `devolucion-1280-${nombre}-${n}.png`) }); await pg.waitForTimeout(700); }
        } else if (vio && s && !/le devuelve|Marca «No pasa»/.test(s.linea)) break;
        await pg.waitForTimeout(90);
      }
      r['devolucion-1280-' + nombre] = { peor, px, vio };
      if (!vio) fallas.push(`1280 ${nombre}: no llegó la devolución`);
      if (peor.parte > TAPADO_MAX) fallas.push(`1280 ${nombre}: en la devolución ${peor.quien} le tapa ${Math.round(peor.parte * 100)} % a Don Beto`);
      if (px.revisado && px.no_pasa < 0.85 * px.revisado) fallas.push(`1280 ${nombre}: «No pasa» mide ${px.no_pasa} px y «Revisado» ${px.revisado} px`);
      if (!px.no_pasa) fallas.push(`1280 ${nombre}: no se vio el «No pasa»`);
    }
    await ctx.close();
  }
  Object.entries(encuadre.cortadas).forEach(([c, n]) => fallas.push(`encuadre: ${c} en ${n} muestras`));
  Object.entries(encuadre.tapadas).forEach(([c, n]) => fallas.push(`encuadre: ${c} en ${n} muestras`));
  return { r, fallas };
}

let todoBien = true;
try {
  for (const [base, salida] of parejas) {
    const { r, fallas } = await correr(base, salida);
    fs.writeFileSync(path.join(salida, 'informe.json'), JSON.stringify(r, null, 1));
    console.log(`== ${base}`);
    console.log(JSON.stringify({ reparto: r.reparto && { orden: r.reparto.orden, cerca: r.reparto.cerca }, donBeto: r.donBeto && r.donBeto.peor, encuadre: { muestras: r.encuadre.muestras, conFalla: r.encuadre.conFalla, cortadas: r.encuadre.cortadas, tapadas: r.encuadre.tapadas, enMovimiento: r.encuadre.enMovimiento } }));
    if (fallas.length) { todoBien = false; console.log('FALLA: ' + fallas.join(' | ')); } else console.log('OK: celular con veredicto en verde');
  }
} finally { await nav.close(); }
process.exit(todoBien ? 0 : 1);
