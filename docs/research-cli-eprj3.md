# 调研：嘉立创 EDA CLI 与 `.eprj3` 工程读取（2026-12-17）

#嘉立创EDA AI生态热身赛

## 结论先行：双通道读取

NestCheck 采用两条互补的工程数据读取通道：

| 通道 | 方式 | 依赖 | 用途 |
|---|---|---|---|
| A. 官方 CLI 通道（权威） | `lceda-pro` 命令行 + `invoke` 在编辑器内执行 JS，调用扩展 API | 嘉立创 EDA 专业版桌面客户端 V4.1.70+（推荐 V4.1.118+），半离线模式 | 读取器件/引脚/网络、跑 DRC、导出网表与 BOM，结果以 JSON 返回 |
| B. 离线解析通道（只读） | 直接解析 `.eprj3` 文件夹工程的文本记录 | 无需客户端，纯脚本 | CI 检查、合成测试案例、无客户端环境下的审查；**只读不写**，避免与编辑器双向同步冲突 |

官方文档明确建议优先半离线模式 + 本地 `.eprj3` 工程并通过扩展 API 操作，不要让 AI 直接读写 `.eprj3` 文件（编辑器双向同步，并发写盘可能损坏工程）。因此通道 B 只做只读解析、且建议解析工程副本；一切写入都走通道 A 的 API。

## 通道 A：官方 CLI（lceda-pro）

- CLI 内置于嘉立创 EDA 专业版客户端（V4.1.70 及以上），无需单独安装；浏览器/在线版不支持会话与桥接功能。
- 基本模型：一个编辑器窗口 = 一个会话（session）；`open` 打开工程并返回会话 ID；`invoke` 在会话内执行 JS，可调用全部扩展 API；所有命令返回统一 JSON 信封，只需判断顶层 `ok`，`invoke` 还需检查 `value` 中的业务结果。
- 也可作 MCP 服务器运行：`lceda-pro --mcp stdio`（本地）或 `--mcp http`（远程，需 token）。
- API 自查：`lceda-pro doc api --class-name <类名>` 查类与方法签名，`doc format` 查设计文件格式；不要凭记忆猜 API，以已装客户端的 `--help` 与 `doc` 输出为准。

对 NestCheck 直接有用的 API（官方文档示例已验证用法）：

| 能力 | API |
|---|---|
| 工程信息 | `eda.dmt_Project.getCurrentProjectInfo()` |
| 打开图页 | `eda.dmt_EditorControl.openDocument(pageUuid)` + `waitForDocumentReady()` |
| 器件清单 | `eda.sch_PrimitiveComponent.getAll()`，位号 `getState_Designator()` |
| 引脚坐标 | `eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(id)` |
| 导线 | `eda.sch_PrimitiveWire.getAllPrimitiveId()` |
| 原理图 DRC | `eda.sch_Drc.check(true, false, true)` 返回违规明细数组 |
| 网表导出 | `eda.sch_ManufactureData.getNetlistFile(name, 'Protel2')` |
| BOM 导出 | `eda.sch_ManufactureData.getBomFile('BOM', 'csv'/'xlsx')` |
| 同步等待 | `eda.sch_Document.waitForAllDocsConsistent()`（V4.1.118+） |
| 器件搜索 | `eda.lib_Device.search(keyword)`（半离线系统库可用，含立创编号） |

注意：文档层类（`SCH_Primitive*`）作用于打开的文档并依赖渲染；官方推荐优先 Source 类 API（`SCH_Source*` / `PCB_Source*`）按 ID 直接操作工程数据，无需打开文档、速度更快。NestCheck 的数据抽取层应优先评估 Source 类，文档层作兜底。

## 通道 B：`.eprj3` 文件夹工程格式（只读解析）

`.eprj3` 是文件夹化工程格式：一个目录 + 若干 JSON/纯文本文件，对 Git 与脚本友好（旧 `.eprj`/`.eprj2` 是单个 SQLite 文件）。

```
MyBoard/
├── MyBoard.eprj3            # 工程索引与元数据
├── sch/<原理图名>/
│   ├── <图页名>.esch2       # 图页源码
│   ├── <原理图名>.ecfg      # 设计规则与配置
│   └── <原理图名>.evar      # 装配变量
├── pcb/<PCB名>.epcb2        # PCB 源码
└── panel/<面板名>.epan2     # 面板源码
```

