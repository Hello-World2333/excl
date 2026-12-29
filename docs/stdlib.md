# EXCL 标准库文档

EXCL 的内建能力全部是函数，没有中缀运算符和逗号。函数参数以空白分隔，例如 `add(1 2)`。本文按功能列出全部内建函数、XCL 结构函数、修饰符和编译期 I/O；语法细节见 [tutorial.md](tutorial.md)。

> 约定：签名里的 `[arg]` 表示可选参数，`...` 表示可变参数。`word` 是 XCL 词，`void` 表示无返回值。

## 1. 数学与比较

| 函数 | 签名 / 语义 |
| --- | --- |
| `add` | `add(a b)`：两个 `number` 相加，或两个 `string` 拼接 |
| `sub` | `sub(a b)`：两个 `number` 相减 |
| `mul` | `mul(a b)`：两个 `number` 相乘 |
| `div` | `div(a b)`：两个 `number` 相除；除数为 0 报错 |
| `mod` | `mod(a b)`：两个 `number` 取余；除数为 0 报错 |
| `abs` | `abs(x)`：绝对值 |
| `floor` | `floor(x)`：向下取整 |
| `ceil` | `ceil(x)`：向上取整 |
| `round` | `round(x)`：四舍五入取整 |
| `lt` `gt` `le` `ge` | `lt(a b)` 等：两个 `number` 比较，返回 `bool` |
| `eq` `ne` | `eq(a b)` / `ne(a b)`：深比较（支持数组、对象递归），返回 `bool` |

```excl
print(add(1 2) sub(9 4) mul(3 4) div(7 2) mod(7 3)) // 3 5 12 3.5 1
print(abs(-3) floor(1.8) ceil(1.2) round(1.5))      // 3 1 2 2
print(lt(1 2) ge(2 2) eq([1 2] [1 2]) eq({a=1} {a=1}))
// true true true true
```

## 2. 布尔运算与真值

真值规则：`false`、`null`、`0`、空字符串、空数组、空对象，以及布尔化的空值为假；其余为真。`bool` 类型只有 `true` 与 `false` 两个关键字字面量。

| 函数 | 签名 / 语义 |
| --- | --- |
| `not` | `not(x)`：按真值取反，返回 `bool` |
| `and` | `and(a ...)`：逻辑与，按真值判断，短路求值；至少 1 个参数 |
| `or` | `or(a ...)`：逻辑或，按真值判断，短路求值；至少 1 个参数。见下方重名说明 |
| `nand` | `nand(a ...)`：逻辑与非，短路；至少 1 个参数 |
| `nor` | `nor(a ...)`：逻辑或非，短路；至少 1 个参数 |
| `xor` | `xor(a ...)`：奇数个真返回 `true`，否则 `false`；至少 1 个参数 |
| `xnor` | `xnor(a ...)`：偶数个真返回 `true`，否则 `false`；至少 1 个参数 |
| `toBool` | `toBool(x)`：按真值规则转换为 `bool` |

```excl
print(not(false) and(true 1 "x") or(false false))
// true true false
print(xor(true true false) xnor(true true) nand(true true) nor(false false))
// false true false true
```

### `or` 的双重身份

`or` 同时是 XCL 二元结构函数和布尔函数：

- 当调用参数为 2~3 个，且前两个（以及可选第三个修饰符）都是 word / 数字字面量，或静态类型为 `word` / `modifier` 时，按 XCL 结构调用处理，例如 `or(me air)`、`or(me air more)`。
- 其他情况按布尔“或”处理，例如 `or(false true)`、`or($b1 $b2)`。

```excl
print(or(false true)) // true
or(me air)            // XCL 词输出：or(me air)
```

## 3. 转换与打包

