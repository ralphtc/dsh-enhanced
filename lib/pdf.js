// Extract text from PDF text layers using built-in Node APIs. Scans need OCR.
// Reading order is approximate for tables and multi-column pages.

import { inflateSync } from "node:zlib";

export class PdfError extends Error {}

export const MAX_INPUT = 15 * 1024 * 1024; // 15 MiB — matches the image route
const MAX_STREAM = 32 * 1024 * 1024;
const MAX_OUTPUT = 512 * 1024; // extracted-text cap; truncate with a marker

// Latin-1 preserves one character per byte for PDF offsets.

function isWs(c) {
  return c === " " || c === "\t" || c === "\r" || c === "\n" || c === "\0" || c === "\f";
}
const NAME_DELIMS = "[]()<>{}/%";
function isNameDelim(c) {
  return c !== undefined && (isWs(c) || NAME_DELIMS.indexOf(c) !== -1);
}

function hexToChars(h) {
  let s = h.replace(/[\s\r\n]/g, "");
  if (s.length % 2 !== 0) s = "0" + s;
  let out = "";
  for (let i = 0; i < s.length; i += 4) {
    const unit = parseInt(s.slice(i, i + 4), 16);
    if (unit >= 0xd800 && unit <= 0xdbff && i + 4 < s.length) {
      const lo = parseInt(s.slice(i + 4, i + 8), 16);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        out += String.fromCodePoint(((unit - 0xd800) << 10) + (lo - 0xdc00) + 0x10000);
        i += 4;
        continue;
      }
    }
    out += String.fromCharCode(unit);
  }
  return out;
}
// Raw byte-preserving hex decode: every hex-digit PAIR becomes one char
// (charCode 0-255). Used for content-stream strings and decoded streams,
// where a 2-byte CID like <0041> must survive as the byte pair 0x00,0x41.
// (hexToChars instead yields 16-bit units for ToUnicode CMap *values*,
// where <0041> means Unicode U+0041 — a different, correct semantics.)
function hexToBytes(h) {
  let s = h.replace(/[\s\r\n]/g, "");
  if (s.length % 2 !== 0) s = s + "0";
  let out = "";
  for (let i = 0; i + 1 < s.length; i += 2) {
    const b = parseInt(s.slice(i, i + 2), 16);
    out += String.fromCharCode(Number.isFinite(b) ? b : 0);
  }
  return out;
}

function hexToInt(h) {
  let s = h.replace(/[\s\r\n]/g, "");
  if (s.length % 2 !== 0) s = "0" + s;
  return parseInt(s, 16);
}
function hexSize(h) {
  let n = h.replace(/[\s\r\n]/g, "").length;
  if (n % 2 !== 0) n += 1;
  return Math.ceil(n / 2);
}

/* PDF values
 *   number/bool/null        -> JS primitive
 *   name / keyword          -> { __name: string }
 *   literal & hex strings   -> { __str: latin1String }
 *   indirect reference      -> { __ref: number }
 *   dict                    -> Object.create(null) with __dict = true
 *   array                   -> JS array
 */

function parseValue(s, pos) {
  let p = pos;
  while (p < s.length && (isWs(s[p]) || s[p] === "\f")) p++;
  if (p >= s.length) return { v: null, next: p };
  const c = s[p];
  if (c === "<") {
    if (s[p + 1] === "<") return parseDict(s, p);
    const e = s.indexOf(">", p);
    if (e === -1) return { v: null, next: p + 1 };
    return { v: { __str: hexToBytes(s.slice(p + 1, e)) }, next: e + 1 };
  }
  if (c === ">") return { v: null, next: p + 1 }; // stray close
  if (c === "[") {
    p += 1;
    const arr = [];
    for (;;) {
      let q = p;
      while (q < s.length && (isWs(s[q]) || s[q] === "\f")) q++;
      if (q >= s.length) break;
      if (s[q] === "]") { return { v: arr, next: q + 1 }; }
      const r = parseValue(s, p);
      arr.push(r.v);
      if (r.next === p) { p = q + 1; continue; } // no progress — skip one
      p = r.next;
    }
    return { v: arr, next: p };
  }
  if (c === "(") return parseLiteral(s, p);
  if (c === "/") {
    p += 1;
    let nm = "";
    while (p < s.length && !isNameDelim(s[p])) {
      if (s[p] === "#" && p + 2 < s.length) {
        const code = parseInt(s.slice(p + 1, p + 3), 16);
        nm += Number.isFinite(code) ? String.fromCharCode(code) : "";
        p += 3;
      } else { nm += s[p]; p += 1; }
    }
    return { v: { __name: nm }, next: p };
  }
  if (c === "n" && s.startsWith("null", p)) return { v: null, next: p + 4 };
  if (c === "t" && s.startsWith("true", p)) return { v: true, next: p + 4 };
  if (c === "f" && s.startsWith("false", p)) return { v: false, next: p + 5 };
  const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)/;
  const m = NUM.exec(s.slice(p, p + 24));
  if (m) {
    const num = parseFloat(m[0]);
    const q = p + m[0].length;
    // indirect reference: <num> <num> R
    let q2 = q;
    while (q2 < s.length && isWs(s[q2])) q2++;
    const m2 = NUM.exec(s.slice(q2, q2 + 24));
    if (m2) {
      let q3 = q2 + m2[0].length;
      while (q3 < s.length && isWs(s[q3])) q3++;
      if (s[q3] === "R" && (q3 + 1 >= s.length || isNameDelim(s[q3 + 1]))) {
        return { v: { __ref: num }, next: q3 + 1 };
      }
    }
    return { v: num, next: q };
  }
  let q = p;
  while (q < s.length && !isNameDelim(s[q])) q++;
  return { v: { __name: s.slice(p, q) }, next: q };
}

