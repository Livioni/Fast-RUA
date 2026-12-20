import { $, icon, clock, media, videoUrl, dataset } from './common.js'
import { timeline } from './timeline.js'

// Use the media clock exclusively while video is available. Some harnesses
// continue writing events after recording ends, so keep the final frame then.
export function player(ep, initial, onTick) {
  const video = $('video')
  let timed = ep.duration > 0
  let t = 0,
    playing = false,
    frame,
    tailStart,
    tailTime,
    unavailable = !ep.video,
    loading = !!dataset && ep.video,
    shownFrame
  const speed = () => Number($('speed').value)
  function videoEnd() {
    if (unavailable) return 0
    return Number.isFinite(video.duration) ? video.duration : ep.availableSeconds ?? ep.videoSeconds
  }
  let update = timeline(ep, seek)
  $('shortRecording').hidden = true
  $('snapshot').hidden = true
  const cameras = ['over_shoulder', 'wrist']
  const initialViews = cameras.map((camera) => ep.observations.find((p) => p.turn === 0 && p.camera === camera))
  function snapshot(pair) {
    if (shownFrame !== pair[0]) {
      shownFrame = pair[0]
      pair.forEach((f, i) => ($('snapshot').children[i].src = media(ep, f.file)))
    }
    $('snapshot').hidden = false
  }
  function fallback() {
    const notice = $('videoNotice')
    if (loading && t === 0 && initialViews.every(Boolean)) {
      snapshot(initialViews)
      notice.hidden = false
      notice.textContent = '正在加载视频 · 初始观测'
      return
    }
    const missing = ep.video && (unavailable || t > videoEnd() + 0.04)
    notice.hidden = !missing
    if (!missing) {
      $('snapshot').hidden = true
      shownFrame = undefined
      return
    }
    const recent = ep.frames.filter((f) => f.time != null && f.time <= t && f.time > videoEnd()).at(-1)
    const pair = cameras.map((view) =>
      ep.frames.find((f) => f.turn === recent?.turn && f.camera === view),
    )
    if (recent && pair.every(Boolean)) {
      snapshot(pair)
      notice.textContent = '日志回放 · 相机快照 ' + clock(recent.time)
    } else if (unavailable && initialViews.every(Boolean)) {
      snapshot(initialViews)
      notice.textContent = '视频加载失败 · 初始观测'
    } else {
      $('snapshot').hidden = true
      shownFrame = undefined
      notice.textContent = unavailable ? '视频加载失败 · 日志回放' : '录像已结束 · 后续日志'
    }
  }
  $('stage').hidden = !ep.video
  $('noVideo').hidden = ep.video
  $('noVideo').innerHTML = icon('terminal') + '<strong>未录制视频</strong>仅有启动记录，可在下方查看完整日志。'
  $('timeline').hidden = !timed
  document.querySelector('.controls').hidden = !timed
  $('total').textContent = clock(ep.duration)
  let saved = -1
  function render(force = false) {
    update(t)
    const r = ep.rounds.filter((r) => r.start <= t).at(-1) || ep.rounds[0]
    $('back').disabled = !r || r === ep.rounds[0]
    $('next').disabled = !r || r === ep.rounds.at(-1)
    if (r) $('turn').value = r.n
    fallback()
    if (force || Math.floor(t) !== saved) {
      const url = new URL(location.href)
      saved = Math.floor(t)
      url.searchParams.set('ep', ep.id)
      url.searchParams.set('t', t.toFixed(5))
      if (location.href !== url.href) history.replaceState(null, '', url)
    }
    onTick(t, r, playing)
  }
  function setPlaying(value) {
    playing = value
    $('play').innerHTML = icon(playing ? 'pause' : 'play')
    cancelAnimationFrame(frame)
    if (!playing) video.pause()
  }
  function tick() {
    if (!playing) return
    if (tailStart != null) t = tailTime + ((performance.now() - tailStart) * speed()) / 1000
    else if (video.ended || video.currentTime >= videoEnd()) {
      tailStart = performance.now()
      t = tailTime = videoEnd()
    } else if (!video.seeking) t = video.currentTime
    if (t >= ep.duration) {
      t = ep.duration
      setPlaying(false)
    } else frame = requestAnimationFrame(tick)
    render(!playing)
  }
  function run() {
    tailStart = null
    if (t >= videoEnd() || (video.ended && !video.seeking && t >= videoEnd() - 1)) {
      tailStart = performance.now()
      tailTime = t
    } else {
      video.playbackRate = speed()
      video.play().catch((err) => {
        if (err.name !== 'AbortError' && video.onerror) video.onerror()
      })
    }
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(tick)
  }
  function seek(target, dragging = false) {
    t = Math.max(0, Math.min(ep.duration, target))
    if (!unavailable) {
      if (t >= videoEnd()) video.pause()
      video.currentTime = Math.min(t, videoEnd())
    }
    if (playing) run()
    if (!dragging) render(true)
    else {
      saved = Math.floor(t)
      render()
    }
  }
  function toggle() {
    if (!timed) return
    if (!playing && t >= ep.duration) seek(0)
    setPlaying(!playing)
    if (playing) run()
    render(true)
  }
  $('play').onclick = toggle
  $('restart').onclick = () => {
    seek(0)
    if (!playing) toggle()
  }
  $('back').onclick = $('next').onclick = (e) => {
    const i = ep.rounds.findIndex((r) => r.n === Number($('turn').value))
    const r = ep.rounds[i + (e.currentTarget.id === 'back' ? -1 : 1)]
    if (r) seek(r.start)
  }
  $('stage').onclick = toggle
  $('speed').onchange = () => {
    if (playing) run()
  }
  $('expand').onclick = () =>
    document.fullscreenElement ? document.exitFullscreen() : $('player').requestFullscreen()
  video.onloadeddata = () => {
    loading = false
    fallback()
  }
  video.onerror = () => {
    loading = false
    unavailable = true
    if (playing) run()
    render()
  }
  video.onloadedmetadata = () => {
    if (!ep.videoSeconds && Number.isFinite(video.duration)) {
      ep.videoSeconds = video.duration
      ep.duration = Math.max(ep.duration, video.duration)
      timed = ep.duration > 0
      $('timeline').hidden = !timed
      document.querySelector('.controls').hidden = !timed
      $('total').textContent = clock(ep.duration)
      update = timeline(ep, seek)
      seek(initial)
    }
    if (ep.videoSeconds - video.duration > 0.2) {
      $('shortRecording').hidden = false
      $('shortRecording').textContent =
        '视频可用至 ' + clock(video.duration) + '，后续按日志与相机快照回放。' + (dataset ? '' : '文件更新后请刷新。')
    }
    if (!playing) {
      video.currentTime = Math.min(t, video.duration)
      fallback()
    }
  }
  if (ep.video) video.src = videoUrl(ep)
  setPlaying(false)
  seek(initial)
  return {
    seek,
    skip: (delta) => seek(t + delta),
    destroy() {
      setPlaying(false)
      video.onerror = video.onloadedmetadata = video.onloadeddata = null
      video.removeAttribute('src')
      video.load()
    },
  }
}
