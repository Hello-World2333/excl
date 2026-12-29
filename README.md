# excl — 实验性 EXCL → XCL 编译器

用 TypeScript + Node ESM（原生类型剥离，无需构建）实现的实验性编译器：把 EXCL 在**编译期求值**成标准 XCL 文本。EXCL 是 XCL 的超集。

## 文档

- [语法教程](docs/tutorial.md)：从空白敏感的词法规则到类型系统、函数、控制流、宏与模块的完整入门。
- [标准库文档](docs/stdlib.md)：全部内建函数、XCL 结构函数、修饰符与编译期 I/O。
- [文档索引与命令行](docs/README.md)：CLI 选项、诊断阶段与快速示例。
- [EXCL / XCL 格式化器](docs/formatting.md)：`format` 命令、`.exclfmt.json` 仓库配置与格式化规则。

## 快速开始

需要 Node.js >= 22.23.4。

```bash
cd ~/excl

# 编译 demo（demo 里有刻意写出的错误，因此整个编译失败：退出码 1，不写出任何 XCL）
node src/cli.ts compile examples/main.excl -o examples/main.xcl

# 编译无错误的示例（生成 examples/valid.xcl）
node src/cli.ts compile examples/valid.excl -o examples/valid.xcl
# 或使用 bin 入口
./bin/excl.mjs compile examples/main.excl

# 只检查诊断
node src/cli.ts check examples/main.excl

# 格式化 EXCL / XCL（stdout；加 --write 原地覆盖，或 -o 写文件；配置来自 .exclfmt.json）
node src/cli.ts format examples/valid.excl
node src/cli.ts format examples/valid.xcl

# 禁用 warning 诊断（error 仍照常报告）
node src/cli.ts compile examples/valid.excl --no-warnings

# 向 input() 提供输入：直接传文本、读取输入文件，或用 - 从管道读取
node src/cli.ts compile examples/valid.excl --input "第一行"
node src/cli.ts compile examples/valid.excl --input-file data.txt
printf '第一行\n' | node src/cli.ts compile examples/valid.excl --input -

# 测试
node --test tests/*.test.ts
```

编译期 `print(...)` 输出到 stderr（前缀 `[print] `），`input()` 从 `--input` / `--input-file` 提供的文本按行读取（未提供视为空输入），编译产物 XCL 写到 `-o` 指定文件或 stdout。

`examples/main.excl` 的编译结果：

- 打印（stderr）：`Hello World`、`H`、`这是错误`、`World`、`Hi`
- 产物：**没有产物**。只要存在任何 `error` 级诊断，整个编译失败：`CompileResult.xcl` 为空字符串、`output` 为空、CLI stdout 不输出 XCL、`-o` 文件不会被创建或覆盖。
- 诊断：

```text
examples/main.excl:23:1: error: 未定义的变量：v
examples/main.excl:27:1: error: 类型 null 不能插入到顶层
examples/main.excl:31:1: error: 类型 null 不能插入到顶层
examples/main.excl:34:7: error: 递归调用深度超过上限 200，可能存在无限递归
examples/main.excl:92:4: error: 不能将类型 word 赋值给 any[]
```

## 目录

```text
excl/
├── bin/excl.mjs          # 可执行入口
├── src/lexer.ts          # 词法 + #define 模板宏
├── src/compiler.ts       # 语法分析 + 类型检查 + 编译期解释器 + XCL 输出
├── src/cli.ts            # CLI
├── src/format.ts         # EXCL / XCL 格式化器
├── src/formatConfig.ts   # .exclfmt.json 仓库配置读取
├── examples/main.excl    # 需求提供的 demo（含刻意错误，编译失败）
├── examples/valid.excl   # 无错误示例
├── examples/valid.xcl    # 无错误示例的编译产物
├── tests/excl.test.ts
└── tests/format.test.ts
```

## 语言标准（v0.1 实验版）

### 1. 词法与注释

- 空白（空格、换行、制表）是**分隔符**；EXCL 是空格敏感语言，紧贴的记号和被空白分开的记号语义不同（见 §1.1）。
- 行注释 `// ...`，块注释 `/* ... */`（不嵌套）。
- 字符串 `"..."`，支持转义 `\" \\ \n \t \r \0 \uXXXX`。
- 数字字面量：`0`、`1`、`1.5`、`1e1`、`1en1`（`en` 表示负指数）。数字字面量带原始拼写，可被上下文类型提示转成 XCL 词（见 §6）。
- 标点：`( ) [ ] { } < > = := : $ | - . @ ? ...`（`:=` 是紧贴的双字符记号；连续标点可组成多记号宏名，见 §1 宏规则）。**EXCL 不使用逗号**：参数、数组元素、对象字段、泛型类型参数/实参之间一律用空白分隔，出现 `,` 会报诊断。
- 标识符：`[A-Za-z_][A-Za-z0-9_]*`。
- **模板宏**：`#define <记号> <替换序列>`，整行读取；替换序列可以是一串任意 token，例如：

  ```excl
  #define - line()
  #define . |
  ```

  宏会在**顶层模板位置**、**表达式主位置**以及**数组字面量元素/实参/对象字段值**中展开（递归展开上限 2000 次），因此数组和结构调用里也可以使用宏：

  ```excl
  #define . |
  arr:word[]=[me . air]
  ```

  为了不抢走表达式语法，`$`、`(`、`[`、`{`、`true`/`false`/`null`、`fn(...)`/`type<...>` 这些主位置记号和关键字不按宏展开；`-` 不再表示 null，没有任何特殊保留，因此 `#define - line()` 在顶层、表达式和数组字面量内都能展开（例如 `[me - air]` 可得到换行词）；`$var.A` 这种紧贴成员访问的 `.` 作为后缀语法不展开，作为独立元素/主位置的 `.` 会展开。赋值/声明位置即使名称紧贴 `=`/`:=`/`:` 撞宏名也不展开。宏替换后的多个 token 按紧贴序列重新定位，因此 `#define - line()` 展开后仍是可调用结构。宏名是 `#define` 后、第一段空白前的**连续记号序列**（可以是任意长度连续标点，如 `::`、`:::`、`::::`、`->`、`:=`，也可包含标识符）；使用时按相同词法切分做最长匹配（定义了 `:` 与 `::` 时优先 `::`）。替换内容若直接包含宏名自身（如 `#define : : someWord`、`#define ::: :::`）会在定义时直接报错，而不是等到使用时递归展开。

