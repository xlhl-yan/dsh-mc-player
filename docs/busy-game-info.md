# 忙时游戏信息注入（game_info）设计文档

> 分支：`dsh/mcp-tooling-busy-inject`
> 状态：已实现（2026-12-28）

## 背景

原来的 `deliverToSession()` 对游戏内信息一律用 `agent.steer(message)`（next-step 插入 + 唤醒）。
同时开多个 MC 客户端 + DSH 时，性能瓶颈下 steer 很卡，影响应答响应时间，页面上的插话也不美观。

**目标**：会话**忙**时不再 steer，改为把游戏信息附在下一次 MC 工具结果里（命令结果注入）；
会话**闲**时保持原有唤醒方式。

## 机制

### 1. 忙 / 闲判定

`isAgentRunning(ctx, sessionId)`：`agents.get(sessionId)?.status === 'running'`。

### 2. 忙时入队

每个会话运行时有一个 `pendingGameInfo`：

```js
{ chats: [{ label, message }], situations: [snap], events: [text] }
```

所有投递入口统一走 `sendToSession(text, meta)`：

- 闲 → `deliverToSession`（steer / followup 唤醒，原行为）
- 忙 且 `busyDelivery === 'inject'` → 入队（不唤醒、不打断）
- 忙 且 `busyDelivery === 'steer'` → 保持旧行为

入队来源：
- 聊天（`deliverLine`）→ `chats`
- 态势（`observeTick` 忙时分支）→ `situations`（只保留最新一条）
- 其他事件（受伤 / 主动说话等 `wakeAgent`）→ `events`

### 3. 注入通道：`tools/post-execute`

DSH 的 `tools/post-execute` 钩子（`dsh-spill-policy` 已在用）：

```js
ctx.on('tools/post-execute', async (exec, result, next) => {
  const decision = await next()
  // 只认 mcp__baritone__* 工具；exec.agent.session.id 找会话 runtime
  // 取走 pendingGameInfo（drain，只注入一次）
  // 修改工具结果的 text block：解析 JSON → 加 game_info → 重新序列化
})
```

`decision.additionalContexts` 会被 `agent-loop` 插入 next-step inbox（不唤醒、不打断），
但这里直接改工具结果里的 JSON（模型看到的就是 `game_info` 字段）。

### 4. 工具返回值格式

MC 工具（MCP）返回的是 **JSON**：Python 侧工具函数返回 `Dict[str, Any]`（bridge 响应的 `data`），
FastMCP 序列化为 JSON 文本，DSH 的 mcp-client 把 text content 交给模型。
所以注入时解析 text block 的 JSON、加 `game_info` 字段再序列化回去。

示例（`get_state` 结果 + 注入）：

```json
{
  "health": 20,
  "max_health": 20,
  "food": 18,
  "position": { "x": 120, "y": 64, "z": -30 },
  "game_info": {
    "态势": "血量 20/20 · 饥饿 18 · 位置 (120,64,-30) · 玩家:xlhl_world(5格)",
    "聊天": {
      "【xlhl_world-老大】": ["过来帮我挖矿"],
      "【BotB-claude-sonnet-4】": ["收到，马上来"]
    },
    "事件": ["⚠受伤-3(zombie)"]
  }
}
```

- `聊天`：key 是标注后的发送者标识（`【昵称-老大】` / `【昵称-模型名】`），value 是消息数组
- `态势`：当前态势摘要（与态势播报同一份快照）
- `事件`：受伤、主动说话等事件文本
- 没有 pending 时不注入，工具结果保持原样
- 如果工具返回的是结构化 `value`，同时写 `value.content` 与 `value.structuredContent.game_info`

### 5. 闲时兜底

若 agent 忙期间一直没调用任何 `mcp__baritone__*` 工具，pending 不会被 post-execute 消费。
监听 `agent/status`：会话转为非 `running` 且 pending 非空 → 用 `deliverToSession` 补投一条
`<game_info>` 消息（唤醒一次），然后清空。

## 配置（会话级，「陪玩」tab）

| 键 | 默认 | 位置 | 说明 |
|---|---|---|---|
| `busyDelivery` | `inject` | 节奏 | `inject` = 命令注入（忙时不打断）；`steer` = 旧行为（插话） |
| `autoCounter` | `false` | 受伤回应 | 自动反击：被怪物攻击时自动切武器反击（同步到 bridge `combat_mode`：auto / manual） |
| `hurtResponse` | `true` | 受伤回应 | 受伤回应总开关（关闭后受伤只进态势/事件，不单独回应） |

`autoCounter` 在会话启动/重连时同步到对应客户端的 bridge（`combat_mode` 命令），
agent 仍可通过 `get_combat_mode` / `set_combat_mode` 工具临时切换。

## 改动文件

- `plugins/dsh-mc-chat-watch/index.js`
  - `DEFAULTS` / `resolveConfig`：`busyDelivery`、`autoCounter`
  - 运行时：`pendingGameInfo`、`enqueueGameInfo`、`takeGameInfo`、`sendToSession`
  - `deliverLine` / `wakeAgent` / `observeTick` 改走 `sendToSession` 或入队
  - `apply`：注册 `tools/post-execute` 与 `agent/status` 钩子
  - `startSession`：同步 `combat_mode`
- `plugins/dsh-mc-chat-watch/client.js`：节奏组加 `busyDelivery`，受伤回应组加 `autoCounter`
- `plugins/dsh-mc-chat-watch/README.md`

## 验证

- 端到端模拟（假 bridge + 假 agent + 假 tools/post-execute）：
  - 忙时聊天不调用 steer、入队；触发 `mcp__baritone__get_state` → 结果 JSON 含 `game_info`
  - 闲时聊天仍走 steer
  - `busyDelivery=steer` 时忙时仍 steer
  - `agent/status` 转 idle 后 pending 被补投
- `node --check`、`工具/测插件客户端加载.mjs`、`pytest -q`

## 风险 / 待验证

- 工具结果不是 JSON 时原样保留（不注入）；MCP 工具当前都返回 JSON。
- `decision.value`（结构化输出）分支需实机确认；已同时写 `value.content` 与 `structuredContent`。
- 并发 MC 工具调用：`takeGameInfo` 同步 drain，保证只注入一次。
- `agent/status` 事件 payload 为 `{agent, status}`（与 `dsh-agent-preset-registry` 同款用法）。
