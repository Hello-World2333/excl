import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compileExcl } from '../src/compiler.ts';

const demo = fs.readFileSync(new URL('../examples/main.excl', import.meta.url), 'utf8');

test('demo: prints, diagnostics and XCL output', () => {
  const result = compileExcl(demo);
  assert.deepEqual(result.prints, ['Hello World', 'H', '这是错误', 'World', 'Hi']);
  const messages = result.diagnostics.map((d) => `${d.line}: ${d.message}`);
  assert.ok(!messages.some((m) => m.startsWith('22:')));
  assert.ok(messages.includes('23: 未定义的变量：v'));
  assert.ok(messages.includes('27: 类型 null 不能插入到顶层'));
  assert.ok(messages.includes('31: 类型 null 不能插入到顶层'));
  assert.ok(messages.some((m) => m.startsWith('34:') && m.includes('递归调用深度')));
  assert.ok(messages.includes('92: 不能将类型 word 赋值给 any[]'));
  assert.equal(result.xcl, '');
  assert.deepEqual(result.output, []);
});

test('failed compile is atomic: CLI writes no stdout and creates no output file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-test-'));
  try {
    const input = new URL('../examples/main.excl', import.meta.url).pathname;
    const output = path.join(dir, 'should-not-exist.xcl');
    const cli = new URL('../src/cli.ts', import.meta.url).pathname;
    const normal = spawnSync(process.execPath, [cli, 'compile', input], { encoding: 'utf8' });
    assert.equal(normal.status, 1);
    assert.equal(normal.stdout, '');
    const withOutput = spawnSync(process.execPath, [cli, 'compile', input, '-o', output], {
      encoding: 'utf8',
    });
    assert.equal(withOutput.status, 1);
    assert.equal(fs.existsSync(output), false);
    // 已存在的输出文件也不能被覆盖
    fs.writeFileSync(output, 'OLD', 'utf8');
    const overwrite = spawnSync(process.execPath, [cli, 'compile', input, '-o', output], {
      encoding: 'utf8',
    });
    assert.equal(overwrite.status, 1);
    assert.equal(fs.readFileSync(output, 'utf8'), 'OLD');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('macros expand in template and expression positions; null is a keyword literal', () => {
  const source = `#define - line()
#define . |
me - you
me . you
x=-
y=null
print(typeof($x) typeof($y))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['word null']);
  assert.equal(result.xcl, 'me line()\nyou\nme | you\n');
});

test('functions, closures, array mutation, unpack and variadics', () => {
  const source = `rep=fn(w:word[] n:number {
    i=0
    v:word[]=[]
    while(fn({lt($i $n)}) fn({
        i=add($i 1)
        v=join($v $w)
    }))
    return(unpack($v))
})
rep(join(6 1e1) 2)
collect=fn(word ... {
    first=$@[0]
    return($?)
})
print(collect(me you air))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['[me you air]']);
  assert.equal(result.xcl, '6 1e1 6 1e1\n');
});

test('default params, shadowing, try/catch, string indexing, type aliases', () => {
  const source = `add2=fn(a:number b:number=2 { return(add($a $b)) })
print(add2(3))
print(add2(3 4))
fn({
    a="Hi"
    {
        a:="World"
        print($a)
    }
    print($a)
})()
try(fn({ error("boom") }) fn(e:string { print($e) }))
s="Hello"
print($s[0])
type<Array<word[2]>>("Pair")
p:Pair=[[me you] [air love]]
print(getLength($p))
print($p[1][0])
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['5', '7', 'World', 'Hi', 'boom', 'H', '2', 'air']);
});

test('XCL structural functions return ordinary word values', () => {
  const source = `lr(me you) | ud(me air tight) | exp(1 2) | d(air)`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.xcl, 'lr(me you) | ud(me air tight) | exp(1 +2) | d(air)\n');

  const nested = compileExcl(`x:word=over(ct over(notaword ht))
arr:word[]=[over(ct over(notaword ht))]
f=fn(w:word { return($w) })
print(typeof($x) $x $f(over(ct ht)))
$arr
`);
  assert.deepEqual(nested.diagnostics, []);
  assert.deepEqual(nested.prints, [
    'word over(ct over(notaword ht)) over(ct ht)',
  ]);
  assert.equal(nested.xcl, 'over(ct over(notaword ht))\n');

  const invalid = compileExcl('x:glyph=air\n');
  assert.ok(invalid.diagnostics.some((d) => /未定义的类型：glyph/.test(d.message)));
  assert.equal(invalid.xcl, '');
});

test('any diagnostic discards all earlier valid output', () => {
  const result = compileExcl(`me welcome you null\n$unknown`);
  assert.equal(result.xcl, '');
  assert.deepEqual(result.output, []);
  assert.equal(result.diagnostics.length, 2);
});

test('type errors report expected/target types', () => {
  const source = `type<Array<word[3]>>("T")
ls:T=[[me welcome you]]
up=fn(arr:Array<any> v:word[]=[] { print(getLength($arr)) })
up($ls)
up(welcome)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.prints, ['1']);
  assert.equal(result.diagnostics.length, 1);
  assert.match(result.diagnostics[0].message, /不能将类型 word 赋值给 any\[\]/);
});

test('object literals, member access, mutation and object builtins', () => {
  const source = `o:object={ a="b" n=2 }
print($o)
print($o.a)
print($o["a"])
print($o["missing"])
print(typeof($o))
print(getLength($o))
print(keys($o))
print(has($o "a"))
print(contains($o "n"))
print(get($o "x" "fallback"))
_r=set($o "x" [1 2])
$o.n=9
print($o)
print(values($o))
m=merge($o { a="z" c="d" })
print($m.a)
print($o.a)
print(del($o "x"))
print(getLength($o))
print(eq({ a=1 b=2 } { b=2 a=1 }))
print(ne({ a=1 } { a=2 }))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    '{ "a": "b", "n": 2 }',
    'b',
    'b',
    'null',
    'object',
    '2',
    '[a n]',
    'true',
    'true',
    'fallback',
    '{ "a": "b", "n": 9, "x": [1 2] }',
    '[b 9 [1 2]]',
    'z',
    'b',
    'true',
    '2',
    'true',
    'true',
  ]);
});

test('new practical builtins: pack, arithmetic, collection and string helpers', () => {
  const source = `f=fn({ return(me air) })
print(pack(me air))
print(pack())
print(pack([me air] you))
print(pack(f()))
print(sub(10 3))
print(mul(4 5))
print(div(7 2))
print(mod(7 3))
print(abs(-3))
print(gt(3 2))
print(le(3 3))
print(ge(2 3))
print(ne(1 2))
print(not(0))
print(slice([me air you] 1))
print(slice("Hello" 1 -1))
print(indexOf([me air you] air))
print(indexOf("Hello" "l"))
print(contains("Hello" "ell"))
a=[1]
_r1=push($a 2 3)
print($a)
print(range(0 5 2))
print(range(5))
print(range(5 0 -2))
print(slice(range(5) 2))
print(split("a,b,c" ","))
print(replace("hello world" "o" "0"))
print(upper("hi"))
print(lower("HI"))
print(trim("  hi  "))
arr:word[]=[me air]
_r2=set($arr 2 you)
print($arr)
print(del($arr 0))
print($arr)
c:word[]=[]
_r3=set($c 0 me)
print($c)
print(toString({ a="b" }))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    '[me air]',
    '[]',
    '[me air you]',
    '[me air]',
    '7',
    '20',
    '3.5',
    '1',
    '3',
    'true',
    'true',
    'false',
    'true',
    'true',
    '[air you]',
    'ell',
    '1',
    '2',
    'true',
    '[1 2 3]',
    '[0 2 4]',
    '[0 1 2 3 4]',
    '[5 3 1]',
    '[2 3 4]',
    '[a b c]',
    'hell0 world',
    'HI',
    'hi',
    'hi',
    '[me air you]',
    'true',
    '[air you]',
    '[me]',
    '{ "a": "b" }',
  ]);
});

test('object type rejects non-object and runtime errors are diagnostics', () => {
  const source = `o:object=[1 2]
print(div(1 0))
print(slice("x"))
`;
  const result = compileExcl(source);
  const messages = result.diagnostics.map((d) => `${d.line}: ${d.message}`);
  assert.ok(messages.some((m) => m.includes('不能将类型 number[] 赋值给 object')));
  assert.ok(messages.some((m) => m.includes('div 的除数不能为 0')));
  assert.ok(messages.some((m) => m.includes('slice 需要 2~3 个参数')));
  assert.equal(result.xcl, '');
});


test('whitespace-separated array literal arg and invoking a variable named fn', () => {
  const source = `fn=fn(a:word[] b:any[] {
    print(eq($a $b))
    return($a)
})
x=[me air]
r=fn($x [])
print($r)
arr=[me]
print($arr[0])
print(fn($x [me air]))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['false', '[me air]', 'me', 'true', '[me air]']);
});


test('blank token | is assignable as a word literal', () => {
  const source = `x=|
print($x)
print(typeof($x))
print(eq($x |))
arr=[| me]
print($arr)
print(toString($x))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['|', 'word', 'true', '[| me]', '|']);
  assert.equal(result.xcl, '');
});

