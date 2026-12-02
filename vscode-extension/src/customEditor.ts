import * as vscode from 'vscode';

export const VIEW_TYPE = 'seataSaga.visualDesigner';
export const STANDALONE_VIEW_TYPE = 'seataSaga.standaloneWeb';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

export function normalizeLineEndings(text: string): string {
  return String(text || '').replace(/\r\n/g, '\n');
}

export function detectFormatFromPath(filePath: string): 'yaml' | 'json' {
  const lower = String(filePath || '').toLowerCase();
  return lower.endsWith('.yaml') || lower.endsWith('.yml') ? 'yaml' : 'json';
}

export function isSagaFilePath(filePath: string): boolean {
  return /\.(saga|statemachine)\.(json|ya?ml)$/i.test(String(filePath || ''));
}

export function isLayoutSidecarPath(filePath: string): boolean {
  return /\.(layout|style)\.(json|ya?ml)$/i.test(String(filePath || ''));
}

export function getBaseFileName(filePath: string): string {
  const parts = String(filePath || '').split(/[\\/]/);
  return parts[parts.length - 1] || 'statemachine.saga.yaml';
}

export function getCurrentVsCodeTheme(): 'light' | 'dark' {
  const kind = vscode.window.activeColorTheme.kind;
  return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast
    ? 'dark'
    : 'light';
}

export function getCurrentLocale(): 'zh-TW' | 'en' {
  const lang = String(vscode.env.language || '').toLowerCase();
  return lang.startsWith('zh') ? 'zh-TW' : 'en';
}

