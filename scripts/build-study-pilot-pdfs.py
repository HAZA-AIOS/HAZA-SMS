#!/usr/bin/env python3
"""Build the worker's private printable assets from lib/study-pilot.ts.

Run with Python 3, PyMuPDF, fonttools and Node 22.13+ from any directory.
Use --pdf-dir to retain an unpacked copy for visual verification. Fonts are
subset once across the pilot, embedded in each PDF, and stored once per bundle.
"""
import argparse
import base64
from collections import Counter
import gzip
import html
import json
from pathlib import Path
import re
import subprocess
import tempfile

import fitz
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
FONT_ROOT = Path("/usr/share/fonts/truetype")
INK = (0.12, 0.18, 0.17)
GREEN = (0.11, 0.29, 0.24)
MUTED = (0.27, 0.34, 0.31)
RULE = (0.72, 0.77, 0.74)
WIDTH, HEIGHT = 595.28, 841.89
LEFT, RIGHT = 40, WIDTH - 40


def export_manifest():
    js = 'import {studyPilot} from "./lib/study-pilot.ts"; process.stdout.write(JSON.stringify(studyPilot));'
    return json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", js], cwd=ROOT
    ))


def subset_fonts(sheets, folder, source):
    texts = json.dumps(sheets, ensure_ascii=False)
    labels = 'نام تاریخ مشق نمبر جماعت مہارت مضمون باب جواب لکھیں۔ مشقی ورق جوابی رہنما استاد کے لیے جوابات طالب علم سوال نمبر لفظ الفاظ جوابات صفحہ ہدایت درج ذیل سوالات حل کریں۔ طالب علم کی تحریر اور دوسرے درست جوابات بھی قبول کریں۔'
    glyphs = texts + labels + "".join(chr(x) for x in range(32, 127)) + " ·–—’“”۱۲۳۴۵۶۷۸۹۰"
    for name, path in [("English", source / "dejavu/DejaVuSans.ttf"),
                       ("Urdu", source / "noto/NotoNastaliqUrdu-Regular.ttf")]:
        font = TTFont(path, recalcTimestamp=False)
        options = subset.Options()
        options.layout_features = ["*"]
        options.notdef_outline = True
        options.hinting = False
        sub = subset.Subsetter(options=options)
        sub.populate(text=glyphs)
        sub.subset(font)
        font.save(folder / (name + ".ttf"))


def latin(page, text, x, y, size=11, bold=False, color=INK):
    page.insert_text((x, y), text, fontsize=size, fontname="hebo" if bold else "helv", color=color)


def text_box(page, rect, text, archive, urdu=False, size=12, bold=False, color="#192d27"):
    # MuPDF Story mirrors logical alignment for an RTL block. Its left alignment
    # with an explicit RTL direction therefore anchors at the right page edge.
    font = "Urdu" if urdu else "English"
    css = (
        '@font-face{font-family:English;src:url(English.ttf)}'
        '@font-face{font-family:Urdu;src:url(Urdu.ttf)}'
        f'*{{margin:0;padding:0}} p{{font-family:{font};font-size:{size}pt;'
        f'line-height:{1.35 if urdu else 1.32};color:{color};'
        f'font-weight:{"bold" if bold else "normal"};text-align:left}}'
    )
    value = html.escape(text).replace("\n", "<br/>")
    if urdu:
        value = re.sub(r"_+", lambda m: '<span style="font-family:English">' + m.group() + "</span>", value)
    span = f'<p dir="{"rtl" if urdu else "ltr"}" lang="{"ur" if urdu else "en"}">{value}</p>'
    before = set(page.get_contents())
    spare, scale = page.insert_htmlbox(rect, span, css=css, archive=archive, scale_low=0.85)
    if spare < 0:
        raise ValueError(f"Paragraph did not fit at {rect}: {text}")
    # Preserve the original logical text for screen readers, including Urdu
    # ligatures represented by multiple positioned glyphs in the visual layer.
    for xref in set(page.get_contents()) - before:
        data = page.parent.xref_stream(xref)
        utf16 = "FEFF" + text.encode("utf-16-be").hex()
        page.parent.update_stream(xref, f"/Span <</ActualText <{utf16}>>> BDC\n".encode() + data + b"\nEMC")
    return rect.height - spare


def has_urdu(text):
    return bool(re.search(r"[\u0600-\u06FF]", text))


