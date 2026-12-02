function tableRow(line) {
  if (/^(?: {4}|\t)/.test(line)) return null;
  const text = line.trim();
  const cells = [];
  let start = 0;
  let pipes = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\") {
      i++;
    } else if (text[i] === "|") {
      pipes++;
      if (i > 0) cells.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (!pipes) return null;
  if (start < text.length) cells.push(text.slice(start).trim());
  return cells.length ? cells : null;
}

function alignedTable(rows, delimiter) {
  const widths = delimiter.map(cell => Math.max(3, cell.length));
  for (const row of rows) {
    for (const [i, cell] of row.entries()) widths[i] = Math.max(widths[i], cell.length);
  }
  const render = cells => "| " + cells.join(" | ") + " |";
  const renderRow = row => render(widths.map((width, i) => (row[i] ?? "").padEnd(width)));
  const separator = render(delimiter.map((cell, i) => {
    const left = cell.startsWith(":") ? ":" : "";
    const right = cell.endsWith(":") ? ":" : "";
    return left + "-".repeat(Math.max(1, widths[i] - left.length - right.length)) + right;
  }));
  return [renderRow(rows[0]), separator, ...rows.slice(1).map(renderRow)];
}

module.exports = {
  activate(api) {
    api.commands.register("insert-table", ({ content }) => {
      const eol = content.includes("\r\n") ? "\r\n" : "\n";
      const separator = !content || /(?:\r?\n){2}$/.test(content) ? "" : content.endsWith("\n") ? eol : eol + eol;
      api.note.append(separator + [
        "| Item | Status | Notes |",
        "| ---- | ------ | ----- |",
        "|      |        |       |",
        ""
      ].join(eol));
      api.ui.toast("Markdown table inserted");
    });
    api.commands.register("align-tables", ({ content }) => {
      const lines = content.split(/\r?\n/);
      const outside = outsideFences(lines);
      const output = [];
      let tables = 0;
      for (let i = 0; i < lines.length;) {
        const header = outside[i] && tableRow(lines[i]);
        const delimiter = outside[i + 1] && tableRow(lines[i + 1]);
        if (!header || !delimiter || header.length !== delimiter.length ||
            !delimiter.every(cell => /^:?-+:?$/.test(cell))) {
          output.push(lines[i++]);
          continue;
        }
        const rows = [header];
        i += 2;
        while (outside[i]) {
          const row = tableRow(lines[i]);
          if (!row || row.length > header.length) break;
          rows.push(row);
          i++;
        }
        for (const line of alignedTable(rows, delimiter)) output.push(line);
        tables++;
      }
      if (tables) api.note.setContent(output.join(content.includes("\r\n") ? "\r\n" : "\n"));
      api.ui.toast(tables ? "Aligned " + tables + " Markdown table(s)" : "No GFM tables found");
    });
  }
};
