# EXCL / XCL 格式化器

`src/format.ts` 是 EXCL / XCL 共用的格式化器；`excl format`、`xcl format` 与 VS Code 插件使用同一份格式化实现和同一份仓库配置。

```ts
import { formatCode, formatExcl, formatXcl } from './src/format.ts';

formatExcl('x = 1\nif (gt($x 0) fn({ print("ok") }))\n').text;
formatXcl('lr( me   you ) line() me air').text;
formatCode(source, 'excl', { indentSize: 2, printWidth: 80 }).text;
```

## 仓库配置：`.exclfmt.json`

格式化器只读取仓库内的 `.exclfmt.json`，不依赖编辑器设置。查找方式：从被格式化文件所在目录开始，向上查找最近的 `.exclfmt.json`（stdin / untitled 文档从当前目录 / 工作区目录开始）；找不到时使用默认值。两个仓库也可以各放一份配置。

配置文件支持以下可选键（未写时使用默认值）：

```json
{
  "indentSize": 2,
  "useTabs": false,
  "printWidth": 80,
  "spaceInsideBraces": true,
  "finalNewline": true,
  "trimTrailingWhitespace": true,
  "maxBlankLines": 1,
  "linePipeIndent": true,
  "breakAfterNewline": true,
  "continuationIndentSize": 2,
  "lineEnding": "lf",
  "wrapMode": "fill",
  "spaceInsideBrackets": false,
  "closingBracketOnOwnLine": true,
  "objectWrap": "preserve",
  "blankLinesAfterDirectives": 0,
  "blankLinesBetweenDeclarations": 0,
  "alignTrailingComments": false,
  "spaceBeforeLineComment": 1
}
```

| 键 | 类型与范围 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `indentSize` | `1..16` 的整数 | `4` | 每级缩进宽度；XCL 多行结构调用也使用该宽度 |
| `useTabs` | 布尔 | `false` | 使用制表符缩进（`true` 时按列换算为一个 `\t` 加必要空格） |
| `printWidth` | `0..10000` 的整数 | `100` | 目标行宽；`0` 表示不自动折行 |
| `spaceInsideBraces` | 布尔 | `true` | 单行花括号内加空格（`{ a=1 }`）；`false` 为 `{a=1}` |
| `finalNewline` | 布尔 | `true` | 非空输出末尾保留换行 |
| `trimTrailingWhitespace` | 布尔 | `true` | 移除行尾空白 |
| `maxBlankLines` | `0..1000` 的整数 | `1` | 最多保留的连续空行数；`0` 删除空行 |
| `linePipeIndent` | 布尔 | `true` | 语义换行后紧跟 `|` 时强制换行并缩进 `|`（缩进宽度为 `continuationIndentSize`），同时把原在 `|` 后单独换行的内容收回到 `|` 同一行（XCL 中源码换行不改变语义）；`false` 不缩进也不配对 |
| `breakAfterNewline` | 布尔 | `true` | 语义换行（`line()`、名为 `newline` 的 word、或展开为它们的宏）后同一行还有非闭合内容时强制换行；不删除源码原有换行 |
| `continuationIndentSize` | `0..16` 的整数 | 跟随 `indentSize` | 续行、折行与 `line() + |` 的额外缩进列宽；`0` 表示不额外缩进 |
| `lineEnding` | `"lf"` / `"crlf"` / `"preserve"` | `"lf"` | 输出换行符；`preserve` 按源码首处换行符保留 |
| `wrapMode` | `"fill"` / `"onePerLine"` | `"fill"` | 超 `printWidth` 时括号/数组/对象/调用参数的换行方式：`fill` 尽量填满每行，`onePerLine` 每项一行 |
| `spaceInsideBrackets` | 布尔 | `false` | 单行方括号内加空格（`[ 1 2 ]`）；`false` 为 `[1 2]` |
| `closingBracketOnOwnLine` | 布尔 | `true` | 多行结束的 `)` / `]` / `}` 独占一行；`false` 收回到上一行末尾 |
| `objectWrap` | `"preserve"` / `"always"` / `"never"` | `"preserve"` | 对象字面量（不误判 `fn(` 花括号代码块）换行策略：`preserve` 保留源码，`always` 强制多行且每个字段一行，`never` 单行（注释仍会保留） |
| `blankLinesAfterDirectives` | `0..3` 的整数 | `0` | `#include` / `#define` 指令块与后续正文之间精确空行数 |
| `blankLinesBetweenDeclarations` | `0..3` 的整数 | `0` | 顶层声明之间至少插入的空行数（保留更多已有空行受 `maxBlankLines` 限制） |
| `alignTrailingComments` | 布尔 | `false` | 对齐连续行尾 `//` 注释 |
| `spaceBeforeLineComment` | `1..4` 的整数 | `1` | 代码与行尾 `//` 注释之间的空格数 |