function parseLiteral(s, pos) {
  // s[pos] === '('
  let p = pos + 1;
  const codes = [];
  let depth = 1;
  while (p < s.length && depth > 0) {
    const c = s[p];
    if (c === "\\") {
      p += 1;
      const e = s[p];
      if (e === "n") codes.push(10);
      else if (e === "r") codes.push(13);
      else if (e === "t") codes.push(9);
      else if (e === "b") codes.push(8);
      else if (e === "f") codes.push(12);
      else if (e === "(") codes.push(40);
      else if (e === ")") codes.push(41);
      else if (e === "\\") codes.push(92);
      else if (e >= "0" && e <= "7") {
        let o = e;
        p += 1;
        while (o.length < 3 && p < s.length && s[p] >= "0" && s[p] <= "7") { o += s[p]; p += 1; }
        codes.push(parseInt(o, 8) & 0xff);
        // p already points at the first non-octal char (or end) — do NOT
        // consume it: in `de\002nition` the `n` after the escape is literal.
        continue;
      } else if (e === "\r") { p += 1; if (s[p] === "\n") p += 1; continue; }
      else if (e === "\n") { p += 1; continue; }
      else if (e !== undefined) codes.push(e.charCodeAt(0) & 0xff);
      p += 1;
      continue;
    }
    if (c === "(") { depth += 1; codes.push(40); }
    else if (c === ")") {
      depth -= 1;
      if (depth === 0) { p += 1; break; }
      codes.push(41);
    } else codes.push(c.charCodeAt(0) & 0xff);
    p += 1;
  }
  let str = "";
  for (const b of codes) str += String.fromCharCode(b);
  return { v: { __str: str }, next: p };
}

function parseDict(s, pos) {
  // s[pos] === '<' && s[pos+1] === '<'
  let p = pos + 2;
  const d = Object.create(null);
  for (;;) {
    let q = p;
    while (q < s.length && (isWs(s[q]) || s[q] === "\f")) q++;
    if (q >= s.length) break;
    if (s[q] === "%") { while (q < s.length && s[q] !== "\n" && s[q] !== "\r") q++; p = q; continue; }
    if (s[q] === ">" && s[q + 1] === ">") { d.__dict = true; return { v: d, next: q + 2 }; }
    if (s[q] !== "/") { p = q + 1; continue; } // recovery: skip bad key
    let e = q + 1;
    let key = "";
    while (e < s.length && !isNameDelim(s[e])) {
      if (s[e] === "#" && e + 2 < s.length) {
        const code = parseInt(s.slice(e + 1, e + 3), 16);
        key += Number.isFinite(code) ? String.fromCharCode(code) : "";
        e += 3;
      } else { key += s[e]; e += 1; }
    }
    p = e;
    let val = null;
    try { const r = parseValue(s, p); val = r.v; p = r.next; } catch (err) { p = q + 1; }
    d[key] = val;
  }
  d.__dict = true;
  return { v: d, next: p };
}

/** Parse the first value in `s` starting at `pos` (usually a dict). */
function parseFirst(s, pos) {
  try { return parseValue(s, pos).v; } catch (err) { return null; }
}

/* ---------- accessors ---------- */

function resolveRef(ctx, v) {
  if (v !== null && typeof v === "object" && typeof v.__ref === "number") return ctx.get(v.__ref);
  return v;
}
function isDict(v) {
  return v !== null && typeof v === "object" && v.__dict === true;
}
function dictGet(v, key) {
  return isDict(v) ? v[key] : undefined;
}
function strVal(v) {
  if (typeof v === "string") return v;
  if (v !== null && typeof v === "object" && typeof v.__name === "string") return v.__name;
  return null;
}
function numVal(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// Stream filters

function decodeA85(data) {
  let s = data;
  const te = s.indexOf("~>");
  if (te !== -1) s = s.slice(0, te);
  s = s.replace(/[\s\r\n]/g, "");
  const out = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === "z") { out.push(0, 0, 0, 0); i += 1; continue; }
    let g = "";
    let pad = 0;
    while (g.length < 4 && i < s.length) { g += s[i]; i += 1; }
    if (g.length < 4) { pad = 4 - g.length; g += "u".repeat(pad); }
    let v = 0;
    for (let j = 0; j < 4; j++) v = v * 85 + (g.charCodeAt(j) - 33);
    const b = [v >>> 24, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
    const keep = pad === 0 ? 4 : 4 - pad;
    for (let j = 0; j < keep; j++) out.push(b[j]);
  }
  return Buffer.from(out).toString("latin1");
}

function applyPredictor(data, cols, pred) {
  if (pred === 10) return data; // no transform
  const row = cols;
  const out = [];
  let prev = new Uint8Array(row);
  for (let off = 0; off < data.length; off += row + 1) {
    const ft = data.charCodeAt(off);
    const rowBytes = [];
    for (let j = 1; j <= row && off + j < data.length; j++) {
      const x = data.charCodeAt(off + j);
      const a = j > 1 ? rowBytes[j - 2] : 0;
      const b = prev[j - 1] || 0;
      const c = j > 1 ? prev[j - 2] : 0;
      let v;
      switch (ft) {
        case 0: v = x; break;
        case 1: v = (x + a) & 0xff; break;
        case 2: v = (x + b) & 0xff; break;
        case 3: v = (x + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = (x + (pa <= pb && pa <= pc ? a : (pb <= pc ? b : c))) & 0xff;
          break;
        }
        default: throw new PdfError("unsupported PNG filter type " + ft);
      }
      rowBytes.push(v);
    }
    prev = new Uint8Array(rowBytes);
    out.push(...rowBytes);
  }
  return Buffer.from(out).toString("latin1");
}

/** Decode a stream object's raw data according to its /Filter + /DecodeParms. */
function decodeStream(d) {
  let data = d.__stream;
  if (data === undefined) throw new PdfError("object has no stream data");
  const f = dictGet(d, "Filter");
  if (f === undefined) return data;
  // /Filter is a name or an array of names (the parser yields {__name} objects).
  const names = (Array.isArray(f)
    ? f.map((x) => strVal(x))
    : [strVal(f)]
  ).filter((x) => x !== null);
  if (names.length === 0) return data;
  for (const n of names) {
    if (n === "FlateDecode") {
      try { data = inflateSync(Buffer.from(data, "latin1"), { maxOutputLength: MAX_STREAM }).toString("latin1"); }
      catch (err) {
        if (err.code === "ERR_BUFFER_TOO_LARGE") throw new PdfError("inflated stream exceeds 32 MiB");
        throw new PdfError("FlateDecode failed (corrupt stream?)");
      }
    } else if (n === "ASCIIHexDecode") {
      let h = data.replace(/[\s\r\n]/g, "");
      if (h.endsWith(">")) h = h.slice(0, -1);
      data = hexToBytes(h);
    } else if (n === "ASCII85Decode") {
      data = decodeA85(data);
    } else if (n === "LZWDecode") {
      throw new PdfError("LZWDecode streams are not supported");
    } else {
      throw new PdfError("unsupported stream filter: " + n);
    }
  }
  const parms = dictGet(d, "DecodeParms");
  const list = Array.isArray(parms) ? parms : (isDict(parms) ? [parms] : []);
  if (names.includes("FlateDecode")) {
    for (const pm of list) {
      if (!isDict(pm)) continue;
      const pred = numVal(dictGet(pm, "Predictor"));
      const cols = numVal(dictGet(pm, "Columns"));
      if (pred !== null && pred >= 10 && cols !== null && cols > 0) {
        data = applyPredictor(data, cols, pred);
      }
    }
  }
  return data;
}

