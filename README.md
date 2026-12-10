# Cuadrilla

> README provisional (ronda 2 del Deskathon, 10 de diciembre de 2026).

Una persona común escribe lo que necesita (o manda una foto, por ejemplo su menú escrito a mano) y una cuadrilla de agentes se lo entrega terminado:

- un **jefe** que entiende el encargo y lo reparte,
- **trabajadores** que usan herramientas (armar la página, publicarla, hacer el cartel con QR, hacer los posts),
- un **revisor** que comprueba cada pieza con evidencia antes de entregarla.

La persona ve al equipo trabajar en frases simples. Encargo del video: «quiero vender mis tamales en línea» -> página publicada con pedidos por WhatsApp + cartel con QR en PDF + 3 posts, con su comprobante.

## Sobre qué está hecho

Cuadrilla es una **App de Kiro Crew** ([kirodotdev/KiroCrew](https://github.com/kirodotdev/KiroCrew), licencia Apache-2.0). Kiro Crew es una dependencia fijada al commit `c3f67348d86ae3b01079a37ac092bf1a1aeb8618` de su rama `main` y **no** está copiado en este repositorio. Todo el código de este repositorio se escribió durante el Deskathon, desde el jueves 10 de diciembre de 2026.

Lo nuestro son estas carpetas:

| Carpeta | Qué es | Rama |
|---|---|---|
| `app/` | La App de Kiro Crew: manifiesto, backend (API de encargos, estado, motor) y página de depuración | `main` |
| `docs/` | Contratos congelados (`docs/contrato-api.md`) | `main` |
| `herramientas/` | Las herramientas que usan los trabajadores | `herramientas` |
| panel de Deska | El panel que habla con Cuadrilla | `panel-deska` |

## Contrato

La API local y las herramientas siguen el contrato v1 en [`docs/contrato-api.md`](docs/contrato-api.md). Está congelado.

## Cómo correrlo

Pendiente: lo completa el núcleo al terminar la ronda 2.
