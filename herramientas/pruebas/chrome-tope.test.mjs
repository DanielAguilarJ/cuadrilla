// Páginas r6 (entregas/nucleo-r12.md): posts y cartel_qr tienen el mismo tope por paso que armar_pagina tiene desde
// r10. Con un Chrome que no responde, cada paso se corta a tiempo, se intenta una vez más con un Chrome nuevo, ninguno
// queda vivo y la herramienta falla con un error claro en vez de colgar el encargo (o la suite, como a las 16:52).
// El Chrome de aquí es falso (CUADRILLA_CHROME): anota su pid y se queda dormido. No abre ningún Chrome de verdad.
//   node --test pruebas/chrome-tope.test.mjs   (dentro de herramientas/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = JSON.parse(readFileSync(join(RAIZ, 'pruebas', 'demo-tamales.json'), 'utf8'));
const VIGILANTE_MS = 25000; // sin tope por paso, la herramienta esperaría 180 s a Chrome: la prueba la corta antes y falla

const vivo = (pid) => {
  try { process.kill(pid, 0); } catch { return false; }
  const estado = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
  return Boolean(estado) && !estado.startsWith('Z');
};

const url = 'https://cuadrilla-demo.pages.dev/';
const casos = [
  ['posts', (tmp) => ({ negocio: DEMO, url, carpeta_salida: join(tmp, 'posts'), cantidad: 3 }), /^Los posts: Chrome no respondió en 1\.5 s, dos veces\./],
  ['cartel_qr', (tmp) => ({ negocio: DEMO, url, ruta_pdf: join(tmp, 'cartel', 'cartel.pdf') }), /^El cartel: Chrome no respondió en 1\.5 s, dos veces\./],
];

for (const [herramienta, entrada, error] of casos) {
  test(`${herramienta}: con un Chrome que no responde, dos intentos con su tope, ningún Chrome vivo y un error claro`, async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'chrome-tope-'));
    const pids = join(tmp, 'pids');
    mkdirSync(pids);
    const falso = join(tmp, 'chrome-falso');
    writeFileSync(falso, '#!/bin/sh\necho > "$PRUEBA_PIDS/$$"\nexec sleep 600\n');
    chmodSync(falso, 0o755);
    const env = { ...process.env, CUADRILLA_CHROME: falso, CUADRILLA_TOPE_CHROME_MS: '1500', PRUEBA_PIDS: pids };
    delete env.CUADRILLA_RAIZ_ARCHIVOS;
    const inicio = Date.now();
    try {
      const r = await new Promise((ok) => {
        const p = spawn(process.execPath, [join(RAIZ, herramienta, 'index.mjs')], { stdio: ['pipe', 'pipe', 'inherit'], env });
        let salida = '';
        p.stdout.on('data', (d) => (salida += d));
        const vigilante = setTimeout(() => { p.kill('SIGKILL'); ok({ trabada: true }); }, VIGILANTE_MS);
        p.on('close', (codigo) => { clearTimeout(vigilante); ok({ codigo, salida }); });
        p.stdin.end(JSON.stringify(entrada(tmp)));
      });
      const segundos = (Date.now() - inicio) / 1000;
      assert.ok(!r.trabada, `${herramienta} se trabó más de ${VIGILANTE_MS / 1000} s con un Chrome que no responde`);
      assert.equal(r.codigo, 1, r.salida);
      assert.match(JSON.parse(r.salida).error, error);
      assert.ok(segundos < 15, `tardó ${segundos} s`);
      const lanzados = readdirSync(pids).map(Number);
      assert.equal(lanzados.length, 2, `Chromes lanzados: ${lanzados.join(', ')}`);
      const fin = Date.now() + 3000;
      while (lanzados.some(vivo) && Date.now() < fin) await new Promise((s) => setTimeout(s, 100));
      assert.deepEqual(lanzados.filter(vivo), [], 'Chromes que siguen vivos');
    } finally {
      for (const n of existsSync(pids) ? readdirSync(pids) : []) { try { process.kill(Number(n), 'SIGKILL'); } catch { /* ya no está */ } }
      rmSync(tmp, { recursive: true, force: true });
    }
  });
}
