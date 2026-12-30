import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'

await mkdir('reports', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const [name, width, height, mobile] of [['desktop', 1440, 960, false], ['phone', 375, 812, true]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
      deviceScaleFactor: mobile ? 2 : 1, reducedMotion: 'reduce', locale: 'ja-JP' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const byName = name => page.getByRole('button', { name, exact: true })
    const field = name => page.getByRole('spinbutton', { name, exact: true })
    const ready = async () => {
      await page.locator('.status.ok').waitFor()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    }
    const shot = async suffix => {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `reports/${name}${suffix}.png`, fullPage: true })
    }
    await page.goto('http://127.0.0.1:4182/')
    await ready()
    const initial = await page.locator('dd').allTextContents()
    assert.ok(parseFloat(initial[0]) > 0)
    await shot('')
    const pad = byName('端子1を移動'), box = await pad.boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    if (mobile) {
      const cdp = await page.context().newCDPSession(page)
      for (const [type, offset] of [['touchStart', 0], ['touchMove', 30], ['touchEnd', 30]]) {
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + offset, y: y - offset / 2 }] })
      }
    } else {
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y - 50, { steps: 5 }); await page.mouse.up()
    }
    await ready()
    assert.ok(Number(await field('端子1 X').inputValue()) > 10)
    const draggedY = Number(await field('端子1 Y').inputValue())
    assert.ok(draggedY < 25)
    await pad.press('Shift+ArrowDown'); await ready()
    assert.ok(Math.abs(Number(await field('端子1 Y').inputValue()) - draggedY - 1) < 0.001)
    const board = await page.locator('canvas').boundingBox()
    const probe = [board.x + board.width / 2, board.y + board.height / 2]
    if (mobile) await page.touchscreen.tap(...probe)
    else await page.mouse.move(...probe)
    assert.match(await page.locator('.probe').innerText(), /A\/mm²/)
    await byName('自動').click()
    const ticks = await page.locator('.ticks').innerText()
    for (const [label, value] of [['電流', '3'], ['電流', '2'], ['銅厚', '24'], ['温度', '40'], ['端子径（共通）', '5'], ['端子2 X', '66']]) {
      await field(label).fill(value)
    }
    await ready()
    assert.equal(await page.locator('.ticks').innerText(), ticks)
    assert.equal(await byName('固定中').getAttribute('aria-pressed'), 'true')
    const readings = await page.locator('dd').allTextContents()
    assert.ok(Math.abs(parseFloat(readings[1]) / parseFloat(readings[0]) - 2) < 0.002)
    await byName('固定中').click()
    await page.getByRole('switch').click(); await ready()
    await field('溝高さ').fill('32'); await ready()
    await shot('-slot')
    await page.getByLabel('電流密度の種類').selectOption('K')
    assert.match(await page.locator('.quantity').innerText(), /A\/mm/)
    await byName('電位').click(); await byName('流線').click()
    assert.equal(await byName('流線').getAttribute('aria-pressed'), 'false')
    assert.match(await page.locator('.quantity').innerText(), /mV/)
    await shot('-potential')
    await byName('抵抗網').click(); await shot('-network')
    assert.match(await page.locator('.quantity').innerText(), /mA/)
    await field('溝高さ').fill('50'); await page.getByRole('alert').waitFor()
    assert.match(await page.getByRole('alert').innerText(), /断線/)
    assert.match(await page.locator('dd').first().innerText(), /—/)
    await byName('初期化').click(); await ready()
    await field('端子1 X').fill('70'); await page.getByRole('alert').waitFor()
    assert.match(await page.getByRole('alert').innerText(), /重な/)
    await field('端子1 X').fill('10'); await field('電流').fill('0'); await ready()
    assert.equal(parseFloat(await page.locator('dd').nth(1).innerText()), 0)
    await field('電流').fill('-2'); await field('幅').fill('100'); await field('高さ').fill('60')
    await page.getByRole('combobox', { name: '格子解像度' }).selectOption('240'); await ready()
    assert.match(await page.locator('.status').textContent(), /240 × 144/)
    await byName('初期化').click(); await ready()
    assert.deepEqual(await page.locator('dd').allTextContents(), initial)
    assert.equal(await field('端子1 X').inputValue(), '10')
    assert.deepEqual(errors, [])
    console.log(name, 'passed: drag, keyboard, probe, fixed scale, edits, slot, modes, invalid states, reset', initial)
    await page.close()
  }
} finally {
  await browser.close()
}
