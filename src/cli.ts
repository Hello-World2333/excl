import fs from 'node:fs';
import path from 'node:path';
import { compileExcl } from './compiler.ts';
import { formatCode, type FormatLanguage } from './format.ts';
import { resolveFormatOptions } from './formatConfig.ts';

const VERSION = '0.1.36';

function usage(): string {
  return `EXCL 编译器 ${VERSION}

用法:
  excl compile <input.excl> [-o output.xcl] [--max-depth N] [--max-loops N] [--no-print-log] [--no-warnings]
  excl check <input.excl> [--max-depth N] [--max-loops N] [--no-warnings]
  excl format <input.excl|input.xcl> [-o output | --write] [--config FILE]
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
  - format 按扩展名推断语言（.xcl 为 XCL，.excl 为 EXCL）；从输入文件所在目录（stdin 用当前目录）
    向上查找最近的 .exclfmt.json，也可用 --config FILE 指定配置。
  - .exclfmt.json 支持 indentSize（默认 4，1..16）、useTabs（默认 false）、printWidth（默认 100，0 不折行）、
    spaceInsideBraces（默认 true）、finalNewline（默认 true）、trimTrailingWhitespace（默认 true）、
    maxBlankLines（默认 1，0 删除空行）。命令行不提供这些风格开关。
  - format 默认把结果写到 stdout；-o 写文件；--write（-w）直接覆盖输入文件（不能用于 stdin）。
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
  config?: string;
}

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = { command: '', printLog: true, warnings: true, write: false };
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
    } else if (a === '--config') {
      const value = argv[++i];
      if (value === undefined) throw new Error('--config 需要一个参数');
      out.config = value;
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

function formatLanguage(inputName: string): FormatLanguage {
  if (inputName !== '<stdin>' && path.extname(inputName).toLowerCase() === '.xcl') return 'xcl';
  return 'excl';
}

function runFmt(args: ParsedArgs): number {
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
  } catch (error) {
    console.error(`excl: 无法读取 ${args.input}: ${(error as Error).message}`);
    return 2;
  }

  const startDir = input.name === '<stdin>' ? process.cwd() : path.dirname(path.resolve(input.name));
  let options;
  try {
    options = resolveFormatOptions(startDir, args.config).options;
  } catch (error) {
    console.error(`excl: ${(error as Error).message}`);
    return 2;
  }

  const result = formatCode(input.source, formatLanguage(input.name), options, {
    filePath: input.name === '<stdin>' ? undefined : path.resolve(input.name),
  });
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
  } catch (error) {
    console.error(`excl: ${(error as Error).message}`);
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
    return runFmt(args);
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
  } catch (error) {
    console.error(`excl: 无法读取 ${args.input}: ${(error as Error).message}`);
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
  } catch (error) {
    const from = args.programInput === '-' ? '-' : args.programInputFile;
    console.error(`excl: 无法读取输入 ${from}: ${(error as Error).message}`);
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