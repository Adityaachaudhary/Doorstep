import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";

/**
 * Generated PDFs for Apply directly (task T18): the tailored resume and the cover letter. pdf-lib 1.17.1
 * (chosen by the founder, D-041): pure JavaScript, so it runs on Node, Vercel and Cloudflare Workers.
 * It uses the built-in Helvetica fonts, which print Latin (WinAnsi) text only; other characters are
 * replaced (see `printable`). Plain, single-column layout that ATS parsers read well.
 */

const PAGE = { width: 595.28, height: 841.89 }; // A4 in points
const MARGIN = 54;
const TEXT = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.35, 0.35, 0.4);

const REPLACEMENTS: Record<string, string> = {
  "₹": "Rs.",
  "→": "->",
  "←": "<-",
  "≥": ">=",
  "≤": "<=",
  "✓": "-",
  "✔": "-",
  "▪": "•",
  "●": "•",
  "◦": "-",
  " ": " ",
  "​": "",
};

/** Text the font can print: known substitutions, then accents removed, then "?" for anything else. */
export function printable(text: string, supported: ReadonlySet<number>): string {
  let out = "";
  for (const char of text.replace(/\t/g, " ").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")) {
    const code = char.codePointAt(0)!;
    if (char === "\n" || supported.has(code)) {
      out += char;
      continue;
    }
    if (char in REPLACEMENTS) {
      out += REPLACEMENTS[char];
      continue;
    }
    const plain = char.normalize("NFKD").replace(/\p{M}/gu, "");
    out += plain && [...plain].every((c) => supported.has(c.codePointAt(0)!)) ? plain : "?";
  }
  return out;
}

interface Style {
  size: number;
  bold?: boolean;
  color?: ReturnType<typeof rgb>;
  indent?: number;
  /** Space after the block, in points. */
  after?: number;
  /** Drawn in the margin of the first line (a bullet). */
  marker?: string;
}

/** Minimal flowing-text writer: wraps words, starts new pages, keeps a running y position. */
class Writer {
  private page: PDFPage;
  private y: number;
  private readonly supported: ReadonlySet<number>;

  constructor(
    private readonly doc: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.supported = new Set([...regular.getCharacterSet(), ...bold.getCharacterSet()]);
    this.page = doc.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - MARGIN;
  }

  private font(style: Style) {
    return style.bold ? this.bold : this.regular;
  }

  private ensure(height: number) {
    if (this.y - height >= MARGIN) return;
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - MARGIN;
  }

  private wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(/ +/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) {
          line = next;
          continue;
        }
        if (line) lines.push(line);
        // A single word wider than the line is cut into pieces that fit.
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
      lines.push(line);
    }
    return lines;
  }

  text(raw: string, style: Style) {
    const value = printable(raw, this.supported).trim();
    if (!value) return;
    const font = this.font(style);
    const indent = style.indent ?? 0;
    const leading = style.size * 1.3;
    this.wrap(value, font, style.size, PAGE.width - 2 * MARGIN - indent).forEach((line, i) => {
      this.ensure(leading);
      this.y -= leading;
      if (i === 0 && style.marker) {
        this.page.drawText(style.marker, {
          x: MARGIN + 2,
          y: this.y + style.size * 0.25,
          size: style.size,
          font: this.regular,
          color: TEXT,
        });
      }
      if (line) {
        this.page.drawText(line, {
          x: MARGIN + indent,
          y: this.y + style.size * 0.25,
          size: style.size,
          font,
          color: style.color ?? TEXT,
        });
      }
    });
    this.y -= style.after ?? 0;
  }

  /** A bullet with a hanging indent. */
  bullet(raw: string, size: number) {
    this.text(raw, { size, indent: 12, after: 2, marker: "•" });
  }

  /** Text on the left and a short note (dates) on the right of the same line. */
  split(left: string, right: string, style: Style) {
    const font = this.font(style);
    const rightText = printable(right, this.supported).trim();
    const rightWidth = rightText ? this.regular.widthOfTextAtSize(rightText, style.size) : 0;
    const leftText = printable(left, this.supported).trim();
    const width = PAGE.width - 2 * MARGIN - (rightWidth ? rightWidth + 12 : 0);
    const lines = this.wrap(leftText, font, style.size, width);
    const leading = style.size * 1.3;
    lines.forEach((line, i) => {
      this.ensure(leading);
      this.y -= leading;
      const y = this.y + style.size * 0.25;
      this.page.drawText(line, { x: MARGIN, y, size: style.size, font, color: TEXT });
      if (i === 0 && rightText) {
        this.page.drawText(rightText, {
          x: PAGE.width - MARGIN - rightWidth,
          y,
          size: style.size,
          font: this.regular,
          color: MUTED,
        });
      }
    });
    this.y -= style.after ?? 0;
  }

  heading(title: string) {
    this.ensure(40);
    this.y -= 8;
    this.text(title.toUpperCase(), { size: 10.5, bold: true, after: 3 });
    this.page.drawLine({
      start: { x: MARGIN, y: this.y + 1 },
      end: { x: PAGE.width - MARGIN, y: this.y + 1 },
      thickness: 0.6,
      color: MUTED,
    });
    this.y -= 5;
  }

  space(points: number) {
    this.y -= points;
  }
}

