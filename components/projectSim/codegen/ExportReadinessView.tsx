'use client';

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Info,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  CodegenOptions,
  CoordinateValidationIssue,
  GeneratedProjectTree,
  ReadinessReport,
  StaticAuditReport,
  TargetRuntimeParityInfo,
} from '@/lib/projectSim/codegen/ir/types';

interface ExportReadinessViewProps {
  locale: Locale;
  reportsByFeature: Record<string, ReadinessReport>;
  targets: TargetRuntimeParityInfo[];
  selectedTargetId: string;
  options: CodegenOptions;
  coordinateIssues: CoordinateValidationIssue[];
  staticAudit: StaticAuditReport;
  tree: GeneratedProjectTree;
  onJumpToCode: (filePath: string, startLine?: number, endLine?: number) => void;
}

export default function ExportReadinessView({
  locale,
  reportsByFeature,
  targets,
  selectedTargetId,
  options,
  coordinateIssues,
  staticAudit,
  tree,
  onJumpToCode,
}: ExportReadinessViewProps) {
  const isZh = locale === 'zh-TW';
  const featureEntries = Object.entries(reportsByFeature);

  const totals = featureEntries.reduce(
    (acc, [, r]) => {
      acc.blockers += r.blockerCount;
      acc.warnings += r.warningCount;
      acc.infos += r.infoCount;
      acc.endpoints += r.metrics.entryEndpointCount;
      acc.flows += r.metrics.flowCount;
      acc.externalOps += r.metrics.externalOpCount;
      acc.models += r.metrics.modelCount;
      acc.scenarios += r.metrics.scenarioCount;
      acc.exactScripts += r.metrics.exactScriptCount;
      acc.javaServices += r.metrics.javaServiceCount;
      return acc;
    },
    {
      blockers: 0,
      warnings: 0,
      infos: 0,
      endpoints: 0,
      flows: 0,
      externalOps: 0,
      models: 0,
      scenarios: 0,
      exactScripts: 0,
      javaServices: 0,
    }
  );

  const totalBlockers = totals.blockers + coordinateIssues.length + staticAudit.errorCount;
  const allReady = totalBlockers === 0;
  const activeTarget = targets.find((t) => t.id === selectedTargetId) ?? targets[0];

  const resolveFileForFinding = (fileHint?: string, targetHint?: string): string | null => {
    if (fileHint) {
      const fileName = fileHint.split('/').pop()?.replace(/\.(saga\.yaml|yaml|yml|json)$/i, '');
      const exact = tree.files.find(
        (f) => f.path.endsWith(fileHint) || (fileName && f.path.toLowerCase().includes(fileName.toLowerCase()))
      );
      if (exact) return exact.path;
    }
    if (targetHint) {
      const parts = targetHint.split('.');
      const last = parts[parts.length - 1];
      const loc = tree.nodeLocations?.find((nl) => nl.nodeId === last || nl.flowId === targetHint);
      if (loc) return loc.filePath;
      const byName = tree.files.find((f) => f.path.toLowerCase().includes(last.toLowerCase()));
      if (byName) return byName.path;
    }
    return null;
  };

  const enterpriseChecklist: Array<{
    key: string;
    enabled: boolean;
    labelZh: string;
    labelEn: string;
    filePath?: string;
  }> = [
    {
      key: 'dto',
      enabled: true,
      labelZh: options.dtoStyle === 'record' ? 'Java Record DTO + @Schema 驗證' : 'POJO + Builder DTO + @Schema 驗證',
      labelEn: options.dtoStyle === 'record' ? 'Java Record DTO + @Schema Validation' : 'POJO + Builder DTO + @Schema Validation',
      filePath: tree.files.find((f) => f.path.includes('/dto/') && f.language === 'java')?.path,
    },
    {
      key: 'obs',
      enabled: options.includeObservability,
      labelZh: 'Actuator 探針 · Prometheus · OTel · 分組 OpenAPI',
      labelEn: 'Actuator Probes · Prometheus · OTel · Grouped OpenAPI',
      filePath: tree.files.find((f) => f.path.endsWith('OpenApiConfig.java'))?.path,
    },
    {
      key: 'logs',
      enabled: options.includeStructuredLogging,
      labelZh: 'Spring Boot 3.4 結構化日誌 + MDC 追蹤',
      labelEn: 'Spring Boot 3.4 Structured Logging + MDC Tracing',
      filePath: tree.files.find((f) => f.path.endsWith('logback-spring.xml'))?.path,
    },
    {
      key: 'mvnw',
      enabled: options.includeMavenWrapper && options.packageMode !== 'feature-module-only',
      labelZh: 'Maven Wrapper 3.9.9（./mvnw · mvnw.cmd）',
      labelEn: 'Maven Wrapper 3.9.9 (./mvnw · mvnw.cmd)',
      filePath: tree.files.find((f) => f.path === 'mvnw')?.path,
    },
    {
      key: 'ci',
      enabled: options.includeCiWorkflow && options.packageMode !== 'feature-module-only',
      labelZh: 'GitHub Actions 自動化建置與驗證管線',
      labelEn: 'GitHub Actions Build & ArchUnit CI Pipeline',
      filePath: tree.files.find((f) => f.path === '.github/workflows/ci.yml')?.path,
    },
    {
      key: 'audit',
      enabled: staticAudit.passed,
      labelZh: `離線靜態稽核 ${staticAudit.passCount}/${staticAudit.checks.length} 全數通過`,
      labelEn: `Offline Static Audit ${staticAudit.passCount}/${staticAudit.checks.length} Passed`,
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/40 dark:bg-slate-950/40">
      {/* Top Readiness Summary Strip */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {allReady ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {allReady
                  ? isZh
                    ? '已就緒：可轉換為企業級純 Java Spring Boot 多模組專案'
                    : 'Ready to Export: Enterprise Pure Java Spring Boot Project'
                  : isZh
                    ? `發現 ${totalBlockers} 項阻斷問題，建議修正後匯出`
                    : `${totalBlockers} blocker(s) detected — resolve before exporting`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {isZh
                  ? `${totalBlockers} 阻斷 · ${totals.warnings} 警告 · ${totals.infos} 資訊 · 零狀態機引擎依賴 · ${tree.nodeLocations?.length ?? 0} 個可追蹤節點`
                  : `${totalBlockers} blockers · ${totals.warnings} warnings · ${totals.infos} info · Zero state-machine runtime · ${tree.nodeLocations?.length ?? 0} traceable nodes`}
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {featureEntries.length} {isZh ? '個 Feature 模組' : 'feature module(s)'}
          </span>
        </div>

        {/* Quantitative Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3">
          {[
            { label: isZh ? 'REST 入口' : 'Entry APIs', value: totals.endpoints },
            { label: isZh ? '純 Java 流程' : 'Java Flows', value: totals.flows },
            { label: isZh ? '外部主機 API' : 'Host Ops', value: totals.externalOps },
            { label: isZh ? 'DTO 模型' : 'DTO Models', value: totals.models },
            { label: isZh ? '既有 Java Bean' : 'Java Services', value: totals.javaServices },
            { label: isZh ? 'JUnit 情境' : 'E2E Tests', value: totals.scenarios },
          ].map((m) => (
            <div
              key={m.label}
              className="rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3 py-2"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
              <div className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {m.value}
              </div>
            </div>
          ))}
        </div>

        {/* Enterprise Production Readiness Strip */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-2">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>{isZh ? '企業生產就緒度項目' : 'Enterprise Production Readiness'}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 text-xs">
            {enterpriseChecklist.map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-2 py-0.5 min-w-0">
                <span
                  className={`truncate ${
                    item.enabled
                      ? 'text-slate-700 dark:text-slate-200'
                      : 'text-slate-400 dark:text-slate-500 line-through'
                  }`}
                >
                  {isZh ? item.labelZh : item.labelEn}
                </span>
                {item.enabled && item.filePath && (
                  <button
                    type="button"
                    onClick={() => onJumpToCode(item.filePath!)}
                    className="inline-flex items-center gap-0.5 text-[11px] text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isZh ? '檢視' : 'View'}</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Coordinate validation errors if any */}
      {coordinateIssues.length > 0 && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/70 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-red-100 dark:border-red-900/60 flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-400">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{isZh ? 'Maven 座標／套件名稱設定異常' : 'Invalid Maven Coordinates / Java Package'}</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {coordinateIssues.map((issue) => (
              <div key={issue.field} className="px-4 py-2.5 text-xs flex items-center gap-2">
                <span className="font-mono text-[11px] text-red-600 dark:text-red-400 shrink-0">
                  {issue.field}
                </span>
                <span className="text-slate-700 dark:text-slate-200">
                  {isZh ? issue.messageZh : issue.messageEn}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Findings List per Feature */}
      {featureEntries.map(([featureId, report]) => (
        <div
          key={featureId}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
        >
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold font-mono text-slate-800 dark:text-slate-200">
              feature-{featureId}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {report.metrics.exactScriptCount > 0 &&
                (isZh
                  ? `${report.metrics.exactScriptCount} ScriptTask 精確轉純 Java · `
                  : `${report.metrics.exactScriptCount} exact ScriptTask(s) · `)}
              {report.findings.length} {isZh ? '項診斷紀錄' : 'diagnostic items'}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {report.findings.map((f) => {
              const Icon =
                f.severity === 'blocker'
                  ? AlertCircle
                  : f.severity === 'warning'
                    ? AlertTriangle
                    : Info;
              const tone =
                f.severity === 'blocker'
                  ? 'text-red-600 dark:text-red-400'
                  : f.severity === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-sky-600 dark:text-sky-400';

              const jumpTarget = resolveFileForFinding(f.file, f.target);

              return (
                <div key={f.id} className="px-4 py-2.5 flex items-start gap-2.5">
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${tone}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono text-[11px] text-slate-400">{f.id}</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {isZh ? f.messageZh : f.messageEn}
                        </span>
                      </div>
                      {jumpTarget && (
                        <button
                          type="button"
                          onClick={() => onJumpToCode(jumpTarget)}
                          className="inline-flex items-center gap-0.5 text-[11px] text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                        >
                          <span>{isZh ? '定位程式碼' : 'Locate Code'}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {(f.file || f.target) && (
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {[f.file, f.target].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {(f.remediationZh || f.remediationEn) && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isZh ? f.remediationZh : f.remediationEn}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* Multi-Target Base + Feature Architecture Parity Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isZh
                ? `架構映射藍圖 — ${activeTarget.labelZh}`
                : `Architecture Mapping — ${activeTarget.labelEn}`}
            </h4>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {activeTarget.stackSummary}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] text-slate-500 dark:text-slate-400">
                <th className="py-2 px-4 font-medium w-44">
                  {isZh ? '架構層 / 概念' : 'Architecture Layer'}
                </th>
                <th className="py-2 px-4 font-medium">
                  {isZh ? '目標技術實作（共享 FeatureBlueprintIR）' : 'Target Implementation (Shared IR)'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeTarget.architectureMapping.map((row) => (
                <tr key={row.concept}>
                  <td className="py-2 px-4 font-medium text-slate-700 dark:text-slate-300">
                    {row.concept}
                  </td>
                  <td className="py-2 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {row.implementation}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
