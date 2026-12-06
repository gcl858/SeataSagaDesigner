import { extractZipArchive } from '@/lib/saga/zipBuilder';
import { withBasePath } from '@/lib/basePath';
import type { SkippedProjectFile, VirtualProjectFile } from './types';

const ALLOWED_EXTENSIONS = new Set([
  '.yaml',
  '.yml',
  '.json',
  '.js',
  '.cjs',
  '.mjs',
  '.java',
  '.sql',
  '.md',
  '.txt',
  '.csv',
]);

const MAX_PROJECT_FILES = 300;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function isAllowedTextFile(path: string): boolean {
  const lower = path.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return false;
  return ALLOWED_EXTENSIONS.has(lower.slice(dot));
}

export interface BuiltinExampleSummary {
  id: string;
  name: string;
  version: string;
  domain: string;
  fileCount: number;
  bundleUrl?: string;
}

/**
 * List available built-in feature examples (prefers live Next.js API, falls back to static `public/examples/features-index.json`).
 */
export async function listBuiltinProjectExamples(): Promise<BuiltinExampleSummary[]> {
  const isStatic = process.env.NEXT_PUBLIC_IS_STATIC_EXPORT === 'true';
  if (!isStatic) {
    try {
      const res = await fetch(withBasePath('/api/project-sim/examples'), { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { examples?: BuiltinExampleSummary[] };
        if (Array.isArray(data.examples) && data.examples.length > 0) {
          return data.examples;
        }
      }
    } catch {
      // Fallback to static bundle
    }
  }

  try {
    const res = await fetch(withBasePath('/examples/features-index.json'), { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { examples?: BuiltinExampleSummary[] };
      if (Array.isArray(data.examples)) return data.examples;
    }
  } catch {
    // Ignore
  }

  return [
    {
      id: 'omni-cash-transaction',
      name: '信用卡臨櫃現金繳款（Seata Saga 原生補償）',
      version: '1.0.0',
      domain: 'financial-repayment',
      fileCount: 23,
      bundleUrl: '/examples/omni-cash-transaction.bundle.json',
    },
  ];
}

/**
 * Load all virtual project files for a built-in example feature.
 */
export async function fetchBuiltinProjectExample(
  exampleId: string
): Promise<{ id: string; files: VirtualProjectFile[] }> {
  const isStatic = process.env.NEXT_PUBLIC_IS_STATIC_EXPORT === 'true';
  if (!isStatic) {
    try {
      const res = await fetch(
        withBasePath(`/api/project-sim/examples?id=${encodeURIComponent(exampleId)}`),
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = (await res.json()) as { id: string; files: VirtualProjectFile[] };
        if (Array.isArray(data.files) && data.files.length > 0) {
          return data;
        }
      }
    } catch {
      // Fallback to static bundle
    }
  }

  const staticRes = await fetch(
    withBasePath(`/examples/${encodeURIComponent(exampleId)}.bundle.json`),
    { cache: 'no-store' }
  );
  if (!staticRes.ok) {
    throw new Error(`無法載入範例專案 '${exampleId}' (HTTP ${staticRes.status})`);
  }
  const data = (await staticRes.json()) as { id: string; files: VirtualProjectFile[] };
  return { id: data.id || exampleId, files: data.files || [] };
}

/**
 * Read project files from a browser `<input type="file" webkitdirectory>` or `.zip` file list.
 */
export async function readProjectFilesFromFileList(
  fileList: File[]
): Promise<{ label: string; files: VirtualProjectFile[]; skippedFiles: SkippedProjectFile[] }> {
  if (fileList.length === 1 && fileList[0].name.toLowerCase().endsWith('.zip')) {
    const zipFile = fileList[0];
    const buffer = await zipFile.arrayBuffer();
    const extracted = await extractZipArchive(new Uint8Array(buffer));
    const files: VirtualProjectFile[] = [];
    const skippedFiles: SkippedProjectFile[] = [];
    for (const entry of extracted) {
      if (files.length >= MAX_PROJECT_FILES) {
        skippedFiles.push({ path: entry.path, reason: 'file-limit' });
        continue;
      }
      if (!isAllowedTextFile(entry.path)) {
        skippedFiles.push({ path: entry.path, reason: 'unsupported-extension' });
        continue;
      }
      files.push({ path: entry.path, content: entry.content });
    }
    return {
      label: zipFile.name.replace(/\.zip$/i, ''),
      files,
      skippedFiles,
    };
  }

  const files: VirtualProjectFile[] = [];
  const skippedFiles: SkippedProjectFile[] = [];
  let rootLabel = 'local-project';

  for (const file of fileList) {
    const relPath =
      ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(
        /\\/g,
        '/'
      );
    if (relPath.split('/').some((seg) => seg.startsWith('.') || seg === 'node_modules')) {
      continue;
    }
    if (files.length >= MAX_PROJECT_FILES) {
      skippedFiles.push({ path: relPath, reason: 'file-limit' });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      skippedFiles.push({ path: relPath, reason: 'too-large' });
      continue;
    }
    if (!isAllowedTextFile(relPath)) {
      skippedFiles.push({ path: relPath, reason: 'unsupported-extension' });
      continue;
    }
    if (rootLabel === 'local-project' && relPath.includes('/')) {
      rootLabel = relPath.split('/')[0];
    }
    const content = await file.text();
    files.push({ path: relPath, content });
  }

  return { label: rootLabel, files, skippedFiles };
}

/**
 * Check whether `window.showDirectoryPicker` can be invoked in the current browsing context.
 * Chromium exposes `showDirectoryPicker` on `window` inside cross-origin iframes, but calling it
 * throws `SecurityError: Cross origin sub frames aren't allowed to show a file picker.`
 */
export function canUseShowDirectoryPicker(): boolean {
  if (typeof window === 'undefined' || !('showDirectoryPicker' in window)) {
    return false;
  }
  try {
    if (window.self !== window.top) {
      const ancestors = window.location.ancestorOrigins;
      if (ancestors && ancestors.length > 0) {
        for (let i = 0; i < ancestors.length; i++) {
          if (ancestors[i] !== window.location.origin) {
            return false;
          }
        }
      }
      if (window.top?.location.origin !== window.location.origin) {
        return false;
      }
    }
  } catch {
    // Accessing window.top.location.origin throws SecurityError in cross-origin / sandboxed iframes
    return false;
  }
  return true;
}

/**
 * Identify SecurityError / cross-origin iframe failures thrown by `window.showDirectoryPicker`.
 */
export function isDirectoryPickerSecurityError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  const message = (err as { message?: string }).message ?? '';
  return (
    name === 'SecurityError' ||
    /cross[- ]origin|sub ?frames? aren't allowed|showDirectoryPicker/i.test(message)
  );
}

/**
 * Recursively read a local folder via the modern File System Access API (`window.showDirectoryPicker`),
 * returning null if the user cancels or if the browsing context cannot show a File System Access picker.
 */
export async function pickDirectoryWithFsAccess(): Promise<{
  label: string;
  files: VirtualProjectFile[];
  skippedFiles: SkippedProjectFile[];
} | null> {
  if (!canUseShowDirectoryPicker()) {
    return null;
  }

  try {
    const dirHandle = await (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'read' }) => Promise<any>;
      }
    ).showDirectoryPicker({ mode: 'read' });

    const files: VirtualProjectFile[] = [];
    const skippedFiles: SkippedProjectFile[] = [];
    const walk = async (handle: any, prefix: string) => {
      for await (const [name, entry] of handle.entries()) {
        if (name.startsWith('.') || name === 'node_modules') continue;
        const rel = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === 'directory') {
          await walk(entry, rel);
        } else if (entry.kind === 'file') {
          if (files.length >= MAX_PROJECT_FILES) {
            skippedFiles.push({ path: rel, reason: 'file-limit' });
            continue;
          }
          if (!isAllowedTextFile(rel)) {
            skippedFiles.push({ path: rel, reason: 'unsupported-extension' });
            continue;
          }
          const f: File = await entry.getFile();
          if (f.size > MAX_FILE_BYTES) {
            skippedFiles.push({ path: rel, reason: 'too-large' });
          } else {
            files.push({ path: rel, content: await f.text() });
          }
        }
      }
    };

    await walk(dirHandle, '');
    return { label: String(dirHandle.name || 'local-project'), files, skippedFiles };
  } catch (err: any) {
    if (err?.name === 'AbortError') return null;
    throw err;
  }
}

