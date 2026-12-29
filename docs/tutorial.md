# EXCL 语法教程

本文面向第一次写 EXCL 的读者，覆盖当前 0.1.32 版本的语言语法、类型系统、函数、控制流、宏与模块。标准库函数逐项说明见 [stdlib.md](stdlib.md)。

## 1. 基本规则：空白分隔、没有逗号

EXCL 是空白敏感语言：

- 调用写成 `f(a b)`，数组写成 `[a b]`，对象字面量写成 `{name="Ada" age=36}`。
- **不使用逗号**。`f(a, b)` 会直接产生语法错误。
- 调用、索引、成员访问紧贴左侧表达式：`$arr[0]`、`$obj.name`、`$f(1 2)`。
- 泛型参数也空白分隔：`type<K V>(Record<K V>)("Map")`、`id<number>(1)`。
- 变量声明与赋值中的 `:`、`=`、`:=` 必须紧贴绑定名：`x:number=1`、`x:=2`。写成 `x = 1` 会报语法错误。
- 类型构造符内部不允许插入空格：`Array<word>`、`word[]`、`word[3]`、`modifier<eq first>` 都要连写。

注释只有单行形式，从 `//` 到行尾：

```excl
// 这是一条注释
me welcome you
```

上面代码的编译产物是 XCL：

```xcl
me welcome you
```

## 2. 字面量、变量与 `$`

### 2.1 裸标识符是 XCL 词字面量

在**值位置**，不带 `$` 的标识符是 XCL 词字面量，不会读取同名变量。要读取变量，必须在变量名前写 `$`：

```excl
WIDTH:number=13
print(WIDTH)   // 输出文字 WIDTH，不是 13
print($WIDTH)  // 输出 13
```

关键字字面量包括：

- `null`：空值，对应 XCL 没有的“空”；`print($x)` 会显示 `null`，但不能直接插入顶层输出。
- `true` / `false`：布尔字面量，类型 `bool`，不是普通词字面量。
- `|`：空槽词，可以直接作为 XCL 词使用，例如 `me | you`。

数字字面量在顶层期望 `word` 时会按原拼写转成 XCL 词；非字面量计算得到的 `number` 不能直接插入顶层，需要 `toWord(...)` 转换。

### 2.2 变量声明与赋值

```excl
a=1                     // 推导为 number
b:number=2              // 显式类型
name:string="EXCL"      // 字符串
flag:bool=true          // 布尔
words:word[]=[me you]   // 词数组
```

`=` 用于首次声明，也用于更新已有绑定。已有绑定的类型不会被重新推导，右侧必须能赋值给左侧类型；改变类型需要改用 `:=`：

```excl
x=1
x=2
print($x)   // 2

x:="text"   // 在当前作用域遮蔽旧的 x，类型改为 string
print($x)   // text
```

在函数或 `if` 的 thunk 块内，`:=` 创建当前块的新绑定，不修改外层绑定：

```excl
x=1
if(true fn({
  x:="inner"
  print($x)  // inner
}))
print($x)    // 1
```

### 2.3 字符串

字符串使用双引号，支持常见转义（`\n`、`\t`、`\"`、`\\` 等）。字符串按码点索引和计算长度，`getLength("你好")` 为 `2`。

`input()` 读取一行输入，返回 `string|null`；没有可用输入时返回 `null`：

```excl
name:=input()
if(eq($name null) fn({
  error("请输入名称")
}))
print("Hello, " $name)
```

`if(eq($name null) fn({ error(...) }))` 之后，类型收窄会把 `$name` 视为 `string`。

## 3. 类型系统

### 3.1 基础类型

| 类型 | 含义 |
| --- | --- |
| `word` | XCL 词，例如 `me`、`|`、数字字面量转成的词 |
| `number` | 数字 |
| `string` | 字符串 |
| `bool` | `true` / `false` |
| `null` | 空值类型 |
| `void` | 无返回值 |
| `any` | 任意类型 |
| `object` | 通用对象 |
| `function` | 函数值 |
| `modifier` | 内建修饰符词（见 [stdlib.md](stdlib.md)） |