- `.esch2` / `.epcb2` / `.epan2` 采用统一记录格式：每行一条记录，形如 `{"type":"<类型>","ticket":<逻辑时钟>,"id":"<16位小写hex>"}||{<载荷>}|`，`||` 分隔外壳与载荷，行尾 `|` + LF。
- 一个 `.esch2` 是多文档串：每段以 `DOCHEAD` 开头，依次包含 `SYMBOL`（符号，含 PART/PIN 定义）、`FOOTPRINT`（封装）、`DEVICE`（器件）、`BLOB`、`SCH_PAGE`（图页实际内容）等文档；没有独立工程库，器件库内嵌在文件内。
- 原理图业务记录：`COMPONENT`（器件实例，`partId` 指向 SYMBOL 文档的 PART 行）、`ATTR`（一行一个键值对，`parentId` 指回元件，如 Designator、Value、Manufacturer Part、Supplier Part）、`WIRE`/`LINE`（导线组/线段）。
- PCB 业务记录：`NET`、`COMPONENT`、`ATTR`、`PAD_NET`（焊盘→网络映射）、`POLY`（板框）、`LINE`（走线）。
- 格式自查与校验：`lceda-pro doc format --class-name TMSchComponent` 查字段定义；`lceda-pro format validate --file <文件>` 做结构/引用校验并逐条给出修复提示。

这意味着离线解析器完全可写：逐行切分 `||`、解析 JSON、按 DOCHEAD 分段、收集 COMPONENT+ATTR 即可得到器件清单与 BOM 字段，收集 SYMBOL 的 PIN 定义与 WIRE/LINE 几何可推导连接关系。合成测试案例也可以直接手写最小 `.esch2` 记录生成。

## 已有生态与差异化

调研到的相关项目（仅作竞品参考，不复制其代码）：

- 官方 `easyeda/easyeda-cli-skill`：教 Agent 探测并驱动桌面客户端 CLI 的 Skill。
- 社区 `zhoushoujianwork/easyeda-agent`：原理图/PCB 自动化与工程检查，CLI/Skill/MCP 三形态。
- 社区 `cc38324/PcbCliTool`：离线读写文件夹工程、导出与 DRC 的命令行工具。

NestCheck 的差异化不在“又一个通用自动化层”，而在：**家庭智能硬件专项审查规则包**（低压安全、防水防咬接口、传感器上拉与线长、感性负载续流、户外选型）+ **自动生成目标验收表与测试案例** + **哈士奇狗窝监测板真实验收案例**，且双通道（官方 API 权威结果 + 离线只读解析做 CI）互相校验。

## 下一步验证清单

- [x] 确认开发机客户端及版本（4.1.128，半离线，doctor 已连接，2026-12-17）
- [x] 跑通 `建工程 → 放器件 → 标签连通 → 抽取 → DRC → 网表/BOM` 全链路（探针 v8，2026-12-18，见下）
- [ ] 下载公开 `.eprj3` 样例工程，验证离线解析器能提取 COMPONENT/ATTR 清单
- [ ] 评估 Source 类 API 的数据抽取完整度，定版数据模型（器件/引脚/网络/属性）

## 参考来源

- 嘉立创 EDA 专业版用户指南·命令行客户端：https://prodocs.lceda.cn/cn/api/guide/cli.html
- For AI 命令行客户端文档：https://prodocs.lceda.cn/public/docs/cli-for-ai.html
- 官方 CLI Skill：https://github.com/easyeda/easyeda-cli-skill
- `.eprj3` 格式介绍（easyeda-viewer 样例）：https://github.com/easyeda/easyeda-viewer/blob/HEAD/samples/H610-eprj3/eprj3-intro.md


## 实测验证记录（2026-12-18，客户端 4.1.128，半离线）

探针脚本在 `tools/probe/`，最终版 `probe8.js` 全链路通过：网表 VCC/MID/GND 三个网络与设计意图完全一致，BOM 含立创编号，DRC 仅 1 条 C1 属性匹配警告。实测确认的规则（与文档/直觉不符之处）：

- `createProject` 只建空工程（`data: []`），必须显式 `createSchematic` + `createPcb` + `createBoard` 并 `waitForReady`；原理图自带 P1 图页，不要再 `createSchematicPage`（会多出空 P2）。工程树里会出现两块 Board，按 `schematic.uuid` 定位自己建的那块。
- `openProject(uuid)` 首次常返回 `false`，间隔 2 秒重试第二次成功；`getAllProjectsUuid` 在半离线本地工程下返回空数组，不能靠它找工程。
- `getCurrentProjectInfo` 取“当前打开且有焦点的图页所属工程”，没打开图页时返回 `undefined`；`open --path` 开的会话不把工程加载进 API 上下文（`readyState: notLoaded`）。正确姿势：裸 `open` 开会话 → invoke 里 `createProject/openProject`，或对已建工程 `openProject(uuid)`。
- Source 导线不吸附不合并：引脚对引脚直连可通，T 型接点不通（端点落在另一导线端点/中段均不连通，DRC 报 SHOWDANDLING）。Agent 生成原理图应使用“引脚短出线 + 网络标签”（`sch_SourcePrimitiveAttribute.addNetLabel`），且标签端点不能重合（重合会被去重，丢一个引脚）。
- 引脚坐标用 `sch_SourcePin.getGeometry` 实测值（旋转 90° 时 pin2 在上、pin1 在下），不要按编号猜方向。
- 写入后用 `sch_SourceDocument.waitForPersistReady` 等落盘，打开图页并 `sch_Document.waitForAllDocsConsistent` 后再抽取/DRC/导出。
