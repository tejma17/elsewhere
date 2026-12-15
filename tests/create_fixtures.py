#!/usr/bin/env python3
"""Synthetic itinerary fixtures; no personal data or external dependencies."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import os

root = Path(os.environ.get('TEST_OUTPUT', '/private/tmp/elsewhere-verification'))
root.mkdir(parents=True, exist_ok=True)
stream = b'BT /F1 15 Tf 50 720 Td (Day 2) Tj 0 -30 Td (09:00 PDF morning coffee) Tj 0 -30 Td (15:00 PDF riverside walk) Tj ET'
objects = [
    b'<< /Type /Catalog /Pages 2 0 R >>',
    b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'\nendstream',
]
pdf = bytearray(b'%PDF-1.4\n'); offsets = [0]
for i, obj in enumerate(objects, 1):
    offsets.append(len(pdf)); pdf.extend(f'{i} 0 obj\n'.encode() + obj + b'\nendobj\n')
xref = len(pdf)
pdf.extend(f'xref\n0 {len(offsets)}\n0000000000 65535 f \n'.encode())
for offset in offsets[1:]:
    pdf.extend(f'{offset:010d} 00000 n \n'.encode())
pdf.extend(f'trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
(root / 'itinerary.pdf').write_bytes(pdf)
with ZipFile(root / 'itinerary.docx', 'w', ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    z.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    z.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Day 3</w:t></w:r></w:p><w:p><w:r><w:t>09:00 DOCX morning coffee</w:t></w:r></w:p><w:p><w:r><w:t>14:00 DOCX garden afternoon</w:t></w:r></w:p></w:body></w:document>')
(root / 'malformed.pdf').write_bytes(b'This is not a PDF.')
print(f'Synthetic fixtures created in {root}')
