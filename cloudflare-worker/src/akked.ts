import { verifyBearerToken } from "./auth";
import { getStoreDataFromD1, saveStoreDataToD1 } from "./dbApi";
import type { D1LikeDatabase } from "./d1Types";
import {
  applyAkkedInboundState,
  buildAkkedPayload,
  generateAkkedCallbackSecretHex,
  isAkkedWebhookUrl,
  isOrderPaidOnlineForAkked,
  normalizeAkkedUrl,
  resolveAkkedConfigFromSettings,
  verifyAkkedWebhookSecret
} from "../../utils/akked";
import { cancelPrePickupWaybillAndRefund } from "../../utils/carrierPrePickupCancel";
import { hasBostaShipmentBeenPickedUp } from "../../utils/shippingStatus";

export interface HandleAkkedOptions {
  createBostaDelivery?: (
    order: any,
    bostaConfig: any,
    storeSettings: any
  ) => Promise<{ success?: boolean; trackingNumber?: string; deliveryId?: string }>;
}

function response(request: Request, env: any, body: unknown, status = 200): Response {
  const origin = request.headers.get("Origin") || "";
  const headers = new Headers({ "content-type": "application/json; charset=utf-8" });
  if (origin === env.APP_ORIGIN || origin === "https://app.abdomedi.com") {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
  } else if (!origin) {
    headers.set("access-control-allow-origin", "*");
  }
  headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
  headers.set("access-control-allow-headers", "Content-Type,Authorization,X-Store-Id,X-Webhook-Secret,X-Akked-Secret,X-API-KEY");
  return new Response(JSON.stringify(body), { status, headers });
}

