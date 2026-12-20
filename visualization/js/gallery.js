import { $, badge, clock, esc, icon, media, statuses, when, pad } from './common.js'

export function gallery(episodes, open) {
  let current, matches
  const params = new URLSearchParams(location.search)
  const keys = ['task', 'status', 'data']
  const labels = ['任务', '状态', '数据']
  const facets = {
    task: Object.fromEntries(episodes.map((ep) => [ep.task, ep.task])),
    status: Object.fromEntries(episodes.map((ep) => [ep.status, statuses[ep.status] || ep.status])),
    data: { video: '视频', cot: 'CoT', eef: 'EEF', pictures: '感知图片' },
  }
  const filters = Object.fromEntries(
    keys.map((k) => [k, new Set(params.getAll(k).filter((v) => Object.hasOwn(facets[k], v)))]),
  )
  $('query').value = params.get('q') || ''
  $('sort').value = params.get('sort') === 'desc' ? 'desc' : 'asc'
  $('count').textContent = episodes.length
  function eligible(ep, k, v) {
    return k === 'data' ? ep[v] : ep[k] === v
  }
  function tags(k) {
    const make = (v, label, n, active) =>
      `<button data-key="${k}" data-v="${esc(v)}" aria-pressed="${active}">${esc(label)}<small>${n}</small></button>`
    return (
      make('', '全部', episodes.length, !filters[k].size) +
      Object.entries(facets[k])
        .map(([v, label]) => make(v, label, episodes.filter((ep) => eligible(ep, k, v)).length, filters[k].has(v)))
        .join('')
    )
  }
  function sync() {
    const url = new URL(location.href)
    keys.forEach((k) => {
      url.searchParams.delete(k)
      filters[k].forEach((v) => url.searchParams.append(k, v))
    })
    url.searchParams.set('q', $('query').value)
    url.searchParams.set('sort', $('sort').value)
    history.replaceState(null, '', url)
  }
  function choose(id, t = 0) {
    $('gallery').close()
    current = episodes.find((ep) => ep.id === id)
    render()
    open(current, t)
  }
  function render() {
    const query = $('query').value.toLowerCase().trim()
    matches = episodes.filter(
      (ep) =>
        keys.every((k) => !filters[k].size || Array.from(filters[k]).some((v) => eligible(ep, k, v))) &&
        [ep.id, ep.task, ep.name, ep.instruction].join(' ').toLowerCase().includes(query),
    )
    if ($('sort').value === 'desc') matches.reverse()
    $('quick').innerHTML = tags('task')
    $('facets').innerHTML = keys
      .map((k, i) => `<div><b>${labels[i]}</b><div class="tags">${tags(k)}</div></div>`)
      .join('')
    $('matches').textContent = matches.length + ' 条'
    $('selection').textContent = '已选 ' + (current?.name || '') + ' · ' + (current ? when(current) : '')
    $('filterCount').textContent = keys.reduce((n, k) => n + filters[k].size, 0) + Number(!!query) || ''
    const list = $('results').classList.contains('compact')
    $('view').innerHTML = icon(list ? 'grid' : 'list')
    $('results').innerHTML =
      matches
        .map(
          (ep) =>
            `<button class="record" data-id="${esc(ep.id)}" aria-pressed="${ep === current}">
        <div class="thumb">${ep.poster ? `<img loading="lazy" alt="" src="${esc(media(ep, 'pictures/' + ep.poster))}">` : icon('terminal')}
          <small>${ep.video ? clock(ep.availableSeconds ?? ep.videoSeconds) : '仅日志'}</small></div>
        <div class="recordinfo"><div class="row"><strong>${esc(ep.name)}</strong>${badge(ep)}</div>
          <div class="brief">${esc(ep.instruction)}</div>
          <small>${esc(ep.task)} · ${when(ep)} · ${ep.turns} 轮</small></div>
      </button>`,
        )
        .join('') || '<div class="empty">没有匹配的回放，请调整标签或搜索内容。</div>'
    const i = matches.indexOf(current)
    $('choose').textContent = (i < 0 ? '—' : pad(i + 1)) + ' / ' + pad(matches.length)
    $('prevEp').disabled = i <= 0
    $('nextEp').disabled = i >= matches.length - 1
    $('prevEp').onclick = () => choose(matches[i - 1].id)
    $('nextEp').onclick = () => choose(matches[i + 1].id)
    sync()
  }
  function show() {
    $('gallery').showModal()
    $('results').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }
  for (const id of ['filter', 'browse', 'choose']) $(id).onclick = show
  for (const id of ['quick', 'facets'])
    $(id).onclick = (e) => {
      const btn = e.target.closest('button')
      if (!btn) return
      const { key, v } = btn.dataset
      const f = filters[key]
      if (!v) f.clear()
      else if (f.has(v)) f.delete(v)
      else f.add(v)
      render()
      if (id === 'quick') show()
    }
  $('query').oninput = $('sort').onchange = render
  $('view').onclick = () => {
    $('results').classList.toggle('compact')
    render()
  }
  $('results').onclick = (e) => {
    const btn = e.target.closest('[data-id]')
    if (btn) choose(btn.dataset.id)
  }
  $('clear').onclick = () => {
    keys.forEach((k) => filters[k].clear())
    $('query').value = ''
    render()
  }
  const initial =
    episodes.find((ep) => ep.id === params.get('ep')) ||
    episodes.find((ep) => ep.name === 'multistep2') ||
    episodes[0]
  choose(initial.id, Number(params.get('t')) || 0)
}
