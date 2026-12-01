import { verifyBearerToken } from "./auth";
import { getStoreDataFromD1, saveStoreDataToD1 } from "./dbApi";
import type { D1LikeDatabase } from "./d1Types";
import {
  buildConfirmItOrderPayload,
  resolveConfirmItConfigFromSettings,
  resolveConfirmItTarget,
  isOrderPaidOnlineForConfirmIt,
  maskConfirmItTarget
} from "../../utils/confirmit";

const SHIPPING_STATUSES = new Set([
  "قيد_التنفيذ", "تم_الارسال", "قيد_الشحن", "تم_توصيلها", "تم_التوصيل",
  "تم_التحصيل", "مدفوعة", "مرتجع", "مرتجع_جزئي", "فشل_التوصيل",
  "مرتجع_بعد_الاستلام", "تم_الاستبدال", "تمت_الاعادة_لشركة_الشحن"
]);

function response(request: Request, env: any, body: unknown, status = 200): Response {
  const origin = request.headers.get("Origin") || "";
  const headers = new Headers({ "content-type": "application/json; charset=utf-8" });
  if (origin === env.APP_ORIGIN || origin === "https://app.abdomedi.com") {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
  } else if (!origin) headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
  headers.set("access-control-allow-headers", "Content-Type,Authorization,X-Store-Id");
  return new Response(JSON.stringify(body), { status, headers });
}

async function bodyOf(request: Request): Promise<any> {
  try { return await request.json(); } catch { return {}; }
}

async function requireStoreAccess(request: Request, env: any, db: D1LikeDatabase, storeId: string) {
  const auth = request.headers.get("authorization") || "";
  const token = auth ? await verifyBearerToken(auth, env, db) : null;
  if (!token) return { ok: false, status: 401, error: "يجب تسجيل الدخول أولاً." };
  if (token.isAdmin || token.userType === "admin") return { ok: true, token };

  // Owner sessions are intentionally not bound to one store at login time.
  // Resolve their actual membership from D1 instead of rejecting a valid owner
  // session merely because the signed token has no storeId.
  if (token.userType === "employee") {
    if (token.storeId && String(token.storeId) === String(storeId)) return { ok: true, token };
    return { ok: false, status: 403, error: "لا تملك صلاحية الوصول إلى هذا المتجر." };
  }

  try {
    const [userRow, storeRow] = await Promise.all([
      db.prepare("SELECT stores_json, owned_store_ids_json, data_json FROM users WHERE phone = ? LIMIT 1").bind(token.phone).first<any>(),
      db.prepare("SELECT owner_phone FROM stores_data WHERE id = ? LIMIT 1").bind(storeId).first<any>()
    ]);
    const parseArray = (value: any): any[] => {
      if (Array.isArray(value)) return value;
      if (typeof value !== "string" || !value.trim()) return [];
      try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
    };
    const data = (() => {
      try { return userRow?.data_json ? JSON.parse(userRow.data_json) : {}; } catch { return {}; }
    })();
    const memberships = [
      ...parseArray(userRow?.owned_store_ids_json),
      ...parseArray(userRow?.stores_json).flatMap((item: any) => typeof item === "string" ? [item] : [item?.id, item?.storeId]),
      ...parseArray(data?.ownedStoreIds),
      ...parseArray(data?.stores).flatMap((item: any) => typeof item === "string" ? [item] : [item?.id, item?.storeId])
    ].filter(Boolean).map(String);
    const memberByUser = memberships.includes(String(storeId));
    const ownerPhone = String(storeRow?.owner_phone || "").trim();
    const memberByStoreOwner = ownerPhone && ownerPhone === String(token.phone).trim();
    if (memberByUser || memberByStoreOwner) return { ok: true, token };
  } catch {
    // Fail closed if membership cannot be verified.
  }
  return { ok: false, status: 403, error: "عضوية المتجر غير صالحة لهذا الحساب." };
}

function resolveFromSettings(settings: any, override?: string) {
  return override ? resolveConfirmItTarget(override) : resolveConfirmItConfigFromSettings(settings).resolved;
}

