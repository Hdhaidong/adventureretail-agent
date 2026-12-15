/* ============================================================
   Adventure Retail 桌面壳 · v0.4.0(频道+任务+审批三模块;双语补全+语言切换+审批徽标)
   三区 IA:频道(对话+消息频道) / 任务(任务管理一级模块) / 管理(设置+控制台)
   对齐项:①双语 UI(中/En,对齐星轨 i18n 三通道形态)
         ②任务管理真数据(durable task-queue:创建/取消/立即运行/运行历史,
           pending→running→done|failed|quarantined 状态机,对齐星轨 BatchTask)
         ③消息频道真数据(durable message-gateway:WhatsApp/企业微信/Slack 三平台 mock 占位,
           收件箱 + 未读水位线 + 模拟入站;AI 外发走 draft-gate 审批红线)
         ④SSE 实时事件流(task.queue/channels.inbox 事件驱动刷新 + 轮询兜底,对齐星轨 sse-atoms)
   数据:preload IPC(adventure.fetchApi/chat/entries/taskCreate/taskCancel/taskRun/onSSE) → pi-kernel
   本地态:localStorage 'ar.shell.v2'(宽度/置顶/命名/隐藏/选中/主题/语言)
   ============================================================ */
'use strict';

/* ---------------- 配置与本地态 ---------------- */
const STORE_KEY = 'ar.shell.v2';
const POLL_MS = 20000;

const store = loadStore();
function loadStore() {
  const s = { width: 264, names: {}, hidden: [], sessionPins: [], selectedId: null, theme: 'light', lang: 'zh' };
  try { Object.assign(s, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); } catch { /* ignore */ }
  return s;
}
function saveStore() { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* ignore */ } }

/* ---------------- i18n 双语(对齐星轨:语言状态本地持久化,切换即全量重渲染) ---------------- */
const I18N = {
  zh: {
    'nav.channels': '频道', 'nav.tasks': '任务', 'nav.manage': '管理',
    'search.channels': '搜索频道', 'search.tasks': '搜索任务', 'search.manage': '搜索管理项',
    'chat.empty.t': '不止聊天,搞定一切', 'chat.empty.d': '开箱即用 · 能力持续更新的 AI 工作搭子',
    'chat.placeholder': '输入消息…', 'chat.sendFailed': '发送失败',
    'kernel.online': '内核在线', 'kernel.offline': '内核离线', 'kernel.noApi': '未配置内核',
    'list.pinned': '置顶', 'list.channels': '频道', 'list.gw': '消息频道',
    'gw.mock': '演示模式 · 未接真实渠道', 'gw.configured': '已连接',
    'gw.placeholder': '发送到 {name}…', 'gw.empty.d': '该频道还没有消息，发送一条试试',
    'gw.simIn': '模拟入站消息', 'gw.simIn.default': '(模拟入站消息)',
    'channels.noMatch': '没有匹配的频道', 'channels.empty': '还没有频道',
    'channels.hint': '开始对话后,频道会显示在这里',
    'menu.pin': '置顶', 'menu.unpin': '取消置顶', 'menu.rename': '重命名',
    'menu.remove': '从列表移除',
    'task.empty.t': '还没有任务', 'task.empty.d': '在上方创建第一个任务,或让 AI 在频道中创建',
    'task.empty.side': '在上方创建,或让 AI 在频道中创建',
    'tasks.noMatch': '没有匹配的任务',
    'task.unit': '个任务', 'task.runs.count': '已运行', 'task.last': '最近', 'task.next': '下次',
    'task.run': '运行', 'task.cancel': '取消任务',
    'task.status.pending': '待办', 'task.status.running': '进行中',
    'task.status.done': '已完成', 'task.status.failed': '失败',
    'task.status.quarantined': '已隔离', 'task.status.cancelled': '已取消',
    'task.status.denied': '已拒绝',
    'task.schedule.manual': '手动触发', 'task.schedule.once': '单次', 'task.schedule.cron': '周期',
    'task.runs.head': '最近运行', 'task.runs.empty': '还没有运行记录',
    'task.form.title': '任务标题', 'task.form.instructions': '任务指令(要执行的工作说明)',
    'task.form.create': '创建', 'task.form.cronPh': 'cron 表达式,如 */30 * * * *(分 时 日 月 周)',
    'appr.empty': '没有待审草稿', 'appr.approve': '批准', 'appr.reject': '拒绝', 'appr.deliver': '投递',
    'appr.fail': '草稿决策失败', 'manage.noMatch': '没有匹配的管理项',
    'mg.model': '模型', 'mg.model.desc': '内核默认模型 · 自有密钥接入排期中',
    'mg.caps': '能力与扩展', 'mg.caps.desc': '浏览器操作 · 计算机操作 均已可用',
    'mg.approvals': '审批', 'mg.approvals.desc': '外发草稿审批 · 写操作人工确认 · 审计留痕',
    'mg.appearance': '外观', 'mg.appearance.desc': '浅色 / 深色主题与界面语言',
    'mg.console': '内核控制台', 'mg.console.desc': '会话 · 能力 · 审批 完整控制台',
    'badge.soon': '排期中', 'badge.ok': '可用',
    'theme.light': '浅色', 'theme.dark': '深色', 'lang.zh': '中文', 'lang.en': 'English',
    'console.open': '打开控制台', 'console.back': '返回管理',
    'sidebar.collapse': '隐藏侧边栏', 'sidebar.expand': '展开侧边栏',
    'topbar.new': '新频道', 'attach': '附件(即将支持)', 'send': '发送',
    'resize': '拖拽调整宽度', 'more': '更多操作',
  },
  en: {
    'nav.channels': 'Channels', 'nav.tasks': 'Tasks', 'nav.manage': 'Manage',
    'search.channels': 'Search channels', 'search.tasks': 'Search tasks', 'search.manage': 'Search settings',
    'chat.empty.t': 'Beyond chat — get things done', 'chat.empty.d': 'Out-of-the-box AI workmate with ever-growing capabilities',
    'chat.placeholder': 'Type a message…', 'chat.sendFailed': 'Send failed',
    'kernel.online': 'Kernel online', 'kernel.offline': 'Kernel offline', 'kernel.noApi': 'Kernel not configured',
    'list.pinned': 'Pinned', 'list.channels': 'Channels', 'list.gw': 'Message Channels',
    'gw.mock': 'Demo mode · not connected', 'gw.configured': 'Connected',
    'gw.placeholder': 'Send to {name}…', 'gw.empty.d': 'No messages yet — send one to try',
    'gw.simIn': 'Simulate inbound message', 'gw.simIn.default': '(simulated inbound)',
    'channels.noMatch': 'No matching channels', 'channels.empty': 'No channels yet',
    'channels.hint': 'Channels appear here after you start a conversation',
    'menu.pin': 'Pin', 'menu.unpin': 'Unpin', 'menu.rename': 'Rename',
    'menu.remove': 'Remove from list',
    'task.empty.t': 'No tasks yet', 'task.empty.d': 'Create your first task above, or let AI create one in a channel',
    'task.empty.side': 'Create above, or let AI create in a channel',
    'tasks.noMatch': 'No matching tasks',
    'task.unit': 'tasks', 'task.runs.count': 'runs', 'task.last': 'last', 'task.next': 'next',
    'task.run': 'Run', 'task.cancel': 'Cancel',
    'task.status.pending': 'Pending', 'task.status.running': 'Running',
    'task.status.done': 'Done', 'task.status.failed': 'Failed',
    'task.status.quarantined': 'Quarantined', 'task.status.cancelled': 'Cancelled',
    'task.status.denied': 'Denied',
    'task.schedule.manual': 'Manual trigger', 'task.schedule.once': 'Once', 'task.schedule.cron': 'Cron',
    'task.runs.head': 'Recent runs', 'task.runs.empty': 'No runs yet',
    'task.form.title': 'Task title', 'task.form.instructions': 'Instructions (what the agent should do)',
    'task.form.create': 'Create', 'task.form.cronPh': 'Cron, e.g. */30 * * * * (min hour day month weekday)',
    'appr.empty': 'No pending drafts', 'appr.approve': 'Approve', 'appr.reject': 'Reject', 'appr.deliver': 'Deliver',
    'appr.fail': 'Draft decision failed', 'manage.noMatch': 'No matching settings',
    'mg.model': 'Model', 'mg.model.desc': 'Default kernel model · BYO key coming soon',
    'mg.caps': 'Capabilities', 'mg.caps.desc': 'Browser control & computer control available',
    'mg.approvals': 'Approvals', 'mg.approvals.desc': 'Outbound draft gate · human-in-the-loop writes · audit trail',
    'mg.appearance': 'Appearance', 'mg.appearance.desc': 'Light / dark theme & UI language',
    'mg.console': 'Kernel Console', 'mg.console.desc': 'Sessions · capabilities · approvals console',
    'badge.soon': 'Planned', 'badge.ok': 'Available',
    'theme.light': 'Light', 'theme.dark': 'Dark', 'lang.zh': '中文', 'lang.en': 'English',
    'console.open': 'Open Console', 'console.back': 'Back to Manage',
    'sidebar.collapse': 'Hide sidebar', 'sidebar.expand': 'Show sidebar',
    'topbar.new': 'New channel', 'attach': 'Attachments (coming soon)', 'send': 'Send',
    'resize': 'Drag to resize', 'more': 'More actions',
  },
};
function t(key) { return (I18N[store.lang] || I18N.zh)[key] || I18N.zh[key] || key; }

