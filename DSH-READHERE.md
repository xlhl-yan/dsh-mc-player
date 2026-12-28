# DSH-READHERE

> **这份文档写给「另一个 DSH」看。**
> 目标：让一个完全不了解本项目的 DSH 会话，照着这份说明**独立完成配置**，把「AI 陪玩 Minecraft」跑起来。
>
> 阅读顺序建议：先扫 §1 前置条件 → §2 路径约定 → §3 照做一遍 → §4 逐项验收。
> 卡住时直接查 §6 故障排查表。

---

## 1. 前置条件（先确认这些都在）

| 依赖 | 版本要求 | 为什么 |
| --- | --- | --- |
| **Java** | **25** | bridge 用 Java 25 编译。注意 Gradle 与 JDK 有官方兼容下限（25→Gradle 9.1+）|
| **Python** | 3.10+ | Python 控制器 / MCP server |
| **Minecraft + Fabric Loader** | bridge 面向 **26.2** | 客户端侧运行环境 |
| **Baritone（Fabric 版）** | 就用仓库里的 `bridge/libs/baritone-api-fabric-1.15.0-9-gd93f1582.jar` | **bridge 是 Baritone 的桥，没有它必崩**。这个 jar **一个文件两用**：既是编译期依赖，**也是要装进 mods 的本体** —— 别去别处下别的版本，bridge 对它是**精确匹配**（`=1.15.0-9-gd93f1582`），下错版本启动就报 `Incompatible mods found` |
| **Fabric API** | 随仓库 `bridge/libs/fabric-api-0.161.0+26.2.jar` | 事件 API 依赖（MC 26.2 匹配版本）|
| **DSH 侧插件** | 随本仓库 `plugins/` 提供 | 盯游戏内聊天、会话级配置、按会话动态挂载 MCP、叫醒/注入信息（少了它就没有陪玩 —— 见 §3.7）|

**先跑这几条确认：**

```powershell
java -version            # 期望 25.x
python --version         # 期望 3.10+
Test-Path "<MC_GAME_DIR>\versions\<MC_VERSION>-Fabric\mods"   # mods 目录存在
```

> ⚠️ **最常见的开局失败**：mods 目录里只有 bridge，忘了 Baritone 本体 →
> Fabric 启动时报 `Incompatible mods found: 模组 baritone-api-bridge 需要 baritone …`。

---

## 2. 路径与命名约定

本文用尖括号占位，请自行替换（**不要照抄尖括号**）：