/**
 * Read dropped folder(s) or `.zip` archive from a DragEvent's DataTransfer.
 */
export async function readProjectFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<{ label: string; files: VirtualProjectFile[]; skippedFiles: SkippedProjectFile[] }> {
  const items = Array.from(dataTransfer.items ?? []);
  const entries = items
    .map((item) =>
      typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    )
    .filter((e): e is FileSystemEntry => Boolean(e));

  const hasDirectory = entries.some((e) => e.isDirectory);
  if (!hasDirectory) {
    return readProjectFilesFromFileList(Array.from(dataTransfer.files ?? []));
  }

  const files: VirtualProjectFile[] = [];
  const skippedFiles: SkippedProjectFile[] = [];
  let label = entries.find((e) => e.isDirectory)?.name || 'dropped-project';

  const readFileEntry = (fileEntry: FileSystemFileEntry): Promise<File> =>
    new Promise((resolve, reject) => fileEntry.file(resolve, reject));

  const readDirEntries = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> =>
    new Promise((resolve, reject) => reader.readEntries(resolve, reject));

  const walkEntry = async (entry: FileSystemEntry, prefix: string) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      while (true) {
        const batch = await readDirEntries(reader);
        if (batch.length === 0) break;
        for (const child of batch) {
          await walkEntry(child, rel);
        }
      }
    } else if (entry.isFile) {
      if (files.length >= MAX_PROJECT_FILES) {
        skippedFiles.push({ path: rel, reason: 'file-limit' });
        return;
      }
      if (!isAllowedTextFile(rel)) {
        skippedFiles.push({ path: rel, reason: 'unsupported-extension' });
        return;
      }
      const file = await readFileEntry(entry as FileSystemFileEntry);
      if (file.size > MAX_FILE_BYTES) {
        skippedFiles.push({ path: rel, reason: 'too-large' });
      } else {
        files.push({ path: rel, content: await file.text() });
      }
    }
  };

  for (const entry of entries) {
    await walkEntry(entry, '');
  }

  return { label, files, skippedFiles };
}