# For prompts referring to an existing model, put that model on the page.
# Prompts that ask pupils to draw the entire model instead get blank drawing space.
FRACTION_MODELS = {
    "math3-fraction-models-supported": {2: ("strip", 6, 0), 3: ("strip", 8, 0)},
    "math3-fraction-models-independent": {3: ("strip", 3, 2)},
    "math3-fraction-models-challenge": {3: ("squares", 2, 0)},
    "math3-fraction-line-supported": {2: ("line", 6, 0), 3: ("line", 8, 0), 4: ("line", 2, 0)},
    "math3-fraction-line-independent": {0: ("line", 3, 0), 3: ("line", 4, 0), 4: ("line", 6, 0)},
    "math3-fraction-line-challenge": {0: ("line", 4, 0), 1: ("line", 12, 0), 3: ("line", 6, 0), 4: ("line", 1, 0)},
}


def draw_model(page, model, x, y, right):
    shape, count, filled = model
    width = 228
    if shape == "line":
        page.draw_line((x, y), (x + width, y), color=INK, width=1.0)
        for tick in range(count + 1):
            center = x + tick * width / count
            page.draw_line((center, y - 5), (center, y + 5), color=INK, width=.8)
        latin(page, "0", x - 3, y + 16, 9)
        latin(page, "1", x + width - 3, y + 16, 9)
    elif shape == "squares":
        for offset in (0, 72):
            page.draw_rect((x + offset, y - 23, x + offset + 40, y + 17), color=INK, width=.85)
    else:
        for n in range(count):
            left = x + n * width / count
            fill = (.83, .86, .84) if n < filled else None
            page.draw_rect((left, y - 10, left + width / count, y + 10),
                           color=INK, fill=fill, width=.8)
    page.draw_line((x + width + 20, y + 12), (right, y + 12), color=RULE, width=.6)


def page_file(sheet, teacher, archive):
    doc = fitz.open()
    page = doc.new_page(width=WIDTH, height=HEIGHT)
    urdu = sheet["language"].casefold() in {"ur", "urdu", "اردو"}
    page.draw_rect((LEFT, 31, RIGHT, 34), fill=GREEN, color=None)
    label = "Teacher answer key" if teacher else "Practice worksheet"
    if urdu:
        text_box(page, fitz.Rect(LEFT, 35, RIGHT, 66), "استاد کے لیے جوابات" if teacher else "مشقی ورق", archive, True, 12)
    else:
        latin(page, label.upper(), LEFT, 54, 9.4, True, GREEN)
    title = sheet["title"]
    title_urdu = has_urdu(title)
    text_box(page, fitz.Rect(LEFT, 65, RIGHT, 119), title, archive, title_urdu,
             20 if title_urdu else 18, bold=not title_urdu)
    meta = "   ·   ".join([sheet["grade"], sheet["subject"], sheet["level"]])
    text_box(page, fitz.Rect(LEFT, 119, RIGHT, 148), meta, archive, has_urdu(meta), 11)
    if teacher:
        intro = "طالب علم کی تحریر اور دوسرے درست جوابات بھی قبول کریں۔" if urdu else "Use the models below when checking the student’s work."
        text_box(page, fitz.Rect(LEFT, 150, RIGHT, 184), intro, archive, urdu, 12)
    elif urdu:
        text_box(page, fitz.Rect(RIGHT - 70, 146, RIGHT, 177), "نام", archive, True, 13)
        text_box(page, fitz.Rect(190, 146, 250, 177), "تاریخ", archive, True, 13)
        page.draw_line((264, 172), (RIGHT - 38, 172), color=RULE, width=.8)
        page.draw_line((LEFT, 172), (201, 172), color=RULE, width=.8)
    else:
        latin(page, "Name", LEFT, 169, 10)
        page.draw_line((77, 172), (337, 172), color=RULE, width=.8)
        latin(page, "Date", 364, 169, 10)
        page.draw_line((393, 172), (RIGHT, 172), color=RULE, width=.8)
    page.draw_line((LEFT, 190), (RIGHT, 190), color=GREEN, width=.8)
    entries = sheet["answers"] if teacher else sheet["questions"]
    if len(entries) != len(sheet["questions"]) or not entries:
        raise ValueError(f"Unpaired sheet items: {sheet['id']}")
    row = (777 - 203) / len(entries)
    for i, prompt in enumerate(entries):
        top = 203 + row * i
        num = str(i + 1)
        if urdu:
            num = num.translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
            text_box(page, fitz.Rect(RIGHT - 24, top, RIGHT, top + 30), num, archive, True, 13)
            x0, x1 = LEFT, RIGHT - 32
        else:
            latin(page, num + ".", LEFT, top + 14, 11, True, GREEN)
            x0, x1 = LEFT + 23, RIGHT
        room = row - (10 if teacher else 39)
        used = text_box(page, fitz.Rect(x0, top, x1, top + room), prompt, archive,
                        urdu or has_urdu(prompt), 15 if urdu else 12.5)
        if not teacher:
            final = top + row - 15
            tracing = urdu and sheet["level"].casefold().startswith("supported") and sheet["answers"][i] in prompt
            model = FRACTION_MODELS.get(sheet["id"], {}).get(i)
            drawing = not urdu and re.search(r"\b(draw|sketch|shade|use a drawing)\b", prompt, flags=re.I)
            if tracing:
                # Only a copying prompt gets its own printed word as a pale model.
                text_box(page, fitz.Rect(x1 - 110, final - 48, x1, final + 4),
                         sheet["answers"][i], archive, True, 19, color="#879a90")
                for y in (final - 19, final):
                    page.draw_line((x0, y), (x1 - 115, y), color=RULE, width=.6)
            elif model:
                draw_model(page, model, x0, final - 19, x1)
            elif drawing:
                page.draw_rect((x0, top + used + 7, x1, final + 4), color=RULE, width=.55)
            elif used > row - 40:
                page.draw_line((x0, final), (x1, final), color=RULE, width=.6)
            else:
                for y in (final - 19, final):
                    page.draw_line((x0, y), (x1, y), color=RULE, width=.6)
    page.draw_line((LEFT, 793), (RIGHT, 793), color=RULE, width=.6)
    if urdu:
        text_box(page, fitz.Rect(LEFT, 797, RIGHT, 823), "جوابی رہنما" if teacher else "مشقی ورق", archive, True, 10)
    else:
        latin(page, "Teacher copy" if teacher else "Student copy", LEFT, 810, 9, color=MUTED)
    doc.set_metadata({"title": title, "subject": label, "creator": "Study"})
    return doc.tobytes(garbage=4, expand=255, deflate_fonts=True, no_new_id=True)