/* URL 参数:?api=&token=(主进程注入) */
const q = new URLSearchParams(location.search);
const API = (q.get('api') || '').replace(/\/+$/, '');
const TOKEN = q.get('token') || '';

/* ---------------- DOM 快捷 ---------------- */
const $ = (id) => document.getElementById(id);
const els = {
  sidebar: $('sidebar'), app: $('app'), resizer: $('resizer'),
  btnCollapse: $('btnCollapse'), btnExpand: $('btnExpand'), btnNew: $('btnNew'),
  search: $('search'), nav: $('sbNav'), listBody: $('listBody'),
  kernelDot: $('kernelDot'), kernelText: $('kernelText'),
  main: $('main'), chatScroll: $('chatScroll'), chatEmpty: $('chatEmpty'),
  chatList: $('chatList'), chatInput: $('chatInput'), btnSend: $('btnSend'),
  btnAttach: $('btnAttach'), btnSimIn: $('btnSimIn'),
  taskStats: $('taskStats'), taskBody: $('taskBody'),
  taskNew: $('taskNew'), taskTitle: $('taskTitle'), taskScheduleKind: $('taskScheduleKind'),
  taskOnceRow: $('taskOnceRow'), taskAt: $('taskAt'),
  taskCronRow: $('taskCronRow'), taskCron: $('taskCron'),
  taskInstructions: $('taskInstructions'), btnAddTask: $('btnAddTask'),
  taskRunsWrap: $('taskRunsWrap'), taskRunsHead: $('taskRunsHead'), taskRunsBody: $('taskRunsBody'),
  manageBody: $('manageBody'),
  consoleFrame: $('console'), btnBackConsole: $('btnBackConsole'),
};

/* ---------------- 图标(16x16 线性风格) ---------------- */
const svg = (inner) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const ICONS = {
  collapse: svg('<path d="M10 3 5 8l5 5"/>'),
  expand: svg('<path d="M6 3l5 5-5 5"/>'),
  plus: svg('<path d="M8 3v10M3 8h10"/>'),
  channels: svg('<path d="M5.5 2.5v11M10.5 2.5v11M2.5 5.5h11M2.5 10.5h11"/>'),
  tasks: svg('<path d="M2.5 4.5l1.8 1.8L7.5 3"/><path d="M2.5 11.5l1.8 1.8L7.5 10"/><path d="M9.5 5h4M9.5 12h4"/>'),
  manage: svg('<path d="M2.5 5h11M2.5 11h11"/><circle cx="6" cy="5" r="1.6"/><circle cx="10.5" cy="11" r="1.6"/>'),
  model: svg('<rect x="5" y="5" width="6" height="6" rx="1"/><path d="M8 2v2M8 12v2M2 8h2M12 8h2M3.5 3.5l1.4 1.4M11.1 11.1l1.4 1.4M12.5 3.5l-1.4 1.4M4.9 11.1l-1.4 1.4"/>'),
  capabilities: svg('<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><path d="M9 11.2h4.5M11.2 9v4.5"/>'),
  approvals: svg('<path d="M8 1.8l5 2v4c0 3.2-2.1 5.5-5 6.4-2.9-.9-5-3.2-5-6.4v-4z"/><path d="M5.8 8l1.6 1.6 3-3"/>'),
  appearance: svg('<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 010 11z" fill="currentColor" stroke="none"/>'),
  console: svg('<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M4.5 6l2 2-2 2M8 10.5h3.5"/>'),
  back: svg('<path d="M10 3 5 8l5 5"/>'),
  attach: svg('<path d="M10.5 6.5l-4.2 4.2a2 2 0 002.8 2.8l4.6-4.6a3.4 3.4 0 00-4.8-4.8L4 9a4.8 4.8 0 006.8 6.8"/>'),
  menuDots: svg('<circle cx="4" cy="8" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="12" cy="8" r=".9"/>'),
  send: svg('<path d="M14.5 1.5L7.5 8.5M14.5 1.5l-4 12.5-3-6-6-3z"/>'),
  simIn: svg('<path d="M8 2.5v6.5M5 6.5l3 3 3-3"/><path d="M2.5 10.5v1.5a1 1 0 001 1h9a1 1 0 001-1v-1.5"/>'),
};

