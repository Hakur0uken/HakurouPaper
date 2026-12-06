# Hakurou Paper · WPS 版本管理试用版 0.2.14

## 复制给 AI

在 WPS 文字或演示中点「Hakurou → 复制给 AI」，也可以点版本侧栏文件名旁的同名按钮。粘贴后直接补充你的任务。示例为一行纯文本。

> Hakurou Paper｜优先用 Hakurou Skills（hakurou-skills），通过 WPS COM 连接已打开的 "D:\文档\报告.pptx"，勿直接写盘。改前有未保存内容先问我，查当前稿的本地版本，缺则补建，改后有变化再保存并留一版，不上传。

新版 `hakurou-skills` Skill 也会在只收到文件路径和修改要求时执行这一流程。改前有未保存内容，先征求用户意见。版本工具按当前文稿核对变化，已留版就复用，实际修改后通过原窗口保存并再留一版。只读任务不保存、不建版。DOCM、PPTM 暂不支持留版。

这一步只读取文档路径和只读状态，不读正文、不上传、不保存，也不依赖后台服务。已保存过的本地文档有未保存修改时也可以复制。未命名的新稿需先保存一次。只读稿标明仅查看。分享路径前请留意其中的个人信息。AI 需要本机桌面访问权限，复制本身不会自动安装或强制调用 Skill。

运行 `node tests/wps-panel/check-copy-ai.cjs "Paper 完整程序路径"` 检查两个安装包中的功能区与侧栏按钮。测试模拟 WPS 和剪贴板，覆盖切换窗口、只读及未保存状态、中文路径、权限拒绝和手动复制。

## 按需启动 Paper

从 0.2.9 起，文字和演示在版本入口首次读取历史连接失败时，使用 WPS 的 `OAAssist.ShellExecute` 启动已配对的桌面程序。可执行文件路径在打包时固定，启动参数仅有 `--wps-background`。不转发文档、网址或仓库参数。后台轮询、配对失败、写入失败均不会触发启动。启动阶段仅重试历史读取，其他操作仍由用户发起。

运行 `node tests/wps-panel/check-launch.cjs "Paper 完整程序路径"` 可在已有服务及测试夹具下检查两种面板。在服务已退出时追加 `--cold` 验证一次真实的进程启动。Edge 测试模拟 WPS 调用，仍须按安装指南实测宿主。

首次安装请先看[给本机 AI 的安装和验收指南](INSTALL.md)。下文记录开发环境与复现实验，普通安装无需执行文档编辑测试。

WPS 顶部统一为「Hakurou」，七个功能使用同一套线条图标，版本历史使用回转时钟。打开组件后，文字显示 Hakurou Word，演示显示 Hakurou PPT，保留软件本体的羽毛标志。创建、历史、上传和检查更新使用任务窗格。两种对比入口优先打开宽窗口，宿主不支持时回到任务窗格。桌面主程序仅在 Windows 开启 `wps-panel` 特性时提供插件服务。

0.2.15 的「只看修改」「完整对比」和侧栏「放大」共用独立非模态窗口，显式关闭 ShowDialog 的 isChildWindow 选项。主窗口最大化和普通大小时分别连续打开、等待前后预览加载完成、点击对比框右上角 × 关闭至少三次。核对 WPS 主窗口没有最小化，文稿和页码未变。不要在关闭前手动激活主窗口。旧版宿主若拒绝创建独立窗口，可在版本侧栏继续对比。

## 使用与边界

### 本地版本占用

Paper、WPS 或 AI 成功创建本地 Office 版本后，桌面程序在后台用 Git 整理同一仓库的对象。按 Ctrl+S 和查看对比不会触发。原始 DOCX、PPTX 可以逐字节恢复，差异标记不写入历史。图片内容不变时通常可复用，换图、重新编码图片或重新压缩整个文档时，实际节省量可能下降。

