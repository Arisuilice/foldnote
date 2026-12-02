import type {
  InstalledPlugin,
  MarketplacePluginEntry,
  PluginScaffoldRequest,
  PluginSourceFiles,
  SkinDefinition,
} from "../types";
import { DEFAULT_FONT_MONO, DEFAULT_FONT_SANS } from "./skins";

export const CYBERPUNK_PLUGIN_SKIN: SkinDefinition = {
  id: "plugin-cyberpunk-neon",
  name: "Cyberpunk Neon",
  description: "赛博霓虹 · 深紫暗夜与电光洋红/赛博青发光边框",
  author: "FoldNote Official",
  base: "dark",
  builtin: false,
  source: "plugin:skin-cyberpunk",
  createdAt: 1733000000000,
  updatedAt: 1733000000000,
  tokens: {
    bgSurface: "rgba(13, 11, 26, 0.95)",
    bgSolid: "#0d0b1a",
    bgSubtle: "#16122c",
    bgHover: "rgba(0, 240, 255, 0.09)",
    bgActive: "rgba(255, 46, 151, 0.18)",
    borderHairline: "#2b214d",
    borderStrong: "#48357d",
    textPrimary: "#f3f0ff",
    textSecondary: "#b2a8d6",
    textMuted: "#74699e",
    accent: "#00f0ff",
    btnPrimaryBg: "#ff2e97",
    btnPrimaryText: "#ffffff",
    btnPrimaryHover: "#ff4ca6",
    liveDot: "#00f0ff",
    idleDot: "#5a4e82",
    diffAddBg: "#0f2b2e",
    diffAddText: "#5ef2dc",
    diffDelBg: "#331429",
    diffDelText: "#ff88bd",
    checkboxBorder: "#6a59a8",
    checkboxCheckedBg: "#00f0ff",
    checkboxCheckedBorder: "#00f0ff",
    checkboxCheckedTick: "#0d0b1a",
    cardShadow: "0 0 0 1px rgba(0, 240, 255, 0.2), 0 12px 32px rgba(5, 3, 16, 0.72)",
    pillShadow: "0 0 0 1px rgba(255, 46, 151, 0.3), 0 6px 18px rgba(5, 3, 16, 0.6)",
    cardRadius: "12px",
    fontFamily: DEFAULT_FONT_SANS,
    monoFontFamily: DEFAULT_FONT_MONO,
    backdropBlur: "26px",
  },
  customCss: `.md-prose h1 { text-shadow: 0 0 18px rgba(0, 240, 255, 0.22); }`,
};

interface BundledPluginRecord {
  entry: Omit<MarketplacePluginEntry, "installed" | "installedVersion" | "updateAvailable">;
  scriptCode: string;
  styleCss: string;
  readmeMd: string;
}

