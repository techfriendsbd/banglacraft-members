"""Export the Banglacraft Word register into a private production-import CSV."""

import argparse
import csv
import os
import re
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile


WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
PLACEHOLDER_EMAIL = "noemail@banglacraft.org"
EMAIL = re.compile(
    r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}",
    re.IGNORECASE,
)
FIELDS = (
    "member_id",
    "representative_source",
    "organization_source",
    "enrolled_on_source",
    "phone_source",
    "contact_email",
    "contact_email_state",
    "email_candidates",
    "email_source",
    "website_source",
    "product_line_source",
    "membership_category",
    "membership_status",
    "paid_through_year",
)


def cell_text(cell):
    breaks = {f"{WORD}tab": "\t", f"{WORD}br": "\n", f"{WORD}cr": "\n"}
    paragraphs = [
        "".join(
            (node.text or "") if node.tag == f"{WORD}t" else breaks.get(node.tag, "")
            for node in paragraph.iter()
        ).strip()
        for paragraph in cell.findall(f"{WORD}p")
    ]
    return "\n".join(filter(None, paragraphs))


def read_register(source):
    with ZipFile(source) as archive:
        document = ElementTree.fromstring(archive.read("word/document.xml"))
        numbering = ElementTree.fromstring(archive.read("word/numbering.xml"))

    tables = document.findall(f".//{WORD}tbl")
    if len(tables) != 1:
        raise ValueError("The register must contain one member table.")
    header, *body = [row.findall(f"{WORD}tc") for row in tables[0].findall(f"{WORD}tr")]
    if len(header) != 8 or cell_text(header[0]).lower() != "member id":
        raise ValueError("The eight-column Banglacraft member table was not found.")
    if not body or any(len(cells) != len(header) for cells in body):
        raise ValueError("A member row has an unexpected number of columns.")

    # Word renders the member IDs using a single automatic numbering sequence.
    number_refs = [cells[0].findall(f".//{WORD}numId") for cells in body]
    if any(len(refs) != 1 for refs in number_refs):
        raise ValueError("Every member row must have one Word numbering reference.")
    ids = {refs[0].get(f"{WORD}val") for refs in number_refs}
    if len(ids) != 1:
        raise ValueError("Member rows use multiple Word numbering sequences.")
    number_id = ids.pop()
    instance = numbering.find(f"./{WORD}num[@{WORD}numId='{number_id}']")
    if instance is None or instance.findall(f"{WORD}lvlOverride"):
        raise ValueError("The member numbering sequence is missing or overridden.")
    abstract_id = instance.find(f"{WORD}abstractNumId").get(f"{WORD}val")
    level = numbering.find(
        f"./{WORD}abstractNum[@{WORD}abstractNumId='{abstract_id}']"
        f"/{WORD}lvl[@{WORD}ilvl='0']"
    )
    if level is None or level.find(f"{WORD}start").get(f"{WORD}val") != "1":
        raise ValueError("The member numbering sequence must start at one.")
    if len(body) > 9999:
        raise ValueError("The register exceeds the four-digit member ID range.")
    return [tuple(cell_text(cell) for cell in cells[1:]) for cells in body]


def export_register(source, destination, expected_rows):
    rows = read_register(source)
    if expected_rows is not None and len(rows) != expected_rows:
        raise ValueError(f"Expected {expected_rows} member rows, found {len(rows)}.")
    emails = [tuple(dict.fromkeys(EMAIL.findall(row[4].lower()))) for row in rows]
    occurrences = Counter(address for candidates in emails for address in candidates)
    states = Counter()

    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    descriptor = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output, lineterminator="\r\n")
        writer.writerow(FIELDS)
        for number, (row, candidates) in enumerate(zip(rows, emails, strict=True), 1):
            representative, organization, enrolled_on, phone, raw_email, website, products = row
            if not candidates:
                email, state = PLACEHOLDER_EMAIL, "missing"
            elif len(candidates) > 1:
                email, state = "", "needs_selection"
            else:
                email = candidates[0]
                state = "shared" if occurrences[email] > 1 else "unverified"
            states[state] += 1
            writer.writerow((
                f"{number:04d}", representative, organization, enrolled_on, phone, email,
                state, " | ".join(candidates), raw_email, website, products, "", "", "",
            ))
    print(f"Exported {len(rows)} records. Contact email states: {dict(states)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--expected-rows", type=int)
    args = parser.parse_args()
    workspace = Path(__file__).resolve().parents[1]
    destination = args.output.resolve()
    if destination.is_relative_to(workspace):
        parser.error("Save the production register outside the application workspace.")
    export_register(args.source, destination, args.expected_rows)


if __name__ == "__main__":
    main()
