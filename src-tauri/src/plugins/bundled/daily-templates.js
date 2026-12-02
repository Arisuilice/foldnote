module.exports = {
  activate(api) {
    function insert(content, lines) {
      const eol = content.includes("\r\n") ? "\r\n" : "\n";
      const separator = !content || /(?:\r?\n){2}$/.test(content) ? "" : content.endsWith("\n") ? eol : eol + eol;
      api.note.append(separator + lines.join(eol) + eol);
    }

    api.commands.register("insert-standup", ({ content }) => {
      insert(content, [
        "# Daily Standup · " + new Date().toISOString().slice(0, 10), "",
        "## Done", "- ", "",
        "## Next", "- [ ] ", "",
        "## Blockers", "- None"
      ]);
      api.ui.toast("Daily standup template inserted");
    });
    api.commands.register("insert-meeting", ({ content }) => {
      insert(content, [
        "# Meeting Notes · " + new Date().toISOString().slice(0, 10), "",
        "**Participants:** ", "**Goal:** ", "",
        "## Agenda", "1. ", "",
        "## Decisions", "- ", "",
        "## Action Items", "- [ ] @owner — task"
      ]);
      api.ui.toast("Meeting notes template inserted");
    });
    api.commands.register("append-timestamp", ({ content }) => {
      insert(content, [new Date().toISOString()]);
      api.ui.toast("Timestamp appended");
    });
  }
};
