// dsh-plugin/index.mjs — 中国制造网运营助手 · DSH 路线适配(Cordis 插件)
// PI code 模式是主路线;本文件把同一份领域实现(mic-plugin/store.mjs + tools.mjs)接到 DSH:
//   - 读工具免审;写工具经 tools/pre-execute 审批闸门(被拒后不得自行重试)
//   - 业务清单 / 连接:DSH 侧最小底座(dsh-plugin/ops.mjs),与 PI 同字段
//   - 面板:宿主 webserver 的 /mic-dsh(只读投影 + 轮询刷新)
//   - 数据落 <DSH_HOME>/mic-dsh/(可用 dataDir 覆盖);关闭时落盘

import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MicStore } from '../mic-plugin/store.mjs'
import { buildMicTools } from '../mic-plugin/tools.mjs'
import { DshOpsStore } from './ops.mjs'
import { createBaseData } from './base-data.mjs'
import { createAgentPanel } from './panel.mjs'

export const name = 'mic-dsh'
export const inject = ['tools', 'systemPrompt']
export const PLUGIN_VERSION = '0.2.0'

const SYSTEM_PROMPT = `# 中国制造网运营助手(DSH 版)

你管理中国制造网(Made-in-China.com)的供应商店铺与采购寻源:

## 四条管线(守卫由工具层强制执行,拒绝理由原样转述)
- 产品:选品中 → 待发布 → 审核中 → 已上线 → 已下线;提交审核前必须定价并归入类目。
- 询盘:新询盘 → 已回复 → 已报价 → 谈判中 → 已成交/已流失;进入谈判前必须至少一条报价。
- 供应商池:线索 → 已联系 → 已验厂 → 已合格 → 已合作/已淘汰;约验厂需联系方式,转合格需验厂分≥60。
- 寻源:需求中 → 已发询价 → 报价回收中 → 比价谈判 → 已下单/已取消;比价需≥2 家报价,下单需选定供应商。

## 六类异常
询盘超时(48h 首响)/ 流量骤降(今日曝光 < 近 7 天日均 50%)/ P4P 超耗 / 认证临期(30 天)/ 报价倒挂 / 供应商与寻源停滞(14 天)。

## 业务清单与连接
- 用 business_list / connection_list 查看自己负责的业务线与接入状态;写操作(business_upsert / connection_upsert)需人工审批。
- 面板 /mic-dsh 是同一数据的只读投影。

## 红线
- 降价 >20% 必须 confirmDeepDiscount=true,且仍需人工审批。
- 一次只推进一步管线;读工具随时可用,写工具必须经审批;被拒后不得自行重试同类写入。
- 回答必须引用具体数字(库存/曝光/询盘/报价/停留天数);数据不足时如实说明,不编造。`

export function resolveConfig(input = {}) {
  const dshHome = process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh')
  return {
    dataDir: input.dataDir ?? join(dshHome, 'mic-dsh'),
    web: input.web !== false,
    webBase: input.webBase ?? '/mic-dsh',
    agentBase: input.agentBase ?? '/agent-dsh',
    agentPanel: input.agentPanel !== false,
  }
}

function toJsonSchema(parameters = {}) {
  const properties = {}
  const required = []
  for (const [key, def] of Object.entries(parameters)) {
    properties[key] = { type: def.type ?? 'string' }
    if (def.required) required.push(key)
  }
  return { type: 'object', properties, ...(required.length > 0 ? { required } : {}) }
}

function summarize(args = {}) {
  const keys = ['productId', 'inquiryId', 'supplierId', 'rfqId', 'model', 'toStage', 'newPrice', 'price', 'name', 'status']
  return keys
    .filter((key) => args?.[key] !== undefined)
    .slice(0, 4)
    .map((key) => `${key}=${String(args[key]).slice(0, 40)}`)
    .join(' ')
}