### 3.2 数组与固定长度

- `T[]` 和 `Array<T>` 等价，表示长度不固定或未固定检查的数组。
- `T[N]` 表示长度为 N 的固定长度数组，N 必须是数字字面量。
- 联合类型元素需要括号：`(number|word)[]`。

```excl
nums:number[]=[1 2 3]
same:Array<number>=$nums
pair:word[2]=[me you]
mixed:(number|word)[]=[1 me]
```

### 3.3 联合类型

用 `|` 连接类型，例如 `number|string`、`word|null`。函数声明与泛型参数中的联合类型建议按语义读作“其中之一”。

```excl
id:number|string=1
msg:string|null=null
```

### 3.4 细粒度对象类型

对象类型使用 `{字段:类型 ...}`，字段之间空白分隔，冒号紧贴字段名：

```excl
type<{name:string age:number}>("Person")
p:Person={name="Ada" age=36}
```

对象类型是结构化的：字段更少的类型可以赋值给字段更少的对象类型（宽度兼容），字段类型必须匹配。对象字面量字段用 `=` 且紧贴字段名：`{name="Ada" age=36}`。

需要任意字符串/字面量键的对象时使用 `Record<K V>`：

```excl
scores:Record<string number>={alice=90 bob=80}
grade:Record<"a"|"b" number>={a=1 b=2}
```

`Record` 的键类型可以是 `string`、数字/字符串字面量或其联合；对象字面量在 `Record` 期望下逐键校验。

### 3.5 函数类型

函数签名类型写作 `fn(参数类型 ...)->返回类型`；没有返回值时使用 `void`：

```excl
add2:fn(number number)->number=fn(a:number b:number {
  return(add($a $b))
})
```

可变参数签名用 `...Type`；多返回值函数的返回类型按约定写首个返回类型（或使用调用处 `pack` 收集）。

### 3.6 字面量类型

类型位置可以写字面量本身，常用于枚举式参数：

```excl
mode:"left"|"right"="left"
on:true=true
```

数字和字符串字面量都可以组成联合，例如 `1|2|3`、`"a"|"b"`。

### 3.7 类型别名、泛型别名与递归

单参数形式：

```excl
type<word[3]>("Row")
type<{a:number b:string}>("Item")
r:Row=[me you air]
```

带类型参数：

```excl
type<T>(T[])("List")
type<K V>(Record<K V>)("Map")
type<T>({value:T next:Node<T>|null})("Node")

nums:List<number>=[1 2 3]
m:Map<string number>={a=1}
node:Node<number>={value=1 next=null}
```

别名可以在对象字段、数组、函数签名、`Record` 等构造器内递归或互递归。直接无构造器成环（`type<Loop>("Loop")`）会报 `类型别名成环：Loop`。

### 3.8 修饰符类型

`modifier` 表示任意内建修饰符词；`modifier<eq first>` 只允许列出的词。修饰符字面量可以直接传给修饰符参数，普通 `word` 变量不会隐式传入：

```excl
type<modifier<eq first>>("SplitMode")
splitMode=fn(m:SplitMode {
  return(lr(me you $m))
})
print($splitMode(eq) $splitMode(first))
```

合法修饰符与对应结构函数见 [stdlib.md](stdlib.md)。

### 3.9 泛型函数

函数自身可以声明类型参数 `<T U>`，调用时写 `$f<Type>(args)`，也可以省略并由实参推导：

```excl
id=fn<T>(x:T {
  return($x)
})
pair=fn<A B>(a:A b:B {
  return([$a $b])
})

print($id<number>(1) $id("x") $pair(me 2))
```

### 3.10 类型检查、转换与 `typeof`

- `typeof(x)`：返回值的类型描述字符串；对细粒度对象、递归别名会展开显示（例如 `{name:string age:number}`），对 `Record` 返回 `Record<...>`。
- `cast<T>(value)`：无视静态检查强制转换为 `T`。
- `isAssignable<To From>()`：判断 `From` 是否能赋值给 `To`，返回 `bool`。

