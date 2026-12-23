# NestCheck——面向家庭智能硬件的嘉立创 EDA AI 设计审查 Agent

#嘉立创EDA AI生态热身赛

> 参赛赛道：AI Agent 赛道（Agent / Skill / Workflow）
> 当前状态：报名立项已提交，审核中（2026-12-17）；项目开发进行中；哈士奇狗窝监测板原理图已由 CLI 生成并补全验证（25 器件含连接器、DRC 零违规、BOM 16 项带立创编号，2026-12-19），本文档随开发持续更新。

## 一句话介绍

输入家庭智能硬件需求，Agent 调用嘉立创 EDA CLI 读取 `.eprj3` 工程，自动审查原理图、BOM、引脚与电源，生成问题清单、目标验收表和测试案例，并给出可复现的修复建议。

## 场景与痛点

家庭智能硬件开发者与创客在原理图/BOM 审查环节常靠人工逐项核对：未连接引脚、重复位号、BOM 缺型号、电平混接等问题容易漏检，问题定位慢，验收标准不清晰。NestCheck 把确定性审查规则与大模型的需求理解、问题解释结合起来，让审查结果可核验、可复现。

真实验收案例：自家哈士奇智能狗窝监测板（ESP32-S3 + SHT40 温湿度 + SGP40 异味趋势 + 非接触液位 + LD2410 雷达 + HX711 称重 + INMP441 麦克风 + 12V 风扇 PWM），在福建湿热气候下监测狗窝环境并自动通风。

## 核心功能（规划）

- **需求转设计清单**：自然语言需求 → 器件清单、接口表、电源树、引脚分配建议。
- **工程审查引擎**：读取 `.eprj3` 工程，检查未连接/悬空引脚、重复位号、BOM 缺 MPN/封装、电源与地网络完整性、I2C 地址冲突、3.3V/5V 电平混接风险、去耦电容缺失、感性负载续流保护等。
- **家庭硬件专项规则**：低压安全提示、防水/防咬线缆接口、传感器线长与上拉电阻、户外温湿度器件选型提示。
- **验收表与测试案例生成**：自动生成目标验收表（见 `docs/acceptance.md`）和可运行测试案例。
- **多模型验证**：计划接入 Google、DeepSeek、阿里云通义千问，记录模型名称版本、测试样例、预期结果与运行命令。

## EDA 接入方案

以 Agent Skill / Workflow 形式封装（见 `skills/nestcheck_review/SKILL.md`），调用嘉立创 EDA CLI 与 `.eprj3` 工程文件读取工程数据，审查结果回溯到具体器件、引脚与网络。确定性规则负责“查得准”，大模型负责需求理解、问题解释与报告生成。

## 预期交付

- GitHub 公开仓库（本仓库），中文 README + 目标验收表
- 真实连续 Commit 记录
- 至少 3 个可运行测试案例（安装、运行命令与预期结果写在 README 中，随开发补齐）
- 项目演示视频（目标用户/场景、真实输入与操作、可核验结果、异常处理、完成情况与限制、复现方法）
- 统一话题 #嘉立创EDA AI生态热身赛 保留在 README 与视频简介中

## 开发路线

- [x] 报名立项提交（2026-12-17，审核中）
- [x] 调研嘉立创 EDA CLI 与 `.eprj3` 读取方式（双通道，见 `docs/research-cli-eprj3.md`）
- [x] 嘉立创 EDA 专业版实机验证 CLI 通道（4.1.128，半离线，2026-12-18/19）
- [x] 狗窝监测板原理图生成、连接器与电源补全、验证（HuskyMonitor8，DRC 零违规）
- [x] 离线只读解析器骨架（`.esch2` 逐行 JSON → 器件清单）
- [x] 审查规则引擎第一批：位号缺失/占位/重复、BOM 缺厂家型号/立创编号、无源器件缺标称值（NC001–NC006）
- [x] 审查规则第二批（网络级 NC007–NC011：单点/浮空网络、I2C 缺上拉、电源缺去耦、感性负载缺续流、5V 直连 3.3V 器件；I2C 地址冲突尚未实现）
- [x] 模型接入验证（Google Gemini 四样本盲测 4/4，见 docs/model-validation.md；DeepSeek / 通义千问为可选加分项）
- [x] Agent Skill 封装（`skills/nestcheck_review/`，skill.yaml + SKILL.md；命令行入口跑属性级 NC001–NC006，网络级 NC007–NC011 为库函数 review_nets 未接 CLI）
- [x] 哈士奇狗窝监测板真实工程验收（真实工程审查 0 问题 + 六类埋错全部抓出，见 docs/review-huskymonitor8.md、docs/fault-injection.md）
- [x] ≥3 个可运行测试案例（离线解析、属性规则、网络规则、真实工程埋错验证，见 tests/ 与 docs/fault-injection.md）
- [x] 模型验证记录（Google Gemini 四样本盲测 4/4 命中，docs/model-validation.md）
- [ ] 演示视频与 README 定稿，2027-02-12 前提交作品

## 安装与运行

当前为离线通道（通道 B）可运行版本：纯 Python 3.10+ 标准库，无第三方依赖，只读解析 `.esch2`，不写工程文件。

```bash
# 审查一个原理图文件，输出 Markdown 报告（--format json 可输出 JSON）
PYTHONPATH=src python3 -m nestcheck.review tests/fixtures/minimal.esch2

# 预期结果：器件数 2；报出 C1 缺厂家型号（NC003, warning）与缺立创编号（NC004, info），R1 无问题
# 退出码：默认存在 error 级问题时为 1（可用 --fail-on warning/never 调整），可直接接 CI

# 运行测试（需 pytest；无 pytest 时也可逐个调用 tests/ 中的 test_* 函数）
python3 -m pytest tests -q
```

## 许可证

本项目采用 [Apache License 2.0](LICENSE) 开源。
