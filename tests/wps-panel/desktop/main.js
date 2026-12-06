var hakurouPane;
// A modeless child of the WPS shell can minimize the entire tabbed window
// when wpp.exe closes it. Keep the comparison independent of the shell.
function HakurouOpenComparison(app, url) {
  var dialog = new URL(url.href);
  dialog.searchParams.set("wide", "1");
  var scale = window.devicePixelRatio || 1;
  try {
    // modal, hasCaption, resizeEdge, errorUrl, loadingTimeout,
    // isChildWindow, isUseCookie, needRaise. Never change the host WindowState.
    return app.ShowDialog(dialog.href, "Hakurou Paper · 版本对比",
      Math.floor(Math.min(1160, screen.availWidth * .88) * scale),
      Math.floor(Math.min(800, screen.availHeight * .82) * scale),
      false, true, 2, "", 0, false, false, true) !== false;
  } catch (_) { return false; }
}
function HakurouImage(control) {
  var id = control.Id || control.id;
  return "images/" + id + ".svg";
}
function HakurouAction(control) {
  var app = window.Application || window.wps;
  var id = control.Id || control.id;
  if (id === "copyAI") {
    HakurouCopyAI.run(app);
    return true;
  }
  var url = new URL("panel.html", location.href);
  url.searchParams.set("mode", id);
  url.searchParams.set("wake", "1");
  try {
    if ((id === "full" || id === "changes") && HakurouOpenComparison(app, url)) return true;
    if (hakurouPane) {
      try { hakurouPane.Navigate(url.href); hakurouPane.Visible = true; return true; }
      catch (_) { hakurouPane = null; }
    }
    hakurouPane = app.CreateTaskPane(url.href,"Hakurou Paper · 版本管理");
    if (!hakurouPane) throw Error();
    hakurouPane.Visible = true;
    return true;
  } catch (_) {
    alert("无法打开 Hakurou Paper，请检查 WPS 加载项是否已启用。");
    return false;
  }
}