test('blank value can be interpolated and passed to XCL structural functions', () => {
  const source = `x=|
me $x you
lr(me $x tight)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.xcl, 'me | you\nlr(me | tight)\n');
});


test('whitespace-sensitive syntax: tight tokens and separated macro tokens', () => {
  const ok = compileExcl(`#define : someWord
me : you
: foo
`);
  assert.deepEqual(ok.diagnostics, []);
  assert.equal(ok.xcl, 'me someWord you\nsomeWord foo\n');

  const tight = compileExcl(`x:number=1
o:object={ a="b" }
print($x $o.a)
`);
  assert.deepEqual(tight.diagnostics, []);
  assert.deepEqual(tight.prints, ['1 b']);

  const cases: [string, RegExp][] = [
    ['me : you\n', /未预期的记号/],
    ['x= 1\n', /赋值号 = 两侧必须紧贴/],
    ['x = 1\n', /未预期的记号/],
    ['x:number = 1\n', /类型声明中的 = 两侧必须紧贴/],
    ['x: number=1\n', /类型标注的 : 两侧必须紧贴/],
    ['x=1\nprint($ x)\n', /\$ 后面必须紧贴/],
    ['o:object={ a="b" }\nprint($o. a)\n', /成员访问的 \. 两侧必须紧贴/],
    ['o:object={ a: "b" }\n', /对象字段必须使用 =/],
    ['o:object={ a = "b" }\n', /对象字段的 = 两侧必须紧贴/],
    ['o:object={ a= "b" }\n', /对象字段的 = 两侧必须紧贴/],
    ['o:object={ a ="b" }\n', /对象字段的 = 两侧必须紧贴/],
    ['x:Array <word>=[]\n', /Array<T> 的 < 必须紧贴 Array/],
  ];
  for (const [source, pattern] of cases) {
    const result = compileExcl(source);
    assert.ok(result.diagnostics.some((d) => pattern.test(d.message)), `${source}: ${JSON.stringify(result.diagnostics)}`);
    assert.equal(result.xcl, '');
  }
});


test('multi-token punctuation macro keys, colon runs, and direct self-recursion rejection', () => {
  for (const key of ['::', ':::', '::::', ':::::']) {
    const ok = compileExcl(`#define ${key} someWord
${key} foo
me ${key} you
`);
    assert.deepEqual(ok.diagnostics, [], key);
    assert.equal(ok.xcl, 'someWord foo\nme someWord you\n', key);
  }

  const arrow = compileExcl(`#define -> someWord
me -> you
`);
  assert.deepEqual(arrow.diagnostics, []);
  assert.equal(arrow.xcl, 'me someWord you\n');

  for (const source of [`#define : : someWord\n: foo\n`, `#define ::: ::: someWord\n::: foo\n`]) {
    const recursive = compileExcl(source);
    assert.ok(recursive.diagnostics.some((d) => /替换内容包含宏名自身/.test(d.message)), source);
    assert.equal(recursive.xcl, '');
  }
});


test('top-level word[] values expand automatically', () => {
  const source = `v:word[]=[me welcome you]
$v
pre $v post
arr=[me air]
$arr
[me air]
f=fn({ return([me welcome you]) })
$f()
empty:word[]=[]
$empty
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(
    result.xcl,
    'me welcome you\npre me welcome you post\nme air\nme air\nme welcome you\n',
  );

  const bad = compileExcl(`nums:number[]=[1 2]
$nums
`);
  assert.ok(bad.diagnostics.some((d) => /类型 number\[\] 不能插入到顶层/.test(d.message)));
  assert.equal(bad.xcl, '');
});

test('line() returns special word newline usable in user functions and word streams', () => {
  const source = `br=fn({ return(line()) })
print(typeof($br()))
print(eq($br() newline))
wrap=fn(w:word[] { return(join([me] $w [you])) })
$wrap([line()])
block=fn({ return([me line() air]) })
$block()
me $br() you
arr:word[]=[air $br() me]
$arr
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['word', 'true']);
  assert.equal(
    result.xcl,
    'me line()\nyou\nme line()\nair\nme line()\nyou\nair line()\nme\n',
  );

  const bad = compileExcl(`lr(me line() tight)\n`);
  assert.ok(bad.diagnostics.some((d) => /newline 只能出现在顶层词流中/.test(d.message)));
  assert.equal(bad.xcl, '');
});

