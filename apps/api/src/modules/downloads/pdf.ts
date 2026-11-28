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
const INK = "#1a1a1a";
const MUTED = "#555555";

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
        .fillColor(p.run.muted ? MUTED : INK);
      const continued = i < parts.length - 1;
      if (i === 0) pdf.text(p.text, x, y, { width: w, continued, lineGap: 2 });
      else pdf.text(p.text, { continued, lineGap: 2 });
    });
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
        if (b.label) {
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