const BUNDLED_CATALOG: BundledPluginRecord[] = [
  {
    entry: {
      featured: true,
      downloads: 4820,
      rating: 4.9,
      official: true,
      updatedAt: 1733000000000,
      manifest: {
        id: "markdown-toc",
        name: "Markdown TOC",
        version: "1.1.0",
        description: "自动解析当前笔记标题结构，一键生成或更新目录区块。",
        author: "FoldNote Official",
        category: "markdown",
        entry: "index.js",
        style: null,
        permissions: ["note:read", "note:write", "ui:toolbar"],
        contributes: {
          commands: [
            {
              id: "insert-toc",
              title: "Generate / Update TOC",
              description: "扫描标题并在顶部生成目录",
              icon: "list-tree",
            },
          ],
          toolbarButtons: [
            { id: "toc-btn", commandId: "insert-toc", title: "TOC", icon: "list-tree" },
          ],
          skins: [],
        },
        minAppVersion: "0.3.0",
        homepage: "https://github.com/Arisuilice/foldnote",
        tags: ["markdown", "toc", "outline"],
      },
    },
    scriptCode: `module.exports = {
  activate(api) {
    api.commands.register("insert-toc", () => {
      const content = api.note.getContent();
      const lines = content.split(/\\r?\\n/);
      const headings = [];
      let inFence = false;
      for (const line of lines) {
        if (/^\\s*\`\`\`/.test(line)) { inFence = !inFence; continue; }
        if (inFence) continue;
        const m = line.match(/^(#{1,4})\\s+(.+?)\\s*#*$/);
        if (m) {
          const level = m[1].length;
          const text = m[2].trim();
          const slug = text.toLowerCase().replace(/[^\\w\\u4e00-\\u9fff\\s-]/g, "").replace(/\\s+/g, "-");
          headings.push({ level, text, slug });
        }
      }
      if (!headings.length) {
        api.ui.toast("No Markdown headings found");
        return;
      }
      const minLevel = Math.min(...headings.map(h => h.level));
      const tocLines = headings.map(h => "  ".repeat(h.level - minLevel) + "- [" + h.text + "](#" + h.slug + ")");
      const block = "<!-- TOC -->\\n" + tocLines.join("\\n") + "\\n<!-- /TOC -->";
      const next = /<!-- TOC -->[\\s\\S]*?<!-- \\/TOC -->/.test(content)
        ? content.replace(/<!-- TOC -->[\\s\\S]*?<!-- \\/TOC -->/, block)
        : block + "\\n\\n" + content;
      api.note.setContent(next);
      api.ui.toast("TOC updated (" + headings.length + " headings)");
    });
  }
};`,
    styleCss: "",
    readmeMd: "# Markdown TOC\n\nGenerates and updates a nested Table of Contents from `#`–`####` headings.",
  },
  {
    entry: {
      featured: true,
      downloads: 6150,
      rating: 4.9,
      official: true,
      updatedAt: 1733000000000,
      manifest: {
        id: "word-stats",
        name: "Word & Reading Stats",
        version: "1.2.0",
        description: "统计中文字数、英文词数、代码块、任务进度与预计阅读时长。",
        author: "FoldNote Official",
        category: "productivity",
        entry: "index.js",
        style: null,
        permissions: ["note:read", "ui:panel", "ui:toolbar"],
        contributes: {
          commands: [
            {
              id: "analyze-note",
              title: "Analyze Note Stats",
              description: "查看当前笔记详细字数与阅读指标",
              icon: "bar-chart",
            },
          ],
          toolbarButtons: [
            { id: "stats-btn", commandId: "analyze-note", title: "Stats", icon: "bar-chart" },
          ],
          skins: [],
        },
        minAppVersion: "0.3.0",
        homepage: "https://github.com/Arisuilice/foldnote",
        tags: ["stats", "words", "analytics"],
      },
    },
    scriptCode: `module.exports = {
  activate(api) {
    api.commands.register("analyze-note", () => {
      const text = api.note.getContent();
      const cjk = (text.match(/[\\u4e00-\\u9fff\\u3400-\\u4dbf]/g) || []).length;
      const latinWords = (text.replace(/[\\u4e00-\\u9fff\\u3400-\\u4dbf]/g, " ").match(/[A-Za-z0-9_'-]+/g) || []).length;
      const lines = text ? text.split(/\\r?\\n/).length : 0;
      const paragraphs = text.trim() ? text.trim().split(/\\r?\\n\\s*\\r?\\n/).length : 0;
      const openTasks = (text.match(/^\\s*[-*+]\\s+\\[ \\]/gm) || []).length;
      const doneTasks = (text.match(/^\\s*[-*+]\\s+\\[[xX]\\]/gm) || []).length;
      const codeBlocks = Math.floor(((text.match(/^\\s*\`\`\`/gm) || []).length) / 2);
      const totalWords = cjk + latinWords;
      const mins = Math.max(1, Math.ceil(totalWords / 280));
      const report = [
        "# Note Analytics",
        "",
        "> Estimated reading time: **" + mins + " min** (" + totalWords + " words/CJK)",
        "",
        "| Metric | Value |",
        "| --- | ---: |",
        "| Characters | " + text.length + " |",
        "| CJK Characters | " + cjk + " |",
        "| English Words | " + latinWords + " |",
        "| Lines / Paragraphs | " + lines + " / " + paragraphs + " |",
        "| Fenced Code Blocks | " + codeBlocks + " |",
        "| Tasks Completed | " + doneTasks + " / " + (doneTasks + openTasks) + " |",
      ].join("\\n");
      api.ui.showPanel("Note Analytics", report);
      api.ui.toast(totalWords + " words · ~" + mins + " min read");
    });
  }
};`,
    styleCss: "",
    readmeMd: "# Word & Reading Stats\n\nDisplays CJK character count, English word count, task completion, and reading time.",
  },
  {
    entry: {
      featured: true,
      downloads: 3490,
      rating: 4.8,
      official: true,
      updatedAt: 1733000000000,
      manifest: {
        id: "task-organizer",
        name: "Task Organizer",
        version: "1.0.2",
        description: "一键整理 GFM 待办清单：未完成置顶、提取待办或批量重置勾选。",
        author: "FoldNote Official",
        category: "productivity",
        entry: "index.js",
        style: null,
        permissions: ["note:read", "note:write", "ui:panel", "ui:toolbar"],
        contributes: {
          commands: [
            { id: "sort-tasks", title: "Sort Tasks (Open First)", description: "将已完成任务移至列表底部" },
            { id: "extract-open", title: "Extract Open Tasks", description: "汇总所有未完成待办事项" },
            { id: "reset-tasks", title: "Uncheck All Tasks", description: "重置所有复选框为未完成" },
          ],
          toolbarButtons: [
            { id: "sort-tasks-btn", commandId: "sort-tasks", title: "Sort Tasks", icon: "check-square" },
          ],
          skins: [],
        },
        minAppVersion: "0.3.0",
        homepage: "https://github.com/Arisuilice/foldnote",
        tags: ["tasks", "todo", "gfm"],
      },
    },
    scriptCode: `module.exports = {
  activate(api) {
    api.commands.register("sort-tasks", () => {
      const lines = api.note.getContent().split(/\\r?\\n/);
      const out = [];
      let i = 0;
      let moved = 0;
      while (i < lines.length) {
        if (/^\\s*[-*+]\\s+\\[[ xX]\\]\\s+/.test(lines[i])) {
          const open = [];
          const done = [];
          while (i < lines.length && /^\\s*[-*+]\\s+\\[[ xX]\\]\\s+/.test(lines[i])) {
            if (/^\\s*[-*+]\\s+\\[[xX]\\]\\s+/.test(lines[i])) done.push(lines[i]);
            else open.push(lines[i]);
            i++;
          }
          moved += done.length;
          out.push(...open, ...done);
        } else {
          out.push(lines[i]);
          i++;
        }
      }
      api.note.setContent(out.join("\\n"));
      api.ui.toast("Sorted tasks (" + moved + " done moved down)");
    });
    api.commands.register("extract-open", () => {
      const open = api.note.getContent().split(/\\r?\\n/).filter(l => /^\\s*[-*+]\\s+\\[ \\]\\s+/.test(l));
      if (!open.length) { api.ui.toast("All tasks completed!"); return; }
      api.ui.showPanel("Open Tasks (" + open.length + ")", "# Open Tasks\\n\\n" + open.join("\\n"));
    });
    api.commands.register("reset-tasks", () => {
      const next = api.note.getContent().replace(/^(\\s*[-*+]\\s+)\\[[xX]\\]/gm, "$1[ ]");
      api.note.setContent(next);
      api.ui.toast("Reset all checkboxes");
    });
  }
};`,
    styleCss: "",
    readmeMd: "# Task Organizer\n\nSort, extract, and reset GFM task checklists.",
  },
  {
    entry: {
      featured: true,
      downloads: 5210,
      rating: 4.8,
      official: true,
      updatedAt: 1733000000000,
      manifest: {
        id: "json-formatter",
        name: "JSON & Code Beautifier",
        version: "1.0.0",
        description: "美化纯 JSON 文本或 Markdown 内嵌的 JSON 代码块。",
        author: "FoldNote Official",
        category: "developer",
        entry: "index.js",
        style: null,
        permissions: ["note:read", "note:write", "ui:toolbar"],
        contributes: {
          commands: [
            { id: "format-json", title: "Format JSON", description: "格式化 JSON 文本或 JSON 代码块" },
          ],
          toolbarButtons: [
            { id: "json-btn", commandId: "format-json", title: "JSON", icon: "braces" },
          ],
          skins: [],
        },
        minAppVersion: "0.3.0",
        homepage: "https://github.com/Arisuilice/foldnote",
        tags: ["json", "code", "formatter"],
      },
    },
    scriptCode: `module.exports = {
  activate(api) {
    api.commands.register("format-json", () => {
      const content = api.note.getContent();
      const trimmed = content.trim();
      if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
        try {
          api.note.setContent(JSON.stringify(JSON.parse(trimmed), null, 2));
          api.ui.toast("Formatted JSON");
          return;
        } catch (err) {
          api.ui.toast("Invalid JSON: " + err.message);
          return;
        }
      }
      let count = 0;
      const next = content.replace(/\`\`\`json\\r?\\n([\\s\\S]*?)\`\`\`/g, (full, body) => {
        try {
          count++;
          return "\`\`\`json\\n" + JSON.stringify(JSON.parse(body), null, 2) + "\\n\`\`\`";
        } catch {
          return full;
        }
      });
      if (count > 0) {
        api.note.setContent(next);
        api.ui.toast("Formatted " + count + " JSON block(s)");
      } else {
        api.ui.toast("No valid JSON found");
      }
    });
  }
};`,
    styleCss: "",
    readmeMd: "# JSON & Code Beautifier\n\nFormats raw JSON documents or fenced `json` code blocks.",
  },
  {
    entry: {
      featured: false,
      downloads: 2940,
      rating: 4.7,
      official: true,
      updatedAt: 1733000000000,
      manifest: {
        id: "daily-templates",
        name: "Daily Note Templates",
        version: "1.0.0",
        description: "快速插入日报模板、会议纪要框架或当前时间戳。",
        author: "FoldNote Official",
        category: "editor",
        entry: "index.js",
        style: null,
        permissions: ["note:read", "note:write"],
        contributes: {
          commands: [
            { id: "insert-standup", title: "Insert Daily Standup", description: "插入每日站会模板" },
            { id: "insert-meeting", title: "Insert Meeting Notes", description: "插入结构化会议纪要模板" },
            { id: "append-timestamp", title: "Append Timestamp", description: "在末尾追加当前时间" },
          ],
          toolbarButtons: [],
          skins: [],
        },
        minAppVersion: "0.3.0",
        homepage: "https://github.com/Arisuilice/foldnote",
        tags: ["template", "daily", "meeting"],
      },
    },
    scriptCode: `module.exports = {
  activate(api) {
    const today = () => new Date().toISOString().slice(0, 10);
    api.commands.register("insert-standup", () => {
      api.note.setContent("# Daily Standup · " + today() + "\\n\\n> Focus of the day\\n\\n## Done\\n- [x] \\n\\n## Next\\n- [ ] \\n\\n## Blockers\\n- None\\n");
      api.ui.toast("Inserted Daily Standup template");
    });
    api.commands.register("insert-meeting", () => {
      api.note.setContent("# Meeting Notes · " + today() + "\\n\\n> Participants & Goal\\n\\n## Agenda\\n1. \\n\\n## Decisions\\n- \\n\\n## Action Items\\n- [ ] @owner — task\\n");
      api.ui.toast("Inserted Meeting template");
    });
    api.commands.register("append-timestamp", () => {
      const stamp = new Date().toLocaleString();
      api.note.append("\\n\\n_" + stamp + "_");
      api.ui.toast("Timestamp appended");
    });
  }
};`,
    styleCss: "",
    readmeMd: "# Daily Note Templates\n\nInsert standup, meeting, and timestamp snippets.",
  },
  {
    entry: {
      featured: false,
      downloads: 2180,
      rating: 4.7,
      official: true,
      updatedAt: 1733000000000,
      manifest: {
        id: "table-align",
        name: "GFM Table Formatter",
        version: "1.0.0",
        description: "插入标准 Markdown 表格并自动对齐现有表格列宽。",
        author: "FoldNote Official",
        category: "markdown",
        entry: "index.js",
        style: null,
        permissions: ["note:read", "note:write"],
        contributes: {
          commands: [
            { id: "insert-table", title: "Insert 3-Column Table", description: "追加一个三列 GFM 表格" },
            { id: "align-tables", title: "Align Markdown Tables", description: "对齐当前笔记中的表格列" },
          ],
          toolbarButtons: [],
          skins: [],
        },
        minAppVersion: "0.3.0",
        homepage: "https://github.com/Arisuilice/foldnote",
        tags: ["table", "markdown", "format"],
      },
    },
    scriptCode: `module.exports = {
  activate(api) {
    api.commands.register("insert-table", () => {
      api.note.append("\\n\\n| Item | Status | Notes |\\n| --- | --- | --- |\\n| Task A | In Progress |  |\\n| Task B | Planned |  |");
      api.ui.toast("Inserted Markdown table");
    });
    api.commands.register("align-tables", () => {
      const lines = api.note.getContent().split(/\\r?\\n/);
      const out = [];
      let i = 0, formatted = 0;
      while (i < lines.length) {
        if (lines[i].trim().startsWith("|") && i + 1 < lines.length && /^\\s*\\|[\\s:|-]+\\|\\s*$/.test(lines[i + 1])) {
          const rows = [];
          while (i < lines.length && lines[i].trim().startsWith("|")) {
            rows.push(lines[i].trim().replace(/^\\||\\|$/g, "").split("|").map(c => c.trim()));
            i++;
          }
          const cols = Math.max(...rows.map(r => r.length));
          const widths = Array.from({ length: cols }, (_, c) => Math.max(3, ...rows.map((r, ri) => ri === 1 ? 3 : (r[c] || "").length)));
          rows.forEach((r, ri) => {
            const cells = widths.map((w, c) => ri === 1 ? "-".repeat(w) : (r[c] || "").padEnd(w, " "));
            out.push("| " + cells.join(" | ") + " |");
          });
          formatted++;
        } else {
          out.push(lines[i]);
          i++;
        }
      }
      if (formatted) {
        api.note.setContent(out.join("\\n"));
        api.ui.toast("Aligned " + formatted + " table(s)");
      } else {
        api.ui.toast("No GFM tables found");
      }
    });
  }
};`,
    styleCss: "",
    readmeMd: "# GFM Table Formatter\n\nInsert and column-align GitHub Flavored Markdown tables.",
  },
  {
    entry: {
      featured: true,
      downloads: 4390,
      rating: 4.9,
      official: true,
      updatedAt: 1733000000000,
      manifest: {
        id: "skin-cyberpunk",
        name: "Cyberpunk Neon Skin",
        version: "1.0.0",
        description: "主题插件示例：为 FoldNote 注入赛博朋克霓虹皮肤与微光排版。",
        author: "FoldNote Official",
        category: "theme",
        entry: "index.js",
        style: "style.css",
        permissions: ["theme:register"],
        contributes: {
          commands: [],
          toolbarButtons: [],
          skins: [CYBERPUNK_PLUGIN_SKIN],
        },
        minAppVersion: "0.3.0",
        homepage: "https://github.com/Arisuilice/foldnote",
        tags: ["skin", "theme", "cyberpunk", "neon"],
      },
    },
    scriptCode: `module.exports = {
  activate(api) {
    api.log("Cyberpunk Neon Skin pack activated");
  }
};`,
    styleCss: "",
    readmeMd: "# Cyberpunk Neon Skin\n\nContributes the Cyberpunk Neon custom skin via `manifest.contributes.skins`.",
  },
];

