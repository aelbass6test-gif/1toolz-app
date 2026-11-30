import type { D1LikeDatabase, JsonResponder } from "./d1Types";
import { ensureMissingAppTables } from "./dbApi";
import { verifyBearerToken } from "./auth";

export type OmniChannel = "instagram" | "facebook" | "whatsapp";

const MAX_PROCESSED_IDS = 1200;
const COOLDOWN_MS = 15 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SUBREQUESTS_SAFE = 44;
const MAX_STORES_PER_CRON = 6;

const DEFAULT_PUBLIC_REPLIES = [
  "بعتنالك كل التفاصيل على الخاص ✨",
  "ابعتنالك السعر والرابط في الرسايل الخاصة 📩",
  "شيك على الخاص بعتنالك كل التفاصيل ❤️",
  "تم الرد عليك في الرسايل الخاصة 👌"
];

function safeParseJson<T>(raw: any, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== "string") return raw as T;
  if (!raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeArabic(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/\u0640/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

export function isOrderConfirmationKeyword(text: string): boolean {
  const norm = normalizeArabic(text);
  if (!norm) return false;
  if (/#\d{2,}/.test(norm) || /رقم\s*\d{2,}/.test(norm)) return true;
  const orderPhrases = [
    "تاكيد",
    "تاكيد الطلب",
    "اكد الطلب",
    "موافق علي الطلب",
    "الغاء",
    "الغاء الطلب",
    "الغي الطلب",
    "رفض الطلب",
    "تعديل العنوان",
    "confirm",
    "cancel"
  ];
  return orderPhrases.some((p) => norm === p || norm.startsWith(`${p} `) || norm.endsWith(` ${p}`));
}

function interpolateReplyTemplate(template: string, vars: { name?: string; keyword?: string }): string {
  const displayName = String(vars.name || "").trim().replace(/^@/, "") || "يا فندم";
  const kw = String(vars.keyword || "").trim();
  return String(template || "")
    .replace(/\{\{\s*name\s*\}\}|\{\s*name\s*\}/gi, displayName)
    .replace(/\{\{\s*keyword\s*\}\}|\{\s*keyword\s*\}/gi, kw);
}

function safeHttpImageUrl(rawUrl?: string): string | undefined {
  const s = String(rawUrl || "").trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

function appendChannelUtm(rawUrl: string, channel: OmniChannel, ruleId?: string, enabled = true): string {
  const cleanUrl = String(rawUrl || "").trim();
  if (!cleanUrl || !enabled) return cleanUrl;
  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return cleanUrl;
    const srcMap: Record<OmniChannel, string> = {
      instagram: "ig_auto_dm",
      facebook: "fb_auto_dm",
      whatsapp: "wa_auto_reply"
    };
    if (!parsed.searchParams.has("utm_source")) parsed.searchParams.set("utm_source", srcMap[channel]);
    if (!parsed.searchParams.has("utm_medium")) parsed.searchParams.set("utm_medium", "social_automation");
    if (ruleId && !parsed.searchParams.has("utm_campaign")) parsed.searchParams.set("utm_campaign", ruleId.slice(0, 32));
    return parsed.toString();
  } catch {
    return cleanUrl;
  }
}

function buildCardSpec(
  message: string,
  fallbackBtnTitle: string,
  channel: OmniChannel,
  utmEnabled = true,
  ruleId?: string
) {
  const raw = String(message || "").trim();
  const match = raw.match(/https?:\/\/[^\s\u0600-\u06FF]+/i);
  if (!match) {
    return {
      hasUrl: false,
      url: null as string | null,
      title: raw.slice(0, 78),
      subtitle: "",
      buttonTitle: (fallbackBtnTitle || "فتح الرابط").slice(0, 20),
      plainText: raw
    };
  }
  const rawUrl = match[0];
  const taggedUrl = appendChannelUtm(rawUrl, channel, ruleId, utmEnabled);
  const plainText = raw.replace(rawUrl, taggedUrl);
  const lines = raw
    .replace(rawUrl, "")
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    hasUrl: true,
    url: taggedUrl,
    title: (lines[0] || fallbackBtnTitle || "تفاصيل العرض").slice(0, 78),
    subtitle: lines.slice(1).join(" — ").slice(0, 78),
    buttonTitle: (fallbackBtnTitle || "عرض التفاصيل").trim().slice(0, 20),
    plainText
  };
}

function parseCsvRules(csvText: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const input = String(csvText || "").replace(/^\uFEFF/, "");

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (inQuotes) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {
    keywords: header.indexOf("keywords"),
    dm: header.indexOf("dm_message"),
    active: header.indexOf("active"),
    mediaId: header.indexOf("media_id"),
    channels: header.indexOf("channels"),
    buttonTitle: header.indexOf("button_title"),
    imageUrl: header.indexOf("image_url")
  };
  if (idx.keywords < 0 || idx.dm < 0) return [];

  const out: any[] = [];
  const now = new Date().toISOString();
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const kwRaw = (cols[idx.keywords] || "").trim();
    const dmMessage = (cols[idx.dm] || "").trim();
    if (!kwRaw || !dmMessage) continue;
    const activeRaw = idx.active >= 0 ? (cols[idx.active] || "TRUE").trim().toUpperCase() : "TRUE";
    const active = activeRaw !== "FALSE" && activeRaw !== "0" && activeRaw !== "NO";
    const mediaId = idx.mediaId >= 0 ? (cols[idx.mediaId] || "").trim() : "";
    const buttonTitle = idx.buttonTitle >= 0 ? (cols[idx.buttonTitle] || "").trim() : "";
    const imageUrl = idx.imageUrl >= 0 ? (cols[idx.imageUrl] || "").trim() : "";
    let channels: OmniChannel[] = ["instagram", "facebook", "whatsapp"];
    if (idx.channels >= 0 && cols[idx.channels]?.trim()) {
      const parsed = cols[idx.channels]
        .split(/[,;|+]/)
        .map((s) => s.trim().toLowerCase())
        .filter((s): s is OmniChannel => s === "instagram" || s === "facebook" || s === "whatsapp");
      if (parsed.length) channels = Array.from(new Set(parsed));
    }
    const keywords = kwRaw.split(",").map((k) => k.trim()).filter(Boolean);
    if (!keywords.length) continue;
    out.push({
      id: `sheet_rule_${r}_${keywords[0].slice(0, 12).replace(/\s+/g, "_")}`,
      channels,
      keywords,
      dmMessage,
      buttonTitle: buttonTitle || undefined,
      mediaId: mediaId || undefined,
      imageUrl: safeHttpImageUrl(imageUrl),
      active,
      source: "sheet",
      updatedAt: now
    });
  }
  return out;
}

function graphBaseForToken(token: string): string {
  return String(token || "").trim().startsWith("EA")
    ? "https://graph.facebook.com/v21.0"
    : "https://graph.instagram.com/v21.0";
}

function isRateLimitError(status: number, data: any): boolean {
  const code = Number(data?.error?.code || 0);
  return status === 429 || code === 4 || code === 32 || code === 613;
}

function isTokenError(status: number, data: any): boolean {
  const code = Number(data?.error?.code || 0);
  return status === 401 || code === 190;
}

function pickRandomReply(replies: string[]): string {
  const list = Array.isArray(replies) && replies.length ? replies : DEFAULT_PUBLIC_REPLIES;
  return list[Math.floor(Math.random() * list.length)];
}

function isWithin7Days(ts: string | number | undefined): boolean {
  if (!ts) return true;
  const ms = typeof ts === "number" ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(String(ts));
  if (!Number.isFinite(ms)) return true;
  return Date.now() - ms <= SEVEN_DAYS_MS;
}

function maskSecret(val: string | undefined): string {
  const s = String(val || "").trim();
  if (!s) return "";
  if (s.length <= 10) return "••••••••";
  return `${s.slice(0, 6)}••••••${s.slice(-4)}`;
}

async function verifyMetaSignature(rawBody: string, headerSig: string | null, appSecret?: string): Promise<boolean> {
  const secret = String(appSecret || "").trim();
  if (!secret) return true;
  if (!headerSig || !headerSig.startsWith("sha256=")) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
    const expected = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
    const provided = headerSig.slice("sha256=".length).toLowerCase();
    if (expected.length !== provided.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
      diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

function assertSafeGoogleSheetUrl(rawUrl: string): URL {
  const parsed = new URL(String(rawUrl || "").trim());
  if (parsed.protocol !== "https:") {
    throw new Error("يجب استخدام رابط HTTPS آمن لشيت Google");
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "docs.google.com" && !host.endsWith(".googleusercontent.com")) {
    throw new Error("مسموح فقط بروابط Google Sheets المنشورة (docs.google.com)");
  }
  return parsed;
}

interface ChannelState {
  store_id: string;
  channel: OmniChannel;
  last_swept_at: string | null;
  cooldown_until: number;
  sentTs: number[];
  processedIds: string[];
  usersByMedia: Record<string, any>;
  lastRun: any;
  tokenError: { message: string; code?: number; at: string } | null;
}

async function loadState(db: D1LikeDatabase, storeId: string, channel: OmniChannel): Promise<ChannelState> {
  const readRow = async () =>
    db
      .prepare("SELECT * FROM omnichannel_auto_state WHERE store_id = ? AND channel = ?")
      .bind(storeId, channel)
      .first<any>();

  let row: any = null;
  try {
    row = await readRow();
  } catch (err: any) {
    if (/no such table/i.test(String(err?.message || err))) {
      await ensureMissingAppTables(db);
      row = await readRow().catch(() => null);
    } else {
      throw err;
    }
  }

  const oneHourAgo = Date.now() - 3600_000;
  const sentTs = safeParseJson<number[]>(row?.sent_ts_json, []).filter((t) => Number(t) > oneHourAgo);
  return {
    store_id: storeId,
    channel,
    last_swept_at: row?.last_swept_at || null,
    cooldown_until: Number(row?.cooldown_until || 0),
    sentTs,
    processedIds: safeParseJson<string[]>(row?.processed_ids_json, []).slice(-MAX_PROCESSED_IDS),
    usersByMedia: safeParseJson<Record<string, any>>(row?.users_by_media_json, {}),
    lastRun: safeParseJson<any>(row?.last_run_json, null),
    tokenError: safeParseJson<any>(row?.token_error_json, null)
  };
}

async function saveState(db: D1LikeDatabase, state: ChannelState): Promise<void> {
  const now = new Date().toISOString();
  const oneHourAgo = Date.now() - 3600_000;
  const trimmedTs = state.sentTs.filter((t) => Number(t) > oneHourAgo);
  const trimmedProcessed = state.processedIds.slice(-MAX_PROCESSED_IDS);

  const runSave = () =>
    db
      .prepare(
        `INSERT INTO omnichannel_auto_state (
          store_id, channel, last_swept_at, cooldown_until,
          sent_ts_json, processed_ids_json, users_by_media_json, last_run_json, token_error_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(store_id, channel) DO UPDATE SET
          last_swept_at = excluded.last_swept_at,
          cooldown_until = excluded.cooldown_until,
          sent_ts_json = excluded.sent_ts_json,
          processed_ids_json = excluded.processed_ids_json,
          users_by_media_json = excluded.users_by_media_json,
          last_run_json = excluded.last_run_json,
          token_error_json = excluded.token_error_json,
          updated_at = excluded.updated_at`
      )
      .bind(
        state.store_id,
        state.channel,
        state.last_swept_at,
        state.cooldown_until || 0,
        JSON.stringify(trimmedTs),
        JSON.stringify(trimmedProcessed),
        JSON.stringify(state.usersByMedia || {}),
        state.lastRun ? JSON.stringify(state.lastRun) : null,
        state.tokenError ? JSON.stringify(state.tokenError) : null,
        now
      )
      .run();

  try {
    await runSave();
  } catch (err: any) {
    if (/no such table/i.test(String(err?.message || err))) {
      await ensureMissingAppTables(db);
      await runSave();
    } else {
      throw err;
    }
  }
}

async function acquireLock(db: D1LikeDatabase, lockKey: string, storeId: string, channel: OmniChannel): Promise<boolean> {
  const insertLock = () =>
    db
      .prepare("INSERT INTO omnichannel_auto_locks (lock_key, store_id, channel, created_at) VALUES (?, ?, ?, ?)")
      .bind(lockKey, storeId, channel, Date.now())
      .run();

  try {
    await insertLock();
    return true;
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/no such table/i.test(msg)) {
      await ensureMissingAppTables(db);
      try {
        await insertLock();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

async function releaseLockOnDryOrFail(db: D1LikeDatabase, lockKey: string): Promise<void> {
  await db.prepare("DELETE FROM omnichannel_auto_locks WHERE lock_key = ?").bind(lockKey).run().catch(() => {});
}

async function appendAutoLog(
  db: D1LikeDatabase,
  entry: {
    store_id: string;
    channel: OmniChannel;
    media_id?: string | null;
    external_id?: string | null;
    sender_id?: string | null;
    sender_name?: string | null;
    inbound_text?: string | null;
    matched_keyword?: string | null;
    rule_id?: string | null;
    status: "sent" | "dry_run" | "skipped" | "error";
    action_detail?: string | null;
  }
): Promise<void> {
  const id = `omnilog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const stmt = () =>
    db
      .prepare(
        `INSERT INTO omnichannel_auto_logs (
          id, store_id, channel, media_id, external_id, sender_id, sender_name,
          inbound_text, matched_keyword, rule_id, status, action_detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        entry.store_id,
        entry.channel,
        entry.media_id || null,
        entry.external_id || null,
        entry.sender_id || null,
        entry.sender_name || null,
        (entry.inbound_text || "").slice(0, 300),
        entry.matched_keyword || null,
        entry.rule_id || null,
        entry.status,
        (entry.action_detail || "").slice(0, 400),
        now
      )
      .run();

  try {
    await stmt();
  } catch (err: any) {
    if (/no such table/i.test(String(err?.message || err))) {
      await ensureMissingAppTables(db);
      await stmt().catch(() => {});
    }
  }
}

function getEffectiveRules(cfg: any, channel: OmniChannel): Array<{
  id: string;
  keywords: string[];
  normKeywords: string[];
  dmMessage: string;
  buttonTitle?: string;
  mediaId?: string;
  imageUrl?: string;
}> {
  const rawRules = Array.isArray(cfg?.rules) ? cfg.rules : [];
  return rawRules
    .filter((r: any) => {
      if (!r || r.active === false) return false;
      const chans: string[] = Array.isArray(r.channels) && r.channels.length ? r.channels : ["instagram", "facebook", "whatsapp"];
      if (!chans.includes(channel)) return false;
      if (cfg?.ruleSource === "dashboard" && r.source === "sheet") return false;
      if (cfg?.ruleSource === "sheet" && r.source !== "sheet") return false;
      return true;
    })
    .map((r: any) => ({
      id: String(r.id || ""),
      keywords: Array.isArray(r.keywords) ? r.keywords : [],
      normKeywords: (Array.isArray(r.keywords) ? r.keywords : []).map((k: string) => normalizeArabic(k)).filter(Boolean),
      dmMessage: String(r.dmMessage || ""),
      buttonTitle: r.buttonTitle ? String(r.buttonTitle) : undefined,
      mediaId: r.mediaId ? String(r.mediaId).trim() : undefined,
      imageUrl: safeHttpImageUrl(r.imageUrl)
    }))
    .filter((r: any) => r.normKeywords.length > 0 && r.dmMessage.trim().length > 0);
}

function matchRule(rules: ReturnType<typeof getEffectiveRules>, text: string, mediaId?: string) {
  const norm = normalizeArabic(text);
  if (!norm) return null;
  for (const rule of rules) {
    if (rule.mediaId && mediaId && rule.mediaId !== mediaId) continue;
    for (let i = 0; i < rule.normKeywords.length; i++) {
      if (norm.includes(rule.normKeywords[i])) {
        return { rule, keyword: rule.keywords[i] || rule.normKeywords[i] };
      }
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Instagram Send & Sweep                                                     */
/* -------------------------------------------------------------------------- */
async function sendInstagramDmAndPublicReply(params: {
  db: D1LikeDatabase;
  storeId: string;
  cfg: any;
  state: ChannelState;
  commentId: string;
  mediaId: string;
  senderId: string;
  senderUsername: string;
  commentText: string;
  rule: ReturnType<typeof getEffectiveRules>[number];
  matchedKeyword: string;
  dryRun: boolean;
  budget: { used: number };
}): Promise<{ ok: boolean; status: "sent" | "dry_run" | "skipped" | "error"; detail: string }> {
  const { db, storeId, cfg, state, commentId, mediaId, senderId, senderUsername, commentText, rule, matchedKeyword, dryRun, budget } = params;
  const ig = cfg.instagram || {};
  const token = String(ig.accessToken || "").trim();
  const igUserId = String(ig.igUserId || "").trim();
  const lockKey = `ig:${storeId}:${commentId}`;

  const acquired = dryRun ? true : await acquireLock(db, lockKey, storeId, "instagram");
  if (!acquired) {
    return { ok: false, status: "skipped", detail: "تمت معالجة التعليق مسبقاً (قفل ذري)" };
  }

  const renderedMessage = interpolateReplyTemplate(rule.dmMessage, {
    name: senderUsername,
    keyword: matchedKeyword
  });
  const card = buildCardSpec(
    renderedMessage,
    rule.buttonTitle || cfg.defaultButtonTitle || "عرض التفاصيل",
    "instagram",
    cfg.utmEnabled !== false,
    rule.id
  );

  if (dryRun) {
    await appendAutoLog(db, {
      store_id: storeId,
      channel: "instagram",
      media_id: mediaId,
      external_id: commentId,
      sender_id: senderId,
      sender_name: senderUsername,
      inbound_text: commentText,
      matched_keyword: matchedKeyword,
      rule_id: rule.id,
      status: "dry_run",
      action_detail: `محاكاة: كان سيُرسل ${ig.useButtonCard && card.hasUrl ? "بطاقة زر" : "رسالة نصية"} للمستخدم @${senderUsername}`
    });
    return { ok: true, status: "dry_run", detail: "محاكاة مطابقة ناجحة" };
  }

  const base = graphBaseForToken(token);
  const msgPayload =
    ig.useButtonCard !== false && card.hasUrl && card.url
      ? {
          recipient: { comment_id: commentId },
          message: {
            attachment: {
              type: "template",
              payload: {
                template_type: "generic",
                elements: [
                  {
                    title: card.title,
                    ...(card.subtitle ? { subtitle: card.subtitle } : {}),
                    ...(rule.imageUrl ? { image_url: rule.imageUrl } : {}),
                    buttons: [{ type: "web_url", url: card.url, title: card.buttonTitle }]
                  }
                ]
              }
            }
          }
        }
      : {
          recipient: { comment_id: commentId },
          message: { text: card.plainText }
        };

  budget.used++;
  const dmRes = await fetch(`${base}/${encodeURIComponent(igUserId)}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(msgPayload)
  });
  const dmData: any = await dmRes.json().catch(() => ({}));

  if (!dmRes.ok) {
    if (isRateLimitError(dmRes.status, dmData)) {
      state.cooldown_until = Date.now() + COOLDOWN_MS;
    }
    if (isTokenError(dmRes.status, dmData)) {
      state.tokenError = {
        message: dmData?.error?.message || "انتهت صلاحية التوكن أو الصلاحية غير مكتملة (#190)",
        code: 190,
        at: new Date().toISOString()
      };
    }
    const errMsg = dmData?.error?.message || `Meta IG HTTP ${dmRes.status}`;
    await releaseLockOnDryOrFail(db, lockKey);
    await appendAutoLog(db, {
      store_id: storeId,
      channel: "instagram",
      media_id: mediaId,
      external_id: commentId,
      sender_id: senderId,
      sender_name: senderUsername,
      inbound_text: commentText,
      matched_keyword: matchedKeyword,
      rule_id: rule.id,
      status: "error",
      action_detail: errMsg
    });
    return { ok: false, status: "error", detail: errMsg };
  }

  // Optional randomized public comment reply
  let publicStatus = "";
  if (ig.publicReplyEnabled !== false && budget.used < MAX_SUBREQUESTS_SAFE) {
    const replyText = interpolateReplyTemplate(pickRandomReply(cfg.publicReplies), {
      name: senderUsername,
      keyword: matchedKeyword
    });
    budget.used++;
    const pubRes = await fetch(`${base}/${encodeURIComponent(commentId)}/replies`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ message: replyText })
    }).catch(() => null);
    if (pubRes?.ok) publicStatus = " + رد عام";
  }

  state.tokenError = null;
  state.sentTs.push(Date.now());
  if (!state.processedIds.includes(commentId)) state.processedIds.push(commentId);
  if (mediaId && senderId) {
    const list: string[] = Array.isArray(state.usersByMedia[mediaId]) ? state.usersByMedia[mediaId] : [];
    if (!list.includes(senderId)) state.usersByMedia[mediaId] = [...list.slice(-300), senderId];
  }

  const detail = `تم إرسال ${ig.useButtonCard !== false && card.hasUrl ? "بطاقة زر" : "رسالة"} على الخاص${publicStatus}`;
  await appendAutoLog(db, {
    store_id: storeId,
    channel: "instagram",
    media_id: mediaId,
    external_id: commentId,
    sender_id: senderId,
    sender_name: senderUsername,
    inbound_text: commentText,
    matched_keyword: matchedKeyword,
    rule_id: rule.id,
    status: "sent",
    action_detail: detail
  });
  return { ok: true, status: "sent", detail };
}

export async function sweepInstagramStore(
  db: D1LikeDatabase,
  storeId: string,
  settings: any,
  opts: { dryRun?: boolean; maxOverride?: number | null } = {},
  budget = { used: 0 }
) {
  const cfg = settings?.omnichannelAutoReplyConfig || {};
  const ig = cfg.instagram || {};
  const state = await loadState(db, storeId, "instagram");
  const dryRun = Boolean(opts.dryRun);

  if (!cfg.enabled || !ig.enabled || !ig.accessToken || !ig.igUserId) {
    return { skipped: true, reason: "إنستجرام غير مفعّل أو بيانات الربط ناقصة" };
  }
  if (!dryRun && state.cooldown_until > Date.now()) {
    return { skipped: true, reason: "في فترة تهدئة لحماية الحساب", cooldownUntil: state.cooldown_until };
  }

  const maxPerHour = Number(cfg.maxDmsPerHour || 60);
  if (!dryRun && state.sentTs.length >= maxPerHour) {
    return { skipped: true, reason: `وصل للحد الساعي الآمن (${state.sentTs.length}/${maxPerHour})` };
  }

  const rules = getEffectiveRules(cfg, "instagram");
  if (!rules.length) {
    return { skipped: true, reason: "لا توجد قواعد نشطة لقناة إنستجرام" };
  }

  const base = graphBaseForToken(ig.accessToken);
  const ownNorm = normalizeArabic(ig.ownUsername || "").replace(/^@/, "");
  const maxReels = Math.min(Number(ig.maxReelsToScan || 3), 5);
  const maxPages = Math.min(Number(ig.maxCommentPagesPerReel || 4), 5);
  const maxSends = opts.maxOverride ?? Number(cfg.maxSendsPerRun || 5);
  let sentCount = 0;
  let scannedComments = 0;
  const previewMatches: any[] = [];

  if (budget.used >= MAX_SUBREQUESTS_SAFE) {
    return { skipped: true, reason: "تم الوصول للحد الآمن من الطلبات الفرعية" };
  }

  budget.used++;
  const mediaRes = await fetch(
    `${base}/${encodeURIComponent(ig.igUserId)}/media?fields=id,timestamp,caption&limit=${maxReels}&access_token=${encodeURIComponent(ig.accessToken)}`
  );
  const mediaJson: any = await mediaRes.json().catch(() => ({}));
  if (!mediaRes.ok) {
    if (isRateLimitError(mediaRes.status, mediaJson)) state.cooldown_until = Date.now() + COOLDOWN_MS;
    if (isTokenError(mediaRes.status, mediaJson)) {
      state.tokenError = { message: mediaJson?.error?.message || "التوكن غير صالح (#190)", code: 190, at: new Date().toISOString() };
    }
    await saveState(db, state);
    return { ok: false, error: mediaJson?.error?.message || `IG media error HTTP ${mediaRes.status}` };
  }

  state.tokenError = null;
  const mediaList = Array.isArray(mediaJson?.data) ? mediaJson.data : [];
  for (const media of mediaList) {
    if (sentCount >= maxSends || budget.used >= MAX_SUBREQUESTS_SAFE || state.cooldown_until > Date.now()) break;
    const mediaId = String(media.id || "");
    if (!mediaId) continue;

    let nextUrl: string | null =
      `${base}/${encodeURIComponent(mediaId)}/comments?fields=id,text,timestamp,username,from{id,username},replies{from{id,username}}&limit=50&access_token=${encodeURIComponent(ig.accessToken)}`;
    let pageCount = 0;

    while (nextUrl && pageCount < maxPages && sentCount < maxSends && budget.used < MAX_SUBREQUESTS_SAFE) {
      pageCount++;
      budget.used++;
      const cRes = await fetch(nextUrl);
      const cJson: any = await cRes.json().catch(() => ({}));
      if (!cRes.ok) {
        if (isRateLimitError(cRes.status, cJson)) state.cooldown_until = Date.now() + COOLDOWN_MS;
        break;
      }

      const comments = Array.isArray(cJson?.data) ? cJson.data : [];
      for (const c of comments) {
        if (sentCount >= maxSends || budget.used >= MAX_SUBREQUESTS_SAFE - 1) break;
        scannedComments++;
        const commentId = String(c.id || "");
        const commentText = String(c.text || "");
        const senderId = String(c?.from?.id || c?.username || "");
        const senderUsername = String(c?.from?.username || c?.username || senderId);
        if (!commentId || !commentText) continue;

        if (!isWithin7Days(c.timestamp)) continue;
        if (ownNorm && normalizeArabic(senderUsername).replace(/^@/, "") === ownNorm) continue;
        if (state.processedIds.includes(commentId)) continue;

        const replies = Array.isArray(c?.replies?.data) ? c.replies.data : [];
        const ownerReplied =
          ownNorm &&
          replies.some(
            (rep: any) => normalizeArabic(rep?.from?.username || "").replace(/^@/, "") === ownNorm
          );
        if (ownerReplied) continue;

        const mediaSentUsers: string[] = Array.isArray(state.usersByMedia[mediaId]) ? state.usersByMedia[mediaId] : [];
        if (senderId && mediaSentUsers.includes(senderId)) continue;

        const matched = matchRule(rules, commentText, mediaId);
        if (!matched) continue;

        const outcome = await sendInstagramDmAndPublicReply({
          db,
          storeId,
          cfg,
          state,
          commentId,
          mediaId,
          senderId,
          senderUsername,
          commentText,
          rule: matched.rule,
          matchedKeyword: matched.keyword,
          dryRun,
          budget
        });
        if (outcome.ok) {
          sentCount++;
          previewMatches.push({
            commentId,
            mediaId,
            senderUsername,
            keyword: matched.keyword,
            status: outcome.status
          });
        }
      }
      nextUrl = cJson?.paging?.next || null;
    }
  }

  state.last_swept_at = new Date().toISOString();
  state.lastRun = {
    at: state.last_swept_at,
    dryRun,
    scannedMedia: mediaList.length,
    scannedComments,
    sentCount,
    subrequests: budget.used
  };
  await saveState(db, state);
  return { ok: true, channel: "instagram", ...state.lastRun, previewMatches };
}

/* -------------------------------------------------------------------------- */
/* Facebook Page Send & Sweep                                                 */
/* -------------------------------------------------------------------------- */
async function sendFacebookMessengerAndPublicReply(params: {
  db: D1LikeDatabase;
  storeId: string;
  cfg: any;
  state: ChannelState;
  commentId: string;
  postId: string;
  senderId: string;
  senderName: string;
  commentText: string;
  rule: ReturnType<typeof getEffectiveRules>[number];
  matchedKeyword: string;
  dryRun: boolean;
  budget: { used: number };
}): Promise<{ ok: boolean; status: "sent" | "dry_run" | "skipped" | "error"; detail: string }> {
  const { db, storeId, cfg, state, commentId, postId, senderId, senderName, commentText, rule, matchedKeyword, dryRun, budget } = params;
  const fb = cfg.facebook || {};
  const token = String(fb.accessToken || "").trim();
  const pageId = String(fb.pageId || "").trim();
  const lockKey = `fb:${storeId}:${commentId}`;

  const acquired = dryRun ? true : await acquireLock(db, lockKey, storeId, "facebook");
  if (!acquired) {
    return { ok: false, status: "skipped", detail: "تمت معالجة التعليق مسبقاً (قفل ذري)" };
  }

  const renderedMessage = interpolateReplyTemplate(rule.dmMessage, {
    name: senderName,
    keyword: matchedKeyword
  });
  const card = buildCardSpec(
    renderedMessage,
    rule.buttonTitle || cfg.defaultButtonTitle || "عرض التفاصيل",
    "facebook",
    cfg.utmEnabled !== false,
    rule.id
  );

  if (dryRun) {
    await appendAutoLog(db, {
      store_id: storeId,
      channel: "facebook",
      media_id: postId,
      external_id: commentId,
      sender_id: senderId,
      sender_name: senderName,
      inbound_text: commentText,
      matched_keyword: matchedKeyword,
      rule_id: rule.id,
      status: "dry_run",
      action_detail: `محاكاة: كان سيُرسل ${fb.useButtonCard !== false && card.hasUrl ? "بطاقة ماسنجر بزر" : "رد خاص"} إلى ${senderName}`
    });
    return { ok: true, status: "dry_run", detail: "محاكاة مطابقة ناجحة" };
  }

  const base = "https://graph.facebook.com/v21.0";
  let sendRes: Response;
  let sendData: any = {};

  if (fb.useButtonCard !== false && card.hasUrl && card.url && pageId) {
    budget.used++;
    sendRes = await fetch(`${base}/${encodeURIComponent(pageId)}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipient: { comment_id: commentId },
        message: {
          attachment: {
            type: "template",
            payload: {
              template_type: "generic",
              elements: [
                {
                  title: card.title,
                  ...(card.subtitle ? { subtitle: card.subtitle } : {}),
                  ...(rule.imageUrl ? { image_url: rule.imageUrl } : {}),
                  buttons: [{ type: "web_url", url: card.url, title: card.buttonTitle }]
                }
              ]
            }
          }
        }
      })
    });
    sendData = await sendRes.json().catch(() => ({}));
  } else {
    budget.used++;
    sendRes = await fetch(`${base}/${encodeURIComponent(commentId)}/private_replies`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ message: card.plainText })
    });
    sendData = await sendRes.json().catch(() => ({}));
  }

  if (!sendRes.ok) {
    if (isRateLimitError(sendRes.status, sendData)) state.cooldown_until = Date.now() + COOLDOWN_MS;
    if (isTokenError(sendRes.status, sendData)) {
      state.tokenError = {
        message: sendData?.error?.message || "انتهت صلاحية توكن الصفحة (#190)",
        code: 190,
        at: new Date().toISOString()
      };
    }
    const errMsg = sendData?.error?.message || `Meta FB HTTP ${sendRes.status}`;
    await releaseLockOnDryOrFail(db, lockKey);
    await appendAutoLog(db, {
      store_id: storeId,
      channel: "facebook",
      media_id: postId,
      external_id: commentId,
      sender_id: senderId,
      sender_name: senderName,
      inbound_text: commentText,
      matched_keyword: matchedKeyword,
      rule_id: rule.id,
      status: "error",
      action_detail: errMsg
    });
    return { ok: false, status: "error", detail: errMsg };
  }

  let publicStatus = "";
  if (fb.publicReplyEnabled !== false && budget.used < MAX_SUBREQUESTS_SAFE) {
    const replyText = interpolateReplyTemplate(pickRandomReply(cfg.publicReplies), {
      name: senderName,
      keyword: matchedKeyword
    });
    budget.used++;
    const pubRes = await fetch(`${base}/${encodeURIComponent(commentId)}/comments`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ message: replyText })
    }).catch(() => null);
    if (pubRes?.ok) publicStatus = " + رد عام";
  }

  state.tokenError = null;
  state.sentTs.push(Date.now());
  if (!state.processedIds.includes(commentId)) state.processedIds.push(commentId);
  if (postId && senderId) {
    const list: string[] = Array.isArray(state.usersByMedia[postId]) ? state.usersByMedia[postId] : [];
    if (!list.includes(senderId)) state.usersByMedia[postId] = [...list.slice(-300), senderId];
  }

  const detail = `تم إرسال ${fb.useButtonCard !== false && card.hasUrl ? "بطاقة ماسنجر" : "رسالة خاصة"}${publicStatus}`;
  await appendAutoLog(db, {
    store_id: storeId,
    channel: "facebook",
    media_id: postId,
    external_id: commentId,
    sender_id: senderId,
    sender_name: senderName,
    inbound_text: commentText,
    matched_keyword: matchedKeyword,
    rule_id: rule.id,
    status: "sent",
    action_detail: detail
  });
  return { ok: true, status: "sent", detail };
}