test('top-level return and global require isolate module defines and variables', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-module-'));
  try {
    fs.mkdirSync(path.join(dir, 'sub'));
    fs.writeFileSync(
      path.join(dir, 'mod.excl'),
      `#define hidden line()
secret=41
make=fn({ return(add($secret 1)) })
return($make)
`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'empty.excl'),
      `defineOnly=1
print("loaded")
`,
      'utf8',
    );
    fs.writeFileSync(path.join(dir, 'multi.excl'), 'return(7 8)\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'bad.excl'), 'x=$unknown\nreturn($x)\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'cycleA.excl'), 'r=require("cycleB.excl")\nreturn($r)\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'cycleB.excl'), 'r=require("cycleA.excl")\nreturn($r)\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'sub', 'nested.excl'), 'return("nested-ok")\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'sub', 'mod2.excl'),
      `local=fn({ return(require("nested.excl")) })
return($local)
`,
      'utf8',
    );
    const mainPath = path.join(dir, 'main.excl');
    fs.writeFileSync(
      mainPath,
      `m=require("mod.excl")
print("value" $m())
e=require("empty.excl")
e2=require("empty.excl")
print("empty" typeof($e) eq($e $e2))
n=require("sub/mod2.excl")
print("nested" $n())
v=require("multi.excl")
print("multi" $v[0] $v[1])
me ok
`,
      'utf8',
    );
    const result = compileExcl(fs.readFileSync(mainPath, 'utf8'), { sourcePath: mainPath });
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.prints, ['value 42', 'loaded', 'empty null true', 'nested nested-ok', 'multi 7 8']);
    assert.equal(result.xcl, 'me ok\n');

    // CLI 必须把输入文件路径传给编译器，以支持相对路径 require / #include。
    const cli = new URL('../src/cli.ts', import.meta.url).pathname;
    const cliRun = spawnSync(process.execPath, [cli, 'compile', mainPath], { encoding: 'utf8' });
    assert.equal(cliRun.status, 0, cliRun.stderr);
    assert.equal(cliRun.stdout, 'me ok\n');
    assert.match(cliRun.stderr, /\[print\] value 42/);

    // 模块的 #define 与顶层变量不泄漏到调用方。
    const leakVar = compileExcl('m=require("mod.excl")\nprint($secret)\n', {
      sourcePath: path.join(dir, 'leak.excl'),
    });
    assert.ok(leakVar.diagnostics.some((d) => /未定义的变量：secret/.test(d.message)));
    assert.equal(leakVar.xcl, '');

    const leakDef = compileExcl('m=require("mod.excl")\nme hidden you\n', {
      sourcePath: path.join(dir, 'leak.excl'),
    });
    assert.deepEqual(leakDef.diagnostics, []);
    assert.equal(leakDef.xcl, 'me hidden you\n');

    // 入口文件顶层 return 也是合法的：停止后续顶层执行，不产生诊断。
    const top = compileExcl(`print("before")
return(5)
print("after")
`);
    assert.deepEqual(top.diagnostics, []);
    assert.deepEqual(top.prints, ['before']);
    assert.equal(top.xcl, '');

    // 文件不存在与模块内部编译错误都使整个编译失败。
    const missing = compileExcl('x=require("nope.excl")\n', {
      sourcePath: path.join(dir, 'missing.excl'),
    });
    assert.ok(missing.diagnostics.some((d) => /require 文件不存在：nope\.excl/.test(d.message)));
    assert.equal(missing.xcl, '');

    const bad = compileExcl('x=require("bad.excl")\n', {
      sourcePath: path.join(dir, 'use_bad.excl'),
    });
    assert.ok(bad.diagnostics.some((d) => /require 加载模块失败/.test(d.message)));
    assert.ok(bad.diagnostics.some((d) => /未定义的变量：unknown/.test(d.message)));
    assert.equal(bad.xcl, '');

    const cycle = compileExcl('x=require("cycleA.excl")\n', {
      sourcePath: path.join(dir, 'use_cycle.excl'),
    });
    assert.ok(cycle.diagnostics.some((d) => /require 循环依赖/.test(d.message)));
    assert.equal(cycle.xcl, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#include copies file text at the include position with shared macros and variables', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-include-'));
  try {
    fs.mkdirSync(path.join(dir, 'inc'));
    fs.writeFileSync(
      path.join(dir, 'inc', 'a.excl'),
      `#define dash line()
incVar=10
`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'inc', 'defs.excl'),
      `#include "a.excl"
incVar2=20
`,
      'utf8',
    );
    const mainPath = path.join(dir, 'main.excl');
    fs.writeFileSync(
      mainPath,
      `#include "inc/defs.excl"
// #include "missing-in-comment.excl"
print($incVar $incVar2)
me dash you
`,
      'utf8',
    );
    const result = compileExcl(fs.readFileSync(mainPath, 'utf8'), { sourcePath: mainPath });
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.prints, ['10 20']);
    assert.equal(result.xcl, 'me line()\nyou\n');

    const missing = compileExcl('#include "nope.excl"\n', {
      sourcePath: path.join(dir, 'missing.excl'),
    });
    assert.ok(missing.diagnostics.some((d) => /#include 文件不存在：nope\.excl/.test(d.message)));
    assert.equal(missing.xcl, '');

    const malformed = compileExcl('#include nope.excl\n', {
      sourcePath: path.join(dir, 'malformed.excl'),
    });
    assert.ok(malformed.diagnostics.some((d) => /#include 语法/.test(d.message)));
    assert.equal(malformed.xcl, '');

    fs.writeFileSync(path.join(dir, 'cycleA.excl'), '#include "cycleB.excl"\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'cycleB.excl'), '#include "cycleA.excl"\n', 'utf8');
    const cycle = compileExcl('#include "cycleA.excl"\n', {
      sourcePath: path.join(dir, 'use_cycle.excl'),
    });
    assert.ok(cycle.diagnostics.some((d) => /#include 循环包含/.test(d.message)));
    assert.equal(cycle.xcl, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('function is the only function type name', () => {
  const result = compileExcl(`c:function=fn(x:number { return(sub($x 1)) })
print(typeof($c) $c(5))
`);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['function 4']);

  for (const source of [`a:Function=fn({ return(1) })\n`, `b:fn=fn({ return(1) })\n`]) {
    const bad = compileExcl(source);
    assert.ok(bad.diagnostics.some((d) => /未定义的类型/.test(d.message)), JSON.stringify(bad.diagnostics));
    assert.equal(bad.xcl, '');
  }
});

test('top-level bare word matching a defined variable is silent and compiles normally', () => {
  const source = `#define . |
var={ A="x" }
var.A
`;
  const result = compileExcl(source);
  assert.equal(result.xcl, 'var | A\n');
  assert.deepEqual(result.diagnostics, []);

  // 显式 $var.A 同样不产生警告。
  const correct = compileExcl(`#define . |
var={ A="x" }
print($var.A)
`);
  assert.deepEqual(correct.diagnostics, []);
  assert.deepEqual(correct.prints, ['x']);
  assert.equal(correct.xcl, '');

  // CLI：不再输出 missing-$ warning，退出码 0 且正常输出 XCL。
  const cli = new URL('../src/cli.ts', import.meta.url).pathname;
  const run = spawnSync(process.execPath, [cli, 'compile', '-'], {
    input: source,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, 'var | A\n');
  assert.equal(run.stderr, '');
});

test('disableWarnings and --no-warnings remain accepted and keep errors', () => {
  const source = `#define . |
var={ A="x" }
var.A
`;
  const apiResult = compileExcl(source, { disableWarnings: true });
  assert.deepEqual(apiResult.diagnostics, []);
  assert.equal(apiResult.xcl, 'var | A\n');

  const cli = new URL('../src/cli.ts', import.meta.url).pathname;
  const quiet = spawnSync(process.execPath, [cli, 'compile', '-', '--no-warnings'], {
    input: source,
    encoding: 'utf8',
  });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.equal(quiet.stdout, 'var | A\n');
  assert.equal(quiet.stderr, '');

  const unknownAlias = spawnSync(process.execPath, [cli, 'check', '-', '--disable-warnings'], {
    input: source,
    encoding: 'utf8',
  });
  assert.equal(unknownAlias.status, 2);
  assert.match(unknownAlias.stderr, /未知选项：--disable-warnings/);

  const withError = compileExcl(`var=1
var
$missing
`, { disableWarnings: true });
  assert.ok(withError.diagnostics.length > 0);
  assert.ok(withError.diagnostics.every((d) => d.severity === 'error'));
  assert.ok(withError.diagnostics.some((d) => /未定义的变量：missing/.test(d.message)));
  assert.equal(withError.xcl, '');

  const cliError = spawnSync(process.execPath, [cli, 'compile', '-', '--no-warnings'], {
    input: `var=1
var
$missing
`,
    encoding: 'utf8',
  });
  assert.equal(cliError.status, 1);
  assert.equal(cliError.stdout, '');
  assert.match(cliError.stderr, /error: 未定义的变量：missing/);
});

test('boolean keywords, bool type and boolean operator builtins', () => {
  const source = `a:bool=true
b:bool=false
print($a $b typeof($a) toString($b))
print(not($a) and($a true) or($b true) xor($a $b) xor($a true))
print(nand($a true) nor($b $b) xnor($a $b) xnor($a true))
print(toBool(0) toBool(1) toBool("") toBool([]) toBool([1]))
print(and($a true) or($b false) and(true) or(false))
seq=0
inc=fn({ seq=add($seq 1) return(true) })
print(and(false $inc()) or(true $inc()) nand(false $inc()) nor(true $inc()) $seq)
ba:bool[]=[true false]
print($ba[0] $ba[1] getLength($ba))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    'true false bool false',
    'false true true true false',
    'false true false true',
    'false true false false true',
    'true false true false',
    'false true true false 0',
    'true false 2',
  ]);
  assert.equal(result.xcl, '');

  const wrongType = compileExcl('x:bool=1\n');
  assert.ok(wrongType.diagnostics.some((d) => /不能将类型 number 赋值给 bool/.test(d.message)));

  const recursive = compileExcl('f=fn(x:bool { return(not($x)) })\nprint($f(true) $f(false))\n');
  assert.deepEqual(recursive.diagnostics, []);
  assert.deepEqual(recursive.prints, ['false true']);

  for (const bad of ['true=1\n', 'x:bool=true\nprint($true)\n']) {
    const r = compileExcl(bad);
    assert.ok(r.diagnostics.some((d) => /布尔关键字/.test(d.message)), `${bad}: ${JSON.stringify(r.diagnostics)}`);
    assert.equal(r.xcl, '');
  }

  const aliasType = compileExcl('x:boolean=true\n');
  assert.ok(aliasType.diagnostics.some((d) => /未定义的类型：boolean/.test(d.message)));
  const aliasFn = compileExcl('print(bool(1))\n');
  assert.ok(aliasFn.diagnostics.some((d) => /未定义的函数：bool/.test(d.message)));
});

test('union types via | support aliases, generics, parenthesized arrays and checks', () => {
  const source = `type<number|string>("NumStr")
a:NumStr=1
b:NumStr="x"
print($a $b typeof($a) typeof($b))
f=fn(x:number|string|bool { return(typeof($x)) })
print($f(true) $f(7) $f("z"))
xs:Array<number|string>=[1 "a"]
print($xs[0] $xs[1] typeof($xs[0]) typeof($xs[1]))
ys:(number|string)[]=[2 "b"]
print($ys[0] $ys[1])
maybe:number|string|null=null
print(typeof($maybe))
spaced:number | string="s"
print($spaced)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    '1 x number string',
    'bool number string',
    '1 a number string',
    '2 b',
    'null',
    's',
  ]);
  assert.equal(result.xcl, '');

  const wrong = compileExcl('x:number|string=true\n');
  assert.ok(wrong.diagnostics.some((d) => /不能将类型 bool 赋值给 number\|string/.test(d.message)));
  assert.equal(wrong.xcl, '');

  const aliasWrong = compileExcl('type<string|bool>("SB")\nx:SB=1\n');
  assert.ok(aliasWrong.diagnostics.some((d) => /不能将类型 number 赋值给 string\|bool/.test(d.message)));
  assert.equal(aliasWrong.xcl, '');

  const missing = compileExcl('type<number|missing>("U")\nx:U=1\n');
  assert.ok(missing.diagnostics.some((d) => /未定义的类型：missing/.test(d.message)));
  assert.equal(missing.xcl, '');

  const cycle = compileExcl('type<U|number>("U")\nx:U=1\n');
  assert.ok(cycle.diagnostics.some((d) => /类型别名成环：U/.test(d.message)));
  assert.equal(cycle.xcl, '');
});


test('missing Array generic reports one focused diagnostic instead of cascading', () => {
  for (const source of ['xx:Array\n', 'xx:Array=[]\n']) {
    const result = compileExcl(source);
    assert.equal(result.diagnostics.length, 1, JSON.stringify(result.diagnostics));
    assert.equal(result.diagnostics[0].line, 1);
    assert.equal(result.diagnostics[0].col, 4);
    assert.match(result.diagnostics[0].message, /Array 类型缺少泛型参数.*Array<T>/);
    assert.equal(result.xcl, '');
  }
  const later = compileExcl('xx:Array=[]\ny=1\nz:Array <number>=[]\n');
  assert.equal(later.diagnostics.length, 2, JSON.stringify(later.diagnostics));
  assert.equal(later.diagnostics[0].col, 4);
  assert.equal(later.diagnostics[1].line, 3);
  assert.equal(later.diagnostics[1].col, 9);
});

test('toWord() disambiguates number vs word in union arrays', () => {
  const source = `arr:(number|word)[]=[1 toWord(1)]
print(typeof($arr[0]) typeof($arr[1]))
print($arr[0] $arr[1])
w=toWord(1)
print(typeof($w) $w)
print(typeof(toWord("x")) toWord("x"))
print(typeof(toWord(6)) toWord(6))
print(eq(toWord(1) 1) eq(typeof(toWord(1)) "word"))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    'number word',
    '1 1',
    'word 1',
    'word x',
    'word 6',
    'false true',
  ]);

  const bad = compileExcl(`x:(number|word)=7\n`);
  // 7 是合法 number，联合类型能通过
  assert.deepEqual(bad.diagnostics, []);
  const badWord = compileExcl(`w=toWord(7)\n`);
  assert.ok(badWord.diagnostics.some((d) => /不是有效的 XCL 词/.test(d.message)));
  const empty = compileExcl(`w=toWord("a b")\n`);
  assert.ok(empty.diagnostics.some((d) => /不能把空字符串或包含空白的字符串/.test(d.message)));
  const wordCall = compileExcl(`w=word(1)\n`);
  assert.ok(wordCall.diagnostics.some((d) => /未定义的函数：word/.test(d.message)));
});

test('untyped inferred bindings keep their inferred type; := rebinds/shadowes with a new type', () => {
  const bad = compileExcl(`f=fn(word ... {\n    v=null\n    v=$?\n})\nf(me you)\n`);
  assert.equal(bad.diagnostics.length, 1);
  assert.equal(bad.diagnostics[0].line, 3);
  assert.equal(bad.diagnostics[0].col, 7);
  assert.equal(bad.diagnostics[0].length, 2);
  assert.match(bad.diagnostics[0].message, /不能将类型 word\[\] 赋值给 null/);
  assert.match(bad.diagnostics[0].message, /遮蔽赋值 v:=\.\.\./);

  const good = compileExcl(`f=fn(word ... {\n    v=null\n    v:=$?\n    print($v)\n})\nf(me you)\n`);
  assert.deepEqual(good.diagnostics, []);
  assert.deepEqual(good.prints, ['[me you]']);

  const shadow = compileExcl(`v=null\nv:=[me you]\nv:="text"\nprint(typeof($v))\n`);
  assert.deepEqual(shadow.diagnostics, []);
  assert.deepEqual(shadow.prints, ['string']);

  const stillChecked = compileExcl(`v=null\nv=[me you]\n`);
  assert.equal(stillChecked.diagnostics.length, 1);
  assert.match(stillChecked.diagnostics[0].message, /不能将类型 word\[\] 赋值给 null/);
  assert.match(stillChecked.diagnostics[0].message, /遮蔽赋值 v:=\.\.\./);
});

test('typed bindings still enforce their declared type', () => {
  const result = compileExcl(`v:number=1\nv=word\n`);
  assert.equal(result.diagnostics.length, 1);
  assert.match(result.diagnostics[0].message, /不能将类型 word 赋值给 number/);
  assert.equal(result.diagnostics[0].line, 2);
  assert.equal(result.diagnostics[0].col, 3);
  assert.equal(result.diagnostics[0].length, 4);
});

test('name:Type:=expr shadows with an explicit type and keeps strict checking', () => {
  const source = `v:word=me
f=fn({
  v:word[]:=[1]
  print(typeof($v) typeof($v[0]) $v[0])
})
f()
print(typeof($v) $v)
me $v you
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['array word 1', 'word me']);
  assert.equal(result.xcl, 'me me you\n');

  const wrong = compileExcl('v:word[]:=[true]\n');
  assert.equal(wrong.diagnostics.length, 1);
  assert.match(wrong.diagnostics[0].message, /不能将类型 bool 赋值给 word/);
  assert.equal(wrong.xcl, '');

  const strict = compileExcl('v:number:=6\nv=word\n');
  assert.equal(strict.diagnostics.length, 1);
  assert.match(strict.diagnostics[0].message, /不能将类型 word 赋值给 number/);

  const spaced = compileExcl('v:word[] :=[1]\n');
  assert.equal(spaced.diagnostics.length, 1);
  assert.match(spaced.diagnostics[0].message, /:= 两侧必须紧贴/);
});

test('if conditions narrow union variable types for static checking', () => {
  const source = `takeNum=fn(n:number { print("num" $n) })
takeWord=fn(w:word { print("word" $w) })
f=fn(x:number|word {
  if(eq(typeof($x) "number") fn({ takeNum($x) }) fn({ takeWord($x) }))
})
f(1)
f(me)
truthy=fn(x:number|string|bool {
  if(ne(typeof($x) "bool") fn({
    if(eq(typeof($x) "number") fn({ n:number=$x print($n) }) fn({ s:string=$x print($s) }))
  }) fn({ b:bool=$x print($b) }))
})
truthy(true)
truthy(2)
truthy("z")
maybe=fn(x:word|null {
  if(eq($x null) fn({ print("nil") }) fn({ w:word=$x print($w) }))
})
maybe(me)
maybe(null)
andF=fn(x:number|word flag:bool {
  if(and(eq(typeof($x) "word") $flag) fn({ w:word=$x print($w) }))
})
andF(me true)
andF(1 false)
notF=fn(x:number|word {
  if(not(eq(typeof($x) "number")) fn({ w:word=$x print($w) }))
})
notF(me)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['num 1', 'word me', 'true', '2', 'z', 'me', 'nil', 'me', 'me']);

  const noNarrow = compileExcl(`takeNum=fn(n:number { print($n) })
f=fn(x:number|word { takeNum($x) })
f(1)
`);
  assert.equal(noNarrow.diagnostics.length, 1);
  assert.match(noNarrow.diagnostics[0].message, /不能将类型 number\|word 赋值给 number（变量 x/);
  assert.match(noNarrow.diagnostics[0].message, /收窄类型/);
  assert.equal(noNarrow.xcl, '');

  const wrongElse = compileExcl(`takeNum=fn(n:number { print($n) })
f=fn(x:number|word {
  if(eq(typeof($x) "number") fn({ print("n") }) fn({ takeNum($x) }))
})
f(me)
`);
  assert.equal(wrongElse.diagnostics.length, 1);
  assert.match(wrongElse.diagnostics[0].message, /不能将类型 word 赋值给 number（变量 x/);
});

test('cast<T>() bypasses type compatibility with explicit runtime conversion', () => {
  const source = `print(typeof(cast<number>("42")) cast<number>("42"))
print(typeof(cast<string>(42)) cast<string>(42))
print(typeof(cast<word>(5)) cast<word>(5))
print(cast<bool>(0) cast<bool>(1))
xs=cast<word[]>([1 2])
print(typeof($xs) typeof($xs[0]) $xs[0] $xs[1])
z=cast<number|word>("7")
print(typeof($z) $z)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    'number 42',
    'string 42',
    'word 5',
    'false true',
    'array word 1 2',
    'number 7',
  ]);
  assert.equal(result.xcl, '');

  const numeric = compileExcl('n=cast<number>("12.5")\nprint($n)\n');
  assert.deepEqual(numeric.diagnostics, []);
  assert.deepEqual(numeric.prints, ['12.5']);

  const bad = compileExcl('x=cast<number>("abc")\n');
  assert.equal(bad.diagnostics.length, 1);
  assert.match(bad.diagnostics[0].message, /cast 无法将 string 强制转换为 number/);

  const missingTypeArg = compileExcl('x=cast(1)\n');
  assert.equal(missingTypeArg.diagnostics.length, 1);
  assert.match(missingTypeArg.diagnostics[0].message, /cast 需要 1 个类型参数/);
});

test('generic fn literals support explicit and inferred type parameters', () => {
  const source = `id=fn<T>(x:T { return($x) })
print(typeof($id<number>(1)) typeof($id("a")) typeof($id(me)))
print(typeof($id<word>(6)) $id<word>(6))
pair=fn<T U>(a:T b:U { return([$a $b]) })
print(typeof($pair(1 "x")) $pair(me 2))
first=fn<T>(xs:T[] { return($xs[0]) })
print(typeof($first([1 2])) typeof($first([me air])))
make=fn<T>(x:T { return(fn(y:T { return([$x $y]) })) })
g=make<word>(me)
print($g(you))
apply=fn<T>(x:T f:function { return($f($x)) })
print($apply(1 fn(v:number { return(add($v 1)) })))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    'number string word',
    'word 6',
    'array [me 2]',
    'number word',
    '[me you]',
    '2',
  ]);
  assert.equal(result.xcl, '');

  const mismatch = compileExcl(`id=fn<T>(a:T b:T { return($a) })
print($id(1 "x"))
`);
  assert.equal(mismatch.diagnostics.length, 1);
  assert.match(mismatch.diagnostics[0].message, /不能将类型 string 赋值给 number/);

  const explicitMismatch = compileExcl(`id=fn<T>(x:T { return($x) })
print($id<number>(word))
`);
  assert.equal(explicitMismatch.diagnostics.length, 1);
  assert.match(explicitMismatch.diagnostics[0].message, /不能将类型 word 赋值给 number/);

  const wrongCount = compileExcl(`id=fn<T>(x:T { return($x) })
print($id<number word>(1))
`);
  assert.equal(wrongCount.diagnostics.length, 1);
  assert.match(wrongCount.diagnostics[0].message, /需要 1 个类型参数，得到 2 个/);

  const nonGeneric = compileExcl(`id=fn(x:any { return($x) })
print($id<number>(1))
`);
  assert.equal(nonGeneric.diagnostics.length, 1);
  assert.match(nonGeneric.diagnostics[0].message, /不是泛型函数/);

  const cannotInfer = compileExcl(`make=fn<T>({ return([]) })
print($make())
`);
  assert.equal(cannotInfer.diagnostics.length, 1);
  assert.match(cannotInfer.diagnostics[0].message, /无法推导类型参数 T/);
});

test('detailed object types support field checking, nesting and structural aliases', () => {
  const source = `type<{a:number b:string}>("Item")
p:Item={a=1 b="x"}
print($p.a $p.b typeof($p))
q:{a:number}=$p
print($q.a typeof($q))
nested:{user:{name:string age:number} tags:string[]}={user={name="lin" age=3} tags=["a" "b"]}
print(typeof($nested) $nested.user.name $nested.tags[1])
optional:{a:number}|null={a=2}
print($optional.a)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    '1 x {a:number b:string}',
    '1 {a:number}',
    '{user:{name:string age:number} tags:string[]} lin b',
    '2',
  ]);
  assert.equal(result.xcl, '');

  const wrongField = compileExcl('p:{a:number b:string}={a="1" b="x"}\n');
  assert.equal(wrongField.diagnostics.length, 1);
  assert.match(wrongField.diagnostics[0].message, /不能将类型 string 赋值给 number（对象字段 a）/);

  const missingField = compileExcl('p:{a:number b:string}={a=1}\n');
  assert.equal(missingField.diagnostics.length, 1);
  assert.match(missingField.diagnostics[0].message, /对象缺少字段 b/);

  const duplicate = compileExcl('p:{a:number a:string}=1\n');
  assert.equal(duplicate.diagnostics.length, 1);
  assert.match(duplicate.diagnostics[0].message, /对象类型字段重复：a/);

  const spaced = compileExcl('p:{a: number}={a=1}\n');
  assert.equal(spaced.diagnostics.length, 1);
  assert.match(spaced.diagnostics[0].message, /对象类型字段的 : 必须紧贴字段类型/);

  const nestedWrong = compileExcl('p:{user:{age:number}}={user={age="x"}}\n');
  assert.equal(nestedWrong.diagnostics.length, 1);
  assert.match(nestedWrong.diagnostics[0].message, /不能将类型 string 赋值给 number（对象字段 age）/);
});

test('isAssignable<To From>() evaluates structural and union assignability', () => {
  const source = `type<{a:number b:string}>("Item")
print(isAssignable<{a:number} Item>())
print(isAssignable<Item {a:number}>())
print(isAssignable<number word>())
print(isAssignable<number|word number>())
print(isAssignable<number number|word>())
print(isAssignable<object {a:number}>())
print(isAssignable<{a:number} object>())
print(isAssignable<{a:number} {a:number b:string}>())
print(isAssignable<{a:number b:string} {a:number}>())
print(isAssignable<{a:{b:number}} {a:{b:number} c:number}>())
p:Item={a=1 b="x"}
f=fn<T>(x:T { return(isAssignable<{a:number} T>()) })
g=fn<T>(x:T { return(isAssignable<T Item>()) })
print($f($p) $g($p))
`;
  const ok = compileExcl(source);
  assert.deepEqual(ok.diagnostics, []);
  assert.deepEqual(ok.prints, [
    'true',
    'false',
    'false',
    'true',
    'false',
    'true',
    'false',
    'true',
    'false',
    'true',
    'true true',
  ]);

  const wrongArgs = compileExcl('x=isAssignable<number>()\n');
  assert.equal(wrongArgs.diagnostics.length, 1);
  assert.match(wrongArgs.diagnostics[0].message, /isAssignable 需要 2 个类型参数/);

  const valueArg = compileExcl('x=isAssignable<number number>(1)\n');
  assert.equal(valueArg.diagnostics.length, 1);
  assert.match(valueArg.diagnostics[0].message, /不接受值参数/);
});

test('typeof expands detailed object and generic static types while keeping category comparison', () => {
  const source = `type<{a:number b:string}>("Item")
p:Item={a=1 b="x"}
print(typeof($p))
print(eq(typeof($p) "object") eq(typeof($p) "Item"))
seen=fn<T>(x:T { return(typeof($x)) })
print($seen($p))
print($seen({a=2 c=true}))
print($seen([1 2]))
print($seen(42))
print($seen("s"))
typed=fn<T>(x:T {
  if(eq(typeof($x) "object") fn({ print("obj:" typeof($x)) }))
})
typed($p)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    '{a:number b:string}',
    'true false',
    '{a:number b:string}',
    '{a:number c:bool}',
    'number[]',
    'number',
    'string',
    'obj: {a:number b:string}',
  ]);
  assert.equal(result.xcl, '');
});

test('EXCL rejects commas in separators (uses whitespace instead)', () => {
  const sources = [
    'p:{a:number, b:string}={a=1 b="x"}\n',
    'x=isAssignable<number, number>()\n',
    'id=fn<T, U>(a:T b:U { return($a) })\n',
    'print(add(1, 2))\n',
    'a=[1, 2]\n',
    'o={ a=1, b=2 }\n',
  ];
  for (const source of sources) {
    const result = compileExcl(source);
    assert.equal(result.diagnostics.length, 1, source);
    assert.match(result.diagnostics[0].message, /不使用逗号/, source);
    assert.equal(result.xcl, '');
  }
  const ok = compileExcl('p:{a:number b:string}={a=1 b="x"}\nprint(isAssignable<number number>()) id=fn<T U>(a:T b:U { return([$a $b]) })\n');
  assert.deepEqual(ok.diagnostics, []);
  assert.deepEqual(ok.prints, ['true']);
});

test('diagnostics carry precise spans pointing at the offending token or expression', () => {
  const cases: { source: string; line: number; col: number; length: number; message: RegExp }[] = [
    { source: 'v:number=word\n', line: 1, col: 10, length: 4, message: /word 赋值给 number/ },
    { source: 'x:Foo=1\n', line: 1, col: 3, length: 3, message: /未定义的类型：Foo/ },
    { source: 'x:Array\n', line: 1, col: 3, length: 5, message: /Array 类型缺少泛型参数/ },
    { source: 'foo(1)\n', line: 1, col: 1, length: 3, message: /未定义的函数：foo/ },
    { source: 'n=1\n$n[0]\n', line: 2, col: 1, length: 5, message: /number 不支持下标访问/ },
    { source: 'f=fn(a:number { return($a) })\nv=f(word)\n', line: 2, col: 5, length: 4, message: /word 赋值给 number/ },
    { source: 'f=fn(a:number { return($a) })\nf(word)\n', line: 2, col: 3, length: 4, message: /word 赋值给 number/ },
    { source: 'v:number[]=1\n', line: 1, col: 12, length: 1, message: /number 赋值给 number\[\]/ },
  ];
  for (const testCase of cases) {
    const result = compileExcl(testCase.source);
    assert.equal(result.diagnostics.length, 1, `${JSON.stringify(testCase.source)} diagnostics: ${JSON.stringify(result.diagnostics)}`);
    const d = result.diagnostics[0];
    assert.equal(d.line, testCase.line);
    assert.equal(d.col, testCase.col);
    assert.equal(d.length, testCase.length);
    assert.match(d.message, testCase.message);
  }
  const demoResult = compileExcl(demo);
  for (const d of demoResult.diagnostics) {
    assert.ok((d.length ?? 0) >= 1, `demo diagnostic should have a span: ${JSON.stringify(d)}`);
  }
});

test('multi-return values expand in calls, fold to first in single-value contexts and pack explicitly', () => {
  const source = `multi=fn(... { return(me air you) })
print(multi())
x=multi()
print($x)
print(pack(multi()))
print(pack(unpack([one two three])))
nums=fn(... { return(1 2 3) })
z=nums()
print($z)
print(pack(nums()))
sum3=fn(... { return($@) })
print(pack(sum3(unpack([a b c]))))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    'me air you',
    'me',
    '[me air you]',
    '[one two three]',
    '1',
    '[1 2 3]',
    '[a b c]',
  ]);
});

