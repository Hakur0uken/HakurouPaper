# 软件更新

从 0.8.6 起接入 Tauri 官方 updater。0.8.5 及更早版本不包含此功能；首次使用需手动安装 0.8.6，之后可在软件内检查、下载和安装更新。

## 用户操作

- 启动完成后延迟 1.5 秒在后台检查一次，只在发现新版时提醒。没有更新或网络失败时不打断写作。
- “帮助 → 检查软件更新”和弹窗内的“重新检查”会重新读取最新版本。即使 Paper 一直在托盘运行，也可以跳过中间版本。若同版安装包已验证，重新检查时保留下载结果。
- 下载进度显示在弹窗中，可选择“稍后再说”继续写作，再通过帮助菜单回到下载状态。
- 下载通过签名验证后，用户选择“安装并重启”。存在任何未保存文稿、待处理外部文件修改或正在进行的 Git 操作时，禁止安装。
- Windows 安装时会退出应用，由安装器重新启动。更新提示使用原生模态对话框，安装期间禁止关闭提示、触发编辑快捷键或重复安装。
- 旧 Release 没有 latest.json 时，引导到 GitHub 发布页手动下载；签名验证失败不会自动执行未验证安装包。
- 优先读取 GitHub Release 的静态更新清单，不需要用户登录，也不占用 GitHub API 限额。清单不可用时才查询公开 Release API，以兼容尚未提供清单的旧版本；离线或访问受限时，手动检查提供重试和发布页入口。

## 随主程序更新配套组件

从 Windows 安装版 `0.10.1-beta.2` 开始，Paper 在升级后首次启动时检查已安装的 WPS 文字插件、演示插件和 `hakurou-paper` Skill。原版组件随主程序更新，不需要再次下载 ZIP。后续测试版先递增 beta 序号，例如 `0.10.1-beta.2` 到 `0.10.1-beta.3`。公开发布时仍使用常规更新通道。

- 从 Windows 版 0.10.1-beta.3 起，首次打开主窗口和升级到新版本后各提醒一次。选择「暂不调整」不会改变设置。随时可以打开「帮助 → 检查软件更新」下方的「AI 协作」，勾选工具并应用。取消勾选只移除对应目录的官方版。WPS 后台启动不消耗这次提醒。首次安装 WPS 插件仍按[安装指南](../tests/wps-panel/INSTALL.md)操作。
- 启用 AI 协作需要 Node.js 18+。只检测当前用户已有的工具配置目录。共享目录可能被多个客户端读取，通常只需选择一个位置。若没有检测到工具，先启动该工具，再点「重新检测」。便携版和开发版不自动更新已安装的组件。文稿、Git 历史及远程同步设置不参与组件更新。
- 安装包内含与该版本匹配的组件和校验清单。Paper 按整个目录核对已知发行版，遇到手动修改、附加文件、缺失文件、链接或未知版本就保留本机内容。检查完成后无需常驻 Node 进程。只用 Markdown 的电脑无需安装 Node。
- 检查 Codex、Claude Code、Gemini CLI、OpenCode 和共享 `.agents` 目录，支持 `CODEX_HOME` 和 `CLAUDE_CONFIG_DIR`。单独安装的原版 `hakurou-paper` 会升级到 `hakurou-skills`。不遍历项目，也不写全局提示词。客户端可能需要重新加载技能或开启新会话。
- 若同一工具已经配置了定制版或多个旧技能，默认原样保留。明确勾选「备份旧版并改用官方版」并应用后，Paper 将该工具的 `hakurou-paper`、`hakurou-word-template-export`、`hakurou-mathtype-batch` 及已有的 `hakurou-skills` 移到其配置目录的 `.hakurou-backups` 下，显示备份路径，安装统一版。自定义脚本不会自动合并。要撤销，先取消勾选并应用，再将对应备份中的目录放回该工具的 skills 目录。遇到链接或无法安全检查的目录时保留现场。
- WPS 只更新已启用、来自本机离线安装地址、与当前 Paper 程序和设备密钥一致的插件。两个组件分别核对，通过 WPS 的加载项安装服务登记，保留原生授权。不要关闭未保存文稿。WPS 重开后取包，等待超时可重启 Paper 后再开 WPS。用户取消授权后不会反复提交同一个更新请求。
- 在「帮助 → 检查软件更新」查看本次组件更新结果。需要 Node.js 18 以上，WPS 打包还需支持 7zip 的 Windows 系统 tar。缺少依赖时组件可稍后重试，不会阻断编辑器启动。

