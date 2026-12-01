'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Upload,
  Download,
  FileCode2,
  Files,
  FolderArchive,
  ImageDown,
  Image as ImageIcon,
  Copy,
  ClipboardCopy,
  LayoutGrid,
  LayoutTemplate,
  ChevronDown,
  Check,
  Wand2,
  ShieldCheck,
  AlertTriangle,
  Sun,
  Moon,
  Languages,
  Blocks,
} from 'lucide-react';
import { SAGA_TEMPLATES } from '@/lib/saga/templates';
import { Locale, UI_COPY } from '@/lib/saga/i18n';
import { ImportedSourceFile } from '@/lib/saga/batchImport';
import { extractZipArchive } from '@/lib/saga/zipBuilder';
import type { AiLayoutStyle } from '@/lib/saga/aiLayout';
import type { SourceFormat } from './JsonEditorPanel';

export async function readSelectedImportFiles(
  fileList: File[]
): Promise<ImportedSourceFile[]> {
  const MAX_FILES = 40;
  const MAX_BYTES_PER_FILE = 10 * 1024 * 1024;
  const selected = fileList.slice(0, MAX_FILES);
  const results: ImportedSourceFile[] = [];

  for (const file of selected) {
    if (file.size > MAX_BYTES_PER_FILE) {
      results.push({ filename: file.name, content: '' });
      continue;
    }

    if (file.name.toLowerCase().endsWith('.zip')) {
      try {
        const buffer = await file.arrayBuffer();
        const extracted = await extractZipArchive(new Uint8Array(buffer));
        const relevant = extracted.filter((entry) =>
          /\.(json|ya?ml)$/i.test(entry.path)
        );
        if (relevant.length === 0) {
          results.push({ filename: file.name, content: '' });
        } else {
          for (const entry of relevant) {
            const baseName = entry.path.split('/').pop() || entry.path;
            results.push({
              filename: baseName,
              content: entry.content,
            });
          }
        }
      } catch {
        results.push({ filename: file.name, content: '' });
      }
    } else {
      const content = await file.text();
      results.push({
        filename: file.name,
        content,
      });
    }
  }

  return results;
}

