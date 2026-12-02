function taskListBlock(lines, outside, start, indent, marker) {
  const items = [];
  let end = start;
  const bullet = /^([ \t]*)([-+*])[ \t]+\[([ xX])\](?=[ \t]|$)/;
  for (;;) {
    const match = outside[end] && bullet.exec(lines[end]);
    if (!match || match[1] !== indent || match[2] !== marker) break;
    const begin = end++;
    // A task's indented continuation and nested list follow the task when it moves.
    while (end < lines.length && lines[end].trim() &&
           lines[end].match(/^[ \t]*/)[0].length > indent.length) end++;
    items.push({ done: match[3] !== " ", lines: lines.slice(begin, end) });
  }
  return { items, end };
}

module.exports = {
  activate(api) {
    api.commands.register("sort-tasks", ({ content }) => {
      const lines = content.split(/\r?\n/);
      const outside = outsideFences(lines);
      const output = [];
      for (let i = 0; i < lines.length;) {
        const task = outside[i] && /^([ \t]*)([-+*])[ \t]+\[[ xX]\](?=[ \t]|$)/.exec(lines[i]);
        if (!task) {
          output.push(lines[i++]);
          continue;
        }
        const { items, end } = taskListBlock(lines, outside, i, task[1], task[2]);
        for (const item of items.toSorted((a, b) => Number(a.done) - Number(b.done))) {
          for (const line of item.lines) output.push(line);
        }
        i = end;
      }
      const next = output.join(content.includes("\r\n") ? "\r\n" : "\n");
      if (next !== content) api.note.setContent(next);
      api.ui.toast(next === content ? "Tasks are already in order" : "Open tasks moved to the top of their lists");
    });
    api.commands.register("extract-open", ({ content }) => {
      const lines = content.split(/\r?\n/);
      const outside = outsideFences(lines);
      const open = lines.flatMap((line, i) => {
        const match = outside[i] && taskMarker.exec(line);
        return match && match[2] === " " ? ["- [ ] " + line.slice(match[0].length).trimStart()] : [];
      });
      api.ui.showPanel("Open Tasks", open.join("\n") || "No open tasks.");
    });
    api.commands.register("reset-tasks", ({ content }) => {
      const lines = content.split(/\r?\n/);
      const outside = outsideFences(lines);
      let count = 0;
      const next = lines.map((line, i) => {
        const match = outside[i] && taskMarker.exec(line);
        if (!match || match[2] === " ") return line;
        count++;
        return match[1] + "[ ]" + line.slice(match[0].length);
      });
      if (count) api.note.setContent(next.join(content.includes("\r\n") ? "\r\n" : "\n"));
      api.ui.toast(count ? "Unchecked " + count + " task(s)" : "No checked tasks");
    });
  }
};
