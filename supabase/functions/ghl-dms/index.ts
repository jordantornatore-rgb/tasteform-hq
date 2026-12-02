// TasteForm HQ: Instagram chats from GoHighLevel -> hq_dm. Runs every 10 minutes from pg_cron.
// READ ONLY against GHL (GET only): never sends, moves or changes anything there.
// Who is a lead: an opportunity in the Instagram Leads pipeline, or a chat we opened in the last 60 days with someone
// who isn't already a client and isn't a very long chat. Everyone else (friends, clients) is stored with no message text and stays admin only (RLS).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const API = "https://services.leadconnectorhq.com", LOCATION = "eeJATFo8DFPd1KxRMuDw";
const BACKFILL_DAYS = 45, MAX_THREADS = 110;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
// deno-lint-ignore no-explicit-any
type J = any;
let tok = "";
async function get(path: string, params: Record<string, string>, version = "2021-04-15"): Promise<J> {
  for (let a = 0; a < 3; a++) {
    const r = await fetch(API + path + "?" + new URLSearchParams(params), { headers: { Authorization: "Bearer " + tok, Version: version, Accept: "application/json" } });
    if (r.status === 429) { await new Promise((s) => setTimeout(s, 3000 * (a + 1))); continue; }
    if (!r.ok) throw new Error(`GHL ${path.replace(/[A-Za-z0-9]{18,}/g, ":id")} -> ${r.status}`);
    return await r.json();
  }
  throw new Error("GHL rate limited");
}
const iso = (v: unknown) => { const t = typeof v === "number" ? v : Date.parse(String(v || "")); return isNaN(t) ? null : new Date(t).toISOString(); };
async function meta(patch: J) {
  const cur = await sb.from("meta").select("data").eq("id", "dmDesk").maybeSingle();
  await sb.from("meta").upsert({ id: "dmDesk", data: { ...(cur.data?.data || {}), ...patch }, updated_at: new Date().toISOString() });
}