interface WorkspaceToolbarProps {
  machineName: string;
  machineVersion: string;
  nodeCount: number;
  edgeCount: number;
  reachableMachineCount: number;
  sourceFormat: SourceFormat;
  selectedTemplateId: string;
  onSelectTemplate: (templateId: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  autoLayoutStyle?: AiLayoutStyle;
  onAutoLayout: (style?: AiLayoutStyle) => void;
  onOpenAiLayout: () => void;
  onImportFiles: (files: ImportedSourceFile[]) => void;
  onExportSplitZip: (format: SourceFormat) => void;
  onExportSplitPairFiles: (format: SourceFormat) => void;
  onExportProjectZip: (format: SourceFormat) => void;
  onExportLogicOnly: (format: SourceFormat) => void;
  onExportLayoutOnly: (format: SourceFormat) => void;
  onExportCombined: (format: SourceFormat) => void;
  onExportSvg: () => void;
  onExportPng: (scale: 2 | 3) => void;
  onCopySvg: () => void;
  onCopyPng: () => void;
  includeDiagramHeaderLegend: boolean;
  onToggleDiagramHeaderLegend: () => void;
  errorCount: number;
  warningCount: number;
  validationOpen: boolean;
  onToggleValidation: () => void;
  locale: Locale;
  onToggleLocale: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  embeddedFileName?: string | null;
  onOpenVsCodeModal?: () => void;
}

export default function WorkspaceToolbar({
  machineName,
  machineVersion,
  nodeCount,
  edgeCount,
  reachableMachineCount,
  sourceFormat,
  selectedTemplateId,
  onSelectTemplate,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  autoLayoutStyle = 'horizontal-swimlane',
  onAutoLayout,
  onOpenAiLayout,
  onImportFiles,
  onExportSplitZip,
  onExportSplitPairFiles,
  onExportProjectZip,
  onExportLogicOnly,
  onExportLayoutOnly,
  onExportCombined,
  onExportSvg,
  onExportPng,
  onCopySvg,
  onCopyPng,
  includeDiagramHeaderLegend,
  onToggleDiagramHeaderLegend,
  errorCount,
  warningCount,
  validationOpen,
  onToggleValidation,
  locale,
  onToggleLocale,
  darkMode,
  onToggleDarkMode,
  embeddedFileName = null,
  onOpenVsCodeModal,
}: WorkspaceToolbarProps) {
  const t = UI_COPY[locale];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const layoutMenuRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  useEffect(() => {
    if (!layoutMenuOpen && !exportMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        layoutMenuOpen &&
        layoutMenuRef.current &&
        !layoutMenuRef.current.contains(target)
      ) {
        setLayoutMenuOpen(false);
      }
      if (
        exportMenuOpen &&
        exportMenuRef.current &&
        !exportMenuRef.current.contains(target)
      ) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLayoutMenuOpen(false);
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [layoutMenuOpen, exportMenuOpen]);

  const layoutStyleOptions: Array<{
    value: AiLayoutStyle;
    labelZh: string;
    labelEn: string;
    descZh: string;
    descEn: string;
  }> = [
    {
      value: 'horizontal-swimlane',
      labelZh: '橫向主幹泳道（預設）',
      labelEn: 'Horizontal Swimlane (Default)',
      descZh: '主流程置中、補償與異常分層無遮擋通道',
      descEn: 'Centered happy spine with upper/lower side lanes',
    },
    {
      value: 'compact-executive',
      labelZh: '精簡簡報排版',
      labelEn: 'Compact Presentation',
      descZh: '緊湊間距，適合大型流程全覽與文件截圖',
      descEn: 'Tighter spacing for large production flows',
    },
    {
      value: 'vertical-flowchart',
      labelZh: '縱向泳道流程',
      labelEn: 'Vertical Top-Down',
      descZh: '由上而下主軸展開，適合直向螢幕閱讀',
      descEn: 'Top-to-bottom progression across parallel lanes',
    },
  ];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';
    const entries = await readSelectedImportFiles(files);
    if (entries.length > 0) {
      onImportFiles(entries);
    }
  };

  const ext = sourceFormat === 'yaml' ? 'yaml' : 'json';

  return (
    <div className="min-h-11 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 shrink-0">
      {/* Left: Template switcher (standalone) or VS Code file badge (embedded) */}
      <div className="flex items-center gap-2.5 min-w-0">
        {embeddedFileName ? (
          <div
            data-testid="vscode-embedded-file-badge"
            className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-700 dark:text-blue-300"
          >
            <Blocks className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate max-w-[200px]">{embeddedFileName}</span>
            <span className="font-sans font-normal text-[11px] text-slate-500 dark:text-slate-400">
              VS Code
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="template-selector"
              className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              {t.templateLabel}
            </label>
            <select
              id="template-selector"
              value={selectedTemplateId}
              onChange={(e) => onSelectTemplate(e.target.value)}
              className="h-8 max-w-[152px] px-2 text-xs font-medium bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 truncate"
            >
              {SAGA_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {locale === 'zh-TW' ? tpl.labelZh : tpl.labelEn}
                </option>
              ))}
              <option value="custom">
                {locale === 'zh-TW' ? '自訂狀態機' : 'Custom State Machine'}
              </option>
            </select>
          </div>
        )}