按 `git count-objects -v` 统计，松散对象达到 24 个，或体积达到现有包大小的 1/16（阈值限制在 4 至 64 MiB），触发单线程 `git repack -a -d -l -n -q --keep-unreachable --threads=1 --window-memory=96m --no-write-bitmap-index`。新包写好前会临时占用额外磁盘空间。保留不可达对象，不执行历史过期、垃圾清理、推送或云端同步。整理范围覆盖本地仓库，包含同库其他文件的 Git 对象，工作区、暂存区和版本号不变。遇到锁、共享对象库、链接工作树、浅克隆或打包失败时跳过，下次创建 Office 版本后再检查。

可用 `cargo test --lib git::office_storage` 测试阈值和恢复。联调时设置 `PAPER_PANEL_TEST_COMMIT=1`，`check-desktop.cjs` 在隔离库触发真实服务并验证提交、暂存区和未引用对象。

### 对比与恢复

0.2.7 修复 PPT 公式移位漏标。旧版遍历组合时跳过了 `mc:AlternateContent` 下的公式。现在优先读取可识别的对象分支，缺失时读取兼容预览，沿用外层组合坐标，同一公式只计算一次。标记按需从已有 PPTX 计算，不在 Git 中另存坐标、公式图片或页图。运行 `node tests/wps-panel/check-groups.cjs` 可验证。此次升级保留已安装的文字 0.2.6。

0.2.6 支持在「只看修改」中对照同一页。修改前用橙色框，修改后用蓝色框，新增用绿色框，删除用红色虚线。新增或移除整页时只显示存在的一侧。宽窗并排，窄窗上下排列。本地历史预览核对提交、文档摘要、页码和幻灯片 ID，重建只含当前页、版式、母版、主题和部分静态媒体的临时 PPTX，由已打开文档的宿主后台只读渲染。不会直接打开历史文件。嵌入对象、外部引用、动画、部分图表和特殊字体可能不显示。无法渲染时保留对象摘录。预览图不写入版本库。

Word 和 PPT 在「历史」中均可「恢复为副本」。选择保存文件夹后，程序单独写出所选提交的原始文件内容，遇到重名自动编号。不会覆盖工作文件、创建提交或同步。Git 读取上限为 96 MB。恢复完整文件可能包含嵌入对象，打开前请核对来源。创建页面显示对照的最新版本，并在打开期间检查文件保存时间和大小，避免漏掉两次轮询之间的快速保存。

0.2.5 的版本选择列表直接在面板内展开，避免 WPS 首次打开原生菜单时发生屏幕坐标偏移。单击「创建版本」仅检查目标文件及当前分支，在操作锁内重新核对一次。同步与 AI 操作保留确认前后复核。PPT 分别统计组合与对象变化，按保留下来的子对象编号核对组合关系。仅在分组路径发生变化时容许 0.05 磅的坐标舍入误差。绿色框标注修改后位置，红色虚线标注已删对象原位置。组合旋转、镜像或大量重编号时标记仍可能不准。

0.2.4 在同一次对比请求中判断是否需要回退到上一版。服务只向支持该协议的面板传递精简结果，完全相同的页面 XML 和媒体只发一份，手动选定的版本不变。默认 WPS 实例找不到演示文稿时，预览服务按完整本地路径查询 Windows 运行对象表，核对宿主、保存状态、页码和幻灯片标识。此路径仅用于已有文档的只读页图，不启动文件，不用于写入。旧面板也能使用升级后的原图服务，传输优化需同时升级面板。

本分支的 Windows 主应用在后台提供 WPS 版本服务，插件从 `src/features/office/versions/` 打包版本界面和对比逻辑。Paper 内只显示 Markdown 工作区。Paper 与两个 WPS 组件共用 `src/features/version-control/versionLabels.json` 和 `versionControls.css`。顶栏仅保留「历史」「同步」两页，右侧提供「＋ 创建版本」。点击历史记录标题或「查看对比」进入对比视图。Markdown 仍可比较内存里的草稿，Office 按已保存文件比较。

打开「对比」时，默认看最新版本至当前保存稿。两者文件完全相同且已有两次提交时，自动选用上一版作为基准并显示原因。手选版本始终以手选结果为准。PPT 默认选中首个变化页，切换模式保留选中页，支持页码、方向键、上一处和下一处。新增或删除的整页只展示一张示意图。若新增页与唯一一张旧页的可读对象相同，会显示原页码。空白页、无法读取的媒体和多张相同旧页不推断复制来源。

