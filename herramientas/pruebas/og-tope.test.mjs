// Núcleo r10: el Chrome de la imagen para compartir (armar_pagina, og.png) tiene su propio tope, se cierra siempre y,
// si se pasa del tope, se intenta una vez más con un Chrome nuevo. Si vuelve a fallar, la salida lo dice en "aviso".
// El 11-dic este paso se trabó dos veces (entregas/nucleo-r9.md, sección 6).
// El Chrome de aquí es falso (CUADRILLA_CHROME): anota su pid y se queda dormido sin contestar nunca a Playwright.
// No abre ningún Chrome de verdad.   node --test pruebas/og-tope.test.mjs   (dentro de herramientas/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = JSON.parse(readFileSync(join(RAIZ, 'pruebas', 'demo-tamales.json'), 'utf8'));
const VIGILANTE_MS = 25000; // sin tope propio, la herramienta esperaría 180 s a Chrome: la prueba la corta antes y falla

const vivo = (pid) => {
  try { process.kill(pid, 0); } catch { return false; }
  const estado = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
  return Boolean(estado) && !estado.startsWith('Z');
};

test('og.png: con un Chrome que no responde, dos intentos con su tope, ningún Chrome vivo al final y un aviso claro', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'og-tope-'));
  const pids = join(tmp, 'pids');
  mkdirSync(pids);
  const falso = join(tmp, 'chrome-falso');
  writeFileSync(falso, '#!/bin/sh\necho > "$PRUEBA_PIDS/$$"\nexec sleep 600\n');
  chmodSync(falso, 0o755);
  const carpeta = join(tmp, 'sitio');
  const env = { ...process.env, CUADRILLA_CHROME: falso, CUADRILLA_TOPE_OG_MS: '1500', PRUEBA_PIDS: pids };
  delete env.CUADRILLA_RAIZ_ARCHIVOS;
  const inicio = Date.now();
  try {
    const r = await new Promise((ok) => {
      const p = spawn(process.execPath, [join(RAIZ, 'armar_pagina', 'index.mjs')], { stdio: ['pipe', 'pipe', 'inherit'], env });
      let salida = '';
      p.stdout.on('data', (d) => (salida += d));
      const vigilante = setTimeout(() => { p.kill('SIGKILL'); ok({ trabada: true }); }, VIGILANTE_MS);
      p.on('close', (codigo) => { clearTimeout(vigilante); ok({ codigo, salida }); });
      p.stdin.end(JSON.stringify({ negocio: DEMO.negocio || DEMO, carpeta_salida: carpeta }));
    });
    const segundos = (Date.now() - inicio) / 1000;
    assert.ok(!r.trabada, `armar_pagina se trabó más de ${VIGILANTE_MS / 1000} s con un Chrome que no responde`);
    assert.equal(r.codigo, 0, r.salida);
    const json = JSON.parse(r.salida);
    assert.match(json.aviso || '', /^No pude hacer la imagen para compartir \(og\.png\): Chrome no respondió en 1\.5 s, dos veces\./);
    assert.ok(segundos < 15, `tardó ${segundos} s`);
    // Un Chrome nuevo en el segundo intento, y ninguno sigue vivo cuando la herramienta termina.
    const lanzados = readdirSync(pids).map(Number);
    assert.equal(lanzados.length, 2, `Chromes lanzados: ${lanzados.join(', ')}`);
    const fin = Date.now() + 3000;
    while (lanzados.some(vivo) && Date.now() < fin) await new Promise((s) => setTimeout(s, 100));
    assert.deepEqual(lanzados.filter(vivo), [], 'Chromes que siguen vivos');
    // No se esconde: la página está, sin og.png, y sigue pidiéndola, así que comprobar marca la vista previa en fallo.
    assert.ok(existsSync(join(carpeta, 'index.html')));
    assert.ok(!existsSync(join(carpeta, 'og.png')));
    assert.ok(!json.archivos.includes('og.png'));
    assert.match(readFileSync(join(carpeta, 'index.html'), 'utf8'), /<meta property="og:image" content="og\.png">/);
  } finally {
    for (const n of existsSync(pids) ? readdirSync(pids) : []) { try { process.kill(Number(n), 'SIGKILL'); } catch { /* ya no está */ } }
    rmSync(tmp, { recursive: true, force: true });
  }
});