async function newDocument(title: string, author: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  if (author) doc.setAuthor(author);
  doc.setCreator("Doorstep");
  doc.setProducer("Doorstep");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, writer: new Writer(doc, regular, bold) };
}

const dates = (start: string, end: string) => [start, end].filter(Boolean).join(" - ");
const contactLine = (p: StructuredProfile) =>
  [p.contact.email, p.contact.phone, p.contact.location, ...p.contact.links].filter(Boolean).join("  |  ");

export async function renderResumePdf(profile: StructuredProfile): Promise<Uint8Array> {
  const name = profile.contact.name || "Resume";
  const { doc, writer } = await newDocument(`${name} - Resume`, profile.contact.name);

  writer.text(name, { size: 18, bold: true, after: 2 });
  if (profile.headline) writer.text(profile.headline, { size: 11, after: 2 });
  const contact = contactLine(profile);
  if (contact) writer.text(contact, { size: 9, color: MUTED, after: 4 });

  if (profile.summary) {
    writer.heading("Summary");
    writer.text(profile.summary, { size: 10, after: 2 });
  }

  if (profile.experience.length) {
    writer.heading("Experience");
    for (const role of profile.experience) {
      const title = [role.title, role.company].filter(Boolean).join(", ");
      writer.split(title, dates(role.start, role.end), { size: 10.5, bold: true });
      if (role.location) writer.text(role.location, { size: 9, color: MUTED });
      writer.space(2);
      for (const b of role.bullets) writer.bullet(b, 10);
      writer.space(5);
    }
  }

  if (profile.projects.length) {
    writer.heading("Projects");
    for (const project of profile.projects) {
      writer.text(project.name, { size: 10.5, bold: true });
      if (project.description) writer.text(project.description, { size: 10 });
      if (project.link) writer.text(project.link, { size: 9, color: MUTED });
      writer.space(4);
    }
  }

  if (profile.education.length) {
    writer.heading("Education");
    for (const e of profile.education) {
      const degree = [e.degree, e.field].filter(Boolean).join(", ");
      writer.split(e.institution, dates(e.start, e.end), { size: 10.5, bold: true });
      if (degree) writer.text(degree, { size: 10 });
      writer.space(4);
    }
  }

  if (profile.skills.length) {
    writer.heading("Skills");
    writer.text(profile.skills.join(", "), { size: 10 });
  }

  if (profile.certifications.length) {
    writer.heading("Certifications");
    for (const c of profile.certifications) writer.bullet(c, 10);
  }

  return doc.save();
}

export async function renderCoverLetterPdf(input: {
  profile: StructuredProfile;
  letter: string;
  date: Date;
}): Promise<Uint8Array> {
  const name = input.profile.contact.name;
  const { doc, writer } = await newDocument(`${name || "Cover letter"} - Cover letter`, name);

  if (name) writer.text(name, { size: 16, bold: true, after: 2 });
  const contact = contactLine(input.profile);
  if (contact) writer.text(contact, { size: 9, color: MUTED, after: 14 });
  writer.text(
    input.date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }),
    { size: 10.5, after: 14 },
  );
  for (const paragraph of input.letter.split(/\n{2,}/)) {
    writer.text(paragraph, { size: 10.5, after: 9 });
  }
  return doc.save();
}
