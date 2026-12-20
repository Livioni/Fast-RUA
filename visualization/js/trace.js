import { $, at, esc, fmt, icon, media, pad, raw, time, clock, dataset } from './common.js'

function python(code) {
  return String(code)
    .split(
      /(#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\brobot\.\w+|\b(?:print|for|in|def|if|else|return|assert|import|from|None|True|False|while|break)\b|\b\d+(?:\.\d+)?\b)/g,
    )
    .map((token, i) => {
      if (i % 2 === 0) return esc(token)
      const cls = token.startsWith('#')
        ? 'comment'
        : /^['"]/.test(token)
          ? 'str'
          : token.startsWith('robot.')
            ? 'fn'
            : 'kw'
      return `<span class="${cls}">${esc(token)}</span>`
    })
    .join('')
}
function code(tool) {
  const args = tool.input.arguments
  try {
    const data = typeof args === 'string' ? JSON.parse(args) : args
    return data.code ? python(data.code) : raw(data)
  } catch {
    return raw(args)
  }
}
const cameras = { over_shoulder: '外部视角', wrist: '腕部视角' }
export function images(ep, list) {
  return `<div class="images">${list
    .map(
      (p) => `<button data-image="${esc(media(ep, p.file))}">
    <img loading="lazy" src="${esc(media(ep, p.file))}" alt="${esc(p.file)}">
    <small>${p.number ? '#' + p.number + ' · ' : ''}${esc(cameras[p.camera] || p.camera)}</small></button>`,
    )
    .join('')}</div>`
}
const block = (title, obj) => `<details><summary>${esc(title)}</summary><pre>${raw(obj)}</pre></details>`
function robotCall(ep, call, i) {
  const input = call.input
  const output = call.output
  const measure = call.events.find((e) => e.kind === 'measure')
  const motion = call.events.find((e) => e.kind === 'fr3_execution')
  const tracking = motion?.result?.tracking
  const details = call.events.filter((e) => !['robot_call', 'robot_result', 'robot_call_timing'].includes(e.kind))
  const mm = (position) => position.map((v) => fmt(v * 1000, 1)).join(' / ') + ' mm'
  const note = measure
    ? (measure.found ? '已定位 ' : '未找到 ') +
      esc(measure.target) +
      (measure.center ? '<br>中心 XYZ　' + mm(measure.center) : '')
    : tracking
      ? '位移 ' +
        fmt(tracking.moved_mm) +
        ' mm · 误差 ' +
        fmt(tracking.error_mm) +
        ' mm' +
        (motion.target ? '<br>目标 XYZ　' + mm(motion.target.slice(0, 3).map((row) => row[3])) : '') +
        (tracking.measured_pose ? '<br>实测 XYZ　' + mm(tracking.measured_pose.slice(0, 3)) : '')
      : motion
        ? esc(motion.command)
        : ''
  return `<div class="robot ${call.lane}" data-robot="${i}">
      ${at(time(input), `<span class="dot"></span>robot.${esc(input.name)}<small>${fmt(call.end - time(input), 3)}s</small>`)}
      ${note ? `<div class="note">${note}</div>` : ''}
      <details><summary>参数与返回${output ? '' : ' · 未记录返回'}</summary>
        <pre>${raw(input.params || { args: input.args, kwargs: input.kwargs })}</pre>
        ${output ? `<pre>${raw(output.result)}</pre>` : ''}
        ${details.map((e) => block(e.kind, e)).join('')}
      </details>
      ${call.images?.length ? images(ep, call.images) : ''}
    </div>`
}
function section(lane, k, title, meta, t, body) {
  return `<section class="part ${lane}">
    ${at(t, `<span class="symbol">${icon(k)}</span><b>${title}</b><small>${meta}</small>`, 'parthead')}
    <div class="content">${body}</div>
  </section>`
}

function roundHTML(ep, r) {
  const text = r.reply?.reasoning
  const usage = r.reply?.usage
  const meta = fmt(r.replyAt - r.start) + 's' + (usage?.reasoning ? ' · ' + usage.reasoning + ' tokens' : '')
  let html = section(
    'reason',
    'brain',
    '模型推理 <em>CoT</em>',
    meta,
    r.start,
    (text
      ? `<div class="thinking"></div><button class="link reveal"></button>`
      : '<span class="muted">此轮未记录推理内容</span>') + (r.reply?.text ? `<pre>${esc(r.reply.text)}</pre>` : ''),
  )

  for (const tool of r.tools) {
    const start = time(tool.input)
    html += section(
      'tool',
      'code',
      '工具调用 <em>' + esc(tool.input.name) + '</em>',
      fmt(start) + 's',
      start,
      `<pre class="code">${code(tool)}</pre>`,
    )
    if (tool.robots.length) {
      const cell = r.cells[r.tools.indexOf(tool)]
      const steps = cell ? 'Step ' + cell.step_before + ' → ' + cell.step_after + ' · ' : ''
      html += section(
        'action',
        'cube',
        '机器人执行',
        esc(steps) + tool.robots.length + ' 次调用',
        time(tool.robots[0].input),
        tool.robots.map((c) => robotCall(ep, c, r.calls.indexOf(c))).join(''),
      )
    }
    if (tool.output)
      html += section(
        'vision',
        'result',
        '工具返回',
        fmt(time(tool.output) - start, 3) + 's',
        time(tool.output),
        `<pre class="output">${raw(tool.output.result)}</pre>`,
      )
  }
  if (r.cells.length)
    html += r.cells
      .map((c) => block(`Cell ${c.cell} · Step ${c.step_before} → ${c.step_after} · ${fmt(c.seconds, 3)}s`, c))
      .join('')
  if (r.frames.length)
    html += `<details><summary>原始相机帧 · ${r.frames.length}</summary>${images(ep, r.frames)}</details>`
  for (const e of r.events.filter((e) => ['error', 'operator_stop', 'finish'].includes(e.kind))) {
    html += section(
      e.kind === 'finish' ? 'vision' : 'error',
      'flag',
      { error: '执行异常', operator_stop: '人工中断', finish: '模型报告完成' }[e.kind],
      fmt(time(e)) + 's',
      time(e),
      `<pre>${raw(e.traceback || e.summary || e.kind)}</pre>`,
    )
  }
  return html
}

export function trace(ep) {
  let shown,
    revealed = false,
    active,
    following = true,
    length = -1
  const steps = $('steps')
  const follow = (value) => {
    following = value
    $('follow').setAttribute('aria-pressed', value)
    active = null
  }
  follow(true)
  $('follow').onclick = () => follow(!following)
  steps.onwheel = steps.ontouchstart = () => follow(false)
  $('turn').hidden = $('follow').hidden = !ep.rounds.length
  if (!ep.rounds.length) {
    steps.innerHTML = '<div class="empty">未进入模型推理回合</div>' + ep.startup.map((e) => block(e.kind, e)).join('')
  }
  function render(t, r, playing) {
    if (!r) return
    if (shown !== r) {
      shown = r
      active = null
      revealed = false
      length = -1
      steps.innerHTML = roundHTML(ep, r)
      steps.scrollTop = 0
      const btn = steps.querySelector('.reveal')
      if (btn)
        btn.onclick = () => {
          revealed = !revealed
          length = -1
          updateThought(lastTime, r, lastPlaying)
        }
    }
    lastTime = t
    lastPlaying = playing
    updateThought(t, r, playing)
    const i = r.calls.findIndex((c) => time(c.input) <= t && t < c.end)
    const target =
      i >= 0
        ? steps.querySelector(`[data-robot="${i}"]`)
        : Array.from(steps.querySelectorAll('.part'))
            .filter((el) => Number(el.firstElementChild.dataset.seek) <= t)
            .at(-1) || steps.firstElementChild
    if (target && active !== target) {
      steps.querySelector('.active')?.classList.remove('active')
      active = target
      active.classList.add('active')
      if (following && t >= r.start) {
        const rect = target.getBoundingClientRect(),
          view = steps.getBoundingClientRect()
        if (rect.top < view.top || rect.bottom > view.bottom - 12) steps.scrollTop += rect.top - view.top - 14
      }
    }
  }
  let lastTime = 0,
    lastPlaying = false
  function updateThought(t, r, playing) {
    const text = r.reply?.reasoning
    if (!text) return
    const fraction = (t - r.start) / Math.max(0.001, r.replyAt - r.start)
    const simulate = !revealed && playing && fraction < 1
    const size = simulate ? Math.max(0, Math.floor(text.length * fraction)) : text.length
    if (size === length) return
    length = size
    const content = steps.querySelector('.thinking')
    content.textContent = text.slice(0, size)
    content.classList.toggle('stream', simulate)
    content.classList.toggle('open', revealed)
    if (simulate && following) content.scrollTop = content.scrollHeight
    const more = steps.querySelector('.reveal')
    more.hidden = !simulate && !revealed && content.scrollHeight <= content.clientHeight
    more.textContent = revealed ? '收起全文' : simulate ? '模拟流式 · 显示全文' : '展开全文'
  }
  return render
}

export function historyView(ep) {
  const recap = ep.result.finish?.summary || ep.result.failure || ep.result.errors?.join('\n')
  $('history').innerHTML =
    `<div class="summary"><b>任务指令</b><p>${esc(ep.instruction)}</p>
    ${recap ? `<pre>${esc(recap)}</pre>` : ''}
    <small>独立验证 · ${ep.success == null ? '未记录' : ep.success ? '成功' : '失败'}</small></div>
    <details><summary>启动与初始观测</summary>${images(
      ep,
      ep.observations.filter((p) => !p.turn),
    )}
    ${ep.startup.map((e) => block(e.kind, e)).join('')}</details>` +
    ep.rounds
      .map(
        (
          r,
        ) => `<details id="hist${r.n}"><summary>第 ${pad(r.n)} 轮　${clock(r.start)}　${r.calls.length} 次机器人调用</summary>
      ${at(r.start, '跳转到此轮', 'link')}${r.events.map((e) => block(e.kind + (e.name ? ' · ' + e.name : ''), e)).join('')}</details>`,
      )
      .join('')
}

// A fixed-height viewport keeps the long, searchable event list cheap to scroll.
// The selected JSON record expands separately so its height never shifts rows.
export function logView(ep) {
  $('logs').innerHTML = `<div class="row">
    <select id="source" aria-label="日志文件"></select><input type="search" id="searchLogs" placeholder="${dataset ? '搜索脱敏日志' : '搜索原始日志'}" aria-label="搜索日志">
    <span id="hits"></span></div>
    <div id="logList"><div id="logRows"></div></div><div id="item"></div>`
  const sources = {
    'events.jsonl': ep.events,
    'states.jsonl': ep.states,
    'cells.jsonl': ep.cells,
    'terminal.log': ep.terminal.split('\n'),
    'transcript.json': ep.transcript,
    'result.json': Object.keys(ep.result).length ? [ep.result] : [],
    'video.json': Object.keys(ep.metadata).length ? [ep.metadata] : [],
    'prompt.md': ep.prompt ? [ep.prompt] : [],
    'worker.err': ep.worker ? [ep.worker] : [],
  }
  $('source').innerHTML = Object.keys(sources)
    .map((n) => `<option>${n}</option>`)
    .join('')
  const height = 34
  let filtered, selected
  function paint() {
    const first = Math.max(0, Math.floor($('logList').scrollTop / height) - 2)
    $('logRows').innerHTML = filtered
      .slice(first, first + 14)
      .map((entry, j) => {
        const e = entry.value
        const title =
          typeof e === 'string' ? e : (e.kind || e.role || '') + ' ' + (e.name || '') + ' ' + JSON.stringify(e)
        return `<button style="top:${(first + j) * height}px" data-row="${first + j}" aria-pressed="${first + j === selected}">
        <small>#${entry.i + 1} ${e?.video_s != null ? fmt(time(e)) + 's' : ''}</small><span>${esc(title.slice(0, 200))}</span></button>`
      })
      .join('')
  }
  function select(i) {
    selected = i
    const e = filtered[i]?.value
    $('item').innerHTML =
      e === undefined
        ? '<p>没有匹配记录</p>'
        : (e?.video_s != null ? at(time(e), '定位到 ' + fmt(time(e), 3) + 's', 'link') : '') + `<pre>${raw(e)}</pre>`
    paint()
  }
  function search() {
    const query = $('searchLogs').value.trim().toLowerCase()
    filtered = sources[$('source').value]
      .map((value, i) => ({ value, i }))
      .filter((e) => !query || JSON.stringify(e.value).toLowerCase().includes(query))
    $('hits').textContent = filtered.length + ' 条'
    $('logList').scrollTop = 0
    $('logRows').style.height = filtered.length * height + 'px'
    select(0)
  }
  $('source').onchange = $('searchLogs').oninput = search
  $('logList').onscroll = paint
  $('logRows').onclick = (e) => {
    const btn = e.target.closest('button')
    if (btn) select(Number(btn.dataset.row))
  }
  search()
}
