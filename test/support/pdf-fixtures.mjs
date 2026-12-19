export function streamObj(data) {
  return "<< /Length " + data.length + " >>\nstream\n" + data + "\nendstream";
}
export function classicPdf(objects, trailerExtra = "") {
  const parts = ["%PDF-1.4\n"];
  const offsets = [];
  let doc = parts[0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(doc.length);
    doc += (i + 1) + " 0 obj\n" + objects[i] + "\nendobj\n";
  }
  const xrefPos = doc.length;
  doc += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  for (const o of offsets) doc += String(o).padStart(10, "0") + " 00000 n \n";
  doc += "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R " + trailerExtra + ">>\nstartxref\n" + xrefPos + "\n%%EOF";
  return Buffer.from(doc, "latin1");
}

export function pagedPdf(count) {
  const pages = Array.from({length: count}, (_, index) => 4 + index * 2);
  return classicPdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " + count + " /Kids [" + pages.map(id => id + " 0 R").join(" ") + "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((id, index) => [
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents " + (id + 1) + " 0 R >>",
      streamObj("BT /F1 12 Tf 50 700 Td (Sample definition " + (index + 1) + ") Tj ET")
    ])
  ]);
}