test('unpack and multi-return calls spread as array literal elements', () => {
  const source = `v:word[]=[me air you]
print(pack([unpack($v)]))
print(pack([start unpack($v) end]))
typed:word[]=[a unpack([b c]) d]
print(pack($typed))
multi=fn(... { return(1 2 3) })
print(pack([0 multi() 4]))
print(pack([unpack([])]))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    '[me air you]',
    '[start me air you end]',
    '[a b c d]',
    '[0 1 2 3 4]',
    '[]',
  ]);
});

test('unpack(array) spreads into user function parameters ($@/$?) and enables ov recursion', () => {
  const source = `ov=fn(... {
    v:word[]:=$@
    if(gt(getLength($v) 1) fn({
        w=$v[0]
        del($v 0)
        return(over($w ov(unpack($v))))
    }) fn({
        return($v[0])
    }))
})
print(ov(me))
print(ov(me air))
print(ov(me air you))
print(ov(me air you he))
print(pack(ov(me air you)))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    'me',
    'over(me air)',
    'over(me over(air you))',
    'over(me over(air over(you he)))',
    '[over(me over(air you))]',
  ]);
});

test('builtin functions are first-class values and callable through aliases', () => {
  const source = `r=return
f=fn(... { r(me air you) })
print(f())
print(pack(f()))
print(typeof(return) typeof($r))
p=print
p(hello)
apply=fn(f:function x:word { return(f($x)) })
print(apply(print hi))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, [
    'me air you',
    '[me air you]',
    'function function',
    'hello',
    'hi',
    'null',
  ]);
});

test('bare builtin statements are rejected instead of becoming implicit returns', () => {
  for (const source of [
    `f=fn(... { return me air })\nprint(f())`,
    `r=return\nf=fn(... { r me air })\nprint(f())`,
  ]) {
    const result = compileExcl(source);
    assert.equal(result.prints.length, 0);
    assert.ok(result.diagnostics.some((d) => d.message.includes('不能裸写为语句')));
    assert.equal(result.xcl, '');
  }
});

test('top-level explicit call expressions keep all multi-return values', () => {
  const source = `v:word[]=[me air you]
f=fn({ return(unpack($v)) })
$f()
(unpack($v))
o={ f=fn({ return(unpack([me air])) }) }
$o.f()
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.xcl, 'me air you\nme air you\nme air\n');
});