const installedMap = new Map<string, InstalledPlugin>();
const storageMap = new Map<string, unknown>();

export function mockListInstalledPlugins(): InstalledPlugin[] {
  return Array.from(installedMap.values()).map((p) => structuredClone(p));
}

export function mockPluginSkins(enabledIds: string[]): SkinDefinition[] {
  const enabled = new Set(enabledIds);
  const skins: SkinDefinition[] = [];
  for (const plugin of installedMap.values()) {
    if (!enabled.has(plugin.manifest.id)) continue;
    for (const skin of plugin.manifest.contributes.skins) {
      skins.push({
        ...structuredClone(skin),
        builtin: false,
        source: `plugin:${plugin.manifest.id}`,
      });
    }
  }
  return skins;
}

export function mockListMarketplacePlugins(
  query?: string,
  category?: string
): MarketplacePluginEntry[] {
  const q = query?.trim().toLowerCase() ?? "";
  const cat = category?.trim().toLowerCase() ?? "";
  return BUNDLED_CATALOG.filter(({ entry }) => {
    if (cat && cat !== "all") {
      if (cat === "featured" && !entry.featured) return false;
      if (cat !== "featured" && entry.manifest.category.toLowerCase() !== cat) return false;
    }
    if (!q) return true;
    const hay = [
      entry.manifest.id,
      entry.manifest.name,
      entry.manifest.description,
      entry.manifest.author,
      ...entry.manifest.tags,
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  }).map(({ entry }) => {
    const installed = installedMap.get(entry.manifest.id);
    return {
      ...structuredClone(entry),
      installed: Boolean(installed),
      installedVersion: installed?.manifest.version ?? null,
      updateAvailable: Boolean(installed && installed.manifest.version !== entry.manifest.version),
    };
  });
}

export function mockInstallMarketplacePlugin(pluginId: string): InstalledPlugin {
  const found = BUNDLED_CATALOG.find((item) => item.entry.manifest.id === pluginId);
  if (!found) throw new Error(`Marketplace plugin '${pluginId}' not found`);
  const now = Date.now();
  const plugin: InstalledPlugin = {
    manifest: structuredClone(found.entry.manifest),
    enabled: true,
    source: "marketplace",
    installDir: `browser-mock://plugins/${pluginId}`,
    installedAt: now,
    updatedAt: now,
    scriptCode: found.scriptCode,
    styleCss: found.styleCss || null,
    loadError: null,
  };
  installedMap.set(pluginId, plugin);
  return structuredClone(plugin);
}

export function mockUninstallPlugin(pluginId: string) {
  installedMap.delete(pluginId);
}

export function mockSetPluginEnabled(pluginId: string, enabled: boolean) {
  const plugin = installedMap.get(pluginId);
  if (!plugin) throw new Error(`Plugin '${pluginId}' not found`);
  plugin.enabled = enabled;
}

export function mockScaffoldPlugin(req: PluginScaffoldRequest): InstalledPlugin {
  const id = req.id.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-_]{1,63}$/.test(id)) {
    throw new Error("Plugin ID must match ^[a-z0-9][a-z0-9-_]{1,63}$");
  }
  if (installedMap.has(id)) throw new Error(`Plugin '${id}' already exists`);
  const now = Date.now();
  const isSkin = req.template === "skin";
  const manifest = {
    id,
    name: req.name.trim() || id,
    version: "0.1.0",
    description: req.description.trim() || "Custom FoldNote plugin",
    author: req.author.trim() || "Developer",
    category: isSkin ? "theme" : req.template === "markdown" ? "markdown" : "utility",
    entry: "index.js",
    style: "style.css",
    permissions: isSkin ? ["theme:register"] : ["note:read", "note:write", "ui:toolbar", "ui:panel"],
    contributes: {
      commands: isSkin
        ? []
        : [
            {
              id: "run",
              title: `Run ${req.name.trim() || id}`,
              description: req.description.trim() || "Execute custom plugin action",
            },
          ],
      toolbarButtons: isSkin
        ? []
        : [{ id: "main-btn", commandId: "run", title: (req.name.trim() || id).slice(0, 14) }],
      skins: isSkin
        ? [
            {
              ...structuredClone(CYBERPUNK_PLUGIN_SKIN),
              id: `plugin-${id}`,
              name: req.name.trim() || id,
              description: req.description.trim() || "Plugin-contributed skin",
              author: req.author.trim() || "Developer",
              source: `plugin:${id}`,
            },
          ]
        : [],
    },
    minAppVersion: "0.3.0",
    tags: [req.template, "custom"],
  };
  const scriptCode = isSkin
    ? `module.exports = {\n  activate(api) {\n    api.log("${manifest.name} skin registered");\n  }\n};\n`
    : req.template === "markdown"
    ? `module.exports = {\n  activate(api) {\n    api.commands.register("run", () => {\n      const text = api.note.getContent();\n      api.note.setContent(text.trimEnd() + "\\n\\n---\\n_Processed by ${manifest.name}_\\n");\n      api.ui.toast("${manifest.name} applied");\n    });\n  }\n};\n`
    : `module.exports = {\n  activate(api) {\n    api.commands.register("run", () => {\n      const text = api.note.getContent();\n      api.ui.showPanel("${manifest.name}", "# ${manifest.name}\\n\\nCurrent note length: **" + text.length + "** chars.");\n      api.ui.toast("${manifest.name} executed");\n    });\n  }\n};\n`;
  const plugin: InstalledPlugin = {
    manifest,
    enabled: true,
    source: "scaffold",
    installDir: `browser-mock://plugins/${id}`,
    installedAt: now,
    updatedAt: now,
    scriptCode,
    styleCss: "",
    loadError: null,
  };
  installedMap.set(id, plugin);
  return structuredClone(plugin);
}

