import { buildZipArchive } from '../../saga/zipBuilder';
import type { LoadedProjectBundle } from '../types';
import { buildFeatureBlueprintIR } from './ir/irBuilder';
import { analyzeCodegenReadiness } from './ir/readinessAnalyzer';
import type {
  CodegenOptions,
  CodegenTargetPlugin,
  FeatureBlueprintIR,
  GeneratedProjectTree,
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
