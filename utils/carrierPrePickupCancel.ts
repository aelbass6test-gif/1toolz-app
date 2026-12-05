import { applyShippingPointsDeltaToSettings } from './shippingPointsWallet';
import { hasBostaShipmentBeenPickedUp, hasRealOrderWaybill } from './shippingStatus';

export interface PrePickupCancelOptions {
  sourceLabel: string;
  nowIso?: string;
  previousStatusBeforeCancel?: string;
  bostaFallbackApiKey?: string;
  turboFallbackApiKey?: string;
  turboBaseUrl?: string;
  fetchImpl?: typeof fetch;
  suffix?: string | number;
}

export interface PrePickupCancelResult {
  order: Record<string, any>;
  storeMutated: boolean;
  hadWaybill: boolean;
  terminated: boolean;
  rejectedAlreadyPickedUp: boolean;
  carrierName?: 'بوسطة' | 'تربو';
  cancelledWaybill?: string;
  walletRefundedAmount: number;
  pointsRefundedAmount: number;
  error?: string;
}

const cleanStr = (val: unknown): string => {
  const s = String(val || '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (['-', '—', 'null', 'undefined', 'none', 'n/a', 'na', 'بدون'].includes(lower)) return '';
  if (/^https?:\/\//i.test(s)) return '';
  return s;
};

const cleanApiKey = (val: unknown): string => {
  let key = String(val || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (key.toLowerCase().startsWith('bearer ')) {
    key = key.replace(/^bearer\s+/i, '').trim();
  }
  return key;
};

const REVERSAL_PREFIX_BY_CATEGORY: Record<string, string> = {
  shipping: 'revert_ship_',
  insurance: 'revert_insure_',
  vat: 'revert_vat_',
  inspection: 'revert_insp_',
  return: 'revert_return_',
  cod: 'revert_cod_',
};

const inferCarrierFeeCategory = (tx: any): string | null => {
  const cat = String(tx?.category || '').trim().toLowerCase();
  if (['shipping', 'insurance', 'vat', 'inspection', 'return', 'cod'].includes(cat)) {
    return cat;
  }
  const id = String(tx?.id || '');
  if (id.startsWith('ship_')) return 'shipping';
  if (id.startsWith('insure_')) return 'insurance';
  if (id.startsWith('vat_')) return 'vat';
  if (id.startsWith('insp_expense_')) return 'inspection';
  if (id.startsWith('return_')) return 'return';
  if (id.startsWith('cod_')) return 'cod';
  return null;
};

const isWithdrawalCarrierFeeTx = (tx: any, orderId: string, orderNumberUpper: string): boolean => {
  if (!tx || tx.type !== 'سحب' || tx.status === 'cancelled') return false;
  const matchesId = Boolean(orderId && tx.orderId && String(tx.orderId) === orderId);
  const matchesNum = Boolean(
    orderNumberUpper &&
    tx.orderNumber &&
    String(tx.orderNumber).trim().toUpperCase() === orderNumberUpper
  );
  if (!matchesId && !matchesNum) return false;
  return inferCarrierFeeCategory(tx) !== null;
};

const readJsonOrText = async (res: Response): Promise<any> => {
  const text = await res.text().catch(() => '');
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 300) };
  }
};

const fetchWithTimeout = async (
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 10000
): Promise<{ ok: boolean; status: number; data: any }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: controller.signal });
    const data = await readJsonOrText(res);
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
};

const isAlreadyTerminatedMessage = (msg: string): boolean => {
  const low = msg.toLowerCase();
  return (
    low.includes('already terminated') ||
    low.includes('already canceled') ||
    low.includes('already cancelled') ||
    low.includes('delivery is terminated') ||
    low.includes('not found') ||
    low.includes('غير موجود') ||
    low.includes('لا يمكن طلب إلغاء')
  );
};

const isAlreadyPickedUpRejection = (msg: string): boolean => {
  const low = msg.toLowerCase();
  return (
    low.includes('picked up') ||
    low.includes('already picked') ||
    low.includes('in transit') ||
    low.includes('out for delivery') ||
    low.includes('delivered') ||
    low.includes('cannot terminate') ||
    low.includes('cannot be terminated') ||
    low.includes('cannot cancel') ||
    low.includes('تم استلام')
  );
};