export async function sweepFacebookStore(
  db: D1LikeDatabase,
  storeId: string,
  settings: any,
  opts: { dryRun?: boolean; maxOverride?: number | null } = {},
  budget = { used: 0 }
) {
  const cfg = settings?.omnichannelAutoReplyConfig || {};
  const fb = cfg.facebook || {};
  const state = await loadState(db, storeId, "facebook");
  const dryRun = Boolean(opts.dryRun);

  if (!cfg.enabled || !fb.enabled || !fb.accessToken || !fb.pageId) {
    return { skipped: true, reason: "فيسبوك غير مفعّل أو بيانات الصفحة ناقصة" };
  }
  if (!dryRun && state.cooldown_until > Date.now()) {
    return { skipped: true, reason: "في فترة تهدئة لحماية الصفحة", cooldownUntil: state.cooldown_until };
  }
  const maxPerHour = Number(cfg.maxDmsPerHour || 60);
  if (!dryRun && state.sentTs.length >= maxPerHour) {
    return { skipped: true, reason: `وصل للحد الساعي الآمن (${state.sentTs.length}/${maxPerHour})` };
  }
  const rules = getEffectiveRules(cfg, "facebook");
  if (!rules.length) return { skipped: true, reason: "لا توجد قواعد نشطة لصفحة فيسبوك" };

  const base = "https://graph.facebook.com/v21.0";
  const maxPosts = Math.min(Number(fb.maxPostsToScan || 3), 5);
  const maxPages = Math.min(Number(fb.maxCommentPagesPerPost || 4), 5);
  const maxSends = opts.maxOverride ?? Number(cfg.maxSendsPerRun || 5);
  let sentCount = 0;
  let scannedComments = 0;
  const previewMatches: any[] = [];

  if (budget.used >= MAX_SUBREQUESTS_SAFE) return { skipped: true, reason: "تم بلوغ حد الطلبات الفرعية" };

  budget.used++;
  const postsRes = await fetch(
    `${base}/${encodeURIComponent(fb.pageId)}/published_posts?fields=id,created_time,message&limit=${maxPosts}&access_token=${encodeURIComponent(fb.accessToken)}`
  );
  const postsJson: any = await postsRes.json().catch(() => ({}));
  if (!postsRes.ok) {
    if (isRateLimitError(postsRes.status, postsJson)) state.cooldown_until = Date.now() + COOLDOWN_MS;
    if (isTokenError(postsRes.status, postsJson)) {
      state.tokenError = { message: postsJson?.error?.message || "توكن الصفحة غير صالح (#190)", code: 190, at: new Date().toISOString() };
    }
    await saveState(db, state);
    return { ok: false, error: postsJson?.error?.message || `FB posts error HTTP ${postsRes.status}` };
  }

  state.tokenError = null;
  const posts = Array.isArray(postsJson?.data) ? postsJson.data : [];
  for (const post of posts) {
    if (sentCount >= maxSends || budget.used >= MAX_SUBREQUESTS_SAFE || state.cooldown_until > Date.now()) break;
    const postId = String(post.id || "");
    if (!postId) continue;

    let nextUrl: string | null =
      `${base}/${encodeURIComponent(postId)}/comments?fields=id,message,created_time,from{id,name},comments.limit(5){from{id}}&limit=50&access_token=${encodeURIComponent(fb.accessToken)}`;
    let pageCount = 0;

    while (nextUrl && pageCount < maxPages && sentCount < maxSends && budget.used < MAX_SUBREQUESTS_SAFE) {
      pageCount++;
      budget.used++;
      const cRes = await fetch(nextUrl);
      const cJson: any = await cRes.json().catch(() => ({}));
      if (!cRes.ok) {
        if (isRateLimitError(cRes.status, cJson)) state.cooldown_until = Date.now() + COOLDOWN_MS;
        break;
      }

      const comments = Array.isArray(cJson?.data) ? cJson.data : [];
      for (const c of comments) {
        if (sentCount >= maxSends || budget.used >= MAX_SUBREQUESTS_SAFE - 1) break;
        scannedComments++;
        const commentId = String(c.id || "");
        const commentText = String(c.message || "");
        const senderId = String(c?.from?.id || "");
        const senderName = String(c?.from?.name || senderId || "عميل فيسبوك");
        if (!commentId || !commentText) continue;

        if (!isWithin7Days(c.created_time)) continue;
        if (senderId && senderId === String(fb.pageId)) continue;
        if (state.processedIds.includes(commentId)) continue;

        const subComments = Array.isArray(c?.comments?.data) ? c.comments.data : [];
        if (subComments.some((sc: any) => String(sc?.from?.id || "") === String(fb.pageId))) continue;

        const postSentUsers: string[] = Array.isArray(state.usersByMedia[postId]) ? state.usersByMedia[postId] : [];
        if (senderId && postSentUsers.includes(senderId)) continue;

        const matched = matchRule(rules, commentText, postId);
        if (!matched) continue;

        const outcome = await sendFacebookMessengerAndPublicReply({
          db,
          storeId,
          cfg,
          state,
          commentId,
          postId,
          senderId,
          senderName,
          commentText,
          rule: matched.rule,
          matchedKeyword: matched.keyword,
          dryRun,
          budget
        });
        if (outcome.ok) {
          sentCount++;
          previewMatches.push({
            commentId,
            postId,
            senderName,
            keyword: matched.keyword,
            status: outcome.status
          });
        }
      }
      nextUrl = cJson?.paging?.next || null;
    }
  }

  state.last_swept_at = new Date().toISOString();
  state.lastRun = {
    at: state.last_swept_at,
    dryRun,
    scannedPosts: posts.length,
    scannedComments,
    sentCount,
    subrequests: budget.used
  };
  await saveState(db, state);
  return { ok: true, channel: "facebook", ...state.lastRun, previewMatches };
}

