// Pase de UX r1 de las pantallas de la persona (entregas/ui-r1.md): errores sin alert(), botones de al menos 44 px,
// sin nombres de herramientas, «Tus encargos», el ejemplo de la foto, las pruebas técnicas plegadas, un «Compartir» por post,
// copiar sin permiso, el relevo por etapas, el foco y el movimiento reducido. API falsa (api_falsa.mjs), Chrome instalado.
// Uso: node app/pruebas/pantallas.mjs              las pruebas (sale con 1 si una falla)
//      node app/pruebas/pantallas.mjs --invertir   cada prueba contra una copia de web/ rota a propósito: debe fallar
//      --solo <texto>                              con cualquiera de los dos: solo las pruebas cuyo nombre lo contiene
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NEGOCIO, RAIZ, servirFalsa } from './api_falsa.mjs';

const { chromium } = createRequire(join(RAIZ, 'herramientas', 'package.json'))('playwright-core');
const WEB = join(RAIZ, 'app', 'backend', 'web');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const sinRed = (p, ruta) => p.route(ruta, (r) => (r.request().method() === 'POST' ? r.abort('connectionrefused') : r.continue()));
const texto = async (p, sel) => ((await p.locator(sel).first().innerText()) || '').replace(/\s+/g, ' ').trim();

// Módulo del personaje falso (la API de app/backend/web/personaje/): anota cada llamada en window.__pj.
// window.__pjLlega() lo pone y lanza «cuadrilla-personaje-listo», como el módulo real cuando termina de cargar.
const PERSONAJE_FALSO = () => {
  window.__pj = [];
  // montar ocupa lugar, como la escena real (el botón del vestidor ya no está en ese contenedor, N11).
  const P = { montar: (c, o) => { c.style.minHeight = '200px'; window.__pj.push(['montar', c.id, o]); }, evento: (e) => window.__pj.push(['evento', e]),
    ficha: (f) => window.__pj.push(['ficha', f]), estado: (s) => window.__pj.push(['estado', s]), abrirVestidor: () => window.__pj.push(['vestidor']) };
  window.__pjLlega = () => { window.CuadrillaPersonaje = P; window.dispatchEvent(new Event('cuadrilla-personaje-listo')); };
};

const PANTALLAS_TOQUE = ['#/', '#/e/trabajando-mas', '#/e/devuelto', '#/e/pregunta-tel', '#/e/pregunta-precio', '#/e/listo', '#/e/listo/entrega', '#/e/rechazado', '#/e/fallo', '#/e/sin-cuota'];