| 函数 | 签名 / 语义 |
| --- | --- |
| `toWord` | `toWord(x)`：转换为 XCL `word`。`word` 原样返回；`number` 转为合法 XCL 数字词（如 `toWord(1)`）；非空且无空白的 `string` 转为词。可用于联合类型中消除 `number`/`word` 歧义 |
| `toString` | `toString(x)`：任意值转字符串；数组、对象的格式与 `print` 相同 |
| `join` | `join(a ...)`：把参数打包成新数组；数组参数展开一层，标量追加；至少 1 个参数 |
| `pack` | `pack(a ...)`：把参数打包成新数组；规则同 `join`；`pack()` 返回 `[]`；`pack(f())` 可收集函数的多返回值 |
| `unpack` | `unpack(arr)`：把数组解包为多个返回值；在 `return(...)`、函数实参与数组字面量元素位置展开；需要重新收集时显式 `pack(...)` |

```excl
print(join(1 [2 3] 4))   // [1 2 3 4]
print(pack() toString([1 2]))
// [] [1 2]
print(toWord(1) toWord(me) toString(123))
// 1 me 123
```

## 4. 字符串

字符串按 Unicode 码点处理长度、索引与切片。

| 函数 | 签名 / 语义 |
| --- | --- |
| `split` | `split(s sep)`：按分隔符拆成 `string[]`；`sep` 为空串时按码点拆分 |
| `replace` | `replace(s from to)`：只替换第一次出现的 `from` |
| `upper` | `upper(s)`：转为大写 |
| `lower` | `lower(s)`：转为小写 |
| `trim` | `trim(s)`：去掉首尾空白 |
| `indexOf` | `indexOf(s needle)`：查找子串，返回下标或 `-1` |
| `contains` | `contains(s needle)`：是否包含子串，返回 `bool` |
| `slice` | `slice(s start [end])`：按码点切片，支持负索引 |

```excl
print(split("a,b,c" ","))           // [a b c]
print(split("你好" ""))              // [你 好]
print(replace("a-b-c" "-" "_"))     // a_b-c
print(upper("excl") trim("  x  "))  // EXCL x
print(indexOf("hello" "ll") contains("hello" "he"))
// 2 true
print(slice("hello" 1 -1))          // ell
```

## 5. 数组

数组下标从 0 开始。`push` 原地修改并返回同一个数组；`del` 删除元素后数组前移。

| 函数 | 签名 / 语义 |
| --- | --- |
| `push` | `push(arr ...values)`：原地追加元素，返回同一数组；元素按数组元素类型检查 |
| `range` | `range([start] end [step])`：生成整数数组，例如 `range(5)` 为 `[0 1 2 3 4]`；步长不能为 0；数量受 `maxLoopIterations` 限制 |
| `slice` | `slice(arr start [end])`：切片，支持负索引 |
| `indexOf` | `indexOf(arr needle)`：按深比较查找元素，返回下标或 `-1` |
| `contains` | `contains(arr needle)`：数组是否包含元素，返回 `bool` |
| `has` | `has(arr index)`：是否存在该下标，返回 `bool` |
| `get` | `get(arr index [default])`：读取下标；越界返回 `default` 或 `null` |
| `set` | `set(arr index value)`：写入下标（支持追加/覆盖规则），返回 `arr` |
| `del` | `del(arr index)`：删除元素并前移，返回 `bool` |
| `keys` / `getKeys` | 数组返回 `[0 1 ... len-1]` |
| `values` | 返回数组的浅拷贝 |
| `getLength` | 数组长度 |
| `join` / `pack` | 打包并展开一层数组 |
| `unpack` | 在 `return(...)`、实参或数组元素位置展开多返回值 |

```excl
nums=[1 2 3]
$nums[getLength($nums)]=4
print($nums $nums[1] getLength($nums) get($nums 10 "none"))
// [1 2 3 4] 2 4 none
print(push($nums 5))
// [1 2 3 4 5]
print(del($nums 0) $nums keys($nums))
// true [2 3 4 5] [0 1 2 3]
print(range(5) range(2 5) range(0 6 2))
// [0 1 2 3 4] [2 3 4] [0 2 4]
```

