import type { ScriptStmtIR, TranspiledScriptIR } from '../../ir/types';
import { emitJavaCondition, emitJavaExpr } from './javaExprEmitter';

function mapDeclaredType(groovyType: string, initKind: string): string {
  switch (groovyType) {
    case 'int':
      return 'int';
    case 'long':
      return 'long';
    case 'boolean':
      return 'boolean';
    case 'String':
      return 'String';
    case 'Map':
      return 'Map<String, Object>';
    case 'List':
      return 'List<Object>';
    case 'def':
      if (initKind === 'map') return 'Map<String, Object>';
      if (initKind === 'list') return 'List<Object>';
      return 'Object';
    default:
      return groovyType.startsWith('Map') ? 'Map<String, Object>' : 'Object';
  }
}

function wrapInitializerForType(javaType: string, exprCode: string): string {
  if (javaType === 'int') {
    return `ExprOps.toInt(${exprCode}, 0)`;
  }
  if (javaType === 'String') {
    return `ExprOps.str(${exprCode})`;
  }
  if (javaType === 'boolean') {
    return `ExprOps.toBool(${exprCode})`;
  }
  return exprCode;
}

function emitScriptStmts(
  stmts: ScriptStmtIR[],
  indent: string,
  rootVar: string,
  localVars: Set<string>,
  varTypes: Map<string, string>
): string[] {
  const lines: string[] = [];

  for (const stmt of stmts) {
    switch (stmt.kind) {
      case 'comment':
        lines.push(`${indent}// ${stmt.text}`);
        break;

      case 'var-decl': {
        const javaType = mapDeclaredType(stmt.declaredType, stmt.initializer.kind);
        const rhs = emitJavaExpr(stmt.initializer, { rootVar, localVars });
        const wrapped = wrapInitializerForType(javaType, rhs);
        localVars.add(stmt.name);
        varTypes.set(stmt.name, javaType);
        lines.push(`${indent}${javaType} ${stmt.name} = ${wrapped};`);
        break;
      }

      case 'assign': {
        const rhs = emitJavaExpr(stmt.value, { rootVar, localVars });
        const existingType = varTypes.get(stmt.target);
        if (localVars.has(stmt.target)) {
          const wrapped = existingType ? wrapInitializerForType(existingType, rhs) : rhs;
          lines.push(`${indent}${stmt.target} = ${wrapped};`);
        } else {
          lines.push(`${indent}${rootVar}.put("${stmt.target}", ${rhs});`);
        }
        break;
      }

      case 'if': {
        const cond = emitJavaCondition(stmt.condition, { rootVar, localVars });
        lines.push(`${indent}if (${cond}) {`);
        lines.push(
          ...emitScriptStmts(
            stmt.thenBranch,
            indent + '    ',
            rootVar,
            new Set(localVars),
            new Map(varTypes)
          )
        );
        if (stmt.elseBranch && stmt.elseBranch.length > 0) {
          lines.push(`${indent}} else {`);
          lines.push(
            ...emitScriptStmts(
              stmt.elseBranch,
              indent + '    ',
              rootVar,
              new Set(localVars),
              new Map(varTypes)
            )
          );
        }
        lines.push(`${indent}}`);
        break;
      }

      case 'map-remove': {
        const keyCode = emitJavaExpr(stmt.key, { rootVar, localVars });
        lines.push(`${indent}${stmt.mapVar}.remove(${keyCode});`);
        break;
      }

      case 'map-put': {
        const keyCode = emitJavaExpr(stmt.key, { rootVar, localVars });
        const valCode = emitJavaExpr(stmt.value, { rootVar, localVars });
        lines.push(`${indent}${stmt.mapVar}.put(ExprOps.str(${keyCode}), ${valCode});`);
        break;
      }

      case 'return': {
        if (stmt.value) {
          const valCode = emitJavaExpr(stmt.value, { rootVar, localVars });
          lines.push(`${indent}return ${valCode};`);
        } else {
          lines.push(`${indent}return null;`);
        }
        break;
      }

      case 'expr-stmt': {
        const exprCode = emitJavaExpr(stmt.expr, { rootVar, localVars });
        lines.push(`${indent}// expr: ${exprCode}`);
        break;
      }
    }
  }

  return lines;
}

/**
 * Emits a pure Java private helper method body for a transpiled `ScriptTask`.
 */
export function emitJavaScriptHelperMethod(
  methodName: string,
  script: TranspiledScriptIR
): string {
  const localVars = new Set<string>();
  const varTypes = new Map<string, string>();
  const bodyLines = emitScriptStmts(script.statements, '        ', 'ctxMap', localVars, varTypes);
  const hasExplicitReturn = script.statements.some((s) => s.kind === 'return');

  const headerComment =
    script.confidence === 'exact'
      ? `    /** Pure Java method transpiled cleanly from ${script.language} ScriptTask (zero scripting runtime). */`
      : `    /** Transpiled from ${script.language} ScriptTask (confidence=${script.confidence}; review recommended). */`;

  const lines: string[] = [
    headerComment,
    `    private Object ${methodName}(ExecutionContext ctx) {`,
    `        Map<String, Object> ctxMap = ctx.asMap();`,
    ...bodyLines,
  ];
  if (!hasExplicitReturn) {
    lines.push('        return ctxMap;');
  }
  lines.push('    }');
  return lines.join('\n');
}