// Font encodings

// cp1252 deltas over latin-1 (0x80-0x9F); undefined entries stay unmapped.
const CP1252 = {
  0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡",
  0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x8e: "Ž",
  0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–",
  0x97: "—", 0x98: "˜", 0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ",
  0x9e: "ž", 0x9f: "Ÿ"
};
// MacRoman deltas over latin-1 (0x80-0x9F), common subset.
const MACROMAN = {
  0x80: "⌂", 0x81: "⌐", 0x83: "¬", 0x84: "✓", 0x85: "▌", 0x86: "•",
  0x87: "∙", 0x88: "·", 0x89: "¦", 0x8a: "÷", 0x8b: "×", 0x8c: "⌫",
  0x8d: "°", 0x8e: "²", 0x8f: "³", 0x90: "■", 0x91: "∎", 0x92: "▪",
  0x93: "▫", 0x94: "●", 0x95: "◦", 0x96: "○", 0x97: "◕", 0x98: "◜",
  0x99: "⌖", 0x9a: "☎", 0x9b: "☛", 0x9c: "❯", 0x9d: "☞", 0x9e: "→",
  0x9f: "↑", 0xa0: "↔", 0xa1: "←", 0xa2: "↓", 0xa3: "⇒", 0xa4: "↑",
  0xa5: "∴", 0xa6: "♠", 0xa7: "♣", 0xa8: "♥", 0xa9: "♦", 0xaa: "✔",
  0xab: "★", 0xac: "☖", 0xad: "☼", 0xae: "⦁", 0xaf: "†", 0xb0: "‡",
  0xb1: "•", 0xb2: "…", 0xb3: "‚", 0xb4: "“", 0xb5: "”", 0xb6: "–",
  0xb7: "—", 0xb8: "ˆ", 0xb9: "˜", 0xba: "‰", 0xbb: "ℑ", 0xbc: "℘",
  0xbd: "℮", 0xbe: "™", 0xbf: "ℵ", 0xc0: "␣", 0xc1: "À", 0xc2: "Â",
  0xc3: "Ä", 0xc4: "Å", 0xc5: "Æ", 0xc6: "Ç", 0xc7: "È", 0xc8: "Ê",
  0xc9: "Ë", 0xca: "Ï", 0xcb: "Ð", 0xcc: "Ñ", 0xcd: "Ò", 0xce: "Ô",
  0xcf: "Ö", 0xd0: "Œ", 0xd1: "Ø", 0xd2: "Ù", 0xd3: "Û", 0xd4: "Ü",
  0xd5: "Þ", 0xd6: "ß", 0xd7: "à", 0xd8: "â", 0xd9: "ä", 0xda: "á",
  0xdb: "ã", 0xdc: "å", 0xdd: "æ", 0xde: "ç", 0xdf: "è", 0xe0: "ê",
  0xe1: "ë", 0xe2: "é", 0xe3: "ï", 0xe4: "ì", 0xe5: "î", 0xe6: "ï",
  0xe7: "ð", 0xe8: "ñ", 0xe9: "ò", 0xea: "ô", 0xeb: "ö", 0xec: "ø",
  0xed: "ù", 0xee: "û", 0xef: "ü", 0xf0: "ù", 0xf1: "ú", 0xf2: "û",
  0xf3: "þ", 0xf4: "ÿ", 0xf5: "ā", 0xf6: "ē", 0xf7: "ō", 0xf8: "æ",
  0xf9: "ç", 0xfa: "ø", 0xfb: "æ", 0xfc: "õ", 0xfd: "õ", 0xfe: "õ",
  0xff: "õ"
};
function charOf(base, b) {
  if (b >= 0x20 && b < 0x80) return String.fromCharCode(b);
  if (b === 9) return " ";
  if (b === 10 || b === 13) return " ";
  if (b < 0x80) return "";
  if (base === "cp1252") return CP1252[b] !== undefined ? CP1252[b] : (b < 0x100 ? String.fromCharCode(b) : "");
  if (base === "macroman") return MACROMAN[b] !== undefined ? MACROMAN[b] : String.fromCharCode(b);
  return String.fromCharCode(b); // latin1
}