async function bodyOf(request: Request): Promise<any> {
  if (request.method === "GET" || request.method === "HEAD") return {};
  try {
    const ct = (request.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("application/x-www-form-urlencoded")) {
      const form = await request.formData();
      const obj: Record<string, any> = {};
      form.forEach((v, k) => {
        obj[k] = typeof v === "string" ? v : "";
      });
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
    const membershipRow = await db
      .prepare("SELECT s.owner_phone, u.stores_json, u.owned_store_ids_json, u.data_json FROM stores_data s LEFT JOIN users u ON u.phone = ? WHERE s.id = ? LIMIT 1")
      .bind(token.phone, storeId)
      .first<any>();
    const parseArray = (value: any): any[] => {
      if (Array.isArray(value)) return value;
      if (typeof value !== "string" || !value.trim()) return [];
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };
    const data = (() => {
      try {
        return membershipRow?.data_json ? JSON.parse(membershipRow.data_json) : {};
      } catch {
        return {};
      }
    })();
    const memberships = [
      ...parseArray(membershipRow?.owned_store_ids_json),
      ...parseArray(membershipRow?.stores_json).flatMap((item: any) =>
        typeof item === "string" ? [item] : [item?.id, item?.storeId]
      ),
      ...parseArray(data?.ownedStoreIds),
      ...parseArray(data?.stores).flatMap((item: any) =>
        typeof item === "string" ? [item] : [item?.id, item?.storeId]
      )
    ]
      .filter(Boolean)
      .map(String);
    const memberByUser = memberships.includes(String(storeId));
    const ownerPhone = String(membershipRow?.owner_phone || "").trim();
    const memberByStoreOwner = ownerPhone && ownerPhone === String(token.phone).trim();
    if (memberByUser || memberByStoreOwner) return { ok: true, token };
  } catch {
    // Fail closed if membership cannot be verified.
  }
  return { ok: false, status: 403, error: "عضوية المتجر غير صالحة لهذا الحساب." };
}

function resolveValidatedAkkedOutboundUrl(rawUrl?: string): string | null {
  if (!rawUrl) return "https://akked.app/api/v1/messages";
  const normalized = normalizeAkkedUrl(rawUrl);
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== "akked.app" && !host.endsWith(".akked.app")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function dispatchOrderToAkked(
  request: Request,
  env: any,
  db: D1LikeDatabase,
  body: any
) {
  const storeId = String(body?.storeId || "").trim();
  const order = body?.order;
  if (!storeId || !order) {
    return { success: false, statusCode: 400, error: "storeId وبيانات الطلب مطلوبة." };
  }

  const access = await requireStoreAccess(request, env, db, storeId);
  if (!access.ok) {
    return { success: false, statusCode: access.status, error: access.error };
  }

  const store = await getStoreDataFromD1(db, storeId);
  if (!store) {
    return { success: false, statusCode: 404, error: "المتجر غير موجود." };
  }

  const cfg = resolveAkkedConfigFromSettings(store.settings);
  if (!cfg.isActive && !body?.manual) {
    return {
      success: false,
      skipped: true,
      statusCode: 200,
      error: "تطبيق أكد (Akked) غير مفعل في المتجر."
    };
  }
  if (!body?.manual && !cfg.autoSendOnNewOrder) {
    return {
      success: false,
      skipped: true,
      statusCode: 200,
      error: "الإرسال التلقائي عبر أكد (Akked) متوقف في الإعدادات."
    };
  }
  if (!body?.manual && !cfg.sendOnlinePaidOrders && isOrderPaidOnlineForAkked(order)) {
    return {
      success: false,
      skipped: true,
      statusCode: 200,
      error: "الطلب مدفوع أونلاين وتم استثناؤه من رسالة التأكيد حسب الإعدادات."
    };
  }

  const hasApiKey = Boolean(cfg.apiKey);
  const useWebhookFallback = !hasApiKey && Boolean(cfg.webhookUrl && isAkkedWebhookUrl(cfg.webhookUrl));
  if (!hasApiKey && !useWebhookFallback) {
    return {
      success: false,
      statusCode: 400,
      error: "يرجى إدخال مفتاح Akked API Key أو رابط Webhook الخاص بأكد في إعدادات التطبيق."
    };
  }

  const storeName =
    String(
      order?.merchantBrandName ||
        store?.name ||
        store?.settings?.storeName ||
        "متجرنا الإلكتروني"
    ).trim();

  const templateKey =
    body?.templateKey ||
    (isOrderPaidOnlineForAkked(order) ? "paid_order" : cfg.defaultTemplateKey);

  const akkedPayload = buildAkkedPayload(
    String(body?.event || "order.completed"),
    order,
    {
      storeName,
      language: body?.language || cfg.language,
      templateKey
    }
  );

  if (!akkedPayload.to) {
    return {
      success: false,
      statusCode: 400,
      error: "رقم هاتف العميل غير متوفر أو غير صالح لإرسال رسالة أكد."
    };
  }

  const targetUrl = useWebhookFallback
    ? resolveValidatedAkkedOutboundUrl(cfg.webhookUrl)
    : "https://akked.app/api/v1/messages";
  if (!targetUrl) {
    return {
      success: false,
      statusCode: 400,
      error: "رابط منصة أكد غير صالح."
    };
  }

  const orderNumStr = String(order?.orderNumber || order?.order_number || order?.id || Date.now());
  const idempotencyKey = `order-${orderNumStr}-${Date.now()}`;
  const startTime = Date.now();
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Idempotency-Key": idempotencyKey
  };
  if (cfg.apiKey) {
    headers["Authorization"] = `Bearer ${cfg.apiKey}`;
  }

  const reqPayload = useWebhookFallback
    ? {
        ...akkedPayload,
        order_id: order.id,
        order_number: orderNumStr,
        customer_name: akkedPayload.parameters.customer_name,
        customer_phone: order.customerPhone || akkedPayload.to,
        total_price: order.totalPrice ?? order.total ?? 0
      }
    : akkedPayload;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(reqPayload),
      signal: controller.signal
    });
    const status = res.status;
    const rawText = await res.text().catch(() => "");
    let resData: any = {};
    try {
      resData = rawText ? JSON.parse(rawText) : {};
    } catch {
      resData = { raw: rawText };
    }
    const nowIso = new Date().toISOString();
    const durationMs = Date.now() - startTime;

    if (res.ok || status === 202) {
      const syncRecord = {
        status: "sent" as const,
        sentAt: nowIso,
        orderNumberSent: orderNumStr,
        statusCode: status,
        templateKey,
        messageId: String(resData?.id || resData?.message_id || resData?.data?.id || "") || undefined,
        remoteStatus: "pending" as const
      };
      if (body?.persistOrderStatus !== false && order?.id && Array.isArray(store.orders)) {
        const idx = store.orders.findIndex((o: any) => o.id === order.id);
        if (idx >= 0) {
          const prevLogs = Array.isArray(store.orders[idx].auditLogs) ? store.orders[idx].auditLogs : [];
          store.orders[idx] = {
            ...store.orders[idx],
            akkedSync: syncRecord,
            auditLogs: [
              ...prevLogs,
              {
                id: `akked_send_${Date.now()}_${idx}`,
                timestamp: nowIso,
                action: "إرسال طلب إلى أكد (Akked)",
                details: `تم إرسال الطلب #${orderNumStr} للتأكيد عبر منصة أكد (قالب: ${templateKey})`,
                userEmail: access.token?.email || "Akked Dispatch"
              }
            ],
            updatedAt: nowIso
          };
          await saveStoreDataToD1(db, storeId, store);
        }
      }
      return {
        success: true,
        statusCode: status,
        durationMs,
        maskedTarget: useWebhookFallback ? "https://akked.app/api/webhooks/..." : "https://akked.app/api/v1/messages",
        message: `تم إرسال طلب #${orderNumStr} عبر منصة أكد بنجاح وبانتظار رد العميل.`,
        syncRecord,
        data: resData
      };
    }

    let errorMsg = resData?.error || resData?.message || `خطأ ${status} من منصة أكد`;
    if (status === 401) errorMsg = "مفتاح API غير صحيح. تأكد من نسخه من لوحة أكد (يبدأ بـ ak_live_).";
    else if (status === 402) errorMsg = "رصيد رسائل الواتساب غير كافٍ في حسابك على منصة أكد.";
    else if (status === 403) errorMsg = "الحساب أو رقم الإرسال غير مفعل في خطة أكد.";
    else if (status === 422) errorMsg = "البيانات أو رقم هاتف العميل غير متوافقة مع قالب أكد.";

    const failedRecord = {
      status: "failed" as const,
      sentAt: nowIso,
      orderNumberSent: orderNumStr,
      statusCode: status,
      templateKey,
      error: errorMsg
    };
    if (body?.persistOrderStatus !== false && order?.id && Array.isArray(store.orders)) {
      const idx = store.orders.findIndex((o: any) => o.id === order.id);
      if (idx >= 0) {
        store.orders[idx] = { ...store.orders[idx], akkedSync: failedRecord };
        await saveStoreDataToD1(db, storeId, store).catch(() => {});
      }
    }

    return {
      success: false,
      statusCode: status,
      durationMs,
      maskedTarget: "https://akked.app/api/v1/messages",
      error: errorMsg,
      syncRecord: failedRecord,
      details: resData
    };
  } catch (err: any) {
    return {
      success: false,
      statusCode: err?.name === "AbortError" ? 504 : 502,
      error:
        err?.name === "AbortError"
          ? "انتهت مهلة الاتصال بمنصة أكد."
          : err?.message || "فشل الاتصال بمنصة أكد."
    };
  } finally {
    clearTimeout(timer);
  }
}

