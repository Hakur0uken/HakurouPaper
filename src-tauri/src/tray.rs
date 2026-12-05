//! One tray icon belongs to the primary Windows process. Independent editor
//! windows never own a service or intercept another window's exit request.
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

pub(crate) const ID: &str = "paper";

// Keep the renderer available for live Markdown requests and unsaved drafts.
// Older WebView2 runtimes can still hide and restore without this memory hint.
fn background(window: &tauri::WebviewWindow, hidden: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let _ = window.with_webview(move |webview| unsafe {
        // The controller is accessed only inside Tauri's UI thread callback.
        let controller = webview.controller();
        let _ = controller.SetIsVisible(!hidden);
        if let Ok(core) = controller
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_19>())
        {
            let target = if hidden {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            let _ = core.SetMemoryUsageTargetLevel(target);
        }
    });
}

pub(crate) fn hide(app: &AppHandle) -> bool {
    if app.tray_by_id(ID).is_none() {
        return false;
    }
    let Some(window) = app.get_webview_window("main") else {
        return false;
    };
    if window.hide().is_err() {
        return false;
    }
    background(&window, true);
    true
}

pub(crate) fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        background(&window, false);
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub(crate) fn install(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let icon = app.default_window_icon().ok_or("missing Paper icon")?;
    let open = MenuItem::with_id(app, "paper-show", "打开 Hakurou Paper", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "paper-quit", "退出 Hakurou Paper", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    TrayIconBuilder::with_id(ID)
        .icon(icon.clone())
        .tooltip("Hakurou Paper")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "paper-show" => show(app),
            "paper-quit" => {
                // Make any unsaved-work or update dialog visible before asking
                // the editor to run its normal exit checks.
                show(app);
                let _ = app.emit_to("main", "paper-exit-requested", ());
            }
            _ => {}
        })
        .build(app)?;
    Ok(())
}
