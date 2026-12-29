import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compileExcl } from '../src/compiler.ts';
import { formatCode, formatExcl, formatXcl } from '../src/format.ts';
import {
  FORMAT_CONFIG_FILENAME,
  parseFormatConfig,
  resolveFormatOptions,
} from '../src/formatConfig.ts';

test('EXCL format: tight bindings, indentation and idempotence', () => {
  const source = `f = fn(a : number b:string="x" {
if (gt($a 0) fn({
print("hi" $b)
return($a)
}) fn({return(0)}))
})
print($f(1 "z"))
`;
  const formatted = formatExcl(source).text;
  assert.equal(
    formatted,
    `f=fn(a:number b:string="x" {
    if(gt($a 0) fn({
        print("hi" $b)
        return($a)
    }) fn({ return(0) }))
})
print($f(1 "z"))
`,
  );
  assert.equal(formatExcl(formatted).text, formatted);
  const result = compileExcl(formatted);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['hi z', '1']);
});

test('EXCL format: preserves macro keys and whitespace-sensitive separations', () => {
  const source = `#define - line()
#define . |
#define 123abc word
f=fn(x:word[] {
    return($x)
})
arr:word[]=["a" "b"]
f($arr []) // empty array argument stays separate
f($arr[])
f($arr[0])
# 123abc 123abc
me love this number . rep(join(6 1e1) 2) -
`;
  const formatted = formatExcl(source).text;
  assert.match(formatted, /#define - line\(\)/);
  assert.match(formatted, /#define \. \|/);
  assert.match(formatted, /#define 123abc word/);
  assert.match(formatted, /f\(\$arr \[\]\) \/\/ empty array argument stays separate/);
  assert.match(formatted, /f\(\$arr\[\]\)/);
  assert.match(formatted, /f\(\$arr\[0\]\)/);
  assert.match(formatted, /# 123abc 123abc/);
  assert.match(formatted, /me love this number \. rep\(join\(6 1e1\) 2\) -/);
  assert.equal(formatExcl(formatted).text, formatted);
});

test('EXCL format: compiled output and prints are unchanged', () => {
  const source = `#define - line()
#define . |
type<{name:string age:number}>("Person")
p:Person={name="Ada" age=36}
show=fn(x:number { return("n") })
show=fn(x:string { return("s") })
fmt=fn(a:string b:number=1 { return(add($a toString($b))) })
o={call=$show data=[1 2 3] text="hi"}
if(gt(getLength($o.data) 2) fn({
    print($show(1) $fmt("a") $o.call(9))
}) fn({
    print("no")
}))
print($p.name $o.data[2])
me love this number . | -
`;
  const formatted = formatExcl(source).text;
  const before = compileExcl(source);
  const after = compileExcl(formatted);
  assert.deepEqual(before.diagnostics, []);
  assert.deepEqual(after.diagnostics, []);
  assert.deepEqual(after.prints, before.prints);
  assert.equal(after.xcl, before.xcl);
  assert.equal(formatExcl(formatted).text, formatted);
});

test('EXCL format: default style and configurable options', () => {
  const source = `f=fn(a:number {
    x={a=1 b=2}



    print("aaaaaaaa" "bbbbbbbb" "cccccccc" "dddddddd")
})
if(gt(1 0) fn({ f(1) }) fn({ print("no") }))
`;
  const twoSpaces = formatExcl(source, { indentSize: 2 }).text;
  assert.match(twoSpaces, /\n  x=\{ a=1 b=2 \}/);
  assert.equal(twoSpaces.includes('\n\n\n'), false);
  assert.equal(formatExcl('x={a=1 b=2}').text, 'x={ a=1 b=2 }\n');
  assert.equal(formatExcl('x=1   \n').text, 'x=1\n');
  assert.equal(formatExcl(source, { useTabs: true }).text.includes('\tprint('), true);
  assert.equal(formatExcl('x={a=1 b=2}').text, 'x={ a=1 b=2 }\n');
  assert.equal(formatExcl('x={a=1 b=2}', { spaceInsideBraces: false }).text, 'x={a=1 b=2}\n');
  assert.equal(formatExcl('x=1', { finalNewline: false }).text, 'x=1');
  assert.equal(formatExcl('x=1\n\n\n\ny=2\n', { maxBlankLines: 2 }).text, 'x=1\n\n\ny=2\n');
  assert.equal(formatExcl('x=1\n\n\n\ny=2\n', { maxBlankLines: 0 }).text, 'x=1\ny=2\n');
  assert.equal(formatExcl('x=1 // c   \n', { trimTrailingWhitespace: false }).text, 'x=1 // c   \n');
  assert.equal(formatExcl('x=1 // c   \n', { trimTrailingWhitespace: true }).text, 'x=1 // c\n');
  const wrapped = formatExcl(source, { printWidth: 36 }).text;
  assert.ok(wrapped.split('\n').some((line) => line.trim() === '})'));
  const result = compileExcl(wrapped);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['aaaaaaaa bbbbbbbb cccccccc dddddddd']);
});

test('EXCL format: top-level word output and directives are not rewritten into extra XCL lines', () => {
  const source =
    'me love this number very long sequence of words that should exceed the print width limit for sure really long yes\n';
  assert.equal(formatExcl(source, { printWidth: 30 }).text, source);
});


test('EXCL format: protects mixed-token macro keys and included macro definitions', () => {
  const mixed = `#define a|b "ok"
#define a{b "brace"
print(a|b a{b)
`;
  const formatted = formatExcl(mixed).text;
  assert.match(formatted, /print\(a\|b a\{b\)/);
  const mixedResult = compileExcl(formatted);
  assert.deepEqual(mixedResult.diagnostics, []);
  assert.deepEqual(mixedResult.prints, ['ok brace']);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-macro-fmt-'));
  try {
    const macrosPath = path.join(dir, 'macros.excl');
    const mainPath = path.join(dir, 'main.excl');
    fs.writeFileSync(macrosPath, '#define a|b "included"\n', 'utf8');
    const main = '#include "macros.excl"\nprint(a|b)\n';
    fs.writeFileSync(mainPath, main, 'utf8');

    const included = formatExcl(main, {}, { filePath: mainPath }).text;
    assert.match(included, /print\(a\|b\)/);
    const before = compileExcl(main, { sourcePath: mainPath });
    const after = compileExcl(included, { sourcePath: mainPath });
    assert.deepEqual(before.diagnostics, []);
    assert.deepEqual(after.diagnostics, []);
    assert.deepEqual(after.prints, before.prints);
    assert.deepEqual(after.prints, ['included']);

    const overlay = formatExcl(main, {}, {
      filePath: mainPath,
      readFile: (filePath) =>
        path.resolve(filePath) === path.resolve(macrosPath) ? '#define a|b "overlay"\n' : undefined,
    }).text;
    assert.match(overlay, /print\(a\|b\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('XCL format: ignores source whitespace, honors line() and supports width/indent options', () => {
  const source = '  me   welcome you   line()  me love   this number | 6 1e1 6 1e1\n';
  assert.equal(
    formatXcl(source).text,
    'me welcome you line()\nme love this number | 6 1e1 6 1e1\n',
  );
  assert.equal(formatXcl('lr( me   you ) line() me air').text, 'lr(me you) line()\nme air\n');
  const longCall =
    'verylongword here and lr(one two three four five six seven eight nine ten eleven twelve) line() end';
  const wrapped = formatXcl(longCall, { printWidth: 40, indentSize: 2 }).text;
  assert.equal(
    wrapped,
    `verylongword here and
  lr(
    one two three four five six seven
    eight nine ten eleven twelve
  ) line()
end
`,
  );
  assert.equal(formatXcl(wrapped, { printWidth: 40, indentSize: 2 }).text, wrapped);
  assert.equal(
    formatXcl(longCall, { printWidth: 40, indentSize: 2, wrapMode: 'onePerLine' }).text,
    `verylongword here and
  lr(
    one
    two
    three
    four
    five
    six
    seven
    eight
    nine
    ten
    eleven
    twelve
  ) line()
end
`,
  );
  assert.equal(
    formatXcl(longCall, { printWidth: 0 }).text,
    'verylongword here and lr(one two three four five six seven eight nine ten eleven twelve) line()\nend\n',
  );
  assert.ok(formatXcl(longCall, { printWidth: 40, indentSize: 2 }).text.includes('\n  lr('));
});

test('EXCL format: linePipeIndent handles line(), newline word and macro expansion', () => {
  assert.equal(formatExcl('word line() | word\n').text, 'word line()\n    | word\n');
  assert.equal(formatExcl('word newline | word\n').text, 'word newline\n    | word\n');
  assert.equal(formatExcl('word line()\n    | word\n').text, 'word line()\n    | word\n');
  assert.equal(
    formatExcl('#define - line()\n#define . |\nword - . word\n').text,
    '#define - line()\n#define . |\nword -\n    . word\n',
  );
  assert.equal(
    formatExcl('#define - line()\n#define . |\nword - .\n    word\n').text,
    '#define - line()\n#define . |\nword -\n    . word\n',
  );
  const semanticSource = '#define - line()\n#define . |\nword - .\n    hello\n';
  const semanticFormatted = formatExcl(semanticSource).text;
  const before = compileExcl(semanticSource);
  const after = compileExcl(semanticFormatted);
  assert.deepEqual(after.diagnostics, []);
  assert.equal(after.xcl.replace(/\s+/g, ' '), before.xcl.replace(/\s+/g, ' '));
  assert.equal(
    formatExcl('word line() | word\n', { linePipeIndent: false }).text,
    'word line()\n| word\n',
  );
  assert.equal(
    formatExcl('word line() | word\n', { linePipeIndent: false, breakAfterNewline: false }).text,
    'word line() | word\n',
  );
  assert.equal(
    formatExcl('word line() | word\n', { continuationIndentSize: 2 }).text,
    'word line()\n  | word\n',
  );
  assert.equal(
    formatExcl('word line() word\n').text,
    'word line()\nword\n',
  );
  assert.equal(
    formatExcl('word line() word\n', { breakAfterNewline: false }).text,
    'word line() word\n',
  );
  const roundtrip = formatExcl('#define - line()\n#define . |\nword - . word\n').text;
  assert.equal(formatExcl(roundtrip).text, roundtrip);
});

test('EXCL format: layout options for brackets, objects, declarations and comments', () => {
  assert.equal(formatExcl('x=[1 2]\n').text, 'x=[1 2]\n');
  assert.equal(
    formatExcl('x=[1 2]\n', { spaceInsideBrackets: true }).text,
    'x=[ 1 2 ]\n',
  );
  assert.equal(
    formatExcl('o={a=1 b=2}\n', { objectWrap: 'always' }).text,
    'o={\n    a=1\n    b=2\n}\n',
  );
  assert.equal(
    formatExcl('o={\n a=1\n b=2\n}\n', { objectWrap: 'never' }).text,
    'o={ a=1 b=2 }\n',
  );
  const fnWithObject = 'f=fn(a:number {\n  x={a=1 b=2}\n  print($a)\n})\n';
  assert.equal(
    formatExcl(fnWithObject, { objectWrap: 'never' }).text,
    'f=fn(a:number {\n    x={ a=1 b=2 }\n    print($a)\n})\n',
  );
  assert.equal(
    formatExcl('f=fn(a:number {\n  print($a)\n})\n', { closingBracketOnOwnLine: false }).text,
    'f=fn(a:number {\n    print($a) })\n',
  );
  assert.equal(
    formatExcl('arr=[1 2 3 4 5 6]\n', { wrapMode: 'onePerLine', printWidth: 10 }).text,
    'arr=[\n    1\n    2\n    3\n    4\n    5\n    6\n]\n',
  );
  assert.equal(
    formatExcl('#include "a"\n#define - line()\nx=1\n', { blankLinesAfterDirectives: 2 }).text,
    '#include "a"\n#define - line()\n\n\nx=1\n',
  );
  assert.equal(
    formatExcl('a=1\nb=2\nprint($a)\n', { blankLinesBetweenDeclarations: 1 }).text,
    'a=1\n\nb=2\nprint($a)\n',
  );
  assert.equal(
    formatExcl('x=1 // a\nyyyy=2 // b\n', { alignTrailingComments: true, spaceBeforeLineComment: 2 }).text,
    'x=1     // a\nyyyy=2  // b\n',
  );
  assert.equal(formatExcl('x=1 // a\n', { spaceBeforeLineComment: 3 }).text, 'x=1   // a\n');
  assert.equal(formatExcl('x=1\r\ny=2\r\n', { lineEnding: 'crlf' }).text, 'x=1\r\ny=2\r\n');
  assert.equal(formatExcl('x=1\r\ny=2\r\n', { lineEnding: 'preserve' }).text, 'x=1\r\ny=2\r\n');
  assert.equal(formatExcl('x=1\r\ny=2\r\n', { lineEnding: 'lf' }).text, 'x=1\ny=2\n');
});

test('EXCL format: new indentation options remain compilable and idempotent', () => {
  const source = `f=fn(a:number {
    x={a=1 b=2}
    print($a $x.a)
})
f(1)
`;
  const variants = [
    { objectWrap: 'always' as const, spaceInsideBrackets: true, blankLinesBetweenDeclarations: 1 },
    { objectWrap: 'never' as const, closingBracketOnOwnLine: false, alignTrailingComments: true },
    { wrapMode: 'onePerLine' as const, printWidth: 20, continuationIndentSize: 2 },
  ];
  for (const options of variants) {
    const formatted = formatExcl(source, options).text;
    assert.equal(formatExcl(formatted, options).text, formatted);
    const result = compileExcl(formatted);
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.prints, ['1 1']);
  }
});

test('XCL format: semantic newline and pipe indentation options', () => {
  assert.equal(formatXcl('word line() | word\n').text, 'word line()\n    | word\n');
  assert.equal(formatXcl('word newline | word\n').text, 'word newline\n    | word\n');
  assert.equal(
    formatXcl('word line() | word\n', { linePipeIndent: false }).text,
    'word line()\n| word\n',
  );
  assert.equal(
    formatXcl('word line() | word\n', { linePipeIndent: true, continuationIndentSize: 2 }).text,
    'word line()\n  | word\n',
  );
  assert.equal(
    formatXcl('word line() word\n', { breakAfterNewline: false }).text,
    'word line() word\n',
  );
  assert.equal(
    formatXcl('lr(one two three four five six)\n', { printWidth: 20, closingBracketOnOwnLine: false }).text,
    'lr(\n    one two three\n    four five six)\n',
  );
  assert.equal(
    formatXcl('word line()\n    | word\n', { linePipeIndent: true }).text,
    'word line()\n    | word\n',
  );
});

test('formatCode selects EXCL or XCL and handles empty input', () => {
  assert.equal(formatCode('x = 1', 'excl').text, 'x=1\n');
  assert.equal(formatCode('me   you', 'xcl').text, 'me you\n');
  assert.equal(formatExcl('').text, '');
  assert.equal(formatXcl('  \n\n').text, '');
});

test('format config: validates .exclfmt.json and finds the nearest repo-level config', () => {
  assert.deepEqual(
    parseFormatConfig(
      '{"indentSize":2,"useTabs":true,"printWidth":80,"spaceInsideBraces":false,"finalNewline":false,"trimTrailingWhitespace":false,"maxBlankLines":2,"linePipeIndent":false,"breakAfterNewline":false,"continuationIndentSize":3,"lineEnding":"crlf","wrapMode":"onePerLine","spaceInsideBrackets":true,"closingBracketOnOwnLine":false,"objectWrap":"always","blankLinesAfterDirectives":2,"blankLinesBetweenDeclarations":1,"alignTrailingComments":true,"spaceBeforeLineComment":4}',
      'x',
    ),
    {
      indentSize: 2,
      useTabs: true,
      printWidth: 80,
      spaceInsideBraces: false,
      finalNewline: false,
      trimTrailingWhitespace: false,
      maxBlankLines: 2,
      linePipeIndent: false,
      breakAfterNewline: false,
      continuationIndentSize: 3,
      lineEnding: 'crlf',
      wrapMode: 'onePerLine',
      spaceInsideBrackets: true,
      closingBracketOnOwnLine: false,
      objectWrap: 'always',
      blankLinesAfterDirectives: 2,
      blankLinesBetweenDeclarations: 1,
      alignTrailingComments: true,
      spaceBeforeLineComment: 4,
    },
  );
  assert.throws(() => parseFormatConfig('{"continuationIndentSize":17}', 'x'), /0 到 16/);
  assert.throws(() => parseFormatConfig('{"lineEnding":"native"}', 'x'), /"lf" \/ "crlf" \/ "preserve"/);
  assert.throws(() => parseFormatConfig('{"wrapMode":"bad"}', 'x'), /"fill" \/ "onePerLine"/);
  assert.throws(() => parseFormatConfig('{"objectWrap":"bad"}', 'x'), /"preserve" \/ "always" \/ "never"/);
  assert.throws(() => parseFormatConfig('{"blankLinesAfterDirectives":4}', 'x'), /0 到 3/);
  assert.throws(() => parseFormatConfig('{"spaceBeforeLineComment":0}', 'x'), /1 到 4/);
  assert.deepEqual(parseFormatConfig('{}', 'x'), {});
  assert.throws(() => parseFormatConfig('{"useTabs":"yes"}', 'x'), /useTabs 必须是 true 或 false/);
  assert.throws(() => parseFormatConfig('{"maxBlankLines":-1}', 'x'), /0 到 1000/);
  assert.throws(() => parseFormatConfig('{', 'x'), /JSON 解析失败/);
  assert.throws(() => parseFormatConfig('[]', 'x'), /JSON 对象/);
  assert.throws(() => parseFormatConfig('{"indent":2}', 'x'), /未知配置项 "indent"/);
  assert.throws(() => parseFormatConfig('{"indentSize":0}', 'x'), /1 到 16/);
  assert.throws(() => parseFormatConfig('{"printWidth":-1}', 'x'), /0 到 10000/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-fmt-cfg-'));
  try {
    const configPath = path.join(dir, FORMAT_CONFIG_FILENAME);
    fs.writeFileSync(configPath, '{"indentSize":2,"printWidth":40}', 'utf8');
    const nested = path.join(dir, 'packages', 'app');
    fs.mkdirSync(nested, { recursive: true });
    const found = resolveFormatOptions(nested);
    assert.equal(found.configPath, configPath);
    assert.deepEqual(found.options, { indentSize: 2, printWidth: 40 });

    const override = path.join(dir, 'override.json');
    fs.writeFileSync(override, '{"indentSize":4}', 'utf8');
    const explicit = resolveFormatOptions(nested, override);
    assert.equal(explicit.configPath, override);
    assert.deepEqual(explicit.options, { indentSize: 4 });

    fs.rmSync(configPath);
    assert.deepEqual(resolveFormatOptions(nested), { options: {} });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI format: config discovery, --config, --write, stdin and language inference', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-fmt-'));
  const cli = new URL('../src/cli.ts', import.meta.url).pathname;
  try {
    fs.writeFileSync(path.join(dir, FORMAT_CONFIG_FILENAME), '{"indentSize":2,"printWidth":20}', 'utf8');
    const srcDir = path.join(dir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });
    const exclPath = path.join(srcDir, 'a.excl');
    fs.writeFileSync(
      exclPath,
      'x = 1\nif(gt($x 0) fn({\nprint("ok")\n}))\n',
      'utf8',
    );
    const expected = 'x=1\nif(gt($x 0) fn({\n  print("ok")\n}))\n';

    const stdoutRun = spawnSync(process.execPath, [cli, 'format', exclPath], { encoding: 'utf8' });
    assert.equal(stdoutRun.status, 0, stdoutRun.stderr);
    assert.equal(stdoutRun.stdout, expected);

    const outPath = path.join(dir, 'out.excl');
    const outputRun = spawnSync(process.execPath, [cli, 'format', exclPath, '-o', outPath], {
      encoding: 'utf8',
    });
    assert.equal(outputRun.status, 0, outputRun.stderr);
    assert.equal(outputRun.stdout, '');
    assert.equal(fs.readFileSync(outPath, 'utf8'), expected);

    const overridePath = path.join(dir, 'override.json');
    fs.writeFileSync(overridePath, '{"indentSize":4}', 'utf8');
    const writeRun = spawnSync(process.execPath, [cli, 'format', exclPath, '--write', '--config', overridePath], {
      encoding: 'utf8',
    });
    assert.equal(writeRun.status, 0, writeRun.stderr);
    assert.equal(
      fs.readFileSync(exclPath, 'utf8'),
      'x=1\nif(gt($x 0) fn({\n    print("ok")\n}))\n',
    );

    const stdinRun = spawnSync(process.execPath, [cli, 'format', '-'], {
      input: 'f=fn({\nprint("x")\n})\n',
      encoding: 'utf8',
      cwd: dir,
    });
    assert.equal(stdinRun.status, 0, stdinRun.stderr);
    assert.equal(stdinRun.stdout, 'f=fn({\n  print("x")\n})\n');

    const xclPath = path.join(srcDir, 'a.xcl');
    fs.writeFileSync(xclPath, 'me   you   line()   me air', 'utf8');
    const xclRun = spawnSync(process.execPath, [cli, 'format', xclPath], { encoding: 'utf8' });
    assert.equal(xclRun.status, 0, xclRun.stderr);
    assert.equal(xclRun.stdout, 'me you line()\nme air\n');

    fs.rmSync(path.join(dir, FORMAT_CONFIG_FILENAME));
    const defaultRun = spawnSync(process.execPath, [cli, 'format', exclPath], { encoding: 'utf8' });
    assert.equal(defaultRun.status, 0, defaultRun.stderr);
    assert.equal(
      defaultRun.stdout,
      'x=1\nif(gt($x 0) fn({\n    print("ok")\n}))\n',
    );

    const badConfig = path.join(dir, 'bad.json');
    fs.writeFileSync(badConfig, '{"indent":2}', 'utf8');
    const badRun = spawnSync(process.execPath, [cli, 'format', exclPath, '--config', badConfig], {
      encoding: 'utf8',
    });
    assert.equal(badRun.status, 2);
    assert.match(badRun.stderr, /未知配置项 "indent"/);

    const oldName = spawnSync(process.execPath, [cli, 'fmt', exclPath], { encoding: 'utf8' });
    assert.equal(oldName.status, 2);

    const badWrite = spawnSync(process.execPath, [cli, 'format', '-', '--write'], {
      input: 'x = 1',
      encoding: 'utf8',
    });
    assert.equal(badWrite.status, 2);

    const sharedDir = path.join(dir, 'shared');
    fs.mkdirSync(sharedDir, { recursive: true });
    fs.writeFileSync(path.join(sharedDir, 'macros.excl'), '#define a|b "cli"\n', 'utf8');
    const mainPath = path.join(sharedDir, 'main.excl');
    fs.writeFileSync(mainPath, '#include "macros.excl"\nprint(a|b)\n', 'utf8');
    const includeRun = spawnSync(process.execPath, [cli, 'format', mainPath], { encoding: 'utf8' });
    assert.equal(includeRun.status, 0, includeRun.stderr);
    assert.match(includeRun.stdout, /print\(a\|b\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});