| 占位符 | 含义 | 怎么找到它 |
| --- | --- | --- |
| `<REPO>` | 本仓库根目录（含 `README.md` 和 `bridge\`）| 你 clone/解压的位置 |
| `<VENV>` | 给本项目建的 Python 虚拟环境 | §3.1 会创建 |
| `<MC_GAME_DIR>` | Minecraft 游戏目录 | 启动器里的「游戏目录」设置 |
| `<MC_VERSION>` | 版本名 | `versions\` 下那个目录名，如 `26.2-Fabric` |
| `<DSH_HOME>` | DSH 数据目录 | 一般为 `%USERPROFILE%\.dsh`，也可能被 `DSH_HOME` 环境变量覆盖 |

```powershell
# 确认 DSH 目录与 profile 列表
if ($env:DSH_HOME) { $env:DSH_HOME } else { "$env:USERPROFILE\.dsh" }
Get-ChildItem "$env:USERPROFILE\.dsh\profiles" -Directory | Select-Object -ExpandProperty Name
```

**双客户端约定**（陪玩的关键，见 §3.4）——**只有 AI 那个客户端装 bridge**：

| | 谁在用 | 装 bridge | bridge 端口 | 事件推送 WS（可选） |
| --- | --- | --- | --- | --- |
| 主客户端 | 人类玩家 | 不需要 | —（不启动） | — |
| **AI 客户端** | AI 角色 | **要** | **5556** | **5559**（建议） |

> 人类端不装 bridge ⇒ 不占任何端口，也就不会和 AI 端抢 5555。把 mods 里的 jar
> 改名成 `.disabled` 最省事（Fabric 只加载 `*.jar`），想恢复时改回去即可。
>
> **事件推送 WS 默认不启动**：只有 JVM 参数给了 `-Dbaritone.ws.port=<端口>` 才开。
> 不启用时插件退回轮询，功能完整。

---

## 3. 一次性配置（按顺序做）

### 3.1 建 Python 环境

```powershell
Set-Location <REPO>
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe -m pytest -q      # 应当全绿（本仓库当前 3434 passed, 1 skipped）
```

**验收**：pytest 没有 failed。

> 若 pip 下载慢：配置国内镜像或 HTTP 代理（`pip config set global.index-url …`）。

### 3.2 编译 bridge

```powershell
Set-Location <REPO>\bridge
.\gradlew.bat --no-daemon --console=plain build -x test
```

产物：`<REPO>\bridge\build\libs\baritone-api-bridge-1.0.40.jar`

**验收**：`BUILD SUCCESSFUL`，且该 jar 存在。

> **`-x test` 是故意的**：Java 侧测试依赖真实客户端环境，跳过它们 jar 照样产出。
>
> **若卡在下载 Gradle**（`gradlew` 要先下发行版）：
> ① 配代理；② 或临时把 `bridge\gradle\wrapper\gradle-wrapper.properties` 里的
> `distributionUrl` 换成国内镜像（**改完记得改回来再提交**）；③ 或自己装一份 Gradle 直接用。
> **注意** `distributionSha256Sum` 必须与实际下载的发行版匹配，换源时要一并确认。

### 3.3 把 jar 部署进客户端

mods 目录里最终要有**三个 jar**，其中两个能直接从仓库拿：

| 要装的 | 从哪来 |
| --- | --- |
| **Baritone 本体** | `<REPO>\bridge\libs\baritone-api-fabric-1.15.0-9-gd93f1582.jar` —— **不用去别处找，就是它**（sha256 以 `86d06fce44e8` 开头）。bridge 对它**精确匹配**，换成别的版本会报 `Incompatible mods found` |
| **Fabric API** | `<REPO>\bridge\libs\fabric-api-0.161.0+26.2.jar` —— **随仓库提供**（MC 26.2 匹配版本，sha256 `e5b858ceb132…`），不用自己下 |
| **bridge** | §3.2 编译出来的 `<REPO>\bridge\build\libs\baritone-api-bridge-1.0.40.jar` |

```powershell
$mods = "<MC_GAME_DIR>\versions\<MC_VERSION>\mods"
Copy-Item "<REPO>\bridge\libs\baritone-api-fabric-1.15.0-9-gd93f1582.jar" $mods -Force
Copy-Item "<REPO>\bridge\libs\fabric-api-0.161.0+26.2.jar" $mods -Force
Copy-Item "<REPO>\bridge\build\libs\baritone-api-bridge-1.0.40.jar" $mods -Force

