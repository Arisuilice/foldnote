<p align="center">
  <img src="./assets/icon.png" width="88" height="88" alt="FoldNote 图标" />
</p>

<h1 align="center">FoldNote · 折笺</h1>

<p align="center">
  <strong>极简主义 Windows 桌面常驻 Markdown 浮窗卡片</strong><br />
  平常折叠为边缘胶囊，一键展开阅读与修改，复制自动粘贴，改完一键复制或剪切。
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-v2-111111?style=flat-square" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-111111?style=flat-square" alt="React 19" />
  <img src="https://img.shields.io/badge/Rust-Native%20Win32-111111?style=flat-square" alt="Rust Win32" />
  <img src="https://img.shields.io/badge/Platform-Windows-111111?style=flat-square" alt="Windows" />
  <img src="https://img.shields.io/badge/License-MIT-111111?style=flat-square" alt="MIT License" />
</p>

---

## 界面预览

<p align="center">
  <img src="./assets/preview-dark.jpg" width="100%" alt="FoldNote 极简深色放大双栏编辑态" />
</p>

<p align="center">
  <img src="./assets/preview-light.jpg" width="100%" alt="FoldNote 极简浅色折叠胶囊与小卡片态" />
</p>

---

## 核心特性

- **三态无边框置顶浮窗（自动贴边吸附 + 失焦折叠）**
  - **折叠胶囊态（`232 × 38 px`）**：常驻桌面边缘不遮挡视线，内置 **Auto / Manual 快捷切换按钮** 与首行摘要；拖动靠近屏幕左右两侧时**自动吸附贴边**，**单击即刻展开**。
  - **展开小卡片态（`368 × 480 px`）**：完整渲染 GFM Markdown（标题、引用、表格、代码块、**可点击勾选的待办清单**），**双击正文直接原地修改**，点击窗口外部时**自动折叠为胶囊**。
  - **放大分屏编辑态（`880 × 600 px`）**：支持 `Edit` / `Split` / `Preview` 三种布局，默认左右 50/50 实时双栏同步预览，适合长文本精细编辑。
- **Windows 原生事件驱动剪贴板监听（自动 / 手动可调）**
  - 底层通过 Win32 `AddClipboardFormatListener`（`WM_CLIPBOARDUPDATE`）零轮询实时捕获系统剪贴板文本。
  - 无论在**折叠胶囊态**还是展开态，均可一键切换 **自动粘贴（Auto）** 与 **手动粘贴（Manual）** 模式，手动模式下随时点击粘贴图标或按 `Ctrl + V` 拉取。
  - **自写抑制机制**：在本卡片内点击「复制」或「剪切」写入剪贴板时，后端结合内容哈希、剪贴板序列号与时间窗屏蔽回声，**绝不触发自我回贴死循环**。
- **一键复制 / 剪切、历史快照与永久归档**
  - 编辑完成后直接点击底栏 **Copy**（一键复制）、**Cut**（一键剪切并清空卡片）或 **Archive**（一键归档，`Ctrl + S`）。
  - 自动保存最近 **20 条历史快照**（支持悬停一键转存至归档），自动覆盖或剪切清空后顶部弹出极简微提示条，支持一键 **Undo（撤销）** 恢复。
  - **永久归档箱**：支持将常用笔记、提示词或清单归档持久化保存，支持搜索过滤、一键恢复、直接复制或删除。
- **纯黑白极简视觉体系**
  - 默认极简暗色磨砂风格（`#111111` 主背景、`#262626` 发丝边框、`#F5F5F5` 高对比文字），支持一键切换极简纯白浅色模式。
- **轻量原生体验**
  - 全局快捷键 `Alt + Shift + Space` 随时唤起/折叠、系统托盘菜单、多显示器 DPI 自适应防溢出、配置与内容自动原子持久化至 `%APPDATA%\foldnote\state.json`。

---

## 快捷键一览

| 快捷键 | 生效范围 | 功能说明 |
| :--- | :--- | :--- |
| `Alt + Shift + Space` | 全局（任意窗口） | 一键展开 / 折叠浮窗 |
| `Ctrl + E` | 应用内 | 小卡片态 ↔ 放大分屏编辑态切换 |
| `Ctrl + 1` / `2` / `3` | 放大编辑态 | 切换 `Edit` / `Split` / `Preview` 视图 |
| `Ctrl + S` | 应用内 | 一键**归档**当前 Markdown 内容 |
| `Ctrl + Shift + C` | 应用内 | 一键**复制**当前 Markdown 全文 |
| `Ctrl + Shift + X` | 应用内 | 一键**剪切**当前全文并清空卡片 |
| `Ctrl + V` | 预览态 | 手动从系统剪贴板粘贴内容 |
| `Ctrl + B` / `I` / `K` | 编辑态 | 选中文本快捷包裹 `**粗体**`、`*斜体*`、`` `代码` `` |
| `Esc` | 应用内 | 退出原地编辑 → 收回小卡片 → 折叠为胶囊 |