async function run() {
  const started = new Date().toISOString();
  const { data, error } = await sb.rpc("ghl_secret");
  if (error || !data) throw new Error("no GHL token");
  tok = data;
  const m = (await sb.from("meta").select("data").eq("id", "dmDesk").maybeSingle()).data?.data || {};
  const pipes: J[] = (await get("/opportunities/pipelines", { locationId: LOCATION }, "2021-07-28")).pipelines || [];
  const ig = pipes.find((p) => /instagram/i.test(p.name || ""));
  const stage: Record<string, string> = {};
  for (const p of pipes) for (const s of p.stages || []) stage[s.id] = s.name;

  // list chats newest first. Until the backfill is done, carry on from where the last run stopped.
  const backfill = !m.backfilled;
  const floor = backfill ? Date.now() - BACKFILL_DAYS * 86400000 : Date.parse(m.lastSyncAt) - 20 * 60000;
  let before: number | null = backfill && m.cursor ? Number(m.cursor) : null;
  const todo: J[] = []; let done = false, cursor = before;
  for (let p = 0; p < 20 && todo.length < MAX_THREADS && !done; p++) {
    const q: Record<string, string> = { locationId: LOCATION, limit: "100", sortBy: "last_message_date", sort: "desc" };
    if (before) q.startAfterDate = String(before);
    const l: J[] = (await get("/conversations/search", q)).conversations || [];
    if (!l.length) { done = true; break; }
    for (const c of l) {
      const t = Number(new Date(c.lastMessageDate));
      if (t < floor) { done = true; break; }
      cursor = t;
      if (/INSTA/i.test(c.lastMessageType || "")) todo.push(c);
      if (todo.length >= MAX_THREADS) break;
    }
    if (cursor === before) { done = true; break; }
    before = cursor;
  }

  const ids = todo.map((c) => c.id);
  const prev: Record<string, J> = {};
  for (let i = 0; i < ids.length; i += 100) for (const r of (await sb.from("hq_dm").select("id,data").in("id", ids.slice(i, i + 100))).data || []) prev[r.id] = r.data;
  let written = 0;
  for (const c of todo) {
    const j = await get(`/conversations/${c.id}/messages`, { limit: "100" });
    const all: J[] = (j.messages?.messages || []).filter((x: J) => /INSTA/i.test(x.messageType || "")).sort((a: J, b: J) => (a.dateAdded < b.dateAdded ? -1 : 1));
    if (!all.length) continue;
    const truncated = !!j.messages?.nextPage;
    const ev = all.map((x) => ({ t: iso(x.dateAdded), d: x.direction === "outbound" ? "o" : "i", ...(x.userId ? { u: 1 } : {}) }));
    const old = prev[c.id] || {};
    // a chat the sync already knows started keeps its first message even when GHL only returns the newest 100
    const first = old.first || (truncated ? { t: iso(c.dateAdded), d: "?" } : { t: ev[0].t, d: ev[0].d });
    const opp = (c.opportunities || []).find((o: J) => ig && o.pipelineId === ig.id) || null;
    const tags: string[] = (c.tags || []).map((t: string) => String(t).toLowerCase());
    const client = tags.some((t) => /client/.test(t) && !/not|old|past|ex/.test(t));
    const ours = first.d === "o" && Date.parse(first.t) > Date.now() - 60 * 86400000;
    const long = ev.filter((e) => e.d === "i").length > 25; // very long chats are usually friends: Jordan decides
    const lead = old.leadSet ? !!old.lead : !client && (old.lead === true || (!long && (!!opp || ours)));
    const last = all[all.length - 1], lastIn = [...ev].reverse().find((e) => e.d === "i"), lastOut = [...ev].reverse().find((e) => e.d === "o");
    const d: J = {
      contactId: c.contactId, name: c.contactName || c.fullName || "Instagram user", lead, first, truncated,
      lastAt: iso(last.dateAdded), lastDir: last.direction === "outbound" ? "o" : "i", lastInAt: lastIn?.t || null, lastOutAt: lastOut?.t || null,
      events: ev.slice(-80), inbound: ev.filter((e) => e.d === "i").length, outbound: ev.filter((e) => e.d === "o").length,
      stage: opp ? stage[opp.pipelineStageId] || null : old.stage || null, client, syncedAt: started,
      // the first message, kept for the reply-rate-by-opener table (leads only; text never stored for friends / clients)
      opener: lead ? (old.opener || (!truncated && all[0].direction === "outbound" ? { t: iso(all[0].dateAdded), m: String(all[0].body || (all[0].attachments?.length ? "[attachment]" : "")).slice(0, 240) } : null)) : null,
      msgs: lead ? all.slice(-6).map((x) => ({ d: x.direction === "outbound" ? "o" : "i", t: iso(x.dateAdded), m: String(x.body || (x.attachments?.length ? "[attachment]" : "")).slice(0, 240) })) : [],
    };
    const { error: e2 } = await sb.rpc("hq_dm_sync", { p_id: c.id, p_data: d });
    if (e2) throw new Error("hq_dm: " + e2.message);
    written++;
  }
  // a normal run that filled up hasn't reached the last sync yet: the next runs carry on from where it stopped
  const complete = done || todo.length < MAX_THREADS;
  await meta({
    ok: true, error: null, lastAttemptAt: started, lastRun: { listed: todo.length, written, complete },
    ...(backfill ? { cursor: complete ? null : cursor, backfilled: complete, backfillStartedAt: m.backfillStartedAt || started, ...(complete ? { lastSyncAt: m.backfillStartedAt || started } : {}) } : complete ? { lastSyncAt: started } : { backfilled: false, cursor, backfillStartedAt: started }),
  });
  return { ok: true, listed: todo.length, written, complete, backfill };
}

Deno.serve(async () => {
  try { return Response.json(await run()); }
  catch (e) {
    const msg = String((e as Error)?.message || e).slice(0, 200);
    await meta({ ok: false, error: msg, lastAttemptAt: new Date().toISOString() });
    return Response.json({ ok: false, error: msg }, { status: 500 });
  }
});