const PRUEBAS = {
  'sin conexión al mandar el encargo: lo dice en palabras, sin alert, y el texto sigue': async ({ abrir }) => {
    const p = await abrir('#/');
    await sinRed(p, '**/api/encargos');
    await p.locator('#texto').fill('Quiero mi página');
    await p.locator('#enviar').click();
    await espera(300);
    return p.dialogos === 0 && (await texto(p, '#errorPedir')).startsWith('No pudimos hablar con la cuadrilla.')
      && (await p.locator('#texto').inputValue()) === 'Quiero mi página';
  },
  'sin conexión al responder: lo dice en la pregunta, sin alert': async ({ abrir }) => {
    const p = await abrir('#/e/pregunta-tel');
    await sinRed(p, '**/respuesta');
    await p.locator('#tel').fill('55 0000 0000');
    await p.locator('#formPregunta button[type="submit"]').click();
    await espera(300);
    return p.dialogos === 0 && (await p.locator('#errorPregunta').isVisible()) && (await texto(p, '#errorPregunta')).startsWith('No pudimos hablar');
  },
  'sin conexión al intentar otra vez: lo dice, sin alert': async ({ abrir }) => {
    const p = await abrir('#/e/fallo');
    await sinRed(p, '**/api/encargos');
    await p.locator('#f-otra').click();
    await espera(300);
    return p.dialogos === 0 && (await texto(p, '#errorFallo')).startsWith('No pudimos hablar');
  },
  'si se cae la conexión mientras trabaja, lo dice y sigue intentando': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando');
    await p.route('**/api/encargos/trabajando', (r) => r.abort('connectionrefused'));
    await espera(2600);
    return p.locator('#sinConexion').isVisible();
  },
  'la pantalla de trabajo no muestra nombres de herramientas': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando-mas');
    const t = await p.locator('#s-trabajo').innerText();
    return !/cuadrilla_|armar_pagina|Herramientas:|\(error\)/.test(t) && t.includes('Armó tu página') && t.includes('La subió a internet');
  },
  'cada tarea está en la etapa de quien la hace': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando');
    const en = (etapa) => p.locator(`[data-etapa="${etapa}"] .tarea`).evaluateAll((l) => l.map((x) => x.dataset.id).join(','));
    return (await en('jefe')) === 'jefe' && (await en('ayudantes')) === 'pagina,cartel,posts' && (await en('revisor')) === 'revisor';
  },
  'dice qué pasa ahora': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando-mas');
    return (await texto(p, '#ahora')) === 'Ahora se están haciendo tu cartel y tus publicaciones. Después: la revisión.';
  },
  'la pieza que regresó el revisor dice por qué, en palabras': async ({ abrir }) => {
    const p = await abrir('#/e/devuelto');
    const tarjeta = p.locator('.tarea[data-id="cartel"]');
    return (await tarjeta.locator('.tarea-devuelta').isVisible())
      && (await texto(tarjeta, '.tarea-devuelta')) === 'El revisor se lo regresó porque el código QR no llevaba a tu página.'
      && (await texto(tarjeta, '.tarea-detalle')) === 'La está haciendo otra vez.';
  },
  'con un precio que confirmó la persona, la tarjeta lo dice una sola vez': async ({ abrir }) => {
    const p = await abrir('#/e/devuelto-precio');
    const tarjeta = p.locator('.tarea[data-id="pagina"]');
    return (await texto(tarjeta, '.tarea-detalle')) === 'La rehace con lo que confirmaste: Champurrado a $28.'
      && !(await tarjeta.locator('.tarea-devuelta').isVisible()) && !(await tarjeta.innerText()).includes('confirmaste.\nLo rehace');
  },
  'sin cuota de Kiro dice pausa, no ofrece cambiar el encargo y reintentar queda secundario': async ({ abrir }) => {
    const p = await abrir('#/e/sin-cuota');
    return !(await p.locator('#f-ante').count()) && (await texto(p, '#f-titulo')) === 'Tu encargo quedó en pausa de nuestro lado'
      && !(await p.locator('#f-cambiar').isVisible()) && (await p.locator('#f-otra').isVisible())
      && (await p.locator('#f-otra').getAttribute('class')).includes('boton-secundario')
      && (await texto(p, '#f-motivo')) === 'La cuadrilla llegó a su límite de trabajo por ahora. Tu encargo está bien: vuelve a intentarlo más tarde.'
      && (await texto(p, '#f-tareas')).includes('En pausa') && !(await texto(p, '#f-tareas')).includes('Falló');
  },
  'un fallo de verdad sigue ofreciendo cambiar el encargo e intentar otra vez': async ({ abrir }) => {
    const p = await abrir('#/e/fallo');
    return !(await p.locator('#f-ante').count()) && (await texto(p, '#f-titulo')) === 'No pudimos terminar tu encargo'
      && (await p.locator('#f-cambiar').isVisible()) && (await p.locator('#f-otra').getAttribute('class')).includes('boton-principal')
      && (await texto(p, '#f-tareas')).includes('Falló');
  },
  'B1: en el celular, el aviso de mandar vacío queda a la vista': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator('#enviar').click();
    await espera(300);
    const r = await p.locator('#errorPedir').evaluate((x) => { const b = x.getBoundingClientRect(); return [b.top, b.bottom, innerHeight]; });
    return r[0] >= 0 && r[1] <= r[2] && (await texto(p, '#errorPedir')).startsWith('Escribe tu encargo');
  },
  'B1: sin conexión, el aviso queda a la vista en el celular': async ({ abrir }) => {
    const p = await abrir('#/');
    await sinRed(p, '**/api/encargos');
    await p.locator('#texto').fill('Quiero mi página');
    await p.locator('#enviar').click();
    await espera(400);
    const r = await p.locator('#errorPedir').evaluate((x) => { const b = x.getBoundingClientRect(); return [b.top, b.bottom, innerHeight]; });
    return r[0] >= 0 && r[1] <= r[2];
  },
  'la portada dice qué se entrega y cómo dictar': async ({ abrir }) => {
    const p = await abrir('#/');
    return (await texto(p, '.pedir-cabeza > p:not(.saludo)')) === 'Te hacemos tu página con pedidos o citas por WhatsApp, un cartel con QR y 3 publicaciones. Dilo con tus palabras o manda una foto de tu menú.'
      && (await p.locator('#dictadoNotaTexto').textContent()) === 'Toca «Dictar» y habla: Chrome o Safari escriben tu voz en la caja.';
  },
  'cada frase una sola vez: «lo que únicamente tú sabes» solo en la pregunta, sin «lo hace, lo revisa y te lo entrega»': async ({ abrir }) => {
    const p = await abrir('#/');
    const t = await p.evaluate(() => document.body.textContent);
    return t.split('únicamente tú sabes').length === 2 && t.includes('Solo te preguntamos lo que únicamente tú sabes.') && !t.includes('lo revisa y te lo entrega')
      && (await texto(p, '#aviso')) === 'Tarda unos minutos. Si nos falta algo, como tu número de WhatsApp, te lo preguntamos.';
  },
  'B4: en el rechazo la salida buena es la principal y «Cambiar mi encargo» dice qué quitar': async ({ abrir }) => {
    const p = await abrir('#/e/rechazado');
    const principal = await p.locator('#s-rechazado .problema-acciones .boton-principal').innerText();
    await p.locator('#r-cambiar').click();
    await espera(400);
    return principal.trim() === 'Pedir mi página con WhatsApp' && (await p.locator('#pistaRechazo').isVisible())
      && (await texto(p, '#pistaRechazo')).startsWith('Quita lo que no podemos hacer') && (await p.locator('#texto').inputValue()).startsWith('Quiero que mi página cobre');
  },
  'B4: sin venir de un rechazo no sale la pista': async ({ abrir }) => {
    const p = await abrir('#/pedir?texto=Hola');
    return !(await p.locator('#pistaRechazo').isVisible()) && (await p.locator('#texto').inputValue()) === 'Hola';
  },
  'B12: la foto chica de «Tu encargo» abre la foto completa': async ({ abrir }) => {
    const foto = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#fbf6ea"/></svg>').toString('base64');
    const p = await abrir('#/e/pregunta-precio', { init: (f) => { if (window === window.top) sessionStorage.setItem('cuadrilla:pregunta-precio', JSON.stringify({ texto: 'x', foto: f })); }, initArg: foto });
    const ver = p.locator('#s-pregunta .foto-ver');
    const visible = await ver.isVisible();
    await ver.click();
    await espera(200);
    const d = p.locator('#fotoGrande');
    return visible && (await d.evaluate((x) => x.open)) && (await d.locator('img').getAttribute('src')) === foto;
  },
  'el precio que confirmó la persona sale sin el punto de la frase': async ({ abrir }) => {
    const p = await abrir('#/e/listo', { init: () => {
      const f0 = window.fetch;
      window.fetch = async (u, o) => {
        const r = await f0(u, o);
        if (!/\/api\/encargos\/listo$/.test(String(u))) return r;
        const e = await r.json();
        e.entrega.comprobante.find((f) => /^Precio: /.test(f.prueba)).evidencia = 'Tú confirmaste $22.50.';
        return new Response(JSON.stringify(e), { status: r.status, headers: { 'content-type': 'application/json' } });
      };
    } });
    const v = await p.locator('#c-pruebas .precio-valor').allInnerTexts();
    return v.length === 6 && v.includes('$22.50') && !v.some((x) => x.trim().endsWith('.'));
  },
  'r11 t5 falla 3: un precio «desde» sale «Desde $25» en la lista del comprobante, como en la página': async ({ abrir }) => {
    const p = await abrir('#/e/listo', { init: () => {
      const f0 = window.fetch;
      window.fetch = async (u, o) => {
        const r = await f0(u, o);
        if (!/\/api\/encargos\/listo$/.test(String(u))) return r;
        const e = await r.json();
        // Como lo escribe comparar.py cuando la página dice el «desde» en la descripción.
        e.entrega.comprobante.find((f) => /^Precio: /.test(f.prueba)).evidencia = 'El revisor leyó «desde $25» en tu foto, y tu página lo dice: «Desde $25, según el relleno.».';
        return new Response(JSON.stringify(e), { status: r.status, headers: { 'content-type': 'application/json' } });
      };
    } });
    const v = await p.locator('#c-pruebas .precio-valor').allInnerTexts();
    return v.length === 6 && v[0] === 'Desde $25' && v.filter((x) => x === '$25').length === 3;
  },
  'la foto se nombra solo si el encargo traía foto': async ({ abrir }) => {
    // Sin foto, el motor dice «tu mensaje» donde con foto dice «tu menú» (motor.py, _fuente).
    const sinFoto = () => {
      const f0 = window.fetch;
      window.fetch = async (u, o) => {
        const r = await f0(u, o);
        if (!/\/api\/encargos\//.test(String(u))) return r;
        const t = (await r.text()).replaceAll(' y tu foto', '').replaceAll('tu foto', 'tu mensaje').replaceAll('tu menú', 'tu mensaje');
        return new Response(t, { status: r.status, headers: { 'content-type': 'application/json' } });
      };
    };
    const lectura = (p) => texto(p, '.tarea[data-id="revisor"] .tarea-pasos li:first-child');
    const linea = (p) => texto(p, '#c-pruebas .precios > p');
    const [a, b, c, d] = [await abrir('#/e/revisando', { init: sinFoto }), await abrir('#/e/listo', { init: sinFoto }), await abrir('#/e/revisando'), await abrir('#/e/listo')];
    return (await lectura(a)).endsWith('Volvió a leer tu mensaje') && (await linea(b)) === 'El revisor volvió a leer cada precio en tu mensaje:'
      && (await lectura(c)).endsWith('Volvió a leer tu mensaje y tu foto') && (await linea(d)) === 'El revisor volvió a leer cada precio en tu mensaje y tu foto:';
  },
  'en el fallo, «la misma foto» solo si hay una foto que volver a mandar': async ({ abrir }) => {
    const sin = await abrir('#/e/fallo');
    const con = await abrir('#/e/fallo', { init: () => { if (window === window.top) sessionStorage.setItem('cuadrilla:fallo', JSON.stringify({ texto: 'x', foto: 'data:image/png;base64,iVBORw0KGgo=' })); } });
    return (await texto(sin, '#f-tranquila')) === 'No se publicó nada a tu nombre. Si lo intentas otra vez, usamos el mismo texto.'
      && (await texto(con, '#f-tranquila')) === 'No se publicó nada a tu nombre. Si lo intentas otra vez, usamos el mismo texto y la misma foto.';
  },
  'B6: la ficha dice cómo corregir algo': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando');
    return (await texto(p, '.ficha-corregir')) === '¿Algo está mal? Espera a que termine y toca «Hacer otro encargo» para decirnos qué cambiar.';
  },
  'B8: cuenta pasos, no partes': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando');
    return (await texto(p, '#subtitulo')).endsWith('1 de 5 pasos listos');
  },
  'B9 y B10: el comprobante explica el total y dice lo que hizo el revisor': async ({ abrir }) => {
    const p = await abrir('#/e/listo');
    return (await texto(p, '#c-resultado')) === 'Todo bien: revisó 9 cosas y 6 precios' && !(await p.locator('#c-que-hacer').isVisible())
      && (await texto(p, '.recibo-pie p')).endsWith('Abrió cada enlace, pero no mandó ningún mensaje por ti.');
  },
  'B11: con algo que no funciona, el comprobante dice qué hacer': async ({ abrir }) => {
    const p = await abrir('#/e/listo-con-falla');
    return (await p.locator('#c-que-hacer').isVisible()) && (await texto(p, '#c-que-hacer')) === 'Tu página sí sirve. Si quieres que lo arreglemos, haz otro encargo y dinos qué cambiar.';
  },
  'la entrega habla del negocio y su primer producto': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega');
    const t = await p.locator('.pieza-pagina .pila > p.suave').first().innerText();
    return t === 'Mándasela a tus clientes de Tamales Doña Chayo. Ahí ven tus 6 productos, como Tamal verde de pollo a $25, y te piden por WhatsApp.'
      && (await texto(p, '.pieza-pagina .nota-icono')) === 'Cualquiera con el enlace puede ver la página de Tamales Doña Chayo.'
      && (await texto(p, '.pieza-cartel p.suave')).endsWith('quien escanee el código llega a la página de Tamales Doña Chayo.');
  },
  'todo lo que se toca mide al menos 44 px': async ({ abrir }) => {
    const chicos = [];
    for (const hash of PANTALLAS_TOQUE) {
      const p = await abrir(hash);
      chicos.push(...(await p.evaluate((h) => [...document.querySelectorAll('a[href], button, input:not([type="file"]), textarea, summary, label.foto-boton, select')]
        .filter((x) => x.checkVisibility() && !x.closest('[hidden]') && !x.classList.contains('saltar'))
        .map((x) => [x, x.getBoundingClientRect()]).filter(([, r]) => r.height < 44 || r.width < 44)
        .map(([x, r]) => `${h} ${x.tagName.toLowerCase()}«${(x.innerText || x.id || '').trim().slice(0, 24)}» ${Math.round(r.width)}x${Math.round(r.height)}`), hash)));
    }
    if (chicos.length) console.log('         chicos: ' + chicos.join('; '));
    return chicos.length === 0;
  },
  '«Tus encargos» muestra lo pedido en este navegador con su estado': async ({ abrir }) => {
    const p = await abrir('#/', { almacen: { 'cuadrilla:mis-encargos': JSON.stringify([
      { id: 'listo', texto: 'Mis tamales', creado: '2026-12-10T23:00:00Z' }, { id: 'ya-no-existe', texto: 'Viejo', creado: '2026-12-09T23:00:00Z' },
      { id: 'pregunta-tel', texto: 'Mi estética', creado: '2026-12-10T22:00:00Z' }]) } });
    await espera(300);
    const filas = await p.locator('#misLista .mi-encargo').evaluateAll((l) => l.map((a) => a.getAttribute('href') + '|' + a.innerText.replace(/\s+/g, ' ')));
    const guardado = await p.evaluate(() => JSON.parse(localStorage.getItem('cuadrilla:mis-encargos')).map((x) => x.id).join(','));
    return filas.length === 2 && filas[0].startsWith('#/e/listo|Mis tamales') && filas[0].includes('Listo') && filas[1].includes('Te necesita')
      && guardado === 'listo,pregunta-tel';
  },
  'al hacer un encargo queda en «Tus encargos» con lo que escribió': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator('#texto').fill('Quiero mi página de prueba');
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//);
    await espera(200);
    return p.evaluate(() => (JSON.parse(localStorage.getItem('cuadrilla:mis-encargos') || '[]')[0] || {}).texto === 'Quiero mi página de prueba');
  },
  'el ejemplo de la foto abre el selector de fotos': async ({ abrir }) => {
    const p = await abrir('#/');
    const selector = p.waitForEvent('filechooser', { timeout: 1500 }).then(() => true, () => false);
    await p.locator('.ejemplo[data-foto]').click();
    return selector;
  },
  '«te mando la foto» sin foto avisa una vez y luego deja mandar': async ({ abrir, falsa }) => {
    const p = await abrir('#/');
    p.on('filechooser', () => {});
    await p.locator('.ejemplo[data-foto]').click();
    const antes = falsa.recibidos.length;
    await p.locator('#enviar').click();
    await espera(200);
    const aviso = (await texto(p, '#errorPedir')).startsWith('Falta tu foto') && falsa.recibidos.length === antes;
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//, { timeout: 3000 }).catch(() => {});
    return aviso && falsa.recibidos.length === antes + 1;
  },
  'una foto que el navegador no sabe abrir (HEIC) se manda tal cual': async ({ abrir, falsa }) => {
    const p = await abrir('#/');
    await p.locator('#foto').setInputFiles({ name: 'menu.heic', mimeType: 'image/heic', buffer: Buffer.from('ftypheic falso para la prueba') });
    await espera(300);
    const lista = await p.locator('#fotoLista').isVisible();
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//, { timeout: 3000 }).catch(() => {});
    const r = falsa.recibidos.filter((x) => x.ruta === '/api/encargos').at(-1);
    return lista && r && String(r.cuerpo.foto).startsWith('data:image/heic;base64,');
  },
  'una foto sin vista previa muestra un ícono con su nombre, no un cuadro vacío': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator('#foto').setInputFiles({ name: 'menu.heic', mimeType: 'image/heic', buffer: Buffer.from('ftypheic falso para la prueba') });
    await espera(300);
    return !(await p.locator('#fotoMini').isVisible()) && (await p.locator('#fotoIcono').isVisible())
      && (await texto(p, '#fotoNombre')) === 'menu.heic. La cuadrilla la va a leer.';
  },
  'la portada promete pedidos o citas, no solo pedidos': async ({ abrir }) => {
    const p = await abrir('#/');
    return (await p.locator('.recibes').innerText()).includes('Tu página en internet, con pedidos o citas por WhatsApp');
  },
  'la nota de la pregunta dice que lo demás lo decide tu cuadrilla': async ({ abrir }) => {
    const p = await abrir('#/e/pregunta-tel');
    return (await texto(p, '.solo-esto')) === 'Solo te preguntamos lo que únicamente tú sabes. Todo lo demás lo decide tu cuadrilla.';
  },
  'la opción de precio dice de dónde sale y se manda tal cual llegó': async ({ abrir, falsa }) => {
    const p = await abrir('#/e/pregunta-precio');
    const b = p.locator('.opcion').first();
    const contenido = (await b.textContent()).trim(), visible = await b.innerText();
    await b.click();
    await espera(200);
    const r = falsa.recibidos.filter((x) => x.ruta === '/api/encargos/pregunta-precio/respuesta').at(-1);
    return contenido === '$28, lo escribiste tú' && visible.includes('lo escribiste tú') && r && r.cuerpo.respuesta === '$28, lo escribiste tú';
  },
  'las pruebas técnicas van plegadas bajo «Pruebas técnicas (N)»': async ({ abrir }) => {
    const p = await abrir('#/e/listo');
    const arriba = await p.locator('#c-pruebas > li .prueba-nombre').allInnerTexts();
    const det = p.locator('#c-tecnicas');
    return arriba.length === 6 && arriba[0] === 'Tu página abre' && (await det.isVisible()) && !(await det.evaluate((d) => d.open))
      && (await texto(p, '#c-tecnicas summary')) === 'Pruebas técnicas (3) · todas bien' && (await p.locator('#c-pruebas .precios li').count()) === 6;
  },
  'una prueba técnica que falla nunca queda plegada': async ({ abrir }) => {
    const p = await abrir('#/e/listo-con-falla');
    const arriba = await p.locator('#c-pruebas > li .prueba-nombre').allInnerTexts();
    return arriba.includes('Al compartir tu enlace se ve una imagen') && (await texto(p, '#c-tecnicas summary')).startsWith('Pruebas técnicas (2)');
  },
  // N3 (r9-impeccable): un solo «Compartir» por publicación, con su imagen y su texto.
  'N3: cada publicación tiene un solo «Compartir», sin «Copiar texto», «Descargar» ni «Compartir las 3»': async ({ abrir }) => {
    const ver = async (hash) => {
      const p = await abrir(hash);
      const botones = await p.locator('.lista-posts .post-uno').evaluateAll((l) => l.map((li) => [...li.querySelectorAll('button, a')].map((b) => b.textContent.trim())));
      const seccion = await p.locator('.pieza-posts').innerText();
      return { botones, seccion, sobra: await p.locator('.pieza-posts [data-copiar-texto], .pieza-posts a[download], [data-compartir-archivos="posts"]').count() };
    };
    const con = await ver('#/e/listo/entrega'), sin = await ver('#/e/listo-viejo/entrega');
    const uno = (v) => v.botones.length === 3 && v.botones.every((b) => b.length === 1 && b[0] === 'Compartir') && v.sobra === 0 && !v.seccion.includes('Compartir las');
    return uno(con) && uno(sin) && con.seccion.includes('Al compartir una, va con su texto.') && !sin.seccion.includes('va con su texto');
  },
  'N3: «Compartir» manda la imagen de esa publicación con su texto, y copia el texto por si la app no lo pone': async ({ abrir, falsa }) => {
    const p = await abrir('#/e/listo/entrega', { permisos: ['clipboard-read', 'clipboard-write'], init: () => {
      window.__compartido = [];
      navigator.canShare = (d) => !!(d && d.files && d.files.length);
      navigator.share = async (d) => { window.__compartido.push({ archivos: d.files.map((f) => [f.name, f.type, f.size]), texto: d.text, titulo: d.title }); };
    } });
    await espera(300);
    await p.locator('[data-compartir-post="1"]').click();
    await espera(300);
    const [c] = await p.evaluate(() => window.__compartido);
    const esperado = (await (await fetch(falsa.base + '/api/encargos/listo')).json()).entrega.archivos.filter((a) => a.tipo === 'png')[1].texto;
    // La API falsa sirve un dibujo SVG de relleno con nombre .png; api.py sirve el PNG de verdad.
    const ok = !!c && c.archivos.length === 1 && c.archivos[0][0] === 'post-2.png' && c.archivos[0][1].startsWith('image/') && c.archivos[0][2] > 0
      && c.texto === esperado && (await p.evaluate(() => navigator.clipboard.readText())) === esperado
      && (await texto(p, '.post-uno:nth-child(2) .post-aviso')) === 'También copiamos el texto, por si tu app no lo pone.';
    if (!ok) console.log('         compartido: ' + JSON.stringify(c));
    return ok;
  },
  'N3: sin compartir archivos, el mismo toque baja la imagen de esa publicación y copia su texto': async ({ abrir, falsa }) => {
    const p = await abrir('#/e/listo/entrega', { permisos: ['clipboard-read', 'clipboard-write'], init: () => { navigator.canShare = () => false; } });
    const bajada = p.waitForEvent('download', { timeout: 3000 }).catch(() => null);
    await p.locator('[data-compartir-post="2"]').click();
    const d = await bajada;
    await espera(300);
    const esperado = (await (await fetch(falsa.base + '/api/encargos/listo')).json()).entrega.archivos.filter((a) => a.tipo === 'png')[2].texto;
    return !!d && d.suggestedFilename() === 'post-3.png' && d.url().endsWith('/archivos/listo/piezas/post-3.png')
      && (await p.evaluate(() => navigator.clipboard.readText())) === esperado
      && (await texto(p, '.post-uno:nth-child(3) .post-aviso')) === 'Copiamos el texto y bajamos la imagen.';
  },
  'N3: si cierra el menú de compartir sin elegir, no se baja ni se copia nada': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega', { init: () => {
      navigator.canShare = () => true;
      navigator.share = async () => { throw new DOMException('cancelado', 'AbortError'); };
    } });
    let bajadas = 0;
    p.on('download', () => { bajadas++; });
    await espera(300);
    await p.locator('[data-compartir-post="0"]').click();
    await espera(800);
    return bajadas === 0 && !(await p.locator('.post-uno:nth-child(1) .post-aviso').isVisible());
  },
  'N3: una publicación vieja sin texto se comparte o se baja sola': async ({ abrir }) => {
    const p = await abrir('#/e/listo-viejo/entrega', { init: () => { navigator.canShare = () => false; } });
    const bajada = p.waitForEvent('download', { timeout: 3000 }).catch(() => null);
    await p.locator('[data-compartir-post="0"]').click();
    const d = await bajada;
    await espera(200);
    return !!d && d.suggestedFilename() === 'post-1.png' && (await texto(p, '.post-uno:nth-child(1) .post-aviso')) === 'Bajamos la imagen.';
  },
  'bajo las publicaciones dice dónde subirlas': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega');
    return (await texto(p, '.pieza-posts .posts-donde')) === 'Sirven para Facebook, Instagram y WhatsApp.';
  },
  'la entrega pone la foto que mandó junto a su página': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega');
    const fig = p.locator('.pieza-pagina .de-tu-foto');
    return (await fig.isVisible()) && (await fig.locator('img').evaluate((i) => i.naturalWidth > 0 && i.src.endsWith('/archivos/listo/foto.jpg')))
      && (await texto(p, '.de-tu-foto figcaption')) === 'Con esta foto hicimos tu página.';
  },
  'sin foto del encargo no queda un cuadro vacío en la entrega': async ({ abrir }) => {
    const p = await abrir('#/e/listo-viejo/entrega');
    await espera(300);
    return (await p.locator('.de-tu-foto').count()) === 0 && (await p.locator('.pieza-pagina').isVisible());
  },
  'copiar con permiso dice «Enlace copiado»': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega', { permisos: ['clipboard-read', 'clipboard-write'] });
    await p.locator('[data-copiar]').click();
    await espera(150);
    return (await texto(p, '[data-copiar] span')) === 'Enlace copiado' && (await p.evaluate(() => navigator.clipboard.readText())).startsWith('https://cuadrilla-');
  },
  'si no se puede copiar, dice cómo copiarlo a mano': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega', { init: () => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } });
      document.execCommand = () => false;
    } });
    await p.locator('[data-copiar]').click();
    await espera(150);
    return (await p.locator('.pieza-pagina .nota-copiar').isVisible()) && (await texto(p, '[data-copiar] span')) === 'Copiar enlace';
  },
  'al cambiar de pantalla el foco va al título': async ({ abrir }) => {
    const p = await abrir('#/');
    await p.locator('#texto').fill('Quiero mi página');
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//);
    await espera(400);
    return p.evaluate(() => document.activeElement && document.activeElement.id === 'titular');
  },
  'con el plan, el subtítulo dice «Para <negocio>» y la ficha trae lo del plan': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando');
    const productos = (await p.locator('#fichaProductos li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
    return (await texto(p, '#subtitulo')).startsWith('Para Tamales Doña Chayo · Empezó a las ') && (await texto(p, '#subtitulo .del-negocio')) === 'Tamales Doña Chayo'
      && !(await p.locator('#paraQuien').count()) && (await p.locator('#ficha').isVisible())
      && productos.length === 6 && productos[0] === 'Tamal verde de pollo $25' && (await texto(p, '#fichaWhats')) === '55 0000 0000'
      && (await texto(p, '#fichaModo')) === 'Pedidos' && (await texto(p, '#fichaSub')) === 'Tus productos (6)';
  },
  'en el celular la ficha enseña 3 productos y un botón para verlos todos': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando');
    const visibles = () => p.locator('#fichaProductos li').evaluateAll((l) => l.filter((x) => x.checkVisibility()).length);
    const antes = await visibles();
    await p.locator('#fichaMas').click();
    return antes === 3 && (await visibles()) === 6 && (await p.locator('#fichaMas').getAttribute('aria-expanded')) === 'true'
      && (await texto(p, '#fichaMas')) === 'Ver menos';
  },
  'una estética dice citas y servicios, con centavos': async ({ abrir }) => {
    const p = await abrir('#/e/servicio');
    const productos = (await p.locator('#fichaProductos li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
    return (await texto(p, '#fichaModo')) === 'Citas' && (await texto(p, '#fichaSub')) === 'Tus servicios (3)' && productos[2] === 'Manicure $180.50';
  },
  'sin «negocio» en la API no hay ficha ni nombre inventado': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando-sin-negocio');
    return !(await p.locator('#ficha').isVisible()) && !(await p.locator('#subtitulo .del-negocio').count())
      && (await texto(p, '#subtitulo')).startsWith('Empezó a las ');
  },
  'el color del negocio va solo en lo del negocio; marca y botones siguen en azul talavera': async ({ abrir }) => {
    // A-F3 (r8-impeccable): «anil» es de Cuadrilla en todo el encargo; «negocio» toma el color del tipo.
    const color = (p, v) => p.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toUpperCase(), v);
    const [a, b, c] = [await abrir('#/e/planeando'), await abrir('#/e/trabajando'), await abrir('#/e/servicio')];
    const boton = await b.evaluate(() => { const x = document.createElement('button'); x.className = 'boton boton-principal'; document.body.append(x); return getComputedStyle(x).backgroundColor; });
    const nombre = await b.locator('#subtitulo .del-negocio').evaluate((x) => getComputedStyle(x).color);
    const marca = await b.locator('.marca .m-sello').first().evaluate((x) => getComputedStyle(x).fill).catch(() => 'sin marca');
    return (await color(a, '--anil')) === '#1F43A0' && (await color(b, '--anil')) === '#1F43A0' && (await color(c, '--anil')) === '#1F43A0'
      && (await color(b, '--negocio')) === '#9A3B0C' && (await color(c, '--negocio')) === '#9B1B5A'
      && boton === 'rgb(31, 67, 160)' && nombre === 'rgb(154, 59, 12)' && (marca === 'sin marca' || marca === 'rgb(31, 67, 160)');
  },
  'el acento de cada tipo se lee bien en claro y en oscuro (contraste de 4.5 o más)': async ({ abrir }) => {
    const medir = () => {
      const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
      const c = document.createElement('canvas'); c.width = c.height = 1;
      const x = c.getContext('2d', { willReadFrequently: true });
      const rgb = (col) => { x.clearRect(0, 0, 1, 1); x.fillStyle = col; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const L = (col) => { const [r, g, b] = rgb(col).map((u) => u / 255).map((u) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const cr = (a, b) => { const [m, n] = [L(a), L(b)].sort((p, q) => q - p); return (m + 0.05) / (n + 0.05); };
      return [document.documentElement.dataset.tipo, Math.min(cr(v('--negocio'), v('--hoja')), cr(v('--negocio'), v('--papel')), cr(v('--negocio'), v('--tinte-negocio')))];
    };
    const medidas = [];
    for (const [hash, tipo] of [['#/e/trabajando', 'comida'], ['#/e/servicio', 'servicio']]) {
      for (const oscuro of [false, true]) {
        const [t, minimo] = await (await abrir(hash, { oscuro })).evaluate(medir);
        medidas.push(`${tipo}${oscuro ? ' oscuro' : ''} ${minimo.toFixed(2)}`);
        if (t !== tipo || minimo < 4.5) { console.log('         contraste: ' + medidas.join(', ')); return false; }
      }
    }
    console.log('         contraste mínimo: ' + medidas.join(', '));
    return true;
  },
  'recuerda el negocio: saluda por su nombre y lo manda porque se ve': async ({ abrir, falsa }) => {
    const p = await abrir('#/e/trabajando');
    await p.evaluate(() => { location.hash = '#/'; });
    await espera(400);
    const saludo = await texto(p, '#saludo'), rec = await texto(p, '#recuerdoTexto');
    await p.locator('#texto').fill('Quiero un cartel nuevo');
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//, { timeout: 3000 }).catch(() => {});
    const r = (falsa.recibidos.filter((x) => x.ruta === '/api/encargos').at(-1) || {}).cuerpo || {};
    return saludo === 'Hola otra vez, Tamales Doña Chayo' && rec === 'Para Tamales Doña Chayo · 6 productos · WhatsApp 55 0000 0000'
      && r.whatsapp === '525500000000' && r.negocio && r.negocio.nombre === 'Tamales Doña Chayo' && r.negocio.tipo === 'comida'
      && r.negocio.productos.length === 6 && r.negocio.productos[3].precio === 22;
  },
  '«Empezar de cero» olvida el negocio y ya no lo manda': async ({ abrir, falsa }) => {
    const p = await abrir('#/', { almacen: { 'cuadrilla:negocio': JSON.stringify(NEGOCIO) } });
    const antes = (await p.locator('#recuerdo').isVisible()) && (await p.locator('#empezarCero').isVisible());
    await p.locator('#empezarCero').click();
    await espera(150);
    const sigue = (await p.locator('#recuerdo').isVisible()) || (await p.locator('#saludo').isVisible());
    await p.locator('#texto').fill('Quiero mi página');
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//, { timeout: 3000 }).catch(() => {});
    const r = (falsa.recibidos.filter((x) => x.ruta === '/api/encargos').at(-1) || {}).cuerpo || {};
    return antes && !sigue && r.texto === 'Quiero mi página' && !('whatsapp' in r) && !('negocio' in r);
  },
  'lo recordado en otra pestaña no va con el encargo si aquí no se ve': async ({ abrir, falsa }) => {
    const p = await abrir('#/');
    await p.evaluate((n) => localStorage.setItem('cuadrilla:negocio', JSON.stringify(n)), NEGOCIO); // otra pestaña lo guardó
    await p.locator('#texto').fill('Quiero mi página de hoy');
    await p.locator('#enviar').click();
    await p.waitForURL(/#\/e\//, { timeout: 3000 }).catch(() => {});
    const r = (falsa.recibidos.filter((x) => x.ruta === '/api/encargos').at(-1) || {}).cuerpo || {};
    return r.texto === 'Quiero mi página de hoy' && !('whatsapp' in r) && !('negocio' in r);
  },
  'después de «Empezar de cero», un encargo de antes no lo vuelve a recordar': async ({ abrir }) => {
    const p = await abrir('#/', { almacen: { 'cuadrilla:negocio': JSON.stringify(NEGOCIO) } });
    await p.locator('#empezarCero').click();
    await p.evaluate(() => { location.hash = '#/e/trabajando'; });
    await espera(500);
    await p.evaluate(() => { location.hash = '#/'; });
    await espera(300);
    return !(await p.locator('#recuerdo').isVisible()) && (await p.evaluate(() => !JSON.parse(localStorage.getItem('cuadrilla:negocio')).nombre));
  },
  'el WhatsApp que respondió se recuerda para la próxima vez': async ({ abrir }) => {
    const p = await abrir('#/e/pregunta-tel');
    await p.locator('#tel').fill('55 1234 5678');
    await p.locator('#formPregunta button[type="submit"]').click();
    await espera(200);
    return p.evaluate(() => (JSON.parse(localStorage.getItem('cuadrilla:negocio') || '{}').whatsapp) === '525512345678');
  },
  // N5 (r9-impeccable): el número como lo ve en su perfil de WhatsApp, tecleado (pressSequentially respeta el maxlength).
  'N5: el WhatsApp escrito con +52 o con 521 se acepta, como en Deska': async ({ abrir, falsa }) => {
    const manda = async (tecleado) => {
      const p = await abrir('#/e/pregunta-tel');
      await p.locator('#tel').pressSequentially(tecleado);
      await p.locator('#formPregunta button[type="submit"]').click();
      await espera(200);
      const r = falsa.recibidos.filter((x) => x.ruta === '/api/encargos/pregunta-tel/respuesta').at(-1);
      const error = await p.locator('#ayudaTel.ayuda-error').count();
      falsa.recibidos.length = 0;
      return error ? 'error' : (r && r.cuerpo.respuesta);
    };
    const r = [];
    for (const t of ['+52 55 1234 5678', '+52 1 55 1234 5678', '521 5512345678', '52 55 1234 5678', '55 1234 5678']) r.push(await manda(t));
    console.log('         respuestas: ' + r.join(', '));
    return r.every((x) => x === '5512345678');
  },
  'N5: un número que no es de 10 dígitos sigue pidiendo los 10, también con +52': async ({ abrir, falsa }) => {
    const manda = async (tecleado) => {
      const p = await abrir('#/e/pregunta-tel');
      await p.locator('#tel').pressSequentially(tecleado);
      await p.locator('#formPregunta button[type="submit"]').click();
      await espera(200);
      const mandado = falsa.recibidos.some((x) => x.ruta === '/api/encargos/pregunta-tel/respuesta');
      falsa.recibidos.length = 0;
      return mandado ? 'mandado' : await texto(p, '#ayudaTel');
    };
    // «+52 1» con un dígito de menos (12 dígitos que empiezan con 521), 11 dígitos, 9 dígitos y 14 dígitos.
    const r = [await manda('+52 1 55 1234 567'), await manda('55 1234 56789'), await manda('+52 55 1234 567'), await manda('+52 1 55 1234 56789')];
    console.log('         avisos: ' + r.join(' | '));
    return r[0].startsWith('Sobran números') && r[1].startsWith('Sobran números') && r[2].startsWith('Sobran números') && r[3].startsWith('Sobran números');
  },
  'N13: el botón del comprobante dice que imprime': async ({ abrir }) => {
    const p = await abrir('#/e/listo');
    return (await texto(p, '#c-guardar')) === 'Imprimir comprobante' && !(await p.locator('#s-comprobante').innerText()).includes('Guardar comprobante');
  },
  // Falla 7 (ensayo-personaje.md): con el módulo real de web/personaje/, ningún evento de la App queda sin acción.
  'con el módulo real del personaje no llega ningún evento desconocido': async ({ abrir }) => {
    const m = [];
    for (const hash of ['#/e/trabajando', '#/e/trabajando-mas', '#/e/devuelto', '#/e/revisando']) {
      const p = await abrir(hash, { personajeReal: true });
      await p.waitForFunction(() => window.CuadrillaPersonaje && window.CuadrillaPersonaje.medidas().montajes > 0, null, { timeout: 10000 });
      await espera(2500); // un sondeo más: llega el mismo encargo otra vez
      m.push(await p.evaluate(() => window.CuadrillaPersonaje.medidas()));
    }
    const ok = m.every((x) => x.desconocidos === 0 && x.acciones + x.enCola > 0 && !x.error);
    if (!ok) console.log('         medidas del personaje: ' + JSON.stringify(m.map(({ desconocidos, acciones, enCola, error }) => ({ desconocidos, acciones, enCola, error }))));
    return ok;
  },
  'sin el módulo del personaje no hay contenedor ni botón': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando'), q = await abrir('#/e/listo/entrega');
    // Sin el botón dentro, el contenedor vacío ya no ocupa lugar: se mira que quede escondido, no solo que no se vea.
    return (await p.locator('#personaje').evaluate((x) => x.hidden)) && !(await q.locator('#vestidor').isVisible()) && (await q.locator('#e-piezas').isVisible())
      && p.errores.length === 0 && q.errores.length === 0;
  },
  'el personaje que llega tarde se monta y recibe el encargo de ahora con su rastro y la ficha, sin estado()': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando', { init: PERSONAJE_FALSO });
    // Desde aquí la App ya no responde: lo que se monte sale solo del evento «cuadrilla-personaje-listo».
    await p.route(/\/api\/encargos\/trabajando/, (r) => r.abort('connectionrefused'));
    await p.evaluate(() => window.__pjLlega());
    await espera(150);
    const l = await p.evaluate(() => window.__pj);
    const [m, v, f] = l;
    return l.length === 3 && m[0] === 'montar' && m[1] === 'personajeEscena' && m[2].tipo === 'comida'
      && v[0] === 'evento' && v[1].encargo.id === 'trabajando' && v[1].encargo.estado === 'trabajando' && v[1].rastro.herramientas.length === 2
      && f[0] === 'ficha' && f[1].nombre === 'Tamales Doña Chayo' && f[1].productos.length === 6 && f[1].whatsapp === '525500000000'
      && !l.some((x) => x[0] === 'estado') && (await p.locator('#personaje').isVisible());
  },
  'el personaje recibe {encargo, rastro} en cada sondeo y la ficha una sola vez': async ({ abrir, falsa }) => {
    const p = await abrir('#/e/trabajando', { init: PERSONAJE_FALSO, personajeYa: true });
    // El motor avanza: el mismo encargo trae ahora lo de «trabajando-mas».
    const mas = await (await fetch(falsa.base + '/api/encargos/trabajando-mas')).json();
    const rastro = await (await fetch(falsa.base + '/api/encargos/trabajando-mas/rastro')).json();
    await p.route(/\/api\/encargos\/trabajando(\/rastro)?$/, (r) => r.fulfill({ json: r.request().url().endsWith('/rastro') ? rastro : { ...mas, id: 'trabajando' } }));
    await espera(4400);
    const l = await p.evaluate(() => window.__pj);
    const ev = l.filter((x) => x[0] === 'evento').map((x) => x[1]), ultimo = ev[ev.length - 1];
    return ev.length >= 3 && ev.every((x) => x.encargo && x.encargo.id === 'trabajando' && 'rastro' in x)
      && ultimo.encargo.tareas.find((t) => t.id === 'pagina').estado === 'lista' && ultimo.rastro.herramientas.length === 4
      && l.filter((x) => x[0] === 'ficha').length === 1 && !l.some((x) => x[0] === 'estado');
  },
  'con el personaje a la vista, «listo» se queda 2.5 s en Trabajando y luego pasa al comprobante': async ({ abrir, falsa }) => {
    const p = await abrir('#/e/trabajando', { init: PERSONAJE_FALSO, personajeYa: true });
    const listo = await (await fetch(falsa.base + '/api/encargos/listo')).json();
    await p.route(/\/api\/encargos\/trabajando(\/rastro)?$/, (r) => r.fulfill({ json: r.request().url().endsWith('/rastro')
      ? { id: 'trabajando', herramientas: [], turnos: [], comprobantes: [], devoluciones: [], historial: [] } : { ...listo, id: 'trabajando' } }));
    await espera(2300);
    const durante = (await p.locator('#s-trabajo').isVisible()) && (await texto(p, '#titular')) === 'Tu encargo está listo'
      && (await p.evaluate(() => window.__pj.some((x) => x[0] === 'evento' && x[1].encargo.estado === 'listo')));
    await espera(2800);
    return durante && (await p.locator('#s-comprobante').isVisible());
  },
  'en el celular el personaje va antes de la ficha': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando', { init: PERSONAJE_FALSO, personajeYa: true });
    const y = (s) => p.locator(s).first().evaluate((x) => x.getBoundingClientRect().y);
    return (await p.locator('#personaje').isVisible()) && (await y('#personaje')) < (await y('#ficha')) && (await y('#ficha')) < (await y('#relevo .etapa'));
  },
  // N11 (r9-impeccable): vestir a la cuadrilla es un extra del final, no una decisión a mitad del trabajo.
  'N11: «Vestir a tu cuadrilla» no sale mientras la cuadrilla trabaja': async ({ abrir }) => {
    for (const hash of ['#/e/planeando', '#/e/trabajando', '#/e/trabajando-mas', '#/e/devuelto', '#/e/revisando', '#/e/pregunta-precio']) {
      const p = await abrir(hash, { init: PERSONAJE_FALSO, personajeYa: true });
      if ((await p.locator('#vestidor').isVisible()) || (await p.locator('main:not([hidden])').innerText()).includes('Vestir a tu cuadrilla')) { console.log('         sale en ' + hash); return false; }
    }
    return true;
  },
  '«Vestir a tu cuadrilla» sale en la entrega, después de «Hacer otro encargo», y abre el vestidor': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega', { init: PERSONAJE_FALSO, personajeYa: true });
    const dice = await texto(p, '#vestidor');
    const despues = await p.locator('#vestidor').evaluate((b) => { const otro = b.parentElement.querySelector('a[href="#/"]'); return !!otro && !!(otro.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); });
    await p.locator('#vestidor').click();
    return dice === 'Vestir a tu cuadrilla' && despues && (await p.evaluate(() => window.__pj.filter((x) => x[0] === 'vestidor').length === 1));
  },
  '«Vestir a tu cuadrilla» aparece en la entrega si el personaje llega tarde': async ({ abrir }) => {
    const p = await abrir('#/e/listo/entrega', { init: PERSONAJE_FALSO });
    const antes = await p.locator('#vestidor').isVisible();
    await p.evaluate(() => window.__pjLlega());
    await espera(150);
    return !antes && (await p.locator('#vestidor').isVisible());
  },
  'si el personaje falla, la pantalla sigue y su lugar se esconde': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando', { init: () => { window.CuadrillaPersonaje = { montar() { throw new Error('sin WebGL'); }, estado() {}, ficha() {}, evento() {} }; } });
    await espera(2300);
    return p.errores.length === 0 && !(await p.locator('#personaje').isVisible()) && (await p.locator('.tarea').count()) === 5
      && (await texto(p, '#ahora')).startsWith('Ahora se está haciendo tu página');
  },
  'con movimiento reducido nada se mueve': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando', { quieto: true });
    return p.evaluate(() => [...document.querySelectorAll('.tarea[data-estado="trabajando"] .avance, .puntos i')]
      .every((x) => getComputedStyle(x, x.classList.contains('avance') ? '::after' : null).animationName === 'none'));
  },
  // ---- App r3 (revision/r8-impeccable.md §3) ----
  'A-F2: ninguna pantalla abre con un rótulo chico encima del título': async ({ abrir }) => {
    for (const [hash, h1] of [['#/e/listo', '#c-titulo'], ['#/e/rechazado', '#s-rechazado h1'], ['#/e/sin-cuota', '#f-titulo'], ['#/e/fallo', '#f-titulo'],
      ['#/e/trabajando', '#titular'], ['#/e/pregunta-tel', '#p-texto'], ['#/e/pregunta-precio', '#p-texto']]) {
      const p = await abrir(hash);
      const antes = await p.locator(h1).evaluate((x) => { const a = x.previousElementSibling; return a && a.classList.contains('antetitulo') ? a.textContent.trim() : ''; });
      if (antes || !(await p.locator(h1).isVisible())) { console.log(`         ${hash}: «${antes}»`); return false; }
    }
    return true;
  },
  'A-F2: la cinta de la pregunta dice quién la hace': async ({ abrir }) => {
    const [a, b] = [await abrir('#/e/pregunta-tel'), await abrir('#/e/pregunta-precio')];
    return (await texto(a, '.pregunta-cinta')) === 'El jefe necesita algo de ti' && (await texto(b, '.pregunta-cinta')) === 'El revisor necesita algo de ti';
  },
  'A-F4: las cajas llevan borde completo, sin raya gruesa a la izquierda': async ({ abrir }) => {
    const p = await abrir('#/e/sin-cuota');
    // Con var() en el atajo, el CSSOM deja vacías las propiedades sueltas: se lee el texto de cada regla.
    const rayas = await p.evaluate(() => [...document.styleSheets].flatMap((h) => [...h.cssRules]).filter((r) => r.style
      && /border-left(-width)?:\s*([3-9]|\d{2,})(\.\d+)?px/.test(r.style.cssText)).map((r) => r.selectorText));
    const caja = await p.locator('#f-caja').evaluate((x) => { const c = getComputedStyle(x); return [c.borderTopWidth, c.borderLeftWidth, c.borderTopColor === c.borderLeftColor]; });
    if (rayas.length) console.log('         con raya: ' + rayas.join(', '));
    return !rayas.length && caja[0] === caja[1] && parseFloat(caja[0]) > 0 && caja[2];
  },
  'A-F7: la palomita entra sin rebote': async ({ abrir }) => {
    const p = await abrir('#/e/trabajando');
    return p.evaluate(() => [...document.styleSheets].flatMap((h) => [...h.cssRules]).filter((r) => r.selectorText === '.tarea.recien .estado svg')
      .map((r) => r.style.animationTimingFunction).join() === 'cubic-bezier(0.16, 1, 0.3, 1)');
  },
};

