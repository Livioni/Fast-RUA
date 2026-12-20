export const $ = (id) => document.getElementById(id)
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (s) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[s],
  )
export const raw = (value) => esc(typeof value === 'string' ? value : JSON.stringify(value, null, 2))
export const fmt = (number, digits = 2) => (Number.isFinite(number) ? number.toFixed(digits) : '—')
export const pad = (n) => String(n).padStart(2, '0')
export const clock = (s) => pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60))
export const when = (ep) => ep.time.replace(/(..)(..)(..)/, '$1:$2:$3')
export const dataset = document.documentElement.dataset.hfDataset
export const catalogUrl = dataset ? './data/episodes.json' : './api/episodes'
export const episodeUrl = (id) =>
  dataset ? './data/' + encodeURIComponent(id) + '.json' : './api/episodes/' + encodeURIComponent(id)
export const media = (ep, path) => './media/' + encodeURIComponent(ep.id) + '/' + path
export const videoUrl = (ep) =>
  dataset
    ? 'https://huggingface.co/datasets/' + dataset + '/resolve/main/' + encodeURIComponent(ep.id) + '/rollout.mp4'
    : media(ep, 'rollout.mp4') + '?bytes=' + ep.videoBytes
export const time = (e) => e?.video_s ?? 0
export const at = (t, html, cls = '') =>
  `<button class="seek ${cls}" data-seek="${t}" title="定位到 ${fmt(t, 3)} 秒">${html}</button>`
export const statuses = {
  done: '已完成',
  episode_over: '执行中断',
  operator_stop: '人工中断',
  error: '异常',
  unknown: '未知',
  missing: '结果缺失',
}
export function badge(ep) {
  const title = ep.status === 'done' && ep.success == null ? '模型报告完成，未独立验证' : ep.status
  return `<span class="badge ${esc(ep.status)}" title="${esc(title)}">${esc(statuses[ep.status] || ep.status)}</span>`
}
const icons = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3',
  filter: 'M3 7h5m4 0h9M3 17h10m4 0h4M8 5h4v4H8zM13 15h4v4h-4z',
  keyboard: 'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  flow: 'M3 12h4l3-9 4 18 3-9h4',
  cube: 'M12 2 22 7.5v9L12 22 2 16.5v-9zM2 7.5 12 13l10-5.5M12 13v9',
  chart: 'M4 20v-7h3v7zM11 20V4h3v16zM18 20V9h3v11z',
  terminal: 'M4 6l6 6-6 6M13 18h7',
  right: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  x: 'M6 6l12 12M6 18 18 6',
  camera: 'M3 6h12v12H3zM15 10l6-4v12l-6-4',
  play: 'M7 4l13 8-13 8z',
  pause: 'M6 5h3v14H6zM15 5h3v14h-3z',
  back: 'M18 5 7 12l11 7zM5 5v14',
  next: 'M6 5l11 7-11 7zM19 5v14',
  restart: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  expand: 'M4 10V4h6M14 4h6v6M4 14v6h6M14 20h6v-6',
  focus: 'M12 2v4m0 12v4M2 12h4m12 0h4M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  brain:
    'M12 5a4 4 0 0 0-8 1 4 4 0 0 0-1 7 4 4 0 0 0 2 6 4 4 0 0 0 7 0V5a4 4 0 0 1 8 1 4 4 0 0 1 1 7 4 4 0 0 1-2 6 4 4 0 0 1-7 0M8 9a4 4 0 0 0 4-4 4 4 0 0 0 4 4M3 13a4 4 0 0 1 5 2M21 13a4 4 0 0 0-5 2',
  code: 'M7 6l-6 6 6 6M17 6l6 6-6 6M14 4l-4 16',
  result: 'M4 4h16v16H4zM8 12l3 3 5-6',
  image: 'M3 4h18v16H3zM3 17l6-6 6 6 3-3 3 3M16 9h.1',
  flag: 'M5 22V3c6-4 9 4 15 0v11c-6 4-9-4-15 0',
}
export const icon = (k) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="${['play', 'pause', 'back', 'next'].includes(k) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`
document.querySelectorAll('[data-icon]').forEach((el) => (el.outerHTML = icon(el.dataset.icon)))
document.querySelectorAll('[data-close]').forEach((el) => (el.onclick = () => el.closest('dialog').close()))
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.onclick = (e) => {
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
  }
}