async function postConfirmIt(targetUrl: string, payload: any, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(targetUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch {}
    return { res, data, raw: text };
  } finally { clearTimeout(timer); }
}

async function dispatch(request: Request, env: any, db: D1LikeDatabase, input: any) {
  const storeId = String(input.storeId || "").trim();
  const order = input.order;
  if (!storeId || !order) return { success: false, statusCode: 400, error: "storeId وبيانات الطلب مطلوبة" };
  const access = await requireStoreAccess(request, env, db, storeId);
  if (!access.ok) return { success: false, statusCode: access.status, error: access.error };
  const store = await getStoreDataFromD1(db, storeId);
  if (!store) return { success: false, statusCode: 404, error: "المتجر غير موجود" };
  const cfg = resolveConfirmItConfigFromSettings(store.settings);
  if (!input.targetKeyOrUrl && (!cfg.isActive || !cfg.resolved.valid)) {
    return { success: false, statusCode: 400, error: "تكامل Confirm It غير مفعل أو معرّف المتجر السري غير مضبوط." };
  }
  if (!input.manual && !input.targetKeyOrUrl && !cfg.autoSendOnNewOrder) {
    return { success: false, skipped: true, statusCode: 200, error: "الإرسال التلقائي عند الطلب الجديد معطل." };
  }
  if (!input.manual && !input.targetKeyOrUrl && !cfg.sendOnlinePaidOrders && isOrderPaidOnlineForConfirmIt(order)) {
    return { success: false, skipped: true, statusCode: 200, error: "تم تخطي الإرسال لأن الطلب مدفوع أونلاين." };
  }
  const target = resolveFromSettings(store.settings, input.targetKeyOrUrl);
  if (!target.valid || !target.url) return { success: false, statusCode: 400, error: target.error || "رابط Confirm It غير صالح." };
  const built = buildConfirmItOrderPayload(order, { includeShippingLines: cfg.includeShippingLines });
  if (!built.ok || !built.payload) return { success: false, statusCode: 400, error: built.error || "تعذر تجهيز بيانات الطلب." };
  let lastStatus = 502;
  let lastError = "تعذر الاتصال بخادم Confirm It.";
  for (const delay of [0, 600, 1800]) {
    if (delay) await new Promise(r => setTimeout(r, delay));
    try {
      const { res, data, raw } = await postConfirmIt(target.url, built.payload);
      lastStatus = res.status;
      const text = typeof data === "string" ? data : JSON.stringify(data || "");
      if (res.status === 201 || (res.status === 200 && text.toLowerCase().includes("order already exists"))) {
        const alreadyExists = text.toLowerCase().includes("order already exists");
        const sync = { status: alreadyExists ? "already_exists" : "sent", sentAt: new Date().toISOString(), orderNumberSent: String(built.payload.order_number), statusCode: res.status };
        if (input.persistOrderStatus !== false && order.id) {
          const latest = await getStoreDataFromD1(db, storeId);
          const idx = latest?.orders?.findIndex((o: any) => o.id === order.id);
          if (latest && idx >= 0) {
            latest.orders[idx] = { ...latest.orders[idx], confirmItSync: sync };
            await saveStoreDataToD1(db, storeId, latest);
          }
        }
        return { success: true, alreadyExists, statusCode: res.status, maskedUrl: target.maskedUrl, orderNumberSent: built.payload.order_number, provinceResolved: built.provinceResolved, syncRecord: sync, message: alreadyExists ? "الطلب مسجل مسبقاً في Confirm It." : "تم إرسال الطلب إلى Confirm It بنجاح." };
      }
      lastError = (data && typeof data === "object" && (data.error || data.message || data.detail)) || raw || `خطأ من Confirm It (${res.status})`;
      if (res.status >= 400 && res.status < 500) break;
    } catch (e: any) { lastStatus = e?.name === "AbortError" ? 504 : 502; lastError = e?.name === "AbortError" ? "انتهت مهلة الاتصال بخادم Confirm It." : e?.message || lastError; }
  }
  return { success: false, statusCode: lastStatus, maskedUrl: target.maskedUrl, orderNumberSent: built.payload.order_number, error: String(lastError) };
}