test('syntax errors inside functions stay focused and missing delimiters point at the opener', () => {
  const missingGroup = compileExcl(`f=fn(a:number {
  x=(add($a 2)
  print($x)
})
`);
  assert.equal(missingGroup.diagnostics.length, 1, JSON.stringify(missingGroup.diagnostics));
  assert.equal(missingGroup.diagnostics[0].line, 2);
  assert.equal(missingGroup.diagnostics[0].col, 5);
  assert.match(missingGroup.diagnostics[0].message, /缺少.*"\(".*"\)"/);

  const missingCall = compileExcl(`f=fn(a:number {
  print($a
})
`);
  assert.equal(missingCall.diagnostics.length, 1, JSON.stringify(missingCall.diagnostics));
  assert.equal(missingCall.diagnostics[0].line, 2);
  assert.equal(missingCall.diagnostics[0].col, 8);
  assert.match(missingCall.diagnostics[0].message, /缺少.*"\(".*"\)"/);

  const badExpr = compileExcl(`util={}
$util.center=fn(text:word[] width:number {
  value:word[]=[]
  fori(0 width 1 fn(i:number {
    char:=$text[$i-$offset]
  }))
  return($value)
})
`);
  assert.equal(badExpr.diagnostics.length, 1, JSON.stringify(badExpr.diagnostics));
  assert.equal(badExpr.diagnostics[0].line, 5);
  assert.equal(badExpr.diagnostics[0].col, 19);
  assert.match(badExpr.diagnostics[0].message, /需要 "]"|需要.*"-"/);
});