Get-ChildItem $mods -Filter *.jar | Select-Object Name   # 三个都在才算完
```

**验收**：`Get-ChildItem $mods` 里同时有 **bridge jar + Baritone jar + Fabric API jar**。

### 3.4 分配端口（只给 AI 客户端填）

JVM 参数控制端口，**不要改源码默认值再编译**：

```
-Dbaritone.bridge.port=5556
```

- 在启动器里填「**该实例的 JVM 参数**」（HMCL：实例设置 → JVM 参数）
- **只填给 AI 那个实例**；人类端没装 bridge，本来就不会启动任何服务

**可选：事件推送 WS**（让「挨打/聊天」由 bridge 主动推，而不是插件轮询）：

```
-Dbaritone.ws.port=5559
```

同样只填给 AI 实例。**没有默认值** —— 不给就完全不启动这个服务器，插件退回轮询（功能完整）。
插件那侧在**会话顶部「陪玩」tab** 里把「事件推送端口」填同一个值，**两端都配才生效**。

**多客户端（多人陪玩）**：每个客户端用不同端口启动（如 `5556/5559`、`5557/5560`…），
每个会话在「陪玩」tab 里启用、绑定自己的端口（可点「扫描在线客户端」自动发现本机端口），
保存后点「重连」生效。**一个会话独占一个客户端**。

> **`-Dmcp.port` 不用配。** 那是 bridge 内置的一套 Java 原生 MCP 服务器（WebSocket，
> 默认 5557），**不参与当前链路** —— DSH 走的是 `stdio → Python 包装层 → 裸 TCP 5556`，
> 工具面 109 个；内置那套只有 59 个。想彻底消掉那个没人连的端口就加 `-Dmcp.enabled=false`。

**验收**（启动后，AI 客户端连上世界时）：

```powershell
netstat -ano | Select-String ":5556|:5559"
```

期望：**只有 AI 客户端**在 5556 上 LISTENING；开了事件推送的话 5559 也在，且只有**一个**进程占它。
人类端应当是**一个都没有** —— 它没装 bridge。

> ⚠️ 如果人类端也出现 LISTENING，说明它 mods 里还有 bridge jar，把它改名成 `.disabled`。

### 3.5 确认 MCP 包装器

**为什么要它**：`mcp_server.py` 里 `BridgeConfig` 默认 `transport_type="websocket"`，
而 CLI 没有覆盖该字段的参数 —— 按官方入口启动会去连 `ws://…:5555`，但那个端口是**裸 TCP**，
必然连不上。包装器只做一件事：把它改成 `"tcp"`。

本仓库自带 `scripts/mcp_stdio_wrapper.py`，**不用手抄**。

**验收**（期望打印出参数列表：`--host` / `--port` / `--mcp-transport` …）：

```powershell
<VENV>\Scripts\python.exe <REPO>\scripts\mcp_stdio_wrapper.py --help
```

### 3.6 MCP 连接：由插件按会话动态挂载（不用手工写）

现在**不需要**在 `cordis.patch.yml` 里手工插 `mcp-baritone`，preset 里也不再静态挂它 ——
MCP 由 `dsh-mc-chat-watch` 插件在会话打开（`agent/created`）时，为启用了 MC 陪玩的会话
在该 agent 的 scope 下动态挂载 `@deepseek-ai/dsh-mcp-client`，`--port` 用该会话配置的端口。
这样每个会话可以连不同的客户端（多 AI 共玩）。

需要准备的东西：

1. 插件运行版目录下建依赖 junction：`<插件目录>\node_modules\@deepseek-ai\dsh-mcp-client`
   → `<DSH 安装目录>\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-mcp-client`
   （DSH 内置包；插件动态挂载 MCP 时 import 它）
2. `$DSH_HOME/mc-chat-watch/launch.json`：记录 python / wrapper 路径，install.mjs 会自动写（§3.8）；
   也可在 cordis config 里配 `mcpPython` / `mcpWrapper`
3. 重启 DSH，然后在会话顶部「陪玩」tab 里启用并点「重连」

> ⚠️ 没在「陪玩」tab 启用并重连的会话没有 `mcp__baritone__*` 工具。

### 3.7 装 DSH 侧的配套插件

bridge 只负责"看"和"动"，**叫醒 agent** 这件事由 DSH 侧插件做：本仓库的
`<REPO>\plugins\dsh-mc-chat-watch`（盯游戏内聊天 → 把话投进绑定的会话；另含游戏态势与空闲自主）。
少了它就只有"工具面"、没有"陪玩"。

1. 把插件目录拷到 DSH 能长期访问的位置（例如 `E:\dsh-plugins\dsh-mc-chat-watch`）；
2. 给插件运行版目录建依赖 junction：`<插件目录>\node_modules\@deepseek-ai\dsh-mcp-client` →
   `<DSH 安装目录>\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-mcp-client`（见 §3.6）；
3. 在 `<DSH_HOME>\profiles\<profile>\package.json` 里补**两处**：`dependencies` 加
   `"dsh-mc-chat-watch": "link:<插件目录>"`，**并且** `dsh.profile.bundles` 数组里加上
   `dsh-mc-chat-watch`；
4. 重启 DSH。