// Glyph names for /Differences (compact, common subset).
const GLYPH = {};
(function buildGlyph() {
  for (let c = 97; c <= 122; c++) GLYPH[String.fromCharCode(c)] = String.fromCharCode(c);
  for (let c = 65; c <= 90; c++) GLYPH[String.fromCharCode(c)] = String.fromCharCode(c);
  const digits = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  for (let c = 0; c < 10; c++) GLYPH[digits[c]] = String(c);
  const punct = {
    space: 32, exclam: 33, quotedbl: 34, numbersign: 35, dollar: 36, percent: 37, ampersand: 38,
    quotesingle: 39, parenleft: 40, parenright: 41, asterisk: 42, plus: 43, comma: 44, hyphen: 45,
    period: 46, slash: 47, colon: 58, semicolon: 59, less: 60, equal: 61, greater: 62, question: 63,
    at: 64, bracketleft: 91, bracketright: 93, asciicircum: 94, underscore: 95, grave: 96,
    braceleft: 123, braceright: 125, asciitilde: 126, bar: 124,
    bullet: 8226, ellipsis: 8230, endash: 8211, emdash: 8212, quoteleft: 8216, quoteright: 8217,
    quotedblleft: 8220, quotedblright: 8221, dagger: 8224, Dagger: 8225, perthousand: 8240,
    trademark: 8482, copyright: 169, registered: 174, section: 167, degree: 176, plusminus: 177,
    mu: 181, florin: 4044,
    partialdiff: 8706, infinity: 8734, lessequal: 8804, greaterequal: 8805, notequal: 8800,
    approxequal: 8776, summation: 8721, product: 8719, radical: 8730, elementof: 8712,
    lozenge: 9674, club: 9827, diamond: 9830, heart: 9829, spade: 9824
  };
  for (const [k, v] of Object.entries(punct)) GLYPH[k] = String.fromCharCode(v);
  const latin = {
    Aacute: 193, aacute: 225, Abreve: 258, abreve: 259, Acircumflex: 194, acircumflex: 226,
    Adieresis: 196, adieresis: 228, Agrave: 192, agrave: 224, Amacron: 257, amacron: 258,
    Ae: 198, ae: 230, Aring: 197, aring: 229, Cacute: 262, cacute: 263, Caron: 282, caron: 283,
    Ccedilla: 199, ccedilla: 231, Ccircumflex: 264, ccircumflex: 265, Dcaron: 284, dcaron: 285,
    Eacute: 201, eacute: 233, Ecircumflex: 202, ecircumflex: 234, Edieresis: 204, edieresis: 236,
    Egrave: 200, egrave: 232, Emacron: 275, emacron: 276, Gbreve: 286, gbreve: 287, Hcircumflex: 292,
    hcircumflex: 293, Iacute: 205, iacute: 237, Icircumflex: 206, icircumflex: 238, Idieresis: 208,
    idieresis: 240, Igrave: 204, igrave: 236, Imacron: 277, imacron: 278, Lcaron: 302, lcaron: 303,
    Nacute: 324, nacute: 325, Ncaron: 322, ncaron: 323, Oacute: 211, oacute: 243, Ocircumflex: 212,
    ocircumflex: 244, Odieresis: 214, odieresis: 246, Ograve: 210, ograve: 242, Omacron: 363,
    omacron: 364, Oslash: 216, oslash: 248, Racute: 340, racute: 341, Rcaron: 350, rcaron: 351,
    Sacute: 218, sacute: 250, Scircumflex: 219, scircumflex: 251, Scedilla: 220, scedilla: 252,
    Tcaron: 356, tcaron: 357, Tcedilla: 230, tcedilla: 254, Uacute: 217, uacute: 249,
    Ucircumflex: 218, ucircumflex: 250, Udieresis: 220, udieresis: 252, Ugrave: 216, ugrave: 248,
    Umacron: 365, umacron: 366, Yacute: 221, yacute: 253, Ydieresis: 255, ydieresis: 255,
    Zacute: 378, zacute: 379, Zcaron: 380, zcaron: 381, Zdotaccent: 377, zdotaccent: 376,
    alpha: 945, beta: 946, gamma: 947, delta: 948, epsilon: 949, zeta: 950, eta: 951, theta: 952,
    iota: 953, kappa: 954, lambda: 955, mu: 956, nu: 957, xi: 958, omicron: 959, pi: 960,
    rho: 961, sigma: 963, sigma1: 962, tau: 964, upsilon: 965, phi: 966, chi: 967, psi: 968,
    omega: 969, Alpha: 913, Beta: 914, Gamma: 915, Delta: 916, Epsilon: 917, Zeta: 918, Eta: 919,
    Theta: 920, Iota: 921, Kappa: 922, Lambda: 923, Mu: 924, Nu: 925, Xi: 926, Pi: 928,
    Rho: 929, Sigma: 931, Tau: 932, Upsilon: 933, Phi: 934, Chi: 935, Psi: 936, Omega: 937
  };
  for (const [k, v] of Object.entries(latin)) GLYPH[k] = String.fromCharCode(v);
})();

function glyphChar(name) {
  return GLYPH[name] !== undefined ? GLYPH[name] : "";
}

/* Symbol font (base-14) subset: Greek letters by code point. */
const SYMBOL_GREEK_UP = "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ";
const SYMBOL_GREEK_LO = "αβγδεζηθικλμνξοπρσςτυφχψω";
function symbolChar(b) {
  if (b >= 0x41 && b <= 0x5a) return SYMBOL_GREEK_UP[b - 0x41];
  if (b >= 0x61 && b <= 0x7a) return SYMBOL_GREEK_LO[b - 0x61];
  if (b >= 0x20 && b < 0x80) return String.fromCharCode(b);
  return "";
}

function buildSingleMap(f) {
  const enc = dictGet(f, "Encoding");
  let base = "latin1";
  let diffs = null;
  const encName = strVal(enc);
  if (encName === "WinAnsiEncoding" || encName === "PDFDocEncoding") base = "cp1252";
  else if (encName === "MacRomanEncoding") base = "macroman";
  else if (isDict(enc)) {
    const bn = strVal(dictGet(enc, "BaseEncoding"));
    if (bn === "MacRomanEncoding") base = "macroman";
    else if (bn === "WinAnsiEncoding" || bn === "PDFDocEncoding") base = "cp1252";
    diffs = dictGet(enc, "Differences");
  }
  const map = new Map();
  for (let b = 0; b < 256; b++) map.set(b, charOf(base, b));
  if (Array.isArray(diffs)) {
    let i = 0;
    while (i < diffs.length) {
      const el = diffs[i];
      if (typeof el === "number") {
        let code = Math.round(el);
        i += 1;
        while (i < diffs.length) {
          const e2 = diffs[i];
          if (e2 !== null && typeof e2 === "object" && typeof e2.__name === "string") {
            map.set(code, glyphChar(e2.__name));
            code += 1; i += 1;
          } else if (Array.isArray(e2)) {
            for (const g of e2) {
              if (g !== null && typeof g === "object" && typeof g.__name === "string") {
                map.set(code, glyphChar(g.__name));
                code += 1;
              }
            }
            i += 1;
          } else break;
        }
      } else i += 1;
    }
  }
  return map;
}

// ToUnicode CMaps

