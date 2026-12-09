// Build the manuscript (paper/main_part{1,2,3}.md) and the Supplementary Material (paper/supp.md) as .docx.
// Tables marked ::table are read verbatim from outputs/analysis_final/paper_tables.md (generated from the CSVs),
// so no number in a results table is typed by hand.
//   node paper/build_docx.js  (run from the repository root)
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  HeadingLevel, BorderStyle, ShadingType, PageOrientation, Footer, Header, PageNumber, LevelFormat,
  PageBreak, VerticalAlign, TableLayoutType,
} = require("docx");

const ROOT = process.cwd();
// inside the released repository the outputs live under results/
const R = p => { const a = path.join(ROOT, p); if (fs.existsSync(a)) return a; const b = path.join(ROOT, p.replace(/^outputs\//, "results/")); if (fs.existsSync(b)) return b; throw new Error("missing " + p); };
const FONT = "Times New Roman";
const BODY = 21;          // half-points: 10.5 pt
const SMALL = 17;         // 8.5 pt
const TAB_PT = 15;        // 7.5 pt table text (portrait)
const TAB_PT_L = 14;      // 7 pt table text (landscape)
const A4 = { w: 11906, h: 16838 };
const MARGIN = 1134;      // 2 cm
const TEXT_W = A4.w - 2 * MARGIN;          // portrait text width (DXA)
const TEXT_W_L = A4.h - 2 * MARGIN;        // landscape text width

const TITLE = "What Profile-Based LLM Synthetic Consumers Can and Cannot Replicate: Evidence from a 30-Country Content Survey";
const RUNNING = "Profile-based synthetic consumers and a 30-country survey";

// ---------- sources ----------
const refs = JSON.parse(fs.readFileSync(path.join(ROOT, "paper/refs.json"), "utf8"));
const ptables = parsePaperTables(fs.readFileSync(R("outputs/analysis_final/paper_tables.md"), "utf8"));

function parsePaperTables(text) {
  const out = [];
  let cur = null;
  for (const line of text.split("\n")) {
    const h = line.match(/^## Table: (.*)$/);
    if (h) { cur = { title: h[1].trim(), tables: [] }; out.push(cur); continue; }
    if (!cur) continue;
    if (line.startsWith("|")) {
      const last = cur.tables[cur.tables.length - 1];
      if (!last || last.closed) cur.tables.push({ lines: [line], closed: false });
      else last.lines.push(line);
    } else if (cur.tables.length) cur.tables[cur.tables.length - 1].closed = true;
  }
  return out;
}

function findTable(key) {
  let idx = 0;
  const m = key.match(/^(.*)#(\d+)$/);
  if (m) { key = m[1]; idx = +m[2]; }
  let k = key.trim().toLowerCase();
  let hits;
  if (k.startsWith("table: ")) { k = k.slice(7); hits = ptables.filter(t => t.title.toLowerCase() === k); }
  else {
    hits = ptables.filter(t => t.title.toLowerCase() === k);
    if (!hits.length) hits = ptables.filter(t => t.title.toLowerCase().includes(k));
  }
  if (hits.length !== 1) throw new Error(`table key "${key}" matched ${hits.length} tables`);
  const t = hits[0].tables[idx];
  if (!t) throw new Error(`table key "${key}" has no table #${idx}`);
  return t.lines;
}

function splitRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
}
function parseMdTable(lines) {
  const rows = lines.filter(l => l.trim().startsWith("|")).map(splitRow);
  const head = rows[0];
  const body = rows.slice(1).filter(r => !r.every(c => /^:?-{2,}:?$/.test(c)));
  return { head, body };
}

// ---------- inline formatting ----------
let order = [], num = {};
// ---------- citations: numbered in order of first appearance ----------

function collectCitations(md) {
  order = [];
  for (const m of md.matchAll(/\[(@[^\]]+)\]/g)) {
  for (const k of m[1].split(";").map(s => s.trim().replace(/^@/, ""))) {
    if (!refs[k]) throw new Error("unknown reference " + k);
    if (!order.includes(k)) order.push(k);
  }
  }
  num = Object.fromEntries(order.map((k, i) => [k, i + 1]));
}

function citeText(inner) {
  const ns = inner.split(";").map(s => num[s.trim().replace(/^@/, "")]).sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < ns.length; i++) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    parts.push(j - i >= 2 ? `${ns[i]}–${ns[j]}` : (j > i ? `${ns[i]}, ${ns[j]}` : `${ns[i]}`));
    i = j;
  }
  return "[" + parts.join(", ") + "]";
}


function runs(text, base = {}) {
  text = text.replace(/\[(@[^\]]+)\]/g, (_, inner) => citeText(inner));
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, size: BODY, ...base }));
    const s = m[0];
    if (s.startsWith("**")) out.push(new TextRun({ text: s.slice(2, -2), bold: true, font: FONT, size: BODY, ...base }));
    else if (s.startsWith("`")) out.push(new TextRun({ text: s.slice(1, -1), font: "Consolas", size: (base.size || BODY) - 2, ...base, }));
    else out.push(new TextRun({ text: s.slice(1, -1), italics: true, font: FONT, size: BODY, ...base }));
    last = m.index + s.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT, size: BODY, ...base }));
  return out;
}

