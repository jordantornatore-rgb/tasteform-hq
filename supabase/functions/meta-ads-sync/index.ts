// TasteForm HQ — Meta Ads read-only sync. Runs hourly from pg_cron.
// READ ONLY: GET requests to the Graph API only. Never creates, edits, pauses or changes budgets.
// Token: Vault 'meta_ads_token' (system user, ads_read), read via public.meta_ads_secret() (service role only).
// Writes: ads_daily (id=YYYY-MM-DD, account level), ads_campaigns (id=campaignId), ads_items (id='adset:<id>' / 'ad:<id>',
// per-day numbers for every ad set and ad, 2 Dec 2026), meta 'adsSync'.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const G = "https://graph.facebook.com/v22.0";
const ACT = "act_860748573167779";
const DAYS = 90;
const LEAD_TYPES = ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead"];
const CONVO_TYPES = ["onsite_conversion.messaging_conversation_started_7d"];
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

function sydDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
// deno-lint-ignore no-explicit-any
async function getAll(tok: string, path: string, params: Record<string, string>): Promise<any[]> {
  let url: string | null = G + path + "?" + new URLSearchParams({ ...params, limit: "500" }).toString();
  // deno-lint-ignore no-explicit-any
  let out: any[] = [];
  for (let i = 0; url && i < 40; i++) {
    const r: Response = await fetch(url, { headers: { Authorization: "Bearer " + tok } });
    const t = await r.text();
    if (!r.ok) throw new Error(`Graph ${path} -> ${r.status}: ${t.slice(0, 200)}`);
    const j = JSON.parse(t);
    out = out.concat(j.data || []);
    url = j.paging?.next || null;
  }
  return out;
}
// deno-lint-ignore no-explicit-any
function count(actions: any[] | undefined, types: string[]): number {
  let n = 0;
  for (const a of actions || []) if (types.includes(a.action_type)) n += Number(a.value) || 0;
  return n;
}
// deno-lint-ignore no-explicit-any
function dayNums(d: any) {
  // Meta reports the SAME lead under several action types ("lead" and "onsite_conversion.lead_grouped" for instant forms),
  // so take the biggest one, never the sum (summing doubled every lead count until 2 Dec 2026).
  const leads = Math.max(0, ...LEAD_TYPES.map((t) => count(d.actions, [t]))), convos = count(d.actions, CONVO_TYPES);
  return { spend: Math.round(Number(d.spend || 0) * 100) / 100, results: leads + convos, leads, conversations: convos, impressions: Number(d.impressions || 0), linkClicks: Number(d.inline_link_clicks || 0) };
}
async function writeMeta(patch: Record<string, unknown>) {
  const cur = await sb.from("meta").select("data").eq("id", "adsSync").maybeSingle();
  await sb.from("meta").upsert({ id: "adsSync", data: { ...(cur.data?.data || {}), ...patch }, updated_at: new Date().toISOString() });
}
// deno-lint-ignore no-explicit-any
async function upsertChunks(table: string, rows: any[]) {
  for (let i = 0; i < rows.length; i += 200) { const r = await sb.from(table).upsert(rows.slice(i, i + 200)); if (r.error) throw new Error(table + ": " + r.error.message); }
}

