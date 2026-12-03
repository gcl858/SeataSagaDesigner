import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { loadConfig } from './config';
import { computeLineDiff } from './diff';
import { ensureRuntimeSubdir, readJsonFile, writeFileAtomic, writeJsonAtomic } from './storage';
import type { DiffLine, FileReadResult, SearchMatch, TrashItem, WorkspaceEntry } from './types';

const execFileAsync = promisify(execFile);

const TEXT_READ_LIMIT = 2 * 1024 * 1024; // 2 MB full editable limit
const CHUNK_PAGE_SIZE = 128 * 1024; // 128 KB window for huge files

const IGNORED_DIRS = new Set(['node_modules', '.next', '.git', 'target', 'dist', '.playwright-cli']);

const SENSITIVE_FILE_RE = /(^\.env(\..+)?$|\.(pem|key|p12|pfx|jks|keystore)$|id_rsa|id_ed25519|credentials\.json|secrets?\.)/i;

export class SandboxError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 403,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'SandboxError';
  }
}

function getCanonicalRoot(customRoot?: string): string {
  const cfg = loadConfig();
  return fs.realpathSync(customRoot || cfg.workspace.root);
}

/**
 * Strict anti-symlink-escape path resolver.
 * Works for both existing files/directories and not-yet-created target paths.
 */
export function resolveSandboxPath(
  relPath: string,
  options?: { root?: string; mustExist?: boolean }
): { absPath: string; relPath: string; canonicalRoot: string } {
  if (typeof relPath !== 'string' || relPath.includes('\0')) {
    throw new SandboxError('INVALID_PATH', '路徑包含非法空字元或格式不正確', 400);
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(relPath);
  } catch {
    decoded = relPath;
  }

  if (decoded.includes('\0')) {
    throw new SandboxError('INVALID_PATH', '路徑包含非法編碼字元', 400);
  }

  const canonicalRoot = getCanonicalRoot(options?.root);
  const cleaned = decoded.replace(/^\/+/, '');
  const candidate = path.resolve(canonicalRoot, cleaned);

  // First static lexical boundary check
  if (candidate !== canonicalRoot && !candidate.startsWith(canonicalRoot + path.sep)) {
    throw new SandboxError('PATH_TRAVERSAL', '禁止存取工作區根目錄以外的路徑', 403);
  }

  // Realpath check to prevent symlink escape
  if (fs.existsSync(candidate)) {
    const realTarget = fs.realpathSync(candidate);
    if (realTarget !== canonicalRoot && !realTarget.startsWith(canonicalRoot + path.sep)) {
      throw new SandboxError('SYMLINK_ESCAPE', '偵測到符號連結指向工作區外部，已拒絕存取', 403);
    }
    return {
      absPath: realTarget,
      relPath: path.relative(canonicalRoot, realTarget).split(path.sep).join('/'),
      canonicalRoot,
    };
  }

  if (options?.mustExist) {
    throw new SandboxError('NOT_FOUND', `找不到目標路徑：${cleaned || '/'}`, 404);
  }

  // Walk upward to verify nearest existing ancestor via realpathSync
  let probe = path.dirname(candidate);
  while (probe && probe !== path.dirname(probe)) {
    if (fs.existsSync(probe)) {
      const realAncestor = fs.realpathSync(probe);
      if (realAncestor !== canonicalRoot && !realAncestor.startsWith(canonicalRoot + path.sep)) {
        throw new SandboxError('SYMLINK_ESCAPE', '父目錄符號連結指向工作區外部，已拒絕操作', 403);
      }
      const tail = path.relative(probe, candidate);
      const safeAbs = path.resolve(realAncestor, tail);
      if (safeAbs !== canonicalRoot && !safeAbs.startsWith(canonicalRoot + path.sep)) {
        throw new SandboxError('PATH_TRAVERSAL', '計算後之目標路徑超出工作區範圍', 403);
      }
      return {
        absPath: safeAbs,
        relPath: path.relative(canonicalRoot, safeAbs).split(path.sep).join('/'),
        canonicalRoot,
      };
    }
    probe = path.dirname(probe);
  }

  throw new SandboxError('PATH_TRAVERSAL', '無法驗證目標路徑的合法父目錄', 403);
}

