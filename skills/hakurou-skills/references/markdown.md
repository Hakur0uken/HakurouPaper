# Markdown 实时编辑

使用 Node.js 18+，以下 `paper` 代表 `node "<Skill 根目录>/scripts/hakurou-agent.mjs"`。不要展示或复制连接文件中的令牌。

1. 运行 `paper docs`，用绝对路径或文档 ID 确认目标。新建未命名稿使用 ID。运行 `paper get <目标>`，读取编辑器中的 Markdown 和 revision，包括未保存的输入。只读请求到此为止。
2. 确认目标是当前活动页。单处修改使用 `paper replace <目标> "原文" "新文" --revision <revision>`。原文必须唯一，仅在确需全量替换时用 `--all`。多处修改可用 `paper apply <目标> <临时文件.json> --revision <revision>`，文件是 UTF-8 JSON 数组，每项为 `{"start":0,"end":2,"text":"替换内容"}`，范围按同一快照的 UTF-16 下标计算，左闭右开，不重叠。插图时使用用户认可的本地资源与相对路径，先确认资源可用。
3. 重新 get 复核。下次修改或保存使用最新 revision。版本冲突、超时或切换标签后先重读，保留用户同时输入的内容，不能直接重放旧修改或用磁盘稿覆盖。
4. 修改进入撤销历史。仅在用户要求保存时执行 `paper save <目标> --revision <revision>`。编辑命令不创建 Git 提交。报告实际保存状态。服务不可达或目标不明确时不要绕开编辑器写盘。
