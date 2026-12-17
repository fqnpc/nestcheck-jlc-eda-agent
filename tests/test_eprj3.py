import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from nestcheck.eprj3 import parse_records, parse_schematic_file, split_documents

FIXTURE = Path(__file__).parent / "fixtures" / "minimal.esch2"


def test_parse_records():
    records = parse_records(FIXTURE.read_text(encoding="utf-8"))
    assert len(records) == 11
    assert records[0].type == "DOCHEAD"
    assert records[3].payload["partId"] == "0603WAF1001T5E.1"


def test_split_documents():
    docs = split_documents(parse_records(FIXTURE.read_text(encoding="utf-8")))
    assert [d.doc_type for d in docs] == ["SYMBOL", "DEVICE", "SCH_PAGE"]


def test_extract_components():
    result = parse_schematic_file(FIXTURE)
    comps = result["components"]
    assert len(comps) == 2
    r1, c1 = comps
    assert r1["designator"] == "R1"
    assert r1["value"] == "1kΩ"
    assert r1["manufacturerPart"] == "0603WAF1001T5E"
    assert r1["supplierPart"] == "C21190"
    assert c1["designator"] == "C1"
    assert c1["manufacturerPart"] is None  # 缺 MPN，审查规则应报出