### 1.1 空格敏感（紧贴）规则

**必须紧贴（中间不能有空白）的写法**：

- 变量引用：`$name`、`$@`、`$?`（`$ name` 报错）。
- 赋值/声明运算符与两侧：`x=1`、`x:=1`、`x:Type`、`x:Type=1`；类型声明的冒号两侧必须紧贴（`x: number` 报错，`x : number` 不会被当作类型声明）。
- 调用与函数字面量：`f(...)`、`fn(...)`、`type<...>`、`type` 声明各符号都紧贴。
- 后缀访问：`arr[i]` 的 `[` 紧贴左侧；成员访问 `obj.key` 的 `.` 两侧紧贴。
- 类型语法：`Array<T>`、`word[]`、`word[N]`、`T[N]`、`modifier<eq first>` 内部各符号紧贴（`Array <word>`、`word [3]`、`modifier <eq>` 都会报错）；`modifier<...>` 的成员用空白分隔，不使用逗号。
- 函数参数：`name:Type` 与参数默认值 `name:Type=default` 紧贴；可变形参 `Type ...` 仍允许 `...` 与类型之间留空白（demo 用法）。

**允许空白的上下文**：

- 顶层词/语句之间、函数调用实参之间、数组元素之间、对象字段之间、泛型类型参数/实参之间都用空白分隔；不使用逗号。
- 对象字面量写成 `{ a="b" n=2 }`，字段的 `=` 必须紧贴键和值（与变量赋值一致，避免与同一行的其它语句产生歧义）。
- `()`/`[]`/`{}` 内部靠空白分隔元素，因此元素两侧可留空白；括号本身与表达式之间若属于同一语法构造则按上述规则紧贴。

**宏与空格**：由于 `:` 只有在紧贴左词（`name:Type`）时才是类型标注，`#define : someWord` 后写 `me : you` 会严格解析为三个顶层模板记号 `me` / `:` / `you`，其中独立的 `:` 展开为 `someWord`，输出 `me someWord you`；而 `me:you` 紧贴则仍是带类型声明，报未定义类型 `you`。

### 2. 顶层模板与输出

EXCL 程序顶层是 XCL 模板：

- 裸标识符在值位置直接作为 XCL 词输出（`me welcome you`、`print(WIDTH)` 输出文字 `WIDTH`）；读取变量必须写 `$name`。
- `|` 输出 XCL 空槽；特殊词 `newline`（`line()` 的返回值，源码裸词 `newline` 也是同一特殊词）在顶层输出时转换为换行标记。
- `$expr` 显式插值：求值结果必须是可插入类型。
- 函数调用语句：把返回值中的可插入值依次拼到输出；`null` / 无返回值直接忽略（如 `print`、`while`、`try`、普通辅助函数调用）。
- 可插入类型：`word`（包括特殊词 `newline`，顶层输出时自动转换为换行；XCL 结构函数返回值同样是 `word`）；`word[]`（含 `Array<word>`、`word[N]`）在顶层会自动展开为多个词输出，元素为 `newline` 时产生换行，空数组不产生输出。
- 顶层数字字面量（`number` 值但保留原始字面拼写，如 `0`、`1e1`）会自动按拼写转为 `word` 输出；非法词形（如 `9`）报错。其他 `number`（非字面量计算结果）、`string`、`null`、非 `word[]` 数组等仍会报 `类型 X 不能插入到顶层`。
- 顶层语句按源码行分组输出：同一行的词写成一行 XCL；不同源码行之间输出普通换行（XCL 中换行等价空白，不会产生排版换行；真正的换行必须用 `line()`）。

### 3. 值与类型

| 类型 | 写法/说明 |
| --- | --- |
| `word` | XCL 文字，如 `me`、`air`、空槽 `|`、换行特殊词 `newline`，以及 XCL 结构函数返回的复合词（如 `over(ct ht)`）；`"..."` 是字符串不是词 |
| `number` | 数值，参与 `add`/`lt` 等 |
| `string` | 字符串，支持 `$s[0]` 取字符 |
| `bool` | 布尔值，字面量 `true` / `false`；类型名统一为 `bool`；比较与布尔函数返回 `bool`；`if`/`while` 条件按真值判断 |
| `null` | 空值字面量/类型关键字 `null` |
| 数组 | `T[]` 动态数组、`T[N]` 固定长度、`Array<T>`（等价 `T[]`）、`Array<any>` |
| 联合类型 | 用 `|` 连接多个类型，如 `number|string`、`Array<number|string>`、`(number|string)[]`；赋值时满足任一成员即可 |
| `object` | 动态键值对象，字面量 `{ a="b" n=2 }`；键为标识符或字符串，值可为任意类型；`$o.a` / `$o["a"]` 读写。也支持细粒度对象类型 `{a:number b:string}`（字段间用空白分隔，字段冒号必须紧贴，可嵌套）；`object` 是宽泛对象类型，细粒度对象类型可赋给 `object`，反之不行 |
| 函数 | `fn(...)` 字面量；函数类型名统一为 `function` |
| `modifier` / `modifier<...>` | 修饰符枚举类型：`modifier` 接受全部内建修饰符词（`eq first second spaced tight tighter more less tiny`）；`modifier<eq first>` 只接受列出的词。字面量可直接传给修饰符参数（也用于赋值、数组元素、对象字段、默认参数）；普通 `word` 变量不能隐式传入，需声明为对应 `modifier` 类型或 `cast<modifier<...>>(...)`。修饰符值可赋给 `word`，可继续传给 XCL 结构函数；`typeof` 返回 `modifier` 或 `modifier<...>` |
| 字面量类型 | 数字、字符串、布尔字面量可直接作为类型：`x:1|2=2`、`s:"x"|"y"="y"`、`b:true=true`；字面量可赋给对应原语类型，原语不能赋给字面量（`1|2` 只接受 1 或 2） |
| 函数签名类型 | `fn(number string)->bool`、`fn(number ...string)->word`；`fn(` 紧贴、参数空白分隔、`)` 紧贴最后参数、`)` 紧跟 `->`、`->` 紧跟返回类型；联合参数/返回用括号分组，如 `fn((number|string))->bool`。赋值/传参按参数逆变、返回协变检查，函数体内 `return` 按签名返回类型静态检查 |
| `Record<K V>` | 键值对象类型，如 `Record<string number>`、`Record<"a"|"b" number>`；键类型可为 `string`、数字/字符串字面量或其联合，值类型递归检查；对象字面量在 `Record` 期望下逐键校验，`typeof` 返回 `Record<...>` |

