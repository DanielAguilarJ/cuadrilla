// cartel_qr: cartel tamaño carta para imprimir, con nombre, eslogan, un QR grande a la URL, precios y el WhatsApp.
// Entrada: {"negocio", "url", "ruta_pdf"}  Salida: {"pdf", "png_vista"}
// Hoja blanca con marco a 0.4 in de la orilla: la impresora de casa no imprime hasta el borde y así sale completo al
// 100 %, sin gastar tinta en un fondo (r5-plan-ux, b13). Letras para leerse a 2 m: nombre de 44 a 60 pt, llamado de 34 pt.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import QRCode from 'qrcode';
import {
  correr, exigir, texto, validarNegocio, esc, abrirChrome, palabras, rutaLocal, escribirArchivo, paleta, papelPicado, numeroLegible, precioTexto, escHora,
} from '../lib/comun.mjs';

const PRECIOS_EN_CARTEL = 4;

function htmlCartel(n, url, svgQr) {
  const p = paleta(n);
  const w = palabras(n);
  const corta = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const largo = Math.max(...n.nombre.split(/\s+/).map((x) => x.length), Math.ceil(n.nombre.length / 2));
  const tam = largo > 16 ? 40 : largo > 11 ? 50 : 60;
  const lista = n.productos.slice(0, PRECIOS_EN_CARTEL);
  const resto = n.productos.length - lista.length;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
@page{size:Letter;margin:0}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:8.5in;height:11in;background:#fff}
body{font-family:${p.letra};color:${p.tinta};overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.marco{position:absolute;inset:.4in;border:5pt solid ${p.precio};display:flex;flex-direction:column;align-items:center;text-align:center;padding:.3in .45in .28in;overflow:hidden}
.picado{position:absolute;left:0;right:0;top:0;height:.4in;background:${papelPicado({ ...p, hoja: '#FFFFFF' }, 38)}}
h1{font-family:${p.titulo};font-weight:${p.pesoTitulo};font-size:${tam}pt;line-height:1;letter-spacing:-.01em;text-wrap:balance;margin-top:${p.picado ? '.38in' : '.1in'}}
.filete{width:1.1in;height:7pt;margin-top:.14in;border-top:1.6pt solid ${p.precio};border-bottom:1.6pt solid ${p.precio};flex:none}
.eslogan{font-family:${p.titulo};font-style:italic;font-size:20pt;line-height:1.2;margin-top:.1in;text-wrap:balance}
.llamado{font-family:${p.titulo};font-weight:${p.pesoTitulo === 400 ? 400 : 700};font-size:34pt;line-height:1.05;margin-top:auto;padding-top:.16in}
.qr{width:4.2in;height:4.2in;margin-top:.02in;flex:none}
.qr svg{width:100%;height:100%;display:block}
.url{font-size:12pt;color:${p.suave};margin-top:.02in;word-break:break-all}
.precios{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:.06in .4in;width:100%;margin-top:auto;padding-top:.18in;text-align:left}
.precios li{display:flex;align-items:baseline;gap:.08in;font-size:16pt;line-height:1.25}
.precios li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.precios li i{flex:1;border-bottom:1.4pt dotted ${p.linea};min-width:.2in}
.precios b{color:${p.precio};font-variant-numeric:tabular-nums}
.mas{font-size:12pt;color:${p.suave};margin-top:.06in}
.pie{display:flex;justify-content:center;gap:.5in;align-items:baseline;margin-top:auto;padding-top:.16in;border-top:1pt solid ${p.linea};width:100%;font-size:13pt;color:${p.suave}}
.pie span{white-space:nowrap}.pie span+span{white-space:normal}
.pie b{color:${p.tinta};font-size:20pt;font-variant-numeric:tabular-nums}
</style></head><body><div class="marco">
${p.picado ? '<div class="picado"></div>' : ''}
<h1>${esc(n.nombre)}</h1>
<div class="filete"></div>
${n.eslogan ? `<p class="eslogan">${esc(n.eslogan)}</p>` : ''}
<p class="llamado">${w.llamadoCartel}</p>
<div class="qr">${svgQr}</div>
<p class="url">${esc(corta)}</p>
<ul class="precios">${lista.map((x) => `<li><span>${esc(x.nombre)}</span><i></i><b>${esc(precioTexto(x.precio))}</b></li>`).join('')}</ul>
${resto > 0 ? `<p class="mas">y ${resto} más en la página</p>` : ''}
<div class="pie"><span>WhatsApp <b>${esc(numeroLegible(n.whatsapp))}</b></span>${n.horario ? `<span>${escHora(n.horario)}</span>` : ''}</div>
</div></body></html>`;
}

correr(async (entrada) => {
  const negocio = validarNegocio(entrada.negocio);
  const url = texto(entrada.url);
  exigir(/^https?:\/\/\S+$/.test(url), 'Falta "url" o no empieza con http(s)://.');
  const rutaPdf = texto(entrada.ruta_pdf);
  exigir(rutaPdf && rutaPdf.toLowerCase().endsWith('.pdf'), 'Falta "ruta_pdf" o no termina en .pdf.');
  const pdf = rutaLocal(rutaPdf, 'La ruta del PDF');
  const pngVista = pdf.replace(/\.pdf$/i, '.png');
  mkdirSync(dirname(pdf), { recursive: true });

  // margin 3: casi el margen blanco que pide la norma del QR, para que el celular lo encuentre junto al marco y los textos.
  const svgQr = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 3, color: { dark: '#000000', light: '#ffffff' } });
  const html = htmlCartel(negocio, url, svgQr);

  const navegador = await abrirChrome();
  try {
    const pagina = await navegador.newPage({ viewport: { width: 816, height: 1056 }, deviceScaleFactor: 2 });
    await pagina.setContent(html, { waitUntil: 'load' });
    escribirArchivo(pdf, await pagina.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true }), 'El PDF');
    escribirArchivo(pngVista, await pagina.screenshot(), 'La vista del cartel');
  } finally {
    await navegador.close();
  }
  return { pdf, png_vista: pngVista };
});
