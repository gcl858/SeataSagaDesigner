'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Download,
  Eraser,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AI_LAYOUT_QUICK_PROMPTS,
  AI_LAYOUT_STYLES,
  AiLayoutStyle,
  MINIMAX_MODEL_OPTIONS,
} from '@/lib/saga/aiLayout';
import {
  AI_LAYOUT_MAX_PRESETS,
  AI_LAYOUT_PRESET_NAME_MAX_LENGTH,
  AI_LAYOUT_PROMPT_MAX_LENGTH,
  AiLayoutPreferencePreset,
  AiLayoutPreferencesStore,
  appendPromptSnippet,
  createPresetInStore,
  deletePresetFromStore,
  importPresetsFromJson,
  isPresetDirty,
  markPresetUsedInStore,
  restoreDeletedPresetInStore,
  sanitizePresetName,
  sanitizePromptText,
  serializePresetsForExport,
  sortPresetsForDisplay,
  suggestPresetName,
  toggleDefaultPresetInStore,
  updatePresetInStore,
} from '@/lib/saga/aiLayoutPresets';
import { Locale } from '@/lib/saga/i18n';

type ShelfTab = 'saved' | 'builtin';

interface EditorState {
  mode: 'create' | 'edit';
  editingId: string | null;
  name: string;
  prompt: string;
  bindStyle: boolean;
  boundStyle: AiLayoutStyle;
  bindModel: boolean;
  boundModel: string;
  setAsDefault: boolean;
  error: string | null;
}

interface PendingUndoDelete {
  preset: AiLayoutPreferencePreset;
  index: number;
  wasDefault: boolean;
}

interface InlineFeedback {
  tone: 'info' | 'success' | 'error';
  message: string;
}

export interface AiLayoutPreferenceManagerProps {
  locale: Locale;
  customPrompt: string;
  onChangeCustomPrompt: (next: string) => void;
  currentStyle: AiLayoutStyle;
  onChangeStyle: (next: AiLayoutStyle) => void;
  currentModel: string;
  onChangeModel: (next: string) => void;
  store: AiLayoutPreferencesStore;
  onUpdateStore: (nextStore: AiLayoutPreferencesStore) => void;
  activePresetId: string | null;
  onChangeActivePresetId: (id: string | null) => void;
  startupHint: string | null;
  onDismissStartupHint: () => void;
  disabled?: boolean;
  onEditorOpenChange?: (open: boolean) => void;
}

function getStyleLabel(styleId: AiLayoutStyle, locale: Locale): string {
  const found = AI_LAYOUT_STYLES.find((s) => s.id === styleId);
  if (!found) return styleId;
  return locale === 'zh-TW' ? found.labelZh : found.labelEn;
}

function getShortModelLabel(modelId: string): string {
  return modelId.replace(/^MiniMax-/, '');
}

