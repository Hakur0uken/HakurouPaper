# 让本机 AI 安装 Hakurou Paper 的 WPS 版本管理插件

适用于 Windows 桌面版 WPS 文字和演示。请使用 **Paper 0.10.0-beta.1** 和 **插件 0.2.9**。首次配对需要先运行 Paper，之后点击 **Hakurou** 下的版本功能即可按需启动。日常编辑和播放仍在 WPS 完成。

**拿到 Windows 便携测试包时**，先完整解压到固定的本机目录。用含 `HakurouPaper.exe` 的目录作为下文的根目录。包内已附安装脚本和界面资源，无需编译 Paper。仍需安装 Git、Node.js 和 npm，并在首次安装插件时联网获取依赖。测试方法见[试用清单](../../guides/beta-testing.md)。

## 复制给 AI

> 请阅读 HakurouPaper 仓库根目录的 README 和 `tests/wps-panel/INSTALL.md`，在我的 Windows 电脑上安装并验证 WPS 文字和演示的 Paper 版本侧栏。先确认当前分支包含试用源码，优先使用我提供的匹配试用程序。缺少构建环境时先说明可选方案。安全提示由我核对。请保留已有文档、Git 设置和 AI 配置。安装后分别报告文字和演示的登记、下载和实际打开结果。

给 AI 的仓库链接应指向**包含本指南和插件源码的分支或提交**。只读网页的 AI 可以解释步骤，实际安装需要能在本机运行命令的 AI。仅安装侧栏不需要安装 AI Skill。

## 1. 先核对版本和环境

以下 PowerShell 命令在便携包根目录或独立的 Git 检出目录执行。先确认来源可信。发生错误先定位原因，不要连续重复申请授权。

```powershell
$portable = Test-Path -LiteralPath '.\HakurouPaper.exe' -PathType Leaf
if ($portable) {
  $paperExe = (Resolve-Path -LiteralPath '.\HakurouPaper.exe').Path
  if ((Get-Item -LiteralPath $paperExe).VersionInfo.ProductVersion -ne '0.10.0-beta.1') { throw '请核对便携测试版版本' }
} else {
  git rev-parse --short HEAD
  if ($LASTEXITCODE) { throw '请使用可信的独立检出目录，或完整解压便携测试包' }
}
git --version
node --version
npm --version
$required = @(
  'tests/wps-panel/setup.cjs',
  'tests/wps-panel/resume-download.cjs', 'tests/wps-panel/desktop/ribbon.xml',
  'tests/wps-panel/desktop/index.html', 'tests/wps-panel/desktop/main.js',
  'src/features/office/versions/panel.html', 'src/features/office/versions/panel.css',
  'src/features/office/versions/panel.js', 'src/features/office/versions/compare.js',
  'src/features/version-control/versionLabels.json', 'src/features/version-control/versionControls.css',
  'src-tauri/icons/32x32.png',
  'tests/wps-panel/desktop/images/history.svg', 'tests/wps-panel/desktop/images/commit.svg',
  'tests/wps-panel/desktop/images/changes.svg', 'tests/wps-panel/desktop/images/full.svg',
  'tests/wps-panel/desktop/images/push.svg', 'tests/wps-panel/desktop/images/fetch.svg'
)
foreach ($file in $required) {
  if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "当前版本缺少 $file，请确认分支或提交" }
}
```

- 检查本机已安装 WPS 文字、演示和 Microsoft Edge。使用当前 Windows 用户的交互式桌面。本次实测用 Node.js 22、npm 10 和 WPS 12.1.0.29690。其他版本的授权提示可能不同。
- 两个加载项由同一个安装脚本处理。仅装了一个 WPS 组件时，另一个的运行效果无法验收。脚本不适用于微软 Word 和 PowerPoint。
- **不要复制另一台电脑的 WPS 加载项目录、离线压缩包、配对文件或连接配置**。每台电脑都由本机 Paper 生成自己的密钥。不要输出密钥内容，也不要将这些文件上传或提交到仓库。

## 2. 启动带侧栏服务的 Paper

使用便携包时，手动双击已核对版本的 `HakurouPaper.exe`，跳过编译步骤，直接检查下方的配对文件和监听进程。

**已有本分支的 Windows 主程序**时，运行 Hakurou Paper 即可。已发布的 0.9.1 不含此服务。若有旧试用程序在运行，请先保存并正常退出它，以免占用同一端口。原文字和演示插件可沿用本机配对。主窗口关闭后默认驻留托盘，右键选择退出才会停止服务。

