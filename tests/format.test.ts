import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compileExcl } from '../src/compiler.ts';
import { formatCode, formatExcl, formatXcl } from '../src/format.ts';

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
f($arr[]) // empty array result? separate form is significant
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

test('EXCL format: options control indentation, braces, wrapping and blank lines', () => {
  const source = `f=fn(a:number {
    x={a=1 b=2}



    print("aaaaaaaa" "bbbbbbbb" "cccccccc" "dddddddd")
})
if(gt(1 0) fn({ f(1) }) fn({ print("no") }))
`;
  const twoSpaces = formatExcl(source, { indentSize: 2 }).text;
  assert.match(twoSpaces, /\n  x=\{ a=1 b=2 \}/);
  assert.equal(formatExcl(source, { maxBlankLines: 0 }).text.includes('\n\n'), false);
  assert.equal(formatExcl(source, { maxBlankLines: 2 }).text.includes('\n\n\n'), true);
  assert.equal(formatExcl(source, { maxBlankLines: 1 }).text.includes('\n\n\n'), false);
  const compact = formatExcl('x={a=1 b=2}\n', { spaceInsideBraces: false, finalNewline: false }).text;
  assert.equal(compact, 'x={a=1 b=2}');
  const tabs = formatExcl('f=fn({\nprint("x")\n})\n', { useTabs: true }).text;
  assert.ok(tabs.includes('\n\tprint("x")'));
  const wrapped = formatExcl(source, { printWidth: 36 }).text;
  assert.ok(wrapped.split('\n').some((line) => line.trim() === '})'));
  // Wrapping must remain valid EXCL with the same behavior.
  const result = compileExcl(wrapped);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['aaaaaaaa bbbbbbbb cccccccc dddddddd']);
});

test('EXCL format: top-level word output and directives are not rewritten into extra XCL lines', () => {
  const source =
    'me love this number very long sequence of words that should exceed the print width limit for sure really long yes\n';
  assert.equal(formatExcl(source, { printWidth: 30 }).text, source);
});

test('XCL format: ignores source whitespace, honors line() and supports width/indent options', () => {
  const source = '  me   welcome you   line()  me love   this number | 6 1e1 6 1e1\n';
  assert.equal(
    formatXcl(source).text,
    'me welcome you line()\nme love this number | 6 1e1 6 1e1\n',
  );
  const compact = formatXcl('lr( me   you ) line() me air', { useTabs: true }).text;
  assert.equal(compact, 'lr(me you) line()\nme air\n');
  const longCall =
    'verylongword here and lr(one two three four five six seven eight nine ten eleven twelve) line() end';
  const wrapped = formatXcl(longCall, { printWidth: 40, indentSize: 2 }).text;
  assert.equal(
    wrapped,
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
  assert.equal(formatXcl(wrapped, { printWidth: 40, indentSize: 2 }).text, wrapped);
  assert.equal(
    formatXcl(longCall, { printWidth: 0, finalNewline: false }).text,
    'verylongword here and lr(one two three four five six seven eight nine ten eleven twelve) line()\nend',
  );
  assert.ok(formatXcl(longCall, { printWidth: 40, useTabs: true }).text.includes('\n\tlr('));
});

test('formatCode selects EXCL or XCL and handles empty input', () => {
  assert.equal(formatCode('x = 1', 'excl').text, 'x=1\n');
  assert.equal(formatCode('me   you', 'xcl').text, 'me you\n');
  assert.equal(formatExcl('').text, '');
  assert.equal(formatXcl('  \n\n').text, '');
});

test('CLI format: stdout, -o, --write, stdin and options', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-fmt-'));
  const cli = new URL('../src/cli.ts', import.meta.url).pathname;
  try {
    const exclPath = path.join(dir, 'a.excl');
    const rawExcl = 'x = 1\nif (gt($x 0) fn({\nprint("ok")\n}))\n';
    const defaultExcl = 'x=1\nif(gt($x 0) fn({\n    print("ok")\n}))\n';
    fs.writeFileSync(exclPath, rawExcl, 'utf8');
    const stdoutRun = spawnSync(process.execPath, [cli, 'format', exclPath], { encoding: 'utf8' });
    assert.equal(stdoutRun.status, 0);
    assert.equal(stdoutRun.stdout, defaultExcl);

    const outPath = path.join(dir, 'out.excl');
    const outputRun = spawnSync(process.execPath, [cli, 'format', exclPath, '-o', outPath], {
      encoding: 'utf8',
    });
    assert.equal(outputRun.status, 0);
    assert.equal(outputRun.stdout, '');
    assert.equal(fs.readFileSync(outPath, 'utf8'), defaultExcl);

    const writeRun = spawnSync(process.execPath, [cli, 'format', exclPath, '--write', '--indent', '2'], {
      encoding: 'utf8',
    });
    assert.equal(writeRun.status, 0);
    assert.equal(
      fs.readFileSync(exclPath, 'utf8'),
      'x=1\nif(gt($x 0) fn({\n  print("ok")\n}))\n',
    );
    assert.equal(fs.existsSync(path.join(dir, 'does-not-exist')), false);

    const stdinRun = spawnSync(
      process.execPath,
      [cli, 'format', '-', '--language', 'xcl', '--print-width', '0', '--no-final-newline'],
      { input: 'me   you   line()   me air', encoding: 'utf8' },
    );
    assert.equal(stdinRun.status, 0);
    assert.equal(stdinRun.stdout, 'me you line()\nme air');

    const xclPath = path.join(dir, 'a.xcl');
    fs.writeFileSync(xclPath, 'me   you', 'utf8');
    const byExt = spawnSync(process.execPath, [cli, 'format', xclPath], { encoding: 'utf8' });
    assert.equal(byExt.status, 0);
    assert.equal(byExt.stdout, 'me you\n');

    const badLang = spawnSync(process.execPath, [cli, 'format', exclPath, '--language', 'js'], {
      encoding: 'utf8',
    });
    assert.equal(badLang.status, 2);
    const badWrite = spawnSync(process.execPath, [cli, 'format', '-', '--write'], {
      input: 'x = 1',
      encoding: 'utf8',
    });
    assert.equal(badWrite.status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});