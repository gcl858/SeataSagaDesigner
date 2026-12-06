import {
  DEFAULT_CODEGEN_OPTIONS,
  type CodegenOptions,
  type CodegenPreset,
} from './ir/types';

const STORAGE_KEY = 'seata_saga_codegen_presets_v1';

export const BUILTIN_CODEGEN_PRESETS: CodegenPreset[] = [
  {
    id: 'builtin-enterprise-prod',
    nameZh: '標準企業微服務（生產就緒）',
    nameEn: 'Enterprise Production Microservice',
    descriptionZh: 'Java 21 · PostgreSQL + Flyway · Record DTO · 全套可觀測性、結構化日誌、Maven Wrapper 與 GitHub CI',
    descriptionEn: 'Java 21 · PostgreSQL + Flyway · Record DTO · Observability, Structured Logging, Maven Wrapper & CI',
    builtIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    options: {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'full-project',
      javaVersion: '21',
      databaseDialect: 'postgresql',
      dtoStyle: 'record',
      includeMockServer: true,
      includeScenarioTests: true,
      includeArchUnitTests: true,
      includeDocker: true,
      includeObservability: true,
      includeStructuredLogging: true,
      includeMavenWrapper: true,
      includeCiWorkflow: true,
    },
  },
  {
    id: 'builtin-local-prototype',
    nameZh: '本機快速驗證（H2 零設定）',
    nameEn: 'Local Zero-Config Prototype',
    descriptionZh: 'Java 21 · H2 內存資料庫 · 內建 Mock Server 與全部 JUnit 5 劇本測試，解壓即跑',
    descriptionEn: 'Java 21 · H2 in-memory DB · Standalone Mock Server & JUnit 5 E2E suite for instant local run',
    builtIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    options: {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'full-project',
      javaVersion: '21',
      databaseDialect: 'h2',
      dtoStyle: 'record',
      includeMockServer: true,
      includeScenarioTests: true,
      includeArchUnitTests: true,
      includeDocker: true,
      includeObservability: true,
      includeStructuredLogging: true,
      includeMavenWrapper: true,
      includeCiWorkflow: true,
    },
  },
  {
    id: 'builtin-feature-dropin',
    nameZh: '純 Feature 增量交付包',
    nameEn: 'Pluggable Feature Drop-In',
    descriptionZh: '僅匯出 features/feature-<id>/ 獨立模組與 JUnit/ArchUnit 測試，掛載至既有企業基底',
    descriptionEn: 'Emits only features/feature-<id>/ with JUnit & ArchUnit tests for mounting into an existing base',
    builtIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    options: {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'feature-module-only',
      javaVersion: '21',
      databaseDialect: 'postgresql',
      dtoStyle: 'record',
      includeMockServer: false,
      includeScenarioTests: true,
      includeArchUnitTests: true,
      includeDocker: false,
      includeObservability: true,
      includeStructuredLogging: true,
      includeMavenWrapper: false,
      includeCiWorkflow: false,
    },
  },
  {
    id: 'builtin-java17-pojo',
    nameZh: 'Java 17 傳統 POJO + Builder 規範',
    nameEn: 'Java 17 Classic POJO + Builder',
    descriptionZh: 'Java 17 LTS · SQL Server + Flyway · 經典 POJO Builder DTO，相容既有企業框架規範',
    descriptionEn: 'Java 17 LTS · SQL Server + Flyway · Classic mutable POJO + Builder DTO style for legacy enterprise stacks',
    builtIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    options: {
      ...DEFAULT_CODEGEN_OPTIONS,
      packageMode: 'full-project',
      javaVersion: '17',
      databaseDialect: 'mssql',
      dtoStyle: 'pojo-builder',
      includeMockServer: true,
      includeScenarioTests: true,
      includeArchUnitTests: true,
      includeDocker: true,
      includeObservability: true,
      includeStructuredLogging: true,
      includeMavenWrapper: true,
      includeCiWorkflow: true,
    },
  },
];

export function loadCustomPresets(): CodegenPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidPreset).map((p) => ({ ...p, builtIn: false }));
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: CodegenPreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    const customOnly = presets.filter((p) => !p.builtIn);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota errors
  }
}

export function createCustomPresetFromOptions(
  name: string,
  options: CodegenOptions
): CodegenPreset {
  const trimmed = name.trim() || 'Team Preset';
  const { artifactId: _omitArtifact, validationModeDefault: _omitVal, ...rest } = options;
  void _omitArtifact;
  void _omitVal;
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    nameZh: trimmed,
    nameEn: trimmed,
    descriptionZh: `${options.groupId} · Java ${options.javaVersion} · ${options.databaseDialect.toUpperCase()} · ${options.dtoStyle === 'record' ? 'Record' : 'POJO Builder'}`,
    descriptionEn: `${options.groupId} · Java ${options.javaVersion} · ${options.databaseDialect.toUpperCase()} · ${options.dtoStyle === 'record' ? 'Record' : 'POJO Builder'}`,
    builtIn: false,
    updatedAt: new Date().toISOString(),
    options: rest,
  };
}

export function serializePresetJson(preset: CodegenPreset): string {
  return JSON.stringify(
    {
      schemaVersion: '1.0',
      preset: {
        nameZh: preset.nameZh,
        nameEn: preset.nameEn,
        descriptionZh: preset.descriptionZh,
        descriptionEn: preset.descriptionEn,
        options: preset.options,
      },
    },
    null,
    2
  );
}

export function parseImportedPresetJson(rawJson: string): CodegenPreset | null {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const candidate = (parsed.preset ?? parsed) as Record<string, unknown>;
    if (!candidate || typeof candidate !== 'object') return null;
    const rawOpts = candidate.options as Record<string, unknown> | undefined;
    if (!rawOpts || typeof rawOpts !== 'object') return null;
    const mergedOptions = {
      ...DEFAULT_CODEGEN_OPTIONS,
      ...rawOpts,
    };
    const { artifactId: _a, validationModeDefault: _v, ...cleanOpts } = mergedOptions;
    void _a;
    void _v;
    const name =
      typeof candidate.nameZh === 'string' && candidate.nameZh.trim()
        ? candidate.nameZh.trim()
        : typeof candidate.nameEn === 'string' && candidate.nameEn.trim()
          ? candidate.nameEn.trim()
          : 'Imported Team Preset';
    return {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      nameZh: name,
      nameEn: typeof candidate.nameEn === 'string' && candidate.nameEn.trim() ? candidate.nameEn.trim() : name,
      descriptionZh:
        typeof candidate.descriptionZh === 'string'
          ? candidate.descriptionZh
          : `${cleanOpts.groupId} · Java ${cleanOpts.javaVersion}`,
      descriptionEn:
        typeof candidate.descriptionEn === 'string'
          ? candidate.descriptionEn
          : `${cleanOpts.groupId} · Java ${cleanOpts.javaVersion}`,
      builtIn: false,
      updatedAt: new Date().toISOString(),
      options: cleanOpts,
    };
  } catch {
    return null;
  }
}

function isValidPreset(value: unknown): value is CodegenPreset {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    typeof p.nameZh === 'string' &&
    typeof p.options === 'object' &&
    p.options !== null
  );
}