function parseCMap(data) {
  const map = new Map();
  let codeSize = 0;
  // tokenize: <hex>, words, [ and ]
  const toks = [];
  let i = 0;
  while (i < data.length) {
    const c = data[i];
    if (c === "<") {
      if (data[i + 1] === "<") { i += 2; continue; }
      const e = data.indexOf(">", i);
      if (e === -1) break;
      toks.push({ h: data.slice(i + 1, e) });
      i = e + 1;
    } else if (c === "[" || c === "]") {
      toks.push({ br: c });
      i += 1;
    } else if (/[A-Za-z]/.test(c)) {
      let j = i;
      while (j < data.length && /[A-Za-z0-9]/.test(data[j])) j++;
      toks.push({ w: data.slice(i, j) });
      i = j;
    } else i += 1;
  }
  let t = 0;
  while (t < toks.length) {
    const tk = toks[t];
    if (tk.w === "beginbfchar") {
      while (t + 1 < toks.length && toks[t + 1].w !== "endbfchar") {
        t += 1;
        const a = toks[t], b = toks[t + 1];
        if (a && a.h !== undefined && b && b.h !== undefined) {
          const sz = hexSize(a.h);
          if (sz > codeSize) codeSize = sz;
          map.set(hexToInt(a.h), hexToChars(b.h));
          t += 1;
        }
      }
    } else if (tk.w === "beginbfrange") {
      while (t + 1 < toks.length && toks[t + 1].w !== "endbfrange") {
        t += 1;
        const a = toks[t];
        if (!a || a.h === undefined) continue;
        const b = toks[t + 1];
        t += 1;
        if (!b || b.h === undefined) continue;
        const lo = hexToInt(a.h);
        const hi = hexToInt(b.h);
        const sz = hexSize(a.h);
        if (sz > codeSize) codeSize = sz;
        if (hi - lo > 100000) continue; // corrupt guard
        const c2 = toks[t + 1];
        if (!c2) continue;
        if (c2.br === "[") {
          t += 1;
          let k = 0;
          while (t + 1 < toks.length && toks[t + 1].br !== "]") {
            t += 1;
            const h = toks[t];
            if (h && h.h !== undefined) {
              if (k <= hi - lo) map.set(lo + k, hexToChars(h.h));
              k += 1;
            }
          }
          t += 1; // past the ]
        } else if (c2.h !== undefined) {
          const dst = hexToChars(c2.h);
          if (dst.length === 1) {
            const cp = dst.codePointAt(0);
            for (let k = 0; lo + k <= hi; k++) {
              if (cp + k <= 0x10ffff) map.set(lo + k, String.fromCodePoint(cp + k));
            }
          } else {
            for (let k = 0; lo + k <= hi && k < dst.length; k++) map.set(lo + k, dst[k]);
          }
          t += 1;
        }
      }
    } else t += 1;
  }
  if (codeSize === 0) codeSize = map.size > 0 ? 1 : 2;
  return { map, codeSize };
}

// Content stream text operators

function tokenizeContent(s) {
  const toks = [];
  let i = 0;
  const n = s.length;
  function parseContentValue(pos) {
    let p = pos;
    while (p < n && (isWs(s[p]) || s[p] === "\f")) p++;
    if (p >= n) return { v: null, next: p };
    const c = s[p];
    if (c === "(") {
      let depth = 1;
      p += 1;
      const codes = [];
      while (p < n && depth > 0) {
        const cc = s[p];
        if (cc === "\\") {
          p += 1;
          const e = s[p];
          if (e === "n") codes.push(10);
          else if (e === "r") codes.push(13);
          else if (e === "t") codes.push(9);
          else if (e === "b") codes.push(8);
          else if (e === "f") codes.push(12);
          else if (e === "(") codes.push(40);
          else if (e === ")") codes.push(41);
          else if (e === "\\") codes.push(92);
          else if (e >= "0" && e <= "7") {
            let o = e;
            p += 1;
            while (o.length < 3 && p < n && s[p] >= "0" && s[p] <= "7") { o += s[p]; p += 1; }
            codes.push(parseInt(o, 8) & 0xff);
            // p already points at the first non-octal char (or end) — do NOT
            // consume it: in `de\002nition` the `n` after the escape is literal.
            continue;
          } else if (e === "\r") { p += 1; if (s[p] === "\n") p += 1; continue; }
          else if (e === "\n") { p += 1; continue; }
          else if (e !== undefined) codes.push(e.charCodeAt(0) & 0xff);
          p += 1;
          continue;
        }
        if (cc === "(") { depth += 1; codes.push(40); }
        else if (cc === ")") {
          depth -= 1;
          if (depth === 0) { p += 1; break; }
          codes.push(41);
        } else codes.push(cc.charCodeAt(0) & 0xff);
        p += 1;
      }
      let str = "";
      for (const b of codes) str += String.fromCharCode(b);
      return { v: { __str: str }, next: p };
    }
    if (c === "<" && s[p + 1] !== "<") {
      const e = s.indexOf(">", p);
      if (e === -1) return { v: null, next: p + 1 };
      return { v: { __str: hexToBytes(s.slice(p + 1, e)) }, next: e + 1 };
    }
    if (c === "[") {
      p += 1;
      const arr = [];
      for (;;) {
        let q = p;
        while (q < n && (isWs(s[q]) || s[q] === "\f")) q++;
        if (q >= n) break;
        if (s[q] === "]") return { v: arr, next: q + 1 };
        const r = parseContentValue(p);
        arr.push(r.v);
        if (r.next === p) { p = q + 1; continue; }
        p = r.next;
      }
      return { v: arr, next: p };
    }
    if (c === "/") {
      p += 1;
      let nm = "";
      while (p < n && !isNameDelim(s[p])) {
        if (s[p] === "#" && p + 2 < n) {
          const code = parseInt(s.slice(p + 1, p + 3), 16);
          nm += Number.isFinite(code) ? String.fromCharCode(code) : "";
          p += 3;
        } else { nm += s[p]; p += 1; }
      }
      return { v: { __name: nm }, next: p };
    }
    const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)/;
    const m = NUM.exec(s.slice(p, p + 24));
    if (m) return { v: parseFloat(m[0]), next: p + m[0].length };
    let q = p;
    while (q < n && !isNameDelim(s[q])) q++;
    const w = s.slice(p, q);
    return { v: w.length > 0 ? { __name: w } : null, next: q === p ? p + 1 : q };
  }
  while (i < n) {
    const c = s[i];
    if (isWs(c) || c === "\f") { i += 1; continue; }
    if (c === "%") { while (i < n && s[i] !== "\n" && s[i] !== "\r") i += 1; continue; }
    if (c === "<") {
      if (s[i + 1] === "<") { i += 2; continue; }
      const r = parseContentValue(i);
      toks.push(r.v);
      i = r.next;
      continue;
    }
    if (c === ">" || c === "]") { i += 1; continue; }
    const r = parseContentValue(i);
    toks.push(r.v);
    const ni = r.next;
    i = ni === i ? i + 1 : ni; // guarantee progress
  }
  return toks;
}