export function isProtectedWritePath(relPath: string, patterns?: string[]): boolean {
  const cfg = loadConfig();
  const list = patterns ?? cfg.workspace.protectedWritePaths;
  const norm = relPath.replace(/^\/+/, '').split(path.sep).join('/');
  for (const pat of list) {
    const clean = pat.replace(/\/\*\*$/, '');
    if (norm === clean || norm.startsWith(clean + '/')) {
      return true;
    }
  }
  return false;
}

function assertWritable(relPath: string): void {
  const cfg = loadConfig();
  if (cfg.security.filesMode === 'ro') {
    throw new SandboxError('READONLY_MODE', '工作區目前為唯讀模式 (filesMode=ro)，無法執行寫入或修改', 403);
  }
  if (isProtectedWritePath(relPath)) {
    throw new SandboxError('PROTECTED_PATH', `路徑 ${relPath} 屬於受保護系統目錄，禁止修改或刪除`, 403);
  }
}

export function computeFileEtag(stat: fs.Stats, contentSample?: Buffer): string {
  const h = crypto.createHash('sha256');
  h.update(`${stat.size}:${Math.trunc(stat.mtimeMs)}`);
  if (contentSample) {
    h.update(contentSample.subarray(0, 65536));
  }
  return `sha256:${h.digest('hex').slice(0, 24)}`;
}

function detectMimeType(filename: string, isBinary: boolean): string {
  const ext = path.extname(filename).toLowerCase();
  const map: Record<string, string> = {
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.ts': 'text/typescript',
    '.tsx': 'text/typescript',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.yml': 'text/yaml',
    '.yaml': 'text/yaml',
    '.csv': 'text/csv',
    '.xml': 'application/xml',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
    '.jar': 'application/java-archive',
    '.gz': 'application/gzip',
    '.tar': 'application/x-tar',
    '.mp4': 'video/mp4',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
  };
  return map[ext] || (isBinary ? 'application/octet-stream' : 'text/plain');
}

function formatHexPreview(buf: Buffer): string {
  const slice = buf.subarray(0, 4096);
  const lines: string[] = [];
  for (let i = 0; i < slice.length; i += 16) {
    const chunk = slice.subarray(i, i + 16);
    const offset = i.toString(16).padStart(8, '0');
    const hex = Array.from(chunk)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')
      .padEnd(47, ' ');
    const ascii = Array.from(chunk)
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    lines.push(`${offset}  ${hex}  |${ascii}|`);
  }
  return lines.join('\n');
}

async function getGitStatusMap(canonicalRoot: string): Promise<Map<string, WorkspaceEntry['gitStatus']>> {
  const map = new Map<string, WorkspaceEntry['gitStatus']>();
  if (!fs.existsSync(path.join(canonicalRoot, '.git'))) return map;
  try {
    const { stdout } = await execFileAsync('git', ['status', '--porcelain', '-uall'], {
      cwd: canonicalRoot,
      timeout: 3000,
      maxBuffer: 2 * 1024 * 1024,
    });
    for (const line of stdout.split('\n')) {
      if (line.length < 4) continue;
      const xy = line.slice(0, 2);
      const file = line.slice(3).trim().replace(/^"|"$/g, '');
      if (xy === '??') map.set(file, '?');
      else if (xy.includes('D')) map.set(file, 'D');
      else if (xy.includes('A')) map.set(file, 'A');
      else if (xy.includes('R')) map.set(file, 'R');
      else map.set(file, 'M');
    }
  } catch {
    // ignore git unavailable
  }
  return map;
}