> ⚠️ **`dependencies` ≠ 装载。** 只在 dependencies 里写了、bundles 里漏了，插件会被完全跳过，
> 日志里连 `[apply]` 都不出现（本项目真踩过）。

**验收**：在会话顶部「陪玩」tab 里启用并点「重连」后，看两份日志：

- `<DSH_HOME>\mc-chat-watch\plugin.log`：出现 `[mcp] 会话 session-… 已挂载 baritone（端口 5556）`
- `<DSH_HOME>\mc-chat-watch\sessions\<sessionId>\watch.log`：出现 `[apply] 聊天监听起来了：…`、`[apply] 空闲自主：…`、`[ws] 已连接 …`（开了事件推送才有 `[ws]`）

`damage`/`chat` 没开 WS 时走轮询 —— 正常。

### 3.8 装 MC 预设（两个预设 + 会话级配置）

MC 工具**不在全局挂载，也不在 preset 里静态挂**；preset 只提供人格、skills 和工具面声明，
MCP 连接由 `dsh-mc-chat-watch` 在会话打开时按会话动态挂载（见 §3.6）。

本仓库自带现成的：`<REPO>\plugins\dsh-mc-preset`，两个预设：

| preset id | 名称 | 给谁用 |
| --- | --- | --- |
| `mc-companion` | MC 陪玩 | **有人一起玩** —— 跟着走、听指令、不需要动作只回「等」 |
| `mc-solo` | MC 单人游玩 | **一个人玩** —— 没有外援，目标自己定，麻烦自己扛 |

两个预设的工具面一样，差别全在 `persona.prefix`（行为准则）。

**装**：

```bash
node <REPO>/plugins/dsh-mc-preset/install.mjs
```

脚本会：探测本机 venv / wrapper / skills 三个绝对路径 → 替换模板占位符 → 幂等合并进
`<DSH_HOME>\profiles\<profile>\cordis.patch.yml`（带 `# === MC agent presets BEGIN ===`
标记，重复跑只替换自己那段）→ 用 DSH 同一套 YAML schema 校验结构 → 备份后写入，
并写 `$DSH_HOME/mc-chat-watch/launch.json`（python / wrapper 路径，供插件动态挂载 MCP 用）。
**装完重启 DSH。**

常用参数：`--dry-run`（只看不写）、`--profile desktop`、`--port 5557`、
`--python <路径>` / `--wrapper <路径>`（自动探测失败时）、`--uninstall`。

**前置**：profile 里要有 `agent-preset-registry`。DSH 0.1.7+ 的 web profile 自带，
desktop 可能没有：

```yaml
- id: agent-preset-registry
  name: '@deepseek-ai/dsh-agent-preset-registry'
  config:
    default: standard
    selectedDefault: standard
```

> ⚠️ **没选预设的会话看不到 MC 工具**，即使被 `dsh-mc-chat-watch` 叫醒也操作不了游戏。
> 所以陪玩/单人会话**必须选预设**。
> ⚠️ 选了预设但**没在「陪玩」tab 里启用并点「重连」**的会话，也没有 `mcp__baritone__*` 工具。

**验证装得对不对（不必启动 DSH）**：

```bash
node <DSH>\lib\bin.js --profile web --dump-config | grep -A3 "id: preset-mc"
```

能看到 `preset-mc-companion` / `preset-mc-solo` 两段、各自带完整 `plugins` 列表，就对。
比启动试错快得多。

细节、模板结构、排错表见 `<REPO>\plugins\dsh-mc-preset\README.md`。
---

## 4. 验收清单（逐项打勾）

