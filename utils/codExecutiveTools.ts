import * as XLSX from 'xlsx';
import {
  BostaConfig,
  CodAuditActivityEntry,
  CodBankConfirmationRecord,
  CodClaimTicket,
  CodLockedPeriod,
  CodPeriodSnapshot,
  CodScannedReturnRecord,
  Order,
  Settings
} from '../types';
import {
  CashoutForensicAuditEntry,
  normalizeTrackingCode,
  SheetAuditRow,
  TwoWayCodAuditResult,
  UploadedSheetFile
} from './codReconciliation';
import { unwrapBostaDeliveryType } from './shippingStatus';

const round2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

/* -------------------------------------------------------------------------- */
/* Clean Iframe RTL Print Helper (avoids window.open popup blocks)            */
/* -------------------------------------------------------------------------- */
export function printHtmlViaIframe(htmlDocument: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      return false;
    }
    doc.open();
    doc.write(htmlDocument);
    doc.close();

    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => iframe.remove(), 1200);
      }
    }, 250);
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* #1 Direct Carrier API Fetch (Bosta Deliveries -> UploadedSheetFile)        */
/* -------------------------------------------------------------------------- */
export async function fetchBostaDeliveriesAsUploadedFile(params: {
  bostaConfig?: BostaConfig;
  createdFrom?: string;
  createdTo?: string;
  maxPages?: number;
  perPage?: number;
  onProgress?: (page: number, loadedCount: number) => void;
}): Promise<{ file: UploadedSheetFile | null; error?: string; totalFetched: number }> {
  const { bostaConfig, createdFrom, createdTo, maxPages = 5, perPage = 100, onProgress } = params;
  if (!bostaConfig?.apiKey?.trim()) {
    return {
      file: null,
      totalFetched: 0,
      error: 'يرجى إدخال مفتاح Bosta API في إعدادات الشحن أولاً لتفعيل السحب المباشر.'
    };
  }

  const allDeliveries: any[] = [];
  let page = 1;
  let lastErr = '';

  while (page <= maxPages) {
    try {
      const resp = await fetch('/api/bosta/deliveries/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: bostaConfig.apiKey.trim(),
          staging: bostaConfig.environment === 'staging',
          page,
          perPage,
          createdFrom: createdFrom || undefined,
          createdTo: createdTo || undefined
        })
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.success) {
        lastErr = json?.error || `فشل الاتصال بـ Bosta API (HTTP ${resp.status})`;
        break;
      }
      const list = Array.isArray(json.deliveries) ? json.deliveries : [];
      if (list.length === 0) break;
      allDeliveries.push(...list);
      onProgress?.(page, allDeliveries.length);
      if (list.length < perPage) break;
      page += 1;
    } catch (err: any) {
      lastErr = err?.message || 'تعذر الاتصال بخادم البروكسي';
      break;
    }
  }

  if (allDeliveries.length === 0) {
    return {
      file: null,
      totalFetched: 0,
      error: lastErr || 'لم تُرجع Bosta API أي شحنات في النطاق الزمني المحدد.'
    };
  }

  const headers = [
    'Tracking Number',
    'Business Reference',
    'Type',
    'State',
    'COD',
    'Shipping Fees',
    'Insurance Fees',
    'Opening Package Fee',
    'Total Fees',
    'Net',
    'Cash-out ID',
    'Delivered At',
    'Collected At',
    'Updated At',
    'Customer Name',
    'Customer Phone',
    'Dropoff City',
    'Current Hub',
    'Delivery Attempts',
    'Return Attempts',
    'Package Description'
  ];

  const rows = allDeliveries.map((d, idx) => {
    const tracking = String(d?.trackingNumber || d?._id || d?.id || '').trim();
    const stateValue =
      typeof d?.state === 'object'
        ? d?.state?.value || d?.state?.name || d?.state?.code || ''
        : d?.state || d?.status || '';
    const cod = Number(d?.cod ?? d?.cashOnDelivery ?? 0) || 0;
    const pricing = d?.pricing || d?.fees || {};
    const shippingFee = Number(pricing?.shippingFees ?? pricing?.shippingFee ?? d?.shippingFee ?? 0) || 0;
    const insuranceFee = Number(pricing?.insuranceFees ?? pricing?.insuranceFee ?? d?.insuranceFee ?? 0) || 0;
    const openingFee = Number(pricing?.openingPackageFee ?? d?.openingPackageFee ?? 0) || 0;
    const totalFees =
      Number(pricing?.totalFees ?? d?.totalFees ?? d?.bostaFees ?? shippingFee + insuranceFee + openingFee) || 0;
    const netAmount =
      d?.netPayout !== undefined
        ? Number(d.netPayout) || 0
        : cod > 0
        ? round2(cod - totalFees)
        : round2(-totalFees);

    const receiver = d?.receiver || {};
    const fullName =
      [receiver.firstName, receiver.lastName].filter(Boolean).join(' ').trim() ||
      d?.customerName ||
      '';
    const dropoffCity =
      d?.dropOffAddress?.city?.name ||
      d?.dropOffAddress?.cityName ||
      (typeof d?.dropOffAddress?.city === 'string' ? d.dropOffAddress.city : '') ||
      '';
    const currentHub =
      d?.currentHub?.name || d?.hub?.name || d?.currentHubName || '';
    const cashoutId =
      d?.cashOutId || d?.cashoutId || d?.walletCashOutId || d?.settlementId || '';

    return {
      sheetName: 'Bosta API Deliveries',
      rowIndex: idx + 1,
      raw: {
        'Tracking Number': tracking,
        'Business Reference': d?.businessReference || '',
        Type: unwrapBostaDeliveryType(d?.type) || 'Deliver',
        State: String(stateValue),
        COD: cod,
        'Shipping Fees': shippingFee,
        'Insurance Fees': insuranceFee,
        'Opening Package Fee': openingFee,
        'Total Fees': totalFees,
        Net: netAmount,
        'Cash-out ID': cashoutId,
        'Delivered At': d?.deliveredAt || d?.deliveryDate || '',
        'Collected At': d?.collectedFromCustomerAt || d?.collectedAt || '',
        'Updated At': d?.updatedAt || d?.createdAt || '',
        'Customer Name': fullName,
        'Customer Phone': receiver?.phone || d?.dropOffAddress?.phone || '',
        'Dropoff City': dropoffCity,
        'Current Hub': currentHub,
        'Delivery Attempts': Number(d?.deliveryAttemptsCount ?? d?.attemptsCount ?? 0) || 0,
        'Return Attempts': Number(d?.returnAttemptsCount ?? 0) || 0,
        'Package Description': d?.specs?.packageDetails?.description || ''
      }
    };
  });

  const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
  const file: UploadedSheetFile = {
    id: `api_bosta_${Date.now()}`,
    fileName: `Bosta_API_Live_${stamp}.json`,
    role: 'bosta_orders',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Bosta API Deliveries'],
    headers,
    rows,
    uploadedAt: new Date().toISOString()
  };

  return { file, totalFetched: rows.length };
}

