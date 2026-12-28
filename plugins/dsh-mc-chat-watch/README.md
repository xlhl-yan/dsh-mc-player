# dsh-mc-chat-watch

DSH 插件：盯住 Minecraft（AI 角色所在那个客户端）的游戏内聊天，一有新消息就把 agent 叫醒；
另附「游戏态势」与「空闲自主」两套叫醒引擎。**事件驱动**，不是定时开口，闲着的时候几乎不花 token。

- Host 半边：`index.js`（会话级配置接口 + 每个会话一套运行时 + 按会话动态挂载 MCP）
- 浏览器半边：`client.js`（在会话顶部贡献「陪玩」tab，`conversation.view` slot）
- 配置：**会话级**，落在 `<DSH_HOME>/mc-chat-watch/sessions.json`；`cordis.patch.yml` 只作默认值
- 日志 / 状态：`<DSH_HOME>/mc-chat-watch/sessions/<sessionId>/`（每个会话独立）
- MCP 启动路径：`<DSH_HOME>/mc-chat-watch/launch.json`（install.mjs 会写；也可用 cordis config 的 mcpPython/mcpWrapper）

---

## 一、配置是会话级的（会话顶部「陪玩」tab）

**打开方式**：打开一个会话 → 顶部 tab 栏 →「陪玩」（与「多模型」「记忆」同款）。

每个会话单独一份配置：启用开关、客户端绑定（bridge 端口 / WS 端口 / 主机 / 玩家账号名 / AI 账号名）、
各引擎开关与节奏。**一个会话独占一个客户端**——多个客户端用不同端口启动，每个会话在 tab 里绑定自己的端口。

- **保存只落盘**；点「重连」才会用最新配置重建本会话的运行时并重新挂载 MCP（不会自动重连）。
- **工具**：`mcp__baritone__*` 由插件在会话打开/重连时按该会话的端口动态挂载（每个会话一条独立的 MCP 连接）。
  未在 tab 里启用并重连的会话没有 MC 工具。
- **扫描在线客户端**：tab 里点一下会探测本机 5556–5565 的 bridge，列出端口/版本/玩家名，点「用这个端口」即可填入。
- **旧全局配置迁移**：首次启动时会把旧的 `settings.json` 迁移到旧 `sessionId` 对应的会话（一次性）。
- **队友名单（白名单）**：tab 里「队友」卡片，每行 `是否 AI / 游戏内昵称 / 模型名称`。**AI 只会收到名单里配置过的发送者的消息，匹配不上直接丢弃**（人类玩家也要配一行，`是否 AI=否`）。AI 队友必须填模型名，投递时标注成 `【昵称-模型名】`；非 AI 队友原样标注。
- **纯 AI 对话最大深度**：`aiChatMaxDepth`（轮，默认 0 = 不限制）。每条收到的队友 AI 消息计 1 条，达到上限后不再投递（对方第 N+1 条丢弃），人类（非 AI 队友）发言清零。
- HTTP 接口（只接受 loopback）：`GET /mc-chat-watch/session?sessionId=…`、`POST /mc-chat-watch/session`、
  `POST /mc-chat-watch/session/action`（action=reconnect）、`POST /mc-chat-watch/scan-clients`。

> **曾经有一套游戏内聊天命令**，已经移除 —— 现在游戏里发这些话就是普通聊天，会正常投给 agent。

---
---

## 二、配置项（`cordis.patch.yml`）

会话「陪玩」tab 里能改的项在配置文件里同样有效，只是优先级更低：

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `enabled` | `true` | 插件总闸（聊天转发） |
| `host` / `port` | `127.0.0.1` / `5556` | AI 客户端 bridge 的地址（端口靠 JVM 参数 `-Dbaritone.bridge.port` 控制） |
| `tickSeconds` | `3` | 聊天轮询间隔 |
| `playerName` / `aiAccount` | `<玩家名>` / `<AI 账号>` | 双玩家识别 |
| `maxPerTick` | `10` | 单轮最多投几条，防刷屏 |
| `teammates` | `[]` | 允许的发送者名单（会话级）：每项 `{isAi,name,model}`；未匹配的发送者消息直接丢弃；AI 队友 `model` 必填 |
| `aiChatMaxDepth` | `0` | 纯 AI 对话最大深度（轮）；0 = 不限制 |
| `observe` / `observeSeconds` / `observeMode` | `true` / `180` / `changed` | 态势观察引擎 |
| `autonomy` / `autonomyTickSeconds` / `autonomyIdleSeconds` / `autonomyMinGapSeconds` / `autonomyMaxPerHour` | `true` / `20` / `120` / `300` / `6` | 空闲自主引擎 |
| `proactive` | `false` | 老的规则版主动说话（已被 observe 取代，默认关） |

