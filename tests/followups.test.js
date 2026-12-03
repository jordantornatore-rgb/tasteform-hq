// Leads to follow up: node tests/followups.test.js [--shots dir]
// Synthetic data only. Checks: page sits in the Leads section for admins only, rows group into Due now / This week /
// Later, overdue shows in red, Add saves a row, Done and +1 week write back, layout holds at 1280 and 390 px.
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const assert = require('assert');
const pw = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const now = Date.now(), day = 864e5;
const FX = {
  hq_followups: [
    { id: 'a', data: { name: 'Overdue Ollie', context: 'Said call him Monday', dueAt: new Date(now - 2 * day).toISOString(), done: false } },
    { id: 'b', data: { name: 'Soon Sam', phone: '+61400000000', dueAt: new Date(now + 3 * day).toISOString(), done: false } },
    { id: 'c', data: { name: 'Later Larry', contactId: 'abc', source: 'Meta lead ad', context: 'Trying alone first', dueAt: new Date(now + 60 * day).toISOString(), done: false } }
  ],
  cta_links: [], app_sessions: [], meta: [], dm_threads: [], dm_daily: [], contacts: [], tf_responses: [], tf_daily: [], ig_posts: [], ig_stories: []
};

function serve() { return new Promise(res => { const srv = http.createServer((req, r) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript' }[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }); srv.listen(0, '127.0.0.1', () => res({ srv, url: `http://127.0.0.1:${srv.address().port}` })); }); }
const mockSrc = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let passed = 0, failed = 0;
function check(name, fn) { try { fn(); passed++; } catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + (e && e.message)); } }

async function open(browser, url, { width = 1280, dark = false, role = 'admin' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: dark ? 'dark' : 'light', timezoneId: 'Australia/Sydney', locale: 'en-AU', hasTouch: width < 500, isMobile: width < 500 });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.fulfill({ status: 200, contentType: /\.js(\?|$)/.test(route.request().url()) ? 'application/javascript' : 'text/css', body: '' }));
  const page = await context.newPage(); const log = { errors: [] };
  page.on('console', m => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('pageerror', e => log.errors.push('pageerror: ' + e.message));
  await page.addInitScript({ content: mockSrc + `
    (function(){ try{ localStorage.setItem('hqTheme','${dark ? 'dark' : 'light'}'); }catch(e){}
      var c=makeMockClient(${JSON.stringify(FX)}); window.__mock=c;
      window.__HQ_TEST={ client:c, user:{id:'u1', email:'test@example.com'}, profile:{role:'${role}', display_name:'X'} };
    })();` });
  await page.goto(url + '/index.html#followups', { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__hq && window.__hq.setView ? window.__hq.setView('followups') : null);
  await page.waitForTimeout(500);
  return { context, page, log };
}

(async () => {
  const { srv, url } = await serve();
  const browser = await pw.chromium.launch(process.env.HQ_CHROME ? { executablePath: process.env.HQ_CHROME } : {});
  try {
    for (const width of [1280, 390]) for (const dark of [false, true]) {
      const label = `${width}px ${dark ? 'dark' : 'light'}`;
      const { context, page, log } = await open(browser, url, { width, dark });
      const visible = await page.evaluate(() => !document.getElementById('viewFollowups').hidden);
      check(`${label}: page opens`, () => assert.ok(visible));
      const txt = await page.evaluate(() => document.getElementById('fuList').innerText);
      check(`${label}: grouped`, () => assert.ok(/Due now[\s\S]*Overdue Ollie[\s\S]*This week[\s\S]*Soon Sam[\s\S]*Later[\s\S]*Later Larry/i.test(txt), txt));
      check(`${label}: overdue labelled`, () => assert.ok(/2 days overdue/.test(txt), txt));
      check(`${label}: context shown`, () => assert.ok(/Trying alone first/.test(txt)));
      const red = await page.evaluate(() => document.querySelectorAll('#fuList .fu-w.over').length);
      check(`${label}: overdue in red`, () => assert.strictEqual(red, 1));
      const badge = await page.evaluate(() => document.getElementById('flwBadge').textContent);
      check(`${label}: badge counts due`, () => assert.strictEqual(badge, '1'));
      const inNav = await page.evaluate(() => /To follow up/.test((document.getElementById('subTabs') || {}).innerText || ''));
      check(`${label}: listed in the Leads section`, () => assert.ok(inNav));
      // add
      await page.fill('#fuName', 'New Ned'); await page.fill('#fuWhen', '2027-01-10T18:30'); await page.fill('#fuCtx', 'Wants to start after holidays');
      await page.click('#fuAdd'); await page.waitForTimeout(200);
      const added = await page.evaluate(() => window.__mock.__tables.hq_followups.find(r => r.data && r.data.name === 'New Ned'));
      check(`${label}: add saves`, () => assert.ok(added && added.data.context === 'Wants to start after holidays' && added.data.done === false));
      // done + snooze
      await page.click('[data-fu="done"][data-id="a"]'); await page.waitForTimeout(150);
      const a = await page.evaluate(() => window.__mock.__tables.hq_followups.find(r => r.id === 'a').data);
      check(`${label}: done writes`, () => assert.ok(a.done === true && a.doneAt));
      const before = await page.evaluate(() => window.__mock.__tables.hq_followups.find(r => r.id === 'b').data.dueAt);
      await page.click('[data-fu="week"][data-id="b"]'); await page.waitForTimeout(150);
      const after = await page.evaluate(() => window.__mock.__tables.hq_followups.find(r => r.id === 'b').data.dueAt);
      check(`${label}: +1 week`, () => assert.strictEqual(new Date(after) - new Date(before), 7 * day));
      const t2 = await page.evaluate(() => document.getElementById('viewFollowups').innerText);
      check(`${label}: no NaN/undefined`, () => assert.ok(!/\bNaN\b|undefined|Invalid Date/.test(t2), t2));
      if (width < 500) {
        const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(`${label}: no horizontal scroll`, () => assert.ok(ov <= 0, 'overflow ' + ov + 'px'));
      }
      check(`${label}: no console errors`, () => assert.deepStrictEqual(log.errors, []));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `followups-${width}-${dark ? 'dark' : 'light'}.png`), fullPage: false });
      await context.close();
    }
    // limited role cannot see it
    const { context, page } = await open(browser, url, { role: 'limited' });
    const hidden = await page.evaluate(() => { var b = document.querySelector('#tabRow .tab[data-view="followups"]'); return document.getElementById('viewFollowups').hidden; });
    check('limited: page stays hidden', () => assert.ok(hidden));
    await context.close();
  } finally { await browser.close(); srv.close(); }
  console.log(`followups: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
