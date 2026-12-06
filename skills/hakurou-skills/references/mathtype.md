# MathType 交付

仅在明确需要 MathType 时使用。确认已导出的 DOCX 已关闭，检查源文件哈希、原生 OMML 和已有 MathType 对象。已有 MathType 时须明确要求重转。需要 Windows 交互桌面、Word、已启用的 MathType 加载项、Python 3 及 comtypes、pythoncom、pywinauto。先检查依赖，不擅自安装。

说明将启动 Word 并操作加载项，获得用户确认后创建独立的 `-mathtype.docx` 副本和本次专用的临时目录。不要覆盖已有文件。在 Skill 根目录运行

```powershell
py -3 scripts/mathtype_official_batch.py "<副本绝对路径>" --comtypes-cache "<临时目录>/cache" --manual-continue-file "<临时目录>/continue"
```

如出现需要人工处理的窗口，请用户完成后再按脚本提示继续。检查 JSON 输出中的 officialWorkflowUsed 为 true、beforeConversion 和 afterConversion 的原生公式减至零且 MathType 对象相应增加，再核验副本存在、源文件哈希未变。报告转换数量和路径。失败时保留源文件和可恢复的副本，不能用图片替换公式。
