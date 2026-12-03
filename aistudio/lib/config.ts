import fs from 'node:fs';
import path from 'node:path';
import type { AiStudioConfig, CommandPreset, CommandPolicy, DiscoveredStack, FilesMode } from './types';

function interpolateEnv(raw: string): string {
  return raw.replace(/\$\{([A-Z0-9_]+)(?::-(.*?))?\}/g, (_, key: string, fallback?: string) => {
    const val = process.env[key];
    return val !== undefined && val !== '' ? val : (fallback ?? '');
  });
}

function resolveWorkspaceRoot(): string {
  const fromEnv = process.env.AISTUDIO_WORKSPACE;
  if (fromEnv) {
    return path.resolve(fromEnv);
  }
  return process.cwd();
}

export function getRuntimeDir(workspaceRoot = resolveWorkspaceRoot()): string {
  return path.join(workspaceRoot, 'aistudio', '.runtime');
}

export function discoverWorkspaceStacks(workspaceRoot: string): {
  stacks: DiscoveredStack[];
  presets: CommandPreset[];
  quickJumps: string[];
} {
  const stacks: DiscoveredStack[] = [];
  const presets: CommandPreset[] = [];
  const quickJumps = new Set<string>(['']);

  const exists = (rel: string) => fs.existsSync(path.join(workspaceRoot, rel));

  // Common folders for quick jumps
  for (const dir of ['app', 'components', 'lib', 'src', 'docs', 'public', 'scripts', 'aistudio']) {
    if (exists(dir)) {
      try {
        if (fs.statSync(path.join(workspaceRoot, dir)).isDirectory()) {
          quickJumps.add(dir);
        }
      } catch {
        // ignore unreadable dir
      }
    }
  }

  // Node.js / package.json
  if (exists('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'package.json'), 'utf8')) as {
        name?: string;
        scripts?: Record<string, string>;
      };
      const pm = exists('pnpm-lock.yaml') ? 'pnpm' : exists('yarn.lock') ? 'yarn' : 'npm';
      const scripts = pkg.scripts ?? {};
      const scriptKeys = Object.keys(scripts);
      stacks.push({
        id: 'nodejs',
        name: 'Node.js / TypeScript',
        indicatorFile: 'package.json',
        scriptsCount: scriptKeys.length,
      });

      const prioritized = ['lint', 'build', 'test', 'typecheck', 'check'];
      const ordered = [
        ...prioritized.filter((k) => k in scripts),
        ...scriptKeys.filter((k) => !prioritized.includes(k) && k !== 'dev' && k !== 'start'),
      ].slice(0, 8);

      for (const name of ordered) {
        presets.push({
          id: `pkg-${name}`,
          label: `${pm} run ${name}`,
          category: 'discovered',
          command: `${pm} run ${name}`,
          description: scripts[name],
          source: 'package.json',
          tags: ['node', name],
        });
      }
    } catch {
      // ignore malformed package.json
    }
  }

  // Java Maven
  if (exists('pom.xml')) {
    stacks.push({ id: 'maven', name: 'Java / Maven', indicatorFile: 'pom.xml', scriptsCount: 2 });
    presets.push(
      {
        id: 'mvn-test',
        label: 'Maven 單元測試',
        category: 'discovered',
        command: 'mvn -B test',
        source: 'pom.xml',
        tags: ['java', 'maven'],
      },
      {
        id: 'mvn-pkg',
        label: 'Maven 建置打包',
        category: 'discovered',
        command: 'mvn -B package -DskipTests',
        source: 'pom.xml',
        tags: ['java', 'maven'],
      }
    );
  }

  // Python
  if (exists('pyproject.toml') || exists('requirements.txt')) {
    const ind = exists('pyproject.toml') ? 'pyproject.toml' : 'requirements.txt';
    stacks.push({ id: 'python', name: 'Python', indicatorFile: ind, scriptsCount: 2 });
    presets.push(
      {
        id: 'py-test',
        label: 'Pytest 測試',
        category: 'discovered',
        command: 'pytest -q',
        source: ind,
        tags: ['python'],
      },
      {
        id: 'py-pip-list',
        label: '檢視 Python 套件',
        category: 'discovered',
        command: 'python3 -m pip list',
        source: ind,
        tags: ['python'],
      }
    );
  }

  // Go
  if (exists('go.mod')) {
    stacks.push({ id: 'go', name: 'Go', indicatorFile: 'go.mod', scriptsCount: 2 });
    presets.push({
      id: 'go-test',
      label: 'Go 測試',
      category: 'discovered',
      command: 'go test ./...',
      source: 'go.mod',
      tags: ['go'],
    });
  }

  // Rust
  if (exists('Cargo.toml')) {
    stacks.push({ id: 'rust', name: 'Rust', indicatorFile: 'Cargo.toml', scriptsCount: 2 });
    presets.push({
      id: 'cargo-check',
      label: 'Cargo Check',
      category: 'discovered',
      command: 'cargo check',
      source: 'Cargo.toml',
      tags: ['rust'],
    });
  }

  // Docker Compose
  if (exists('docker-compose.yml') || exists('compose.yaml')) {
    const ind = exists('docker-compose.yml') ? 'docker-compose.yml' : 'compose.yaml';
    stacks.push({ id: 'docker', name: 'Docker Compose', indicatorFile: ind, scriptsCount: 2 });
    presets.push({
      id: 'docker-ps',
      label: 'Docker Compose 狀態',
      category: 'discovered',
      command: 'docker compose ps',
      source: ind,
      tags: ['docker'],
    });
  }

  // Git
  if (exists('.git')) {
    stacks.push({ id: 'git', name: 'Git Repository', indicatorFile: '.git', scriptsCount: 2 });
    presets.push(
      {
        id: 'git-status',
        label: 'Git 狀態概覽',
        category: 'quick',
        command: 'git status -sb',
        description: '快速檢視工作樹變更狀態',
        source: '.git',
        tags: ['git'],
      },
      {
        id: 'git-log',
        label: '最近提交紀錄',
        category: 'quick',
        command: 'git log --oneline -n {{LIMIT:15}}',
        description: '顯示最近 N 筆 Git 提交',
        source: '.git',
        tags: ['git'],
      }
    );
  }

  // Universal diagnostics presets
  presets.push(
    {
      id: 'sys-disk-usage',
      label: '目錄磁碟佔用 Top 12',
      category: 'quick',
      command: 'du -sh * 2>/dev/null | sort -hr | head -n {{TOP:12}}',
      description: '檢視目前目錄各資料夾空間使用量',
      source: 'builtin',
      tags: ['ops', 'disk'],
    },
    {
      id: 'sys-env-check',
      label: '執行期環境速查',
      category: 'quick',
      command: 'echo "Host: $(hostname)" && echo "Node: $(node -v)" && echo "CWD: $(pwd)" && ls -la | head -n 20',
      description: '檢查主機、Node 版本與工作區檔案清單',
      source: 'builtin',
      tags: ['ops', 'diagnostics'],
    },
    {
      id: 'ops-unit-tests',
      label: '執行工作台安全單元測試',
      category: 'project',
      command: 'npx --yes tsx --test aistudio/lib/*.test.ts',
      description: '執行沙箱、指令策略、SSRF 與脫敏邏輯自動化測試',
      source: 'aistudio',
      tags: ['test', 'security'],
    }
  );

  return {
    stacks,
    presets,
    quickJumps: Array.from(quickJumps),
  };
}

