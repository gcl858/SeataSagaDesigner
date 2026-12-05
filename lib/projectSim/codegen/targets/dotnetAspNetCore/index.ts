import type { CodegenTargetPlugin } from '../../ir/types';

/**
 * Planned .NET 9 (ASP.NET Core) target plugin sharing the identical language-agnostic
 * `FeatureBlueprintIR`, `StructuredStmtIR`, `ExprIR`, and Base + Feature architecture.
 */
export const DotNetAspNetCoreTargetPlugin: CodegenTargetPlugin = {
  id: 'dotnet-aspnet-core',
  info: {
    id: 'dotnet-aspnet-core',
    labelZh: '.NET 9 ASP.NET Core（架構預留・規劃中）',
    labelEn: '.NET 9 ASP.NET Core (Planned Target)',
    status: 'planned',
    stackSummary: 'C# 13 / .NET 9 · ASP.NET Core · EF Core · IHttpClientFactory · xUnit · NetArchTest',
    architectureMapping: [
      { concept: 'Platform Base', implementation: 'Platform.Spi.csproj + Platform.Core.csproj + App.Runtime.csproj' },
      { concept: 'Pluggable Feature', implementation: 'Features/Feature.<Id>/ + IFeatureModule + AddFeatureModule() DI' },
      { concept: 'Orchestration', implementation: 'Pure C# async/await Orchestrator services (zero workflow engine)' },
      { concept: 'Compensation', implementation: 'CompensationScope (IAsyncDisposable LIFO stack)' },
      { concept: 'External Hosts', implementation: 'Typed HttpClient via IHttpClientFactory + Polly Resilience' },
      { concept: 'Testing', implementation: 'xUnit + WebApplicationFactory E2E + NetArchTest module boundaries' },
    ],
  },

  emit() {
    throw new Error(
      'The .NET ASP.NET Core emitter is planned for the next phase; select Java Spring Boot to export now.'
    );
  },
};