function decodeChars(font, bytes) {
  if (font.kind === "unicode") {
    const m = font.map;
    const cs = font.codeSize;
    let out = "";
    let miss = 0;
    if (cs === 1) {
      for (let i = 0; i < bytes.length; i++) {
        const ch = m.get(bytes.charCodeAt(i));
        if (ch !== undefined && ch !== "") out += ch;
        else miss += 1;
      }
    } else if (cs === 2) {
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        const v = (bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1);
        const ch = m.get(v);
        if (ch !== undefined && ch !== "") out += ch;
        else miss += 1;
      }
      if (bytes.length % 2 !== 0) miss += 1;
    } else {
      for (let i = 0; i + 3 < bytes.length; i += 4) {
        const v = (bytes.charCodeAt(i) << 24) | (bytes.charCodeAt(i + 1) << 16) | (bytes.charCodeAt(i + 2) << 8) | bytes.charCodeAt(i + 3);
        const ch = m.get(v);
        if (ch !== undefined && ch !== "") out += ch;
        else miss += 1;
      }
    }
    return { out, miss };
  }
  if (font.kind === "single") {
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      const ch = font.map.get(bytes.charCodeAt(i));
      if (ch !== undefined && ch !== "") out += ch;
    }
    return { out, miss: 0 };
  }
  return { out: "", miss: Math.max(1, Math.ceil(bytes.length / (font.codeSize || 2))) };
}

/**
 * Render one page's (concatenated) content stream to text.
 * `decoders`: Map<fontResourceName, fontDecoder>.
 * Returns the cleaned page text.
 */
function renderPage(content, decoders, warnings, pageNo) {
  const toks = tokenizeContent(content);
  let text = "";
  let posX = 0;
  let posY = 0;
  let leading = 0;
  let fontName = null;
  let fontSize = 12;
  let prevY = null;
  const ops = [];
  const fontWarned = new Set();
  let unmapped = 0;
  let skippedFont = false;

  function pushBreak() {
    const fs = fontSize > 0 ? fontSize : 12;
    if (prevY === null) return;
    const dy = prevY - posY; // positive when moving DOWN the page
    // Normal leading is ~1.2-1.5x the font size, so: a meaningful downward
    // jump (> 0.5x) is a new line; a large jump (> 1.8x) is a paragraph gap.
    if (dy > 0.5 * fs) text += dy > 1.8 * fs ? "\n\n" : "\n";
  }
  function showString(bytes) {
    let font = fontName !== null ? decoders.get(fontName) : undefined;
    if (font === undefined && fontName !== null && !fontWarned.has(fontName)) {
      fontWarned.add(fontName);
      warnings.push("page " + pageNo + ": font '/" + fontName + "' is not defined; its text was skipped");
    }
    if (font === undefined) return;
    if (font.kind === "cid-unknown") {
      if (!skippedFont) {
        skippedFont = true;
        warnings.push("page " + pageNo + ": font '/" + fontName + "' (" + (font.baseFont || "unknown") + ") has no ToUnicode map; its text was skipped");
      }
      return;
    }
    const r = decodeChars(font, bytes);
    if (r.miss > 0) unmapped += r.miss;
    pushBreak();
    text += r.out;
    prevY = posY;
  }

  // Known text operators: a name token is an OPERATOR only if it is one of
  // these; otherwise it is an operand (e.g. the font resource name in
  // `/F1 12 Tf`).
  const OPERATORS = new Set(["Tf", "Td", "TD", "Tm", "T*", "TL", "Tj", "'", '"', "TJ", "BT", "ET"]);

  for (const v of toks) {
    if (v === null) continue;
    if (typeof v === "number") { ops.push(v); if (ops.length > 8) ops.shift(); continue; }
    if (Array.isArray(v)) {
      // Array operand (e.g. TJ content) — dispatch on the following keyword.
      ops.push(v);
      if (ops.length > 8) ops.shift();
      continue;
    }
    if (v.__str !== undefined) {
      // String operand (shown by Tj / ' / " / TJ).
      ops.push(v);
      if (ops.length > 8) ops.shift();
      continue;
    }
    const name = v.__name !== undefined ? v.__name : null;
    if (name === null) continue;
    if (!OPERATORS.has(name)) {
      // Operand name (font resource name etc.).
      ops.push(v);
      if (ops.length > 8) ops.shift();
      continue;
    }
    switch (name) {
      case "Tf": {
        // operand order: `/F1 12 Tf` -> [name, size]
        const fn = ops.length >= 2 ? ops[ops.length - 2] : null;
        const size = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (typeof size === "number" && size > 0) fontSize = size;
        if (fn !== null && typeof fn === "object" && fn.__name !== undefined) fontName = fn.__name;
        ops.length = 0;
        break;
      }
      case "Td":
      case "TD": {
        const tx = ops.length >= 2 ? ops[ops.length - 2] : null;
        const ty = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (typeof tx === "number" && typeof ty === "number") {
          posX += tx;
          posY += ty;
          if (name === "TD") leading = -ty;
        }
        ops.length = 0;
        break;
      }
      case "Tm": {
        const e = ops.length >= 2 ? ops[ops.length - 2] : null;
        const f = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (typeof e === "number" && typeof f === "number") { posX = e; posY = f; }
        ops.length = 0;
        break;
      }
      case "T*": { posY -= leading; ops.length = 0; break; }
      case "TL": {
        const l = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (typeof l === "number") leading = l;
        ops.length = 0;
        break;
      }
      case "Tj": {
        const str = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (str !== null && typeof str === "object" && typeof str.__str === "string") showString(str.__str);
        ops.length = 0;
        break;
      }
      case "'": {
        posY -= leading;
        const str = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (str !== null && typeof str === "object" && typeof str.__str === "string") showString(str.__str);
        ops.length = 0;
        break;
      }
      case '"': {
        posY -= leading;
        const str = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (str !== null && typeof str === "object" && typeof str.__str === "string") showString(str.__str);
        ops.length = 0;
        break;
      }
      case "TJ": {
        const arr = ops.length >= 1 ? ops[ops.length - 1] : null;
        if (Array.isArray(arr)) {
          let pendingBreak = true;
          for (const el of arr) {
            if (el !== null && typeof el === "object" && typeof el.__str === "string") {
              if (pendingBreak) { pushBreak(); pendingBreak = false; }
              const r = (function () {
                let font = fontName !== null ? decoders.get(fontName) : undefined;
                if (font === undefined) return { out: "", miss: 0 };
                if (font.kind === "cid-unknown") {
                  if (!skippedFont) {
                    skippedFont = true;
                    warnings.push("page " + pageNo + ": font '/" + fontName + "' (" + (font.baseFont || "unknown") + ") has no ToUnicode map; its text was skipped");
                  }
                  return { out: "", miss: 0 };
                }
                return decodeChars(font, el.__str);
              })();
              if (r.miss > 0) unmapped += r.miss;
              text += r.out;
            } else if (typeof el === "number") {
              if (el < -100) text += " "; // kerning gap ≈ an inter-word space
            }
          }
          prevY = posY;
        }
        ops.length = 0;
        break;
      }
      case "BT": { ops.length = 0; break; }
      default: break;
    }
  }

  // cleanup: trailing line spaces, over-run newlines, duplicate spaces
  let out = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/ {2,}/g, " ")
    .replace(/^[ \t]+/gm, "")
    .replace(/[ \t]+$/gm, "")
    .trim();
  if (out === "" && unmapped > 0) {
    warnings.push("page " + pageNo + ": " + unmapped + " characters could not be mapped to Unicode");
  }
  return out;
}

