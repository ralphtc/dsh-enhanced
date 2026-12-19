import assert from "node:assert/strict";
import { classicPdf, streamObj } from "./support/pdf-fixtures.mjs";
import { deflateSync } from "node:zlib";
import { extractPdfText, PdfError } from "../lib/pdf.js";

assert.throws(() => extractPdfText(classicPdf([
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [2 0 R] /Count 1 >>"
])), /repeated PDF page tree node/);

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("ok    " + name);
  else { failures++; console.log("FAIL  " + name + (detail !== undefined ? " — " + JSON.stringify(detail) : "")); }
}

/* ---------- builders ---------- */

function streamObjFlate(dataStr) {
  const buf = deflateSync(Buffer.from(dataStr, "latin1"));
  return "<< /Length " + buf.length + " /Filter /FlateDecode >>\nstream\n" + buf.toString("latin1") + "\nendstream";
}
function xrefEntry(t, f2, f3) {
  const b = Buffer.alloc(5);
  b[0] = t;
  b.writeUInt16BE(f2, 1);
  b.writeUInt16BE(f3, 3);
  return b;
}
/** Modern PDF 1.5: xref stream + ObjStm (catalog/pages/page/font dicts
 *  compressed), FlateDecode content + CMap streams, Type0 font with ToUnicode. */
function modernPdf() {
  const b1 = "<< /Type /Catalog /Pages 2 0 R >>";
  const b2 = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
  const b3 = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>";
  const b5 = "<< /Type /Font /Subtype /Type0 /BaseFont /TestSans /Encoding /Identity-H /DescendantFonts [8 0 R] /ToUnicode 9 0 R >>";
  const b8 = "<< /Type /Font /Subtype /CIDFontType2 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 >>";
  const content1 = "BT /F1 10 Tf 72 700 Td <004100420020004300440045> Tj 0 -15 Td <00200058> Tj ET";
  const cmap = "" +
    "/CIDInit /ProcSet findresource begin\n" +
    "12 dict begin\n" +
    "begincmap\n" +
    "3 beginbfchar\n" +
    "<0020> <0020>\n" +
    "<0041> <0041>\n" +
    "<0058> <0058>\n" +
    "endbfchar\n" +
    "1 beginbfrange\n" +
    "<0042> <0045> <0042>\n" +
    "endbfrange\n" +
    "endcmap\n" +
    "end\n";

  // ObjStm containing objects 1, 2, 3, 5, 8 (order matters; offsets relative to /First)
  const bodies = [b1, b2, b3, b5, b8];
  const nums = [1, 2, 3, 5, 8];
  const offs = [];
  let first = 0;
  for (const b of bodies) { offs.push(first); first += b.length; }
  const headerStr = nums.map((n, i) => n + " " + offs[i]).join(" ") + " ";
  const objstmData = deflateSync(Buffer.from(headerStr + bodies.join(""), "latin1"));
  const objstmBody = "<< /Type /ObjStm /N 5 /First " + headerStr.length + " /Filter /FlateDecode /Length " + objstmData.length + " >>\nstream\n" + objstmData.toString("latin1") + "\nendstream";

  const entries = [
    xrefEntry(0, 0, 255),
    xrefEntry(2, 11, 0),
    xrefEntry(2, 11, 1),
    xrefEntry(2, 11, 2),
    xrefEntry(1, 0, 0), // placeholder — real offset filled below
    xrefEntry(2, 11, 3),
    xrefEntry(0, 0, 255),
    xrefEntry(0, 0, 255),
    xrefEntry(2, 11, 4),
    xrefEntry(1, 0, 0) // placeholder
  ];

  let doc = "%PDF-1.5\n";
  const added = {};
  function addObj(num, body) {
    const off = doc.length;
    added[num] = off;
    doc += num + " 0 obj\n" + body + "\nendobj\n";
    return off;
  }
  addObj(4, streamObjFlate(content1));
  addObj(9, streamObjFlate(cmap));
  addObj(11, objstmBody);
  entries[4] = xrefEntry(1, added[4], 0);
  entries[9] = xrefEntry(1, added[9], 0);
  const xdata = deflateSync(Buffer.concat(entries));
  const off10 = addObj(10, "<< /Type /XRef /Size 10 /Index [0 10] /W [1 2 2] /Root 1 0 R /Filter /FlateDecode /Length " + xdata.length + " >>\nstream\n" + xdata.toString("latin1") + "\nendstream");
  doc += "startxref\n" + off10 + "\n%%EOF";
  return Buffer.from(doc, "latin1");
}

