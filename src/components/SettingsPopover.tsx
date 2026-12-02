import { useEffect, useState } from "react";
import { Blocks, ChevronRight, Copy, Palette, X } from "lucide-react";
import { copyPlainText, getRuntimeInfo } from "../lib/ipc";
import type { RuntimeInfoSummary, SkinDefinition } from "../types";

interface Props {
  skins: SkinDefinition[];
  activeSkinId: string;
  activePluginCount: number;
  miniCapsule: boolean;
  launchAtStartup: boolean;
  onSelectSkin: (skinId: string) => void;
  onOpenSkinStudio: () => void;
  onOpenPluginHub: () => void;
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
        {title}{" "}
        <span lang="zh-CN" className="ml-1 text-[10px] text-[var(--text-secondary)]">
          {chineseTitle}
        </span>
        <small lang="zh-CN">{subtitle}</small>
      </span>
      <span className="fn-switch" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

export function SettingsPopover({
  skins,
  activeSkinId,
  activePluginCount,
  miniCapsule,
  launchAtStartup,
  onSelectSkin,
  onOpenSkinStudio,
  onOpenPluginHub,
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

  const activeSkin = skins.find((s) => s.id === activeSkinId) ?? skins[0];

  return (
    <section
      aria-label="Settings"
      className="fn-popover fn-settings absolute top-[46px] right-[12px] z-30 w-[282px] fn-scroll"
    >
      <header className="fn-popover-header">
        <h2>Settings</h2>
        <button className="fn-icon" onClick={onClose} aria-label="Close settings">
          <X size={13} />
        </button>
      </header>

      {/* Quick Skin Swatches + Studio */}
      <div className="px-3 py-2.5 space-y-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12px] font-medium">
              Skin{" "}
              <span lang="zh-CN" className="ml-1 text-[10px] text-[var(--text-secondary)]">
                皮肤主题
              </span>
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {activeSkin ? activeSkin.name : activeSkinId}
            </div>
          </div>
          <button
            type="button"
            className="fn-small-button"
            onClick={onOpenSkinStudio}
          >
            <Palette size={11} />
            Skin Studio
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
          {skins.slice(0, 10).map((skin) => (
            <button
              key={skin.id}
              type="button"
              className="fn-skin-swatch"
              data-active={skin.id === activeSkinId}
              title={`${skin.name} · ${skin.description}`}
              aria-label={`Use ${skin.name} skin`}
              style={{ backgroundColor: skin.tokens.bgSolid }}
              onClick={() => onSelectSkin(skin.id)}
            >
              <span
                className="w-[7px] h-[7px] rounded-full"
                style={{ backgroundColor: skin.tokens.accent }}
              />
            </button>
          ))}
        </div>
      </div>

      {/* Plugin Market & Dev Studio Entry */}
      <button
        type="button"
        className="fn-settings-row w-full text-left hover:bg-[var(--bg-subtle)] cursor-pointer"
        onClick={onOpenPluginHub}
      >
        <span className="flex items-center gap-2">
          <Blocks size={14} style={{ color: "var(--accent)" }} />
          <span>
            Plugin Market{" "}
            <span lang="zh-CN" className="ml-1 text-[10px] text-[var(--text-secondary)]">
              插件市场与开发
            </span>
            <small>{activePluginCount} active plugin(s)</small>
          </span>
        </span>
        <ChevronRight size={13} className="text-[var(--text-muted)]" />
      </button>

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