```excl
s="12"
n:number=cast<number>($s)
print($n typeof($s) typeof($n)) // 12 string number
print(isAssignable<number 1>() isAssignable<1|2 2>() isAssignable<number string>())
// true true false
```

### 3.11 控制流收窄

`if`、`while`、`try` 等 thunk 内部会根据条件自动收窄联合类型，规则类似 TypeScript：

```excl
v:number|string=1
if(eq(typeof($v) "number") fn({
  print(add($v 1))  // 此处 $v 是 number
}) fn({
  print($v)         // 此处 $v 是 string
}))
```

`if(eq($name null) fn({ error(...) }))` 之后，`$name` 会被视为非 `null`。

## 4. 表达式与容器

### 4.1 调用

所有计算都通过函数调用表达，**没有中缀运算符**：

```excl
print(add(1 2) mul(3 4) eq(me me) not(false))
```

函数是一等值，可以赋值、作为参数传递、通过变量调用：

```excl
op:function=add
print($op(2 3))   // 5
r=return
```

注意：`add`、`eq`、`get` 等普通内建名裸写在值位置仍按 XCL 词字面量处理；要把它们当函数值传递，需要像 `op:function=add` 这样声明 `function` 类型（或直接调用）。`return`、`print`、`error`、`if`、`while`、`try` 等控制/IO 类内建裸写时默认作为可调用函数值。

### 4.2 数组

```excl
nums=[1 2 3]
$nums[getLength($nums)]=4     // 追加
print($nums $nums[1] slice($nums 1 3))
```

索引从 0 开始；`slice` 支持负索引；`push`、`del` 等函数见标准库。

### 4.3 对象

```excl
p={name="Ada" age=36}
$p.city="London"       // 新增字段
$p["age"]=37           // 下标写法同样可读写
print($p.name $p.age get($p "missing" "N/A") has($p "city") keys($p))
```

`keys($p)` 返回字段名数组；`values($p)` 返回值数组；`get` 提供默认值，字段不存在不会报错。

### 4.4 顶层输出

顶层直接写出的词会进入 XCL；顶层调用表达式的结果会保留全部多返回值并输出。顶层不能插入 `null`、字符串或非字面量数字：

```excl
swap=fn(a:word b:word {
  return($b $a)
})
me welcome you                // XCL: me welcome you
swap(me air)                  // 顶层调用输出多返回值：air me
print(toWord(1))              // 只打印到 stderr
```

需要把计算得到的数字作为 XCL 词输出时使用 `toWord(...)`；需要换行时使用 `line()`，顶层输出会把它转成换行：

```excl
me line() you
// 编译为：
// me
// you
```

## 5. 函数

### 5.1 定义与返回

```excl
add2=fn(a:number b:number {
  return(add($a $b))
})
print($add2(2 3)) // 5
```

函数体是语句序列；显式返回使用 `return(...)`。函数体最后一条若是调用表达式，可隐式返回该调用；为了清晰，建议总是显式 `return`。

### 5.2 默认参数

```excl
greet=fn(name:string="EXCL" {
  return(add("Hello, " $name))
})
print($greet() $greet("Lin"))
```

### 5.3 可变参数 `$@` 与 `$?`

在参数列表里写 `Type ...` 表示同名可变参数，可以用 `$@`（全部实参）和 `$?`（可变参数数组）读取：

```excl
show=fn(word ... {
  print($@)              // [me air you]
  print(getLength($@))   // 3
  return($@)
})
r=$show(me air you)
```

命名写法为 `name:Type...`（例如 `fn(first:word rest:word... { ... })`），`$@` 包含全部实参，`$?` 只包含可变部分。

### 5.4 多返回值与 `pack` / `unpack`

多返回值不会自动打包成数组：

- 单值上下文（赋值、条件、普通表达式）只取第一个值。
- 调用实参位置会展开多返回值，用于 `$@` / `$?`。
- 需要全部值时显式用 `pack(...)` 收集为数组。
- `unpack(array)` 在 `return(...)`、调用实参或数组字面量元素位置把数组展开成多个返回值。

```excl
swap=fn(a:word b:word {
  return($b $a)
})

print(pack(swap(me air)))  // [air me]
swap(me air)               // 顶层输出：air me
```

