// Playwright tests for the clean Content Engine (30 Nov 2026), on MOCK data (no network).
//   node tests/content-clean.test.js [--shots dir]
// Checks: the reel page picks a version and posts it with no trials (right row), skips running trials, scheduled = pull first,
// posted/started rows can't be double-booked, film/edit/post days, the 10-day plan, YouTube add/edit/day/remove,
// viewer sees no write controls, no console errors, no NaN/undefined, no sideways scroll and 44px targets on a phone.
'use strict';
const path = require('path'), fs = require('fs'), http = require('http'), assert = require('assert');
const pw = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2), SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const NOW = '2026-11-30T01:00:00Z'; // Mon 30 Nov, 12pm Sydney
const ver = (v, n, bet) => ({ v, diff: 'cut: hook ' + n, file: `exports/x/${v}.mp4`, mediaUrl: `https://media.example/${v}.mp4`, mediaId: 'm' + v, coverUrl: null, ...(bet ? { bet: true } : {}) });
const three = () => [ver('v9', 1, true), ver('v10', 2), ver('v11', 3)];
const row = (id, d) => ({ id, data: Object.assign({ status: 'to_film', date: '2026-12-02', weekStart: '2026-11-30', slot: 'high', title: 'Reel ' + id, format: 'F7', hooks: ['First hook line', 'Second hook line', 'Third hook line'], script: 'some words here' }, d) });
const fx = () => ({ cta_links: [], app_sessions: [], dm_threads: [], dm_daily: [], contacts: [], tf_responses: [], tf_daily: [], ig_stories: [], ig_posts: [], ig_account_daily: [], posts: [], script_reviews: [],
  meta: [{ id: 'posting', data: { outstand: { accounts: { INSTAGRAM: 'a', TIKTOK: 'b' } } } }],
  content_queue: [
    row('pulled', { status: 'approved', date: '2026-11-18', trialChoice: 'off', video: { file: 'exports/x/v9.mp4', storagePath: 'old/v9.mp4', variants: three() }, posting: { status: 'cancelled', cancelledAt: '2026-11-14T00:00:00Z', plannedFor: '2026-11-18T08:00:00Z', trials: [{ v: 'v9', postId: 'p1', cancelled: true }] } }),
    row('spare', { status: 'awaiting_approval', video: { file: 'exports/x/v9.mp4', variants: [ver('v9', 1, true)], spare: [ver('v10', 2)] } }),
    row('trialing', { status: 'trialing', video: { file: 'exports/x/v9.mp4', variants: three() }, posting: { status: 'trialing', plannedFor: '2026-12-02T08:00:00Z', trials: [{ v: 'v9', postId: 'p9', postedAt: '2026-11-29T08:00:00Z' }, { v: 'v10', postId: 'p10', scheduledFor: '2026-12-01T08:00:00Z' }] } }),
    row('sched', { status: 'scheduled', date: '2026-12-01', video: { file: 'exports/x/v9.mp4', variants: three() }, posting: { status: 'scheduled', version: 'v10', postId: 'p5', scheduledFor: '2026-12-01T08:15:00Z' } }),
    row('posted', { status: 'posted', video: { variants: three() }, posting: { status: 'posted', postedAt: '2026-11-29T08:00:00Z', permalinks: { instagram: 'https://www.instagram.com/reel/AAA/' } } }),
    row('film', { date: '2026-12-04', filmDate: '2026-12-01' }),
    row('loose', { date: '2026-11-13' }),
    row('open1', { status: 'needs_script', title: 'Open slot', script: '', date: '2026-12-03' }),
    row('open2', { status: 'needs_script', title: 'Open slot', script: '', date: '2026-12-05' }),
  ] });