export async function listDirectory(
  relDir = '',
  options?: { showHidden?: boolean; showIgnored?: boolean }
): Promise<{ path: string; entries: WorkspaceEntry[]; hasGit: boolean; filesMode: 'rw' | 'ro' }> {
  const { absPath, relPath, canonicalRoot } = resolveSandboxPath(relDir, { mustExist: true });
  const stat = fs.statSync(absPath);
  if (!stat.isDirectory()) {
    throw new SandboxError('NOT_DIRECTORY', '指定路徑不是目錄', 400);
  }

  const showHidden = options?.showHidden ?? true;
  const showIgnored = options?.showIgnored ?? true;
  const gitMap = await getGitStatusMap(canonicalRoot);
  const dirents = fs.readdirSync(absPath, { withFileTypes: true });
  const entries: WorkspaceEntry[] = [];

  for (const dirent of dirents) {
    const name = dirent.name;
    const isHidden = name.startsWith('.');
    const isIgnored = IGNORED_DIRS.has(name);
    if (!showHidden && isHidden) continue;
    if (!showIgnored && isIgnored) continue;

    const full = path.join(absPath, name);
    const entryRel = relPath ? `${relPath}/${name}` : name;
    try {
      const lstat = fs.lstatSync(full);
      const type: WorkspaceEntry['type'] = lstat.isSymbolicLink()
        ? 'symlink'
        : lstat.isDirectory()
          ? 'directory'
          : 'file';

      entries.push({
        name,
        path: entryRel,
        type,
        size: lstat.size,
        mtimeIso: lstat.mtime.toISOString(),
        mode: (lstat.mode & 0o777).toString(8).padStart(3, '0'),
        gitStatus: gitMap.get(entryRel),
        isHidden,
        isIgnored,
        isProtected: isProtectedWritePath(entryRel),
        extension: type === 'file' ? path.extname(name).toLowerCase() : '',
      });
    } catch {
      // skip unreadable entries
    }
  }

  entries.sort((a, b) => {
    if (a.type === 'directory' && b.type !== 'directory') return -1;
    if (a.type !== 'directory' && b.type === 'directory') return 1;
    return a.name.localeCompare(b.name);
  });

  const cfg = loadConfig();
  return {
    path: relPath,
    entries,
    hasGit: fs.existsSync(path.join(canonicalRoot, '.git')),
    filesMode: cfg.security.filesMode,
  };
}

export async function readWorkspaceFile(
  relFile: string,
  options?: { offset?: number; length?: number }
): Promise<FileReadResult> {
  const { absPath, relPath } = resolveSandboxPath(relFile, { mustExist: true });
  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    throw new SandboxError('NOT_FILE', '目標不是一般檔案', 400);
  }

  const name = path.basename(absPath);
  const ext = path.extname(name).toLowerCase();
  const isLarge = stat.size > TEXT_READ_LIMIT;
  const offset = Math.max(0, Math.min(options?.offset ?? 0, stat.size));
  const chunkSize = isLarge ? Math.min(options?.length ?? CHUNK_PAGE_SIZE, 256 * 1024) : stat.size;

  const fd = fs.openSync(absPath, 'r');
  let buf: Buffer;
  try {
    buf = Buffer.alloc(Math.max(0, Math.min(chunkSize, stat.size - offset)));
    if (buf.length > 0) {
      fs.readSync(fd, buf, 0, buf.length, offset);
    }
  } finally {
    fs.closeSync(fd);
  }

  // Binary detection via null bytes in first 8 KB
  const probeLen = Math.min(buf.length, 8192);
  let nullBytes = 0;
  for (let i = 0; i < probeLen; i++) {
    if (buf[i] === 0) nullBytes++;
  }
  const isBinary =
    nullBytes > 0 || ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.zip', '.jar', '.gz', '.tar', '.mp4', '.mp3'].includes(ext);

  const mimeType = detectMimeType(name, isBinary);
  const etag = computeFileEtag(stat, buf);

  let archiveEntries: Array<{ name: string; size: number }> | undefined;
  let sha256: string | undefined;

  if (['.zip', '.jar', '.whl'].includes(ext)) {
    try {
      const { stdout } = await execFileAsync('unzip', ['-l', absPath], { timeout: 4000 });
      archiveEntries = stdout
        .split('\n')
        .slice(3, -2)
        .map((l) => {
          const m = l.trim().match(/^(\d+)\s+\S+\s+\S+\s+(.*)$/);
          return m ? { size: Number(m[1]), name: m[2] } : null;
        })
        .filter((x): x is { name: string; size: number } => Boolean(x))
        .slice(0, 200);
    } catch {
      archiveEntries = [];
    }
    if (stat.size <= 50 * 1024 * 1024) {
      sha256 = crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
    }
  }

  let content = '';
  let lineEnding: FileReadResult['lineEnding'] = 'LF';
  let totalLines = 0;
  let hexPreview: string | undefined;

  if (isBinary) {
    hexPreview = formatHexPreview(buf);
  } else {
    content = buf.toString('utf8');
    const hasCrlf = content.includes('\r\n');
    const hasLfOnly = content.replace(/\r\n/g, '').includes('\n');
    lineEnding = hasCrlf && hasLfOnly ? 'MIXED' : hasCrlf ? 'CRLF' : 'LF';
    totalLines = content === '' ? 0 : content.split('\n').length;
  }

  return {
    path: relPath,
    name,
    size: stat.size,
    mtimeIso: stat.mtime.toISOString(),
    etag,
    isBinary,
    isTruncated: isLarge,
    isSensitive: SENSITIVE_FILE_RE.test(name),
    isProtected: isProtectedWritePath(relPath),
    lineEnding,
    totalLines,
    offset,
    chunkSize: buf.length,
    content,
    hexPreview,
    mimeType,
    archiveEntries,
    sha256,
  };
}

