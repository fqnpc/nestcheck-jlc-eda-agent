# NestCheck 嘉立创 EDA 设计审查

NestCheck 是面向家庭智能硬件的嘉立创 EDA AI 设计审查 Agent（Apache-2.0）。本 Skill 封装其离线只读审查通道：确定性规则负责“查得准”，大模型只负责需求理解、问题解释与报告整理，不编造规则没有报出的问题。

## 什么时候用

- 用户给出 `.esch2` 原理图文件，要求审查原理图、BOM 或器件属性。
- 用户要求复现 NestCheck 的审查结果，或把审查接进 CI（用退出码判定）。

## 前置条件

- NestCheck 仓库在本地（审查引擎在 `src/nestcheck/`），Python 3.10+，纯标准库，无第三方依赖。
- 只读：审查不写工程文件，不改原理图。任何修复都先报给用户确认，由用户在嘉立创 EDA 里改。

## 运行审查

在仓库根目录执行，把路径换成用户给的 `.esch2` 文件：

```bash
# Markdown 报告（默认）
PYTHONPATH=src python3 -m nestcheck.review <文件.esch2>

# JSON 报告（需要结构化处理时）
PYTHONPATH=src python3 -m nestcheck.review <文件.esch2> --format json

# 带 CLI 抽取的网表时，加 --nets 同时跑网络级 NC007-NC011
# 网表 JSON 形如 {"网络名": ["U1-2", ...]} 或 {"nets": {...}}
PYTHONPATH=src python3 -m nestcheck.review <文件.esch2> --nets <网表.json>

# CI 判定：默认存在 error 级问题时退出码为 1；
# --fail-on warning 把 warning 也算失败，--fail-on never 永远返回 0
PYTHONPATH=src python3 -m nestcheck.review <文件.esch2> --fail-on warning
```

自检（确认引擎可用）：对 `tests/fixtures/minimal.esch2` 运行，应报器件数 2、C1 缺厂家型号（NC003, warning）与缺立创编号（NC004, info），退出码 0。

## 规则范围（以代码为准，不要扩大宣传）

命令行入口默认跑属性级规则 NC001–NC006；加 `--nets <网表.json>` 后同时跑网络级 NC007–NC011，报告头会写明本次实际运行的规则范围：

- NC001 位号缺失、NC002 位号占位（如 `R?`）、NC006 位号重复
- NC003 缺厂家型号（Manufacturer Part）、NC004 缺立创编号（Supplier Part）
- NC005 无源器件（R/C/L）缺标称值

网络级规则 NC007–NC011（单点/浮空网络、I2C 缺上拉、电源缺去耦、感性负载缺续流、5V 直连 3.3V 器件）需要 CLI 抽取的网表经 `--nets` 传入；没给网表时不运行，报告头会注明未运行，不能把 NC007–NC011 说成已跑过。I2C 地址冲突尚未实现。

## 报告怎么写

- 先给结论：器件数、error/warning/info 各几条。
- 每条问题保留规则编号、级别、位号、问题和修复建议，逐条对应引擎输出，不合并、不改写成没有编号的泛泛建议。
- 引擎没报的问题不要补写成“已检查无问题”；未覆盖项（未给网表时的网络级、I2C 地址冲突）单独列为“本次未覆盖”。
- 修复建议只给方向（如补厂家型号、回填立创编号、DNP 器件明确标注），不替用户改工程文件。

## 验收证据（仓库内）

- `docs/review-huskymonitor8.md`：哈士奇狗窝监测板真实工程审查 0 问题（25 器件、DRC 零违规）。
- `docs/fault-injection.md`：六类埋错全部抓出。
- `docs/model-validation.md`：Google Gemini 四样本盲测 4/4。
- `tests/`：离线解析、属性规则、网络规则、埋错验证的可运行测试。
