export type PlacedText = { text: string; left: number; top: number; width: number; height: number };

/** Words that stand together, with where they start and end across the page. */
export type StatementCell = { text: string; left: number; right: number };
export type StatementLine = { page: number; top: number; height: number; cells: StatementCell[] };

/** Chinese letters, and the signs that go with them, are twice as wide as the others. */
export function letterWidth(letter: string): number {
  return /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(letter) ? 2 : 1;
}

/** The part of a cell from one letter up to another, with its place. */
export function partOf(cell: StatementCell, from: number, to = cell.text.length): StatementCell {
  const width = (text: string) => [...text].reduce((sum, letter) => sum + letterWidth(letter), 0);
  const step = (cell.right - cell.left) / Math.max(1, width(cell.text));
  const left = cell.left + step * width(cell.text.slice(0, from));
  const text = cell.text.slice(from, to);
  return { text, left, right: left + step * width(text) };
}

/** Puts loose pieces of text back into lines, and lines into cells. */
export function linesFrom(texts: readonly PlacedText[], page: number): StatementLine[] {
  const rows: Array<{ top: number; height: number; texts: PlacedText[] }> = [];
  for (const text of [...texts].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = rows[rows.length - 1];
    // Small and large letters on one line do not share a baseline exactly.
    if (row && text.top - row.top <= Math.max(2, Math.min(row.height, text.height) * 0.4)) {
      row.texts.push(text);
      row.height = Math.max(row.height, text.height);
    } else {
      rows.push({ top: text.top, height: text.height, texts: [text] });
    }
  }
  return rows.map((row) => ({ page, top: row.top, height: row.height, cells: cellsFrom(row.texts) }));
}

/** 交 易 日 期 is one word whose letters were set apart to fill its column. */
function closed(text: string): string {
  return /^\p{Script=Han}(?: \p{Script=Han})+$/u.test(text) ? text.replace(/ /gu, "") : text;
}

function cellsFrom(texts: PlacedText[]): StatementCell[] {
  const cells: StatementCell[] = [];
  for (const { text, left, width, height } of [...texts].sort((a, b) => a.left - b.left)) {
    const cell = cells[cells.length - 1];
    const gap = cell ? left - cell.right : Infinity;
    if (cell && gap < height * 0.8) {
      cell.text += `${gap > height * 0.2 ? " " : ""}${text}`;
      cell.right = Math.max(cell.right, left + width);
    } else {
      cells.push({ text, left, right: left + width });
    }
  }
  return cells
    .map((cell) => ({ ...cell, text: closed(cell.text.normalize("NFKC").replace(/臺/gu, "台").replace(/\s+/gu, " ").trim()) }))
    .filter((cell) => cell.text);
}
