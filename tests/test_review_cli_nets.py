import json
from pathlib import Path

from nestcheck.review import load_nets_file, main, review_schematic_file

FIXTURE = Path(__file__).parent / "fixtures" / "minimal.esch2"

# minimal.esch2 has R1 (1k, full attrs) and C1 (100nF, no part numbers),
# so attribute rules alone yield NC003 + NC004 on C1.
NETS = {
    "3V3": ["R1-2", "C1-2"],
    "GND": ["C1-1", "J1-2"],
    "I2C_SDA": ["R1-1", "U9-1"],
    "LEVEL_ADC": ["U9-4"],
}


def test_without_nets_runs_attribute_rules_only():
    report = review_schematic_file(FIXTURE)
    assert report["rulesRun"] == "NC001-NC006"
    assert report["netCount"] is None
    assert [f["rule"] for f in report["findings"]] == ["NC003", "NC004"]


def test_with_nets_merges_network_rules():
    report = review_schematic_file(FIXTURE, nets=NETS)
    assert report["rulesRun"] == "NC001-NC011"
    assert report["netCount"] == 4
    rules = [f["rule"] for f in report["findings"]]
    # NC007 floating LEVEL_ADC; I2C_SDA has R1 pull-up to 3V3, 3V3 has
    # C1 decoupling to GND, so no NC008/NC009.
    assert rules == ["NC003", "NC007", "NC004"]


def test_load_nets_accepts_bare_and_wrapped(tmp_path):
    bare = tmp_path / "bare.json"
    bare.write_text(json.dumps(NETS), encoding="utf-8")
    wrapped = tmp_path / "wrapped.json"
    wrapped.write_text(json.dumps({"nets": NETS}), encoding="utf-8")
    assert load_nets_file(bare) == NETS
    assert load_nets_file(wrapped) == NETS


def test_load_nets_rejects_bad_shape(tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"3V3": "U1-2"}), encoding="utf-8")
    try:
        load_nets_file(bad)
    except ValueError:
        pass
    else:
        raise AssertionError("bad netlist shape must raise ValueError")


def test_cli_nets_flag_end_to_end(tmp_path, capsys):
    nets_file = tmp_path / "nets.json"
    nets_file.write_text(json.dumps({"nets": NETS}), encoding="utf-8")
    code = main([str(FIXTURE), "--nets", str(nets_file), "--format", "json"])
    report = json.loads(capsys.readouterr().out)
    assert code == 0  # worst finding is warning, default fail-on=error
    assert report["rulesRun"] == "NC001-NC011"
    assert "NC007" in [f["rule"] for f in report["findings"]]