export default function AiLayoutPreferenceManager({
  locale,
  customPrompt,
  onChangeCustomPrompt,
  currentStyle,
  onChangeStyle,
  currentModel,
  onChangeModel,
  store,
  onUpdateStore,
  activePresetId,
  onChangeActivePresetId,
  startupHint,
  onDismissStartupHint,
  disabled = false,
  onEditorOpenChange,
}: AiLayoutPreferenceManagerProps) {
  const isZh = locale === 'zh-TW';

  const [shelfTab, setShelfTab] = useState<ShelfTab>(() =>
    store.presets.length > 0 ? 'saved' : 'builtin'
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [feedback, setFeedback] = useState<InlineFeedback | null>(null);
  const [pendingUndo, setPendingUndo] = useState<PendingUndoDelete | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const isEditorOpen = editor !== null;

  useEffect(() => {
    onEditorOpenChange?.(isEditorOpen);
  }, [isEditorOpen, onEditorOpenChange]);

  useEffect(() => {
    if (!isEditorOpen) return;
    const raf = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setEditor(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isEditorOpen]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const showFeedback = (tone: InlineFeedback['tone'], message: string, durationMs = 3600) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setFeedback({ tone, message });
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, durationMs);
  };

  const activePreset = useMemo(
    () =>
      activePresetId
        ? store.presets.find((p) => p.id === activePresetId) || null
        : null,
    [activePresetId, store.presets]
  );

  const dirty = useMemo(
    () =>
      isPresetDirty(activePreset, {
        prompt: customPrompt,
        style: currentStyle,
        model: currentModel,
      }),
    [activePreset, customPrompt, currentStyle, currentModel]
  );

  const sortedPresets = useMemo(
    () => sortPresetsForDisplay(store.presets, store.defaultPresetId),
    [store.presets, store.defaultPresetId]
  );

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedPresets;
    return sortedPresets.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.prompt.toLowerCase().includes(q)
    );
  }, [sortedPresets, searchQuery]);

  const openCreateEditor = (nameOverride?: string) => {
    if (disabled) return;
    const trimmed = sanitizePromptText(customPrompt);
    if (!trimmed) {
      showFeedback(
        'error',
        isZh
          ? '請先輸入自訂排版偏好內容，再點擊保存。'
          : 'Enter custom layout guidance before saving a preset.'
      );
      return;
    }
    onDismissStartupHint();
    setEditor({
      mode: 'create',
      editingId: null,
      name: nameOverride ?? suggestPresetName(trimmed, locale),
      prompt: trimmed,
      bindStyle: false,
      boundStyle: currentStyle,
      bindModel: false,
      boundModel: currentModel,
      setAsDefault: store.presets.length === 0,
      error: null,
    });
  };

  const openEditEditor = (preset: AiLayoutPreferencePreset) => {
    if (disabled) return;
    setEditor({
      mode: 'edit',
      editingId: preset.id,
      name: preset.name,
      prompt: preset.prompt,
      bindStyle: Boolean(preset.boundStyle),
      boundStyle: preset.boundStyle ?? currentStyle,
      bindModel: Boolean(preset.boundModel),
      boundModel: preset.boundModel ?? currentModel,
      setAsDefault: store.defaultPresetId === preset.id,
      error: null,
    });
  };

  const handleSaveEditor = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editor) return;

    const cleanName = sanitizePresetName(editor.name);
    const cleanPrompt = sanitizePromptText(
      editor.mode === 'create' ? customPrompt : editor.prompt
    );

    if (!cleanName) {
      setEditor({
        ...editor,
        error: isZh ? '請輸入偏好名稱。' : 'Please enter a preset name.',
      });
      return;
    }
    if (!cleanPrompt) {
      setEditor({
        ...editor,
        error: isZh
          ? '排版偏好內容不可為空。'
          : 'Layout guidance text cannot be empty.',
      });
      return;
    }

    if (editor.mode === 'create') {
      const result = createPresetInStore(store, {
        name: cleanName,
        prompt: cleanPrompt,
        boundStyle: editor.bindStyle ? editor.boundStyle : undefined,
        boundModel: editor.bindModel ? editor.boundModel : undefined,
        setAsDefault: editor.setAsDefault,
      });
      if (result.limitReached) {
        setEditor({
          ...editor,
          error: isZh
            ? `已達保存上限（最多 ${AI_LAYOUT_MAX_PRESETS} 筆），請先刪除不再使用的偏好。`
            : `Preset limit reached (max ${AI_LAYOUT_MAX_PRESETS}). Delete an older preset first.`,
        });
        return;
      }
      if (!result.preset) return;
      onUpdateStore(result.store);
      onChangeCustomPrompt(result.preset.prompt);
      onChangeActivePresetId(result.preset.id);
      setShelfTab('saved');
      setEditor(null);
      showFeedback(
        'success',
        isZh
          ? `已保存「${result.preset.name}」${editor.setAsDefault ? '並設為預設偏好' : ''}`
          : `Saved "${result.preset.name}"${editor.setAsDefault ? ' as default' : ''}`
      );
      return;
    }

    if (editor.mode === 'edit' && editor.editingId) {
      const result = updatePresetInStore(store, editor.editingId, {
        name: cleanName,
        prompt: cleanPrompt,
        boundStyle: editor.bindStyle ? editor.boundStyle : null,
        boundModel: editor.bindModel ? editor.boundModel : null,
        setAsDefault: editor.setAsDefault,
      });
      if (!result.preset) {
        setEditor(null);
        return;
      }
      onUpdateStore(result.store);
      if (activePresetId === result.preset.id) {
        onChangeCustomPrompt(result.preset.prompt);
        if (result.preset.boundStyle) {
          onChangeStyle(result.preset.boundStyle);
        }
        if (result.preset.boundModel) {
          onChangeModel(result.preset.boundModel);
        }
      }
      setEditor(null);
      showFeedback(
        'success',
        isZh
          ? `已更新「${result.preset.name}」`
          : `Updated "${result.preset.name}"`
      );
    }
  };

  const handleQuickUpdateActive = () => {
    if (!activePreset || disabled) return;
    const cleanPrompt = sanitizePromptText(customPrompt);
    if (!cleanPrompt) {
      showFeedback(
        'error',
        isZh
          ? '偏好內容為空，無法更新原偏好。'
          : 'Guidance text is empty and cannot overwrite the preset.'
      );
      return;
    }
    const result = updatePresetInStore(store, activePreset.id, {
      prompt: cleanPrompt,
      boundStyle: activePreset.boundStyle ? currentStyle : undefined,
      boundModel: activePreset.boundModel ? currentModel : undefined,
    });
    if (!result.preset) return;
    onUpdateStore(result.store);
    onChangeCustomPrompt(result.preset.prompt);
    showFeedback(
      'success',
      isZh
        ? `已更新「${result.preset.name}」的設定`
        : `Updated "${result.preset.name}"`
    );
  };

  const handleRevertActive = () => {
    if (!activePreset || disabled) return;
    onChangeCustomPrompt(activePreset.prompt);
    if (activePreset.boundStyle) {
      onChangeStyle(activePreset.boundStyle);
    }
    if (activePreset.boundModel) {
      onChangeModel(activePreset.boundModel);
    }
    showFeedback(
      'info',
      isZh
        ? `已還原為「${activePreset.name}」`
        : `Reverted to "${activePreset.name}"`
    );
  };

  const handleApplyPreset = (preset: AiLayoutPreferencePreset) => {
    if (disabled) return;
    onDismissStartupHint();
    onChangeCustomPrompt(preset.prompt);
    onChangeActivePresetId(preset.id);

    const switchedParts: string[] = [];
    if (preset.boundStyle) {
      onChangeStyle(preset.boundStyle);
      switchedParts.push(
        isZh
          ? `策略：${getStyleLabel(preset.boundStyle, locale)}`
          : `Strategy: ${getStyleLabel(preset.boundStyle, locale)}`
      );
    }
    if (preset.boundModel) {
      onChangeModel(preset.boundModel);
      switchedParts.push(
        isZh
          ? `模型：${getShortModelLabel(preset.boundModel)}`
          : `Model: ${getShortModelLabel(preset.boundModel)}`
      );
    }

    onUpdateStore(markPresetUsedInStore(store, preset.id));

    const suffix =
      switchedParts.length > 0 ? ` · ${switchedParts.join(' · ')}` : '';
    showFeedback(
      'info',
      isZh
        ? `已套用「${preset.name}」${suffix}`
        : `Applied "${preset.name}"${suffix}`
    );
  };

  const handleToggleDefault = (preset: AiLayoutPreferencePreset) => {
    if (disabled) return;
    const willBeDefault = store.defaultPresetId !== preset.id;
    onUpdateStore(toggleDefaultPresetInStore(store, preset.id));
    showFeedback(
      'info',
      willBeDefault
        ? isZh
          ? `已將「${preset.name}」設為下次開啟時的預設偏好`
          : `"${preset.name}" set as default on open`
        : isZh
          ? `已取消「${preset.name}」的預設狀態`
          : `Removed default status from "${preset.name}"`
    );
  };

  const handleDeletePreset = (preset: AiLayoutPreferencePreset) => {
    if (disabled) return;
    const res = deletePresetFromStore(store, preset.id);
    if (!res.deleted) return;

    onUpdateStore(res.store);
    if (activePresetId === preset.id) {
      onChangeActivePresetId(null);
    }
    if (editor?.editingId === preset.id) {
      setEditor(null);
    }

    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setPendingUndo({
      preset: res.deleted,
      index: res.deletedIndex,
      wasDefault: res.wasDefault,
    });
    undoTimerRef.current = window.setTimeout(() => {
      setPendingUndo(null);
      undoTimerRef.current = null;
    }, 6000);
  };

  const handleUndoDelete = () => {
    if (!pendingUndo) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const restored = restoreDeletedPresetInStore(
      store,
      pendingUndo.preset,
      pendingUndo.index,
      pendingUndo.wasDefault
    );
    onUpdateStore(restored);
    const restoredName = pendingUndo.preset.name;
    setPendingUndo(null);
    showFeedback(
      'success',
      isZh ? `已復原「${restoredName}」` : `Restored "${restoredName}"`
    );
  };

  const handleExportJson = () => {
    if (store.presets.length === 0) return;
    const json = serializePresetsForExport(store);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `seata-ai-layout-presets-${ymd}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showFeedback(
      'success',
      isZh
        ? `已匯出 ${store.presets.length} 筆排版偏好 JSON`
        : `Exported ${store.presets.length} layout presets to JSON`
    );
  };

  const handleImportFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const result = importPresetsFromJson(store, text);
      if (!result.ok) {
        const msg =
          result.errorCode === 'invalid-json'
            ? isZh
              ? '匯入失敗：檔案不是有效的 JSON 格式。'
              : 'Import failed: file is not valid JSON.'
            : result.errorCode === 'invalid-schema'
              ? isZh
                ? '匯入失敗：JSON 結構不符合 AI 排版偏好格式。'
                : 'Import failed: unsupported preset JSON schema.'
              : isZh
                ? '匯入失敗：檔案中找不到有效的排版偏好項目。'
                : 'Import failed: no valid preset items found in file.';
        showFeedback('error', msg, 5000);
        return;
      }

      onUpdateStore(result.nextStore);
      setShelfTab('saved');

      const details: string[] = [];
      if (result.skippedDuplicates > 0) {
        details.push(
          isZh
            ? `略過 ${result.skippedDuplicates} 筆重複`
            : `${result.skippedDuplicates} duplicate(s) skipped`
        );
      }
      if (result.cappedCount > 0) {
        details.push(
          isZh
            ? `${result.cappedCount} 筆超出上限未匯入`
            : `${result.cappedCount} exceeded limit`
        );
      }
      const detailSuffix = details.length > 0 ? `（${details.join('、')}）` : '';

      showFeedback(
        result.addedCount > 0 ? 'success' : 'info',
        isZh
          ? `已匯入 ${result.addedCount} 筆偏好${detailSuffix}`
          : `Imported ${result.addedCount} preset(s)${
              details.length > 0 ? ` (${details.join(', ')})` : ''
            }`,
        4500
      );
    } catch {
      showFeedback(
        'error',
        isZh ? '無法讀取所選檔案。' : 'Unable to read the selected file.',
        4500
      );
    }
  };

  const handleApplyBuiltIn = (text: string) => {
    if (disabled) return;
    onDismissStartupHint();
    onChangeActivePresetId(null);
    onChangeCustomPrompt(text);
  };

  const handleAppendBuiltIn = (text: string) => {
    if (disabled) return;
    onDismissStartupHint();
    const res = appendPromptSnippet(customPrompt, text, locale);
    if (res.alreadyIncluded) {
      showFeedback(
        'info',
        isZh ? '此規則已在目前偏好中。' : 'This rule is already included.'
      );
      return;
    }
    onChangeCustomPrompt(res.nextPrompt);
    if (res.truncated) {
      showFeedback(
        'info',
        isZh
          ? `已附加規則（已達 ${AI_LAYOUT_PROMPT_MAX_LENGTH} 字上限並自動裁切）`
          : `Rule appended (trimmed at ${AI_LAYOUT_PROMPT_MAX_LENGTH}-char limit)`
      );
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (dirty && activePreset) {
        handleQuickUpdateActive();
      } else {
        openCreateEditor();
      }
    }
  };

  const handleClearPrompt = () => {
    if (disabled) return;
    onChangeCustomPrompt('');
    onChangeActivePresetId(null);
    onDismissStartupHint();
  };

  const canSaveCurrent = customPrompt.trim().length > 0 && !disabled;

  return (
    <div className="space-y-2">
      {/* Header Row: Section label + Clear + Counter + Save Preset Button */}
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="ai-layout-custom-prompt"
          className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate"
        >
          {isZh ? '2. 自訂排版偏好（選填）' : '2. Custom Layout Guidance (Optional)'}
        </label>

        <div className="flex items-center gap-2 shrink-0">
          {customPrompt.length > 0 && (
            <button
              type="button"
              data-testid="btn-clear-custom-prompt"
              onClick={handleClearPrompt}
              disabled={disabled}
              title={isZh ? '清空輸入內容' : 'Clear guidance text'}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Eraser className="w-3 h-3" />
              <span>{isZh ? '清空' : 'Clear'}</span>
            </button>
          )}

          <span
            className={`text-[11px] font-mono tabular-nums ${
              customPrompt.length >= 360
                ? 'text-amber-600 dark:text-amber-400 font-semibold'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {customPrompt.length}/{AI_LAYOUT_PROMPT_MAX_LENGTH}
          </span>

          <button
            type="button"
            data-testid="btn-open-save-preset"
            onClick={() => openCreateEditor()}
            disabled={!canSaveCurrent}
            title={
              canSaveCurrent
                ? isZh
                  ? '將目前偏好保存為常用項目 (Ctrl/Cmd+S)'
                  : 'Save current guidance as a reusable preset (Ctrl/Cmd+S)'
                : isZh
                  ? '請先輸入排版偏好文字'
                  : 'Enter guidance text first'
            }
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-blue-200 dark:border-blue-800/80 bg-blue-50/80 dark:bg-blue-950/50 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 disabled:opacity-45 disabled:hover:bg-blue-50/80 dark:disabled:hover:bg-blue-950/50 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>{isZh ? '保存偏好' : 'Save Preset'}</span>
          </button>
        </div>
      </div>

      {/* Subtle Auto-Loaded Default Hint */}
      {startupHint && !feedback && (
        <div
          data-testid="ai-preset-startup-hint"
          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            <BookmarkCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate">{startupHint}</span>
          </span>
          <button
            type="button"
            onClick={onDismissStartupHint}
            aria-label={isZh ? '關閉提示' : 'Dismiss hint'}
            className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Inline Feedback Notice */}
      {feedback && (
        <div
          role="status"
          data-testid="ai-preset-feedback"
          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-[11px] ${
            feedback.tone === 'error'
              ? 'bg-red-50/90 dark:bg-red-950/40 border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-300'
              : feedback.tone === 'success'
                ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900/70 text-emerald-800 dark:text-emerald-200'
                : 'bg-blue-50/80 dark:bg-blue-950/35 border-blue-200 dark:border-blue-900/70 text-blue-800 dark:text-blue-200'
          }`}
        >
          <span className="truncate">{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={isZh ? '關閉訊息' : 'Dismiss message'}
            className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Main Prompt Textarea */}
      <textarea
        id="ai-layout-custom-prompt"
        rows={3}
        maxLength={AI_LAYOUT_PROMPT_MAX_LENGTH}
        value={customPrompt}
        disabled={disabled}
        onChange={(e) => {
          onDismissStartupHint();
          onChangeCustomPrompt(e.target.value);
        }}
        onKeyDown={handleTextareaKeyDown}
        placeholder={
          isZh
            ? '例如：把風控與失敗節點放在下方，主成功路徑拉成水平直線，補償節點對齊原任務正下方…'
            : 'e.g., Align the main happy path horizontally, place compensation tasks directly beneath each service task...'
        }
        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none disabled:opacity-60"
      />

      {/* Smart Dirty-State Action Bar */}
      {activePreset && dirty && !editor && (
        <div
          data-testid="ai-preset-dirty-bar"
          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/75 dark:bg-amber-950/30 text-[11px]"
        >
          <span className="text-amber-900 dark:text-amber-200 font-medium truncate">
            {isZh
              ? `已修改「${activePreset.name}」`
              : `Modified "${activePreset.name}"`}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="btn-update-active-preset"
              onClick={handleQuickUpdateActive}
              disabled={disabled || customPrompt.trim().length === 0}
              className="inline-flex items-center gap-1 h-6 px-2 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-200 font-semibold hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Save className="w-3 h-3" />
              <span>{isZh ? '更新原偏好' : 'Update'}</span>
            </button>
            <button
              type="button"
              data-testid="btn-save-as-new-preset"
              onClick={() =>
                openCreateEditor(
                  sanitizePresetName(
                    isZh
                      ? `${activePreset.name} (副本)`
                      : `${activePreset.name} (Copy)`
                  )
                )
              }
              disabled={disabled || customPrompt.trim().length === 0}
              className="inline-flex items-center gap-1 h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <span>{isZh ? '另存新偏好' : 'Save New'}</span>
            </button>
            <button
              type="button"
              data-testid="btn-revert-active-preset"
              onClick={handleRevertActive}
              disabled={disabled}
              className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{isZh ? '還原' : 'Revert'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Inline Save / Edit Drawer */}
      <AnimatePresence initial={false}>
        {editor && (
          <motion.form
            key="preset-editor-drawer"
            data-testid="ai-preset-editor"
            onSubmit={handleSaveEditor}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-lg border border-blue-200 dark:border-blue-800/80 bg-slate-50/90 dark:bg-slate-950/75 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {editor.mode === 'create'
                  ? isZh
                    ? '保存為常用排版偏好'
                    : 'Save as Reusable Preset'
                  : isZh
                    ? '編輯已保存偏好'
                    : 'Edit Saved Preset'}
              </span>
              <button
                type="button"
                onClick={() => setEditor(null)}
                aria-label={isZh ? '取消編輯' : 'Cancel editing'}
                className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="ai-preset-name-input"
                  className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                >
                  {isZh ? '偏好名稱' : 'Preset Name'}
                </label>
                <span className="text-[10px] font-mono tabular-nums text-slate-400">
                  {editor.name.length}/{AI_LAYOUT_PRESET_NAME_MAX_LENGTH}
                </span>
              </div>
              <input
                ref={nameInputRef}
                id="ai-preset-name-input"
                data-testid="input-preset-name"
                type="text"
                maxLength={AI_LAYOUT_PRESET_NAME_MAX_LENGTH}
                value={editor.name}
                onChange={(e) =>
                  setEditor({ ...editor, name: e.target.value, error: null })
                }
                placeholder={
                  isZh
                    ? '例如：補償對齊審計版、簡報 16:9 規範'
                    : 'e.g., Compensation Audit View, 16:9 Slide Layout'
                }
                className="w-full h-8 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {editor.mode === 'edit' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="ai-preset-prompt-edit"
                    className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    {isZh ? '偏好文字內容' : 'Guidance Text'}
                  </label>
                  <span className="text-[10px] font-mono tabular-nums text-slate-400">
                    {editor.prompt.length}/{AI_LAYOUT_PROMPT_MAX_LENGTH}
                  </span>
                </div>
                <textarea
                  id="ai-preset-prompt-edit"
                  data-testid="input-preset-prompt-edit"
                  rows={2}
                  maxLength={AI_LAYOUT_PROMPT_MAX_LENGTH}
                  value={editor.prompt}
                  onChange={(e) =>
                    setEditor({ ...editor, prompt: e.target.value, error: null })
                  }
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
                />
              </div>
            )}

            {/* Optional Strategy & Model Binding + Default Toggle */}
            <div className="space-y-1.5 pt-0.5 text-[11px] text-slate-700 dark:text-slate-300">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none min-w-0">
                  <input
                    type="checkbox"
                    data-testid="checkbox-bind-style"
                    checked={editor.bindStyle}
                    onChange={(e) =>
                      setEditor({ ...editor, bindStyle: e.target.checked })
                    }
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                  />
                  <span className="truncate">
                    {isZh ? '一併綁定排版策略' : 'Bind layout strategy'}
                  </span>
                </label>
                {editor.bindStyle ? (
                  <select
                    aria-label={isZh ? '綁定排版策略' : 'Bound layout strategy'}
                    value={editor.boundStyle}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        boundStyle: e.target.value as AiLayoutStyle,
                      })
                    }
                    className="h-6 px-1.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                  >
                    {AI_LAYOUT_STYLES.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {isZh ? opt.labelZh : opt.labelEn}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                    {getStyleLabel(editor.boundStyle, locale)}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none min-w-0">
                  <input
                    type="checkbox"
                    data-testid="checkbox-bind-model"
                    checked={editor.bindModel}
                    onChange={(e) =>
                      setEditor({ ...editor, bindModel: e.target.checked })
                    }
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                  />
                  <span className="truncate">
                    {isZh ? '一併綁定 MiniMax 模型' : 'Bind MiniMax model'}
                  </span>
                </label>
                {editor.bindModel ? (
                  <select
                    aria-label={isZh ? '綁定 MiniMax 模型' : 'Bound MiniMax model'}
                    value={editor.boundModel}
                    onChange={(e) =>
                      setEditor({ ...editor, boundModel: e.target.value })
                    }
                    className="h-6 px-1.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 max-w-[175px]"
                  >
                    {MINIMAX_MODEL_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {getShortModelLabel(opt.id)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate">
                    {getShortModelLabel(editor.boundModel)}
                  </span>
                )}
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="checkbox-set-default"
                  checked={editor.setAsDefault}
                  onChange={(e) =>
                    setEditor({ ...editor, setAsDefault: e.target.checked })
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  {isZh
                    ? '設為預設偏好（下次開啟視窗自動載入）'
                    : 'Set as default (auto-load next time)'}
                </span>
              </label>
            </div>

            {editor.error && (
              <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                {editor.error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="h-7 px-2.5 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="submit"
                data-testid="btn-confirm-save-preset"
                className="inline-flex items-center gap-1 h-7 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {editor.mode === 'create'
                    ? isZh
                      ? '儲存偏好'
                      : 'Save Preset'
                    : isZh
                      ? '儲存變更'
                      : 'Save Changes'}
                </span>
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Recall Shelf Header: Segmented Tabs + Import/Export */}
      <div className="pt-1 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label={isZh ? '排版偏好來源' : 'Layout guidance presets'}
          className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70"
        >
          <button
            type="button"
            role="tab"
            data-testid="tab-saved-presets"
            aria-selected={shelfTab === 'saved'}
            onClick={() => setShelfTab('saved')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              shelfTab === 'saved'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {isZh ? '我的偏好' : 'My Presets'}{' '}
            <span className="font-mono tabular-nums text-[10px] opacity-75">
              ({store.presets.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="tab-builtin-prompts"
            aria-selected={shelfTab === 'builtin'}
            onClick={() => setShelfTab('builtin')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              shelfTab === 'builtin'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {isZh ? '內建範例' : 'Examples'}{' '}
            <span className="font-mono tabular-nums text-[10px] opacity-75">
              ({AI_LAYOUT_QUICK_PROMPTS.length})
            </span>
          </button>
        </div>

        {shelfTab === 'saved' && (
          <div className="flex items-center gap-1 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="hidden"
              aria-hidden="true"
            />
            <button
              type="button"
              data-testid="btn-import-presets"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
              title={
                isZh
                  ? '從 JSON 檔案匯入排版偏好（自動合併去重）'
                  : 'Import layout presets from JSON (merges & deduplicates)'
              }
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3 h-3" />
              <span>{isZh ? '匯入' : 'Import'}</span>
            </button>
            <button
              type="button"
              data-testid="btn-export-presets"
              onClick={handleExportJson}
              disabled={disabled || store.presets.length === 0}
              title={
                isZh
                  ? '將已保存偏好匯出為 JSON 備份與分享'
                  : 'Export saved presets as JSON for backup or sharing'
              }
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3" />
              <span>{isZh ? '匯出' : 'Export'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Undo Delete Bar */}
      {pendingUndo && shelfTab === 'saved' && (
        <div
          role="status"
          data-testid="ai-preset-undo-bar"
          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 text-[11px] text-slate-700 dark:text-slate-200"
        >
          <span className="truncate">
            {isZh
              ? `已刪除「${pendingUndo.preset.name}」`
              : `Deleted "${pendingUndo.preset.name}"`}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="btn-undo-delete-preset"
              onClick={handleUndoDelete}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{isZh ? '復原' : 'Undo'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPendingUndo(null)}
              aria-label={isZh ? '關閉復原提示' : 'Dismiss undo bar'}
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Tab Content: My Saved Presets */}
      {shelfTab === 'saved' ? (
        <div className="space-y-1.5">
          {store.presets.length >= 5 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="input-search-presets"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isZh ? '搜尋已保存偏好名稱或內容…' : 'Search saved presets…'
                }
                className="w-full h-7 pl-8 pr-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={isZh ? '清除搜尋' : 'Clear search'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {store.presets.length === 0 ? (
            <div
              data-testid="ai-presets-empty"
              className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30 px-3 py-3.5 text-center space-y-2"
            >
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                {isZh
                  ? '尚未保存任何自訂偏好。於上方輸入排版規則後點擊「保存偏好」，即可在此一鍵取用或設為預設。'
                  : 'No saved presets yet. Enter layout guidance above and click "Save Preset" to reuse it anytime.'}
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setShelfTab('builtin')}
                  className="h-6 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isZh ? '瀏覽內建範例' : 'Browse Examples'}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled}
                  className="inline-flex items-center gap-1 h-6 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3 h-3" />
                  <span>{isZh ? '匯入 JSON' : 'Import JSON'}</span>
                </button>
              </div>
            </div>
          ) : filteredPresets.length === 0 ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 px-3 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
              {isZh
                ? `找不到符合「${searchQuery}」的偏好項目`
                : `No presets matching "${searchQuery}"`}
            </div>
          ) : (
            <div
              data-testid="ai-saved-presets-list"
              className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900/60"
            >
              {filteredPresets.map((preset) => {
                const isDefault = store.defaultPresetId === preset.id;
                const isActive = activePresetId === preset.id;

                const metadataParts: string[] = [];
                if (preset.boundStyle) {
                  metadataParts.push(getStyleLabel(preset.boundStyle, locale));
                }
                if (preset.boundModel) {
                  metadataParts.push(getShortModelLabel(preset.boundModel));
                }

                return (
                  <div
                    key={preset.id}
                    data-testid={`saved-preset-row-${preset.id}`}
                    className={`group flex items-start justify-between gap-2 px-2.5 py-2 transition-colors ${
                      isActive
                        ? 'bg-blue-50/65 dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      disabled={disabled}
                      className="flex-1 min-w-0 text-left space-y-0.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isActive && (
                          <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        )}
                        <span
                          className={`text-xs font-semibold truncate ${
                            isActive
                              ? 'text-blue-700 dark:text-blue-300'
                              : 'text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {preset.name}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {preset.prompt}
                      </p>

                      {(isDefault || metadataParts.length > 0) && (
                        <div className="flex items-center flex-wrap gap-x-1.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                          {isDefault && (
                            <span className="inline-flex items-center gap-0.5 font-medium text-amber-700 dark:text-amber-400">
                              <Star className="w-2.5 h-2.5 fill-current" />
                              <span>{isZh ? '預設' : 'Default'}</span>
                            </span>
                          )}
                          {isDefault && metadataParts.length > 0 && (
                            <span aria-hidden="true">·</span>
                          )}
                          {metadataParts.map((part, idx) => (
                            <React.Fragment key={part}>
                              {idx > 0 && <span aria-hidden="true">·</span>}
                              <span className="truncate">{part}</span>
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                      <button
                        type="button"
                        data-testid={`btn-default-preset-${preset.id}`}
                        aria-pressed={isDefault}
                        aria-label={
                          isDefault
                            ? isZh
                              ? `取消「${preset.name}」的預設`
                              : `Unset "${preset.name}" as default`
                            : isZh
                              ? `將「${preset.name}」設為預設`
                              : `Set "${preset.name}" as default`
                        }
                        title={
                          isDefault
                            ? isZh
                              ? '取消預設偏好'
                              : 'Unset default'
                            : isZh
                              ? '設為預設偏好（下次開啟自動載入）'
                              : 'Set as default on open'
                        }
                        onClick={() => handleToggleDefault(preset)}
                        disabled={disabled}
                        className={`w-6 h-6 rounded flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                          isDefault
                            ? 'text-amber-500 hover:bg-amber-100/70 dark:hover:bg-amber-950/60'
                            : 'text-slate-400 hover:text-amber-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${isDefault ? 'fill-current' : ''}`}
                        />
                      </button>

                      <button
                        type="button"
                        data-testid={`btn-edit-preset-${preset.id}`}
                        aria-label={
                          isZh ? `編輯「${preset.name}」` : `Edit "${preset.name}"`
                        }
                        title={isZh ? '編輯偏好' : 'Edit preset'}
                        onClick={() => openEditEditor(preset)}
                        disabled={disabled}
                        className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        data-testid={`btn-delete-preset-${preset.id}`}
                        aria-label={
                          isZh ? `刪除「${preset.name}」` : `Delete "${preset.name}"`
                        }
                        title={isZh ? '刪除偏好' : 'Delete preset'}
                        onClick={() => handleDeletePreset(preset)}
                        disabled={disabled}
                        className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Tab Content: Built-in Quick Prompt Examples (Click to Apply, + to Append) */
        <div
          data-testid="ai-builtin-prompts-list"
          className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900/60"
        >
          {AI_LAYOUT_QUICK_PROMPTS.map((item) => {
            const text = isZh ? item.zh : item.en;
            const isExactMatch = customPrompt.trim() === text;
            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 transition-colors ${
                  isExactMatch
                    ? 'bg-blue-50/60 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleApplyBuiltIn(text)}
                  disabled={disabled}
                  title={isZh ? '套用此範例' : 'Use this example'}
                  className="flex-1 min-w-0 text-left text-[11px] leading-snug text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {text}
                </button>
                <button
                  type="button"
                  data-testid={`btn-append-builtin-${item.id}`}
                  onClick={() => handleAppendBuiltIn(text)}
                  disabled={disabled}
                  aria-label={
                    isZh ? `附加「${text}」至目前偏好` : `Append "${text}"`
                  }
                  title={
                    isZh
                      ? '附加至目前偏好（可組合多條規則後保存）'
                      : 'Append to current guidance'
                  }
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
