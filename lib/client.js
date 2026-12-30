(function () {
  var MODULE_ID = 'dsh-subagent-reasoning-control'
  var API = '/api/subagent-reasoning-control'
  var EFFORTS = [
    { id: 'low', label: '低 · low', desc: '更快、更省，适合简单任务' },
    { id: 'medium', label: '中 · medium', desc: '速度与质量的平衡' },
    { id: 'high', label: '高 · high', desc: '更深入推演，适合复杂任务' },
    { id: 'max', label: '最高 · max', desc: '最充分的推理，耗时与消耗最高' },
  ]

  async function request(patch) {
    var init = { method: patch === undefined ? 'GET' : 'POST', credentials: 'same-origin' }
    if (patch !== undefined) {
      init.headers = { 'content-type': 'application/json' }
      init.body = JSON.stringify(patch)
    }
    var response = await fetch(API, init)
    var payload
    try {
      payload = await response.json()
    } catch (_) {
      throw new Error('HTTP ' + response.status)
    }
    if (!response.ok || !payload || payload.ok !== true) {
      throw new Error(payload && payload.error ? payload.error : 'HTTP ' + response.status)
    }
    return payload.value
  }

  function modelText(model) {
    if (!model || typeof model !== 'object') return ''
    return String(model.provider || '?') + ' / ' + String(model.model || '?')
  }

  function SubagentReasoningSettings() {
    var React = getReact()
    var h = React.createElement
    var _a = React.useState(null)
    var snapshot = _a[0]
    var setSnapshot = _a[1]
    var _b = React.useState(true)
    var loading = _b[0]
    var setLoading = _b[1]
    var _c = React.useState(false)
    var busy = _c[0]
    var setBusy = _c[1]
    var _d = React.useState(null)
    var error = _d[0]
    var setError = _d[1]
    var mounted = React.useRef(true)

    var refresh = React.useCallback(function () {
      setLoading(true)
      request().then(function (next) {
        if (!mounted.current) return
        setSnapshot(next)
        setError(null)
      }).catch(function (err) {
        if (mounted.current) setError(err instanceof Error ? err.message : String(err))
      }).finally(function () {
        if (mounted.current) setLoading(false)
      })
    }, [])

    React.useEffect(function () {
      mounted.current = true
      refresh()
      return function () { mounted.current = false }
    }, [refresh])

    function apply(patch) {
      if (busy) return
      setBusy(true)
      setError(null)
      request(patch).then(function (next) {
        if (!mounted.current) return
        setSnapshot(next)
      }).catch(function (err) {
        if (!mounted.current) return
        setError(err instanceof Error ? err.message : String(err))
        request().then(function (next) {
          if (mounted.current) setSnapshot(next)
        }).catch(function () {})
      }).finally(function () {
        if (mounted.current) setBusy(false)
      })
    }

    var css = {
      root: {
        display: 'flex', flexDirection: 'column', gap: '14px', width: '100%', maxWidth: '780px',
        color: 'inherit', fontSize: '14px', lineHeight: 1.6,
      },
      heading: { margin: 0, fontSize: '20px', fontWeight: 650, lineHeight: 1.35 },
      subtitle: { margin: '4px 0 0', opacity: 0.68, fontSize: '13px' },
      card: {
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,.28))',
        borderRadius: '12px', padding: '18px',
        background: 'var(--dsh-bg-secondary, rgba(128,128,128,.06))',
      },
      row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '18px' },
      rowTitle: { fontWeight: 600, fontSize: '15px' },
      rowDesc: { marginTop: '3px', opacity: 0.68, fontSize: '12.5px' },
      divider: { height: '1px', margin: '16px 0', background: 'var(--dsh-border-color, rgba(128,128,128,.22))' },
      select: {
        minWidth: '170px', padding: '7px 10px', borderRadius: '8px', fontSize: '14px',
        color: 'inherit', background: 'var(--dsh-bg-primary, rgba(0,0,0,.12))',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,.35))', outline: 'none',
      },
      note: {
        padding: '10px 12px', borderRadius: '8px', fontSize: '12.5px', lineHeight: 1.65,
        background: 'rgba(128,128,128,.10)', border: '1px solid rgba(128,128,128,.18)',
      },
      warn: {
        padding: '10px 12px', borderRadius: '8px', fontSize: '12.5px', lineHeight: 1.65,
        background: 'rgba(210,150,40,.12)', border: '1px solid rgba(210,150,40,.32)',
      },
      error: {
        padding: '10px 12px', borderRadius: '8px', fontSize: '13px', lineHeight: 1.5,
        background: 'rgba(220,70,70,.12)', border: '1px solid rgba(220,70,70,.35)',
      },
      foot: { margin: 0, opacity: 0.62, fontSize: '12px', lineHeight: 1.65 },
      code: {
        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: '12px',
        padding: '1px 5px', borderRadius: '5px', background: 'rgba(128,128,128,.14)',
      },
      pill: {
        display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '2px 9px',
        borderRadius: '999px', fontSize: '12px',
      },
    }

    if (loading && snapshot === null) {
      return h('section', { style: css.root, 'data-testid': 'subagent-reasoning-control' },
        h('h2', { style: css.heading }, '子智能体推理'),
        h('div', { style: css.note }, error ? '读取配置失败：' + error : '正在读取子智能体配置…'),
        h('button', { type: 'button', onClick: refresh, style: { alignSelf: 'flex-start', padding: '6px 12px', borderRadius: '8px', color: 'inherit', border: '1px solid rgba(128,128,128,.35)', background: 'transparent', cursor: 'pointer' } }, '重试'),
      )
    }

    var enabled = Boolean(snapshot && snapshot.enabled)
    var effort = snapshot && snapshot.effort ? snapshot.effort : 'medium'
    var targets = snapshot && Array.isArray(snapshot.targets) ? snapshot.targets : []
    var model = snapshot && snapshot.modelSelection ? snapshot.modelSelection : {}
    var currentMeta = EFFORTS.find(function (item) { return item.id === effort }) || EFFORTS[1]
    var suppressed = enabled && model.suppressedDefaultModel ? model.suppressedDefaultModel : null
    var presentTargets = targets.filter(function (target) { return target.present })

    var toggle = h('button', {
      type: 'button', role: 'switch', 'aria-checked': enabled,
      'aria-label': '启用子智能体推理强度控制', disabled: busy || snapshot === null,
      'data-testid': 'subagent-reasoning-toggle',
      onClick: function () { apply({ enabled: !enabled }) },
      style: {
        position: 'relative', width: '46px', height: '26px', padding: 0, flex: '0 0 auto',
        borderRadius: '999px', border: 'none', cursor: busy ? 'wait' : 'pointer',
        background: enabled ? '#3b76f6' : 'rgba(128,128,128,.42)',
        transition: 'background .16s ease', opacity: busy ? 0.6 : 1,
      },
    }, h('span', {
      'aria-hidden': true,
      style: {
        position: 'absolute', top: '4px', left: '4px', width: '18px', height: '18px',
        borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.28)',
        transform: enabled ? 'translateX(20px)' : 'translateX(0)', transition: 'transform .16s ease',
      },
    }))

    var select = h('select', {
      'aria-label': '子智能体默认推理强度', value: effort, disabled: busy || snapshot === null,
      'data-testid': 'subagent-reasoning-select',
      onChange: function (event) { apply({ effort: event.target.value }) },
      style: css.select,
    }, EFFORTS.map(function (item) {
      return h('option', { key: item.id, value: item.id }, item.label)
    }))

    var status = h('span', {
      style: Object.assign({}, css.pill, {
        background: enabled ? 'rgba(59,118,246,.16)' : 'rgba(128,128,128,.16)',
      }),
    }, enabled ? '已启用 · 默认 ' + currentMeta.label : '未启用 · 沿用 DSH 配置')

    var notes = []
    if (!enabled && model.defaultModel) {
      notes.push(h('div', { key: 'off-model', style: css.note },
        '检测到子智能体默认模型 ', h('code', { style: css.code }, modelText(model.defaultModel)),
        '。启用本开关时会临时停用它，让子任务继承父会话路由，否则官方逻辑会忽略这里设置的推理强度；关闭开关时自动恢复。',
      ))
    }
    if (suppressed) {
      notes.push(h('div', { key: 'suppressed', style: css.note },
        '已暂时停用原默认模型 ', h('code', { style: css.code }, modelText(suppressed)),
        '；当前未显式指定路由的子任务继承父会话模型，并使用上面的默认推理强度。关闭开关会恢复原默认模型。',
      ))
    }
    if (enabled && model.defaultModel) {
      notes.push(h('div', { key: 'override-warning', style: css.warn },
        '检测到另一个子智能体默认模型 ', h('code', { style: css.code }, modelText(model.defaultModel)),
        '。官方逻辑会优先使用它并忽略本页强度；请先到对应设置关闭该默认模型，或关闭再重新开启本开关。',
      ))
    }
    if (presentTargets.length > 0) {
      notes.push(h('div', { key: 'targets', style: css.note },
        '已写入配置：', presentTargets.map(function (target, index) {
          return h('span', { key: target.id },
            index > 0 ? '　' : '',
            target.label, ' = ', h('code', { style: css.code }, target.reasoningEffort || '未设置'),
          )
        }),
      ))
    } else {
      notes.push(h('div', { key: 'no-targets', style: css.error },
        '未检测到可配置的子智能体工具（tool-subagent / tool-subagent-fork）。请确认相关子智能体插件已启用。',
      ))
    }

    return h('section', { style: css.root, 'aria-label': '子智能体推理设置', 'data-testid': 'subagent-reasoning-control' },
      h('div', null,
        h('h2', { style: css.heading }, '子智能体推理'),
        h('p', { style: css.subtitle }, '为子任务设置默认推理强度。未被单独指定模型路由的子任务，会继承父会话的模型并使用这里选择的档位。'),
      ),
      error ? h('div', { role: 'alert', style: css.error }, '操作失败：' + error) : null,
      h('div', { style: css.card },
        h('div', { style: css.row },
          h('div', null,
            h('div', { style: css.rowTitle }, '启用推理强度控制'),
            h('div', { style: css.rowDesc }, '关闭时保留 DSH 原有配置；开启后同步应用到普通子智能体和 fork 子智能体。'),
          ),
          toggle,
        ),
        h('div', { style: css.divider }),
        h('div', { style: css.row },
          h('div', null,
            h('div', { style: css.rowTitle }, '默认推理强度'),
            h('div', { style: css.rowDesc }, currentMeta.desc, enabled ? '' : '（开关关闭时仅作为下次开启的预设）'),
          ),
          select,
        ),
        h('div', { style: { marginTop: '14px' } }, status),
      ),
      notes,
      h('p', { style: css.foot },
        '作用范围：仅影响调用时未显式传入 provider / model 路由的子任务；若某次调用显式指定了模型路由，按该调用自己的推理强度或供应商默认值执行。',
        h('br'),
        '关闭开关时按开启前的快照还原配置，不会把原值改成固定档位。实际可选档位取决于当前模型供应商的能力。',
      ),
    )
  }

  var reactRuntime = null
  function getReact() {
    return reactRuntime
  }

  window.__ModuleLoader__.load({
    id: MODULE_ID,
    factory: function (require) {
      reactRuntime = require('react')
      return {
        inject: ['slots'],
        apply: function (ctx) {
          var dispose = ctx.slots.inject('settings.section', function () {
            return ctx.slots.register({
              name: 'settings.section',
              id: MODULE_ID,
              order: 90,
              label: function () { return '子智能体推理' },
            }, SubagentReasoningSettings)
          })
          return function () {
            if (typeof dispose === 'function') dispose()
          }
        },
      }
    },
  })
})()