- 类型别名：`type<Body>("Name")`（如 `type<Array<word[3]>>("MyType")`、`type<{a:number b:string}>("Item")`），之后可写 `ls:MyType=[...]`；修饰符枚举同样可定义别名：`type<modifier<eq first>>("SplitMode")`，参数写成 `m:SplitMode`。
- 参数化类型别名：`type<T U>(Body)("Name")`，`<` 紧跟 `type`，类型参数空白分隔，`>(` 与 `)(` 均紧贴，例如 `type<T>(T[])("List")`、`type<K V>(Record<K V>)("Map")`，使用时写 `List<number>`、`Map<string number>`。
- 递归类型：别名可在对象字段、数组、函数签名、`Record` 等构造器内部引用自身或互相引用，例如 `type<{value:number next:Node|null}>("Node")`、`type<T>({value:T next:Node<T>|null})("Node")`；直接无构造器成环（如 `type<Loop>("Loop")`）报 `类型别名成环：Loop`，展开预算 512 防止无限展开。
- 联合类型：`number|string` 表示满足任一成员类型即可；支持多成员 `number|string|bool`、括号数组 `(number|string)[]`、泛型参数 `Array<number|string>` 以及别名 `type<number|string>("NumStr")`；`|` 两侧空白可省略也可保留，类型声明末尾的 `=` 仍必须紧贴类型。
- 联合类型包含 `number` 与 `word` 时，数字字面量默认是 `number`；需要该位置为文字词时显式写 `toWord(1)`：`arr:(number|word)[]=[1 toWord(1)]`，得到第一项 number、第二项 word。
- `true` / `false` 是布尔字面量关键字，可用于任意表达式、数组、对象、默认参数与返回值；不能作为变量名或参数名（`$true`、`true=1` 都会报错）。顶层模板裸写 `true`/`false` 仍遵循顶层裸词规则。`null` 是空值字面量/类型关键字，可用于表达式、数组、对象、默认参数与返回值；`$null`、`null=1` 等变量用法报错，顶层裸写 `null` 按空值表达式处理而不是 XCL 词。
- `any` 与任意类型互相可赋值（协变）；固定长度数组要求长度一致；数组元素递归检查；联合类型赋值要求源类型可赋给至少一个成员，源联合类型赋给目标联合类型时要求每个源成员都能找到兼容目标成员。
- **细粒度对象类型**：`{a:number b:string}`、嵌套 `{user:{name:string age:number} tags:string[]}`；字段名 `name:Type` 的 `:` 必须紧贴左右，字段可重复检查报错。对象字面量在期望的细粒度对象类型下逐字段检查并校验缺失字段（允许额外字段，结构宽度子类型）；也可先定义别名 `type<{a:number b:string}>("Item")`。`isAssignable<To From>()` 按同样规则判断结构兼容性（源对象必须有目标要求的全部字段且字段类型兼容；目标字段可少于源字段）。
- **`typeof(x)` 返回类型字符串**：未声明/宽泛 `object`、`any` 等仍返回基础类别 `word`、`array`、`object`、`number`、`string`、`bool`、`null`、`function`、`multi`；对显式细粒度对象类型或对象类型别名的变量，返回展开后的结构类型（如 `{a:number b:string}`）；在泛型函数 `fn<T>(...)` 内返回解析后的静态类型（如 `T = {a:number b:string}` 返回 `{a:number b:string}`，`T = number[]` 返回 `number[]`）。`typeof` 结果保留运行时基础类别作为比较别名，因此 `eq(typeof($p) "object")` 对细粒度对象仍为 `true`，同时也可比较展开后的完整字符串。

### 4. 变量、作用域、赋值

- `name=expr`：若最近作用域已有同名变量则**更新它**（可修改外层/闭包变量）；否则在当前作用域声明并按右侧值推断类型。首次赋值推导出的类型同样固定，之后 `=` 赋值必须兼容该类型；如果想改绑为不同类型，请用 `name:=expr` 在当前作用域遮蔽声明（例如 `v=null` 后写 `v:=$?`）。`name:Type=expr` 的显式类型绑定也按声明类型严格检查。
- `name:=expr`：**强制在当前作用域声明新变量**，遮蔽外层同名变量；无类型声明时按右侧值推断新类型。
- `name:Type:=expr`：带类型声明的遮蔽声明（`:=` 两侧必须紧贴，如 `v:word[]:=[1]` 得到新的 `word[]`，外层同名变量不受影响）；右侧严格按 `Type` 检查，不具备 `=` 的改绑兼容性。
- `name:Type=expr`：带类型声明的当前作用域新变量（也可省略 `=expr`，默认 null 并检查类型）。
- **自动类型收窄（TS 风格）**：在 `if` 条件中静态识别 `eq(typeof($x) "number")` / `ne(...)`、`not(...)`、`and(...)`、`or(...)` 以及 `eq/ne($x null)` 的空值判断，在对应分支内临时收窄变量类型参与静态检查（嵌套 `if` 继续基于收窄结果）；分支结束恢复原类型。把未收窄的联合类型变量直接传给更窄参数会报错并提示先用 `typeof(...)` 配合 `if` 收窄。
- `$name` 强制按变量解析；未定义报 `未定义的变量：name`。
- 裸标识符（无 `$`）在**值位置**始终作为 XCL 词字面量，不会读取同名变量（`return`、`print` 等控制/IO 类内建名裸写仍可作为一等函数值；其余内建名如 `eq`、`add`、`get` 在普通值位置、数组、对象字段、`print(...)`、无类型赋值和 XCL 结构函数参数中按 XCL 词字面量处理，需要函数值时使用 `function` 类型期望或直接调用语法，例如 `f:function=eq`、`eq(...)`；XCL 结构函数 `lr/ud/oi/ou/od/ol/or/our/oul/odr/odl/over/d/vd/t/q/shrink/flr/fud/fb/exp` 的操作数与修饰符位置无论是否与内建函数重名都按 XCL 词处理，例如 `lr(ud(person remain eq) solidness)`）；读取变量必须写 `$name`。因此 `WIDTH:number=13` 后 `print(WIDTH)` 静默输出文字 `WIDTH`，`print($WIDTH)` 才输出 `13`；只有因此触发类型错误（如 `getLength(WIDTH)`）时，错误消息才会附带 `（是否忘记 "$" ？）` 提示。裸标识符作为调用被调用者（`f(...)`）时仍按当前作用域变量或内建函数解析，以支持 `r=return; r(x)` 和把变量命名为 `fn` 后调用 `fn(...)`。
- `{ ... }` 创建子作用域；函数体有自己的作用域帧，闭包捕获词法作用域并按引用读取/更新。

