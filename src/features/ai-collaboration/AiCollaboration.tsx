import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { platform } from "../../platform";
import type { SkillChanges, SkillClient, SkillRow } from "../../platform/updateTypes";
import "./aiCollaboration.css";

const noticeKey = "hakurou.aiCollaboration.seenVersion";
const names: Partial<Record<SkillClient,string>> = { codex: "Codex", claude: "Claude Code", gemini: "Gemini CLI", opencode: "OpenCode", agents: ".agents" };
const copy = {
  zh: {
    title: "AI 协作", question: "要启用或调整 AI 协作吗？", choose: "选择工具", later: "暂不调整",
    intro: "让 AI 读写 Paper 中的 Markdown 草稿，协作编辑 Word、PPT，查看版本历史。也支持 Word 模板导出和 MathType 转换。",
    tip: "勾选后应用即可安装。取消勾选会移除对应工具里的官方版。已启用的原版随 Paper 更新。",
    absent: "未启用", current: "已启用", eligible: "可更新", blocked: "无法安全修改，已保留", custom: "定制版或多个旧版",
    shared: "共享目录，可能影响多个工具", migrate: "备份旧版并改用官方版",
    warning: "迁移会把该工具里的旧版 Hakurou 技能移到配置目录的 .hakurou-backups 下。定制功能不会自动合并。",
    empty: "未检测到工具。可先启动一次 AI 工具，再重新检测，或手动选择目录。",
    add: "选择技能目录…", unmanaged: "已有原版，未接管",
    folder: "请选择该工具用于安装技能的 skills 文件夹，不能选择快捷方式或单个技能。",
    extra: "其他工具请选它的 skills 文件夹。请确认工具支持 SKILL.md，再勾选并应用。",
    help: "可随时在「帮助 → AI 协作」调整。", loading: "正在检测本机工具…", saving: "正在应用…",
    failed: "部分设置未完成。请重新检测，核对本机目录是否可写或已变化。",
    node: "需要 Node.js 18 或更高版本，请安装后重试。", unsupported: "当前构建暂不支持本机安装。",
    done: "设置已保存。请重新加载对应工具的技能，或开启新会话。", backup: "旧版备份",
    retry: "重新检测", close: "关闭", apply: "应用更改", sharedLabel: "共享目录",
  },
  en: {
    title: "AI Collaboration", question: "Enable or adjust AI collaboration?", choose: "Choose tools", later: "Keep settings",
    intro: "Let AI edit live Markdown drafts, work in Word and PowerPoint, view history, export Word templates and convert MathType equations.",
    tip: "Check to install or uncheck to remove the official copy. Unmodified copies update with Paper.",
    absent: "Off", current: "Enabled", eligible: "Update available", blocked: "Protected · unchanged", custom: "Custom or multiple copies",
    shared: "Shared by multiple tools", migrate: "Back up and switch to the official copy",
    warning: "Migration moves this tool’s old Hakurou skills to .hakurou-backups in its configuration folder. Custom features won’t be merged.",
    empty: "Start your AI tool and scan again, or select its skills folder.",
    add: "Choose skills folder…", unmanaged: "Installed · unmanaged",
    folder: "Choose the tool’s skills folder. Shortcuts and individual skills cannot be used.",
    extra: "For other tools, choose their skills folder. Confirm the tool supports SKILL.md before enabling.",
    help: "Change this anytime in Help → AI Collaboration.", loading: "Checking tools…", saving: "Applying…",
    failed: "Some changes failed. Scan again and check for file changes or permissions.",
    node: "Install Node.js 18 or later and try again.", unsupported: "Local setup is unavailable in this build.",
    done: "Changes saved. Reload skills or start a new session.", backup: "Backup",
    retry: "Scan again", close: "Close", apply: "Apply changes", sharedLabel: "Shared directory",
  },
};

export function useAiCollaboration(language: keyof typeof copy) {
  const [open, setOpen] = useState(false);
  return { open, show: () => setOpen(true), close: () => setOpen(false), title: copy[language].title, t: copy[language] };
}

