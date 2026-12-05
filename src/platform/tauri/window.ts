import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { WindowService } from "../types";

export const tauriWindow: WindowService = {
  openDocument(path) {
    return invoke("open_document_window", { path });
  },
  minimize() {
    return getCurrentWindow().minimize();
  },
  async toggleMaximize() {
    const appWindow = getCurrentWindow();
    if (await appWindow.isMaximized()) await appWindow.unmaximize();
    else await appWindow.maximize();
  },
  hideToTray() {
    return invoke<boolean>("hide_to_tray");
  },
  requestClose() {
    return invoke("close_application");
  },
  startDragging() {
    return getCurrentWindow().startDragging();
  },
  async onCloseRequested(listener) {
    const win = getCurrentWindow();
    const offClose = await win.onCloseRequested((event) => {
      event.preventDefault();
      listener(false);
    });
    const offExit = await win.listen("paper-exit-requested", () => listener(true)).catch(() => undefined);
    return () => { offClose(); offExit?.(); };
  },
};
