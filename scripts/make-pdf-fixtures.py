"""Builds the PDF test files in e2e/fixtures (needs reportlab and pypdf).

sample.pdf    4 pages: text on each, page 3 landscape, page 4 stored rotated 90 degrees
locked.pdf    one page, password "tessera"
broken.pdf    not a PDF (truncated)
"""
import io, os
from reportlab.lib.pagesizes import letter, landscape
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter

out = os.path.join(os.path.dirname(__file__), '..', 'e2e', 'fixtures')
os.makedirs(out, exist_ok=True)

buf = io.BytesIO()
c = canvas.Canvas(buf, pagesize=letter)
c.setTitle('Quarterly Report')
c.setAuthor('Tessera Test')
for i in range(1, 5):
    if i == 3:
        c.setPageSize(landscape(letter))
    else:
        c.setPageSize(letter)
    c.setFont('Helvetica-Bold', 24)
    c.drawString(72, c._pagesize[1] - 100, f'Page {i} heading')
    c.setFont('Helvetica', 12)
    y = c._pagesize[1] - 140
    for line in [
        f'This is the body text of page {i}.',
        'The budget for the coffee machine was approved.',
        'Revenue grew in the third quarter of the year.',
        'Unique marker: zebra' + str(i),
    ]:
        c.drawString(72, y, line)
        y -= 18
    c.showPage()
c.save()

r = PdfReader(io.BytesIO(buf.getvalue()))
w = PdfWriter()
for i, p in enumerate(r.pages):
    if i == 3:
        p.rotate(90)
    w.add_page(p)
w.add_metadata({'/Title': 'Quarterly Report', '/Author': 'Tessera Test'})
with open(os.path.join(out, 'sample.pdf'), 'wb') as f:
    w.write(f)

w = PdfWriter()
w.add_page(r.pages[0])
w.encrypt('tessera', algorithm='AES-128')
with open(os.path.join(out, 'locked.pdf'), 'wb') as f:
    w.write(f)

with open(os.path.join(out, 'broken.pdf'), 'wb') as f:
    f.write(b'%PDF-1.7\n1 0 obj << /Type /Catalog')
print('ok')
