import { openSync, type Font } from "fontkit";
import { resolve } from "node:path";
import PDFDocument from "pdfkit";
import type { LessonDocument, Run } from "./document";

/**
 * A lesson document as a PDF (A4). Noto Serif is embedded (Vietnamese and IPA included); the few symbols it lacks
 * (→ ↔ ⚠ ✓ ✗) are drawn with DejaVu Sans, and the colour emoji ✅ ❌ become ✓ ✗. See assets/fonts/README.md.
 */
const FONT_DIR = process.env["FONT_DIR"] ?? resolve(process.cwd(), "assets/fonts");
const FILES = {
  regular: "NotoSerif-Regular.ttf",
  bold: "NotoSerif-Bold.ttf",
  italic: "NotoSerif-Italic.ttf",
  symbols: "DejaVuSans.ttf",
};
const MARGIN = 56;
const STEP = 24;
const SIZE = { body: 11, title: 18, heading: 13.5, small: 9 };
// Every document's text is black, the owner's choice (2026-12-05); only translations and Analysis Mode keep colours.
const INK = "#000000";
const MUTED = INK;

let coverage: Font | null = null;
/** Whether Noto Serif has a character (its regular, bold and italic cover the same ones). */
const hasGlyph = (char: string) => {
  coverage ??= openSync(resolve(FONT_DIR, FILES.regular)) as Font;
  return coverage.hasGlyphForCodePoint(char.codePointAt(0) ?? 0);
};

/** A run cut where the font changes: Noto Serif for text, DejaVu Sans for the symbols it lacks. */
function pieces(r: Run): { text: string; symbols: boolean }[] {
  const t = r.text.replace(/✅/g, "✓").replace(/❌/g, "✗").replace(/️/g, "");
  const out: { text: string; symbols: boolean }[] = [];
  for (const char of t) {
    const symbols = !hasGlyph(char) && !/\s/.test(char);
    const last = out.at(-1);
    if (last && last.symbols === symbols) last.text += char;
    else out.push({ text: char, symbols });
  }
  return out;
}