这些选项只写在 `.exclfmt.json` 里，命令行不提供对应的风格开关。未知键、类型错误、越界值或非法 JSON 会直接报错并带上配置文件路径。

## 命令行

`excl format` 与 `xcl format` 命令名一致：

```bash
excl format main.excl                     # stdout
excl format main.excl --write             # 原地覆盖（-w 同义）
excl format main.excl -o formatted.excl
excl format main.xcl                      # 按扩展名识别语言
excl format - < a.xcl                     # 从 stdin 读取，默认按 EXCL 格式化
excl format main.excl --config other.json # 显式指定配置文件

xcl format main.xcl                       # XCL 仓库同款命令（先校验 XCL 语法）
xcl format main.xcl --write --config other.json
```

- 默认输出到 stdout；`-o <file>` 写文件；`--write` / `-w` 原地覆盖。`--write` 不能用于 stdin，也不能与 `-o` 同时使用。
- 没有 `--language`：文件输入按 `.xcl` / `.excl` 扩展名推断，stdin 归 EXCL；需要格式化 XCL stdin 时用 `xcl format -`。
- `--config FILE` 仅用于跳过 `.exclfmt.json` 自动查找、直接指定单个配置文件；没有其它格式命令行参数。
- `excl format` 退出码：0 成功，2 参数/读取/配置错误。`xcl format` 会先用正常 XCL 解析器校验，语法错误返回 1；配置/参数错误返回 2。

## EXCL 格式化规则

EXCL 是空白敏感语言（绑定 `name:Type=value`、`$name`、调用 `f(...)`、成员访问 `$o.a`、索引 `$a[0]`、类型泛型 `Array<T>` 都依赖记号紧贴），因此格式化器基于无损记号流工作，只调整语法上确定为无关的空白：

