// Llama a wrangler (instalado dentro de herramientas/) sin imprimir credenciales.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { RAIZ } from './comun.mjs';

const BIN = join(RAIZ, 'node_modules', '.bin', 'wrangler');

function unaVez(args, tiempo) {
  return new Promise((resolver) => {
    execFile(BIN, args, {
      cwd: RAIZ,
      timeout: tiempo,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', FORCE_COLOR: '0', NO_COLOR: '1' },
    }, (err, stdout, stderr) => {
      resolver({ ok: !err, codigo: err?.code ?? 0, salida: String(stdout), errores: String(stderr) });
    });
  });
}

// Reintenta hasta 3 veces cuando el fallo es de red (DNS o conexión), que en esta Mac a veces es pasajero.
export async function wrangler(args, { tiempo = 180000 } = {}) {
  if (!existsSync(BIN)) throw new Error('Falta wrangler: corre "npm install" dentro de herramientas/.');
  let r;
  for (let intento = 1; intento <= 3; intento++) {
    r = await unaVez(args, tiempo);
    if (r.ok || !/internet connection|DNS|ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed/i.test(r.salida + r.errores)) break;
    await new Promise((s) => setTimeout(s, 4000 * intento));
  }
  return r;
}

// Recorta la salida para mensajes de error y tapa cualquier cosa con forma de token.
export function resumen(r) {
  return (r.errores + '\n' + r.salida)
    .replace(/[A-Za-z0-9_\-]{32,}/g, '[oculto]')
    .split('\n').map((l) => l.trim()).filter((l) => l && !/^[─┌└│├⛅]/.test(l)).slice(-6).join(' | ');
}

export async function exigirSesion() {
  const r = await wrangler(['whoami'], { tiempo: 60000 });
  const todo = r.salida + r.errores;
  if (!r.ok || /not authenticated|not logged in/i.test(todo)) {
    throw new Error('wrangler no tiene sesión de Cloudflare en esta Mac. Falta que la persona dueña de la cuenta corra "npx wrangler login" dentro de herramientas/ (permiso necesario: Cloudflare Pages, escritura).');
  }
  if (!/pages \(write\)/i.test(todo)) {
    throw new Error('La sesión de wrangler no tiene el permiso "pages (write)". Hay que volver a iniciar sesión con "npx wrangler login" y aceptar Cloudflare Pages.');
  }
}

export async function proyectos() {
  const r = await wrangler(['pages', 'project', 'list', '--json'], { tiempo: 60000 });
  if (!r.ok) throw new Error('No pude leer la lista de proyectos de Pages: ' + resumen(r));
  const inicio = r.salida.indexOf('[');
  try {
    return JSON.parse(r.salida.slice(inicio));
  } catch {
    throw new Error('wrangler devolvió una lista de proyectos que no entiendo.');
  }
}

// Busca un proyecto por nombre en la lista (el formato de wrangler usa "Project Name" y "Project Domains").
export function buscar(lista, nombre) {
  return lista.find((p) => (p['Project Name'] ?? p.name) === nombre) || null;
}

export function dominio(p, nombre) {
  const dom = String(p?.['Project Domains'] ?? p?.domains ?? '').split(/[,\s]+/).find((d) => d.endsWith('.pages.dev'));
  return dom || `${nombre}.pages.dev`;
}