export function writeWorkspaceFile(options: {
  path: string;
  content: string;
  expectedEtag?: string;
  force?: boolean;
}): {
  ok: true;
  etag: string;
  size: number;
  mtimeIso: string;
} | {
  ok: false;
  conflict: true;
  currentEtag: string;
  mtimeIso: string;
  serverContent: string;
  diff: DiffLine[];
} {
  const { absPath, relPath } = resolveSandboxPath(options.path);
  assertWritable(relPath);

  if (fs.existsSync(absPath)) {
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) {
      throw new SandboxError('NOT_FILE', '目標已存在且不是檔案', 400);
    }
    const existingBuf = fs.readFileSync(absPath);
    const currentEtag = computeFileEtag(stat, existingBuf);

    if (options.expectedEtag && !options.force && options.expectedEtag !== currentEtag) {
      const serverContent = existingBuf.toString('utf8');
      return {
        ok: false,
        conflict: true,
        currentEtag,
        mtimeIso: stat.mtime.toISOString(),
        serverContent,
        diff: computeLineDiff(serverContent, options.content),
      };
    }
  }

  const nextBuf = Buffer.from(options.content, 'utf8');
  writeFileAtomic(absPath, nextBuf);
  const newStat = fs.statSync(absPath);
  return {
    ok: true,
    etag: computeFileEtag(newStat, nextBuf),
    size: newStat.size,
    mtimeIso: newStat.mtime.toISOString(),
  };
}

export function createWorkspaceDir(relDir: string): { path: string } {
  const { absPath, relPath } = resolveSandboxPath(relDir);
  assertWritable(relPath);
  if (fs.existsSync(absPath)) {
    throw new SandboxError('ALREADY_EXISTS', '目錄或檔案已存在', 409);
  }
  fs.mkdirSync(absPath, { recursive: true });
  return { path: relPath };
}

export function createWorkspaceFile(relFile: string, initialContent = ''): { path: string; etag: string } {
  const { absPath, relPath } = resolveSandboxPath(relFile);
  assertWritable(relPath);
  if (fs.existsSync(absPath)) {
    throw new SandboxError('ALREADY_EXISTS', '目標檔案已存在', 409);
  }
  const buf = Buffer.from(initialContent, 'utf8');
  writeFileAtomic(absPath, buf);
  const stat = fs.statSync(absPath);
  return { path: relPath, etag: computeFileEtag(stat, buf) };
}

export function renameWorkspaceEntry(fromRel: string, toRel: string): { from: string; to: string } {
  const src = resolveSandboxPath(fromRel, { mustExist: true });
  const dst = resolveSandboxPath(toRel);
  assertWritable(src.relPath);
  assertWritable(dst.relPath);
  if (fs.existsSync(dst.absPath)) {
    throw new SandboxError('ALREADY_EXISTS', '目標名稱已存在', 409);
  }
  fs.mkdirSync(path.dirname(dst.absPath), { recursive: true });
  fs.renameSync(src.absPath, dst.absPath);
  return { from: src.relPath, to: dst.relPath };
}

export function copyWorkspaceEntry(fromRel: string, toRel: string): { from: string; to: string } {
  const src = resolveSandboxPath(fromRel, { mustExist: true });
  const dst = resolveSandboxPath(toRel);
  assertWritable(dst.relPath);
  if (fs.existsSync(dst.absPath)) {
    throw new SandboxError('ALREADY_EXISTS', '目標路徑已存在', 409);
  }
  fs.cpSync(src.absPath, dst.absPath, { recursive: true });
  return { from: src.relPath, to: dst.relPath };
}

// Soft Trash / Recycle Bin
function getTrashDir(): string {
  return ensureRuntimeSubdir('trash');
}

function getTrashManifestPath(): string {
  return path.join(getTrashDir(), 'manifest.json');
}

export function listTrashItems(): TrashItem[] {
  return readJsonFile<TrashItem[]>(getTrashManifestPath(), []).sort((a, b) =>
    b.deletedAt.localeCompare(a.deletedAt)
  );
}

