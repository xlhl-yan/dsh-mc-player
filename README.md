# dsh-mc-player（DSH 我的世界陪玩）

> **这是 [jhwodchuck/mcbaratone](https://github.com/jhwodchuck/mcbaratone) 的个人 fork（本仓库：`dsh-mc-player`）。**
>
> 上游的目标是「无干预从出生点打到末影龙」；本 fork 改成 **让 DeepSeek Harness（DSH）里的 AI 陪我玩 Minecraft** ——
> 我在游戏里打字它能听见，能跟着我跑、帮我挖矿打怪，偶尔还会主动开口聊天。
>
> 现在它还能 **多 AI 共同游玩**：多个 DSH 会话各自独占一个 MC 客户端和端口，在同一世界里一起玩、互相聊天。
>
> **成分表：100% 纯 AI 出品，无人工添加。**（连这句玩笑也是它自己写的 🐋）
>
> ---
>
> **English:** A personal fork of [jhwodchuck/mcbaratone](https://github.com/jhwodchuck/mcbaratone), published as `dsh-mc-player`.
> Upstream aims at an unattended, no-cheat run from world spawn to the Ender Dragon; this fork retargets it so a
> **DeepSeek Harness (DSH) agent plays Minecraft _with_ you** — it hears what you type in game chat, follows you
> around, mines and fights on request, and occasionally speaks up on its own.
> It also supports **multiple AI companions**: several DSH sessions, each owning its own Minecraft client and port,
> playing together in the same world and chatting with each other.
>
> _Ingredients: 100% pure AI, no human additives. (This joke included.)_
>
> Everything below this line is in Chinese.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Java 25](https://img.shields.io/badge/Java-25-ED8B00.svg)](bridge/gradle.properties)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-3776AB.svg)](pyproject.toml)

---

## 一、这是什么

**dsh-mc-player** 把 Minecraft 变成了 DSH 的「游戏前端」：

- **AI 陪玩**：AI 在游戏里是一个真实存在的玩家角色。你在聊天栏打字，它能听见并回话；它能跟随你、挖矿、打怪、进食、穿装备、合成、建造、看画面。
- **单人游玩**：没有玩家在场时，AI 也能自己定目标、找事做（空闲自主）。
- **多 AI 共同游玩**：开多个 MC 客户端，每个 DSH 会话绑定一个客户端（独占端口），各自配置账号、队友与行为；多个 AI 可以同屏游玩、互相聊天，并带有纯 AI 对话深度上限和忙时信息注入，避免无限对话与 steer 卡顿。

**三段链路**：

```
DSH 插件 dsh-mc-chat-watch（盯聊天/态势/受伤，叫醒或注入信息）
        ↓
Python MCP server（109 个工具，stdio）
        ↓
Fabric bridge（77 个命令，跑在 MC 客户端里）
```

**agent 的行为定义在预设里，不在文档里**（见 `DSH-READHERE.md` §3.8 / §5.5）：

| 改什么 | 改哪 |
| --- | --- |
| 人格 / 条件反射 / 铁律 / 战斗模式 / 缺料流程 / 遇到问题怎么记 | `plugins/dsh-mc-preset/templates/*.patch.yml.tpl` 的 `persona.prefix` |
| 工具速查 / 已知的坑 / 目标灵感 | `plugins/dsh-mc-preset/skills/` |

改完重跑 `plugins/dsh-mc-preset/install.mjs`，重启 DSH 生效。

---

## 二、和上游的关系

上游把**骨架**全写好了：Python 控制器、Java/Fabric bridge、安全门、检查点、可观测后置条件、遥测、仪表盘。
本 fork **只做「适配 DSH 陪玩 / 多 AI 共玩」这一件事**，上游的功劳一点不减。

| | 上游 | 本 fork |
| --- | --- | --- |
| 目标 | 自主无干预通关末影龙 | **DSH 驱动的陪玩伙伴（可多个 AI 共玩）** |
| 驱动方式 | 检查点规划器 | **游戏内聊天 + MCP 工具调用** |
| MCP 工具面 | 部分 bridge handler 未暴露 | **109 个工具**（bridge 共 77 个 handler）|
| 主要分支 | `main` | `dsh/mcp-tooling-busy-inject`（`main` 保持只读） |

**没打算合并回上游**，这是自用适配分支。

---

## 三、核心功能

### 3.1 AI 陪玩（单会话）

**聊天**
- 游戏内双向：你打字 → AI 收到（带你的名字和标注）；AI 说话 → 出现在聊天栏

**行动**

| 能力 | 工具 |
| --- | --- |
| 跟随（遇沟坎会自己搭方块）| `follow_player` / `follow_entity` |
| 挖矿（挖到指定数量自动停）| `mine_quantity` |
| 卡死脱困（找最近木头→砍树→确认砍到木头→取消）| `escape_stuck` |
| 战斗（自动索敌 + 连续挥刀）| `attack_nearest` |
| 自动反击（被怪物攻击时自动切武器反击）| 会话配置里的 `autoCounter` 开关（见 §3.2） |
| 进食回血 | `eat`（自动找食物、自动换快捷栏、**会验证真的吃进去**）|
| 穿装备 | `equip`（按物品名自动推断槽位，支持 `mainhand`）|
| 丢东西给玩家 | `throw_item` |
| 插火把 / 放方块 / 挖方块 | `place_torches` / `place_block` / `dig_block` |
| 开关门、按钮、拉杆 | `interact_block` |
| 装水 / 倒水 | `use_bucket` |
| 合成 | `craft` |
| 找方块 / 走坐标 / 回地表 | `find` / `goal_coordinates` / `surface` |

> **动手前会自动换对东西**（bridge 的 `equip_best_tool`）：挖方块按原版 `mineable/*` 标签挑
> 镐/斧/铲，打怪按 `剑 > 斧 + 材质` 排序，而放方块 / 插火把 / 用桶 / 挤奶 / 剪毛会把**指定的**
> 那件物品从背包**任意位置**弄到手上（深处用容器点击互换）。所以调用方不用操心"手里拿的对不对" ——
> 只有**真的没有**那件东西时才会报 `no <item> in inventory`。

**观察**
- `get_look_target`：**只读**报告准星指着什么（方块 / 实体 / 空气），带完整 `block_state`，能一眼看出「门开没开」
- `get_entities` / `get_combat_snapshot` / `get_inventory` / `get_block` / `get_dimension` …
- `get_view` / `scan_biomes`：一次看一片方块（按类型聚合）、扫附近生物群系
- `capture_frame` / `frame_stream`：**真的看见画面** —— 抓帧到固定路径，或按节奏自动刷新，
  再用 `read_image` 读。实测读一帧约 5~6 秒（关思考模式），适合确认场景，不适合躲怪

**叫醒引擎**（`dsh-mc-chat-watch` 插件，每个会话独立运行）
- **聊天**：玩家说话 → 投递给会话 / 叫醒 agent
- **态势播报**：定期把世界态势交给 agent，由它判断要不要动
- **空闲自主**：角色闲着时交一次「自主时间」，goal 由 agent 自己定
- **受伤回应**：挨打时叫醒（或忙时注入）——开关与节奏可在会话 tab 里调
- **自动战斗**：`autoCounter` 开启后，被怪物攻击自动切武器反击、血低进食/撤离（bridge `combat_mode`）

### 3.2 多 AI 共同游玩（2026-12-28 新增）

> 目标：开多个 MC 客户端，每个 DSH 会话独占一个客户端、一个端口、一套配置，进行多人（多 AI）陪玩。

**1）会话级配置 + 会话顶部「陪玩」tab**

每个会话单独一份配置（存 `$DSH_HOME/mc-chat-watch/sessions.json`；全局 `cordis.patch.yml` 只作默认值）：

- 打开一个会话 → 顶部 tab 栏 → **「陪玩」**（与「多模型」「记忆」同款 `conversation.view` 槽）
- **游戏实例绑定**卡片：启用开关、连接状态（运行中 / MCP 已挂载 / 重连按钮）、**扫描在线客户端**（探测本机 5556–5565 的 bridge）、bridge 主机 / 端口 / 事件推送端口 / 单次超时
- **队友**卡片：`是否 AI | 游戏内昵称 | 模型名称`
- **账号**卡片：玩家账号名（老大）、AI 账号名（自己）
- **节奏**卡片：轮询间隔、单轮最多投递、**AI 对话最大深度**、**忙时投递方式**
- **态势播报 / 空闲自主 / 受伤回应**卡片：各引擎开关与参数；受伤回应卡片含 **自动反击** 开关
- **保存只落盘，点「重连」才生效**（重建该会话的运行时 + 重新挂载 MCP，不会自动重连）

**2）每个会话独占一个客户端（端口）**

多开 MC 客户端时，每个客户端用不同端口启动（例如 `-Dbaritone.bridge.port=5556 -Dbaritone.ws.port=5559`、`5557/5560`、`5558/5561`…）。
每个会话在「陪玩」tab 里绑定自己的端口（可点「扫描在线客户端」自动发现），一个端口不能被两个会话同时占用。
状态、游标、hurt.log 都按会话隔离（`$DSH_HOME/mc-chat-watch/sessions/<sessionId>/`）。

**3）每会话独立 MCP 连接**

不再在 preset 里静态挂 `mcp-baritone`；`dsh-mc-chat-watch` 在会话打开时，在该 agent 的 scope 下**动态挂载**一个 `@deepseek-ai/dsh-mcp-client` 实例，`--port` 用该会话的端口（每个会话一个独立 wrapper 进程）。
未在 tab 里启用并重连的会话没有 `mcp__baritone__*` 工具。

**4）队友卡片与消息标注**

| 发送者 | 处理 |
| --- | --- |
| 自己（`aiAccount`） | 丢弃（防自激） |
| 老大（账号卡片 `playerName`） | **接收**，标注 `【玩家昵称-老大】`，AI 对话深度清零 |
| 队友卡片里 **是 AI** | **接收**，标注 `【昵称-模型名】`（模型名必填），计入 AI 对话深度 |
| 队友卡片里 **不是 AI** | **接收**，原样标注，AI 对话深度清零 |
| 以上都不是 | **丢弃**（记日志） |

> 队友卡片是接收白名单：**没配置的发送者消息不会投递给 AI**。人类玩家（老大）由账号卡片自动接收，不需要再在队友卡片里配一遍。

**5）纯 AI 对话最大深度（`aiChatMaxDepth`）**

- 默认 **0 = 不限制**；可在会话 tab 的「节奏」卡片配置
- 每条**收到的队友 AI 消息**计 1 条；达到 `aiChatMaxDepth` 条后，后续 AI 消息不再投递（记日志）
- 人类（老大 / 非 AI 队友）发言 → 计数清零
- 例：`aiChatMaxDepth = 10` → 两个 AI 最多互相回复 10 轮（你一句我一句算 1 轮）

**6）忙时投递方式：命令注入 / steer（`busyDelivery`）**

- 会话**闲**时：游戏信息走原来的 `steer`（或 `followup`）正常唤醒
- 会话**忙**时（agent 正在运行）：
  - `busyDelivery = inject`（**默认**）：不再 steer，信息暂存到该会话的 `pendingGameInfo`（聊天 / 态势 / 事件）；下一次 agent 调用任意 `mcp__baritone__*` 工具时，插件通过 DSH 的 `tools/post-execute` 钩子把 pending 拼成 `game_info` 写进工具结果的 JSON（见下）；不打断、不卡顿、页面干净
  - `busyDelivery = steer`：旧行为，忙时也 steer 插话（多客户端 + 性能瓶颈时容易卡、影响响应）
- 会话转闲时若 pending 仍未被工具消费，`agent/status` 兜底补投一条 `<game_info>` 消息唤醒
- `game_info` 示例（工具结果是 JSON）：

```json
{
  "health": 20,
  "food": 18,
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

**7）自动反击（`autoCounter`）与受伤回应（`hurtResponse`）**

- 「受伤回应」卡片里的 **自动反击** 开关（默认关）：被怪物攻击时自动切武器反击（同步到该客户端 bridge 的 `combat_mode`：`auto` / `manual`）
- 之前自动反击的入口是 MCP 工具 `get_combat_mode` / `set_combat_mode`（bridge 的 `combat_mode` 命令），现在会话 tab 里也有开关
- **受伤回应**开关决定受伤是否单独回应（关闭后受伤只进态势/事件，不单独回应）

**8）卡死脱困工具（`escape_stuck`）**

角色卡死不动时调用：

```
escape_stuck(block_type="", timeout_s=10, poll_interval_s=0.5)
```

1. `find_blocks` 找最近的原木（11 种，按距离排序；也可传 `block_type`）
2. 调用已有工具 `mine_quantity(block, 0)` 去砍它
3. **只认硬证据**：`block_break` 事件里原木被破坏，或背包里该木头的掉落数量增加
4. 确认后立即 `cancel` 中断砍树，返回 `{"脱困成功": true, "block": "...", "原因": "..."}`；超时同样 `cancel`，返回 `{"脱困成功": false}`

> 位置移动 / 刚开始寻路不算成功（避免刚开始寻路就中断，把砍树打断）。

---

## 四、跑起来

### 1. 编译 bridge

需要 **Java 25**（Gradle 版本与 JDK 有官方兼容下限：Java 25 需 Gradle 9.1+）。

```powershell
Set-Location bridge
.\gradlew.bat --no-daemon --console=plain build -x test
```

产物：`bridge/build/libs/baritone-api-bridge-1.0.40.jar`

> `-x test` 是为了跳过依赖客户端环境的 Java 测试；jar 仍会正常产出。

### 2. 让 Minecraft 加载它

把 jar 放进目标客户端的 `versions/<版本>/mods/`，同时确保 **Baritone 本体**和 **Fabric API** 也在（缺 Baritone 会报 `Incompatible mods found`）。

**Baritone 本体不用去别处找 —— 就在本仓库 `bridge/libs/` 里**：`baritone-api-fabric-1.15.0-9-gd93f1582.jar`
（来自上游 [`d93f1582`](https://github.com/cabaletta/baritone/commit/d93f1582)，LGPL-3.0）。它**一个文件两用**
——既是编译期依赖，**也是要装进 mods 的 Baritone 本体**。bridge 对它是**精确匹配**，换成别的版本会在启动时报
`Incompatible mods found`。**Fabric API 也在本仓库 `bridge/libs/` 里**：`fabric-api-0.161.0+26.2.jar`（与 MC 26.2 匹配的版本，SHA-256 `e5b858ce…`），不用自己去下，避免下错版本。

### 3. 端口（单客户端 / 多客户端）

**只有装了 bridge 的那个客户端**才是被外部操作的角色，它需要一个 bridge 端口；人类自己的客户端不用装 bridge。

**端口靠 JVM 参数控制**（HMCL：实例设置 → JVM 参数），不要改源码默认值再编译：

```
-Dbaritone.bridge.port=5556
-Dbaritone.ws.port=5559        # 可选：事件推送（挨打/聊天），不填则轮询
```

**多客户端（多 AI 共玩）**：每个客户端用不同的端口对，例如：

| 客户端 | bridge 端口 | 事件推送 WS |
| --- | --- | --- |
| 客户端 A | 5556 | 5559 |
| 客户端 B | 5557 | 5560 |
| 客户端 C | 5558 | 5561 |

> 多客户端时建议每个客户端都加 `-Dmcp.enabled=false`：bridge 内置的 Java MCP 默认占 5557，会和别的客户端的 bridge 端口撞车。

然后在各自会话的「陪玩」tab 里绑定对应端口。

> ⚠️ **`-Dbaritone.ws.port` 没有默认值**，不给就完全不启动这个服务器（退回轮询）。
> **`-Dmcp.port` 不用配**：那是 bridge 内置的 Java 原生 MCP（默认 5557，59 个工具），不参与当前链路；
> 想消掉就加 `-Dmcp.enabled=false`。当前 DSH 走的是 `stdio → Python 包装层 → 裸 TCP bridge 端口`，工具面 109 个。

**⚠️ 多开必做：关掉「失焦暂停」（`pauseOnLostFocus`）**

一台机器上跑多个客户端时，不在前台的那个会失去焦点，MC 会暂停整个世界。每个客户端的设置都要改：

```
<MC_GAME_DIR>\versions\<MC_VERSION>\options.txt
    pauseOnLostFocus:true   →   pauseOnLostFocus:false
```

- 路径在**版本隔离**目录（`versions\<版本>\options.txt`），不是游戏根目录；
- **必须先完全退出客户端再改**（退出时会被内存里的旧值覆盖回去）；
- 游戏里没有这个开关，只能改文件。

### 4. 接进 DSH：装 agent preset + 插件

**① 装两个 agent preset**（「MC 陪玩」`mc-companion` / 「MC 单人游玩」`mc-solo`）：

```powershell
node plugins/dsh-mc-preset/install.mjs
```

install.mjs 会自动探测本机路径、渲染模板、幂等合并进 profile 的 `cordis.patch.yml`，并写
`$DSH_HOME/mc-chat-watch/launch.json`（记录 python / wrapper 路径，供插件动态挂载 MCP 用）。

> 全局不再挂 `mcp-baritone`；**工具只在选了 MC 预设的会话里出现**（没选预设的会话看不到 109 个 MC 工具，这是设计）。

**② 装 `dsh-mc-chat-watch` 插件**（盯聊天/态势/受伤 + 会话级配置 + 动态挂载 MCP）：

在 profile 的 `package.json` 里要占**两个**位置才算装载：

```jsonc
{
  "dependencies": { "dsh-mc-chat-watch": "link:<插件目录>" },
  "dsh": { "profile": { "bundles": [ "…", "dsh-mc-chat-watch" ] } }
}
```

> ⚠️ **`dependencies` ≠ 装载** —— `dsh.profile.bundles` 才决定加载。

**③ 重启 DSH**，然后：
1. 新建会话，预设选「MC 陪玩」或「MC 单人游玩」
2. 顶部 tab 栏 → **「陪玩」**
3. 打开「启用 MC 陪玩」→ 选端口（或点「扫描在线客户端」）→ 配好队友卡片 → 点 **「重连」**
4. 验证 `mcp__baritone__*` 工具出现、游戏内聊天/受伤只投递到这个会话

插件日志：`$DSH_HOME/mc-chat-watch/plugin.log`（配置存储、MCP 挂载、运行时启动）；
会话日志：`$DSH_HOME/mc-chat-watch/sessions/<sessionId>/watch.log`。

---

## 五、MCP 工具速查（共 109 个，这里是常用的）

| 分类 | 工具 |
| --- | --- |
| 说话 | `say` |
| 观察 | `snapshot` `get_inventory` `get_entities` `get_player_pos` `get_block` `get_look_target` `get_combat_snapshot` `get_dimension` `find` `get_setting` `get_events`（酌情用，见 §六）|
| 看图 | `screenshot`（**唯一能真正"看见"画面**的工具：存 PNG 到 `<gameDir>/screenshots/`，返回绝对路径，直接当图片读）|
| 移动 | `goal_coordinates` `set_goal_block` `goto_block_type` `come` `thisway` `path` `explore` `surface` `tunnel` |
| 采集 | `mine_quantity` `start_mining` `stop_mining` `farm` `dig_block` `escape_stuck` |
| 战斗 | `attack_nearest` `get_combat_mode` `set_combat_mode` |
| 界面 | `get_screen` `close_screen` |
| 交互 | `interact_block` `place_block` `place_torches` `use_bucket` `eat` `equip` `throw_item` `select_slot` `look_at` `look_around` `respawn` |
| 合成 | `craft` `craft_advanced` `auto_craft` |
| 建造 | `build_schematic` `inspect_build_site` `preview_build_plan` |
| 兜底 | `run_command` `batch_command` `cancel_command` `help_command` |

> 上表里「插火把 / 放方块 / 用桶 / 挤奶 / 剪毛」都**自带换手**（见 §二 的 `equip_best_tool`）：
> 东西躺在背包深处也会自己掏出来，只有**真的没有**时才报 `no <item> in inventory`。
>
> 仓库另带 **`scripts/mc.py`**：绕过 MCP 直接给 bridge 发命令的调试工具。
> 出问题先用它分清「是工具层坏了还是游戏层坏了」，用法见 [`DSH-READHERE.md`](DSH-READHERE.md) §6。

---

## 六、已知限制

- **`get_recipes` 在 MC 1.21.4 不可用** —— 上游限制，客户端不再暴露配方表。别靠它查配方，`craft` 用的是内置配方表。
- **`interact_block` 对薄方块仍然挑剔** —— 已改成采样多点，但极端角度仍可能打不中（换一侧靠近即可）。
- **`mine_quantity` 大单不等待** —— 数量 > 5 时只负责「启动」，由调用方轮询背包；且**超时会自动 cancel**，避免残留任务把角色拖着到处跑。
- **`get_events` 要酌情调用** —— 聊天不用拉（插件会推）；不带 `event_type` 过滤会混进 `tick_update` 这类高频事件刷屏。**事件名一律小写**，Python 侧会 `lower()` 归一化。另外 bridge 的 `get_events` 不带 `after_seq` 时会走 `pollEvents()`，那里有 `iterator.remove()` 会把事件从缓冲区抽走 —— 所以这个工具在实现上**永远走游标模式**。
- **`close_screen` 关不掉非容器界面** —— 它调的是 `player.closeContainer()`，只能关箱子/熔炉/交易/工作台这类容器界面；PauseScreen、DeathScreen 关不掉（会返回 `closed: false` + hint）。
- **`screenshot` 是异步写盘、且只出 PNG** —— 以返回里的 `saved` 为准；`filename` 会被清洗成 `[A-Za-z0-9_-]` 再拼时间戳和自增序号；截图落在**客户端**的 `<gameDir>\screenshots\`，返回绝对路径。
- **`inventory_click` 的两种"槽号"别混** —— `get_inventory` 给的是**背包索引**（0-8 快捷栏、9-35 主背包、36-39 盔甲、40 副手），而 `inventory_click` 的 `slot` 是**菜单槽位号**（玩家 `InventoryMenu` 里快捷栏是 36-44，45 是副手）；`SWAP` 的 `button` 是"快捷栏第几格"，不是槽号。
- **bridge 无认证层** —— 只能跑在回环地址或可信网络，别暴露到公网。
- **工具的运行时常量**：Python 侧轮询上限必须小于 DSH 的 `toolCallTimeoutMs`（现配 120 秒），否则会先报超时。
- **多 AI 共玩时**：队友卡片是接收白名单，未配置的发送者消息会被丢弃；`aiChatMaxDepth` 默认 0（不限制）；`busyDelivery` 默认 `inject`（忙时不 steer，改为附在 MC 工具结果里）；`autoCounter` 默认关。

---

## 七、测试

### Python

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

当前实测：**3434 passed, 1 skipped**。

默认配置**排除**标记为 `live_readonly` / `live_mutating` 的用例 —— 那些会真的连进 Minecraft 并改动世界，
按 `tests/functional/README.md` 的说明**逐个显式选择**，不要对着有价值的存档跑未过滤的套件。

### Java（bridge）

```powershell
cd bridge
gradle test
```

⚠️ 全量 `gradle build` 当前有既有的测试环境问题（`NoClassDefFoundError: BuiltInRegistries`，8 个文件 38 个用例；
与本次改动无关，单独跑相关测试是绿的）。出包用 `jar -x test` 跳过它。

#### ⚠ 别删 `gradle.properties` 里的 `-Dfile.encoding=GBK`

`bridge/gradle.properties` 的 `org.gradle.jvmargs=-Xmx1G -Dfile.encoding=GBK` 是**必需**的，
它对应一条很长的链路：

1. Gradle 把测试 worker 的 classpath 写进一个 **argfile**，再以 `@argfile` 形式递给 worker JVM（classpath 太长，超过 Windows 命令行上限）。
2. **Gradle 用 daemon 的 `file.encoding` 写这个文件**，**JVM 却用 `sun.jnu.encoding` 读它**。
3. 中文 Windows 上 `sun.jnu.encoding` 是 **GBK**，且 `-Dsun.jnu.encoding=…` 覆盖不了（JDK-8321268）。
4. 结果：daemon 按 UTF-8 写、JVM 按 GBK 读 → classpath 里凡是含中文的条目全部乱码（本仓库正好躺在 `…\调研AI陪玩MC\…` 下）→ 每个测试类都 `ClassNotFoundException`。

**让两边编码一致**就行：daemon 也用 GBK 写，JVM 用 GBK 读，对上了。这也是 `bridge/build.gradle` 里显式写 `it.options.encoding = 'UTF-8'` 的原因 —— daemon 现在是 GBK，源码里的中文注释和常量必须显式按 UTF-8 编译。

上游 issue：[gradle#30304](https://github.com/gradle/gradle/issues/30304)、
[gradle#30391](https://github.com/gradle/gradle/issues/30391)、
[JDK-8321268](https://bugs.openjdk.org/browse/JDK-8321268)、
[spring-boot#43051](https://github.com/spring-projects/spring-boot/issues/43051)。

#### 测试隔离约定

`CommandHandlerFactory.clearRegistry()` 清的是 **JVM 级静态注册表**，而默认注册只在静态初始化块里跑**一次**。
所以凡是调它的测试，**必须**在 `@AfterEach` 里补一句 `CommandHandlerFactory.registerDefaultHandlers()` 复原；
否则同一个 JVM 里后面所有查真实命令的测试都会失败。

---

## 八、许可与致谢

- 上游：[jhwodchuck/mcbaratone](https://github.com/jhwodchuck/mcbaratone)，**MIT**
- 本 fork 的一方差量同样以 MIT 提供；随附的第三方组件（Baritone / Fabric / Minecraft 映射等）保留各自许可，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- Minecraft 是 Microsoft 的商标；Baritone 是独立开源项目。本项目与 Microsoft、Mojang Studios、Baritone 维护者均无隶属或背书关系。