// Document assembly

function buildFontDecoders(fonts, ctx, warnings, pageNo) {
  const decoders = new Map();
  if (!isDict(fonts)) return decoders;
  for (const [resName, fref] of Object.entries(fonts)) {
    const f = resolveRef(ctx, fref);
    if (!isDict(f)) continue;
    const d = { name: resName, baseFont: strVal(dictGet(f, "BaseFont")) || "" };
    // ToUnicode CMap (present on most modern fonts, including Type0/CID).
    const tu = resolveRef(ctx, dictGet(f, "ToUnicode"));
    if (isDict(tu) && tu.__stream !== undefined) {
      try {
        const cm = parseCMap(decodeStream(tu));
        if (cm.map.size > 0) {
          d.kind = "unicode";
          d.map = cm.map;
          d.codeSize = cm.codeSize;
          decoders.set(resName, d);
          continue;
        }
      } catch (err) {
        warnings.push("page " + pageNo + ": ToUnicode CMap of font '/" + resName + "' could not be parsed");
      }
    }
    const st = strVal(dictGet(f, "Subtype"));
    if (st === "Type0" || st === "CIDFontType0" || st === "CIDFontType2" || st === "CIDFontType0C" || st === "Type3") {
      d.kind = "cid-unknown";
      d.codeSize = 2;
    } else {
      d.kind = "single";
      d.map = d.baseFont === "Symbol"
        ? (function () { const m = new Map(); for (let b = 0; b < 256; b++) m.set(b, symbolChar(b)); return m; })()
        : d.baseFont === "ZapfDingbats"
          ? new Map()
          : buildSingleMap(f);
    }
    decoders.set(resName, d);
  }
  return decoders;
}

function collectPages(ctx, node, inheritedFonts, out, depth) {
  if (depth > 100 || !isDict(node)) return;
  if (ctx.pageNodes.has(node)) throw new PdfError("repeated PDF page tree node");
  ctx.pageNodes.add(node);
  const type = strVal(dictGet(node, "Type"));
  const resources = resolveRef(ctx, dictGet(node, "Resources"));
  const pageFonts = isDict(resources) ? resolveRef(ctx, dictGet(resources, "Font")) : null;
  const fonts = (isDict(pageFonts) ? pageFonts : null) !== null
    ? Object.assign({}, inheritedFonts, pageFonts)
    : inheritedFonts;
  if (type === "Page") {
    out.push({ node, fonts });
  } else if (Array.isArray(node.Kids)) {
    for (const k of node.Kids) {
      const kid = resolveRef(ctx, k);
      if (isDict(kid)) collectPages(ctx, kid, fonts, out, depth + 1);
    }
  }
}

/**
 * Extract text from PDF bytes.
 * @param {Uint8Array|Buffer} buf
 * @returns {{ text: string, pages: number, warnings: string[], truncated: boolean, noText: boolean }}
 * @throws {PdfError} when the input is not a usable PDF (not a PDF, encrypted,
 *         no pages, no catalog).
 */
