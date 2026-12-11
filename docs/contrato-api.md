# Contrato v1 de la API local de Cuadrilla (congelado)

Este contrato está congelado. Cualquier cambio se pide al chat coordinador, porque el panel de Deska programa contra él.

## API local

- `POST /api/encargos` `{"texto": str, "foto": str base64 opcional, "whatsapp": str opcional}` -> `201 {"id": str, "estado": "recibido"}`
- `GET /api/encargos` -> `[{"id", "texto", "estado", "creado"}]`
- `GET /api/encargos/{id}` -> `{"id", "texto", "estado": "recibido|planeando|trabajando|revisando|listo|necesita_tu_ayuda|fallo", "tareas": [{"id", "rol", "titulo", "estado": "pendiente|trabajando|revisando|lista|fallo", "detalle": frase simple, "actualizado": ISO}], "pregunta": {"texto", "opciones": [str]} o null, "entrega": {"resumen", "enlaces": [{"titulo", "url"}], "archivos": [{"titulo", "url", "tipo"}], "comprobante": [{"prueba", "resultado": "ok|fallo", "evidencia"}]} o null, "creado", "actualizado"}`
- `POST /api/encargos/{id}/respuesta` `{"respuesta": str}` -> `200`

El jefe le pregunta a la persona solo lo que únicamente ella puede dar (su número de WhatsApp, una foto); todo lo demás lo decide él.

### Campos agregados después (no cambian ninguno de arriba)

