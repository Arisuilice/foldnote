import { useEffect, useState } from "react";
import { Copy, Moon, Sun, X } from "lucide-react";
import { copyPlainText, getRuntimeInfo } from "../lib/ipc";
import type { RuntimeInfoSummary, ThemeMode } from "../types";

interface Props {
  theme: ThemeMode;
  miniCapsule: boolean;
  launchAtStartup: boolean;
  onTheme: (theme: ThemeMode) => void;
  onMiniCapsule: (enabled: boolean) => void;
  onLaunchAtStartup: (enabled: boolean) => void;
  onToast: (message: string) => void;
  onClose: () => void;
}

function SwitchRow({
  title,
  chineseTitle,
  subtitle,
  checked,
  onChange,
}: {
  title: string;
  chineseTitle: string;
  subtitle: string;
  checked: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="fn-settings-row w-full text-left"
      role="switch"
      aria-label={title}
      title={chineseTitle}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span>
        {title} <span lang="zh-CN" className="ml-1 text-[10px] text-[var(--text-secondary)]">{chineseTitle}</span>
        <small lang="zh-CN">{subtitle}</small>
      </span>
      <span className="fn-switch" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

export function SettingsPopover({
  theme,
  miniCapsule,
  launchAtStartup,
  onTheme,
  onMiniCapsule,
  onLaunchAtStartup,
  onToast,
  onClose,
}: Props) {
  const [info, setInfo] = useState<RuntimeInfoSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    getRuntimeInfo().then(
      (value) => {
        if (active) setInfo(value);
      },
      () => {
        if (active) setFailed(true);
      }
    );
    return () => {
      active = false;
    };
  }, []);
  async function copyCommand() {
    try {
      await copyPlainText("foldnote-cli write --stdin --archive --open compact");
      onToast("CLI command copied");
    } catch {
      onToast("Could not copy CLI command");
    }
  }
  return (
    <section
      aria-label="Settings"
      className="fn-popover fn-settings absolute top-[46px] right-[12px] z-30 w-[268px] fn-scroll"
    >
      <header className="fn-popover-header">
        <h2>Settings</h2>
        <button className="fn-icon" onClick={onClose} aria-label="Close settings">
          <X size={13} />
        </button>
      </header>
      <div className="fn-settings-row">
        <span>
          Theme<small lang="zh-CN">外观主题</small>
        </span>
        <div className="fn-segments" role="group" aria-label="Theme">
          {(["dark", "light"] as const).map((value) => {
            const Icon = value === "dark" ? Moon : Sun;
            return (
              <button key={value} aria-pressed={theme === value} onClick={() => onTheme(value)}>
                <Icon size={12} />
                {value === "dark" ? "Dark" : "Light"}
              </button>
            );
          })}
        </div>
      </div>
      <SwitchRow
        title="Mini Capsule"
        chineseTitle="小胶囊模式"
        subtitle="68×28 极简胶囊形态"
        checked={miniCapsule}
        onChange={onMiniCapsule}
      />
      <SwitchRow
        title="Launch at Startup"
        chineseTitle="开机自启"
        subtitle="开机自动启动 FoldNote"
        checked={launchAtStartup}
        onChange={onLaunchAtStartup}
      />
      <div className="fn-settings-row">
        <div>
          CLI &amp; Agent Skill
          <small className="flex items-center gap-1.5 fn-mono" role="status">
            {info ? (
              <>
                <i className="fn-dot" data-live={info.ipcActive} />
                {info.ipcActive ? `IPC :${info.ipcPort}` : "IPC offline"}
                <span className="fn-badge">{info.gitBackend}</span>
              </>
            ) : failed ? (
              "Status unavailable"
            ) : (
              "Checking IPC…"
            )}
          </small>
        </div>
        <button className="fn-small-button" onClick={copyCommand}>
          <Copy size={11} />
          Copy CLI
        </button>
      </div>
    </section>
  );
}