const mockSrc = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let passed = 0, failed = 0;
function check(name, fn) { try { fn(); passed++; } catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + (e && e.message)); } }
function serve() { return new Promise(res => { const srv = http.createServer((req, r) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript' }[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }); srv.listen(0, '127.0.0.1', () => res({ srv, url: 'http://127.0.0.1:' + srv.address().port })); }); }
async function open(browser, url, { width = 1280, dark = true, role = 'admin', data = fx() } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: dark ? 'dark' : 'light', timezoneId: 'UTC', hasTouch: width < 500, isMobile: width < 500 });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.fulfill({ status: 200, contentType: /\.js(\?|$)/.test(r.request().url()) ? 'application/javascript' : (/\.mp4/.test(r.request().url()) ? 'video/mp4' : 'text/css'), body: '' }));
  const page = await context.newPage(), errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.addInitScript({ content: mockSrc + `;(function(){ try{ localStorage.setItem('hqTheme','${dark ? 'dark' : 'light'}'); }catch(e){} var t0=Date.now(), base=${Date.parse(NOW)}, R=Date; function now(){ return base+(R.now()-t0); } function M(){ if(arguments.length) return new (Function.prototype.bind.apply(R,[null].concat([].slice.call(arguments))))(); return new R(now()); } M.now=now; M.parse=R.parse; M.UTC=R.UTC; M.prototype=R.prototype; window.Date=M;
    var c=makeMockClient(${JSON.stringify(data)}); window.__mock=c; window.__HQ_TEST={ client:c, user:{id:'u1', email:'jordan.tornatore@gmail.com'}, profile:{role:'${role}', display_name:'X'} }; })();` });
  await page.goto(url + '/index.html', { waitUntil: 'load' }); await page.waitForFunction(() => window.__hq && window.__hq.state); await page.waitForTimeout(300);
  await page.evaluate(() => window.__hq.setView('content')); await page.waitForTimeout(250);
  return { context, page, errors };
}
const get = (page, id) => page.evaluate(i => { const r = window.__mock.__tables.content_queue.find(x => x.id === i); return r && r.data; }, id);
const ytRow = page => page.evaluate(() => { const r = window.__mock.__tables.meta.find(x => x.id === 'youtubePlan'); return r ? r.data.items : null; });
const openReel = async (page, id) => { await page.evaluate(() => { const x = document.getElementById('ceSheetClose'); if (x) x.click(); }); await page.evaluate(i => { const b = document.createElement('button'); b.setAttribute('data-ce-open', i); document.getElementById('ceRoot').appendChild(b); b.click(); b.remove(); }, id); await page.waitForTimeout(150); };
const clean = t => !/\bNaN\b|undefined|\[object|null\b/.test(t);

(async () => {
  const { srv, url } = await serve();
  const browser = await pw.chromium.launch(process.env.HQ_CHROME ? { executablePath: process.env.HQ_CHROME } : {});
  for (const dark of [true, false]) {
    const { context, page, errors } = await open(browser, url, { dark });
    const L = dark ? 'dark: ' : 'light: ';
    const txt = await page.textContent('#ceRoot');
    check(L + 'opens on the plan', () => assert.ok(/Next 10 days/.test(txt) && /Ready for you/.test(txt)));
    check(L + 'plan text clean', () => assert.ok(clean(txt), txt.slice(0, 300)));
    check(L + 'empty slots hidden', () => assert.ok(!/Empty slot\b(?!s)/.test(txt.replace(/empty slots?/g, ''))));
    const ready = await page.$$eval('.ce-pl-ready', l => l.map(x => x.innerText.replace(/\n/g, ' ')));
    check(L + 'ready list', () => { assert.ok(ready.some(x => /Reel pulled.*Pulled, pick a version/.test(x)), ready.join('|')); assert.ok(ready.some(x => /Reel spare.*Pick a version/.test(x))); assert.ok(!ready.some(x => /sched|trialing|posted/.test(x))); });
    const day1 = await page.$$eval('.ce-pl-day', l => l.map(x => x.innerText.replace(/\n/g, ' ')));
    check(L + '10 days', () => assert.strictEqual(day1.length, 10));
    check(L + 'film + scheduled on 1 Dec', () => assert.ok(/Film Reel film/.test(day1[1]) && /Post Reel sched 7:15pm · scheduled/.test(day1[1]), day1[1]));
    check(L + 'post day on 4 Dec', () => assert.ok(/Post Reel film/.test(day1[4]), day1[4]));
    const loose = await page.textContent('.ce-pl-loose'); check(L + 'overdue reel listed under No day yet', () => assert.ok(/Reel loose/.test(loose) && !/Reel pulled/.test(loose)));
    await page.click('[data-ce-plempty]'); const n = await page.$$eval('.ce-pl-row.k-empty', l => l.length); check(L + '2 empty slots', () => assert.strictEqual(n, 2)); await page.click('[data-ce-plempty]');
    const vis = await page.$$eval('#ceViewSeg button', l => l.filter(b => b.offsetParent).map(b => b.textContent)); check(L + 'four tabs', () => assert.deepStrictEqual(vis, ['Plan', 'Calendar', 'Idea Bank', 'More']));
    await page.click('#ceMoreBtn'); const vis2 = await page.$$eval('#ceViewSeg button', l => l.filter(b => b.offsetParent).length); check(L + 'More shows the rest', () => assert.strictEqual(vis2, 9)); await page.click('#ceMoreBtn');
    for (const v of ['calendar', 'ideas', 'library', 'week', 'perf', 'scan', 'magnets', 'plan']) { await page.evaluate(x => document.querySelector('#ceViewSeg [data-ceview="' + x + '"]').click(), v); await page.waitForTimeout(60); }
    // ---- pick a version, skip trials
    await page.click('.ce-pl-ready:has-text("Reel pulled")'); await page.waitForTimeout(150);
    const hero = await page.innerText('.ce-hero');
    check(L + 'hero says it was pulled + versions show their hooks', () => assert.ok(/It was pulled/.test(hero) && /First hook line/.test(hero) && /Third hook line/.test(hero), hero));
    check(L + 'default: no trials', () => assert.ok(/Post v9 · /.test(hero) && /No trials\. Goes to/.test(hero)));
    const shut = await page.$$eval('#ceSheet .ce-sec', l => l.filter(d => d.open).length); check(L + 'details folded', () => assert.strictEqual(shut, 0));
    await page.click('.ce-hero [data-ce-edit="sound"]'); await page.waitForTimeout(150); const se = await page.$('#ceSheet [data-ce-editor="sound"]'); check(L + 'music button on top opens the song picker', () => assert.ok(se));
    await openReel(page, 'pulled');
    await page.click('[data-ce-pickv="v10"]'); await page.selectOption('[data-ce-pickday]', '2026-12-02'); await page.selectOption('[data-ce-picktime]', '19:00');
    const btn = await page.innerText('[data-ce-postver]'); check(L + 'button names version and time', () => assert.ok(/^Post v10 · Wed 2 Dec 7:00pm$/i.test(btn.trim()), btn));
    const src = await page.getAttribute('.ce-hero video', 'src'); check(L + 'video is v10', () => assert.ok(/v10\.mp4/.test(src)));
    const before = await get(page, 'pulled'); check(L + 'picking alone writes nothing', () => assert.strictEqual(before.video.file, 'exports/x/v9.mp4'));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/reel-${dark ? 'dark' : 'light'}.png` });
    await page.click('[data-ce-postver]'); await page.waitForTimeout(300);
    const r = await get(page, 'pulled');
    check(L + 'saved row', () => { assert.strictEqual(r.status, 'approved'); assert.strictEqual(r.trialChoice, 'off'); assert.strictEqual(r.video.file, 'exports/x/v10.mp4'); assert.strictEqual(r.video.outstandMediaId, 'mv10'); assert.ok(!('storagePath' in r.video)); assert.deepStrictEqual(r.video.variants.map(x => [x.v, x.bet]), [['v9', false], ['v10', true], ['v11', false]]);
      assert.strictEqual(r.posting.plannedFor, '2026-12-02T08:00:00.000Z'); assert.ok(Date.parse(r.posting.movedAt) > Date.parse(r.posting.cancelledAt)); assert.ok(Date.parse(r.approval.approvedAt) > Date.parse(r.posting.cancelledAt)); assert.strictEqual(r.date, '2026-12-02'); assert.strictEqual(r.day, 'wed'); assert.strictEqual(r.weekStart, '2026-11-30'); assert.strictEqual(r.script, 'some words here'); assert.deepStrictEqual(r.posting.trials, [{ v: 'v9', postId: 'p1', cancelled: true }]); });
    const msg = await page.innerText('#ceSheet'); check(L + 'says it is set', () => assert.ok(/v10 is set for Wed 2 Dec/.test(msg)));
    await page.click('#ceSheetClose'); await page.waitForTimeout(100); const after = await page.innerText('.ce-pl'); check(L + 'leaves Ready, sits on its day', () => assert.ok(!/Pulled, pick a version/.test(after) && /Reel pulled\s+7:00pm · booking/.test(after), after.slice(0, 400)));
    await openReel(page, 'pulled'); const again = await page.innerText('.ce-hero'); check(L + 'reopened: set, change possible', () => assert.ok(/Set for Wed 2 Dec 7:00pm/.test(again) && /Change to v10/.test(again) && !/It was pulled/.test(again), again));
    // ---- spare versions are pickable
    await openReel(page, 'spare'); const sv = await page.$$eval('.ce-pick', l => l.map(x => x.getAttribute('data-ce-pickv'))); check(L + 'spares listed', () => assert.deepStrictEqual(sv, ['v9', 'v10']));
    await page.click('[data-ce-pickv="v10"]'); await page.click('[data-ce-postver]'); await page.waitForTimeout(250);
    const sp = await get(page, 'spare'); check(L + 'spare becomes the version', () => { assert.strictEqual(sp.video.file, 'exports/x/v10.mp4'); assert.strictEqual(sp.status, 'approved'); assert.strictEqual(sp.video.spare.length, 0); assert.strictEqual(sp.video.variants.length, 2); });
    // ---- trials on
    await page.click('[data-ce-how="trial"]'); await page.click('[data-ce-trialgo]'); await page.waitForTimeout(200); const tg = await get(page, 'spare'); check(L + 'trials on', () => assert.strictEqual(tg.trialChoice, 'on'));
    // ---- skip running trials
    await openReel(page, 'trialing'); const th = await page.innerText('.ce-hero'); check(L + 'trialing offers skip', () => assert.ok(/Skip trials, post v9/.test(th) && /Trials already out stay up/.test(th), th));
    await page.click('[data-ce-pickv="v11"]'); await page.selectOption('[data-ce-pickday]', '2026-12-03'); await page.selectOption('[data-ce-picktime]', '18:00'); await page.click('[data-ce-postver]'); await page.waitForTimeout(250);
    const t = await get(page, 'trialing'); check(L + 'skip saved', () => { assert.strictEqual(t.status, 'trialing'); assert.strictEqual(t.posting.cancelRequested, true); assert.strictEqual(t.posting.skipTrials.v, 'v11'); assert.strictEqual(t.posting.skipTrials.at, '2026-12-03T07:00:00.000Z'); assert.strictEqual(t.video.file, 'exports/x/v11.mp4'); assert.strictEqual(t.trialChoice, 'off'); assert.strictEqual(t.posting.trials.length, 2); });
    // ---- scheduled: pull first; posted: nothing to press
    await openReel(page, 'sched'); const sh = await page.innerText('.ce-hero'), sb = await page.$$('[data-ce-postver]'); check(L + 'scheduled', () => assert.ok(/Posts .*7:15pm.*v10/.test(sh.replace(/\n/g, ' ')) && /Pull it to change the version/.test(sh) && !sb.length, sh));
    const ssrc = await page.getAttribute('.ce-hero video', 'src'); check(L + 'scheduled shows its version', () => assert.ok(/v10/.test(ssrc)));
    await openReel(page, 'posted'); const ph = await page.innerText('.ce-hero'), pb = await page.$$('[data-ce-postver]'); check(L + 'posted', () => assert.ok(/Posted/.test(ph) && !pb.length)); const po = await page.$$eval('#ceSheet .ce-sec', l => l.filter(d => d.open).map(d => d.querySelector('span').textContent)); check(L + 'results open', () => assert.deepStrictEqual(po, ['Results']));
    // ---- the Mac booked it meanwhile: refuse
    await openReel(page, 'pulled'); await page.evaluate(() => { const x = window.__mock.__tables.content_queue.find(q => q.id === 'pulled'); x.data = Object.assign({}, x.data, { status: 'scheduled', posting: Object.assign({}, x.data.posting, { status: 'scheduled' }) }); }); if (await page.$('[data-ce-postver]')) { await page.click('[data-ce-postver]'); await page.waitForTimeout(250); } const rf = await page.innerText('#ceSheet'); const rq = await get(page, 'pulled'); check(L + 'no double booking', () => { assert.ok(/already scheduled|Pull it to change/.test(rf), rf.slice(0, 300)); assert.strictEqual(rq.status, 'scheduled'); });
    // ---- plan days for a reel with no video
    await openReel(page, 'film'); await page.selectOption('[data-ce-pday-edit="film"]', '2026-12-02'); await page.waitForTimeout(150); let f = await get(page, 'film'); check(L + 'edit day', () => assert.strictEqual(f.editDate, '2026-12-02'));
    await page.selectOption('#ceSheet [data-ce-pday-film="film"]', '2026-12-03'); await page.waitForTimeout(150); f = await get(page, 'film'); check(L + 'film day', () => assert.strictEqual(f.filmDate, '2026-12-03'));
    await page.click('#ceSheetClose'); await page.waitForTimeout(100); const days = await page.$$eval('.ce-pl-day', l => l.map(x => x.innerText.replace(/\n/g, ' '))); check(L + 'plan follows', () => assert.ok(/Edit Reel film/.test(days[2]) && /Film Reel film/.test(days[3]), days.slice(1, 4).join('|')));
    // fold stays open across a refresh; sections still hold their controls
    await openReel(page, 'loose'); await page.click('#ceSheet .ce-sec:has-text("Script & hooks") > summary'); await page.evaluate(() => window.__hq.renderNow ? window.__hq.renderNow('content') : window.__hq.setView('content')); await page.waitForTimeout(100); const still = await page.$eval('#ceSheet .ce-sec:has-text("Script & hooks")', d => d.open); check(L + 'fold stays open', () => assert.ok(still)); await page.click('#ceSheetClose');
    // ---- editing notes: edit on the reel page, survives refresh, and while adding footage
    await openReel(page, 'film'); const no = await page.$eval('#ceSheet .ce-sec:has-text("Editing notes")', d => d.open); check(L + 'notes open on an unedited reel', () => assert.ok(no));
    const calls = () => page.evaluate(() => window.__inv.filter(x => x.n === 'content-update'));
    await page.evaluate(() => { window.__inv = []; window.__mock.functions = { invoke: async (n, o) => { window.__inv.push({ n, b: o.body }); return { data: { ok: true, saved: o.body.fields }, error: null }; } }; });
    await page.fill('[data-ce-notes="film"]', 'Text at 0:03\nCalorie counter at the bottom'); await page.evaluate(() => window.__hq.setView('content')); await page.waitForTimeout(80); const nk = await page.inputValue('[data-ce-notes="film"]'); check(L + 'a refresh keeps the typing', () => assert.ok(/Calorie counter/.test(nk)));
    await page.waitForTimeout(2500); let inv = await calls(); check(L + 'notes save themselves', () => assert.ok(inv.some(x => x.b.id === 'film' && Object.keys(x.b.fields).join() === 'editNotes' && /Calorie counter/.test(x.b.fields.editNotes)), JSON.stringify(inv)));
    const n0 = inv.length; await page.click('[data-ce-notesave="film"]'); await page.waitForTimeout(200); inv = await calls(); check(L + 'no double save', () => assert.strictEqual(inv.length, n0));
    await page.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-ce-addmore', 'film'); document.getElementById('ceSheet').appendChild(b); b.click(); }); await page.waitForTimeout(150); const am = await page.inputValue('.ce-add [data-ce-notes="film"]'); check(L + 'add-footage sheet has the notes', () => assert.ok(/Calorie counter/.test(am)));
    await page.fill('.ce-add [data-ce-notes="film"]', am + '\nmore'); await page.click('[data-ce-notesave="film"]'); await page.waitForTimeout(300); inv = await calls(); check(L + 'saves from the add-footage sheet', () => assert.ok(/more$/.test(inv[inv.length - 1].b.fields.editNotes)));
    await page.click('#ceSheetClose'); await openReel(page, 'posted'); const pn = await page.$$('[data-ce-notes]'); check(L + 'posted reel: read only', () => assert.strictEqual(pn.length, 0)); await page.click('#ceSheetClose');
    // ---- YouTube
    await page.click('[data-ce-ytnew]'); await page.fill('[data-ce-ytform] [name=title]', 'Why you look skinny fat'); await page.fill('[data-ce-ytform] [name=filmDate]', '2026-12-01'); await page.fill('[data-ce-ytform] [name=editDate]', '2026-12-03'); await page.fill('[data-ce-ytform] [name=postDate]', '2026-12-06'); await page.selectOption('[data-ce-ytform] [name=stage]', 'film'); await page.click('[data-ce-ytform] [type=submit]'); await page.waitForTimeout(250);
    let y = await ytRow(page); check(L + 'YouTube saved with no video', () => { assert.strictEqual(y.length, 1); assert.strictEqual(y[0].postDate, '2026-12-06'); assert.strictEqual(y[0].stage, 'film'); });
    const yd = await page.$$eval('.ce-pl-day', l => l.map(x => x.innerText.replace(/\n/g, ' '))); check(L + 'YouTube on its three days', () => assert.ok(/Film YT\s?Why you/.test(yd[1]) && /Edit YT\s?Why you/.test(yd[3]) && /Post YT\s?Why you.*To film/.test(yd[6]), [yd[1], yd[3], yd[6]].join('|')));
    const cq = await page.evaluate(() => window.__mock.__tables.content_queue.length); check(L + 'YouTube never enters the reel queue', () => assert.strictEqual(cq, 9));
    await page.click('.ce-pl-row[data-ce-ytopen]'); await page.selectOption('[data-ce-ytform] [name=stage]', 'posted'); await page.click('[data-ce-ytform] [type=submit]'); await page.waitForTimeout(250); y = await ytRow(page); check(L + 'YouTube edit', () => assert.strictEqual(y[0].stage, 'posted'));
    await page.click('[data-ce-ytnew]'); await page.fill('[data-ce-ytform] [name=title]', 'No day video'); await page.click('[data-ce-ytform] [type=submit]'); await page.waitForTimeout(250); const ls = await page.textContent('.ce-pl-loose'); check(L + 'undated YouTube listed', () => assert.ok(/No day video/.test(ls)));
    await page.selectOption('[data-ce-ytday-filmDate]', '2026-12-02'); await page.waitForTimeout(250); y = await ytRow(page); check(L + 'YouTube film day', () => assert.strictEqual(y[1].filmDate, '2026-12-02'));
    await page.click('.ce-pl-row[data-ce-ytopen="' + y[1].id + '"]'); await page.click('[data-ce-ytdel]'); await page.click('[data-ce-ytdel]'); await page.waitForTimeout(250); y = await ytRow(page); check(L + 'YouTube remove', () => assert.strictEqual(y.length, 1));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-${dark ? 'dark' : 'light'}.png`, fullPage: true });
    check(L + 'no console errors', () => assert.deepStrictEqual(errors.filter(e => !/media|ERR_|Failed to load/.test(e)), []));
    await context.close();
  }
  { const { context, page, errors } = await open(browser, url, { width: 390 });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const small = sel => page.$$eval(sel, l => l.filter(x => x.offsetParent && x.getBoundingClientRect().height < 43.5).map(x => x.outerHTML.slice(0, 90)));
    let w = await wide(); check('phone: no sideways scroll', () => assert.ok(w <= 0, w)); let sm = await small('.ce-pl button, .ce-pl select, .ce-pl input'); check('phone: 44px plan', () => assert.deepStrictEqual(sm, []));
    await page.tap('[data-ce-ytnew]'); await page.waitForTimeout(100); w = await wide(); check('phone: YouTube form fits', () => assert.ok(w <= 0, w)); const fw = await page.$eval('.ce-yt-form', f => [].some.call(f.querySelectorAll('.input'), i => i.getBoundingClientRect().right > f.getBoundingClientRect().right)); check('phone: form inputs inside', () => assert.ok(!fw)); if (SHOTS) await page.screenshot({ path: SHOTS + '/yt-phone.png' }); await page.tap('[data-ce-ytclose]');
    await page.tap('.ce-pl-ready:has-text("Reel pulled")'); await page.waitForTimeout(200); const ov = await page.$eval('.ce-sheet-card', c => c.scrollWidth - c.clientWidth); check('phone: reel page fits', () => assert.ok(ov <= 0, ov)); sm = await small('.ce-hero button, .ce-hero select, .ce-sec > summary'); check('phone: 44px reel', () => assert.deepStrictEqual(sm, []));
    await page.tap('[data-ce-pickv="v11"]'); await page.waitForTimeout(100); const b = await page.innerText('[data-ce-postver]'); check('phone: pick', () => assert.ok(/v11/.test(b))); if (SHOTS) await page.screenshot({ path: SHOTS + '/reel-phone.png' });
    check('phone: no errors', () => assert.deepStrictEqual(errors.filter(e => !/media|ERR_|Failed to load/.test(e)), [])); await context.close(); }
  { const { context, page } = await open(browser, url, { role: 'setter' }); const c = await page.$$eval('[data-ce-ytnew],[data-ce-newreel],[data-ce-pday-film],[data-ce-postver]', l => l.length); check('viewer: no write controls', () => assert.strictEqual(c, 0)); await context.close(); }
  await browser.close(); srv.close(); console.log(`content-clean: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
