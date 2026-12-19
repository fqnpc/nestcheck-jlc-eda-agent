"""埋错验证：以狗窝监测板真实抽取数据为基线，逐项注入典型错误，
断言对应规则能抓出。参赛验收案例 2。"""
import copy

from nestcheck.review import review_components, review_nets

BOM_ROWS = [
    ("C1,C2,C3,C4", "CC0603KRX7R9BB104", "100nF", "C14663"),
    ("C5,C6", "CL10A106KP8NNNC", "10uF", "C19702"),
    ("D1", "SS14", "", "C9900017063"),
    ("J1,J2", "KF301-2P", "", "C9900016950"),
    ("J3,J5", "XH-4PA", "", "C5258885"),
    ("J4", "XH-3PS", "", "C2904980"),
    ("Q1", "AO3400", "", "C9900013365"),
    ("R1,R2,R3,R5", "0603WAF1002T5E", "10k", "C25804"),
    ("R4", "0603WAF1000T5E", "100", "C22775"),
    ("U1", "ESP32-S3-WROOM-1", "", "C9900163599"),
    ("U2", "SHT40-AD1P-R2", "", "C45924513"),
    ("U3", "SGP40-D-R4", "", "C2874215"),
    ("U4", "HLK-LD2410C-P", "", "C19723500"),
    ("U5", "HX711", "", "C43656"),
    ("U6", "INMP441ACEZ-R7", "", "C22379536"),
    ("U7", "ME6211C33M5G", "", "C42754311"),
]

NETS = {
    "3V3": ["U1-2", "U2-3", "U3-1", "U3-5", "U5-3", "U5-16", "U6-8", "U6-7",
            "U7-5", "R1-2", "R2-2", "R3-2", "C1-2", "C3-2", "C4-2", "J3-1",
            "J4-1", "J5-1", "C6-2"],
    "EN": ["U1-3", "R3-1"],
    "UART0_RX": ["U1-36", "J5-3"], "UART0_TX": ["U1-37", "J5-2"],
    "GND": ["U1-41", "U1-40", "U1-1", "U2-5", "U2-4", "U3-2", "U3-7", "U4-4",
            "U5-5", "U5-9", "U5-10", "U5-14", "U5-15", "U6-9", "U6-6", "U6-5",
            "U6-4", "Q1-2", "U7-2", "R5-1", "C1-1", "C2-1", "C3-1", "C4-1",
            "J1-2", "J3-4", "J4-3", "J5-4", "C5-1", "C6-1"],
    "HX_DOUT": ["U1-23", "U5-12"], "RADAR_OUT": ["U1-11", "U4-3"],
    "RADAR_RX": ["U1-10", "U4-2"], "RADAR_TX": ["U1-9", "U4-1"],
    "HX_SCK": ["U1-22", "U5-11"], "MIC_WS": ["U1-21", "U6-3"],
    "MIC_SCK": ["U1-20", "U6-1"], "MIC_SD": ["U1-19", "U6-2"],
    "FAN_PWM": ["U1-18", "R4-2"],
    "I2C_SCL": ["U1-17", "U2-2", "U3-6", "R2-1"],
    "I2C_SDA": ["U1-12", "U2-1", "U3-3", "R1-1"],
    "LEVEL_ADC": ["U1-4", "J4-2"],
    "5V": ["U4-5", "U5-1", "U7-1", "U7-3", "C2-2", "J1-1", "C5-2"],
    "CELL_A_N": ["U5-7", "J3-3"], "CELL_A_P": ["U5-8", "J3-2"],
    "FAN_GATE": ["Q1-1", "R4-1", "R5-2"],
    "FAN_N": ["Q1-3", "D1-2", "J2-2"], "FAN_12V": ["D1-1", "J2-1"],
}


def components():
    out = []
    for refs, mpn, val, sup in BOM_ROWS:
        for ref in refs.split(","):
            out.append({"designator": ref, "manufacturerPart": mpn,
                        "value": val, "supplierPart": sup, "partId": mpn})
    return out


def run(comps=None, nets=None):
    comps = comps if comps is not None else components()
    nets = nets if nets is not None else copy.deepcopy(NETS)
    return review_components(comps) + review_nets(comps, nets)


def test_baseline_clean():
    assert run() == []


def test_fault_i2c_pullup_removed():
    nets = copy.deepcopy(NETS)
    nets["I2C_SDA"].remove("R1-1")
    nets["3V3"].remove("R1-2")
    assert [f.rule for f in run(nets=nets)] == ["NC008"]


def test_fault_5v_into_esp32():
    nets = copy.deepcopy(NETS)
    nets["3V3"].remove("U1-2")
    nets["5V"].append("U1-2")
    assert "NC011" in [f.rule for f in run(nets=nets)]


def test_fault_flyback_removed():
    nets = copy.deepcopy(NETS)
    nets["FAN_N"].remove("D1-2")
    nets["FAN_12V"].remove("D1-1")
    assert "NC010" in [f.rule for f in run(nets=nets)]


def test_fault_decoupling_removed():
    nets = copy.deepcopy(NETS)
    for cap in ("C1-2", "C3-2", "C4-2", "C6-2"):
        nets["3V3"].remove(cap)
    assert "NC009" in [f.rule for f in run(nets=nets)]


def test_fault_floating_pin():
    nets = copy.deepcopy(NETS)
    nets["LEVEL_ADC"].remove("J4-2")
    assert [f.rule for f in run(nets=nets)] == ["NC007"]


def test_fault_bom_missing_mpn():
    comps = components()
    for c in comps:
        if c["designator"] == "U2":
            c["manufacturerPart"] = ""
    assert "NC003" in [f.rule for f in run(comps=comps)]