| # | 检查项 | 命令 / 操作 | 期望 |
| --- | --- | --- | --- |
| 1 | Python 测试 | `<VENV>\Scripts\python.exe -m pytest -q` | 全绿 |
| 2 | bridge jar | `Test-Path <REPO>\bridge\build\libs\baritone-api-bridge-1.0.40.jar` | True |
| 3 | 端口分离 | `netstat -ano \| Select-String ":5556"` | **只有 AI 客户端**在 LISTENING |
| 4 | MCP 已接入 | 会话「陪玩」tab 启用 + 绑定端口 + 点「重连」后列出工具 | 出现 `mcp__baritone__*`，约 **109** 个 |
| 5 | 能读游戏状态 | 调 `mcp__baritone__snapshot` | 返回坐标 / 血量 / 维度 |
| 6 | 能说话 | 调 `mcp__baritone__say`（参数 `message`）| 游戏聊天栏出现该句 |
| 7 | 能听玩家说话 | 在游戏里打一句话，再读聊天事件 | 能读到该句（带玩家名）|
| 8 | 会动 | 调 `mcp__baritone__goal_coordinates` | 角色开始寻路 |
| 9 | 能看见画面 | 调 `mcp__baritone__screenshot`，再用图片工具读返回的 `path` | 看到真实的游戏画面 |
| 10 | 会话级配置 | 打开会话顶部「陪玩」tab | 看到「游戏实例绑定 / 队友 / 账号 / 节奏 / 态势播报 / 空闲自主 / 受伤回应」，保存后点「重连」生效 |

**第 5～9 项任一失败，直接跳到 §6。**

---

## 5. 日常使用

### 5.1 说话与听话

- AI 说话：`mcp__baritone__say`（**这是唯一该用的说话工具**）
  - 不要用 `run_command` 说话 —— 那条路会把文本当命令处理
- 听玩家说话：由 `dsh-mc-chat-watch` 投递/注入（见 §5.2）；一般不用自己拉 `get_events`

### 5.2 游戏事件投给哪个会话

**会话级配置**：每个会话在顶部「陪玩」tab 里绑定自己的客户端（端口 / 账号 / 队友），
游戏消息**只投给这个会话自己** —— 不再有全局 `sessionId`。

- 配置存 `<DSH_HOME>\mc-chat-watch\sessions.json`；**保存只落盘，点「重连」生效**
- 一个会话独占一个客户端（端口）；多开 MC 客户端时每个会话绑定不同的端口
- 没启用 / 没点重连的会话不会被叫醒，也不会挂载 MC 工具
- 队友卡片是接收白名单：只有账号卡片的 `playerName`（老大）和队友卡片里配置过的发送者才会被接收；
  其余发送者消息丢弃。AI 队友标 `【昵称-模型名】`，老大标 `【昵称-老大】`
- 纯 AI 对话最大深度 `aiChatMaxDepth`（默认 0 不限制）：每条收到的队友 AI 消息计 1 条，
  达到上限后不再投递；人类发言清零
- 会话忙时默认 `busyDelivery=inject`：不再 steer，信息暂存并在下一次 MC 工具结果里以 `game_info` 注入；
  可改成 `steer`（旧行为）。详见 `docs/busy-game-info.md`

**硬限制**：DSH 只能把消息投给**当下开着的**会话窗口；会话关了就投不进去 ——
插件会拒绝投递并记一条 `失败(会话不在活跃列表)`，**不会**退化成"猜一个最近活跃的会话"（那会串台）。

### 5.3 聊天白名单与多 AI 标注

在会话顶部「陪玩」tab 的 **队友** 卡片里配置（会话级）：

| 列 | 说明 |
| --- | --- |
| 是否 AI | 是 = 该发送者是 AI 队友，必须填模型名；否 = 其他人类玩家（模型名可空） |
| 游戏内昵称 | 和聊天事件的 sender 匹配（忽略大小写） |
| 模型名称 | AI 队友必填；投递时标注成 `【昵称-模型名】` |

- 账号卡片里的 `playerName`（老大）自动接收，标注 `【昵称-老大】`，不需要再在队友卡片里配一遍
- **没配置的发送者消息直接丢弃**（记一条 `[chat] 丢弃未在账号/队友名单里的发送者` 日志）
- AI 自己的话（`aiAccount`）永远不投递 —— 防自激，不开放配置
- 多个 AI 互相回复时用 `aiChatMaxDepth` 限制纯 AI 对话轮数（0 = 不限制）

### 5.4 长任务的正确用法

`mine_quantity` 这类工具分两种模式：