export async function cancelPrePickupWaybillAndRefund(
  inputOrder: Record<string, any>,
  storeDoc: { id?: string; settings?: any; wallet?: any },
  options: PrePickupCancelOptions
): Promise<PrePickupCancelResult> {
  const nowIso = options.nowIso || new Date().toISOString();
  const fetchFn = options.fetchImpl || globalThis.fetch;
  const updatedOrder: Record<string, any> = { ...inputOrder };
  const hadWaybill = hasRealOrderWaybill(updatedOrder);
  const pickedUp = hadWaybill && hasBostaShipmentBeenPickedUp(updatedOrder);

  const appendNote = (line: string) => {
    updatedOrder.internalNotes = updatedOrder.internalNotes
      ? `${updatedOrder.internalNotes}\n${line}`
      : line;
    updatedOrder.notes = updatedOrder.notes ? `${updatedOrder.notes}\n${line}` : line;
  };
  const pushAudit = (action: string, details: string) => {
    const existing = Array.isArray(updatedOrder.auditLogs) ? [...updatedOrder.auditLogs] : [];
    existing.push({
      id: `wa_cancel_${Date.now()}_${options.suffix ?? Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso,
      action,
      details,
      userEmail: options.sourceLabel || 'WhatsApp Bot',
    });
    updatedOrder.auditLogs = existing;
  };

  if (pickedUp) {
    return {
      order: updatedOrder,
      storeMutated: false,
      hadWaybill,
      terminated: false,
      rejectedAlreadyPickedUp: true,
      walletRefundedAmount: 0,
      pointsRefundedAmount: 0,
    };
  }

  let terminated = false;
  let rejectedAlreadyPickedUp = false;
  let carrierName: 'بوسطة' | 'تربو' | undefined;
  let cancelledWaybill = '';
  let terminateError = '';

  if (hadWaybill) {
    const turboId = cleanStr(updatedOrder.turboTrackingNumber || updatedOrder.turboDeliveryId);
    const bostaCandidates = Array.from(
      new Set(
        [
          cleanStr(updatedOrder.bostaDeliveryId),
          cleanStr(updatedOrder.bostaTrackingNumber),
          cleanStr(updatedOrder.waybillNumber),
        ].filter(Boolean)
      )
    );
    const shippingCo = String(updatedOrder.shippingCompany || '');
    const isTurbo =
      Boolean(turboId) ||
      shippingCo.includes('تربو') ||
      shippingCo.toLowerCase().includes('turbo');

    if (isTurbo) {
      carrierName = 'تربو';
      const tracking = turboId || cleanStr(updatedOrder.waybillNumber);
      cancelledWaybill = tracking;
      const turboCfg = storeDoc?.settings?.turboConfig || storeDoc?.settings?.integration?.turbo || {};
      const turboKey = cleanApiKey(
        turboCfg.authenticationKey ||
        turboCfg.apiKey ||
        turboCfg.apiToken ||
        options.turboFallbackApiKey
      );
      const isStaging = turboCfg.environment === 'staging';
      const baseUrl = (
        options.turboBaseUrl ||
        (isStaging ? 'https://stg.turbo.info' : 'https://platform.turbo.info')
      ).replace(/\/$/, '');
      const mainClientCode = Number(turboCfg.mainClientCode || 74068);

      if (!turboKey) {
        terminateError = 'مفتاح الربط مع تربو غير متوفر لإلغاء البوليصة تلقائياً.';
      } else if (tracking && fetchFn) {
        try {
          const delRes = await fetchWithTimeout(fetchFn, `${baseUrl}/external-api/delete-order`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              authentication_key: turboKey,
              search_key: tracking,
              main_client_code: mainClientCode,
            }),
          });
          const delOk =
            delRes.ok &&
            (delRes.data?.status === true ||
              delRes.data?.success === true ||
              delRes.data?.code === '200' ||
              String(delRes.data?.message || '').toLowerCase().includes('deleted') ||
              String(delRes.data?.message || '').includes('تم'));

          if (delOk) {
            terminated = true;
          } else {
            const cancelRes = await fetchWithTimeout(fetchFn, `${baseUrl}/external-api/canceled`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({
                authentication_key: turboKey,
                id: isNaN(Number(tracking)) ? tracking : Number(tracking),
                code: tracking,
                search_key: tracking,
                type: 1,
                main_client_code: mainClientCode,
              }),
            });
            const cancelOk =
              cancelRes.ok &&
              (cancelRes.data?.success === true ||
                cancelRes.data?.success === 1 ||
                cancelRes.data?.status === true ||
                String(cancelRes.data?.error_msg || '').includes('تم') ||
                String(cancelRes.data?.message || '').includes('تم') ||
                (Array.isArray(cancelRes.data?.errors) && cancelRes.data.errors.length === 0));
            const combinedMsg = `${delRes.data?.message || ''} ${cancelRes.data?.message || ''} ${cancelRes.data?.error_msg || ''}`.trim();
            if (cancelOk || isAlreadyTerminatedMessage(combinedMsg)) {
              terminated = true;
            } else if (isAlreadyPickedUpRejection(combinedMsg)) {
              rejectedAlreadyPickedUp = true;
              terminateError = combinedMsg;
            } else {
              terminateError = combinedMsg || 'تعذر إلغاء الشحنة على خوادم تربو';
            }
          }
        } catch (err: any) {
          terminateError = err?.message || 'فشل الاتصال بخوادم تربو لإلغاء الشحنة';
        }
      }
    } else if (bostaCandidates.length > 0) {
      carrierName = 'بوسطة';
      cancelledWaybill = cleanStr(updatedOrder.bostaTrackingNumber || updatedOrder.waybillNumber || bostaCandidates[0]);
      const bostaCfg = storeDoc?.settings?.bostaConfig || storeDoc?.settings?.integration?.bosta || {};
      const bostaKey = cleanApiKey(bostaCfg.apiKey || options.bostaFallbackApiKey);
      const baseUrl = bostaCfg.environment === 'staging' ? 'https://stg-app.bosta.co' : 'https://app.bosta.co';

      if (!bostaKey) {
        terminateError = 'مفتاح الربط مع بوسطة غير متوفر لإلغاء البوليصة تلقائياً.';
      } else if (fetchFn) {
        let lastErr = '';
        outer: for (const cand of bostaCandidates) {
          const strategies = [
            { url: `${baseUrl}/api/v2/deliveries/business/${encodeURIComponent(cand)}/terminate`, method: 'DELETE' },
            { url: `${baseUrl}/api/v2/deliveries/business/${encodeURIComponent(cand)}/terminate`, method: 'PUT' },
            { url: `${baseUrl}/api/v2/deliveries/${encodeURIComponent(cand)}`, method: 'DELETE' },
            { url: `${baseUrl}/api/v2/deliveries/${encodeURIComponent(cand)}/terminate`, method: 'PUT' },
          ];
          for (const strat of strategies) {
            try {
              const res = await fetchWithTimeout(fetchFn, strat.url, {
                method: strat.method,
                headers: {
                  Authorization: bostaKey,
                  'x-api-key': bostaKey,
                  Accept: 'application/json',
                },
              });
              const msg = String(res.data?.message || res.data?.error || '').trim();
              if (res.ok || isAlreadyTerminatedMessage(msg)) {
                terminated = true;
                break outer;
              }
              if (isAlreadyPickedUpRejection(msg)) {
                rejectedAlreadyPickedUp = true;
                lastErr = msg;
                break outer;
              }
              if (msg) lastErr = msg;
            } catch (err: any) {
              lastErr = err?.message || lastErr;
            }
          }
        }
        if (!terminated) {
          terminateError = lastErr || 'تعذر إلغاء الشحنة تلقائياً في بوسطة';
        }
      }
    }

    if (rejectedAlreadyPickedUp) {
      const preservedStatus =
        options.previousStatusBeforeCancel && options.previousStatusBeforeCancel !== 'ملغي'
          ? options.previousStatusBeforeCancel
          : 'تم_الارسال';
      updatedOrder.status = preservedStatus;
      appendNote(
        `[تنبيه] ألغى العميل الطلب عبر واتساب، لكن تعذر إلغاء البوليصة (${cancelledWaybill}) لأن المندوب استلم الشحنة بالفعل${terminateError ? ` (${terminateError})` : ''}.`
      );
      pushAudit(
        'تعذر الإلغاء التلقائي للبوليصة (تم الاستلام)',
        `تم الإبقاء على البوليصة (${cancelledWaybill}) وحالة (${preservedStatus}) لرفض ${carrierName || 'شركة الشحن'} الإلغاء بعد الاستلام`
      );
      return {
        order: updatedOrder,
        storeMutated: false,
        hadWaybill,
        terminated: false,
        rejectedAlreadyPickedUp: true,
        carrierName,
        cancelledWaybill,
        walletRefundedAmount: 0,
        pointsRefundedAmount: 0,
        error: terminateError,
      };
    }

    if (terminated) {
      updatedOrder.cancelledWaybillNumber = cancelledWaybill;
      updatedOrder.waybillNumber = '';
      updatedOrder.bostaTrackingNumber = '';
      updatedOrder.bostaDeliveryId = '';
      updatedOrder.turboTrackingNumber = '';
      updatedOrder.turboDeliveryId = '';
      updatedOrder.bostaTerminatedAt = nowIso;
      updatedOrder.bostaTerminatedBeforePickup = true;
      updatedOrder.bostaStatus = carrierName === 'تربو' ? 'Cancelled' : 'Terminated';
      updatedOrder.bostaStatusCode = carrierName === 'تربو' ? 12 : 49;
      appendNote(
        `[إلغاء تلقائي للبوليصة] تم إلغاء بوليصة ${carrierName || 'الشحن'} رقم (${cancelledWaybill}) تلقائياً قبل استلام المندوب بعد إلغاء العميل عبر واتساب.`
      );
      pushAudit(
        `إلغاء بوليصة ${carrierName || 'الشحن'} تلقائياً قبل الاستلام`,
        `تم إلغاء البوليصة رقم (${cancelledWaybill}) على خوادم ${carrierName || 'الشحن'} ومسحها من الطلب فور إلغاء العميل عبر واتساب`
      );
    } else if (terminateError) {
      updatedOrder.carrierCancelPending = true;
      updatedOrder.carrierCancelError = terminateError;
      appendNote(
        `[تنبيه] ألغى العميل الطلب عبر واتساب — تعذر إلغاء البوليصة (${cancelledWaybill}) تلقائياً على ${carrierName || 'شركة الشحن'}: ${terminateError}`
      );
      pushAudit(
        'تنبيه فشل الإلغاء التلقائي للبوليصة',
        `بوليصة (${cancelledWaybill}): ${terminateError}`
      );
    }
  }

  // Refund wallet fees and shipping points when order is cancelled before courier pickup
  // and no un-cancelled carrier waybill remains held open due to pickup rejection.
  let walletRefundedAmount = 0;
  let pointsRefundedAmount = 0;
  let storeMutated = false;

  if (!hadWaybill || terminated) {
    updatedOrder.shippingAndInsuranceDeducted = false;
    updatedOrder.inspectionFeeDeducted = false;
    updatedOrder.returnFeeDeducted = false;

    if (storeDoc.wallet && Array.isArray(storeDoc.wallet.transactions)) {
      const ordIdStr = String(updatedOrder.id || '');
      const ordNumUpper = String(updatedOrder.orderNumber || '').trim().toUpperCase();
      const existingTxs = storeDoc.wallet.transactions;
      const existingTxIds = new Set(existingTxs.map((tx: any) => String(tx?.id || '')));

      const existingRefundKeys = new Set<string>();
      for (const tx of existingTxs) {
        if (!tx || tx.type !== 'إيداع' || tx.status === 'cancelled') continue;
        const sameOrder =
          (ordIdStr && tx.orderId && String(tx.orderId) === ordIdStr) ||
          (ordNumUpper && tx.orderNumber && String(tx.orderNumber).trim().toUpperCase() === ordNumUpper);
        if (!sameOrder) continue;
        const idStr = String(tx.id || '');
        if (idStr.startsWith('revert_')) {
          const cat = String(tx.category || '').trim().toLowerCase() || 'unknown';
          existingRefundKeys.add(`${cat}:${idStr}`);
          existingRefundKeys.add(`cat:${cat}`);
        }
      }

      const refundTxs: any[] = [];
      for (const tx of existingTxs) {
        if (!isWithdrawalCarrierFeeTx(tx, ordIdStr, ordNumUpper)) continue;
        const cat = inferCarrierFeeCategory(tx) || 'shipping';
        const prefix = REVERSAL_PREFIX_BY_CATEGORY[cat] || 'revert_ship_';
        const deterministicId = `${prefix}${ordIdStr || ordNumUpper}`;
        if (existingTxIds.has(deterministicId) || existingRefundKeys.has(`cat:${cat}`)) {
          continue;
        }
        const amt = Number(tx.amount) || 0;
        if (amt <= 0) continue;
        existingTxIds.add(deterministicId);
        existingRefundKeys.add(`cat:${cat}`);
        walletRefundedAmount = Math.round((walletRefundedAmount + amt) * 100) / 100;
        refundTxs.push({
          id: deterministicId,
          type: 'إيداع',
          amount: amt,
          date: nowIso,
          note: `استرداد تلقائي (${tx.note || cat}) لإلغاء الطلب #${updatedOrder.orderNumber || ordIdStr} قبل استلام المندوب`,
          category: cat,
          status: 'completed',
          orderId: updatedOrder.id,
          orderNumber: updatedOrder.orderNumber,
        });
      }

      if (refundTxs.length > 0 && walletRefundedAmount > 0) {
        storeDoc.wallet = {
          ...storeDoc.wallet,
          balance: Math.round(((Number(storeDoc.wallet.balance) || 0) + walletRefundedAmount) * 100) / 100,
          transactions: [...refundTxs, ...existingTxs],
        };
        storeMutated = true;
      }
    }

    const deductedPts = Number(updatedOrder.shippingPointsDeducted || 0);
    if (
      (updatedOrder.shippingBillingMode === 'shipping_points' || updatedOrder.payWithBostaPoints) &&
      deductedPts > 0 &&
      !updatedOrder.shippingPointsRefundedAt
    ) {
      if (storeDoc.settings) {
        const resPts = applyShippingPointsDeltaToSettings({
          settings: storeDoc.settings,
          storeId: storeDoc.id || updatedOrder.storeId || 'main_store',
          deltaPoints: deductedPts,
          type: 'order_refund',
          orderId: String(updatedOrder.id || ''),
          orderNumber: String(updatedOrder.orderNumber || ''),
          txId: `SPT-REF-${updatedOrder.id}`,
          titleAr: `استرداد مصاريف الشحن المقدم لإلغاء أوردر #${updatedOrder.orderNumber} عبر واتساب قبل الاستلام`,
          notes: cancelledWaybill
            ? `تم إلغاء البوليصة (${cancelledWaybill}) قبل استلام المندوب`
            : 'تم إلغاء الطلب قبل التسليم لشركة الشحن',
          performedBy: options.sourceLabel || 'WhatsApp Bot',
        });
        storeDoc.settings = resPts.nextSettings;
        storeMutated = true;
      }
      updatedOrder.shippingPointsRefundedAt = nowIso;
      pointsRefundedAmount = deductedPts;
    }
  }

  return {
    order: updatedOrder,
    storeMutated,
    hadWaybill,
    terminated,
    rejectedAlreadyPickedUp,
    carrierName,
    cancelledWaybill: cancelledWaybill || undefined,
    walletRefundedAmount,
    pointsRefundedAmount,
    error: terminateError || undefined,
  };
}
