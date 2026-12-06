import {
  FEATURE_DEPS_END,
  FEATURE_DEPS_START,
  FEATURE_MODULES_END,
  FEATURE_MODULES_START,
} from './targets/javaSpringBoot/buildFilesEmitter';
import type {
  CodegenOptions,
  CoordinateValidationIssue,
  GeneratedProjectTree,
  ParsedMavenCompileError,
  ParsedMavenModuleStatus,
  ParsedMavenReport,
  ParsedMavenTestSummary,
  StaticAuditCheck,
  StaticAuditReport,
} from './ir/types';

const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
  'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp',
  'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void',
  'volatile', 'while', 'record', 'sealed', 'permits', 'var', 'yield', 'true', 'false', 'null',
]);

/**
 * Validates Maven coordinates and Java base package in real time before code generation/download.
 */
export function validateCodegenCoordinates(options: CodegenOptions): CoordinateValidationIssue[] {
  const issues: CoordinateValidationIssue[] = [];

  const groupId = options.groupId.trim();
  if (!groupId || !/^[a-zA-Z_][a-zA-Z0-9_-]*(\.[a-zA-Z_][a-zA-Z0-9_-]*)*$/.test(groupId)) {
    issues.push({
      field: 'groupId',
      messageZh: 'Group ID 格式無效，應為點分隔識別字（例如 com.example.platform）。',
      messageEn: 'Invalid Maven Group ID (expected dot-separated segments, e.g. com.example.platform).',
    });
  }

  const basePkg = options.basePackage.trim();
  const pkgSegments = basePkg.split('.');
  const validPkg =
    basePkg.length > 0 &&
    pkgSegments.every(
      (seg) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(seg) && !JAVA_KEYWORDS.has(seg)
    );
  if (!validPkg) {
    issues.push({
      field: 'basePackage',
      messageZh: 'Base Package 必須為合法 Java 套件名稱（不可含連字號、空白或 Java 保留字）。',
      messageEn: 'Base Package must be a valid Java package (no hyphens, spaces, or reserved keywords).',
    });
  }

  const artifactId = options.artifactId.trim();
  if (!artifactId || !/^[a-z0-9][a-z0-9._-]*$/i.test(artifactId)) {
    issues.push({
      field: 'artifactId',
      messageZh: 'Artifact ID 僅能包含英數字、連字號、底線或點號，且不可為空。',
      messageEn: 'Artifact ID must start with an alphanumeric character and contain only [a-zA-Z0-9._-].',
    });
  }

  const version = options.projectVersion.trim();
  if (!version || /\s/.test(version)) {
    issues.push({
      field: 'projectVersion',
      messageZh: '專案版本不可為空或包含空白字元。',
      messageEn: 'Project version cannot be empty or contain whitespace.',
    });
  }

  return issues;
}

interface BraceCheckResult {
  ok: boolean;
  line?: number;
  reason?: string;
}

function checkJavaDelimiters(code: string): BraceCheckResult {
  let braceDepth = 0;
  let parenDepth = 0;
  let inString = false;
  let inTextBlock = false;
  let inChar = false;
  let inLineComment = false;
  let inBlockComment = false;
  let line = 1;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    const next2 = code[i + 2];

    if (ch === '\n') {
      line += 1;
      if (inLineComment) inLineComment = false;
      continue;
    }

    if (inLineComment) continue;

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inTextBlock) {
      if (ch === '"' && next === '"' && next2 === '"') {
        inTextBlock = false;
        i += 2;
      }
      continue;
    }

    if (inString) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (inChar) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === "'") {
        inChar = false;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' && next === '"' && next2 === '"') {
      inTextBlock = true;
      i += 2;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "'") {
      inChar = true;
      continue;
    }

    if (ch === '{') braceDepth += 1;
    else if (ch === '}') {
      braceDepth -= 1;
      if (braceDepth < 0) return { ok: false, line, reason: 'Unexpected closing brace }' };
    } else if (ch === '(') parenDepth += 1;
    else if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth < 0) return { ok: false, line, reason: 'Unexpected closing parenthesis )' };
    }
  }

  if (inString || inTextBlock || inChar) {
    return { ok: false, line, reason: 'Unterminated string or character literal' };
  }
  if (braceDepth !== 0) {
    return { ok: false, line, reason: `Unbalanced curly braces (remaining depth: ${braceDepth})` };
  }
  if (parenDepth !== 0) {
    return { ok: false, line, reason: `Unbalanced parentheses (remaining depth: ${parenDepth})` };
  }
  return { ok: true };
}

