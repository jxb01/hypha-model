# hypha-model — notes for coding agents

Start with `skills/hypha-model/SKILL.md`: the <h-model> format table, the tools, the loop.

```bash
node tools/bake.mjs models/<name>.html    # JSON report + shots/<name>.png
```

- write models into `models/`, look at the screenshot in `shots/`
- MCP server: `tools/mcp.mjs` (see `.mcp.json`) — `bake_model` returns the report plus the
  rendered screenshot as an image content block, so you see the model directly.
- examples: `app/models/*.html`