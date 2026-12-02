module.exports = {
  activate(api) {
    api.commands.register("insert-toc", ({ content }) => {
      const eol = content.includes("\r\n") ? "\r\n" : "\n";
      const lines = content.split(/\r?\n/);
      const outside = outsideFences(lines);
      const start = lines.findIndex((line, i) => outside[i] && line.trim() === "<!-- TOC -->");
      const end = lines.findIndex((line, i) => i > start && outside[i] && line.trim() === "<!-- /TOC -->");
      const headings = [];
      const ancestors = [];
      const used = new Set();
      const nextSuffix = new Map();
      for (const [index, line] of lines.entries()) {
        if (!outside[index] || (start >= 0 && end > start && index >= start && index <= end)) continue;
        const heading = /^ {0,3}(#{1,4})[ \t]+(.+)$/.exec(line);
        if (!heading) continue;
        const level = heading[1].length;
        const title = heading[2].trim().replace(/(^|[ \t]+)#+$/, "").trim();
        const label = title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]*>/g, "");
        const base = label.toLowerCase()
          .replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, "").replace(/\s/g, "-");
        if (!base) continue;
        let anchor = base;
        let suffix = nextSuffix.get(base) ?? 1;
        while (used.has(anchor)) anchor = base + "-" + suffix++;
        used.add(anchor);
        nextSuffix.set(base, suffix);
        while (ancestors.length && ancestors.at(-1) >= level) ancestors.pop();
        const indent = "  ".repeat(ancestors.length);
        const escapedLabel = label.replace(/[\\[\]]/g, "\\$&");
        headings.push(indent + "- [" + escapedLabel + "](#" + encodeURIComponent(anchor) + ")");
        ancestors.push(level);
      }
      if (!headings.length) {
        api.ui.toast("No Markdown headings found");
        return;
      }
      if (start >= 0 && end > start) {
        lines.splice(start, end - start + 1 + Number(lines[end + 1] === ""));
      }
      const toc = ["<!-- TOC -->", ...headings, "<!-- /TOC -->", "", ...lines].join(eol);
      api.note.setContent(toc);
      api.ui.toast("TOC updated (" + headings.length + " headings)");
    });
  }
};
