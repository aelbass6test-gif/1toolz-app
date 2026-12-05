import { verifyBearerToken } from "./auth";
import { getStoreDataFromD1, saveStoreDataToD1 } from "./dbApi";
import type { D1LikeDatabase } from "./d1Types";
import {
  applyConfirmItRemoteState,
  buildConfirmItOrderPayload,
  enrichConfirmItRemoteOrderDetail,
  extractConfirmItCancellationReason,
  extractConfirmItEventsArray,
  extractConfirmItHelpRequest,
  fetchConfirmItDashboardOrdersMap,
  generateConfirmItSecretHex,
  isConfirmItLoginOrRedirectResponse,
  isGenericConfirmItCancellationReason,
  resolveConfirmItConfigFromSettings,
  resolveConfirmItTarget,
  isOrderPaidOnlineForConfirmIt,
  normalizeConfirmItStatus,
  signInConfirmItSession,
  timingSafeSecretEqual,
  type ConfirmItDetailProbeState
} from "../../utils/confirmit";
import { cancelPrePickupWaybillAndRefund } from "../../utils/carrierPrePickupCancel";
import { hasBostaShipmentBeenPickedUp } from "../../utils/shippingStatus";

function response(request: Request, env: any, body: unknown, status = 200): Response {
  const origin = request.headers.get("Origin") || "";
  const headers = new Headers({ "content-type": "application/json; charset=utf-8" });
  if (origin === env.APP_ORIGIN || origin === "https://app.abdomedi.com") {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
  } else if (!origin) headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
  headers.set("access-control-allow-headers", "Content-Type,Authorization,X-Store-Id,X-ConfirmIt-Secret,X-Webhook-Secret");
  return new Response(JSON.stringify(body), { status, headers });
}

async function bodyOf(request: Request): Promise<any> {
  try {
    const ct = (request.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("application/x-www-form-urlencoded")) {
      const form = await request.formData();
      const obj: Record<string, any> = {};
      form.forEach((v, k) => { obj[k] = typeof v === "string" ? v : ""; });
      return obj;
    }
    return await request.json();
  } catch {
    return {};
  }
}