/* ---------------- 三区定义 ---------------- */
const AREAS = [
  { key: 'channels', icon: 'channels' },
  { key: 'tasks', icon: 'tasks' },
  { key: 'manage', icon: 'manage' },
];

/* 管理卡片(侧栏与主区同源;文案走 i18n:titleKey/descKey) */
const MANAGE_CARDS = [
  { id: 'mg-model', icon: 'model', titleKey: 'mg.model', descKey: 'mg.model.desc', soon: true },
  { id: 'mg-caps', icon: 'capabilities', titleKey: 'mg.caps', descKey: 'mg.caps.desc', soon: false },
  { id: 'mg-approvals', icon: 'approvals', titleKey: 'mg.approvals', descKey: 'mg.approvals.desc', soon: false },
  { id: 'mg-appearance', icon: 'appearance', titleKey: 'mg.appearance', descKey: 'mg.appearance.desc', soon: false },
  { id: 'mg-console', icon: 'console', titleKey: 'mg.console', descKey: 'mg.console.desc', soon: false },
];

/* ---------------- 工具 ---------------- */
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------------- 区路由 ---------------- */
function renderNav() {
  els.nav.innerHTML = '';
  for (const area of AREAS) {
    const btn = document.createElement('button');
    btn.className = 'nav-main' + (els.main.dataset.area === area.key ? ' active' : '');
    btn.dataset.area = area.key;
    btn.innerHTML = ICONS[area.icon] + `<span class="nav-label">${t('nav.' + area.key)}</span>`;
    if (area.key === 'manage') {
      const badge = document.createElement('span');
      badge.id = 'navManageBadge';
      badge.className = 'nav-badge';
      badge.hidden = true;
      btn.appendChild(badge);
    }
    btn.addEventListener('click', () => setArea(area.key));
    els.nav.appendChild(btn);
  }
  updateApproveBadge();
}

function setArea(area, force) {
  const changed = force || els.main.dataset.area !== area;
  els.main.dataset.area = area;
  delete els.main.dataset.view;
  els.nav.querySelectorAll('.nav-main').forEach((b) => b.classList.toggle('active', b.dataset.area === area));
  els.search.placeholder = t('search.' + area);
  if (changed) {
    renderList();
    if (area === 'tasks') renderTasks();
    if (area === 'manage') renderManage();
  }
  if (area === 'channels') els.chatInput.focus();
}

/* ---------------- 侧栏列表(按区渲染) ---------------- */
function renderList() {
  const area = els.main.dataset.area;
  if (area === 'tasks') renderTaskSideList();
  else if (area === 'manage') renderManageSideList();
  else renderChannelList();
}

function appendLabel(text) {
  const d = document.createElement('div');
  d.className = 'list-label';
  d.textContent = text;
  return d;
}

/* 频道列表(会话 + mc-4 消息频道分组) */
function renderChannelList() {
  els.listBody.innerHTML = '';
  const kw = els.search.value.trim().toLowerCase();
  const list = visibleSessions();
  const gwList = gwState.channels.filter((c) => !kw || c.brandName.toLowerCase().includes(kw));
  if (!list.length && !gwList.length) {
    const empty = document.createElement('div');
    empty.className = 'sess-empty';
    empty.innerHTML = `<div class="t">${state.sessions.length ? t('channels.noMatch') : t('channels.empty')}</div>`
      + (state.sessions.length ? '' : t('channels.hint'));
    els.listBody.appendChild(empty);
    return;
  }
  const pinned = list.filter((s) => isPinnedSession(s));
  const rest = list.filter((s) => !isPinnedSession(s));
  if (pinned.length) {
    els.listBody.appendChild(appendLabel(t('list.pinned')));
    for (const s of pinned) els.listBody.appendChild(sessionRow(s));
  }
  if (rest.length) {
    els.listBody.appendChild(appendLabel(t('list.channels')));
    for (const s of rest) els.listBody.appendChild(sessionRow(s));
  }
  if (gwList.length) {
    els.listBody.appendChild(appendLabel(t('list.gw')));
    for (const c of gwList) els.listBody.appendChild(gwRow(c));
  }
}

/* 任务侧栏列表(durable 任务真数据) */
function renderTaskSideList() {
  els.listBody.innerHTML = '';
  const kw = els.search.value.trim().toLowerCase();
  const list = taskState.tasks.filter((tk) => !kw || tk.title.toLowerCase().includes(kw));
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'sess-empty';
    empty.innerHTML = `<div class="t">${taskState.tasks.length ? t('tasks.noMatch') : t('task.empty.t')}</div>`
      + (taskState.tasks.length ? '' : t('task.empty.side'));
    els.listBody.appendChild(empty);
    return;
  }
  els.listBody.appendChild(appendLabel(t('nav.tasks')));
  for (const tk of list) {
    const row = document.createElement('div');
    row.className = 'task-row' + (taskState.selectedTaskId === tk.id ? ' selected' : '');
    row.innerHTML = `<span class="status-dot ${tk.status}"></span><span class="tr-title">${escapeHtml(tk.title)}</span>`;
    row.addEventListener('click', () => {
      taskState.selectedTaskId = tk.id;
      renderTasks(); renderList();
    });
    els.listBody.appendChild(row);
  }
}

