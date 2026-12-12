// cartel_qr: cartel tamaño carta para imprimir, con nombre, eslogan, un QR grande a la URL, precios y el WhatsApp.
// Entrada: {"negocio", "url", "ruta_pdf"}  Salida: {"pdf", "png_vista"}
// Hoja blanca con marco a 0.4 in de la orilla: la impresora de casa no imprime hasta el borde y así sale completo al
// 100 %, sin gastar tinta en un fondo (r5-plan-ux, b13). Letras para leerse a 2 m (r6-paginas 6): nombre de 40 a 60 pt,
// llamado de 34 pt, precios a 26 pt en una columna (3 como máximo) y el WhatsApp a 28 pt; el QR mide 3.8 in.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import QRCode from 'qrcode';
import {
  correr, exigir, texto, validarNegocio, esc, conChrome, palabras, rutaLocal, escribirArchivo, identidad, selloCss, formaSello, sello, papelPicado, numeroLegible, precioTexto, escHora,
} from '../lib/comun.mjs';

const PRECIOS_EN_CARTEL = 3;

// Páginas r6: los colores, las letras y el sello del negocio, los mismos de su página y sus posts. El sello va junto
// al WhatsApp, en el pie, para no quitarle alto al QR ni a los precios.
function htmlCartel(n, url, svgQr) {
  const id = identidad(n);
  const p = id.p;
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
.eslogan{font-family:${p.titulo};font-style:italic;font-size:20pt;line-height:1.2;margin-top:.16in;text-wrap:balance}
.llamado{font-family:${p.titulo};font-weight:${p.pesoTitulo === 400 ? 400 : 700};font-size:34pt;line-height:1.05;margin-top:auto;padding-top:.16in}
.qr{width:3.8in;height:3.8in;margin-top:.02in;flex:none}
.qr svg{width:100%;height:100%;display:block}
.url{font-size:12pt;color:${p.suave};margin-top:.02in;word-break:break-all}
.precios{list-style:none;display:grid;gap:.04in;width:100%;max-width:6.2in;margin-top:auto;padding-top:.16in;text-align:left}
.precios li{display:flex;align-items:baseline;gap:.1in;font-size:26pt;line-height:1.2}
.precios li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* el punteado une el nombre con su precio: en el color de las rayas no se imprimía */
.precios li i{flex:1;border-bottom:1.4pt dotted ${p.suave};min-width:.2in}
.precios b{color:${p.precio};font-variant-numeric:tabular-nums}
.mas{font-size:14pt;color:${p.suave};margin-top:.04in}
.pie{margin-top:auto;padding-top:.14in;border-top:1pt solid ${p.linea};width:100%;font-size:16pt;color:${p.suave}}
.pie .wa{white-space:nowrap;display:inline-flex;align-items:center;gap:.14in}
${selloCss('sello', p, { tam: 0.52, forma: formaSello(id), fondo: p.campo, tinta: p.sobreCampo, unidad: 'in' })}
.pie b{color:${p.tinta};font-size:28pt;font-variant-numeric:tabular-nums}
.pie .horario{margin-top:.04in;text-wrap:balance}
</style></head><body><div class="marco">
${p.picado ? '<div class="picado"></div>' : ''}
<h1>${esc(n.nombre)}</h1>
${n.eslogan ? `<p class="eslogan">${esc(n.eslogan)}</p>` : ''}
<p class="llamado">${w.llamadoCartel}</p>
<div class="qr">${svgQr}</div>
<p class="url">${esc(corta)}</p>
<ul class="precios">${lista.map((x) => `<li><span>${esc(x.nombre)}</span><i></i><b>${esc(precioTexto(x.precio))}</b></li>`).join('')}</ul>
${resto > 0 ? `<p class="mas">y ${resto} más en la página</p>` : ''}
<div class="pie"><p class="wa">${sello('sello', n)}<span>WhatsApp <b>${esc(numeroLegible(n.whatsapp))}</b></span></p>${n.horario ? `<p class="horario">${escHora(n.horario)}</p>` : ''}</div>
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

  // Cada paso con Chrome tiene su tope (conChrome): un Chrome trabado ya no cuelga el encargo.
  await conChrome('El cartel', async (navegador, paso) => {
    const pagina = await paso(navegador.newPage({ viewport: { width: 816, height: 1056 }, deviceScaleFactor: 2 }));
    await paso(pagina.setContent(html, { waitUntil: 'load' }));
    // Un nombre, un eslogan o un horario largos no caben con las letras grandes: el nombre baja de 2 en 2 pt (hasta
    // 30 pt) antes que los precios, el WhatsApp o el QR, que son lo que se lee de lejos y lo que se escanea.
    await paso(pagina.evaluate(() => {
      const marco = document.querySelector('.marco');
      const h1 = document.querySelector('h1');
      for (let pt = parseFloat(getComputedStyle(h1).fontSize) * 0.75; marco.scrollHeight > marco.clientHeight + 1 && pt > 30; pt -= 2) h1.style.fontSize = `${pt - 2}pt`;
    }));
    escribirArchivo(pdf, await paso(pagina.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true })), 'El PDF');
    escribirArchivo(pngVista, await paso(pagina.screenshot()), 'La vista del cartel');
  });
  return { pdf, png_vista: pngVista };
});
