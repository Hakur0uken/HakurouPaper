# HakurouPaper

[English](README_EN.md)

**让 AI 像处理代码一样理解和修改文稿，让人像编辑 Word 一样自然写作。**

HakurouPaper 是一个为 **人与 AI 共同写作** 而设计的本地优先学术写作空间。

底层是清晰、开放的 Markdown、结构化资源与 Git 版本历史；你面对的则是熟悉的可视化文档编辑体验。

无需学习 Markdown，也无需先学会 Git。自己写、让 AI 起草或修改、检查变化、恢复版本，最后再交付为 Word。

[下载 Windows 版本](https://github.com/Hakur0uken/HakurouPaper/releases/latest) · [查看全部发布版本](https://github.com/Hakur0uken/HakurouPaper/releases)

---


![HakurouPaper 主工作区：可视化文稿编辑](.github/images/workspace.png)

**0.9.1** 新建文稿后可直接输入或粘贴，欢迎提示会自动消失。完整示例在“帮助 → 打开欢迎示例”中。右键单击文件标签，可以保存、打开文件位置、复制文件路径、创建分享包、在独立窗口打开或关闭文稿。独立窗口保留原标签，两个窗口通过保存到磁盘的内容同步。版本历史会持续高亮正在比较的版本。

## 人和 AI，在同一个写作空间

AI 擅长处理结构化纯文本，程序员也早已有 Git 来查看修改、记录版本和随时撤回。

HakurouPaper 把这套能力带到普通文稿中：

* **对人**：像普通文档软件一样直接编辑；
* **对 AI**：底层始终是清晰、开放的 Markdown；
* **对协作**：每次修改都可以被查看、比较和恢复。


## 修改有迹可循

创建一个版本后继续写作，新增、修改和删除的位置会直接显示在文稿中。

查看修改时，正文仍然是正文，公式仍然是公式，图片仍然是图片。需要时，也可以进入高级模式查看精确的 Markdown Diff。


![HakurouPaper 修改标记](.github/images/revision-markers.png)

![HakurouPaper 排版后的版本比较](.github/images/rendered-revision-preview.png)

![HakurouPaper 高级 Markdown Diff](.github/images/advanced-diff.png)

> **Give documents the same AI collaboration safety net that code already has.**

## 从写作到 Word 交付

Markdown 是写作、AI 协作和版本管理的开放底层；当需要交付时，文稿可以继续以可编辑 Word 的形式流转。

Word 交付支持：

* 按 HakurouPaper 当前样式导出可编辑 Word
* 使用 Word 参考模板控制字体、标题和段落样式
* Word 原生公式 / MathType 可编辑公式
* 表格、本地图片与 PowerPoint EMF 矢量资源
* 实验性的精确 Word 模板交付


![HakurouPaper Word 文稿交付](.github/images/word-delivery.png)

## 本地、开放、轻量

HakurouPaper 基于 Tauri 构建，保持较小的安装体积和较低的硬件要求。

正文和公式保留在标准 Markdown 中，图片等资源保存在文稿附近，版本历史由标准 Git 管理。

即使以后换用其他支持 Markdown 的工具，你仍然可以继续打开和修改自己的文稿。

**你的文稿始终属于你。**

## 远程协作（试验中）

开发版将远程协作整合到“版本管理”：读取已有 Git 仓库信息、连接 GitHub / Gitee、创建版本并上传，或直接上传已有版本。“文件 → 更新工作目录”可拉取远程更新。仓库创建、成员邀请和首次 `git clone` 仍在外部完成。

首版使用 Git 凭据，无需注册第三方应用、部署授权服务或准备域名。Windows 版可保存 Gitee / GitHub 的 HTTPS 用户名与密码或令牌，秘密保存在 Windows 凭据管理器；账号按平台识别，多账号可为仓库单独选择。SSH 仓库沿用系统 SSH 身份。详见[远程协作使用说明](guides/remote-collaboration.md)。已完成真实 Gitee 仓库的 Git 传输测试，原生桌面完整交互及权限异常场景仍待验收；此入口仍属试验功能。

## 源码编辑与人机协作

0.9.0 增加标签栏“正文 / 源码”切换（`Ctrl+Shift+M`），可直接修改 Markdown，在相邻代码块之间插入普通说明文字。正文与源码共用当前文稿及撤销历史，保存仍由显式操作触发。代码块修订颜色和 WebView 默认右键菜单也已修复。

修改普通段落时保留其他块的 Markdown 原文；外部修改可与未保存内容进行三方合并；AI 可通过本机 CLI 读取、修改正在打开的文稿。用法与边界见[人机协作说明](guides/live-collaboration.md)。

远程协作新增“比较与合并”（试验功能）：比较已获取的双方版本，处理文字、图片及格式冲突，再确认合入本地。合并后仍需单独上传。

## 面向 AI / Agent 的 Word 交付 Skills

HakurouPaper 不绑定某一种 AI，也不要求你使用内置 Agent。你可以继续使用自己熟悉的 AI 或 Agent 进行写作与协作。

现已提供两项面向 Agent 的 Word 交付 Skill，分别覆盖精确模板导出与 MathType 公式转换：

* **`hakurou-word-template-export`**：将 HakurouPaper Markdown 文稿按明确的映射填入指定 Word 模板，保留模板的 OOXML 结构，并进行包级验证，适用于高保真的学术 Word 模板交付。
* **`hakurou-mathtype-batch`**：将已经导出、含 Word 原生公式（OMML）的 DOCX 转换为独立的 MathType 版本，公式保留为可编辑的 MathType OLE 对象；需安装 Microsoft Word 与 MathType 加载项。

这让 Agent 可以负责理解模板与文稿、制定映射和检查结果，而 Hakurou Skill 负责确定性的导出与转换。更多面向 Agent 的文稿工具仍在持续完善。

## 下载

目前提供 Windows 版本：

**[前往 Releases 下载 HakurouPaper](https://github.com/Hakur0uken/HakurouPaper/releases/latest)**

## Roadmap

* Hakurou Skills / 面向 Agent 的文稿工具
* 精确 Word 模板与学术交付完善
* Remote Git / GitHub / Gitee 协作与凭据认证验收
* 长文档性能优化
* 跨平台支持
