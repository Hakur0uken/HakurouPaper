# HakurouPaper

[English](README_EN.md) · [最新版本](https://github.com/Hakur0uken/HakurouPaper/releases/latest) · [WPS 插件安装指南](tests/wps-panel/INSTALL.md) · [反馈问题](https://github.com/Hakur0uken/HakurouPaper/issues/new)

HakurouPaper 是一款本地优先的文档编辑和版本管理工具。你可以在 Paper 里写 Markdown，也可以继续在 WPS 里编辑 Word 文档和 PPT，随时查看两个版本之间改了什么。

文件保留原有格式，版本历史由本机 Git 管理。你可以在一次修改前留下版本，改完再对比，或者把旧版恢复为副本。只在本机使用时无需注册账号。

## 下载与安装

[0.10.1-beta.7](https://github.com/Hakur0uken/HakurouPaper/releases/tag/v0.10.1-beta.7) 已通过常规更新渠道发布。修复在外部向 Markdown 正文插入尚未登记到 `hakurou.json` 的图片后，打开编辑并保存时反复误报「文稿已在外部修改」导致无法保存的问题，同时保留已有图片身份、EMF/PNG 关联与真实外部修改冲突保护。

- **升级主程序**　打开「帮助 → 检查软件更新」，下载后按提示安装并重启。
- **首次安装**　[下载 Windows x64 安装程序](https://github.com/Hakur0uken/HakurouPaper/releases/download/v0.10.1-beta.7/HakurouPaper_0.10.1-beta.7_x64-setup.exe)。只编辑 Markdown 时，无需安装 WPS 插件。
- **已安装插件或 Skill**　升级 Windows 安装版并重启后，Paper 会[同步更新已安装的原版组件](guides/software-updates.md#随主程序更新配套组件)，保留自定义版本。按 WPS 提示完成授权，保存并重开 WPS 后，在「Hakurou → 版本历史」顶部核对 `v0.2.15`。
- **启用 AI 协作**　在「帮助 → AI 协作」勾选本机工具并应用。支持 DeepSeek Harness 等更多工具，未列出的工具可以[手动选择技能目录](guides/software-updates.md#其他-ai-工具)。需要 Node.js 18 或以上版本。
- **首次使用 WPS 插件**　[下载 Windows x64 ZIP](https://github.com/Hakur0uken/HakurouPaper/releases/download/v0.10.1-beta.7/HakurouPaper-0.10.1-beta.7-Windows-x64.zip)，按[安装指南](tests/wps-panel/INSTALL.md)配对。
- **让 AI 修改当前文稿**　安装 0.2.15 插件后，点「Hakurou → 复制给 AI」，粘贴并补充修改要求。新版 `hakurou-skills` Skill 会检查改前版本，改后按需留版。未保存时先询问。

如果你的 AI 能在本机运行命令，把下面这句话发给它即可。

> 请按 https://github.com/Hakur0uken/HakurouPaper 首页的安装指南，安装或更新 Paper 和 WPS 文字、演示插件。如果支持 Skill，一并安装或更新 hakurou-skills，保留已有的自定义配置。优先使用已安装的新版 Paper。安全提示由我确认。请用临时文档验证两个插件的版本功能，不要上传文件。

## 按文件类型查看修改

| 手头的文稿 | 在哪里操作 | 可以看见什么 |
| --- | --- | --- |
| Markdown 文档 | Paper 桌面编辑器 | 当前草稿和历史版本的差异，保留公式、图片和排版，也可逐行查看源码 |
| Word 文稿（DOCX） | WPS 文字 → Hakurou | 正文哪一段新增、删除，哪句话改了数字 |
| 演示文稿（PPTX） | WPS 演示 → Hakurou | 哪一页新增、删除或移动，同页文字、对象位置和尺寸的前后变化 |

## 在 WPS 里看改动

下图中，数字从 12 改成了 18，另有一段新增、一段删除。「只看修改」把这三处变化放在一起。「完整对比」保留前后没改动的段落，方便核对上下文。

![WPS 文字对比示例，突出显示样本量从 12 改为 18、新增的分组说明和删除的备注](.github/images/wps-writer-changes.png)

演示文稿按页对照。复制一页、挪动图片或改动公式时，先从页码列表找到变化页，再看修改前后的位置标记。历史页无法生成静态预览时，面板会列出可识别的内容和对象变化。

<details>
<summary>查看 PPT 对比示例，包括原图不可用时的内容摘录</summary>

![WPS 演示对比示例，左侧列出修改、新增和删除的页，右侧列出文字和图片变化](.github/images/wps-slides-changes.png)

</details>

### 创建和恢复第一个版本

1. 在新文件夹里用 WPS 打开一份本地测试文稿，保存后点 **Hakurou → 版本历史**。首次使用按提示启用 Git 并设置昵称。
2. 点 **＋ 创建版本**，写下「初稿」。改一个数字，或复制一页幻灯片，再按 `Ctrl+S`。
3. 在 **历史** 中点「初稿」与当前已保存稿对比，切换 **只看修改 / 完整对比**。想取回旧稿时点 **恢复为副本**，另存到指定文件夹，当前文件保持原样。

配对后，点击 WPS 的版本功能会按需启动 Paper。Windows 主窗口关闭后会收进托盘。要停止服务，在托盘或「文件」菜单中选「退出 Hakurou Paper」。关闭窗口不会保存草稿。若 WPS 限制启动外部程序，手动打开 Paper 后刷新侧栏即可。

**试用时请留意**，DOCX 目前按正文段落对齐，图片、批注和纯格式变化可能看不到。复杂组合、旋转和部分嵌入对象可能影响 PPTX 标记。对比结果用于定位改动，最终排版请在 WPS 中确认。[更多限制和测试方法](tests/wps-panel/README.md)

## 在 Paper 里写 Markdown

直接输入或粘贴正文，用 `Ctrl+Shift+M` 在正文和源码间切换。两边共用撤销历史。图片和展示设置保存在文稿旁的资源目录，Markdown 可以继续用其他编辑器打开。初次体验可在「帮助 → 打开欢迎示例」查看完整示例。

![Paper 的 Markdown 可视化编辑工作区](.github/images/workspace.png)

- **边写边看变化**。创建版本后打开「显示版本修改」，查看当前草稿相对已记录版本的增删。未保存的文字也能参与比较。
- **导出与分享**。导出可编辑的 Word，按需使用参考模板、原生公式、表格和 PowerPoint EMF 图元。源码版和便携包需自行配置 Pandoc。也可创建含 Markdown 和关联资源的分享包。
- **接着写 Word**。导出的 DOCX 可以直接在 WPS 中继续修改并单独记录版本。两份文件分别保存，Word 的修改不会自动写回 Markdown。

<details>
<summary>查看修改标记、排版对比、源码差异和 Word 导出示例</summary>

![正文旁的修改标记](.github/images/revision-markers.png)
![带公式和图片的排版对比](.github/images/rendered-revision-preview.png)
![逐行比较 Markdown 源码](.github/images/advanced-diff.png)
![导出可编辑的 Word 文稿](.github/images/word-delivery.png)

</details>

## 保存、创建版本和同步

Paper 和两个 WPS 插件都用 **历史** 和 **同步** 两个入口。保存文件、创建版本、上传到远程是三个独立操作。

| 操作 | 范围 |
| --- | --- |
| 保存 | 写入当前文件。WPS 的版本对比读取已保存稿，云端自动保存由原软件管理。 |
| ＋ 创建版本 | 在本机用 Git 记录当前 Markdown 及关联资源，或一份已保存的 Office 文件。未改动时不会重复创建。 |
| 同步 → 上传版本 | 确认后发送当前分支的已提交历史，可能包含同一仓库里的其他文稿。 |
| 同步 → 检查更新 | 先获取远程记录，再对比并决定是否更新工作目录。 |

本地 Git 历史独立于 WPS 云历史。创建 Office 版本后，Paper 会按需在后台压缩仓库，保留历史。预览图和位置标记不会额外存进每个版本。新增或重新编码的大图仍会增加占用。

远程协作仍在试用。Markdown 支持对比本地与远程并处理部分冲突。WPS 应用更新前需要保存并关闭目标文档，仅支持工作区干净、只改目标文件且能快进的更新。[GitHub / Gitee 同步与账号设置](guides/remote-collaboration.md)

## 和 AI 一起写

日常写作、查看版本和对比都可以独立使用。[Hakurou Skills](skills/hakurou-skills/SKILL.md) 将各项协作能力整合在一起。首次打开和每次升级后会提醒一次，跳过后仍能在「帮助 → AI 协作」调整。定制版默认保留，也可以[备份并迁移](guides/software-updates.md#随主程序更新配套组件)。

| 想交给 AI 的事 | 工具与边界 |
| --- | --- |
| “把当前草稿的第二段缩短，先别保存。” | [Paper 本机命令行](guides/live-collaboration.md) 可读写打开的 Markdown 草稿，修改可撤销。 |
| “把这份 PPT 的结论改短一点。” | [原生窗口协作](skills/hakurou-skills/references/office.md)会先检查未保存内容。受管文稿改前复用或补建本地版本，改后有变化再保存并留版。[配置说明](tests/wps-panel/INSTALL.md#可选的-ai-协同和移除) |
| “把这份文档按指定的 Word 模板导出。” | [模板导出](skills/hakurou-skills/references/word-template.md)支持指定内容映射和导出校验，需要 .NET 8 SDK 和 Pandoc。[MathType 转换](skills/hakurou-skills/references/mathtype.md)另需本机 Word、MathType 和 Python 环境。 |

## 参与测试与开发

[试用清单与问题反馈](guides/beta-testing.md) · [全部发布版本](https://github.com/Hakur0uken/HakurouPaper/releases) · [软件更新](guides/software-updates.md)

桌面程序使用 Tauri、React 和 Rust。准备好 Node.js、npm 和 [Tauri 构建环境](https://v2.tauri.app/start/prerequisites/) 后，在仓库根目录运行以下命令。

```sh
npm ci
npm run tauri dev
```

Windows 测试版可用 `npm run tauri build -- --no-bundle` 构建。WPS 加载项需在各自电脑上单独配对，请勿分发配对文件、密钥或生成的离线加载项包。
