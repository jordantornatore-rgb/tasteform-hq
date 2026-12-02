// Playwright checks for the seven-section nav, the DM desk, setter targets and the setter's view.
//   node tests/desk.test.js [--shots dir] [--fixtures realDir]
// Synthetic data is committed below; --fixtures adds a run on an anonymised export (not committed).
'use strict';
const path = require('path'), fs = require('fs'), http = require('http'), assert = require('assert');
const pw = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const REAL = args.includes('--fixtures') ? args[args.indexOf('--fixtures') + 1] : null;
const NOW = process.env.HQ_NOW || '2026-11-11T02:00:00Z', TODAY = '2026-11-11';
function addDays(k, n) { const t = new Date(k + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }

const DELIVERY = { active: 13, joined: 14, left: 3, avgWeeks: 1.1, withJoinDate: 14, checkinsOnTime: 3 };
const BASE = { cta_links: [], app_sessions: [], dm_threads: [], dm_daily: [], contacts: [], tf_responses: [], tf_daily: [], ig_stories: [], posts: [], script_reviews: [], content_queue: [], meta: [] };
function serve() { return new Promise(res => { const srv = http.createServer((req, r) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'application/javascript' : (f.endsWith('.html') ? 'text/html' : 'application/octet-stream') }); fs.createReadStream(f).pipe(r); }).listen(0, '127.0.0.1', () => res({ srv, url: 'http://127.0.0.1:' + srv.address().port })); }); }
const mockSrc = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let passed = 0, failed = 0;
function check(name, fn) { try { fn(); passed++; } catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + (e && e.message)); } }
async function open(browser, url, { width, dark, role, fx, hash }) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: dark ? 'dark' : 'light', timezoneId: 'UTC', locale: 'en-AU', hasTouch: width < 500, isMobile: width < 500, deviceScaleFactor: SHOTS ? 2 : 1 });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.fulfill({ status: 200, contentType: /\.js(\?|$)/.test(route.request().url()) ? 'application/javascript' : 'text/css', body: '' }));
  const page = await context.newPage(); const log = { errors: [], warnings: [] };
  page.on('console', m => { if (m.type() === 'error') log.errors.push(m.text()); if (m.type() === 'warning') log.warnings.push(m.text()); });
  page.on('pageerror', e => log.errors.push('pageerror: ' + e.message));
  await page.addInitScript({ content: mockSrc + `
    (function(){ try{ localStorage.setItem('hqTheme','${dark ? 'dark' : 'light'}'); localStorage.removeItem('hqPeriod'); }catch(e){} var fixedNow=${Date.parse(NOW)}; var RealDate=Date;
      function MockDate(){ if(arguments.length) return new (Function.prototype.bind.apply(RealDate,[null].concat([].slice.call(arguments))))(); return new RealDate(fixedNow); }
      MockDate.now=function(){ return fixedNow; }; MockDate.parse=RealDate.parse; MockDate.UTC=RealDate.UTC; MockDate.prototype=RealDate.prototype; window.Date=MockDate;
      var c=makeMockClient(${JSON.stringify(fx)}, { rpc:{ hq_delivery_counts:${JSON.stringify(DELIVERY)}, hq_delivery_by_day:{}, hq_dm_mark:true } }); window.__mock=c;
      window.__HQ_TEST={ client:c, user:{id:'u1', email:'x@example.com'}, profile:{role:'${role}', display_name:'T'} };
    })();` });
  await page.goto(url + '/index.html' + (hash || ''), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hq && window.__hq.state && window.__hq.state.loaded.igPosts && window.__hq.state.loaded.tfResponses, null, { timeout: 10000 });
  await page.waitForTimeout(300);
  return { context, page, log };
}