- **版本历史与创建**。按当前路径每次读取 24 条 Git 记录，支持加载更早的版本。没有版本库时可在文件夹中启用 Git。先在 WPS 保存，再为单个文件创建版本。其他文件的暂存内容不随之提交。已关联 DOCX 另可查看 Markdown 来源与导出后的正文变化。
- **只看修改与完整对比**。任选两个历史版本，或选择历史版本和当前已保存稿。前者过滤未改内容，后者保留上下文。DOCX 按正文段落对齐，纯样式、图片和页眉页脚等变化可能不显示。PPTX 按幻灯片和元素对齐，显示文本、插删、移页、位置或尺寸变化和部分内嵌图片。已打开的保存稿优先显示宿主导出的静态 PNG，保留文字、图形和连线。可切换变动标记。原稿未保存、版本不匹配或原生渲染不可用时显示内容摘录。历史页的单页预览范围见上方 0.2.6 说明。旧格式请先另存成 DOCX 或 PPTX。
- **上传与检查更新**。可添加已有的 HTTPS 或 SSH 远程仓库。上传包含当前分支的已提交历史，可能含其他文件。下载后可以先对比本地与远程。应用更新需要保存并关闭目标文件。仅允许干净仓库、已核对的远程提交、仅目标文件变动的快进。不会强制推送、自动合并分叉或接管 WPS 云历史。
- **确认与配对**。WPS「创建版本」和新版 Skill 共用单文件本地提交。Skill 核对已打开、可写、已保存的文稿和已有昵称后直接提交。首次指定昵称、仅记录磁盘稿、旧版工具、新建仓库、添加远程、上传、检查更新和应用更新仍有确认。服务仅监听 `127.0.0.1:49338`，使用独立设备密钥、AES-GCM、一次性随机数及短时请求校验。直接提交无法鉴别操作者身份。受信任的本机账户仍可读取其配对材料。请勿分享离线包、连接配置和配对文件。

## 复现

先将 `PAPER_PANEL_QA` 设为存放截图的临时目录，再在项目根目录运行 `node tests/wps-panel/check-markdown.cjs` 检查 Paper 侧栏的中英文布局、历史、对比、创建和同步入口。测试在 Edge 中加载实际组件并模拟桌面接口。

用 `fixture-review.ps1` 与 `fixture-copy.ps1` 在临时目录生成独立 WPS 测试稿，将输出目录分别赋给 `PAPER_PANEL_QA` 和 `PAPER_PANEL_COPY`。设置 `PAPER_PANEL_MOCK_TRACKING=1` 可检查本地模拟的远程记录。已配置测试昵称时，设置 `PAPER_PANEL_TEST_COMMIT=1` 还可在新建的独立仓库检查单击提交。最后运行 `node tests/wps-panel/check-desktop.cjs`。该测试使用真实版本服务和离线包，在 Edge 中模拟 WPS 宿主，不向外部仓库传输文件。

1. 按[安装指南](INSTALL.md)构建并启动 Windows 主程序。主程序使用 `com.hakurou.paper`，仅复用 `com.hakurou.paper.wps-versions` 里的设备配对密钥。旧试用程序和主程序只能由其中一个监听版本服务端口。
2. 本目录下执行 `npm install --prefix tooling --no-save --ignore-scripts wpsjs@2.2.3`，再执行 `npm install --prefix . --no-save --ignore-scripts playwright-core@1.65.2`。开发机使用 Node 22 和本机 Edge。开发依赖无需随侧栏分发。
3. 通过 WPS 的 `ksoWPSCloudSvr://start=RelayHttpServer` 启动官方服务。使用 `node setup.cjs --status` 查看本试验的两个组件，`node setup.cjs --install` 为未安装的一方生成离线包并运行 WPS 官方发布页。发布页面限定回环地址，适配了首次安装时列表返回 null 的情况。确认安装和首次运行由使用者决定，不修改 WPS 的安全设置。若 WPS 已登记但尚未下载，可用 `node resume-download.cjs` 在原地址限时恢复下载服务，再启动相应的 WPS 组件。安装服务停止后，已下载的侧栏仍可独立加载。
4. `--install` 可请求升级同来源 0.1.0、0.2.0 至 0.2.8，跳过已经就绪的组件。逐项核对登记、下载、真实 WPS 窗口。卸载命令为 `node setup.cjs --remove`，须由用户明确要求，卸载尚未实测。
5. 在项目根目录运行 `cargo test --release --offline --manifest-path src-tauri/Cargo.toml --lib`。点主窗口 × 后验证版本服务仍可用，再次启动应恢复原窗口。通过文件菜单或托盘退出后应释放端口。只在独立临时 Git 库运行这里的夹具脚本。