- **数量 ≤ 5**：工具会盯到挖满再返回（内部轮询上限 90 秒，**小于** `toolCallTimeoutMs`）
- **数量 > 5**：只负责启动，立刻返回，由调用方轮询背包进度
- **超时会自动 `cancel`** —— 这是刻意的，避免残留的 Baritone 任务把角色拖着到处跑
- 卡死脱困用 `escape_stuck`：找最近木头 → `mine_quantity` 砍树 → 只认 `block_break` 事件或背包木头增加 → `cancel` 并返回 `{脱困成功: true}`；超时也 `cancel`

### 5.5 agent 的行为定义在哪

**不在文档里，在预设里。**

装了 §3.8 的 MC 预设之后，「你是谁、会被什么叫醒、怎么反应、有哪些铁律」全部由
`plugins/dsh-mc-preset/` 下面的两样东西决定：

| 改什么 | 改哪 |
| --- | --- |
| 人格 / 条件反射表 / 铁律 / 战斗模式 / 缺料流程 | `templates/mc-companion.patch.yml.tpl` 或 `mc-solo...` 里的 `persona.prefix` |
| 工具速查 / 已知的坑 / 目标灵感 | `skills/mc-tools/`、`skills/mc-pitfalls/`、`skills/mc-goals/` |

改完按 §3.8 重跑 `install.mjs`，**重启 DSH** 生效。

要点（别踩）：

- **目标用 DSH 的 goal，不要往文件里写** —— 目标的持久化靠 `create_goal` / `update_goal`，
  新窗口 `get_goal` 就能接上；`phase` 是 `active` 时 DSH 会自己续轮推进它。
  **步骤放 `todo_write`，不要塞进 `objective`** —— 自动续轮里 `update_goal(edit)` 会被拒。
- 预设里的 `persona` 是**常驻**的（每轮都吃 token），所以只放"每轮都要用"的规则；
  细节进 `skills/`，按需读。
- 这些内容都**不含具体世界状态/坐标/玩家数据**（公开仓库的发布边界，见 `AGENTS.md`）。
  当前环境的真实状态由会话自己用工具侦察。

---

## 6. 故障排查表

| 症状 | 最可能的原因 | 处置 |
| --- | --- | --- |
| **DSH 里根本没有 `mcp__baritone__*` 工具** | 会话没在「陪玩」tab 启用/没点重连 / 预设没装 / launch.json 缺路径 | ① 确认会话选了 MC 预设（§3.8）；② 打开会话顶部「陪玩」tab → 启用 → 绑定端口 → 点「重连」；③ 看 `plugin.log` 有没有 `[mcp] … 已挂载 baritone`；④ 确认 `$DSH_HOME\mc-chat-watch\launch.json` 里 python/wrapper 路径存在 |
| **多 AI 互相聊个不停** | 没有限制纯 AI 对话轮数 | 在会话「陪玩」tab →「节奏」→ AI 对话最大深度（`aiChatMaxDepth`）设一个值（0 = 不限制） |
| **忙时 steer 卡顿/页面乱** | `busyDelivery` 还是 `steer` | 会话「陪玩」tab →「节奏」→ 忙时投递方式选「命令注入」（默认就是） |
| **角色卡死不动** | 寻路失败/被卡住 | 调 `mcp__baritone__escape_stuck`（找最近木头砍 → 确认 block_break/背包木头增加 → 取消） |
| **工具存在但全部超时/报连接错** | 端口不对 / 两个客户端抢同一端口 | `netstat` 看 5556 是否 LISTENING；确认 AI 客户端带了 `-Dbaritone.bridge.port=5556` |
| **一遇中文就崩或乱码** | 用了未打补丁的上游代码 | 本仓库已修（GB18030 解码）——确认你用的是本分支代码 |
| **收到不到玩家聊天** | 只注册了 GAME 频道 | 本仓库已修（补注册 `ClientReceiveMessages.CHAT`）——确认用本分支代码 |
| **命令返回成功但世界没变** | 客户端预测 ≠ 服务器接受 | **改看世界状态**（读方块/背包）验证；并注意服务端回包有延迟，别读太快 |
| **挖矿"报成功但不动"** | 上游 `mine` handler 是坏的 | 本仓库的工具已改走 Baritone 原生 `#mine <方块>` |
| **`craft` 报 `Recipe requires crafting table`** | 3×3 配方需要打开工作台界面 | 先打开工作台，或只用 2×2 配方 |
| **`get_recipes` 报不可用** | MC 1.21.4 起客户端不再暴露配方表 | 上游限制，无解；`craft` 用内置配方表，不需要先查 |
| **`interact_block` 报 `Target is not visible`** | 薄方块（门/按钮）瞄准擦空 | 换个方向靠近目标再试（本仓库已大幅缓解，但极端角度仍可能失手）|
| **工具报 `no <item> in inventory`** | 背包里**真的没有**那件东西 | 不用自己先挪到快捷栏 —— 工具会自己从背包**任意位置**换手（`equip_best_tool`）；确实缺料就跟玩家要，或自己做一件 |
| **`place_torches` 报 `Torch target out of reach`** | 目标超出交互距离（默认 4.5 格） | 走近再插。⚠️ 老版本这里是**假成功**（够不着也回 `placed:true`、方块却没出现），现已改成距离检查 + 后置校验 |
| **Gradle 下载卡住** | 网络 | 配代理，或临时换镜像（**改完改回来**）|
| **`git push` 报 `Empty reply from server`** | HTTP/2 与代理不兼容 | `git config http.version HTTP/1.1` + `http.postBuffer 524288000` |