const P = (children, opt = {}) => new Paragraph({ children, spacing: { after: 120, line: 276 }, alignment: AlignmentType.JUSTIFIED, ...opt });

// ---------- tables ----------
function minus(s) {
  s = s.replace(/(^|[\s(\[\/])[-+−](0\.0+)(?![\d])/g, "$1$2");   // a rounded zero carries no sign
  return s.replace(/(^|[\s(\[\/])-(?=\d)/g, "$1−");
}
const CHAR = { 15: 78, 14: 73 };        // DXA per character at 7.5 / 7 pt (Times), headers bold
function tableWidths(head, body, width, size) {
  const c = CHAR[size], pad = 110;
  const word = t => Math.max(1, ...String(t).split(/[ \t\n]+/).map(w => w.length));
  const minW = head.map((h, j) => Math.max(word(h) * c * 1.08, ...body.map(r => word(r[j] ?? "") * c)) + pad);
  const natW = head.map((h, j) => Math.max(Math.min(h.length, 28) * c * 1.08, ...body.map(r => Math.min(String(r[j] ?? "").length, 70) * c)) + pad);
  const sMin = minW.reduce((a, b) => a + b, 0), sNat = natW.reduce((a, b) => a + b, 0);
  let w;
  if (sNat <= width) w = natW.map(x => x * width / sNat);
  else if (sMin <= width) { const extra = width - sMin, room = natW.map((x, j) => x - minW[j]); const tr = room.reduce((a, b) => a + b, 0);
    w = minW.map((x, j) => x + extra * room[j] / tr); }
  else return null;
  w = w.map(Math.floor); w[w.indexOf(Math.max(...w))] += width - w.reduce((a, b) => a + b, 0);
  return w;
}
// model names never break across lines inside table cells
const NOBREAK = ["Gemini 3.1 Pro", "Claude Sonnet 5", "GPT-5.5"];
const nb = t => NOBREAK.reduce((x, n) => x.split(n).join(n.replace(/ /g, "\u00a0")), t);
function prepTable(head, body) {
  // a reported p of 0 is a bound: bootstrap/Monte Carlo p < 0.001 unadjusted; Holm-adjusted bootstrap p < 0.01
  // (5,000 resamples resolve 0.0004, times 24 contrasts)
  const pIdx = head.map(h => /^p\b|^p \(/i.test(h));
  const holm = head.map(h => /holm/i.test(h));
  return body.map(r => r.map((c, j) => nb(minus((pIdx[j] && c === "0.000") ? (holm[j] ? "<0.01" : "<0.001") : c))));
}
function needsLandscape(head, body) {
  return tableWidths(head, prepTable(head, body), TEXT_W, TAB_PT) === null;
}
function makeTable(head, body, landscape) {
  const width = landscape ? TEXT_W_L : TEXT_W;
  let size = landscape ? TAB_PT_L : TAB_PT;
  body = prepTable(head, body);
  let widths = tableWidths(head, body, width, size);
  if (!widths) { const n = head.length; widths = head.map(() => Math.floor(width / n)); widths[0] += width - widths.reduce((a, b) => a + b, 0); }
  const border = { style: BorderStyle.SINGLE, size: 2, color: "999999" };
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const cell = (txt, j, isHead, lastRow) => new TableCell({
    width: { size: widths[j], type: WidthType.DXA },
    margins: { top: 30, bottom: 30, left: 50, right: 50 },
    verticalAlign: VerticalAlign.CENTER,
    shading: isHead ? { fill: "E8E8E8", type: ShadingType.CLEAR, color: "auto" } : undefined,
    borders: { top: isHead ? border : none, bottom: (isHead || lastRow) ? border : { style: BorderStyle.SINGLE, size: 1, color: "DDDDDD" }, left: none, right: none },
    children: [new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 0, line: 240 },
      children: runs(txt, { size, bold: isHead || undefined }) })],
  });
  const rows = [new TableRow({ tableHeader: true, children: head.map((h, j) => cell(minus(h), j, true, false)) })];
  body.forEach((r, i) => rows.push(new TableRow({ cantSplit: true, children: head.map((_, j) => cell(r[j] ?? "", j, false, i === body.length - 1)) })));
  return new Table({ width: { size: width, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, rows });
}
function caption(text, isTable) {
  const m = text.match(/^((?:Table|Figure) [A-Z]?\d+(?:[a-z]|-\d+)?\.)\s*(.*)$/);
  const kids = m ? [new TextRun({ text: m[1] + " ", bold: true, font: FONT, size: SMALL + 1 }), ...runs(m[2], { size: SMALL + 1 })]
    : runs(text, { size: SMALL + 1 });
  return new Paragraph({ children: kids, keepNext: isTable, spacing: { before: isTable ? 160 : 60, after: isTable ? 80 : 200, line: 252 }, alignment: AlignmentType.LEFT });
}
function note(text) {
  return new Paragraph({ children: runs(text, { size: SMALL - 1, italics: false, color: "333333" }), spacing: { before: 60, after: 200, line: 240 } });
}

// ---------- figures ----------
function pngSize(buf) { return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; }
function figure(file, widthCm, cap) {
  const buf = fs.readFileSync(R(file));
  const { w, h } = pngSize(buf);
  let wpx = Math.round(widthCm / 2.54 * 96);
  const maxw = Math.round(TEXT_W / 1440 * 96);
  wpx = Math.min(wpx, maxw);
  let hpx = Math.round(wpx * h / w);
  const maxh = Math.round(22 / 2.54 * 96);
  if (hpx > maxh) { hpx = maxh; wpx = Math.round(hpx * w / h); }
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 160, after: 60 },
      children: [new ImageRun({ type: "png", data: buf, transformation: { width: wpx, height: hpx },
        altText: { title: cap.split(".")[0], description: cap, name: path.basename(file) } })] }),
    caption(cap, false),
  ];
}