### 5. 函数

```excl
f=fn(a:number b:number=2 { ... })
g=fn(number ... { return($@) })
```

- 参数：`name:Type`，可带默认值 `=expr`（调用缺参时在函数帧内求值；`=` 两侧必须紧贴）。
- 可变参数：`Type ...`（无名 rest，元素类型为 `Type`）或 `name:Type...`。
- 函数帧内自动绑定：
  - `$@`：全部实参数组（`any[]`）；
  - `$?`：可变参数数组（无 rest 时为空数组）。
- 显式返回：`return(expr)`；`return(a b)` 或 `return(unpack(array))` 返回多个值；`return()` 无返回值。多返回值不自动打包成数组：赋值/条件/单值表达式等单值上下文只取第一个值，调用实参位置会展开（如 `over(unpack($v))`），需要全部值时显式用 `pack(...)` 收集。顶层直接调用表达式（包括 `$f()`、`(unpack($v))`、`$o.f()` 等显式写法）保留全部多返回值并输出。
- 隐式返回：函数体最后一条是调用表达式时隐式返回该调用（保留其多返回值，用于 `while(fn({lt($i $n)}) ...)` 这类 thunk 条件）；其他表达式语句只执行，不作为隐式返回。内建函数是一等函数值，可写 `r=return` 后 `r(x)`；裸写内建函数语句（如 `return me air`）会报错，必须写成 `return(...)` 调用或赋值/传参引用。
- 函数值可立即调用：`fn({ ... })()`。
- 递归深度上限默认 200（`--max-depth N` 可调），超过报递归/无限递归错误；`while` 循环次数上限默认 1,000,000（`--max-loops N` 可调）。
- **泛型函数**：字面量写成 `fn<T U>(参数... { 函数体 })`（多个类型参数用空白分隔，不使用逗号），尖括号必须紧贴 `fn`，`>` 后紧贴 `(`；调用写成 `f<Type>(...)` 或多个类型实参 `g<Type1 Type2>(...)` 或让编译器从实参的静态类型推导（`fn<T>(x:T){...}`、`fn<T>(xs:T[]){...}`、`fn<T>(x:T|null){...}` 等模式）。类型实参数量不匹配、无法推导或对非泛型函数/内置函数传类型参数都会报错；闭包会捕获外层类型绑定，返回的闭包可继续使用 `T`。泛型推导使用实参的静态类型（变量声明/收窄后的类型、字面量结构类型），因此 `typeof($x)` 在泛型体内可得到更详尽的类型。
- **函数重载**：同一作用域内重复用 `name=fn(...)` 定义同名函数时，后续定义会追加为同一函数值的重载分支，而不是覆盖前一个；`:=` 重新声明会重置重载组。调用按实参数量/类型匹配（支持默认参数、可变参数，以及字面量类型、联合类型、细粒度对象、固定长度数组、`modifier<...>`、泛型候选的优先级）。相同签名重复定义、没有候选或歧义会报编译错误；未调用的函数体也会按重载规则做静态检查。函数类型的固定签名赋值/传参要求至少一个重载匹配。
- **类型强制转换 `cast<Type>(value)`**：唯一显式绕过赋值兼容检查的入口；运行时转换 `number`/`string`/`word`/`bool`/`null`/`void`/`any`、递归转换数组元素、对联合类型按成员尝试；`cast<{a:number}>(obj)` 只把对象标记为目标细粒度类型，不检查/转换字段；无法转换（如 `cast<number>("abc")`）报编译期错误。
- **类型兼容性检查 `isAssignable<To From>()`**：不接收值参数，返回 `bool`，表示 `From` 类型是否能赋值给 `To` 类型；覆盖 `any`/`void`、联合类型、宽窄数组、固定长度以及细粒度对象的结构宽度子类型（如 `isAssignable<{a:number} {a:number b:string}>()` 为 `true`，反向为 `false`；`isAssignable<object {a:number}>()` 为 `false`）。
- **文件顶层 `return` 是模块返回值**：在文件顶层执行到 `return(...)` 会停止该文件后续顶层语句，不再报 `return 只能出现在函数体内`；多个返回值按函数返回规则折叠为数组，`return()` 为 `null`。入口文件的顶层返回值被忽略；通过 `require(path)` 加载时，该值就是模块返回值。

### 5.1 模块：`require` 与 `#include`

- `require(path)`：全局内建函数，参数是一个字符串路径；相对路径按**调用方当前源文件所在目录**解析（CLI 会自动传入输入文件路径，API 用 `compileExcl(source, { sourcePath })` 指定；没有源文件路径时相对 `process.cwd()`）。返回目标文件顶层 `return` 的值；目标文件没有顶层 `return` 返回 `null`；目标文件顶层 `return(a b)` 多返回值折叠为数组。
- `require` 的隔离性：目标文件在独立的 lexer/宏表/作用域中编译执行，目标文件的 `#define` 和顶层变量既不会带进调用方，调用方的宏和变量也不会进入目标文件；但目标文件返回的函数会保留其闭包和源文件路径，后续调用时其中的 `require("相对路径")` 仍按目标文件目录解析。同一顶层编译中重复 `require` 同一绝对路径会复用缓存；循环 `require` 产生循环依赖诊断。
- `require` 的错误：文件不存在、目标文件编译失败、循环依赖都产生编译诊断，并使整个编译原子失败（不输出半成品 XCL）。目标模块内的编译错误以及模块函数内部的运行时错误会保留原模块文件路径与正确行列，不再冒泡到调用方文件的行号。
- `#include "文件"`：文本级复制粘贴关键字，在词法分析前把目标文件内容原样展开到指令所在位置（不是模块，不创建新作用域）；相对路径按当前源文件目录解析，嵌套 `#include` 按被包含文件目录解析。被包含文件中的 `#define`、顶层变量、函数与语句从展开位置起与主文件共享；字符串、`//` 行注释和 `/* ... */` 块注释中的 `#include` 不展开。
- `#include` 的错误：语法不是 `#include "文件"`、文件不存在、循环包含都会产生编译诊断并使整个编译原子失败。