test('diagnostics from required modules keep their original file and line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-diag-file-'));
  try {
    const libPath = path.join(dir, 'lib.excl');
    fs.writeFileSync(libPath, `f=fn(x:number {\n  error("boom")\n})\nreturn({ f=$f })\n`, 'utf8');
    const runtime = compileExcl(`lib=require("lib.excl")\n$lib.f(1)\n`, {
      sourcePath: path.join(dir, 'main.excl'),
    });
    assert.equal(runtime.diagnostics.length, 1, JSON.stringify(runtime.diagnostics));
    assert.equal(runtime.diagnostics[0].file, libPath);
    assert.equal(runtime.diagnostics[0].line, 2);
    assert.equal(runtime.diagnostics[0].message, 'boom');

    const badPath = path.join(dir, 'bad.excl');
    fs.writeFileSync(badPath, `x=$unknown\nreturn($x)\n`, 'utf8');
    const compileFailure = compileExcl(`m=require("bad.excl")\n`, {
      sourcePath: path.join(dir, 'main2.excl'),
    });
    assert.ok(compileFailure.diagnostics.every((d) => d.file === badPath), JSON.stringify(compileFailure.diagnostics));
    assert.ok(compileFailure.diagnostics.some((d) => d.line === 1 && /未定义的变量：unknown/.test(d.message)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bare identifiers are silent literal words; type errors hint at a forgotten $', () => {
  const result = compileExcl('WIDTH:number=13\nprint(WIDTH)\nprint($WIDTH)\n');
  assert.deepEqual(result.prints, ['WIDTH', '13']);
  assert.deepEqual(result.diagnostics, []);

  const hinted = compileExcl('WIDTH:number=13\nprint(getLength(WIDTH))\n');
  assert.equal(hinted.xcl, '');
  assert.equal(hinted.diagnostics.length, 1);
  assert.equal(hinted.diagnostics[0].severity, 'error');
  assert.equal(hinted.diagnostics[0].line, 2);
  assert.match(
    hinted.diagnostics[0].message,
    /getLength 需要.*得到(?:类型 )? ?word（是否忘记 "\$" ？）$/,
  );

  // 同名变量不存在时只报类型错误，不给出误导性的 $ 提示。
  const noHint = compileExcl('print(getLength(foo))\n');
  assert.equal(noHint.diagnostics.length, 1);
  assert.match(noHint.diagnostics[0].message, /getLength 需要.*得到.*word$/);
  assert.ok(!noHint.diagnostics[0].message.includes('是否忘记'));

  // 正确读取 $WIDTH 时不报错。
  const fixed = compileExcl('WIDTH:number=13\nprint(getLength($WIDTH))\n');
  assert.ok(fixed.diagnostics.some((d) => /getLength 需要/.test(d.message)));
  assert.ok(!fixed.diagnostics.some((d) => d.message.includes('是否忘记')));

  // 未调用函数体里的静态错误也会根据当前作用域的同名变量给出提示。
  const uncalled = compileExcl('NUM:number=1\nf=fn({ print(getLength(NUM)) })\n');
  assert.equal(uncalled.diagnostics.length, 1);
  assert.match(uncalled.diagnostics[0].message, /是否忘记 "\$" ？/);
});

test('uncalled function bodies are statically checked at their definition locations', () => {
  const badVar = compileExcl(`good=fn(x:number { return(add($x 1)) })
broken=fn(x:number {
  print($missing)
})
`);
  assert.equal(badVar.xcl, '');
  assert.equal(badVar.diagnostics.length, 1);
  assert.equal(badVar.diagnostics[0].line, 3);
  assert.match(badVar.diagnostics[0].message, /未定义的变量：missing/);

  const badType = compileExcl(`bad=fn(x:number {
  y:string=$x
})
`);
  assert.equal(badType.xcl, '');
  assert.equal(badType.diagnostics.length, 1);
  assert.equal(badType.diagnostics[0].line, 2);
  assert.match(badType.diagnostics[0].message, /不能将类型 number 赋值给 string（变量 y）/);

  const badBuiltin = compileExcl(`bad=fn({
  print(sub("x" 1))
})
`);
  assert.equal(badBuiltin.xcl, '');
  assert.equal(badBuiltin.diagnostics.length, 1);
  assert.equal(badBuiltin.diagnostics[0].line, 2);
  assert.match(badBuiltin.diagnostics[0].message, /sub 需要 number/);

  const badArity = compileExcl(`bad=fn({
  add(1)
})
`);
  assert.equal(badArity.xcl, '');
  assert.equal(badArity.diagnostics.length, 1);
  assert.equal(badArity.diagnostics[0].line, 2);
  assert.match(badArity.diagnostics[0].message, /add 需要 2 个参数，得到 1 个/);

  const nested = compileExcl(`outer=fn({
  inner=fn({
    x:number="nope"
  })
})
`);
  assert.equal(nested.xcl, '');
  assert.equal(nested.diagnostics.length, 1);
  assert.equal(nested.diagnostics[0].line, 3);
  assert.match(nested.diagnostics[0].message, /不能将类型 string 赋值给 number（变量 x）/);

  const valid = compileExcl(`id=fn<T>(x:T { return($x) })
collect=fn(word ... { first=$@[0] return($?) })
outer=fn({
  f=fn({ print($later) })
  later=1
  return($f)
})
unusedError=fn({ error("not called") })
`);
  assert.deepEqual(valid.diagnostics, []);
});

test('uncalled function errors in required modules keep module file and line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-static-mod-'));
  try {
    const mainPath = path.join(dir, 'main.excl');
    const modPath = path.join(dir, 'mod.excl');
    fs.writeFileSync(mainPath, 'mod=require("./mod.excl")\nprint(ok)\n', 'utf8');
    fs.writeFileSync(
      modPath,
      'unused=fn(x:number {\n  y:string=$x\n})\n',
      'utf8',
    );
    const result = compileExcl(fs.readFileSync(mainPath, 'utf8'), { sourcePath: mainPath });
    assert.equal(result.xcl, '');
    const err = result.diagnostics.find((d) => d.severity === 'error');
    assert.ok(err, JSON.stringify(result.diagnostics));
    assert.equal(err.line, 2);
    assert.equal(err.file, modPath);
    assert.match(err.message, /不能将类型 number 赋值给 string（变量 y）/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('XCL structural calls keep builtin-named words as XCL words', () => {
  // eq 同时也是 EXCL 内建函数名，但在 XCL 结构函数参数里它是普通 word/修饰符。
  const nested = compileExcl('lr(ud(person remain eq) solidness)');
  assert.deepEqual(nested.diagnostics, []);
  assert.equal(nested.xcl, 'lr(ud(person remain eq) solidness)\n');

  const viaVar = compileExcl('m:word=toWord("eq")\nlr(ud(person remain $m) solidness)');
  assert.deepEqual(viaVar.diagnostics, []);
  assert.equal(viaVar.xcl, 'lr(ud(person remain eq) solidness)\n');

  const inFn = compileExcl('render=fn({ lr(ud(person remain eq) solidness) })\n');
  assert.deepEqual(inFn.diagnostics, []);

  // 真正的内建函数值仍可作为一等值传递。
  const builtinValue = compileExcl('r=return\nf=fn(x:number { r($x) })\nprint(f(7))');
  assert.deepEqual(builtinValue.diagnostics, []);
  assert.deepEqual(builtinValue.prints, ['7']);
});

test('#include diagnostics and output line sources preserve original locations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-include-map-'));
  try {
    const mainPath = path.join(dir, 'main.excl');
    const libPath = path.join(dir, 'lib.excl');
    const libText = 'me water\n';
    fs.writeFileSync(libPath, libText, 'utf8');
    const mainText = '#include "lib.excl"\n// keep line\nbad:number="oops"\n';
    fs.writeFileSync(mainPath, mainText, 'utf8');
    const result = compileExcl(mainText, { sourcePath: mainPath });
    assert.equal(result.xcl, '');
    const err = result.diagnostics.find((d) => d.severity === 'error');
    assert.ok(err, JSON.stringify(result.diagnostics));
    assert.equal(err.line, 3);
    assert.match(err.message, /不能将类型 string 赋值给 number/);

    const okPath = path.join(dir, 'ok.excl');
    const okText = '#include "lib.excl"\nme air\n';
    fs.writeFileSync(okPath, okText, 'utf8');
    const ok = compileExcl(okText, { sourcePath: okPath });
    assert.deepEqual(ok.diagnostics, []);
    assert.equal(ok.xcl, 'me water\nme air\n');
    assert.equal(ok.xclLineSources?.length, 2);
    assert.equal(ok.xclLineSources?.[0].file, libPath);
    assert.equal(ok.xclLineSources?.[0].line, 1);
    assert.equal(ok.xclLineSources?.[1].file, okPath);
    assert.equal(ok.xclLineSources?.[1].line, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('top-level numeric literals automatically emit as XCL word tokens', () => {
  const ok = compileExcl(`1 2 3
x=4
$x
f=fn({ return(1e1) })
$f()
`);
  assert.deepEqual(ok.diagnostics, []);
  assert.equal(ok.xcl, '1 2 3\n4\n1e1\n');

  const invalid = compileExcl('9\n');
  assert.ok(invalid.diagnostics.some((d) => d.message.includes('数字字面量 9 不是有效的 XCL 词')));
  assert.equal(invalid.xcl, '');
});

test('CompileOptions.readFile overrides #include and require source for unsaved buffers', () => {
  const mainPath = path.resolve('/virtual-excl/main.excl');
  const libPath = path.resolve('/virtual-excl/lib.excl');
  const modPath = path.resolve('/virtual-excl/mod.excl');
  const files = new Map<string, string>([
    [libPath, 'FOO:word=me\n'],
    [modPath, 'answer:number=42\nreturn({\n  answer=$answer\n})\n'],
  ]);
  const result = compileExcl(
    '#include "lib.excl"\n$FOO\nm=require("./mod.excl")\nprint($m.answer)\n',
    {
      sourcePath: mainPath,
      readFile: (filePath) => files.get(path.resolve(filePath)),
    },
  );
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.xcl, 'me\n');
  assert.deepEqual(result.prints, ['42']);
});

test('macros expand inside arrays and expression primaries', () => {
  const source = `#define - line()
#define . |
#define alias air
arr:word[]=[me . alias]
print(getLength($arr) $arr[1])
$arr
dash:word[]=[me - air]
print(getLength($dash) typeof($dash[1]))
$dash
nested=fn({ return([me . alias]) })
$nested()
o:object={ a=. }
print($o.a)
x=-
y=null
print(typeof($x) typeof($y))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['3 |', '3 word', '|', 'word null']);
  assert.equal(result.xcl, 'me | air\nme line()\nair\nme | air\n');
});

test('object field function assignments update static field types for later closures', () => {
  const source = `a={}
$a.a=fn(x:word { return($x) })
$a.b=fn({ return($a.a(me)) })
print($a.b())
nested={}
$nested.inner={}
$nested.inner.x=fn({ return(water) })
$nested.y=fn({ return($nested.inner.x()) })
print($nested.y())
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['me', 'water']);
});

test('bare builtin names such as eq remain usable as XCL words', () => {
  const wordContexts = compileExcl(`w:word=eq
[eq me]
print(eq $w typeof($w) eq(eq eq))`);
  assert.deepEqual(wordContexts.diagnostics, []);
  assert.equal(wordContexts.xcl, 'eq me\n');
  assert.deepEqual(wordContexts.prints, ['eq eq word true']);

  const untyped = compileExcl(`x=eq
print($x typeof($x))`);
  assert.deepEqual(untyped.diagnostics, []);
  assert.deepEqual(untyped.prints, ['eq word']);

  const explicitFn = compileExcl(`f:function=eq
print(f(1 1))`);
  assert.deepEqual(explicitFn.diagnostics, []);
  assert.deepEqual(explicitFn.prints, ['true']);

  const coreAliases = compileExcl(`r=return
p=print\np(typeof(return) typeof($r))
f=fn(... { r(me air) })
print(f())`);
  assert.deepEqual(coreAliases.diagnostics, []);
  assert.deepEqual(coreAliases.prints, ['function function', 'me air']);
});

test('word-level XCL output sources pinpoint repeated and prefix-colliding words', () => {
  const line = 'this be because thiss name benot translate by idea and translate by symbol tran';
  const result = compileExcl(line);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.xcl, `${line}\n`);
  const words = result.xclWordSources ?? [];
  assert.equal(words.length, 14);
  const tran = words[words.length - 1];
  assert.equal(tran.xclLine, 1);
  assert.equal(tran.xclCol, line.lastIndexOf('tran') + 1);
  assert.equal(tran.col, line.lastIndexOf('tran') + 1);
  assert.equal(tran.xclLength, 4);
  assert.equal(tran.length, 4);
  const secondTranslate = words[words.length - 4];
  assert.equal(secondTranslate.col, line.indexOf('translate', line.indexOf('translate') + 1) + 1);
});