/* ---------- test 1: classic xref, WinAnsi/cp1252, TJ kerning ---------- */
// The PDF stream carries RAW BYTES: é is 0xE9, the en dash is cp1252 0x96.
// (JS chars > 0xFF would be mangled by the latin1 buffer conversion, so the
// input uses code-point escapes; the EXPECTED text uses the real characters.)
const c1 = "BT /F1 12 Tf 72 720 Td (Hello, PDF world.) Tj 0 -20 Td (Second line, accented \u00e9 and \u0096 dash.) Tj ET";
const c2 = "BT /F1 14 Tf 72 700 Td [(Line two ) -250 (after a kerned gap)] TJ 0 -20 Td (More text.) Tj 0 -40 Td (Paragraph two.) Tj ET";
const classic = classicPdf([
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>",
  streamObj(c1),
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>",
  streamObj(c2),
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
]);
let r1;
try {
  r1 = extractPdfText(classic);
  check("classic: pages", r1.pages === 2, r1.pages);
  const p1 = r1.text.split("=== Page 2 ===")[0].replace("=== Page 1 ===", "").trim();
  check("classic: page1 text", p1 === "Hello, PDF world.\nSecond line, accented é and – dash.", p1);
  const p2 = r1.text.split("=== Page 2 ===")[1].trim();
  check("classic: page2 text (TJ space + paragraph)", p2 === "Line two after a kerned gap\nMore text.\n\nParagraph two.", p2);
  check("classic: no warnings", r1.warnings.length === 0, r1.warnings);
} catch (err) {
  failures++;
  console.log("FAIL  classic: threw " + err.message);
}

/* ---------- test 2: xref stream + ObjStm + Flate + ToUnicode ---------- */

const modern = modernPdf();
let r2;
try {
  r2 = extractPdfText(modern);
  check("modern: pages", r2.pages === 1, r2.pages);
  const p = r2.text.split("=== Page 1 ===")[1].trim();
  check("modern: CMap text (bfchar + bfrange)", p === "AB CDE\nX", p);
  check("modern: no warnings", r2.warnings.length === 0, r2.warnings);
} catch (err) {
  failures++;
  console.log("FAIL  modern: threw " + err.message);
}

// An octal ligature escape must leave the following literal character intact.
const oct1 = "BT /F1 12 Tf 72 720 Td (de\\002nition.) Tj ET";
const octPdf = classicPdf([
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [2 /n] >> >>",
  streamObj(oct1)
]);
let r3;
try {
  r3 = extractPdfText(octPdf);
  const p = r3.text.split("=== Page 1 ===")[1].trim();
  // `de` + code-2 (mapped to glyph "n" by /Differences) + literal `nition.`
  // Both the escaped byte AND the following literal char must survive —
  // before the fix the `n` was swallowed, yielding "detion.".
  check("octal: escape followed by literal kept (dennition.)", p === "dennition.", p);
  check("octal: no warnings", r3.warnings.length === 0, r3.warnings);
} catch (err) {
  failures++;
  console.log("FAIL  octal: threw " + err.message);
}

/* ---------- test 4: encrypted → clear error ---------- */

const enc = classicPdf(
  [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>",
    streamObj("BT (x) Tj ET"),
    "<< /Type /CryptFilter /Subtype /Standard >>"
  ],
  "/Encrypt 5 0 R "
);
try {
  extractPdfText(enc);
  failures++;
  console.log("FAIL  encrypted: did not throw");
} catch (err) {
  check("encrypted: throws", err instanceof PdfError && /encrypted/i.test(err.message), err.message);
}

/* ---------- test 4: not a PDF ---------- */

try {
  extractPdfText(Buffer.from("this is definitely not a pdf file at all"));
  failures++;
  console.log("FAIL  non-pdf: did not throw");
} catch (err) {
  check("non-pdf: throws", err instanceof PdfError && /header/i.test(err.message), err.message);
}

console.log(failures === 0 ? "\nALL TESTS PASSED" : "\n" + failures + " TEST(S) FAILED");
process.exit(failures === 0 ? 0 : 1);