async function callback(request: Request, env: any, db: D1LikeDatabase): Promise<Response> {
  const url = new URL(request.url);
  let body: any = {};
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  try { body = ct.includes("application/x-www-form-urlencoded") ? Object.fromEntries((await request.formData()).entries()) : await request.json(); } catch {}
  const storeId = String(url.searchParams.get("storeId") || request.headers.get("X-Store-Id") || body.store_id || "").trim();
  let store: any = storeId ? await getStoreDataFromD1(db, storeId) : null;
  let actualStoreId = storeId;
  const ref = String(body.order_number || body.orderNumber || body.name || body.order_id || body.orderId || body.id || body.reference || body.data?.order_number || url.searchParams.get("order_number") || url.searchParams.get("order_id") || "").replace(/^#/, "").trim();
  const phone = String(body.customer_phone || body.phone || body.customerPhone || body.data?.phone || "");
  if (!store && (ref || phone)) {
    const rows = await db.prepare("SELECT store_id, id, order_number, customer_phone FROM orders ORDER BY updated_at DESC LIMIT 300").all<any>();
    const found = (rows.results || []).find((o: any) => (ref && (String(o.order_number || "").replace(/^#/, "") === ref || String(o.id) === ref)) || (phone && String(o.customer_phone || "").replace(/\D/g, "").slice(-9) === phone.replace(/\D/g, "").slice(-9)));
    if (found) { actualStoreId = found.store_id; store = await getStoreDataFromD1(db, actualStoreId); }
  }
  if (!store) return response(request, env, { success: false, error: "تعذر العثور على المتجر أو الطلب المرتبط." }, 404);
  const orders = Array.isArray(store.orders) ? [...store.orders] : [];
  const idx = orders.findIndex((o: any) => String(o.orderNumber || "").replace(/^#/, "") === ref || String(o.id) === ref || String(o.confirmItSync?.orderNumberSent || "").replace(/^#/, "") === ref || (phone && String(o.customerPhone || "").replace(/\D/g, "").slice(-9) === phone.replace(/\D/g, "").slice(-9)));
  if (idx < 0) return response(request, env, { success: false, error: `لم يتم العثور على الطلب رقم [${ref || phone || "غير محدد"}]` }, 404);
  const current = orders[idx]; const updated = { ...current }; const now = new Date().toISOString();
  const event = String(body.event || body.type || body.action || url.searchParams.get("event") || "").toLowerCase();
  const status = String(body.status || body.confirmation_status || body.order_status || body.data?.status || url.searchParams.get("status") || "").toLowerCase();
  const financial = String(body.financial_status || body.data?.financial_status || "").toLowerCase();
  const carrier = SHIPPING_STATUSES.has(String(current.status || ""));
  const logs = Array.isArray(updated.confirmationLogs) ? [...updated.confirmationLogs] : [];
  const note = (s: string) => { updated.notes = updated.notes ? `${updated.notes}\n${s}` : s; };
  if (event.includes("confirm") || status.includes("confirm") || status.includes("مؤكد") || body.confirmed === true) { if (!carrier) { updated.status = "مؤكد"; updated.confirmedAt = now; } updated.confirmedVia = "Confirm It"; note("[Confirm It] تم تأكيد الطلب آلياً"); logs.push({ id: `ci_${Date.now()}`, timestamp: now, action: "confirmed", performedBy: "Confirm It" }); }
  else if (event.includes("cancel") || status.includes("cancel") || status.includes("ملغي") || body.cancelled === true) { if (!carrier) { updated.status = "ملغي"; updated.cancelledAt = now; updated.cancellationReason = body.reason || "ألغى العميل الطلب عبر Confirm It"; } updated.cancelledVia = "Confirm It"; note("[Confirm It] تم إلغاء الطلب آلياً"); logs.push({ id: `ci_${Date.now()}`, timestamp: now, action: "cancelled", performedBy: "Confirm It" }); }
  if (financial === "paid" || event.includes("paid")) { updated.paymentStatus = "مدفوع"; updated.paymentMethod = body.gateway || "Confirm It Online Payment"; note("[Confirm It] قام العميل بالدفع أونلاين"); }
  if (body.new_address || body.address || body.customer_address) { if (!carrier) updated.customerAddress = String(body.new_address || body.address || body.customer_address); }
  updated.confirmationLogs = logs; updated.updatedAt = now; orders[idx] = updated; store.orders = orders; await saveStoreDataToD1(db, actualStoreId, store);
  return response(request, env, { success: true, orderId: updated.id, orderNumber: updated.orderNumber, newStatus: updated.status, paymentStatus: updated.paymentStatus, updatedAt: now });
}

async function syncStatuses(request: Request, env: any, db: D1LikeDatabase, storeId: string): Promise<Response> {
  const access = await requireStoreAccess(request, env, db, storeId);
  if (!access.ok) return response(request, env, { success: false, error: access.error }, access.status);
  const store = await getStoreDataFromD1(db, storeId);
  if (!store) return response(request, env, { success: false, error: "المتجر غير موجود" }, 404);
  const cfg = resolveConfirmItConfigFromSettings(store.settings);
  if (!cfg.isActive || !cfg.resolved.valid || !cfg.resolved.url) return response(request, env, { success: false, skipped: true, error: "تطبيق Confirm It غير مفعل أو معرّف المتجر غير مضبوط." });
  let remote: any = null;
  try {
    const res = await fetch(cfg.resolved.url, { headers: { Accept: "application/json" } });
    if (!res.ok) return response(request, env, { success: false, error: `تعذر سحب الحالات من Confirm It (${res.status})` }, 502);
    remote = await res.json();
  } catch { return response(request, env, { success: false, error: "تعذر الاتصال بخادم Confirm It." }, 502); }
  const remoteOrders = Array.isArray(remote) ? remote : Array.isArray(remote?.results) ? remote.results : [];
  const orders = Array.isArray(store.orders) ? [...store.orders] : [];
  let updatedCount = 0, confirmedCount = 0, cancelledCount = 0, unreachableCount = 0;
  for (const item of remoteOrders) {
    const ref = String(item?.external_id || "").replace(/^#/, "").trim();
    const idx = orders.findIndex((o: any) => String(o.orderNumber || "").replace(/^#/, "") === ref || String(o.id) === ref || String(o.confirmItSync?.orderNumberSent || "").replace(/^#/, "") === ref);
    if (idx < 0) continue;
    const current = orders[idx];
    const remoteStatus = String(item?.status || "").toLowerCase().trim();
    const previous = current.confirmItSync || {};
    const changed = previous.remoteStatus !== remoteStatus;
    const help = Boolean(item?.help_requested || item?.support_requested || item?.needs_support);
    if (!changed && Boolean(previous.helpRequested) === help) continue;
    const updated = { ...current };
    const carrier = SHIPPING_STATUSES.has(String(current.status || ""));
    const logs = Array.isArray(updated.confirmationLogs) ? [...updated.confirmationLogs] : [];
    const now = new Date().toISOString();
    const note = (s: string) => { updated.notes = updated.notes ? `${updated.notes}\n${s}` : s; };
    if (remoteStatus === "confirmed" && !carrier && updated.status !== "مؤكد") { updated.status = "مؤكد"; updated.confirmedAt = item?.responded_at || now; updated.confirmedVia = "Confirm It"; note("[Confirm It] تم تأكيد الطلب آلياً"); logs.push({ id: `ci_sync_${Date.now()}`, timestamp: now, action: "confirmed", performedBy: "Confirm It" }); confirmedCount++; }
    if (remoteStatus === "cancelled" && !carrier && updated.status !== "ملغي") { updated.status = "ملغي"; updated.cancelledAt = item?.responded_at || now; updated.cancelledVia = "Confirm It"; note("[Confirm It] تم إلغاء الطلب آلياً"); logs.push({ id: `ci_sync_${Date.now()}`, timestamp: now, action: "cancelled", performedBy: "Confirm It" }); cancelledCount++; }
    if (remoteStatus === "unreachable" && !carrier && ["جاري_المراجعة", "مؤجل", "مجدول"].includes(String(updated.status || ""))) { updated.status = "في_انتظار_المكالمة"; note("[Confirm It] لم يرد العميل"); unreachableCount++; }
    if (help && !previous.helpRequested && !carrier && updated.status !== "ملغي") { updated.status = "في_انتظار_المكالمة"; note("[Confirm It] العميل طلب الدعم"); }
    updated.confirmationLogs = logs;
    updated.confirmItSync = { ...previous, status: previous.status || "sent", orderNumberSent: previous.orderNumberSent || ref, remoteStatus, remoteUpdatedAt: item?.responded_at || now, confirmItOrderId: item?.id, helpRequested: help || Boolean(previous.helpRequested) };
    updated.updatedAt = now; orders[idx] = updated; updatedCount++;
  }
  if (updatedCount) { store.orders = orders; await saveStoreDataToD1(db, storeId, store); }
  return response(request, env, { success: true, remoteCount: remoteOrders.length, updatedCount, confirmedCount, cancelledCount, unreachableCount, maskedUrl: cfg.resolved.maskedUrl });
}

export async function handleConfirmIt(request: Request, env: any, db: D1LikeDatabase): Promise<Response> {
  if (request.method === "OPTIONS") return response(request, env, null, 204);
  const url = new URL(request.url);
  if (url.pathname === "/api/v1/confirmit/callback" || url.pathname === "/api/v1/webhooks/confirmit") {
    if (request.method === "GET") return response(request, env, { success: true, ready: true, service: "Confirm It Inbound Callback" });
    return callback(request, env, db);
  }
  const body = await bodyOf(request);
  const storeId = String(body.storeId || url.searchParams.get("storeId") || "").trim();
  if (!storeId) return response(request, env, { success: false, error: "storeId مطلوب" }, 400);
  const access = await requireStoreAccess(request, env, db, storeId);
  if (!access.ok) return response(request, env, { success: false, error: access.error }, access.status);
  const store = await getStoreDataFromD1(db, storeId);
  if (!store) return response(request, env, { success: false, error: "المتجر غير موجود" }, 404);
  if (url.pathname.endsWith("/test")) {
    const target = resolveFromSettings(store.settings, body.targetKeyOrUrl);
    if (!target.valid || !target.url) return response(request, env, { success: false, error: target.error || "رابط Confirm It غير صالح" }, 400);
    if (!body.sendTestOrder) {
      try {
        const res = await fetch(target.url, { headers: { Accept: "application/json" } });
        return response(request, env, {
          success: res.ok,
          statusCode: res.status,
          maskedUrl: target.maskedUrl,
          error: res.ok ? undefined : `استجاب Confirm It بحالة HTTP ${res.status}. الرابط بصيغته صحيح، لكن الخادم رفض الطلب أو لم يجد المورد.`
        }, res.ok ? 200 : 400);
      } catch {
        return response(request, env, { success: false, statusCode: 502, error: "تعذر الاتصال بخادم Confirm It بعد التحقق من صيغة الرابط." }, 502);
      }
    }
    const testOrder = { id: `TEST-${Date.now().toString().slice(-6)}`, orderNumber: `TEST-${Date.now().toString().slice(-6)}`, customerName: "Test Order", customerPhone: body.testPhone, customerAddress: "12 El Nasr Street", city: "Nasr City", governorate: "Cairo", paymentMethod: "COD", paymentStatus: "بانتظار الدفع", productName: "Test product", productPrice: 400, shippingFee: 50, totalPrice: 450, items: [{ productId: "test", name: "Test product", quantity: 1, price: 400 }] };
    const result = await dispatch(request, env, db, { storeId, order: testOrder, targetKeyOrUrl: body.targetKeyOrUrl, manual: true, persistOrderStatus: false });
    return response(request, env, result, result.success ? 200 : 400);
  }
  if (url.pathname.endsWith("/send-order")) {
    const result = await dispatch(request, env, db, body);
    const resultStatus = result.statusCode || 502;
    return response(request, env, result, result.success || result.skipped ? 200 : resultStatus >= 400 && resultStatus < 500 ? 400 : 502);
  }
  if (url.pathname.endsWith("/sync-statuses")) return syncStatuses(request, env, db, storeId);
  return response(request, env, { success: false, error: "مسار Confirm It غير موجود" }, 404);
}
