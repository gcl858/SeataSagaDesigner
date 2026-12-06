/**
 * Safe allowlisted Java utility types & static method implementations for SpEL `T(...)` expressions.
 * Used by both Project Simulator (`lib/projectSim/spelEngine.ts`) and Canvas Simulator (`lib/saga/expressionEngine.ts`).
 *
 * Security model: ONLY pure value/formatting/math/parsing utility classes are permitted.
 * Dangerous classes (`java.lang.Runtime`, `java.lang.System`, `java.lang.ProcessBuilder`,
 * `java.lang.Class`, `javax.script.*`, etc.) are rejected at parse time.
 */

const CANONICAL_ALLOWED_TYPES: Record<string, string> = {
  // java.lang.* (SpEL implicitly imports java.lang.*, so both short and FQCN are valid)
  String: 'java.lang.String',
  'java.lang.String': 'java.lang.String',
  Integer: 'java.lang.Integer',
  'java.lang.Integer': 'java.lang.Integer',
  Long: 'java.lang.Long',
  'java.lang.Long': 'java.lang.Long',
  Short: 'java.lang.Short',
  'java.lang.Short': 'java.lang.Short',
  Byte: 'java.lang.Byte',
  'java.lang.Byte': 'java.lang.Byte',
  Double: 'java.lang.Double',
  'java.lang.Double': 'java.lang.Double',
  Float: 'java.lang.Float',
  'java.lang.Float': 'java.lang.Float',
  Boolean: 'java.lang.Boolean',
  'java.lang.Boolean': 'java.lang.Boolean',
  Math: 'java.lang.Math',
  'java.lang.Math': 'java.lang.Math',

  // java.math.*
  BigDecimal: 'java.math.BigDecimal',
  'java.math.BigDecimal': 'java.math.BigDecimal',

  // java.util.*
  'java.util.Objects': 'java.util.Objects',
  'java.util.UUID': 'java.util.UUID',

  // java.time.*
  'java.time.LocalDate': 'java.time.LocalDate',
  'java.time.LocalDateTime': 'java.time.LocalDateTime',

  // Spring utilities
  'org.springframework.util.StringUtils': 'org.springframework.util.StringUtils',
};

/**
 * Unforgeable runtime sentinel representing an allowlisted SpEL `T(...)` type reference.
 */
export class SpelTypeHandle {
  public readonly className: string;

  constructor(className: string) {
    this.className = className;
  }

  toString(): string {
    return `T(${this.className})`;
  }
}

/**
 * Resolves a class name to its canonical FQCN if allowlisted, or returns `null` if disallowed.
 */
export function resolveAllowedSpelType(rawClassName: string): string | null {
  const trimmed = rawClassName.trim();
  return CANONICAL_ALLOWED_TYPES[trimmed] ?? null;
}

function generateUuidFallback(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function parseStrictInteger(val: unknown, radixArg?: unknown): number {
  const radix = radixArg === undefined ? 10 : Math.trunc(Number(radixArg));
  if (!Number.isInteger(radix) || radix < 2 || radix > 36) {
    throw new Error(`NumberFormatException: invalid radix ${String(radixArg)}`);
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) {
      throw new Error(`NumberFormatException: '${val}'`);
    }
    return Math.trunc(val);
  }
  if (val === null || val === undefined) {
    throw new Error('NumberFormatException: null');
  }
  const s = String(val);
  if (s.length === 0) {
    throw new Error('NumberFormatException: empty string');
  }
  const sign = s[0] === '-' ? -1 : 1;
  const digits = s[0] === '-' || s[0] === '+' ? s.slice(1) : s;
  if (digits.length === 0) {
    throw new Error(`NumberFormatException: '${s}'`);
  }
  for (let i = 0; i < digits.length; i += 1) {
    const d = parseInt(digits[i], radix);
    if (Number.isNaN(d) || d >= radix) {
      throw new Error(`NumberFormatException: For input string: "${s}"`);
    }
  }
  const parsed = parseInt(digits, radix);
  if (Number.isNaN(parsed)) {
    throw new Error(`NumberFormatException: For input string: "${s}"`);
  }
  return sign * parsed;
}

function parseStrictFloat(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val === null || val === undefined) {
    throw new Error('NullPointerException: cannot parse null as floating-point number');
  }
  const s = String(val).trim();
  if (!s) throw new Error('NumberFormatException: empty string');
  const num = Number(s);
  if (Number.isNaN(num)) {
    throw new Error(`NumberFormatException: For input string: "${s}"`);
  }
  return num;
}

