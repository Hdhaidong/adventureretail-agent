# ADR 0003 — 凭据模块安全模型(env 记账默认 + opt-in vault + 显式授权)

> 状态:已接受 · 日期:2026-12-16 · 决策者:host
> 背景:DSH 官方源码对照(ADR 0002 附二)确认 pi-kernel 缺 `credentials/identity/account` 凭据三件套;v2.2.0 补齐(对标缺口清单 #1)。

## 决策

1. **默认不落盘(env 记账)**:凭据登记只存环境变量名(`envRef`),`resolve` 时读 `process.env`;值永不进 defineDoc/JSONL 会话转录。
2. **opt-in 本地 vault**:显式 `setFileValue` 才把值写 `<stateDir>/credentials/vault.json`(0600 best-effort);Doc 只记 `hasFile` + 脱敏值。
3. **默认脱敏**:一切读取投影走 `maskSecret`(首尾各 2 字符);全值仅服务面 `resolve(ref, { reveal: true })` 返回——**不设 reveal 工具**,全值不进模型工具面。
4. **显式授权(identities)**:一旦登记 identity,带 `agentId` 的 resolve 必须命中该 identity 的 `allowedRefs` 白名单,否则拒绝;宿主/UI(无 agentId)不受限。未登记任何 identity 时保持开放(不破坏既有调用方)。
5. **account 关联**:外部账号(provider/login/status)可挂 `credentialRef` 指向凭据 ref,形成 account → credential 的审计链。

## 备选与否定理由

- **全程加密 vault(master key)**:需要密钥管理基础设施,与「机制层不自持密钥」冲突;v1 以 env 记账覆盖 90% 场景,vault 仅兜底。留待 v2 评估 OS keychain。
- **凭据进 Doc 统一管理**:Doc 会被 checkpoint 到 JSONL/SQLite,密文泄漏面扩大——否决(红线:JSONL 零密文)。
- **写工具开放给模型**:凭据写入是高危面,保持「写仅宿主/UI」全仓哲学——否决。

## 后果

- 正面:JSONL 会话转录零密文可审计;模型侧只见脱敏值;授权门可拒未登记 agent。
- 代价:env 依赖部署方配置;vault.json 依赖宿主文件权限(Windows chmod 是 best-effort)。
- 迁移:无(v1 无旧账本);`ar.credentials.vault` version 1。