/* -------------------------------------------------------------------------- */
/* WhatsApp Business Real-Time Auto-Reply                                     */
/* -------------------------------------------------------------------------- */
export async function processWhatsAppAutoReply(
  db: D1LikeDatabase,
  _env: any,
  storeId: string,
  params: {
    senderPhone: string;
    customerName?: string;
    messageId: string;
    textBody: string;
    conversationId?: string;
    matchedOrderId?: string | null;
    settings?: any;
    dryRun?: boolean;
  }
): Promise<{ matched: boolean; sent: boolean; status: string; detail: string }> {
  const { senderPhone, customerName, messageId, textBody, conversationId, matchedOrderId, dryRun = false } = params;
  let settings = params.settings;
  if (!settings) {
    const storeRow = await db.prepare("SELECT settings_json FROM stores_data WHERE id = ?").bind(storeId).first<any>();
    settings = safeParseJson<any>(storeRow?.settings_json, {});
  }

  const cfg = settings?.omnichannelAutoReplyConfig;
  const waCfg = cfg?.whatsapp || {};
  if (!cfg?.enabled || !waCfg.enabled) {
    return { matched: false, sent: false, status: "disabled", detail: "الرد التلقائي للواتساب معطّل" };
  }

  if (waCfg.ignoreOrderKeywords !== false && isOrderConfirmationKeyword(textBody)) {
    return { matched: false, sent: false, status: "order_guard", detail: "مستثنى لصالح نظام تأكيد الطلبات" };
  }

  const rules = getEffectiveRules(cfg, "whatsapp");
  const matched = matchRule(rules, textBody);
  let chosenRule = matched?.rule || null;
  let matchedKeyword = matched?.keyword || "";

  if (!chosenRule && waCfg.fallbackEnabled && waCfg.fallbackMessage) {
    chosenRule = {
      id: "wa_fallback_welcome",
      keywords: ["ترحيب عام"],
      normKeywords: [],
      dmMessage: String(waCfg.fallbackMessage),
      buttonTitle: cfg.defaultButtonTitle || "تصفح المتجر",
      mediaId: undefined,
      imageUrl: undefined
    };
    matchedKeyword = "رد ترحيبي تلقائي";
  }

  if (!chosenRule) {
    return { matched: false, sent: false, status: "no_match", detail: "لا توجد كلمة مفتاحية مطابقة" };
  }

  const cleanPhone = String(senderPhone || "").replace(/\D/g, "");
  if (!cleanPhone) {
    return { matched: true, sent: false, status: "skipped", detail: "رقم الهاتف غير متوفر" };
  }

  // Human Handoff Pause Check: skip if a human agent replied manually inside WhatsApp chat recently
  const handoffHours = Number(waCfg.humanHandoffPauseHours ?? 4);
  if (!dryRun && handoffHours > 0 && conversationId) {
    const cutoffIso = new Date(Date.now() - handoffHours * 3600_000).toISOString();
    const recentOutbound = await db
      .prepare(
        "SELECT data_json, occurred_at FROM whatsapp_messages WHERE conversation_id = ? AND direction = 'outbound' AND occurred_at >= ? ORDER BY occurred_at DESC LIMIT 8"
      )
      .bind(conversationId, cutoffIso)
      .all<any>()
      .catch(() => ({ results: [] }));
    const hasHumanReply = (recentOutbound.results || []).some((row: any) => {
      const parsed = safeParseJson<any>(row?.data_json, {});
      return !parsed?.isAutoReply;
    });
    if (hasHumanReply) {
      await appendAutoLog(db, {
        store_id: storeId,
        channel: "whatsapp",
        external_id: messageId,
        sender_id: cleanPhone,
        sender_name: customerName || cleanPhone,
        inbound_text: textBody,
        matched_keyword: matchedKeyword,
        rule_id: chosenRule.id,
        status: "skipped",
        action_detail: `تم التخطي — موظف يتابع المحادثة يدوياً (نافذة ${handoffHours} ساعة)`
      });
      return { matched: true, sent: false, status: "human_handoff", detail: "موظف يتابع المحادثة" };
    }
  }

  const state = await loadState(db, storeId, "whatsapp");
  const cooldownHours = Number(waCfg.cooldownHoursPerCustomer ?? 6);
  const lastCustomerTs = Number(state.usersByMedia[cleanPhone] || 0);
  if (!dryRun && cooldownHours > 0 && lastCustomerTs && Date.now() - lastCustomerTs < cooldownHours * 3600_000) {
    await appendAutoLog(db, {
      store_id: storeId,
      channel: "whatsapp",
      external_id: messageId,
      sender_id: cleanPhone,
      sender_name: customerName || cleanPhone,
      inbound_text: textBody,
      matched_keyword: matchedKeyword,
      rule_id: chosenRule.id,
      status: "skipped",
      action_detail: `تم التخطي — منع تكرار لنفس العميل خلال ${cooldownHours} ساعة`
    });
    return { matched: true, sent: false, status: "cooldown_customer", detail: "ضمن فترة منع التكرار للعميل" };
  }

  const maxPerHour = Number(cfg.maxDmsPerHour || 60);
  if (!dryRun && state.sentTs.length >= maxPerHour) {
    return { matched: true, sent: false, status: "rate_capped", detail: "تم بلوغ الحد الساعي للردود الآلية" };
  }

  const lockKey = `wa:${storeId}:${messageId}`;
  const acquired = dryRun ? true : await acquireLock(db, lockKey, storeId, "whatsapp");
  if (!acquired) {
    return { matched: true, sent: false, status: "skipped", detail: "الرسالة معالجة مسبقاً (قفل ذري)" };
  }

  const renderedWaMessage = interpolateReplyTemplate(chosenRule.dmMessage, {
    name: customerName || cleanPhone,
    keyword: matchedKeyword
  });
  const card = buildCardSpec(
    renderedWaMessage,
    chosenRule.buttonTitle || cfg.defaultButtonTitle || "عرض التفاصيل",
    "whatsapp",
    cfg.utmEnabled !== false,
    chosenRule.id
  );

  if (dryRun) {
    await appendAutoLog(db, {
      store_id: storeId,
      channel: "whatsapp",
      external_id: messageId,
      sender_id: cleanPhone,
      sender_name: customerName || cleanPhone,
      inbound_text: textBody,
      matched_keyword: matchedKeyword,
      rule_id: chosenRule.id,
      status: "dry_run",
      action_detail: `محاكاة: مطابقة "${matchedKeyword}" -> ${waCfg.useInteractiveCta !== false && card.hasUrl ? "زر رابط CTA" : "رسالة نصية"}`
    });
    return { matched: true, sent: false, status: "dry_run", detail: "محاكاة مطابقة ناجحة" };
  }

  // Resolve existing store WhatsApp credentials
  const metaWa = settings?.metaWhatsAppConfig || {};
  const legacyWa = settings?.whatsappConfig || {};
  const phoneNumberId = String(metaWa.phoneNumberId || legacyWa.phoneNumberId || "").trim();
  const metaToken = String(metaWa.accessToken || legacyWa.accessToken || "").trim();

  let sendOk = false;
  let sendErr = "";
  let sentMethodLabel = "رسالة نصية";

  if (phoneNumberId && metaToken) {
    const useCta = waCfg.useInteractiveCta !== false && card.hasUrl && card.url;
    const bodyText = card.hasUrl
      ? `${card.title}${card.subtitle ? `\n${card.subtitle}` : ""}`.trim()
      : card.plainText;
    const httpsImage = chosenRule.imageUrl && chosenRule.imageUrl.startsWith("https://") ? chosenRule.imageUrl : undefined;

    const payload: any = useCta
      ? {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "interactive",
          interactive: {
            type: "cta_url",
            ...(httpsImage ? { header: { type: "image", image: { link: httpsImage } } } : {}),
            body: { text: bodyText || card.plainText },
            action: {
              name: "cta_url",
              parameters: {
                display_text: card.buttonTitle,
                url: card.url
              }
            }
          }
        }
      : {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanPhone,
          type: "text",
          text: { preview_url: true, body: card.plainText }
        };

    sentMethodLabel = useCta ? "زر رابط تفاعلي (CTA)" : "رسالة واتساب نصية";
    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${metaToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    const resJson: any = await res.json().catch(() => ({}));
    if (res.ok) {
      sendOk = true;
    } else {
      sendErr = resJson?.error?.message || `Meta WA HTTP ${res.status}`;
      if (isTokenError(res.status, resJson)) {
        state.tokenError = { message: sendErr, code: 190, at: new Date().toISOString() };
      }
    }
  } else if (legacyWa.apiUrl && legacyWa.instanceId && legacyWa.token) {
    // UltraMsg fallback if configured on store
    const cleanBase = String(legacyWa.apiUrl).replace(/\/$/, "");
    const form = new URLSearchParams({
      token: String(legacyWa.token),
      to: cleanPhone,
      body: card.plainText
    });
    const res = await fetch(`${cleanBase}/${encodeURIComponent(legacyWa.instanceId)}/messages/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    const resJson: any = await res.json().catch(() => ({}));
    if (res.ok && resJson?.sent !== "false") {
      sendOk = true;
      sentMethodLabel = "بوابة واتساب المباشرة";
    } else {
      sendErr = resJson?.error || `Gateway HTTP ${res.status}`;
    }
  } else {
    sendErr = "بيانات ربط WhatsApp Cloud API غير مكتملة بالمتجر";
  }

  if (!sendOk) {
    await releaseLockOnDryOrFail(db, lockKey);
    await appendAutoLog(db, {
      store_id: storeId,
      channel: "whatsapp",
      external_id: messageId,
      sender_id: cleanPhone,
      sender_name: customerName || cleanPhone,
      inbound_text: textBody,
      matched_keyword: matchedKeyword,
      rule_id: chosenRule.id,
      status: "error",
      action_detail: sendErr
    });
    await saveState(db, state);
    return { matched: true, sent: false, status: "error", detail: sendErr };
  }

  // Record outbound auto-reply inside whatsapp_messages (tagged isAutoReply: true)
  const outId = `wabot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();
  const convId = conversationId || `waconv_${storeId}_${cleanPhone}`;
  await db
    .prepare(
      `INSERT INTO whatsapp_messages (id, store_id, conversation_id, order_id, direction, body, occurred_at, data_json)
       VALUES (?, ?, ?, ?, 'outbound', ?, ?, ?)`
    )
    .bind(
      outId,
      storeId,
      convId,
      matchedOrderId || null,
      card.plainText,
      nowIso,
      JSON.stringify({
        id: outId,
        store_id: storeId,
        conversation_id: convId,
        order_id: matchedOrderId || null,
        direction: "outbound",
        body: card.plainText,
        occurred_at: nowIso,
        isAutoReply: true,
        ruleId: chosenRule.id,
        matchedKeyword
      })
    )
    .run()
    .catch(() => {});

  state.tokenError = null;
  state.sentTs.push(Date.now());
  state.usersByMedia[cleanPhone] = Date.now();
  state.last_swept_at = nowIso;
  state.lastRun = { at: nowIso, channel: "whatsapp", sentCount: 1 };
  await saveState(db, state);

  await appendAutoLog(db, {
    store_id: storeId,
    channel: "whatsapp",
    external_id: messageId,
    sender_id: cleanPhone,
    sender_name: customerName || cleanPhone,
    inbound_text: textBody,
    matched_keyword: matchedKeyword,
    rule_id: chosenRule.id,
    status: "sent",
    action_detail: `تم الرد الفوري (${sentMethodLabel})`
  });

  return { matched: true, sent: true, status: "sent", detail: sentMethodLabel };
}

/* -------------------------------------------------------------------------- */
/* Real-Time Meta Webhooks (Instagram + Facebook Page + Unified /meta)        */
/* -------------------------------------------------------------------------- */
export async function handleOmnichannelMetaWebhook(
  request: Request,
  env: any,
  db: D1LikeDatabase | null,
  json: JsonResponder
): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    const defaultToken = env?.META_VERIFY_TOKEN || "abdomedi_whatsapp_meta_token";
    if (mode === "subscribe" && challenge) {
      if (token === defaultToken) {
        return new Response(challenge, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
      }
      if (db) {
        const stores = await db.prepare("SELECT settings_json FROM stores_data").all<any>().catch(() => ({ results: [] }));
        const matched = (stores.results || []).some((row: any) => {
          const s = safeParseJson<any>(row.settings_json, {});
          return s?.omnichannelAutoReplyConfig?.verifyToken === token || s?.whatsappConfig?.metaVerifyToken === token;
        });
        if (matched) {
          return new Response(challenge, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
        }
      }
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (request.method !== "POST") {
    return json(request, env, { success: false, error: "Method not allowed" }, 405);
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get("x-hub-signature-256");
  const payload = safeParseJson<any>(rawBody, {});

  if (!db) {
    return json(request, env, { success: true, received: true, note: "DB binding unavailable" });
  }

  const storesRes = await db.prepare("SELECT id, settings_json FROM stores_data").all<any>().catch(() => ({ results: [] }));
  const stores = (storesRes.results || []).map((r: any) => ({
    id: r.id,
    settings: safeParseJson<any>(r.settings_json, {})
  }));

  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const objType = String(payload?.object || "").toLowerCase();
  const budget = { used: 0 };
  let processedEvents = 0;

  for (const entry of entries) {
    const entryTargetId = String(entry?.id || "").trim();
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];

    for (const change of changes) {
      const field = String(change?.field || "").toLowerCase();
      const value = change?.value || {};

      // A. Instagram comment event
      if (objType === "instagram" && field === "comments") {
        const commentId = String(value?.id || "");
        const commentText = String(value?.text || "");
        const mediaId = String(value?.media?.id || "");
        const senderId = String(value?.from?.id || "");
        const senderUsername = String(value?.from?.username || senderId);
        if (!commentId || !commentText) continue;

        const targetStore =
          stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.instagram?.igUserId === entryTargetId) ||
          stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.enabled && st.settings?.omnichannelAutoReplyConfig?.instagram?.enabled);
        if (!targetStore) continue;

        const cfg = targetStore.settings?.omnichannelAutoReplyConfig;
        const appSecret = cfg?.metaAppSecret || env?.META_APP_SECRET;
        if (!(await verifyMetaSignature(rawBody, sigHeader, appSecret))) {
          return json(request, env, { success: false, error: "Invalid Meta signature" }, 403);
        }

        const ig = cfg?.instagram || {};
        if (!cfg?.enabled || !ig.enabled || !ig.accessToken || !ig.igUserId) continue;
        const ownNorm = normalizeArabic(ig.ownUsername || "").replace(/^@/, "");
        if (ownNorm && normalizeArabic(senderUsername).replace(/^@/, "") === ownNorm) continue;

        const state = await loadState(db, targetStore.id, "instagram");
        if (state.cooldown_until > Date.now() || state.sentTs.length >= Number(cfg.maxDmsPerHour || 60)) continue;
        const mediaSentUsers: string[] = Array.isArray(state.usersByMedia[mediaId]) ? state.usersByMedia[mediaId] : [];
        if (senderId && mediaSentUsers.includes(senderId)) continue;

        const rules = getEffectiveRules(cfg, "instagram");
        const matched = matchRule(rules, commentText, mediaId);
        if (!matched) continue;

        await sendInstagramDmAndPublicReply({
          db,
          storeId: targetStore.id,
          cfg,
          state,
          commentId,
          mediaId,
          senderId,
          senderUsername,
          commentText,
          rule: matched.rule,
          matchedKeyword: matched.keyword,
          dryRun: false,
          budget
        });
        await saveState(db, state);
        processedEvents++;
      }

      // B. Facebook Page comment event
      if (objType === "page" && field === "feed" && value?.item === "comment" && value?.verb === "add") {
        const commentId = String(value?.comment_id || "");
        const postId = String(value?.post_id || "");
        const commentText = String(value?.message || "");
        const senderId = String(value?.from?.id || "");
        const senderName = String(value?.from?.name || senderId || "عميل فيسبوك");
        if (!commentId || !commentText) continue;

        const targetStore =
          stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.facebook?.pageId === entryTargetId) ||
          stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.enabled && st.settings?.omnichannelAutoReplyConfig?.facebook?.enabled);
        if (!targetStore) continue;

        const cfg = targetStore.settings?.omnichannelAutoReplyConfig;
        const appSecret = cfg?.metaAppSecret || env?.META_APP_SECRET;
        if (!(await verifyMetaSignature(rawBody, sigHeader, appSecret))) {
          return json(request, env, { success: false, error: "Invalid Meta signature" }, 403);
        }

        const fb = cfg?.facebook || {};
        if (!cfg?.enabled || !fb.enabled || !fb.accessToken || !fb.pageId) continue;
        if (senderId && senderId === String(fb.pageId)) continue;

        const state = await loadState(db, targetStore.id, "facebook");
        if (state.cooldown_until > Date.now() || state.sentTs.length >= Number(cfg.maxDmsPerHour || 60)) continue;
        const postSentUsers: string[] = Array.isArray(state.usersByMedia[postId]) ? state.usersByMedia[postId] : [];
        if (senderId && postSentUsers.includes(senderId)) continue;

        const rules = getEffectiveRules(cfg, "facebook");
        const matched = matchRule(rules, commentText, postId);
        if (!matched) continue;

        await sendFacebookMessengerAndPublicReply({
          db,
          storeId: targetStore.id,
          cfg,
          state,
          commentId,
          postId,
          senderId,
          senderName,
          commentText,
          rule: matched.rule,
          matchedKeyword: matched.keyword,
          dryRun: false,
          budget
        });
        await saveState(db, state);
        processedEvents++;
      }
    }

    // C. Direct Messages (Instagram DM & Facebook Messenger Inbox / Story Replies / Click-to-DM Ads)
    const messagingEvents = Array.isArray(entry?.messaging) ? entry.messaging : [];
    if (messagingEvents.length > 0 && (objType === "instagram" || objType === "page")) {
      const channel: "instagram" | "facebook" = objType === "instagram" ? "instagram" : "facebook";
      const targetStore =
        channel === "instagram"
          ? stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.instagram?.igUserId === entryTargetId) ||
            stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.enabled && st.settings?.omnichannelAutoReplyConfig?.instagram?.enabled)
          : stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.facebook?.pageId === entryTargetId) ||
            stores.find((st) => st.settings?.omnichannelAutoReplyConfig?.enabled && st.settings?.omnichannelAutoReplyConfig?.facebook?.enabled);

      if (targetStore) {
        const cfg = targetStore.settings?.omnichannelAutoReplyConfig;
        const appSecret = cfg?.metaAppSecret || env?.META_APP_SECRET;
        if (!(await verifyMetaSignature(rawBody, sigHeader, appSecret))) {
          return json(request, env, { success: false, error: "Invalid Meta signature" }, 403);
        }

        const chCfg = channel === "instagram" ? cfg?.instagram || {} : cfg?.facebook || {};
        const accountId = String(channel === "instagram" ? chCfg.igUserId || "" : chCfg.pageId || "").trim();
        const token = String(chCfg.accessToken || "").trim();
        const dmEnabled = chCfg.replyToDirectMessages !== false;

        if (cfg?.enabled && chCfg.enabled && dmEnabled && accountId && token) {
          const state = await loadState(db, targetStore.id, channel);
          const generalRules = getEffectiveRules(cfg, channel).filter((r) => !r.mediaId);
          const dmCooldownMs = 2 * 3600_000;

          for (const ev of messagingEvents) {
            if (budget.used >= MAX_SUBREQUESTS_SAFE) break;
            if (state.cooldown_until > Date.now() || state.sentTs.length >= Number(cfg.maxDmsPerHour || 60)) break;

            const isEcho = Boolean(ev?.message?.is_echo);
            const senderId = String(ev?.sender?.id || "").trim();
            const msgText = String(ev?.message?.text || ev?.postback?.title || "").trim();
            const mid = String(ev?.message?.mid || `${senderId}_${ev?.timestamp || Date.now()}`).trim();

            if (isEcho || !senderId || !msgText) continue;
            if (senderId === accountId || senderId === entryTargetId) continue;

            const dmCooldownKey = `dm:${senderId}`;
            const lastDmTs = Number(state.usersByMedia[dmCooldownKey] || 0);
            if (lastDmTs && Date.now() - lastDmTs < dmCooldownMs) continue;

            const matched = matchRule(generalRules, msgText);
            if (!matched) continue;

            const lockPrefix = channel === "instagram" ? "igdm" : "fbdm";
            const lockKey = `${lockPrefix}:${targetStore.id}:${mid}`;
            const acquired = await acquireLock(db, lockKey, targetStore.id, channel);
            if (!acquired) continue;

            const senderLabel = senderId;
            const renderedMsg = interpolateReplyTemplate(matched.rule.dmMessage, {
              name: "",
              keyword: matched.keyword
            });
            const card = buildCardSpec(
              renderedMsg,
              matched.rule.buttonTitle || cfg.defaultButtonTitle || "عرض التفاصيل",
              channel,
              cfg.utmEnabled !== false,
              matched.rule.id
            );

            const useCard = chCfg.useButtonCard !== false && card.hasUrl && card.url;
            const base = channel === "instagram" ? graphBaseForToken(token) : "https://graph.facebook.com/v21.0";
            const msgPayload = useCard
              ? {
                  recipient: { id: senderId },
                  message: {
                    attachment: {
                      type: "template",
                      payload: {
                        template_type: "generic",
                        elements: [
                          {
                            title: card.title,
                            ...(card.subtitle ? { subtitle: card.subtitle } : {}),
                            ...(matched.rule.imageUrl ? { image_url: matched.rule.imageUrl } : {}),
                            buttons: [{ type: "web_url", url: card.url, title: card.buttonTitle }]
                          }
                        ]
                      }
                    }
                  }
                }
              : {
                  recipient: { id: senderId },
                  message: { text: card.plainText }
                };

            budget.used++;
            const sendRes = await fetch(`${base}/${encodeURIComponent(accountId)}/messages`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify(msgPayload)
            });
            const sendData: any = await sendRes.json().catch(() => ({}));

            if (!sendRes.ok) {
              if (isRateLimitError(sendRes.status, sendData)) state.cooldown_until = Date.now() + COOLDOWN_MS;
              if (isTokenError(sendRes.status, sendData)) {
                state.tokenError = {
                  message: sendData?.error?.message || "التوكن غير صالح (#190)",
                  code: 190,
                  at: new Date().toISOString()
                };
              }
              await releaseLockOnDryOrFail(db, lockKey);
              await appendAutoLog(db, {
                store_id: targetStore.id,
                channel,
                media_id: "direct_message",
                external_id: mid,
                sender_id: senderId,
                sender_name: senderLabel,
                inbound_text: msgText,
                matched_keyword: matched.keyword,
                rule_id: matched.rule.id,
                status: "error",
                action_detail: sendData?.error?.message || `Meta DM HTTP ${sendRes.status}`
              });
              continue;
            }

            state.tokenError = null;
            state.sentTs.push(Date.now());
            state.usersByMedia[dmCooldownKey] = Date.now();
            await appendAutoLog(db, {
              store_id: targetStore.id,
              channel,
              media_id: "direct_message",
              external_id: mid,
              sender_id: senderId,
              sender_name: senderLabel,
              inbound_text: msgText,
              matched_keyword: matched.keyword,
              rule_id: matched.rule.id,
              status: "sent",
              action_detail: `رد تلقائي على رسالة خاصة (Inbox DM): ${useCard ? "بطاقة زر" : "رسالة نصية"}`
            });
            processedEvents++;
          }
          await saveState(db, state);
        }
      }
    }
  }

  return json(request, env, { success: true, processedEvents, object: objType || "unknown" });
}