## 6. 对象

对象字面量字段用 `=` 且紧贴字段名，字段之间空白分隔。`keys` 与 `getKeys` 完全等价，保留两个名字只为兼容；新代码建议用 `keys`。

| 函数 | 签名 / 语义 |
| --- | --- |
| `has` | `has(obj key)`：对象是否有该键，返回 `bool` |
| `get` | `get(obj key [default])`：安全读取字段；缺失返回 `default` 或 `null` |
| `set` | `set(obj key value)`：写对象字段，返回 `obj` |
| `del` | `del(obj key)`：删除对象键，返回 `bool` |
| `keys` / `getKeys` | 返回字符串键数组（按插入顺序） |
| `values` | 返回值数组（按插入顺序） |
| `merge` | `merge(a b ...)`：浅合并多个对象为新对象，后者覆盖前者同名字段 |
| `contains` | `contains(obj key)`：对象是否包含键 |
| `getLength` | 对象键数量 |

```excl
p={name="Ada" age=36}
$p.city="London"
print($p.name $p.city has($p "city") keys($p) values($p))
// Ada London true [name age city] [Ada 36 London]
print(get($p "missing" "N/A") contains($p "age"))
// N/A true
print(merge({a=1 b=2} {b=3 c=4}))
// { "a": 1, "b": 3, "c": 4 }
print(del($p "age") getLength($p))
// true 2
```

## 7. 类型与反射

| 函数 | 签名 / 语义 |
| --- | --- |
| `typeof` | `typeof(x)`：返回类型名字符串；对细粒度对象、泛型内静态类型返回展开类型（如 `{name:string age:number}`），对 `Record` 返回 `Record<...>` |
| `cast` | `cast<Type>(value)`：无视类型兼容检查的强制转换；数组递归转换，联合类型按成员尝试，细粒度对象只重标记类型 |
| `isAssignable` | `isAssignable<To From>()`：判断 `From` 是否能赋值给 `To`，返回 `bool`；接收 2 个类型参数、0 个值参数 |

```excl
p={name="Ada" age=36}
print(typeof($p)) // {name:string age:number}

s="12"
n:number=cast<number>($s)
print($n typeof($n)) // 12 number

print(isAssignable<number 1>() isAssignable<1|2 2>() isAssignable<number string>())
// true true false
```

## 8. 控制流与编译期异常

控制流函数接收 thunk `fn({ ... })`，惰性执行。

| 函数 | 签名 / 语义 |
| --- | --- |
| `if` | `if(cond thenFn [elseFn])`：按真值调用 `thenFn` 或可选的 `elseFn`；分支的 `return(...)` 可作为 `if` 的返回值 |
| `while` | `while(condFn bodyFn)`：`condFn` 返回 `bool`，为真时重复调用 `bodyFn`；受 `--max-loops` 限制 |
| `try` | `try(bodyFn handlerFn)`：捕获 body 中的编译期错误，并以错误字符串调用 `handlerFn(err:string)` |
| `error` | `error(msg)`：抛出可被 `try` 捕获的编译期错误；未捕获则终止编译 |
| `return` | `return(...)`：从函数返回；`return()` 无返回值；`return(a b)` 或 `return(unpack($arr))` 返回多个值 |

```excl
n=3
if(gt($n 0)
  fn({ print("positive") })
  fn({ print("non-positive") })
)

i=0
while(fn({ lt($i 3) }) fn({
  print($i)
  i=add($i 1)
}))
// positive / 0 / 1 / 2

result=try(
  fn({ error("boom") })
  fn(err:string { return(add("caught: " $err)) })
)
print($result) // caught: boom
```

## 9. 输入输出与模块

