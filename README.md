<p align="center">
  <img src="./assets/icon.png" width="88" height="88" alt="FoldNote Icon" />
</p>

<h1 align="center">FoldNote</h1>

<p align="center">
  <strong>A minimalist, always-on-top Windows floating Markdown clipboard card.</strong><br />
  Fold away into a whisper-quiet pill. Expand in one click. Capture, edit, and copy or cut Markdown without breaking flow.
</p>

<p align="center">
  <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-v2-111111?style=flat-square" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-111111?style=flat-square" alt="React 19" />
  <img src="https://img.shields.io/badge/Rust-Native%20Win32-111111?style=flat-square" alt="Rust Win32" />
  <img src="https://img.shields.io/badge/Platform-Windows-111111?style=flat-square" alt="Windows" />
  <img src="https://img.shields.io/badge/License-MIT-111111?style=flat-square" alt="MIT License" />
</p>

---

## Preview

<p align="center">
  <img src="./assets/preview.png" width="100%" alt="FoldNote floating note card and split-view Markdown editor" />
</p>

---

## Features

- **Three-State Frameless Floating Window (Edge Snapping + Auto-Collapse)**
  - **Collapsed Pill (`232 × 38 px`)** — Stays unobtrusively docked to your desktop edge with a clickable **Auto / Manual** toggle and 1-line summary. Drag near the left or right screen edge to **auto-snap**, or single-click to expand.
  - **Compact Floating Card (`368 × 480 px`)** — Editorial Markdown rendering with GFM tables, code blocks, quotes, and clickable task checkboxes. Double-click anywhere in the card body to edit inline; **click outside to auto-collapse** back into the pill.
  - **Expanded Split-View Editor (`880 × 600 px`)** — Distraction-free `Edit` / `Split` / `Preview` workspace with real-time synchronized Markdown rendering.
- **Event-Driven Clipboard Capture (Auto & Manual)**
  - Uses native Windows `AddClipboardFormatListener` (`WM_CLIPBOARDUPDATE`) for zero-polling, instant clipboard capture.
  - One-click toggle between **Auto-Paste** (emerald indicator) and **Manual Paste** from both the expanded header and the **collapsed pill**.
  - **Self-Write Suppression** — Copying or cutting from FoldNote itself records a content hash, clipboard sequence number, and time guard so your own actions never echo back as an auto-paste.
- **One-Click Copy, Cut, History & Permanent Archive**
  - Edit directly in the mini-card or expanded workbench, then **Copy**, **Cut** (copies and clears the card), or **Archive** (`Ctrl + S`) in one click.
  - Automatic 20-entry local **History** snapshots (with one-click archive rescue) and an ephemeral **Undo** toast whenever auto-paste or cut replaces content.
  - **Git-versioned archives** — Open an archive to link it to the editor. The strip shows its version, short commit hash, and any uncommitted edits. Press `Ctrl + S` to commit immediately, or choose **Commit** in the strip to enter a message. **Save as New** starts a separate archive. **Detach** keeps the text as a scratch note.
  - **Git Versions** shows the commit timeline and numbered line diffs. **Load in Editor** opens an old version as a draft. **Rollback** adds a revert commit and preserves the full timeline. FoldNote uses a local revision store when Git is unavailable.
  - **Clear** empties and detaches the card while preserving the clipboard. Click **Undo** in the toast or recover the text from History.
- **Pure Minimalist Monochrome Design**
  - Matte dark mode by default (`#111111` surface, `#262626` hairline dividers, `#F5F5F5` typography) with a pure white light mode. Open the header **Settings** gear to choose a theme, enable **Launch at Startup**, or choose **Mini Capsule**. The 68 × 28 px mini pill lets you click the status dot (or right-click) to toggle Auto / Manual, click to expand, and drag to snap to an edge. Settings also shows local IPC and Git status and can copy a CLI command.
- **Native Desktop Ergonomics**
  - Global shortcut (`Alt + Shift + Space`), native System Tray menu, DPI-aware multi-monitor bounds clamping, and atomic local persistence at `%APPDATA%\foldnote\state.json`.

---

## Keyboard Shortcuts

| Shortcut | Scope | Action |
| :--- | :--- | :--- |
| `Alt + Shift + Space` | Global (OS-wide) | Toggle expand / collapse from anywhere |
| `Ctrl + E` | In-window | Toggle between Compact Card and Expanded Editor |
| `Ctrl + 1` / `2` / `3` | Expanded Editor | Switch `Edit` / `Split` / `Preview` layout |
| `Ctrl + S` | In-window | Archive a scratch note or commit the linked archive |
| `Ctrl + Shift + C` | In-window | One-click **Copy** entire Markdown note |
| `Ctrl + Shift + X` | In-window | One-click **Cut** entire Markdown note and clear card |
| `Ctrl + Shift + Backspace` / `Ctrl + Shift + Delete` | In-window | Clear the card with Undo |
| `Ctrl + V` | Preview mode | Manual paste from system clipboard |
| `Ctrl + B` / `I` / `K` | Editor | Wrap selection with `**bold**`, `*italic*`, or `` `code` `` |
| `Esc` | In-window | Dismiss the open panel → exit inline edit → shrink to Compact Card → collapse to Pill |