export function deleteWorkspaceEntry(relTarget: string, permanent = false): { trashed?: TrashItem; deleted: string } {
  const target = resolveSandboxPath(relTarget, { mustExist: true });
  if (!target.relPath) {
    throw new SandboxError('PROTECTED_PATH', '禁止刪除工作區根目錄', 403);
  }
  assertWritable(target.relPath);

  const stat = fs.lstatSync(target.absPath);
  if (permanent) {
    fs.rmSync(target.absPath, { recursive: true, force: true });
    return { deleted: target.relPath };
  }

  const trashId = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const bucketDir = path.join(getTrashDir(), trashId);
  fs.mkdirSync(bucketDir, { recursive: true });
  const itemName = path.basename(target.absPath);
  const storedPath = path.join(bucketDir, itemName);

  try {
    fs.renameSync(target.absPath, storedPath);
  } catch {
    fs.cpSync(target.absPath, storedPath, { recursive: true });
    fs.rmSync(target.absPath, { recursive: true, force: true });
  }

  const item: TrashItem = {
    id: trashId,
    originalPath: target.relPath,
    name: itemName,
    type: stat.isDirectory() ? 'directory' : 'file',
    size: stat.size,
    deletedAt: new Date().toISOString(),
  };

  const manifest = listTrashItems();
  manifest.unshift(item);
  writeJsonAtomic(getTrashManifestPath(), manifest);

  return { trashed: item, deleted: target.relPath };
}

export function restoreTrashItem(trashId: string): { restoredPath: string } {
  const manifest = listTrashItems();
  const idx = manifest.findIndex((t) => t.id === trashId);
  if (idx === -1) {
    throw new SandboxError('NOT_FOUND', '回收桶中找不到此項目', 404);
  }
  const item = manifest[idx];
  const storedPath = path.join(getTrashDir(), item.id, item.name);
  if (!fs.existsSync(storedPath)) {
    manifest.splice(idx, 1);
    writeJsonAtomic(getTrashManifestPath(), manifest);
    throw new SandboxError('NOT_FOUND', '回收桶暫存檔已不存在', 404);
  }

  const dest = resolveSandboxPath(item.originalPath);
  assertWritable(dest.relPath);
  let finalAbs = dest.absPath;
  let finalRel = dest.relPath;

  if (fs.existsSync(finalAbs)) {
    const ext = path.extname(item.name);
    const base = path.basename(item.name, ext);
    const altName = `${base}.restored-${Date.now().toString(36)}${ext}`;
    const parentRel = path.dirname(item.originalPath);
    const altRel = parentRel === '.' ? altName : `${parentRel}/${altName}`;
    const alt = resolveSandboxPath(altRel);
    finalAbs = alt.absPath;
    finalRel = alt.relPath;
  }

  fs.mkdirSync(path.dirname(finalAbs), { recursive: true });
  try {
    fs.renameSync(storedPath, finalAbs);
  } catch {
    fs.cpSync(storedPath, finalAbs, { recursive: true });
    fs.rmSync(storedPath, { recursive: true, force: true });
  }
  fs.rmSync(path.join(getTrashDir(), item.id), { recursive: true, force: true });

  manifest.splice(idx, 1);
  writeJsonAtomic(getTrashManifestPath(), manifest);
  return { restoredPath: finalRel };
}

export function purgeTrash(trashId?: string): { removed: number } {
  const manifest = listTrashItems();
  if (trashId) {
    const idx = manifest.findIndex((t) => t.id === trashId);
    if (idx === -1) return { removed: 0 };
    fs.rmSync(path.join(getTrashDir(), trashId), { recursive: true, force: true });
    manifest.splice(idx, 1);
    writeJsonAtomic(getTrashManifestPath(), manifest);
    return { removed: 1 };
  }

  const count = manifest.length;
  for (const item of manifest) {
    fs.rmSync(path.join(getTrashDir(), item.id), { recursive: true, force: true });
  }
  writeJsonAtomic(getTrashManifestPath(), []);
  return { removed: count };
}