function insertGroupingCommas(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Java `String.format(format, ...args)` implementation supporting printf-style format specifiers:
 * `%[argument_index$][flags][width][.precision]conversion`
 * Covers `%d`, `%02d`, `%07d`, `%s`, `%S`, `%-10s`, `%f`, `%.2f`, `%08.2f`, `%x`, `%X`, `%o`,
 * `%e`, `%E`, `%g`, `%G`, `%b`, `%B`, `%c`, `%C`, `%n`, `%%`, and flags `-`, `+`, ` `, `0`, `,`, `(`.
 */
export function formatJavaString(fmt: string, args: unknown[]): string {
  let implicitIdx = 0;
  let lastIdx = -1;

  const specifierRe = /%(?:(\d+)\$|<)?([-+# 0,(]*)(\d+)?(?:\.(\d+))?([bBhHsScCdoxXeEfFgGaAtT%n])/g;

  return fmt.replace(
    specifierRe,
    (
      match,
      argIndexStr: string | undefined,
      flags: string,
      widthStr: string | undefined,
      precStr: string | undefined,
      conv: string
    ) => {
      if (conv === '%') return '%';
      if (conv === 'n') return '\n';

      let argIdx: number;
      if (argIndexStr !== undefined) {
        argIdx = parseInt(argIndexStr, 10) - 1;
      } else if (match.startsWith('%<')) {
        argIdx = Math.max(0, lastIdx);
      } else {
        argIdx = implicitIdx;
        implicitIdx += 1;
      }
      lastIdx = argIdx;

      const arg = argIdx >= 0 && argIdx < args.length ? args[argIdx] : undefined;
      const width = widthStr ? parseInt(widthStr, 10) : 0;
      const precision = precStr !== undefined ? parseInt(precStr, 10) : undefined;
      const leftAlign = flags.includes('-');
      const zeroPad = flags.includes('0') && !leftAlign;
      const plusSign = flags.includes('+');
      const spaceSign = flags.includes(' ');
      const grouping = flags.includes(',');
      const negParen = flags.includes('(');

      const padResult = (text: string, prefix = ''): string => {
        const totalLen = prefix.length + text.length;
        if (width <= totalLen) return prefix + text;
        const padCount = width - totalLen;
        if (leftAlign) {
          return prefix + text + ' '.repeat(padCount);
        }
        if (zeroPad) {
          return prefix + '0'.repeat(padCount) + text;
        }
        return ' '.repeat(padCount) + prefix + text;
      };

      switch (conv) {
        case 'd': {
          if (arg === null || arg === undefined) return padResult('null');
          const num = Math.trunc(Number(arg));
          if (Number.isNaN(num)) return padResult('NaN');
          const isNeg = num < 0;
          let digits = Math.abs(num).toString(10);
          if (grouping) digits = insertGroupingCommas(digits);
          if (isNeg && negParen) {
            return padResult(`${digits})`, '(');
          }
          const sign = isNeg ? '-' : plusSign ? '+' : spaceSign ? ' ' : '';
          return padResult(digits, sign);
        }

        case 'o':
        case 'x':
        case 'X': {
          if (arg === null || arg === undefined) return padResult('null');
          const num = Math.trunc(Number(arg));
          if (Number.isNaN(num)) return padResult('NaN');
          const base = conv === 'o' ? 8 : 16;
          let text = (num >>> 0).toString(base);
          if (conv === 'X') text = text.toUpperCase();
          const altPrefix = flags.includes('#')
            ? conv === 'o'
              ? '0'
              : conv === 'X'
                ? '0X'
                : '0x'
            : '';
          return padResult(text, altPrefix);
        }

        case 'f':
        case 'e':
        case 'E':
        case 'g':
        case 'G': {
          if (arg === null || arg === undefined) return padResult('null');
          const num = Number(arg);
          if (Number.isNaN(num)) return padResult('NaN');
          const isNeg = num < 0;
          const absNum = Math.abs(num);
          const prec = precision ?? 6;
          let formatted: string;
          if (conv === 'f') {
            formatted = absNum.toFixed(prec);
          } else if (conv === 'e' || conv === 'E') {
            formatted = absNum.toExponential(prec);
            if (conv === 'E') formatted = formatted.toUpperCase();
          } else {
            formatted = absNum.toPrecision(Math.max(1, prec));
            if (conv === 'G') formatted = formatted.toUpperCase();
          }
          if (grouping && conv === 'f') {
            const [intPart, fracPart] = formatted.split('.');
            formatted =
              fracPart !== undefined
                ? `${insertGroupingCommas(intPart)}.${fracPart}`
                : insertGroupingCommas(intPart);
          }
          if (isNeg && negParen) {
            return padResult(`${formatted})`, '(');
          }
          const sign = isNeg ? '-' : plusSign ? '+' : spaceSign ? ' ' : '';
          return padResult(formatted, sign);
        }

        case 's':
        case 'S': {
          let text = arg === null || arg === undefined ? 'null' : String(arg);
          if (precision !== undefined && text.length > precision) {
            text = text.slice(0, precision);
          }
          if (conv === 'S') text = text.toUpperCase();
          if (width > text.length) {
            const pad = ' '.repeat(width - text.length);
            return leftAlign ? text + pad : pad + text;
          }
          return text;
        }

        case 'b':
        case 'B': {
          const val = arg === null || arg === undefined ? false : Boolean(arg);
          const text = conv === 'B' ? String(val).toUpperCase() : String(val);
          if (width > text.length) {
            const pad = ' '.repeat(width - text.length);
            return leftAlign ? text + pad : pad + text;
          }
          return text;
        }

        case 'c':
        case 'C': {
          if (arg === null || arg === undefined) return 'null';
          let ch =
            typeof arg === 'number'
              ? String.fromCharCode(arg)
              : String(arg).charAt(0);
          if (conv === 'C') ch = ch.toUpperCase();
          if (width > ch.length) {
            const pad = ' '.repeat(width - ch.length);
            return leftAlign ? ch + pad : pad + ch;
          }
          return ch;
        }

        default:
          return arg === null || arg === undefined ? 'null' : String(arg);
      }
    }
  );
}

/**
 * Reads an allowlisted static constant property from a `T(...)` Java class.
 */
export function readStaticTypeProperty(className: string, prop: string): unknown {
  switch (className) {
    case 'java.lang.Integer':
      if (prop === 'MAX_VALUE') return 2147483647;
      if (prop === 'MIN_VALUE') return -2147483648;
      break;
    case 'java.lang.Long':
      if (prop === 'MAX_VALUE') return Number.MAX_SAFE_INTEGER;
      if (prop === 'MIN_VALUE') return Number.MIN_SAFE_INTEGER;
      break;
    case 'java.lang.Double':
      if (prop === 'MAX_VALUE') return Number.MAX_VALUE;
      if (prop === 'MIN_VALUE') return Number.MIN_VALUE;
      if (prop === 'NaN') return Number.NaN;
      break;
    case 'java.lang.Math':
      if (prop === 'PI') return Math.PI;
      if (prop === 'E') return Math.E;
      break;
    case 'java.math.BigDecimal':
      if (prop === 'ZERO') return 0;
      if (prop === 'ONE') return 1;
      if (prop === 'TEN') return 10;
      break;
    case 'java.lang.Boolean':
      if (prop === 'TRUE') return true;
      if (prop === 'FALSE') return false;
      break;
  }
  throw new Error(`Unsupported static property '${prop}' on T(${className})`);
}

/**
 * Invokes an allowlisted static method on a `T(...)` Java class.
 */
export function invokeStaticTypeMethod(
  className: string,
  method: string,
  args: unknown[]
): unknown {
  switch (className) {
    case 'java.lang.String': {
      switch (method) {
        case 'format': {
          if (args.length === 0) {
            throw new Error('String.format() requires a format string');
          }
          const fmt = String(args[0] ?? '');
          return formatJavaString(fmt, args.slice(1));
        }
        case 'valueOf': {
          const v = args[0];
          return v === null || v === undefined ? 'null' : String(v);
        }
        case 'join': {
          const delim = String(args[0] ?? '');
          const rest = args.slice(1);
          if (rest.length === 1 && Array.isArray(rest[0])) {
            return rest[0].map((x) => (x === null || x === undefined ? 'null' : String(x))).join(delim);
          }
          return rest.map((x) => (x === null || x === undefined ? 'null' : String(x))).join(delim);
        }
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.lang.Integer':
    case 'java.lang.Short':
    case 'java.lang.Byte': {
      switch (method) {
        case 'parseInt':
        case 'parseShort':
        case 'parseByte':
        case 'valueOf':
          return parseStrictInteger(args[0], args[1]);
        case 'toString': {
          const n = parseStrictInteger(args[0]);
          const radix = args[1] !== undefined ? Math.trunc(Number(args[1])) : 10;
          return n.toString(radix);
        }
        case 'compare': {
          const a = parseStrictInteger(args[0]);
          const b = parseStrictInteger(args[1]);
          return a < b ? -1 : a > b ? 1 : 0;
        }
        case 'max':
          return Math.max(parseStrictInteger(args[0]), parseStrictInteger(args[1]));
        case 'min':
          return Math.min(parseStrictInteger(args[0]), parseStrictInteger(args[1]));
        case 'sum':
          return parseStrictInteger(args[0]) + parseStrictInteger(args[1]);
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.lang.Long': {
      switch (method) {
        case 'parseLong':
        case 'valueOf':
          return parseStrictInteger(args[0], args[1]);
        case 'toString': {
          const n = parseStrictInteger(args[0]);
          const radix = args[1] !== undefined ? Math.trunc(Number(args[1])) : 10;
          return n.toString(radix);
        }
        case 'compare': {
          const a = parseStrictInteger(args[0]);
          const b = parseStrictInteger(args[1]);
          return a < b ? -1 : a > b ? 1 : 0;
        }
        case 'max':
          return Math.max(parseStrictInteger(args[0]), parseStrictInteger(args[1]));
        case 'min':
          return Math.min(parseStrictInteger(args[0]), parseStrictInteger(args[1]));
        case 'sum':
          return parseStrictInteger(args[0]) + parseStrictInteger(args[1]);
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.lang.Double':
    case 'java.lang.Float': {
      switch (method) {
        case 'parseDouble':
        case 'parseFloat':
        case 'valueOf':
          return parseStrictFloat(args[0]);
        case 'toString':
          return String(parseStrictFloat(args[0]));
        case 'isNaN':
          return Number.isNaN(Number(args[0]));
        case 'isFinite':
          return Number.isFinite(Number(args[0]));
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.lang.Boolean': {
      switch (method) {
        case 'parseBoolean':
        case 'valueOf':
          if (typeof args[0] === 'boolean') return args[0];
          return String(args[0] ?? '').trim().toLowerCase() === 'true';
        case 'toString':
          return String(Boolean(args[0]));
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.lang.Math': {
      switch (method) {
        case 'abs':
          return Math.abs(Number(args[0]));
        case 'max':
          return Math.max(Number(args[0]), Number(args[1]));
        case 'min':
          return Math.min(Number(args[0]), Number(args[1]));
        case 'floor':
          return Math.floor(Number(args[0]));
        case 'ceil':
          return Math.ceil(Number(args[0]));
        case 'round':
          return Math.round(Number(args[0]));
        case 'pow':
          return Math.pow(Number(args[0]), Number(args[1]));
        case 'sqrt':
          return Math.sqrt(Number(args[0]));
        case 'floorDiv': {
          const a = Math.trunc(Number(args[0]));
          const b = Math.trunc(Number(args[1]));
          if (b === 0) throw new Error('ArithmeticException: / by zero');
          return Math.floor(a / b);
        }
        case 'floorMod': {
          const a = Math.trunc(Number(args[0]));
          const b = Math.trunc(Number(args[1]));
          if (b === 0) throw new Error('ArithmeticException: / by zero');
          return ((a % b) + b) % b;
        }
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.math.BigDecimal': {
      switch (method) {
        case 'valueOf': {
          if (args.length >= 2) {
            const unscaled = Number(args[0]);
            const scale = Number(args[1]);
            return unscaled / Math.pow(10, scale);
          }
          return parseStrictFloat(args[0]);
        }
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.util.Objects': {
      switch (method) {
        case 'isNull':
          return args[0] === null || args[0] === undefined;
        case 'nonNull':
          return args[0] !== null && args[0] !== undefined;
        case 'equals':
          return args[0] === args[1] || ((args[0] === null || args[0] === undefined) && (args[1] === null || args[1] === undefined));
        case 'toString':
          if (args[0] === null || args[0] === undefined) {
            return args.length >= 2 ? String(args[1]) : 'null';
          }
          return String(args[0]);
        case 'requireNonNullElse':
          return args[0] !== null && args[0] !== undefined ? args[0] : args[1];
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.util.UUID': {
      if (method === 'randomUUID') {
        return generateUuidFallback();
      }
      throw new Error(`Unsupported static method '${method}' on T(${className})`);
    }

    case 'java.time.LocalDate': {
      switch (method) {
        case 'now': {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
        case 'parse':
          return String(args[0] ?? '');
        case 'of': {
          const y = String(Math.trunc(Number(args[0]))).padStart(4, '0');
          const m = String(Math.trunc(Number(args[1]))).padStart(2, '0');
          const day = String(Math.trunc(Number(args[2]))).padStart(2, '0');
          return `${y}-${m}-${day}`;
        }
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    case 'java.time.LocalDateTime': {
      if (method === 'now') {
        return new Date().toISOString().replace('Z', '');
      }
      throw new Error(`Unsupported static method '${method}' on T(${className})`);
    }

    case 'org.springframework.util.StringUtils': {
      switch (method) {
        case 'hasText':
          return typeof args[0] === 'string' && args[0].trim().length > 0;
        case 'hasLength':
          return typeof args[0] === 'string' && args[0].length > 0;
        case 'isEmpty':
          return args[0] === null || args[0] === undefined || args[0] === '';
        default:
          throw new Error(`Unsupported static method '${method}' on T(${className})`);
      }
    }

    default:
      throw new Error(`Type reference T(${className}) is disabled by SpEL security policy`);
  }
}
