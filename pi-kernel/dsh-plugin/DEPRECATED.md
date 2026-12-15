# ⚠️ 此插件自 pi-kernel 剥离起不可用（2026-12-09 剥离提交 3c4db77）

`dsh-plugin/`（mic-dsh，DSH 路线业务插件，23 工具）内部依赖 `mic-plugin/*`——该业务插件已按
「CRM 不是标准件」红线剥离出 pi-kernel（现居 `D:\Hdhaidong-dev\adventure-business-plugins\mic-plugin`）。

**归宿**：整个目录待迁 `adventure-business-plugins\dsh-plugin\`（与 crm/retail/mic/automunas/shein-pattern 同库）。
其自测 `test/selftest-dsh.ts` 已同步移出 npm test 链。

在迁出前，本目录**不可用**（import 会直接失败）。勿在 pi-kernel 内修复——它是业务件，不是标准件。