export function mockGetPluginSource(pluginId: string): PluginSourceFiles {
  const plugin = installedMap.get(pluginId);
  if (!plugin) throw new Error(`Plugin '${pluginId}' not found`);
  return {
    manifestJson: JSON.stringify(plugin.manifest, null, 2),
    scriptCode: plugin.scriptCode,
    styleCss: plugin.styleCss ?? "",
    readmeMd: `# ${plugin.manifest.name}\n\n${plugin.manifest.description}\n`,
  };
}

export function mockSavePluginSource(
  pluginId: string,
  files: PluginSourceFiles
): InstalledPlugin {
  const existing = installedMap.get(pluginId);
  if (!existing) throw new Error(`Plugin '${pluginId}' not found`);
  const parsed = JSON.parse(files.manifestJson);
  if (parsed.id !== pluginId) throw new Error("Manifest id cannot be changed");
  existing.manifest = parsed;
  existing.scriptCode = files.scriptCode;
  existing.styleCss = files.styleCss || null;
  existing.updatedAt = Date.now();
  return structuredClone(existing);
}

export function mockGetPluginStorage(pluginId: string): unknown {
  return structuredClone(storageMap.get(pluginId) ?? {});
}

export function mockSetPluginStorage(pluginId: string, data: unknown) {
  storageMap.set(pluginId, structuredClone(data));
}