### 5.5 递归

```excl
count=fn(n:number {
  if(lt($n 1)
    fn({ return(0) })
    fn({ return(add($n $count(sub($n 1)))) })
  )
})
print($count(5)) // 15
```

编译期求值受 `--max-depth` 限制；无限递归会报错而不是挂死。

### 5.6 函数重载

同一作用域内，对同一个可变函数名重复写 `name=fn(...)` 会把后续定义追加为重载候选；调用时按实参数量与类型选择最匹配的一个。用 `:=` 重新声明则会重置重载组：

```excl
show=fn(x:number { return("num") })
show=fn(x:string { return("str") })
show=fn(x:{name:string} { return("named") })

print($show(1) $show("x") $show({name="Ada"})) // num str named
```

- 支持按默认参数、可变参数的数量匹配，也支持字面量类型、联合类型、细粒度对象、固定长度数组、`modifier<...>` 和泛型候选；具体类型优先于宽泛类型。
- 相同签名的重载重复定义、没有匹配候选、多个候选同样匹配（歧义）都会报编译错误。
- 重载组是一等函数值，可以作为参数传递、保存到对象字段或由函数返回；赋给 `fn(...)->...` 固定签名时至少一个重载需要匹配。
- 函数体即使从未被调用，也会按重载规则进行静态检查。

## 6. 控制流：都是函数

EXCL 没有 `if` / `while` / `try` 语句关键字，它们都是接受 thunk `fn({ ... })` 的内建函数。

### 6.1 `if`

```excl
n=3
if(gt($n 0)
  fn({ print("positive") })
  fn({ print("non-positive") })
)
```

条件为真时执行第二个参数的 thunk；为假时执行可选的第三个参数 thunk。用于赋值时，分支里的 `return(...)` 会作为 `if` 的返回值：

```excl
x=if(true fn({ return(1) }) fn({ return(2) }))
print($x) // 1
```

### 6.2 `while`

```excl
i=0
while(
  fn({ lt($i 3) })
  fn({
    print($i)
    i=add($i 1)
  })
)
```

条件 thunk 返回 `bool`；循环次数受 `--max-loops` 限制。

### 6.3 `try` / `error`

`try(body handler)` 执行 body thunk；若其中触发 `error(...)`，交给 handler thunk，错误消息作为参数传入：

```excl
result=try(
  fn({ error("boom") })
  fn(err:string { return(add("caught: " $err)) })
)
print($result) // caught: boom
```

未被捕获的 `error` 会终止编译并作为诊断报告。

## 7. 宏与 `#include`

### 7.1 `#define` 记号级宏

`#define` 定义整行模板宏：宏名可以是多个连续记号，替换是记号级展开，不经过字符串拼接：

```excl
#define greet "你好"
#define 123abc word
#define : word

print(greet)   // 你好
print(123abc)  // word
me : you       // XCL: me word you
```

宏名可以包含 `:` 等标点连续序列；匹配时按最长连续记号序列处理。宏展开对大小写敏感。

### 7.2 `#include "文件"`

`#include` 在词法分析前把目标文件内容**原样**复制到当前位置。被包含文件与当前文件共享宏、变量和作用域，适合放置公共宏或常量片段：

```excl
// common.excl
shared=41

// main.excl
#include "common.excl"
print(add($shared 1)) // 42
```

`#include` 不是模块：没有独立作用域，也不产生运行期返回值。路径相对当前源文件解析。

## 8. 模块与 `require`

`require(path)` 加载独立模块文件，返回该文件顶层 `return(...)` 的值：

- 目标文件没有顶层 `return` 时返回 `null`。
- 目标文件顶层 `return(a b)` 的多返回值折叠成数组。
- 模块拥有独立作用域：目标文件的 `#define` 和顶层变量不会带入调用方。
- 路径相对**调用方当前源文件所在目录**解析；文件不存在、加载失败或循环依赖会报编译错误。

```excl
// lib.excl
double=fn(x:number {
  return(mul($x 2))
})
return({double=$double tag="math"})

// main.excl
m=require("lib.excl")
print($m.double(5) $m.tag) // 10 math
```