### 先分清「工具层」还是「游戏层」

排查上面任何一条之前，先用 `scripts/mc.py` **绕过 MCP 直连 bridge** 跑同一个命令：

```powershell
<VENV>\Scripts\python.exe <REPO>\scripts\mc.py 5556 get_state
<VENV>\Scripts\python.exe <REPO>\scripts\mc.py 5556 get_entities radius=64
<VENV>\Scripts\python.exe <REPO>\scripts\mc.py 5556 --list        # 列出全部 bridge 命令
```

- **mc.py 也失败** → 问题在 **bridge / 游戏侧**（端口、mod、角色状态），与 MCP 工具无关
- **mc.py 成功、工具失败** → 问题在 **MCP 工具层**（参数映射、超时配置）

这条捷径能省掉大量来回猜测。

---

## 7. 红线（别做）

1. **不要改 bridge 源码里的端口默认值再编译** —— 端口一律用 JVM 参数控制。改源码编 jar 会在多客户端场景下静默冲突。
2. **不要把 bridge 暴露到公网** —— 它**没有认证层**，只能跑在回环或可信网络。
3. **不要对有价值的存档跑未过滤的 live 测试** —— `tests/functional/` 里有些用例会传送玩家、发物品、改方块甚至重置世界。按 `tests/functional/README.md` **逐个显式选择测试 ID**。
4. **不要往仓库提交运行态数据** —— 服务器地址、玩家数据、世界地图、检查点、遥测采集、日志、存档状态一律不进版本库（见 `AGENTS.md` 的 publication boundary）。示例请用占位符。
5. **不要靠返回值判断成败** —— 见 §6 第 5 条。这个项目最重要的经验就是「**看世界状态，不看命令返回值**」。

---

## 8. 参考

- `README.md` —— 本 fork 的定位、改了什么、工具速查
- `plugins/dsh-mc-preset/` —— **agent 的行为定义**：两个预设的 persona + 三个 skills（见 §5.5、§3.8）
- `plugins/README.md` —— **DSH 侧配套插件**：是什么、怎么挂进 profile、红线
- `plugins/dsh-mc-chat-watch/README.md` —— 那个插件自己的说明书（会话顶部「陪玩」tab 怎么用、会话级配置项、动态挂载 MCP）
- `docs/busy-game-info.md` —— 忙时游戏信息注入（game_info）设计文档
- `AGENTS.md` —— 本仓库的工作约定与发布边界（**动代码前先读**）
- `docs/architecture.md` —— 上游的组件与证据边界
- `tests/functional/README.md` —— live 测试的分类与安全须知
- `THIRD_PARTY_NOTICES.md` —— 第三方组件许可
