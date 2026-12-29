# EXCL / XCL 格式化器

EXCL 仓库内置一个可配置的 EXCL / XCL 格式化器：`src/format.ts`。它既通过 `excl format` 命令行使用，也同步内嵌在 VS Code 插件中（`excl-xcl-vscode`）。

```ts
import { formatCode, formatExcl, formatXcl } from './src/format.ts';

formatExcl('x = 1\nif (gt($x 0) fn({ print("ok") }))\n').text;
formatXcl('lr( me   you ) line() me air').text;
formatCode(source, 'excl', { indentSize: 2, printWidth: 80 }).text;
```

## 命令行

```bash
excl format main.excl                  # 输出格式化结果到 stdout
excl format main.excl --write          # 原地覆盖（-w 同义）
excl format main.excl -o formatted.excl
excl format main.xcl                   # 按扩展名自动识别为 XCL
excl format - --language xcl --indent 2 --print-width 60 < a.xcl
```

- 输入为 `-` 时从 stdin 读取，此时用 `--language excl|xcl` 指定语言（未指定按 EXCL 处理）。文件输入按 `.xcl` / `.excl` 扩展名推断，其它扩展名默认 EXCL。
- `--write` 不能用于 stdin，也不能与 `-o` 同时使用。
- 格式化失败只会是读取/参数错误（退出码 2）；格式化器本身对语法不完整的输入也做保守处理，不会丢弃任何记号。
- XCL 仓库的 `xcl fmt` 使用同一份 XCL 格式化器，同样支持 `--indent`、`--tabs`、`--print-width`、`--no-final-newline`、`--keep-trailing-whitespace`、`--max-blank-lines`、`-o` 与 `--write`。

| CLI 选项 | 对应配置 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `--indent N` | `indentSize` | `4` | 每级缩进宽度（1..16）；XCL 多行结构调用也使用该宽度 |
| `--tabs` | `useTabs` | `false` | 使用制表符缩进 |
| `--print-width N` | `printWidth` | `100` | 目标行宽；`0` 关闭自动折行 |
| `--no-space-inside-braces` | `spaceInsideBraces` | `true` | 关闭 EXCL 单行花括号内空格（`{a=1}`） |
| `--no-final-newline` | `finalNewline` | `true` | 输出末尾不追加换行 |
| `--keep-trailing-whitespace` | `trimTrailingWhitespace` | `true` | 保留行尾空白（关闭自动清理） |
| `--max-blank-lines N` | `maxBlankLines` | `1` | 最多保留的连续空行数；`0` 删除空行 |

## EXCL 格式化规则

EXCL 是空白敏感语言（绑定 `name:Type=value`、`$name`、调用 `f(...)`、成员访问 `$o.a`、索引 `$a[0]`、类型泛型 `Array<T>` 都依赖记号紧贴），所以格式化器基于**无损记号流**工作，只调整语法上确定为无关的空白：

- **缩进**：以 `(` / `[` / `{` 为框架；`fn(...)` 的参数括号不增加块缩进；`{` 增加一级；多行括号/花括号的闭合符号对齐到对应开符号所在行的缩进。源码换行与空行会保留（受 `maxBlankLines` 限制）。
- **绑定与调用紧贴**：`x = 1` → `x=1`，`x : T` → `x:T`，`f (x)` → `f(x)`，`a . b` → `a.b`（当 `.` 不是宏键时），`arr [0]` 这类调用实参间的空白不会被误合并。`$` 后不留空白：`$ x` → `$x`；`x= $y` → `x=$y`。
- **单行花括号**：默认在 `{` / `}` 内侧加一个空格：`p={ a=1 b="x" }`；`spaceInsideBraces: false` 时输出 `p={a=1 b="x"}`。
- **宏保护**：`#define` / `#include` 整行原样保留。`#define` 的宏键（纯标点如 `-`、`.`、`|`、`:`，或 `123abc` 这类紧贴多记号序列）在原文件中出现的位置保留原有相邻关系：`#define - line()` 和 `#define . |` 在正文里仍写 `me love this number . rep(...) -`，不会被拆开、合拢或插入空格。顶层的 `#define` 宏使用不受折行影响。
- **`$x []` 与 `$x[]`**：`[` 前是否有空白有语义——`f($x [])` 的 `[]` 是独立数组实参，`$arr[0]` / `$arr[]` 是后缀索引/展开。格式化器保留原有空白选择，不会把它们互相改写。
- **安全折行**：仅当父框架是 `(` / `[` / `{` 等内部、分隔符是空白、且不在类型尖括号 `<...>` 内时，才会在超过 `printWidth` 时于空白处分行；空白敏感紧贴记号（如 `name=`、`$var`、`obj.field`、`Array<T>`）绝不会被拆到两行。顶层裸词行（`me love this number ...`）不折行，避免改变同一行 XCL 输出的分组。
- **注释**：`//` 行注释保持在其行尾；`/* ... */` 多行块注释内部文本原样保留。
- **幂等**：对格式化后的文本再次格式化不会发生变化。
- **语义不变**：格式化后的 EXCL 编译得到的 XCL、`print` 输出与诊断消息内容保持一致（仅源码行号可能因折行/空行整理而改变）。

## XCL 格式化规则

XCL 空白不敏感，语义换行只由 `line()` 决定：

- 忽略源码中的空格与原始换行，把结构函数调用 `op(arg...)`（`(` 紧跟函数名）解析成嵌套表达式；`line()` 原样输出并强制结束当前输出行。
- 同一行内的顶层表达式用单个空格分隔；结构函数内部参数用单个空格分隔，`lr(me you)` 的 `lr(` / `)` 与参数之间不留多余空格。
- 超过 `printWidth` 时，优先在结构函数调用边界换行：把过长调用的参数逐个缩进到下一行展开，闭合 `)` 对齐到调用所在缩进；`line()` 前的过宽内容也会独立成行。
- 保留源码中的空行（受 `maxBlankLines` 限制），文件首尾不保留空行。
- 幂等：格式化后的 XCL 再次格式化不变。

## VS Code 插件配置

插件已把 `[excl]` / `[xcl]` 的 `editor.defaultFormatter` 设为 `linyun-host.excl-xcl-vscode`，并对 `excl` / `xcl` 注册 `DocumentFormattingEditProvider`：

- 格式化文档：`Shift+Alt+F` 或命令面板 `Format Document`。
- 保存时格式化：设置 `exclXcl.format.onSave` 为 `true`，或使用 VS Code 原生 `editor.formatOnSave`；两者任一开启生效，都开启也幂等。
- 设置项（均在 `exclXcl.format.*` 下）：`enable`（默认 `true`）、`onSave`（默认 `false`）、`indentSize`（`4`）、`useTabs`（`false`）、`printWidth`（`100`）、`spaceInsideBraces`（`true`）、`finalNewline`（`true`）、`trimTrailingWhitespace`（`true`）、`maxBlankLines`（`1`）。
