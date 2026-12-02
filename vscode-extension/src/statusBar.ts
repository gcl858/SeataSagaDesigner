import * as vscode from 'vscode';
import type { ServerStateSnapshot } from './server';

export class StatusBarController implements vscode.Disposable {
  private readonly toggleItem: vscode.StatusBarItem;
  private readonly openItem: vscode.StatusBarItem;
  private readonly isZh: boolean;

  constructor() {
    this.isZh = String(vscode.env.language || '').toLowerCase().startsWith('zh');

    this.toggleItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      101
    );
    this.openItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100
    );
    this.openItem.text = '$(globe)';
    this.openItem.command = 'seataSaga.openInBrowser';
    this.openItem.tooltip = this.isZh
      ? '在瀏覽器開啟 Seata Saga Designer'
      : 'Open Seata Saga Designer in Browser';

    this.toggleItem.show();
  }

  update(state: ServerStateSnapshot, clickAction: 'toggle' | 'menu'): void {
    const primaryCommand =
      clickAction === 'menu' ? 'seataSaga.serverMenu' : 'seataSaga.toggleServer';

    if (state.status === 'running' && state.port !== null && state.url) {
      this.toggleItem.text = `$(radio-tower) Seata Saga :${state.port}`;
      this.toggleItem.command = primaryCommand;
      this.toggleItem.backgroundColor = undefined;
      this.toggleItem.tooltip = this.buildRunningTooltip(state, clickAction);

      this.openItem.tooltip = this.isZh
        ? `在瀏覽器開啟 Seata Saga Designer (${state.url})`
        : `Open Seata Saga Designer in Browser (${state.url})`;
      this.openItem.show();
      return;
    }

    this.openItem.hide();

    if (state.status === 'starting') {
      this.toggleItem.text = this.isZh
        ? '$(loading~spin) Seata Saga: 啟動中...'
        : '$(loading~spin) Seata Saga: Starting...';
      this.toggleItem.command = undefined;
      this.toggleItem.backgroundColor = undefined;
      this.toggleItem.tooltip = this.isZh
        ? '正在啟動 Seata Saga Designer 本地伺服器...'
        : 'Starting Seata Saga Designer local server...';
      return;
    }

    if (state.status === 'error') {
      this.toggleItem.text = this.isZh
        ? '$(error) Seata Saga: 啟動失敗'
        : '$(error) Seata Saga: Error';
      this.toggleItem.command = 'seataSaga.serverMenu';
      this.toggleItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
      this.toggleItem.tooltip = this.buildErrorTooltip(state);
      return;
    }

    // Stopped
    this.toggleItem.text = this.isZh
      ? '$(debug-start) Seata Saga: 已停用'
      : '$(debug-start) Seata Saga: Off';
    this.toggleItem.command = primaryCommand;
    this.toggleItem.backgroundColor = undefined;
    this.toggleItem.tooltip = this.buildStoppedTooltip(state, clickAction);
  }

  private buildRunningTooltip(
    state: ServerStateSnapshot,
    clickAction: 'toggle' | 'menu'
  ): vscode.MarkdownString {
    const md = new vscode.MarkdownString('', true);
    md.isTrusted = true;
    md.supportThemeIcons = true;

    if (this.isZh) {
      md.appendMarkdown(`**Seata Saga Designer** — $(pass-filled) 運行中\n\n`);
      md.appendMarkdown(`本地網址：\`${state.url}\``);
      if (state.usedFallbackPort) {
        md.appendMarkdown(` *(原 Port ${state.requestedPort} 被佔用，已自動順延)*`);
      }
      md.appendMarkdown(
        `\n\n[$(globe) 瀏覽器開啟](command:seataSaga.openInBrowser) · ` +
          `[$(preview) VS Code 開啟](command:seataSaga.openInWebview) · ` +
          `[$(copy) 複製網址](command:seataSaga.copyServerUrl)\n\n` +
          `[$(plug) 更換 Port](command:seataSaga.changePort) · ` +
          `[$(output) 檢視日誌](command:seataSaga.showLogs) · ` +
          `[$(debug-stop) 停用](command:seataSaga.stopServer)\n\n`
      );
      md.appendMarkdown(
        clickAction === 'menu'
          ? `$(info) 點擊狀態列開啟快捷選單`
          : `$(info) 點擊狀態列即可停用本地伺服器`
      );
    } else {
      md.appendMarkdown(`**Seata Saga Designer** — $(pass-filled) Running\n\n`);
      md.appendMarkdown(`Local URL: \`${state.url}\``);
      if (state.usedFallbackPort) {
        md.appendMarkdown(` *(auto-fallback from occupied port ${state.requestedPort})*`);
      }
      md.appendMarkdown(
        `\n\n[$(globe) Open in Browser](command:seataSaga.openInBrowser) · ` +
          `[$(preview) Open in VS Code](command:seataSaga.openInWebview) · ` +
          `[$(copy) Copy URL](command:seataSaga.copyServerUrl)\n\n` +
          `[$(plug) Change Port](command:seataSaga.changePort) · ` +
          `[$(output) Logs](command:seataSaga.showLogs) · ` +
          `[$(debug-stop) Stop](command:seataSaga.stopServer)\n\n`
      );
      md.appendMarkdown(
        clickAction === 'menu'
          ? `$(info) Click status bar to open quick menu`
          : `$(info) Click status bar to stop local server`
      );
    }

    return md;
  }

  private buildStoppedTooltip(
    state: ServerStateSnapshot,
    clickAction: 'toggle' | 'menu'
  ): vscode.MarkdownString {
    const md = new vscode.MarkdownString('', true);
    md.isTrusted = true;
    md.supportThemeIcons = true;

    const portLabel = state.requestedPort === 0 ? 'auto' : String(state.requestedPort);
    if (this.isZh) {
      md.appendMarkdown(`**Seata Saga Designer** — $(circle-slash) 已停用\n\n`);
      md.appendMarkdown(`預設掛載位址：\`http://${state.host}:${portLabel}\`\n\n`);
      md.appendMarkdown(
        `[$(debug-start) 啟動伺服器](command:seataSaga.startServer) · ` +
          `[$(plug) 設定 Port](command:seataSaga.changePort) · ` +
          `[$(output) 檢視日誌](command:seataSaga.showLogs)\n\n`
      );
      md.appendMarkdown(
        clickAction === 'menu'
          ? `$(info) 點擊狀態列開啟快捷選單`
          : `$(info) 點擊狀態列立即啟動本地伺服器`
      );
    } else {
      md.appendMarkdown(`**Seata Saga Designer** — $(circle-slash) Stopped\n\n`);
      md.appendMarkdown(`Configured endpoint: \`http://${state.host}:${portLabel}\`\n\n`);
      md.appendMarkdown(
        `[$(debug-start) Start Server](command:seataSaga.startServer) · ` +
          `[$(plug) Change Port](command:seataSaga.changePort) · ` +
          `[$(output) Logs](command:seataSaga.showLogs)\n\n`
      );
      md.appendMarkdown(
        clickAction === 'menu'
          ? `$(info) Click status bar to open quick menu`
          : `$(info) Click status bar to start local server`
      );
    }

    return md;
  }

  private buildErrorTooltip(state: ServerStateSnapshot): vscode.MarkdownString {
    const md = new vscode.MarkdownString('', true);
    md.isTrusted = true;
    md.supportThemeIcons = true;

    if (this.isZh) {
      md.appendMarkdown(`**Seata Saga Designer** — $(error) 啟動失敗\n\n`);
      if (state.lastError) {
        md.appendMarkdown(`錯誤訊息：\`${state.lastError}\`\n\n`);
      }
      md.appendMarkdown(
        `[$(refresh) 重新啟動](command:seataSaga.startServer) · ` +
          `[$(plug) 更換 Port](command:seataSaga.changePort) · ` +
          `[$(output) 檢視日誌](command:seataSaga.showLogs)`
      );
    } else {
      md.appendMarkdown(`**Seata Saga Designer** — $(error) Start Failed\n\n`);
      if (state.lastError) {
        md.appendMarkdown(`Error: \`${state.lastError}\`\n\n`);
      }
      md.appendMarkdown(
        `[$(refresh) Retry](command:seataSaga.startServer) · ` +
          `[$(plug) Change Port](command:seataSaga.changePort) · ` +
          `[$(output) View Logs](command:seataSaga.showLogs)`
      );
    }

    return md;
  }

  dispose(): void {
    this.toggleItem.dispose();
    this.openItem.dispose();
  }
}
