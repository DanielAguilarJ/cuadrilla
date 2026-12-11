// Cuadrilla · personaje · escena 3D. Figuras de madera torneada y pintada, como los juguetes artesanales,
// sobre una mesa de trabajo. Todo se modela y se pinta aquí, en código: no hay modelos, imágenes ni
// fuentes de fuera. Three.js va copiado en vendor/ (MIT, aviso en vendor/LICENSE-three.txt).
//
// Reglas de movimiento (skill living-ui): tiempo real y no cuadros (dt acotado a 1/30 s), cada valor sigue
// a su objetivo y nunca salta, un solo bucle que se duerme cuando todo se asienta, nada se mueve fuera de
// pantalla, y con «reducir movimiento» cada pose llega de una vez. La verdad vive en un solo modelo (M):
// lo que se ve sale de él, y una acción solo cambia M y las poses del momento.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, LatheGeometry, SphereGeometry, CylinderGeometry,
  BoxGeometry, PlaneGeometry, CircleGeometry, RingGeometry, TorusGeometry, CapsuleGeometry, ShapeGeometry,
  Shape, MeshPhongMaterial, MeshBasicMaterial, CanvasTexture, Vector2, Vector3, Color, HemisphereLight,
  DirectionalLight, SRGBColorSpace, PCFShadowMap, DoubleSide,
} from './vendor/three.min.js';

const PIEZAS = ['pagina', 'cartel', 'posts'];
const QUIENES = ['jefe', 'pagina', 'cartel', 'posts', 'revisor'];
const MADERA = '#E2BE8A';
const TINTA = '#2B2622';
const CREMA = '#F4EAD5';

// ---- utilidades ---------------------------------------------------------------------------------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const suave = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// Ventana con bordes suaves: 0 fuera de [a, b], 1 dentro.
const ventana = (u, a, b, borde = 0.1) => suave(a, a + borde, u) * (1 - suave(b - borde, b, u));
const ola = (u, a, b, veces) => Math.sin(clamp((u - a) / (b - a)) * Math.PI * 2 * veces);
const seguir = (x, obj, dt, tau, quieto) => (quieto ? obj : x + (obj - x) * (1 - Math.exp(-dt / tau)));