export function extractPdfText(buf) {
  if (buf === null || buf === undefined || buf.length < 16) throw new PdfError("input is not a usable PDF file");
  if (buf.length > MAX_INPUT) throw new PdfError("PDF is too large (" + buf.length + " bytes; the limit is 15 MiB)");
  const s = Buffer.from(buf).toString("latin1");
  const hdr = s.indexOf("%PDF-");
  if (hdr === -1 || hdr > 1024) throw new PdfError("no PDF header found — not a PDF file");
  const ver = s.slice(hdr + 5, hdr + 8);
  if (ver < "1.1") throw new PdfError("unsupported PDF version " + ver);

  // Incremental updates can redefine an object. Keep the last occurrence.
  const table = new Map();
  const re = /\b(\d+)\s+0\s+obj\b/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const num = Number(m[1]);
    const bodyStart = re.lastIndex;
    let end = s.indexOf("endobj", bodyStart);
    if (end === -1) end = s.length; else end += 6;
    table.set(num, s.slice(bodyStart, Math.min(end, s.length)));
  }

  // Resolve objects lazily so xref and object streams retain their raw bytes.
  const memo = new Map();
  const ctx = {
    pageNodes: new Set(),
    get(num) {
      if (memo.has(num)) return memo.get(num);
      const body = table.get(num);
      let v = null;
      if (body !== undefined) {
        v = parseFirst(body, 0);
        if (isDict(v)) {
          // attach the stream (if any) to the dict
          const di = body.indexOf("<<");
          if (di !== -1) {
            // find the matching '>>' (depth scan)
            let depth = 0;
            let de = -1;
            for (let i = di; i + 1 < body.length; i++) {
              if (body[i] === "<" && body[i + 1] === "<") { depth += 1; i += 1; }
              else if (body[i] === ">" && body[i + 1] === ">") { depth -= 1; i += 1; if (depth === 0) { de = i + 1; break; } }
            }
            if (de !== -1) {
              const tail = body.slice(de, de + 32);
              const sm = /^\s*stream\r?\n/.exec(tail);
              if (sm) {
                const dataStart = de + sm[0].length;
                const lenRaw = dictGet(v, "Length");
                let len = numVal(lenRaw);
                if (len === null && lenRaw !== null && typeof lenRaw === "object" && typeof lenRaw.__ref === "number") {
                  const lo = table.get(lenRaw.__ref);
                  if (lo !== undefined) {
                    const lv = parseFirst(lo, 0);
                    if (typeof lv === "number") len = lv;
                  }
                }
                let dataEnd = NaN;
                if (len !== null && len > 0 && dataStart + len <= body.length) dataEnd = dataStart + len;
                if (!Number.isFinite(dataEnd)) {
                  const es = body.indexOf("endstream", dataStart);
                  if (es > dataStart) {
                    dataEnd = es;
                    if (body[dataEnd - 1] === "\n" || body[dataEnd - 1] === "\r") dataEnd -= 1;
                  }
                }
                if (Number.isFinite(dataEnd) && dataEnd > dataStart) v.__stream = body.slice(dataStart, dataEnd);
              }
            }
          }
        }
      }
      memo.set(num, v);
      return v;
    }
  };
  const resolve = (v) => resolveRef(ctx, v);

  // Read the xref stream or classic trailer.
  const sx = s.lastIndexOf("startxref");
  if (sx === -1) throw new PdfError("no startxref — corrupt or incomplete PDF");
  const xrefOff = Number.parseInt(s.slice(sx + 9).replace(/^\s+/, "").split(/\s/)[0] || "0", 10);
  let rootRef = null;
  let encrypted = false;
  const at = s.slice(xrefOff, xrefOff + 5);
  if (at.startsWith("xref")) {
    const tt = s.lastIndexOf("trailer", sx);
    if (tt !== -1) {
      const dv = parseFirst(s, s.indexOf("<<", tt));
      if (isDict(dv)) {
        rootRef = dictGet(dv, "Root");
        encrypted = dictGet(dv, "Encrypt") !== undefined;
      }
    }
  } else {
    const m2 = /^(\d+)\s+0\s+obj/.exec(s.slice(xrefOff, xrefOff + 40));
    if (m2) {
      const xobjNum = Number(m2[1]);
      const xobj = ctx.get(xobjNum);
      if (isDict(xobj)) {
        rootRef = dictGet(xobj, "Root");
        encrypted = dictGet(xobj, "Encrypt") !== undefined;
        // expand compressed object streams referenced by type-2 entries
        const W = dictGet(xobj, "W");
        const Size = numVal(dictGet(xobj, "Size"));
        const Index = dictGet(xobj, "Index");
        if (Array.isArray(W) && W.length === 3 && Size !== null) {
          let data;
          try { data = decodeStream(xobj); } catch (err) { data = xobj.__stream; }
          if (data !== undefined) {
            const w1 = numVal(W[0]), w2 = numVal(W[1]), w3 = numVal(W[2]);
            if (w1 !== null && w2 !== null && w3 !== null) {
              const entryLen = w1 + w2 + w3;
              const indexArr = Array.isArray(Index) && Index.length >= 2 ? Index : [0, Size];
              const readInt = (off, w) => {
                let v = 0;
                for (let i = 0; i < w; i++) v = v * 256 + (data.charCodeAt(off + i) || 0);
                return v;
              };
              let entryIdx = 0;
              const objstmNums = new Set();
              for (let r = 0; r + 1 < indexArr.length; r += 2) {
                const start = numVal(indexArr[r]);
                const count = numVal(indexArr[r + 1]);
                if (start === null || count === null) continue;
                for (let i = 0; i < count; i++, entryIdx++) {
                  const off = entryIdx * entryLen;
                  if (off + entryLen > data.length) break;
                  const type = readInt(off, w1);
                  const f2 = readInt(off + w1, w2);
                  if (type === 2) objstmNums.add(f2);
                }
              }
              for (const num of objstmNums) {
                const so = ctx.get(num);
                if (!isDict(so)) continue;
                const N = numVal(dictGet(so, "N"));
                const First = numVal(dictGet(so, "First"));
                if (N === null || First === null) continue;
                let d;
                try { d = decodeStream(so); } catch (err) { continue; }
                const ints = [];
                let p = 0;
                for (let i = 0; i < 2 * N; i++) {
                  while (p < d.length && !(d.charCodeAt(p) >= 48 && d.charCodeAt(p) <= 57)) p += 1;
                  let v = 0;
                  while (p < d.length && d.charCodeAt(p) >= 48 && d.charCodeAt(p) <= 57) {
                    v = v * 10 + (d.charCodeAt(p) - 48);
                    p += 1;
                  }
                  ints.push(v);
                }
                const bodies = d.slice(First);
                for (let i = 0; i < N; i++) {
                  const objNum = ints[2 * i];
                  const offA = ints[2 * i + 1];
                  const offB = i + 1 < N ? ints[2 * (i + 1) + 1] : bodies.length;
                  if (typeof objNum !== "number" || typeof offA !== "number") continue;
                  const a = Math.min(offA, bodies.length);
                  const b = Math.min(offB, bodies.length);
                  if (b > a) table.set(objNum, bodies.slice(a, b).trim());
                }
              }
            }
          }
        }
      }
    }
  }

  if (encrypted) throw new PdfError("this PDF is encrypted; encrypted PDFs are not supported");
  if (rootRef === null || rootRef === undefined) throw new PdfError("could not find the document catalog (/Root)");

  const root = resolve(rootRef);
  if (!isDict(root)) throw new PdfError("could not read the document catalog");
  const pagesNode = resolve(dictGet(root, "Pages"));
  if (!isDict(pagesNode)) throw new PdfError("could not read the page tree");
  const pages = [];
  collectPages(ctx, pagesNode, {}, pages, 0);
  if (pages.length === 0) throw new PdfError("no pages found in this PDF");

  const warnings = [];
  const pageTexts = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const decoders = buildFontDecoders(page.fonts, ctx, warnings, i + 1);
    const contents = resolve(dictGet(page.node, "Contents"));
    const arr = Array.isArray(contents) ? contents : (contents !== undefined && contents !== null ? [contents] : []);
    const parts = [];
    for (const c of arr) {
      const co = resolve(c);
      if (!isDict(co) || co.__stream === undefined) continue;
      try {
        const data = decodeStream(co);
        if (typeof data === "string" && data.length > 0) parts.push(data);
      } catch (err) {
        warnings.push("page " + (i + 1) + ": a content stream could not be decoded (" + (err && err.message ? err.message : "decode error") + ")");
      }
    }
    if (parts.length === 0) {
      pageTexts.push("");
      warnings.push("page " + (i + 1) + ": no extractable content (image-only or empty page?)");
      continue;
    }
    pageTexts.push(renderPage(parts.join(" "), decoders, warnings, i + 1));
  }

  let text = pageTexts
    .map((t, i) => "=== Page " + (i + 1) + " ===\n" + (t !== "" ? t : "(no text)"))
    .join("\n\n");
  let truncated = false;
  if (text.length > MAX_OUTPUT) {
    text = text.slice(0, MAX_OUTPUT) + "\n…[truncated: extracted text exceeds 512 KiB]…\n";
    truncated = true;
  }
  const noText = pageTexts.every((t) => t.trim() === "");
  return { text, pages: pages.length, warnings, truncated, noText };
}