function extractStateMachineName(content: string, format: 'json' | 'yaml'): string | null {
  if (format === 'json') {
    try {
      const parsed = JSON.parse(content) as { Name?: unknown; States?: unknown };
      if (parsed && typeof parsed.Name === 'string' && parsed.States && typeof parsed.States === 'object') {
        return parsed.Name.trim();
      }
    } catch {
      return null;
    }
    return null;
  }
  const hasStates = /^States\s*:/m.test(content);
  if (!hasStates) return null;
  const nameMatch = content.match(/^Name\s*:\s*['"]?([^'"\r\n#]+?)['"]?\s*(?:#.*)?$/m);
  return nameMatch ? nameMatch[1].trim() : null;
}

function deriveLayoutSiblingUri(docUri: vscode.Uri, forcedFormat?: 'json' | 'yaml'): vscode.Uri {
  const format = forcedFormat || detectFormatFromPath(docUri.path);
  const ext = format === 'yaml' ? 'yaml' : 'json';
  const basePath = String(docUri.path || '')
    .replace(/\.(layout|style)\.(json|ya?ml)$/i, '')
    .replace(/\.(json|ya?ml)$/i, '');
  return docUri.with({ path: `${basePath}.layout.${ext}` });
}

function getSiblingLayoutCandidates(docUri: vscode.Uri): vscode.Uri[] {
  const primaryFmt = detectFormatFromPath(docUri.path);
  const altFmt: 'json' | 'yaml' = primaryFmt === 'yaml' ? 'json' : 'yaml';
  const candidates: vscode.Uri[] = [
    deriveLayoutSiblingUri(docUri, primaryFmt),
    deriveLayoutSiblingUri(docUri, altFmt),
  ];
  const strippedSaga = docUri.with({
    path: docUri.path.replace(/\.(saga|statemachine)(?=\.(json|ya?ml)$)/i, ''),
  });
  if (strippedSaga.path !== docUri.path) {
    candidates.push(deriveLayoutSiblingUri(strippedSaga, primaryFmt));
    candidates.push(deriveLayoutSiblingUri(strippedSaga, altFmt));
  }
  return candidates;
}

interface LayoutSidecarData {
  uri: vscode.Uri;
  fileName: string;
  format: 'json' | 'yaml';
  content: string;
}

async function readSiblingLayoutSidecar(docUri: vscode.Uri): Promise<LayoutSidecarData | null> {
  const candidates = getSiblingLayoutCandidates(docUri);
  for (const candidate of candidates) {
    try {
      const rawBytes = await vscode.workspace.fs.readFile(candidate);
      return {
        uri: candidate,
        fileName: getBaseFileName(candidate.path),
        format: detectFormatFromPath(candidate.path),
        content: decoder.decode(rawBytes),
      };
    } catch {
      // Candidate does not exist; try next
    }
  }
  return null;
}

interface ScannedSubMachine {
  name: string;
  format: 'json' | 'yaml';
  content: string;
  uri: string;
  layoutContent?: string;
  layoutFormat?: 'json' | 'yaml';
  layoutUri?: string;
}

async function scanWorkspaceSubMachines(excludeUriString: string): Promise<ScannedSubMachine[]> {
  const config = vscode.workspace.getConfiguration('seataSaga');
  if (!config.get<boolean>('autoScanSubMachines', true)) {
    return [];
  }
  const results: ScannedSubMachine[] = [];
  const seenNames = new Set<string>();
  try {
    const uris = await vscode.workspace.findFiles(
      '**/*.{saga,statemachine}.{json,yaml,yml}',
      '**/{node_modules,.git,target,build,dist,.next,out}/**',
      60
    );
    for (const uri of uris) {
      if (uri.toString() === excludeUriString) continue;
      if (isLayoutSidecarPath(uri.path)) continue;
      try {
        const rawBytes = await vscode.workspace.fs.readFile(uri);
        const content = decoder.decode(rawBytes);
        const format = detectFormatFromPath(uri.path);
        const name = extractStateMachineName(content, format);
        if (!name || seenNames.has(name)) continue;
        seenNames.add(name);
        const sidecar = await readSiblingLayoutSidecar(uri);
        results.push({
          name,
          format,
          content,
          uri: uri.toString(),
          layoutContent: sidecar?.content,
          layoutFormat: sidecar?.format,
          layoutUri: sidecar?.uri.toString(),
        });
      } catch {
        // Ignore unreadable file
      }
    }
  } catch {
    // Ignore workspace scan errors
  }
  return results;
}

function getDirUri(fileUri: vscode.Uri): vscode.Uri {
  const parts = String(fileUri.path || '').split('/');
  parts.pop();
  return fileUri.with({ path: parts.join('/') || '/' });
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildEmbeddedWebviewHtml(
  designerOriginUrl: string,
  theme: 'light' | 'dark',
  locale: 'zh-TW' | 'en'
): string {
  const cleanUrl = designerOriginUrl.replace(/\/+$/, '');
  const origin = new URL(cleanUrl).origin;
  const iframeSrc = `${cleanUrl}/?embed=vscode&theme=${encodeURIComponent(theme)}&locale=${encodeURIComponent(locale)}`;
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; script-src 'nonce-${nonce}'; style-src 'unsafe-inline';" />
  <title>Apache Seata Saga Designer</title>
  <style>
    html, body, iframe { margin: 0; padding: 0; width: 100%; height: 100%; border: 0; overflow: hidden; background: ${theme === 'dark' ? '#0f172a' : '#f8fafc'}; }
  </style>
</head>
<body>
  <iframe id="designer-frame" src="${escapeHtmlAttr(iframeSrc)}" allow="clipboard-read; clipboard-write" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-modals"></iframe>
  <script nonce="${nonce}">
    (function () {
      const vscode = acquireVsCodeApi();
      const frame = document.getElementById('designer-frame');
      const allowedOrigin = ${JSON.stringify(origin)};
      const pendingHostMessages = [];
      let designerReady = false;

      window.addEventListener('message', function (event) {
        if (event.source === frame.contentWindow) {
          if (event.origin !== allowedOrigin) return;
          const data = event.data;
          if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
          if (data.type === 'designer:ready') {
            designerReady = true;
            while (pendingHostMessages.length > 0) {
              const msg = pendingHostMessages.shift();
              frame.contentWindow.postMessage(msg, allowedOrigin);
            }
          }
          vscode.postMessage(data);
          return;
        }
        const hostMsg = event.data;
        if (!hostMsg || typeof hostMsg !== 'object' || typeof hostMsg.type !== 'string') return;
        if (designerReady && frame.contentWindow) {
          frame.contentWindow.postMessage(hostMsg, allowedOrigin);
        } else {
          pendingHostMessages.push(hostMsg);
        }
      });
    })();
  </script>
</body>
</html>`;
}

export function buildStandaloneWebviewHtml(designerOriginUrl: string, theme: 'light' | 'dark'): string {
  const cleanUrl = designerOriginUrl.replace(/\/+$/, '');
  const origin = new URL(cleanUrl).origin;
  const iframeSrc = `${cleanUrl}/`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline';" />
  <title>Seata Saga Designer</title>
  <style>
    html, body, iframe { margin: 0; padding: 0; width: 100%; height: 100%; border: 0; overflow: hidden; background: ${theme === 'dark' ? '#0f172a' : '#f8fafc'}; }
  </style>
</head>
<body>
  <iframe src="${escapeHtmlAttr(iframeSrc)}" allow="clipboard-read; clipboard-write" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-modals"></iframe>
</body>
</html>`;
}

function bindDocumentToWebview(
  document: vscode.TextDocument,
  webview: vscode.Webview,
  diagnosticCollection: vscode.DiagnosticCollection
): vscode.Disposable {
  const disposables: vscode.Disposable[] = [];
  const docFormat = detectFormatFromPath(document.uri.path);
  let lastSyncedText = normalizeLineEndings(document.getText());
  let lastSyncedLayoutText: string | null = null;
  let lastLayoutUri: vscode.Uri | null = null;
  let applyingFromDesigner = false;
  let writingLayoutFromDesigner = false;
  let cursorThrottleTimer: ReturnType<typeof setTimeout> | null = null;

  const pushDocumentToWebview = async (includeSubMachines = false) => {
    const config = vscode.workspace.getConfiguration('seataSaga');
    const splitLayoutFile = config.get<boolean>('splitLayoutFile', true);
    const sidecar = await readSiblingLayoutSidecar(document.uri);
    lastLayoutUri = sidecar ? sidecar.uri : deriveLayoutSiblingUri(document.uri, docFormat);
    lastSyncedLayoutText = sidecar ? normalizeLineEndings(sidecar.content) : null;

    const subMachines = includeSubMachines
      ? await scanWorkspaceSubMachines(document.uri.toString())
      : undefined;

    await webview.postMessage({
      type: 'host:loadDocument',
      uri: document.uri.toString(),
      fileName: getBaseFileName(document.uri.path),
      format: docFormat,
      content: document.getText(),
      layoutContent: sidecar?.content,
      layoutFormat: sidecar?.format,
      layoutFileName: sidecar?.fileName || getBaseFileName(lastLayoutUri.path),
      splitLayoutFile,
      theme: getCurrentVsCodeTheme(),
      locale: getCurrentLocale(),
      subMachines,
    });
  };

  disposables.push(
    webview.onDidReceiveMessage(async (rawMsg: unknown) => {
      if (!rawMsg || typeof rawMsg !== 'object') return;
      const msg = rawMsg as Record<string, unknown>;

      if (msg.type === 'designer:ready') {
        await pushDocumentToWebview(true);
        return;
      }

      if (msg.type === 'designer:updateDocument' && typeof msg.content === 'string') {
        const nextNormalized = normalizeLineEndings(msg.content);
        if (nextNormalized !== lastSyncedText) {
          lastSyncedText = nextNormalized;
          applyingFromDesigner = true;
          try {
            const fullRange = new vscode.Range(
              new vscode.Position(0, 0),
              document.lineAt(Math.max(0, document.lineCount - 1)).range.end
            );
            const edit = new vscode.WorkspaceEdit();
            edit.replace(document.uri, fullRange, msg.content);
            await vscode.workspace.applyEdit(edit);
          } finally {
            applyingFromDesigner = false;
          }
        }

        if (typeof msg.layoutContent === 'string' && msg.layoutContent.trim().length > 0) {
          const nextLayoutNorm = normalizeLineEndings(msg.layoutContent);
          if (nextLayoutNorm !== lastSyncedLayoutText) {
            const layoutFmt: 'json' | 'yaml' =
              msg.layoutFormat === 'json' || msg.layoutFormat === 'yaml'
                ? msg.layoutFormat
                : docFormat;
            const targetLayoutUri =
              lastLayoutUri || deriveLayoutSiblingUri(document.uri, layoutFmt);
            lastLayoutUri = targetLayoutUri;
            lastSyncedLayoutText = nextLayoutNorm;
            writingLayoutFromDesigner = true;
            try {
              await vscode.workspace.fs.writeFile(
                targetLayoutUri,
                encoder.encode(msg.layoutContent)
              );
            } catch {
              // Ignore sidecar write failure on read-only FS
            } finally {
              setTimeout(() => {
                writingLayoutFromDesigner = false;
              }, 200);
            }
          }
        }
        return;
      }

      if (
        msg.type === 'designer:updateSubMachine' &&
        typeof msg.machineName === 'string' &&
        typeof msg.content === 'string'
      ) {
        const subFmt: 'json' | 'yaml' =
          msg.format === 'yaml' || msg.format === 'json' ? msg.format : docFormat;
        const safeName = msg.machineName.replace(/[^a-zA-Z0-9._-]+/g, '_');
        const dirUri = getDirUri(document.uri);
        const subUri = vscode.Uri.joinPath(dirUri, `${safeName}.saga.${subFmt}`);
        try {
          await vscode.workspace.fs.writeFile(subUri, encoder.encode(msg.content));
          if (typeof msg.layoutContent === 'string' && msg.layoutContent.trim().length > 0) {
            const subLayoutFmt: 'json' | 'yaml' =
              msg.layoutFormat === 'json' || msg.layoutFormat === 'yaml'
                ? msg.layoutFormat
                : subFmt;
            const subLayoutUri = deriveLayoutSiblingUri(subUri, subLayoutFmt);
            await vscode.workspace.fs.writeFile(
              subLayoutUri,
              encoder.encode(msg.layoutContent)
            );
          }
        } catch {
          // Ignore write errors
        }
        return;
      }

      if (msg.type === 'designer:diagnostics' && Array.isArray(msg.diagnostics)) {
        const config = vscode.workspace.getConfiguration('seataSaga');
        if (!config.get<boolean>('syncDiagnostics', true)) {
          diagnosticCollection.delete(document.uri);
          return;
        }
        const vsDiags = msg.diagnostics.map((d: Record<string, unknown>) => {
          const startLine = Math.max(0, (Number(d.startLine) || 1) - 1);
          const endLine = Math.max(startLine, (Number(d.endLine) || startLine + 1) - 1);
          const range = new vscode.Range(startLine, 0, endLine, 200);
          const severity =
            d.severity === 'error'
              ? vscode.DiagnosticSeverity.Error
              : vscode.DiagnosticSeverity.Warning;
          const diag = new vscode.Diagnostic(range, String(d.message || ''), severity);
          diag.source = 'Seata Saga';
          diag.code = String(d.code || '');
          return diag;
        });
        diagnosticCollection.set(document.uri, vsDiags);
        return;
      }

      if (msg.type === 'designer:revealSource' && typeof msg.startLine === 'number') {
        const targetEditor = vscode.window.visibleTextEditors.find(
          (ed) => ed.document.uri.toString() === document.uri.toString()
        );
        if (targetEditor) {
          const startIdx = Math.max(
            0,
            Math.min(targetEditor.document.lineCount - 1, msg.startLine - 1)
          );
          const endIdx = Math.max(
            startIdx,
            Math.min(
              targetEditor.document.lineCount - 1,
              (typeof msg.endLine === 'number' ? msg.endLine : msg.startLine) - 1
            )
          );
          const range = new vscode.Range(startIdx, 0, endIdx, 200);
          targetEditor.selection = new vscode.Selection(range.start, range.start);
          targetEditor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);

          const flashDeco = vscode.window.createTextEditorDecorationType({
            backgroundColor: 'rgba(37, 99, 235, 0.22)',
            isWholeLine: true,
          });
          targetEditor.setDecorations(flashDeco, [range]);
          setTimeout(() => flashDeco.dispose(), 950);
        }
        return;
      }

      if (
        msg.type === 'designer:exportFile' &&
        typeof msg.fileName === 'string' &&
        typeof msg.content === 'string'
      ) {
        const target = await vscode.window.showSaveDialog({
          defaultUri: vscode.Uri.joinPath(getDirUri(document.uri), msg.fileName),
        });
        if (target) {
          await vscode.workspace.fs.writeFile(target, encoder.encode(msg.content));
          void vscode.window.showInformationMessage(`Saved ${getBaseFileName(target.path)}`);
        }
        return;
      }

      if (msg.type === 'designer:exportSplitFiles' && Array.isArray(msg.files)) {
        const dirUri = getDirUri(document.uri);
        for (const f of msg.files as Array<{ fileName?: string; content?: string }>) {
          if (typeof f?.fileName === 'string' && typeof f?.content === 'string') {
            await vscode.workspace.fs.writeFile(
              vscode.Uri.joinPath(dirUri, f.fileName),
              encoder.encode(f.content)
            );
          }
        }
        void vscode.window.showInformationMessage(
          `Exported ${msg.files.length} Seata Saga file(s).`
        );
        return;
      }

      if (msg.type === 'designer:notify' && typeof msg.message === 'string') {
        if (msg.level === 'error') {
          void vscode.window.showErrorMessage(msg.message);
        } else if (msg.level === 'warning') {
          void vscode.window.showWarningMessage(msg.message);
        } else {
          void vscode.window.showInformationMessage(msg.message);
        }
      }
    })
  );

  disposables.push(
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() !== document.uri.toString()) return;
      if (applyingFromDesigner) return;
      const currentNorm = normalizeLineEndings(event.document.getText());
      if (currentNorm === lastSyncedText) return;
      lastSyncedText = currentNorm;
      void pushDocumentToWebview(false);
    })
  );

  // Watch sibling layout sidecar files for external edits
  const layoutWatcher = vscode.workspace.createFileSystemWatcher('**/*.{layout,style}.{json,yaml,yml}');
  const handleSidecarChange = async (changedUri: vscode.Uri) => {
    if (writingLayoutFromDesigner) return;
    const candidates = getSiblingLayoutCandidates(document.uri);
    if (!candidates.some((c) => c.toString() === changedUri.toString())) return;
    await pushDocumentToWebview(false);
  };
  layoutWatcher.onDidChange((uri) => void handleSidecarChange(uri));
  layoutWatcher.onDidCreate((uri) => void handleSidecarChange(uri));
  layoutWatcher.onDidDelete((uri) => void handleSidecarChange(uri));
  disposables.push(layoutWatcher);

  // Sync text editor cursor to visual canvas
  disposables.push(
    vscode.window.onDidChangeTextEditorSelection((event) => {
      const editorUriStr = event.textEditor.document.uri.toString();
      const isLogicFile = editorUriStr === document.uri.toString();
      const isLayoutFile = Boolean(lastLayoutUri && editorUriStr === lastLayoutUri.toString());
      if (!isLogicFile && !isLayoutFile) return;

      const line = (event.selections[0]?.active.line ?? 0) + 1;
      if (cursorThrottleTimer) clearTimeout(cursorThrottleTimer);
      cursorThrottleTimer = setTimeout(() => {
        void webview.postMessage({
          type: 'host:cursorChanged',
          line,
          fileKind: isLayoutFile ? 'layout' : 'logic',
        });
      }, 90);
    })
  );

  disposables.push(
    vscode.window.onDidChangeActiveColorTheme(() => {
      void webview.postMessage({
        type: 'host:themeChanged',
        theme: getCurrentVsCodeTheme(),
      });
    })
  );

  return {
    dispose: () => {
      if (cursorThrottleTimer) clearTimeout(cursorThrottleTimer);
      diagnosticCollection.delete(document.uri);
      for (const d of disposables) d.dispose();
    },
  };
}