export function toPdf(doc: LessonDocument): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    bufferPages: true,
    info: { Title: doc.title, Creator: "English Skills" },
  });
  for (const [name, file] of Object.entries(FILES)) pdf.registerFont(name, resolve(FONT_DIR, file));
  const chunks: Buffer[] = [];
  pdf.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((ok, fail) => {
    pdf.on("end", () => ok(Buffer.concat(chunks)));
    pdf.on("error", fail);
  });

  const width = pdf.page.width - MARGIN * 2;
  /** Writes runs as one flowing paragraph from (x, y) within `w`. */
  const write = (runs: Run[], x: number, y: number | undefined, w: number, size = SIZE.body) => {
    const parts = runs.flatMap((r) => pieces(r).map((p) => ({ ...p, run: r })));
    if (!parts.length) return;
    parts.forEach((p, i) => {
      const font = p.symbols ? "symbols" : p.run.bold ? "bold" : p.run.italic ? "italic" : "regular";
      pdf
        .font(font)
        .fontSize(size)
        .fillColor(p.run.color ? `#${p.run.color}` : p.run.muted ? MUTED : INK);
      const continued = i < parts.length - 1;
      if (i === 0) pdf.text(p.text, x, y, { width: w, continued, lineGap: 2 });
      else pdf.text(p.text, { continued, lineGap: 2 });
    });
  };
  /**
   * A marked paragraph (Analysis Mode), laid out word by word: each piece is measured, lines wrap by hand, and a
   * part's colour is painted behind its words before they're written. Letters and labels are small and raised.
   */
  const flow = (runs: Run[], size = SIZE.body, left = MARGIN) => {
    const right = MARGIN + width;
    const line = size * 1.95;
    let x = left;
    let y = pdf.y + 4;
    const newLine = () => {
      x = left;
      y += line;
      if (y + line > pdf.page.height - MARGIN) {
        pdf.addPage();
        y = MARGIN;
      }
    };
    // Every piece measured first; pieces with no space between them (a letter and its word) wrap together.
    const items = runs.flatMap((r) =>
      (r.text.match(/\s+|\S+/g) ?? []).flatMap((token) =>
        pieces({ ...r, text: token }).map((p) => {
          const font = p.symbols ? "symbols" : r.bold ? "bold" : r.italic ? "italic" : "regular";
          const own = r.sup ? size * 0.62 : size;
          return { text: p.text, run: r, font, own, w: pdf.font(font).fontSize(own).widthOfString(p.text) };
        })
      )
    );
    const isSpace = (t: string) => /^\s+$/.test(t);
    items.forEach((item, i) => {
      if (isSpace(item.text)) {
        if (x === left) return;
        if (x + item.w > right) return newLine();
      } else if (i === 0 || isSpace(items[i - 1]?.text ?? " ")) {
        let unit = 0;
        for (let j = i; j < items.length && !isSpace(items[j]?.text ?? " "); j++) unit += items[j]?.w ?? 0;
        if (x + unit > right && x > left) newLine();
      }
      const r = item.run;
      if (r.shade) pdf.rect(x, y - 2, item.w, size + 5).fill(`#${r.shade}`);
      pdf
        .font(item.font)
        .fontSize(item.own)
        .fillColor(r.color ? `#${r.color}` : r.muted ? MUTED : INK)
        .text(item.text, x, r.sup ? y - size * 0.25 : y, { lineBreak: false });
      x += item.w;
    });
    pdf.x = left;
    pdf.y = y + line;
  };
  /** Room for a few lines, or a new page: a heading never sits alone at the bottom. */
  const room = (height: number) => {
    if (pdf.y + height > pdf.page.height - MARGIN) pdf.addPage();
  };

  for (const b of doc.blocks) {
    switch (b.type) {
      case "pageBreak":
        pdf.addPage();
        break;
      case "title":
        write([{ text: b.text, bold: true }], MARGIN, undefined, width, SIZE.title);
        pdf.moveDown(0.3);
        break;
      case "subtitle":
        write([{ text: b.text, italic: true, muted: true }], MARGIN, undefined, width);
        pdf.moveDown(0.8);
        break;
      case "heading":
        room(80);
        pdf.moveDown(0.6);
        write([{ text: b.text, bold: true }], MARGIN, undefined, width, SIZE.heading);
        pdf.moveDown(0.4);
        break;
      case "subheading":
        room(60);
        pdf.moveDown(0.3);
        pdf.font("bold").fontSize(SIZE.body).fillColor(INK);
        pdf.text(b.text, MARGIN, undefined, { width, align: "center" });
        pdf.moveDown(0.4);
        break;
      case "paragraph": {
        const left = MARGIN + (b.indent ?? 0) * STEP;
        if (b.label !== undefined) {
          room(30);
          const y = pdf.y;
          pdf.font("bold").fontSize(SIZE.body).fillColor(INK);
          pdf.text(b.label, left, y, { width: STEP + 8, lineBreak: false });
          write(b.runs, left + STEP + 8, y, width - (left - MARGIN) - STEP - 8);
        } else {
          write(b.runs, left, undefined, width - (left - MARGIN));
        }
        pdf.moveDown(b.indent ? 0.25 : 0.4);
        break;
      }
      case "marked":
        room(40);
        if (b.label !== undefined) {
          // The label hangs on the left, as a paragraph's does; the coloured text flows beside it.
          const top = pdf.y;
          pdf.font("bold").fontSize(SIZE.body).fillColor(INK);
          if (b.label) pdf.text(b.label, MARGIN, top + 4, { width: STEP + 8, lineBreak: false });
          pdf.y = top;
          flow(b.runs, SIZE.body, MARGIN + STEP + 8);
        } else {
          flow(b.runs);
        }
        pdf.moveDown(0.2);
        break;
      case "box": {
        room(30);
        const left = MARGIN + STEP;
        const top = pdf.y;
        const page = pdf.bufferedPageRange().count;
        pdf.y += 6;
        for (const line of b.lines) {
          const y = pdf.y;
          if (line.label) {
            pdf.font("bold").fontSize(SIZE.body).fillColor(INK);
            pdf.text(line.label, left + 8, y, { width: STEP, lineBreak: false });
          }
          write(
            line.runs,
            left + 8 + (line.label ? STEP + 4 : 0),
            y,
            width - STEP * 2 - 16 - (line.label ? STEP + 4 : 0)
          );
          pdf.moveDown(0.2);
        }
        pdf.y += 4;
        // The frame, when the box stayed on one page.
        if (pdf.bufferedPageRange().count === page) {
          pdf
            .lineWidth(0.6)
            .strokeColor("#999999")
            .rect(left, top, width - STEP * 2, pdf.y - top)
            .stroke();
        }
        pdf.y += 8;
        break;
      }
    }
  }

  // Page numbers, at the foot of every page.
  const { start, count } = pdf.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    pdf.switchToPage(i);
    const bottom = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    pdf.font("regular").fontSize(SIZE.small).fillColor(MUTED);
    pdf.text(`Page ${i + 1} of ${count}`, MARGIN, pdf.page.height - MARGIN / 2 - 6, { width, align: "center" });
    pdf.page.margins.bottom = bottom;
  }
  pdf.end();
  return done;
}