        <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
          <span className="font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[140px]">
            {machineName}
          </span>
          <span aria-hidden="true">·</span>
          <span>v{machineVersion}</span>
          <span aria-hidden="true">·</span>
          <span>
            {nodeCount} {locale === 'zh-TW' ? '節點' : 'states'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {edgeCount} {locale === 'zh-TW' ? '連線' : 'edges'}
          </span>
        </div>
      </div>

      {/* Right: Designer utility actions */}
      <div className="flex items-center gap-1 flex-wrap">
        <div className="flex items-center border-r border-slate-200 dark:border-slate-700 pr-1.5 mr-0.5 gap-0.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label={t.undo}
            title={`${t.undo} (Ctrl+Z)`}
            className="inline-flex items-center justify-center w-7 h-8 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label={t.redo}
            title={`${t.redo} (Ctrl+Y)`}
            className="inline-flex items-center justify-center w-7 h-8 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <div ref={layoutMenuRef} className="relative inline-flex items-center">
          <button
            type="button"
            data-testid="btn-auto-layout"
            onClick={() => {
              setLayoutMenuOpen(false);
              onAutoLayout(autoLayoutStyle);
            }}
            className="inline-flex items-center gap-1 h-8 pl-2 pr-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-l-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{t.autoLayout}</span>
          </button>
          <button
            type="button"
            data-testid="btn-auto-layout-menu"
            aria-label={
              locale === 'zh-TW' ? '選擇自動排版模式' : 'Choose auto-layout style'
            }
            aria-expanded={layoutMenuOpen}
            aria-haspopup="menu"
            onClick={() => {
              setExportMenuOpen(false);
              setLayoutMenuOpen((prev) => !prev);
            }}
            className="inline-flex items-center justify-center w-5 h-8 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-r-md border-l border-slate-200/80 dark:border-slate-700/80 transition-colors cursor-pointer"
          >
            <ChevronDown className="w-3 h-3" />
          </button>

          {layoutMenuOpen && (
            <div
              role="menu"
              data-testid="auto-layout-style-menu"
              className="absolute right-0 top-full mt-1.5 z-40 w-64 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg py-1"
            >
              {layoutStyleOptions.map((opt) => {
                const isSelected = autoLayoutStyle === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    data-testid={`auto-layout-option-${opt.value}`}
                    onClick={() => {
                      setLayoutMenuOpen(false);
                      onAutoLayout(opt.value);
                    }}
                    className={`w-full text-left px-3 py-2 flex items-start gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/70 dark:bg-blue-950/40' : ''
                    }`}
                  >
                    <span className="mt-0.5 w-3.5 h-3.5 shrink-0 flex items-center justify-center text-blue-600 dark:text-blue-400">
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {locale === 'zh-TW' ? opt.labelZh : opt.labelEn}
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        {locale === 'zh-TW' ? opt.descZh : opt.descEn}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          data-testid="btn-ai-layout"
          onClick={onOpenAiLayout}
          title={t.aiLayoutModalTitle}
          className="inline-flex items-center gap-1 h-8 px-2 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50/80 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/70 hover:bg-blue-100/80 dark:hover:bg-blue-900/60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>{t.aiLayout}</span>
        </button>

        {/* Multi-file + Sidecar Layout + ZIP Import */}
        <input
          ref={fileInputRef}
          data-testid="file-import-input"
          type="file"
          multiple
          accept=".json,.yaml,.yml,.zip,application/json,application/x-yaml,text/yaml,application/zip"
          onChange={handleFileChange}
          className="hidden"
          aria-label={t.importFile}
        />
        <button
          type="button"
          data-testid="btn-import-files"
          title={
            locale === 'zh-TW'
              ? '匯入狀態機與畫布座標檔（支援同時選取 .yaml/.json + .layout.*、.zip 拆分包、多檔父子流程或單獨套用 .layout.* 座標檔）'
              : 'Import state machine & layout sidecar files (.json/.yaml + .layout.*, .zip split bundles, multi-file parent/child flows, or standalone .layout.*)'
          }
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 h-8 px-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{t.importFile}</span>
        </button>

        {/* Split-File Export Dropdown Menu */}
        <div ref={exportMenuRef} className="relative inline-flex items-center">
          <button
            type="button"
            data-testid="btn-export-menu"
            aria-expanded={exportMenuOpen}
            aria-haspopup="menu"
            onClick={() => {
              setLayoutMenuOpen(false);
              setExportMenuOpen((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 h-8 px-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportMenu}</span>
            <ChevronDown className="w-3 h-3 text-slate-500 dark:text-slate-400" />
          </button>

          {exportMenuOpen && (
            <div
              role="menu"
              data-testid="export-split-menu"
              className="absolute right-0 top-full mt-1.5 z-40 w-80 max-h-[calc(100vh-110px)] overflow-y-auto rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5"
            >
              <div className="px-3 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {locale === 'zh-TW'
                  ? '自動拆分（狀態機 + 畫布座標）'
                  : 'Auto-Split (State Machine + Layout)'}
              </div>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-yaml-zip"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportSplitZip('yaml');
                }}
                className="w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <FolderArchive className="w-4 h-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {locale === 'zh-TW'
                      ? 'YAML 拆分雙檔包 (.zip)'
                      : 'YAML Split Bundle (.zip)'}
                  </span>
                  <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {machineName}.yaml + .layout.yaml
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-yaml-pair"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportSplitPairFiles('yaml');
                }}
                className="w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Files className="w-4 h-4 mt-0.5 text-slate-600 dark:text-slate-300 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-slate-800 dark:text-slate-100">
                    {locale === 'zh-TW'
                      ? 'YAML 同時下載兩支獨立檔案'
                      : 'YAML Download Both Files'}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {locale === 'zh-TW'
                      ? '分別下載 .yaml 與 .layout.yaml'
                      : 'Download .yaml and .layout.yaml separately'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-json-zip"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportSplitZip('json');
                }}
                className="w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <FolderArchive className="w-4 h-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {locale === 'zh-TW'
                      ? 'JSON 拆分雙檔包 (.zip)'
                      : 'JSON Split Bundle (.zip)'}
                  </span>
                  <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {machineName}.json + .layout.json
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-json-pair"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportSplitPairFiles('json');
                }}
                className="w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Files className="w-4 h-4 mt-0.5 text-slate-600 dark:text-slate-300 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-slate-800 dark:text-slate-100">
                    {locale === 'zh-TW'
                      ? 'JSON 同時下載兩支獨立檔案'
                      : 'JSON Download Both Files'}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {locale === 'zh-TW'
                      ? '分別下載 .json 與 .layout.json'
                      : 'Download .json and .layout.json separately'}
                  </span>
                </span>
              </button>

              {reachableMachineCount > 1 && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-option-project-zip"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportProjectZip(sourceFormat);
                  }}
                  className="w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-blue-50/80 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                >
                  <FolderArchive className="w-4 h-4 mt-0.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                      {locale === 'zh-TW'
                        ? `匯出完整父子專案包 (.zip)`
                        : `Export Parent + Sub-Machines (.zip)`}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {locale === 'zh-TW'
                        ? `${reachableMachineCount} 個狀態機自動拆分共 ${reachableMachineCount * 2} 檔 (${sourceFormat.toUpperCase()})`
                        : `${reachableMachineCount} machines auto-split into ${reachableMachineCount * 2} files (${sourceFormat.toUpperCase()})`}
                    </span>
                  </span>
                </button>
              )}

              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
              <div className="px-3 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {locale === 'zh-TW' ? '單檔匯出' : 'Single File Export'}
              </div>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-logic-only"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportLogicOnly(sourceFormat);
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">
                  {locale === 'zh-TW'
                    ? `僅匯出純狀態機 (.${ext})`
                    : `State Machine Only (.${ext})`}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-layout-only"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportLayoutOnly(sourceFormat);
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <LayoutTemplate className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">
                  {locale === 'zh-TW'
                    ? `僅匯出畫布座標 (.layout.${ext})`
                    : `Layout Sidecar Only (.layout.${ext})`}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-combined"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportCombined(sourceFormat);
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  {locale === 'zh-TW'
                    ? `相容單檔（含內嵌 style .${ext}）`
                    : `Legacy Combined File (inline style .${ext})`}
                </span>
              </button>

              <div className="my-1.5 border-t border-slate-200 dark:border-slate-800" />
              <div className="px-3 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t.exportSectionDiagram}
              </div>

              <button
                type="button"
                role="menuitem"
                data-testid="export-option-svg"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportSvg();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-blue-50/80 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
              >
                <ImageDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">{t.exportSvg}</span>
              </button>

              <div className="px-2.5 pt-1 pb-0.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-option-png-2x"
                  title={t.exportPng2x}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportPng(2);
                  }}
                  className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="tabular-nums">PNG 2x</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-option-png-3x"
                  title={t.exportPng3x}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportPng(3);
                  }}
                  className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span className="tabular-nums">PNG 3x</span>
                </button>
              </div>

              <div className="px-2.5 pt-1 pb-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-option-copy-svg"
                  title={t.copySvgCode}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onCopySvg();
                  }}
                  className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>{locale === 'zh-TW' ? '複製 SVG' : 'Copy SVG'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-option-copy-png"
                  title={t.copyPngImage}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onCopyPng();
                  }}
                  className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                >
                  <ClipboardCopy className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>{locale === 'zh-TW' ? '複製 PNG' : 'Copy PNG'}</span>
                </button>
              </div>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={includeDiagramHeaderLegend}
                data-testid="export-toggle-header-legend"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleDiagramHeaderLegend();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer border-t border-slate-100 dark:border-slate-800/80"
              >
                <span
                  className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                    includeDiagramHeaderLegend
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                  }`}
                >
                  {includeDiagramHeaderLegend && <Check className="w-2.5 h-2.5" />}
                </span>
                <span className="truncate">{t.exportIncludeHeaderLegend}</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleValidation}
          aria-expanded={validationOpen}
          className={`inline-flex items-center gap-1 h-8 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
            validationOpen
              ? 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-slate-100'
              : 'border-transparent hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          {errorCount > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
          ) : warningCount > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          )}
          <span>{t.validate}</span>
          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
            ({errorCount}/{warningCount})
          </span>
        </button>

        {!embeddedFileName && onOpenVsCodeModal && (
          <button
            type="button"
            data-testid="btn-open-vscode-modal"
            onClick={onOpenVsCodeModal}
            title={t.vscodeModalTitle}
            className="inline-flex items-center gap-1 h-8 px-2 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Blocks className="w-3.5 h-3.5" />
            <span>{t.vscodeExtension}</span>
          </button>
        )}

        <div className="flex items-center border-l border-slate-200 dark:border-slate-700 pl-1.5 ml-0.5 gap-0.5">
          <button
            type="button"
            onClick={onToggleLocale}
            aria-label={locale === 'zh-TW' ? 'Switch to English' : '切換至繁體中文'}
            title={locale === 'zh-TW' ? 'Switch to English' : '切換至繁體中文'}
            className="inline-flex items-center gap-1 h-8 px-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{locale === 'zh-TW' ? 'EN' : '繁中'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Light mode' : 'Dark mode'}
            title={darkMode ? 'Light mode' : 'Dark mode'}
            className="inline-flex items-center justify-center w-7 h-8 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
