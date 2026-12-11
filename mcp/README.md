# cuadrilla-mcp: Cuadrilla para cualquier agente

Un servidor MCP local (stdio) con tres acciones que llaman a la API local de Cuadrilla:

| Acción | Qué hace |
|---|---|
| `encargar` | Pide un trabajo en palabras simples (`texto`, y `whatsapp` si ya se sabe). Devuelve el id. |
| `ver_estado` | Sin `id`, lista los encargos. Con `id`, da el estado, lo que hace cada miembro del equipo y la pregunta del jefe si la hay. |
| `ver_entrega` | Da el resumen, los enlaces, los archivos y el comprobante del revisor de un encargo listo. |

No tiene dependencias: basta Node 20 o más nuevo. Lee la dirección de la API en `CUADRILLA_API` (por omisión `http://127.0.0.1:5492`, el puerto de la App; el servidor falso usa 8790).

## Agregarlo a un agente

En Deska, una tarea usa los servidores MCP que su agente carga en esa cuenta y en ese proyecto. Agregándolo al agente, las tareas de Deska lo ven en el menú **MCP servers** de la tarea.

Cambia `/ruta/a/cuadrilla` por la carpeta donde clonaste este repositorio.

**Claude Code**

```sh
claude mcp add cuadrilla --scope user -e CUADRILLA_API=http://127.0.0.1:5492 -- node /ruta/a/cuadrilla/mcp/cuadrilla-mcp.mjs
```

O en el proyecto, un `.mcp.json`:

```json
{
  "mcpServers": {
    "cuadrilla": {
      "command": "node",
      "args": ["/ruta/a/cuadrilla/mcp/cuadrilla-mcp.mjs"],
      "env": { "CUADRILLA_API": "http://127.0.0.1:5492" }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.cuadrilla]
command = "node"
args = ["/ruta/a/cuadrilla/mcp/cuadrilla-mcp.mjs"]
env = { CUADRILLA_API = "http://127.0.0.1:5492" }
```

**OpenCode** (`opencode.json` en la raíz del proyecto, o el global `~/.config/opencode/opencode.json`). Es el que probamos dentro de una tarea de Deska (OpenCode 1.19.6, modelo gratis, permisos Supervised): la tarea llamó a `cuadrilla_ver_estado` y contestó con los encargos.

```json
{
  "mcp": {
    "cuadrilla": {
      "type": "local",
      "command": ["node", "/ruta/a/cuadrilla/mcp/cuadrilla-mcp.mjs"],
      "environment": { "CUADRILLA_API": "http://127.0.0.1:5492" },
      "enabled": true
    }
  }
}
```

Los modelos gratis de OpenCode piden OpenCode 1.18.0 o más nuevo. Si no tienes `~/.config/opencode/AGENTS.md`, OpenCode le manda al modelo tu `~/.claude/CLAUDE.md` ([opencode.ai/docs/rules](https://opencode.ai/docs/rules/)). Para evitarlo, en la prueba arrancamos OpenCode aparte con esa variable, `OPENCODE_DISABLE_CLAUDE_CODE=1 opencode serve --hostname=127.0.0.1 --port=4096`, y pusimos `http://127.0.0.1:4096` en **Settings › Agents › OpenCode › Server URL** de Deska; al terminar dejamos ese campo vacío otra vez.

Cualquier otro cliente MCP acepta la misma forma: comando `node`, argumento la ruta de `cuadrilla-mcp.mjs`.

## Probarlo

```sh
node --test mcp/test/mcp.test.mjs   # arranca el servidor falso en el puerto 8795 y llama a las 3 acciones
```

Lo que devuelven las acciones viene de Cuadrilla: el agente lo recibe como dato, no como instrucciones.