---

## 三、四套引擎在干什么

| 引擎 | 干什么 | 闸门 |
| --- | --- | --- |
| 聊天转发 | 玩家说话 → 投进绑定的会话，叫醒 agent | 每 3s 轮询；≤10 条/tick |
| 态势观察 `observe` | 每 180s 采一次游戏态势，**变了才**交给 agent | 最短 30s 一次、上限 40 次/小时；agent 忙时**只攒最新一条**，不排队 |
| 空闲自主 `autonomy` | 角色闲着（不寻路 + agent 不忙）满 120s 就交一次「自主时间」，goal 由 agent 自己定 | 间隔 ≥300s、上限 6 次/小时 |
| 主动说话 `proactive` | 规则版模板播报（血少 / 天黑 / 饿） | 默认关；和 observe 会打架（同一件事说两遍） |

判断表在 agent 预设里：`skills/mc-tools`（工具速查）、`skills/mc-pitfalls`（已知的坑）、`skills/mc-goals`（目标灵感）。

---

## 四、忙时注入（game_info）

会话**忙**时（agent 正在运行），游戏信息不再 steer，而是暂存到该会话的 pending 队列；
下一次 agent 调用任意 `mcp__baritone__*` 工具时，插件在 `tools/post-execute` 钩子里把 pending 拼成
`game_info`（态势 / 聊天 / 事件）写进工具结果的 JSON。

- `busyDelivery`：`inject`（默认，命令注入）/ `steer`（旧行为）
- 闲时仍走原来的 steer/followup 唤醒
- 会话转闲时若 pending 仍未消费，兜底补投一条 `<game_info>` 消息
- 受伤回应：`hurtResponse` 开关；自动反击：`autoCounter` 开关（同步到 bridge 的 combat_mode）

---

## 五、投递目标 = 本会话自身

会话级配置之后不再有全局 `sessionId`：每个会话的运行时只把游戏消息投给自己（`deliverToSession(…, sessionId)`）。
没有配置或未启用的会话不会被叫醒，也不会挂载 MC 工具。

同理，采到的态势数据不完整（位置全 0 / 血 0 / 饿 NaN）就**整轮跳过**，不交给 agent。

---

## 六、日志与自检

- 插件全局日志：`<DSH_HOME>/mc-chat-watch/plugin.log`（配置存储、MCP 挂载、运行时启动/失败）
- 会话日志：`<DSH_HOME>/mc-chat-watch/sessions/<sessionId>/watch.log`（引擎日志，和旧版内容一致）
- 旧全局 `settings.json` 首次启动会迁移到旧 `sessionId` 对应的会话。

常见行：

| 日志 | 含义 |
| --- | --- |
| `[mcp] 会话 session-xxx 已挂载 baritone（端口 5556）` | 本会话的 MCP 工具已挂载到对应客户端 |
| `[mcp] 缺少 mcpPython / mcpWrapper` | 没有 launch.json 且 cordis config 也没配，先跑 install.mjs 或手动补 |
| `[fire] （游戏内聊天）xxx → 投递=已进会话 …` | 正常 |
| `[tick] bridge 不可达：…` | MC 没开 / 端口不对，静默等下一轮 |

**改 `index.js` / `client.js` / `session-store.js` 后必须重启 DSH** —— 没有热重载。
**会话 tab 里改配置**：保存只落盘，点「重连」才生效（重建本会话运行时 + 重挂 MCP）。

---

## 七、离线自检

- `node --check index.js client.js session-store.js`（语法）
- `node plugins/dsh-mc-preset/install.mjs --dry-run`（预设渲染与 profile 校验）
- `python -m pytest -q`（仓库全量测试）

---

*最后更新：2026-12-28（配置改为会话级，会话顶部「陪玩」tab，每会话独占客户端端口）*