// ---------- one document ----------
function build(cfg) {
const md = cfg.files.map(f => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n\n");
collectCitations(md);
// ---------- parse the manuscript into sections ----------
const sections = [];
const numberingRefs = [];
let cur = [];
let curLand = false;
function flush(land) {
  if (cur.length) sections.push({ landscape: curLand, children: cur });
  cur = []; curLand = land;
}
function pushBlock(blocks, landscape) {
  if (landscape !== curLand) flush(landscape);
  cur.push(...blocks);
}

// title page
const tpBlocks = [
  ...(cfg.kind === "supp" ? [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 400, after: 120 },
    children: [new TextRun({ text: "Supplementary Material", bold: true, font: FONT, size: 26 })] })] : []),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: cfg.kind === "supp" ? 120 : 600, after: 300, line: 320 },
    children: [new TextRun({ text: TITLE, bold: true, font: FONT, size: cfg.kind === "supp" ? 24 : 30 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [
    new TextRun({ text: "Seungkook Baek", font: FONT, size: 23 }), new TextRun({ text: "1", superScript: true, font: FONT, size: 23 }),
    new TextRun({ text: " and Hyung-jin Kim", font: FONT, size: 23 }), new TextRun({ text: "2,*", superScript: true, font: FONT, size: 23 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 }, children: [
    new TextRun({ text: "1", superScript: true, font: FONT, size: SMALL + 1 }), new TextRun({ text: "Intellicia, Seoul, Republic of Korea (sk.baek@intellicia.co)", font: FONT, size: SMALL + 1 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 }, children: [
    new TextRun({ text: "2", superScript: true, font: FONT, size: SMALL + 1 }), new TextRun({ text: "Myongji University, Seoul, Republic of Korea", font: FONT, size: SMALL + 1 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 360 }, children: [
    new TextRun({ text: "*Corresponding author", font: FONT, size: SMALL + 1 })] }),
];
pushBlock(tpBlocks, false);

const lines = md.split("\n");
let i = 0;
let para = [];
function endPara() {
  if (para.length) { cur.push(P(runs(para.join(" ")))); para = []; }
}
while (i < lines.length) {
  const line = lines[i];
  const t = line.trim();
  if (!t) { endPara(); i++; continue; }
  if (t === "::abstract") {
    endPara();
    const body = [];
    i++;
    while (lines[i].trim() !== "::end") body.push(lines[i++]);
    i++;
    pushBlock([
      new Paragraph({ spacing: { before: 120, after: 80 }, children: [new TextRun({ text: "Abstract", bold: true, font: FONT, size: BODY + 1 })] }),
      new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 160, line: 264 }, indent: { left: 360, right: 360 }, children: runs(body.join(" "), { size: BODY - 1 }) }),
    ], false);
    continue;
  }
  if (t.startsWith("::keywords")) {
    endPara();
    pushBlock([new Paragraph({ indent: { left: 360, right: 360 }, spacing: { after: 240 }, children: [
      new TextRun({ text: "Keywords: ", bold: true, font: FONT, size: BODY - 1 }), ...runs(t.replace("::keywords", "").trim(), { size: BODY - 1 })] }),
      new Paragraph({ children: [new PageBreak()] })], false);
    i++; continue;
  }
  if (t === "::pagebreak") { endPara(); pushBlock([new Paragraph({ children: [new PageBreak()] })], curLand); i++; continue; }
  if (t === "::declarations") {
    endPara();
    i++;
    const blocks = [new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 300, after: 120 }, children: [new TextRun({ text: "Declarations", font: FONT, bold: true, size: 25, color: "000000" })] })];
    while (lines[i].trim() !== "::end") { if (lines[i].trim()) blocks.push(P(runs(lines[i].trim(), { size: BODY - 1 }))); i++; }
    i++;
    pushBlock(blocks, false);
    continue;
  }
  if (t === "::references") {
    endPara();
    const blocks = [new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 300, after: 120 }, children: [new TextRun({ text: "References", font: FONT, bold: true, size: 25, color: "000000" })] })];
    order.forEach((k, n) => blocks.push(new Paragraph({ spacing: { after: 60, line: 252 }, indent: { left: 440, hanging: 440 },
      children: [new TextRun({ text: `[${n + 1}]\t`, font: FONT, size: SMALL + 1 }), ...runs(refs[k], { size: SMALL + 1 })],
      tabStops: [{ type: "left", position: 440 }] })));
    pushBlock(blocks, false);
    i++; continue;
  }
  if (t.startsWith("::figure")) {
    endPara();
    const fp = t.replace("::figure", "").split("|").map(s => s.trim());
    pushBlock(figure(fp[0], parseFloat(fp[1]), fp.slice(2).join(" | ")), false);
    i++; continue;
  }
  if (t.startsWith("::tablemd") || t.startsWith("::table ") || t.startsWith("::tablefile")) {
    endPara();
    const parts = t.split("|").map(s => s.trim());
    const head0 = parts[0];
    const cap = parts[1];
    const opts = parts.slice(2);
    const inc = opts.find(o => o.startsWith("include="));
    const exc = opts.find(o => o.startsWith("exclude="));
    let tlines;
    if (head0.startsWith("::tablemd")) {
      tlines = []; i++;
      while (lines[i].trim() !== "::end") tlines.push(lines[i++]);
    } else if (head0.startsWith("::tablefile")) {
      tlines = fs.readFileSync(R(head0.replace("::tablefile", "").trim()), "utf8").split("\n");
    } else {
      tlines = findTable(head0.replace("::table", "").trim());
    }
    i++;
    let { head, body } = parseMdTable(tlines);
    if (inc) { const re = new RegExp(inc.slice(8)); body = body.filter(r => re.test(r.join(" | "))); }
    if (exc) { const re = new RegExp(exc.slice(8)); body = body.filter(r => !re.test(r.join(" | "))); }
    const landscape = opts.includes("landscape") || needsLandscape(head, body);
    const blocks = [caption(cap, true), makeTable(head, body, landscape)];
    // notes directly after the table directive
    while (i < lines.length && lines[i].trim().startsWith("::note")) { blocks.push(note(lines[i].trim().replace("::note", "").trim())); i++; }
    if (!lines[i - 1].trim().startsWith("::note")) blocks.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
    pushBlock(blocks, landscape);
    continue;
  }
  if (t.startsWith("::note")) { endPara(); pushBlock([note(t.replace("::note", "").trim())], curLand); i++; continue; }
  const h = t.match(/^(#{1,3}) (.*)$/);
  if (h) {
    endPara();
    const lvl = h[1].length;
    const isApp = /^Appendix/.test(h[2]) || (cfg.kind === "supp" && /^S[2-9]\./.test(h[2]));
    const blocks = [];
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    const nextLand = j < lines.length && /^::table/.test(lines[j].trim()) && /\|\s*landscape\s*$/.test(lines[j].trim());
    const freshSection = (nextLand && !curLand) || (curLand && !nextLand) || cur.length === 0;
    if (lvl === 1 && isApp && !/^Appendix A/.test(h[2]) && !freshSection) blocks.push(new Paragraph({ children: [new PageBreak()] }));
    blocks.push(new Paragraph({
      heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][lvl - 1],
      keepNext: true, spacing: { before: lvl === 1 ? 320 : 220, after: 100 },
      children: [new TextRun({ text: h[2], font: FONT, bold: true, italics: lvl === 3, size: [25, 22, 21][lvl - 1], color: "000000" })],
    }));
    pushBlock(blocks, nextLand);
    i++; continue;
  }
  if (/^- /.test(t)) {
    endPara();
    const items = [];
    while (i < lines.length && /^- /.test(lines[i].trim())) items.push(lines[i++].trim().slice(2));
    pushBlock(items.map(it => new Paragraph({ numbering: { reference: "bullets", level: 0 }, spacing: { after: 60, line: 276 }, alignment: AlignmentType.JUSTIFIED, children: runs(it) })), false);
    continue;
  }
  if (/^\d+\. /.test(t)) {
    endPara();
    const items = [];
    while (i < lines.length && /^\d+\. /.test(lines[i].trim())) items.push(lines[i++].trim().replace(/^\d+\. /, ""));
    const ref = "num" + (sections.length * 1000 + cur.length);
    numberingRefs.push(ref);
    pushBlock(items.map(it => new Paragraph({ numbering: { reference: ref, level: 0 }, spacing: { after: 60, line: 276 }, alignment: AlignmentType.JUSTIFIED, children: runs(it) })), false);
    continue;
  }
  if (curLand) flush(false);
  para.push(t);
  i++;
}
endPara();
flush(false);

