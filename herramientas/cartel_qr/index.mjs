// cartel_qr: cartel tamaño carta para imprimir, con nombre, eslogan y un QR grande a la URL.
// Entrada: {"negocio", "url", "ruta_pdf"}  Salida: {"pdf", "png_vista"}
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import QRCode from 'qrcode';
import { correr, exigir, texto, validarNegocio, esc, ESTILO, abrirChrome, palabras, rutaLocal, escribirArchivo } from '../lib/comun.mjs';

// 52 55 1234 5678 para leerlo fácil en papel.
function numeroLegible(n) {
  if (n.startsWith('52') && n.length === 12) return `${n.slice(2, 4)} ${n.slice(4, 8)} ${n.slice(8)}`;
  return '+' + n;
}

function htmlCartel(n, url, svgQr) {
  const corta = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
@page{size:Letter;margin:0}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:8.5in;height:11in}
body{background:${ESTILO.masa};font-family:${ESTILO.sans};color:${ESTILO.tinta};display:flex;flex-direction:column;align-items:center;text-align:center;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.picado{width:100%;height:.42in;background:radial-gradient(circle at .22in 0,transparent .21in,${ESTILO.chile} .22in) 0 0/.44in .42in repeat-x}
.cuerpo{flex:1;display:flex;flex-direction:column;align-items:center;padding:.45in .7in .5in;width:100%}
.marca{font-size:13pt;letter-spacing:.18em;text-transform:uppercase;color:${ESTILO.hoja};font-weight:700}
h1{font-family:${ESTILO.serif};font-size:52pt;line-height:1.02;font-weight:700;margin-top:.12in;text-wrap:balance}
.eslogan{font-family:${ESTILO.serif};font-style:italic;font-size:22pt;color:${ESTILO.chile};margin-top:.1in;text-wrap:balance}
.tarjeta{margin-top:.32in;background:#fff;border-radius:.28in;padding:.3in .3in .22in;box-shadow:0 0 0 2px rgba(42,26,18,.1)}
.qr{width:4.6in;height:4.6in;display:block}
.qr svg{width:100%;height:100%;display:block}
.llamado{font-family:${ESTILO.serif};font-weight:700;font-size:25pt;margin-top:.12in}
.url{font-size:13pt;color:${ESTILO.suave};margin-top:.04in;word-break:break-all}
.pie{margin-top:auto;display:flex;gap:.35in;justify-content:center;font-size:13pt;color:${ESTILO.tinta}}
.pie b{display:block;font-size:10pt;letter-spacing:.14em;text-transform:uppercase;color:${ESTILO.hoja};margin-bottom:2pt}
</style></head><body>
<div class="picado"></div>
<div class="cuerpo">
<p class="marca">${palabras(n).marca}</p>
<h1 style="font-size:${n.nombre.length > 40 ? 34 : n.nombre.length > 24 ? 42 : 52}pt">${esc(n.nombre)}</h1>
${n.eslogan ? `<p class="eslogan">${esc(n.eslogan)}</p>` : ''}
<div class="tarjeta"><div class="qr">${svgQr}</div>
<p class="llamado">${palabras(n).llamadoCartel}</p>
<p class="url">${esc(corta)}</p></div>
<div class="pie">
<div><b>WhatsApp</b>${esc(numeroLegible(n.whatsapp))}</div>
${n.horario ? `<div><b>Horario</b>${esc(n.horario)}</div>` : ''}
</div>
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

  const svgQr = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#000000', light: '#ffffff' } });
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
