---
name: foldnote
description: Use foldnote-cli when the user wants a Markdown report, task completion summary (任务汇报 / 总结文档), checklist, draft, or note delivered to the FoldNote floating card or its local Git-versioned archive.
---

# Deliver a FoldNote card

Find `foldnote-cli` on PATH first. On Windows, also check `%LOCALAPPDATA%\FoldNote\bin\foldnote-cli.exe`, then `src-tauri\target\release\foldnote-cli.exe` and `src-tauri\target\debug\foldnote-cli.exe` in the FoldNote checkout. For an absolute path in PowerShell, invoke it with `& $cli`.

## Write and surface a report

Use an H1 title and a one-sentence blockquote summary. Use GFM checkboxes for tasks or a short table for comparable results. Keep the first screen readable in the compact card.

For Chinese or multiline Markdown on Windows, pass a UTF-8 file directly. This also preserves exact line endings. For example, with Markdown in `$report`:

```powershell
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::InputEncoding
[IO.File]::WriteAllText((Join-Path $PWD 'report.md'), $report, $OutputEncoding)
foldnote-cli write --file report.md --title "任务汇报" --archive --open compact --json
```

With an existing UTF-8 file, run only the last command. In Bash, supply UTF-8 stdin:

```bash
foldnote-cli write --stdin --title "任务汇报" --archive --open compact --json < report.md
```

A successful JSON response has `ok: true`. `live: true` means the running app received the change. Offline writes persist for the next launch. To show the card immediately, open FoldNote, or use `--launch` when the desktop executable is beside the CLI. Add `--focus` if focus was requested. Omit `--archive` for a scratch note.

## Work with a versioned archive

Use `archive list` to resolve the archive ID, then pass it explicitly when updating the same report. Saving an archive by ID also updates the card when that archive is linked.

```text
foldnote-cli archive list --query "任务汇报" --json
foldnote-cli archive save --id <id> --file report.md --message "更新结论" --json
foldnote-cli archive log <id> --json
foldnote-cli archive diff <id> <hash> --json
foldnote-cli archive show <id> --rev <hash> --json
foldnote-cli archive rollback <id> <hash> --json
```

Replace the angle-bracketed placeholders with returned values. Diff compares with the parent by default; use `--compare-to <hash>` for another base. Rollback adds a revert commit and preserves later revisions.

Read the current card with `foldnote-cli read --json`. To clear it, use `foldnote-cli clear --json`. Clear remembers the previous text in History and detaches the card from its archive.
