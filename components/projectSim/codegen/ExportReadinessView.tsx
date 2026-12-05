'use client';

import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Layers } from 'lucide-react';
import type { Locale } from '@/lib/saga/i18n';
import type {
  ReadinessReport,
  TargetRuntimeParityInfo,
} from '@/lib/projectSim/codegen/ir/types';

interface ExportReadinessViewProps {
  locale: Locale;
  reportsByFeature: Record<string, ReadinessReport>;
  targets: TargetRuntimeParityInfo[];
  selectedTargetId: string;
}

export default function ExportReadinessView({
  locale,
  reportsByFeature,
  targets,
  selectedTargetId,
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

  const allReady = totals.blockers === 0;
  const activeTarget = targets.find((t) => t.id === selectedTargetId) ?? targets[0];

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
                    ? '已就緒：可轉換為純 Java Spring Boot 多模組專案'
                    : 'Ready to Export: Pure Java Spring Boot Multi-Module Project'
                  : isZh
                    ? `發現 ${totals.blockers} 項阻斷問題，建議修正後匯出`
                    : `${totals.blockers} blocker(s) detected — review before exporting`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {isZh
                  ? `${totals.blockers} 阻斷 · ${totals.warnings} 警告 · ${totals.infos} 資訊 · 零狀態機引擎依賴`
                  : `${totals.blockers} blockers · ${totals.warnings} warnings · ${totals.infos} info · Zero state-machine runtime`}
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
      </div>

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

              return (
                <div key={f.id} className="px-4 py-2.5 flex items-start gap-2.5">
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${tone}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono text-[11px] text-slate-400">{f.id}</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {isZh ? f.messageZh : f.messageEn}
                      </span>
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
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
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
