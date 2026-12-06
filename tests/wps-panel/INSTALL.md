# 让本机 AI 安装 Hakurou Paper 的 WPS 版本管理插件

适用于 Windows 桌面版 WPS 文字和演示。**Paper 0.10.1-beta.5** 的 ZIP 包含插件 **0.2.15** 和可选的 `hakurou-skills` Skill。初次配对先运行 Paper，之后点击 **Hakurou** 下的版本功能即可按需启动。

## 已安装用户优先用应用内更新

在 Paper 里点「帮助 → 检查软件更新」并安装重启。Windows 安装版会核对已启用的 WPS 原版插件和已安装的原版 Skill，未安装的组件不会新增，有自定义内容的目录会保留。若使用便携版或首次安装，再按下文操作。升级需要 Node.js 18 以上，WPS 还需支持 7zip 的系统 tar。

如有 WPS 授权提示，请本人核对组件名称和本机来源。保存文稿后完全退出并重开 WPS，检查文字和演示的「Hakurou → 版本历史」顶部是否显示 v0.2.15。原版 Skill 可在其目录运行 `node scripts/office-version.mjs --version`，预期为 `hakurou-skills 0.10.1-beta.3`。本次更新的是 Paper 的工具检测与目录选择，技能包版本保持不变。更新结果可在 Paper 的「帮助 → 检查软件更新」查看。若等待下载超时，请重启 Paper 后再打开 WPS。

## 从 GitHub 下载便携包

0.10.1-beta.5 使用常规更新渠道。首次安装 WPS 插件时，需要在本机安装和配对。