// Cada inversión rompe a propósito lo que mide una prueba; con ella, esa prueba tiene que fallar.
const INVERSIONES = [
  ['sin conexión al mandar el encargo: lo dice en palabras, sin alert, y el texto sigue', 'cuadrilla.js', "catch (e) { decirError(errorPedir, humano(e, 'encargo')); }", 'catch (e) { alert(e.message); }'],
  ['sin conexión al responder: lo dice en la pregunta, sin alert', 'cuadrilla.js', "decirError(errorP, humano(err, 'respuesta'));", 'alert(err.message);'],
  ['sin conexión al intentar otra vez: lo dice, sin alert', 'cuadrilla.js', "catch (err) { decirError(errorF, humano(err, 'encargo')); }", 'catch (err) { alert(err.message); }'],
  ['si se cae la conexión mientras trabaja, lo dice y sigue intentando', 'cuadrilla.js', "$('#sinConexion').hidden = false;", ''],
  ['la pantalla de trabajo no muestra nombres de herramientas', 'cuadrilla.js', ": HECHO[x.herramienta] || 'Trabajó en su parte';", ': x.herramienta;'],
  ['cada tarea está en la etapa de quien la hace', 'cuadrilla.js', "const etapaDe = (r) => (r === 'jefe' ? 'jefe' : r === 'revisor' ? 'revisor' : 'ayudantes');", "const etapaDe = () => 'ayudantes';"],
  ['dice qué pasa ahora', 'cuadrilla.js', "$('#ahora').textContent = ahoraTexto(e);", ''],
  ['la pieza que regresó el revisor dice por qué, en palabras', 'cuadrilla.js', "'QR del cartel': 'el código QR no llevaba a tu página'", "'QR del cartel': 'QR del cartel'"],
  ['con un precio que confirmó la persona, la tarjeta lo dice una sola vez', 'cuadrilla.js', "pd.hidden = !dev || dev.origen === 'persona';", 'pd.hidden = !dev;'],
  ['sin cuota de Kiro dice pausa, no ofrece cambiar el encargo y reintentar queda secundario', 'cuadrilla.js', "$('#f-cambiar').hidden = pausa;", ''],
  ['sin cuota de Kiro dice pausa, no ofrece cambiar el encargo y reintentar queda secundario', 'cuadrilla.js', 'const pausa = e.sin_cuota === true;', 'const pausa = false;'],
  ['un fallo de verdad sigue ofreciendo cambiar el encargo e intentar otra vez', 'cuadrilla.js', 'const pausa = e.sin_cuota === true;', 'const pausa = true;'],
  ['B1: en el celular, el aviso de mandar vacío queda a la vista', 'cuadrilla.js', "if (r.top < 0 || r.bottom > innerHeight) caja.scrollIntoView({ block: 'center' });", ''],
  ['B1: sin conexión, el aviso queda a la vista en el celular', 'cuadrilla.js', "if (r.top < 0 || r.bottom > innerHeight) caja.scrollIntoView({ block: 'center' });", ''],
  ['la portada dice qué se entrega y cómo dictar', 'index.html', 'Te hacemos tu página con pedidos o citas por WhatsApp, un cartel con QR y 3 publicaciones. ', ''],
  ['cada frase una sola vez: «lo que únicamente tú sabes» solo en la pregunta, sin «lo hace, lo revisa y te lo entrega»', 'cuadrilla.js', "const AVISO = 'Tarda unos minutos. Si nos falta algo, como tu número de WhatsApp, te lo preguntamos.';",
    "const AVISO = 'Tarda unos minutos. Solo te vamos a preguntar lo que únicamente tú sabes, como tu número de WhatsApp.';"],
  ['B4: en el rechazo la salida buena es la principal y «Cambiar mi encargo» dice qué quitar', 'cuadrilla.js', "$('#pistaRechazo').hidden = params.get('de') !== 'rechazo';", ''],
  ['B4: sin venir de un rechazo no sale la pista', 'cuadrilla.js', "$('#pistaRechazo').hidden = params.get('de') !== 'rechazo';", "$('#pistaRechazo').hidden = false;"],
  ['B12: la foto chica de «Tu encargo» abre la foto completa', 'cuadrilla.js', "if (d.showModal) d.showModal(); else d.setAttribute('open', '');", ''],
  ['el precio que confirmó la persona sale sin el punto de la frase', 'cuadrilla.js', String.raw`match(/\$\s?\d+(?:[.,]\d+)*/)`, String.raw`match(/\$\s?\d[\d.,]*/)`],
  ['la foto se nombra solo si el encargo traía foto', 'cuadrilla.js', "return !!(g && g.foto) || textos.some(", 'return true || textos.some('],
  ['la foto se nombra solo si el encargo traía foto', 'cuadrilla.js', "x.herramienta === 'cuadrilla_guardar_lectura' && !conFoto ?", 'false ?'],
  ['la foto se nombra solo si el encargo traía foto', 'cuadrilla.js', "en tu mensaje${conFoto ? ' y tu foto' : ''}:", 'en tu mensaje:'],
  ['en el fallo, «la misma foto» solo si hay una foto que volver a mandar', 'cuadrilla.js', "mismo = gf && gf.foto ? 'el mismo texto y la misma foto'", "mismo = true ? 'el mismo texto y la misma foto'"],
  ['con el módulo real del personaje no llega ningún evento desconocido', 'cuadrilla.js', "pj('evento', { encargo: e, rastro });", "pj('evento', { estado: e.estado });"],
  ['con el módulo real del personaje no llega ningún evento desconocido', 'index.html', '<script type="module" src="/web/personaje/personaje.js"></script>', ''],
  ['B6: la ficha dice cómo corregir algo', 'index.html', '¿Algo está mal? Espera a que termine y toca «Hacer otro encargo» para decirnos qué cambiar.', ''],
  ['B8: cuenta pasos, no partes', 'cuadrilla.js', 'pasos listos`', 'partes listas`'],
  ['B9 y B10: el comprobante explica el total y dice lo que hizo el revisor', 'cuadrilla.js', "(nPrecios ? ` y ${plural(nPrecios", "(false ? ` y ${plural(nPrecios"],
  ['B9 y B10: el comprobante explica el total y dice lo que hizo el revisor', 'cuadrilla.js', "(malas === 0 ? 'Todo bien' : ", "(malas === 0 ? `${ok} de ${total} pruebas bien` : "],
  ['B9 y B10: el comprobante explica el total y dice lo que hizo el revisor', 'index.html', 'Abrió cada enlace, pero no mandó ningún mensaje por ti.', 'Comprueba los enlaces; no manda mensajes por ti.'],
  ['B11: con algo que no funciona, el comprobante dice qué hacer', 'cuadrilla.js', 'queHacer.hidden = malas === 0;', 'queHacer.hidden = true;'],
  ['la entrega habla del negocio y su primer producto', 'cuadrilla.js', '    const mandala = neg && uno\n', '    const mandala = false\n'],
  ['todo lo que se toca mide al menos 44 px', 'estilos.css', '--toque-min: 48px;', '--toque-min: 30px;'],
  ['«Tus encargos» muestra lo pedido en este navegador con su estado', 'cuadrilla.js', 'const vivos = estados ? l.filter((x) => x.id in estados) : l;', 'const vivos = l;'],
  ['al hacer un encargo queda en «Tus encargos» con lo que escribió', 'cuadrilla.js', 'misAgregar(d.id, cuerpo.texto, new Date().toISOString());', ''],
  ['el ejemplo de la foto abre el selector de fotos', 'cuadrilla.js', 'if (ejemploConFoto && !fotoDatos) inputFoto.click();', 'if (false) inputFoto.click();'],
  ['«te mando la foto» sin foto avisa una vez y luego deja mandar', 'cuadrilla.js', 'if (!fotoDatos && (ejemploConFoto || diceFoto(texto.value)) && avisoFoto !== texto.value) {', 'if (false) {'],
  ['una foto que el navegador no sabe abrir (HEIC) se manda tal cual', 'cuadrilla.js', 'img.onerror = () => ok(lector.result);', "img.onerror = () => mal(new Error('no es una imagen'));"],
  ['una foto sin vista previa muestra un ícono con su nombre, no un cuadro vacío', 'cuadrilla.js', 'mini.onerror = () => { mini.hidden = true; icono.hidden = false;', 'mini.onerror = () => { mini.hidden = false;'],
  ['la portada promete pedidos o citas, no solo pedidos', 'index.html', 'Tu página en internet, con pedidos o citas por WhatsApp', 'Tu página en internet, con pedidos por WhatsApp'],
  ['la nota de la pregunta dice que lo demás lo decide tu cuadrilla', 'index.html', 'Todo lo demás lo decide tu cuadrilla.', 'Todo lo demás lo decide el jefe.'],
  ['la opción de precio dice de dónde sale y se manda tal cual llegó', 'cuadrilla.js', '<span class="oculto">, </span>', ''],
  ['las pruebas técnicas van plegadas bajo «Pruebas técnicas (N)»', 'cuadrilla.js', "if (PRUEBA_SIMPLE[f.prueba] || f.resultado !== 'ok') {", 'if (true) {'],
  ['una prueba técnica que falla nunca queda plegada', 'cuadrilla.js', "if (PRUEBA_SIMPLE[f.prueba] || f.resultado !== 'ok') {", 'if (PRUEBA_SIMPLE[f.prueba]) {'],
  ['N3: cada publicación tiene un solo «Compartir», sin «Copiar texto», «Descargar» ni «Compartir las 3»', 'cuadrilla.js', '<button type="button" class="boton boton-secundario" data-compartir-post="${i}"',
    '<button type="button" class="boton boton-secundario" data-copiar-texto="${i}">Copiar texto</button><button type="button" class="boton boton-secundario" data-compartir-post="${i}"'],
  ['N3: cada publicación tiene un solo «Compartir», sin «Copiar texto», «Descargar» ni «Compartir las 3»', 'cuadrilla.js', "Sirven para Facebook, Instagram y WhatsApp.</p></section>`;",
    'Sirven para Facebook, Instagram y WhatsApp.</p><div class="botones"><button type="button" class="boton boton-secundario" data-compartir-archivos="posts">Compartir las ${n}</button></div></section>`;'],
  ['N3: cada publicación tiene un solo «Compartir», sin «Copiar texto», «Descargar» ni «Compartir las 3»', 'cuadrilla.js', "${conTexto ? ' Al compartir una, va con su texto.' : ''}", "${' Al compartir una, va con su texto.'}"],
  ['N3: «Compartir» manda la imagen de esa publicación con su texto, y copia el texto por si la app no lo pone', 'cuadrilla.js', 'p.texto ? { text: p.texto } : {}', '{}'],
  ['N3: «Compartir» manda la imagen de esa publicación con su texto, y copia el texto por si la app no lo pone', 'cuadrilla.js', 'const i = Number(b.dataset.compartirPost), p = posts[i]', 'const i = 0, p = posts[i]'],
  ['N3: «Compartir» manda la imagen de esa publicación con su texto, y copia el texto por si la app no lo pone', 'cuadrilla.js', "if (p.texto && (await copiar(p.texto))) avisar(aviso, 'También copiamos el texto, por si tu app no lo pone.');", ''],
  ['N3: sin compartir archivos, el mismo toque baja la imagen de esa publicación y copia su texto', 'cuadrilla.js', 'document.body.append(a); a.click(); a.remove();', ''],
  ['N3: sin compartir archivos, el mismo toque baja la imagen de esa publicación y copia su texto', 'cuadrilla.js', "(await copiar(p.texto)) ? 'Copiamos el texto y bajamos la imagen.'", "false ? 'Copiamos el texto y bajamos la imagen.'"],
  ['N3: si cierra el menú de compartir sin elegir, no se baja ni se copia nada', 'cuadrilla.js', "if (!err || err.name !== 'AbortError') aMano(p, i, aviso); return;", 'aMano(p, i, aviso); return;'],
  ['N3: una publicación vieja sin texto se comparte o se baja sola', 'cuadrilla.js', "if (!p.texto) { avisar(aviso, 'Bajamos la imagen.'); return; }", ''],
  ['bajo las publicaciones dice dónde subirlas', 'cuadrilla.js', 'Sirven para Facebook, Instagram y WhatsApp.', 'Sirven para tu estado de WhatsApp y para Facebook.'],
  ['la entrega pone la foto que mandó junto a su página', 'cuadrilla.js', "img.onload = () => { fig.hidden = false;", 'img.onload = () => { fig.hidden = true;'],
  ['sin foto del encargo no queda un cuadro vacío en la entrega', 'cuadrilla.js', 'if (k < fuentes.length) img.src = fuentes[k]; else fig.remove();', 'if (k < fuentes.length) img.src = fuentes[k]; else fig.hidden = false;'],
  ['copiar con permiso dice «Enlace copiado»', 'cuadrilla.js', 's.textContent = listo; nota.hidden = true;', 'nota.hidden = true;'],
  ['si no se puede copiar, dice cómo copiarlo a mano', 'cuadrilla.js', '} else {\n        nota.hidden = false;\n      }', '}'],
  ['al cambiar de pantalla el foco va al título', 'cuadrilla.js', 'if (h) h.focus({ preventScroll: true });', ''],
  ['con el plan, el subtítulo dice «Para <negocio>» y la ficha trae lo del plan', 'cuadrilla.js', "$('#fichaProductos').innerHTML = n.productos.map(", "$('#fichaProductos').innerHTML = [].map("],
  ['en el celular la ficha enseña 3 productos y un botón para verlos todos', 'cuadrilla.js', "$('#fichaProductos').classList.toggle('plegada');", ''],
  ['r11 t5 falla 3: un precio «desde» sale «Desde $25» en la lista del comprobante, como en la página', 'cuadrilla.js',
    "precio = desde ? 'Desde ' + desde[1] :", 'precio = desde ? desde[1] :'],
  ['una estética dice citas y servicios, con centavos', 'cuadrilla.js', "'$' + (Number.isInteger(p) ? p : p.toFixed(2))", "'$' + p"],
  ['sin «negocio» en la API no hay ficha ni nombre inventado', 'cuadrilla.js', 'const negocioDe = (e) => (e.negocio && e.negocio.nombre ? limpiarNegocio(e.negocio) : null);',
    "const negocioDe = (e) => limpiarNegocio(e.negocio || { nombre: 'Tu negocio', whatsapp: '520000000000' });"],
  ['el color del negocio va solo en lo del negocio; marca y botones siguen en azul talavera', 'cuadrilla.js', 'if ((document.documentElement.dataset.tipo || \'\') !== t) document.documentElement.dataset.tipo = t;', ''],
  ['el acento de cada tipo se lee bien en claro y en oscuro (contraste de 4.5 o más)', 'estilos.css', ':root[data-tipo="comida"] { --negocio: #9A3B0C;', ':root[data-tipo="comida"] { --negocio: #E08A50;'],
  ['el acento de cada tipo se lee bien en claro y en oscuro (contraste de 4.5 o más)', 'estilos.css', '  :root[data-tipo="servicio"] { --negocio: #F29AC4; --tinte-negocio: #3A1A2A; }', '  :root[data-tipo="servicio"] { --negocio: #F29AC4; --tinte-negocio: #E890B8; }'],
  ['recuerda el negocio: saluda por su nombre y lo manda porque se ve', 'cuadrilla.js', 'try { await mandar(texto.value, fotoDatos, loQueSeVe()); }', 'try { await mandar(texto.value, fotoDatos); }'],
  ['«Empezar de cero» olvida el negocio y ya no lo manda', 'cuadrilla.js', 'try { localStorage.setItem(NEGOCIO, JSON.stringify({ desde: new Date().toISOString() })); }', 'try { localStorage.removeItem(\'otra\'); }'],
  ['lo recordado en otra pestaña no va con el encargo si aquí no se ve', 'cuadrilla.js', 'if (!n || $(\'#recuerdo\').hidden) return x;', 'if (!n) return x;'],
  ['después de «Empezar de cero», un encargo de antes no lo vuelve a recordar', 'cuadrilla.js', 'if (m.desde && creado && Date.parse(creado) < Date.parse(m.desde)) return;', ''],
  ['el WhatsApp que respondió se recuerda para la próxima vez', 'cuadrilla.js', "recordar({ whatsapp: '52' + d }, e.creado);", ''],
  ['sin el módulo del personaje no hay contenedor ni botón', 'cuadrilla.js', "$('#personaje').hidden = !window.CuadrillaPersonaje || pjRoto;", "$('#personaje').hidden = false;"],
  ['el personaje que llega tarde se monta y recibe el encargo de ahora con su rastro y la ficha, sin estado()', 'cuadrilla.js', "window.addEventListener('cuadrilla-personaje-listo', () => { verVestidor(); if (pjUltimo) personaje(...pjUltimo); });", ''],
  ['el personaje que llega tarde se monta y recibe el encargo de ahora con su rastro y la ficha, sin estado()', 'cuadrilla.js', "    pj('evento', { encargo: e, rastro });\n", "    pj('evento', { tipo: 'encargo', estado: e.estado });\n"],
  ['el personaje recibe {encargo, rastro} en cada sondeo y la ficha una sola vez', 'cuadrilla.js', 'if (ficha && f !== pjFicha) { pjFicha = f; pj(\'ficha\', ficha); }', "if (ficha) pj('ficha', ficha); pj('estado', 'esperando');"],
  ['con el personaje a la vista, «listo» se queda 2.5 s en Trabajando y luego pasa al comprobante', 'cuadrilla.js', '    if (festejar(e, m)) {\n', '    if (false) {\n'],
  ['en el celular el personaje va antes de la ficha', 'estilos.css', '  .relevo { display: contents; }\n', ''],
  ['«Vestir a tu cuadrilla» sale en la entrega, después de «Hacer otro encargo», y abre el vestidor', 'cuadrilla.js', "$('#vestidor').addEventListener('click', () => pj('abrirVestidor'));", ''],
  ['«Vestir a tu cuadrilla» sale en la entrega, después de «Hacer otro encargo», y abre el vestidor', 'index.html',
    '<a class="boton boton-secundario" href="#/"><svg class="i"><use href="#i-lapiz"/></svg>Hacer otro encargo</a>\n      <!-- N11', '<!-- N11'],
  ['N11: «Vestir a tu cuadrilla» no sale mientras la cuadrilla trabaja', 'index.html', '<div class="personaje-escena" id="personajeEscena"></div>',
    '<div class="personaje-escena" id="personajeEscena"></div><button type="button" class="boton boton-secundario"><svg class="i"><use href="#i-marca"/></svg>Vestir a tu cuadrilla</button>'],
  ['«Vestir a tu cuadrilla» aparece en la entrega si el personaje llega tarde', 'cuadrilla.js', "() => { verVestidor(); if (pjUltimo)", '() => { if (pjUltimo)'],
  ['sin el módulo del personaje no hay contenedor ni botón', 'cuadrilla.js', "$('#vestidor').hidden = pjRoto || !P || typeof P.abrirVestidor !== 'function';", "$('#vestidor').hidden = false;"],
  ['N5: el WhatsApp escrito con +52 o con 521 se acepta, como en Deska', 'cuadrilla.js', "if (d.length === 12 && d.startsWith('52') && d[2] !== '1') d = d.slice(2);", ''],
  ['N5: el WhatsApp escrito con +52 o con 521 se acepta, como en Deska', 'cuadrilla.js', "else if (d.length === 13 && d.startsWith('521')) d = d.slice(3);", ''],
  ['N5: el WhatsApp escrito con +52 o con 521 se acepta, como en Deska', 'cuadrilla.js', 'maxlength="20" aria-describedby="ayudaTel"', 'maxlength="14" aria-describedby="ayudaTel"'],
  ['N5: un número que no es de 10 dígitos sigue pidiendo los 10, también con +52', 'cuadrilla.js', " && d[2] !== '1') d = d.slice(2);", ') d = d.slice(2);'],
  ['N5: un número que no es de 10 dígitos sigue pidiendo los 10, también con +52', 'cuadrilla.js', '        if (d.length !== 10) {\n          ayuda.textContent', '        if (d.length < 10) {\n          ayuda.textContent'],
  ['N13: el botón del comprobante dice que imprime', 'index.html', 'Imprimir comprobante</button>', 'Guardar comprobante</button>'],
  ['si el personaje falla, la pantalla sigue y su lugar se esconde', 'cuadrilla.js', "try { P[que](...a); } catch (_) { pjRoto = true; $('#personaje').hidden = true; }", 'P[que](...a);'],
  ['el color del negocio va solo en lo del negocio; marca y botones siguen en azul talavera', 'estilos.css', ':root[data-tipo="comida"] { --negocio: #9A3B0C;', ':root[data-tipo="comida"] { --anil: #9A3B0C; --negocio: #9A3B0C;'],
  ['el color del negocio va solo en lo del negocio; marca y botones siguen en azul talavera', 'estilos.css', '.del-negocio { color: var(--negocio);', '.del-negocio { color: var(--anil);'],
  ['«Vestir a tu cuadrilla» sale en la entrega, después de «Hacer otro encargo», y abre el vestidor', 'index.html', 'Vestir a tu cuadrilla</button>', 'Tu cuadrilla</button>'],
  ['A-F2: ninguna pantalla abre con un rótulo chico encima del título', 'index.html', '<h1 class="titulo-grande" id="c-titulo"', '<p class="antetitulo">Comprobante del revisor</p><h1 class="titulo-grande" id="c-titulo"'],
  ['A-F2: ninguna pantalla abre con un rótulo chico encima del título', 'cuadrilla.js', 'let h = `<h1 class="titulo-grande" id="p-texto"', 'let h = `<p class="antetitulo">El jefe de cuadrilla te pregunta:</p><h1 class="titulo-grande" id="p-texto"'],
  ['A-F2: la cinta de la pregunta dice quién la hace', 'cuadrilla.js', "'El revisor necesita algo de ti'", "'El jefe necesita algo de ti'"],
  ['A-F4: las cajas llevan borde completo, sin raya gruesa a la izquierda', 'estilos.css', 'border: 1.5px solid var(--cempa); background: var(--tinte-cempa);', 'border-left: 4px solid var(--cempa); background: var(--tinte-cempa);'],
  ['A-F4: las cajas llevan borde completo, sin raya gruesa a la izquierda', 'estilos.css', 'border-radius: var(--radio-chico); border: 1.5px solid var(--fallo);\n  background: var(--hoja); }', 'border-radius: var(--radio-chico); border-left: 4px solid var(--fallo);\n  background: var(--hoja); }'],
  ['A-F7: la palomita entra sin rebote', 'estilos.css', 'cubic-bezier(.16, 1, .3, 1)', 'cubic-bezier(.2, 1.4, .4, 1)'],
  ['con movimiento reducido nada se mueve', 'estilos.css', '*, *::before, *::after { animation: none !important; transition: none !important; }', '*, *::before, *::after { transition: none !important; }'],
];