async function run() {
  const startedAt = new Date().toISOString();
  const { data: tok, error } = await sb.rpc("meta_ads_secret");
  if (error) throw new Error("meta_ads_secret() failed: " + error.message);
  if (!tok) { await writeMeta({ ok: false, connected: false, lastAttemptAt: startedAt, note: "No meta_ads_token in Vault" }); return { ok: false }; }

  const acct = await (await fetch(`${G}/${ACT}?fields=name,currency,timezone_name,amount_spent`, { headers: { Authorization: "Bearer " + tok } })).json();
  if (acct.error) throw new Error("account: " + acct.error.message);
  const until = sydDay(new Date());
  const since = sydDay(new Date(Date.now() - (DAYS - 1) * 86400000));
  const range = JSON.stringify({ since, until });

  // account level, per day
  const days = await getAll(tok, `/${ACT}/insights`, { level: "account", time_increment: "1", time_range: range, fields: "spend,impressions,reach,inline_link_clicks,actions" });
  const dayRows = days.map((d) => ({ id: d.date_start, updated_at: startedAt, data: { date: d.date_start, ...dayNums(d), reach: Number(d.reach || 0), currency: acct.currency, updatedAt: startedAt } }));

  // campaigns: status/objective, per-day numbers, frequency windows
  const camps = await getAll(tok, `/${ACT}/campaigns`, { fields: "id,name,effective_status,objective" });
  const cDays = await getAll(tok, `/${ACT}/insights`, { level: "campaign", time_increment: "1", time_range: range, fields: "campaign_id,campaign_name,spend,impressions,inline_link_clicks,actions" });
  // deno-lint-ignore no-explicit-any
  const byCamp: Record<string, any> = {};
  for (const c of camps) byCamp[c.id] = { name: c.name, status: c.effective_status, objective: c.objective, daily: {}, frequency: {} };
  for (const d of cDays) {
    const c = (byCamp[d.campaign_id] ||= { name: d.campaign_name, status: null, objective: null, daily: {}, frequency: {} });
    c.daily[d.date_start] = dayNums(d);
  }
  for (const preset of [["7", "last_7d"], ["14", "last_14d"], ["30", "last_30d"]]) {
    const f = await getAll(tok, `/${ACT}/insights`, { level: "campaign", date_preset: preset[1], fields: "campaign_id,frequency" });
    for (const r of f) if (byCamp[r.campaign_id]) byCamp[r.campaign_id].frequency[preset[0]] = Math.round(Number(r.frequency || 0) * 100) / 100;
  }
  const campRows = Object.keys(byCamp).filter((id) => Object.keys(byCamp[id].daily).length).map((id) => ({ id, updated_at: startedAt, data: { ...byCamp[id], updatedAt: startedAt } }));

  // ad sets and ads: names / status, then per-day numbers at ad level (ad sets = sum of their ads)
  const sets = await getAll(tok, `/${ACT}/adsets`, { fields: "id,name,campaign_id,effective_status" });
  const ads = await getAll(tok, `/${ACT}/ads`, { fields: "id,name,adset_id,campaign_id,effective_status" });
  const aDays = await getAll(tok, `/${ACT}/insights`, { level: "ad", time_increment: "1", time_range: range, fields: "ad_id,ad_name,adset_id,adset_name,campaign_id,spend,impressions,inline_link_clicks,actions" });
  // deno-lint-ignore no-explicit-any
  const items: Record<string, any> = {};
  for (const s of sets) items["adset:" + s.id] = { level: "adset", name: s.name, campaignId: s.campaign_id, status: s.effective_status, daily: {} };
  for (const a of ads) items["ad:" + a.id] = { level: "ad", name: a.name, adsetId: a.adset_id, campaignId: a.campaign_id, status: a.effective_status, daily: {} };
  for (const d of aDays) {
    const n = dayNums(d);
    const ad = (items["ad:" + d.ad_id] ||= { level: "ad", name: d.ad_name, adsetId: d.adset_id, campaignId: d.campaign_id, status: null, daily: {} });
    ad.daily[d.date_start] = n;
    const st = (items["adset:" + d.adset_id] ||= { level: "adset", name: d.adset_name, campaignId: d.campaign_id, status: null, daily: {} });
    const x = st.daily[d.date_start] ||= { spend: 0, results: 0, leads: 0, conversations: 0, impressions: 0, linkClicks: 0 };
    for (const k of Object.keys(x)) x[k] = Math.round((x[k] + (n as Record<string, number>)[k]) * 100) / 100;
  }
  const itemRows = Object.keys(items).filter((id) => Object.keys(items[id].daily).length).map((id) => ({ id, updated_at: startedAt, data: { ...items[id], updatedAt: startedAt } }));

  if (dayRows.length) await upsertChunks("ads_daily", dayRows);
  if (campRows.length) await upsertChunks("ads_campaigns", campRows);
  if (itemRows.length) await upsertChunks("ads_items", itemRows);
  await writeMeta({ ok: true, connected: true, error: null, lastSyncAt: startedAt, lastAttemptAt: startedAt, accountId: ACT, accountName: acct.name, currency: acct.currency, timezone: acct.timezone_name, lifetimeSpend: Number(acct.amount_spent || 0) / 100, resultLabel: "leads + DM conversations", daysWritten: dayRows.length, campaigns: campRows.length, adItems: itemRows.length, note: "results = lead form leads + messaging conversations started (7d click). Read-only." });
  return { ok: true, days: dayRows.length, campaigns: campRows.length, items: itemRows.length };
}

Deno.serve(async () => {
  try {
    return Response.json(await run());
  } catch (e) {
    const msg = String((e as Error)?.message || e).replace(/EAA\w+/g, "[token]");
    try { await writeMeta({ ok: false, error: msg.slice(0, 300), lastAttemptAt: new Date().toISOString() }); } catch (_) { /* ignore */ }
    return Response.json({ ok: false, error: msg }, { status: 500 });
  }
});
