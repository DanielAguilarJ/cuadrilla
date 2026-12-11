// publicar_pagina: publica la carpeta en Cloudflare Pages (cuenta de esta Mac) con nombre cuadrilla-*.
// Entrada: {"carpeta", "nombre_sitio"}  Salida: {"url", "nombre_sitio", "url_despliegue"}
import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { correr, exigir, texto, nombreSitio, rutaLocal, leerArchivo, escribirArchivo } from '../lib/comun.mjs';
import { wrangler, resumen, exigirSesion, proyectos, buscar, dominio } from '../lib/wrangler.mjs';

// Un proyecto nuevo de Pages a veces responde 200 y luego 522 unos segundos: se exigen
// SEGUIDAS respuestas 200 seguidas para que el revisor no encuentre la página caída (núcleo r3, 19:10).
const SEGUIDAS = 3;

// Un nombre nuevo de pages.dev tarda unos segundos en existir en el DNS público. Si esta Mac lo pregunta
// antes, su resolvedor (el del módem) se queda con el «no existe» varios minutos y el revisor ve la página
// caída: el 10-dic a las 19:28, ENOTFOUND 3 minutos después de publicar, mientras 1.1.1.1 ya respondía.
// Por eso primero se pregunta al DNS público (DoH de Cloudflare, solo GET) y después aquí.
async function esperarDnsPublico(host, segundos) {
  const fin = Date.now() + segundos * 1000;
  while (Date.now() < fin) {
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
        { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (j.Status === 0 && (j.Answer || []).some((a) => a.type === 1)) return true;
    } catch {
      // red pasajera: se vuelve a intentar
    }
    await new Promise((s) => setTimeout(s, 2000));
  }
  return false;
}

async function esperar200(url, segundos) {
  const fin = Date.now() + segundos * 1000;
  let ultimo = 'sin respuesta';
  let seguidas = 0;
  while (Date.now() < fin) {
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10000), cache: 'no-store' });
      ultimo = `HTTP ${r.status}`;
      seguidas = r.status === 200 ? seguidas + 1 : 0;
      if (seguidas >= SEGUIDAS) return true;
    } catch (e) {
      ultimo = e.cause?.code || e.message;
      seguidas = 0;
    }
    await new Promise((s) => setTimeout(s, 3000));
  }
  throw new Error(`Publiqué, pero ${url} no respondió 200 ${SEGUIDAS} veces seguidas en ${segundos} s (último: ${ultimo}).`);
}

correr(async (entrada) => {
  exigir(texto(entrada.carpeta), 'Falta "carpeta".');
  const carpeta = rutaLocal(texto(entrada.carpeta), 'La carpeta a publicar');
  exigir(existsSync(join(carpeta, 'index.html')), `La carpeta ${carpeta} no tiene index.html.`);
  // M-4: wrangler sube todo lo que hay en la carpeta y sigue los enlaces simbólicos, así que un enlace adentro
  // publicaría en internet un archivo de afuera. Ninguna pieza que hacemos es un enlace: si hay uno, no se publica.
  const enlace = readdirSync(carpeta, { recursive: true, withFileTypes: true }).find((e) => e.isSymbolicLink());
  exigir(!enlace, `La carpeta a publicar tiene un enlace simbólico (${enlace && relative(carpeta, join(enlace.parentPath, enlace.name))}); no publico nada.`);
  const nombre = nombreSitio(entrada.nombre_sitio);

  await exigirSesion();
  let proyecto = buscar(await proyectos(), nombre);
  if (!proyecto) {
    const r = await wrangler(['pages', 'project', 'create', nombre, '--production-branch', 'main']);
    if (!r.ok) throw new Error(`No pude crear el proyecto ${nombre}: ${resumen(r)}`);
    proyecto = buscar(await proyectos(), nombre);
  }
  const url = `https://${dominio(proyecto, nombre)}/`;

  // og:image debe ser una dirección completa para que WhatsApp y Facebook muestren la vista previa.
  const indice = join(carpeta, 'index.html');
  const html = leerArchivo(indice, 'La página').toString('utf8');
  const absoluto = html.replace(/(<meta\b[^>]*(?:property="og:image"|name="twitter:image")[^>]*content=")(?!https?:)([^"]+)"/gi, (_, a, ruta) => `${a}${new URL(ruta, url).href}"`);
  const conUrl = absoluto.includes('property="og:url"') ? absoluto : absoluto.replace('<meta property="og:type"', `<meta property="og:url" content="${url}">\n<meta property="og:type"`);
  if (conUrl !== html) escribirArchivo(indice, conUrl, 'La página');

  const r = await wrangler(['pages', 'deploy', carpeta, '--project-name', nombre, '--branch', 'main', '--commit-dirty=true'], { tiempo: 300000 });
  if (!r.ok) throw new Error(`Falló la publicación en Cloudflare Pages: ${resumen(r)}`);
  const despliegue = (r.salida.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev/i) || [])[0] || '';

  // 60 + 5 + 120 s, más lo que tarda wrangler: bajo el tope de 240 s del núcleo (app/backend/herramientas.py).
  if (await esperarDnsPublico(new URL(url).hostname, 60)) await new Promise((s) => setTimeout(s, 5000));
  await esperar200(url, 120);
  return { url, nombre_sitio: nombre, url_despliegue: despliegue };
});