/* -------------------------------------------------------------------------- */
/* Multi-Store Round-Robin Cron Sweep                                         */
/* -------------------------------------------------------------------------- */
export async function runOmnichannelCron(env: any, db: D1LikeDatabase | null): Promise<any> {
  if (!db) return { skipped: true, reason: "No D1 database bound" };
  await ensureMissingAppTables(db).catch(() => {});

  const [storesRes, statesRes] = await Promise.all([
    db.prepare("SELECT id, settings_json FROM stores_data WHERE settings_json LIKE '%omnichannelAutoReplyConfig%'").all<any>(),
    db.prepare("SELECT store_id, channel, last_swept_at FROM omnichannel_auto_state").all<any>()
  ]);

  const sweptMap = new Map<string, string>();
  for (const s of statesRes.results || []) {
    sweptMap.set(`${s.store_id}:${s.channel}`, s.last_swept_at || "");
  }

  const tasks: Array<{ storeId: string; channel: "instagram" | "facebook"; settings: any; lastSweptAt: string }> = [];
  for (const row of storesRes.results || []) {
    const settings = safeParseJson<any>(row.settings_json, {});
    const cfg = settings?.omnichannelAutoReplyConfig;
    if (!cfg?.enabled) continue;
    if (cfg.instagram?.enabled && cfg.instagram?.mode !== "webhook" && cfg.instagram?.accessToken && cfg.instagram?.igUserId) {
      tasks.push({
        storeId: row.id,
        channel: "instagram",
        settings,
        lastSweptAt: sweptMap.get(`${row.id}:instagram`) || ""
      });
    }
    if (cfg.facebook?.enabled && cfg.facebook?.mode !== "webhook" && cfg.facebook?.accessToken && cfg.facebook?.pageId) {
      tasks.push({
        storeId: row.id,
        channel: "facebook",
        settings,
        lastSweptAt: sweptMap.get(`${row.id}:facebook`) || ""
      });
    }
  }

  // Round-robin fairness: oldest-swept first
  tasks.sort((a, b) => a.lastSweptAt.localeCompare(b.lastSweptAt));

  const budget = { used: 0 };
  const results: any[] = [];
  for (const t of tasks.slice(0, MAX_STORES_PER_CRON)) {
    if (budget.used >= MAX_SUBREQUESTS_SAFE - 4) break;
    const res =
      t.channel === "instagram"
        ? await sweepInstagramStore(db, t.storeId, t.settings, { dryRun: false }, budget)
        : await sweepFacebookStore(db, t.storeId, t.settings, { dryRun: false }, budget);
    results.push({ storeId: t.storeId, channel: t.channel, ...res });
  }

  // Prune old idempotency locks (> 14 days) occasionally
  if (Math.random() < 0.15) {
    await db
      .prepare("DELETE FROM omnichannel_auto_locks WHERE created_at < ?")
      .bind(Date.now() - 14 * 86400_000)
      .run()
      .catch(() => {});
  }

  return { ok: true, tasksConsidered: tasks.length, executed: results.length, subrequests: budget.used, results };
}

