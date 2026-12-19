from nestcheck.review import review_nets

COMPONENTS = [
    {"designator": "U1", "manufacturer_part": "ESP32-S3-WROOM-1"},
    {"designator": "U2", "manufacturer_part": "SHT40-AD1P-R2"},
    {"designator": "R1", "manufacturer_part": "0603WAF1002T5E"},
    {"designator": "C1", "manufacturer_part": "CC0603KRX7R9BB104"},
    {"designator": "D1", "manufacturer_part": "SS14"},
    {"designator": "Q1", "manufacturer_part": "AO3400"},
]


def rules(findings):
    return sorted(f.rule for f in findings)


def test_clean_design_passes():
    nets = {
        "3V3": ["U1-2", "U2-3", "R1-2", "C1-2"],
        "GND": ["U1-1", "U2-4", "C1-1", "Q1-2"],
        "I2C_SDA": ["U1-12", "U2-1", "R1-1"],
        "FAN_N": ["Q1-3", "D1-2"],
        "FAN_12V": ["D1-1", "J2-1"],
    }
    assert review_nets(COMPONENTS, nets) == []


def test_missing_pullup_and_floating():
    nets = {
        "3V3": ["U1-2", "C1-2"],
        "GND": ["U1-1", "C1-1"],
        "I2C_SCL": ["U1-17", "U2-2"],
        "LEVEL_ADC": ["U1-4"],
    }
    assert rules(review_nets(COMPONENTS, nets)) == ["NC007", "NC008"]


def test_level_mixing_and_missing_flyback():
    nets = {
        "5V": ["U1-2", "J1-1"],
        "GND": ["U1-1", "J1-2"],
        "FAN_N": ["Q1-3", "J2-2"],
    }
    found = rules(review_nets(COMPONENTS, nets))
    assert "NC011" in found and "NC010" in found and "NC009" in found