/* 管理侧栏列表 */
function renderManageSideList() {
  els.listBody.innerHTML = '';
  const kw = els.search.value.trim().toLowerCase();
  const list = MANAGE_CARDS.filter((c) => !kw || t(c.titleKey).toLowerCase().includes(kw) || t(c.descKey).toLowerCase().includes(kw));
  els.listBody.appendChild(appendLabel(t('nav.manage')));
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'sess-empty';
    empty.innerHTML = `<div class="t">${t('manage.noMatch')}</div>`;
    els.listBody.appendChild(empty);
    return;
  }
  for (const c of list) {
    const row = document.createElement('div');
    row.className = 'mg-row';
    row.innerHTML = ICONS[c.icon]
      + `<span class="mgr-title">${escapeHtml(t(c.titleKey))}</span>`
      + `<span class="mgr-badge ${c.soon ? 'soon' : 'ok'}">${t(c.soon ? 'badge.soon' : 'badge.ok')}</span>`;
    row.addEventListener('click', () => {
      setArea('manage');
      renderManage();
      const card = document.getElementById(c.id);
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    els.listBody.appendChild(row);
  }
}

/* ---------------- 任务管理(durable task-queue 真数据:创建/取消/立即运行/运行历史) ---------------- */
const taskState = { tasks: [], runs: [], selectedTaskId: null };

async function refreshTasks() {
  if (!window.adventure.tasks) return;
  try {
    const res = await window.adventure.tasks();
    if (res.status === 200) {
      taskState.tasks = Array.isArray(res.tasks) ? res.tasks : [];
      taskState.runs = Array.isArray(res.runs) ? res.runs : [];
      if (!taskState.tasks.some((x) => x.id === taskState.selectedTaskId)) taskState.selectedTaskId = null;
      renderTasks();
    }
  } catch { /* 内核未就绪时静默 */ }
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function statusLabel(s) { return t('task.status.' + s); }

function scheduleText(tk) {
  const s = tk.schedule;
  if (!s) return t('task.schedule.manual');
  if (s.kind === 'once') return t('task.schedule.once') + (s.at ? ' ' + fmtTime(s.at) : '');
  return t('task.schedule.cron') + ' ' + (s.cron || '');
}

function taskCard(tk) {
  const card = document.createElement('div');
  card.className = 'task-card' + (taskState.selectedTaskId === tk.id ? ' selected' : '');
  const badge = document.createElement('span');
  badge.className = 'task-badge ' + tk.status;
  badge.textContent = statusLabel(tk.status);
  const body = document.createElement('div');
  body.className = 'tc-body';
  const title = document.createElement('div');
  title.className = 'tc-title';
  title.textContent = tk.title;
  const meta = document.createElement('div');
  meta.className = 'tc-meta';
  const parts = [scheduleText(tk), `${t('task.runs.count')} ${tk.runCount}`];
  if (tk.lastStatus) parts.push(`${t('task.last')} ${tk.lastStatus}`);
  if (tk.nextRunAt && tk.schedule) parts.push(`${t('task.next')} ${fmtTime(tk.nextRunAt)}`);
  meta.textContent = parts.join(' · ');
  body.append(title, meta);
  card.append(badge, body);
  if (tk.status === 'pending' || tk.status === 'failed' || tk.status === 'quarantined') {
    const run = document.createElement('button');
    run.className = 'tc-btn';
    run.textContent = t('task.run');
    run.addEventListener('click', (e) => { e.stopPropagation(); runTask(tk.id); });
    card.appendChild(run);
  }
  if (tk.status === 'pending') {
    const cancel = document.createElement('button');
    cancel.className = 'tc-btn danger';
    cancel.textContent = t('task.cancel');
    cancel.addEventListener('click', (e) => { e.stopPropagation(); cancelTask(tk.id); });
    card.appendChild(cancel);
  }
  card.addEventListener('click', () => {
    taskState.selectedTaskId = taskState.selectedTaskId === tk.id ? null : tk.id;
    renderTasks(); renderList();
  });
  return card;
}

async function runTask(id) {
  try {
    const res = await window.adventure.taskRun(id);
    if (res.status !== 200) console.warn('taskRun failed:', res.error);
  } catch (err) { console.warn('taskRun:', err); }
  refreshTasks();
}

async function cancelTask(id) {
  try {
    const res = await window.adventure.taskCancel(id);
    if (res.status !== 200) console.warn('taskCancel failed:', res.error);
  } catch (err) { console.warn('taskCancel:', err); }
  refreshTasks();
}

function renderTasks() {
  els.taskBody.innerHTML = '';
  const kw = els.search.value.trim().toLowerCase();
  const list = taskState.tasks
    .filter((tk) => !kw || tk.title.toLowerCase().includes(kw) || tk.instructions.toLowerCase().includes(kw));
  const running = taskState.tasks.filter((tk) => tk.status === 'running').length;
  els.taskStats.textContent = taskState.tasks.length
    ? `${taskState.tasks.length} ${t('task.unit')}` + (running ? ` · ${t('task.status.running')} ${running}` : '')
    : '';
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'task-empty';
    empty.innerHTML = `<div class="t">${t('task.empty.t')}</div><div class="d">${t('task.empty.d')}</div>`;
    els.taskBody.appendChild(empty);
  } else {
    for (const tk of list) els.taskBody.appendChild(taskCard(tk));
  }
  renderTaskRuns();
}

function renderTaskRuns() {
  const sel = taskState.selectedTaskId;
  const runs = sel ? taskState.runs.filter((r) => r.taskId === sel) : taskState.runs;
  const selTask = sel ? taskState.tasks.find((x) => x.id === sel) : null;
  els.taskRunsWrap.hidden = false;
  els.taskRunsHead.textContent = selTask ? `「${selTask.title}」· ${t('task.runs.head')}` : t('task.runs.head');
  els.taskRunsBody.innerHTML = '';
  if (!runs.length) {
    const empty = document.createElement('div');
    empty.className = 'run-empty';
    empty.textContent = t('task.runs.empty');
    els.taskRunsBody.appendChild(empty);
    return;
  }
  const titleOf = (id) => (taskState.tasks.find((x) => x.id === id) || {}).title || id;
  const runLabel = { ok: 'OK', error: t('task.status.failed'), denied: t('task.status.denied') };
  for (const r of runs.slice(0, 30)) {
    const row = document.createElement('div');
    row.className = 'run-row';
    const st = r.status ? r.status : 'ing';
    row.innerHTML = `<span class="rr-status ${st}">${r.status ? (runLabel[r.status] || r.status) : t('task.status.running')}</span>`
      + `<span class="rr-title">${escapeHtml(titleOf(r.taskId))}</span>`
      + `<span class="rr-trigger">${escapeHtml(r.trigger || '')}</span>`
      + `<span class="rr-time">${escapeHtml(fmtTime(r.finishedAt || r.startedAt))}</span>`;
    els.taskRunsBody.appendChild(row);
  }
}

/* 创建表单:调度类型切换 + 提交 */
function syncScheduleRows() {
  const kind = els.taskScheduleKind.value;
  els.taskOnceRow.hidden = kind !== 'once';
  els.taskCronRow.hidden = kind !== 'cron';
}

async function createTaskFromForm() {
  const title = els.taskTitle.value.trim();
  const instructions = els.taskInstructions.value.trim();
  if (!title) { els.taskTitle.focus(); return; }
  if (!instructions) { els.taskInstructions.focus(); return; }
  const kind = els.taskScheduleKind.value;
  let schedule;
  if (kind === 'once') {
    schedule = { kind: 'once' };
    if (els.taskAt.value) schedule.at = new Date(els.taskAt.value).toISOString();
  } else if (kind === 'cron') {
    const cron = els.taskCron.value.trim();
    if (!cron) { els.taskCron.focus(); return; }
    schedule = { kind: 'cron', cron };
  }
  try {
    const res = await window.adventure.taskCreate({ title, instructions, ...(schedule ? { schedule } : {}) });
    if (res.status !== 200) { console.warn('taskCreate failed:', res.error); return; }
    els.taskTitle.value = ''; els.taskInstructions.value = ''; els.taskAt.value = ''; els.taskCron.value = '';
    els.taskScheduleKind.value = 'manual';
    syncScheduleRows();
    refreshTasks();
  } catch (err) { console.warn('taskCreate:', err); }
}

els.taskScheduleKind.addEventListener('change', syncScheduleRows);
els.btnAddTask.addEventListener('click', createTaskFromForm);
els.taskTitle.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); createTaskFromForm(); }
});
els.taskInstructions.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); createTaskFromForm(); }
});