function lienzo(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function textura(c) { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; }
function tono(hex, f) {
  const c = new Color(hex);
  if (f < 0) c.lerp(new Color('#000000'), -f); else c.lerp(new Color('#FFFFFF'), f);
  return '#' + c.getHexString();
}
function luminancia(hex) { const c = new Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
// Generador fijo: la misma veta y el mismo QR cada vez (las capturas se pueden comparar).
function azar(semilla) { let s = semilla >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---- texturas pintadas a mano (en canvas) ---------------------------------------------------------
function texMadera(w, h, base, semilla) {
  const [c, x] = lienzo(w, h), r = azar(semilla);
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const y0 = r() * h, amp = 2 + r() * 6, f = 0.004 + r() * 0.01;
    x.strokeStyle = `rgba(110,70,30,${0.05 + r() * 0.12})`; x.lineWidth = 0.6 + r() * 1.8;
    x.beginPath();
    for (let px = 0; px <= w; px += 8) x.lineTo(px, y0 + Math.sin(px * f + i) * amp);
    x.stroke();
  }
  for (let i = 0; i < 3; i++) {
    const cx = r() * w, cy = r() * h;
    x.strokeStyle = 'rgba(100,60,25,0.25)';
    for (let k = 1; k < 5; k++) { x.beginPath(); x.ellipse(cx, cy, k * 5, k * 2.2, 0, 0, Math.PI * 2); x.stroke(); }
  }
  return textura(c);
}

// El cuerpo torneado: pintura de color, una cenefa de florecitas, la faja y la base sin pintar.
function texCuerpo(color, flor) {
  const [c, x] = lienzo(256, 256);
  x.fillStyle = color; x.fillRect(0, 0, 256, 256);
  // base de madera sin pintar (abajo del lienzo = abajo de la figura)
  x.fillStyle = MADERA; x.fillRect(0, 236, 256, 20);
  x.fillStyle = tono(color, -0.25); x.fillRect(0, 232, 256, 4);
  // cenefa
  x.fillStyle = CREMA; x.fillRect(0, 196, 256, 26);
  for (let i = 0; i < 16; i++) {
    const cx = 8 + i * 16, cy = 209;
    x.fillStyle = flor;
    for (let p = 0; p < 5; p++) { const a = (p / 5) * Math.PI * 2; x.beginPath(); x.arc(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4, 2.8, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = TINTA; x.beginPath(); x.arc(cx, cy, 1.6, 0, Math.PI * 2); x.fill();
  }
  // faja
  x.fillStyle = tono(color, -0.3); x.fillRect(0, 118, 256, 12);
  x.fillStyle = CREMA; x.fillRect(0, 122, 256, 3);
  // cuello
  x.fillStyle = CREMA; x.fillRect(0, 0, 256, 16);
  return textura(c);
}

// La cabeza: madera natural, ojos de punto, chapitas y sonrisa; el pelo pintado encima.
function texCara(pelo, gesto) {
  const [c, x] = lienzo(256, 128);
  x.fillStyle = '#E8C597'; x.fillRect(0, 0, 256, 128);
  x.fillStyle = pelo;
  x.fillRect(0, 0, 256, 34);
  x.fillRect(110, 0, 146, 84); x.fillRect(0, 0, 18, 84);
  x.beginPath(); x.moveTo(30, 30); x.quadraticCurveTo(64, 50, 98, 30); x.lineTo(98, 20); x.lineTo(30, 20); x.fill();
  x.fillStyle = '#231A14';
  x.beginPath(); x.ellipse(55, 64, 3.6, 5, 0, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.ellipse(73, 64, 3.6, 5, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(214,92,96,0.55)';
  x.beginPath(); x.arc(47, 75, 6, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.arc(81, 75, 6, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#8A3A2E'; x.lineWidth = 2.2; x.lineCap = 'round';
  x.beginPath();
  if (gesto === 'serio') { x.moveTo(59, 79); x.lineTo(69, 79); } else x.arc(64, 74, 6, 0.2 * Math.PI, 0.8 * Math.PI);
  x.stroke();
  return textura(c);
}

function texCartel() {
  const [c, x] = lienzo(256, 336), r = azar(7);
  x.fillStyle = CREMA; x.fillRect(0, 0, 256, 336);
  x.fillStyle = '#B0302A'; x.fillRect(0, 0, 256, 64);
  x.fillStyle = CREMA; x.fillRect(28, 22, 200, 10); x.fillRect(60, 40, 136, 7);
  // QR dibujado (ilustración; el cartel de verdad lo hace la herramienta cartel_qr)
  const q = 21, t = 7, ox = 128 - (q * t) / 2, oy = 92;
  x.fillStyle = '#FFFFFF'; x.fillRect(ox - 8, oy - 8, q * t + 16, q * t + 16);
  x.fillStyle = TINTA;
  for (let i = 0; i < q; i++) for (let j = 0; j < q; j++) if (r() > 0.52) x.fillRect(ox + i * t, oy + j * t, t, t);
  [[0, 0], [q - 7, 0], [0, q - 7]].forEach(([a, b]) => {
    x.fillStyle = TINTA; x.fillRect(ox + a * t, oy + b * t, 7 * t, 7 * t);
    x.fillStyle = '#FFFFFF'; x.fillRect(ox + (a + 1) * t, oy + (b + 1) * t, 5 * t, 5 * t);
    x.fillStyle = TINTA; x.fillRect(ox + (a + 2) * t, oy + (b + 2) * t, 3 * t, 3 * t);
  });
  x.fillStyle = '#5B544C'; x.fillRect(48, 268, 160, 8); x.fillRect(72, 286, 112, 6);
  x.fillStyle = '#3C7A4A'; x.fillRect(78, 304, 100, 16);
  return textura(c);
}

function texPost(i) {
  const fondos = ['#E39A12', '#2A4FA8', '#D23A78', '#3C7A4A', '#B0302A'];
  const [c, x] = lienzo(128, 128);
  x.fillStyle = fondos[i % fondos.length]; x.fillRect(0, 0, 128, 128);
  x.fillStyle = CREMA;
  x.beginPath(); x.ellipse(64, 54, 30, 22, -0.3, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(0,0,0,0.18)'; x.beginPath(); x.ellipse(64, 54, 18, 10, -0.3, 0, Math.PI * 2); x.fill();
  x.fillStyle = CREMA; x.fillRect(22, 92, 84, 8); x.fillRect(36, 106, 56, 6);
  return textura(c);
}

function texHoja(semilla) {
  const [c, x] = lienzo(128, 160), r = azar(semilla);
  x.fillStyle = '#FBF6EA'; x.fillRect(0, 0, 128, 160);
  x.strokeStyle = '#2A4FA8'; x.lineWidth = 2.4; x.lineCap = 'round';
  for (let fila = 0; fila < 7; fila++) {
    const y = 22 + fila * 19;
    x.beginPath(); x.moveTo(14, y);
    for (let px = 14; px < 80; px += 6) x.lineTo(px, y + (r() - 0.5) * 5);
    x.stroke();
    x.beginPath(); x.moveTo(96, y); x.lineTo(112, y + (r() - 0.5) * 3); x.stroke();
  }
  return textura(c);
}


// La nota del reparto (r7, c1): unas 2.5 veces la de antes (0.24), de pie junto a su plaquita, delante de su pieza.
export const NOTA = { lado: 0.6, antes: 0.24, arco: 0.15 }; // arco: lo que sube al volar (antes 1.1, pasaba por las caras)
// r7: la plaquita crece en escritorio (PLACA_ANCHO); la nota se corre lo mismo que crece media plaquita, para no taparla
export function puestoNota(c, placa = 1) { return [c.x + 0.66 + 0.5 * (placa - 1), NOTA.lado * 0.58, c.z + 0.72]; } // a la derecha de la plaquita
// La caja del acercamiento, un 15 % más grande (r7, c3) para no cortar caras en la orilla.
export const MARGEN_FOCO = 1.15;
// En el celular, mientras Don Beto camina por el pasillo de atrás, la cámara mira más desde arriba para que
// las muñecas de adelante no lo tapen (r4). Solo esa cámara cambia: ni su ruta ni el lugar de nadie.
export const ELEV_RUTA = 0.9;
// r8: en el celular, el reparto se ve más desde arriba (la plaquita de Chuy, atrás, queda sobre el atril de Lupe)
export const ELEV_REPARTO = 0.8;
// r9: en la escena ancha (solo la demo a lo ancho; la App siempre es angosta), la cámara al sellar
export const ELEV_SELLO_ANCHO = 1.0;
// r8: al sellar en el celular el cuadro tiene a toda la cuadrilla y no sigue a Don Beto pieza por pieza
export const SELLO_ENTERO = true;
// r8: plaquitas y sellos (las usa _sonda): una plaquita está tapada si algo más cerca cubre más de este tanto
export const TAPA_PLACA = 0.2;
// r8: al devolver, Don Beto se para delante de la pieza y a su derecha, sin tapar su sello (antes se quedaba atrás, tapado por Toño)
export const JUNTO_X = 0.62, JUNTO_Z = 0.5;
// r10 (N10): en el celular, al trabajar, la caja del encuadre incluye la tabla del nombre (frente de la mesa, 2.6 de ancho)
export const LETRERO_EN_TRABAJO = true;
export const LETRERO = { ancho: 2.6, alto: 0.4, y: -0.25 };
export function cajaConLetrero(caj, D) {
  const out = caj.slice(), fz = D.mesa.z + D.mesa.d / 2 + 0.004, m = 0.1;
  out[0] = Math.min(out[0], -LETRERO.ancho / 2 - m); out[1] = Math.max(out[1], LETRERO.ancho / 2 + m);
  out[2] = Math.min(out[2], LETRERO.y - LETRERO.alto / 2 - m); out[5] = Math.max(out[5], fz + m);
  return out;
}
export function juntoDe(D, p) {
  const [x, z] = D.pieza[p], lado = x + JUNTO_X + 0.3 < D.mesa.w / 2 ? 1 : -1; // a la derecha, o a la izquierda si no cabe en la mesa
  return { x: x + lado * JUNTO_X, z: z + JUNTO_Z };
}
// Reglas de encuadre (r5), en coordenadas de pantalla de -1 a 1; las usan _sonda() y las pruebas.
// Una cabeza «en cuadro» (su centro dentro) no puede salirse por la orilla.
export function cabezaCortada(c) {
  const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
  const dentro = Math.abs(cx) <= 1 && Math.abs(cy) <= 1;
  return dentro && (c.x0 < -1 || c.x1 > 1 || c.y0 < -1 || c.y1 > 1);
}
// Una cosa tapa una cara si está más cerca de la cámara y cubre más del 3 % de ella (un asta delgada ya cuenta).
export const TAPA_CARA = 0.03;
export function tapaCara(cara, cosa) {
  if (!(cosa.d < cara.d - 0.05)) return false;
  const w = Math.min(cara.x1, cosa.x1) - Math.max(cara.x0, cosa.x0), h = Math.min(cara.y1, cosa.y1) - Math.max(cara.y0, cosa.y0);
  return w > 0 && h > 0 && (w * h) / ((cara.x1 - cara.x0) * (cara.y1 - cara.y0)) > TAPA_CARA;
}
export const PLACA_ANCHO = 1.4;
export function agrandarCaja(caj, f) {
  const out = caj.slice();
  [[0, 1], [4, 5]].forEach(([a, b]) => { const c = (caj[a] + caj[b]) / 2, m = ((caj[b] - caj[a]) / 2) * f; out[a] = c - m; out[b] = c + m; });
  out[3] = caj[2] + (caj[3] - caj[2]) * f; // también un poco más alta, desde la mesa
  return out;
}

function texNota(color) {
  const [c, x] = lienzo(128, 148);
  x.fillStyle = color; x.fillRect(0, 0, 128, 148);
  x.fillStyle = 'rgba(255,253,248,0.9)';
  for (let i = 0; i < 4; i++) x.fillRect(18, 30 + i * 26, i === 3 ? 56 : 92, 9);
  x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, 0, 128, 10);
  return textura(c);
}

// Sello de tinta: dos círculos y la palabra, con huecos de tinta como un sello de hule de verdad.
function texSello(palabra, color, semilla) {
  const [c, x] = lienzo(256, 256), r = azar(semilla + 40);
  x.strokeStyle = color; x.fillStyle = color;
  x.fillStyle = 'rgba(255,250,236,0.6)'; x.beginPath(); x.arc(128, 128, 118, 0, Math.PI * 2); x.fill(); x.fillStyle = color;
  x.lineWidth = 13; x.beginPath(); x.arc(128, 128, 112, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 6; x.beginPath(); x.arc(128, 128, 94, 0, Math.PI * 2); x.stroke();
  x.textAlign = 'center'; x.textBaseline = 'middle';
  let t = 50;
  do { x.font = `800 ${t}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; t -= 2; } while (x.measureText(palabra).width > 170 && t > 24);
  x.fillText(palabra, 128, 130);
  x.fillRect(70, 92, 116, 4); x.fillRect(70, 164, 116, 4);
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) { x.globalAlpha = 0.25 + r() * 0.6; x.beginPath(); x.arc(r() * 256, r() * 256, 0.6 + r() * 2.2, 0, Math.PI * 2); x.fill(); }
  x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  return textura(c);
}

// Papel picado: el color con figuras recortadas (transparentes).
function texPapel(color, semilla) {
  const [c, x] = lienzo(128, 160), r = azar(semilla);
  x.fillStyle = color; x.fillRect(0, 0, 128, 150);
  x.beginPath(); for (let i = 0; i <= 8; i++) x.lineTo(i * 16, 150 + (i % 2 ? 10 : 0)); x.lineTo(128, 150); x.fill();
  x.globalCompositeOperation = 'destination-out';
  x.beginPath(); x.arc(64, 70, 24, 0, Math.PI * 2); x.fill();
  x.fillStyle = color; x.globalCompositeOperation = 'source-over';
  for (let p = 0; p < 8; p++) { const a = (p / 8) * Math.PI * 2; x.beginPath(); x.ellipse(64 + Math.cos(a) * 13, 70 + Math.sin(a) * 13, 7, 3.5, a, 0, Math.PI * 2); x.fill(); }
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(14 + i * 20, 22, 5, 0, Math.PI * 2); x.fill(); }
  for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(20 + i * 22, 128); x.lineTo(28 + i * 22, 116); x.lineTo(36 + i * 22, 128); x.fill(); }
  x.fillRect(10 + r() * 2, 104, 108, 3);
  return textura(c);
}

function texLetrero(nombre) {
  const [c, x] = lienzo(1024, 160);
  const t = texMadera(1024, 160, '#E9CFA3', 11).image;
  x.drawImage(t, 0, 0);
  x.strokeStyle = '#2A4FA8'; x.lineWidth = 10; x.strokeRect(10, 10, 1004, 140);
  x.fillStyle = '#E39A12'; [26, 998].forEach((cx) => { x.beginPath(); x.arc(cx, 80, 8, 0, Math.PI * 2); x.fill(); });
  x.fillStyle = TINTA; x.textAlign = 'center'; x.textBaseline = 'middle';
  let talla = 84;
  do { x.font = `600 ${talla}px ui-serif, "Iowan Old Style", Palatino, Georgia, serif`; talla -= 4; } while (x.measureText(nombre).width > 900 && talla > 30);
  x.fillText(nombre, 512, 84);
  return textura(c);
}

function texPaleta() {
  const [c, x] = lienzo(128, 128);
  x.fillStyle = '#E39A12'; x.beginPath(); x.arc(64, 64, 62, 0, Math.PI * 2); x.fill();
  x.fillStyle = TINTA; x.font = '700 92px ui-serif, Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('?', 64, 70);
  return textura(c);
}

// ---- piezas de madera ----------------------------------------------------------------------------
const pintura = (color, extra) => new MeshPhongMaterial(Object.assign({ color, shininess: 34, specular: 0x2a241c }, extra || {}));
const sombra = (m, recibe) => { m.castShadow = true; if (recibe) m.receiveShadow = true; return m; };

const GEO = {};
function geos() {
  if (GEO.brazo) return GEO;
  GEO.brazo = new CapsuleGeometry(0.055, 0.25, 4, 10);
  GEO.mano = new SphereGeometry(0.07, 14, 10);
  GEO.cabeza = new SphereGeometry(0.23, 30, 20);
  GEO.cuerpo = new LatheGeometry([
    [0.001, 0], [0.31, 0], [0.335, 0.03], [0.33, 0.08], [0.3, 0.16], [0.28, 0.3], [0.26, 0.44], [0.25, 0.56],
    [0.265, 0.66], [0.27, 0.72], [0.235, 0.8], [0.15, 0.86], [0.1, 0.9], [0.001, 0.92],
  ].map(([a, b]) => new Vector2(a, b)), 30);
  GEO.sombrero = new LatheGeometry([
    [0.001, 0.25], [0.13, 0.25], [0.165, 0.21], [0.182, 0.07], [0.19, 0.035], [0.44, 0.0], [0.47, 0.028], [0.44, 0.042], [0.2, 0.05],
  ].map(([a, b]) => new Vector2(a, b)), 32);
  GEO.gorra = new SphereGeometry(0.245, 26, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
  GEO.visera = new CylinderGeometry(0.23, 0.23, 0.025, 24, 1, false, -Math.PI / 2, Math.PI);
  GEO.paliacate = new SphereGeometry(0.247, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
  return GEO;
}

function figura(op) {
  const g = geos();
  const raiz = new Group();
  const cuerpo = new Group(); raiz.add(cuerpo);
  const mats = [];
  const reg = (m) => { mats.push([m, m.color.clone()]); return m; };
  const matCuerpo = reg(pintura('#FFFFFF', { map: texCuerpo(op.color, op.flor) }));
  const matManga = reg(pintura(op.color));
  const matMadera = reg(pintura(MADERA, { shininess: 20 }));
  const matCara = reg(pintura('#FFFFFF', { map: texCara(op.pelo, op.gesto), shininess: 22 }));
  cuerpo.add(sombra(new Mesh(g.cuerpo, matCuerpo)));
  const cabeza = new Group(); cabeza.position.y = 1.12; cuerpo.add(cabeza);
  cabeza.add(sombra(new Mesh(g.cabeza, matCara)));
  const matPelo = reg(pintura(op.pelo, { shininess: 14 }));
  // Los tres peinados existen; se ve el que toca (el jefe lo elige en «Tu cuadrilla»).
  const peinados = { corto: new Group(), trenzas: new Group(), chongo: new Group() };
  [-1, 1].forEach((l) => { const t = sombra(new Mesh(new CapsuleGeometry(0.045, 0.22, 3, 8), matPelo)); t.position.set(0.17 * l, -0.16, -0.08); t.rotation.z = 0.15 * l; peinados.trenzas.add(t); });
  { const t = sombra(new Mesh(new SphereGeometry(0.1, 14, 10), matPelo)); t.position.set(0, 0.17, -0.14); peinados.chongo.add(t); }
  Object.entries(peinados).forEach(([k, gr]) => { gr.visible = k === (op.peinado || 'corto'); cabeza.add(gr); });
  // Cara seria para el fallo y el rechazo.
  const caras = { normal: matCara.map, seria: null };
  const ponerCara = (seria) => {
    if (seria && !caras.seria) caras.seria = texCara(op.pelo, 'serio');
    const m = seria ? caras.seria : caras.normal;
    if (matCara.map !== m) { matCara.map = m; matCara.needsUpdate = true; }
  };
  // La plaquita de madera de la base: nombre y oficio, para unir la figura con la frase.
  const matPlaca = pintura('#FFFFFF', { map: texPlaca(op.placa ? op.placa[0] : '', op.placa ? op.placa[1] : ''), shininess: 8 });
  const placa = sombra(new Mesh(new BoxGeometry(0.72, 0.24, 0.035), [matMadera, matMadera, matMadera, matMadera, matPlaca, matMadera]));
  placa.position.set(0, 0.13, 0.38); placa.rotation.x = -0.32;
  raiz.add(placa);
  const brazo = (lado) => {
    const a = new Group(); a.position.set(0.255 * lado, 0.74, 0);
    const m = sombra(new Mesh(g.brazo, matManga)); m.position.y = -0.16; a.add(m);
    const mano = new Group(); mano.position.y = -0.34; a.add(mano);
    mano.add(sombra(new Mesh(g.mano, matMadera)));
    cuerpo.add(a);
    return { a, mano };
  };
  const bI = brazo(-1), bD = brazo(1);
  raiz.scale.setScalar(op.escala || 1);
  const peinar = (p) => { Object.entries(peinados).forEach(([k, gr]) => { gr.visible = k === p; }); };
  const rotular = (nombre, oficio) => {
    const viejo = matPlaca.map; matPlaca.map = texPlaca(nombre, oficio); matPlaca.needsUpdate = true; if (viejo) viejo.dispose();
  };
  return { raiz, cuerpo, cabeza, bI, bD, mats, matCuerpo, matManga, op, props: {}, ponerCara, peinar, rotular, placa };
}

function texPlaca(nombre, oficio) {
  const [c, x] = lienzo(512, 160);
  x.drawImage(texMadera(512, 160, '#EBD3A8', 21).image, 0, 0);
  x.strokeStyle = 'rgba(90,58,34,0.7)'; x.lineWidth = 6; x.strokeRect(5, 5, 502, 150);
  x.fillStyle = TINTA; x.textAlign = 'center'; x.textBaseline = 'middle';
  let t = 70;
  do { x.font = `700 ${t}px ui-serif, "Iowan Old Style", Palatino, Georgia, serif`; t -= 3; } while (x.measureText(nombre).width > 470 && t > 28);
  x.fillText(nombre, 256, 54);
  x.fillStyle = '#5A3A22';
  x.font = '600 50px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  x.fillText(oficio, 256, 120);
  return textura(c);
}

// ---- la escena -----------------------------------------------------------------------------------
export const DISPOSICION = {
  // Cada trabajador tiene su pieza a la derecha, para que no la tape: así se ve quién hace qué.
  ancho: {
    casa: { jefe: [-3.6, -0.25], pagina: [-2.18, -0.3], cartel: [-0.38, -0.3], posts: [1.42, -0.3], revisor: [3.6, -0.25] },
    pieza: { pagina: [-1.4, 0.2], cartel: [0.4, 0.2], posts: [2.2, 0.2] },
    pasillo: -1.3, atras: 0.44, // r9: más atrás (antes -0.9), para que nadie lo tape al pasar con la cámara alta
    mesa: { w: 8.9, d: 3.0, z: -0.1 }, // r9: más honda hacia atrás (antes d 2.6, z 0.1); el frente queda igual
    papel: { y: 1.86, z: -0.85, de: -4.2, a: 4.2, n: 10 },
    caja: [-4.45, 4.45, -0.5, 1.95, -0.9, 1.45], elev: 0.33, mira: [0, 0.62, 0.1],
  },
  angosto: {
    // El jefe y el revisor atrás, en los huecos entre figura y pieza, para que nadie los tape.
    casa: { jefe: [-1.35, -1.25], revisor: [0.9, -0.95], pagina: [-2.2, 0.4], cartel: [-0.4, 0.4], posts: [1.4, 0.4] },
    pieza: { pagina: [-1.42, 0.72], cartel: [0.38, 0.72], posts: [2.18, 0.72] },
    pasillo: -0.85, atras: 0.3, lado: 0.42, // en el celular sella a un lado de la pieza, no detrás del atril (r7, c2)
    mesa: { w: 6.0, d: 3.3, z: 0.2 },
    papel: { y: 1.8, z: -1.3, de: -2.8, a: 2.8, n: 6 },
    caja: [-2.8, 2.8, -0.45, 1.85, -1.25, 1.8], elev: 0.6, mira: [0, 0.5, 0.3],
  },
};

const DURA = {
  recibir: 1.4, leer_foto: 2.2, preguntar: 1.5, leer_respuesta: 1.5, repartir: 2.6, trabajar: 1.3,
  armar_pagina: 2.6, publicar_pagina: 1.7, imprimir_cartel: 2.2, escribir_posts: 2.4, revisar: 1.3,
  leer_menu: 2.0, devolver: 2.0, tropiezo: 1.4, subir_piezas: 1.7, listo: 2.8, fallo: 1.7, rechazo: 1.9,
  anotar: 2.6, esperar: 0.9, nuevo: 0.9,
};

function modeloVacio() {
  return {
    hojaJefe: 0, hojaRevisor: 0, libreta: 0, mano: null, final: null, revisorEn: null, revisorJunto: null, notas: [], guirnalda: 0,
    letrero: '', prenda: 'sombrero',
    pagina: { bloques: 0, subida: 0, marca: null, devuelta: 0 },
    cartel: { salido: 0, marca: null, devuelta: 0 },
    posts: { n: 0, marca: null, devuelta: 0 },
  };
}

export function crear(caja, opciones) {
  const op = opciones || {};
  let renderer;
  const canvas = document.createElement('canvas');
  canvas.className = 'cp-lienzo';
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (err) { if (op.alFallar) op.alFallar(err); return null; }
  // El lienzo entra a la página solo cuando el contexto ya existe.
  caja.appendChild(canvas);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(0x000000, 0);

  const escena = new Scene();
  const camara = new PerspectiveCamera(30, 2, 0.5, 60);
  const cielo = new HemisphereLight('#FFF6E6', '#7A5A3A', 1.25);
  escena.add(cielo);
  const sol = new DirectionalLight('#FFF0D8', 1.7);
  sol.position.set(-3.5, 7, 5.5);
  sol.castShadow = true;
  sol.shadow.mapSize.set(1024, 1024);
  Object.assign(sol.shadow.camera, { left: -7, right: 7, top: 5, bottom: -5, near: 1, far: 22 });
  sol.shadow.bias = -0.0008;
  sol.shadow.radius = 3;
  escena.add(sol);

  // acento de la App (variables CSS)
  const raizCss = getComputedStyle(document.documentElement);
  const varCss = (n, d) => (raizCss.getPropertyValue(n) || '').trim() || d;
  let acento = varCss('--anil', '#1F43A0');

  // mesa
  const mesa = new Mesh(new BoxGeometry(1, 0.5, 1), pintura('#FFFFFF', { map: texMadera(1024, 256, '#D2A46C', 3), shininess: 12 }));
  mesa.receiveShadow = true;
  escena.add(mesa);

  // figuras
  const F = {
    jefe: figura({ color: (op.vestido && op.vestido.color) || '#2A4FA8', flor: '#E39A12', pelo: '#2B1B12', escala: 1.12, peinado: (op.vestido && op.vestido.peinado) || 'corto', placa: [(op.vestido && op.vestido.nombre) || 'Chuy', (op.vestido && op.vestido.quien) === 'jefa' ? 'la jefa' : 'el jefe'] }),
    pagina: figura({ color: '#3C7A4A', flor: '#D23A78', pelo: '#3A2416', peinado: 'trenzas', placa: ['Lupe', 'tu página'] }),
    cartel: figura({ color: '#B0302A', flor: '#E39A12', pelo: '#1E1611', peinado: 'corto', placa: ['Toño', 'tu cartel'] }),
    posts: figura({ color: '#D23A78', flor: '#2A4FA8', pelo: '#4A2C1A', peinado: 'chongo', placa: ['Rosa', 'tus posts'] }),
    revisor: figura({ color: TINTA, flor: '#F4EAD5', pelo: '#6B5A4C', peinado: 'corto', gesto: 'serio', placa: ['Don Beto', 'el revisor'] }),
  };
  QUIENES.forEach((k) => escena.add(F[k].raiz));
  const madera = pintura(MADERA, { shininess: 20 });

  // sombreros del jefe
  const sombreros = {};
  {
    const g = geos();
    const s = new Group();
    s.add(sombra(new Mesh(g.sombrero, pintura('#E3C07C', { shininess: 12, side: DoubleSide }))));
    const cinta = new Mesh(new CylinderGeometry(0.184, 0.19, 0.05, 28, 1, true), pintura('#B0302A', { side: DoubleSide })); cinta.position.y = 0.075; s.add(cinta);
    s.position.y = 0.17;
    const gorra = new Group();
    const matGorra = pintura('#2A4FA8');
    gorra.add(sombra(new Mesh(g.gorra, matGorra)));
    const vis = sombra(new Mesh(g.visera, matGorra)); vis.position.set(0, -0.01, 0.15); vis.scale.set(1.05, 1, 1.0); gorra.add(vis);
    const boton = new Mesh(new SphereGeometry(0.03, 8, 6), pintura(CREMA)); boton.position.y = 0.245; gorra.add(boton);
    gorra.position.y = 0.03; gorra.rotation.x = -0.12;
    const pal = new Group();
    const [pc, px] = lienzo(128, 64); px.fillStyle = '#B0302A'; px.fillRect(0, 0, 128, 64);
    px.fillStyle = CREMA; for (let i = 0; i < 12; i++) for (let j = 0; j < 5; j++) { px.beginPath(); px.arc(6 + i * 11 + (j % 2) * 5, 6 + j * 12, 2.2, 0, Math.PI * 2); px.fill(); }
    px.strokeStyle = CREMA; px.lineWidth = 2; px.strokeRect(0, 54, 128, 4);
    const matPal = pintura('#FFFFFF', { map: textura(pc), shininess: 10 });
    const casco = sombra(new Mesh(g.paliacate, matPal)); casco.rotation.x = -0.25; pal.add(casco);
    [-1, 1].forEach((l) => { const n = sombra(new Mesh(new CapsuleGeometry(0.035, 0.09, 3, 6), matPal)); n.position.set(0.05 * l, -0.02, -0.25); n.rotation.set(0.6, 0, 0.9 * l); pal.add(n); });
    pal.position.y = 0.02;
    sombreros.sombrero = s; sombreros.gorra = gorra; sombreros.paliacate = pal;
    sombreros.matGorra = matGorra;
    Object.values(sombreros).forEach((x) => { if (x.isGroup) { F.jefe.cabeza.add(x); x.scale.setScalar(0.001); } });
  }

  // utilería en las manos
  const P = {}; // nombre -> {obj, v (visible 0..1)}
  const utileria = (nombre, mano, obj) => { mano.add(obj); obj.scale.setScalar(0.001); P[nombre] = { obj, v: 0 }; return obj; };
  const plano = (w, h, mat) => new Mesh(new PlaneGeometry(w, h), mat);
  {
    const hoja = plano(0.2, 0.26, pintura('#FFFFFF', { map: texHoja(5), side: DoubleSide, shininess: 5 }));
    hoja.position.set(0, -0.15, 0.05); utileria('hojaJefe', F.jefe.bI.mano, hoja);
    const hoja2 = plano(0.18, 0.23, pintura('#FFFFFF', { map: texHoja(9), side: DoubleSide, shininess: 5 }));
    hoja2.position.set(0, -0.14, 0.05); utileria('hojaRevisor', F.revisor.bI.mano, hoja2);
    const libreta = new Group();
    const tapa = sombra(new Mesh(new BoxGeometry(0.2, 0.26, 0.035), pintura('#B0302A')));
    const papel = new Mesh(new PlaneGeometry(0.17, 0.22), pintura('#FFFFFF', { map: texHoja(13), shininess: 5 })); papel.position.z = 0.019;
    libreta.add(tapa, papel); libreta.position.set(0, -0.15, 0.06); utileria('libreta', F.jefe.bI.mano, libreta);
    const lapiz = (mano, nombre) => {
      const l = new Group();
      const cuerpoL = sombra(new Mesh(new CylinderGeometry(0.016, 0.016, 0.2, 8), pintura('#E39A12'))); cuerpoL.position.y = -0.08;
      const punta = new Mesh(new CylinderGeometry(0.016, 0.001, 0.04, 8), pintura(MADERA)); punta.position.y = -0.2;
      l.add(cuerpoL, punta); utileria(nombre, mano, l);
    };
    lapiz(F.jefe.bD.mano, 'lapizJefe'); lapiz(F.posts.bD.mano, 'lapizPosts');
    const mazo = new Group();
    const mango = sombra(new Mesh(new CylinderGeometry(0.018, 0.018, 0.22, 8), madera)); mango.position.y = -0.08;
    const cabezaM = sombra(new Mesh(new CylinderGeometry(0.05, 0.05, 0.14, 12), pintura('#8A5A32'))); cabezaM.position.y = -0.2; cabezaM.rotation.z = Math.PI / 2;
    mazo.add(mango, cabezaM); utileria('mazo', F.pagina.bD.mano, mazo);
    const lupa = new Group();
    const mangoL = sombra(new Mesh(new CylinderGeometry(0.018, 0.022, 0.14, 8), pintura('#5A3A22'))); mangoL.position.y = -0.07;
    const aro = sombra(new Mesh(new TorusGeometry(0.1, 0.018, 8, 24), pintura('#5A3A22'))); aro.position.y = -0.25; aro.rotation.x = Math.PI / 2;
    const vidrio = new Mesh(new CircleGeometry(0.09, 24), new MeshPhongMaterial({ color: '#DCEBFF', transparent: true, opacity: 0.35, shininess: 90, side: DoubleSide })); vidrio.position.y = -0.25; vidrio.rotation.x = Math.PI / 2;
    lupa.add(mangoL, aro, vidrio); utileria('lupa', F.revisor.bD.mano, lupa);
    const sello = new Group();
    const perilla = sombra(new Mesh(new SphereGeometry(0.04, 10, 8), pintura('#5A3A22'))); perilla.position.y = -0.03;
    const cuello = sombra(new Mesh(new CylinderGeometry(0.02, 0.02, 0.08, 8), pintura('#5A3A22'))); cuello.position.y = -0.09;
    const base = sombra(new Mesh(new BoxGeometry(0.12, 0.05, 0.12), pintura(acento))); base.position.y = -0.15;
    sello.add(perilla, cuello, base); utileria('sello', F.revisor.bI.mano, sello);
    const paleta = (mano, nombre) => {
      const p = new Group();
      const palo = sombra(new Mesh(new CylinderGeometry(0.014, 0.014, 0.18, 6), madera)); palo.position.y = -0.09;
      const disco = new Mesh(new CircleGeometry(0.15, 28), pintura('#FFFFFF', { map: texPaleta(), side: DoubleSide })); disco.position.y = -0.32; disco.rotation.z = Math.PI;
      p.add(palo, disco); utileria(nombre, mano, p);
    };
    paleta(F.jefe.bD.mano, 'paletaJefe'); paleta(F.revisor.bD.mano, 'paletaRevisor');
  }

  // ---- las tres piezas ----
  const piezas = {};
  const marcas = {};
  // El sello de tinta de la App: círculo doble, verde «REVISADO», girado −8° (diseno/v1/LEEME.md). Rojo «NO PASA».
  const tinta = { side: DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 };
  const matOk = new MeshBasicMaterial(Object.assign({ map: texSello('REVISADO', '#146C3A', 1) }, tinta));
  const matMal = new MeshBasicMaterial(Object.assign({ map: texSello('NO PASA', '#B3261E', 2) }, tinta));
  function ponerMarcas(nombre, padre, x, y, z) {
    const geo = new CircleGeometry(0.26, 40); // más del doble que la palomita de antes (0.12)
    const ok = new Mesh(geo, matOk), mal = new Mesh(geo, matMal);
    [ok, mal].forEach((m) => { m.position.set(x, y, z); m.rotation.z = (8 * Math.PI) / 180; m.scale.setScalar(0.001); padre.add(m); });
    marcas[nombre] = { ok, mal, vOk: 0, vMal: 0 };
  }
  {
    // Página: una tablita donde se acomodan bloques de colores.
    const g = new Group(), tabla = new Group();
    g.add(sombra(new Mesh(new BoxGeometry(0.72, 0.06, 0.3), madera), true));
    tabla.position.set(0, 0.05, -0.02); tabla.rotation.x = -0.12; g.add(tabla);
    const placa = sombra(new Mesh(new BoxGeometry(0.62, 0.92, 0.05), pintura('#D7B07A', { shininess: 16 })), true); placa.position.y = 0.48; tabla.add(placa);
    const bloques = [];
    [[0.3, 0.54, 0.16, '#2A4FA8'], [0.1, 0.54, 0.12, '#F0DDB4'], [-0.06, 0.54, 0.12, '#F0DDB4'], [-0.22, 0.54, 0.12, '#F0DDB4'], [-0.36, 0.36, 0.09, '#3C7A4A']].forEach(([y, w, h, c], i) => {
      const b = sombra(new Mesh(new BoxGeometry(w, h, 0.05), pintura(c)));
      if (i >= 1 && i <= 3) { const d = new Mesh(new BoxGeometry(0.1, 0.07, 0.02), pintura(['#E39A12', '#B0302A', '#D23A78'][i - 1])); d.position.set(-0.19, 0, 0.03); b.add(d); }
      const casa = new Vector3(0, 0.48 + y, 0.05);
      b.position.copy(casa); tabla.add(b); bloques.push({ m: b, casa, v: 0 });
    });
    const bandera = new Group();
    const asta = sombra(new Mesh(new CylinderGeometry(0.012, 0.012, 0.34, 6), madera)); asta.position.y = 0.17;
    const forma = new Shape(); forma.moveTo(0, 0); forma.lineTo(0.18, -0.055); forma.lineTo(0, -0.11);
    const tela = new Mesh(new ShapeGeometry(forma), pintura(acento, { side: DoubleSide })); tela.position.set(0.012, 0.33, 0);
    bandera.add(asta, tela); bandera.position.set(-0.24, 0.94, 0); bandera.scale.set(1, 0.001, 1); tabla.add(bandera);
    // r5: la banderita va del lado de Lupe; del otro lado cruzaba la cara de Don Beto al sellar
    ponerMarcas('pagina', tabla, 0.04, 0.5, 0.1); // al frente, delante de los bloques (r7, c2)
    piezas.pagina = { g, tabla, bloques, bandera, vSubida: 0, vDev: 0 };
  }
  {
    // Cartel: una imprenta de madera con su palanca; el cartel sale por arriba.
    const g = new Group();
    const caja = sombra(new Mesh(new BoxGeometry(0.66, 0.36, 0.44), pintura('#FFFFFF', { map: (() => { const [c, x] = lienzo(64, 64); x.fillStyle = '#2E5E3A'; x.fillRect(0, 0, 64, 64); x.fillStyle = CREMA; x.fillRect(0, 40, 64, 6); x.fillStyle = '#E39A12'; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(8 + i * 16, 22, 4, 0, Math.PI * 2); x.fill(); } return textura(c); })() })), true);
    caja.position.y = 0.18; g.add(caja);
    const rodillo = sombra(new Mesh(new CylinderGeometry(0.05, 0.05, 0.6, 14), madera)); rodillo.rotation.z = Math.PI / 2; rodillo.position.set(0, 0.36, 0.2); g.add(rodillo);
    const palanca = new Group(); palanca.position.set(-0.35, 0.3, -0.04); // del lado de quien la usa
    const vara = sombra(new Mesh(new CylinderGeometry(0.016, 0.016, 0.3, 6), madera)); vara.position.y = 0.15;
    const bola = sombra(new Mesh(new SphereGeometry(0.045, 10, 8), pintura('#B0302A'))); bola.position.y = 0.3;
    palanca.add(vara, bola); palanca.rotation.z = 0.5; g.add(palanca);
    const cartel = sombra(new Mesh(new BoxGeometry(0.52, 0.68, 0.012), [madera, madera, madera, madera, pintura('#FFFFFF', { map: texCartel(), shininess: 8 }), pintura(CREMA)]));
    const hoja = new Group(); hoja.add(cartel); hoja.rotation.x = -0.08; g.add(hoja);
    ponerMarcas('cartel', cartel, 0.04, -0.04, 0.009);
    piezas.cartel = { g, hoja, palanca, vSalido: 0, vDev: 0, vPalanca: 0 };
  }
  {
    // Posts: una repisa con tablitas cuadradas, una por publicación.
    const g = new Group();
    g.add(sombra(new Mesh(new BoxGeometry(0.9, 0.05, 0.34), madera), true));
    const riel = sombra(new Mesh(new BoxGeometry(0.9, 0.08, 0.04), madera)); riel.position.set(0, 0.06, -0.12); g.add(riel);
    const tablas = [];
    for (let i = 0; i < 5; i++) {
      const t = sombra(new Mesh(new BoxGeometry(0.26, 0.26, 0.03), [madera, madera, madera, madera, pintura('#FFFFFF', { map: texPost(i) }), madera]));
      const ti = new Group(); ti.add(t); ti.rotation.x = -0.18; t.position.y = 0.13; g.add(ti);
      tablas.push({ g: ti, v: 0 });
    }
    ponerMarcas('posts', g, 0.02, 0.24, 0.12);
    piezas.posts = { g, tablas, vDev: 0, n: 3 };
  }
  PIEZAS.forEach((p) => escena.add(piezas[p].g));

  // notas que reparte el jefe: del color de la ropa de quien la recibe, grandes y de pie junto a su plaquita
  const notas = PIEZAS.map((p) => {
    const mat = pintura('#FFFFFF', { map: texNota(F[p].op.color), side: DoubleSide, shininess: 6 });
    const n = sombra(new Mesh(new PlaneGeometry(NOTA.lado, NOTA.lado * 1.15), mat));
    n.scale.setScalar(0.001); escena.add(n);
    return { m: n, vuelo: -1, v: 0, color: F[p].op.color };
  });

  // letrero con el nombre del negocio, en el frente de la mesa
  const letrero = new Mesh(new PlaneGeometry(2.6, 0.4), pintura('#FFFFFF', { shininess: 10 }));
  letrero.scale.set(1, 0.001, 1); escena.add(letrero);
  let letreroNombre = '', vLetrero = 0;

  // papel picado para el festejo
  const papel = new Group(); escena.add(papel);
  const hilo = new Mesh(new CylinderGeometry(0.008, 0.008, 1, 4), pintura('#5B544C')); hilo.rotation.z = Math.PI / 2; papel.add(hilo);
  const banderas = [];
  const COL_PAPEL = ['#D23A78', '#E39A12', '#2A4FA8', '#3C7A4A', '#B0302A'];
  for (let i = 0; i < 11; i++) {
    const m = new Mesh(new PlaneGeometry(0.46, 0.58), new MeshPhongMaterial({ map: texPapel(COL_PAPEL[i % 5], i), transparent: true, alphaTest: 0.4, side: DoubleSide, shininess: 4 }));
    m.castShadow = false; papel.add(m); banderas.push({ m, v: 0 });
  }

  // aros del que actúa (el elemento encendido, en el acento de la App)
  const aros = {};
  QUIENES.forEach((k) => {
    const a = new Mesh(new RingGeometry(0.34, 0.42, 40), new MeshBasicMaterial({ color: acento, transparent: true, opacity: 0, depthWrite: false }));
    a.rotation.x = -Math.PI / 2; a.position.y = 0.006; escena.add(a); aros[k] = { m: a, v: 0 };
  });

  // ---- estado ----------------------------------------------------------------------------------
  let M = modeloVacio();
  M.prenda = (op.vestido && op.vestido.prenda) || 'sombrero';
  let D = DISPOSICION.ancho, modo = 'ancho', retrato = null;
  let actual = null;          // {a, dur, t, prisa, fin, listo}
  let encendidos = [];
  const reducir = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let quieto = !!reducir.matches;
  const oscuro = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  let visible = true, vivo = true, primer = true;
  const tiempos = [];
  // pose actual (v) y objetivo (t) de cada figura
  const POSE0 = () => ({ x: 0, z: 0, y: 0, giro: 0, inclina: 0, cabX: 0, cabY: 0, cabZ: 0, bIx: 0, bIz: -0.1, bDx: 0, bDz: 0.1, hombro: 0, apagado: 0 });
  const pose = {}, obj = {}, andar = {};
  QUIENES.forEach((k) => { pose[k] = POSE0(); obj[k] = POSE0(); andar[k] = { d: 0, amp: 0 }; });
  const vis = {};          // objetivos de utilería
  let vPapel = 0;

  function casa(k) { const [x, z] = D.casa[k]; return { x, z }; }
  // El revisor sella desde atrás de cada pieza, de frente a quien mira; camina por el pasillo de atrás.
  function puesto(p) { const [x, z] = D.pieza[p]; return { x: x + (D.lado || 0), z: z - D.atras }; }
  function carril(p) { const [x] = D.pieza[p]; return { x: x + (D.lado || 0), z: D.pasillo }; }
  // r8: al devolver una pieza, Don Beto se para delante de ella y a su derecha: nadie queda entre él y la cámara
  function junto(p) { return juntoDe(D, p); }
  function aplicarDisposicion() {
    const w = caja.clientWidth || 640, h = caja.clientHeight || 300;
    const nuevo = w / h < 2.1 ? 'angosto' : 'ancho';
    modo = nuevo; D = DISPOSICION[nuevo];
    mesa.scale.set(D.mesa.w, 1, D.mesa.d); mesa.position.set(0, -0.25, D.mesa.z);
    PIEZAS.forEach((p) => { const [x, z] = D.pieza[p]; piezas[p].g.position.set(x, 0, z); });
    const fz = D.mesa.z + D.mesa.d / 2 + 0.004;
    letrero.position.set(0, -0.25, fz);
    const pp = D.papel;
    papel.position.set(0, pp.y, pp.z);
    hilo.scale.y = pp.a - pp.de; hilo.position.x = (pp.a + pp.de) / 2;
    banderas.forEach((b, i) => { b.m.visible = i < pp.n; b.m.position.x = pp.de + ((i + 0.5) * (pp.a - pp.de)) / pp.n; });
    // en escritorio las plaquitas un 40 % más grandes, para que se lean (r7, c4)
    QUIENES.forEach((k) => { F[k].placa.scale.setScalar(modo === 'ancho' ? PLACA_ANCHO : 1); });
    QUIENES.forEach((k) => { const c = casa(k); if (!pose[k].puesto) { pose[k].x = c.x; pose[k].z = c.z; pose[k].puesto = true; } });
    encuadrar();
  }
  // La distancia a la que una caja cabe en cuadro, mirando a *mira* desde la elevación *elev*.
  function encajar(caj, mira, elev) {
    const centro = new Vector3(...mira);
    const dir = new Vector3(0, Math.sin(elev), Math.cos(elev));
    const esquinas = [];
    for (let i = 0; i < 8; i++) esquinas.push(new Vector3(caj[i & 1 ? 1 : 0], caj[i & 2 ? 3 : 2], caj[i & 4 ? 5 : 4]));
    let lo = 1, hi = 60;
    for (let k = 0; k < 24; k++) {
      const d = (lo + hi) / 2;
      camara.position.copy(centro).addScaledVector(dir, d); camara.lookAt(centro); camara.updateProjectionMatrix(); camara.updateMatrixWorld();
      const cabe = esquinas.every((p) => { const q = p.clone().project(camara); return Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.95 && q.z < 1; });
      if (cabe) hi = d; else lo = d;
    }
    return { x: centro.x, y: centro.y, z: centro.z, d: hi, elev };
  }
  // Cámara: en el ancho, siempre el plano general. En el celular (angosto) se acerca a quien trabaja;
  // el plano general queda para repartir y para el final.
  const cam = { x: 0, y: 0, z: 0, d: 10, elev: 0.4, lista: false };
  let camObj = null, foco = null, alzar = false; // alzar: Don Beto va por el pasillo de atrás (r4)
  let trabajan = []; // r7: las muñecas que trabajan en la acción de ahora; quedan enteras en cuadro
  let elevFoco = null; // r8: en el reparto la cámara mira más desde arriba, para que el atril no tape la plaquita de Chuy
  const fueraDe = (b) => b.x0 < -1 || b.x1 > 1 || b.y0 < -1 || b.y1 > 1;
  const GENERAL = ['repartir', 'listo', 'fallo', 'rechazo', 'pausa', 'nuevo', 'esperar'];
  function cajaDe(quienes) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const meter = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
    quienes.forEach((k) => {
      const c = casa(k); meter(c.x, c.z);
      if (PIEZAS.includes(k)) { const [x, z] = D.pieza[k]; meter(x, z); }
      if (k === 'revisor' && M.revisorEn) { const s = puesto(M.revisorEn); meter(s.x, s.z); }
      if (k === 'revisor' && M.revisorJunto) { const s = junto(M.revisorJunto); meter(s.x, s.z); }
    });
    if (alzar && obj.revisor && Number.isFinite(obj.revisor.x)) meter(obj.revisor.x, obj.revisor.z); // Don Beto donde va ahora
    // r5: quien quede en ese tramo de la mesa entra entero al cuadro, para que ninguna cabeza quede cortada
    const a0 = Math.max(2.8, x1 - x0 + 1.2) * MARGEN_FOCO / 2 + 0.3, c0 = (x0 + x1) / 2;
    // shortcut: solo mientras Don Beto camina; en el reparto ensanchaba el acercamiento a Rosa (r5, celular.mjs)
    if (alzar) QUIENES.forEach((k) => { if (quienes.includes(k)) return; const c = casa(k); if (Math.abs(c.x - c0) <= a0) meter(c.x, c.z); });
    const ancho = Math.max(2.8, x1 - x0 + 1.2), cx = (x0 + x1) / 2;
    return { caj: agrandarCaja([cx - ancho / 2, cx + ancho / 2, -0.05, 1.8, z0 - 0.5, z1 + 0.55], MARGEN_FOCO), mira: [cx, 0.72, (z0 + z1) / 2] };
  }
  function encuadrar(soloCamara) {
    const marco = retrato || caja;
    const w = marco.clientWidth || 640, h = marco.clientHeight || 300;
    camara.aspect = w / h;
    let caj = D.caja, mira = D.mira, elev = D.elev;
    if (retrato) {
      const c = casa('jefe');
      caj = [c.x - 0.62, c.x + 0.62, 0.0, 1.85, c.z - 0.45, c.z + 0.45]; mira = [c.x, 0.95, c.z]; elev = 0.14;
    } else if (modo === 'ancho' && alzar) {
      elev = ELEV_SELLO_ANCHO;
      caj = D.caja.slice(); caj[4] = Math.min(caj[4], D.pasillo - 0.4); // y el pasillo de atrás entra en el cuadro
    } else if (modo === 'angosto' && foco && foco.length) {
      const b = cajaDe(foco); caj = b.caj; mira = b.mira; elev = alzar ? ELEV_RUTA : elevFoco || 0.4;
      // r10 (r9-impeccable N10): mientras alguien trabaja, la tabla con el nombre del negocio entra entera
      if (LETRERO_EN_TRABAJO && !alzar && trabajan.length && M.letrero) {
        caj = cajaConLetrero(caj, D);
        mira = [(caj[0] + caj[1]) / 2, mira[1], (caj[4] + caj[5]) / 2];
      }
    }
    camObj = encajar(caj, mira, elev);
    // r6: con la cámara ya asentada, ninguna cabeza en cuadro queda cortada (con sombrero): quien quede en la
    // orilla entra entero y la cámara se abre lo necesario, también en el plano general.
    // r7 (r8 A-F1): y quien trabaja queda entero dentro del cuadro, a 390 y a 1280.
    for (let i = 0; i < 3 && !retrato; i++) {
      verDesde(camObj);
      const fuera = QUIENES.filter((k) => cabezaCortada(cajaCabeza(k)) || (trabajan.includes(k) && fueraDe(cajaCuerpo(k))));
      if (!fuera.length) break;
      caj = caj.slice();
      fuera.forEach((k) => {
        const c = new Vector3(), s = F[k].op.escala || 1; F[k].cabeza.getWorldPosition(c);
        caj[0] = Math.min(caj[0], c.x - 0.35 * s); caj[1] = Math.max(caj[1], c.x + 0.35 * s); caj[3] = Math.max(caj[3], c.y + 0.4 * s);
        caj[4] = Math.min(caj[4], c.z - 0.35 * s); caj[5] = Math.max(caj[5], c.z + 0.35 * s);
        if (trabajan.includes(k)) caj[2] = Math.min(caj[2], -0.05);
      });
      camObj = encajar(caj, mira, elev);
    }
    if (!cam.lista || retrato || quieto) { Object.assign(cam, camObj); cam.lista = true; }
    ponerCamara();
    if (!soloCamara) renderer.setSize(w, h, false);
    pedir();
  }
  // La caja de una cabeza en pantalla (-1 a 1), con el sombrero o el peinado arriba (r5); la usan encuadrar y _sonda.
  function cajaCabeza(k, rx = 0.23, arriba = 0.33, abajo = 0.23) {
    const f = F[k], s = f.op.escala || 1, c = new Vector3(), v = new Vector3(); f.cabeza.getWorldPosition(c);
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    [[-rx, arriba], [rx, arriba], [-rx, -abajo], [rx, -abajo]].forEach(([dx, dy]) => {
      v.set(c.x + dx * s, c.y + dy * s, c.z).project(camara);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    });
    return { x0, x1, y0, y1 };
  }
  // La figura entera en pantalla, de la base al sombrero (r7); fueraDe: alguna orilla se sale del cuadro.
  function cajaCuerpo(k) {
    const c = new Vector3(), s = F[k].op.escala || 1; F[k].cabeza.getWorldPosition(c);
    return cajaCabeza(k, 0.3, 0.33, c.y / s);
  }
  // pone la cámara donde va a quedar (para medir antes de moverla); ponerCamara la regresa a donde va
  function verDesde(o) {
    camara.position.set(o.x, o.y, o.z).addScaledVector(new Vector3(0, Math.sin(o.elev), Math.cos(o.elev)), o.d);
    camara.lookAt(o.x, o.y, o.z); camara.updateProjectionMatrix(); camara.updateMatrixWorld();
  }
  function ponerCamara() {
    const c = new Vector3(cam.x, cam.y, cam.z);
    camara.position.copy(c).addScaledVector(new Vector3(0, Math.sin(cam.elev), Math.cos(cam.elev)), cam.d);
    camara.lookAt(c); camara.updateProjectionMatrix();
  }
  function enfocar(a) {
    const antes = trabajan.join();
    trabajan = GENERAL.includes(a.tipo) ? [] : (a.actores || []).filter((k) => PIEZAS.includes(k));
    if (modo !== 'angosto' && !retrato) {
      // r9: en la escena ancha la cámara también sube mientras Don Beto sella o marca, para que nadie lo tape
      const sube = a.tipo === 'sellar' || a.tipo === 'marcar', cambia = sube !== alzar;
      alzar = sube;
      if (cambia || trabajan.join() !== antes) encuadrar(true);
      return;
    }
    if (modo !== 'angosto' || retrato) return;
    let q = (a.actores || []).filter((k) => QUIENES.includes(k));
    // el revisor recorre las piezas: se encuadran él y todas las que va a sellar
    if (a.tipo === 'sellar' || a.tipo === 'marcar') q = ['revisor', ...((a.datos && a.datos.piezas) || PIEZAS)];
    // r8: al sellar, el cuadro tiene a toda la cuadrilla y no se corre (antes seguía a Don Beto y cortaba a Chuy y Lupe)
    if (SELLO_ENTERO && (a.tipo === 'sellar' || a.tipo === 'marcar')) q = QUIENES.slice();
    elevFoco = null;
    foco = GENERAL.includes(a.tipo) || !q.length ? null : q; alzar = a.tipo === 'sellar' || a.tipo === 'marcar';
    encuadrar(true);
  }

  // Pose base: lo que M dice que es verdad ahora (manos alzadas, hombros encogidos...).
  function base(k, o) {
    const c = casa(k);
    o.x = c.x; o.z = c.z; o.giro = 0; o.cabX = k === 'jefe' || k === 'revisor' ? 0.04 : 0.16;
    if (k === 'revisor' && M.revisorEn) { const s = puesto(M.revisorEn); o.x = s.x; o.z = s.z; o.giro = 0; }
    if (k === 'revisor' && M.revisorJunto) { const s = junto(M.revisorJunto); o.x = s.x; o.z = s.z; o.giro = 0; }
    if (M.mano === k) { o.bDz = 2.7; o.bDx = -0.15; o.cabX = -0.08; }
    if (M.final === 'fallo') {
      if (k === 'jefe') { o.bIz = -1.0; o.bDz = 1.0; o.bIx = -0.6; o.bDx = -0.6; o.hombro = 0.06; o.cabZ = 0.26; o.cabX = 0.14; }
      else o.cabX = 0.34;
    }
    if (M.final === 'rechazo' && k === 'jefe') { o.cabX = 0.22; o.bIx = -0.3; o.bDx = -0.3; o.bIz = 0.3; o.bDz = -0.3; }
    if (M.final === 'pausa' && k === 'jefe') { o.bIx = -1.2; o.bDx = -1.2; o.bIz = 0.55; o.bDz = -0.55; o.cabX = 0.08; }
    if (M.final === 'listo') { o.cabZ = k === 'jefe' ? 0.1 : (QUIENES.indexOf(k) % 2 ? -0.08 : 0.08); o.cabX = -0.05; }
    if (k === 'jefe' && M.libreta) { o.bIx = -0.9; }
  }
  function visBase() {
    vis.hojaJefe = M.hojaJefe; vis.hojaRevisor = M.hojaRevisor; vis.libreta = M.libreta; vis.lapizJefe = M.libreta;
    vis.lapizPosts = 1; vis.mazo = 1; vis.lupa = M.mano === 'revisor' ? 0 : 1; vis.sello = M.hojaRevisor ? 0 : 1;
    vis.paletaJefe = M.mano === 'jefe' ? 1 : 0; vis.paletaRevisor = M.mano === 'revisor' ? 1 : 0;
  }

  // ---- acciones -------------------------------------------------------------------------------
  // Cada una: inicio(M) al empezar, paso(u, s) mientras corre (u de 0 a 1, s en segundos) y fin(M).
  // En «reducir movimiento», o recomponiendo lo que ya pasó, solo corren inicio y fin.
  function hacer(a) {
    const d = a.datos || {};
    const A = { dur: DURA[a.tipo] || 1.2, inicio() {}, paso() {}, fin() {} };
    const limpiar = (x) => { if (x !== 'revisor') M.revisorEn = null; M.revisorJunto = null; M.mano = null; if (a.tipo !== 'listo') M.guirnalda = 0; M.final = null; };
    const quitarNota = (p) => { M.notas = M.notas.filter((n) => n !== p); };
    A.inicio = () => limpiar();
    switch (a.tipo) {
      case 'nuevo':
        A.inicio = () => { const pr = M.prenda; M = modeloVacio(); M.prenda = pr; };
        break;
      case 'esperar':
        A.paso = (u) => { obj.jefe.cabX += -0.15 * ventana(u, 0.1, 0.9); };
        break;
      case 'recibir':
        A.paso = (u) => { obj.jefe.bIx = -0.9 * ventana(u, 0.1, 0.95); if (u > 0.35) M.hojaJefe = 1; };
        A.fin = () => { M.hojaJefe = 1; };
        break;
      case 'leer_foto': case 'leer_respuesta':
        A.inicio = () => { limpiar(); M.hojaJefe = 1; };
        A.paso = (u) => {
          const w = ventana(u, 0.05, 0.92);
          obj.jefe.bIx = -1.25 * w; obj.jefe.bIz = -0.1 + 0.25 * w;
          obj.jefe.cabX = 0.04 + 0.32 * w; obj.jefe.cabY = 0.16 * w * ola(u, 0.15, 0.85, 2);
        };
        break;
      case 'preguntar': {
        const quien = d.quien === 'revisor' ? 'revisor' : 'jefe';
        A.inicio = () => { limpiar(quien); };
        A.paso = (u) => { if (u > 0.08) M.mano = quien; obj[quien].bDz += 0.18 * ola(u, 0.3, 0.95, 2) * ventana(u, 0.3, 1); obj[quien].y = 0.06 * ventana(u, 0.05, 0.3, 0.1); };
        A.fin = () => { M.mano = quien; };
        break;
      }
      case 'repartir': {
        const ps = (d.piezas && d.piezas.length ? d.piezas : PIEZAS).filter((p) => PIEZAS.includes(p));
        let enCuadro = null;
        if (modo === 'angosto') A.dur = 3.6; // que dé tiempo a la cámara de ir con cada nota
        A.paso = (u) => {
          ps.forEach((p, i) => {
            const a0 = 0.12 + i * 0.25, a1 = a0 + 0.3;
            const n = notas[PIEZAS.indexOf(p)];
            // en el celular la cámara pasa de muñeca en muñeca con cada nota (r7, c1)
            if (modo === 'angosto' && u >= a0 && u < a1 + 0.1 && enCuadro !== p) { enCuadro = p; foco = ['jefe', p]; elevFoco = ELEV_REPARTO; encuadrar(true); }
            if (u >= a0 && u < a1) { n.vuelo = (u - a0) / (a1 - a0); obj.jefe.bDx = -1.3 * Math.sin(n.vuelo * Math.PI); obj.jefe.giro = 0.35; }
            else if (u >= a1) { n.vuelo = -1; if (!M.notas.includes(p)) M.notas.push(p); obj[p].bDz = 1.6 * ventana(u, a1 - 0.06, a1 + 0.14, 0.05); }
          });
        };
        A.fin = () => { notas.forEach((n) => { n.vuelo = -1; }); ps.forEach((p) => { if (!M.notas.includes(p)) M.notas.push(p); }); M.hojaJefe = 0; };
        break;
      }
      case 'trabajar': {
        // Solo quien tiene una pieza pendiente o devuelta (lo decide el guion).
        const ps = (d.piezas || a.actores || []).filter((p) => PIEZAS.includes(p));
        A.paso = (u) => { ps.forEach((p, i) => { const w = ventana(u, 0.05 + i * 0.1, 0.8 + i * 0.06); obj[p].inclina = 0.14 * w; obj[p].cabX += 0.2 * w; }); };
        break;
      }
      case 'armar_pagina':
        A.inicio = () => { limpiar(); quitarNota('pagina'); if (d.rehacer) { M.pagina.bloques = 0; M.pagina.subida = 0; } M.pagina.marca = null; M.pagina.devuelta = 0; };
        A.paso = (u) => {
          const desde = d.rehacer ? 0.22 : 0.08;
          if (u > desde) M.pagina.bloques = Math.max(M.pagina.bloques, Math.min(5, Math.ceil(((u - desde) / (0.88 - desde)) * 5)));
          const w = ventana(u, 0.04, 0.95);
          obj.pagina.bDx = -1.1 * w + 0.45 * w * ola(u, desde, 0.9, 5); obj.pagina.inclina = 0.12 * w; obj.pagina.cabX = 0.16 + 0.18 * w;
          if (d.rehacer && u < 0.22) obj.pagina.cabY = 0.3 * ola(u, 0, 0.22, 1.5);
        };
        A.fin = () => { M.pagina.bloques = 5; };
        break;
      case 'publicar_pagina':
        A.paso = (u) => { if (u > 0.3) M.pagina.subida = 1; const w = ventana(u, 0.08, 0.8); obj.pagina.bIz = -0.1 - 2.3 * w; obj.pagina.bDz = 0.1 + 2.3 * w; obj.pagina.y = 0.05 * w; };
        A.fin = () => { M.pagina.subida = 1; };
        break;
      case 'imprimir_cartel':
        A.inicio = () => { limpiar(); quitarNota('cartel'); if (d.rehacer) M.cartel.salido = 0; M.cartel.marca = null; M.cartel.devuelta = 0; };
        A.paso = (u) => {
          const w = ventana(u, 0.05, 0.85), golpe = Math.max(0, ola(u, 0.12, 0.72, 2));
          obj.cartel.bDx = -0.95 * w - 0.35 * golpe; obj.cartel.inclina = 0.1 * w; obj.cartel.cabX = 0.3 * w + 0.16;
          piezas.cartel.palanca.userData.golpe = golpe;
          if (u > 0.4) M.cartel.salido = 1;
        };
        A.fin = () => { M.cartel.salido = 1; piezas.cartel.palanca.userData.golpe = 0; };
        break;
      case 'escribir_posts': {
        const n = clamp(d.n || 3, 1, 5);
        A.inicio = () => { limpiar(); quitarNota('posts'); if (d.rehacer) M.posts.n = 0; M.posts.marca = null; M.posts.devuelta = 0; piezas.posts.n = n; };
        A.paso = (u) => {
          const desde = d.rehacer ? 0.2 : 0.06;
          if (u > desde) M.posts.n = Math.max(M.posts.n, Math.min(n, Math.ceil(((u - desde) / (0.9 - desde)) * n)));
          const w = ventana(u, 0.04, 0.95);
          obj.posts.bDx = -0.95 * w; obj.posts.bDz = 0.1 + 0.12 * w * ola(u, 0.05, 0.95, 9); obj.posts.cabX = 0.16 + 0.22 * w; obj.posts.inclina = 0.1 * w;
        };
        A.fin = () => { M.posts.n = n; };
        break;
      }
      case 'revisar':
        A.paso = (u) => { const w = ventana(u, 0.1, 0.9); obj.revisor.bDx = -1.35 * w; obj.revisor.bDz = 0.1 + 0.3 * w; obj.revisor.cabX = 0.1 * w; obj.revisor.cabY = -0.2 * w; };
        break;
      case 'leer_menu':
        A.inicio = () => { limpiar(); M.hojaRevisor = 1; };
        A.paso = (u) => {
          const w = ventana(u, 0.06, 0.92);
          obj.revisor.bIx = -1.1 * w; obj.revisor.bIz = -0.1 + 0.3 * w; obj.revisor.bDx = -1.2 * w; obj.revisor.bDz = 0.1 - 0.15 * w;
          obj.revisor.cabX = 0.34 * w; obj.revisor.cabY = 0.14 * w * ola(u, 0.15, 0.85, 2);
        };
        break;
      case 'sellar': case 'marcar': {
        // Por el pasillo de atrás, de frente, solo a las piezas de este encargo; unos 4 s en total.
        const delPlan = (d.piezas && d.piezas.length ? d.piezas : PIEZAS).filter((p) => PIEZAS.includes(p));
        const orden = ['posts', 'cartel', 'pagina'].filter((p) => delPlan.includes(p));
        const ruta = [casa('revisor')];
        const nodos = [];
        let s = 0, prev = ruta[0];
        const VEL = 6, PARADA = modo === 'angosto' ? 0.85 : 0.6;
        let enCuadro = null;
        const ir = (p, extra) => { s += Math.hypot(p.x - prev.x, p.z - prev.z) / VEL; nodos.push(Object.assign({ t: s, p }, extra)); prev = p; };
        // en el celular espera un momento en su lugar mientras la cámara sube (r4), para que nadie lo tape al salir
        if (modo === 'angosto' && !quieto) { s = 0.5; nodos.push({ t: s, p: prev }); }
        ir({ x: prev.x, z: D.pasillo });
        orden.forEach((pz) => {
          ir(carril(pz));
          ir(puesto(pz), { pieza: pz });
          s += PARADA; nodos.push({ t: s, p: prev, pieza: pz, sale: true });
          ir(carril(pz));
        });
        // y vuelve a su lugar por el mismo pasillo
        ir({ x: casa('revisor').x, z: D.pasillo });
        ir(casa('revisor'));
        A.dur = s + 0.2;
        const marcasDe = d.marcas || {};
        A.inicio = () => { limpiar('revisor'); M.hojaRevisor = 0; };
        A.paso = (u, seg) => {
          let a0 = { t: 0, p: ruta[0] }, b0 = nodos[0];
          for (let i = 0; i < nodos.length; i++) { if (seg >= nodos[i].t) { a0 = nodos[i]; b0 = nodos[i + 1] || nodos[i]; } }
          const k = b0.t > a0.t ? clamp((seg - a0.t) / (b0.t - a0.t)) : 1;
          const r = obj.revisor;
          r.x = a0.p.x + (b0.p.x - a0.p.x) * k; r.z = a0.p.z + (b0.p.z - a0.p.z) * k;
          if (modo === 'angosto' && !quieto && !SELLO_ENTERO) encuadrar(true); // la cámara lo sigue para que no se salga del cuadro (r5)
          const parado = a0.pieza && !a0.sale;
          // en el celular la cámara va con él, a la pieza que va a sellar
          const va = b0.pieza || a0.pieza;
          if (modo === 'angosto' && !SELLO_ENTERO && va && va !== enCuadro) { enCuadro = va; foco = [va]; alzar = true; encuadrar(true); }
          if (!parado) { const dx = b0.p.x - a0.p.x, dz = b0.p.z - a0.p.z; if (Math.abs(dx) > Math.abs(dz) + 0.01) r.giro = Math.atan2(dx, dz); else r.giro = 0; } // al entrar y salir, de frente
          else {
            r.giro = 0;
            const l = clamp((seg - a0.t) / PARADA);
            const sella = !!marcasDe[a0.pieza];
            // mira con la lupa y, si hay resultado, baja el sello con un golpe
            r.bDx = -1.2 * ventana(l, 0.0, sella ? 0.5 : 0.95, 0.12); r.cabX = 0.3 * ventana(l, 0, 0.9, 0.15);
            if (sella) {
              r.bIx = -1.4 * ventana(l, 0.4, 0.95, 0.1) + 0.6 * ventana(l, 0.58, 0.72, 0.05);
              if (l > 0.64) M[a0.pieza].marca = marcasDe[a0.pieza];
            }
          }
        };
        A.fin = () => { orden.forEach((p) => { if (marcasDe[p]) M[p].marca = marcasDe[p]; }); M.revisorEn = null; };
        break;
      }
      case 'devolver': {
        const ps = (d.piezas || []).filter((p) => PIEZAS.includes(p));
        const deJefe = d.origen === 'persona', delRevisor = d.origen === 'revisor';
        A.inicio = () => { limpiar(); if (delRevisor && ps.length) M.revisorJunto = ps[0]; };
        A.paso = (u) => {
          ps.forEach((p, i) => {
            const a0 = 0.1 + i * 0.22, a1 = a0 + 0.35;
            if (u > a0 + 0.15) { M[p].devuelta = 1; M[p].marca = delRevisor ? 'fallo' : null; }
            if (deJefe) {
              const n = notas[PIEZAS.indexOf(p)];
              if (u >= a0 && u < a1) { n.vuelo = (u - a0) / (a1 - a0); obj.jefe.bDx = -1.3 * Math.sin(n.vuelo * Math.PI); obj.jefe.giro = 0.35; }
              else if (u >= a1) { n.vuelo = -1; if (!M.notas.includes(p)) M.notas.push(p); }
            } else obj.revisor.bDx = -1.0 * ventana(u, 0.05, 0.8);
            obj[p].cabY = 0.28 * ola(u, a0 + 0.2, a0 + 0.55, 1.5) * ventana(u, a0 + 0.2, a0 + 0.55, 0.05);
          });
        };
        A.fin = () => { notas.forEach((n) => { n.vuelo = -1; }); ps.forEach((p) => { M[p].devuelta = 1; M[p].marca = delRevisor ? 'fallo' : null; if (deJefe && !M.notas.includes(p)) M.notas.push(p); }); };
        break;
      }
      case 'tropiezo': {
        const q = (a.actores && a.actores[0]) || 'jefe';
        A.paso = (u) => { const w = ventana(u, 0.05, 0.95); obj[q].cabY = 0.35 * ola(u, 0.05, 0.85, 2.5) * w; obj[q].bIz -= 0.4 * w; obj[q].bDz += 0.4 * w; obj[q].hombro = 0.04 * w; };
        break;
      }
      case 'subir_piezas': {
        const ps = (d.piezas || ['cartel', 'posts']).filter((p) => PIEZAS.includes(p));
        A.paso = (u) => {
          ps.forEach((p, i) => { piezas[p].g.userData.salto = 0.12 * ventana(u, 0.1 + i * 0.3, 0.45 + i * 0.3, 0.12); });
          piezas.pagina.g.userData.salto = 0.06 * ventana(u, 0.65, 0.95, 0.1);
        };
        A.fin = () => { PIEZAS.forEach((p) => { piezas[p].g.userData.salto = 0; }); };
        break;
      }
      case 'listo': {
        // «listo» es hecho y revisado, pero solo de las piezas de este encargo (las del plan o las que se hicieron).
        const ps = (d.piezas || []).filter((p) => PIEZAS.includes(p));
        const completo = () => {
          M.final = 'listo'; M.notas = []; M.revisorEn = null;
          if (ps.includes('pagina')) { M.pagina.bloques = 5; M.pagina.subida = 1; }
          if (ps.includes('cartel')) M.cartel.salido = 1;
          if (ps.includes('posts') && !M.posts.n) { M.posts.n = 3; piezas.posts.n = 3; }
          ps.forEach((p) => { M[p].marca = 'ok'; M[p].devuelta = 0; });
        };
        A.inicio = () => { limpiar(); completo(); };
        A.paso = (u) => {
          if (u > 0.05) M.guirnalda = 1;
          QUIENES.forEach((k, i) => {
            const a0 = 0.08 + i * 0.05;
            obj[k].y = 0.16 * Math.abs(Math.sin(clamp((u - a0) / 0.5) * Math.PI * 2));
            if (k === 'jefe') { const w = ventana(u, 0.1, 0.75); obj.jefe.bIz = -0.1 - 2.5 * w; obj.jefe.bDz = 0.1 + 2.5 * w; }
          });
        };
        A.fin = () => { completo(); M.guirnalda = 1; };
        break;
      }
      case 'fallo':
        A.inicio = () => { limpiar(); M.final = 'fallo'; };
        // se encoge de hombros dos veces, bien marcado, y se queda con los brazos abiertos
        A.paso = (u) => { const w = Math.max(0, ola(u, 0.1, 0.7, 2)); obj.jefe.hombro = 0.05 + 0.07 * w; obj.jefe.y = -0.03 * ventana(u, 0.2, 0.7); };
        break;
      case 'pausa':
        // sin turnos de Kiro: no es un fracaso; el jefe se cruza de brazos y espera, sin cara triste
        A.inicio = () => { limpiar(); M.final = 'pausa'; };
        A.paso = (u) => { obj.jefe.cabY = 0.2 * ola(u, 0.1, 0.7, 1) * ventana(u, 0.1, 0.7); };
        break;
      case 'rechazo':
        A.inicio = () => { limpiar(); M.final = 'rechazo'; };
        A.paso = (u) => { obj.jefe.cabY = 0.4 * ola(u, 0.05, 0.8, 3) * ventana(u, 0.05, 0.8); };
        break;
      case 'vestirse': {
        // se acomoda lo que trae en la cabeza: manos arriba, cambio, un saltito
        const v = d.vestido || {};
        A.dur = 1.5;
        A.paso = (u) => {
          const w = ventana(u, 0.05, 0.6);
          obj.jefe.bIz = -0.1 - 2.2 * w; obj.jefe.bDz = 0.1 + 2.2 * w; obj.jefe.bIx = obj.jefe.bDx = -0.4 * w;
          if (u > 0.35 && v.prenda) M.prenda = v.prenda;
          obj.jefe.y = 0.1 * ventana(u, 0.55, 0.85, 0.1);
        };
        A.fin = () => { if (v.prenda) M.prenda = v.prenda; };
        break;
      }
      case 'anotar': {
        const v = d.vestido || {};
        A.inicio = () => { limpiar(); M.libreta = 1; };
        A.paso = (u) => {
          const w = ventana(u, 0.04, 0.55);
          obj.jefe.bDx = -0.9 * w; obj.jefe.bDz = 0.1 - 0.25 * w + 0.12 * w * ola(u, 0.06, 0.5, 6); obj.jefe.cabX = 0.04 + 0.3 * w;
          if (u > 0.55) { M.libreta = 0; if (v.prenda) M.prenda = v.prenda; if (v.negocio) M.letrero = v.negocio; obj.jefe.y = 0.12 * ventana(u, 0.56, 0.8, 0.1); }
        };
        A.fin = () => { M.libreta = 0; if (v.prenda) M.prenda = v.prenda; if (v.negocio) M.letrero = v.negocio; };
        break;
      }
      default:
        A.dur = 0.6;
    }
    return A;
  }

  // ---- un cuadro --------------------------------------------------------------------------------
  const vMarca = {};
  function cuadro(dt) {
    let mueve = false;
    // objetivos
    QUIENES.forEach((k) => { Object.assign(obj[k], POSE0()); base(k, obj[k]); });
    visBase();
    if (actual) {
      actual.t += dt * actual.prisa;
      const u = clamp(actual.t / actual.A.dur);
      actual.A.paso(u, Math.min(actual.t, actual.A.dur));
      if (u >= 1) terminar();
      mueve = true;
    }
    // encendidos: los que actúan; los demás bajan un tono
    QUIENES.forEach((k) => { obj[k].apagado = encendidos.length && !encendidos.includes(k) ? 1 : 0; });
    const k0 = quieto;
    QUIENES.forEach((k) => {
      const p = pose[k], o = obj[k], f = F[k];
      const px = p.x, pz = p.z;
      for (const c in o) {
        if (c === 'puesto') continue;
        const tau = c === 'x' || c === 'z' ? 0.12 : c === 'apagado' ? 0.25 : 0.085;
        const n = seguir(p[c], o[c], dt, tau, k0);
        if (Math.abs(n - o[c]) > 0.0005) mueve = true; else p[c] = o[c];
        p[c] = Math.abs(n - o[c]) > 0.0005 ? n : o[c];
      }
      // pasitos: al moverse de lugar, rebota como un juguete que camina
      const paso = Math.hypot(p.x - px, p.z - pz), an = andar[k];
      an.d += paso;
      an.amp = seguir(an.amp, paso / Math.max(dt, 1e-3) > 0.3 ? 1 : 0, dt, 0.08, k0);
      if (an.amp > 0.001) mueve = true; else an.amp = 0;
      const bote = k0 ? 0 : Math.abs(Math.sin(an.d * 9)) * 0.07 * an.amp;
      f.raiz.position.set(p.x, p.y + bote, p.z);
      f.raiz.rotation.y = p.giro;
      f.cuerpo.rotation.x = p.inclina;
      f.cuerpo.rotation.z = k0 ? 0 : Math.sin(an.d * 9) * 0.05 * an.amp;
      f.cabeza.rotation.set(p.cabX, p.cabY, p.cabZ);
      f.ponerCara(M.final === 'fallo' || M.final === 'rechazo');
      f.bI.a.rotation.set(p.bIx, 0, p.bIz); f.bD.a.rotation.set(p.bDx, 0, p.bDz);
      f.bI.a.position.y = f.bD.a.position.y = 0.74 + p.hombro;
      const tonoF = 1 - 0.3 * p.apagado;
      f.mats.forEach(([m, c]) => m.color.setRGB(c.r * tonoF, c.g * tonoF, c.b * tonoF));
      const ar = aros[k];
      ar.v = seguir(ar.v, encendidos.includes(k) ? 1 : 0, dt, 0.15, k0);
      if (Math.abs(ar.v - (encendidos.includes(k) ? 1 : 0)) > 0.002) mueve = true;
      ar.m.material.opacity = 0.85 * ar.v; ar.m.visible = (!retrato || k === 'jefe') && ar.v > 0.01;
      ar.m.position.x = p.x; ar.m.position.z = p.z;
      ar.m.scale.setScalar(k === 'jefe' ? 1.12 : 1);
    });
    // utilería
    for (const n in P) {
      const t = vis[n] ? 1 : 0, u = P[n];
      u.v = seguir(u.v, t, dt, 0.09, k0);
      if (Math.abs(u.v - t) > 0.002) mueve = true; else u.v = t;
      u.obj.scale.setScalar(Math.max(0.001, u.v));
    }
    // sombrero del jefe
    ['sombrero', 'gorra', 'paliacate'].forEach((s) => {
      const t = M.prenda === s ? 1 : 0, o = sombreros[s];
      o.userData.v = seguir(o.userData.v || 0, t, dt, 0.11, k0);
      if (Math.abs(o.userData.v - t) > 0.002) mueve = true; else o.userData.v = t;
      const sobre = t ? 1 + 0.12 * Math.sin(Math.PI * clamp(o.userData.v)) : 1;
      o.scale.setScalar(Math.max(0.001, o.userData.v * sobre));
    });
    // página
    const pg = piezas.pagina;
    pg.bloques.forEach((b, i) => {
      const t = i < M.pagina.bloques ? 1 : 0;
      b.v = seguir(b.v, t, dt, 0.08, k0);
      if (Math.abs(b.v - t) > 0.002) mueve = true; else b.v = t;
      b.m.position.set(b.casa.x, b.casa.y + 0.45 * (1 - b.v), b.casa.z + 0.25 * (1 - b.v));
      b.m.scale.setScalar(Math.max(0.001, b.v));
    });
    // cartel
    const ct = piezas.cartel;
    ct.vSalido = seguir(ct.vSalido, M.cartel.salido, dt, 0.22, k0);
    if (Math.abs(ct.vSalido - M.cartel.salido) > 0.002) mueve = true; else ct.vSalido = M.cartel.salido;
    ct.hoja.position.set(0, 0.7 * ct.vSalido, 0.02);
    ct.hoja.visible = ct.vSalido > 0.02;
    const golpe = ct.palanca.userData.golpe || 0;
    ct.vPalanca = seguir(ct.vPalanca, golpe, dt, 0.05, k0);
    ct.palanca.rotation.z = 0.5 - 0.8 * ct.vPalanca;
    // posts
    const po = piezas.posts, nTab = po.n || 3;
    po.tablas.forEach((tb, i) => {
      const t = i < M.posts.n ? 1 : 0;
      tb.v = seguir(tb.v, t, dt, 0.08, k0);
      if (Math.abs(tb.v - t) > 0.002) mueve = true; else tb.v = t;
      const paso = nTab > 1 ? Math.min(0.29, 0.78 / (nTab - 1)) : 0;
      tb.g.position.set(-((nTab - 1) * paso) / 2 + i * paso, 0.03 + 0.3 * (1 - tb.v), (i % 2) * 0.03);
      tb.g.scale.setScalar(Math.max(0.001, tb.v));
    });
    // devueltas, subida, saltos y marcas
    PIEZAS.forEach((p) => {
      const pz = piezas[p];
      pz.vDev = seguir(pz.vDev, M[p].devuelta, dt, 0.12, k0);
      if (Math.abs(pz.vDev - M[p].devuelta) > 0.002) mueve = true; else pz.vDev = M[p].devuelta;
      const [x, z] = D.pieza[p];
      const salto = pz.g.userData.salto || 0;
      pz.sVal = seguir(pz.sVal || 0, salto, dt, 0.05, k0);
      if (Math.abs(pz.sVal - salto) > 0.002) mueve = true;
      pz.g.position.set(x, pz.sVal, z - 0.2 * pz.vDev);
      pz.g.rotation.z = 0.07 * pz.vDev;
      const mk = marcas[p], tOk = M[p].marca === 'ok' ? 1 : 0, tMal = M[p].marca === 'fallo' ? 1 : 0;
      mk.vOk = seguir(mk.vOk, tOk, dt, 0.07, k0); mk.vMal = seguir(mk.vMal, tMal, dt, 0.07, k0);
      if (Math.abs(mk.vOk - tOk) > 0.002 || Math.abs(mk.vMal - tMal) > 0.002) mueve = true; else { mk.vOk = tOk; mk.vMal = tMal; }
      // el sello cae con un golpe: crece un poco de más y se asienta
      const so = (v) => Math.max(0.001, v * (1 + 0.25 * Math.sin(Math.PI * v) * (k0 ? 0 : 1)));
      mk.ok.scale.setScalar(so(mk.vOk)); mk.mal.scale.setScalar(so(mk.vMal));
    });
    pg.vSubida = seguir(pg.vSubida, M.pagina.subida, dt, 0.14, k0);
    if (Math.abs(pg.vSubida - M.pagina.subida) > 0.002) mueve = true; else pg.vSubida = M.pagina.subida;
    pg.tabla.position.y = 0.05 + 0.12 * pg.vSubida;
    pg.bandera.scale.y = Math.max(0.001, pg.vSubida);
    // notas
    notas.forEach((n, i) => {
      const p = PIEZAS[i];
      const destino = new Vector3(...puestoNota(casa(p), modo === 'ancho' ? PLACA_ANCHO : 1));
      const t = M.notas.includes(p) || n.vuelo >= 0 ? 1 : 0;
      n.v = seguir(n.v, t, dt, 0.06, k0);
      if (Math.abs(n.v - t) > 0.002) mueve = true; else n.v = t;
      if (n.vuelo >= 0) {
        // r6: sale por un lado de Chuy, a la altura de la mano baja, y vuela bajo, por debajo de las caras: lo que
        // está más cerca de la cámara y más abajo se ve más abajo, así que no pasa por delante de ninguna cara.
        const c = casa('jefe'), lado = Math.sign(destino.x - c.x) || 1, o = new Vector3(c.x + 0.5 * lado, 0.45, c.z + 0.3);
        n.m.position.lerpVectors(o, destino, n.vuelo); n.m.position.y += Math.sin(n.vuelo * Math.PI) * NOTA.arco;
        n.m.rotation.set(-0.12, 0, 0.3 * Math.sin(n.vuelo * Math.PI));
      } else { n.m.position.copy(destino); n.m.rotation.set(-0.12, 0, 0.06 * (i - 1)); } // de pie, de frente
      // en vuelo va chica y crece al llegar a su plaquita
      n.m.scale.setScalar(Math.max(0.001, n.v * (n.vuelo >= 0 ? 0.45 + 0.55 * n.vuelo : 1)));
    });
    // letrero
    if (M.letrero && M.letrero !== letreroNombre) {
      letreroNombre = M.letrero;
      if (letrero.material.map) letrero.material.map.dispose();
      letrero.material.map = texLetrero(letreroNombre); letrero.material.needsUpdate = true;
    }
    const tL = M.letrero ? 1 : 0;
    vLetrero = seguir(vLetrero, tL, dt, 0.12, k0);
    if (Math.abs(vLetrero - tL) > 0.002) mueve = true; else vLetrero = tL;
    letrero.scale.y = Math.max(0.001, vLetrero);
    // papel picado: cae bandera por bandera
    vPapel = seguir(vPapel, M.guirnalda, dt, 0.3, k0);
    if (Math.abs(vPapel - M.guirnalda) > 0.002) mueve = true; else vPapel = M.guirnalda;
    papel.visible = !retrato && vPapel > 0.01;
    banderas.forEach((b, i) => {
      const t = clamp(vPapel * 1.6 - i * 0.05);
      b.m.position.y = -0.3 + 1.4 * (1 - suave(0, 1, t));
      b.m.rotation.z = k0 ? 0 : 0.12 * Math.sin(i * 1.7) * (1 - t);
    });
    hilo.visible = vPapel > 0.5;
    // la cámara sigue a su objetivo (en el celular se acerca a quien trabaja)
    if (camObj && !retrato) {
      ['x', 'y', 'z', 'd', 'elev'].forEach((c) => {
        const n = seguir(cam[c], camObj[c], dt, 0.45, k0);
        if (Math.abs(n - camObj[c]) > 0.001) { cam[c] = n; mueve = true; } else cam[c] = camObj[c];
      });
      ponerCamara();
    }
    renderer.render(escena, camara);
    if (primer) { primer = false; if (op.alPrimerCuadro) op.alPrimerCuadro(); }
    return mueve || !!actual;
  }

  // ---- un solo bucle, que duerme cuando todo se asienta ----
  let rafId = 0, ultimo = 0;
  function pedir() {
    if (!vivo || rafId) return;
    if (!visible || document.hidden) { rafId = 0; return; }
    rafId = requestAnimationFrame(latido);
  }
  function latido(ts) {
    rafId = 0;
    const dt = ultimo ? Math.min(1 / 30, (ts - ultimo) / 1000) : 1 / 60;
    if (actual && ultimo) { tiempos.push(ts - ultimo); if (tiempos.length > 600) tiempos.shift(); }
    ultimo = ts;
    let sigue = false;
    try { sigue = cuadro(dt); } catch (err) { vivo = false; if (op.alFallar) op.alFallar(err); return; }
    if (sigue) pedir(); else ultimo = 0;
  }
  function terminar() {
    const c = actual; actual = null;
    c.A.fin();
    if (c.listo) setTimeout(c.listo, 120 / c.prisa);
  }

  // fuera de pantalla no se anima; lo que esté en curso se termina de una vez
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
    visible = es[es.length - 1].isIntersecting;
    if (!visible && actual) terminar();
    if (visible) pedir();
  }) : null;
  if (io) io.observe(caja);
  const alOcultar = () => { if (document.hidden && actual) terminar(); else pedir(); };
  document.addEventListener('visibilitychange', alOcultar);
  const alReducir = () => { quieto = !!reducir.matches; pedir(); };
  if (reducir.addEventListener) reducir.addEventListener('change', alReducir);
  const alTema = () => {
    cielo.intensity = oscuro.matches ? 1.05 : 1.25;
    acento = varCss('--anil', acento);
    pedir();
  };
  if (oscuro.addEventListener) oscuro.addEventListener('change', alTema);
  alTema();
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => { aplicarDisposicion(); }) : null;
  if (ro) ro.observe(caja);
  canvas.addEventListener("webglcontextlost", (ev) => { ev.preventDefault(); if (!vivo) return; vivo = false; if (op.alFallar) op.alFallar(new Error('se perdió el contexto WebGL')); });

  function vestir(v) {
    if (!v) return;
    if (v.color && v.color !== F.jefe.op.color) {
      F.jefe.op.color = v.color;
      const viejo = F.jefe.matCuerpo.map;
      F.jefe.matCuerpo.map = texCuerpo(v.color, F.jefe.op.flor); F.jefe.matCuerpo.needsUpdate = true;
      if (viejo) viejo.dispose();
      F.jefe.mats.forEach((par) => { if (par[0] === F.jefe.matManga) par[1].set(v.color); });
      sombreros.matGorra.color.set(v.color);
    }
    if (v.prenda) M.prenda = v.prenda;
    if (v.peinado) F.jefe.peinar(v.peinado);
    const rotulo = (v.nombre || 'Chuy') + '|' + (v.quien === 'jefa' ? 'la jefa' : 'el jefe');
    if (rotulo !== F.jefe.op.rotulo) { F.jefe.op.rotulo = rotulo; F.jefe.rotular(...rotulo.split('|')); }
    pedir();
  }
  if (op.vestido) vestir(op.vestido);
  aplicarDisposicion();

  return {
    actuar(a, prisa, listo) {
      if (actual) terminar();
      const A = hacer(a);
      A.inicio();
      encendidos = (a.actores || []).filter((k) => QUIENES.includes(k));
      if (a.tipo === 'nuevo') encendidos = [];
      enfocar(a);
      if (quieto || !visible || document.hidden) {
        A.fin();
        pedir();
        // la pose llega de una vez; el texto se queda lo bastante para leerlo
        setTimeout(listo, (quieto ? 1600 : 300) / (prisa || 1));
        return;
      }
      actual = { A, t: 0, prisa: prisa || 1, listo };
      pedir();
    },
    recomponer(lista, conservar) {
      // conservar: solo deja el resultado de lo que ya pasó (letrero, ropa) sin tocar lo que está en curso,
      // ni quién está encendido, ni la cámara.
      if (conservar) { (lista || []).forEach((a) => hacer(a).fin()); pedir(); return; }
      if (actual) terminar();
      (lista || []).forEach((a) => { const A = hacer(a); A.inicio(); A.fin(); });
      const ult = (lista || [])[lista.length - 1];
      encendidos = ult && ult.tipo !== 'nuevo' ? (ult.actores || []).filter((k) => QUIENES.includes(k)) : [];
      if (ult) enfocar(ult);
      const q = quieto; quieto = true; try { cuadro(1 / 60); } finally { quieto = q; }
      pedir();
    },
    limpiar() { if (actual) terminar(); M = Object.assign(modeloVacio(), { prenda: M.prenda }); encendidos = []; pedir(); },
    vestir,
    // La vista previa de «Tu cuadrilla» usa este mismo lienzo, de cerca y con solo el jefe a la vista.
    prestar(otra) {
      retrato = otra; otra.appendChild(canvas);
      const solo = (v) => { QUIENES.forEach((k) => { if (k !== 'jefe') F[k].raiz.visible = v; aros[k].m.visible = v && aros[k].v > 0.01; }); PIEZAS.forEach((p) => { piezas[p].g.visible = v; }); notas.forEach((n) => { n.m.visible = v; }); letrero.visible = v; papel.visible = v && vPapel > 0.01; };
      solo(false); canvas._solo = solo;
      const r = new ResizeObserver(() => encuadrar()); r.observe(otra); canvas._ro = r; encuadrar();
    },
    devolver() { retrato = null; if (canvas._ro) canvas._ro.disconnect(); if (canvas._solo) canvas._solo(true); caja.appendChild(canvas); encuadrar(); },
    medidas() {
      const t = tiempos.slice().sort((a, b) => a - b);
      const med = t.length ? t[Math.floor(t.length / 2)] : 0, p95 = t.length ? t[Math.floor(t.length * 0.95)] : 0;
      return { modo, prenda: M.prenda, letrero: M.letrero,
        notas: notas.map((n, i) => ({ pieza: PIEZAS[i], ancho: +(NOTA.lado * n.m.scale.x).toFixed(2), color: n.color, z: +n.m.position.z.toFixed(2), zFigura: casa(PIEZAS[i]).z })),
        selloPaginaDelante: marcas.pagina.ok.position.z > Math.max(...piezas.pagina.bloques.map((b) => b.casa.z)) + 0.025,
        placa: +F.pagina.placa.scale.x.toFixed(2), cuadrosMedidos: t.length, fpsMediana: med ? Math.round(1000 / med) : null, p95ms: p95 ? Math.round(p95 * 10) / 10 : null, reducir: quieto };
    },
    _modelo: () => JSON.parse(JSON.stringify(M)),
    // Para las pruebas: a quién encuadra la cámara, dónde cae cada muñeca en pantalla y cuánto tapan a Don Beto.
    _sonda() {
      const v = new Vector3(), rect = (k) => {
        const f = F[k], p = f.raiz.position, r = 0.28 * (f.op.escala || 1);
        f.cabeza.getWorldPosition(v); const top = v.y + 0.24 * (f.op.escala || 1);
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
        [[-r, 0], [r, 0], [-r, top], [r, top]].forEach(([dx, y]) => {
          v.set(p.x + dx, y, p.z).project(camara);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
        });
        v.set(p.x, 0.5, p.z).applyMatrix4(camara.matrixWorldInverse);
        return { x0, x1, y0, y1, d: -v.z };
      };
      const r = rect('revisor'), area = (r.x1 - r.x0) * (r.y1 - r.y0);
      let parte = 0, quien = null;
      QUIENES.forEach((k) => {
        if (k === 'revisor') return;
        const o = rect(k); if (o.d > r.d - 0.3) return; // solo tapa quien está más cerca de la cámara (más que un cuerpo)
        const w = Math.min(r.x1, o.x1) - Math.max(r.x0, o.x0), h = Math.min(r.y1, o.y1) - Math.max(r.y0, o.y0);
        if (w > 0 && h > 0 && (w * h) / area > parte) { parte = (w * h) / area; quien = k; }
      });
      const centro = {};
      QUIENES.forEach((k) => { const o = rect(k); centro[k] = +((o.x0 + o.x1) / 2).toFixed(2); });
      // r5: cabezas cortadas por la orilla y piezas o utilería sobre una cara (en pantalla, de -1 a 1)
      const enPantalla = (pts) => {
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9, d = Infinity;
        pts.forEach((p) => {
          v.copy(p).applyMatrix4(camara.matrixWorldInverse); d = Math.min(d, -v.z);
          v.copy(p).project(camara); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
        });
        return { x0, x1, y0, y1, d };
      };
      const caras = {}, cortadas = [], tapadas = [];
      QUIENES.forEach((k) => {
        const s = F[k].op.escala || 1, c = new Vector3(); F[k].cabeza.getWorldPosition(c);
        const caja = (rx, arriba, abajo) => enPantalla([[-rx, arriba], [rx, arriba], [-rx, -abajo], [rx, -abajo]].map(([dx, dy]) => new Vector3(c.x + dx, c.y + dy, c.z)));
        if (cabezaCortada(caja(0.23 * s, 0.33 * s, 0.23 * s))) cortadas.push(k); // con sombrero o peinado arriba
        caras[k] = caja(0.17 * s, 0.17 * s, 0.17 * s);
        caras[k].d = c.clone().applyMatrix4(camara.matrixWorldInverse).z * -1;
      });
      const cosas = [];
      PIEZAS.forEach((p) => piezas[p].g.traverse((m) => { if (m.isMesh) cosas.push(['pieza:' + p, m]); }));
      notas.forEach((n, i) => cosas.push(['nota:' + PIEZAS[i], n.m]));
      cosas.forEach(([nombre, m]) => {
        let vis = true; m.traverseAncestors((a) => { if (!a.visible) vis = false; }); if (!m.visible || !vis) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
        if (b.max.x - b.min.x < 0.01 && b.max.y - b.min.y < 0.01) return; // encogida a nada (marca sin poner)
        const r = enPantalla([0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)));
        QUIENES.forEach((k) => { if (tapaCara(caras[k], r) && !tapadas.some((t) => t.quien === k && t.cosa === nombre)) tapadas.push({ quien: k, cosa: nombre }); });
      });
      // r6: ¿la cámara sigue yendo a su encuadre? (las cabezas se cuentan aparte en movimiento y asentada)
      const mueve = !!camObj && ['x', 'y', 'z', 'elev'].some((c) => Math.abs(cam[c] - camObj[c]) > 0.02) || (!!camObj && Math.abs(cam.d - camObj.d) > 0.05);
      const fuera = trabajan.filter((k) => fueraDe(cajaCuerpo(k))); // r7: quien trabaja, entero en cuadro
      // r8: quién no está entero en cuadro (cualquiera), y cuánta mesa queda vacía a cada lado del cuadro
      const cuerposFuera = QUIENES.filter((k) => fueraDe(cajaCuerpo(k)));
      const bm = mesa.geometry.boundingBox || (mesa.geometry.computeBoundingBox(), mesa.geometry.boundingBox);
      const rm = enPantalla([0, 1, 2, 3].map((i) => new Vector3(...[i & 1 ? bm.max.x : bm.min.x, bm.max.y, i & 2 ? bm.max.z : bm.min.z]).applyMatrix4(mesa.matrixWorld)));
      const mesaPantalla = { x0: +rm.x0.toFixed(2), x1: +rm.x1.toFixed(2) };
      // r10 (N10): ¿la tabla con el nombre del negocio se ve entera? (null si no hay nombre todavía)
      let letreroFuera = null;
      if (M.letrero && letrero.visible && letrero.scale.y > 0.5) {
        if (!letrero.geometry.boundingBox) letrero.geometry.computeBoundingBox();
        const bl = letrero.geometry.boundingBox.clone().applyMatrix4(letrero.matrixWorld);
        const rl = enPantalla([0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? bl.max.x : bl.min.x, i & 2 ? bl.max.y : bl.min.y, i & 4 ? bl.max.z : bl.min.z)));
        letreroFuera = fueraDe(rl);
      }
      // r8: plaquitas tapadas por una pieza, una nota u otra cosa más cerca de la cámara
      const medirPlacas = () => { const placas = []; QUIENES.forEach((k) => {
        const pm = F[k].placa; if (!pm.geometry.boundingBox) pm.geometry.computeBoundingBox();
        const b = pm.geometry.boundingBox.clone().applyMatrix4(pm.matrixWorld);
        const pr = enPantalla([0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)));
        pr.d = b.getCenter(new Vector3()).applyMatrix4(camara.matrixWorldInverse).z * -1;
        cosas.forEach(([nombre, m]) => {
          let vis = m.visible; m.traverseAncestors((a) => { if (!a.visible) vis = false; }); if (!vis) return;
          const bb = m.geometry.boundingBox; if (!bb) return;
          const w0 = bb.clone().applyMatrix4(m.matrixWorld);
          if (w0.max.x - w0.min.x < 0.01 && w0.max.y - w0.min.y < 0.01) return;
          const r2 = enPantalla([0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? w0.max.x : w0.min.x, i & 2 ? w0.max.y : w0.min.y, i & 4 ? w0.max.z : w0.min.z)));
          if (!(r2.d < pr.d - 0.05)) return;
          const w = Math.min(pr.x1, r2.x1) - Math.max(pr.x0, r2.x0), h = Math.min(pr.y1, r2.y1) - Math.max(pr.y0, r2.y0);
          if (w > 0 && h > 0 && (w * h) / ((pr.x1 - pr.x0) * (pr.y1 - pr.y0)) > TAPA_PLACA && !placas.some((t) => t.quien === k && t.cosa === nombre)) placas.push({ quien: k, cosa: nombre });
        });
      }); return placas; };
      const placas = medirPlacas();
      // r9: y con la cámara donde va a quedar (en el reparto casi nunca se asienta del todo)
      let placasDestino = placas;
      if (camObj && mueve) { verDesde(camObj); placasDestino = medirPlacas(); ponerCamara(); camara.updateMatrixWorld(); }
      // r8: el diámetro en pantalla (px de CSS) de cada sello puesto
      const sellos = {}, anchoCss = (renderer.domElement.clientWidth || 640);
      PIEZAS.forEach((p) => {
        const mk = marcas[p], m = mk.vMal > 0.9 ? mk.mal : mk.vOk > 0.9 ? mk.ok : null; if (!m) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const w0 = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
        const r2 = enPantalla([0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? w0.max.x : w0.min.x, i & 2 ? w0.max.y : w0.min.y, i & 4 ? w0.max.z : w0.min.z)));
        sellos[p] = { tipo: m === mk.mal ? 'no_pasa' : 'revisado', px: Math.round(((r2.x1 - r2.x0) / 2) * anchoCss) };
      });
      return { modo, mueve, cortadas, tapadas, fuera, cuerposFuera, mesa: mesaPantalla, letreroFuera, placas, placasDestino, sellos, trabajan: trabajan.slice(), foco: foco ? foco.join('+') : 'general', d: +cam.d.toFixed(2), centro, tapado: { parte: +parte.toFixed(2), quien, x: +F.revisor.raiz.position.x.toFixed(2), z: +F.revisor.raiz.position.z.toFixed(2), elev: +cam.elev.toFixed(2) } };
    },
    destruir() {
      vivo = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      if (canvas._ro) canvas._ro.disconnect();
      document.removeEventListener('visibilitychange', alOcultar);
      if (reducir.removeEventListener) reducir.removeEventListener('change', alReducir);
      if (oscuro.removeEventListener) oscuro.removeEventListener('change', alTema);
      escena.traverse((o) => {
        if (o.geometry && !Object.values(GEO).includes(o.geometry)) o.geometry.dispose();
        const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