| 函数 | 签名 / 语义 |
| --- | --- |
| `print` | `print(...)`：编译期打印到 stderr，前缀 `[print] `；返回 `null`、不进入 XCL 产物 |
| `input` | `input()`：读取下一条输入行，返回 `string`；EOF 或未提供输入时返回 `null`（类型 `string\|null`） |
| `hasInput` | `hasInput()`：是否还有未消费的输入，返回 `bool`；不消费输入 |
| `require` | `require(path)`：加载并编译执行另一个 EXCL 文件，返回其顶层 `return` 值；无顶层 `return` 返回 `null`；目标文件顶层多返回值折叠为数组；文件不存在、编译失败或循环依赖报诊断 |
| `line` | `line()`：无参数，返回特殊 `word` 值 `newline`；可进入 `word[]` 与自定义函数词流，顶层输出时转换为换行标记；不能作为 XCL 结构函数参数 |

- `require` 的相对路径按**调用方当前源文件所在目录**解析；模块拥有独立宏表和作用域，不共享目标文件的 `#define` 与顶层变量。
- `input()` 的输入来源由 CLI 的 `--input`、`--input-file` 或 `--input -` 指定；未提供时为空输入流。

```excl
// 读取输入；未输入时直接报错
name:=input()
if(eq($name null) fn({
  error("请输入名称")
}))
print("Hello, " $name)
```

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

## 10. XCL 结构函数

以下函数直接构造 XCL 结构词，参数必须是 `word`，返回值也是 `word`（复合词文本），可赋给 `word` 变量、放入 `word[]`、作为参数传递或直接输出。具体结构语义由 XCL 渲染层解释。

| 函数 | 签名 / 调用形式 |
| --- | --- |
| `exp` | `exp(word number)`：指数结构；第二个参数输出时带显式正负号 |
| 二元结构 | `lr` `ud` `oi` `ou` `od` `ol` `or` `our` `oul` `odr` `odl` `over`；调用形式为 `fn(a b)`，部分支持第三个修饰符：`fn(a b modifier)` |
| 一元结构 | `d` `vd` `t` `q` `shrink` `flr` `fud` `fb`；调用形式 `fn(a)` |

```excl
lr(me you tight)
ud(person remain eq)
over(ct over(notaword ht))
exp(me 2)
```

### 修饰符

内建修饰符词共 9 个：

```text
eq first second spaced tight tighter more less tiny
```

各函数接受的修饰符集合：

| 函数 | 可用修饰符 |
| --- | --- |
| `lr`、`ud` | `eq` `first` `second` `spaced` `tight` `tighter` |
| 其他二元结构（`oi` `ou` `od` `ol` `or` `our` `oul` `odr` `odl`） | `more` `less` `tiny` |
| `over` | 无 |
| 一元结构、`exp` | 无 |

用户函数可以声明 `modifier` 或 `modifier<...>` 参数来接收并传递修饰符：

```excl
type<modifier<eq first>>("SplitMode")
splitMode=fn(m:SplitMode {
  return(lr(me you $m))
})
```

## 11. 编译期全局行为速查

- **没有中缀运算符**：`+`、`-`、`*`、`/` 都不是运算符；负数写作 `-3` 时是数字字面量的一部分。
- **没有逗号**：所有参数、数组元素、对象字段、泛型参数都空白分隔。
- **`$` 读取变量**：值位置的裸标识符是 XCL 词字面量；只有变量读取写 `$name`。
- **`true` / `false` / `null`**：关键字字面量。
- **`|`**：空槽词字面量；在类型位置表示联合类型。
- **`word[]` 在顶层自动展开**；数字字面量在顶层按原拼写转成 XCL 词；非字面量计算的 `number` 需 `toWord` 才能进入顶层。
- **`line()`**：返回 `newline` 特殊词，顶层输出转成换行。
- **多返回值**：不自动打包成数组；单值上下文只取第一个值，调用实参和数组字面量元素位置展开，`pack` 显式收集，`unpack` 在返回、实参或数组元素位置展开。