/* ---------------- 消息频道(mc-4:durable message-gateway 真数据) ---------------- */
const gwState = { channels: [] };
const inbox = { active: false, channel: null };
const GW_META = {
  whatsapp: { color: '#25d366' },
  wecom: { color: '#0084ff' },
  slack: { color: '#611f69' },
};

async function refreshChannels() {
  if (!window.adventure.channels) return;
  try {
    const res = await window.adventure.channels();
    if (res.status === 200) {
      gwState.channels = Array.isArray(res.channels) ? res.channels : [];
      if (els.main.dataset.area === 'channels') renderList();
      syncInboxUI();
    }
  } catch { /* 内核未就绪时静默 */ }
}

function gwRow(c) {
  const row = document.createElement('div');
  row.className = 'gw-row' + (inbox.active && inbox.channel === c.id ? ' selected' : '');
  row.dataset.gw = c.id;
  const dot = document.createElement('span');
  dot.className = 'gw-dot';
  dot.style.background = (GW_META[c.id] || {}).color || 'var(--accent)';
  const body = document.createElement('div');
  body.className = 'sess-body';
  const title = document.createElement('div');
  title.className = 'sess-title';
  title.textContent = c.brandName;
  const preview = document.createElement('div');
  preview.className = 'sess-preview';
  preview.textContent = c.status === 'configured' ? t('gw.configured') : t('gw.mock');
  body.append(title, preview);
  row.append(dot, body);
  if (c.unread > 0) {
    const badge = document.createElement('span');
    badge.className = 'gw-unread';
    badge.textContent = c.unread > 99 ? '99+' : String(c.unread);
    row.appendChild(badge);
  }
  row.addEventListener('click', () => selectGw(c.id));
  return row;
}

async function selectGw(id) {
  inbox.active = true;
  inbox.channel = id;
  store.selectedId = null; saveStore();
  setArea('channels');
  renderList();
  syncInboxUI();
  await loadChannelMessages(id);
  try { await window.adventure.channelMarkRead(id); } catch { /* 静默 */ }
  refreshChannels();
}

function exitInbox() {
  if (!inbox.active) return;
  inbox.active = false;
  inbox.channel = null;
  syncInboxUI();
  loadMessages();
}

/** inbox 模式 UI 同步:占位文案/模拟入站按钮/空状态文案 */
function syncInboxUI() {
  const meta = gwState.channels.find((c) => c.id === inbox.channel) || null;
  els.chatInput.placeholder = inbox.active && meta ? t('gw.placeholder').replace('{name}', meta.brandName) : t('chat.placeholder');
  els.btnSimIn.hidden = !inbox.active;
  const tEl = els.chatEmpty.querySelector('.t');
  const dEl = els.chatEmpty.querySelector('.d');
  if (tEl && dEl) {
    if (inbox.active && meta) { tEl.textContent = meta.brandName; dEl.textContent = t('gw.empty.d'); }
    else { tEl.textContent = t('chat.empty.t'); dEl.textContent = t('chat.empty.d'); }
  }
}

async function loadChannelMessages(id) {
  if (!window.adventure.channelMessages) return;
  try {
    const res = await window.adventure.channelMessages(id);
    if (res.status !== 200) return;
    const list = Array.isArray(res.messages) ? res.messages : [];
    els.chatList.innerHTML = '';
    if (!list.length) { els.main.classList.remove('has-messages'); return; }
    els.main.classList.add('has-messages');
    for (const m of list) appendMsg(m.direction === 'out' ? 'user' : 'assistant', m.text, fmtTime(m.at));
  } catch { /* 内核未就绪时静默 */ }
}

async function sendGw() {
  const text = els.chatInput.value.trim();
  if (!text || !inbox.channel) return;
  els.chatInput.value = ''; autoGrow();
  try {
    const res = await window.adventure.channelSend(inbox.channel, text);
    if (res.status !== 200) appendMsg('assistant', t('chat.sendFailed') + ': ' + (res.error || 'HTTP ' + res.status));
    else await loadChannelMessages(inbox.channel);
  } catch (err) {
    appendMsg('assistant', t('chat.sendFailed') + ': ' + String(err));
  }
}

async function simulateInboundMsg() {
  if (!inbox.channel) return;
  const text = els.chatInput.value.trim();
  try {
    const res = await window.adventure.channelSimulate(inbox.channel, text || t('gw.simIn.default'));
    if (res.status !== 200) return;
    if (text) { els.chatInput.value = ''; autoGrow(); }
    await loadChannelMessages(inbox.channel);
  } catch { /* 静默 */ }
}

els.btnSimIn.addEventListener('click', simulateInboundMsg);