### 6. 表达式与调用

- 调用参数以空白分隔，不支持逗号：`add($i 1)`、`join($v $w)`、`rep(join(6 1e1) 2)`。
- 没有中缀运算符；运算通过内建函数完成。
- 支持 `(expr)` 分组、`$arr[$i]` / `$arr[keys]` / `$s[0]` / `$@[2]` 后缀索引、数组字面量 `[me welcome you]`。
- 后缀 `[` 必须**紧贴**左侧表达式（中间无空白），因此 `$arr[0]` 是下标，而函数调用 `f($x [])` / `f($x [me air])` 中带空白的 `[]` 是独立数组实参；这消除了空白分隔调用与数组字面量的歧义。
- 对象字面量 `{ a="b" n=2 }` 在表达式位置解析（赋值右侧、函数参数、`return(...)` 等）；键可用标识符或字符串，字段之间用空白分隔（不使用逗号）；语句开头的 `{ ... }` 仍是作用域块。
- 对象/数组支持成员访问 `$o.a`（等价 `$o["a"]`）和下标 `$o["a"]`；对象下标赋值 `$o.a=9` / `$o["a"]=9` 会写入/新增字段；数组/字符串下标行为不变。对象键允许 `string`、`word` 或整数 `number`。
- 数组字面量元素空白分隔。
- **顶层 `word[]` 自动展开**：顶层 `$arr`、顶层数组字面量 `[me air]`、以及函数调用返回 `word[]` 时，会按元素顺序展开为多个顶层词输出；空 `word[]` 不输出。数组在表达式内部（参数、赋值、索引等）仍是数组，不会展开。
- **数字字面量的双重角色**：`i=0` 是 number；在需要 `word` 的位置（如 `rep` 的 `w:word[]` 参数、XCL 结构函数操作数、`Array<word>` 元素）自动按原始拼写转为 XCL 词：`6 → 6`、`1e1 → 1e1`、`1en1 → 1en1`。**顶层直接输出数字字面量（`0 1 2`、`$i` 中保留字面拼写的值、函数返回 `1e1`）时也会自动转为 XCL word 输出**，不再需要手写 `toWord`；非法词形（如 `9`、`10`、`1.5`）报错并原子失败。非字面量计算得到的 number（如 `add(1 2)`）仍按 number 不可插入顶层报错。该转换同样适用于 `join(6 1e1)` 这类泛型调用。
- 数字字面量在需要 `number` 的上下文保持数值。
- **换行特殊词 `newline`**：`line()` 只返回普通 `word` 值 `newline`（类似 `|` 空槽字面量），可以存入 `word`/`word[]`、作为参数或返回值经过自定义函数传递；顶层输出 `newline` 时转换为换行标记 `line()`。`newline` 不能作为 XCL 结构函数的字形参数。

### 7. 内建函数

| 函数 | 语义 |
| --- | --- |
| `add(a b)` | 两个 number 相加，或两个 string 拼接 |
| `sub(a b)` / `mul(a b)` / `div(a b)` / `mod(a b)` | 两个 number 的减、乘、除、取余；除数为 0 报错 |
| `abs(x)` / `floor(x)` / `ceil(x)` / `round(x)` | number 数学函数 |
| `lt(a b)` / `gt(a b)` / `le(a b)` / `ge(a b)` | 两个 number 比较，返回 bool |
| `eq(a b)` / `ne(a b)` | 深比较（支持数组/对象递归），返回 bool |
| `not(x)` | 按真值取反，返回 bool（空数组/空对象/null/0/空字符串/空 bool 为假） |
| `and(a b ...)` / `or(a b ...)` | 逻辑与/或，按真值判断并短路求值，返回 bool；至少 1 个参数。`or` 同时是 XCL 二元结构函数：调用参数为 2~3 个且前两个（及可选第三个修饰符）都是 word/数字字面量或静态类型为 word/modifier 时按 XCL 组装（如 `or(me air)`、`or(me air more)`），否则按布尔或（如 `or(false true)`、`or($bool1 $bool2)`） |
| `nand(a b ...)` / `nor(a b ...)` | 逻辑与非/或非，按真值判断并短路求值，返回 bool；至少 1 个参数 |
| `xor(a b ...)` / `xnor(a b ...)` | 异或/同或，按真值统计奇偶，返回 bool；至少 1 个参数（`xor` 奇数个真为真，`xnor` 偶数个真为真） |
| `toBool(x)` | 按真值规则转换为 bool |
| `toWord(x)` | 显式转换为 XCL word：word 原样返回，number 转为合法 XCL 数字词（如 `toWord(1)`），非空且无空白的 string 转为 word；用于联合类型中显式消除 number/word 歧义 |
| `join(a b ...)` / `pack(a b ...)` | 显式打包为数组：数组参数展开一层、标量追加；`pack()` 返回 `[]`，`pack(f())` 可把多返回值收成数组；返回新数组（`join` 至少 1 个参数） |
| `slice(x start [end])` | 数组/字符串切片，支持负索引；字符串按码点切片 |
| `indexOf(container needle)` | 数组按深比较查找元素 / 字符串查找子串，返回下标或 -1 |
| `contains(container needle)` | 数组包含 / 字符串包含 / 对象包含键，返回 bool |
| `push(arr ...values)` | 追加元素并返回同一数组；元素按数组元素类型检查 |
| `range([start] end [step])` | 生成整数数组；`range(5)` = `[0 1 2 3 4]`，步长不能为 0，数量受 `maxLoopIterations`（`--max-loops`）上限保护 |
| `has(target key)` | 对象是否有键 / 数组是否有下标，返回 bool |
| `get(target key [default])` | 安全读取对象/数组/字符串；缺失返回 default 或 null |
| `set(target key value)` | 写对象字段或数组下标（数组下标遵循追加/覆盖规则），返回 target |
| `del(target key)` | 删除对象键或删除数组元素（数组会前移），返回 bool |
| `keys(x)` / `getKeys(x)` | 对象返回字符串键数组，数组返回 `[0, 1, ..., len-1]` |
| `values(x)` | 对象返回值数组（按插入顺序），数组返回浅拷贝数组 |
| `merge(a b ...)` | 合并多个对象为新对象，后者覆盖前者同名字段（浅合并） |
| `split(s sep)` | 字符串按分隔符拆成 string[]；`sep` 为空串时按码点拆分 |
| `replace(s from to)` | 替换字符串中第一次出现的 `from` |
| `upper(s)` / `lower(s)` / `trim(s)` | 字符串大写/小写/去首尾空白 |
| `toString(x)` | 任意值转字符串（对象/数组格式同 print） |
| `unpack(arr)` | 数组解包为多个返回值，在 `return(...)`、调用实参位置（`$@`/`$?`）展开；需要重新收集请显式 `pack(...)` |
| `getLength(x)` | 数组/字符串/对象长度（对象为键数） |
| `typeof(x)` | 类型名字符串；细粒度对象类型与泛型内返回展开的静态类型，同时保留基础类别比较（见 §3） |
| `cast<Type>(value)` | 无视类型兼容检查的强制运行时转换；数组递归转换，联合类型按成员尝试，细粒度对象只重标记类型 |
| `isAssignable<To From>()` | 判断 `From` 是否能赋值给 `To`，返回 bool；接收 2 个类型参数、0 个值参数 |
| `require(path)` | 加载并编译执行另一个 EXCL 文件（独立宏表与作用域），返回其顶层 `return` 值；无顶层 `return` 返回 `null`；文件不存在/编译失败/循环依赖报诊断 |
| `print(...)` | 编译期打印（stderr 前缀 `[print] `），返回 null |
| `input()` | 读取下一条输入行，返回 `string`；EOF 或未提供输入时返回 `null`（类型 `string\|null`，可用 `eq($x null)` 判断并自动收窄） |
| `hasInput()` | 查看是否还有未消费的输入，返回 bool；不消费输入 |
| `error(msg)` | 抛出可被 `try` 捕获的编译期错误 |
| `return(...)` | 函数返回（可展开 `unpack` 多值） |
| `if(cond thenFn [elseFn])` | 按真值惰性调用 thunk：`if(lt($n 1) fn({...}) fn({...}))` |
| `while(condFn bodyFn)` | 编译期循环；两个参数都是返回条件/执行体的 thunk |
| `try(bodyFn handlerFn)` | 捕获编译期错误并以错误字符串调用 `handlerFn(err:string)` |
| `line()` | 无参数，返回特殊 `word` 值 `newline`；可进入 `word[]` 和自定义函数词流，顶层输出时转换为换行标记 |
| XCL 结构 | `exp(word number)`、二元 `lr/ud/oi/ou/od/ol/or/our/oul/odr/odl/over`、一元 `d/vd/t/q/shrink/flr/fud/fb`；修饰符作为第三个 word 参数（`lr(me you tight)`、`oi(me air more)` 等）。用户函数的 `modifier` / `modifier<...>` 参数可接收并传递修饰符值 |

