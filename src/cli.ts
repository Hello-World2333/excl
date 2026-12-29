import fs from 'node:fs';
import path from 'node:path';
import { compileExcl } from './compiler.ts';
import { formatCode, type FormatLanguage, type FormatOptions } from './format.ts';

const VERSION = '0.1.33';

function usage(): string {
  return `EXCL 编译器 ${VERSION}

用法:
  excl compile <input.excl> [-o output.xcl] [--max-depth N] [--max-loops N] [--no-print-log] [--no-warnings]
  excl check <input.excl> [--max-depth N] [--max-loops N] [--no-warnings]
  excl format <input.excl|input.xcl> [-o output] [--write] [格式化选项]
  excl compile/check <input.excl> [--input <text> | --input-file <path>]
  excl version
  excl help

说明:
  - 输入为 - 时从标准输入读取。
  - --input <text> 提供 input() 的文本；--input-file <path> 从文件读取；值为 - 时从标准输入读取。
  - 未提供 --input/--input-file 时视为空输入流，input() 返回 null，hasInput() 返回 false。
  - 编译期的 print(...) 默认输出到 stderr（以 "[print] " 开头），不污染 stdout 的 XCL。
  - 只要存在 error 级诊断，整个编译失败：不写出 XCL，也不会创建或覆盖 -o 指定文件。
  - warning 输出到 stderr 但不阻断编译，仍写出 XCL 并以 0 退出。
  - --no-warnings 禁用所有 warning 诊断；error 仍照常报告。
  - format 按扩展名推断语言（.xcl 为 XCL，.excl 为 EXCL），也可用 --language 显式指定。
  - format 默认把结果写到 stdout；-o 写文件；--write 直接覆盖输入文件（不能用于 stdin）。
  - format 选项：--indent N（默认 4）、--tabs、--print-width N（默认 100，0 不折行）、
    --no-space-inside-braces、--no-final-newline、--keep-trailing-whitespace、--max-blank-lines N（默认 1）。
`;
}

interface ParsedArgs {
  command: string;
  input?: string;
  output?: string;
  programInput?: string;
  programInputFile?: string;
  maxDepth?: number;
  maxLoops?: number;
  printLog: boolean;
  warnings: boolean;
  write: boolean;
  language?: FormatLanguage;
  format: FormatOptions;
}

