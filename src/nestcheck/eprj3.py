"""Read-only parser for EasyEDA Pro folder projects (.eprj3).

Channel B of NestCheck: parse `.esch2` / `.epcb2` source files offline,
without the desktop client. This module never writes project files;
all writes go through the official CLI / extension API (channel A),
because the editor keeps .eprj3 files in two-way sync.

Record format (one record per line):
    {"type":"<TYPE>","ticket":<int>,"id":"<16 hex>"}||{<payload>}|

A source file is a stream of documents; each document starts with a
DOCHEAD record (docType SYMBOL / FOOTPRINT / DEVICE / BLOB / SCH_PAGE ...).
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Record:
    type: str
    id: str | None
    ticket: int | None
    payload: dict
    line_no: int


@dataclass
class Document:
    doc_type: str | None
    uuid: str | None
    records: list[Record] = field(default_factory=list)


def parse_records(text: str) -> list[Record]:
    """Parse the line-based record stream of an .esch2/.epcb2 file."""
    records: list[Record] = []
    for line_no, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if not line:
            continue
        if line.endswith("|"):
            line = line[:-1]
        head, sep, body = line.partition("||")
        if not sep:
            raise ValueError(f"line {line_no}: missing '||' separator")
        outer = json.loads(head)
        payload = json.loads(body) if body.strip() else {}
        records.append(
            Record(
                type=outer.get("type", ""),
                id=outer.get("id"),
                ticket=outer.get("ticket"),
                payload=payload,
                line_no=line_no,
            )
        )
    return records


def split_documents(records: list[Record]) -> list[Document]:
    """Split a record stream into documents at DOCHEAD boundaries."""
    docs: list[Document] = []
    current: Document | None = None
    for rec in records:
        if rec.type == "DOCHEAD":
            current = Document(
                doc_type=rec.payload.get("docType"),
                uuid=rec.payload.get("uuid") or rec.id,
            )
            docs.append(current)
        if current is None:
            current = Document(doc_type=None, uuid=None)
            docs.append(current)
        current.records.append(rec)
    return docs


def extract_components(docs: list[Document]) -> list[dict]:
    """Extract schematic components with their ATTR key/value pairs.

    Only SCH_PAGE documents hold placed component instances; SYMBOL /
    FOOTPRINT / DEVICE documents are embedded library definitions.
    """
    components: list[dict] = []
    for doc in docs:
        if doc.doc_type != "SCH_PAGE":
            continue
        attrs_by_parent: dict[str, dict[str, object]] = {}
        for rec in doc.records:
            if rec.type == "ATTR":
                parent = rec.payload.get("parentId")
                key = rec.payload.get("key")
                if parent and key:
                    attrs_by_parent.setdefault(parent, {})[key] = rec.payload.get("value")
        for rec in doc.records:
            if rec.type != "COMPONENT":
                continue
            attrs = attrs_by_parent.get(rec.id or "", {})
            components.append(
                {
                    "id": rec.id,
                    "partId": rec.payload.get("partId"),
                    "x": rec.payload.get("x"),
                    "y": rec.payload.get("y"),
                    "designator": attrs.get("Designator"),
                    "value": attrs.get("Value"),
                    "manufacturerPart": attrs.get("Manufacturer Part"),
                    "supplierPart": attrs.get("Supplier Part"),
                    "attrs": attrs,
                }
            )
    return components


def parse_schematic_file(path: str | Path) -> dict:
    text = Path(path).read_text(encoding="utf-8")
    docs = split_documents(parse_records(text))
    return {
        "file": str(path),
        "documents": [
            {"docType": d.doc_type, "uuid": d.uuid, "records": len(d.records)}
            for d in docs
        ],
        "components": extract_components(docs),
    }


def main(argv: list[str] | None = None) -> int:
    argv = argv if argv is not None else sys.argv[1:]
    if len(argv) != 1:
        print("usage: python -m nestcheck.eprj3 <file.esch2>", file=sys.stderr)
        return 2
    print(json.dumps(parse_schematic_file(argv[0]), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
