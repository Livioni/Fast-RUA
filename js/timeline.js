import { $, esc, time, pad, fmt, clock } from './common.js'

export const lanes = { reason: '推理', tool: '工具', vision: '感知', action: '执行' }
const perception = ['look', 'measure', 'find', 'to_world', 'camera', 'things']
const movement = ['goto', 'gripper', 'wait']

export function structure(ep) {
  const byTurn = new Map()
  ep.intervals = []
  ep.actions = []
  ep.events.forEach((e, idx) => {
    if (!byTurn.has(e.turn)) byTurn.set(e.turn, { n: e.turn, events: [], calls: [], tools: [] })
    const turn = byTurn.get(e.turn)
    turn.events.push(e)
    if (e.kind === 'tool_call') turn.tools.push({ input: e, robots: [] })
    const tool = turn.tools.find((t) => t.input.call_id === e.call_id)
    if (!tool) return
    if (e.kind === 'tool_result') tool.output = e
    if (e.kind === 'robot_call') {
      const call = {
        input: e,
        events: [],
        lane: perception.includes(e.name) ? 'vision' : movement.includes(e.name) ? 'action' : 'tool',
      }
      tool.robots.push(call)
      turn.calls.push(call)
    }
    const call = tool.robots.at(-1)
    if (!call || call.timing) return
    call.events.push(e)
    if (e.kind === 'robot_call_timing') call.timing = e
    if (e.kind === 'robot_result') {
      call.output = e
      call.images = ep.observations.filter((p) => p.event === idx)
    }
    if (e.kind === 'fr3_execution') ep.actions.push({ event: e, start: time(call.input) })
  })
  ep.rounds = Array.from(byTurn.values()).filter((turn) => turn.n)
  ep.startup = byTurn.get(0)?.events || []
  for (const turn of ep.rounds) {
    const event = (k) => turn.events.find((e) => e.kind === k)
    turn.reply = event('reply')
    turn.request = event('request')
    turn.start = time(event('turn_start') || turn.events[0])
    turn.end = time(turn.events.at(-1))
    turn.replyAt = time(turn.reply || turn.request || turn.events.at(-1))
    turn.cells = ep.cells.filter((c) => c.turn === turn.n)
    turn.frames = ep.frames.filter((f) => f.turn === turn.n)
    function interval(lane, start, end, label) {
      ep.intervals.push({ lane, start, end: Math.max(start, end), label, turn: turn.n })
    }
    interval('reason', turn.start, turn.replyAt, '模型请求')
    for (const tool of turn.tools) {
      const end = tool.output ? time(tool.output) : turn.end
      interval('tool', time(tool.input), end, tool.input.name)
      tool.robots.forEach((call, i) => {
        const after = call.timing || call.output || tool.robots[i + 1]?.input
        call.end = after ? time(after) : end
        if (call.lane !== 'tool') interval(call.lane, time(call.input), call.end, 'robot.' + call.input.name)
      })
    }
  }
  return ep
}

export function timeline(ep, seek) {
  const duration = ep.duration || 1
  const x = (seconds) => (100 * seconds) / duration + '%'
  const ticks = Array.from(
    { length: 6 },
    (_, i) => `<small style="left:${i * 20}%">${clock((i * duration) / 5)}</small>`,
  ).join('')
  const tracks = Object.entries(lanes)
    .map(([key, label]) => {
      const blocks = ep.intervals
        .filter((a) => a.lane === key)
        .map(
          (a) =>
            `<i style="left:${x(a.start)};width:${x(a.end - a.start)}" data-t="${a.start}" title="第 ${a.turn} 轮 · ${esc(a.label)} · ${fmt(a.end - a.start, 3)}s"></i>`,
        )
        .join('')
      return `<div class="track ${key}"><span>${label}</span>${blocks}</div>`
    })
    .join('')
  $('timeline').innerHTML = `<div id="rail">
    <div class="ticks">${ticks}</div>${tracks}
    <div id="cursor"></div><div id="hint" hidden></div>
    <input id="scrub" type="range" step="any" min="0" max="${duration}" value="0" aria-label="回放时间">
  </div>`
  const rail = $('rail')
  let drag = false
  function position(e) {
    const rect = rail.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * duration
  }
  function hover(e) {
    const t = position(e)
    $('hint').hidden = false
    $('hint').style.left = x(t)
    const block = e.target.closest('[data-t]')
    $('hint').textContent = clock(t) + (block ? ' · ' + block.title : '')
    if (drag) seek(t, true)
  }
  rail.onpointerdown = (e) => {
    if (e.button !== 0) return
    rail.setPointerCapture(e.pointerId)
    drag = true
    seek(e.target.dataset.t !== undefined ? Number(e.target.dataset.t) : position(e))
  }
  rail.onlostpointercapture = () => {
    drag = false
    $('hint').hidden = true
    seek(Number($('scrub').value))
  }
  rail.onpointerleave = () => {
    $('hint').hidden = true
  }
  rail.onpointermove = hover
  $('scrub').oninput = (e) => seek(Number(e.target.value))
  $('turn').innerHTML = ep.rounds
    .map((r, i) => `<option value="${r.n}">第 ${pad(i + 1)} / ${pad(ep.rounds.length)} 轮</option>`)
    .join('')
  $('turn').onchange = (e) => seek(ep.rounds.find((r) => r.n === Number(e.target.value)).start)
  return (t) => {
    $('cursor').style.left = x(t)
    $('scrub').value = t
    $('now').textContent = clock(t)
  }
}
