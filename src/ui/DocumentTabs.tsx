import { useLayoutEffect, useRef, useState } from "react";
import type { UiText } from "../i18n";

type Tab = { id: string; title: string; path: string | null; isDirty: boolean };
export type TabAction = "save" | "reveal" | "copy" | "share" | "window" | "close";
type Props = {
  tabs: Tab[];
  activeId: string;
  text: UiText;
  onActivate: (id: string) => void;
  onAction: (id: string, action: TabAction) => void;
};

export function DocumentTabs({ tabs, activeId, text, onActivate, onAction }: Props) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const target = menu && tabs.find((tab) => tab.id === menu.id);
  const targetId = target?.id;

  useLayoutEffect(() => {
    const node = popup.current;
    if (!menu || !node) return;
    const place = () => {
      node.style.left = Math.max(4, Math.min(menu.x, window.innerWidth - node.offsetWidth - 4)) + "px";
      node.style.top = Math.max(4, Math.min(menu.y, window.innerHeight - node.offsetHeight - 4)) + "px";
    };
    const dismiss = () => setMenu(null);
    const outside = (event: PointerEvent) => {
      if (!node.contains(event.target as Node)) dismiss();
    };
    const previous = document.activeElement;
    place();
    node.querySelector("button")?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    window.addEventListener("blur", dismiss);
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("pointerdown", outside, true);
      if (node.contains(document.activeElement) && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [menu, targetId]);

  const item = (action: TabAction, label: string, disabled = false) =>
    <button type="button" role="menuitem" disabled={disabled} title={disabled ? text.saveForPath : undefined}
      onClick={() => {
        setMenu(null);
        if (target) onAction(target.id, action);
      }}>{label}</button>;

  return <>
    <div className="workspace-tab-scroll">
      {tabs.map((tab) => (
        <div className={`workspace-tab-shell ${tab.id === activeId ? "is-active" : ""}`} key={tab.id}
          onContextMenu={(event) => {
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            const keyboard = !event.clientX && !event.clientY;
            setMenu({ id: tab.id, x: keyboard ? rect.left : event.clientX, y: keyboard ? rect.bottom : event.clientY });
          }}>
          <button type="button" className="workspace-tab" role="tab" aria-selected={tab.id === activeId}
            aria-haspopup="menu" aria-expanded={tab.id === targetId} title={tab.path ?? tab.title} onClick={() => onActivate(tab.id)}>
            <span className={`workspace-tab-dirty ${tab.isDirty ? "is-visible" : ""}`} aria-label={tab.isDirty ? text.unsaved : undefined} />
            <span className="workspace-tab-label">{tab.title}</span>
          </button>
          <button type="button" className="workspace-tab-close" onClick={() => onAction(tab.id, "close")} aria-label={text.closeDocumentWithTitle(tab.title)}>×</button>
        </div>
      ))}
    </div>
    {target && <div ref={popup} role="menu" aria-label={target.title} className="app-menu-popup tab-action-menu"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" || event.key === "Tab") { setMenu(null); return; }
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 :
          event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : null;
        if (next === null) return;
        event.preventDefault();
        items[(next + items.length) % items.length]?.focus();
      }}>
      {item("save", text.save)}
      <span className="app-menu-separator" role="separator" />
      {item("reveal", text.revealDocument, !target.path)}
      {item("copy", text.copyDocumentPath, !target.path)}
      {item("share", target.path ? text.sharePackage : text.saveAndShare)}
      <span className="app-menu-separator" role="separator" />
      {item("window", target.path && !target.isDirty ? text.openDocumentWindow : text.saveAndOpenWindow)}
      {item("close", text.closeDocument)}
    </div>}
  </>;
}
