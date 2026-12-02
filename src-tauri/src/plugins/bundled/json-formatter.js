function prettyJson(text, eol) {
  JSON.parse(text);
  // Change whitespace only. Parsing and reserializing can round large integers
  // and discard duplicate keys.
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g);
  const output = [];
  let depth = 0;
  const newline = () => output.push(eol, "  ".repeat(depth));
  for (const [i, token] of tokens.entries()) {
    if (token === "{" || token === "[") {
      output.push(token);
      depth++;
      if (tokens[i + 1] !== "}" && tokens[i + 1] !== "]") newline();
    } else if (token === "}" || token === "]") {
      depth--;
      if (tokens[i - 1] !== "{" && tokens[i - 1] !== "[") newline();
      output.push(token);
    } else if (token === ",") {
      output.push(token);
      newline();
    } else {
      output.push(token === ":" ? ": " : token);
    }
  }
  return output.join("");
}

module.exports = {
  activate(api) {
    api.commands.register("format-json", ({ content }) => {
      const eol = content.includes("\r\n") ? "\r\n" : "\n";
      const lines = content.split(/\r?\n/);
      const blocks = markdownFences(lines).filter(({ info }) => /^json(?:\s|$)/i.test(info));
      if (!blocks.length) {
        try {
          api.note.setContent(prettyJson(content.trim(), eol) + (content.endsWith("\n") ? eol : ""));
          api.ui.toast("Formatted JSON");
        } catch {
          api.ui.toast("No valid JSON note or JSON code blocks found");
        }
        return;
      }
      let formatted = 0;
      for (const { start, end, indent } of blocks.reverse()) {
        if (end === lines.length) continue;
        try {
          const json = prettyJson(lines.slice(start + 1, end).join(eol), eol);
          lines.splice(start + 1, end - start - 1, json.split(eol).map(line => indent + line).join(eol));
          formatted++;
        } catch {
          // Keep invalid JSON blocks intact so they can be fixed manually.
        }
      }
      if (formatted) api.note.setContent(lines.join(eol));
      const skipped = blocks.length - formatted;
      api.ui.toast("Formatted " + formatted + " JSON block(s)" + (skipped ? ", skipped " + skipped + " invalid or unclosed block(s)" : ""));
    });
  }
};