---

## Getting Started

### Prerequisites

- **Windows 10 / 11** (with WebView2 Runtime, pre-installed on modern Windows)
- **Node.js** `>= 20`
- **Rust** toolchain (`rustc` + `cargo`, MSVC target `x86_64-pc-windows-msvc`)

### Install & Run in Development

```bash
npm install
npm run tauri dev
```

### Build Standalone Release Executable

```bash
npm run build
npx tauri build --no-bundle
```

The standalone native executable will be generated at:

```text
src-tauri/target/release/foldnote.exe
```

### Install the CLI and agent skill

From the repository root in PowerShell, run:

```powershell
.\scripts\install-cli-and-skill.ps1
```

The installer builds the release CLI, copies it to `%LOCALAPPDATA%\FoldNote\bin`, adds that directory to your user PATH, and installs the [FoldNote skill](./skills/foldnote/SKILL.md) in both `~/.agents/skills/foldnote` and `~/.codex/skills/foldnote`. Use `-SkipBuild` to install an existing release or debug binary. The skill lets agents deliver a Markdown report or checklist directly to the card.

| Command | Example |
| --- | --- |
| Write a UTF-8 file and open the running card | `foldnote-cli write --file report.md --title "Task report" --archive --open compact --json` |
| Read or clear the current note | `foldnote-cli read --json` · `foldnote-cli clear --json` |
| Find and update an archive | `foldnote-cli archive list --json` · `foldnote-cli archive save --id ID --file report.md --message "Update findings" --json` |
| Inspect and revert revisions | `foldnote-cli archive log ID` · `foldnote-cli archive diff ID HASH` · `foldnote-cli archive rollback ID HASH` |
| Open the interactive terminal dashboard | `foldnote-cli ui` |

With the desktop app running, CLI writes reach the card over local IPC and offer Undo. With the app closed, the CLI writes to the same local notebook. JSON output reports `live` so scripts can tell which occurred.

### Run Tests & Checks

```bash
# Frontend TypeScript check & production bundle
npm run build

# Backend Rust unit tests (state, persistence, clipboard suppression, DPI geometry)
cd src-tauri && cargo test
```

---

## Project Structure

```text
foldnote/
├── assets/                     # README icon and UI preview images
├── src/                        # React 19 + TypeScript + Tailwind CSS v4 frontend
│   ├── components/
│   │   ├── CollapsedPill.tsx   # Compact floating edge pill (drag vs click)
│   │   ├── CompactCard.tsx     # Mini floating card (Markdown render & inline edit)
│   │   ├── ExpandedWorkbench.tsx # 50/50 split-view focus editor
│   │   ├── MarkdownView.tsx    # GFM renderer with interactive task checkboxes
│   │   ├── HistoryPopover.tsx  # 20-item local snapshot drawer (with archive action)
│   │   ├── ArchivePopover.tsx  # Linked archives, revision timeline and diff
│   │   └── ToastBar.tsx        # Minimal undoable status toast
│   ├── lib/
│   │   ├── ipc.ts              # Typed Tauri v2 IPC bridge + browser mock fallback
│   │   └── markdown.ts         # Preview extraction & checkbox toggling helpers
│   ├── App.tsx                 # State sync, shortcuts & event subscriptions
│   ├── index.css               # Minimalist monochrome tokens & prose typography
│   └── types.ts                # Shared frontend/backend wire types
├── src-tauri/                  # Tauri v2 native Windows Rust backend
│   ├── src/
│   │   ├── clipboard.rs        # Win32 AddClipboardFormatListener + self-write guard
│   │   ├── commands.rs         # Tauri IPC commands & rollback-safe mutations
│   │   ├── persistence.rs      # Atomic JSON state store (%APPDATA%\foldnote)
│   │   ├── state.rs            # Snapshot state, history deduplication & previews
│   │   ├── tray.rs             # System tray icon & menu handlers
│   │   ├── window.rs           # 3-mode sizing, corner anchoring & DPI clamping
│   │   └── lib.rs              # App lifecycle & global shortcut registration
│   ├── capabilities/           # Tauri v2 security capability definitions
│   ├── icons/                  # Multi-resolution PNG & Windows ICO assets
│   └── tauri.conf.json         # Frameless transparent always-on-top window config
├── LICENSE                     # MIT License
├── README.md                   # English documentation
└── README.zh-CN.md             # Simplified Chinese documentation
```

---

## Tech Stack

- **Desktop Runtime**: [Tauri v2](https://v2.tauri.app/) (Rust + Windows WebView2)
- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, `react-markdown`, `remark-gfm`, `lucide-react`
- **Native Windows Integration**: `windows-sys` (`WM_CLIPBOARDUPDATE`), `tauri-plugin-global-shortcut`, Tauri System Tray

---

## License

MIT License. Feel free to use, modify, and distribute.
