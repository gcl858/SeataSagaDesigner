#!/usr/bin/env node
/**
 * Manual VSIX build & OPC packager for Apache Seata Saga State Machine Designer.
 *
 * Usage:
 *   npm run build:vsix
 *   npm run build:vsix:skip-web
 *   node scripts/build-vsix.mjs [--skip-web] [--out dist-vsix/custom.vsix]
 *                              [--bump patch|minor|major] [--no-bump]
 *
 * By default the extension patch version is auto-incremented before packaging
 * (1.0.0 -> 1.0.1) and written back to vscode-extension/package.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT_DIR, 'vscode-extension');
const OUT_WEB_DIR = path.join(ROOT_DIR, 'out');
const EXT_WEB_DIST_DIR = path.join(EXT_DIR, 'web-dist');
const EXT_DIST_DIR = path.join(EXT_DIR, 'dist');
const DEFAULT_VSIX_DIR = path.join(ROOT_DIR, 'dist-vsix');

const CONTENT_TYPE_MAP = {
  '.json': 'application/json',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.cjs': 'application/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.xml': 'text/xml',
  '.code-snippets': 'application/json',
  '.vsixmanifest': 'text/xml',
};

function runStep(label, command, args, extraEnv = {}) {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, args, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status ?? 1}`);
  }
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function walkFiles(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push({ fullPath, rel });
    }
  }
  return results;
}

function buildContentTypesXml(archivePaths) {
  const extensions = new Set(['.vsixmanifest', '.json', '.js', '.md', '.txt', '.png']);
  for (const p of archivePaths) {
    const ext = path.extname(p).toLowerCase();
    if (ext) extensions.add(ext);
  }
  const defaults = Array.from(extensions)
    .sort()
    .map((ext) => {
      const mime = CONTENT_TYPE_MAP[ext] || 'application/octet-stream';
      return `  <Default Extension="${escapeXml(ext)}" ContentType="${escapeXml(mime)}"/>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
${defaults}
</Types>
`;
}

function buildVsixManifestXml(pkg) {
  const tags = Array.isArray(pkg.keywords) ? pkg.keywords.join(',') : '';
  const categories = Array.isArray(pkg.categories) ? pkg.categories.join(',') : 'Other';
  const engine = pkg.engines?.vscode || '^1.85.0';

  return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(pkg.name)}" Version="${escapeXml(pkg.version)}" Publisher="${escapeXml(pkg.publisher)}" />
    <DisplayName>${escapeXml(pkg.displayName || pkg.name)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(pkg.description || '')}</Description>
    <Tags>${escapeXml(tags)}</Tags>
    <Categories>${escapeXml(categories)}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(engine)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui,workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true" />
  </Assets>
</PackageManifest>
`;
}

// IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildCompressedZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const dosTime = 0x0000;
  const dosDate = 0x5821; // 2024-01-01 deterministic timestamp

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.path.replace(/^\/+/, ''), 'utf-8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf-8');
    const checksum = crc32(rawData);

    // Use DEFLATE when it shrinks payload; otherwise STORE
    const deflated = zlib.deflateRawSync(rawData, { level: 9 });
    const useDeflate = deflated.length < rawData.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : rawData;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8); // Compression method
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra field length

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk start
    centralHeader.writeUInt16LE(0, 36); // Internal attrs
    centralHeader.writeUInt32LE(0, 38); // External attrs
    centralHeader.writeUInt32LE(offset, 42); // Local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // Disk number
  eocd.writeUInt16LE(0, 6); // Central dir disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // Comment length

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function bumpVersion(version, level = 'patch') {
  const match = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(String(version).trim());
  if (!match) {
    throw new Error(
      `Cannot auto-bump extension version "${version}". Expected semver format (major.minor.patch).`
    );
  }
  const [, majorRaw, minorRaw, patchRaw, suffix] = match;
  let major = Number(majorRaw);
  let minor = Number(minorRaw);
  let patch = Number(patchRaw);

  if (level === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (level === 'minor') {
    minor += 1;
    patch = 0;
  } else if (level === 'patch') {
    patch += 1;
  } else {
    throw new Error(`Invalid bump level "${level}". Use patch, minor or major.`);
  }

  return `${major}.${minor}.${patch}${suffix}`;
}

function main() {
  const args = process.argv.slice(2);
  const skipWeb = args.includes('--skip-web');
  const outIdx = args.indexOf('--out');
  const customOut = outIdx >= 0 ? args[outIdx + 1] : null;
  const bumpIdx = args.indexOf('--bump');
  const bumpLevel = bumpIdx >= 0 ? args[bumpIdx + 1] : 'patch';
  const noBump = args.includes('--no-bump');

  const extPkgPath = path.join(EXT_DIR, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(extPkgPath, 'utf-8'));

  // Step 0: Auto-increment the extension version (patch by default)
  if (!noBump) {
    const previousVersion = pkg.version;
    const nextVersion = bumpVersion(previousVersion, bumpLevel);
    pkg.version = nextVersion;
    fs.writeFileSync(extPkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf-8');
    console.log(
      `\n▶ Bumping extension version: ${previousVersion} -> ${nextVersion} (${bumpLevel})`
    );
  }

  // Step 1: Build Next.js static export for VS Code local server
  if (!skipWeb) {
    runStep(
      'Building Next.js static website bundle (BUILD_TARGET=vscode-extension)...',
      'npx',
      ['next', 'build'],
      { NODE_ENV: 'production', BUILD_TARGET: 'vscode-extension' }
    );
  } else {
    console.log('\n▶ Skipping Next.js web build (--skip-web)');
  }

  if (!fs.existsSync(path.join(OUT_WEB_DIR, 'index.html'))) {
    throw new Error(
      `Static export not found at ${OUT_WEB_DIR}. Run without --skip-web first.`
    );
  }

  // Step 2: Compile VS Code extension TypeScript
  fs.rmSync(EXT_DIST_DIR, { recursive: true, force: true });
  runStep(
    'Compiling VS Code extension TypeScript...',
    'npx',
    ['tsc', '-p', 'vscode-extension/tsconfig.json']
  );

  // Step 2b: Bundle zero-dependency `yaml` runtime required by Project Simulator live servers
  const yamlSrcDir = path.join(ROOT_DIR, 'node_modules', 'yaml');
  const yamlDestDir = path.join(EXT_DIST_DIR, 'node_modules', 'yaml');
  if (fs.existsSync(yamlSrcDir)) {
    console.log('\n▶ Bundling self-contained `yaml` runtime into vscode-extension/dist/node_modules/yaml...');
    fs.mkdirSync(yamlDestDir, { recursive: true });
    for (const file of ['package.json', 'util.js']) {
      const srcFile = path.join(yamlSrcDir, file);
      if (fs.existsSync(srcFile)) {
        fs.copyFileSync(srcFile, path.join(yamlDestDir, file));
      }
    }
    const yamlDistSrc = path.join(yamlSrcDir, 'dist');
    const yamlDistDest = path.join(yamlDestDir, 'dist');
    fs.cpSync(yamlDistSrc, yamlDistDest, {
      recursive: true,
      filter: (src) => !src.endsWith('.d.ts'),
    });
  }

  // Step 3: Sync web export into vscode-extension/web-dist
  console.log('\n▶ Syncing static website assets into vscode-extension/web-dist...');
  fs.rmSync(EXT_WEB_DIST_DIR, { recursive: true, force: true });
  fs.cpSync(OUT_WEB_DIR, EXT_WEB_DIST_DIR, { recursive: true });

  // Step 4: Collect package entries
  console.log('\n▶ Packaging OPC .vsix archive...');
  const staticRootFiles = ['package.json', 'README.md', 'LICENSE.txt', 'icon.png'];
  const extensionFiles = [];

  for (const fileName of staticRootFiles) {
    const fullPath = path.join(EXT_DIR, fileName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Missing required extension file: ${fullPath}`);
    }
    extensionFiles.push({
      archivePath: `extension/${fileName}`,
      data: fs.readFileSync(fullPath),
    });
  }

  for (const subDir of ['schemas', 'snippets', 'dist', 'web-dist']) {
    const dirPath = path.join(EXT_DIR, subDir);
    for (const file of walkFiles(dirPath, EXT_DIR)) {
      extensionFiles.push({
        archivePath: `extension/${file.rel}`,
        data: fs.readFileSync(file.fullPath),
      });
    }
  }

  const allArchivePaths = extensionFiles.map((f) => f.archivePath);
  const entries = [
    {
      path: '[Content_Types].xml',
      data: buildContentTypesXml(allArchivePaths),
    },
    {
      path: 'extension.vsixmanifest',
      data: buildVsixManifestXml(pkg),
    },
    ...extensionFiles.map((f) => ({ path: f.archivePath, data: f.data })),
  ];

  const vsixBuffer = buildCompressedZipBuffer(entries);
  const outputPath = customOut
    ? path.resolve(ROOT_DIR, customOut)
    : path.join(DEFAULT_VSIX_DIR, `${pkg.name}-${pkg.version}.vsix`);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, vsixBuffer);

  const relOut = path.relative(ROOT_DIR, outputPath);
  console.log('\n✅ VSIX built successfully!');
  console.log(`   File:    ${relOut}`);
  console.log(`   Size:    ${formatBytes(vsixBuffer.length)} (${entries.length} entries)`);
  console.log(`   Install: code --install-extension ${relOut}\n`);
}

main();