def streams(data):
    # Find each stream separately; a short stream must not capture the start
    # of subsequent indirect objects. The min length filter is applied later.
    for m in re.finditer(rb"\nstream\r?\n(.*?)\r?\nendstream", data, flags=re.S):
        if len(m.group(1)) > 255:
            yield m


def base64_text(data):
    return base64.b64encode(data).decode("ascii")


def pack(files):
    counts = Counter(m.group(1) for data in files.values() for m in streams(data))
    shared = [s for s,count in counts.items() if count > 1]
    index = {s:i for i,s in enumerate(shared)}
    sheets = {}
    for name, data in files.items():
        unique = bytearray()
        cursor = 0
        inserts = []
        for m in streams(data):
            if m.group(1) in index:
                unique.extend(data[cursor:m.start(1)])
                inserts.append([len(unique), index[m.group(1)]])
                cursor = m.end(1)
        unique.extend(data[cursor:])
        sheets[name] = dict(data=base64_text(gzip.compress(unique, compresslevel=9, mtime=0)), inserts=inserts)
    return dict(shared=[base64_text(s) for s in shared], sheets=sheets)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf-dir", type=Path)
    parser.add_argument("--font-dir", type=Path, default=FONT_ROOT)
    args = parser.parse_args()
    sheets = export_manifest()
    if len(sheets) != 36 or len({s["id"] for s in sheets}) != 36:
        raise ValueError("Expected 36 distinct worksheets")
    with tempfile.TemporaryDirectory() as tmp:
        subset_fonts(sheets, Path(tmp), args.font_dir)
        fonts = fitz.Archive(tmp)
        files = {s["id"] + suffix: page_file(s,teacher,fonts)
                 for s in sheets for suffix,teacher in [("-sheet",False),("-key",True)]}
    if args.pdf_dir:
        args.pdf_dir.mkdir(parents=True, exist_ok=True)
        for name, data in files.items():
            (args.pdf_dir / (name + ".pdf")).write_bytes(data)
    out = ROOT / "lib/study-pilot-print-data.json"
    out.write_text(json.dumps(pack(files), ensure_ascii=True, separators=(",",":")) + "\n")
    print(f"Prepared {len(files)} private PDFs ({out.stat().st_size:,} packaged bytes)")


if __name__ == "__main__":
    main()