async function handleVerify(request: Request, env: any, db: D1LikeDatabase, body: any) {
  let apiKey = String(body?.apiKey || "").trim().replace(/^Bearer\s+/i, "");
  const storeId = String(body?.storeId || "").trim();
  if (!apiKey && storeId) {
    const access = await requireStoreAccess(request, env, db, storeId);
    if (!access.ok) return response(request, env, { success: false, error: access.error }, access.status);
    const store = await getStoreDataFromD1(db, storeId);
    apiKey = resolveAkkedConfigFromSettings(store?.settings).apiKey;
  }
  if (!apiKey) {
    return response(request, env, { success: false, error: "يرجى إدخال مفتاح API الخاص بمنصة أكد" }, 400);
  }

  try {
    const res = await fetch("https://akked.app/api/v1/senders", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      }
    });
    const status = res.status;
    let data: any = {};
    try {
      data = await res.json();
    } catch {
      data = { raw: await res.text().catch(() => "") };
    }
    if (res.ok) {
      return response(request, env, {
        success: true,
        statusCode: status,
        message: "تم الاتصال بنجاح بمنصة أكد والتحقق من حسابك ورقم الواتساب!",
        data
      });
    }
    let errorMsg = data?.error || data?.message || `رمز الاستجابة ${status}`;
    if (status === 401) {
      errorMsg = "مفتاح API غير صحيح أو ملغي. تأكد من نسخه من لوحة تحكم أكد (يبدأ بـ ak_live_).";
    } else if (status === 403) {
      errorMsg = "حسابك في أكد يحتاج إلى تفعيل باقة تدعم الـ API وربط رقم واتساب مفعل.";
    }
    return response(request, env, { success: false, statusCode: status, error: errorMsg, details: data }, 400);
  } catch (err: any) {
    return response(request, env, { success: false, error: err?.message || "فشل الاتصال بخادم منصة أكد" }, 500);
  }
}