/* ---------------- 管理视图 ---------------- */
function renderManage() {
  if (els.manageBody.dataset.done) return;
  els.manageBody.innerHTML = '';
  for (const c of MANAGE_CARDS) {
    const card = document.createElement('div');
    card.className = 'mg-card';
    card.id = c.id;
    card.innerHTML = `<div class="mgc-head"><span class="mgc-icon">${ICONS[c.icon]}</span>`
      + `<span class="mgc-title">${escapeHtml(t(c.titleKey))}</span>`
      + `<span class="mg-badge ${c.soon ? 'soon' : 'ok'}">${t(c.soon ? 'badge.soon' : 'badge.ok')}</span></div>`
      + `<div class="mgc-desc">${escapeHtml(t(c.descKey))}</div>`;
    const actions = document.createElement('div');
    actions.className = 'mgc-actions';
    if (c.id === 'mg-appearance') {
      const light = document.createElement('button');
      light.className = 'mg-btn'; light.dataset.theme = 'light'; light.textContent = t('theme.light');
      light.addEventListener('click', () => setTheme('light'));
      const dark = document.createElement('button');
      dark.className = 'mg-btn'; dark.dataset.theme = 'dark'; dark.textContent = t('theme.dark');
      dark.addEventListener('click', () => setTheme('dark'));
      const zh = document.createElement('button');
      zh.className = 'mg-btn'; zh.dataset.lang = 'zh'; zh.textContent = t('lang.zh');
      zh.addEventListener('click', () => setLang('zh'));
      const en = document.createElement('button');
      en.className = 'mg-btn'; en.dataset.lang = 'en'; en.textContent = t('lang.en');
      en.addEventListener('click', () => setLang('en'));
      actions.append(light, dark, zh, en);
    } else if (c.id === 'mg-console') {
      const open = document.createElement('button');
      open.className = 'mg-btn primary'; open.textContent = t('console.open');
      open.addEventListener('click', openConsole);
      actions.appendChild(open);
    }
    card.appendChild(actions);
    if (c.id === 'mg-approvals') {
      // tm-5c:审批卡片尾部挂草稿队列容器(dataset.done 守卫下只建一次,内容由 renderManageApprovals 动态填充)
      const list = document.createElement('div');
      list.className = 'mg-appr-list';
      list.id = 'mgApprovalList';
      card.appendChild(list);
    }
    els.manageBody.appendChild(card);
  }
  els.manageBody.dataset.done = '1';
  applyTheme();
  renderManageApprovals(); // 容器就绪后立即用已缓存数据渲染一次
}

/* ---------------- tm-5c:审批队列(durable draft-gate 外发草稿真数据) ---------------- */
const draftState = { drafts: [] };

async function refreshApprovals() {
  if (!window.adventure.drafts) return;
  try {
    const res = await window.adventure.drafts();
    if (res.status === 200) {
      draftState.drafts = (res.drafts || []).filter((d) => d && (d.status === 'pending' || d.status === 'approved'));
      renderManageApprovals();
      updateApproveBadge();
    }
  } catch { /* 静默:内核未就绪/离线 */ }
}

/* 审批待办徽标:管理导航项实时显示 pending 草稿数(SSE draft.gate → refreshApprovals 驱动) */
function updateApproveBadge() {
  const badge = document.getElementById('navManageBadge');
  if (!badge) return;
  const n = draftState.drafts.filter((d) => d.status === 'pending').length;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.hidden = n === 0;
}

/* 渲染审批卡片内的草稿队列:pending = 批准/拒绝;approved = 投递(人工决策红线:仅 UI 可调) */
function renderManageApprovals() {
  const box = document.getElementById('mgApprovalList');
  if (!box) return; // manage 区尚未渲染
  box.innerHTML = '';
  if (!draftState.drafts.length) {
    const empty = document.createElement('div');
    empty.className = 'mg-appr-empty';
    empty.textContent = t('appr.empty');
    box.appendChild(empty);
    return;
  }
  for (const d of draftState.drafts) {
    const r = d.rendered || {};
    const row = document.createElement('div');
    row.className = 'mg-appr-row';
    const meta = [d.kind, r.channel, r.to, r.subject].filter(Boolean).join(' · ');
    row.innerHTML = `<div class="mg-appr-meta">#${escapeHtml(String(d.id ?? '?'))} · ${escapeHtml(meta)}</div>`
      + (r.body ? `<div class="mg-appr-body">${escapeHtml(r.body)}</div>` : '');
    const btns = document.createElement('div');
    btns.className = 'mg-appr-btns';
    const mkBtn = (label, cls, decision) => {
      const b = document.createElement('button');
      b.className = cls; b.textContent = label;
      b.addEventListener('click', () => decideDraft(d.id, decision));
      return b;
    };
    if (d.status === 'approved') {
      btns.appendChild(mkBtn(t('appr.deliver'), 'mg-btn primary', 'deliver'));
    } else {
      btns.append(mkBtn(t('appr.approve'), 'mg-btn primary', 'approve'), mkBtn(t('appr.reject'), 'mg-btn', 'reject'));
    }
    row.appendChild(btns);
    box.appendChild(row);
  }
}

async function decideDraft(id, decision) {
  try {
    const res = await window.adventure.draftDecide(id, decision);
    if (res.status !== 200) throw new Error(res.error || ('HTTP ' + res.status));
    await refreshApprovals();
  } catch (err) {
    alert(t('appr.fail') + ': ' + (err && err.message ? err.message : err));
  }
}

/* ---------------- 主题 ---------------- */
function setTheme(t) {
  store.theme = t; saveStore(); applyTheme();
}
function applyTheme() {
  if (store.theme === 'dark') document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  document.querySelectorAll('.mg-btn[data-theme]').forEach((b) => {
    b.classList.toggle('active', b.dataset.theme === store.theme);
  });
}

/* ---------------- 语言(切换即全量重渲染,对齐星轨 i18n 形态) ---------------- */
function setLang(lang) {
  if (store.lang === lang) return;
  store.lang = lang; saveStore(); rerenderAll();
}

/* 语言切换全量重渲染:静态 HTML 文案 + 三区视图重建 */
function rerenderAll() {
  delete els.manageBody.dataset.done; // 管理卡片含 t() 文案,需重建
  renderNav();
  applyLang();
  setArea(els.main.dataset.area || 'channels', true);
}