**只有源码**时，先核对 [Tauri 的 Windows 构建环境](https://v2.tauri.app/start/prerequisites/)，包括 Rust MSVC 工具链、Microsoft C++ Build Tools、Windows SDK 和 WebView2。缺少这些工具时，可以向提供者索取匹配的试用程序，避免为试用下载整套编译环境。

```powershell
npm ci
if ($LASTEXITCODE) { throw '项目依赖安装失败' }
npm run tauri build -- --no-bundle
if ($LASTEXITCODE) { throw 'Paper 侧栏试用版构建失败' }
Start-Process -FilePath (Resolve-Path '.\src-tauri\target\release\hakurou-paper.exe').Path
```

若设置了 `CARGO_TARGET_DIR`，启动时使用构建日志给出的程序路径。启动后在同一个 PowerShell 窗口检查试用配置和端口。看到旧密钥文件并不能证明服务正在运行。

```powershell
$profileDir = Join-Path $env:LOCALAPPDATA 'com.hakurou.paper.wps-versions'
$key = Join-Path $profileDir 'wps-versions-v2.key'
Start-Sleep -Seconds 3
if (!(Test-Path -LiteralPath $key -PathType Leaf)) { throw '请确认启动的是侧栏试用版' }
Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 49338 -State Listen -ErrorAction Stop |
  ForEach-Object { Get-Process -Id $_.OwningProcess | Select-Object Id, ProcessName, Path }
```

确认监听者是刚启动的 Paper。若端口被其他程序占用，停止安装并报告，不要终止陌生进程。查看 Git 历史无需 Pandoc。需要从 Markdown 导出关联 DOCX 时，再按项目说明配置 Pandoc。

## 3. 安装当前电脑的两个离线加载项

依赖仅写入试验子目录。安装脚本使用本机 Edge 打开 WPS 官方 SDK 生成的发布页，在回环地址临时提供本机生成的离线包。

```powershell
npm install --prefix .\tests\wps-panel\tooling --no-save --ignore-scripts --no-audit --no-fund wpsjs@2.2.3
if ($LASTEXITCODE) { throw 'WPS SDK 安装失败' }
npm install --prefix .\tests\wps-panel --no-save --ignore-scripts --no-audit --no-fund playwright-core@1.65.2
if ($LASTEXITCODE) { throw '安装页驱动依赖安装失败' }
Start-Process -FilePath 'ksoWPSCloudSvr://start=RelayHttpServer' -WindowStyle Hidden
Start-Sleep -Seconds 3
node .\tests\wps-panel\setup.cjs --status
if ($LASTEXITCODE) { throw '请确认 WPS 官方安装服务已启动' }
```

演示和文字均升级至 0.2.9 后使用新版两页导航。以下命令可安装缺失组件、升级本机同来源的 0.1.0、0.2.0 至 0.2.8，也可恢复未完成的下载。其他来源和未知版本会被拒绝。两者均已登记且文件就绪时直接进入验收。

默认绑定上面编译的程序。使用便携版或自定义构建目录时，在安装命令后追加 `--paper "本机完整路径\HakurouPaper.exe"`，核实该路径属于可信的新版 Paper，安装后请保留在原位置。路径变化时可先恢复原路径，或经用户同意重新安装插件。同版本重复运行安装命令会跳过已安装项。

```powershell
if ($portable) {
  node .\tests\wps-panel\setup.cjs --install --paper "$paperExe"
} else {
  node .\tests\wps-panel\setup.cjs --install
}
```

- **在安装脚本运行期间**，请用户核对 WPS 的提示。文字组件叫 `HakurouPaperWriter`，演示组件叫 `HakurouPaperSlides`。安装页为 `127.0.0.1:60158`，WPS 官方安装服务为 `127.0.0.1:58890`。同时核对来源、组件名和当前操作。不要因地址是回环地址而一概信任。AI 不代点安全授权，不修改 WPS 安全设置。
- 来源信任、安装许可、首次加载可能分开询问。看到登记成功后，分别启动 WPS 文字和演示并打开测试文件，让 WPS 在临时下载服务还在线时取包。安装前已经运行的窗口可能需要下次正常启动才出现菜单。请用户先保存自己的文档，不强行退出 WPS。
- 如果在等待用户确认时出现 HTTP 503，先处理提示并等待状态更新。脚本会等待授权，登记后也会限时等待下载。不要同时启动第二个安装进程。

## 4. 验收和排查

```powershell
node .\tests\wps-panel\setup.cjs --status
foreach ($name in 'HakurouPaperWriter','HakurouPaperSlides') {
  $version = '0.2.9'
  $folder = Join-Path $env:APPDATA "kingsoft\wps\jsaddons\${name}_$version"
  $missing = @('ribbon.xml','index.html','main.js','panel.html','panel.css','panel.js','pair.js','version-ui.js','compare.js','images/hakurou.png','images/history.svg','images/changes.svg','images/full.svg','images/commit.svg','images/push.svg','images/fetch.svg') |
    Where-Object { !(Test-Path -LiteralPath (Join-Path $folder $_) -PathType Leaf) }
  [pscustomobject]@{ Component = $name; MissingFiles = ($missing -join ', ') }
}
```

1. 两项均应显示 `offline` 和 `0.2.9`。若提示超时，先检查已有 WPS 提示及当前状态。确认上次脚本已退出后再运行安装命令。
2. **下载**。`MissingFiles` 两行都应为空。若登记后缺文件，等安装脚本结束，再运行 `node .\tests\wps-panel\resume-download.cjs`。它会在原地址恢复本机离线包下载 8 分钟。期间正常启动对应 WPS 组件。若找不到本机安装包，不要从其他电脑复制。
3. **实际使用**。分别在 WPS 打开独立测试库里的 DOCX 和 PPTX，核对 Hakurou 选项卡、三组图标、侧栏文件名与保存状态。对照 `git log -24 -- 文件名` 检查版本历史。选两个已提交版本，切换两种模式，确认未改段落或页面只在完整模式出现。再用「当前已保存稿」检查未提交的已保存修改。不要改用户论文或直接向真实远程上传。
4. **版本管理**。手动点击「创建版本」只提交当前已保存文件，成功后直接回到历史。AI 工具代为创建仍需确认。点击「检查更新」只下载远程记录，可先对比，再选择「更新工作目录」。确认窗口出现后关闭目标文档并确认应用。仅支持干净工作区中只改这一份文档的快进更新。上传会发送整个分支的已提交历史，可能包含其他文件，须核对地址和分支并单独确认。
5. **重复页**。在独立测试演示中复制第 13 页并保存。「只看修改」应直接显示新增页，「完整对比」应保留当前位置并列出所有页。创建本地版本后再次进入对比，若当前稿与最新版本完全相同，应自动比较上一版。

验收后台启动时，从托盘完全退出 Paper，在 WPS 打开已保存的本地文档，点击「Hakurou → 版本历史」。检查 Paper 出现在托盘、主窗口未抢焦点且历史可读。再点「只看修改」应复用同一进程。两种宿主分别验证。若面板无法连接，先检查 WPS 启动权限及程序位置，手动启动并刷新。遇到配对失效请保留现有配置并报告。仅有安装命令退出成功不足以说明侧栏可用。

## 可选的 AI 协同和移除

以下 Skill 配置需要仓库源码。便携测试包只附带插件安装所需的文件。需要 AI 协同时，从可信检出的 `skills/hakurou-paper` 复制到该 AI 的 Skill 目录，然后将 `src-tauri/src/office.ps1` 放入复制后的 `scripts` 目录。先检查同名目录，保留已有的本机配置。

- 已安装新版 `hakurou-paper` Skill 后，可直接对 AI 说「帮我给这份 PPT 创建本地版本，说明写‘补上研究结论’」或「列出这份 Word 的历史」。在已安装的 Skill 目录里运行 `node scripts/office-version.mjs status "完整路径"` 可核对分支和昵称。`history` 可直接读文件历史，无需关联 Markdown。`create` 检查已打开文档的保存状态并调用同一版本服务，写入前由用户在本机确认。首次创建使用本人指定的昵称。该工具没有上传命令。
- 检查安装后的 Skill 目录同时包含 `scripts/office.ps1` 和 `scripts/office-version.mjs`。若只使用源码调试，在独立测试目录按此布局放置两个脚本，前者来自 `src-tauri/src/office.ps1`。运行 `node --test tests/wps-panel/office-version.test.mjs` 验证命令路由和未保存保护。

- AI 协同工具单独配置。若已有不同的 Skill，保留原配置并告知用户。Paper 主界面只提供 Markdown 工作区和原有导出功能。
- 彻底退出 Paper 会停止服务。用户明确要求移除插件时，保留本机配对配置和开发依赖，启动第 3 步中的 WPS 官方服务，执行 `node .\tests\wps-panel\setup.cjs --remove`，再用 `--status` 复核。移除路径尚未实际验证，不清理用户文档、Git 库或其他插件。

[试验记录和限制](README.md) · [WPS 官方加载项发布说明](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/wps-integration-mode/wps-addin-development/wps-addin-development-instructions)
