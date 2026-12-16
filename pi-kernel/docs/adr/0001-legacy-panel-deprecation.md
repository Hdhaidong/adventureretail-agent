# ADR 0001 — 老栈（Cordis 面板）弃用路线（P2-⑪）

> 状态：已接受 · 日期：2026-12-09 · 决策者：host

## 背景

pi-kernel 存在两套面板栈并存：
- `panel/`：老 Cordis 栈（web-console 原型）
- `panel-next/`：durable 新栈（正式面板）

审计报告（`audit-openworker-pimono-gap-v1-20261028.md` §2.4/2.14）标记为 🟡 功能性差距：多面板并存、维护面过宽、缺弃用路线。

## 决策

1. **`panel-next/` 定于一**，作为唯一面板栈。
2. **`panel/` 进入弃用路线**：不新增功能，仅保留只读回退（`panel-next/dist` 缺失时），后续版本移除。
3. 弃用期以 `PURE-AGENT-SPEC-v1.0` 为边界：纯 agent 底座形态下，老栈仅供开发期调试，不作为发布物。

## 影响

- `cli-app.ts` 的 `panelDir` 解析：优先 `panel-next/dist`，缺省回退 `panel`（现状不变，回退仅存活期）。
- 发布物不再打包 `panel/`。

## 后续

- 面板收敛（P1-④）执行时，正式删除 `panel/` 与相关 web-console 老壳引用。