// ---------- assemble ----------
const pageProps = land => ({
  page: {
    size: { width: A4.w, height: A4.h, orientation: land ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
    margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN, header: 567, footer: 567 },
  },
});
const header = new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [
  new TextRun({ text: RUNNING, font: FONT, size: 15, color: "777777", italics: true })] })] });
const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
  new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 17 })] })] });
const doc = new Document({
  creator: "Seungkook Baek; Hyung-jin Kim",
  title: TITLE,
  description: cfg.kind === "supp" ? "Supplementary Material" : "Manuscript for the Journal of Information Technology Services",
  styles: {
    default: { document: { run: { font: FONT, size: BODY } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 25, bold: true, color: "000000" }, paragraph: { spacing: { before: 320, after: 100 }, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 22, bold: true, color: "000000" }, paragraph: { spacing: { before: 220, after: 100 }, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: FONT, size: 21, bold: true, italics: true, color: "000000" }, paragraph: { spacing: { before: 200, after: 80 }, outlineLevel: 2 } },
    ],
  },
  numbering: { config: [
    { reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "\u2022", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
    ...numberingRefs.map(r => ({ reference: r, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] })),
  ] },
  sections: sections.map(sct => ({ properties: pageProps(sct.landscape), headers: { default: header }, footers: { default: footer }, children: sct.children })),
});
const out = path.join(ROOT, cfg.out);
return Packer.toBuffer(doc).then(b => { fs.writeFileSync(out, b); console.log("wrote", out, b.length, "bytes;", sections.length, "sections;", order.length, "references"); });
}

(async () => {
  await build({ kind: "main", files: ["paper/main_part1.md", "paper/main_part2.md", "paper/main_part3.md"], out: "paper/Baek_Kim_JITS_manuscript.docx" });
  await build({ kind: "supp", files: ["paper/supp.md"], out: "paper/Baek_Kim_JITS_supplementary.docx" });
})();
