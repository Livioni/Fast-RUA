import { Vector3, OrthographicCamera } from '../vendor/three.module.min.js'
import { $, at, fmt, esc, time, raw } from './common.js'

const xyz = (m) => [0, 1, 2].map((i) => m[i][3] * 1000)
const labels = ['X', 'Y', 'Z', '夹爪']
const colors = ['#3964ed', '#05a38a', '#e58b24', '#9360e3']
const coords = (point) => point.map((x) => fmt(x, 1)).join(' / ')

// Project with Three.js and paint the small number of samples on Canvas 2D.
// The same renderer works without GPU acceleration and during local screen sharing.
function plot3d(samples, targets, seek) {
  const canvas = $('scene')
  const ctx = canvas.getContext('2d')
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20000)
  camera.up.set(0, 0, 1)
  const points = [...samples, ...targets]
  const low = [0, 1, 2].map((i) => Math.min(...points.map((p) => p.xyz[i])))
  const high = [0, 1, 2].map((i) => Math.max(...points.map((p) => p.xyz[i])))
  const center = new Vector3(...low.map((v, i) => (v + high[i]) / 2))
  const scale = Math.max(60, ...high.map((v, i) => v - low[i])) * 0.65
  let azimuth, elevation, drag, active, target, screen
  function reset() {
    azimuth = -0.94
    elevation = 0.53
    draw()
  }
  function draw() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const px = window.devicePixelRatio || 1
    canvas.width = w * px
    canvas.height = h * px
    ctx.scale(px, px)
    const size = Math.min(w, h) * 0.62
    camera.position
      .set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation))
      .multiplyScalar(5000)
      .add(center)
    camera.lookAt(center)
    camera.updateMatrixWorld()
    const project = (p) => {
      const v = new Vector3(...p).project(camera)
      return [w / 2 + (v.x * size) / (2 * scale), h / 2 - (v.y * size) / (2 * scale)]
    }
    function line(a, b, color, width = 1, dash = []) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.setLineDash(dash)
      ctx.beginPath()
      ctx.moveTo(...a)
      ctx.lineTo(...b)
      ctx.stroke()
    }
    const [x, y, z] = center.toArray().map((v) => v - scale)
    for (let i = 0; i <= 8; i++) {
      const d = (2 * scale * i) / 8
      line(project([x + d, y, z]), project([x + d, y + scale * 2, z]), '#dfe6f3')
      line(project([x, y + d, z]), project([x + scale * 2, y + d, z]), '#dfe6f3')
    }
    ctx.font = 'bold 11px system-ui'
    for (let i = 0; i < 3; i++) {
      const end = [x, y, z]
      end[i] += scale * (i === 2 ? 1.6 : 2)
      const [tx, ty] = project(end)
      line(project([x, y, z]), [tx, ty], colors[i], 1.4)
      ctx.fillStyle = colors[i]
      ctx.fillText(labels[i], tx - 4, ty - 5)
    }
    const xy = (p) => project(p.xyz)
    samples.forEach((p, i) => {
      if (i) line(xy(samples[i - 1]), xy(p), active && p.t <= active.t ? '#3565ea' : '#91a9dc', 2, [4, 3])
    })
    function point(p, fill, size, diamond = false) {
      const [a, b] = xy(p)
      ctx.beginPath()
      if (diamond) {
        ctx.moveTo(a, b - size)
        ctx.lineTo(a + size, b)
        ctx.lineTo(a, b + size)
        ctx.lineTo(a - size, b)
        ctx.closePath()
      } else ctx.arc(a, b, size, 0, Math.PI * 2)
      ctx.fillStyle = fill
      ctx.fill()
      ctx.setLineDash([])
      ctx.strokeStyle = diamond ? '#ed8928' : 'white'
      ctx.lineWidth = 1.3
      ctx.stroke()
    }
    targets.forEach((p) => point(p, '#fff', 5, true))
    samples.forEach((p) => point(p, '#426cea', 3))
    if (target) point(target, '#ffbe72', 6, true)
    if (active) point(active, '#13ae92', 5)
    screen = points.map((p) => [...xy(p), p.t])
  }
  $('reset3d').onclick = reset
  canvas.onpointerdown = (e) => {
    drag = [e.clientX, e.clientY, azimuth, elevation]
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!drag) return
    azimuth = drag[2] - (e.clientX - drag[0]) * 0.01
    elevation = Math.max(-1.45, Math.min(1.45, drag[3] + (e.clientY - drag[1]) * 0.01))
    draw()
  }
  canvas.onlostpointercapture = () => {
    drag = null
  }
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 4) {
      let dist = 12,
        t = null
      screen.forEach(([x, y, time]) => {
        const d = Math.hypot(e.offsetX - x, e.offsetY - y)
        if (d < dist) {
          t = time
          dist = d
        }
      })
      if (t != null) seek(t)
    }
  }
  reset()
  return {
    draw,
    update(sample, goal) {
      active = sample
      target = goal
      draw()
    },
  }
}