插件安装脚本和界面资源在 [v0.10.1-beta.5](https://github.com/Hakur0uken/HakurouPaper/releases/tag/v0.10.1-beta.5) 的 **[HakurouPaper-0.10.1-beta.5-Windows-x64.zip](https://github.com/Hakur0uken/HakurouPaper/releases/download/v0.10.1-beta.5/HakurouPaper-0.10.1-beta.5-Windows-x64.zip)** 中。已有新版 Paper 时，只用 ZIP 里的安装资源，绑定已安装的程序。也可以独立使用包内的便携版。GitHub 自动生成的 Source code 压缩包只含源码。安装插件需要 Git、Node.js、npm 和联网获取依赖。

从[同一发布页下载 SHA256SUMS.txt](https://github.com/Hakur0uken/HakurouPaper/releases/download/v0.10.1-beta.5/SHA256SUMS.txt)，放在 ZIP 旁边，在该目录核对 SHA-256。

```powershell
$zip = '.\HakurouPaper-0.10.1-beta.5-Windows-x64.zip'
$checks = @(Get-Content -LiteralPath '.\SHA256SUMS.txt' -ErrorAction Stop | Where-Object { $_ -match '^[a-fA-F0-9]{64}  HakurouPaper-0\.10\.1-beta\.2-Windows-x64\.zip$' })
if ($checks.Count -ne 1) { throw '缺少唯一对应的 ZIP 校验值' }
$expected = $checks[0].Substring(0,64)
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256 -ErrorAction Stop).Hash -ne $expected) {
  throw '下载文件校验失败，请停止安装并核对来源'
}
```

完整解压到固定的本机目录，避免覆盖已有安装。下文以含 `HakurouPaper.exe` 的目录为根目录。安装后请保留这个路径。已有配套程序时可直接检查版本和环境。[试用清单](../../guides/beta-testing.md)

## 复制给 AI

> 请按 https://github.com/Hakur0uken/HakurouPaper 的安装指南安装或更新 Paper，下载并校验 Windows x64 插件 ZIP。用包内脚本安装或更新 WPS 文字及演示插件，优先绑定已安装的新版 Paper。若当前 AI 支持 Skill，请一并安装或更新 hakurou-skills，保留本机已有的自定义功能。安全提示由我核对。用临时文稿验证两个插件，不要上传。

实际安装需要能在本机运行命令的 AI。仅安装侧栏无需额外安装 AI Skill。

## 1. 先核对版本和环境

以下 PowerShell 命令在便携包根目录或独立的 Git 检出目录执行。先确认来源可信。发生错误先定位原因，不要连续重复申请授权。

```powershell
$portable = Test-Path -LiteralPath '.\HakurouPaper.exe' -PathType Leaf
if ($portable) {
  $paperExe = (Resolve-Path -LiteralPath '.\HakurouPaper.exe').Path
  if ((Get-Item -LiteralPath $paperExe).VersionInfo.ProductVersion -ne '0.10.1-beta.5') { throw '请核对便携测试版版本' }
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
  'tests/wps-panel/desktop/copy-ai.js', 'tests/wps-panel/desktop/images/copyAI.svg',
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

**已安装或通过应用内更新升级**时，启动已安装的 0.10.1-beta.5。请勿同时启动 ZIP 内的便携程序。直接检查下方的配对文件和监听进程。

**仅使用便携版**时，手动双击已核对版本的 `HakurouPaper.exe`，跳过编译步骤。若有旧程序在运行，请先保存并从托盘正常退出，以免占用同一端口。原文字和演示插件可沿用本机配对。已安装的插件会保留原启动路径。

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

确认监听者是刚启动的 Paper。若端口被其他程序占用，停止安装并报告，不要终止陌生进程。查看 Git 历史无需 Pandoc。需要从 Markdown 导出 DOCX 时，再按项目说明配置 Pandoc。

**从 ZIP 安装插件时**，核对上一步打印的路径，确保它指向准备长期使用的 Paper。以下命令读取该进程路径，覆盖第 1 步的便携程序默认值，供第 3 步的 `--paper` 参数使用。若与预期安装位置不符，请先停止配对并核实。

```powershell
if ($portable) {
  $listener = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 49338 -State Listen -ErrorAction Stop
  $paperExe = (Get-Process -Id $listener.OwningProcess -ErrorAction Stop).Path
  if (!$paperExe -or (Split-Path -Leaf $paperExe) -notmatch '^hakurou-?paper\.exe$' -or
      (Get-Item -LiteralPath $paperExe).VersionInfo.ProductVersion -ne '0.10.1-beta.5') {
    throw '请核对正在运行的 Paper 程序和版本'
  }
  Write-Output "即将配对的程序 $paperExe"
}
```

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

文字和演示从 0.2.9 起使用两页导航。以下命令可安装缺失组件、升级本机同来源的旧版插件，也可恢复未完成的下载。其他来源和未知版本会被拒绝。两者均已登记且文件就绪时直接进入验收。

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
  $version = (node -p "require('./tests/wps-panel/setup.cjs').version").Trim()
  $folder = Join-Path $env:APPDATA "kingsoft\wps\jsaddons\${name}_$version"
  $required = @('ribbon.xml','index.html','main.js','panel.html','panel.css','panel.js','pair.js','version-ui.js','compare.js','images/hakurou.png','images/history.svg','images/changes.svg','images/full.svg','images/commit.svg','images/push.svg','images/fetch.svg')
  if ([version]$version -ge [version]'0.2.10') { $required += 'copy-ai.js','images/copyAI.svg' }
  $missing = @($required | Where-Object { !(Test-Path -LiteralPath (Join-Path $folder $_) -PathType Leaf) })
  [pscustomobject]@{ Component = $name; MissingFiles = ($missing -join ', ') }
}
```

1. 两项均应显示 `offline` 和本次使用的插件版本。若提示超时，先检查已有 WPS 提示及当前状态。确认上次脚本已退出后再运行安装命令。「Hakurou → 复制给 AI」的一行文本应包含 `Hakurou Paper`、`Hakurou Skills（hakurou-skills）` 和当前文件完整路径。
2. **下载**。`MissingFiles` 两行都应为空。若登记后缺文件，等安装脚本结束，再运行 `node .\tests\wps-panel\resume-download.cjs`。它会在原地址恢复本机离线包下载 8 分钟。期间正常启动对应 WPS 组件。若找不到本机安装包，不要从其他电脑复制。
3. **实际使用**。分别在 WPS 打开独立测试库里的 DOCX 和 PPTX，核对 Hakurou 选项卡、版本与协作图标、侧栏文件名与保存状态。对照 `git log -24 -- 文件名` 检查版本历史。选两个已提交版本，切换两种模式，确认未改段落或页面只在完整模式出现。再用「当前已保存稿」检查未提交的已保存修改。不要改动用户的正式文件或向真实远程仓库上传。
4. **版本管理**。手动点击「创建版本」只提交当前已保存文件，成功后直接回到历史。新版 Skill 为已经保存、可写且已有昵称的打开文稿留版时免确认。修改前若有未保存内容，须先询问用户。点击「检查更新」只下载远程记录，可先对比，再选择「更新工作目录」。确认窗口出现后关闭目标文档并确认应用。仅支持干净工作区中只改这一份文档的快进更新。上传会发送整个分支的已提交历史，可能包含其他文件，须核对地址和分支并单独确认。
5. **重复页**。在独立测试演示中复制第 13 页并保存。「只看修改」应直接显示新增页，「完整对比」应保留当前位置并列出所有页。创建本地版本后再次进入对比，若当前稿与最新版本完全相同，应自动比较上一版。

验收后台启动时，从托盘完全退出 Paper，在 WPS 打开已保存的本地文档，点击「Hakurou → 版本历史」。检查 Paper 出现在托盘、主窗口未抢焦点且历史可读。再点「只看修改」应复用同一进程。两种宿主分别验证。若面板无法连接，先检查 WPS 启动权限及程序位置，手动启动并刷新。遇到配对失效请保留现有配置并报告。仅有安装命令退出成功不足以说明侧栏可用。

## 可选的 AI 协同和移除

**Paper 0.10.1-beta.5** 可直接打开「帮助 → AI 协作」选择本机工具。若列表中没有需要的工具，点「选择技能目录…」，选中该工具的 `skills` 文件夹。勾选对应项后点击「应用更改」。取消勾选可移除该工具的原版技能。定制版默认保留，选择迁移前请阅读[备份说明](../../guides/software-updates.md#随主程序更新配套组件)。

其他支持 Skill 的工具可手动安装已校验的 ZIP 中完整的 `skills/hakurou-skills` 目录。仓库源码中的同名目录仅含部分文件。已有旧版或同名技能时先确认差异并备份，保留本机配置。按客户端要求重新加载技能，无需添加全局提示词。

- 已安装新版 `hakurou-skills` Skill 后，可直接让 AI 修改已纳入版本管理的 Word 或 PPT。改前有未保存内容先询问。改前和改后调用 `node scripts/office-version.mjs create "完整路径" --message "说明"`，当前稿已有对应版本就复用。可用 `status` 核对分支、昵称和文稿变化，用 `history` 查历史。首次指定昵称、显式 `--saved` 和旧服务保留确认。该工具没有上传命令。
- 检查安装后的 Skill 目录同时包含 `scripts/office.ps1` 和 `scripts/office-version.mjs`。若只使用源码调试，在独立测试目录按此布局放置两个脚本，前者来自 `src-tauri/src/office.ps1`。运行 `node --test tests/wps-panel/office-version.test.mjs` 验证命令路由和未保存保护。

- AI 协同工具单独配置。不支持 Skill 的客户端仍可粘贴「复制给 AI」的提示，能否操作取决于客户端的本地权限和能力。
- 彻底退出 Paper 会停止服务。用户明确要求移除插件时，保留本机配对配置和开发依赖，启动第 3 步中的 WPS 官方服务，执行 `node .\tests\wps-panel\setup.cjs --remove`，再用 `--status` 复核。移除路径尚未实际验证，不清理用户文档、Git 库或其他插件。

[试验记录和限制](README.md) · [WPS 官方加载项发布说明](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/wps-integration-mode/wps-addin-development/wps-addin-development-instructions)