function opsTools(ops) {
  return [
    {
      name: 'business_list',
      description: '查看业务清单(业务线/状态/阶段/主责/KPI)。只读。',
      parameters: {},
      write: false,
      execute: () => {
        const lines = ops.listBusinesses()
        return { text: lines.length ? lines.map((b) => `${b.name} · ${b.status}${b.stage ? ` · ${b.stage}` : ''}`).join('\n') : '暂无业务线', details: { businesses: lines } }
      },
    },
    {
      name: 'business_upsert',
      description: '新增/更新业务清单条目。写操作，需审批。',
      parameters: {
        name: { type: 'string', required: true },
        domain: { type: 'string' },
        status: { type: 'string' },
        stage: { type: 'string' },
        owner: { type: 'string' },
      },
      write: true,
      execute: (args) => {
        const business = ops.upsertBusiness({ name: args.name, domain: args.domain, status: args.status, stage: args.stage, owner: args.owner })
        return { text: `已登记业务线「${business.name}」`, details: { business } }
      },
    },
    {
      name: 'connection_list',
      description: '查看连接(账号/渠道/数据源)的接入状态与健康度。只读。',
      parameters: {},
      write: false,
      execute: () => {
        const connections = ops.listConnections()
        return {
          text: connections.length ? connections.map((c) => `${c.name} · ${c.kind} · ${c.status}${c.healthy ? ' · 健康' : ''}`).join('\n') : '暂无连接',
          details: { connections },
        }
      },
    },
    {
      name: 'connection_upsert',
      description: '新增/更新连接(账号/渠道/数据源)。写操作，需审批。',
      parameters: {
        name: { type: 'string', required: true },
        kind: { type: 'string' },
        account: { type: 'string' },
        status: { type: 'string' },
        healthy: { type: 'boolean' },
      },
      write: true,
      execute: (args) => {
        const connection = ops.upsertConnection({ name: args.name, kind: args.kind, account: args.account, status: args.status, healthy: args.healthy })
        return { text: `连接「${connection.name}」→ ${connection.status}`, details: { connection } }
      },
    },
  ]
}

