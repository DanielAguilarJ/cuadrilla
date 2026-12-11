#!/usr/bin/env node
// El relevo (relevo/src/index.js) en esta Mac, con un almacén en memoria, para correr
// probar-ciclo.mjs sin el relevo publicado ni su secreto. No toca Cloudflare, y al
// pararlo se pierde todo lo que guardó. La alarma de limpieza no corre aquí.
//
//   node puente/puente.mjs --crear-secreto            # con PUENTE_SECRETO_ARCHIVO propio
//   RELEVO_PUERTO=8792 PUENTE_SECRETO_ARCHIVO=... node puente/relevo-local.mjs
//   RELEVO_URL=http://127.0.0.1:8792 CUADRILLA_API=http://127.0.0.1:8790 node puente/puente.mjs

import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import worker, { Relevo } from '../relevo/src/index.js'

const PUERTO = Number(process.env.RELEVO_PUERTO || 8792)
const SECRETO_ARCHIVO = process.env.PUENTE_SECRETO_ARCHIVO || join(process.env.PUENTE_DATOS || join(homedir(), '.cuadrilla'), 'puente-secreto')

// timingSafeEqual es de Cloudflare; Node no lo trae (igual que relevo/test/relevo.test.mjs).
if (!crypto.subtle.timingSafeEqual) {
  crypto.subtle.timingSafeEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
}

class Almacen {
  constructor() { this.m = new Map(); this.alarma = null }
  async get(k) { return structuredClone(this.m.get(k)) }
  async put(k, v) {
    if (typeof k === 'object') for (const [a, b] of Object.entries(k)) this.m.set(a, structuredClone(b))
    else this.m.set(k, structuredClone(v))
  }
  async delete(k) { return this.m.delete(k) }
  async getAlarm() { return this.alarma }
  async setAlarm(t) { this.alarma = Number(t) }
}

const env = { ENCENDIDO: 'si', PUENTE_SECRETO: readFileSync(SECRETO_ARCHIVO, 'utf8').trim() }
const relevo = new Relevo({ storage: new Almacen() }, env)
env.RELEVO = { idFromName: () => 'principal', get: () => relevo }

const PASAN = ['content-type', 'authorization', 'origin']
createServer(async (req, res) => {
  try {
    const partes = []
    for await (const c of req) partes.push(c)
    const headers = Object.fromEntries(PASAN.filter((k) => req.headers[k]).map((k) => [k, req.headers[k]]))
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(partes)
    const r = await worker.fetch(new Request(`http://127.0.0.1:${PUERTO}${req.url}`, { method: req.method, headers, body }), env)
    res.writeHead(r.status, Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch (err) {
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: String(err && err.message) }))
  }
}).listen(PUERTO, '127.0.0.1', () => console.log(`[relevo-local] en http://127.0.0.1:${PUERTO} (en memoria)`))
