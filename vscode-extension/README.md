# Apache Seata Saga State Machine Designer (VS Code Extension)

Self-contained VS Code extension that embeds the complete **Seata Saga State Machine Designer** website (visual BPMN-style canvas, YAML/JSON split editor, comment preservation, multi-level `SubStateMachine` drill-down, compensation simulator, auto-layout, and `/docs` portal) and serves it directly on a local port inside VS Code.

## Features

- **Local Embedded Server & Bottom Status Bar Toggle**: Start and stop the local designer server (`http://127.0.0.1:18090` by default) directly from the VS Code bottom status bar, with automatic port conflict fallback and instant Keep-Alive socket cleanup on stop.
- **Browser & VS Code Tab Modes**: Open the full website in your system browser (with `asExternalUri` support for Remote-SSH / WSL / Dev Containers) or inside a native VS Code Webview tab.
- **Custom Editor & Two-Way Workspace Sync**: Open `*.saga.yaml`, `*.saga.json`, and `*.statemachine.*` files visually with side-by-side cursor sync, sibling `*.layout.*` sidecar watching, Problems panel diagnostics, CodeLens, JSON Schema validation, and snippets—all powered offline by the local server.
- **Optional MiniMax AI Layout**: Configure `seataSaga.aiLayout.apiKey` (or `MINIMAX_API_KEY`) to enable AI semantic layout directly on the local server.

## Settings (`settings.json`)

```json
{
  "seataSaga.serverPort": 18090,
  "seataSaga.serverHost": "127.0.0.1",
  "seataSaga.autoStart": false,
  "seataSaga.statusBarClickAction": "toggle",
  "seataSaga.defaultFormat": "yaml",
  "seataSaga.splitLayoutFile": true,
  "seataSaga.syncDiagnostics": true,
  "seataSaga.autoScanSubMachines": true
}
```
