import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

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

function walkFeatureFiles(dir: string, baseDir: string): Array<{ path: string; content: string }> {
  const out: Array<{ path: string; content: string }> = [];
  if (!fs.existsSync(dir)) return out;
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFeatureFiles(full, baseDir));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!TEXT_EXTENSIONS.has(ext)) continue;
      out.push({
        path: path.relative(baseDir, full).replace(/\\/g, '/'),
        content: fs.readFileSync(full, 'utf8'),
      });
    }
  }
  return out;
}

export async function GET(request: NextRequest) {
  const featuresRoot = path.join(process.cwd(), 'examples', 'features');
  const requestedId = request.nextUrl.searchParams.get('id')?.trim();

  if (!fs.existsSync(featuresRoot)) {
    return NextResponse.json({ examples: [] });
  }

  if (requestedId) {
    // Prevent directory traversal
    if (!/^[a-zA-Z0-9._-]+$/.test(requestedId)) {
      return NextResponse.json({ error: 'Invalid example id' }, { status: 400 });
    }
    const targetDir = path.join(featuresRoot, requestedId);
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
      return NextResponse.json({ error: `Example '${requestedId}' not found` }, { status: 404 });
    }
    const files = walkFeatureFiles(targetDir, targetDir);
    return NextResponse.json({ id: requestedId, files });
  }

  const examples: Array<{
    id: string;
    name: string;
    version: string;
    domain: string;
    fileCount: number;
  }> = [];

  for (const entry of fs
    .readdirSync(featuresRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = path.join(featuresRoot, entry.name);
    const files = walkFeatureFiles(dir, dir);
    let name = entry.name;
    let version = '1.0.0';
    let domain = '';
    const fYaml = files.find((f) => /^feature\.ya?ml$/i.test(f.path));
    if (fYaml) {
      try {
        const parsed = YAML.parse(fYaml.content) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.name === 'string') name = parsed.name;
          if (typeof parsed.version === 'string') version = parsed.version;
          if (typeof parsed.domain === 'string') domain = parsed.domain;
        }
      } catch {
        // Ignore
      }
    }
    examples.push({ id: entry.name, name, version, domain, fileCount: files.length });
  }

  return NextResponse.json({ examples });
}