test('input and hasInput consume compile-provided lines and treat missing input as empty', () => {
  const withInput = compileExcl(`print(hasInput())
a=input()
print(typeof($a) $a)
b=input()
print(typeof($b) $b hasInput())
c=input()
print(typeof($c) eq($c null))`, { input: 'foo\nbar\n' });
  assert.deepEqual(withInput.diagnostics, []);
  assert.deepEqual(withInput.prints, ['true', 'string foo', 'string bar false', 'null true']);

  const empty = compileExcl(`x=input()
print(hasInput() typeof($x))
if(eq($x null) fn({ print(empty) }) fn({ print($x) }))`);
  assert.deepEqual(empty.diagnostics, []);
  assert.deepEqual(empty.prints, ['false null', 'empty']);

  const emptyLine = compileExcl(`line=input()
print(typeof($line) getLength($line) hasInput())`, { input: '\n' });
  assert.deepEqual(emptyLine.diagnostics, []);
  assert.deepEqual(emptyLine.prints, ['string 0 false']);
});

test('input stream is shared across required modules', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excl-input-module-'));
  try {
    const modPath = path.join(dir, 'mod.excl');
    const mainPath = path.join(dir, 'main.excl');
    fs.writeFileSync(modPath, 'return(input())\n', 'utf8');
    fs.writeFileSync(mainPath, 'x=require("mod.excl")\nprint($x input() hasInput())\n', 'utf8');
    const result = compileExcl(fs.readFileSync(mainPath, 'utf8'), { sourcePath: mainPath, input: 'one\ntwo\n' });
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.prints, ['one two false']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('diagnostics distinguish static errors from runtime error()/input branches', () => {
  const source = `name:=input()
if(eq($name null) fn({
    error("请输入名称")
}))
print("Hello" $name)`;
  const missing = compileExcl(source);
  assert.equal(missing.diagnostics.length, 1);
  assert.equal(missing.diagnostics[0].phase, 'runtime');
  assert.equal(missing.diagnostics[0].line, 3);
  assert.equal(missing.diagnostics[0].message, '请输入名称');
  assert.equal(missing.xcl, '');

  const provided = compileExcl(source, { input: '小明' });
  assert.deepEqual(provided.diagnostics, []);
  assert.deepEqual(provided.prints, ['Hello 小明']);

  const staticErr = compileExcl(`print($missing)\n`);
  assert.equal(staticErr.diagnostics.length, 1);
  assert.equal(staticErr.diagnostics[0].phase, 'static');

  const ignored = compileExcl(source, { reportRuntimeErrors: false });
  assert.deepEqual(ignored.diagnostics, []);
  assert.deepEqual(ignored.prints, ['Hello null']);
});

test('minus is no longer a null literal and null is reserved', () => {
  const bareDash = compileExcl(`v=-\n`);
  assert.ok(bareDash.diagnostics.some((d) => d.severity === 'error' && d.phase === 'static'));
  assert.equal(bareDash.xcl, '');

  const macroDash = compileExcl(`#define - line()\nx=-\nprint(typeof($x))\n`);
  assert.deepEqual(macroDash.diagnostics, []);
  assert.deepEqual(macroDash.prints, ['word']);

  const reserved = compileExcl(`null=1\n`);
  assert.ok(reserved.diagnostics.some((d) => /null 是空值关键字/.test(d.message)));
});

test('modifier types behave like enums for user-defined parameters and aliases', () => {
  const source = `type<modifier<eq first>>("SplitMode")
pick=fn(m:SplitMode {
  print(typeof($m) $m)
  return($m)
})
x=lr(me you pick(eq))
y=lr(me you pick(first))
po=or(me air)
print(typeof($x) $x)
print(typeof($y) $y)
print(typeof($po) $po)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['modifier<eq first> eq', 'modifier<eq first> first', 'word lr(me you eq)', 'word lr(me you first)', 'word or(me air)']);

  const bad = compileExcl(`f=fn(m:modifier<eq first> { return($m) })\nf(air)\n`);
  assert.ok(bad.diagnostics.some((d) => /modifier<eq first>/.test(d.message) && /air/.test(d.message)));
  assert.equal(bad.xcl, '');

  const wordVar = compileExcl(`w:word=eq\nf=fn(m:modifier<eq first> { return($m) })\nf($w)\n`);
  assert.ok(wordVar.diagnostics.some((d) => /不能将类型 word 赋值给 modifier<eq first>/.test(d.message)));

  const aliasWiden = compileExcl(`type<modifier<eq first>>("SplitMode")\nf=fn(m:SplitMode { return($m) })\nw:word=f(eq)\nprint($w)\n`);
  assert.deepEqual(aliasWiden.diagnostics, []);
  assert.deepEqual(aliasWiden.prints, ['eq']);
});

test('or remains available both as boolean or and XCL structural or', () => {
  const result = compileExcl(`a=or(false true false)
b=or(false false)
c=or(me air)
d=or(me air more)
print($a $b $c $d)
`);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['true false or(me air) or(me air more)']);
});

test('literal and parameterized type aliases', () => {
  const source = `type<T>(T[])("List")
type<K V>(Record<K V>)("Map")
a:1|2=2
b:true=true
c:"x"|"y"="y"
l:List<number>=[1 2]
m:Map<string number>={x=1 y=2}
print(isAssignable<1|2 1>() isAssignable<"x"|"y" "z">() typeof($m))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['true false Record<string number>']);

  const badLiteral = compileExcl(`a:1|2=3\n`);
  assert.ok(badLiteral.diagnostics.some((d) => /赋值给 1\|2/.test(d.message)));
  assert.equal(badLiteral.xcl, '');

  const badAlias = compileExcl(`type<T>(T[])("List")\nx:List<number>=[me]\n`);
  assert.ok(badAlias.diagnostics.some((d) => d.severity === 'error'));
  assert.equal(badAlias.xcl, '');
});

test('recursive and mutually recursive aliases', () => {
  const source = `type<{value:number next:Node|null}>("Node")
n:Node={value=1 next={value=2 next=null}}
print(typeof($n) $n.next.value)
r:Record<string number>={a=1 b=2}
k:Record<"a"|"b" number>=$r
print($k.b)
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['{value:number next:Node|null} 2', '2']);

  const bad = compileExcl(`type<{value:number next:Node|null}>("Node")\nn:Node={value=1 next={value="s" next=null}}\n`);
  assert.ok(bad.diagnostics.some((d) => /不能将类型 string 赋值给 number/.test(d.message)));
  assert.equal(bad.xcl, '');

  const mutual = compileExcl(`type<{b:B|null}>("A")\ntype<{a:A|null}>("B")\nx:A={b=null}\nprint(typeof($x))\n`);
  assert.deepEqual(mutual.diagnostics, []);
  assert.deepEqual(mutual.prints, ['{b:{a:A|null}|null}']);

  const directCycle = compileExcl(`type<Loop>("Loop")\nx:Loop=1\n`);
  assert.ok(directCycle.diagnostics.some((d) => /类型别名成环：Loop/.test(d.message)));
  assert.equal(directCycle.xcl, '');
});

test('function signature and Record types are checked at runtime and statically', () => {
  const source = `sum2=fn(a:number b:number { return(add($a $b)) })
f:fn(number number)->number=$sum2
g:fn(number ...string)->word=fn(a:number string ... { return(ok) })
print($f(2 3) $g(1 "a" "b") isAssignable<fn(number)->number fn(number)->number>())
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['5 ok true']);

  const badReturn = compileExcl(`f:fn(number number)->number=fn(a:number b:number { return("s") })\n`);
  assert.ok(badReturn.diagnostics.some((d) => /不能将类型 string 赋值给 number/.test(d.message)));
  assert.equal(badReturn.xcl, '');

  const badReturnViaVar = compileExcl(`sum2=fn(a:number b:number { return("s") })\nf:fn(number number)->number=$sum2\nprint($f(1 2))\n`);
  assert.ok(badReturnViaVar.diagnostics.some((d) => /返回值/.test(d.message)));
  assert.equal(badReturnViaVar.xcl, '');

  const badParam = compileExcl(`f:fn(number)->number=fn(a:number { return($a) })\nx:fn(string)->number=$f\n`);
  assert.ok(badParam.diagnostics.some((d) => /不能将类型 fn\(number\)->number 赋值给 fn\(string\)->number/.test(d.message)));

  const badRecord = compileExcl(`r:Record<string number>={a=1 b="s"}\n`);
  assert.ok(badRecord.diagnostics.some((d) => /不能将类型 string 赋值给 number/.test(d.message)));
  assert.equal(badRecord.xcl, '');
});