`line()` 返回特殊 `word` 值 `newline`，因此可放入 `word[]`、作为参数/返回值经用户函数传递；顶层输出 `newline` 时转换为换行。`newline` 不能作为 XCL 结构函数的参数。XCL 结构函数参数必须是 `word`，返回值也是普通 `word`（复合词文本），因此可赋给 `word` 变量、放进 `word[]`、作为函数参数传递，也可直接作为顶层模板单元输出；EXCL 不再区分单独的 glyph 类型。

### 8. 数组、下标与引用语义

- 数组是引用值：参数传递、闭包捕获、下标赋值都修改同一个数组对象（`up($value $v)`、`$v[getLength($v)]=$value` 依赖这一点）；`word[]` 在顶层输出位置自动展开，其他类型数组仍不可插入顶层。
- 读下标：越界/负数返回 null；字符串越界返回 null；字符串下标按 Unicode 码点取单字符字符串。
- 写下标 `arr[i]=v`：`i == length` 追加，`i < length` 覆盖，`i > length` 或负数报错；写入值按数组元素类型检查。
- 数组下标若求值为数组（如 `$arr[keys]` 且 `keys` 是键数组）：本实验版返回 `null`（不扩散为多键/多值语义）。
- `getKeys` 返回数字数组（数组）或字符串数组（对象），可作为下标使用。
- 对象是引用值：参数传递、闭包捕获、`set`/`del`/下标赋值都会修改同一个对象；`merge` 返回新对象不修改入参。
- `set`、`push`、`del` 作为表达式有返回值；若在顶层作为单独调用语句使用，返回值会按“调用语句输出”规则尝试插入 XCL 而非自动丢弃，可写成 `_=set(...)` 或放进块 `{ set(...) }` / 函数体表达式中调用。

### 9. 错误与诊断

