/**
 * dsh-mc-chat-watch — 设置页（浏览器半）。
 *
 * 布局照抄 `dsh-thinking-language`：整页 max-width:760px，每行是
 * 「左边文字（标题 + 说明）+ 右边控件」的横向排列。
 * 输入框逻辑照抄 `meow-memory`：`onChange` 只更新本地草稿，**`onBlur` 才真正保存**，
 * 这样不会每敲一个字就发一次请求。
 *
 * 数据不走 DSH 的 settings 服务（本机那个服务没有 installSection/register，
 * `configForms` 拿到的是空壳，`set()` 静默无效），而是走 host 半自建的
 * `/mc-chat-watch-config` 接口（同 `dsh-meme` 的做法）。
 *
 * 打包成 lazy-CJS 工厂产物：`window.__ModuleLoader__.load({ id, factory })`。
 */
window.__ModuleLoader__.load({
  id: 'dsh-mc-chat-watch',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement

    /**
     * 可选依赖：DSH 的 UI 组件包（`dsh-thinking-language` 就是这么取的）。
     * 有它就用官方的 `Menu` 做下拉（带 portal 弹层、样式与设置页统一），
     * 拿不到就退回自己画的 `McSelect` —— **不用原生 `<select>`**，
     * 因为展开后的 `<option>` 列表由系统渲染、无法套主题，会跟页面格格不入。
     */
    function optionalRequire(...specifiers) {
      for (const specifier of specifiers) {
        try {
          const resolved = require(specifier)
          if (resolved !== undefined && resolved !== null) return resolved
        } catch { /* 换下一个 */ }
      }
      return undefined
    }

    const primitives = optionalRequire('@deepseek-ai/dsh-client-ui-primitives')
    const Menu = primitives && typeof primitives.Menu === 'function' ? primitives.Menu : null

    const NS = 'mc-chat-watch'
    /** Host 半注册的配置读写接口（见 index.js 的 CONFIG_ROUTE）。 */
    const CONFIG_ROUTE = '/mc-chat-watch-config'

    /**
     * 字段定义：分组 → 字段。
     * type: 'bool' 走胶囊下拉；'number' / 'text' 走输入框（失焦保存）。
     */
    const GROUPS = [
      {
        title: '开关',
        fields: [
          { key: 'enabled', label: '总开关', type: 'bool', help: '关掉后完全不轮询、不投递' },
        ],
      },
      {
        title: '账号',
        hint: '游戏内识别"谁在说话"的依据。改完点一下别处即保存。',
        fields: [
          { key: 'playerName', label: '玩家账号名', placeholder: 'xlhl_world', help: '你（人类）在游戏里的名字。你的消息会被接收并标注【昵称-老大】；也用于跟丢判断和主动说话点名' },
          { key: 'aiAccount', label: 'AI 账号名', placeholder: 'DeepSeek', help: 'AI 自己的账号名。它说的话永远不会被投递回来（防自激），也用它排除自己这个实体' },
        ],
      },
      {
        title: '节奏',
        hint: '数值越小越实时，也越耗资源。',
        fields: [
          { key: 'tickSeconds', label: '轮询间隔 (秒)', placeholder: '3', type: 'number', help: '聊天与事件多久看一次' },
          { key: 'maxPerTick', label: '单轮最多投递', placeholder: '10', type: 'number', help: '防刷屏' },
          { key: 'aiChatMaxDepth', label: 'AI 对话最大深度 (轮)', placeholder: '0 = 不限制', type: 'number', help: '纯 AI 对话最多来回几轮；你一句我一句算 1 轮。0 = 不限制；达到上限后新的 AI 消息不再投递，人类说一句就清零' },
          { key: 'busyDelivery', label: '忙时投递方式', type: 'enum', options: [
            { value: 'inject', label: '命令注入' },
            { value: 'steer', label: 'steer 插话' },
          ], help: '会话忙时游戏信息怎么交给 AI：命令注入=附在 MC 工具结果里（不打断）；steer=插到当前轮下一步（会打断/卡顿）' },
        ],
      },
      {
        title: '态势播报',
        hint: '定期把世界状态交给 AI 判断要不要动。注意，态势播报会根据会话是否处于活动来判断是否发送，即当会话处于活动状态时不会插话',
        fields: [
          { key: 'observe', label: '启用态势播报', type: 'bool', help: '关掉就只在聊天/受伤时叫醒' },
          { key: 'observeSeconds', label: '采样间隔 (秒)', placeholder: '180', type: 'number', help: '多久看一次世界状态' },
          { key: 'observeMode', label: '播报模式', type: 'enum', options: [
            { value: 'changed', label: 'changed' },
            { value: 'always', label: 'always' },
          ], help: 'changed = 只在情况变化时播报；always = 每次都播（更费 token）' },
          { key: 'minWakeSeconds', label: '两次播报最小间隔 (秒)', placeholder: '30', type: 'number' },
          { key: 'maxWakePerHour', label: '每小时上限', placeholder: '40', type: 'number', help: '防话痨与烧钱' },
        ],
      },
      {
        title: '空闲自主',
        hint: '角色闲着时让 AI 自己找事做。',
        fields: [
          { key: 'autonomy', label: '启用空闲自主', type: 'bool' },
          { key: 'autonomyIdleSeconds', label: '空闲判定阈值 (秒)', placeholder: '120', type: 'number', help: '连续闲满这么久才交一次自主时间' },
          { key: 'autonomyMinGapSeconds', label: '两次自主最小间隔 (秒)', placeholder: '300', type: 'number', help: '花费的主闸门，别设太小' },
          { key: 'autonomyTickSeconds', label: '忙闲检查间隔 (秒)', placeholder: '20', type: 'number' },
          { key: 'autonomyMaxPerHour', label: '每小时上限', placeholder: '6', type: 'number' },
        ],
      },
      {
        title: '受伤回应',
        hint: '挨打时要不要立刻叫醒 AI 让它反击或逃命。受伤回应会使用插话机制，即打断 AI 当前正在进行的任务',
        fields: [
          { key: 'hurtResponse', label: '启用受伤回应', type: 'bool', help: '关掉后受伤只当普通事件攒进态势，不再单独叫醒' },
          { key: 'autoCounter', label: '自动反击', type: 'bool', help: '被怪物攻击时自动切武器反击（对应 combat_mode auto）；关闭则只上报，由 AI 自己判断' },
          { key: 'hurtResponseDelaySeconds', label: '响应延迟 (秒)', placeholder: '0', type: 'number', help: '检测到受伤后等几秒再叫醒；0 = 立即。给连续挨打留一个合并窗口' },
          { key: 'hurtWakeGapSeconds', label: '同场战斗节流 (秒)', placeholder: '60', type: 'number', help: '两次受伤响应的间隔，间隔太短会反复插入对话，频繁打断 AI 正在进行的操作。同时也用来划分「同一场战斗」——挨打记录里"第几下、累计多少血"按这个间隔重新起算' },
        ],
      },
    ]

    /** 「游戏实例绑定」卡片里的连接字段（原「连接」卡片）。 */
    const CONNECTION_FIELDS = [
      { key: 'host', label: 'bridge 主机', placeholder: '127.0.0.1' },
      { key: 'port', label: 'bridge 端口', placeholder: '5555', type: 'number', help: '默认 5555，和 bridge 模组的默认值一致。双客户端时 AI 那端用 -Dbaritone.bridge.port 改了端口，这里要填同一个值' },
      { key: 'wsPort', label: '事件推送端口', placeholder: '0 = 不启用', type: 'number', help: '填 0 或不填 = damage/chat 走轮询。要用推送：MC 启动参数加 [-Dbaritone.ws.port=5559]，那这里填 5559，两边的端口需要对应（两个客户端都装 bridge，所以两端都不给默认值）' },
      { key: 'timeoutMs', label: '单次超时 (ms)', placeholder: '4000', type: 'number' },
    ]

    /**
     * 样式。`.mcw-page` / `.mcw-row` / `.mcw-rowText` / `.mcw-title` / `.mcw-desc`
     * 与 `.mcw-select` 全部取自 `dsh-thinking-language` 的 `.dshtl_*`，只改了前缀。
     */
    const CSS = `
      .mcw-page{width:100%;max-width:940px;margin:0 auto;padding:26px 30px 56px;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;height:100%;overflow-y:auto;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55}
      .mcw-hero{display:flex;flex-direction:column;gap:3px;margin-bottom:4px}
      .mcw-heroTitle{font-size:20px;font-weight:600;letter-spacing:.2px;line-height:28px}
      .mcw-heroSub{font-size:12.5px;color:var(--dsw-alias-label-secondary)}
      .mcw-heroMeta{font-size:11px;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
      .mcw-card{border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:14px 18px 8px;display:flex;flex-direction:column;gap:0}
      .mcw-cardTitle{font-size:14px;font-weight:600;line-height:22px;margin-bottom:2px}
      .mcw-group{flex-direction:column;display:flex;gap:2px}
      .mcw-groupTitle{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600;line-height:24px;margin-bottom:2px}
      .mcw-groupHint{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;margin-bottom:6px}
      .mcw-row{align-items:center;gap:12px;display:flex;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l1)}
      .mcw-row.first{border-top:none}
      .mcw-rowText{flex-direction:column;flex:1;gap:3px;min-width:0;padding-right:24px;display:flex}
      .mcw-title{color:var(--dsw-alias-label-primary);font-size:13.5px;font-weight:400;line-height:21px}
      .mcw-desc{color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:400;line-height:18px}
      .mcw-actions{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap;justify-content:flex-end}
      .mcw-pill{display:inline-flex;align-items:center;font-size:11.5px;line-height:18px;padding:2px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);white-space:nowrap}
      .mcw-pill.ok{color:var(--dsw-alias-label-success, #2e9e5b);border-color:color-mix(in srgb, var(--dsw-alias-label-success, #2e9e5b) 40%, transparent)}
      .mcw-pill.off{opacity:.7}
      .mcw-select{background:var(--dsw-alias-bg-module-platform);height:36px;font:inherit;color:var(--dsw-alias-label-primary);cursor:pointer;border:none;border-radius:10px;align-items:center;gap:12px;padding:0 14px;font-size:13.5px;line-height:22px;display:inline-flex;min-width:200px;outline:none;flex:none}
      .mcw-select:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .mcw-select:disabled{opacity:.5;cursor:default}
      .mcw-input{width:260px;flex:none;box-sizing:border-box;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);border:1px solid transparent;border-radius:10px;height:36px;padding:0 12px;font:inherit;font-size:13.5px;outline:none;transition:border-color .12s ease}
      .mcw-input:focus{border-color:var(--dsw-alias-brand-primary)}
      .mcw-input.overridden{border-color:var(--dsw-alias-brand-primary)}
      .mcw-input:disabled{opacity:.5;cursor:default}
      .mcw-bar{display:flex;gap:10px;align-items:center;padding-top:2px}
      .mcw-bar .state{font-size:12px;color:var(--dsw-alias-label-secondary)}
      .mcw-bar .state.err{color:var(--dsw-alias-label-error, #d64545)}
      .mcw-bar .state.ok{color:var(--dsw-alias-label-success, #2e9e5b)}
      .mcw-note{font-size:12px;color:var(--dsw-alias-label-tertiary);line-height:18px;padding:6px 0}
      /* 自建下拉：原生 <option> 列表由系统渲染，套不上主题，所以自己画 */
      .mcw-dd{position:relative;flex:none;min-width:200px}
      .mcw-dd-btn{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);border:none;border-radius:10px;height:36px;padding:0 14px;font:inherit;font-size:13.5px;line-height:22px;cursor:pointer;outline:none}
      .mcw-dd-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .mcw-dd-btn:disabled{opacity:.5;cursor:default}
      .mcw-dd-btn[data-open="true"]{background:var(--dsw-alias-interactive-bg-hover)}
      .mcw-dd-arrow{flex:none;font-size:10px;opacity:.6;transition:transform .12s ease}
      .mcw-dd-btn[data-open="true"] .mcw-dd-arrow{transform:rotate(180deg)}
      .mcw-dd-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:40;min-width:100%;padding:6px;background:var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base));border:1px solid var(--dsw-alias-border-l1);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:2px}
      .mcw-dd-item{background:transparent;border:none;border-radius:8px;height:32px;padding:0 12px;font:inherit;font-size:13.5px;line-height:22px;text-align:left;color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap}
      .mcw-dd-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .mcw-dd-item[data-active="true"]{color:var(--dsw-alias-brand-primary);font-weight:600}
      /* 保存提示：右下角浮层，1.8 秒后自动消失 */
      .mcw-toast{position:fixed;right:24px;bottom:24px;z-index:9999;padding:10px 16px;border-radius:10px;font-size:13px;line-height:20px;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.2);pointer-events:none}
      .mcw-toast.ok{background:var(--dsw-alias-label-success, #2e9e5b)}
      .mcw-toast.err{background:var(--dsw-alias-label-error, #d64545)}
      /* 连接状态行 */
      .mcw-link{display:flex;align-items:center;gap:10px;flex:none}
      .mcw-linkText{display:flex;align-items:center;gap:6px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .mcw-linkText .dot{flex:none;font-size:11px;line-height:1}
      .mcw-linkText .dot.ok{color:var(--dsw-alias-label-success, #2e9e5b)}
      .mcw-linkText .dot.err{color:var(--dsw-alias-label-error, #d64545)}
      .mcw-btn{background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;height:34px;padding:0 14px;font:inherit;font-size:13px;line-height:20px;cursor:pointer;outline:none;flex:none;transition:background .12s ease}
      .mcw-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
      .mcw-btn:disabled{opacity:.5;cursor:default}
      .mcw-btn.primary{background:var(--dsw-alias-state-business-primary, #3b82f6);color:#fff;border-color:transparent}
      .mcw-btn.primary:hover:not(:disabled){background:var(--dsw-alias-state-business-primary, #3b82f6);opacity:.9}
      .mcw-btn.small{height:28px;padding:0 10px;font-size:12px;border-radius:8px}
      .mcw-clients{display:flex;flex-direction:column;gap:6px;padding:4px 0 8px}
      .mcw-client{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
      .mcw-clientMain{display:flex;align-items:baseline;gap:10px;min-width:0;flex-wrap:wrap}
      .mcw-clientPort{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;font-size:13px}
      .mcw-clientName{font-size:12.5px;color:var(--dsw-alias-label-secondary)}
      .mcw-clientVer{font-size:11px;color:var(--dsw-alias-label-tertiary)}
      /* MCP 状态块：整宽（标题 + 状态），不占右侧控件位 */
      .mcw-mcpBlock{display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l1)}
      .mcw-mcpHead{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .mcw-mcpHead .name{color:var(--dsw-alias-label-primary);font-size:13.5px;line-height:22px}
      .mcw-mcpHead .dot{flex:none;font-size:11px;line-height:1}
      .mcw-mcpHead .dot.ok{color:var(--dsw-alias-label-success, #2e9e5b)}
      .mcw-mcpHead .dot.err{color:var(--dsw-alias-label-error, #d64545)}
      .mcw-mcpHead .state{color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:20px}
      .mcw-mcpWarn{color:var(--dsw-alias-label-error, #d64545);font-size:12px;line-height:18px;padding-left:2px}
      .mcw-matesHead{display:flex;align-items:center;gap:8px;padding:8px 0 4px;color:var(--dsw-alias-label-tertiary);font-size:11.5px}
      .mcw-matesCol1{width:92px;flex:none}
      .mcw-matesCol2{flex:1;min-width:120px}
      .mcw-matesCol3{flex:1;min-width:120px}
      .mcw-mateRow{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--dsw-alias-border-l1)}
      .mcw-mateRow .mcw-input{width:auto;flex:1;min-width:0;height:32px;font-size:13px}
      .mcw-matesCol1 .mcw-dd-btn{width:100%;min-width:72px;justify-content:space-between}
      .mcw-matesCol1 .mcw-dd-btn{height:32px;font-size:13px;padding:0 10px}
    `

    /** 时间戳 → HH:mm:ss（状态行用）。 */
    function fmtClock(ts) {
      if (!ts) return '—'
      const d = new Date(ts)
      if (Number.isNaN(d.getTime())) return '—'
      const pad = (n) => String(n).padStart(2, '0')
      return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    }

    /**
     * 把输入框草稿转成配置值。
     *
     * `list` 类型存的是**数组**：逗号/空格/顿号分隔，去空去重。留空 → `[]`（不是 null
     * —— 空名单是合法状态，对 `includeSenders` 来说它表示"谁说话都关注"）。
     */
    function coerce(field, raw) {
      if (field.type === 'list') {
        const parts = String(raw == null ? '' : raw).split(/[,，、;；\s]+/)
        const out = []
        for (const part of parts) {
          const name = part.trim()
          if (name && !out.includes(name)) out.push(name)
        }
        return out
      }
      if (field.type !== 'number') return raw
      if (raw === '') return null
      const n = Number(raw)
      return Number.isFinite(n) ? n : null
    }

    /** 配置值 → 输入框显示的字符串。数组用逗号拼回可编辑形式。 */
    function asText(value) {
      if (Array.isArray(value)) return value.join(', ')
      return value === undefined || value === null ? '' : String(value)
    }

    /**
     * 通用的胶囊下拉。
     *
     * 只用官方的 `primitives.Menu`（参数照 `dsh-thinking-language` 的用法：
     * `open / onClose / items / selectedId / onSelect / align / portal / anchor`）。
     * **不用原生 `<select>`** —— 它展开后的 `<option>` 列表由系统渲染，套不上主题。
     * 万一 Menu 取不到，就渲染成只读按钮而不是退回原生 select。
     *
     * `options` 是 `[{ value, label }]`，所以开关（开/关）和枚举（changed/always）共用它。
     */
    function MenuSelect(props) {
      const { value, options, onChange, disabled, placeholder } = props
      const [open, setOpen] = React.useState(false)
      const current = options.find((item) => item.value === value)
      // 🔴 Menu 的 items 字段名是 `id` 而不是 `value` —— 传错会让 onSelect 收到
      // undefined，表现就是"开/关两个选项都变成关"（2026-10-22 用户实测）。
      const items = options.map((item) => ({ id: item.value, label: item.label }))

      const anchor = h('button', {
        type: 'button',
        className: 'mcw-dd-btn',
        'data-open': open ? 'true' : 'false',
        disabled,
        onClick: () => setOpen((prev) => !prev),
      },
        h('span', null, current ? current.label : (placeholder || String(value ?? ''))),
        h('span', { className: 'mcw-dd-arrow' }, '▾'))

      if (!Menu) {
        // 组件包不可用：只显示当前值，不给假的下拉
        return h('div', { className: 'mcw-dd' }, anchor)
      }

      return h(Menu, {
        open,
        onClose: () => setOpen(false),
        items,
        selectedId: value,
        onSelect: (id) => { onChange(id); setOpen(false) },
        align: 'end',
        portal: true,
        anchor,
      })
    }

    /**
     * 会话顶部的「陪玩」tab（conversation.view）。
     * 每个会话一份配置：启用开关、客户端端口/账号、引擎开关。
     * 保存只落盘；点「重连」才会真正应用（重建该会话的运行时 + 重挂 MCP）。
     */
    function McSessionView(props) {
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const [state, setState] = React.useState(null)
      const [drafts, setDrafts] = React.useState({})
      const [fatal, setFatal] = React.useState(null)
      const [message, setMessage] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [clients, setClients] = React.useState(null)
      const [scanning, setScanning] = React.useState(false)
      const [matesDraft, setMatesDraft] = React.useState(null)

      const load = React.useCallback(async () => {
        if (!sessionId) return
        try {
          const res = await fetch('/mc-chat-watch/session?sessionId=' + encodeURIComponent(sessionId), { headers: { accept: 'application/json' } })
          if (!res.ok) throw new Error('HTTP ' + res.status)
          const data = await res.json()
          setState(data)
          setFatal(null)
        } catch (error) {
          setFatal(String(error && error.message ? error.message : error))
        }
      }, [sessionId])

      React.useEffect(() => { load() }, [load])
      React.useEffect(() => {
        const timer = setInterval(() => { load() }, 5000)
        return () => clearInterval(timer)
      }, [load])

      React.useEffect(() => {
        const id = 'mcw-settings-style'
        if (document.getElementById(id)) return undefined
        const style = document.createElement('style')
        style.id = id
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { try { style.remove() } catch { /* ignore */ } }
      }, [])

      React.useEffect(() => {
        if (!message) return undefined
        const timer = setTimeout(() => setMessage(null), 1800)
        return () => clearTimeout(timer)
      }, [message])

      const post = React.useCallback(async (url, body) => {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status))
        return data
      }, [])

      /** 保存单个键（不自动重连）。 */
      const save = React.useCallback(async (key, value) => {
        if (!sessionId) return
        try {
          await post('/mc-chat-watch/session', { sessionId, patch: { [key]: value } })
          setMessage({ kind: 'ok', text: '已保存（点「重连」生效）' })
          await load()
        } catch (error) {
          setMessage({ kind: 'err', text: '保存失败：' + String(error && error.message ? error.message : error) })
        }
      }, [sessionId, post, load])

      /** 保存队友名单（整表替换）；AI 队友必须填模型名。 */
      const saveTeammates = React.useCallback(async (next) => {
        if (!sessionId) return
        const cleaned = next
          .map((m) => ({ isAi: m.isAi === true, name: String(m.name || '').trim(), model: String(m.model || '').trim() }))
          .filter((m) => m.name !== '')
        for (const m of cleaned) {
          if (m.isAi && !m.model) {
            setMessage({ kind: 'err', text: '队友「' + m.name + '」标为 AI，模型名称必填' })
            return
          }
        }
        try {
          await post('/mc-chat-watch/session', { sessionId, patch: { teammates: cleaned } })
          setMessage({ kind: 'ok', text: '已保存（点「重连」生效）' })
          setMatesDraft(null)
          await load()
        } catch (error) {
          setMessage({ kind: 'err', text: '保存失败：' + String(error && error.message ? error.message : error) })
        }
      }, [sessionId, post, load])

      const setEnabled = React.useCallback(async (on) => {
        if (!sessionId) return
        try {
          await post('/mc-chat-watch/session', { sessionId, enabled: on })
          setMessage({ kind: 'ok', text: on ? '已启用（点「重连」生效）' : '已停用（点「重连」生效）' })
          await load()
        } catch (error) {
          setMessage({ kind: 'err', text: '保存失败：' + String(error && error.message ? error.message : error) })
        }
      }, [sessionId, post, load])

      /** 手动重连：用最新配置重建本会话的运行时与 MCP 连接。 */
      const reconnect = React.useCallback(async () => {
        if (!sessionId) return
        setBusy(true)
        try {
          await post('/mc-chat-watch/session/action', { sessionId, action: 'reconnect' })
          setMessage({ kind: 'ok', text: '已重连' })
          await load()
        } catch (error) {
          setMessage({ kind: 'err', text: '重连失败：' + String(error && error.message ? error.message : error) })
        } finally {
          setBusy(false)
        }
      }, [sessionId, post, load])

      const scan = React.useCallback(async () => {
        setScanning(true)
        try {
          const data = await post('/mc-chat-watch/scan-clients', {})
          setClients(Array.isArray(data.clients) ? data.clients : [])
          setMessage({ kind: 'ok', text: '扫描完成' })
        } catch (error) {
          setMessage({ kind: 'err', text: '扫描失败：' + String(error && error.message ? error.message : error) })
        } finally {
          setScanning(false)
        }
      }, [post])

      if (!sessionId) return h('div', { className: 'mcw-page' }, h('div', { className: 'mcw-note' }, '没有会话 ID'))
      if (fatal) {
        return h('div', { className: 'mcw-page' },
          h('div', { className: 'mcw-note' }, '读不到本会话的陪玩配置：' + fatal))
      }
      if (state === null) return h('div', { className: 'mcw-page' }, h('div', { className: 'mcw-note' }, '正在读取配置…'))

      const cfg = state.config || {}
      const raw = state.raw || {}
      const runtime = state.runtime || {}
      const link = runtime.link || null

      const renderControl = (field) => {
        const saved = cfg[field.key]
        const overridden = Object.prototype.hasOwnProperty.call(raw, field.key)

        if (field.type === 'link') {
          const online = Boolean(link && link.ok)
          let detail = runtime.running ? '运行时已启动，但还没连上过' : '本会话未启动（点「重连」）'
          if (online) detail = '已连接 · 最后响应 ' + fmtClock(link.lastOkAt)
          else if (link && link.lastErrorAt) detail = '未连接 · ' + String(link.lastError || '').slice(0, 60)
          return h('div', { className: 'mcw-link' },
            h('div', { className: 'mcw-linkText' },
              h('span', { className: online ? 'dot ok' : 'dot err' }, '●'),
              h('span', null, detail)),
            h('button', { type: 'button', className: 'mcw-btn', disabled: busy, onClick: reconnect }, busy ? '重连中…' : '重连'))
        }

        if (field.type === 'mcp') {
          const mounted = Boolean(runtime.mcpMounted)
          const alive = Boolean(runtime.agentAlive)
          let detail = mounted ? '已挂载（本会话独占）' : (alive ? '未挂载（点「重连」）' : '会话未打开')
          return h('div', { className: 'mcw-mcpBlock' },
            h('div', { className: 'mcw-mcpHead' },
              h('span', { className: 'name' }, 'MCP → bridge（本会话独立进程）'),
              h('span', { className: 'dot ' + (mounted ? 'ok' : 'err') }, '●'),
              h('span', { className: 'state' }, detail)))
        }

        if (field.type === 'bool') {
          const on = saved === true || saved === 'true'
          return h(MenuSelect, {
            value: on ? 'on' : 'off',
            options: [{ value: 'on', label: '开' }, { value: 'off', label: '关' }],
            onChange: (next) => save(field.key, next === 'on'),
          })
        }

        if (field.type === 'enum') {
          const options = Array.isArray(field.options) ? field.options : []
          return h(MenuSelect, {
            value: saved === undefined || saved === null ? '' : String(saved),
            options,
            placeholder: '未设置',
            onChange: (next) => save(field.key, next),
          })
        }

        const draft = Object.prototype.hasOwnProperty.call(drafts, field.key) ? drafts[field.key] : asText(saved)
        return h('input', {
          className: overridden ? 'mcw-input overridden' : 'mcw-input',
          type: field.type === 'number' ? 'number' : 'text',
          value: draft,
          placeholder: field.placeholder || '',
          onChange: (e) => setDrafts((prev) => ({ ...prev, [field.key]: e.target.value })),
          onBlur: (e) => {
            const next = coerce(field, e.target.value)
            const clearDraft = () => setDrafts((prev) => {
              const copy = { ...prev }
              delete copy[field.key]
              return copy
            })
            if (asText(next) === asText(saved)) { clearDraft(); return }
            save(field.key, next)
            clearDraft()
          },
          onKeyDown: (e) => { if (e.key === 'Enter') e.target.blur() },
        })
      }

      const renderRow = (field, isFirst) => h('div', { className: isFirst ? 'mcw-row first' : 'mcw-row', key: field.key },
        h('div', { className: 'mcw-rowText' },
          h('div', { className: 'mcw-title' }, field.label),
          field.help ? h('div', { className: 'mcw-desc' }, field.help) : null),
        renderControl(field))

      const renderGroup = (group) => {
        const fields = group.fields.filter((f) => f.key !== 'sessionId' && f.key !== 'enabled' && f.key !== '__link' && f.key !== '__mcp')
        if (fields.length === 0) return null
        return h('div', { className: 'mcw-card', key: group.title },
          h('div', { className: 'mcw-cardTitle' }, group.title),
          group.hint ? h('div', { className: 'mcw-groupHint' }, group.hint) : null,
          fields.map((field, index) => {
            if (field.type === 'mcp') return h(React.Fragment, { key: field.key }, renderControl(field))
            return h('div', { className: index === 0 ? 'mcw-row first' : 'mcw-row', key: field.key },
              h('div', { className: 'mcw-rowText' },
                h('div', { className: 'mcw-title' }, field.label),
                field.help ? h('div', { className: 'mcw-desc' }, field.help) : null),
              renderControl(field))
          }))
      }

      const enabled = Boolean(state.enabled)
      const mates = matesDraft !== null ? matesDraft : (Array.isArray(cfg.teammates) ? cfg.teammates : [])
      const mcpMounted = Boolean(runtime.mcpMounted)
      const linkOk = Boolean(link && link.ok)

      return h(React.Fragment, null,
        h('div', { className: 'mcw-page' },
          h('div', { className: 'mcw-hero' },
            h('div', { className: 'mcw-heroTitle' }, 'MC 陪玩'),
            h('div', { className: 'mcw-heroSub' }, '每个会话单独配置，独占一个客户端'),
            h('div', { className: 'mcw-heroMeta' }, '会话 ' + sessionId)),

          h('div', { className: 'mcw-card' },
            h('div', { className: 'mcw-cardTitle' }, '游戏实例绑定'),
            h('div', { className: 'mcw-groupHint' }, '每个会话单独配置，独占一个客户端。'),
            h('div', { className: 'mcw-row first' },
              h('div', { className: 'mcw-rowText' },
                h('div', { className: 'mcw-title' }, '启用 MC 陪玩'),
                h('div', { className: 'mcw-desc' }, '启用后点「重连」才会启动本会话的监听与工具')),
              h('button', {
                type: 'button',
                className: enabled ? 'mcw-btn' : 'mcw-btn primary',
                onClick: () => setEnabled(!enabled),
              }, enabled ? '已启用 · 点此停用' : '已停用 · 点此启用')),
            h('div', { className: 'mcw-row' },
              h('div', { className: 'mcw-rowText' },
                h('div', { className: 'mcw-title' }, '连接状态'),
                h('div', { className: 'mcw-desc' }, runtime.running
                  ? (linkOk ? '运行时运行中，bridge 已连接' : '运行时运行中，bridge 未连接')
                  : '本会话运行时未运行')),
              h('div', { className: 'mcw-actions' },
                h('span', { className: 'mcw-pill ' + (runtime.running ? 'ok' : 'off') }, runtime.running ? '运行中' : '未运行'),
                h('span', { className: 'mcw-pill ' + (mcpMounted ? 'ok' : 'off') }, mcpMounted ? 'MCP 已挂载' : 'MCP 未挂载'),
                h('button', { type: 'button', className: 'mcw-btn primary', disabled: busy, onClick: reconnect }, busy ? '重连中…' : '重连'))),
            h('div', { className: 'mcw-row' },
              h('div', { className: 'mcw-rowText' },
                h('div', { className: 'mcw-title' }, '发现客户端'),
                h('div', { className: 'mcw-desc' }, '扫描本机 5556–5565 的 bridge')),
              h('button', { type: 'button', className: 'mcw-btn', disabled: scanning, onClick: scan }, scanning ? '扫描中…' : '扫描在线客户端')),
            clients && clients.length
              ? h('div', { className: 'mcw-clients' }, clients.map((c) => h('div', { className: 'mcw-client', key: c.port },
                  h('div', { className: 'mcw-clientMain' },
                    h('span', { className: 'mcw-clientPort' }, ':' + c.port),
                    h('span', { className: 'mcw-clientName' }, c.player || '未命名'),
                    h('span', { className: 'mcw-clientVer' }, c.version || '')),
                  h('button', { type: 'button', className: 'mcw-btn small', onClick: () => save('port', c.port) }, '用这个端口'))))
              : (clients && clients.length === 0 ? h('div', { className: 'mcw-note' }, '5556–5565 没有发现在线客户端') : null),
            ...CONNECTION_FIELDS.map((field) => renderRow(field, false))),

          h('div', { className: 'mcw-card' },
            h('div', { className: 'mcw-cardTitle' }, '队友'),
            h('div', { className: 'mcw-groupHint' }, '除账号卡片里的玩家（老大）外，这里配置过的发送者消息才会被接收；匹配不上的消息会被丢弃。AI 队友必须填模型名。'),
            mates.length > 0 ? h('div', { className: 'mcw-matesHead' },
              h('span', { className: 'mcw-matesCol1' }, '是否 AI'),
              h('span', { className: 'mcw-matesCol2' }, '游戏内昵称'),
              h('span', { className: 'mcw-matesCol3' }, '模型名称')) : null,
            mates.map((mate, index) => h('div', { className: 'mcw-mateRow', key: index },
              h('div', { className: 'mcw-matesCol1' },
                h(MenuSelect, {
                  value: mate.isAi ? 'ai' : 'human',
                  options: [{ value: 'ai', label: '是' }, { value: 'human', label: '否' }],
                  onChange: (next) => { const updated = mates.map((m, i) => i === index ? { ...m, isAi: next === 'ai' } : m); setMatesDraft(updated); void saveTeammates(updated) },
                })),
              h('input', {
                className: 'mcw-input mcw-matesCol2',
                value: mate.name,
                placeholder: '游戏内昵称',
                onChange: (e) => { const updated = mates.map((m, i) => i === index ? { ...m, name: e.target.value } : m); setMatesDraft(updated) },
                onBlur: () => { void saveTeammates(mates) },
              }),
              h('input', {
                className: 'mcw-input mcw-matesCol3',
                value: mate.model,
                placeholder: mate.isAi ? '必填，如 claude-sonnet-4' : '可留空',
                disabled: !mate.isAi,
                onChange: (e) => { const updated = mates.map((m, i) => i === index ? { ...m, model: e.target.value } : m); setMatesDraft(updated) },
                onBlur: () => { void saveTeammates(mates) },
              }),
              h('button', { type: 'button', className: 'mcw-btn small', onClick: () => { const updated = mates.filter((_, i) => i !== index); setMatesDraft(updated); void saveTeammates(updated) } }, '删除'))),
            h('div', { className: 'mcw-row first' },
              h('button', { type: 'button', className: 'mcw-btn', onClick: () => { setMatesDraft([...mates, { isAi: true, name: '', model: '' }]) } }, '+ 添加队友'))),

          ...GROUPS.map(renderGroup),

          h('div', { className: 'mcw-bar' },
            h('span', { className: 'state' }, '保存只落盘；点「重连」生效'))),
        message ? h('div', { className: 'mcw-toast ' + message.kind }, message.text) : null)
    }

    exports.name = 'dsh-mc-chat-watch'

    /**
     * 只向会话顶部的 conversation.view 槽注册「陪玩」标签页
     * （与「多模型」「记忆」插件同款）。
     */
    exports.inject = ['slots']

    function apply(ctx) {
      const slots = ctx && ctx.slots
      if (!slots || typeof slots.inject !== 'function') return
      slots.inject('conversation.view', () => slots.register(
        { name: 'conversation.view', id: 'mc-companion', order: 60, label: () => '陪玩' },
        McSessionView))
    }

    exports.apply = apply
    return module.exports
  },
})