export function trajectory(ep, seek) {
  const samples = ep.states
    .filter((s) => s.T_base_tcp)
    .map((s) => ({
      t: time(s),
      xyz: xyz(s.T_base_tcp),
      matrix: s.T_base_tcp,
      width: s.state?.gripper_width_m == null ? null : s.state.gripper_width_m * 1000,
    }))
  const goals = ep.actions.filter((a) => a.event.target).map((a) => ({ ...a, xyz: xyz(a.event.target), t: a.start }))
  const empty = !samples.length && !goals.length
  $('telemetry').hidden = empty
  $('emptyEEF').hidden = !empty
  if (empty) return { tick() {}, destroy() {} }
  const plot = plot3d(samples, goals, seek)
  const chart = echarts.init($('chart'), null, { renderer: 'canvas' })
  chart.setOption({
    color: colors,
    animation: false,
    grid: { top: 37, left: 40, right: 14, bottom: 25 },
    tooltip: { trigger: 'axis', confine: true, valueFormatter: (x) => fmt(x, 1) + ' mm' },
    legend: { top: 0, itemWidth: 10, itemHeight: 7, textStyle: { fontSize: 11 } },
    xAxis: {
      type: 'value',
      min: 0,
      max: ep.duration,
      splitNumber: 4,
      axisLabel: { formatter: (x) => Math.round(x) + 's', fontSize: 10 },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
    },
    yAxis: { type: 'value', axisLabel: { fontSize: 10 }, splitLine: { lineStyle: { color: '#e9edf6' } } },
    series: labels.map((name, i) => ({
      type: 'line',
      name,
      symbol: 'circle',
      symbolSize: 4,
      data: samples.map((s) => [s.t, i === 3 ? s.width : s.xyz[i]]),
      lineStyle: { width: 1.5, type: 'dashed' },
      emphasis: { disabled: true },
    })),
  })
  chart.getZr().on('click', (e) => {
    const t = chart.convertFromPixel({ xAxisIndex: 0 }, e.offsetX)
    if (Number.isFinite(t)) seek(t)
  })
  let lastTime = 0
  function drawCursor() {
    const x = chart.convertToPixel({ xAxisIndex: 0 }, lastTime)
    chart.setOption({
      graphic: {
        id: 'cursor',
        type: 'line',
        silent: true,
        shape: { x1: x, x2: x, y1: 34, y2: chart.getHeight() - 25 },
        style: { stroke: '#2b4db6', lineWidth: 1.4 },
      },
    })
  }
  const resize = new ResizeObserver(() => {
    if ($('chart').clientWidth) {
      chart.resize()
      drawCursor()
      plot.draw()
    }
  })
  resize.observe($('chart'))
  let lastSample,
    lastTarget,
    completed,
    started = false
  function tick(t) {
    if (Math.abs(t - lastTime) > 0.08 || t === 0 || t === ep.duration) {
      lastTime = t
      if (!$('eef').hidden) drawCursor()
    }
    const sample = samples.filter((p) => p.t <= t).at(-1) ?? samples[0]
    const goal = goals.filter((p) => p.t <= t).at(-1)
    const done = goal && t >= time(goal.event)
    if (started && lastSample === sample && lastTarget === goal && completed === done) return
    started = true
    lastSample = sample
    lastTarget = goal
    completed = done
    plot.update(sample, goal)
    $('values').innerHTML = labels
      .map(
        (label, i) =>
          `<div><span style="color:${colors[i]}">${label}</span><b>${fmt(i === 3 ? sample?.width : sample?.xyz[i], 1)}</b><small>mm</small></div>`,
      )
      .join('')
    $('pose').innerHTML = sample
      ? `<details><summary>实测位姿 T_base_tcp · ${fmt(sample.t, 3)}s</summary>
      <pre>${sample.matrix.map((row) => row.map((x) => fmt(x, 5).padStart(10)).join(' ')).join('\n')}</pre></details>`
      : '<small>当前时间之前暂无采样</small>'
    const tr = goal?.event.result?.tracking
    $('motion').innerHTML = goal
      ? `<div class="summary">
      ${at(goal.start, '动作 ' + goal.event.action + ' · ' + esc(goal.event.command), 'link')}
      <p>目标 XYZ　${coords(goal.xyz)} mm</p>
      ${done ? `<p>位置误差 ${fmt(tr?.error_mm, 3)} mm　角度误差 ${fmt(tr?.error_deg, 3)}°　耗时 ${fmt(goal.event.elapsed_s)} s</p>` : '执行中'}
      <details><summary>目标位姿${done ? '与执行结果' : ''}</summary><pre>${raw(done ? goal.event : goal.event.target)}</pre></details></div>`
      : ''
  }
  return {
    tick,
    destroy() {
      resize.disconnect()
      chart.dispose()
    },
  }
}