let cachedConfig: AiStudioConfig | null = null;

export function loadConfig(forceReload = false): AiStudioConfig {
  if (cachedConfig && !forceReload) {
    return cachedConfig;
  }

  const workspaceRoot = resolveWorkspaceRoot();
  const discovered = discoverWorkspaceStacks(workspaceRoot);

  let projectName = path.basename(workspaceRoot) || 'Universal Ops Workspace';
  if (fs.existsSync(path.join(workspaceRoot, 'package.json'))) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'package.json'), 'utf8')) as {
        name?: string;
      };
      if (pkg.name && pkg.name !== 'ai-studio-applet') {
        projectName = pkg.name;
      } else {
        projectName = 'AI Studio Universal Ops';
      }
    } catch {
      // fallback
    }
  }

  const baseConfig: AiStudioConfig = {
    projectName,
    mode: 'in-process',
    server: {
      basePath: '/aistudio',
      legacyAliases: ['/__ops'],
      trustProxy: true,
    },
    security: {
      authMode: process.env.AISTUDIO_OPS_TOKEN ? 'required-token' : 'optional-token',
      commandPolicy: (process.env.AISTUDIO_COMMAND_POLICY as CommandPolicy) || 'standard',
      filesMode: (process.env.AISTUDIO_FILES_MODE as FilesMode) || 'rw',
      allowLocalAiEndpoints: process.env.AISTUDIO_ALLOW_LOCAL_AI !== 'false',
      enablePty: false,
    },
    workspace: {
      root: workspaceRoot,
      extraAllowedRoots: [],
      protectedWritePaths: ['.git/objects/**', '.git/refs/**', 'aistudio/.runtime/**'],
      quickJumps: discovered.quickJumps,
    },
    monitor: {
      sampleIntervalMs: 2000,
      historyPoints: 450,
      thresholds: {
        memoryWarnPct: 80,
        memoryCritPct: 92,
        diskWarnPct: 85,
      },
    },
    runner: {
      defaultTimeoutMs: 120000,
      maxConcurrentRuns: 4,
      autoDiscoverScripts: true,
      presets: discovered.presets,
    },
    ai: {
      defaultRedaction: true,
      maxContextBytes: 204800,
      enableToolCalling: true,
      toolApprovalPolicy: 'write-and-exec',
    },
    services: [
      {
        name: 'host-nextjs',
        label: 'Host Web Runtime (Port 3000)',
        command: 'npm run dev',
        port: 3000,
        healthUrl: 'http://127.0.0.1:3000/aistudio/api/meta',
        protected: true,
      },
    ],
  };

  // Merge optional aistudio/aistudio.config.json & aistudio/aistudio.config.local.json
  for (const filename of ['aistudio.config.json', 'aistudio.config.local.json']) {
    const filePath = path.join(workspaceRoot, 'aistudio', filename);
    if (fs.existsSync(filePath)) {
      try {
        const raw = interpolateEnv(fs.readFileSync(filePath, 'utf8'));
        const parsed = JSON.parse(raw) as Partial<AiStudioConfig>;
        if (parsed.projectName) baseConfig.projectName = parsed.projectName;
        if (parsed.mode) baseConfig.mode = parsed.mode;
        if (parsed.security) Object.assign(baseConfig.security, parsed.security);
        if (parsed.workspace) {
          if (Array.isArray(parsed.workspace.quickJumps) && parsed.workspace.quickJumps.length > 0) {
            baseConfig.workspace.quickJumps = parsed.workspace.quickJumps;
          }
          if (Array.isArray(parsed.workspace.protectedWritePaths) && parsed.workspace.protectedWritePaths.length > 0) {
            baseConfig.workspace.protectedWritePaths = parsed.workspace.protectedWritePaths;
          }
          if (Array.isArray(parsed.workspace.extraAllowedRoots)) {
            baseConfig.workspace.extraAllowedRoots = parsed.workspace.extraAllowedRoots;
          }
        }
        if (parsed.monitor) {
          baseConfig.monitor = {
            ...baseConfig.monitor,
            ...parsed.monitor,
            thresholds: {
              ...baseConfig.monitor.thresholds,
              ...(parsed.monitor.thresholds ?? {}),
            },
          };
        }
        if (typeof parsed.runner?.defaultTimeoutMs === 'number') {
          baseConfig.runner.defaultTimeoutMs = parsed.runner.defaultTimeoutMs;
        }
        if (parsed.runner?.presets) {
          baseConfig.runner.presets = [...parsed.runner.presets, ...baseConfig.runner.presets];
        }
        if (parsed.services && parsed.services.length > 0) {
          baseConfig.services = parsed.services;
        }
      } catch {
        // ignore invalid user override file
      }
    }
  }

  cachedConfig = baseConfig;
  return baseConfig;
}
