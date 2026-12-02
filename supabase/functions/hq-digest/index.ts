// HQ morning digest, emailed to Jordan through GoHighLevel. pg_cron calls it at 20:15 and 21:15 UTC; it only sends when it is
// 7am in Sydney, once per Sydney day, so nobody can make it send extra. Same maths as the dashboard (hq-core.js from the live site).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const CORE = "https://jordantornatore-rgb.github.io/tasteform-hq/hq-core.js", SITE = "https://jordantornatore-rgb.github.io/tasteform-hq/#home";
const GHL = "https://services.leadconnectorhq.com", LOC = "eeJATFo8DFPd1KxRMuDw";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
// deno-lint-ignore no-explicit-any
type J = any;
async function table(name: string) {
  const out: J[] = [];
  for (let f = 0; f < 20000; f += 1000) {
    const { data, error } = await sb.from(name).select("id,data").order("id").range(f, f + 999);
    if (error) throw new Error(name + ": " + error.message);
    for (const r of data || []) out.push({ id: r.id, ...(r.data || {}) });
    if ((data || []).length < 1000) break;
  }
  return out;
}
const log = async (patch: J) => {
  const cur = (await sb.from("meta").select("data").eq("id", "digest").maybeSingle()).data?.data || {};
  await sb.from("meta").upsert({ id: "digest", data: { ...cur, ...patch }, updated_at: new Date().toISOString() });
  return cur;
};
async function run() {
  const now = Date.now();
  const hour = Number(new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", hour: "2-digit", hourCycle: "h23" }).format(new Date(now)));
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date(now));
  const st = (await sb.from("meta").select("data").eq("id", "digest").maybeSingle()).data?.data || {};
  // one-off test: meta/digest.testOn = today's Sydney date (only the service role or an admin can set it), sent once
  const test = st.testOn === day && st.testSent !== day;
  if (!test && (hour !== 7 || st.sentDay === day)) return { ok: true, skipped: true };
  await log(test ? { testSent: day } : { sentDay: day });

  const src = await (await fetch(CORE + "?t=" + now)).text();
  new Function(src)();
  const HQ: J = (globalThis as J).HQ;
  const [tfResponses, tfDaily, igPosts, igStories, igAccount, metaRows, appSessions, adsDaily, adsCampaigns, stripeSummary, stripeDaily, customers, contentQueue, hqDm] = await Promise.all(
    ["tf_responses", "tf_daily", "ig_posts", "ig_stories", "ig_account_daily", "meta", "app_sessions", "ads_daily", "ads_campaigns", "stripe_summary", "stripe_daily", "stripe_customers", "content_queue", "hq_dm"].map(table));
  const meta: J = {}; for (const m of metaRows) meta[m.id] = m;
  meta.ghlSync = HQ.applyGhlManual(meta.ghlSync, meta.ghlManual);
  const R = HQ.pillarRange(HQ.sydDay(now), 30);
  const dc = await sb.rpc("hq_delivery_counts", { from_day: R.from, to_day: R.to }), db = await sb.rpc("hq_delivery_by_day", { from_day: HQ.PLAN.start, to_day: HQ.sydDay(now) });
  const summary = stripeSummary.find((r: J) => r.id === "current") || null;
  const dmRows = hqDm.map((r: J) => ({ id: r.id, data: r }));
  const state = { hqDm: dmRows, tfResponses, tfDaily, igPosts, igStories, igAccount, meta, appSessions, adsDaily, adsCampaigns, stripe: summary ? { summary, customers: HQ.newieClients(customers, meta.newie) } : null, stripeDaily, contentQueue, routineCalls: meta.routineCalls || null, deliveryCounts: dc.error ? null : dc.data, deliveryByDay: db.error ? null : db.data };
  const d = HQ.computePillars(state, now, 30, {}), X = d.simple || {}, K = HQ.dmDesk(dmRows, now, (await table("setter_targets")).find((t: J) => t.id === "current")), F = { started: d.leads.outreach.value, replied: d.leads.replied.value, replyRate: d.leads.rates.replyRate };
  const red = HQ.firstRed({ started: F.started, replyRate: F.replyRate, showRate: d.leads.rates.showRate, closeRate: d.sales.closeRate.value }, 30);
  const e = HQ.esc, P = X.plan || {};
  const n = (v: J, money = false) => v == null ? "–" : money ? HQ.money(Math.round(v)) : HQ.num(v);
  const row = (l: string, v: string, p: string, bad = false) => `<tr><td style="padding:9px 0;border-top:1px solid #eee">${l}</td><td style="padding:9px 12px;border-top:1px solid #eee;text-align:right;font-weight:700;color:${bad ? "#B03A2A" : "#15110D"}">${v}</td><td style="padding:9px 0;border-top:1px solid #eee;text-align:right;color:#7A7064">${p}</td></tr>`;
  const todo: string[] = [];
  if (K.waiting.length) todo.push(`Reply to ${K.waiting.length} DM${K.waiting.length === 1 ? "" : "s"}`);
  if (K.due.length) todo.push(`${K.due.length} follow-ups due`);
  for (const t of d.todo) if (t.key !== "calls") todo.push(`${e(t.label)}: ${t.count}`);
  const over = d.delivery.failedPayments.value; if (over) todo.push(`Overdue payments: ${over}`);
  const bad = HQ.healthRows(meta, now).filter((r: J) => r.chip === "red" || r.chip === "amber");
  const booked = d.leads.booked.value; // same number as Overview and Leads
  const so = (X.soWhat || []).map((s: J) => `<li style="margin:0 0 9px"><b>${e(s.text)}</b><br><span style="color:#7A7064">→ ${e(s.next)}</span></li>`).join("");
  const leak = X.biggestLeak && X.biggestLeak.amount > 0 ? `<div style="background:#FBEAE7;border-radius:8px;padding:12px 14px;margin:16px 0"><b>Biggest leak: about ${HQ.money(X.biggestLeak.amount)}</b><br>${e(X.biggestLeak.text)} → ${e(X.biggestLeak.next)}</div>` : "";
  const html = `<div style="font:15px/1.5 Arial,sans-serif;color:#15110D;max-width:560px"><div style="color:#7A7064;font-size:13px">TasteForm HQ · ${e(HQ.fmtDay(HQ.sydDay(now), "short") || day)}</div>` +
    (so ? `<h2 style="font-size:18px;margin:14px 0 8px">What matters today</h2><ol style="padding-left:20px;margin:0">${so}</ol>` : `<p>Everything is on plan.</p>`) + leak +
    `<table style="width:100%;border-collapse:collapse;margin-top:8px"><tr><td style="color:#7A7064;font-size:13px">Last 30 days</td><td style="text-align:right;color:#7A7064;font-size:13px;padding:0 12px">Now</td><td style="text-align:right;color:#7A7064;font-size:13px">Plan</td></tr>` +
    row("Paying clients", n(X.active), n(P.clients), X.active != null && X.active < P.clients) + row(X.cashNewie ? "Cash in (Stripe + Newie)" : "Cash in (Stripe)", n(X.cash, true), "") + row("Leads", n(d.leads.headline.value), n(P.leadsMonth), d.leads.headline.value < P.leadsMonth) +
    row("DMs started", n(F.started), "100", F.started < 100) + row("DM reply rate", F.replyRate == null ? "–" : F.replyRate + "%", "25%+", F.replyRate != null && F.replyRate < 25) + row("Calls booked", n(booked), "") + row("Closed", n(d.sales.closed.value), "") + row("Churn", X.churnPct == null ? "–" : X.churnPct + "%", P.churnMax + "% max", X.churnPct > P.churnMax) + `</table>` +
    (red ? `<p style="margin:14px 0 0"><b>Fix first:</b> ${e(red.text)}</p>` : "") + (todo.length ? `<p style="margin:10px 0 0"><b>Do today:</b> ${todo.slice(0, 5).join(" · ")}</p>` : "") +
    `<p style="margin:10px 0 0"><b>Setter queue now:</b> ${K.waiting.length} waiting, ${K.late} over ${K.targets.replyMins} min</p>` +
    (bad.length ? `<p style="color:#9A6A00;margin:10px 0 0">⚠ ${bad.map((b: J) => e(b.name.replace(/ \(.*\)$/, "") + " " + b.chipText.toLowerCase())).join(", ")}</p>` : "") + `<p style="margin:18px 0 0"><a href="${SITE}">Open HQ →</a></p></div>`;
  const subject = `HQ · ${HQ.fmtDay(HQ.sydDay(now), "short") || day} · leads ${n(d.leads.headline.value)}/${n(P.leadsMonth)}, ${red ? "fix " + red.text : "on track"}${test ? " (test)" : ""}`;

  const { data: tok } = await sb.rpc("ghl_write_secret");
  const cfg = (await sb.from("hq_settings").select("data").eq("id", "notify").maybeSingle()).data?.data || {};
  if (!tok || !cfg.email) throw new Error("notify not set up");
  const H = (v: string) => ({ Authorization: `Bearer ${tok}`, Version: v, Accept: "application/json", "Content-Type": "application/json" });
  const c = await (await fetch(`${GHL}/contacts/search/duplicate?locationId=${LOC}&email=${encodeURIComponent(cfg.email)}`, { headers: H("2021-07-28") })).json();
  if (!c.contact) throw new Error("no GHL contact for Jordan");
  const r = await fetch(GHL + "/conversations/messages", { method: "POST", headers: H("2021-04-15"), body: JSON.stringify({ type: "Email", contactId: c.contact.id, subject, html, emailTo: cfg.email }) });
  if (!r.ok) throw new Error("send failed " + r.status);
  await log({ ok: true, error: null, lastSentAt: new Date().toISOString(), lastSubject: subject });
  return { ok: true, sent: true, test };
}
Deno.serve(async () => {
  try { return Response.json(await run()); }
  catch (e) { const m = String((e as Error)?.message || e).slice(0, 200); await log({ ok: false, error: m, lastAttemptAt: new Date().toISOString() }); return Response.json({ ok: false, error: m }, { status: 500 }); }
});
