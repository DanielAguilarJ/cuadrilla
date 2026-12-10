// borrar_pagina: borra un proyecto de Cloudflare Pages publicado por Cuadrilla (solo nombres cuadrilla-*).
// Entrada: {"nombre_sitio"}  Salida: {"borrado": bool, "nombre_sitio", "nota"?}
import { correr, nombreSitio } from '../lib/comun.mjs';
import { wrangler, resumen, exigirSesion, proyectos, buscar } from '../lib/wrangler.mjs';

correr(async (entrada) => {
  // nombreSitio siempre devuelve un nombre con prefijo cuadrilla-, así que nunca toca otros proyectos.
  const nombre = nombreSitio(entrada.nombre_sitio);
  await exigirSesion();
  if (!buscar(await proyectos(), nombre)) {
    return { borrado: false, nombre_sitio: nombre, nota: 'No existe un proyecto con ese nombre; no había nada que borrar.' };
  }
  const r = await wrangler(['pages', 'project', 'delete', nombre, '--yes']);
  if (!r.ok) throw new Error(`No pude borrar ${nombre}: ${resumen(r)}`);
  const sigue = buscar(await proyectos(), nombre);
  return { borrado: !sigue, nombre_sitio: nombre };
});