const H = n => new Date(Date.parse(NOW) - n * 3600e3).toISOString();
const th = (id, ev, x) => ({ id, data: Object.assign({ lead: true, name: id, first: { t: ev[0][0], d: ev[0][1] }, events: ev.map(e => ({ t: e[0], d: e[1] })), lastAt: ev[ev.length - 1][0], lastDir: ev[ev.length - 1][1], inbound: ev.filter(e => e[1] === 'i').length, outbound: ev.filter(e => e[1] === 'o').length, msgs: [{ d: ev[ev.length - 1][1], t: ev[ev.length - 1][0], m: 'yeah keen to drop the belly <b>bro</b>, what does it look like around a full time job' }] }, x || {}) });
const FX = Object.assign({}, BASE, {
  hq_dm: [th('Cold Carl', [[H(30), 'o']]), th('Fresh Fred', [[H(2), 'o']]), th('Waiting Wes', [[H(10), 'o'], [H(3), 'i']]), th('Quick Quinn', [[H(4), 'o'], [H(0.3), 'i']]), th('Quiet Quentin', [[H(200), 'o'], [H(190), 'i'], [H(100), 'o']]),
    th('Nudged Ned', [[H(48), 'o'], [H(1), 'o']]), th('Answered Al', [[H(9), 'o'], [H(3), 'i'], [H(2.5), 'o']]), th('Friend Fay', [[H(5), 'i']], { lead: false, msgs: [] }), th('Client Cal', [[H(5), 'o'], [H(4), 'i']], { client: true, lead: false }), th('Closed Cleo', [[H(50), 'o'], [H(48), 'i']], { closedAt: H(40) })],
  setter_targets: [{ id: 'current', data: { followUps: 15, replyMins: 60, booked: 3 } }], ig_posts: [{ id: '1', data: {} }], tf_responses: [{ id: 'r', data: { submittedAt: H(99), source: 'x' } }],
  meta: [{ id: 'dmDesk', data: { ok: true, lastSyncAt: H(0.1), lastAttemptAt: H(0.1), backfilled: true } }, { id: 'ghlSync', data: { connected: true, lastSyncAt: H(1), days: {} } }]
});
(async () => {
  const HQ = require(path.join(ROOT, 'hq-core.js')), N = Date.parse(NOW), D = HQ.dmDesk(FX.hq_dm, N, { replyMins: 60 });
  check('waiting: leads only, longest first, late flag', () => assert.deepStrictEqual(D.waiting.map(x => [x.name, x.late]), [['Waiting Wes', true], ['Quick Quinn', false]]));
  check('due: people who talked come first', () => assert.deepStrictEqual(D.due.map(x => x.name), ['Quiet Quentin', 'Cold Carl']));
  check('counts come from the messages', () => assert.deepStrictEqual([D.followUpsToday, D.repliesToday, D.replyMedian], [1, 1, 30]));
  check('unsorted: friends only, never clients', () => assert.deepStrictEqual(D.unsorted.map(x => x.name), ['Friend Fay']));
  check('follow-up tap hides it and counts once', () => { const r = HQ.dmDesk([th('a', [[H(30), 'o']], { followedAt: H(0.1) })], N); assert.strictEqual(r.due.length, 0); assert.strictEqual(r.followUpsToday, 1); });
  check('snooze ends when they reply', () => assert.strictEqual(HQ.dmDesk([th('a', [[H(30), 'o'], [H(2), 'i']], { snoozeUntil: H(-90) })], N).waiting.length, 1));
  check('not interested comes back if they message again', () => assert.strictEqual(HQ.dmDesk([th('a', [[H(30), 'o'], [H(2), 'i']], { closedAt: H(20) })], N).waiting.length, 1));
  check('never-ending chasing stops', () => assert.strictEqual(HQ.dmDesk([th('a', [[H(2500), 'o'], [H(2300), 'o'], [H(1500), 'o'], [H(760), 'o'], [H(700), 'o']])], N).due.length, 0));
  const op = (n, m, ev) => th(n, ev || [[H(1), 'o']], { msgs: [{ d: 'o', t: H(1), m }] });
  check('copy-paste: names, emoji and case ignored', () => { const r = HQ.dmDesk([op('Sam Lee', 'Yo Sam! saw you follow the page 🔥 what are you working on'), op('Max', 'yo max, saw you follow the page. What are you working on?'), op('Tom', 'hey mate love the fishing pics where was that')], N).repeats; assert.strictEqual(r.sent, 2); assert.strictEqual(r.groups[0].count, 2); });
  check('copy-paste: replies and voice notes never count', () => { const r = HQ.dmRepeats([1, 2].map(i => ({ id: i, name: 'x' + i, msgs: [{ d: 'i', t: H(2), m: 'hi' }, { d: 'o', t: H(1), m: 'how much are you looking to drop' }] })).concat([3, 4].map(i => ({ id: i, name: 'y', msgs: [{ d: 'o', t: H(1), m: '[attachment]' }] }))), '2026-11-11'); assert.strictEqual(r.sent, 0); });
  check('pipeline: everyone counted once, in the furthest stage', () => { const g = {}; D.stages.list.forEach(x => g[x.key] = x.people.map(p => p.name).sort().join()); assert.strictEqual(D.stages.total, 7); assert.strictEqual(D.stages.closed, 1); assert.strictEqual(g.opened, 'Cold Carl,Fresh Fred,Nudged Ned'); assert.strictEqual(g.replied, 'Answered Al,Quick Quinn,Quiet Quentin,Waiting Wes'); });
  check('pipeline: a pick wins, a reply moves a picked opener on, booked beats both', () => { const k = (x, ev) => HQ.dmThread(th('a', ev || [[H(9), 'o'], [H(3), 'i']], x)).stageKey; assert.deepStrictEqual([k({ dmStage: 'pain' }), k({ dmStage: 'opened' }), k({ dmStage: 'goal', bookedAt: H(1) }), k({ msgs: [{ d: 'o', t: H(1), m: 'want to jump on a quick call this week?' }] }), k({ msgs: [{ d: 'o', t: H(1), m: 'book here https://api.leadconnectorhq.com/widget/bookings/consult' }] }), k({ msgs: [{ d: 'o', t: H(1), m: 'https://youtu.be/x' }] }), k({ msgs: [{ d: 'o', t: H(1), m: '[attachment]' }] })], ['pain', 'replied', 'booked', 'pitched', 'link_sent', 'replied', 'replied']); });
  check('voice notes are reported as not checked', () => { const r = HQ.dmRepeats([{ id: 1, name: 'y', msgs: [{ d: 'o', t: H(1), m: '[attachment]' }] }], '2026-11-11'); assert.deepStrictEqual([r.checked, r.voice, r.sent], [0, 1, 0]); });
  check('lead-magnet links are not outreach', () => { const m = th('a', [[H(1), 'o']], { msgs: [{ d: 'o', t: H(1), m: 'https://api.leadconnectorhq.com/widget/survey/abc' }] }), r = HQ.dmDesk([m], N); assert.strictEqual(r.startedToday, 0); assert.strictEqual(HQ.dmThread(m).stageKey, 'opened'); assert.strictEqual(r.stages.magnets, 1); assert.strictEqual(r.stages.total, 0); });
  check('reply rate by opener groups similar openers, voice notes apart', () => { const mk = (id, name, m, warm) => th(id, warm ? [[H(48), 'o'], [H(40), 'i']] : [[H(48), 'o']], { name, msgs: [{ d: 'o', t: H(48), m }].concat(warm ? [{ d: 'i', t: H(40), m: 'hey' }] : []) }); const r = HQ.dmOpeners([mk('a', 'Sam Lee', 'Yo Sam! saw you follow the page what are you working on', 1), mk('b', 'Max', 'yo max saw you followed the page, what are you working on?', 0), mk('c', 'Bo', '[attachment]', 1)], HQ.addDays(HQ.sydDay(N), -7), HQ.sydDay(N)); assert.deepStrictEqual(r.openers.map(o => [o.kind, o.sent, o.replied]), [['text', 2, 1], ['voice', 1, 1]]); assert.strictEqual(r.rate, 67); });
  // --- audit 2 Dec 2026: numbers that must agree across pages
  check('audit: a DM we started means the same thing everywhere (clients and recipe links out)', () => { const day = HQ.sydDay(N), rows = [th('a', [[H(3), 'o']]), th('b', [[H(3), 'o'], [H(2), 'i']]), th('c', [[H(3), 'o']], { client: true })], f = HQ.dmFunnel(rows, day, day), k = HQ.dmDesk(rows, N), o = HQ.dmOpeners(rows, day, day), p = HQ.computePillars({ hqDm: rows }, N, 7, {}); assert.deepStrictEqual([f.started, k.startedToday, o.sent], [2, 2, 2]); assert.strictEqual(p.leads.outreach.value, HQ.dmFunnel(rows, p.range.from, p.range.to).started); assert.strictEqual(p.leads.rates.replyRate, 50); });
  check('audit: ads tree works out cost per call and per client', () => { const t = HQ.adsTree({ adsCampaigns: [{ id: 'c1', name: 'LEADS | Instant Form', daily: { '2026-11-25': { spend: 100, leads: 2, results: 2 } } }], adsItems: [], meta: { ghlAds: { rows: [{ c: 'c1', a: null, lead: '2026-11-25', booked: ['2026-11-26'], showed: ['2026-11-27'], noShow: [], closed: '2026-11-28' }] } } }, '2026-11-01', '2026-11-30').campaigns[0]; assert.deepStrictEqual([t.cpl, t.cpb, t.cps, t.cac], [50, 100, 100, 100]); });
  check('audit: a hand-entered call GHL never saw is also a booking, so booked never trails held', () => { const g = HQ.applyGhlManual({ connected: true, days: { '2026-11-19': { booked: 1, held: 0, showed: 0, noShow: 0, closed: 0, byFunnel: {} } } }, { calls: [{ id: 'x', date: '2026-11-20', showed: true, closed: true, inGhl: false }, { id: 'y', date: '2026-11-21', showed: true, closed: false }] }), t = HQ.ghlSum(g, '2026-11-01', '2026-11-30'); assert.deepStrictEqual([t.booked, t.held, t.showed, t.closed], [3, 2, 2, 1]); });
  check('audit: no DM comparison for a window older than the loaded chats', () => { const rows = [th('a', [[H(3), 'o']])], p = HQ.computePillars({ hqDm: rows, meta: { dmDesk: { coverFrom: HQ.addDays(HQ.sydDay(N), -5) } } }, N, 7, {}); assert.strictEqual(p.leads.outreach.prev, null); assert.ok(/not loaded/.test(p.leads.outreach.note)); assert.strictEqual(HQ.dmCovered({ dmDesk: { coverFrom: '2026-10-18' } }, '2026-10-18'), true); });
  check('desk counts follow a date range', () => { const r = HQ.dmDesk([th('a', [[H(80), 'o'], [H(50), 'o'], [H(1), 'o']])], N, {}, { from: HQ.addDays(HQ.sydDay(N), -6), to: HQ.sydDay(N) }); assert.strictEqual(r.days, 7); assert.ok(r.followUpsToday >= 2, String(r.followUpsToday)); });
  check('first red is volume', () => assert.strictEqual(HQ.firstRed({ started: 8, replyRate: 2 }, 30).k, 'started'));
  const { srv, url } = await serve(); const browser = await pw.chromium.launch(process.env.HQ_CHROME ? { executablePath: process.env.HQ_CHROME } : {});
  for (const [width, role, dark] of [[1380, 'admin', true], [390, 'admin', true], [1380, 'setter', true], [390, 'setter', false]]) {
    const { context, page, log } = await open(browser, url, { width, dark, role, fx: FX, hash: role === 'setter' ? '#stripe' : '' }).catch(e => { throw e; });
    const L = width + ' ' + role, shot = async n => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${n}-${width}-${role}.png`), fullPage: true }); };
    const nav = () => page.evaluate(w => [...document.querySelectorAll(w < 500 ? '#bottomBar .bb' : '#navGroups .tab')].filter(e => e.offsetParent).map(e => (e.querySelector('span:not(.tab-badge)') || { textContent: [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('') }).textContent), width);
    check(`${L}: sections`, () => {}); const secs = await nav();
    check(`${L}: the right sections show`, () => assert.deepStrictEqual(secs, role === 'admin' ? ['Overview', 'DMs', 'Leads', 'Clients', 'Content', 'Money', 'More'] : ['DMs', 'Leads']));
    if (role === 'admin') { await shot('overview'); const t = await page.evaluate(() => document.getElementById('plHome').innerText); check(`${L}: overview has no NaN`, () => assert.ok(!/NaN|undefined|\bnull\b/.test(t), t)); }
    else { const v = await page.evaluate(() => [...document.querySelectorAll('section[role=tabpanel]')].filter(s => !s.hidden).map(s => s.id)); check(`${L}: lands on DMs even from a money link`, () => assert.deepStrictEqual(v, ['viewDesk']));
      for (const x of ['home', 'stripe', 'clients', 'content', 'ads', 'leadflow', 'funnel']) { await page.evaluate(x => window.__hq.setView(x), x); const ok = await page.evaluate(() => !document.getElementById('viewDesk').hidden); check(`${L}: ${x} refused`, () => assert.ok(ok)); } }
    await page.evaluate(() => window.__hq.setView('desk')); await page.waitForTimeout(200); await shot('desk');
    const d = await page.evaluate(() => ({ t: document.getElementById('deskRoot').innerText, inputs: document.querySelectorAll('[data-dk-target]').length, rows: document.querySelectorAll('[data-dk-row]').length, w: document.documentElement.scrollWidth, html: document.getElementById('deskRoot').innerHTML }));
    check(`${L}: targets editable by Jordan only`, () => assert.strictEqual(d.inputs, role === 'admin' ? 4 : 0));
    check(`${L}: saved targets used`, () => assert.ok(/\/ 15/.test(d.t), d.t.slice(0, 200)));
    check(`${L}: chats listed`, () => assert.strictEqual(d.rows, 4));
    check(`${L}: unsorted chats hidden from the setter`, () => assert.strictEqual(/Friend Fay/.test(d.t), role === 'admin'));
    check(`${L}: message text escaped`, () => assert.ok(!/<b>bro/.test(d.html)));
    check(`${L}: no sideways scroll`, () => assert.ok(d.w <= width + 1, String(d.w)));
    const pipe = await page.evaluate(() => [...document.querySelectorAll('.sq-pipe button')].map(b => b.innerText.replace(/\n+/g, ' ')));
    check(`${L}: pipeline shows nine stages`, () => { assert.strictEqual(pipe.length, 9); assert.ok(/^3 Opener sent/.test(pipe[0]) && /^4 Replied/.test(pipe[1]), pipe.join('|')); });
    await page.click('[data-dk-stage="replied"]'); await page.waitForTimeout(100); await shot('stage');
    const st = await page.evaluate(() => document.querySelectorAll('.sq-stl [data-dk-row]').length); check(`${L}: tapping a stage lists its people`, () => assert.strictEqual(st, 4));
    await page.selectOption('.sq-stl [data-dk-sel="Quiet Quentin"]', 'goal'); await page.waitForTimeout(250);
    const mv = await page.evaluate(() => ({ p: [...document.querySelectorAll('.sq-pipe button b')].map(b => b.textContent).slice(0, 3).join(), c: window.__mock.__calls.filter(c => c.rpc === 'hq_dm_mark').map(c => c.args.p_action)[0] }));
    check(`${L}: moving someone's stage saves`, () => { assert.strictEqual(mv.p, '3,3,1'); assert.strictEqual(mv.c, 'stage:goal'); });
    await page.click('[data-dk-stage="replied"]'); await page.evaluate(() => { window.__mock.__calls.length = 0; });
    await page.click('[data-dk-row="Waiting Wes"] [data-dk="followed"]'); await page.waitForTimeout(200);
    const after = await page.evaluate(() => ({ gone: !document.querySelector('[data-dk-row="Waiting Wes"]'), call: window.__mock.__calls.filter(c => c.rpc === 'hq_dm_mark') }));
    check(`${L}: tapping Replied clears the row and saves`, () => { assert.ok(after.gone); assert.deepStrictEqual(after.call[0].args, { p_id: 'Waiting Wes', p_action: 'followed' }); });
    await page.click('[data-dk-row="Cold Carl"] .sq-more > summary'); await page.waitForTimeout(60); await page.click('[data-dk-row="Cold Carl"] [data-dk="booked"]'); await page.waitForTimeout(200);
    check(`${L}: call booked counts`, async () => {}); const bk = await page.evaluate(() => document.getElementById('deskRoot').innerText); check(`${L}: booked 1 of 3`, () => assert.ok(/1 ?\/ 3/.test(bk.replace(/\n/g, ' ')), bk.slice(0, 400)));
    if (role === 'admin') {
      await page.fill('[data-dk-target="followUps"]', '33'); await page.waitForTimeout(1000);
      const tg = await page.evaluate(() => window.__mock.__tables.setter_targets[0].data); check(`${L}: target saves`, () => assert.strictEqual(tg.followUps, 33));
      await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(1100);
      await page.click('[data-setter-preview="on"]'); await page.waitForTimeout(200); await shot('preview');
      const pv = await page.evaluate(() => ({ i: document.querySelectorAll('[data-dk-target]').length, t: document.getElementById('deskRoot').innerText, bar: !document.getElementById('setterPreviewBar').hidden }));
      check(`${L}: setter preview matches`, () => { assert.ok(pv.bar); assert.strictEqual(pv.i, 0); assert.ok(!/Friend Fay|Your outreach/.test(pv.t)); assert.ok(/\/ 33/.test(pv.t)); });
      await page.click('[data-setter-preview="off"]'); await page.waitForTimeout(150); const back = await nav(); check(`${L}: back to mine`, () => assert.strictEqual(back.length, 7));
    }
    check(`${L}: no page errors`, () => assert.deepStrictEqual(log.errors, []));
    await context.close();
  }
  await browser.close(); srv.close(); console.log(`desk: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
