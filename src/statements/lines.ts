export type PlacedText = { text: string; left: number; top: number; width: number; height: number };

/** Words that stand together, with where they start and end across the page. */
export type StatementCell = { text: string; left: number; right: number };
export type StatementLine = { page: number; top: number; height: number; cells: StatementCell[] };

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
    .map((cell) => ({ ...cell, text: cell.text.normalize("NFKC").replace(/臺/gu, "台").replace(/\s+/gu, " ").trim() }))
    .filter((cell) => cell.text);
}