test('function overloads dispatch by runtime argument count and types', () => {
  const source = `show=fn(x:number { return("num") })
show=fn(x:string { return("str") })
show=fn(x:any { return("any") })
pick=fn(x:"a" { return("literal") })
pick=fn(x:string { return("string") })
u=fn(x:number|string { return("union") })
u=fn(x:number { return("number") })
obj=fn(x:{name:string} { return("named") })
obj=fn(x:{name:string age:number} { return("aged") })
obj=fn(x:object { return("obj") })
arr=fn(x:number[2] { return("pair") })
arr=fn(x:number[] { return("list") })
gen=fn<T>(x:T { return("generic") })
gen=fn(x:number { return("concrete") })
fmt=fn(a:string b:number=1 { return(add($a toString($b))) })
fmt=fn(a:string b:string { return(add($a $b)) })
collect=fn(number ... { return(toString(getLength($?))) })
collect=fn(string ... { return(add("s" toString(getLength($?)))) })
mod=fn(x:modifier<eq first> { return("mod") })
mod=fn(x:word { return("word") })
o={call=$show}
back=fn({ return($pick) })
print($show(1) $show("x") $show(true) $pick("a") $pick("b") $u(1) $u("x") $obj({name="A"}) $obj({name="A" age=2}) $obj({x=1}) $arr([1 2]) $arr([1 2 3]) $gen(1) $gen("x") $fmt("a") $fmt("a" "b") $collect(1 2) $collect("a" "b") $mod(eq) $mod(air) $o.call(2) $back()("a"))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['num str any literal string number union named aged obj pair list concrete generic a1 ab 2 s2 mod word num literal']);
});

test('function overloads report duplicate, ambiguous and unmatched calls', () => {
  const duplicate = compileExcl(`f=fn(x:number { return("n") })
f=fn(y:number { return("s") })
`);
  assert.ok(duplicate.diagnostics.some((d) => /函数 f 已存在相同签名的重载：f\(number\)/.test(d.message)));
  assert.equal(duplicate.xcl, '');

  const ambiguous = compileExcl(`f=fn(x:number|string { return("a") })
f=fn(x:number|bool { return("b") })
print($f(1))
`);
  assert.ok(ambiguous.diagnostics.some((d) => /重载调用有歧义：参数 \(number\) 同时匹配 f\(number\|string\)、f\(number\|bool\)/.test(d.message)));
  assert.equal(ambiguous.xcl, '');

  const unmatched = compileExcl(`f=fn(x:number { return("n") })
f=fn(x:string { return("s") })
print(f(true))
`);
  assert.ok(unmatched.diagnostics.some((d) => /函数 f 没有匹配的重载：参数 \(bool\)（候选：f\(number\)、f\(string\)）/.test(d.message)));
  assert.equal(unmatched.xcl, '');
});

test('function overloads are statically checked in uncalled function bodies', () => {
  const valid = compileExcl(`outer=fn({
  f=fn(x:number { return("n") })
  f=fn(x:string { return("s") })
  return($f(1))
})
print("ok")
`);
  assert.deepEqual(valid.diagnostics, []);
  assert.deepEqual(valid.prints, ['ok']);

  const badCall = compileExcl(`f=fn(x:number { return("n") })
f=fn(x:string { return("s") })
use=fn({
  return($f(true))
})
print("ok")
`);
  assert.equal(badCall.xcl, '');
  assert.ok(badCall.diagnostics.some((d) => d.line === 4 && /函数 f 没有匹配的重载：参数 \(bool\)/.test(d.message)));

  const badLocalDuplicate = compileExcl(`g=fn({
  f=fn(x:number { return(1) })
  f=fn(y:number { return(2) })
  return($f(1))
})
print("ok")
`);
  assert.equal(badLocalDuplicate.xcl, '');
  assert.ok(badLocalDuplicate.diagnostics.some((d) => d.line === 3 && /函数 f 已存在相同签名的重载：f\(number\)/.test(d.message)));
});

test('function overload groups work as values and := resets them', () => {
  const source = `a=fn(x:string { return(1) })
a=fn(x:number { return("n") })
g:fn(number)->string=$a
apply=fn(fn:fn(number)->string { return($fn(7)) })
f=fn(x:number { return("n") })
f=fn(x:string { return("s") })
f:=fn(x:bool { return("b") })
print($g(5) $apply($a) $f(true))
`;
  const result = compileExcl(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.prints, ['n n b']);
});
