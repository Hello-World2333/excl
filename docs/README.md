# EXCL 文档

EXCL 是面向 XCL 的编译期求值超集语言：源代码在编译期求值，最终输出标准 XCL 文本。本目录提供两份独立文档：

- [语法教程](tutorial.md)：词法、变量、类型系统、函数、控制流、宏、模块与常见错误。
- [标准库文档](stdlib.md)：全部内建函数、XCL 结构函数、修饰符与 `input()`/`print()` 行为。
- [格式化器](formatting.md)：`format` 命令、`.exclfmt.json` 仓库配置与 EXCL/XCL 格式化规则。

根目录的 [README](../README.md) 仍保留完整语言标准与实现说明，适合查阅边界细节。

## 最小示例

```excl
// 单行注释：// 到行尾
name="EXCL"
print("Hello, " $name)
me welcome you
```

编译结果是一行 XCL：

```xcl
me welcome you
```

编译期 `print` 输出到 stderr 并带 `[print] ` 前缀，不会写入 XCL 产物。

## 命令行

```text
excl compile <input.excl> [-o output.xcl] [options]
excl check <input.excl> [options]
excl format <input.excl|input.xcl> [-o output | --write] [--config FILE]
excl version
excl help
```

| 选项 | 作用 |
| --- | --- |
| `-o <file>` | 指定输出 XCL 文件；省略时写到 stdout |
| `--max-depth <N>` | 限制编译期调用/展开深度 |
| `--max-loops <N>` | 限制 `while` / `range` 等循环次数 |
| `--no-print-log` | 关闭 stderr 的 `[print]` 日志 |
| `--no-warnings` | 禁用 warning 诊断，error 仍照常报告 |
| `--input <text>` | 为 `input()` 提供文本输入 |
| `--input-file <path>` | 从文件读取 `input()` 输入 |
| `--input -` | 从 stdin 读取 `input()` 输入 |

`format` 子命令格式化 EXCL / XCL：默认写 stdout，`-o <file>` 写文件，`--write` / `-w` 原地覆盖；按扩展名推断语言（stdin 归 EXCL，XCL stdin 用 `xcl format -`）。配置来自从输入文件目录向上查找到的最近 `.exclfmt.json`（支持 `indentSize`、`useTabs`、`printWidth`、`spaceInsideBraces`、`finalNewline`、`trimTrailingWhitespace`、`maxBlankLines`、`linePipeIndent`、`breakAfterNewline`、`continuationIndentSize`、`lineEnding`、`wrapMode`、`spaceInsideBrackets`、`closingBracketOnOwnLine`、`objectWrap`、`blankLinesAfterDirectives`、`blankLinesBetweenDeclarations`、`alignTrailingComments`、`spaceBeforeLineComment`），或用 `--config <file>` 指定配置文件；命令行不提供这些风格开关。详见 [格式化器](formatting.md)。

- 输入文件写 `-` 时从 stdin 读取 EXCL 源码。
- `--input` 与 `--input-file` 互斥；未提供输入时按空输入流处理。
- 只要存在任意 `error` 级诊断，编译整体失败：不写出、也不覆盖 `-o` 目标文件。
- `warning` 不阻断编译；`--no-warnings` 可关闭。
- 诊断分为 `static`（静态检查）与 `runtime`（编译期求值）两个阶段，信息中包含源码位置。

## 相关仓库

- `excl`：EXCL → XCL 编译器（本仓库）。
- `xcl`：XCL 渲染 CLI。
- `excl-xcl-vscode`：VS Code 语法高亮、补全、LSP 与实时预览插件。