import {
  FEATURE_DEPS_END,
  FEATURE_DEPS_START,
  FEATURE_MODULES_END,
  FEATURE_MODULES_START,
} from './targets/javaSpringBoot/buildFilesEmitter';
import type {
  CodegenManifest,
  CodegenOptions,
  FeatureBlueprintIR,
  GeneratedFile,
  MergeDiffEntry,
  MergePlanSummary,
} from './ir/types';

// Pure, synchronous, zero-dependency SHA-256 (FIPS 180-4) for browser + Node isomorphism
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text.replace(/\r\n/g, '\n'));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

export function buildCodegenManifest(
  files: GeneratedFile[],
  blueprints: FeatureBlueprintIR[],
  options: CodegenOptions
): CodegenManifest {
  return {
    schemaVersion: '1.0',
    target: options.target,
    packageMode: options.packageMode,
    basePackage: options.basePackage,
    groupId: options.groupId,
    artifactId: options.artifactId,
    projectVersion: options.projectVersion,
    features: blueprints
      .map((b) => ({
        featureId: b.featureId,
        moduleArtifactId: b.moduleArtifactId,
        version: b.version,
      }))
      .sort((a, b) => a.featureId.localeCompare(b.featureId)),
    files: files
      .map((f) => ({
        path: f.path,
        ownership: f.ownership,
        sha256: sha256Hex(f.content),
        ...(f.featureId ? { featureId: f.featureId } : {}),
      }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/**
 * Deterministically merges new Feature module entries into an existing parent `pom.xml`
 * or `app-runtime/pom.xml` using the `@codegen` marker blocks, preserving all previously
 * registered Feature modules!
 */
export function mergeMarkedPomXml(
  existingXml: string,
  newModuleArtifactIds: string[],
  groupId: string,
  kind: 'root-modules' | 'app-dependencies'
): { merged: string; changed: boolean } {
  const startMarker = kind === 'root-modules' ? FEATURE_MODULES_START : FEATURE_DEPS_START;
  const endMarker = kind === 'root-modules' ? FEATURE_MODULES_END : FEATURE_DEPS_END;

  const startIdx = existingXml.indexOf(startMarker);
  const endIdx = existingXml.indexOf(endMarker);
  if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
    return { merged: existingXml, changed: false };
  }

  const blockBefore = existingXml.slice(0, startIdx + startMarker.length);
  const blockInside = existingXml.slice(startIdx + startMarker.length, endIdx);
  const blockAfter = existingXml.slice(endIdx);

  let updatedInside = blockInside;
  let changed = false;

  for (const modId of newModuleArtifactIds) {
    if (kind === 'root-modules') {
      const needle = `<module>features/${modId}</module>`;
      if (!updatedInside.includes(needle)) {
        const prefix = updatedInside.endsWith('\n') ? '' : '\n';
        updatedInside = `${updatedInside}${prefix}        ${needle}\n        `;
        changed = true;
      }
    } else {
      const needle = `<artifactId>${modId}</artifactId>`;
      if (!updatedInside.includes(needle)) {
        const snippet = [
          '        <dependency>',
          `            <groupId>${groupId}</groupId>`,
          `            <artifactId>${modId}</artifactId>`,
          '            <version>${project.version}</version>',
          '        </dependency>',
        ].join('\n');
        const prefix = updatedInside.endsWith('\n') ? '' : '\n';
        updatedInside = `${updatedInside}${prefix}${snippet}\n        `;
        changed = true;
      }
    }
  }

  return {
    merged: `${blockBefore}${updatedInside}${blockAfter}`,
    changed,
  };
}

/**
 * Incrementally merges an incoming `.codegen-manifest.json` into an existing base project manifest,
 * preserving all previously registered Feature modules and their file SHA-256 baselines while
 * adding/updating entries from the newly exported Feature(s).
 */
export function mergeCodegenManifestJson(
  existingJson: string,
  incomingJson: string
): { merged: string; changed: boolean } {
  try {
    const existing = JSON.parse(existingJson) as CodegenManifest;
    const incoming = JSON.parse(incomingJson) as CodegenManifest;

    const featureMap = new Map<string, CodegenManifest['features'][number]>();
    for (const feat of existing.features ?? []) {
      featureMap.set(feat.featureId, feat);
    }
    for (const feat of incoming.features ?? []) {
      featureMap.set(feat.featureId, feat);
    }

    const fileMap = new Map<string, CodegenManifest['files'][number]>();
    for (const f of existing.files ?? []) {
      fileMap.set(f.path, f);
    }
    for (const f of incoming.files ?? []) {
      if (f.path === '.codegen-manifest.json') continue;
      fileMap.set(f.path, f);
    }

    const mergedManifest: CodegenManifest = {
      schemaVersion: '1.0',
      target: existing.target || incoming.target,
      packageMode:
        existing.packageMode === 'feature-module-only' ? incoming.packageMode : existing.packageMode,
      basePackage: existing.basePackage || incoming.basePackage,
      groupId: existing.groupId || incoming.groupId,
      artifactId: existing.artifactId || incoming.artifactId,
      projectVersion: existing.projectVersion || incoming.projectVersion,
      features: Array.from(featureMap.values()).sort((a, b) =>
        a.featureId.localeCompare(b.featureId)
      ),
      files: Array.from(fileMap.values()).sort((a, b) => a.path.localeCompare(b.path)),
    };

    const mergedText = JSON.stringify(mergedManifest, null, 2) + '\n';
    const changed = sha256Hex(existingJson) !== sha256Hex(mergedText);
    return { merged: mergedText, changed };
  } catch {
    return {
      merged: incomingJson,
      changed: sha256Hex(existingJson) !== sha256Hex(incomingJson),
    };
  }
}

function buildCompactLineDiff(
  before: string,
  after: string,
  maxLines = 140
): Array<{ type: 'ctx' | 'add' | 'del'; text: string }> {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');

  // Trim common prefix and suffix for speed and minimal diff hunks
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA -= 1;
    endB -= 1;
  }

  const diff: Array<{ type: 'ctx' | 'add' | 'del'; text: string }> = [];
  const ctxBefore = Math.max(0, start - 2);
  for (let k = ctxBefore; k < start; k++) {
    diff.push({ type: 'ctx', text: a[k] });
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);

  if (midA.length * midB.length <= 40_000) {
    const m = midA.length;
    const n = midB.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while ((i < m || j < n) && diff.length < maxLines - 2) {
      if (i < m && j < n && midA[i] === midB[j]) {
        diff.push({ type: 'ctx', text: midA[i] });
        i += 1;
        j += 1;
      } else if (j < n && (i >= m || dp[i][j + 1] >= dp[i + 1][j])) {
        diff.push({ type: 'add', text: midB[j] });
        j += 1;
      } else if (i < m) {
        diff.push({ type: 'del', text: midA[i] });
        i += 1;
      }
    }
  } else {
    for (const line of midA.slice(0, 40)) diff.push({ type: 'del', text: line });
    for (const line of midB.slice(0, 40)) diff.push({ type: 'add', text: line });
  }

  const ctxAfterEnd = Math.min(a.length, endA + 3);
  for (let k = endA + 1; k < ctxAfterEnd && diff.length < maxLines; k++) {
    diff.push({ type: 'ctx', text: a[k] });
  }

  return diff;
}

/**
 * Computes a complete round-trip merge plan comparing newly generated files against
 * an existing target folder's file map (`path -> content`).
 */
export function computeMergePlan(
  generatedFiles: GeneratedFile[],
  existingFilesByPath: Record<string, string>,
  featureModuleIds: string[],
  groupId: string
): MergePlanSummary {
  let prevManifest: CodegenManifest | null = null;
  if (existingFilesByPath['.codegen-manifest.json']) {
    try {
      prevManifest = JSON.parse(existingFilesByPath['.codegen-manifest.json']) as CodegenManifest;
    } catch {
      prevManifest = null;
    }
  }
  const prevHashByPath = new Map<string, string>();
  if (prevManifest?.files) {
    for (const f of prevManifest.files) {
      prevHashByPath.set(f.path, f.sha256);
    }
  }

  const entries: MergeDiffEntry[] = [];

  for (const file of generatedFiles) {
    const existing = existingFilesByPath[file.path];

    // 1. New file
    if (existing === undefined) {
      entries.push({
        path: file.path,
        action: 'CREATE',
        ownership: file.ownership,
        nextContent: file.content,
        reasonZh: '目標資料夾尚未存在此檔案，將直接建立。',
        reasonEn: 'File does not exist in target directory; will be created.',
        diffLines: file.content
          .split('\n')
          .slice(0, 40)
          .map((line) => ({ type: 'add', text: line })),
      });
      continue;
    }

    // 2. Merge-marker managed Manifest (`.codegen-manifest.json`) -> preserve prior mounted features
    if (file.path === '.codegen-manifest.json') {
      const { merged, changed } = mergeCodegenManifestJson(existing, file.content);
      if (!changed) {
        entries.push({
          path: file.path,
          action: 'UNCHANGED',
          ownership: 'merge-marker-managed',
          existingContent: existing,
          nextContent: existing,
          reasonZh: '既有 .codegen-manifest.json 已包含所有 Feature 與檔案雜湊基準，無須更新。',
          reasonEn: 'Existing .codegen-manifest.json already tracks all features and hashes.',
          diffLines: [],
        });
      } else {
        entries.push({
          path: file.path,
          action: 'MANIFEST_MERGE',
          ownership: 'merge-marker-managed',
          existingContent: existing,
          nextContent: merged,
          reasonZh: '增量合併 .codegen-manifest.json：保留既有其他 Feature 紀錄，同步更新本次匯出模組與雜湊基準。',
          reasonEn: 'Incrementally merging .codegen-manifest.json while preserving previously mounted features.',
          diffLines: buildCompactLineDiff(existing, merged),
        });
      }
      continue;
    }

    // 2b. Merge-marker managed POM files (`pom.xml`, `app-runtime/pom.xml`)
    if (
      file.ownership === 'merge-marker-managed' &&
      (file.path === 'pom.xml' || file.path === 'app-runtime/pom.xml')
    ) {
      const kind = file.path === 'pom.xml' ? 'root-modules' : 'app-dependencies';
      const { merged, changed } = mergeMarkedPomXml(existing, featureModuleIds, groupId, kind);
      if (!changed) {
        entries.push({
          path: file.path,
          action: 'UNCHANGED',
          ownership: file.ownership,
          existingContent: existing,
          nextContent: existing,
          reasonZh: '所有 Feature 模組均已註冊於現有 POM 標記區塊，無須變更。',
          reasonEn: 'All feature modules are already registered in POM marker block.',
          diffLines: [],
        });
      } else {
        entries.push({
          path: file.path,
          action: 'POM_PATCH',
          ownership: file.ownership,
          existingContent: existing,
          nextContent: merged,
          reasonZh: '僅增量修補 @codegen 標記區塊加入新 Feature，保留既有的所有 Feature 與自訂設定。',
          reasonEn: 'Incrementally patching @codegen marker block while preserving existing features.',
          diffLines: buildCompactLineDiff(existing, merged),
        });
      }
      continue;
    }

    // 3. Exact match
    const existingHash = sha256Hex(existing);
    const nextHash = sha256Hex(file.content);
    if (existingHash === nextHash) {
      entries.push({
        path: file.path,
        action: 'UNCHANGED',
        ownership: file.ownership,
        existingContent: existing,
        nextContent: file.content,
        reasonZh: '檔案內容完全一致，無須寫入。',
        reasonEn: 'Identical content; no write required.',
        diffLines: [],
      });
      continue;
    }

    // 4. User-scaffold file -> always preserve user customization
    if (file.ownership === 'user-scaffold') {
      entries.push({
        path: file.path,
        action: 'PRESERVE_SCAFFOLD',
        ownership: file.ownership,
        existingContent: existing,
        nextContent: existing,
        reasonZh: '此檔屬使用者自訂骨架（user-scaffold），自動保留現有內容避免覆蓋。',
        reasonEn: 'User-scaffold file preserved automatically to protect manual customizations.',
        diffLines: [],
      });
      continue;
    }

    // 5. Generated-managed file: check manifest hash to detect manual edits
    const recordedHash = prevHashByPath.get(file.path);
    if (recordedHash && recordedHash !== existingHash) {
      entries.push({
        path: file.path,
        action: 'USER_MODIFIED_CONFLICT',
        ownership: file.ownership,
        existingContent: existing,
        nextContent: file.content,
        reasonZh: '偵測到此受控檔案曾被人工修改（與 .codegen-manifest.json 雜湊不符），預設保留需確認後覆蓋。',
        reasonEn: 'Managed file was manually edited since last export (SHA-256 mismatch); confirm before overwriting.',
        diffLines: buildCompactLineDiff(existing, file.content),
      });
      continue;
    }

    entries.push({
      path: file.path,
      action: 'SAFE_UPDATE',
      ownership: file.ownership,
      existingContent: existing,
      nextContent: file.content,
      reasonZh: '受控檔案未經人工修改，可安全更新至最新生成版本。',
      reasonEn: 'Unmodified managed file; safe to update to latest generated version.',
      diffLines: buildCompactLineDiff(existing, file.content),
    });
  }

  // Also check if target is an existing base project and user exported `feature-module-only`:
  // synthesize POM_PATCH entries for existing `pom.xml` and `app-runtime/pom.xml` automatically!
  const generatedPathSet = new Set(generatedFiles.map((f) => f.path));
  for (const pomPath of ['pom.xml', 'app-runtime/pom.xml'] as const) {
    if (!generatedPathSet.has(pomPath) && existingFilesByPath[pomPath]) {
      const kind = pomPath === 'pom.xml' ? 'root-modules' : 'app-dependencies';
      const existing = existingFilesByPath[pomPath];
      const { merged, changed } = mergeMarkedPomXml(existing, featureModuleIds, groupId, kind);
      if (changed) {
        entries.unshift({
          path: pomPath,
          action: 'POM_PATCH',
          ownership: 'merge-marker-managed',
          existingContent: existing,
          nextContent: merged,
          reasonZh: '自動修補既有基底專案的 POM 標記區塊以掛載此 Feature 模組。',
          reasonEn: 'Automatically patching existing base project POM marker block to register this feature module.',
          diffLines: buildCompactLineDiff(existing, merged),
        });
      }
    }
  }

  return {
    totalGenerated: entries.length,
    createCount: entries.filter((e) => e.action === 'CREATE').length,
    unchangedCount: entries.filter((e) => e.action === 'UNCHANGED').length,
    safeUpdateCount: entries.filter((e) => e.action === 'SAFE_UPDATE').length,
    conflictCount: entries.filter((e) => e.action === 'USER_MODIFIED_CONFLICT').length,
    preserveScaffoldCount: entries.filter((e) => e.action === 'PRESERVE_SCAFFOLD').length,
    pomPatchCount: entries.filter((e) => e.action === 'POM_PATCH').length,
    manifestMergeCount: entries.filter((e) => e.action === 'MANIFEST_MERGE').length,
    entries,
  };
}