/* -------------------------------------------------------------------------- */
/* #2 Period Snapshot & Delta Comparison ("ما الذي تغيّر عن الرفعة السابقة؟") */
/* -------------------------------------------------------------------------- */
export function createCodPeriodSnapshot(params: {
  auditResult: TwoWayCodAuditResult;
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>;
  actor: string;
  label?: string;
}): CodPeriodSnapshot {
  const { auditResult, bankConfirmedCashouts, actor, label } = params;
  const rowMap: CodPeriodSnapshot['rowMap'] = {};
  // Keep lightweight capped at 4000 rows so D1 JSON stays compact
  for (const r of auditResult.sheetRows.slice(0, 4000)) {
    if (!r.trackingKey) continue;
    rowMap[r.trackingKey] = {
      fees: round2(r.sheetFeesAmount),
      cod: round2(r.sheetGrossAmount),
      category: r.category,
      status: r.sheetStatus,
      cashoutId: r.sheetCashoutId || undefined
    };
  }
  const confirmedList = Object.values(bankConfirmedCashouts || {});
  const nowIso = new Date().toISOString();
  return {
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label:
      label?.trim() ||
      `رفعة ${new Date().toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
    createdAt: nowIso,
    createdBy: actor,
    totalOrders: auditResult.sheetRows.length,
    untransferredCount: auditResult.collectedUntransferred.length,
    untransferredAmount: round2(auditResult.totals.collectedUntransferredAmount),
    matchedCount: auditResult.matchedReady.length,
    feeAnomaliesCount: auditResult.feeAnomalies.length,
    missingCompAmount: round2(auditResult.totals.missingCompensationsAmount),
    bankConfirmedCount: confirmedList.length,
    bankConfirmedAmount: round2(confirmedList.reduce((s, c) => s + (Number(c.amount) || 0), 0)),
    rowMap
  };
}

export interface PeriodDeltaReport {
  hasPrevious: boolean;
  previousSnapshot: CodPeriodSnapshot | null;
  newlySettledRows: Array<{ trackingKey: string; netAmount: number; cashoutId?: string }>;
  newlySettledAmount: number;
  newlyUntransferredRows: Array<{ trackingKey: string; netAmount: number; customerName?: string }>;
  newlyUntransferredAmount: number;
  retroactiveFeeHikes: Array<{
    trackingKey: string;
    prevFees: number;
    currentFees: number;
    diff: number;
    customerName?: string;
  }>;
  retroactiveFeeHikesTotal: number;
  disappearedTrackingKeys: string[];
  netUntransferredDelta: number;
  missingCompDelta: number;
  bankConfirmedDelta: number;
}

export function buildPeriodDeltaComparison(
  auditResult: TwoWayCodAuditResult,
  previousSnapshot: CodPeriodSnapshot | null | undefined,
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>
): PeriodDeltaReport {
  if (!previousSnapshot) {
    return {
      hasPrevious: false,
      previousSnapshot: null,
      newlySettledRows: [],
      newlySettledAmount: 0,
      newlyUntransferredRows: [],
      newlyUntransferredAmount: 0,
      retroactiveFeeHikes: [],
      retroactiveFeeHikesTotal: 0,
      disappearedTrackingKeys: [],
      netUntransferredDelta: 0,
      missingCompDelta: 0,
      bankConfirmedDelta: 0
    };
  }

  const currentByKey = new Map<string, SheetAuditRow>();
  for (const r of auditResult.sheetRows) {
    if (r.trackingKey) currentByKey.set(r.trackingKey, r);
  }

  const newlySettledRows: PeriodDeltaReport['newlySettledRows'] = [];
  const newlyUntransferredRows: PeriodDeltaReport['newlyUntransferredRows'] = [];
  const retroactiveFeeHikes: PeriodDeltaReport['retroactiveFeeHikes'] = [];
  const disappearedTrackingKeys: string[] = [];

  for (const [key, prev] of Object.entries(previousSnapshot.rowMap || {})) {
    const cur = currentByKey.get(key);
    if (!cur) {
      disappearedTrackingKeys.push(key);
      continue;
    }
    if (
      prev.category === 'collected_untransferred' &&
      (cur.category === 'matched_ready' || cur.sheetCashoutId)
    ) {
      newlySettledRows.push({
        trackingKey: key,
        netAmount: round2(cur.sheetNetPayout),
        cashoutId: cur.sheetCashoutId
      });
    }
    if (cur.sheetFeesAmount - prev.fees > 1) {
      retroactiveFeeHikes.push({
        trackingKey: key,
        prevFees: prev.fees,
        currentFees: round2(cur.sheetFeesAmount),
        diff: round2(cur.sheetFeesAmount - prev.fees),
        customerName: cur.customerName
      });
    }
  }

  for (const row of auditResult.collectedUntransferred) {
    const prev = previousSnapshot.rowMap?.[row.trackingKey];
    if (!prev || prev.category !== 'collected_untransferred') {
      newlyUntransferredRows.push({
        trackingKey: row.trackingKey,
        netAmount: round2(row.sheetNetPayout),
        customerName: row.customerName
      });
    }
  }

  const currentBankAmt = Object.values(bankConfirmedCashouts || {}).reduce(
    (s, c) => s + (Number(c.amount) || 0),
    0
  );

  return {
    hasPrevious: true,
    previousSnapshot,
    newlySettledRows,
    newlySettledAmount: round2(newlySettledRows.reduce((s, r) => s + r.netAmount, 0)),
    newlyUntransferredRows,
    newlyUntransferredAmount: round2(newlyUntransferredRows.reduce((s, r) => s + r.netAmount, 0)),
    retroactiveFeeHikes: retroactiveFeeHikes.sort((a, b) => b.diff - a.diff),
    retroactiveFeeHikesTotal: round2(retroactiveFeeHikes.reduce((s, r) => s + r.diff, 0)),
    disappearedTrackingKeys,
    netUntransferredDelta: round2(
      auditResult.totals.collectedUntransferredAmount - (previousSnapshot.untransferredAmount || 0)
    ),
    missingCompDelta: round2(
      auditResult.totals.missingCompensationsAmount - (previousSnapshot.missingCompAmount || 0)
    ),
    bankConfirmedDelta: round2(currentBankAmt - (previousSnapshot.bankConfirmedAmount || 0))
  };
}

/* -------------------------------------------------------------------------- */
/* #3 Partner / Merchant Share Breakdown per Cashout                          */
/* -------------------------------------------------------------------------- */
export interface CashoutMerchantShare {
  merchantKey: string;
  merchantName: string;
  ordersCount: number;
  deliveredCount: number;
  returnedCount: number;
  grossCod: number;
  totalFees: number;
  netShare: number;
}

export interface CashoutMerchantBreakdownResult {
  cashoutId: string;
  cashoutAmount: number;
  bankConfirmed: boolean;
  shares: CashoutMerchantShare[];
  linkedOrdersCount: number;
}

export function buildCashoutMerchantBreakdown(params: {
  cashoutEntry: CashoutForensicAuditEntry;
  auditResult: TwoWayCodAuditResult;
  settings: Settings;
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>;
}): CashoutMerchantBreakdownResult {
  const { cashoutEntry, auditResult, settings, bankConfirmedCashouts } = params;
  const partnersById = new Map((settings?.partners || []).map(p => [p.id, p.name]));

  const rows = auditResult.sheetRows.filter(
    r => (r.sheetCashoutId || '').trim() === cashoutEntry.cashoutId
  );

  const map = new Map<string, CashoutMerchantShare>();
  for (const r of rows) {
    const order = r.matchedOrder;
    const mId = order?.merchantId;
    const mName =
      order?.merchantName ||
      (mId ? partnersById.get(mId) : undefined) ||
      order?.merchantBrandName ||
      r.brandName ||
      'المتجر الرئيسي (الخاص)';
    const key = mId || `brand_${mName}`;
    const existing = map.get(key) || {
      merchantKey: key,
      merchantName: mName,
      ordersCount: 0,
      deliveredCount: 0,
      returnedCount: 0,
      grossCod: 0,
      totalFees: 0,
      netShare: 0
    };
    existing.ordersCount += 1;
    const st = (r.sheetStatus || '').toLowerCase();
    if (st.includes('return') || st.includes('مرتجع') || st.includes('cancel')) {
      existing.returnedCount += 1;
    } else {
      existing.deliveredCount += 1;
    }
    existing.grossCod = round2(existing.grossCod + r.sheetGrossAmount);
    existing.totalFees = round2(existing.totalFees + r.sheetFeesAmount);
    existing.netShare = round2(existing.netShare + r.sheetNetPayout);
    map.set(key, existing);
  }

  const shares = Array.from(map.values()).sort((a, b) => b.netShare - a.netShare);
  const bankConfirmed =
    Boolean(bankConfirmedCashouts[cashoutEntry.cashoutId]) ||
    cashoutEntry.bankMatchStatus === 'bank_matched_exact';

  return {
    cashoutId: cashoutEntry.cashoutId,
    cashoutAmount: cashoutEntry.cashoutAmount,
    bankConfirmed,
    shares,
    linkedOrdersCount: rows.length
  };
}

/* -------------------------------------------------------------------------- */
/* #4 Monthly Financial & 14% VAT Closing Report                              */
/* -------------------------------------------------------------------------- */
export interface MonthlyVatClosingRow {
  periodKey: string; // YYYY-MM or 'غير مؤرخ'
  carrierName: string;
  ordersCount: number;
  deliveredCount: number;
  returnedCount: number;
  grossCod: number;
  shippingAndOtherFeesExclVat: number;
  insuranceFees: number;
  openingFees: number;
  vat14Amount: number;
  totalFeesInclVat: number;
  compensationsAmount: number;
  netExpectedPayout: number;
  bankConfirmedTransfers: number;
}

export interface MonthlyVatClosingReport {
  rows: MonthlyVatClosingRow[];
  totals: MonthlyVatClosingRow;
}

function extractYearMonth(rawDate?: string): string {
  if (!rawDate) return 'غير مؤرخ';
  const s = String(rawDate).trim();
  const iso = s.match(/(\d{4})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}`;
  const dmy = s.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}`;
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }
  return 'غير مؤرخ';
}

export function buildMonthlyVatClosingReport(params: {
  auditResult: TwoWayCodAuditResult;
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>;
}): MonthlyVatClosingReport {
  const { auditResult, bankConfirmedCashouts } = params;
  const bucketMap = new Map<string, MonthlyVatClosingRow>();

  const ensureRow = (periodKey: string, carrierName: string): MonthlyVatClosingRow => {
    const key = `${periodKey}__${carrierName}`;
    const existing = bucketMap.get(key);
    if (existing) return existing;
    const created: MonthlyVatClosingRow = {
      periodKey,
      carrierName,
      ordersCount: 0,
      deliveredCount: 0,
      returnedCount: 0,
      grossCod: 0,
      shippingAndOtherFeesExclVat: 0,
      insuranceFees: 0,
      openingFees: 0,
      vat14Amount: 0,
      totalFeesInclVat: 0,
      compensationsAmount: 0,
      netExpectedPayout: 0,
      bankConfirmedTransfers: 0
    };
    bucketMap.set(key, created);
    return created;
  };

  for (const r of auditResult.sheetRows) {
    const periodKey = extractYearMonth(r.sheetPaidAt || r.sheetDeliveredAt || r.sheetDate);
    const carrier = r.carrierName || r.matchedOrder?.shippingCompany || 'بوسطة';
    const b = ensureRow(periodKey, carrier);
    b.ordersCount += 1;
    const st = (r.sheetStatus || '').toLowerCase();
    if (st.includes('return') || st.includes('مرتجع') || st.includes('cancel')) {
      b.returnedCount += 1;
    } else if (r.category !== 'in_transit_sheet') {
      b.deliveredCount += 1;
    }
    b.grossCod = round2(b.grossCod + r.sheetGrossAmount);

    const fb = r.feeBreakdown;
    const rowTotalFees = Math.max(0, r.sheetFeesAmount);
    const rowVat =
      fb && fb.vat > 0
        ? fb.vat
        : rowTotalFees > 0
        ? round2(rowTotalFees - rowTotalFees / 1.14)
        : 0;
    const rowExclVat = round2(Math.max(0, rowTotalFees - rowVat));

    b.vat14Amount = round2(b.vat14Amount + rowVat);
    b.totalFeesInclVat = round2(b.totalFeesInclVat + rowTotalFees);
    b.insuranceFees = round2(b.insuranceFees + (fb?.insuranceFees || 0));
    b.openingFees = round2(b.openingFees + (fb?.openingPackageFees || 0));
    b.shippingAndOtherFeesExclVat = round2(
      b.shippingAndOtherFeesExclVat + Math.max(0, rowExclVat - (fb?.insuranceFees || 0) - (fb?.openingPackageFees || 0))
    );
    b.netExpectedPayout = round2(b.netExpectedPayout + r.sheetNetPayout);
  }

  for (const comp of auditResult.compensationsSummary.entries) {
    const periodKey = extractYearMonth(comp.compensationDate || comp.completedAt);
    const b = ensureRow(periodKey, 'بوسطة');
    b.compensationsAmount = round2(b.compensationsAmount + Math.max(0, comp.compensationAmount));
  }

  for (const c of auditResult.cashoutForensicSummary.cashoutAudits) {
    const conf = bankConfirmedCashouts[c.cashoutId];
    if (conf || c.bankMatchStatus === 'bank_matched_exact') {
      const periodKey = extractYearMonth(c.bankMatchedDate || c.date);
      const b = ensureRow(periodKey, 'بوسطة');
      const amt = conf?.amount || c.bankMatchedAmount || c.cashoutAmount;
      b.bankConfirmedTransfers = round2(b.bankConfirmedTransfers + amt);
    }
  }

  const rows = Array.from(bucketMap.values()).sort((a, b) =>
    b.periodKey.localeCompare(a.periodKey)
  );

  const totals: MonthlyVatClosingRow = rows.reduce(
    (acc, r) => ({
      periodKey: 'الإجمالي العام',
      carrierName: 'جميع الشركات',
      ordersCount: acc.ordersCount + r.ordersCount,
      deliveredCount: acc.deliveredCount + r.deliveredCount,
      returnedCount: acc.returnedCount + r.returnedCount,
      grossCod: round2(acc.grossCod + r.grossCod),
      shippingAndOtherFeesExclVat: round2(acc.shippingAndOtherFeesExclVat + r.shippingAndOtherFeesExclVat),
      insuranceFees: round2(acc.insuranceFees + r.insuranceFees),
      openingFees: round2(acc.openingFees + r.openingFees),
      vat14Amount: round2(acc.vat14Amount + r.vat14Amount),
      totalFeesInclVat: round2(acc.totalFeesInclVat + r.totalFeesInclVat),
      compensationsAmount: round2(acc.compensationsAmount + r.compensationsAmount),
      netExpectedPayout: round2(acc.netExpectedPayout + r.netExpectedPayout),
      bankConfirmedTransfers: round2(acc.bankConfirmedTransfers + r.bankConfirmedTransfers)
    }),
    {
      periodKey: 'الإجمالي العام',
      carrierName: 'جميع الشركات',
      ordersCount: 0,
      deliveredCount: 0,
      returnedCount: 0,
      grossCod: 0,
      shippingAndOtherFeesExclVat: 0,
      insuranceFees: 0,
      openingFees: 0,
      vat14Amount: 0,
      totalFeesInclVat: 0,
      compensationsAmount: 0,
      netExpectedPayout: 0,
      bankConfirmedTransfers: 0
    }
  );

  return { rows, totals };
}

export function exportVatClosingExcel(report: MonthlyVatClosingReport, storeName: string): void {
  const wb = XLSX.utils.book_new();
  const sheetRows = [...report.rows, report.totals].map(r => ({
    'الشهر المالي': r.periodKey,
    'شركة الشحن': r.carrierName,
    'إجمالي البوالص': r.ordersCount,
    'المسلّم': r.deliveredCount,
    'المرتجع': r.returnedCount,
    'إجمالي COD المحصل': r.grossCod,
    'مصاريف الشحن والخدمة (قبل الضريبة)': r.shippingAndOtherFeesExclVat,
    'رسوم التأمين': r.insuranceFees,
    'رسوم الفتح': r.openingFees,
    'ضريبة القيمة المضافة 14% VAT': r.vat14Amount,
    'إجمالي المصاريف (شامل الضريبة)': r.totalFeesInclVat,
    'التعويضات المعتمدة': r.compensationsAmount,
    'الصافي المتوقع بالشيت': r.netExpectedPayout,
    'التحويلات المؤكدة بالبنك': r.bankConfirmedTransfers
  }));
  const ws = XLSX.utils.json_to_sheet(sheetRows);
  XLSX.utils.book_append_sheet(wb, ws, 'تقرير الإقفال والـ VAT');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `COD_VAT_Closing_${storeName.replace(/\s+/g, '_')}_${stamp}.xlsx`);
}

export function printVatClosingPdf(report: MonthlyVatClosingReport, storeName: string): boolean {
  const rowsHtml = [...report.rows, report.totals]
    .map(
      (r, idx) => `
      <tr style="${idx === report.rows.length ? 'font-weight:bold;background:#ecfdf5;' : ''}">
        <td>${r.periodKey}</td>
        <td>${r.carrierName}</td>
        <td>${r.ordersCount}</td>
        <td>${r.deliveredCount} / ${r.returnedCount}</td>
        <td>${formatEgp(r.grossCod)}</td>
        <td>${formatEgp(r.shippingAndOtherFeesExclVat)}</td>
        <td>${formatEgp(r.vat14Amount)}</td>
        <td>${formatEgp(r.totalFeesInclVat)}</td>
        <td>${formatEgp(r.compensationsAmount)}</td>
        <td>${formatEgp(r.netExpectedPayout)}</td>
        <td>${formatEgp(r.bankConfirmedTransfers)}</td>
      </tr>`
    )
    .join('');

  return printHtmlViaIframe(`
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>تقرير الإقفال المالي والضريبي 14% VAT - ${storeName}</title>
        <style>
          body { font-family: Arial, Tahoma, sans-serif; padding: 24px; color: #0f172a; }
          h1 { font-size: 18px; margin: 0 0 6px; }
          p { font-size: 12px; color: #475569; margin: 0 0 16px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
          th { background: #f1f5f9; }
        </style>
      </head>
      <body>
        <h1>تقرير الإقفال المالي والضريبي (14% VAT) — ${storeName}</h1>
        <p>تاريخ الاستخراج: ${new Date().toLocaleString('ar-EG')}</p>
        <table>
          <thead>
            <tr>
              <th>الشهر</th>
              <th>الشركة</th>
              <th>البوالص</th>
              <th>مسلم / مرتجع</th>
              <th>إجمالي COD</th>
              <th>شحن قبل الضريبة</th>
              <th>ضريبة 14% VAT</th>
              <th>إجمالي المصاريف</th>
              <th>تعويضات</th>
              <th>صافي الشيت</th>
              <th>واصل بالبنك</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </body>
    </html>
  `);
}

/* -------------------------------------------------------------------------- */
/* #5 Hub / Governorate & Confirmation Agent Scorecards                       */
/* -------------------------------------------------------------------------- */
export interface HubScorecardEntry {
  hubName: string;
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
  deliveryRatePct: number;
  zeroAttemptReturns: number;
  zeroAttemptPct: number;
  stuckReturns: number;
  burnedFees: number;
  avgPayoutLagDays: number | null;
  riskLevel: 'excellent' | 'watch' | 'critical';
  hint: string;
}

export interface AgentScorecardEntry {
  agentName: string;
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
  returnRatePct: number;
  wrongCodErrorsCount: number;
  burnedFees: number;
  collectedNetValue: number;
  riskLevel: 'excellent' | 'watch' | 'critical';
}

export function buildHubAndAgentScorecards(params: {
  auditResult: TwoWayCodAuditResult;
  orders: Order[];
}): { hubs: HubScorecardEntry[]; agents: AgentScorecardEntry[] } {
  const { auditResult, orders } = params;

  // 1. Carrier Hubs / Governorates
  const zeroAttemptSet = new Set(auditResult.zeroAttemptReturns.map(z => z.trackingKey));
  const stuckSet = new Set(auditResult.stuckReturns.map(s => s.trackingKey));
  const hubAcc = new Map<
    string,
    {
      total: number;
      delivered: number;
      returned: number;
      zeroAtt: number;
      stuck: number;
      burned: number;
      lags: number[];
    }
  >();

  for (const r of auditResult.sheetRows) {
    const hub = (r.currentHub || r.dropoffCity || r.matchedOrder?.governorate || 'غير محدد').trim();
    const cur = hubAcc.get(hub) || {
      total: 0,
      delivered: 0,
      returned: 0,
      zeroAtt: 0,
      stuck: 0,
      burned: 0,
      lags: []
    };
    cur.total += 1;
    const st = (r.sheetStatus || '').toLowerCase();
    const isRet = st.includes('return') || st.includes('مرتجع') || st.includes('cancel');
    if (isRet) {
      cur.returned += 1;
      cur.burned += Math.max(0, r.sheetFeesAmount);
    } else if (r.category !== 'in_transit_sheet') {
      cur.delivered += 1;
    }
    if (zeroAttemptSet.has(r.trackingKey)) cur.zeroAtt += 1;
    if (stuckSet.has(r.trackingKey)) cur.stuck += 1;
    if (typeof r.payoutLagDays === 'number' && r.payoutLagDays >= 0) cur.lags.push(r.payoutLagDays);
    hubAcc.set(hub, cur);
  }

  const hubs: HubScorecardEntry[] = Array.from(hubAcc.entries())
    .map(([hubName, h]) => {
      const completed = h.delivered + h.returned;
      const deliveryRatePct = completed > 0 ? Math.round((h.delivered / completed) * 1000) / 10 : 0;
      const zeroAttemptPct = h.returned > 0 ? Math.round((h.zeroAtt / h.returned) * 1000) / 10 : 0;
      const avgPayoutLagDays =
        h.lags.length > 0 ? Math.round((h.lags.reduce((s, x) => s + x, 0) / h.lags.length) * 10) / 10 : null;
      const riskLevel: HubScorecardEntry['riskLevel'] =
        (completed >= 5 && deliveryRatePct < 60) || h.zeroAtt >= 3 || h.stuck >= 3
          ? 'critical'
          : (completed >= 5 && deliveryRatePct < 75) || h.zeroAtt >= 1 || h.stuck >= 1
          ? 'watch'
          : 'excellent';
      const hint =
        h.zeroAtt >= 2
          ? `فحص فوري: ${h.zeroAtt} مرتجع بدون محاولات اتصال`
          : h.stuck >= 2
          ? `${h.stuck} طرد عالق بالمخزن يحتاج تذكرة سحب`
          : deliveryRatePct < 65 && completed >= 5
          ? 'نسبة تسليم منخفضة — يُفضّل تحويل المحافظة لشركة شحن بديلة'
          : 'أداء تشغيلي مستقر';
      return {
        hubName,
        totalOrders: h.total,
        deliveredCount: h.delivered,
        returnedCount: h.returned,
        deliveryRatePct,
        zeroAttemptReturns: h.zeroAtt,
        zeroAttemptPct,
        stuckReturns: h.stuck,
        burnedFees: round2(h.burned),
        avgPayoutLagDays,
        riskLevel,
        hint
      };
    })
    .sort((a, b) => b.burnedFees - a.burnedFees || b.totalOrders - a.totalOrders);

  // 2. Staff Confirmation Scorecard
  const sheetByOrderId = new Map<string, SheetAuditRow>();
  for (const r of auditResult.sheetRows) {
    if (r.matchedOrder?.id) sheetByOrderId.set(r.matchedOrder.id, r);
  }
  const shortPaidKeys = new Set(auditResult.shortPaid.map(s => s.trackingKey));

  const agentAcc = new Map<
    string,
    { total: number; delivered: number; returned: number; wrongCod: number; burned: number; net: number }
  >();

  for (const o of orders) {
    const linked = sheetByOrderId.get(o.id);
    const agent =
      o.assignedToName ||
      o.confirmationLogs?.find(l => l.userName)?.userName ||
      o.createdBy ||
      o.lockedByName ||
      'غير مسند لموظف';
    const cur = agentAcc.get(agent) || {
      total: 0,
      delivered: 0,
      returned: 0,
      wrongCod: 0,
      burned: 0,
      net: 0
    };
    cur.total += 1;
    const isRet = o.status === 'مرتجع' || o.status === 'ملغي' || linked?.category === 'not_collected_customer';
    const isDel =
      o.status === 'تم_توصيلها' ||
      o.status === 'تم_التوصيل' ||
      o.status === 'تم_التحصيل' ||
      linked?.category === 'matched_ready' ||
      linked?.category === 'collected_untransferred';
    if (isRet) {
      cur.returned += 1;
      cur.burned += linked ? Math.max(0, linked.sheetFeesAmount) : Math.max(0, o.shippingFee || 0);
    } else if (isDel) {
      cur.delivered += 1;
      cur.net += linked ? linked.sheetNetPayout : Math.max(0, (o.totalPrice || o.productPrice || 0) - (o.shippingFee || 0));
    }
    if (linked && shortPaidKeys.has(linked.trackingKey)) {
      cur.wrongCod += 1;
    }
    agentAcc.set(agent, cur);
  }

  const agents: AgentScorecardEntry[] = Array.from(agentAcc.entries())
    .map(([agentName, a]) => {
      const completed = a.delivered + a.returned;
      const returnRatePct = completed > 0 ? Math.round((a.returned / completed) * 1000) / 10 : 0;
      const riskLevel: AgentScorecardEntry['riskLevel'] =
        (completed >= 5 && returnRatePct >= 35) || a.wrongCod >= 3
          ? 'critical'
          : (completed >= 5 && returnRatePct >= 22) || a.wrongCod >= 1
          ? 'watch'
          : 'excellent';
      return {
        agentName,
        totalOrders: a.total,
        deliveredCount: a.delivered,
        returnedCount: a.returned,
        returnRatePct,
        wrongCodErrorsCount: a.wrongCod,
        burnedFees: round2(a.burned),
        collectedNetValue: round2(a.net),
        riskLevel
      };
    })
    .sort((a, b) => b.burnedFees - a.burnedFees || b.totalOrders - a.totalOrders);

  return { hubs, agents };
}

/* -------------------------------------------------------------------------- */
/* #6 Claim Evidence Pack Excel/PDF & Direct WhatsApp Dispatch                */
/* -------------------------------------------------------------------------- */
export function findRelatedEvidenceRows(ticket: CodClaimTicket, auditResult: TwoWayCodAuditResult): SheetAuditRow[] {
  const trk = ticket.trackingKey ? normalizeTrackingCode(ticket.trackingKey) : '';
  const cashout = (ticket.cashoutId || '').trim();
  const direct = auditResult.sheetRows.filter(r => {
    if (trk && r.trackingKey === trk) return true;
    if (cashout && (r.sheetCashoutId || '').trim() === cashout) return true;
    return false;
  });
  if (direct.length > 0) return direct;

  if (ticket.category === 'untransferred_cod') return auditResult.collectedUntransferred.slice(0, 100);
  if (ticket.category === 'fee_overcharge') {
    const keys = new Set(auditResult.feeAnomalies.map(f => f.trackingKey));
    return auditResult.sheetRows.filter(r => keys.has(r.trackingKey)).slice(0, 100);
  }
  if (ticket.category === 'missing_compensation') {
    const keys = new Set(auditResult.missingCompensations.map(m => m.trackingKey));
    return auditResult.sheetRows.filter(r => keys.has(r.trackingKey)).slice(0, 100);
  }
  if (ticket.category === 'stuck_return') {
    const keys = new Set(auditResult.stuckReturns.map(s => s.trackingKey));
    return auditResult.sheetRows.filter(r => keys.has(r.trackingKey)).slice(0, 100);
  }
  return [];
}

export function exportClaimEvidencePackExcel(
  ticket: CodClaimTicket,
  auditResult: TwoWayCodAuditResult,
  storeName: string
): number {
  const evidence = findRelatedEvidenceRows(ticket, auditResult);
  const wb = XLSX.utils.book_new();
  const summaryWs = XLSX.utils.json_to_sheet([
    {
      'رقم التذكرة': ticket.ticketNumber,
      'المتجر': storeName,
      'شركة الشحن': ticket.carrierName,
      'التصنيف': ticket.category,
      'رقم البوليصة': ticket.trackingKey || '-',
      'رقم الدفعة': ticket.cashoutId || '-',
      'المبلغ المطالب به': ticket.amount,
      'تاريخ الفتح': ticket.openedAt.slice(0, 10),
      'العنوان': ticket.title,
      'ملاحظات': ticket.notes || '-'
    }
  ]);
  XLSX.utils.book_append_sheet(wb, summaryWs, 'ملخص المطالبة');

  if (evidence.length > 0) {
    const evWs = XLSX.utils.json_to_sheet(
      evidence.map(r => ({
        'رقم البوليصة': r.trackingKey,
        'العميل': r.customerName || '-',
        'الهاتف': r.phoneRaw || '-',
        'الحالة بالشيت': r.sheetStatus,
        'كود الدفعة': r.sheetCashoutId || '-',
        'COD': r.sheetGrossAmount,
        'المصاريف': r.sheetFeesAmount,
        'الصافي': r.sheetNetPayout,
        'التشخيص': r.reasonSummary || '-'
      }))
    );
    XLSX.utils.book_append_sheet(wb, evWs, 'البوالص والأدلة');
  }

  XLSX.writeFile(wb, `Evidence_${ticket.ticketNumber}.xlsx`);
  return evidence.length;
}

export function printClaimEvidencePackPdf(
  ticket: CodClaimTicket,
  auditResult: TwoWayCodAuditResult,
  storeName: string
): boolean {
  const evidence = findRelatedEvidenceRows(ticket, auditResult).slice(0, 60);
  const rowsHtml = evidence
    .map(
      r => `
      <tr>
        <td>${r.trackingKey}</td>
        <td>${r.customerName || '-'}</td>
        <td>${r.sheetStatus}</td>
        <td>${formatEgp(r.sheetGrossAmount)}</td>
        <td>${formatEgp(r.sheetFeesAmount)}</td>
        <td>${formatEgp(r.sheetNetPayout)}</td>
        <td>${r.reasonSummary || '-'}</td>
      </tr>`
    )
    .join('');

  return printHtmlViaIframe(`
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>حزمة إثبات مطالبة ${ticket.ticketNumber}</title>
        <style>
          body { font-family: Arial, Tahoma, sans-serif; padding: 24px; color: #0f172a; }
          .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 16px; background: #f8fafc; font-size: 12px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #cbd5e1; padding: 6px; text-align: right; }
          th { background: #f1f5f9; }
        </style>
      </head>
      <body>
        <h2 style="margin:0 0 8px;">حزمة إثبات رسمية — تذكرة ${ticket.ticketNumber}</h2>
        <div class="box">
          <div><strong>المتجر:</strong> ${storeName} | <strong>الشركة:</strong> ${ticket.carrierName}</div>
          <div><strong>المبلغ المطالب به:</strong> ${formatEgp(ticket.amount)} | <strong>البوليصة/الدفعة:</strong> ${ticket.trackingKey || ticket.cashoutId || '-'}</div>
          <div><strong>الموضوع:</strong> ${ticket.title}</div>
          ${ticket.notes ? `<div><strong>ملاحظات:</strong> ${ticket.notes}</div>` : ''}
        </div>
        ${
          evidence.length > 0
            ? `<table><thead><tr><th>البوليصة</th><th>العميل</th><th>الحالة</th><th>COD</th><th>المصاريف</th><th>الصافي</th><th>التشخيص</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
            : '<p style="font-size:12px;">لا توجد بوالص تفصيلية مربوطة بهذه التذكرة بالشيت الحالي.</p>'
        }
      </body>
    </html>
  `);
}

export async function dispatchWhatsappClaimMessage(params: {
  phone: string;
  message: string;
  whatsappConfig?: Settings['whatsappConfig'];
}): Promise<{ ok: boolean; error?: string }> {
  const { phone, message, whatsappConfig } = params;
  if (!whatsappConfig?.isActive) {
    return { ok: false, error: 'تكامل واتساب غير مفعّل في إعدادات المتجر.' };
  }
  try {
    const resp = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: phone,
        body: message,
        config: whatsappConfig
      })
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success) {
      return { ok: false, error: json?.error || `فشل الإرسال (HTTP ${resp.status})` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'تعذر الاتصال ببوابة الواتساب' };
  }
}

/* -------------------------------------------------------------------------- */
/* #9 7 / 14-Day COD Cash Flow Forecast ("توقّع السيولة البنكية القادمة")      */
/* -------------------------------------------------------------------------- */
export interface CashFlowDayBucket {
  dayOffset: number;
  dateIso: string;
  dateLabel: string;
  pendingBankCashouts: number;
  collectedUntransferredNet: number;
  weightedInTransitNet: number;
  totalProjectedInflow: number;
}

export interface CodCashFlowForecast {
  avgPayoutLagDays: number;
  historicalDeliveryRate: number;
  total7Days: number;
  total14Days: number;
  confirmedCashoutsPendingBank: number;
  collectedUntransferredPool: number;
  weightedInTransitPool: number;
  days: CashFlowDayBucket[];
}

export function buildCodCashFlowForecast(params: {
  auditResult: TwoWayCodAuditResult;
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>;
  horizonDays?: number;
}): CodCashFlowForecast {
  const { auditResult, bankConfirmedCashouts, horizonDays = 14 } = params;

  const avgLag = Math.min(
    12,
    Math.max(1, Math.round(auditResult.payoutSlaSummary?.avgLagDays || auditResult.totals.avgPayoutLagDays || 3))
  );

  // Historical delivery rate from sheet rows
  let deliveredCount = 0;
  let returnedCount = 0;
  for (const r of auditResult.sheetRows) {
    const st = (r.sheetStatus || '').toLowerCase();
    if (st.includes('return') || st.includes('مرتجع') || st.includes('cancel')) returnedCount += 1;
    else if (r.category !== 'in_transit_sheet') deliveredCount += 1;
  }
  const historicalDeliveryRate =
    deliveredCount + returnedCount >= 5
      ? Math.min(0.95, Math.max(0.45, deliveredCount / (deliveredCount + returnedCount)))
      : 0.78;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const buckets: CashFlowDayBucket[] = Array.from({ length: horizonDays }, (_, i) => {
    const d = new Date(today.getTime() + (i + 1) * 86400000);
    return {
      dayOffset: i + 1,
      dateIso: d.toISOString().slice(0, 10),
      dateLabel: d.toLocaleDateString('ar-EG', { weekday: 'short', month: 'short', day: 'numeric' }),
      pendingBankCashouts: 0,
      collectedUntransferredNet: 0,
      weightedInTransitNet: 0,
      totalProjectedInflow: 0
    };
  });

  // Source 1: Issued cashouts not yet confirmed in bank -> expected in Days 1..2
  let pendingBankTotal = 0;
  for (const c of auditResult.cashoutForensicSummary.cashoutAudits) {
    const isConfirmed = Boolean(bankConfirmedCashouts[c.cashoutId]) || c.bankMatchStatus === 'bank_matched_exact';
    if (!isConfirmed && c.cashoutAmount > 0 && c.bankMatchStatus !== 'bank_rejected_advice') {
      pendingBankTotal += c.cashoutAmount;
      const targetIdx = Math.min(buckets.length - 1, 0);
      buckets[targetIdx].pendingBankCashouts = round2(buckets[targetIdx].pendingBankCashouts + c.cashoutAmount);
    }
  }

  // Source 2: Collected untransferred rows -> projected at collectedDate + avgLag (clamped 1..horizonDays)
  let untransferredPool = 0;
  for (const r of auditResult.collectedUntransferred) {
    const net = Math.max(0, r.sheetNetPayout);
    if (net <= 0) continue;
    untransferredPool += net;
    let offset = avgLag;
    if (r.sheetDeliveredAt || r.sheetDate) {
      const dt = new Date(r.sheetDeliveredAt || r.sheetDate || '');
      if (!Number.isNaN(dt.getTime())) {
        const expectedTransferMs = dt.getTime() + avgLag * 86400000;
        const diffDays = Math.ceil((expectedTransferMs - today.getTime()) / 86400000);
        offset = Math.min(horizonDays, Math.max(1, diffDays));
      }
    }
    const idx = offset - 1;
    buckets[idx].collectedUntransferredNet = round2(buckets[idx].collectedUntransferredNet + net);
  }

  // Source 3: In-transit sheet rows -> weighted by delivery rate, projected at + (2 + avgLag)
  let weightedInTransitPool = 0;
  for (const r of auditResult.inTransitInSheet) {
    const estNet =
      r.sheetNetPayout > 0
        ? r.sheetNetPayout * historicalDeliveryRate
        : Math.max(0, r.sheetGrossAmount - (r.sheetFeesAmount || 65)) * historicalDeliveryRate;
    if (estNet <= 0) continue;
    weightedInTransitPool += estNet;
    const offset = Math.min(horizonDays, Math.max(2, avgLag + 2));
    const idx = offset - 1;
    buckets[idx].weightedInTransitNet = round2(buckets[idx].weightedInTransitNet + estNet);
  }

  for (const b of buckets) {
    b.totalProjectedInflow = round2(
      b.pendingBankCashouts + b.collectedUntransferredNet + b.weightedInTransitNet
    );
  }

  return {
    avgPayoutLagDays: avgLag,
    historicalDeliveryRate: Math.round(historicalDeliveryRate * 1000) / 10,
    total7Days: round2(buckets.slice(0, 7).reduce((s, b) => s + b.totalProjectedInflow, 0)),
    total14Days: round2(buckets.reduce((s, b) => s + b.totalProjectedInflow, 0)),
    confirmedCashoutsPendingBank: round2(pendingBankTotal),
    collectedUntransferredPool: round2(untransferredPool),
    weightedInTransitPool: round2(weightedInTransitPool),
    days: buckets
  };
}

/* -------------------------------------------------------------------------- */
/* #10 Audit Period Lock Guard Helpers                                        */
/* -------------------------------------------------------------------------- */
export function isDateLockedByPeriods(
  dateStr: string | undefined,
  lockedPeriods: CodLockedPeriod[]
): CodLockedPeriod | null {
  if (!dateStr || !lockedPeriods?.length) return null;
  const isoDay = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return null;
  for (const p of lockedPeriods) {
    if (p.fromDate && p.toDate && isoDay >= p.fromDate && isoDay <= p.toDate) {
      return p;
    }
  }
  return null;
}

export function createAuditLogEntry(
  actor: string,
  action: string,
  detail: string,
  targetId?: string
): CodAuditActivityEntry {
  return {
    id: `alog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor: actor || 'المحاسب',
    action,
    detail,
    targetId
  };
}

/* -------------------------------------------------------------------------- */
/* #11 Executive Daily Digest (Telegram / WhatsApp Admin Dispatch)            */
/* -------------------------------------------------------------------------- */
export interface CodRoiSummary {
  compensatedClaimsAmount: number;
  compensatedCreditsAmount: number;
  bankVerifiedAmount: number;
  detectedLeakageAmount: number;
  restoredInventoryValue: number;
  totalProtectedAndRecovered: number;
}

export function computeCodRoiRecovered(params: {
  auditResult: TwoWayCodAuditResult;
  claimTickets: CodClaimTicket[];
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>;
  scannedReturnAwbs?: Record<string, CodScannedReturnRecord>;
}): CodRoiSummary {
  const { auditResult, claimTickets, bankConfirmedCashouts, scannedReturnAwbs = {} } = params;

  const compensatedClaimsAmount = round2(
    claimTickets
      .filter(t => t.status === 'compensated')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0)
  );
  const compensatedCreditsAmount = round2(
    (auditResult.totals.compensatedInCreditsFeeAmount || 0) +
      (auditResult.compensationsSummary.totalCompensatedAmount || 0)
  );
  const bankVerifiedAmount = round2(
    Object.values(bankConfirmedCashouts || {}).reduce((s, c) => s + (Number(c.amount) || 0), 0)
  );
  const detectedLeakageAmount = round2(
    (auditResult.totals.collectedUntransferredAmount || 0) +
      (auditResult.totals.missingCompensationsAmount || 0) +
      (auditResult.totals.uncompensatedRateSizeOverchargeAmount || 0) +
      (auditResult.totals.cashoutShortfallAmount || 0) +
      (auditResult.totals.wrongfulPickupFeeAmount || 0) +
      (auditResult.totals.bankMissingDepositAmount || 0)
  );

  // Value of healed return AWBs
  const rowByKey = new Map<string, SheetAuditRow>();
  for (const r of auditResult.sheetRows) rowByKey.set(r.trackingKey, r);
  let restoredInventoryValue = 0;
  for (const rec of Object.values(scannedReturnAwbs)) {
    if (rec.status === 'healed') {
      const r = rowByKey.get(rec.trackingKey);
      restoredInventoryValue += r ? Math.max(0, r.sheetGrossAmount || r.matchedOrder?.productPrice || 0) : 0;
    }
  }
  restoredInventoryValue = round2(restoredInventoryValue);

  const totalProtectedAndRecovered = round2(
    compensatedClaimsAmount +
      compensatedCreditsAmount +
      detectedLeakageAmount +
      restoredInventoryValue
  );

  return {
    compensatedClaimsAmount,
    compensatedCreditsAmount,
    bankVerifiedAmount,
    detectedLeakageAmount,
    restoredInventoryValue,
    totalProtectedAndRecovered
  };
}

export function buildExecutiveDigestMessage(params: {
  storeName: string;
  auditResult: TwoWayCodAuditResult;
  claimTickets: CodClaimTicket[];
  forecast: CodCashFlowForecast;
  roi: CodRoiSummary;
}): string {
  const { storeName, auditResult, claimTickets, forecast, roi } = params;
  const openClaims = claimTickets.filter(t => t.status !== 'compensated' && t.status !== 'rejected');
  const overdueClaims = openClaims.filter(
    t => (Date.now() - new Date(t.openedAt).getTime()) / 86400000 >= 3
  );

  const activeFeeAnomaliesCount = auditResult.feeAnomalies.filter(
    f => !f.compensatedInCredits || f.netUncompensatedOvercharge > 0.05
  ).length;
  const priceDiscrepancyCount =
    auditResult.shortPaid.length +
    auditResult.internalFraudAlerts.filter(
      f => f.fraudType === 'product_price_anomaly' || f.fraudType === 'cod_downgraded_or_zero'
    ).length;

  return [
    `📊 *ملخص كاشف التحصيلات والمراجعة الآلية اليومي — ${storeName}*`,
    `📅 ${new Date().toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' })}`,
    ``,
    `🚨 *نتائج المقارنة الآلية لفواتير الشحن مع سجلاتنا:*`,
    `• فروق أسعار التحصيل وعجز التوريد (${priceDiscrepancyCount} بوليصة): ${formatEgp(auditResult.totals.cashoutShortfallAmount)}`,
    `• عمولات ومصاريف شحن زائدة (${activeFeeAnomaliesCount} مخالفة): ${formatEgp(auditResult.totals.uncompensatedRateSizeOverchargeAmount + auditResult.totals.wrongfulPickupFeeAmount)}`,
    `• متحصل لم يُحوّل (${auditResult.collectedUntransferred.length} بوليصة): ${formatEgp(auditResult.totals.collectedUntransferredAmount)}`,
    `• نقص/فقد إيداع بنكي: ${formatEgp(auditResult.totals.bankMissingDepositAmount + auditResult.totals.bankShortDepositAmount)}`,
    `• تعويضات مفقودة (${auditResult.missingCompensations.length}): ${formatEgp(auditResult.totals.missingCompensationsAmount)}`,
    `• مرتجعات محتجزة بالفروع (${auditResult.stuckReturns.length}): ${formatEgp(auditResult.totals.stuckReturnsValueAmount)}`,
    ``,
    `🎫 *سجل المطالبات:* ${openClaims.length} مفتوحة (${overdueClaims.length} متأخرة +3 أيام)`,
    `💧 *توقّع السيولة البنكية القادمة (7 أيام):* ${formatEgp(forecast.total7Days)}`,
    `✅ *إجمالي المسترد والفاقد المكتشف (ROI):* ${formatEgp(roi.totalProtectedAndRecovered)}`
  ].join('\n');
}

export async function sendExecutiveCodDigest(params: {
  storeName: string;
  settings: Settings;
  message: string;
}): Promise<{
  sentTelegram: boolean;
  sentWhatsappCount: number;
  copiedFallback: boolean;
  errors: string[];
}> {
  const { settings, message } = params;
  const alertsConfig = settings?.adminAlerts;
  const errors: string[] = [];
  let sentTelegram = false;
  let sentWhatsappCount = 0;

  if (alertsConfig?.telegramEnabled && alertsConfig.telegramBotToken && alertsConfig.telegramChatId) {
    try {
      const resp = await fetch(
        `https://api.telegram.org/bot${alertsConfig.telegramBotToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: alertsConfig.telegramChatId,
            text: message,
            parse_mode: 'Markdown'
          })
        }
      );
      if (resp.ok) sentTelegram = true;
      else errors.push('فشل إرسال تليجرام للإدارة');
    } catch {
      errors.push('تعذر الاتصال بتليجرام');
    }
  }

  if (
    alertsConfig?.whatsappEnabled &&
    alertsConfig.whatsappAdminNumbers?.length &&
    settings?.whatsappConfig?.isActive
  ) {
    for (const phone of alertsConfig.whatsappAdminNumbers) {
      const res = await dispatchWhatsappClaimMessage({
        phone,
        message: message.replace(/\*/g, ''),
        whatsappConfig: settings.whatsappConfig
      });
      if (res.ok) sentWhatsappCount += 1;
      else if (res.error) errors.push(res.error);
    }
  }

  let copiedFallback = false;
  if (!sentTelegram && sentWhatsappCount === 0 && typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(message.replace(/\*/g, ''));
      copiedFallback = true;
    } catch {
      // ignore
    }
  }

  return { sentTelegram, sentWhatsappCount, copiedFallback, errors };
}