async function correr(web, solo = null) {
  const falsa = await servirFalsa({ web });
  const navegador = await chromium.launch({ channel: 'chrome', headless: true });
  const resultado = {};
  try {
    for (const [nombre, prueba] of Object.entries(PRUEBAS)) {
      if (solo && nombre !== solo) continue;
      const contextos = [];
      const abrir = async (hash, { almacen = null, permisos = [], init = null, initArg = undefined, quieto = false, oscuro = false, personajeYa = false,
        personajeReal = false } = {}) => {
        const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-MX',
          timezoneId: 'America/Mexico_City', permissions: permisos, reducedMotion: quieto ? 'reduce' : 'no-preference', colorScheme: oscuro ? 'dark' : 'light' });
        contextos.push(ctx);
        // Falla 7 (ensayo-personaje.md): el módulo real (/web/personaje/) reemplazaría al falso, así que se bloquea salvo en
        // las pruebas que lo piden con personajeReal.
        if (!personajeReal) await ctx.route('**/web/personaje/**', (r) => r.fulfill({ status: 404, body: '' }));
        if (almacen) await ctx.addInitScript((a) => { if (window === window.top) for (const [k, v] of Object.entries(a)) localStorage.setItem(k, v); }, almacen);
        if (init) await ctx.addInitScript(init, initArg);
        if (personajeYa) await ctx.addInitScript(() => { if (window === window.top) window.__pjLlega(); });
        const p = await ctx.newPage();
        p.dialogos = 0; p.errores = [];
        p.on('dialog', (d) => { p.dialogos++; d.dismiss(); });
        p.on('pageerror', (e) => { p.errores.push(String(e)); resultado[nombre + ' (error JS)'] = String(e); });
        await p.route(/^https:\/\/[\w-]+\.pages\.dev\//, (r) => r.fulfill({ body: '<!doctype html><title>página</title>', contentType: 'text/html' }));
        await p.goto(falsa.base + '/' + hash, { waitUntil: 'load' });
        await espera(500);
        return p;
      };
      try { resultado[nombre] = !!(await prueba({ abrir, falsa })); } catch (e) { resultado[nombre] = false; resultado[nombre + ' (excepción)'] = String(e).split('\n')[0]; }
      for (const c of contextos) await c.close();
    }
  } finally {
    await navegador.close();
    await falsa.cerrar();
  }
  return resultado;
}