- 所有求值发生在编译期；类型错误、未定义变量、不可插入顶层、递归/循环超限、用户 `error(...)` 都变成逐条诊断，级别为 `error`：`文件:行:列: error: 消息`。每条诊断还带有 `length`（高亮字符数），指向实际出错的记号或表达式（例如类型不匹配指向右侧值 / 实参，未知函数指向函数名，类型别名错误指向类型名），VS Code 插件据此绘制多字符范围而不是只框一个字。跨 `require` 模块产生的诊断额外带 `file`（实际源文件绝对路径）；缺失闭合 `)`/`]`/`}`/`>` 的错误定位到对应未闭合开符号，而不是输入末尾。
- 诊断带有 `phase: 'static' | 'runtime'`：语法、类型、未调用函数静态检查等为 `static`；`error()`、递归/循环上限、除零、数组越界等求值期失败为 `runtime`。`CompileOptions.reportRuntimeErrors: false` 可让 IDE 静态检查忽略 runtime 诊断（预览/CLI 默认报告）。
- 诊断支持 `warning` 级别：`文件:行:列: warning: 消息`。值位置裸写已定义变量名（如 `WIDTH`、顶层模板裸词 `var`，或 `var.A` 被宏拆开后的 `var`）默认按 XCL 文字静默输出，不打扰正文；若该文字值随后引发类型错误（例如 `getLength(WIDTH)` 得到 `word`），错误消息会提示 `（是否忘记 "$" ？）`。
- **未调用函数的静态检查**：数组、对象、函数字面量等表达式在编译期记录；顶层编译完成后，即使函数从未被调用，也会对其函数体做静态检查，把未定义变量/函数、类型不匹配、内建函数参数数量/类型错误、非法下标访问、函数体中的模板输出语句等错误定位到函数定义处（`require` 子模块中的函数错误保留模块文件与行列）。仅依赖运行期具体值的错误（例如运行到某次除法才发现除数为 0）仍只在调用时报告；函数体里的 `error(...)` 本身是合法调用，不会静态报错。
- 编译器会继续收集后续诊断用于一次性报告，但**失败是原子化的**：只要存在任意一条 `error` 级诊断，整个编译失败，`CompileResult.xcl` 为 `''`、`output` 为 `[]`，CLI 不向 stdout 输出 XCL，也不会创建或覆盖 `-o` 文件；仅有 `warning` 时照常产出 XCL。
- 编译期 `print` 与诊断分离：`print` 到 stderr；只有没有 error 时才会产生 XCL 产物。
- 退出码：存在 `error` 为 1；仅 warning 或成功为 0。
- 关闭 warning：CLI 使用 `--no-warnings`，API 使用 `compileExcl(source, { disableWarnings: true })`。关闭后 warning 不再出现在诊断和 stderr 中，`error` 及原子失败规则不受影响；`require` 子模块继承该开关。
- 输入流：API 使用 `compileExcl(source, { input: "第一行\n第二行" })`；CLI 使用 `--input <text>` 或 `--input-file <path>`（值为 `-` 时从 stdin 读取），两者互斥。未提供输入等同于空输入流；输入按行消费，末尾换行不会产生额外的空行，`require` 子模块共享同一输入游标。

---

## 我在 demo 之外补充的语法标准

1. **宏的边界**：`#define` 只做记号级模板替换，在顶层模板位置、表达式主位置以及数组字面量/实参/对象字段值中展开；`$`、`(`、`[`、`{`、布尔/`null` 与函数/type 关键字不展开；`-` 是普通标点记号，可由宏自由覆盖，不再承担 null 字面量；紧贴成员访问的 `.` 作为后缀不展开；带递归展开次数上限；不提供函数式宏与 `#undef`。
2. **数字字面量的上下文双重语义**：数字字面量保留原始拼写，在 `word` 期望上下文中转成 XCL 词（支持 `6`、`1e1`、`1en1`），在 `number` 上下文保持数字；通过参数/数组/`join` 的期望类型向下传播；顶层直接输出保留字面拼写的数字（含 `$x` 赋值后的字面量）时自动按原拼写作为 XCL word 输出，非法词形报错，非字面量计算得到的 number 仍不可插入顶层。
3. **裸标识符语义**：值位置的裸标识符始终是 XCL 词字面量（内建函数名除外），不读取同名变量；读取变量必须写 `$name`，与已定义变量同名时静默作为文字；若引发类型错误则在报错中提示可能漏写 `$`。调用被调用者位置的裸标识符仍会解析变量函数/内建函数；未定义函数在调用位置报错。
4. **赋值三态**：`=` 更新最近绑定否则声明；`:=` 强制当前作用域遮蔽；`name:Type=...` 带类型声明；并规定块/函数/闭包作用域与按引用数组语义。
5. **函数细节**：默认参数、无名/有名可变参数、`$@`/`$?`、仅末位调用表达式隐式返回（保留多返回值；裸内建函数语句报错而非隐式返回）、内建函数为一等函数值可赋值/传参/别名调用、IIFE、递归深度与循环次数上限；多返回值不自动打包成数组，单值上下文只取第一个值，调用实参展开，`pack(...)` 显式打包。
6. **类型系统细节**：`Array<T>` 与 `T[]` 等价、`T[N]` 固定长度、`type<Body>("Name")` 与参数化 `type<T U>(Body)("Name")` 类型别名、递归/互递归别名、字面量类型、`fn(...)->Ret` 函数签名类型、`Record<K V>` 键值对象类型、`|` 联合类型（含括号数组、泛型参数、别名、协变赋值检查）、`true`/`false` 布尔字面量与 `bool` 类型、`any` 协变、固定长度校验、细粒度对象类型 `{a:number b:string}` 与结构宽度兼容、`typeof` 展开类型与类别比较双语义、`cast<T>` 强制转换、`isAssignable<To From>()` 类型兼容检查、`fn<T>` 泛型函数及静态实参推导、错误消息中的类型显示（如 `Array<any>` 显示为 `any[]`、联合类型显示为 `number|string`）。
7. **内建函数完整语义**：`join`/`pack` 扁平拼接、`unpack` 多返回值、算术/比较/字符串/数组/对象辅助函数、布尔运算 `not/and/or/xor/nand/nor/xnor` 与 `toBool` 转换、`if/while/try` 的 thunk 约定、`try` 捕获范围、`error` 原样消息、`print` 输出流、`getKeys` 数组返回整数数组/对象返回字符串键、`eq` 深比较对象与数组、字符串按码点索引。
8. **数组与对象规则**：数组越界读返回 null、允许 `i==length` 追加、下标赋值类型检查、数组作下标时返回 null、数组引用共享；`object` 是动态键值映射，对象字面量 `{ a="b" }` 在表达式位置解析、支持 `$o.a`/`$o["a"]` 与下标赋值，对象引用共享、键为 string/word/整数，`merge` 浅合并不改入参，`getLength`/`getKeys`/`contains`/`has`/`get`/`set`/`del`/`keys`/`values` 均支持对象。
9. **XCL 直通的调用约定**：XCL 结构函数可直接当普通函数调用（空白分隔参数），修饰符作为第三个裸词参数并做合法性检查，输出规范化 XCL（`exp` 第二参数带显式正负号）；`line()` 返回特殊词 `newline`，可在词流中经自定义函数传递，顶层输出时转成换行，不能作为 XCL 字形参数。
10. **输出与诊断规则**：顶层模板按源码行分组换行、语句内输出空白分隔；`$` 插值严格检查可插入类型（数字字面量自动转为 XCL word，非字面量 number/string/null 等仍报错），调用语句忽略 null/void；诊断带行列、失败语句继续编译、退出码约定；诊断分 `error` / `warning` 两级，值位置裸词与已定义变量同名时静默输出，不阻断编译；仅在引发类型错误时提示可能漏写 `$`。
11. **语法边界**：不使用逗号（调用实参、数组元素、对象字段、泛型类型参数/实参均以空白分隔，出现逗号报错）、后缀 `[` 下标必须紧贴左侧表达式（因此 `f($x [])` 解析为两个实参 `$x` 与 `[]`，`$arr[0]` 仍是下标）、支持 `(...)` 分组与 `$o.a` 点访问（`.` 两侧必须紧贴）、不支持中缀运算符与分号语句（分号可被忽略）；顶层 `$x[..]=...` 与 `$o.a=...` 也支持赋值；`fn` 作为变量名/参数名时，`fn(...)` 在不符合函数字面量语法时会回退为普通调用。
12. **顶层 `word[]` 自动展开**：`word[]`、`Array<word>`、`word[N]` 以及推断为 `word[]` 的数组字面量，在顶层输出位置（`$arr`、顶层 `[me air]`、返回 `word[]` 的函数调用等）自动按顺序展开并拼接输出；元素为 `newline` 时产生换行，空数组不输出，非 `word[]` 数组仍报不可插入；该展开只发生在顶层输出阶段，不影响表达式/参数中的数组语义。
13. **空格敏感规则**：绝大多数语法要求记号和运算符紧贴（`$x`、`x=1`、`x:=1`、`x:Type`、`f(...)`、`fn(...)`、`obj.key`、`arr[i]`、`Array<T>`、`word[N]`），空白主要作为词/语句/实参/元素/字段分隔符；对象字面量字段的 `=` 两侧必须紧贴；独立的宏记号（如 `#define : someWord` 后 `me : you` 中的 `:`）因与左词有空白而不会被误判为类型标注。
14. **模块与包含**：文件顶层 `return` 作为模块返回值；全局 `require(path)` 以隔离的宏表/作用域加载目标文件并返回其顶层 `return`（无则 `null`，文件不存在/失败/循环依赖报错，成功模块在同一次编译内缓存）；`#include "文件"` 在词法分析前做文本级复制粘贴，共享包含后的宏与变量，嵌套相对路径按被包含文件解析，缺失/循环/语法错误报错；`function` 是唯一函数类型名。
15. **布尔与联合类型语法**：`true`/`false` 是表达式关键字且不能用作绑定名；布尔类型统一为 `bool`；布尔运算按真值语义，`and`/`or`/`nand`/`nor` 短路，`xor`/`xnor` 按真值奇偶，转换函数为 `toBool`；联合类型使用 `|` 分隔成员，支持 `(A|B)[]` 与 `Array<A|B>`、`type<A|B>("Name")` 别名，类型检查按成员任一匹配且源联合到目标联合逐成员匹配。

