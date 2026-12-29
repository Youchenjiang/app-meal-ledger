// Reads the cells of an Excel file in the browser, without a library: an .xlsx
// is a zip of XML files, and both can be opened with what the browser has.

export type WorkbookSheet = { name: string; rows: string[][] };

/** A small file can unpack to an enormous one; a ledger never does. */
const MAX_UNPACKED_BYTES = 80 * 1024 * 1024;
const END_OF_ZIP = 0x06054b50;
const ZIP_ENTRY = 0x02014b50;
const DAY_MS = 86_400_000;

async function inflate(packed: Uint8Array): Promise<Uint8Array> {
  const unpacking = new DecompressionStream("deflate-raw");
  const writer = unpacking.writable.getWriter();
  // A broken file is reported by the reader below.
  writer.write(new Uint8Array(packed)).then(() => writer.close()).catch(() => undefined);
  const reader = unpacking.readable.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    parts.push(part.value);
    size += part.value.length;
    if (size > MAX_UNPACKED_BYTES) throw new Error("too large");
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

type Zip = (name: string) => Promise<Document | null>;

function openZip(bytes: Uint8Array): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== END_OF_ZIP) end -= 1;
  if (end < 0) throw new Error("not a zip");
  const text = new TextDecoder();
  const entries = new Map<string, { method: number; size: number; at: number }>();
  let at = view.getUint32(end + 16, true);
  for (let count = view.getUint16(end + 10, true); count > 0 && view.getUint32(at, true) === ZIP_ENTRY; count -= 1) {
    const nameLength = view.getUint16(at + 28, true);
    entries.set(text.decode(bytes.subarray(at + 46, at + 46 + nameLength)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
    const packed = bytes.subarray(start, start + entry.size);
    const xml = text.decode(entry.method === 0 ? packed : await inflate(packed));
    return new DOMParser().parseFromString(xml, "application/xml");
  };
}

/** Some programs write every name with a prefix (x:row), so only the name itself counts. */
function all(parent: Document | Element, name: string): Element[] {
  return [...parent.getElementsByTagName("*")].filter((element) => element.localName === name);
}

/** The text of a cell, without the reading aids some of them carry. */
function textOf(element: Element): string {
  return all(element, "t").filter((part) => part.parentElement?.localName !== "rPh").map((part) => part.textContent ?? "").join("");
}

/** Which cell styles show a number as a day. */
function dateStyles(styles: Document | null): boolean[] {
  if (!styles) return [];
  const written = new Map(all(styles, "numFmt").map((format) => [Number(format.getAttribute("numFmtId")), format.getAttribute("formatCode") ?? ""]));
  const cells = all(styles, "cellXfs")[0];
  return (cells ? all(cells, "xf") : []).map((style) => {
    const id = Number(style.getAttribute("numFmtId"));
    const code = written.get(id);
    // Quoted words and [colours] are no part of the pattern.
    if (code !== undefined) return /[yde]/iu.test(code.replace(/"[^"]*"|\[[^[\]]*\]|General/giu, ""));
    return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58);
  });
}

/** 46204 is 2026-07-01: Excel counts the days since the end of 1899, or since 1904 on an old Mac. */
function dayOf(serial: number, from1904: boolean): string {
  return new Date(Date.UTC(from1904 ? 1904 : 1899, from1904 ? 0 : 11, from1904 ? 1 : 30) + Math.floor(serial) * DAY_MS).toISOString().slice(0, 10);
}

function columnOf(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]+/u.exec(reference)?.[0] ?? "") column = column * 26 + letter.charCodeAt(0) - 64;
  return column - 1;
}

type Workbook = { shared: string[]; dates: boolean[]; from1904: boolean };

function cellText(cell: Element, { shared, dates, from1904 }: Workbook): string {
  const type = cell.getAttribute("t");
  if (type === "inlineStr") return textOf(cell);
  const value = all(cell, "v")[0]?.textContent ?? "";
  if (type === "s") return shared[Number(value)] ?? "";
  if ((type && type !== "n") || value === "") return value;
  const number = Number(value);
  if (dates[Number(cell.getAttribute("s"))] && number >= 1) return dayOf(number, from1904);
  // 0.1 + 0.2 is kept as 0.30000000000000004.
  return String(Number(number.toPrecision(12)));
}

function rowsOf(sheet: Document, workbook: Workbook): string[][] {
  return all(sheet, "row").map((row) => {
    const cells: string[] = [];
    for (const cell of all(row, "c")) {
      const column = columnOf(cell.getAttribute("r") ?? "");
      const at = column >= 0 ? column : cells.length;
      while (cells.length < at) cells.push("");
      cells[at] = cellText(cell, workbook);
    }
    return cells;
  });
}

export async function readXlsx(bytes: Uint8Array): Promise<WorkbookSheet[]> {
  const read = openZip(bytes);
  const [book, links, strings, styles] = await Promise.all(["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml"].map(read));
  if (!book || !links) throw new Error("not a workbook");
  const files = new Map(all(links, "Relationship").map((link) => [link.getAttribute("Id"), link.getAttribute("Target") ?? ""]));
  const workbook: Workbook = {
    shared: strings ? all(strings, "si").map(textOf) : [],
    dates: dateStyles(styles),
    from1904: /^(?:1|true)$/u.test(all(book, "workbookPr")[0]?.getAttribute("date1904") ?? ""),
  };
  const sheets: WorkbookSheet[] = [];
  for (const sheet of all(book, "sheet")) {
    const id = [...sheet.attributes].find((attribute) => attribute.name.endsWith(":id"))?.value ?? "";
    const target = files.get(id) ?? "";
    const page = await read(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    if (page) sheets.push({ name: sheet.getAttribute("name") ?? "", rows: rowsOf(page, workbook) });
  }
  return sheets;
}