- **缩进**：按 `indentSize` / `useTabs` 输出缩进，以 `(` / `[` / `{` 为框架；`fn(...)` 的参数括号不增加块缩进；`{` 增加一级；多行括号/花括号的闭合符号对齐到对应开符号所在行的缩进（`closingBracketOnOwnLine` 可关闭）。源码换行与空行保留（连续空行按 `maxBlankLines` 截断）；`blankLinesAfterDirectives` / `blankLinesBetweenDeclarations` 可精确控制指令后与顶层声明间的空行。
- **绑定与调用紧贴**：`x = 1` → `x=1`，`x : T` → `x:T`，`f (x)` → `f(x)`，`a . b` → `a.b`（当 `.` 不是宏键时），`$ x` → `$x`。`arr [0]` 这类调用实参间的空白不会被误合并。
- **单行花括号/方括号**：`spaceInsideBraces` 控制 `{ a=1 b="x" }`，`spaceInsideBrackets` 控制 `[ 1 2 ]`；`objectWrap` 可选择对象字面量始终展开（每字段一行）、始终单行或保留源码。
- **语义换行与缩进组合**：`line()` 与名为 `newline` 的 word 都是语义换行，宏展开为它们同样生效。`breakAfterNewline` 为 `true` 时，语义换行后同一行仍有非闭合内容就强制换行；`linePipeIndent` 为 `true` 时，语义换行后紧跟 `|`（包括宏展开为 `|`，如 `#define . |`）会输出为下一行按 `continuationIndentSize` 缩进的 `| ...`，并把 `|` 后单独换行的内容收回同一行（XCL 忽略源码空白，不改变渲染语义）。例：`word line() | word` → `word line()\n    | word`，`word - . word`（`-` 为 `line()`、`.` 为 `|`）→ `word -\n    . word`。
- **宏保护**：`#define` / `#include` 整行原样保留；格式化器会收集当前文件及递归 `#include` 文件中定义的所有宏键（包括纯标点如 `-`、`.`、`|`，以及 `123abc`、`a|b`、`a{b` 这类混合紧贴记号序列），正文中出现的宏键保留原有空白与紧邻关系，不会被插入空格拆开、被合并成别的记号，也不会因行宽折行在键内部断开；宏在 `line() |` 语义缩进中按展开结果参与配对。
- **`$x []` 与 `$x[]`**：`f($x [])` 的 `[]` 是独立数组实参，`$arr[0]` / `$arr[]` 是后缀索引；格式化器保留原有空白选择。
- **安全折行**：仅当父框架是 `(` / `[` / `{` 等内部、分隔符是空白、且不在类型尖括号 `<...>` 内时，才在超过 `printWidth` 时于空白处分行；`wrapMode` 决定超宽参数是 `fill`（尽量填满）还是 `onePerLine`（每项一行）；空白敏感紧贴记号（如 `name=`、`$var`、`obj.field`、`Array<T>`）绝不会被拆到两行。顶层裸词行不折行，避免改变同一行 XCL 输出的分组。
- **注释**：`//` 行注释保持在其行尾，`spaceBeforeLineComment` 控制与代码的空格数；`alignTrailingComments` 可对齐连续行尾注释；`/* ... */` 多行块注释内部文本原样保留。
- **收尾**：非空行行尾空白按 `trimTrailingWhitespace` 处理，换行符按 `lineEnding`（`lf` / `crlf` / `preserve`），文件末尾按 `finalNewline` 决定是否保留换行。
- **幂等**：对格式化后的文本再次格式化不会发生变化。
- **语义不变**：格式化后的 EXCL 编译得到的 XCL、`print` 输出与诊断消息内容保持一致（仅源码行号可能因折行/空行整理而改变）。

## XCL 格式化规则

XCL 空白不敏感，语义换行由 `line()` 与名为 `newline` 的 word 决定：

- 忽略源码中的空格与原始换行，把结构函数调用 `op(arg...)`（`(` 紧跟函数名）解析成嵌套表达式；`line()` 与 `newline` 原样输出；默认按 `breakAfterNewline` 强制结束当前输出行。
- 同一行内的顶层表达式用单个空格分隔；结构函数内部参数用单个空格分隔，例如 `lr(me you)`。
- 超过 `printWidth` 时，优先在结构函数调用边界换行：`wrapMode` 为 `fill` 时把参数尽量填满每行再展开，`onePerLine` 时每个参数一行；缩进使用 `continuationIndentSize`（参数层级另按 `indentSize`），闭合 `)` 对齐调用所在缩进（`closingBracketOnOwnLine` 可关闭）。
- 语义换行后紧跟 `|` 时，`linePipeIndent` 使 `| ...` 换到下一行并按 `continuationIndentSize` 缩进，例如 `word line() | word` → `word line()\n    | word`；`linePipeIndent` 为 `false` 时不缩进。
- 保留源码中的空行（连续空行压缩到一个），文件首尾不保留空行；`lineEnding` 控制输出换行符。
- 幂等：格式化后的 XCL 再次格式化不变。

## VS Code 集成

插件对 `excl` / `xcl` 注册 `DocumentFormattingEditProvider`，并把两种语言的 `editor.defaultFormatter` 默认设为 `linyun-host.excl-xcl-vscode`，因此 `Shift+Alt+F` / 命令面板 `Format Document` 可直接格式化。

- 只需支持 VS Code 原生的保存时格式化：在用户/工作区设置里配置 `"editor.formatOnSave": true`（可只对 `[excl]` / `[xcl]` 开启）。插件没有自建的 onSave 逻辑或格式设置项。
- 插件格式化时从当前文件目录向上查找 `.exclfmt.json`（多根工作区按文件实际路径；untitled 文档从第一个工作区目录开始）；找不到就用默认值；配置非法时弹出错误消息并放弃本次格式化。