async function handleInboundCallback(
  request: Request,
  env: any,
  db: D1LikeDatabase,
  options?: HandleAkkedOptions
): Promise<Response> {
  const url = new URL(request.url);
  const body = await bodyOf(request);

  const orderRef =
    body.order_number ||
    body.orderNumber ||
    body.order_id ||
    body.orderId ||
    body.id ||
    body.reference ||
    body.data?.order_number ||
    body.data?.order_id ||
    body.metadata?.order_number ||
    body.metadata?.order_id ||
    url.searchParams.get("order_number") ||
    url.searchParams.get("order_id");

  const rawPhone =
    body.customer_phone ||
    body.phone ||
    body.customerPhone ||
    body.from ||
    body.data?.customer_phone ||
    body.data?.phone;

  const storeIdParam = String(
    url.searchParams.get("storeId") ||
      request.headers.get("X-Store-Id") ||
      body.storeId ||
      body.store_id ||
      ""
  ).trim();
  const authHeader = String(request.headers.get("Authorization") || "").trim();
  const bearerToken = /^Bearer\s+/i.test(authHeader)
    ? authHeader.replace(/^Bearer\s+/i, "").trim()
    : "";
  const providedSecret = String(
    url.searchParams.get("token") ||
      url.searchParams.get("secret") ||
      request.headers.get("X-Webhook-Secret") ||
      request.headers.get("X-Akked-Secret") ||
      request.headers.get("X-API-KEY") ||
      url.searchParams.get("api_key") ||
      bearerToken ||
      ""
  ).trim();

  let targetStoreDoc: any = null;
  let targetStoreId = "";

  if (storeIdParam) {
    const sData = await getStoreDataFromD1(db, storeIdParam);
    if (sData) {
      targetStoreDoc = sData;
      targetStoreId = storeIdParam;
    }
  }

  if (!targetStoreDoc && providedSecret) {
    const storesRes = await db.prepare("SELECT id, settings_json FROM stores_data").all<any>();
    for (const row of storesRes.results || []) {
      let sSettings: any = {};
      try {
        sSettings = JSON.parse(row.settings_json || "{}");
      } catch {}
      const apiKeys = Array.isArray(sSettings?.storeApiKeys) ? sSettings.storeApiKeys : [];
      const expectedCbSecret = String(sSettings?.akkedIntegration?.callbackSecret || "").trim();
      if (
        (expectedCbSecret && expectedCbSecret === providedSecret) ||
        apiKeys.some((k: any) => k?.key === providedSecret)
      ) {
        targetStoreDoc = await getStoreDataFromD1(db, row.id);
        targetStoreId = row.id;
        break;
      }
    }
  }

  if (!targetStoreDoc && (orderRef || rawPhone)) {
    const ordRes = await db
      .prepare("SELECT store_id, id, order_number, customer_phone FROM orders ORDER BY updated_at DESC LIMIT 300")
      .all<any>();
    const foundRow = (ordRes.results || []).find((o: any) => {
      if (
        orderRef &&
        (String(o.order_number || "").replace(/^#/, "") === String(orderRef).replace(/^#/, "") ||
          String(o.id) === String(orderRef))
      ) {
        return true;
      }
      if (rawPhone && o.customer_phone) {
        const p1 = String(o.customer_phone).replace(/\D/g, "");
        const p2 = String(rawPhone).replace(/\D/g, "");
        return p1.length >= 9 && p2.length >= 9 && p1.slice(-9) === p2.slice(-9);
      }
      return false;
    });
    if (foundRow?.store_id) {
      targetStoreDoc = await getStoreDataFromD1(db, foundRow.store_id);
      targetStoreId = foundRow.store_id;
    }
  }

  if (!targetStoreDoc || !targetStoreId) {
    return response(
      request,
      env,
      {
        success: false,
        error: "تعذر العثور على المتجر أو الطلب المرتبط. يرجى استخدام رابط Webhook الكامل من إعدادات أكد."
      },
      404
    );
  }

  const akkedCfg = resolveAkkedConfigFromSettings(targetStoreDoc.settings);
  const storeApiKeys = Array.isArray(targetStoreDoc.settings?.storeApiKeys)
    ? targetStoreDoc.settings.storeApiKeys
    : [];
  if (akkedCfg.callbackSecret) {
    if (!providedSecret) {
      return response(
        request,
        env,
        { success: false, error: "مطلوب رمز التحقق (token) الخاص بـ Akked Webhook." },
        401
      );
    }
    if (!verifyAkkedWebhookSecret(providedSecret, akkedCfg.callbackSecret, storeApiKeys)) {
      return response(
        request,
        env,
        { success: false, error: "رمز التحقق الخاص بـ Akked Webhook غير مطابق." },
        403
      );
    }
  }

  const orders: any[] = Array.isArray(targetStoreDoc.orders) ? [...targetStoreDoc.orders] : [];
  const extRef = orderRef ? String(orderRef).replace(/^#/, "").trim() : "";
  let orderIndex = -1;
  if (extRef) {
    orderIndex = orders.findIndex((o: any) => {
      const oNum = String(o.orderNumber || "").replace(/^#/, "").trim();
      const sentNum = String(o.akkedSync?.orderNumberSent || "").replace(/^#/, "").trim();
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
    return response(
      request,
      env,
      { success: false, error: `لم يتم العثور على الطلب رقم [${extRef || rawPhone}] في متجرك.` },
      404
    );
  }

  const currentOrder = orders[orderIndex];
  const nowIso = new Date().toISOString();
  const transition = applyAkkedInboundState(
    currentOrder,
    {
      ...body,
      event: body.event || body.type || body.action || url.searchParams.get("event") || "",
      status: body.status || body.order_status || body.data?.status || url.searchParams.get("status") || ""
    },
    akkedCfg,
    nowIso,
    orderIndex
  );

  let updatedOrder = transition.updatedOrder;
  let extraChanged = false;

  if (transition.shouldAutoCreateBosta && options?.createBostaDelivery && targetStoreDoc.settings?.bostaConfig?.apiKey) {
    try {
      const bostaRes = await options.createBostaDelivery(
        updatedOrder,
        targetStoreDoc.settings.bostaConfig,
        targetStoreDoc.settings
      );
      if (bostaRes?.success && bostaRes?.trackingNumber) {
        const trackingNum = String(bostaRes.trackingNumber);
        const deliveryId = String(bostaRes.deliveryId || trackingNum);
        updatedOrder.waybillNumber = trackingNum;
        updatedOrder.bostaTrackingNumber = trackingNum;
        updatedOrder.bostaDeliveryId = deliveryId;
        const bostaLine = `[أكد -> بوسطة] تم إنشاء شحنة بوسطة تلقائياً بعد تأكيد العميل (رقم البوليصة: ${trackingNum})`;
        updatedOrder.notes = updatedOrder.notes ? `${updatedOrder.notes}\n${bostaLine}` : bostaLine;
        updatedOrder.internalNotes = updatedOrder.internalNotes ? `${updatedOrder.internalNotes}\n${bostaLine}` : bostaLine;
        updatedOrder.auditLogs = [
          ...(Array.isArray(updatedOrder.auditLogs) ? updatedOrder.auditLogs : []),
          {
            id: `akked_bosta_${Date.now()}_${orderIndex}`,
            timestamp: nowIso,
            action: "إنشاء شحنة بوسطة تلقائياً (أكد)",
            details: bostaLine,
            userEmail: "Akked Bot"
          }
        ];
        extraChanged = true;
      }
    } catch (bostaErr) {
      console.error("[AKKED-BOSTA-AUTO]", bostaErr);
    }
  }

  if (
    updatedOrder.status === "ملغي" &&
    (transition.shouldAutoCancelCarrier || (transition.changed && !hasBostaShipmentBeenPickedUp(currentOrder)))
  ) {
    const cancelRes = await cancelPrePickupWaybillAndRefund(updatedOrder, targetStoreDoc, {
      sourceLabel: "Akked WhatsApp",
      nowIso,
      previousStatusBeforeCancel: currentOrder.status,
      bostaFallbackApiKey: env?.BOSTA_API_KEY,
      turboFallbackApiKey: env?.TURBO_API_KEY,
      suffix: `akked_${orderIndex}`
    });
    updatedOrder = cancelRes.order;
    if (cancelRes.storeMutated || cancelRes.terminated || cancelRes.rejectedAlreadyPickedUp) {
      extraChanged = true;
    }
  }

  if (transition.changed || extraChanged) {
    updatedOrder.updatedAt = nowIso;
    orders[orderIndex] = updatedOrder;
    targetStoreDoc.orders = orders;
    await saveStoreDataToD1(db, targetStoreId, targetStoreDoc);
  }

  return response(
    request,
    env,
    {
      success: true,
      message: `تم تحديث الطلب رقم #${updatedOrder.orderNumber} بنجاح إلى حالة (${updatedOrder.status})`,
      action: transition.appliedAction,
      orderId: updatedOrder.id,
      orderNumber: updatedOrder.orderNumber,
      newStatus: updatedOrder.status,
      akkedSync: updatedOrder.akkedSync,
      address: updatedOrder.customerAddress || updatedOrder.address,
      updatedAt: nowIso
    },
    200
  );
}

export async function handleAkked(
  request: Request,
  env: any,
  db: D1LikeDatabase,
  options?: HandleAkkedOptions
): Promise<Response> {
  if (request.method === "OPTIONS") return response(request, env, null, 204);
  const url = new URL(request.url);

  if (url.pathname === "/api/v1/akked/callback" || url.pathname === "/api/v1/webhooks/akked") {
    return handleInboundCallback(request, env, db, options);
  }

  const body = await bodyOf(request);

  if (url.pathname === "/api/v1/akked/verify") {
    return handleVerify(request, env, db, body);
  }

  if (url.pathname === "/api/v1/akked/send-order") {
    const result = await dispatchOrderToAkked(request, env, db, body);
    const status = result.success || (result as any).skipped
      ? 200
      : result.statusCode && result.statusCode >= 400 && result.statusCode < 500
      ? result.statusCode
      : 502;
    return response(request, env, result, status);
  }

  if (url.pathname === "/api/v1/akked/webhook-secret") {
    const storeId = String(body?.storeId || url.searchParams.get("storeId") || "").trim();
    if (!storeId) return response(request, env, { success: false, error: "storeId مطلوب" }, 400);
    const access = await requireStoreAccess(request, env, db, storeId);
    if (!access.ok) return response(request, env, { success: false, error: access.error }, access.status);
    const store = await getStoreDataFromD1(db, storeId);
    if (!store) return response(request, env, { success: false, error: "المتجر غير موجود" }, 404);

    const existingAkked = store.settings?.akkedIntegration || {};
    const nextSecret =
      body?.rotate || !existingAkked.callbackSecret
        ? generateAkkedCallbackSecretHex(24)
        : String(existingAkked.callbackSecret).trim();

    store.settings = {
      ...(store.settings || {}),
      akkedIntegration: {
        ...existingAkked,
        callbackSecret: nextSecret
      }
    };
    await saveStoreDataToD1(db, storeId, store);
    return response(request, env, { success: true, callbackSecret: nextSecret }, 200);
  }

  if (url.pathname === "/api/v1/akked/send-message") {
    const { apiKey, order, event = "order.completed", templateKey, language = "ar", storeName } = body || {};
    if (!apiKey || typeof apiKey !== "string" || !apiKey.trim()) {
      return response(request, env, { success: false, error: "مفتاح Akked API Key مطلوب" }, 400);
    }
    const cleanKey = apiKey.trim().replace(/^Bearer\s+/i, "");
    const akkedPayload = buildAkkedPayload(event, order, { storeName, language, templateKey });
    const idempotencyKey = `order-${order?.order_number || order?.orderNumber || order?.id || Date.now()}-${Date.now()}`;
    try {
      const res = await fetch("https://akked.app/api/v1/messages", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cleanKey}`,
          "Content-Type": "application/json; charset=utf-8",
          "Idempotency-Key": idempotencyKey
        },
        body: JSON.stringify(akkedPayload)
      });
      const resData: any = await res.json().catch(() => ({}));
      if (res.ok || res.status === 202) {
        return response(request, env, {
          success: true,
          statusCode: res.status,
          message: "تم إرسال رسالة الواتساب بنجاح إلى منصة أكد!",
          sentPayload: akkedPayload,
          data: resData
        });
      }
      return response(
        request,
        env,
        {
          success: false,
          statusCode: res.status,
          error: resData?.error || resData?.message || `خطأ ${res.status}`,
          sentPayload: akkedPayload,
          details: resData
        },
        400
      );
    } catch (err: any) {
      return response(request, env, { success: false, error: err?.message || "فشل الاتصال بمنصة أكد" }, 500);
    }
  }

  return response(request, env, { success: false, error: "مسار أكد غير موجود" }, 404);
}
