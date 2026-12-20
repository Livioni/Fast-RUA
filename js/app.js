import { $, badge, esc, when, at, time, dataset, catalogUrl, episodeUrl } from './common.js'
import { gallery } from './gallery.js'
import { player } from './player.js'
import { structure } from './timeline.js'
import { trace, historyView, logView } from './trace.js'
import { metrics } from './metrics.js'
import { trajectory } from './trajectory.js'

let playback,
  motion,
  request,
  tab = 'eef'
function showTab(name, remember = true) {
  if (remember) tab = name
  for (const button of $('tabs').children) {
    button.setAttribute('aria-pressed', button.dataset.tab === name)
    $(button.dataset.tab).hidden = button.dataset.tab !== name
  }
}
$('tabs').onclick = (e) => {
  const button = e.target.closest('button')
  if (button) showTab(button.dataset.tab)
}
$('workspace').onclick = (e) => {
  const button = e.target.closest('[data-seek]')
  if (button) playback?.seek(Number(button.dataset.seek))
  const img = e.target.closest('[data-image]')
  if (img) {
    $('lightbox').querySelector('img').src = img.dataset.image
    $('lightbox').querySelector('p').textContent = img.innerText
    $('lightbox').showModal()
  }
}
$('shortcuts').onclick = () => $('help').showModal()
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey || e.ctrlKey || document.querySelector('dialog[open]') || !playback) return
  if (e.target.matches('input,select,textarea')) return
  const key = e.key.toLowerCase()
  if ([' ', 'arrowleft', 'arrowright', 'f', 'g'].includes(key)) e.preventDefault()
  if (key === ' ') $('play').click()
  if (key === 'f') $('expand').click()
  if (key === 'g') $('browse').click()
  if (key === 'arrowright') e.shiftKey ? playback.skip(5) : $('next').click()
  if (key === 'arrowleft') e.shiftKey ? playback.skip(-5) : $('back').click()
})
async function json(url, signal) {
  const resp = await fetch(url, { signal })
  if (!resp.ok) throw new Error('读取回放失败 (' + resp.status + ')')
  return resp.json()
}
function message(text) {
  $('message').hidden = false
  $('workspace').hidden = true
  $('message').textContent = text
}
function notice(ep) {
  const last = ep.events.at(-1)
  const warnings = [...ep.warnings]
  if (ep.status === 'missing') warnings.push('缺少 result.json')
  if (ep.events.some((e) => e.kind === 'operator_stop')) warnings.push('操作员停止了本次执行')
  if (ep.result.failure) warnings.push(ep.result.failure)
  warnings.push(...(ep.result.errors || []))
  $('alert').hidden = !warnings.length
  $('alert').innerHTML = warnings.map(esc).join(' · ') + (last?.video_s ? at(time(last), '查看结束位置', 'link') : '')
}
async function open(info, initial) {
  request?.abort()
  request = new AbortController()
  message('正在加载 ' + info.name + '…')
  playback?.destroy()
  playback = null
  motion?.destroy()
  motion = null
  try {
    const ep = structure(await json(episodeUrl(info.id), request.signal))
    $('name').textContent = ep.name
    $('date').textContent = ep.date.replace(/(....)(..)(..)/, '$1.$2.$3') + '  ' + when(ep)
    $('status').innerHTML = badge(ep)
    $('instruction').textContent = ep.instruction
    document.title = ep.name + ' · Fast-RUA'
    notice(ep)
    $('workspace').hidden = false
    $('message').hidden = true
    showTab(!ep.rounds.length ? 'logs' : tab, false)
    const showTrace = trace(ep)
    historyView(ep)
    metrics(ep)
    logView(ep)
    motion = trajectory(ep, (t) => playback?.seek(t))
    playback = player(ep, initial, (t, round, playing) => {
      showTrace(t, round, playing)
      motion.tick(t)
    })
    window.scrollTo(0, 0)
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.error(err)
      message(err.message)
    }
  }
}
try {
  if (dataset) {
    const link = document.createElement('a')
    link.href = 'https://huggingface.co/datasets/' + dataset
    link.textContent = 'Hugging Face 视频库'
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    $('hosting').replaceChildren(link)
  }
  const episodes = await json(catalogUrl)
  if (episodes.length) gallery(episodes, open)
  else message('logs/ 下暂无记录，请放入回放目录并刷新。')
} catch (err) {
  console.error(err)
  message(err.message)
}
