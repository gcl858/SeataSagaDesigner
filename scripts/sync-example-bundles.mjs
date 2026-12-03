#!/usr/bin/env node
/**
 * Syncs `examples/features/*` into static JSON bundles under `public/examples/`
 * so the Project Simulator works seamlessly in static builds (GitHub Pages & VS Code VSIX)
 * as well as Next.js server mode.
 */
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const ROOT = process.cwd();
const FEATURES_DIR = path.join(ROOT, 'examples', 'features');
const OUT_DIR = path.join(ROOT, 'public', 'examples');

/**
 * Write a file atomically: write to a temp file first, then rename over the
 * target. A plain `writeFileSync` truncates the destination before writing, so
 * a reader (e.g. the dev server or a static file server) can observe a
 * partially-written JSON file and fail with "Unexpected end of JSON input".
 */
function writeJsonAtomic(targetPath, payload) {
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

const TEXT_EXTENSIONS = new Set([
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

function walkFiles(dir, baseDir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!TEXT_EXTENSIONS.has(ext)) continue;
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      out.push({
        path: rel,
        content: fs.readFileSync(full, 'utf8'),
      });
    }
  }
  return out;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const index = [];

  if (fs.existsSync(FEATURES_DIR)) {
    const entries = fs
      .readdirSync(FEATURES_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const featureDir = path.join(FEATURES_DIR, entry.name);
      const files = walkFiles(featureDir, featureDir);
      let meta = { id: entry.name, name: entry.name, version: '1.0.0', domain: '' };
      const fYaml = files.find((f) => /^feature\.ya?ml$/i.test(f.path));
      if (fYaml) {
        try {
          const parsed = YAML.parse(fYaml.content);
          if (parsed && typeof parsed === 'object') {
            meta = {
              id: String(parsed.id ?? entry.name),
              name: String(parsed.name ?? entry.name),
              version: String(parsed.version ?? '1.0.0'),
              domain: String(parsed.domain ?? ''),
            };
          }
        } catch {
          // Use fallback
        }
      }

      const bundlePath = path.join(OUT_DIR, `${entry.name}.bundle.json`);
      const payload = {
        id: entry.name,
        meta,
        fileCount: files.length,
        generatedAt: new Date().toISOString(),
        files,
      };
      writeJsonAtomic(bundlePath, payload);

      index.push({
        id: entry.name,
        name: meta.name,
        version: meta.version,
        domain: meta.domain,
        fileCount: files.length,
        bundleUrl: `/examples/${entry.name}.bundle.json`,
      });
    }
  }

  writeJsonAtomic(path.join(OUT_DIR, 'features-index.json'), {
    generatedAt: new Date().toISOString(),
    examples: index,
  });

  console.log(`[sync-example-bundles] Synced ${index.length} feature example(s) to public/examples/`);
}

main();