/**
 * Runs fast, deterministic offline static verification over the generated project tree.
 * Works identically in static browser environments (no JDK required) and Node tests.
 */
export function runOfflineStaticAudit(tree: GeneratedProjectTree): StaticAuditReport {
  const startedAt = Date.now();
  const checks: StaticAuditCheck[] = [];

  const javaFiles = tree.files.filter((f) => f.language === 'java');
  const pomFiles = tree.files.filter((f) => f.path.endsWith('pom.xml'));

  // 1. Java Delimiter & Lexical Integrity
  let firstSyntaxErr: { file: string; line?: number; reason: string } | null = null;
  for (const jf of javaFiles) {
    const res = checkJavaDelimiters(jf.content);
    if (!res.ok) {
      firstSyntaxErr = { file: jf.path, line: res.line, reason: res.reason || 'Syntax mismatch' };
      break;
    }
  }
  checks.push({
    id: 'AUD-JAVA-SYNTAX',
    category: 'syntax',
    severity: firstSyntaxErr ? 'error' : 'pass',
    passed: !firstSyntaxErr,
    titleZh: 'Java 詞法與括號配對檢查',
    titleEn: 'Java Delimiter & Literal Balance',
    detailZh: firstSyntaxErr
      ? `${firstSyntaxErr.file} 第 ${firstSyntaxErr.line ?? 1} 行發現異常：${firstSyntaxErr.reason}`
      : `已驗證全部 ${javaFiles.length} 支 Java 原始檔，大括號、小括號與字串字面值皆完整閉合。`,
    detailEn: firstSyntaxErr
      ? `Mismatch in ${firstSyntaxErr.file} at line ${firstSyntaxErr.line ?? 1}: ${firstSyntaxErr.reason}`
      : `Verified all ${javaFiles.length} Java files — braces, parentheses, and literals are balanced.`,
    filePath: firstSyntaxErr?.file,
    line: firstSyntaxErr?.line,
  });

  // 2. Java Package-to-Path Consistency
  let pkgMismatch: { file: string; expected: string; actual: string } | null = null;
  for (const jf of javaFiles) {
    const pkgMatch = jf.content.match(/^package\s+([a-zA-Z0-9_.]+)\s*;/m);
    const dirMatch = jf.path.match(/src\/(?:main|test)\/java\/(.+)\/[^/]+\.java$/);
    if (!pkgMatch) {
      pkgMismatch = { file: jf.path, expected: dirMatch ? dirMatch[1].replace(/\//g, '.') : '(package)', actual: '(missing)' };
      break;
    }
    if (dirMatch) {
      const expectedPkg = dirMatch[1].replace(/\//g, '.');
      if (pkgMatch[1] !== expectedPkg) {
        pkgMismatch = { file: jf.path, expected: expectedPkg, actual: pkgMatch[1] };
        break;
      }
    }
  }
  checks.push({
    id: 'AUD-JAVA-PACKAGE',
    category: 'syntax',
    severity: pkgMismatch ? 'error' : 'pass',
    passed: !pkgMismatch,
    titleZh: 'Java 套件宣告與目錄路徑一致性',
    titleEn: 'Java Package-to-Directory Alignment',
    detailZh: pkgMismatch
      ? `${pkgMismatch.file} 宣告 package "${pkgMismatch.actual}"，與目錄預期 "${pkgMismatch.expected}" 不符。`
      : `全部 ${javaFiles.length} 支 Java 檔案之 package 宣告均與 Maven 目錄結構完全一致。`,
    detailEn: pkgMismatch
      ? `${pkgMismatch.file} declares package "${pkgMismatch.actual}", expected "${pkgMismatch.expected}".`
      : `All ${javaFiles.length} Java files match their Maven source package paths.`,
    filePath: pkgMismatch?.file,
    line: 1,
  });

  // 3. Zero Seata Saga Engine Leakage
  let seataLeak: { file: string; line: number } | null = null;
  const seataPattern = /seata-saga-engine|io\.seata\.saga|org\.apache\.seata\.saga|StateMachineEngine/;
  for (const f of tree.files) {
    if (f.category === 'tests' || f.path.includes('/resources/features/')) continue;
    if (f.language !== 'java' && f.language !== 'xml') continue;
    const lines = f.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (seataPattern.test(lines[i])) {
        seataLeak = { file: f.path, line: i + 1 };
        break;
      }
    }
    if (seataLeak) break;
  }
  checks.push({
    id: 'AUD-ZERO-SEATA',
    category: 'architecture',
    severity: seataLeak ? 'error' : 'pass',
    passed: !seataLeak,
    titleZh: '零 Seata 狀態機引擎依賴檢查',
    titleEn: 'Zero Seata State-Machine Engine Leakage',
    detailZh: seataLeak
      ? `生產檔案 ${seataLeak.file} 第 ${seataLeak.line} 行偵測到 Seata 狀態機引擎引用。`
      : '所有生產 Java 原始碼與 Maven POM 皆完全不含 Seata Saga 引擎套件與依賴。',
    detailEn: seataLeak
      ? `Detected Seata Saga engine reference in ${seataLeak.file} at line ${seataLeak.line}.`
      : 'Zero Seata Saga runtime imports or Maven dependencies found in production code.',
    filePath: seataLeak?.file,
    line: seataLeak?.line,
  });

  // 4. Maven POM XML Structure & @codegen Merge Markers
  let pomErr: { file: string; reasonZh: string; reasonEn: string } | null = null;
  for (const pf of pomFiles) {
    if (!pf.content.includes('<project') || !pf.content.includes('</project>')) {
      pomErr = {
        file: pf.path,
        reasonZh: `${pf.path} 缺少完整的 <project> XML 根節點。`,
        reasonEn: `${pf.path} is missing valid <project> XML root tags.`,
      };
      break;
    }
    if (pf.path === 'pom.xml') {
      if (!pf.content.includes(FEATURE_MODULES_START) || !pf.content.includes(FEATURE_MODULES_END)) {
        pomErr = {
          file: pf.path,
          reasonZh: '根 pom.xml 缺少 @codegen:feature-modules 合併標記區段。',
          reasonEn: 'Root pom.xml is missing @codegen:feature-modules merge markers.',
        };
        break;
      }
    }
    if (pf.path === 'app-runtime/pom.xml') {
      if (!pf.content.includes(FEATURE_DEPS_START) || !pf.content.includes(FEATURE_DEPS_END)) {
        pomErr = {
          file: pf.path,
          reasonZh: 'app-runtime/pom.xml 缺少 @codegen:feature-dependencies 合併標記區段。',
          reasonEn: 'app-runtime/pom.xml is missing @codegen:feature-dependencies merge markers.',
        };
        break;
      }
    }
  }
  checks.push({
    id: 'AUD-POM-INTEGRITY',
    category: 'build',
    severity: pomErr ? 'error' : 'pass',
    passed: !pomErr,
    titleZh: 'Maven POM 與增量合併標記完整性',
    titleEn: 'Maven POM & Merge Marker Integrity',
    detailZh: pomErr
      ? pomErr.reasonZh
      : `已確認 ${pomFiles.length} 支 Maven POM 結構完整，且增量合併標記區段皆正確配置。`,
    detailEn: pomErr
      ? pomErr.reasonEn
      : `All ${pomFiles.length} Maven POM file(s) are well-formed with valid incremental merge markers.`,
    filePath: pomErr?.file,
    line: 1,
  });

  // 5. Unique Paths & AutoConfiguration Registration
  const pathSet = new Set<string>();
  let dupPath: string | null = null;
  for (const f of tree.files) {
    if (pathSet.has(f.path)) {
      dupPath = f.path;
      break;
    }
    pathSet.add(f.path);
  }
  const importsFiles = tree.files.filter((f) =>
    f.path.endsWith('org.springframework.boot.autoconfigure.AutoConfiguration.imports')
  );
  let missingAutoCfg: string | null = null;
  for (const imp of importsFiles) {
    const fqcn = imp.content.trim().split('\n')[0]?.trim();
    if (fqcn) {
      const expectedSuffix = `${fqcn.replace(/\./g, '/')}.java`;
      if (!tree.files.some((f) => f.path.endsWith(expectedSuffix))) {
        missingAutoCfg = fqcn;
        break;
      }
    }
  }
  checks.push({
    id: 'AUD-AUTOCONFIG-PATHS',
    category: 'manifest',
    severity: dupPath || missingAutoCfg ? 'error' : 'pass',
    passed: !dupPath && !missingAutoCfg,
    titleZh: '檔案路徑唯一性與 Spring AutoConfiguration 註冊',
    titleEn: 'Unique Paths & Spring AutoConfiguration Wiring',
    detailZh: dupPath
      ? `偵測到重複產出路徑：${dupPath}`
      : missingAutoCfg
        ? `AutoConfiguration.imports 註冊的類別 ${missingAutoCfg} 未找到對應 Java 檔。`
        : `共 ${tree.files.length} 支產出路徑完全唯一，${importsFiles.length} 份 AutoConfiguration.imports 均對應實際配置類別。`,
    detailEn: dupPath
      ? `Duplicate generated file path detected: ${dupPath}`
      : missingAutoCfg
        ? `Registered AutoConfiguration class ${missingAutoCfg} not found in emitted files.`
        : `All ${tree.files.length} paths are unique and ${importsFiles.length} AutoConfiguration.imports file(s) resolve cleanly.`,
    filePath: dupPath ?? importsFiles[0]?.path,
  });

  // 6. Enterprise Production Readiness Check
  const isFullOrBase = tree.packageMode !== 'feature-module-only';
  const hasWrapper = tree.files.some((f) => f.path === 'mvnw');
  const hasCi = tree.files.some((f) => f.path === '.github/workflows/ci.yml');
  const hasLogback = tree.files.some((f) => f.path.endsWith('logback-spring.xml'));
  const hasOpenApiCfg = tree.files.some((f) => f.path.endsWith('OpenApiConfig.java'));
  const missingProdPieces: string[] = [];
  if (isFullOrBase) {
    if (tree.options.includeMavenWrapper && !hasWrapper) missingProdPieces.push('mvnw');
    if (tree.options.includeCiWorkflow && !hasCi) missingProdPieces.push('CI workflow');
    if (tree.options.includeStructuredLogging && !hasLogback) missingProdPieces.push('logback-spring.xml');
    if (tree.options.includeObservability && !hasOpenApiCfg) missingProdPieces.push('OpenApiConfig');
  }
  const prodEnabledLabels = [
    tree.options.dtoStyle === 'record' ? 'Java Record DTO' : 'POJO Builder DTO',
    tree.options.includeObservability ? 'Actuator+OTel+OpenAPI' : null,
    tree.options.includeStructuredLogging ? 'Structured Logging' : null,
    tree.options.includeMavenWrapper && isFullOrBase ? 'Maven Wrapper' : null,
    tree.options.includeCiWorkflow && isFullOrBase ? 'GitHub CI' : null,
  ].filter(Boolean);

  checks.push({
    id: 'AUD-PROD-READINESS',
    category: 'production',
    severity: missingProdPieces.length > 0 ? 'warning' : 'pass',
    passed: missingProdPieces.length === 0,
    titleZh: '企業生產就緒產物檢核',
    titleEn: 'Enterprise Production Readiness Artifacts',
    detailZh:
      missingProdPieces.length > 0
        ? `以下已勾選之企業級產物缺失：${missingProdPieces.join(', ')}`
        : `已啟用並產出：${prodEnabledLabels.join(' · ')}。`,
    detailEn:
      missingProdPieces.length > 0
        ? `Expected enterprise artifacts missing: ${missingProdPieces.join(', ')}`
        : `Verified enabled deliverables: ${prodEnabledLabels.join(' · ')}.`,
  });

  const errorCount = checks.filter((c) => c.severity === 'error').length;
  const warningCount = checks.filter((c) => c.severity === 'warning').length;
  const passCount = checks.filter((c) => c.severity === 'pass').length;

  return {
    passed: errorCount === 0,
    passCount,
    warningCount,
    errorCount,
    durationMs: Date.now() - startedAt,
    checks,
  };
}

/**
 * Parses Maven CLI output into structured reactor module statuses, aggregated Surefire test counts,
 * and clickable javac compilation errors normalized to project-relative paths.
 */
export function parseMavenOutput(stdout: string, stderr: string): ParsedMavenReport {
  const combined = `${stdout}\n${stderr}`;
  const lines = combined.split(/\r?\n/);

  const modules: ParsedMavenModuleStatus[] = [];
  let testsRun = 0;
  let failures = 0;
  let errors = 0;
  let skipped = 0;
  let sawTestSummary = false;
  const compileErrors: ParsedMavenCompileError[] = [];
  const seenErrors = new Set<string>();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Reactor Summary lines e.g.:
    // [INFO] Platform :: Core Runtime ........................... SUCCESS [  1.842 s]
    const reactorMatch = line.match(
      /^\[INFO\]\s+(.+?)\s+\.{2,}\s+(SUCCESS|FAILURE|SKIPPED)(?:\s+\[\s*([^\]]+)\])?/
    );
    if (reactorMatch) {
      modules.push({
        name: reactorMatch[1].trim(),
        status: reactorMatch[2] as ParsedMavenModuleStatus['status'],
        durationText: reactorMatch[3]?.trim(),
      });
      continue;
    }

    // Surefire aggregate summary lines (prefer "Results:" block or class lines with no "in ...")
    // e.g. [INFO] Tests run: 21, Failures: 0, Errors: 0, Skipped: 0
    const surefireMatch = line.match(
      /Tests run:\s*(\d+),\s*Failures:\s*(\d+),\s*Errors:\s*(\d+),\s*Skipped:\s*(\d+)(?!.*--\s+in\s+)/
    );
    if (surefireMatch && !line.includes('Time elapsed:')) {
      sawTestSummary = true;
      testsRun += Number(surefireMatch[1]);
      failures += Number(surefireMatch[2]);
      errors += Number(surefireMatch[3]);
      skipped += Number(surefireMatch[4]);
      continue;
    }

    // javac error lines e.g.:
    // [ERROR] /tmp/codegen-verify-abc/features/feature-x/src/main/java/.../Foo.java:[42,18] cannot find symbol
    const javacMatch = line.match(
      /^\[ERROR\]\s+(.+?\.java):\[(\d+),(\d+)\]\s+(.+)$/
    );
    if (javacMatch) {
      const normalizedPath = normalizeSandboxJavaPath(javacMatch[1]);
      const lineNum = Number(javacMatch[2]);
      const colNum = Number(javacMatch[3]);
      const msg = javacMatch[4].trim();
      const dedupKey = `${normalizedPath}:${lineNum}:${msg}`;
      if (!seenErrors.has(dedupKey)) {
        seenErrors.add(dedupKey);
        compileErrors.push({
          filePath: normalizedPath,
          line: lineNum,
          column: colNum,
          message: msg,
        });
      }
    }
  }

  const testSummary: ParsedMavenTestSummary | null = sawTestSummary
    ? { testsRun, failures, errors, skipped }
    : null;

  return {
    modules,
    testSummary,
    compileErrors,
  };
}

function normalizeSandboxJavaPath(rawPath: string): string {
  const posix = rawPath.replace(/\\/g, '/');
  const markers = ['features/', 'platform-spi/', 'platform-core/', 'app-runtime/', 'mock-server-app/'];
  for (const m of markers) {
    const idx = posix.indexOf(m);
    if (idx >= 0) return posix.slice(idx);
  }
  return posix.replace(/^\/+/, '');
}
