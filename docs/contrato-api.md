# Contrato v1 de la API local de Cuadrilla (congelado)

Este contrato está congelado. Cualquier cambio se pide al chat coordinador, porque el panel de Deska programa contra él.

## API local

- `POST /api/encargos` `{"texto": str, "foto": str base64 opcional, "whatsapp": str opcional}` -> `201 {"id": str, "estado": "recibido"}`
- `GET /api/encargos` -> `[{"id", "texto", "estado", "creado"}]`
- `GET /api/encargos/{id}` -> `{"id", "texto", "estado": "recibido|planeando|trabajando|revisando|listo|necesita_tu_ayuda|fallo", "tareas": [{"id", "rol", "titulo", "estado": "pendiente|trabajando|revisando|lista|fallo", "detalle": frase simple, "actualizado": ISO}], "pregunta": {"texto", "opciones": [str]} o null, "entrega": {"resumen", "enlaces": [{"titulo", "url"}], "archivos": [{"titulo", "url", "tipo"}], "comprobante": [{"prueba", "resultado": "ok|fallo", "evidencia"}]} o null, "creado", "actualizado"}`
- `POST /api/encargos/{id}/respuesta` `{"respuesta": str}` -> `200`

El jefe le pregunta a la persona solo lo que únicamente ella puede dar (su número de WhatsApp, una foto); todo lo demás lo decide él.

## Contrato v1 de herramientas

Las construye otro chat en la rama `herramientas`, carpeta `herramientas/`. El núcleo las conecta como agentTools; mientras llegan, usa stubs con la misma forma. Cada herramienta es `node herramientas/<nombre>/index.mjs`, lee JSON por stdin y escribe JSON por stdout (exit 0; si falla, exit 1 con `{"error"}`):

- `armar_pagina` `{"negocio": {"nombre", "eslogan", "descripcion", "productos": [{"nombre", "precio", "descripcion", "foto"?}], "whatsapp", "direccion"?, "horario"?}, "carpeta_salida"}` -> `{"carpeta", "archivos"}`
- `publicar_pagina` `{"carpeta", "nombre_sitio"}` -> `{"url"}`
- `cartel_qr` `{"negocio", "url", "ruta_pdf"}` -> `{"pdf", "png_vista"}`
- `posts` `{"negocio", "url", "carpeta_salida", "cantidad"}` -> `{"posts": [{"png", "texto"}]}`
- `comprobar` `{"negocio", "url", "pdf", "posts"}` -> `{"comprobante": [{"prueba", "resultado", "evidencia"}], "todo_ok": bool}`
- `borrar_pagina` `{"nombre_sitio"}` -> `{"borrado": bool}`
