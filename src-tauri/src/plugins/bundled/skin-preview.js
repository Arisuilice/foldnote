module.exports = {
  activate(api) {
    api.commands.register("run", () => {
      api.ui.showPanel("Plugin Skin Preview", [
        "Open the skin picker to apply this plugin's skin.",
        "",
        "## Markdown sample",
        "",
        "> A quotation over the skin's surface.",
        "",
        "- [x] Checked task",
        "- [ ] Open task",
        "",
        "**Bold**, _italic_, and \x60inline code\x60"
      ].join("\n"));
    });
  }
};