---

## 快速开始

### 环境要求

- **Windows 10 / 11**（需 WebView2 运行时，现代 Windows 系统已内置）
- **Node.js** `>= 20`
- **Rust 工具链**（`rustc` + `cargo`，MSVC 目标 `x86_64-pc-windows-msvc`）

### 安装依赖与开发调试

```bash
npm install
npm run tauri dev
```

### 构建独立 Release 可执行文件

```bash
npm run build
npx tauri build --no-bundle
```

构建完成后可直接运行原生单文件程序：

```text
src-tauri/target/release/foldnote.exe
```

### 运行校验与单元测试

```bash
# 前端 TypeScript 类型检查与生产打包
npm run build

# 后端 Rust 单元测试（状态、持久化、自写抑制、多屏 DPI 边界钳位）
cd src-tauri && cargo test
```

---

## 项目结构

```text
foldnote/
├── assets/                       # README 展示用图标与界面预览图
├── src/                          # React 19 + TypeScript + Tailwind CSS v4 前端
│   ├── components/
│   │   ├── CollapsedPill.tsx     # 折叠胶囊态（拖拽与单击区分）
│   │   ├── CompactCard.tsx       # 展开小卡片态（渲染、双击快编、一键复制/剪切）
│   │   ├── ExpandedWorkbench.tsx # 放大分屏编辑工作台（Edit/Split/Preview）
│   │   ├── MarkdownView.tsx      # GFM 渲染器与可交互待办复选框
│   │   ├── HistoryPopover.tsx    # 最近 20 条剪贴历史快照浮层（支持一键转存归档）
│   │   ├── ArchivePopover.tsx    # 永久归档箱浮层（搜索、恢复、复制、删除）
│   │   └── ToastBar.tsx          # 支持即时撤销的极简微提示条
│   ├── lib/
│   │   ├── ipc.ts                # 类型安全的 Tauri v2 IPC 桥接（含浏览器降级 Mock）
│   │   └── markdown.ts           # 首行摘要提取与待办勾选同步工具
│   ├── App.tsx                   # 全局状态同步、快捷键与后端事件监听
│   ├── index.css                 # 极简双色设计令牌与 Markdown 排版样式
│   └── types.ts                  # 前后端共享数据类型定义
├── src-tauri/                    # Tauri v2 原生 Windows Rust 后端
│   ├── src/
│   │   ├── clipboard.rs          # Win32 AddClipboardFormatListener 与自写抑制
│   │   ├── commands.rs           # 12 个 Tauri IPC 命令与事务回滚保护
│   │   ├── persistence.rs        # 原子写入 JSON 持久化（%APPDATA%\foldnote）
│   │   ├── state.rs              # 状态快照、历史去重与摘要生成
│   │   ├── tray.rs               # Windows 系统托盘与菜单事件
│   │   ├── window.rs             # 三态窗口尺寸、角落锚点与 DPI 防溢出计算
│   │   └── lib.rs                # 应用初始化与全局快捷键注册
│   ├── capabilities/             # Tauri v2 窗口与事件权限配置
│   ├── icons/                    # 多分辨率 PNG 与 Windows ICO 图标资源
│   └── tauri.conf.json           # 无边框透明置顶窗口配置
├── LICENSE                       # MIT 开源协议
├── README.md                     # 英文开源说明文档
└── README.zh-CN.md               # 中文开源说明文档
```

---

## 技术栈

- **桌面端框架**：[Tauri v2](https://v2.tauri.app/)（Rust + Windows WebView2）
- **前端栈**：React 19、TypeScript、Vite 6、Tailwind CSS v4、`react-markdown`、`remark-gfm`、`lucide-react`
- **Windows 原生集成**：`windows-sys`（`WM_CLIPBOARDUPDATE`）、`tauri-plugin-global-shortcut`、系统托盘

---

## 开源协议

基于 [MIT License](https://opensource.org/licenses/MIT) 开源，欢迎自由使用、修改与二次开发。