let fallas = 0;
if (process.argv.includes('--invertir')) {
  // --solo <texto>: solo las inversiones cuyo nombre lo contiene.
  const soloInv = process.argv.includes('--solo') ? process.argv[process.argv.indexOf('--solo') + 1] : '';
  for (const [nombre, archivo, buscar, poner] of INVERSIONES) {
    if (soloInv && !nombre.includes(soloInv)) continue;
    const copia = mkdtempSync(join(tmpdir(), 'cuadrilla-web-'));
    cpSync(WEB, copia, { recursive: true });
    const ruta = join(copia, archivo), antes = readFileSync(ruta, 'utf8');
    if (!antes.includes(buscar)) { console.log(`  FALLA  la inversión de «${nombre}» no encontró el código que rompe`); fallas++; rmSync(copia, { recursive: true }); continue; }
    writeFileSync(ruta, antes.replace(buscar, poner));
    const r = await correr(copia, nombre);
    rmSync(copia, { recursive: true });
    const cayo = r[nombre] === false;
    console.log(`  ${cayo ? 'ok   ' : 'FALLA'}  rota a propósito, «${nombre}» ${cayo ? 'falla' : 'sigue pasando'}`);
    if (!cayo) fallas++;
  }
  const sinInversion = soloInv ? [] : Object.keys(PRUEBAS).filter((n) => !INVERSIONES.some(([m]) => m === n));
  if (sinInversion.length) { console.log('  FALLA  pruebas sin inversión: ' + sinInversion.join(', ')); fallas++; }
} else {
  // --solo <texto>: solo la primera prueba cuyo nombre lo contiene.
  const solo = process.argv.includes('--solo') ? Object.keys(PRUEBAS).find((n) => n.includes(process.argv[process.argv.indexOf('--solo') + 1])) : null;
  const r = await correr(WEB, solo);
  for (const [nombre, ok] of Object.entries(r)) {
    if (typeof ok === 'string') { console.log(`         ${nombre}: ${ok}`); if (nombre.endsWith('(error JS)')) fallas++; continue; }
    console.log(`  ${ok ? 'ok   ' : 'FALLA'}  ${nombre}`);
    if (!ok) fallas++;
  }
}
console.log('RESULTADO:', fallas ? `${fallas} fallas` : 'todo bien');
process.exit(fallas ? 1 : 0);
