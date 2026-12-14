# 签名指南 · Adventure Retail agent 发布物

> **当前口径（2026-12-15）**：内部试用版 · 不对外分发；**试用版不签名（不要证书）**。本指南仅在将来公开发布 / 需要消除 SmartScreen 警告时启用。

**状态**：流程就绪，**待证书**（采购后 10 分钟完成）。对应台账缺口「客户端未签名、无 SHA256 公示」——
SHA256 已由打包器自动生成（`.sha256` 文件随 zip）；本指南补签名与公示步骤。

## 一、证书

- 采购 OV/EV 代码签名证书（如 DigiCert/Sectigo/SSL.com；EV 可立即消除 SmartScreen 警告）
- Windows：证书导入本机证书存储（PFX 双击导入或 `certutil -user -importpfx My cert.pfx`）

## 二、签名（两选一）

**方式 A · 本打包器条件签名（推荐）**：
```powershell
# 设置环境变量后，package-kernel.ps1 / package-ar-agent.ps1 会自动签名（脚本已内置检测）
$env:AR_SIGN_CERT = "证书主题名（CN=...）或指纹"
pwsh -File desktop\package-kernel.ps1 -Version 1.1
```

**方式 B · 手动 signtool**：
```powershell
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /n "<证书名>" dist\ar-kernel-1.0.zip
signtool verify /pa /v dist\ar-kernel-1.0.zip
```

## 三、公示（对应台账缺口）

1. 发布 release 时附 `.sha256` 文件 + 在 release notes 里贴 SHA256 全值
2. 签名后补：签名证书名 + 时间戳 + 验证命令输出

## 四、脚本内的签名钩子（已预埋）

打包器在生成 zip 后检查 `$env:AR_SIGN_CERT`：存在则调用 `signtool sign`（找不到 signtool 时
打印提示并跳过，不阻塞打包）。证书就绪 → 设置环境变量 → 重跑打包器 → 签名完成。
