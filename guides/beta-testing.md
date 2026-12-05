# HakurouPaper 测试版上手清单

**Windows x64 · Paper 0.10.0-beta.1 · WPS 文字与演示 0.2.9**

有一份测试稿就可以参加。选你平常用的编辑器，先试下表中对应的一行。遇到问题时，记下复现步骤和你看见的结果。

## 第一次打开

- **下载便携包**。从 [GitHub 预发布版](https://github.com/Hakur0uken/HakurouPaper/releases/tag/v0.10.0-beta.1) 下载 Windows x64 ZIP，按[安装指南](../tests/wps-panel/INSTALL.md)核对 SHA-256，完整解压到固定的本地文件夹，再启动 `HakurouPaper.exe`。稳定版 0.9.1 不含 WPS 版本服务。
- **检查运行环境**。Windows 需要 WebView2，版本管理需要 Git。便携包未附带 Pandoc，导出 Word 时需要另行安装。
- **只写 Markdown**。打开 Paper 就能开始，无需安装 WPS 插件。要测试 WPS，请再完成下方配对。

### 把这段话发给能在你电脑上运行命令的 AI

> 请按 https://github.com/Hakur0uken/HakurouPaper 的安装指南下载并校验 Windows 预发布版，使用便携包中的程序和脚本为 WPS 文字和演示安装插件。请保留我的全局 Git 配置，安全提示由我确认。用独立的临时文稿检查两个插件是否都能打开、创建版本和对比，不要上传。

需要 Windows 桌面版 WPS、Edge、Node.js 和 npm。安装时需要联网下载依赖。插件与这台电脑及程序路径配对，安装后请保留程序位置。配对完成后，在 WPS 里点 **Hakurou → 版本历史** 即可按需启动后台服务。

## 试一次修改和恢复

在一个新的本地文件夹里创建测试稿，写几句话并保存。用「历史 → ＋ 创建版本」记下「初稿」。接下来任选一项。

| 在哪里试 | 做一次修改 | 应该看到什么 |
| --- | --- | --- |
| Paper | 改一段话，先不保存，勾选「显示版本修改」 | 修改标记出现在正文旁。切到源码再切回来，文字仍在。 |
| WPS 文字 | 保留第一段，把第二段的 12 改成 18，再加一段并保存 | 「只看修改」突出数字和新增段落。「完整对比」还能看到没改的第一段。 |
| WPS 演示 | 复制一页，在原页移动一个文本框，保存 | 对比初稿时，能区分新增页和修改页。检查前后位置标记是否对得上。 |

在 WPS 里再创建一个「修改稿」，从「初稿」选择「恢复为副本」。打开副本核对它是否回到修改前，当前文件应继续保留修改。全程无需设置远程仓库。

## 发现问题

可在 [GitHub Issues](https://github.com/Hakur0uken/HakurouPaper/issues/new) 按以下格式反馈。先遮住文档内容、文件路径和账号信息。请勿上传私人文档、配对文件、密钥或生成的插件包。

```text
环境：Windows 版本 / Paper 版本 / WPS 版本（如有）
入口：Paper、WPS 文字或 WPS 演示
复现步骤：从打开哪个类型的文件开始，依次点了什么，有没有保存
预期结果：
实际结果：如有报错请附脱敏截图
复现频率：每次 / 仅首次 / 偶尔
```

返回[项目首页](https://github.com/Hakur0uken/HakurouPaper) · [安装与常见问题](../tests/wps-panel/INSTALL.md)
