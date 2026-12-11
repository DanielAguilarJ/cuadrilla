// publicar_pagina: publica la carpeta en Cloudflare Pages (cuenta de esta Mac) con nombre cuadrilla-*.
// Entrada: {"carpeta", "nombre_sitio"}  Salida: {"url", "nombre_sitio", "url_despliegue"}
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { correr, exigir, texto, nombreSitio } from '../lib/comun.mjs';
import { wrangler, resumen, exigirSesion, proyectos, buscar, dominio } from '../lib/wrangler.mjs';

// Un proyecto nuevo de Pages a veces responde 200 y luego 522 unos segundos: se exigen
// SEGUIDAS respuestas 200 seguidas para que el revisor no encuentre la página caída (núcleo r3, 19:10).
const SEGUIDAS = 3;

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
  const carpeta = resolve(texto(entrada.carpeta) || '.');
  exigir(texto(entrada.carpeta), 'Falta "carpeta".');
  exigir(existsSync(join(carpeta, 'index.html')), `La carpeta ${carpeta} no tiene index.html.`);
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
  const html = readFileSync(indice, 'utf8');
  const absoluto = html.replace(/(<meta\b[^>]*(?:property="og:image"|name="twitter:image")[^>]*content=")(?!https?:)([^"]+)"/gi, (_, a, ruta) => `${a}${new URL(ruta, url).href}"`);
  const conUrl = absoluto.includes('property="og:url"') ? absoluto : absoluto.replace('<meta property="og:type"', `<meta property="og:url" content="${url}">\n<meta property="og:type"`);
  if (conUrl !== html) writeFileSync(indice, conUrl);

  const r = await wrangler(['pages', 'deploy', carpeta, '--project-name', nombre, '--branch', 'main', '--commit-dirty=true'], { tiempo: 300000 });
  if (!r.ok) throw new Error(`Falló la publicación en Cloudflare Pages: ${resumen(r)}`);
  const despliegue = (r.salida.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev/i) || [])[0] || '';

  await esperar200(url, 120);
  return { url, nombre_sitio: nombre, url_despliegue: despliegue };
});
