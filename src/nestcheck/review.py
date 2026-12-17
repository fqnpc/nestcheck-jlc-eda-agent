"""Deterministic design-review rules for NestCheck.

This is the first slice of the review engine: rules that can be decided
from component attributes alone (designator / value / manufacturer part /
supplier part), so they work on the offline `.esch2` parse today and on
CLI-extracted data later without change. Pin / net level rules
(unconnected pins, I2C address conflicts, level mixing) need pin and net
data and land once channel A (official CLI) extraction is verified on a
real machine; they are deliberately not guessed here.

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


def review_schematic_file(path: str | Path) -> dict:
    parsed = parse_schematic_file(path)
    findings = review_components(parsed["components"])
    summary = Counter(f.severity for f in findings)
    return {
        "file": parsed["file"],
        "componentCount": len(parsed["components"]),
        "summary": {sev: summary.get(sev, 0) for sev in SEVERITY_ORDER},
        "findings": [asdict(f) for f in findings],
    }


def render_markdown(report: dict) -> str:
    lines = [
        "# NestCheck 设计审查报告",
        "",
        f"- 文件：`{report['file']}`",
        f"- 器件数：{report['componentCount']}",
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="nestcheck.review",
        description="对 .esch2 原理图文件运行 NestCheck 确定性审查规则（只读）。",
    )
    parser.add_argument("file", help=".esch2 原理图文件路径")
    parser.add_argument("--format", choices=("md", "json"), default="md")
    parser.add_argument(
        "--fail-on",
        choices=("error", "warning", "never"),
        default="error",
        help="达到该级别问题时退出码为 1（默认 error，便于 CI 使用）",
    )
    args = parser.parse_args(argv)

    report = review_schematic_file(args.file)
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
