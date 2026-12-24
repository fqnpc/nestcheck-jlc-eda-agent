"""Deterministic design-review rules for NestCheck.

Attribute-level rules (NC001-NC006) are decided from component
attributes alone (designator / value / manufacturer part / supplier
part) and run on the offline `.esch2` parse. Network-level rules
(NC007-NC011: floating nets, I2C pull-ups, decoupling, flyback diodes,
level mixing) run when a CLI-extracted netlist is supplied via
``--nets``; without one they are skipped and the report says so.
I2C address conflicts are not implemented yet.

Every finding carries a stable rule id, severity, the component it
points at, and a concrete fix suggestion, so an LLM layer can explain
findings without inventing them.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path

from .eprj3 import parse_schematic_file

SEVERITY_ORDER = {"error": 0, "warning": 1, "info": 2}

# Passives whose Value is part of the design intent; a missing value on
# these almost always means an unfinished BOM entry. Connectors, ICs and
# modules legitimately carry no Value, so they are not flagged.
_VALUE_REQUIRED_PREFIXES = ("R", "C", "L")


@dataclass
class Finding:
    rule: str
    severity: str
    designator: str | None
    message: str
    suggestion: str


def _designator_prefix(designator: str) -> str:
    match = re.match(r"^[A-Za-z]+", designator)
    return match.group(0).upper() if match else ""


def review_components(components: list[dict]) -> list[Finding]:
    """Run attribute-level review rules over extracted components."""
    findings: list[Finding] = []

    designators = [c.get("designator") for c in components]
    counts = Counter(d for d in designators if d)

    for comp in components:
        designator = comp.get("designator")

        if not designator:
            findings.append(
                Finding(
                    rule="NC001",
                    severity="error",
                    designator=None,
                    message=f"器件 {comp.get('partId') or comp.get('id')} 缺少位号（Designator）",
                    suggestion="在原理图中为该器件分配唯一位号后重新标注（Annotate）。",
                )
            )
            continue

        if "?" in designator:
            findings.append(
                Finding(
                    rule="NC002",
                    severity="error",
                    designator=designator,
                    message=f"位号 {designator} 仍是未标注占位符",
                    suggestion="运行位号标注（Annotate）并确认无冲突后再出 BOM。",
                )
            )

        if not comp.get("manufacturerPart"):
            findings.append(
                Finding(
                    rule="NC003",
                    severity="warning",
                    designator=designator,
                    message=f"{designator} 缺少厂家型号（Manufacturer Part），BOM 无法定版采购",
                    suggestion="补齐厂家型号；若为不装贴器件（DNP），在属性中明确标注。",
                )
            )

        if not comp.get("supplierPart"):
            findings.append(
                Finding(
                    rule="NC004",
                    severity="info",
                    designator=designator,
                    message=f"{designator} 缺少立创编号（Supplier Part），嘉立创下单时需人工匹配",
                    suggestion="从立创商城选型后回填编号，避免下单时匹配到错误封装。",
                )
            )

        if (
            _designator_prefix(designator) in _VALUE_REQUIRED_PREFIXES
            and not comp.get("value")
        ):
            findings.append(
                Finding(
                    rule="NC005",
                    severity="warning",
                    designator=designator,
                    message=f"{designator} 是无源器件但缺少标称值（Value）",
                    suggestion="填写标称值（如 10kΩ / 100nF / 10uH），并与厂家型号核对一致。",
                )
            )

    for designator, count in sorted(counts.items()):
        if count > 1:
            findings.append(
                Finding(
                    rule="NC006",
                    severity="error",
                    designator=designator,
                    message=f"位号 {designator} 重复出现 {count} 次",
                    suggestion="重新标注位号，确保每个位号在工程内唯一，否则 BOM 与贴片坐标会对不上。",
                )
            )

    findings.sort(
        key=lambda f: (SEVERITY_ORDER[f.severity], f.rule, f.designator or "")
    )
    return findings


def load_nets_file(path: str | Path) -> dict[str, list[str]]:
    """Load a netlist JSON file for the NC007-NC011 rules.

    Accepts either the bare mapping ``{"3V3": ["U1-2", ...], ...}`` or
    the extraction wrapper ``{"nets": {...}}`` produced by the CLI
    extraction tools. Raises ValueError with a readable message on any
    other shape, so a wrong file fails loudly instead of silently
    skipping the network-level rules.
    """
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(data, dict) and isinstance(data.get("nets"), dict):
        data = data["nets"]
    if not isinstance(data, dict) or not data:
        raise ValueError(
            "网表文件格式不对：应为 {\"网络名\": [\"U1-2\", ...]} "
            "或 {\"nets\": {...}} 的 JSON 对象"
        )
    nets: dict[str, list[str]] = {}
    for net, pins in data.items():
        if not isinstance(net, str) or not isinstance(pins, list) or not all(
            isinstance(p, str) and "-" in p for p in pins
        ):
            raise ValueError(
                f"网表文件格式不对：网络 {net!r} 应为引脚字符串列表，"
                "如 [\"U1-2\", \"C1-1\"]"
            )
        nets[net] = pins
    return nets


def review_schematic_file(
    path: str | Path, nets: dict[str, list[str]] | None = None
) -> dict:
    parsed = parse_schematic_file(path)
    findings = review_components(parsed["components"])
    rules_run = "NC001-NC006"
    if nets is not None:
        findings += review_nets(parsed["components"], nets)
        findings.sort(
            key=lambda f: (SEVERITY_ORDER[f.severity], f.rule, f.designator or "")
        )
        rules_run = "NC001-NC011"
    summary = Counter(f.severity for f in findings)
    return {
        "file": parsed["file"],
        "componentCount": len(parsed["components"]),
        "netCount": len(nets) if nets is not None else None,
        "rulesRun": rules_run,
        "summary": {sev: summary.get(sev, 0) for sev in SEVERITY_ORDER},
        "findings": [asdict(f) for f in findings],
    }


def render_markdown(report: dict) -> str:
    lines = [
        "# NestCheck 设计审查报告",
        "",
        f"- 文件：`{report['file']}`",
        f"- 器件数：{report['componentCount']}",
        f"- 审查规则：{report.get('rulesRun', 'NC001-NC006')}"
        + (
            f"（含网络级，网表 {report['netCount']} 个网络）"
            if report.get("netCount") is not None
            else "（未提供网表，网络级 NC007-NC011 未运行）"
        ),
        "- 问题统计："
        + "，".join(
            f"{sev} {report['summary'][sev]}" for sev in SEVERITY_ORDER
        ),
        "",
    ]
    if not report["findings"]:
        lines.append("未发现问题。")
    else:
        lines += ["| 级别 | 规则 | 位号 | 问题 | 修复建议 |", "|---|---|---|---|---|"]
        for f in report["findings"]:
            lines.append(
                f"| {f['severity']} | {f['rule']} | {f['designator'] or '-'} "
                f"| {f['message']} | {f['suggestion']} |"
            )
    return "\n".join(lines) + "\n"


# --- 网络级规则（NC007-NC011）：需要 CLI 抽取的网络表 ---
# 3.3V 供电、引脚不耐 5V 的常见家庭智能硬件器件（型号子串匹配）
_3V3_ONLY_PARTS = ("ESP32", "SHT40", "SGP40", "INMP441", "BME280", "SHT30")
_POWER_NETS = ("3V3", "5V", "VCC", "VBUS", "12V", "FAN_12V")


def _pin_ref(pin: str) -> tuple[str, str]:
    designator, _, number = pin.partition("-")
    return designator, number


def review_nets(components: list[dict], nets: dict[str, list[str]]) -> list[Finding]:
    """网络级审查：浮空、I2C 上拉、去耦、续流、电平混接。

    components: [{designator, manufacturerPart, value}]（BOM 展开后）
    nets: {网络名: ["U1-2", ...]}（CLI 网表抽取）
    """
    findings: list[Finding] = []
    by_designator = {c.get("designator"): c for c in components}
    pin_nets: dict[str, list[str]] = {}
    for net, pins in nets.items():
        for pin in pins:
            pin_nets.setdefault(_pin_ref(pin)[0], []).append(net)

    # NC007 单点网络：只连一个引脚，疑似浮空/漏连
    for net, pins in sorted(nets.items()):
        if len(pins) == 1:
            designator, number = _pin_ref(pins[0])
            findings.append(Finding(
                rule="NC007", severity="warning", designator=designator,
                message=f"网络 {net} 只连接 {pins[0]} 一个引脚，疑似浮空或漏连",
                suggestion="确认该引脚是否应接连接器/测试点；确为预留时加 NC 标记或测试点消除警告。",
            ))

    # NC008 I2C 总线缺上拉：SDA/SCL 网络上应有电阻另一端接电源
    for net, pins in sorted(nets.items()):
        if "SDA" not in net.upper() and "SCL" not in net.upper():
            continue
        has_pullup = False
        for pin in pins:
            designator, _ = _pin_ref(pin)
            if _designator_prefix(designator or "") == "R":
                others = [n for n in pin_nets.get(designator, []) if n != net]
                if any(n.upper() in _POWER_NETS for n in others):
                    has_pullup = True
        if not has_pullup:
            findings.append(Finding(
                rule="NC008", severity="error", designator=None,
                message=f"I2C 网络 {net} 未发现上拉电阻到电源",
                suggestion="在 SDA/SCL 各加 4.7k-10k 上拉到 3V3（模块已带上拉时在报告中注明豁免）。",
            ))

    # NC009 电源网络缺去耦：每个电源网络至少一颗电容到 GND
    for net in sorted(nets):
        if net.upper() not in ("3V3", "5V"):
            continue
        caps = [p for p in nets[net] if _designator_prefix(_pin_ref(p)[0] or "") == "C"]
        grounded = [c for c in caps if "GND" in pin_nets.get(_pin_ref(c)[0], [])]
        if not grounded:
            findings.append(Finding(
                rule="NC009", severity="warning", designator=None,
                message=f"电源网络 {net} 未发现对地去耦电容",
                suggestion="在电源入口和每个 IC 电源脚附近加 100nF 去耦，入口再加 10uF。",
            ))

    # NC010 感性负载缺续流：风扇/电机网络应有二极管
    for net, pins in sorted(nets.items()):
        if not any(k in net.upper() for k in ("FAN", "MOTOR", "RELAY", "COIL")):
            continue
        if net.upper().endswith(("_PWM", "_GATE", "_CTRL")):
            continue
        has_diode = any(_designator_prefix(_pin_ref(p)[0] or "") == "D" for p in pins)
        if not has_diode and len(pins) > 1:
            findings.append(Finding(
                rule="NC010", severity="warning", designator=None,
                message=f"感性负载网络 {net} 未发现续流二极管",
                suggestion="在风扇/继电器线圈两端反并续流二极管（如 SS14），阴极接电源侧。",
            ))

    # NC011 电平混接：5V 网络直连 3.3V 器件引脚
    for net, pins in sorted(nets.items()):
        if net.upper() not in ("5V", "VBUS"):
            continue
        for pin in pins:
            designator, _ = _pin_ref(pin)
            part = (by_designator.get(designator) or {}).get("manufacturerPart") or ""
            if any(k in part.upper() for k in _3V3_ONLY_PARTS):
                findings.append(Finding(
                    rule="NC011", severity="error", designator=designator,
                    message=f"5V 网络 {net} 直连 3.3V 器件 {designator}（{part}）引脚 {pin}",
                    suggestion="改接 3V3 供电，或串电阻/电平转换后再接，确认数据手册绝对最大额定值。",
                ))
    return findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nestcheck.review",
        description="对 .esch2 原理图文件运行 NestCheck 确定性审查规则（只读）。",
    )
    parser.add_argument("file", help=".esch2 原理图文件路径")
    parser.add_argument(
        "--nets",
        metavar="NETS_JSON",
        help="CLI 抽取的网表 JSON（{\"网络名\": [\"U1-2\", ...]} 或 "
        "{\"nets\": {...}}）；提供后同时运行网络级规则 NC007-NC011",
    )
    parser.add_argument("--format", choices=("md", "json"), default="md")
    parser.add_argument(
        "--fail-on",
        choices=("error", "warning", "never"),
        default="error",
        help="达到该级别问题时退出码为 1（默认 error，便于 CI 使用）",
    )
    args = parser.parse_args(argv)

    nets = None
    if args.nets:
        try:
            nets = load_nets_file(args.nets)
        except (OSError, ValueError) as exc:
            parser.error(f"--nets 读取失败：{exc}")
    report = review_schematic_file(args.file, nets=nets)
    if args.format == "json":
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(render_markdown(report), end="")

    if args.fail_on == "never":
        return 0
    threshold = SEVERITY_ORDER[args.fail_on]
    worst = min(
        (SEVERITY_ORDER[f["severity"]] for f in report["findings"]),
        default=None,
    )
    return 1 if worst is not None and worst <= threshold else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