/* 静态 HTML(shell.html 硬编码中文)动态覆盖为当前语言 */
function applyLang() {
  document.documentElement.lang = store.lang === 'en' ? 'en' : 'zh-CN';
  const setTip = (el, key) => { el.title = t(key); el.setAttribute('aria-label', t(key)); };
  setTip(els.btnCollapse, 'sidebar.collapse');
  setTip(els.btnExpand, 'sidebar.expand');
  setTip(els.btnNew, 'topbar.new');
  setTip(els.btnAttach, 'attach');
  setTip(els.btnSend, 'send');
  setTip(els.btnSimIn, 'gw.simIn');
  setTip(els.btnBackConsole, 'console.back');
  els.resizer.title = t('resize');
  els.search.placeholder = t('search.' + (els.main.dataset.area || 'channels'));
  els.taskTitle.placeholder = t('task.form.title');
  els.taskInstructions.placeholder = t('task.form.instructions');
  els.taskCron.placeholder = t('task.form.cronPh');
  els.btnAddTask.textContent = t('task.form.create');
  els.btnAddTask.title = t('task.form.create');
  const optKeys = { manual: 'task.schedule.manual', once: 'task.schedule.once', cron: 'task.schedule.cron' };
  for (const o of els.taskScheduleKind.options) o.textContent = t(optKeys[o.value] || 'task.schedule.manual');
  const th = document.querySelector('#taskView .area-head h1');
  if (th) th.textContent = t('nav.tasks');
  const mh = document.querySelector('#manageView .area-head h1');
  if (mh) mh.textContent = t('nav.manage');
  syncInboxUI();
  if (kernelOnline !== null) setKernel(kernelOnline);
  else if (!API) els.kernelText.textContent = t('kernel.noApi');
  document.querySelectorAll('.mg-btn[data-lang]').forEach((b) => {
    b.classList.toggle('active', b.dataset.lang === store.lang);
  });
}

/* ---------------- 控制台 ---------------- */
function openConsole() { els.main.dataset.view = 'console'; }

/* ---------------- 会话数据 ---------------- */
const state = { sessions: [], loading: false };

async function fetchApi(path) {
  const res = await window.adventure.fetchApi(path);
  if (res.status !== 200) throw new Error('HTTP ' + res.status);
  return res.body;
}

function sessionTitle(s) {
  return store.names[s.id] || `频道 #${s.id}`;
}

function isPinnedSession(s) { return !!(store.sessionPins || []).includes(s.id); }

function visibleSessions() {
  const kw = els.search.value.trim().toLowerCase();
  return state.sessions
    .filter((s) => !store.hidden.includes(s.id))
    .filter((s) => !kw || sessionTitle(s).toLowerCase().includes(kw) || (s.preview || '').toLowerCase().includes(kw));
}

async function refreshSessions() {
  state.loading = true;
  try {
    const data = await fetchApi('/api/sessions');
    state.sessions = (data.sessions || []).slice();
    setKernel(true);
  } catch (err) {
    setKernel(false);
  } finally {
    state.loading = false;
    renderList();
  }
}

/* ---------------- 频道行(复用 M2,容器改为 listBody) ---------------- */
function sessionRow(s) {
  const row = document.createElement('div');
  row.className = 'sess-row' + (store.selectedId === s.id ? ' selected' : '') + (isPinnedSession(s) ? ' pinned' : '');
  row.dataset.id = s.id;
  const dot = document.createElement('span');
  dot.className = 'dot ' + (store.selectedId === s.id ? 'on' : '');
  const body = document.createElement('div');
  body.className = 'sess-body';
  const title = document.createElement('div');
  title.className = 'sess-title';
  title.textContent = sessionTitle(s);
  const preview = document.createElement('div');
  preview.className = 'sess-preview';
  preview.textContent = s.preview || '';
  body.append(title, preview);
  const menuBtn = document.createElement('button');
  menuBtn.className = 'sess-menu-btn';
  menuBtn.innerHTML = ICONS.menuDots;
  menuBtn.title = t('more');
  menuBtn.addEventListener('click', (e) => { e.stopPropagation(); showSessionMenu(e, s, row); });
  row.append(dot, body, menuBtn);
  row.addEventListener('click', () => {
    store.selectedId = s.id; saveStore();
    els.listBody.querySelectorAll('.sess-row').forEach((r) => r.classList.toggle('selected', r.dataset.id === s.id));
    exitInbox();
    setArea('channels');
  });
  row.addEventListener('contextmenu', (e) => { e.preventDefault(); showSessionMenu(e, s, row); });
  return row;
}

function showSessionMenu(e, s, row) {
  closeMenus();
  const menu = document.createElement('div');
  menu.id = 'sessMenu';
  const mk = (label, fn, danger) => {
    const b = document.createElement('button');
    b.className = 'menu-item' + (danger ? ' danger' : '');
    b.textContent = label;
    b.addEventListener('click', () => { fn(); closeMenus(); });
    menu.appendChild(b);
  };
  mk(isPinnedSession(s) ? t('menu.unpin') : t('menu.pin'), () => {
    if (isPinnedSession(s)) store.sessionPins = store.sessionPins.filter((id) => id !== s.id);
    else store.sessionPins = [...(store.sessionPins || []), s.id];
    saveStore(); renderList();
  });
  mk(t('menu.rename'), () => startRename(s, row));
  mk(t('menu.remove'), () => {
    store.hidden.push(s.id);
    if (store.selectedId === s.id) store.selectedId = null;
    saveStore(); renderList();
  }, true);
  positionMenu(menu, e.clientX, e.clientY);
}

function startRename(s, row) {
  const title = row.querySelector('.sess-title');
  if (!title) return;
  const input = document.createElement('input');
  input.className = 'rename-input';
  input.value = store.names[s.id] || '';
  title.replaceWith(input);
  input.focus(); input.select();
  const commit = () => {
    const v = input.value.trim();
    if (v) store.names[s.id] = v;
    else delete store.names[s.id];
    saveStore(); renderList();
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
    else if (ev.key === 'Escape') { input.value = store.names[s.id] || ''; renderList(); }
  });
  input.addEventListener('blur', commit);
}

/* ---------------- 菜单定位与关闭 ---------------- */
function positionMenu(menu, x, y) {
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect();
  const px = Math.min(x, window.innerWidth - r.width - 8);
  const py = Math.min(y, window.innerHeight - r.height - 8);
  menu.style.left = Math.max(8, px) + 'px';
  menu.style.top = Math.max(8, py) + 'px';
}

function closeMenus() { document.querySelectorAll('#sessMenu').forEach((m) => m.remove()); }

document.addEventListener('click', (e) => {
  if (!e.target.closest('#sessMenu')) closeMenus();
});