export class SeataSagaCustomEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(
    private readonly diagnosticCollection: vscode.DiagnosticCollection,
    private readonly ensureServerExternalUrl: () => Promise<string>
  ) {}

  async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel
  ): Promise<void> {
    webviewPanel.webview.options = { enableScripts: true };
    const designerUrl = await this.ensureServerExternalUrl();
    webviewPanel.webview.html = buildEmbeddedWebviewHtml(
      designerUrl,
      getCurrentVsCodeTheme(),
      getCurrentLocale()
    );
    const binding = bindDocumentToWebview(
      document,
      webviewPanel.webview,
      this.diagnosticCollection
    );
    webviewPanel.onDidDispose(() => binding.dispose());
  }
}

export class SeataSagaCodeLensProvider implements vscode.CodeLensProvider {
  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!isSagaFilePath(document.uri.path)) return [];
    const topRange = new vscode.Range(0, 0, 0, 0);
    return [
      new vscode.CodeLens(topRange, {
        title: '$(type-hierarchy-sub) Open Seata Saga Visual Designer',
        command: 'seataSaga.openDesigner',
        arguments: [document.uri],
      }),
      new vscode.CodeLens(topRange, {
        title: '$(split-horizontal) Open to Side',
        command: 'seataSaga.openDesignerToSide',
        arguments: [document.uri],
      }),
    ];
  }
}

export async function openDocumentDesignerPanel(
  document: vscode.TextDocument,
  viewColumn: vscode.ViewColumn,
  diagnosticCollection: vscode.DiagnosticCollection,
  ensureServerExternalUrl: () => Promise<string>
): Promise<void> {
  const designerUrl = await ensureServerExternalUrl();
  const panel = vscode.window.createWebviewPanel(
    VIEW_TYPE,
    `Saga: ${getBaseFileName(document.uri.path)}`,
    viewColumn,
    { enableScripts: true, retainContextWhenHidden: true }
  );
  panel.webview.html = buildEmbeddedWebviewHtml(
    designerUrl,
    getCurrentVsCodeTheme(),
    getCurrentLocale()
  );
  const binding = bindDocumentToWebview(document, panel.webview, diagnosticCollection);
  panel.onDidDispose(() => binding.dispose());
}