async function requireStoreAccess(request: Request, env: any, db: D1LikeDatabase, storeId: string) {
  const auth = request.headers.get("authorization") || "";
  const token = auth ? await verifyBearerToken(auth, env, db) : null;
  if (!token) return { ok: false, status: 401, error: "يجب تسجيل الدخول أولاً." };
  if (token.isAdmin || token.userType === "admin") return { ok: true, token };

  if (token.userType === "employee") {
    if (token.storeId && String(token.storeId) === String(storeId)) return { ok: true, token };
    return { ok: false, status: 403, error: "لا تملك صلاحية الوصول إلى هذا المتجر." };
  }

  try {
    const membershipRow = await db.prepare("SELECT s.owner_phone, u.stores_json, u.owned_store_ids_json, u.data_json FROM stores_data s LEFT JOIN users u ON u.phone = ? WHERE s.id = ? LIMIT 1").bind(token.phone, storeId).first<any>();
    const parseArray = (value: any): any[] => {
      if (Array.isArray(value)) return value;
      if (typeof value !== "string" || !value.trim()) return [];
      try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
    };
    const data = (() => {
      try { return membershipRow?.data_json ? JSON.parse(membershipRow.data_json) : {}; } catch { return {}; }
    })();
    const memberships = [
      ...parseArray(membershipRow?.owned_store_ids_json),
      ...parseArray(membershipRow?.stores_json).flatMap((item: any) => typeof item === "string" ? [item] : [item?.id, item?.storeId]),
      ...parseArray(data?.ownedStoreIds),
      ...parseArray(data?.stores).flatMap((item: any) => typeof item === "string" ? [item] : [item?.id, item?.storeId])
    ].filter(Boolean).map(String);
    const memberByUser = memberships.includes(String(storeId));
    const ownerPhone = String(membershipRow?.owner_phone || "").trim();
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

const buildPatch = (ord: any) => ({
  id: ord.id,
  status: ord.status,
  confirmItSync: ord.confirmItSync,
  confirmedAt: ord.confirmedAt,
  confirmedVia: ord.confirmedVia,
  cancelledAt: ord.cancelledAt,
  cancelledVia: ord.cancelledVia,
  cancellationReason: ord.cancellationReason,
  notes: ord.notes,
  internalNotes: ord.internalNotes,
  auditLogs: ord.auditLogs,
  confirmationLogs: ord.confirmationLogs,
  waybillNumber: ord.waybillNumber,
  bostaTrackingNumber: ord.bostaTrackingNumber,
  bostaDeliveryId: ord.bostaDeliveryId,
  turboTrackingNumber: ord.turboTrackingNumber,
  turboDeliveryId: ord.turboDeliveryId,
  cancelledWaybillNumber: ord.cancelledWaybillNumber,
  bostaStatus: ord.bostaStatus,
  bostaStatusCode: ord.bostaStatusCode,
  bostaTerminatedAt: ord.bostaTerminatedAt,
  bostaTerminatedBeforePickup: ord.bostaTerminatedBeforePickup,
  shippingAndInsuranceDeducted: ord.shippingAndInsuranceDeducted,
  inspectionFeeDeducted: ord.inspectionFeeDeducted,
  returnFeeDeducted: ord.returnFeeDeducted,
  shippingPointsRefundedAt: ord.shippingPointsRefundedAt,
  updatedAt: ord.updatedAt
});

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

function extractWebhookCredentials(request: Request, url: URL, body: any) {
  const storeId = String(
    url.searchParams.get("storeId") ||
    request.headers.get("X-Store-Id") ||
    body?.storeId ||
    body?.store_id ||
    ""
  ).trim();
  const authHeader = String(request.headers.get("Authorization") || "").trim();
  const bearerToken = /^Bearer\s+/i.test(authHeader) ? authHeader.replace(/^Bearer\s+/i, "").trim() : "";
  const providedSecret = String(
    url.searchParams.get("token") ||
    url.searchParams.get("secret") ||
    request.headers.get("X-ConfirmIt-Secret") ||
    request.headers.get("X-Webhook-Secret") ||
    bearerToken ||
    ""
  ).trim();
  return { storeId, providedSecret };
}

async function callback(request: Request, env: any, db: D1LikeDatabase): Promise<Response> {
  const url = new URL(request.url);
  const body = request.method === "GET" ? {} : await bodyOf(request);
  const { storeId, providedSecret } = extractWebhookCredentials(request, url, body);

  if (!storeId || !providedSecret) {
    return response(request, env, {
      success: false,
      error: "مطلوب تمرير storeId ورمز التحقق (token) في رابط أو ترويسة الـ Webhook."
    }, 401);
  }

  const store = await getStoreDataFromD1(db, storeId);
  if (!store) {
    return response(request, env, { success: false, error: "المتجر غير موجود." }, 404);
  }

  const cfg = resolveConfirmItConfigFromSettings(store.settings);
  if (!cfg.callbackSecret || !timingSafeSecretEqual(providedSecret, cfg.callbackSecret)) {
    return response(request, env, { success: false, error: "رمز التحقق (token) الخاص بالـ Webhook غير صالح." }, 403);
  }

  if (request.method === "GET") {
    return response(request, env, {
      success: true,
      ready: true,
      storeId,
      service: "Confirm It Inbound Webhook"
    }, 200);
  }

  const rawOrderRef =
    body?.external_id ||
    body?.order_number ||
    body?.orderNumber ||
    body?.name ||
    body?.order_id ||
    body?.orderId ||
    body?.reference ||
    body?.data?.external_id ||
    body?.data?.order_number ||
    body?.data?.order_id ||
    url.searchParams.get("order_number") ||
    url.searchParams.get("order_id");
  const extRef = rawOrderRef ? String(rawOrderRef).replace(/^#/, "").trim() : "";

  const rawPhone =
    body?.customer_phone ||
    body?.phone ||
    body?.customerPhone ||
    body?.shipping_address?.phone ||
    body?.data?.phone ||
    body?.data?.shipping_address?.phone;

  const orders: any[] = Array.isArray(store.orders) ? [...store.orders] : [];
  let orderIndex = -1;
  if (extRef) {
    orderIndex = orders.findIndex((o: any) => {
      const oNum = String(o.orderNumber || "").replace(/^#/, "").trim();
      const sentNum = String(o.confirmItSync?.orderNumberSent || "").replace(/^#/, "").trim();
      return oNum === extRef || String(o.id) === extRef || (sentNum && sentNum === extRef);
    });
  }
  if (orderIndex === -1 && rawPhone) {
    const p2 = String(rawPhone).replace(/\D/g, "");
    if (p2.length >= 9) {
      orderIndex = orders.findIndex((o: any) => {
        const p1 = String(o.customerPhone || "").replace(/\D/g, "");
        return p1.length >= 9 && p1.slice(-9) === p2.slice(-9);
      });
    }
  }

  if (orderIndex === -1) {
    return response(request, env, {
      success: false,
      error: `لم يتم العثور على الطلب [${extRef || rawPhone || "غير محدد"}] في المتجر.`
    }, 404);
  }

  const currentOrder = orders[orderIndex];
  const rawEvent = String(body?.event || body?.type || body?.action || url.searchParams.get("event") || "").trim();
  const rawStatus = String(
    body?.status || body?.confirmation_status || body?.order_status || body?.data?.status || url.searchParams.get("status") || rawEvent || ""
  ).trim();
  const helpInfo = extractConfirmItHelpRequest(body, rawEvent);
  const extractedCancelReason = extractConfirmItCancellationReason(body);
  const remotePayload = {
    ...(typeof body === "object" && body ? body : {}),
    id: body?.id ?? body?.data?.id ?? currentOrder?.confirmItSync?.confirmItOrderId,
    status: rawStatus,
    responded_at: body?.responded_at || body?.updated_at || new Date().toISOString(),
    cancellation_reason: extractedCancelReason,
    help_requested: helpInfo.helpRequested,
    ...(helpInfo.helpRequestedAt ? { help_requested_at: helpInfo.helpRequestedAt } : {}),
    ...(helpInfo.helpMessage ? { help_message: helpInfo.helpMessage } : {})
  };

  const nowIso = new Date().toISOString();
  const transition = applyConfirmItRemoteState(currentOrder, remotePayload, cfg, nowIso, extRef || String(currentOrder.orderNumber || currentOrder.id), orderIndex);
  let updatedOrder = transition.changed ? { ...transition.updatedOrder } : { ...currentOrder };
  let extraChanged = false;

  if (
    updatedOrder.status === "ملغي" &&
    (transition.shouldAutoCancelCarrier || (transition.changed && !hasBostaShipmentBeenPickedUp(currentOrder)))
  ) {
    const cancelRes = await cancelPrePickupWaybillAndRefund(updatedOrder, store, {
      sourceLabel: "Confirm It Bot",
      nowIso,
      previousStatusBeforeCancel: currentOrder.status,
      bostaFallbackApiKey: env?.BOSTA_API_KEY,
      turboFallbackApiKey: env?.TURBO_API_KEY,
      suffix: `cf_wh_${orderIndex}`
    });
    updatedOrder = cancelRes.order;
    if (cancelRes.storeMutated || cancelRes.terminated || cancelRes.rejectedAlreadyPickedUp) {
      extraChanged = true;
    }
  }

  const rawFinancial = String(body?.financial_status || body?.data?.financial_status || "").toLowerCase();
  if (rawFinancial === "paid" || rawEvent.toLowerCase().includes("paid")) {
    updatedOrder.paymentStatus = "مدفوع";
    updatedOrder.paymentMethod = body?.gateway || "Confirm It Online Payment";
    extraChanged = true;
  }

  const newAddress = body?.new_address || body?.address || body?.customer_address || body?.shipping_address?.address1 || body?.data?.address;
  const newGovernorate = body?.new_governorate || body?.governorate || body?.shipping_address?.province || body?.data?.governorate;
  if (newAddress && String(newAddress).trim() !== String(updatedOrder.customerAddress || "").trim()) {
    updatedOrder.customerAddress = String(newAddress).trim();
    if (newGovernorate) updatedOrder.governorate = String(newGovernorate).trim();
    extraChanged = true;
  }

  if (transition.changed || extraChanged) {
    updatedOrder.updatedAt = nowIso;
    orders[orderIndex] = updatedOrder;
    store.orders = orders;
    await saveStoreDataToD1(db, storeId, store);
  }

  return response(request, env, {
    success: true,
    changed: transition.changed || extraChanged,
    orderId: updatedOrder.id,
    orderNumber: updatedOrder.orderNumber,
    newStatus: updatedOrder.status,
    patch: buildPatch(updatedOrder),
    updatedAt: nowIso
  }, 200);
}

async function runSyncForStore(env: any, db: D1LikeDatabase, storeId: string, storeOverride?: any) {
  const store = storeOverride || await getStoreDataFromD1(db, storeId);
  if (!store) return { success: false, statusCode: 404, error: "المتجر غير موجود" };
  const cfg = resolveConfirmItConfigFromSettings(store.settings);
  if (!cfg.isActive || !cfg.resolved.valid || !cfg.resolved.url) {
    return { success: false, skipped: true, statusCode: 400, error: "تطبيق Confirm It غير مفعل أو معرّف المتجر غير مضبوط." };
  }

  const remoteOrders: any[] = [];
  let nextUrl: string | null = cfg.resolved.url;
  let pageGuard = 0;

  while (nextUrl && pageGuard < 20) {
    pageGuard++;
    let parsedNext: URL;
    try { parsedNext = new URL(nextUrl); } catch { break; }
    if (parsedNext.protocol !== "https:" || !["www.confirmit-eg.com", "confirmit-eg.com"].includes(parsedNext.hostname.toLowerCase())) break;

    let res: Response;
    let text = "";
    try {
      res = await fetch(parsedNext.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "application/json",
          ...(cfg.sessionCookie ? { Cookie: cfg.sessionCookie } : {})
        }
      });
      text = await res.text();
    } catch {
      return { success: false, statusCode: 502, error: "تعذر الاتصال بخادم Confirm It." };
    }

    if (isConfirmItLoginOrRedirectResponse(res, text)) {
      return {
        success: false,
        requiresAuth: true,
        statusCode: 401,
        error: "يتطلب سحب الحالات من Confirm It تسجيل الدخول بحساب Confirm It في إعدادات التطبيق أو ربط رابط الـ Webhook المؤمَّن."
      };
    }

    if (!res.ok) {
      return { success: false, statusCode: res.status, error: `تعذر سحب الحالات من Confirm It (${res.status})` };
    }

    let remote: any = null;
    try { remote = JSON.parse(text); } catch {
      return {
        success: false,
        requiresAuth: true,
        statusCode: 401,
        error: "أعاد Confirm It استجابة غير صالحة عند قراءة الطلبات؛ يرجى إعادة ربط جلسة Confirm It في إعدادات التطبيق."
      };
    }

    const pageItems = Array.isArray(remote)
      ? remote
      : Array.isArray(remote?.results)
      ? remote.results
      : Array.isArray(remote?.orders)
      ? remote.orders
      : Array.isArray(remote?.data)
      ? remote.data
      : [];
    remoteOrders.push(...pageItems);

    if (typeof remote?.next === "string" && remote.next.trim()) {
      try {
        const nextResolved = new URL(remote.next.trim(), parsedNext.origin);
        nextUrl = nextResolved.protocol === "https:" && ["www.confirmit-eg.com", "confirmit-eg.com"].includes(nextResolved.hostname.toLowerCase())
          ? nextResolved.toString()
          : null;
      } catch {
        nextUrl = null;
      }
    } else {
      nextUrl = null;
    }
  }

  const orders = Array.isArray(store.orders) ? [...store.orders] : [];
  let updatedCount = 0, confirmedCount = 0, cancelledCount = 0, unreachableCount = 0, preservedCarrierCount = 0;
  const updatedOrders: Array<Record<string, any>> = [];
  const syncedOrders: Array<Record<string, any>> = [];
  const now = new Date().toISOString();

  const dashboardOrdersMap = await fetchConfirmItDashboardOrdersMap({
    ordersEndpointUrl: cfg.resolved.url,
    sessionCookie: cfg.sessionCookie
  });

  const detailProbeState: ConfirmItDetailProbeState = { mode: "unknown", fetchedCount: 0 };
  const sortedRemoteOrders = [...remoteOrders].sort((a, b) => {
    const tA = Date.parse(String(a?.updated_at || a?.responded_at || a?.created_at || "")) || 0;
    const tB = Date.parse(String(b?.updated_at || b?.responded_at || b?.created_at || "")) || 0;
    if (tA !== tB) return tB - tA;
    return (Number(b?.id) || 0) - (Number(a?.id) || 0);
  });

  for (const rawItem of sortedRemoteOrders) {
    const ref = String(rawItem?.external_id || rawItem?.order_number || rawItem?.reference || "").replace(/^#/, "").trim();
    if (!ref) continue;
    const idx = orders.findIndex((o: any) => String(o.orderNumber || "").replace(/^#/, "") === ref || String(o.id) === ref || String(o.confirmItSync?.orderNumberSent || "").replace(/^#/, "") === ref);
    if (idx < 0) continue;
    const current = orders[idx];
    const dashMatch =
      (rawItem?.id !== undefined && rawItem?.id !== null ? dashboardOrdersMap.byId.get(String(rawItem.id)) : undefined) ||
      dashboardOrdersMap.byExternalId.get(ref);
    const item = dashMatch ? { ...rawItem, ...dashMatch, id: rawItem.id ?? dashMatch.id } : rawItem;

    const initialStatus = normalizeConfirmItStatus(item?.status);
    const initialHelp = extractConfirmItHelpRequest(item);
    const initialCancelReason = extractConfirmItCancellationReason(item);
    const listHasEvents = extractConfirmItEventsArray(item).length > 0;
    const hasDashboardFields = Boolean(dashMatch);
    const needsHelpDetail =
      (!initialStatus || initialStatus === "pending" || initialStatus === "unreachable") &&
      !initialHelp.helpRequested &&
      !current.confirmItSync?.helpRequested &&
      !listHasEvents &&
      !hasDashboardFields;
    const needsCancelReasonDetail =
      initialStatus === "cancelled" &&
      !initialCancelReason &&
      !hasDashboardFields &&
      isGenericConfirmItCancellationReason(current.cancellationReason || current.confirmItSync?.cancellationReason);

    const enrichedItem =
      needsHelpDetail || needsCancelReasonDetail
        ? await enrichConfirmItRemoteOrderDetail({
            remote: item,
            ordersEndpointUrl: cfg.resolved.url,
            sessionCookie: cfg.sessionCookie,
            probeState: detailProbeState
          })
        : item;

    const remoteStatus = normalizeConfirmItStatus(enrichedItem?.status);
    const help = extractConfirmItHelpRequest(enrichedItem);
    const cancelReason = extractConfirmItCancellationReason(enrichedItem);
    if (!remoteStatus && !help.helpRequested && !cancelReason) continue;

    const transition = applyConfirmItRemoteState(current, enrichedItem, cfg, now, ref, idx);
    if (!transition.changed) {
      syncedOrders.push(buildPatch(current));
      continue;
    }

    let updated = transition.updatedOrder;
    confirmedCount += transition.confirmedIncrement;
    cancelledCount += transition.cancelledIncrement;
    unreachableCount += transition.unreachableIncrement;
    preservedCarrierCount += transition.preservedCarrierIncrement;

    if (
      updated.status === "ملغي" &&
      (transition.shouldAutoCancelCarrier || (transition.changed && !hasBostaShipmentBeenPickedUp(current)))
    ) {
      const cancelRes = await cancelPrePickupWaybillAndRefund(updated, store, {
        sourceLabel: "Confirm It Bot",
        nowIso: now,
        previousStatusBeforeCancel: current.status,
        bostaFallbackApiKey: env?.BOSTA_API_KEY,
        turboFallbackApiKey: env?.TURBO_API_KEY,
        suffix: `cf_sync_${idx}`
      });
      updated = cancelRes.order;
    }

    orders[idx] = updated;
    updatedCount++;
    const patch = buildPatch(updated);
    updatedOrders.push(patch);
    syncedOrders.push(patch);
  }
  if (updatedCount) { store.orders = orders; await saveStoreDataToD1(db, storeId, store); }
  return {
    success: true,
    remoteCount: remoteOrders.length,
    updatedCount,
    confirmedCount,
    cancelledCount,
    unreachableCount,
    preservedCarrierCount,
    updatedOrders,
    syncedOrders,
    maskedUrl: cfg.resolved.maskedUrl
  };
}

async function syncStatuses(request: Request, env: any, db: D1LikeDatabase, storeId: string): Promise<Response> {
  const access = await requireStoreAccess(request, env, db, storeId);
  if (!access.ok) return response(request, env, { success: false, error: access.error }, access.status);
  const result = await runSyncForStore(env, db, storeId);
  const httpStatus = result.success || result.skipped ? 200 : result.statusCode === 401 ? 401 : result.statusCode === 404 ? 404 : result.statusCode && result.statusCode >= 400 && result.statusCode < 500 ? 400 : 502;
  return response(request, env, result, httpStatus);
}

export async function handleConfirmIt(request: Request, env: any, db: D1LikeDatabase): Promise<Response> {
  if (request.method === "OPTIONS") return response(request, env, null, 204);
  const url = new URL(request.url);
  if (url.pathname === "/api/v1/confirmit/callback" || url.pathname === "/api/v1/webhooks/confirmit") {
    return callback(request, env, db);
  }
  const body = await bodyOf(request);
  const storeId = String(body.storeId || url.searchParams.get("storeId") || "").trim();
  if (!storeId) return response(request, env, { success: false, error: "storeId مطلوب" }, 400);
  if (url.pathname.endsWith("/send-order")) {
    const result = await dispatch(request, env, db, body);
    const resultStatus = result.statusCode || 502;
    return response(request, env, result, result.success || result.skipped ? 200 : resultStatus >= 400 && resultStatus < 500 ? 400 : 502);
  }
  if (url.pathname.endsWith("/sync-statuses")) return syncStatuses(request, env, db, storeId);

  const access = await requireStoreAccess(request, env, db, storeId);
  if (!access.ok) return response(request, env, { success: false, error: access.error }, access.status);
  const store = await getStoreDataFromD1(db, storeId);
  if (!store) return response(request, env, { success: false, error: "المتجر غير موجود" }, 404);

  if (url.pathname.endsWith("/connect-session")) {
    const target = resolveFromSettings(store.settings, body.targetKeyOrUrl);
    if (!target.valid || !target.url) {
      return response(request, env, { success: false, error: target.error || "يرجى إدخال معرّف متجر Confirm It أولاً." }, 400);
    }
    const loginRes = await signInConfirmItSession({
      email: body.email,
      password: body.password,
      ordersEndpointUrl: target.url
    });
    if (!loginRes.ok || !loginRes.sessionCookie) {
      return response(request, env, { success: false, statusCode: loginRes.statusCode, error: loginRes.error || "فشل ربط حساب Confirm It." }, loginRes.statusCode === 401 ? 401 : 400);
    }

    const nowIso = new Date().toISOString();
    const existingCi = store.settings?.confirmItConfig || {};
    const callbackSecret = String(existingCi.callbackSecret || "").trim() || generateConfirmItSecretHex(24);
    store.settings = {
      ...(store.settings || {}),
      confirmItConfig: {
        ...existingCi,
        isActive: true,
        storeKey: target.storeKey,
        endpointUrl: target.url,
        sessionCookie: loginRes.sessionCookie,
        sessionConnectedEmail: String(body.email || "").trim(),
        sessionConnectedAt: nowIso,
        callbackSecret
      }
    };
    await saveStoreDataToD1(db, storeId, store);
    const syncResult = await runSyncForStore(env, db, storeId, store);
    return response(request, env, {
      success: true,
      sessionConnected: true,
      sessionConnectedEmail: String(body.email || "").trim(),
      sessionConnectedAt: nowIso,
      callbackSecret,
      ordersCount: loginRes.ordersCount ?? 0,
      syncResult,
      message: `تم ربط حساب Confirm It بنجاح ومزامنة ${syncResult.updatedCount || 0} طلب.`
    }, 200);
  }

  if (url.pathname.endsWith("/disconnect-session")) {
    const existingCi = store.settings?.confirmItConfig || {};
    const { sessionCookie: _c, sessionConnectedEmail: _e, sessionConnectedAt: _a, ...restCi } = existingCi;
    store.settings = {
      ...(store.settings || {}),
      confirmItConfig: {
        ...restCi,
        __clearSessionCookie: true
      }
    };
    await saveStoreDataToD1(db, storeId, store);
    return response(request, env, { success: true, sessionConnected: false }, 200);
  }

  if (url.pathname.endsWith("/webhook-secret")) {
    const existingCi = store.settings?.confirmItConfig || {};
    const nextSecret = body.rotate || !existingCi.callbackSecret
      ? generateConfirmItSecretHex(24)
      : String(existingCi.callbackSecret).trim();
    store.settings = {
      ...(store.settings || {}),
      confirmItConfig: {
        ...existingCi,
        callbackSecret: nextSecret
      }
    };
    await saveStoreDataToD1(db, storeId, store);
    return response(request, env, { success: true, callbackSecret: nextSecret }, 200);
  }

  if (url.pathname.endsWith("/test")) {
    const target = resolveFromSettings(store.settings, body.targetKeyOrUrl);
    if (!target.valid || !target.url) return response(request, env, { success: false, error: target.error || "رابط Confirm It غير صالح" }, 400);
    const cfg = resolveConfirmItConfigFromSettings(store.settings);
    if (!body.sendTestOrder) {
      try {
        const res = await fetch(target.url, {
          method: "GET",
          redirect: "manual",
          headers: {
            Accept: "application/json",
            ...(cfg.sessionCookie ? { Cookie: cfg.sessionCookie } : {})
          }
        });
        const rawText = await res.text();
        if (res.ok && !isConfirmItLoginOrRedirectResponse(res, rawText)) {
          let parsed: any = null;
          try { parsed = JSON.parse(rawText); } catch {}
          if (parsed && typeof parsed === "object") {
            const ordersCount = Array.isArray(parsed)
              ? parsed.length
              : typeof parsed.count === "number"
              ? parsed.count
              : Array.isArray(parsed.results)
              ? parsed.results.length
              : 0;
            return response(request, env, {
              success: true,
              statusCode: 200,
              pullSyncReady: true,
              ordersCount,
              maskedUrl: target.maskedUrl,
              message: `تم الاتصال والتحقق من حساب Confirm It بنجاح! معرّف المتجر وجلسة السحب التلقائي يعملان (${ordersCount} طلب مسجل).`
            }, 200);
          }
        }
        if (isConfirmItLoginOrRedirectResponse(res, rawText)) {
          const probe = await postConfirmIt(target.url, {});
          if (probe.res.ok && typeof probe.data === "object") {
            return response(request, env, {
              success: true,
              statusCode: 200,
              pullSyncReady: false,
              requiresAuth: true,
              partialSyncWarning: true,
              maskedUrl: target.maskedUrl,
              message: "معرّف المتجر سليم وجاهز لإرسال الطلبات! لسحب الحالات تلقائياً عند التحديث، سجّل الدخول بحساب Confirm It بالأسفل أو فعّل رابط الـ Webhook."
            }, 200);
          }
          return response(request, env, {
            success: false,
            statusCode: probe.res.status,
            maskedUrl: target.maskedUrl,
            error: `معرّف المتجر (Store ID) غير صحيح أو غير مفعل في Confirm It (${probe.res.status}).`
          }, 400);
        }
        return response(request, env, {
          success: false,
          statusCode: res.status,
          maskedUrl: target.maskedUrl,
          error: `استجاب Confirm It بحالة HTTP ${res.status}.`
        }, 400);
      } catch {
        return response(request, env, { success: false, statusCode: 502, error: "تعذر الاتصال بخادم Confirm It بعد التحقق من صيغة الرابط." }, 502);
      }
    }
    const testOrder = { id: `TEST-${Date.now().toString().slice(-6)}`, orderNumber: `TEST-${Date.now().toString().slice(-6)}`, customerName: "Test Order", customerPhone: body.testPhone, customerAddress: "12 El Nasr Street", city: "Nasr City", governorate: "Cairo", paymentMethod: "COD", paymentStatus: "بانتظار الدفع", productName: "Test product", productPrice: 400, shippingFee: 50, totalPrice: 450, items: [{ productId: "test", name: "Test product", quantity: 1, price: 400 }] };
    const result = await dispatch(request, env, db, { storeId, order: testOrder, targetKeyOrUrl: body.targetKeyOrUrl, manual: true, persistOrderStatus: false });
    return response(request, env, result, result.success ? 200 : 400);
  }
  return response(request, env, { success: false, error: "مسار Confirm It غير موجود" }, 404);
}
