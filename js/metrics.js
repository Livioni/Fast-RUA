import { $, fmt, esc } from './common.js'
import { lanes } from './timeline.js'

export function metrics(ep) {
  const tokens = (key) => ep.rounds.reduce((n, r) => n + (r.reply?.usage?.[key] || 0), 0)
  const values = [
    ['回放时长', fmt(ep.duration) + ' s'],
    ['推理轮次', ep.rounds.length],
    ['工具调用', ep.rounds.reduce((n, r) => n + r.tools.length, 0)],
    ['机器人调用', ep.rounds.reduce((n, r) => n + r.calls.length, 0)],
    ['EEF 执行', ep.actions.length],
    ['输入 tokens', tokens('prompt')],
    ['输出 tokens', tokens('completion')],
    ['推理 tokens', tokens('reasoning')],
  ]
  $('metrics').innerHTML =
    '<div class="measures">' +
    values.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('') +
    '</div>' +
    Object.entries(lanes)
      .map(([key, k]) => {
        const s = ep.intervals.filter((a) => a.lane === key).reduce((n, a) => n + a.end - a.start, 0)
        return `<div class="meter ${key}"><span>${esc(k)}</span><div><i style="width:${(100 * s) / (ep.duration || 1)}%"></i></div>${fmt(s)} s</div>`
      })
      .join('') +
    '<p class="muted">推理按模型请求往返时间计算。感知、执行按机器人调用计时，与工具耗时重叠。Token 数汇总自有用量记录的回复。</p>'
}
