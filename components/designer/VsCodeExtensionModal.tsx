'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Blocks,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Package,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import { isAllowedDesignerUrl } from '@/lib/saga/hostBridge';
import {
  buildVsCodeExtensionVsix,
  DEFAULT_EXTENSION_PUBLISHER,
  DEFAULT_EXTENSION_VERSION,
  getVsixFileName,
  isValidPublisher,
  isValidSemVer,
} from '@/lib/saga/vscodeExtensionGenerator';
import { resolveRuntimeDesignerUrl } from '@/lib/basePath';

interface VsCodeExtensionModalProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export default function VsCodeExtensionModal({
  open,
  onClose,
  locale,
}: VsCodeExtensionModalProps) {
  const t = UI_COPY[locale];
  const isZh = locale === 'zh-TW';

  const runtimeDefaultUrl = useMemo(
    () =>
      typeof window !== 'undefined'
        ? resolveRuntimeDesignerUrl(window.location.origin)
        : 'http://localhost:3000',
    []
  );

  const [designerUrl, setDesignerUrl] = useState<string>(runtimeDefaultUrl);
  const [defaultFormat, setDefaultFormat] = useState<'yaml' | 'json'>('yaml');
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [extensionVersion, setExtensionVersion] = useState<string>(
    DEFAULT_EXTENSION_VERSION
  );
  const [publisher, setPublisher] = useState<string>(DEFAULT_EXTENSION_PUBLISHER);
  const [splitLayoutFile, setSplitLayoutFile] = useState<boolean>(true);
  const [syncDiagnostics, setSyncDiagnostics] = useState<boolean>(true);
  const [autoScanSubMachines, setAutoScanSubMachines] = useState<boolean>(true);

  const [copiedCmd, setCopiedCmd] = useState<boolean>(false);
  const [lastCompiled, setLastCompiled] = useState<{
    fileName: string;
    sizeText: string;
  } | null>(null);

  const urlValid = isAllowedDesignerUrl(designerUrl.trim());
  const versionValid = isValidSemVer(extensionVersion);
  const publisherValid = isValidPublisher(publisher);
  const canCompile = urlValid && versionValid && publisherValid;

  const vsixFileName = useMemo(
    () => getVsixFileName({ extensionVersion }),
    [extensionVersion]
  );

  const compiledPreview = useMemo(() => {
    if (!canCompile) return null;
    const bytes = buildVsCodeExtensionVsix({
      designerUrl,
      defaultFormat,
      extensionVersion,
      publisher,
      splitLayoutFile,
      syncDiagnostics,
      autoScanSubMachines,
    });
    return {
      bytes,
      sizeText: formatByteSize(bytes.byteLength),
    };
  }, [
    canCompile,
    designerUrl,
    defaultFormat,
    extensionVersion,
    publisher,
    splitLayoutFile,
    syncDiagnostics,
    autoScanSubMachines,
  ]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const installCommand = `code --install-extension ${vsixFileName}`;

  const handleCopyInstallCmd = async () => {
    try {
      await navigator.clipboard.writeText(installCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCompileAndDownloadVsix = () => {
    if (!compiledPreview) return;
    const copy = new Uint8Array(compiledPreview.bytes.byteLength);
    copy.set(compiledPreview.bytes);
    const blob = new Blob([copy.buffer], {
      type: 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = vsixFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setLastCompiled({
      fileName: vsixFileName,
      sizeText: compiledPreview.sizeText,
    });
  };

  const capabilities = isZh
    ? [
        'Custom Editor 視覺畫布',
        '雙向游標同步',
        '側車檔自動監聽',
        'JSON Schema 補全',
        'CodeLens 快捷列',
        'Problems 面板診斷',
      ]
    : [
        'Visual Custom Editor',
        'Two-Way Cursor Sync',
        'Sidecar Watcher',
        'JSON Schema',
        'CodeLens Actions',
        'Problems Diagnostics',
      ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.vscodeModalTitle}
      data-testid="vscode-extension-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/70 border border-blue-200/80 dark:border-blue-800/70 flex items-center justify-center shrink-0">
              <Blocks className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {t.vscodeModalTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isZh
                  ? '直接編譯標準 OPC 規範 .vsix 安裝包，免本機 Node.js / vsce 環境即可安裝至 VS Code'
                  : 'Directly compile a standard OPC .vsix package ready to install in VS Code with zero CLI tooling'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Core Configuration */}
          <div className="space-y-3.5">
            {/* Designer URL */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="vscode-designer-url"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  {isZh
                    ? 'Designer 服務網址（寫入預設 seataSaga.designerUrl）'
                    : 'Designer URL (default seataSaga.designerUrl)'}
                </label>
                {designerUrl.trim() !== runtimeDefaultUrl && (
                  <button
                    type="button"
                    onClick={() => setDesignerUrl(runtimeDefaultUrl)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{isZh ? '重設為目前網址' : 'Reset to current URL'}</span>
                  </button>
                )}
              </div>
              <input
                id="vscode-designer-url"
                type="url"
                value={designerUrl}
                onChange={(e) => {
                  setDesignerUrl(e.target.value);
                  setLastCompiled(null);
                }}
                placeholder="https://your-designer-host.app"
                className={`w-full h-9 px-3 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border rounded-lg focus:outline-none focus:ring-2 ${
                  urlValid
                    ? 'border-slate-300 dark:border-slate-700 focus:ring-blue-600'
                    : 'border-red-400 dark:border-red-600 focus:ring-red-500'
                }`}
              />
              {urlValid ? (
                <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {isZh
                      ? '符合 VS Code Webview CSP 安全來源規範（安裝後亦可於設定修改）'
                      : 'Valid VS Code Webview CSP origin (editable anytime in VS Code Settings)'}
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                  {isZh
                    ? '基於 Webview CSP 安全限制，僅允許 https:// 或 http://localhost 位址。'
                    : 'For Webview CSP security, only https:// or http://localhost URLs are allowed.'}
                </p>
              )}
            </div>

            {/* Default Format Segmented Control */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                {isZh
                  ? '預設狀態機檔案格式（seataSaga.defaultFormat）'
                  : 'Default State Machine Format (seataSaga.defaultFormat)'}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(['yaml', 'json'] as const).map((fmt) => {
                  const active = defaultFormat === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      data-testid={`vscode-format-${fmt}`}
                      onClick={() => {
                        setDefaultFormat(fmt);
                        setLastCompiled(null);
                      }}
                      className={`h-9 px-3 rounded-lg border text-xs font-mono font-medium transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                        active
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <span>{fmt === 'yaml' ? 'YAML (.saga.yaml)' : 'JSON (.saga.json)'}</span>
                      {fmt === 'yaml' && (
                        <span className="font-sans text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/70 text-blue-700 dark:text-blue-300">
                          {isZh ? '推薦' : 'Recommended'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Advanced Settings */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
              <button
                type="button"
                data-testid="vscode-advanced-toggle"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="w-full px-3.5 py-2.5 bg-slate-50/80 dark:bg-slate-900/80 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                  <span>{isZh ? '進階編譯設定' : 'Advanced Build Options'}</span>
                  <span className="font-mono text-[11px] text-slate-400">
                    v{extensionVersion.trim() || DEFAULT_EXTENSION_VERSION} ·{' '}
                    {publisher.trim() || DEFAULT_EXTENSION_PUBLISHER}
                  </span>
                </span>
                {advancedOpen ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
              </button>

              {advancedOpen && (
                <div className="p-3.5 space-y-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="vscode-ext-version"
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                      >
                        {isZh ? '套件版本號 (SemVer)' : 'Extension Version (SemVer)'}
                      </label>
                      <input
                        id="vscode-ext-version"
                        type="text"
                        value={extensionVersion}
                        onChange={(e) => {
                          setExtensionVersion(e.target.value);
                          setLastCompiled(null);
                        }}
                        placeholder="1.0.0"
                        className={`w-full h-8 px-2.5 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border rounded-md focus:outline-none focus:ring-2 ${
                          versionValid
                            ? 'border-slate-300 dark:border-slate-700 focus:ring-blue-600'
                            : 'border-red-400 dark:border-red-600 focus:ring-red-500'
                        }`}
                      />
                      {!versionValid && (
                        <p className="mt-1 text-[10.5px] text-red-600 dark:text-red-400">
                          {isZh ? '請輸入合法 SemVer，例如 1.0.0' : 'Use valid SemVer, e.g. 1.0.0'}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="vscode-ext-publisher"
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                      >
                        {isZh ? 'Publisher ID' : 'Publisher ID'}
                      </label>
                      <input
                        id="vscode-ext-publisher"
                        type="text"
                        value={publisher}
                        onChange={(e) => {
                          setPublisher(e.target.value);
                          setLastCompiled(null);
                        }}
                        placeholder="seata-saga-tools"
                        className={`w-full h-8 px-2.5 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border rounded-md focus:outline-none focus:ring-2 ${
                          publisherValid
                            ? 'border-slate-300 dark:border-slate-700 focus:ring-blue-600'
                            : 'border-red-400 dark:border-red-600 focus:ring-red-500'
                        }`}
                      />
                      {!publisherValid && (
                        <p className="mt-1 text-[10.5px] text-red-600 dark:text-red-400">
                          {isZh
                            ? '僅允許小寫英數字與連字號（3–64 字元）'
                            : 'Lowercase letters, digits, and hyphens (3–64 chars)'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-1 space-y-2">
                    {[
                      {
                        id: 'opt-split-layout',
                        checked: splitLayoutFile,
                        onChange: setSplitLayoutFile,
                        label: isZh
                          ? '預設拆分畫布座標側車檔 (*.layout.yaml / *.layout.json)'
                          : 'Split canvas layout into sibling *.layout.* sidecar file',
                      },
                      {
                        id: 'opt-sync-diag',
                        checked: syncDiagnostics,
                        onChange: setSyncDiagnostics,
                        label: isZh
                          ? '同步拓樸驗證結果至 VS Code「問題 (Problems)」面板'
                          : 'Sync structural validation to VS Code Problems panel',
                      },
                      {
                        id: 'opt-auto-scan',
                        checked: autoScanSubMachines,
                        onChange: setAutoScanSubMachines,
                        label: isZh
                          ? '自動掃描工作區子狀態機以支援跨檔雙擊鑽取'
                          : 'Auto-scan workspace SubStateMachine files for drill-down',
                      },
                    ].map((opt) => (
                      <label
                        key={opt.id}
                        htmlFor={opt.id}
                        className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none"
                      >
                        <input
                          id={opt.id}
                          type="checkbox"
                          checked={opt.checked}
                          onChange={(e) => {
                            opt.onChange(e.target.checked);
                            setLastCompiled(null);
                          }}
                          className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Primary VSIX Compile & Download Card */}
          <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/60 dark:bg-blue-950/30 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span
                    data-testid="vscode-vsix-filename"
                    className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate"
                  >
                    {vsixFileName}
                  </span>
                  {compiledPreview && (
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-blue-200/80 dark:border-blue-800/70 text-slate-600 dark:text-slate-300">
                      {compiledPreview.sizeText}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="text-[10.5px] px-2 py-0.5 rounded-full bg-white/90 dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                data-testid="btn-download-vscode-vsix"
                disabled={!canCompile}
                onClick={handleCompileAndDownloadVsix}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-45 rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>{t.vscodeDownloadVsix}</span>
              </button>
            </div>

            {lastCompiled && (
              <div
                data-testid="vscode-compile-success"
                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {isZh
                    ? `已成功編譯並下載 ${lastCompiled.fileName}（${lastCompiled.sizeText}），請依下方方式安裝至 VS Code。`
                    : `Compiled and downloaded ${lastCompiled.fileName} (${lastCompiled.sizeText}). Install it in VS Code below.`}
                </span>
              </div>
            )}
          </div>

          {/* Minimalist VSIX Installation Guide */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {isZh ? '安裝至 VS Code（任選一種方式）' : 'Install in VS Code (Choose One)'}
            </h3>

            <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <p className="leading-relaxed">
                  {isZh ? (
                    <>
                      <strong className="text-slate-800 dark:text-slate-100">
                        圖形介面安裝（免指令）
                      </strong>
                      ：在 VS Code 開啟擴充功能側邊欄（
                      <kbd className="px-1 py-0.5 text-[10.5px] font-mono rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
                        Ctrl+Shift+X
                      </kbd>
                      ）→ 點右上角 <code className="font-mono">⋯</code> → 選擇「
                      <strong className="text-slate-800 dark:text-slate-100">
                        從 VSIX 安裝...
                      </strong>
                      」並選取下載的 <code className="font-mono">{vsixFileName}</code>
                      （或直接拖曳檔案至擴充功能列表）。
                    </>
                  ) : (
                    <>
                      <strong className="text-slate-800 dark:text-slate-100">
                        GUI Install (No CLI)
                      </strong>
                      : Open the Extensions view (
                      <kbd className="px-1 py-0.5 text-[10.5px] font-mono rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
                        Ctrl+Shift+X
                      </kbd>
                      ) → click <code className="font-mono">⋯</code> →{' '}
                      <strong className="text-slate-800 dark:text-slate-100">
                        Install from VSIX...
                      </strong>{' '}
                      and pick <code className="font-mono">{vsixFileName}</code> (or drag &amp; drop it into Extensions).
                    </>
                  )}
                </p>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                      <Terminal className="w-3.5 h-3.5 text-slate-500" />
                      <span>{isZh ? '終端機一行安裝' : 'One-Line CLI Install'}</span>
                    </span>
                    <button
                      type="button"
                      data-testid="btn-copy-vsix-install-cmd"
                      onClick={handleCopyInstallCmd}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                    >
                      {copiedCmd ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedCmd ? t.copied : t.copySource}</span>
                    </button>
                  </div>
                  <pre className="px-3 py-2 rounded-lg text-[11.5px] font-mono text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    {installCommand}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