/* ---------------- 对话(复用 M2.5) ---------------- */
function appendMsg(role, text, meta) {
  els.main.classList.add('has-messages');
  const msg = document.createElement('div');
  msg.className = 'msg ' + role;
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  msg.appendChild(bubble);
  if (meta) {
    const m = document.createElement('div');
    m.className = 'meta';
    m.textContent = meta;
    msg.appendChild(m);
  }
  els.chatList.appendChild(msg);
  els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
}

function appendTyping() {
  const msg = document.createElement('div');
  msg.className = 'msg assistant typing';
  msg.id = 'typingMsg';
  msg.innerHTML = '<div class="bubble"><span class="typing-dots"><span></span><span></span><span></span></span></div>';
  els.chatList.appendChild(msg);
  els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
}

function removeTyping() { const t = document.getElementById('typingMsg'); if (t) t.remove(); }

async function loadMessages() {
  if (inbox.active) return; // inbox 模式下显示渠道消息,不回刷 AI 会话
  if (!window.adventure.entries) return;
  try {
    const res = await window.adventure.entries();
    if (res.status !== 200 || !Array.isArray(res.messages) || !res.messages.length) return;
    els.chatList.innerHTML = '';
    els.main.classList.add('has-messages');
    for (const m of res.messages) appendMsg(m.role, m.text);
  } catch { /* 内核未就绪时静默 */ }
}

let chatBusy = false;
async function sendChat() {
  if (inbox.active) return sendGw(); // mc-4:inbox 模式下输入走渠道外发
  const text = els.chatInput.value.trim();
  if (!text || chatBusy) return;
  chatBusy = true;
  els.chatInput.value = ''; autoGrow();
  els.chatInput.disabled = true; els.btnSend.disabled = true;
  appendMsg('user', text); appendTyping();
  try {
    const res = await window.adventure.chat(text);
    removeTyping();
    if (res.status !== 200) appendMsg('assistant', t('chat.sendFailed') + ': ' + (res.error || 'HTTP ' + res.status));
  } catch (err) {
    removeTyping();
    appendMsg('assistant', t('chat.sendFailed') + ': ' + String(err));
  } finally {
    chatBusy = false;
    els.chatInput.disabled = false; els.btnSend.disabled = false;
    els.chatInput.focus();
    loadMessages(); refreshSessions();
  }
}

function autoGrow() {
  els.chatInput.style.height = 'auto';
  els.chatInput.style.height = Math.min(160, els.chatInput.scrollHeight) + 'px';
}

els.chatInput.addEventListener('input', autoGrow);
els.chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendChat(); }
});
els.btnSend.addEventListener('click', sendChat);

/* ---------------- 内核状态 ---------------- */
let kernelOnline = null;
function setKernel(ok) {
  kernelOnline = ok;
  els.kernelDot.className = 'dot ' + (ok ? 'on' : 'off');
  els.kernelText.textContent = ok ? t('kernel.online') : t('kernel.offline');
}

/* ---------------- 拖宽(clamp 与 CSS 变量 208-420 对齐) ---------------- */
function applyWidth(w) { document.documentElement.style.setProperty('--sb-w', w + 'px'); }
applyWidth(store.width || 264);

els.resizer.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  els.resizer.classList.add('dragging');
  els.resizer.setPointerCapture(e.pointerId);
  const move = (ev) => applyWidth(Math.round(Math.min(420, Math.max(208, ev.clientX))));
  const up = (ev) => {
    els.resizer.classList.remove('dragging');
    els.resizer.releasePointerCapture(ev.pointerId);
    els.resizer.removeEventListener('pointermove', move);
    els.resizer.removeEventListener('pointerup', up);
    store.width = Math.round(Math.min(420, Math.max(208, ev.clientX)));
    saveStore();
  };
  els.resizer.addEventListener('pointermove', move);
  els.resizer.addEventListener('pointerup', up);
});

/* ---------------- 折叠/展开 ---------------- */
function toggleCollapse(collapsed) {
  els.app.classList.toggle('collapsed', collapsed);
  els.btnExpand.hidden = !collapsed;
}
els.btnCollapse.addEventListener('click', () => toggleCollapse(true));
els.btnExpand.addEventListener('click', () => toggleCollapse(false));

/* ---------------- 顶部按钮图标 ---------------- */
els.btnNew.innerHTML = ICONS.plus;
els.btnCollapse.innerHTML = ICONS.collapse;
els.btnExpand.innerHTML = ICONS.expand;
els.btnBackConsole.innerHTML = ICONS.back;
els.btnSend.innerHTML = ICONS.send;
els.btnAttach.innerHTML = ICONS.attach;
els.btnSimIn.innerHTML = ICONS.simIn;
els.btnNew.addEventListener('click', () => { exitInbox(); setArea('channels'); els.chatInput.focus(); });
els.btnBackConsole.addEventListener('click', () => setArea('manage'));

/* ---------------- 搜索(防抖 120ms) ---------------- */
let searchTimer = 0;
els.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    renderList();
    if (els.main.dataset.area === 'tasks') renderTasks();
  }, 120);
});

/* ---------------- 控制台 iframe ---------------- */
if (API) {
  els.consoleFrame.src = `${API}/?api=${encodeURIComponent(API)}&token=${encodeURIComponent(TOKEN)}`;
} else {
  els.consoleFrame.remove();
  els.kernelDot.className = 'dot off'; // 未配置内核:不置 kernelOnline,保留 noApi 语义
  els.kernelText.textContent = t('kernel.noApi');
}

/* ---------------- 事件流(SSE 实时 + 轮询兜底:任务 + 消息频道) ---------------- */
if (window.adventure.onSSEEvent) {
  window.adventure.onSSEEvent((evt) => {
    if (!evt) return;
    if (evt.topic === 'task.queue') refreshTasks();
    if (evt.topic === 'draft.gate') refreshApprovals();
    if (evt.topic === 'channels.inbox') {
      refreshChannels();
      const ch = (evt.data && evt.data.message && evt.data.message.channel) || (evt.data && evt.data.channel);
      if (inbox.active && ch === inbox.channel) loadChannelMessages(inbox.channel);
    }
  });
}

/* ---------------- 启动 ---------------- */
applyTheme();
renderNav();
applyLang();
setArea('channels', true);
refreshSessions();
loadMessages();
refreshTasks();
refreshChannels();
refreshApprovals();
setInterval(refreshSessions, POLL_MS);
setInterval(refreshChannels, POLL_MS);
setInterval(() => { if (els.main.dataset.area === 'tasks') refreshTasks(); }, POLL_MS);
setInterval(() => { if (els.main.dataset.area === 'manage') refreshApprovals(); }, POLL_MS);