type Model = ReturnType<typeof useAiCollaboration>;
export function AiCollaboration({ ai, paused }: { ai: Model; paused: boolean }) {
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState("");
  const shown = useRef(false);
  useEffect(() => {
    if (!isTauri() || !navigator.userAgent.includes("Windows")) return;
    let active = true;
    void platform.updates.appVersion().then(v => { if (active) setVersion(v); }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!version || shown.current || (paused && !ai.open)) return;
    const check = () => {
      if (shown.current || document.hidden || !document.hasFocus()) return;
      try {
        if (localStorage.getItem(noticeKey) === version) { shown.current = true; return; }
        localStorage.setItem(noticeKey, version);
      } catch { /* Show at most once in this window if storage is unavailable. */ }
      shown.current = true;
      if (!ai.open) setNotice(version);
    };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [version, paused, ai.open]);
  useEffect(() => { if (ai.open) setNotice(""); }, [ai.open]);
  if (ai.open) return <Settings ai={ai} />;
  if (!notice || paused) return null;
  return <aside className="ai-invite" aria-label={ai.title}>
    <span className="software-update-eyebrow">Hakurou Skills · {notice}</span>
    <strong>{ai.t.question}</strong><span>{ai.t.help}</span>
    <footer><button onClick={() => setNotice("")}>{ai.t.later}</button><button className="is-primary" onClick={ai.show}>{ai.t.choose}</button></footer>
  </aside>;
}

function Settings({ ai }: { ai: Model }) {
  const { t } = ai;
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<SkillRow[]>([]);
  const [pending, setPending] = useState<SkillChanges>({});
  const [phase, setPhase] = useState<"loading" | "saving" | "ready" | "done" | "node" | "failed" | "unsupported" | "folder">("loading");
  const busy = phase === "loading" || phase === "saving";
  const saving = phase === "saving";
  const sequence = useRef(0);
  const scan = async (changes: SkillChanges = {}, pick = false) => {
    const id = ++sequence.current;
    const apply = Object.keys(changes).length > 0;
    setPhase(apply ? "saving" : "loading");
    try {
      const next = await platform.updates.manageSkills(changes, pick);
      if (sequence.current !== id) return;
      setRows(next);
      const selected: SkillChanges = {};
      for (const row of next) {
        const old = pending[row.id];
        if (pick && old && row.revision === old.revision) selected[row.id] = old;
        else if (row.status === "eligible" && row.revision) selected[row.id] = { action: "update", revision: row.revision };
      }
      setPending(selected);
      setPhase(next.some(r => r.failed) ? "failed" : apply ? "done" : "ready");
    } catch (e) {
      if (sequence.current !== id) return;
      if (e === "cancelled" || e === "folder") { setPhase(e === "folder" ? "folder" : "ready"); return; }
      setRows([]); setPending({});
      setPhase(e === "node" || e === "unsupported" ? e : "failed");
    }
  };
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    void scan();
    return () => { sequence.current++; el.close(); };
  }, []);
  function toggle(row: SkillRow, checked: boolean) {
    const next = { ...pending };
    const id: SkillClient = row.id;
    if (!row.revision) return;
    if (checked && row.status === "custom") next[id] = { action: "migrate", revision: row.revision };
    else if (checked && row.status === "absent") next[id] = { action: "enable", revision: row.revision };
    else if (checked && (row.status === "eligible" || row.status === "unmanaged")) next[id] = { action: "update", revision: row.revision };
    else if (!checked && ["current", "eligible"].includes(row.status)) next[id] = { action: "disable", revision: row.revision };
    else delete next[id];
    setPending(next); setPhase("ready");
  }
  const migrating = Object.values(pending).some(c => c?.action === "migrate");
  return <dialog ref={dialog} className="software-update-dialog ai-settings" aria-labelledby="ai-title"
    onCancel={e => { e.preventDefault(); if (!saving) ai.close(); }}>
    <span className="software-update-eyebrow">Hakurou Skills</span>
    <h2 id="ai-title">{ai.title}</h2><p>{t.intro}</p>
    {rows.length > 0 && <>
      <div className="ai-tools">{rows.map(r => {
        const change = pending[r.id];
        const checked = change ? change.action !== "disable" : r.status === "current" || r.status === "eligible";
        return <label key={r.id}>
          <input type="checkbox" checked={checked} disabled={busy || !r.revision} onChange={e => toggle(r, e.currentTarget.checked)} />
          <span>{names[r.id] ?? r.label}{r.directory && <small dir="ltr">{r.directory}</small>}{r.id === "agents" && <small>{t.shared}</small>}{r.status === "custom" && <small>{t.migrate}</small>}</span>
          <span className="ai-state">{t[r.status]}</span>
        </label>;
      })}</div>
      <p className="software-update-help">{t.tip}</p>
    </>}
    <div className="ai-extra">
      <button type="button" disabled={busy || phase === "node" || phase === "unsupported"} onClick={() => void scan({}, true)}>{t.add}</button>
      <span className="software-update-help">{t.extra}</span>
    </div>
    {migrating && <p className="software-update-error">{t.warning}</p>}
    <div role="status">
      {phase !== "ready" && <p>{t[phase]}</p>}
      {phase === "ready" && !rows.length && <p>{t.empty}</p>}
      {rows.map(r => r.backup && <p key={r.id} className="ai-backup">{t.backup} · {r.backup}</p>)}
    </div>
    <footer>
      <button disabled={busy} onClick={() => void scan()}>{t.retry}</button>
      <button disabled={saving} onClick={ai.close}>{t.close}</button>
      <button className="is-primary" disabled={busy || !Object.keys(pending).length} onClick={() => void scan(pending)}>{t.apply}</button>
    </footer>
  </dialog>;
}
