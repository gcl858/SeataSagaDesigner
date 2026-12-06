import { buildZipArchive } from '../../saga/zipBuilder';
import type { LoadedProjectBundle } from '../types';
import { buildFeatureBlueprintIR } from './ir/irBuilder';
import { analyzeCodegenReadiness } from './ir/readinessAnalyzer';
import type {
  CodegenOptions,
  CodegenTargetPlugin,
  FeatureBlueprintIR,
  GeneratedProjectTree,
  MergeDiffEntry,
  ReadinessReport,
  TargetRuntimeId,
  TargetRuntimeParityInfo,
} from './ir/types';
import { DotNetAspNetCoreTargetPlugin } from './targets/dotnetAspNetCore';
import { JavaSpringBootTargetPlugin } from './targets/javaSpringBoot';

const TARGET_PLUGINS: Record<TargetRuntimeId, CodegenTargetPlugin> = {
  'java-spring-boot': JavaSpringBootTargetPlugin,
  'dotnet-aspnet-core': DotNetAspNetCoreTargetPlugin,
};

export function listCodegenTargets(): TargetRuntimeParityInfo[] {
  return Object.values(TARGET_PLUGINS).map((p) => p.info);
}

export function getCodegenTargetPlugin(target: TargetRuntimeId): CodegenTargetPlugin {
  const plugin = TARGET_PLUGINS[target];
  if (!plugin) {
    throw new Error(`Unsupported codegen target: ${target}`);
  }
  return plugin;
}

export function compileBundlesToProject(
  bundles: LoadedProjectBundle[],
  options: CodegenOptions
): {
  blueprints: FeatureBlueprintIR[];
  readinessReports: Record<string, ReadinessReport>;
  tree: GeneratedProjectTree;
} {
  const blueprints = bundles.map((b) => buildFeatureBlueprintIR(b));
  const readinessReports: Record<string, ReadinessReport> = {};
  bundles.forEach((bundle, idx) => {
    const bp = blueprints[idx];
    readinessReports[bp.featureId] = analyzeCodegenReadiness(bp, bundle);
  });

  const plugin = getCodegenTargetPlugin(options.target);
  const tree = plugin.emit(blueprints, options);

  return { blueprints, readinessReports, tree };
}

export function buildProjectZipBytes(tree: GeneratedProjectTree): Uint8Array {
  const prefix = tree.rootFolderName.replace(/\/+$/, '');
  return buildZipArchive(
    tree.files.map((f) => ({
      path: `${prefix}/${f.path}`,
      content: f.content,
    }))
  );
}

/**
 * Builds an incremental patch ZIP containing only files that should be written to an existing
 * base project (CREATE, POM_PATCH, SAFE_UPDATE, MANIFEST_MERGE, and user-approved conflicts).
 */
export function buildMergePatchZipBytes(
  entries: MergeDiffEntry[],
  conflictResolutions: Record<string, 'keep' | 'overwrite'>
): { bytes: Uint8Array; fileCount: number } {
  const toWrite = entries.filter((entry) => {
    if (entry.action === 'UNCHANGED' || entry.action === 'PRESERVE_SCAFFOLD') {
      return false;
    }
    if (entry.action === 'USER_MODIFIED_CONFLICT') {
      return conflictResolutions[entry.path] === 'overwrite';
    }
    return true;
  });

  return {
    bytes: buildZipArchive(
      toWrite.map((e) => ({
        path: e.path,
        content: e.nextContent,
      }))
    ),
    fileCount: toWrite.length,
  };
}