### 其他 AI 工具

从 0.10.1-beta.4 起，打开「帮助 → AI 协作」也会检查 DeepSeek Harness 的配置目录（含 `DSH_HOME` 和 `DSH_AGENTS_HOME`），以及用户目录中形如 `~/.工具名/skills/技能名/SKILL.md` 和 `~/.config/工具名/skills/技能名/SKILL.md` 的结构。只检查目录与文件名，不执行第三方技能，不递归搜索项目或磁盘。

工具装在其他位置时，点击「选择技能目录…」，选中工具用来存放多个技能的 `skills` 文件夹。勾选对应路径，点击「应用更改」。仅选择文件夹不会安装。请先确认工具能读取该位置的 SKILL.md，必要时重新加载或开始新会话。工具若同时读取共享目录和自己的目录，只需选择其中一个。

新增目录只有明确启用后才随安装版更新。取消勾选并应用会移除官方版并停止更新，单独安装的 Word 模板及 MathType 技能保持原样。未知或改过的同名技能不会自动被替换。

### 发布维护

组件来源和文件集合由 `scripts/companion-payload.cjs` 校验。每次修改 WPS 资源都要递增插件版本。Skill 内容变化可沿用当前插件版本。运行 `node scripts/companion-payload.cjs`，将核对过的新版摘要追加到 `scripts/companion-releases.json`，保留旧记录。编译时缺少当前摘要会报错。不要把配对密钥、用户生成的插件包或用户定制版 Skill 加入清单。

发布前运行 `node --test tests/companion-update.test.mjs`，构建后运行 `node tests/wps-panel/check-ai-settings.cjs`，并用隔离的旧版安装验证升级。便携 ZIP 的 `skills/hakurou-skills` 须使用 `scripts/companion-payload.cjs` 的 `components().skill` 文件集合，包含实时编辑和 Office 桥接脚本、模板源码及 MathType 脚本。不要只复制仓库中的 Skill 入口目录。把 ZIP 的 SHA-256 一起写入校验文件，再核对五项发布附件。

## 签名与构建

软件内嵌公钥，私钥保存在发布者本机。下例使用仓库根目录下由 Git 忽略的 `.release-signing.local` 目录。请单独备份此目录，不要把私钥、私钥内容或密码上传到仓库、Release 或聊天。后续版本必须沿用同一把密钥。

发布前同步 package.json、package-lock.json、src-tauri/Cargo.toml、src-tauri/Cargo.lock、src-tauri/tauri.conf.json 中的应用版本号，并准备 UTF-8 发布说明文件。执行：

```powershell
npm run build:update -- --key './.release-signing.local/updater.key' --notes-file 'release-notes.txt'
```

也可通过 TAURI_SIGNING_PRIVATE_KEY 或 TAURI_SIGNING_PRIVATE_KEY_PATH 提供密钥，通过 TAURI_SIGNING_PRIVATE_KEY_PASSWORD 提供密码。构建脚本不会打印私钥。普通开发使用 npm run tauri dev，无需设置签名密钥。

脚本检查版本一致性，调用官方 Tauri 签名构建，并在 src-tauri/target/release/bundle/nsis/ 生成：

1. HakurouPaper_<版本>_x64-setup.exe
2. 对应 .exe.sig
3. latest.json：版本、说明、发布时间、Windows x64 下载地址、签名内容
4. SHA256SUMS.txt

先创建新版本的 GitHub Release 草稿，上传上述四个文件及配套 ZIP 并核对，再公开为最新正式版本。不要只上传安装包后马上公开，避免检查期间出现不完整清单。下载地址绑定对应版本标签，不会指向本机路径。当前构建辅助脚本只准备 Windows x64，其他平台需要对应构建产物后再添加。

## 验证范围

更新流程单元测试覆盖静默启动、主动检查、并发请求、稍后处理、下载进度、签名失败后的禁止安装、未保存内容保护、安装失败及旧版本回退；发布清单测试覆盖版本与下载地址。界面使用示例更新验证，签名构建在本机验证。真实“旧版 → 新版”的完整安装和重启需在发布带更新功能的首版后，用隔离安装环境验收。

参考：https://v2.tauri.app/plugin/updater/