function parseNonNegativeInt(value: string | undefined, option: string): number {
  if (value === undefined) throw new Error(`${option} 需要一个参数`);
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${option} 需要非负整数，得到：${value}`);
  return n;
}

function parseFormatLanguage(value: string | undefined): FormatLanguage {
  if (value === undefined) throw new Error('--language 需要一个参数');
  if (value === 'excl' || value === 'xcl') return value;
  throw new Error(`--language 只支持 excl 或 xcl，得到：${value}`);
}

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {
    command: '',
    printLog: true,
    warnings: true,
    write: false,
    format: {},
  };
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--output') {
      out.output = argv[++i];
    } else if (a === '--input') {
      const value = argv[++i];
      if (value === undefined) throw new Error('--input 需要一个参数');
      out.programInput = value;
    } else if (a === '--input-file') {
      const value = argv[++i];
      if (value === undefined) throw new Error('--input-file 需要一个参数');
      out.programInputFile = value;
    } else if (a === '--max-depth') {
      out.maxDepth = Number(argv[++i]);
    } else if (a === '--max-loops') {
      out.maxLoops = Number(argv[++i]);
    } else if (a === '--no-print-log') {
      out.printLog = false;
    } else if (a === '--no-warnings') {
      out.warnings = false;
    } else if (a === '-w' || a === '--write') {
      out.write = true;
    } else if (a === '--language') {
      out.language = parseFormatLanguage(argv[++i]);
    } else if (a === '--indent') {
      out.format.indentSize = parseNonNegativeInt(argv[++i], '--indent');
    } else if (a === '--tabs') {
      out.format.useTabs = true;
    } else if (a === '--print-width') {
      out.format.printWidth = parseNonNegativeInt(argv[++i], '--print-width');
    } else if (a === '--no-space-inside-braces') {
      out.format.spaceInsideBraces = false;
    } else if (a === '--no-final-newline') {
      out.format.finalNewline = false;
    } else if (a === '--keep-trailing-whitespace') {
      out.format.trimTrailingWhitespace = false;
    } else if (a === '--max-blank-lines') {
      out.format.maxBlankLines = parseNonNegativeInt(argv[++i], '--max-blank-lines');
    } else if (a === '-h' || a === '--help') {
      out.command = 'help';
    } else if (a === '-v' || a === '--version') {
      out.command = 'version';
    } else if (!a.startsWith('-') && !out.command) {
      out.command = a;
    } else if (a === '-') {
      rest.push(a);
    } else if (a.startsWith('-')) {
      throw new Error(`未知选项：${a}`);
    } else {
      rest.push(a);
    }
  }
  if (out.programInput !== undefined && out.programInputFile !== undefined) {
    throw new Error('--input 与 --input-file 不能同时使用');
  }
  if (rest.length > 0 && out.input === undefined) out.input = rest[0];
  return out;
}

function readInput(input: string | undefined): { name: string; source: string } {
  if (!input || input === '-') {
    return { name: '<stdin>', source: fs.readFileSync(0, 'utf8') };
  }
  return { name: input, source: fs.readFileSync(input, 'utf8') };
}

function writeOutput(target: string, text: string): void {
  fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  fs.writeFileSync(target, text, 'utf8');
}

function formatLanguage(inputName: string, explicit: FormatLanguage | undefined): FormatLanguage {
  if (explicit) return explicit;
  if (inputName !== '<stdin>') {
    const ext = path.extname(inputName).toLowerCase();
    if (ext === '.xcl') return 'xcl';
  }
  return 'excl';
}

function runFormat(args: ParsedArgs): number {
  if (!args.input) {
    console.error('excl: format 需要输入文件（或 - 读取 stdin）');
    return 2;
  }
  if (args.programInput !== undefined || args.programInputFile !== undefined) {
    console.error('excl: format 不支持 --input/--input-file');
    return 2;
  }
  if (args.write && args.input === '-') {
    console.error('excl: --write 不能用于 stdin');
    return 2;
  }
  if (args.write && args.output) {
    console.error('excl: --write 与 -o 不能同时使用');
    return 2;
  }

  let input: { name: string; source: string };
  try {
    input = readInput(args.input);
  } catch (e) {
    console.error(`excl: 无法读取 ${args.input}: ${(e as Error).message}`);
    return 2;
  }

  const language = formatLanguage(input.name, args.language);
  const result = formatCode(input.source, language, args.format);

  if (args.write) {
    writeOutput(input.name, result.text);
  } else if (args.output) {
    writeOutput(args.output, result.text);
  } else {
    process.stdout.write(result.text);
  }
  return 0;
}

function main(): number {
  let args: ParsedArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`excl: ${(e as Error).message}`);
    console.error(usage());
    return 2;
  }
  if (!args.command) args.command = 'compile';
  if (args.command === 'help') {
    console.log(usage());
    return 0;
  }
  if (args.command === 'version') {
    console.log(`excl ${VERSION}`);
    return 0;
  }
  if (args.command === 'format') {
    return runFormat(args);
  }
  if (args.command !== 'compile' && args.command !== 'check') {
    console.error(`excl: 未知命令 ${args.command}`);
    console.error(usage());
    return 2;
  }
  if (!args.input) {
    console.error('excl: 需要输入文件（或 - 读取 stdin）');
    return 2;
  }

  if (args.input === '-' && (args.programInput === '-' || args.programInputFile === '-')) {
    console.error('excl: 源码与 input() 输入不能同时从 - 读取');
    return 2;
  }

  let input: { name: string; source: string };
  try {
    input = readInput(args.input);
  } catch (e) {
    console.error(`excl: 无法读取 ${args.input}: ${(e as Error).message}`);
    return 2;
  }

  let programInput = '';
  try {
    if (args.programInput !== undefined) {
      programInput = args.programInput === '-' ? fs.readFileSync(0, 'utf8') : args.programInput;
    } else if (args.programInputFile !== undefined) {
      programInput =
        args.programInputFile === '-'
          ? fs.readFileSync(0, 'utf8')
          : fs.readFileSync(args.programInputFile, 'utf8');
    }
  } catch (e) {
    const from = args.programInput === '-' ? '-' : args.programInputFile;
    console.error(`excl: 无法读取输入 ${from}: ${(e as Error).message}`);
    return 2;
  }

  const result = compileExcl(input.source, {
    maxCallDepth: Number.isFinite(args.maxDepth) ? args.maxDepth : undefined,
    maxLoopIterations: Number.isFinite(args.maxLoops) ? args.maxLoops : undefined,
    sourcePath: input.name === '<stdin>' ? undefined : path.resolve(input.name),
    disableWarnings: !args.warnings,
    input: programInput,
  });

  if (args.printLog) {
    for (const line of result.prints) console.error(`[print] ${line}`);
  }
  for (const d of result.diagnostics) {
    const sourceName = d.file ?? input.name;
    console.error(`${sourceName}:${d.line}:${d.col}: ${d.severity}: ${d.message}`);
  }

  if (result.diagnostics.some((d) => d.severity === 'error')) {
    // 编译失败时保持原子性：stdout 不输出任何 XCL，-o 文件不被创建或覆盖。
    return 1;
  }

  if (args.command === 'compile') {
    if (args.output) {
      writeOutput(args.output, result.xcl);
    } else {
      process.stdout.write(result.xcl);
    }
  }
  return 0;
}

process.exitCode = main();
