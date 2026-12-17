import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from nestcheck.review import main, render_markdown, review_components, review_schematic_file

FIXTURE = Path(__file__).parent / "fixtures" / "minimal.esch2"


def _comp(designator, value="10kΩ", mpn="MPN-1", supplier="C00001"):
    return {
        "id": designator,
        "partId": "PART.1",
        "designator": designator,
        "value": value,
        "manufacturerPart": mpn,
        "supplierPart": supplier,
        "attrs": {},
    }


def test_fixture_flags_c1_missing_mpn():
    report = review_schematic_file(FIXTURE)
    assert report["componentCount"] == 2
    rules = {(f["rule"], f["designator"]) for f in report["findings"]}
    # C1 故意缺厂家型号与立创编号；R1 属性完整，不应被报。
    assert ("NC003", "C1") in rules
    assert ("NC004", "C1") in rules
    assert all(f["designator"] != "R1" for f in report["findings"])
    assert report["summary"]["error"] == 0


def test_duplicate_and_placeholder_designators_are_errors():
    findings = review_components([_comp("R1"), _comp("R1"), _comp("U?")])
    by_rule = {f.rule: f for f in findings}
    assert by_rule["NC006"].severity == "error"
    assert "重复出现 2 次" in by_rule["NC006"].message
    assert by_rule["NC002"].severity == "error"


def test_missing_designator_and_passive_value():
    no_des = _comp(None)
    no_value = _comp("C7", value=None)
    connector = _comp("J1", value=None)  # 连接器无 Value 属正常，不报 NC005
    findings = review_components([no_des, no_value, connector])
    rules = {(f.rule, f.designator) for f in findings}
    assert ("NC001", None) in rules
    assert ("NC005", "C7") in rules
    assert ("NC005", "J1") not in rules


def test_markdown_report_and_cli_exit_codes(capsys):
    report = review_schematic_file(FIXTURE)
    md = render_markdown(report)
    assert "NestCheck 设计审查报告" in md
    assert "NC003" in md and "C1" in md
    # 合成案例只有 warning/info：默认 fail-on=error 时退出码 0，
    # --fail-on warning 时退出码 1，可直接接 CI。
    assert main([str(FIXTURE)]) == 0
    assert main([str(FIXTURE), "--fail-on", "warning"]) == 1
    capsys.readouterr()
