import path from 'node:path';
import * as vscode from 'vscode';
import { LocalDesignerServer, ServerStateSnapshot } from './server';
import { StatusBarController } from './statusBar';
import {
  buildStandaloneWebviewHtml,
  getCurrentVsCodeTheme,
  openDocumentDesignerPanel,
  SeataSagaCodeLensProvider,
  SeataSagaCustomEditorProvider,
  STANDALONE_VIEW_TYPE,
  VIEW_TYPE,
} from './customEditor';

let activeServer: LocalDesignerServer | null = null;

function isZhLocale(): boolean {
  return String(vscode.env.language || '').toLowerCase().startsWith('zh');
}

function getServerSettings(): {
  host: string;
  port: number;
  autoStart: boolean;
  clickAction: 'toggle' | 'menu';
} {
  const config = vscode.workspace.getConfiguration('seataSaga');
  const host = String(config.get<string>('serverHost', '127.0.0.1')).trim() || '127.0.0.1';
  const rawPort = Number(config.get<number>('serverPort', 18090));
  const port = Number.isInteger(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 18090;
  const autoStart = Boolean(config.get<boolean>('autoStart', false));
  const clickAction =
    config.get<string>('statusBarClickAction', 'toggle') === 'menu' ? 'menu' : 'toggle';
  return { host, port, autoStart, clickAction };
}

export function activate(context: vscode.ExtensionContext): void {
  const isZh = isZhLocale();
  const outputChannel = vscode.window.createOutputChannel('Seata Saga Designer');
  context.subscriptions.push(outputChannel);

  const log = (msg: string) => {
    const ts = new Date().toISOString();
    outputChannel.appendLine(`[${ts}] ${msg}`);
  };

  const webRoot = path.join(context.extensionPath, 'web-dist');
  const statusBar = new StatusBarController();
  context.subscriptions.push(statusBar);

  let standalonePanel: vscode.WebviewPanel | null = null;

  const syncStatusBar = (state: ServerStateSnapshot) => {
    const { clickAction } = getServerSettings();
    statusBar.update(state, clickAction);
  };

  const server = new LocalDesignerServer({
    webRoot,
    log,
    getAiLayoutConfig: () => {
      const cfg = vscode.workspace.getConfiguration('seataSaga');
      return {
        apiKey: cfg.get<string>('aiLayout.apiKey', ''),
        baseUrl: cfg.get<string>('aiLayout.baseUrl', ''),
        model: cfg.get<string>('aiLayout.model', ''),
      };
    },
    onStateChange: syncStatusBar,
  });
  activeServer = server;

  // Initialize status bar with configured defaults
  const initialSettings = getServerSettings();
  syncStatusBar({
    ...server.getState(),
    host: initialSettings.host,
    requestedPort: initialSettings.port,
  });

  const resolveExternalUrl = async (localUrl: string): Promise<string> => {
    try {
      const external = await vscode.env.asExternalUri(vscode.Uri.parse(localUrl));
      return external.toString(true).replace(/\/+$/, '');
    } catch {
      return localUrl.replace(/\/+$/, '');
    }
  };

  const ensureServerStarted = async (notifyOnStart = false): Promise<ServerStateSnapshot> => {
    if (server.isRunning()) {
      return server.getState();
    }
    const { host, port } = getServerSettings();
    const state = await server.start({ host, port });

    if (notifyOnStart && state.url) {
      const externalUrl = await resolveExternalUrl(state.url);
      const fallbackNote = state.usedFallbackPort
        ? isZh
          ? `（原 Port ${state.requestedPort} 已被佔用，自動改用 ${state.port}）`
          : ` (port ${state.requestedPort} was busy, switched to ${state.port})`
        : '';
      const msg = isZh
        ? `Seata Saga Designer 已啟動於 ${externalUrl}${fallbackNote}`
        : `Seata Saga Designer started at ${externalUrl}${fallbackNote}`;
      const btnBrowser = isZh ? '在瀏覽器開啟' : 'Open in Browser';
      const btnVsCode = isZh ? '在 VS Code 開啟' : 'Open in VS Code';
      const btnCopy = isZh ? '複製網址' : 'Copy URL';

      void vscode.window
        .showInformationMessage(msg, btnBrowser, btnVsCode, btnCopy)
        .then((choice: string | undefined) => {
          if (choice === btnBrowser) {
            void vscode.commands.executeCommand('seataSaga.openInBrowser');
          } else if (choice === btnVsCode) {
            void vscode.commands.executeCommand('seataSaga.openInWebview');
          } else if (choice === btnCopy) {
            void vscode.commands.executeCommand('seataSaga.copyServerUrl');
          }
        });
    }
    return state;
  };

  const ensureServerExternalUrl = async (): Promise<string> => {
    const state = await ensureServerStarted(false);
    if (!state.url) {
      throw new Error('Seata Saga local server failed to provide a URL.');
    }
    return resolveExternalUrl(state.url);
  };

  const startServerCmd = async (notify = true) => {
    try {
      await ensureServerStarted(notify);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const btnLogs = isZh ? '檢視日誌' : 'Show Logs';
      const btnPort = isZh ? '更換 Port' : 'Change Port';
      const choice = await vscode.window.showErrorMessage(
        isZh
          ? `無法啟動 Seata Saga 本地伺服器：${msg}`
          : `Failed to start Seata Saga local server: ${msg}`,
        btnPort,
        btnLogs
      );
      if (choice === btnLogs) {
        outputChannel.show(true);
      } else if (choice === btnPort) {
        await vscode.commands.executeCommand('seataSaga.changePort');
      }
    }
  };

  const stopServerCmd = async (notify = true) => {
    if (!server.isRunning() && server.getState().status !== 'starting') {
      return;
    }
    await server.stop();
    if (standalonePanel) {
      standalonePanel.dispose();
      standalonePanel = null;
    }
    if (notify) {
      void vscode.window.showInformationMessage(
        isZh ? 'Seata Saga Designer 本地伺服器已停用。' : 'Seata Saga Designer local server stopped.'
      );
    }
  };

  const openInBrowserCmd = async () => {
    try {
      const url = await ensureServerExternalUrl();
      await vscode.env.openExternal(vscode.Uri.parse(url));
    } catch (err) {
      void vscode.window.showErrorMessage(
        isZh
          ? `無法開啟瀏覽器：${err instanceof Error ? err.message : String(err)}`
          : `Failed to open browser: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const openInWebviewCmd = async () => {
    try {
      const url = await ensureServerExternalUrl();
      if (standalonePanel) {
        standalonePanel.reveal(vscode.ViewColumn.Active);
        standalonePanel.webview.html = buildStandaloneWebviewHtml(url, getCurrentVsCodeTheme());
        return;
      }
      const panel = vscode.window.createWebviewPanel(
        STANDALONE_VIEW_TYPE,
        'Seata Saga Designer',
        vscode.ViewColumn.Active,
        { enableScripts: true, retainContextWhenHidden: true }
      );
      panel.webview.html = buildStandaloneWebviewHtml(url, getCurrentVsCodeTheme());
      standalonePanel = panel;
      panel.onDidDispose(() => {
        if (standalonePanel === panel) {
          standalonePanel = null;
        }
      });
    } catch (err) {
      void vscode.window.showErrorMessage(
        isZh
          ? `無法開啟內嵌檢視：${err instanceof Error ? err.message : String(err)}`
          : `Failed to open VS Code Webview: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const copyServerUrlCmd = async () => {
    try {
      const url = await ensureServerExternalUrl();
      await vscode.env.clipboard.writeText(url);
      void vscode.window.showInformationMessage(
        isZh ? `已複製網址：${url}` : `Copied URL: ${url}`
      );
    } catch (err) {
      void vscode.window.showErrorMessage(
        isZh
          ? `複製網址失敗：${err instanceof Error ? err.message : String(err)}`
          : `Failed to copy URL: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const changePortCmd = async () => {
    const current = getServerSettings().port;
    const raw = await vscode.window.showInputBox({
      title: isZh ? '設定 Seata Saga 本地伺服器 Port' : 'Configure Seata Saga Local Server Port',
      prompt: isZh
        ? '請輸入 1024–65535 之間的 Port（或輸入 0 由系統自動指派）'
        : 'Enter a port between 1024 and 65535 (or 0 for auto-assigned ephemeral port)',
      value: String(current),
      placeHolder: '18090',
      validateInput: (val) => {
        const trimmed = val.trim();
        if (!/^\d+$/.test(trimmed)) {
          return isZh ? '請輸入正整數或 0' : 'Please enter an integer (0–65535)';
        }
        const n = Number(trimmed);
        if (n < 0 || n > 65535) {
          return isZh ? 'Port 必須介於 0 到 65535 之間' : 'Port must be between 0 and 65535';
        }
        return undefined;
      },
    });
    if (raw === undefined) return;
    const nextPort = Number(raw.trim());
    const config = vscode.workspace.getConfiguration('seataSaga');
    await config.update('serverPort', nextPort, vscode.ConfigurationTarget.Global);
    log(`Updated seataSaga.serverPort to ${nextPort}.`);

    if (server.isRunning()) {
      const { host } = getServerSettings();
      const state = await server.restart({ host, port: nextPort });
      if (state.url) {
        const externalUrl = await resolveExternalUrl(state.url);
        void vscode.window.showInformationMessage(
          isZh
            ? `Seata Saga Designer 已重新啟動於 ${externalUrl}`
            : `Seata Saga Designer restarted at ${externalUrl}`
        );
      }
    } else {
      syncStatusBar({ ...server.getState(), requestedPort: nextPort });
    }
  };

  const serverMenuCmd = async () => {
    const state = server.getState();
    const isRunning = state.status === 'running';
    const items: Array<vscode.QuickPickItem & { action: string }> = isRunning
      ? [
          {
            label: isZh ? '$(globe) 在瀏覽器開啟網站' : '$(globe) Open Designer in Browser',
            description: state.url ?? '',
            action: 'openBrowser',
          },
          {
            label: isZh ? '$(preview) 在 VS Code 分頁開啟網站' : '$(preview) Open Designer in VS Code',
            description: state.url ?? '',
            action: 'openWebview',
          },
          {
            label: isZh ? '$(copy) 複製本地網址' : '$(copy) Copy Local Server URL',
            description: state.url ?? '',
            action: 'copyUrl',
          },
          {
            label: isZh ? '$(debug-stop) 停用本地伺服器' : '$(debug-stop) Stop Local Server',
            action: 'stop',
          },
          {
            label: isZh ? '$(refresh) 重新啟動本地伺服器' : '$(refresh) Restart Local Server',
            action: 'restart',
          },
          {
            label: isZh ? '$(plug) 更換伺服器 Port' : '$(plug) Change Server Port',
            description: `Current: ${state.port ?? state.requestedPort}`,
            action: 'changePort',
          },
          {
            label: isZh ? '$(output) 檢視伺服器日誌' : '$(output) Show Server Logs',
            action: 'logs',
          },
        ]
      : [
          {
            label: isZh ? '$(debug-start) 啟動本地伺服器' : '$(debug-start) Start Local Server',
            description: `http://${getServerSettings().host}:${getServerSettings().port}`,
            action: 'start',
          },
          {
            label: isZh ? '$(plug) 設定伺服器 Port' : '$(plug) Change Server Port',
            description: `Configured: ${getServerSettings().port}`,
            action: 'changePort',
          },
          {
            label: isZh ? '$(output) 檢視伺服器日誌' : '$(output) Show Server Logs',
            action: 'logs',
          },
        ];

    const picked = await vscode.window.showQuickPick(items, {
      title: isZh ? 'Seata Saga Designer 本地伺服器' : 'Seata Saga Designer Local Server',
      placeHolder: isRunning
        ? isZh
          ? `運行中 (${state.url})`
          : `Running (${state.url})`
        : isZh
          ? '目前為停用狀態'
          : 'Server is currently stopped',
    });
    if (!picked) return;

    switch (picked.action) {
      case 'start':
        await startServerCmd(true);
        break;
      case 'stop':
        await stopServerCmd(true);
        break;
      case 'restart':
        await stopServerCmd(false);
        await startServerCmd(true);
        break;
      case 'openBrowser':
        await openInBrowserCmd();
        break;
      case 'openWebview':
        await openInWebviewCmd();
        break;
      case 'copyUrl':
        await copyServerUrlCmd();
        break;
      case 'changePort':
        await changePortCmd();
        break;
      case 'logs':
        outputChannel.show(true);
        break;
    }
  };

  // Register server & status bar commands
  context.subscriptions.push(
    vscode.commands.registerCommand('seataSaga.toggleServer', async () => {
      if (server.isRunning()) {
        await stopServerCmd(true);
      } else {
        await startServerCmd(true);
      }
    }),
    vscode.commands.registerCommand('seataSaga.startServer', () => startServerCmd(true)),
    vscode.commands.registerCommand('seataSaga.stopServer', () => stopServerCmd(true)),
    vscode.commands.registerCommand('seataSaga.restartServer', async () => {
      await stopServerCmd(false);
      await startServerCmd(true);
    }),
    vscode.commands.registerCommand('seataSaga.serverMenu', serverMenuCmd),
    vscode.commands.registerCommand('seataSaga.openInBrowser', openInBrowserCmd),
    vscode.commands.registerCommand('seataSaga.openInWebview', openInWebviewCmd),
    vscode.commands.registerCommand('seataSaga.copyServerUrl', copyServerUrlCmd),
    vscode.commands.registerCommand('seataSaga.changePort', changePortCmd),
    vscode.commands.registerCommand('seataSaga.showLogs', () => outputChannel.show(true))
  );

  // Register Custom Editor, CodeLens & Workspace commands powered by the local server
  const diagnosticCollection = vscode.languages.createDiagnosticCollection('seata-saga');
  context.subscriptions.push(diagnosticCollection);

  const customEditorProvider = new SeataSagaCustomEditorProvider(
    diagnosticCollection,
    ensureServerExternalUrl
  );
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, customEditorProvider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    })
  );

  if (typeof vscode.languages.registerCodeLensProvider === 'function') {
    context.subscriptions.push(
      vscode.languages.registerCodeLensProvider(
        [
          { pattern: '**/*.saga.{json,yaml,yml}' },
          { pattern: '**/*.statemachine.{json,yaml,yml}' },
        ],
        new SeataSagaCodeLensProvider()
      )
    );
  }

  const openForUri = async (uriArg: unknown, column: vscode.ViewColumn) => {
    const targetUri =
      uriArg && typeof uriArg === 'object' && 'scheme' in uriArg
        ? (uriArg as vscode.Uri)
        : vscode.window.activeTextEditor?.document.uri;
    if (!targetUri) {
      void vscode.window.showWarningMessage(
        isZh
          ? '請先開啟一個 Seata Saga JSON 或 YAML 檔案。'
          : 'Open a Seata Saga JSON or YAML file first.'
      );
      return;
    }
    const doc = await vscode.workspace.openTextDocument(targetUri);
    await openDocumentDesignerPanel(doc, column, diagnosticCollection, ensureServerExternalUrl);
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('seataSaga.openDesigner', (uri) =>
      openForUri(uri, vscode.ViewColumn.Active)
    ),
    vscode.commands.registerCommand('seataSaga.openDesignerToSide', (uri) =>
      openForUri(uri, vscode.ViewColumn.Beside)
    ),
    vscode.commands.registerCommand('seataSaga.newStateMachine', async () => {
      const config = vscode.workspace.getConfiguration('seataSaga');
      const defaultFmt = config.get<string>('defaultFormat', 'yaml');
      const picked = await vscode.window.showQuickPick(
        [
          { label: 'YAML (.saga.yaml)', format: 'yaml' as const },
          { label: 'JSON (.saga.json)', format: 'json' as const },
        ],
        {
          placeHolder: `Select Seata Saga format (default: ${defaultFmt.toUpperCase()})`,
        }
      );
      if (!picked) return;
      const format = picked.format;
      const starter =
        format === 'yaml'
          ? `# Apache Seata Saga State Machine\nName: customSagaWorkflow\nComment: Created from VS Code Seata Saga Designer\nStartState: FirstServiceTask\nVersion: 0.0.1\nType: STATE_LANG\nPersist: true\nStates:\n  FirstServiceTask:\n    Type: ServiceTask\n    ServiceName: demoService\n    ServiceMethod: execute\n    ServiceType: SpringBean\n    Next: Succeed\n  Succeed:\n    Type: Succeed\n`
          : JSON.stringify(
              {
                Name: 'customSagaWorkflow',
                Comment: 'Created from VS Code Seata Saga Designer',
                StartState: 'FirstServiceTask',
                Version: '0.0.1',
                Type: 'STATE_LANG',
                Persist: true,
                States: {
                  FirstServiceTask: {
                    Type: 'ServiceTask',
                    ServiceName: 'demoService',
                    ServiceMethod: 'execute',
                    ServiceType: 'SpringBean',
                    Next: 'Succeed',
                  },
                  Succeed: { Type: 'Succeed' },
                },
              },
              null,
              2
            );

      const doc = await vscode.workspace.openTextDocument({
        language: format,
        content: starter,
      });
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
      await openForUri(doc.uri, vscode.ViewColumn.Beside);
    })
  );

  // React to settings changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (
        event.affectsConfiguration('seataSaga.statusBarClickAction') ||
        event.affectsConfiguration('seataSaga.serverPort') ||
        event.affectsConfiguration('seataSaga.serverHost')
      ) {
        const next = getServerSettings();
        syncStatusBar({
          ...server.getState(),
          ...(server.isRunning() ? {} : { host: next.host, requestedPort: next.port }),
        });
      }
    })
  );

  // Ensure server is stopped when extension host disposes subscriptions
  context.subscriptions.push({
    dispose: () => {
      void server.stop();
    },
  });

  if (initialSettings.autoStart) {
    void startServerCmd(false);
  }
}

export async function deactivate(): Promise<void> {
  if (activeServer) {
    await activeServer.stop();
    activeServer = null;
  }
}