function panelHtml(title = '中国制造网运营助手 · DSH') {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box;margin:0;padding:0}
body{background:#0b0e14;color:#d7dde8;font:14px/1.6 "Segoe UI","Microsoft YaHei",system-ui,sans-serif}
header{display:flex;align-items:center;gap:12px;padding:14px 20px;border-bottom:1px solid #1e2635}
h1{font-size:16px}.spacer{flex:1}.hint{color:#7b869c;font-size:12px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;padding:14px 20px;max-width:1200px;margin:0 auto}
.stat{background:#131824;border:1px solid #1e2635;border-radius:10px;padding:12px 16px}
.stat .v{font-size:22px;font-weight:700;color:#6ea8fe}.stat .k{font-size:12px;color:#7b869c}
main{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:0 20px 20px;max-width:1200px;margin:0 auto}
.panel{background:#131824;border:1px solid #1e2635;border-radius:10px;overflow:hidden}
.panel h2{font-size:13px;color:#9fb0cc;padding:10px 14px;border-bottom:1px solid #1e2635}
.panel .body{padding:8px 14px 12px;max-height:420px;overflow:auto}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th{text-align:left;color:#7b869c;font-weight:500;padding:4px 8px;border-bottom:1px solid #1e2635}
td{padding:4px 8px;border-bottom:1px solid #171d2b}
.tag{padding:0 6px;border-radius:4px;font-size:11px;background:#1c2536;color:#8fa3c8}
.tag.ok{color:#7ee2a8;background:#10241a}.tag.warn{color:#ffd489;background:#2c2416}.tag.err{color:#ff9d9d;background:#2a1212}
</style></head><body>
<header><h1>中国制造网运营助手</h1><span class="hint">DSH · 只读投影 · 写操作经审批闸门</span><span class="spacer"></span><span class="hint" id="meta"></span></header>
<div class="stats" id="stats"></div>
<main>
<div class="panel"><h2>业务清单</h2><div class="body"><table><thead><tr><th>业务线</th><th>状态</th><th>阶段</th><th>KPI</th></tr></thead><tbody id="biz"></tbody></table></div></div>
<div class="panel"><h2>连接</h2><div class="body"><table><thead><tr><th>名称</th><th>类型</th><th>状态</th><th>账号</th></tr></thead><tbody id="conn"></tbody></table></div></div>
</main>
<script>
var BASE='/mic-dsh';
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
function refresh(){fetch(BASE+'/api/overview').then(function(r){return r.json()}).then(function(d){
 document.getElementById('stats').textContent='';
 [['业务线',d.counts.businesses],['经营中',d.counts.active],['连接',d.counts.connections],['连接异常',d.counts.errors]].forEach(function(x){var b=el('div','stat');b.appendChild(el('div','v',String(x[1])));b.appendChild(el('div','k',x[0]));document.getElementById('stats').appendChild(b)});
 var bt=document.getElementById('biz');bt.textContent='';
 d.businesses.forEach(function(b){var tr=el('tr');tr.appendChild(el('td','',b.name));var s=el('td','tag '+(b.status==='经营中'?'ok':b.status==='暂停'?'err':'warn'),b.status);tr.appendChild(s);tr.appendChild(el('td','',b.stage||'-'));tr.appendChild(el('td','hint',(b.kpis||[]).map(function(k){return k.label+' '+k.value}).join(' · ')));bt.appendChild(tr)});
 var ct=document.getElementById('conn');ct.textContent='';
 d.connections.forEach(function(c){var tr=el('tr');tr.appendChild(el('td','',c.name));tr.appendChild(el('td','',c.kind));var s=el('td','tag '+(c.status==='已连接'?'ok':c.status==='异常'?'err':'warn'),c.status);tr.appendChild(s);tr.appendChild(el('td','',c.account||'-'));ct.appendChild(tr)});
 document.getElementById('meta').textContent=new Date().toLocaleTimeString();
}).catch(function(){})}
refresh();setInterval(refresh,10000);
</script></body></html>`
}

export function apply(ctx, input = {}) {
  const config = resolveConfig(input)
  const store = new MicStore({
    file: join(config.dataDir, 'mic.json').replaceAll('\\', '/'),
    logger: (level, message) => ctx.logger?.(level, `[mic-dsh] ${message}`),
  })
  const ops = new DshOpsStore({ file: join(config.dataDir, 'ops.json').replaceAll('\\', '/') })
  const data = createBaseData({ dataDir: join(config.dataDir, 'base') })

  const definitions = [...buildMicTools({ store }), ...opsTools(ops)]
  const writeTools = new Set(definitions.filter((def) => def.write === true).map((def) => def.name))

  for (const def of definitions) {
    ctx.tools.register({
      name: def.name,
      description: def.description,
      parameters: toJsonSchema(def.parameters),
      async execute(args = {}) {
        const result = await def.execute(args)
        return { text: result.text, ...(result.details !== undefined ? { details: result.details } : {}) }
      },
    })
  }

  ctx.systemPrompt?.section({ name: 'mic-dsh:guide', order: 20, interpolate: false, text: SYSTEM_PROMPT })

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (!writeTools.has(exec.name)) return next()
    const summary = summarize(exec.args)
    return {
      kind: 'ask',
      reason: `中国制造网运营助手 · ${exec.name}${summary ? `（${summary}）` : ''}——即将写入运营数据，请确认。`,
    }
  })

  // 业务清单 / 连接默认都留空：底座非业务化，由宿主/用户按需经
  // business_upsert / connection_upsert 写入；MIC 不自动登记任何业务线与连接。

  if (config.web) {
    ctx.inject?.(['webServer'], (webCtx) => {
      const handle = async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const sub = url.pathname.replace(/\/+$/, '') === config.webBase ? '' : url.pathname.slice(config.webBase.length)
        const json = (status, body) => {
          res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify(body))
        }
        if (sub === '' || sub === '/') {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          res.end(panelHtml())
          return
        }
        if (sub === '/api/overview') {
          json(200, { ...ops.overview(), mic: store.brief().totals })
          return
        }
        if (sub === '/api/businesses') {
          json(200, { businesses: ops.listBusinesses() })
          return
        }
        if (sub === '/api/connections') {
          json(200, { connections: ops.listConnections() })
          return
        }
        json(404, { ok: false, error: `未知路径 ${url.pathname}` })
      }
      const dispose = webCtx.webServer.register({
        kind: 'prefix',
        path: config.webBase,
        handler: (req, res) => {
          handle(req, res).catch(() => {
            try {
              res.writeHead(500)
              res.end()
            } catch {
              /* headers 已发送 */
            }
          })
        },
      })
      webCtx.effect?.(() => dispose, 'mic-dsh web route')
    })
  }

  // 通用 Agent 面板：继承 PI 底座（业务/连接/知识包/通知/Persona/Webhook/洞察），
  // 直接托管 panel/ 静态资源，API 按 PI 投影形状输出；未实现的页诚实降级。
  if (config.web && config.agentPanel) {
    ctx.inject?.(['webServer'], (webCtx) => {
      const panelDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'panel')
      const panel = createAgentPanel({
        panelDir,
        data,
        ops,
        base: config.agentBase,
        logger: (level, message) => ctx.logger?.(level, `[agent-dsh] ${message}`),
      })
      const dispose = webCtx.webServer.register({
        kind: 'prefix',
        path: config.agentBase,
        handler: (req, res) => {
          panel.handle(req, res).catch(() => {
            try {
              res.writeHead(500)
              res.end()
            } catch {
              /* headers 已发送 */
            }
          })
        },
      })
      webCtx.effect?.(() => dispose, 'agent-dsh web route')
    })
  }

  ctx.effect?.(() => () => {
    store.persist()
    ops.persist()
  }, 'mic-dsh persist')

  ctx.logger?.('info', `mic-dsh v${PLUGIN_VERSION} 就绪：${definitions.length} 工具（读 ${definitions.length - writeTools.size} / 写 ${writeTools.size}）`)
  return { store, ops, data }
}