export async function searchWorkspace(options: {
  query: string;
  mode: 'name' | 'grep';
  includeIgnored?: boolean;
  glob?: string;
  limit?: number;
}): Promise<SearchMatch[]> {
  const query = options.query.trim();
  if (!query) return [];
  const limit = Math.min(Math.max(options.limit ?? 80, 1), 200);
  const canonicalRoot = getCanonicalRoot();

  if (options.mode === 'name') {
    const needle = query.toLowerCase();
    const matches: SearchMatch[] = [];
    const walk = (dir: string, relPrefix: string, depth: number) => {
      if (depth > 8 || matches.length >= limit) return;
      let items: fs.Dirent[];
      try {
        items = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const item of items) {
        if (matches.length >= limit) break;
        if (!options.includeIgnored && IGNORED_DIRS.has(item.name)) continue;
        const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (rel.toLowerCase().includes(needle)) {
          matches.push({ path: rel });
        }
        if (item.isDirectory() && !item.isSymbolicLink()) {
          walk(path.join(dir, item.name), rel, depth + 1);
        }
      }
    };
    walk(canonicalRoot, '', 0);
    return matches;
  }

  // Grep mode: prefer ripgrep, fallback to native Node scanner
  try {
    const args = ['--json', '--max-count', '5', '--max-filesize', '1M', '-i'];
    if (!options.includeIgnored) {
      args.push('--glob', '!node_modules/**', '--glob', '!.next/**', '--glob', '!.git/**');
    }
    if (options.glob) {
      args.push('--glob', options.glob);
    }
    args.push('--', query, '.');
    const { stdout } = await execFileAsync('rg', args, {
      cwd: canonicalRoot,
      timeout: 5000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const matches: SearchMatch[] = [];
    for (const line of stdout.split('\n')) {
      if (!line.trim() || matches.length >= limit) continue;
      try {
        const parsed = JSON.parse(line) as {
          type: string;
          data?: { path?: { text?: string }; line_number?: number; lines?: { text?: string } };
        };
        if (parsed.type === 'match' && parsed.data?.path?.text) {
          matches.push({
            path: parsed.data.path.text.replace(/^\.\//, ''),
            line: parsed.data.line_number,
            preview: (parsed.data.lines?.text ?? '').trim().slice(0, 180),
          });
        }
      } catch {
        // ignore parse line
      }
    }
    return matches;
  } catch {
    // Native fallback
    const needle = query.toLowerCase();
    const matches: SearchMatch[] = [];
    const walk = (dir: string, relPrefix: string, depth: number) => {
      if (depth > 6 || matches.length >= limit) return;
      let items: fs.Dirent[];
      try {
        items = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const item of items) {
        if (matches.length >= limit) break;
        if (!options.includeIgnored && IGNORED_DIRS.has(item.name)) continue;
        const full = path.join(dir, item.name);
        const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (item.isDirectory() && !item.isSymbolicLink()) {
          walk(full, rel, depth + 1);
        } else if (item.isFile()) {
          try {
            const stat = fs.statSync(full);
            if (stat.size > 512 * 1024) continue;
            const buf = fs.readFileSync(full);
            if (buf.subarray(0, 1024).includes(0)) continue;
            const lines = buf.toString('utf8').split('\n');
            for (let i = 0; i < lines.length && matches.length < limit; i++) {
              if (lines[i].toLowerCase().includes(needle)) {
                matches.push({ path: rel, line: i + 1, preview: lines[i].trim().slice(0, 180) });
              }
            }
          } catch {
            // ignore unreadable
          }
        }
      }
    };
    walk(canonicalRoot, '', 0);
    return matches;
  }
}

export async function getFileGitInfo(relFile: string): Promise<{
  available: boolean;
  diff: DiffLine[];
  commits: Array<{ hash: string; author: string; date: string; message: string }>;
}> {
  const { absPath, relPath, canonicalRoot } = resolveSandboxPath(relFile, { mustExist: true });
  if (!fs.existsSync(path.join(canonicalRoot, '.git'))) {
    return { available: false, diff: [], commits: [] };
  }

  let headContent = '';
  try {
    const { stdout } = await execFileAsync('git', ['show', `HEAD:${relPath}`], {
      cwd: canonicalRoot,
      timeout: 3000,
      maxBuffer: 2 * 1024 * 1024,
    });
    headContent = stdout;
  } catch {
    headContent = '';
  }

  const currentContent = fs.readFileSync(absPath, 'utf8');
  const diff = computeLineDiff(headContent, currentContent);

  const commits: Array<{ hash: string; author: string; date: string; message: string }> = [];
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['log', '-n', '10', '--pretty=format:%h|%an|%ad|%s', '--date=short', '--', relPath],
      { cwd: canonicalRoot, timeout: 3000 }
    );
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [hash, author, date, ...msg] = line.split('|');
      commits.push({ hash, author, date, message: msg.join('|') });
    }
  } catch {
    // ignore
  }

  return { available: true, diff, commits };
}
