module.exports = {
  activate(api) {
    api.commands.register("analyze-note", ({ content }) => {
      const lines = content === "" ? [] : content.split(/\r?\n/);
      const fences = markdownFences(lines);
      const outside = outsideFences(lines, fences);
      const cjk = (content.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/gu) ?? []).length;
      const words = (content.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? []).length;
      let paragraphs = 0;
      let inParagraph = false;
      let done = 0;
      let total = 0;
      for (const [i, line] of lines.entries()) {
        const text = outside[i] && line.trim();
        if (text && !inParagraph) paragraphs++;
        inParagraph = Boolean(text);
        const task = text && taskMarker.exec(line);
        if (task) {
          total++;
          if (task[2] !== " ") done++;
        }
      }
      const minutes = words / 220 + cjk / 400;
      const readingTime = minutes === 0 ? "0 min" : minutes < 1 ? "< 1 min" : Math.ceil(minutes) + " min";
      api.ui.showPanel("Note Analytics", [
        "- CJK characters: **" + cjk + "**",
        "- English words: **" + words + "**",
        "- Lines: **" + lines.length + "**",
        "- Paragraphs: **" + paragraphs + "**",
        "- Fenced code blocks: **" + fences.length + "**",
        "- Tasks completed: **" + done + "/" + total + "**",
        "- Estimated reading time: **" + readingTime + "**"
      ].join("\n"));
      api.ui.toast("Note analytics ready");
    });
  }
};
