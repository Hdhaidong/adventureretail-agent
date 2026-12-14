# DSH 路线适配层 · marketplace-ops

**日期**：2026-12-12

## 挂载关系

- 事实源：`C:\Users\HD\adventure-retail\skills\marketplace-ops\`（平台无关，业务逻辑只在这里）
- DSH 挂载入口：`C:\Users\HD\.dsh\skills\marketplace-ops\SKILL.md`（frontmatter name=`marketplace-ops`，正文指向事实源）

## 挂载方式（2026-12-12 实测修订）

- **支持的同步通道：agent 用 DSH write 工具**把事实源 `SKILL.md` 镜像到 `.dsh\skills\marketplace-ops\SKILL.md`。
- **shell 复制不可用（实测）**：`Copy-Item` 写 `.dsh\` 被 DSH 文件沙箱拒绝（UnauthorizedAccessException），即使路径在会话工作区内。
- `sync.ps1` 因此定位为**校验器**：比对 src/dst 哈希，不一致时打印镜像指令。
  实测输出：`VERIFY OK: mount matches fact source (A54CD2BD…CCC89)`。
- 环境坑（实测记录，写脚本者必读）：
  1. 未签名脚本被执行策略拦 → 用 `-ExecutionPolicy Bypass -File`；
  2. Windows PowerShell 5.1 读 UTF-8 无 BOM 的中文脚本会乱码 → 脚本消息只用 ASCII；
  3. 脚本内含 `..` 的路径在子进程解析曾失败 → 一律绝对路径；
  4. 子进程无法嵌套调用 `pwsh`（不在 PATH）→ 用 `powershell.exe`。

## 验证状态（如实）

- [x] frontmatter 含 name + description（目录已两次实测刷新，最近一次为五渠道版描述）
- [x] 本机 `skill` 工具按名加载成功（2026-12-12 会话内实测）
- [x] 端到端样例（演练口径）：examples/ 两个演示包 + 复现检查点
- [x] 台账登记（第 8 行，「已可运行（演练样例口径）」，计入唯一数字 8）
- [x] 挂载哈希校验通过（sync.ps1，2026-12-12）
