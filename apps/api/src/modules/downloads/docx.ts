import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Tab,
  TextRun,
  type IRunOptions,
} from "docx";
import type { Block, LessonDocument, Run } from "./document";

/** A lesson document as a Word file (.docx). Word picks the font's fallbacks for any symbol. */
const FONT = "Times New Roman";
// Every document's text is black, the owner's choice (2026-12-05); only translations and Analysis Mode keep colours.
const INK = "000000";
const MUTED = INK;
const STEP = 567; // 1 cm, in twentieths of a point

const run = (r: Run, extra: IRunOptions = {}) =>
  new TextRun({
    text: r.text,
    bold: r.bold,
    italics: r.italic,
    color: r.color ?? (r.muted ? MUTED : INK),
    ...(r.shade ? { shading: { type: ShadingType.CLEAR, color: "auto", fill: r.shade } } : {}),
    ...(r.sup ? { superScript: true } : {}),
    ...extra,
  });

/** A hanging label (paragraph letter, question number) then a tab, then the text. */
function paragraph(block: Extract<Block, { type: "paragraph" }>) {
  const indent = block.indent ?? 0;
  const runs = block.runs.filter((r) => r.text).map((r) => run(r));
  if (block.label === undefined) {
    return new Paragraph({ children: runs, spacing: { after: 120 }, indent: { left: indent * STEP } });
  }
  return new Paragraph({
    children: [new TextRun({ text: block.label, bold: true }), new TextRun({ children: [new Tab()] }), ...runs],
    spacing: { after: 120 },
    indent: { left: (indent + 1) * STEP, hanging: STEP },
    tabStops: [{ type: "left", position: (indent + 1) * STEP }],
  });
}

function blocks(list: Block[]): Paragraph[] {
  const out: Paragraph[] = [];
  let breakNext = false;
  for (const b of list) {
    switch (b.type) {
      case "pageBreak":
        breakNext = true;
        continue;
      case "title":
        out.push(
          new Paragraph({ children: [new TextRun({ text: b.text, bold: true, size: 32 })], spacing: { after: 120 } })
        );
        break;
      case "subtitle":
        out.push(
          new Paragraph({
            children: [new TextRun({ text: b.text, italics: true, color: MUTED })],
            spacing: { after: 240 },
          })
        );
        break;
      case "heading":
        out.push(
          new Paragraph({
            children: [new TextRun({ text: b.text, bold: true, size: 26 })],
            spacing: { before: 240, after: 120 },
            pageBreakBefore: breakNext,
            keepNext: true,
          })
        );
        breakNext = false;
        continue;
      case "subheading":
        out.push(
          new Paragraph({
            children: [new TextRun({ text: b.text, bold: true })],
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 120 },
            keepNext: true,
          })
        );
        break;
      case "paragraph":
        out.push(paragraph(b));
        break;
      case "marked":
        out.push(
          new Paragraph({
            children: [
              // A hanging label, as a paragraph's (an empty one lines the text up with labelled ones).
              ...(b.label !== undefined
                ? [new TextRun({ text: b.label, bold: true }), new TextRun({ children: [new Tab()] })]
                : []),
              ...b.runs.filter((r) => r.text).map((r) => run(r)),
            ],
            spacing: { after: 160, line: 360 },
            ...(b.label !== undefined
              ? { indent: { left: STEP, hanging: STEP }, tabStops: [{ type: "left" as const, position: STEP }] }
              : {}),
          })
        );
        break;
      case "box": {
        const border = { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 6 };
        b.lines.forEach((line, i) =>
          out.push(
            new Paragraph({
              children: [
                ...(line.label
                  ? [new TextRun({ text: line.label, bold: true }), new TextRun({ children: [new Tab()] })]
                  : []),
                ...line.runs.map((r) => run(r)),
              ],
              indent: { left: STEP * 2, right: STEP, hanging: STEP },
              tabStops: [{ type: "left", position: STEP * 2 }],
              border: {
                left: border,
                right: border,
                ...(i === 0 ? { top: border } : {}),
                ...(i === b.lines.length - 1 ? { bottom: border } : {}),
              },
              spacing: { after: i === b.lines.length - 1 ? 200 : 0 },
            })
          )
        );
        break;
      }
    }
    if (breakNext) {
      // A page break before anything that isn't a heading.
      const last = out.pop();
      if (last) out.push(new Paragraph({ children: [], pageBreakBefore: true }), last);
      breakNext = false;
    }
  }
  return out;
}

export async function toDocx(doc: LessonDocument): Promise<Buffer> {
  const file = new Document({
    title: doc.title,
    creator: "English Skills",
    // Black by default, so titles, headings and letters are #000000 too (not Word's "automatic" colour).
    styles: { default: { document: { run: { font: FONT, size: 22, color: INK } } } },
    sections: [
      {
        properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES],
                    color: MUTED,
                    size: 18,
                  }),
                ],
              }),
            ],
          }),
        },
        children: blocks(doc.blocks),
      },
    ],
  });
  return Packer.toBuffer(file);
}