需要在文件间共享变量或宏定义时使用 `#include`；需要封装和隔离时使用 `require`。

## 9. 编译与诊断

```bash
excl check main.excl            # 只做静态/运行期检查
excl compile main.excl -o out.xcl
excl compile main.excl --no-warnings
excl compile main.excl --input "第一行" --input-file data.txt # 二选一，不可同时用
```

- 存在任何 `error` 时编译整体失败，不写出也不覆盖输出文件。
- `warning` 不阻断编译，可用 `--no-warnings` 关闭。
- 诊断分为 `static` 与 `runtime` 阶段，包含文件、行列与长度。
- `--max-depth` / `--max-loops` 控制编译期求值资源上限。

### 常见错误

| 写法 | 原因 | 正确写法 |
| --- | --- | --- |
| `f(a, b)` | EXCL 没有逗号 | `f(a b)` |
| `x = 1` | 赋值符必须紧贴变量名 | `x=1` |
| `print(WIDTH)` | 裸标识符是词字面量 | `print($WIDTH)` |
| `{name: "Ada"}` | 对象字面量字段用 `=` 且紧贴 | `{name="Ada"}` |
| `word [3]` | 类型构造符不能有空格 | `word[3]` |
| `$arr [0]` | 索引必须紧贴表达式 | `$arr[0]` |
| 已推导类型的变量赋成另一种类型 | `=` 只做类型检查 | 用 `:=` 遮蔽并改类型 |
| 顶层直接写字符串/计算数字 | 顶层只接受词或 `word[]` | 用 `print` 或 `toWord(...)` |

## 10. 格式化

`excl format`、`xcl format`（以及 VS Code 插件中的“格式化文档”）使用同一个格式化器和同一份仓库级配置 `.exclfmt.json`：

```bash
excl format main.excl --write
xcl format main.xcl
```

```json
{
  "indentSize": 2,
  "printWidth": 80
}
```

- `.exclfmt.json` 支持 `indentSize`（默认 `4`）、`useTabs`（默认 `false`）、`printWidth`（默认 `100`，`0` 不折行）、`spaceInsideBraces`（默认 `true`）、`finalNewline`（默认 `true`）、`trimTrailingWhitespace`（默认 `true`）、`maxBlankLines`（默认 `1`，`0` 删除空行）、`linePipeIndent`（默认 `true`）、`breakAfterNewline`（默认 `true`）、`continuationIndentSize`（默认跟随 `indentSize`）、`lineEnding`（默认 `"lf"`，可选 `"crlf"` / `"preserve"`）、`wrapMode`（默认 `"fill"`，可选 `"onePerLine"`）、`spaceInsideBrackets`（默认 `false`）、`closingBracketOnOwnLine`（默认 `true`）、`objectWrap`（默认 `"preserve"`，可选 `"always"` / `"never"`）、`blankLinesAfterDirectives`（默认 `0`）、`blankLinesBetweenDeclarations`（默认 `0`）、`alignTrailingComments`（默认 `false`）、`spaceBeforeLineComment`（默认 `1`）；从文件目录向上查找最近的配置，命令行不提供风格开关。
- EXCL 格式化基于空白敏感记号流：只整理确定无关的空白（绑定/调用/索引/类型泛型保持紧贴），保留宏键相邻关系与 `$x []` 独立数组实参语义；单行花括号默认写作 `{ a=1 }`（可通过 `spaceInsideBraces` 关闭）；只在括号/花括号内部按行宽安全折行。`line()`、名为 `newline` 的 word 及展开为它们的宏都是语义换行，后接 `|` 时默认格式化为下一行缩进的 `| ...`。
- XCL 格式化把 `line()` 与名为 `newline` 的 word 当作语义换行，合并多余空白，支持 `linePipeIndent` 语义缩进，并在超宽时按 `wrapMode` 展开结构调用。
- 保存时格式化使用 VS Code 原生 `editor.formatOnSave`；插件不提供自己的格式设置。完整说明见 [格式化器文档](formatting.md)。
