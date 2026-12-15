// preload.cjs — M2 桥:只读环境信息 + 只读 API 代理(主进程带 Bearer 转发)。
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('adventure', {
  platform: process.platform,
  versions: { electron: process.versions.electron, node: process.versions.node },
  /** 只读 API 代理:renderer 为 file:// 页面(origin null),直连内核会被 CORS 拦截,走主进程转发 */
  fetchApi: (path) => ipcRenderer.invoke('adventure:fetch', path),
  /** M2.5:发送对话消息(主进程进程内直调 durable root.submit) */
  chat: (content) => ipcRenderer.invoke('adventure:chat', content),
  /** M2.5:读取当前会话消息(主进程进程内直调 durable conversation.entries) */
  entries: () => ipcRenderer.invoke('adventure:entries'),
  /** v0.2.0:订阅内核 SSE 连接状态(主进程桥转发,对齐星轨 sse-atoms 形态);返回取消订阅函数 */
  onSSEState: (cb) => {
    const h = (_e, ok) => cb(ok)
    ipcRenderer.on('adventure:sse-state', h)
    return () => ipcRenderer.removeListener('adventure:sse-state', h)
  },
  /** v0.2.0:订阅内核 SSE 事件流(逐事件回调);返回取消订阅函数 */
  onSSEEvent: (cb) => {
    const h = (_e, evt) => cb(evt)
    ipcRenderer.on('adventure:sse-event', h)
    return () => ipcRenderer.removeListener('adventure:sse-event', h)
  },
  /** tm-3:任务管理 —— 读任务清单 + 最近运行(主进程直调 durable task-queue) */
  tasks: () => ipcRenderer.invoke('adventure:tasks'),
  /** tm-3:创建任务(title/instructions 必填;schedule 可选:once(at)/cron) */
  taskCreate: (input) => ipcRenderer.invoke('adventure:taskCreate', input),
  /** tm-3:取消任务(running 不可取消;done/cancelled 幂等) */
  taskCancel: (id) => ipcRenderer.invoke('adventure:taskCancel', id),
  /** tm-3:立即运行(手动触发;quarantined/failed 允许手动重试) */
  taskRun: (id) => ipcRenderer.invoke('adventure:taskRun', id),
  /** mc-4:消息频道 —— 渠道目录 + 未读数(主进程直调 durable message-gateway) */
  channels: () => ipcRenderer.invoke('adventure:channels'),
  /** mc-4:读取渠道最近消息(时间正序,旧→新) */
  channelMessages: (channel) => ipcRenderer.invoke('adventure:channelMessages', channel),
  /** mc-4:外发渠道消息(UI 直发;AI 外发走 draft-gate 审批红线) */
  channelSend: (channel, text) => ipcRenderer.invoke('adventure:channelSend', channel, text),
  /** mc-4:模拟入站消息(mock 阶段测试/演示用) */
  channelSimulate: (channel, text) => ipcRenderer.invoke('adventure:channelSimulate', channel, text),
  /** mc-4:标记渠道已读(推进未读水位线) */
  channelMarkRead: (channel) => ipcRenderer.invoke('adventure:channelMarkRead', channel),
  /** tm-5c:审批队列 —— 读可操作草稿(pending/approved;主进程直调 durable draft-gate) */
  drafts: () => ipcRenderer.invoke('adventure:drafts'),
  /** tm-5c:草稿人工决策(approve/reject/deliver;UI 专用,AI 不经此) */
  draftDecide: (id, decision) => ipcRenderer.invoke('adventure:draftDecide', id, decision),
})