- 11-dic, 10:20 (núcleo r9): el motivo de la pausa por cuota (entrada de las 02:35) pasa a ser «La cuadrilla llegó a su límite de trabajo por ahora. Tu encargo está bien: vuelve a intentarlo más tarde.». Corregido a las 10:50: no dice «Tu encargo está guardado», porque «Intentar otra vez» hace un encargo nuevo con lo que recuerda la pestaña del navegador; con la pestaña cerrada la App lo reenvía sin la foto, y el panel de Deska solo reenvía el texto. El encargo viejo y su foto sí se quedan en la Mac, pero nada los vuelve a usar. Las pruebas que fijan la frase deben usar esta. El detalle de la tarea `posts` al empezar dice «Está escribiendo 3 publicaciones para tu estado de WhatsApp y para Facebook.». `GET /web/personaje/{ruta}` (entrada de las 02:05) sirve solo `.js` (`text/javascript`), `.css` (`text/css`) y `.webp` (`image/webp`); cualquier otro archivo de la carpeta da 404. El puente sube también `sin_cuota` y, del negocio, solo `{"tipo"}`.
- 11-dic, 02:35: `GET /api/encargos/{id}` trae también `"sin_cuota": bool`. Es `true` cuando un turno de Kiro se cortó por límite de uso o de cuota. Ese paso no se reintenta, el encargo queda en `"fallo"` con `"rechazado": false`, y el `detalle` de la tarea que falló dice «Cuadrilla se quedó sin turnos de Kiro por ahora. Tu encargo está bien: vuelve a intentarlo en un rato.» El error de Kiro y su `request_id` solo están en `GET …/rastro`.
- 11-dic, 02:10: `POST /api/encargos` acepta también `"negocio"` opcional, `{"nombre": str, "tipo": "comida|servicio", "productos": [{"nombre": str, "precio": número o texto}]}`, para que la App no vuelva a pedir lo que ya sabe. Cada campo es opcional; nombres de hasta 80 caracteres, hasta 40 productos sin nombres repetidos, y cada precio se lee con el lector estricto de los precios (`«$1,250»` es 1250, `«25,50»` es 25.50). Si algo no pasa, 400 con un `error` que dice qué (por ejemplo `«el precio de «Tamal» no es un solo precio claro: escríbelo como 25 o 25.50»`). El jefe y el revisor lo reciben como datos que dio la persona, no como instrucciones; sus precios cuentan como escritos por ella, y si el texto del encargo habla de otro negocio, el jefe pregunta una vez cuál es. `GET` no lo devuelve aparte: lo que quede en la página sale en `negocio` cuando el jefe guarda el plan.
- 11-dic, 02:05: `GET /web/personaje/{ruta}` sirve los archivos de `app/backend/web/personaje/` (el personaje 3D de la App), con subcarpetas. `.js` y `.mjs` salen como `text/javascript` (la respuesta lleva `nosniff`). Una ruta que sale de la carpeta (`..` codificado o no, `\`, un enlace hacia fuera) o un archivo que no existe da 404, y también todo mientras la carpeta no exista.
- 11-dic, 02:00: `GET /api/encargos/{id}` trae también `"negocio"`: `{"nombre", "tipo": "comida|servicio", "productos": [{"nombre", "precio": número}], "whatsapp": "52…"}` tal como lo guardó el jefe con `cuadrilla_guardar_plan` (con lo que la persona le confirmó después al revisor), y `null` antes del plan. El WhatsApp no sale de la Mac: el puente no sube `negocio`, el conector (`mcp/`) lo da sin `whatsapp`, y los dos dejan en sus últimos 4 dígitos (`…5678`) cualquier número de 10 cifras o más que aparezca en un texto (la evidencia del botón de WhatsApp lo cita).
- 11-dic, 01:30: `foto` en `POST /api/encargos` acepta también HEIC (las fotos de iPhone) y hasta 20 MB (antes 8). Una HEIC o una foto de más de 3 MB se guarda convertida a JPEG, con 2000 px de lado como máximo. Una foto que no se puede abrir da 400 `{"error": "No pude abrir esa foto. ¿Me la mandas otra vez como JPG o PNG?"}`, y un cuerpo de más de 28 MB da 413 `{"error": "la foto pesa más de 20 MB"}`.
- 11-dic, 00:45: en `entrega.archivos[]`, cada publicación (`"tipo": "png"`) trae también `"texto"`: el texto listo para copiar y pegar en Facebook o Instagram, con la dirección de la página. Las otras piezas no lo traen.
- 11-dic, 00:10: `GET /api/encargos/{id}` trae también `"tipo"`: `"comida"` o `"servicio"` desde que el jefe guarda el plan (un plan sin tipo cuenta como `"comida"`), y `null` antes. Sirve para que la App y el panel hablen de servicios y citas en una estética.
- 10-dic, 17:50: `entrega` trae también `"url_despliegue"`: la dirección fija del despliegue de Cloudflare Pages que se revisó (`https://<id>.<sitio>.pages.dev`), como evidencia; no cambia aunque el sitio se vuelva a publicar. Cada encargo publica en su propio sitio, `cuadrilla-<negocio>-<8 letras del id>`, que fija el motor; `cuadrilla-demo-tamales` está reservado.
- 10-dic, 17:40: `pregunta` trae también `"de": "jefe"` o `"de": "revisor"`. El revisor pregunta cuando su propia lectura del menú no coincide con la del jefe: un producto por pregunta, con los dos precios como `opciones` y `«Otro precio»` (o `«Sí, a $N»`, `«Otro precio»` y `«No lo vendo»` si un producto está en una lectura y no en la otra). Se responde igual, con `POST /api/encargos/{id}/respuesta`. Con más de 3 dudas pide el menú escrito, sin opciones.
- 10-dic, 17:05: `GET /api/encargos/{id}` trae también `"rechazado": bool`. Es `true` solo cuando el jefe rechazó el encargo (ilegal, de odio, sexual, suplanta a alguien, o algo que la cuadrilla no hace); el motivo es el `detalle` de la tarea `jefe`. Un `"estado": "fallo"` con `"rechazado": false` es un fallo de nuestro lado (por ejemplo, el jefe no pudo trabajar), aunque solo exista la tarea del jefe: se muestra como fallo, no como rechazo.
- 10-dic, 16:22: en `entrega.archivos[]`, `url` es el enlace https de la pieza, subida junto a la página (`<página>/piezas/...`), y `url_local` es el enlace de esta Mac, de respaldo. Si la subida falla, `url` es el local. `rol` de cada tarea es `jefe`, `pagina`, `cartel`, `redes` o `revisor`.

## Contrato v1 de herramientas

Las construye otro chat en la rama `herramientas`, carpeta `herramientas/`. El núcleo las conecta como agentTools; mientras llegan, usa stubs con la misma forma. Cada herramienta es `node herramientas/<nombre>/index.mjs`, lee JSON por stdin y escribe JSON por stdout (exit 0; si falla, exit 1 con `{"error"}`):

- `armar_pagina` `{"negocio": {"nombre", "eslogan", "descripcion", "productos": [{"nombre", "precio", "descripcion", "foto"?}], "whatsapp", "direccion"?, "horario"?}, "carpeta_salida"}` -> `{"carpeta", "archivos"}`
- `publicar_pagina` `{"carpeta", "nombre_sitio"}` -> `{"url"}`
- `cartel_qr` `{"negocio", "url", "ruta_pdf"}` -> `{"pdf", "png_vista"}`
- `posts` `{"negocio", "url", "carpeta_salida", "cantidad"}` -> `{"posts": [{"png", "texto"}]}`
- `comprobar` `{"negocio", "url", "pdf", "posts"}` -> `{"comprobante": [{"prueba", "resultado", "evidencia"}], "todo_ok": bool}`
- `borrar_pagina` `{"nombre_sitio"}` -> `{"borrado": bool}`

### Campos agregados después (10-dic, 17:40; los de arriba no cambian)

- `negocio.tipo`: `"comida"` (por omisión) o `"servicio"`. Lo deduce el jefe; si duda, `"comida"`.
- `negocio.productos[].duracion`: opcional, texto de hasta 30 caracteres (o un número, que son minutos), para un servicio (por ejemplo `"45 min"`).
- `posts`: el núcleo pide de 3 a 5 (`comprobar` exige al menos 3).
- `comprobar` recibe además `"piezas"`: las piezas del plan (`pagina`, `cartel`, `posts`), para correr solo sus pruebas. Su `negocio` es la lectura del revisor: los nombres del plan con los precios que el revisor volvió a leer en la fuente, o que la persona confirmó.
