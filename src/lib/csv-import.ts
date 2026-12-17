export const MAX_IMPORT_BYTES = 500 * 1024;
export const MAX_IMPORT_ROWS = 500;

export class CsvImportError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "CsvImportError";
  }
}

export interface ParsedReviewRow {
  stars: number | null;
  text: string;
  author: string;
  date: string;
}

/** RFC 4180 CSV parser: quoted fields, escaped quotes, CRLF/LF/CR, BOM. */
export function parseCsv(input: string): string[][] {
  const text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const rows: string[][] = [];
  const blankRows: boolean[] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let rowHasSyntax = false;
  let i = 0;

  const endRecord = () => {
    row.push(field);
    rows.push(row);
    blankRows.push(!rowHasSyntax);
    row = [];
    field = "";
    rowHasSyntax = false;
  };

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
      continue;
    }
    if (ch === '"' && field === "") {
      inQuotes = true;
      rowHasSyntax = true;
      i += 1;
    } else if (ch === ",") {
      row.push(field);
      field = "";
      rowHasSyntax = true;
      i += 1;
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      i += 1;
      endRecord();
    } else {
      field += ch;
      rowHasSyntax = true;
      i += 1;
    }
  }
  if (inQuotes) {
    throw new CsvImportError(`Row ${rows.length + 1}: unterminated quoted field.`);
  }
  if (field !== "" || row.length > 0 || rowHasSyntax) {
    row.push(field);
    rows.push(row);
    blankRows.push(!rowHasSyntax);
  }
  while (
    rows.length > 0 &&
    blankRows[blankRows.length - 1] &&
    rows[rows.length - 1].length === 1 &&
    rows[rows.length - 1][0] === ""
  ) {
    rows.pop();
    blankRows.pop();
  }
  return rows;
}

export function parseReviewCsv(
  input: string,
  opts?: { today?: string },
): ParsedReviewRow[] {
  if (new TextEncoder().encode(input).length > MAX_IMPORT_BYTES) {
    throw new CsvImportError("CSV is too large (max 500 KB).");
  }
  const today = opts?.today ?? new Date().toISOString().slice(0, 10);
  const records = parseCsv(input).filter((r) => r.some((c) => c.trim() !== ""));
  if (records.length > 0 && (records[0][0] ?? "").trim().toLowerCase() === "stars") {
    records.shift();
  }
  if (records.length > MAX_IMPORT_ROWS) {
    throw new CsvImportError("CSV has too many rows (max 500).");
  }
  const rows: ParsedReviewRow[] = [];
  for (let i = 0; i < records.length; i += 1) {
    const cols = records[i];
    const n = i + 1;
    if (cols.length < 2) {
      rows.push({
        stars: null,
        text: cols[0].slice(0, 2000),
        author: "Imported",
        date: today,
      });
      continue;
    }
    const rawStars = cols[0].trim();
    let stars: number | null = null;
    if (rawStars !== "") {
      if (!/^[1-5]$/.test(rawStars)) {
        throw new CsvImportError(`Row ${n}: stars must be 1-5, got "${rawStars}".`);
      }
      stars = Number.parseInt(rawStars, 10);
    }
    const text = cols[1].slice(0, 2000);
    if (text.trim() === "" && stars === null) continue;
    const author = (cols[2] ?? "").trim().slice(0, 120) || "Imported";
    const date = (cols[3] ?? "").trim().slice(0, 32) || today;
    rows.push({ stars, text, author, date });
  }
  return rows;
}