/* -------------------------------------------------------------------------- */
/* Authenticated Dashboard Management APIs (/api/omnichannel-auto/*)          */
/* -------------------------------------------------------------------------- */
async function authorizeStoreRequest(
  request: Request,
  env: any,
  db: D1LikeDatabase,
  storeId: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader) return { ok: false, status: 401, error: "يجب تسجيل الدخول لإدارة أتمتة الردود" };
  const payload = await verifyBearerToken(authHeader, env, db);
  if (!payload) return { ok: false, status: 401, error: "جلسة الدخول منتهية أو غير صالحة" };

  if (payload.isAdmin || payload.userType === "admin") return { ok: true };
  if (payload.storeId && payload.storeId === storeId) return { ok: true };

  const userRow = await db
    .prepare("SELECT store_id, stores_json FROM users WHERE phone = ?")
    .bind(payload.phone)
    .first<any>()
    .catch(() => null);
  const ownedStores = safeParseJson<string[]>(userRow?.stores_json, []);
  if (userRow?.store_id === storeId || ownedStores.includes(storeId)) return { ok: true };

  return { ok: false, status: 403, error: "غير مصرح لك بالوصول لإعدادات هذا المتجر" };
}

export async function handleOmnichannelAutoApi(
  request: Request,
  env: any,
  db: D1LikeDatabase,
  json: JsonResponder
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? {}
      : ((await request.json().catch(() => ({}))) as Record<string, any>);

  const storeId = String(url.searchParams.get("storeId") || body.storeId || "").trim();
  if (!storeId) {
    return json(request, env, { success: false, error: "معرّف المتجر storeId مطلوب" }, 400);
  }

  const authCheck = await authorizeStoreRequest(request, env, db, storeId);
  if (authCheck.ok === false) {
    return json(request, env, { success: false, error: authCheck.error }, authCheck.status);
  }

  await ensureMissingAppTables(db).catch(() => {});

  // 1. GET /api/omnichannel-auto/status
  if (path === "/api/omnichannel-auto/status" && request.method === "GET") {
    const [igState, fbState, waState, storeRow, count24hRes] = await Promise.all([
      loadState(db, storeId, "instagram"),
      loadState(db, storeId, "facebook"),
      loadState(db, storeId, "whatsapp"),
      db.prepare("SELECT settings_json FROM stores_data WHERE id = ?").bind(storeId).first<any>(),
      db
        .prepare(
          "SELECT channel, COUNT(*) as cnt FROM omnichannel_auto_logs WHERE store_id = ? AND status = 'sent' AND created_at >= ? GROUP BY channel"
        )
        .bind(storeId, new Date(Date.now() - 86400_000).toISOString())
        .all<any>()
        .catch(() => ({ results: [] }))
    ]);

    const sent24h: Record<OmniChannel, number> = { instagram: 0, facebook: 0, whatsapp: 0 };
    for (const r of count24hRes.results || []) {
      if (r.channel === "instagram" || r.channel === "facebook" || r.channel === "whatsapp") {
        sent24h[r.channel] = Number(r.cnt || 0);
      }
    }

    const settings = safeParseJson<any>(storeRow?.settings_json, {});
    const cfg = settings?.omnichannelAutoReplyConfig || {};

    return json(request, env, {
      success: true,
      sentLastHour: {
        instagram: igState.sentTs.length,
        facebook: fbState.sentTs.length,
        whatsapp: waState.sentTs.length,
        total: igState.sentTs.length + fbState.sentTs.length + waState.sentTs.length
      },
      sent24h,
      channels: {
        instagram: {
          lastSweptAt: igState.last_swept_at,
          cooldownUntil: igState.cooldown_until,
          tokenError: igState.tokenError,
          lastRun: igState.lastRun,
          maskedToken: maskSecret(cfg?.instagram?.accessToken)
        },
        facebook: {
          lastSweptAt: fbState.last_swept_at,
          cooldownUntil: fbState.cooldown_until,
          tokenError: fbState.tokenError,
          lastRun: fbState.lastRun,
          maskedToken: maskSecret(cfg?.facebook?.accessToken)
        },
        whatsapp: {
          lastSweptAt: waState.last_swept_at,
          cooldownUntil: waState.cooldown_until,
          tokenError: waState.tokenError,
          lastRun: waState.lastRun
        }
      }
    });
  }

  // 2. GET /api/omnichannel-auto/logs
  if (path === "/api/omnichannel-auto/logs" && request.method === "GET") {
    const channelFilter = url.searchParams.get("channel") || "";
    const statusFilter = url.searchParams.get("status") || "";
    const limit = Math.min(Number(url.searchParams.get("limit") || 120), 250);

    let sql = "SELECT * FROM omnichannel_auto_logs WHERE store_id = ?";
    const bindings: any[] = [storeId];
    if (channelFilter && channelFilter !== "all") {
      sql += " AND channel = ?";
      bindings.push(channelFilter);
    }
    if (statusFilter && statusFilter !== "all") {
      sql += " AND status = ?";
      bindings.push(statusFilter);
    }
    sql += " ORDER BY created_at DESC LIMIT ?";
    bindings.push(limit);

    const rows = await db.prepare(sql).bind(...bindings).all<any>();
    return json(request, env, { success: true, logs: rows.results || [] });
  }

  // 3. POST /api/omnichannel-auto/verify
  if (path === "/api/omnichannel-auto/verify" && request.method === "POST") {
    const channel = String(body.channel || "instagram") as OmniChannel;
    const storeRow = await db.prepare("SELECT settings_json FROM stores_data WHERE id = ?").bind(storeId).first<any>();
    const settings = safeParseJson<any>(storeRow?.settings_json, {});
    const cfg = settings?.omnichannelAutoReplyConfig || {};

    if (channel === "instagram") {
      const accountId = String(body.accountId || cfg?.instagram?.igUserId || "").trim();
      const token = String(body.accessToken || cfg?.instagram?.accessToken || "").trim();
      if (!accountId || !token) {
        return json(request, env, { success: false, error: "أدخل IG User ID وAccess Token أولاً" }, 400);
      }
      const base = graphBaseForToken(token);
      const res = await fetch(`${base}/${encodeURIComponent(accountId)}?fields=id,username,name&access_token=${encodeURIComponent(token)}`);
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        return json(request, env, { success: false, error: data?.error?.message || `فشل التحقق من إنستجرام (HTTP ${res.status})` }, 400);
      }
      return json(request, env, {
        success: true,
        channel: "instagram",
        graphApi: base,
        account: { id: data.id, username: data.username || data.name || "" }
      });
    }

    if (channel === "facebook") {
      const pageId = String(body.accountId || cfg?.facebook?.pageId || "").trim();
      const token = String(body.accessToken || cfg?.facebook?.accessToken || "").trim();
      if (!pageId || !token) {
        return json(request, env, { success: false, error: "أدخل Page ID وPage Access Token أولاً" }, 400);
      }
      const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}?fields=id,name&access_token=${encodeURIComponent(token)}`);
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        return json(request, env, { success: false, error: data?.error?.message || `فشل التحقق من صفحة فيسبوك (HTTP ${res.status})` }, 400);
      }
      return json(request, env, {
        success: true,
        channel: "facebook",
        account: { id: data.id, name: data.name || "" }
      });
    }

    if (channel === "whatsapp") {
      const metaWa = settings?.metaWhatsAppConfig || {};
      const legacyWa = settings?.whatsappConfig || {};
      const phoneId = String(metaWa.phoneNumberId || legacyWa.phoneNumberId || "").trim();
      const waToken = String(metaWa.accessToken || legacyWa.accessToken || "").trim();
      if (phoneId && waToken) {
        const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}?fields=id,verified_name,display_phone_number&access_token=${encodeURIComponent(waToken)}`);
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          return json(request, env, { success: false, error: data?.error?.message || `تعذر التحقق من WhatsApp Cloud API (${res.status})` }, 400);
        }
        return json(request, env, {
          success: true,
          channel: "whatsapp",
          account: { id: data.id, name: data.verified_name || data.display_phone_number || "WhatsApp Cloud API" }
        });
      }
      if (legacyWa.apiUrl && legacyWa.instanceId && legacyWa.token) {
        return json(request, env, {
          success: true,
          channel: "whatsapp",
          account: { id: legacyWa.instanceId, name: "بوابة واتساب المباشرة المربوطة بالمتجر" }
        });
      }
      return json(request, env, { success: false, error: "يرجى ربط واتساب أولاً من صفحة واتساب أو متجر التطبيقات" }, 400);
    }

    return json(request, env, { success: false, error: "قناة غير معروفة" }, 400);
  }

  // 4. POST /api/omnichannel-auto/run (Dry-Run, Single-Send Test, Manual Sweep, or WA Simulation)
  if (path === "/api/omnichannel-auto/run" && request.method === "POST") {
    const channel = String(body.channel || "instagram") as OmniChannel;
    const dryRun = body.dryRun !== false && body.dryRun !== 0 && body.dryRun !== "false";
    const maxOverride = body.maxOverride !== undefined && body.maxOverride !== null ? Number(body.maxOverride) : null;

    const storeRow = await db.prepare("SELECT settings_json FROM stores_data WHERE id = ?").bind(storeId).first<any>();
    const settings = safeParseJson<any>(storeRow?.settings_json, {});

    if (channel === "instagram") {
      const res = await sweepInstagramStore(db, storeId, settings, { dryRun, maxOverride });
      return json(request, env, { success: true, result: res });
    }
    if (channel === "facebook") {
      const res = await sweepFacebookStore(db, storeId, settings, { dryRun, maxOverride });
      return json(request, env, { success: true, result: res });
    }
    if (channel === "whatsapp") {
      const sampleText = String(body.sampleText || "السعر");
      const samplePhone = String(body.samplePhone || "201000000000");
      const res = await processWhatsAppAutoReply(db, env, storeId, {
        senderPhone: samplePhone,
        customerName: "عميل اختباري",
        messageId: `sim_${Date.now()}`,
        textBody: sampleText,
        settings,
        dryRun
      });
      return json(request, env, { success: true, result: res });
    }

    return json(request, env, { success: false, error: "قناة غير مدعومة" }, 400);
  }

  // 5. POST /api/omnichannel-auto/sync-sheet
  if (path === "/api/omnichannel-auto/sync-sheet" && request.method === "POST") {
    const sheetUrl = String(body.sheetCsvUrl || "").trim();
    if (!sheetUrl) {
      return json(request, env, { success: false, error: "أدخل رابط Google Sheet CSV المنشور" }, 400);
    }
    let parsedUrl: URL;
    try {
      parsedUrl = assertSafeGoogleSheetUrl(sheetUrl);
    } catch (err: any) {
      return json(request, env, { success: false, error: err?.message || "رابط غير صالح" }, 400);
    }

    const res = await fetch(parsedUrl.toString(), { method: "GET" });
    if (!res.ok) {
      return json(request, env, { success: false, error: `تعذر جلب ملف الشيت (HTTP ${res.status})` }, 400);
    }
    const csvText = await res.text();
    const rules = parseCsvRules(csvText);
    return json(request, env, { success: true, rulesCount: rules.length, rules });
  }

  // 6. GET /api/omnichannel-auto/media (Visual Post/Reel Picker)
  if (path === "/api/omnichannel-auto/media" && request.method === "GET") {
    const channel = String(url.searchParams.get("channel") || "instagram") as "instagram" | "facebook";
    const storeRow = await db.prepare("SELECT settings_json FROM stores_data WHERE id = ?").bind(storeId).first<any>();
    const settings = safeParseJson<any>(storeRow?.settings_json, {});
    const cfg = settings?.omnichannelAutoReplyConfig || {};

    if (channel === "instagram") {
      const igUserId = String(cfg?.instagram?.igUserId || "").trim();
      const token = String(cfg?.instagram?.accessToken || "").trim();
      if (!igUserId || !token) {
        return json(request, env, { success: false, error: "احفظ بيانات ربط إنستجرام (IG User ID والتوكن) أولاً" }, 400);
      }
      const base = graphBaseForToken(token);
      const res = await fetch(
        `${base}/${encodeURIComponent(igUserId)}/media?fields=id,caption,media_type,thumbnail_url,media_url,timestamp,permalink&limit=12&access_token=${encodeURIComponent(token)}`
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        return json(request, env, { success: false, error: data?.error?.message || `تعذر جلب منشورات إنستجرام (${res.status})` }, 400);
      }
      const items = (Array.isArray(data?.data) ? data.data : []).map((m: any) => ({
        id: String(m.id || ""),
        caption: String(m.caption || ""),
        mediaType: String(m.media_type || "POST"),
        thumbnailUrl: String(m.thumbnail_url || m.media_url || ""),
        timestamp: String(m.timestamp || ""),
        permalink: String(m.permalink || "")
      }));
      return json(request, env, { success: true, channel: "instagram", items });
    }

    if (channel === "facebook") {
      const pageId = String(cfg?.facebook?.pageId || "").trim();
      const token = String(cfg?.facebook?.accessToken || "").trim();
      if (!pageId || !token) {
        return json(request, env, { success: false, error: "احفظ بيانات صفحة فيسبوك (Page ID والتوكن) أولاً" }, 400);
      }
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/published_posts?fields=id,message,full_picture,created_time,permalink_url&limit=12&access_token=${encodeURIComponent(token)}`
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        return json(request, env, { success: false, error: data?.error?.message || `تعذر جلب منشورات فيسبوك (${res.status})` }, 400);
      }
      const items = (Array.isArray(data?.data) ? data.data : []).map((p: any) => ({
        id: String(p.id || ""),
        caption: String(p.message || ""),
        mediaType: "POST",
        thumbnailUrl: String(p.full_picture || ""),
        timestamp: String(p.created_time || ""),
        permalink: String(p.permalink_url || "")
      }));
      return json(request, env, { success: true, channel: "facebook", items });
    }

    return json(request, env, { success: false, error: "القناة يجب أن تكون instagram أو facebook" }, 400);
  }

  return json(request, env, { success: false, error: `مسار غير معروف: ${path}` }, 404);
}
