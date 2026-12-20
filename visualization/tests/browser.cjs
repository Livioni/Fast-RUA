// Pass a static site URL (including its trailing slash) or use the local replay API.
const baseURL = process.argv[2] || 'http://127.0.0.1:8080/'
const published = !!process.argv[2]
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function verify(page) {
  const get = async (path) => {
    const response = await page.request.get(path)
    assert(response.ok(), path)
    return response.json()
  }
  const episodes = await get(published ? './data/episodes.json' : './api/episodes')
  assert(episodes.length, 'Expected logs/ to contain at least one episode')
  let turns = 0,
    videos = 0,
    robots = 0,
    actions = 0,
    cot = 0,
    obs = 0
  for (const ep of episodes) {
    const id = encodeURIComponent(ep.id)
    const detail = page.waitForResponse(new URL(published ? './data/' + id + '.json' : './api/episodes/' + id, baseURL).href)
    await page.goto('./?ep=' + id, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#workspace')
    assert.equal(await page.locator('#name').textContent(), ep.name)
    const data = await (await detail).json()
    assert.equal(data.id, ep.id)
    assert.equal(await page.locator('#source option').count(), 9)
    if (ep.video) {
      await page.waitForFunction(() => {
        const video = document.querySelector('video')
        if (video.error) throw Error(video.error.message)
        return video.readyState >= 2
      })
      if (published) {
        const src = await page.locator('video').getAttribute('src')
        assert(src.startsWith('https://huggingface.co/datasets/') && src.endsWith('/' + id + '/rollout.mp4'))
      }
      if (ep.duration > 0) await page.click('#play')
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0.08)
      await page.click('#play')
      videos++
      const duration = await page.locator('video').evaluate((v) => v.duration)
      if (published) assert(Math.abs(ep.availableSeconds - duration) < 0.15, ep.id)
      await page.locator('#scrub').evaluate((slider, t) => {
        slider.value = t
        slider.dispatchEvent(new Event('input'))
      }, duration / 2)
      await page.waitForFunction(() => {
        const v = document.querySelector('video')
        return !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - v.duration / 2) < 0.2
      })
      if (Math.abs(ep.videoSeconds - duration) > 0.1)
        console.log(ep.name, 'available', duration, 'expected', ep.videoSeconds)
    } else {
      assert(await page.locator('#noVideo').isVisible())
    }
    const stats = await page.evaluate(() => {
      const turn = document.querySelector('#turn')
      return Array.from(turn.options).map((option) => {
        turn.value = option.value
        turn.dispatchEvent(new Event('change'))
        return {
          n: Number(option.value),
          robots: document.querySelectorAll('#steps .robot').length,
          reasoning: document.querySelector('#steps .thinking')?.textContent || '',
          tools: document.querySelectorAll('#steps pre.code').length,
          outputs: document.querySelectorAll('#steps pre.output').length,
          obs: document.querySelectorAll('#steps .robot img').length,
        }
      })
    })
    assert.equal(stats.length, ep.turns)
    for (const s of stats) {
      const events = (k) => data.events.filter((e) => e.turn === s.n && e.kind === k)
      assert.equal(s.robots, events('robot_call').length)
      assert.equal(s.tools, events('tool_call').length)
      assert.equal(s.outputs, events('tool_result').length)
      assert.equal(s.reasoning, events('reply')[0]?.reasoning || '')
      assert.equal(s.obs, data.observations.filter((p) => p.turn === s.n).length)
      turns++
      robots += s.robots
      actions += events('fr3_execution').length
      cot += Number(!!s.reasoning)
      obs += s.obs
    }
    console.log(ep.time, ep.name, stats.length)
  }
  console.log('Verified', { turns, videos, robots, actions, cot, obs })
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ baseURL })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await verify(page)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