## 从 `main.excl` demo 中看到的语法

- `#define <token> <replacement>` 宏：`-` → `line()`、`.` → `|`；模板顶层 `me welcome you -` 等价于 `me welcome you line()`。
- 注释：`// 单行`、`/* 多行 */`（被忽略）。
- 顶层裸词序列即 XCL 句子；`line()` 返回特殊词 `newline`，顶层输出时表现为换行；`|` 是空槽，同时可作为 `word` 字面量参与赋值、表达式、数组和 XCL 结构函数调用（如 `x=|`、`lr(me $x tight)`）。
- 变量：`name=expr` 声明/更新，`$name` 引用（裸名在值位置是文字，不能当变量读取，同名时也静默输出；因此触发类型错误时会提示是否漏写 `$`）；`name:Type=expr` 带类型声明（`v:word[]=[]`、`ls:MyType=[...]`）；`:=` 强制遮蔽（`a:="World"`）。
- 块 `{ ... }` 作用域；闭包修改外层变量（`i` 在 `while` 的 lambda 里被 `add` 更新）；函数内局部变量出块失效。
- 函数字面量 `fn(params { body })`：参数 `name:type`、默认参数 `v:word[]=[]`、可变参数 `fn(number ... { ... })`、立即调用 `fn({ ... })()`；内建函数本身也是一等函数值（`r=return`、`r(x)`）。
- 函数式控制流：`if(cond fn({...}) fn({...}))`、`while(fn({cond}) fn({body}))`、`try(fn({body}) fn(err:string {...}))`——条件/分支/异常处理都以 thunk 传递。
- 返回值：`return(expr)`；`return(unpack($v))` 把 `word[]` 转为多返回值，顶层调用时可展开插入多个 XCL 词；`$@` 全部参数、`$?` 可变参数、`$@[2]` 手动取参数。
- 数组：`[me welcome you]` 字面量、`$arr[$i]` 取元素、`$arr[3]` 越界为 `null`、`$v[getLength($v)]=$value` 下标追加；`join` 拼接数组；`getKeys`、`getLength`。
- 字符串：`"..."`、`$s[0]` 取字符；`typeof`、`eq`、`add`、`lt`。
- null：关键字 `null`；`null`、字符串、非字面量计算得到的 `number`、非 `word[]` 数组等不能直接插入顶层；数字字面量自动按原拼写转为 XCL word，`word[]` 在顶层自动展开（demo 中仍保留 `unpack($v)` 显式展开写法）。
- 类型：`number`、`string`、`word`、`word[]`、`Array<any>`、`word[3]`、`type<Array<word[3]>>("MyType")` 类型别名、`any`。
- 编译期行为：`print` 编译期输出且不进入产物；`error` 与 `try` 错误处理；`rr` 自递归在编译期爆炸（无限递归）；`up(welcome)` 触发类型错误 `不能将类型 word 赋值给 any[]`；demo 中带“错误/应为/编译会爆炸”的注释是刻意标出的预期语义/诊断。

## npm 安装

已发布到 npm：https://www.npmjs.com/package/@linyun-host/excl

全局安装：

```bash
npm install -g @linyun-host/excl
excl version
excl compile input.excl -o output.xcl
```

也可以不全局安装，临时运行：

```bash
npx @linyun-host/excl version
npx @linyun-host/excl compile input.excl -o output.xcl
```

## 维护者发布

从仓库构建并发布（先把仓库克隆到本机并切到 `excl` 目录）：

```bash
npm login --scope=@linyun-host
npm ci
npm test
npm pack --dry-run
npm publish --access public
```

`prepack` 会自动构建 `dist/`，`prepublishOnly` 会自动运行测试。如果版本号已存在，先修改 `package.json` 的 `version`（以及 `src/cli.ts` 的 `VERSION` 保持一致）再发布。
