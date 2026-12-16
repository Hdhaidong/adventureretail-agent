# pi-kernel · 容器化接入（P2-⑫）

> 对齐官方 pi-mono `docs/containerization.md` 的容器化选项；pi-kernel **不自研 VM**，接入既有方案。

---

## 一、现状

pi-kernel 是纯 Node 进程（jiti 跑 TypeScript，durable 底座用 SQLite），本身无 VM/容器依赖。安全边界靠进程级沙箱分级（`session-roots` 读写分级 + `request-broker` 无人值守抑制 + `autonomy` 三级），不含业务代码执行容器。

## 二、三种接入方式（由轻到重）

| 方式 | 适用 | 命令要点 |
|---|---|---|
| **Plain Docker** | 快速隔离（无强隔离要求） | `docker run --rm -v <stateDir>:/data node:22-alpine ...` |
| **OpenShell** | 需要 shell 沙箱的宿主 | 宿主侧起 OpenShell，pi-kernel 经注入的 executor 委派 |
| **Gondolin micro-VM** | 强隔离（不可信代码） | 独立 micro-VM 包一层，pi-kernel 仅走控制协议 + SDK 交互 |

## 三、推荐基线（Plain Docker）

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
# 状态目录挂载为 volume；控制协议走 stdin/stdout
ENTRYPOINT ["node", "--experimental-strip-types", "cli/control-main.ts"]
```

```bash
docker run --rm -i \
  -v pi-kernel-state:/data \
  -e PI_KERNEL_STATE_DIR=/data \
  pi-kernel:latest
```

- 控制协议（P0-②）走 stdin/stdout JSONL，容器内无需开端口。
- 状态目录落 volume，重启不丢。

## 四、红线

- 不自研 VM/沙箱——复用 OpenShell / Docker / Gondolin。
- 容器化不改内核分层：内核仍零业务，业务插件从外部经控制协议/SDK 接入。
