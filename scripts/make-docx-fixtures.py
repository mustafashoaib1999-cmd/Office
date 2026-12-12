"""Generate DOCX fixtures with python-docx (Word's default template) for reader tests.
Run: pip install python-docx && python3 scripts/make-docx-fixtures.py"""
import base64, io, pathlib
from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_COLOR_INDEX
from docx.shared import Pt, RGBColor, Inches

out = pathlib.Path(__file__).resolve().parent.parent / "src/modules/docs/__fixtures__/word-template.docx"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DAwMDAAAAHAQH/0tJ4lwAAAABJRU5ErkJggg==")

d = Document()
d.add_heading("Fixture Title", level=0)
d.add_heading("First Section", level=1)
p = d.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run("Bold red 16pt"); r.bold = True; r.font.color.rgb = RGBColor(0xC0, 0, 0); r.font.size = Pt(16)
p.add_run(" plain ")
r = p.add_run("highlighted"); r.font.highlight_color = WD_COLOR_INDEX.YELLOW
r = p.add_run(" Courier"); r.font.name = "Courier New"
d.add_paragraph("Bullet A", style="List Bullet")
d.add_paragraph("Bullet B", style="List Bullet")
d.add_paragraph("Nested B.1", style="List Bullet 2")
d.add_paragraph("Step 1", style="List Number")
d.add_paragraph("Step 2", style="List Number")
d.add_paragraph("A quotation", style="Quote")
t = d.add_table(rows=3, cols=3)
for i in range(3):
    for j in range(3):
        t.cell(i, j).text = f"r{i}c{j}"
t.cell(0, 0).merge(t.cell(0, 1))      # horizontal merge
t.cell(1, 2).merge(t.cell(2, 2))      # vertical merge
d.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
d.add_paragraph("After the break")
d.add_picture(io.BytesIO(PNG), width=Inches(1))
s = d.sections[0]
s.orientation = WD_ORIENT.LANDSCAPE
s.page_width, s.page_height = s.page_height, s.page_width
d.save(out)
print("wrote", out)
