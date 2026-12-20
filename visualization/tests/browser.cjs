// Optional integration test. Run against the local server with real recordings.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function verify(page) {
  const get = async (path) => {
    const response = await page.request.get(path)
    assert(response.ok(), path)
    return response.json()
  }
  const episodes = await get('/api/episodes')
  assert(episodes.length, 'Expected logs/ to contain at least one episode')
  let turns = 0,
    videos = 0,
    robots = 0,
    actions = 0,
    cot = 0,
    obs = 0
  for (const ep of episodes) {
    await page.goto('/?ep=' + encodeURIComponent(ep.id))
    await page.waitForSelector('#workspace')
    assert.equal(await page.locator('#name').textContent(), ep.name)
    const data = await get('/api/episodes/' + encodeURIComponent(ep.id))
    if (ep.video) {
      await page.waitForFunction(() => document.querySelector('video').readyState >= 2)
      if (ep.duration > 0) await page.click('#play')
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0.08)
      await page.click('#play')
      videos++
      let duration = await page.locator('video').evaluate((v) => v.duration)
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
    const page = await browser.newPage({ baseURL: 'http://127.0.0.1:8080' })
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