## 对比回归测试

在已有其他 WPS 演示窗口的交互式桌面上，用 Windows PowerShell 5.1 运行 `powershell.exe -NoProfile -STA -File tests/wps-panel/check-live-bridge.ps1`。脚本创建临时 PPTX，留下未保存的修改，在独立进程中仅凭完整路径连接并追加内容，检查同名错误路径被拒绝、原窗口保留两次修改、磁盘内容不变。可用 `-Bridge` 指定已安装 Skill 的 `office.ps1`。测试只清理自己创建且内容符合预期的临时文稿。

运行 `node tests/wps-panel/check-groups.cjs` 检查嵌套组合、取消组合造成的微小偏移、真实位移与删除。该用例使用合成 XML，无需用户文稿。菜单定位与键盘用例包含在 `check-desktop.cjs`。

0.2.3 的 PPT 原图测试需要本机 WPS 演示正在运行。按上方步骤配置临时测试目录后，在 Windows PowerShell 5.1 中运行 `tests/wps-panel/check-native.ps1`。它只读打开独立测试稿，验证第 14 页的页码、原生 PNG 和模式切换。不要把个人文稿放到夹具目录中。

原稿由当前宿主渲染，COM 无法连接对应 WPS 实例时改用窗口内的 [Slide.Export](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wpp/Slide/member/Export) 和 [FileSystem](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/addin-api/FileSystem/obj)。导出单页使用临时随机文件名，读取后清理。面板在内存中保留最多四张图片，刷新或切换文件时清空。预览不会自动打开 Git 中的文件，也不会更改用户选中的幻灯片。

用 Windows PowerShell 5.1 在本目录运行 `./fixture-review.ps1`，将输出的临时目录路径设置为 `$env:PAPER_PANEL_QA`。设置 `$env:PAPER_PANEL_MOCK_TRACKING='1'` 后运行 `node check-desktop.cjs`。夹具用 WPS 创建 DOCX、PPTX、两次提交与一份已保存的修改稿。远程跟踪引用在本地生成，测试不访问远程服务器。Edge 模拟 WPS 的 JSAPI，实际运行离线页面、加密通信与 Git 查询，截图写到临时目录。此项不验证 WPS 原生窗口。仓库传输测试使用本地临时裸库。

## 早期 0.1.0 试验记录
- 安装实际经过来源信任、第三方加载项许可和首次运行提示。WPS 曾在授权完成前返回 HTTP 503，随后登记成功。按发布列表、文件解压及真实功能区三个结果判断，避免连续重试。安装端口固定为 60158，临时链接路径随机，仅在安装期提供文件。
- 普通会话已验证直接按绝对路径通过 COM 编辑未保存的 DOCX 和 PPTX，同时验证同名不同目录拒绝。独立 COM 实例不一定注册到默认运行对象表，路径查询曾失败，未回退覆盖磁盘。试验用 LabMarshal 在父子进程间显式传递目标 COM 对象，模拟未保存人工输入再由另一个进程写入。两个真实的 WPS 窗口里都看到合并后的文本、未保存提示和 Git 历史，保存后都从原对象读回成功。这是顺序写入同一份内存文档的试验，未提供冲突合并保证。
- 旧版原生协同夹具使用 `fixture.ps1` 和 `trial.ps1`，与 0.2.3 的对比夹具分别运行。

[WPS 官方加载项说明](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/wps-integration-mode/wps-addin-development/addin-overview) · [官方发布和安装](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/wps-integration-mode/wps-addin-development/wps-addin-development-instructions)
