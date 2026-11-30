import {
  CodBankConfirmationRecord,
  CodClaimTicket,
  Order,
  OrderCodAdjustmentRef,
  OrderCodLifecycleStage,
  OrderCodOperationsSnapshot,
  Settings,
  TreasuryAccount,
  Wallet
} from '../types';
import {
  CashoutForensicAuditEntry,
  CompensationSheetEntry,
  SheetAuditRow,
  TransactionCashoutEntry,
  TransactionLedgerRow,
  TwoWayCodAuditResult
} from './codReconciliation';

export interface Order360TimelineEvent {
  id: string;
  stage:
    | 'order_created'
    | 'shipping'
    | 'whatsapp'
    | 'cash_cycle'
    | 'adjustment'
    | 'cashout'
    | 'bank_proof'
    | 'treasury'
    | 'claim'
    | 'merchant_settlement';
  title: string;
  subtitle?: string;
  date?: string;
  amount?: number;
  amountSign?: 'credit' | 'debit' | 'neutral';
  status: 'done' | 'warning' | 'error' | 'pending' | 'info';
  badge?: string;
  reference?: string;
  canPreviewBankProof?: boolean;
  cashoutId?: string;
}

export interface Order360Dossier {
  key: string;
  order: Order | null;
  sheetRow: SheetAuditRow | null;
  cashoutEntry: TransactionCashoutEntry | null;
  forensicCashout: CashoutForensicAuditEntry | null;
  bankConfirmation: CodBankConfirmationRecord | null;
  linkedAdjustments: OrderCodAdjustmentRef[];
  linkedClaims: CodClaimTicket[];
  linkedTreasuryTxs: Array<{
    id: string;
    date: string;
    amount: number;
    type: string;
    accountName?: string;
    note: string;
  }>;
  linkedWalletTxs: Array<{
    id: string;
    date: string;
    amount: number;
    type: string;
    note: string;
  }>;
  waybillNumber: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  carrierName: string;
  cashoutId: string;
  lifecycleStage: OrderCodLifecycleStage;
  lifecycleSteps: Array<{
    id: string;
    label: string;
    done: boolean;
    alert?: boolean;
    active?: boolean;
  }>;
  financials: {
    grossCod: number;
    carrierFees: number;
    netPayout: number;
    adjustmentsTotal: number;
    compensationsTotal: number;
    packingTotal: number;
    pickupTotal: number;
    productCost: number;
    trueNetProfit: number | null;
    netVariance: number;
  };
  bankProof: {
    verified: boolean;
    statusLabel: string;
    sourceType?: string;
    date?: string;
    reference?: string;
    creditorBank?: string;
    fileId?: string;
    fileName?: string;
    pageNumber?: number;
    rejected?: boolean;
    ibanMismatch?: boolean;
  };
  treasuryProof: {
    deposited: boolean;
    txId?: string;
    accountName?: string;
    depositedAt?: string;
  };
  timeline: Order360TimelineEvent[];
}

export interface Order360SearchHit {
  id: string;
  trackingKey: string;
  orderId?: string;
  orderNumber?: string;
  customerName: string;
  customerPhone: string;
  cashoutId?: string;
  amount: number;
  lifecycleStage: OrderCodLifecycleStage;
  sourceLabel: string;
  matchHighlight: string;
}

const round2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

const normKey = (v?: string | null): string =>
  String(v || '')
    .trim()
    .replace(/^#/, '')
    .toUpperCase();

export function getOrderLifecycleBadgeMeta(stage: OrderCodLifecycleStage): {
  label: string;
  shortLabel: string;
  tone: 'emerald' | 'sky' | 'indigo' | 'amber' | 'rose' | 'slate';
} {
  switch (stage) {
    case 'in_treasury':
      return {
        label: 'وصل البنك ومُرحّل للخزينة',
        shortLabel: 'في الخزينة',
        tone: 'emerald'
      };
    case 'bank_confirmed':
      return {
        label: 'وصل البنك (مؤكد)',
        shortLabel: 'وصل البنك',
        tone: 'emerald'
      };
    case 'in_cashout_batch':
      return {
        label: 'صدر في دفعة تحويل (بانتظار البنك)',
        shortLabel: 'في دفعة تحويل',
        tone: 'indigo'
      };
    case 'issue_or_claim':
      return {
        label: 'يوجد فرق / عجز أو مطالبة',
        shortLabel: 'فرق / مطالبة',
        tone: 'rose'
      };
    case 'returned_settled':
      return {
        label: 'مرتجع / تسوية رسوم',
        shortLabel: 'مرتجع مسوّى',
        tone: 'slate'
      };
    default:
      return {
        label: 'في عهدة شركة الشحن',
        shortLabel: 'بعهدة الشحن',
        tone: 'amber'
      };
  }
}

export function extractOrderProductCost(order: Order | null): number {
  if (!order) return 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    const sum = order.items.reduce(
      (acc, it) => acc + (Number(it.cost) || 0) * (Number(it.quantity) || 1),
      0
    );
    if (sum > 0) return round2(sum);
  }
  return round2(Number(order.productCost) || Number(order.merchantItemCost) || 0);
}

function resolveAdjustmentType(category: string): OrderCodAdjustmentRef['type'] {
  const c = (category || '').toLowerCase();
  if (c.includes('compensation') || c.includes('تعويض')) return 'compensation';
  if (c.includes('packing') || c.includes('packaging') || c.includes('تغليف')) return 'packing';
  if (c.includes('pickup') || c.includes('بيك')) return 'pickup';
  if (c.includes('credit') || c.includes('خصم')) return 'credit';
  return 'balance_adjustment';
}

export function buildOrder360Dossier(params: {
  order?: Order | null;
  sheetRow?: SheetAuditRow | null;
  trackingKey?: string;
  auditResult?: TwoWayCodAuditResult | null;
  bankConfirmedCashouts?: Record<string, CodBankConfirmationRecord>;
  claims?: CodClaimTicket[];
  treasury?: { accounts?: TreasuryAccount[]; transactions?: any[] } | null;
  treasuryAccounts?: TreasuryAccount[];
  wallet?: Wallet | null;
  settings?: Settings | null;
}): Order360Dossier {
  const {
    auditResult,
    bankConfirmedCashouts = {},
    claims = [],
    treasury,
    wallet,
    settings
  } = params;

  const treasuryAccounts = params.treasuryAccounts || treasury?.accounts || [];
  let order = params.order || params.sheetRow?.matchedOrder || null;
  let sheetRow = params.sheetRow || null;

  const candidateCodes = new Set<string>();
  const addCode = (val?: string | null) => {
    const n = normKey(val);
    if (n && n !== '-') candidateCodes.add(n);
  };

  addCode(params.trackingKey);
  addCode(sheetRow?.trackingKey);
  addCode(sheetRow?.businessRefKey);
  addCode(order?.waybillNumber);
  addCode(order?.bostaTrackingNumber);
  addCode(order?.turboTrackingNumber);
  addCode(order?.orderNumber);
  addCode(order?.referenceNumber);
  addCode(order?.codOperations?.waybillNumber);

  // If we have auditResult and only an Order or trackingKey, resolve the matching SheetAuditRow
  if (!sheetRow && auditResult && candidateCodes.size > 0) {
    sheetRow =
      auditResult.sheetRows.find(
        r =>
          (order && r.matchedOrder?.id === order.id) ||
          candidateCodes.has(normKey(r.trackingKey)) ||
          candidateCodes.has(normKey(r.businessRefKey))
      ) || null;
    if (sheetRow) {
      addCode(sheetRow.trackingKey);
      addCode(sheetRow.businessRefKey);
      if (!order && sheetRow.matchedOrder) {
        order = sheetRow.matchedOrder;
        addCode(order.orderNumber);
        addCode(order.waybillNumber);
      }
    }
  }

  const snap = order?.codOperations;

  const waybillNumber =
    sheetRow?.trackingKey ||
    order?.bostaTrackingNumber ||
    order?.waybillNumber ||
    order?.turboTrackingNumber ||
    snap?.waybillNumber ||
    params.trackingKey ||
    '';

  const orderNumber =
    order?.orderNumber ||
    sheetRow?.businessRefKey ||
    order?.referenceNumber ||
    '';

  const cashoutId =
    (sheetRow?.sheetCashoutId && sheetRow.sheetCashoutId !== '-' ? sheetRow.sheetCashoutId : '') ||
    snap?.cashoutId ||
    order?.codPayoutBatchId ||
    '';

  const cashoutEntry =
    cashoutId && auditResult
      ? auditResult.transactionsSummary.entries.find(t => t.cashoutId === cashoutId) || null
      : null;

  const forensicCashout =
    cashoutId && auditResult?.cashoutForensicSummary
      ? auditResult.cashoutForensicSummary.cashoutAudits.find(c => c.cashoutId === cashoutId) || null
      : null;

  const bankConfirmation = cashoutId ? bankConfirmedCashouts[cashoutId] || null : null;

  // --- 1. Linked Adjustments (Compensations, Packing, Pickup, Balance Adjustments) ---
  const adjustmentsMap = new Map<string, OrderCodAdjustmentRef>();

  const pushAdj = (adj: OrderCodAdjustmentRef) => {
    const dedupe = `${adj.type}|${adj.date || ''}|${round2(adj.amount)}|${adj.reference || adj.label}`;
    if (!adjustmentsMap.has(dedupe)) {
      adjustmentsMap.set(dedupe, adj);
    }
  };

  if (auditResult) {
    // Compensation audit entries matching this waybill / order
    (auditResult.compensationsSummary?.entries || []).forEach((ce: CompensationSheetEntry) => {
      if (
        (order && ce.matchedOrder?.id === order.id) ||
        candidateCodes.has(normKey(ce.orderId)) ||
        (ce.orderReference && candidateCodes.has(normKey(ce.orderReference))) ||
        candidateCodes.has(normKey(ce.compensationId))
      ) {
        pushAdj({
          id: ce.id,
          type: 'compensation',
          label: `تعويض بوسطة${ce.orderStatusLabel ? ` (${ce.orderStatusLabel})` : ''}`,
          amount: round2(ce.compensationAmount),
          date: ce.compensationDate,
          cashoutId: ce.cashoutId,
          reference: ce.compensationId || ce.orderId
        });
      }
    });

    // Wallet ledger rows matching this waybill / orderRef
    (auditResult.transactionsSummary?.ledgerRows || []).forEach((lr: TransactionLedgerRow) => {
      const refMatch =
        (lr.orderRef && candidateCodes.has(normKey(lr.orderRef))) ||
        (lr.description &&
          Array.from(candidateCodes).some(
            code => code.length >= 6 && lr.description!.toUpperCase().includes(code)
          ));
      if (!refMatch) return;
      const catLow = (lr.category || '').toLowerCase();
      // Skip regular order collection / delivery fees already reflected in Cash Cycle net
      if (
        catLow.includes('cash collection') ||
        catLow.includes('bosta fees') ||
        catLow.includes('cash out')
      ) {
        return;
      }
      pushAdj({
        id: lr.id,
        type: resolveAdjustmentType(lr.category),
        label: lr.categoryAr || lr.category || 'تسوية محفظة',
        amount: round2(lr.amount),
        date: lr.date,
        cashoutId: lr.cashoutId,
        reference: lr.transactionId || lr.orderRef
      });
    });
  } else if (snap?.adjustments && snap.adjustments.length > 0) {
    snap.adjustments.forEach(pushAdj);
  }

  // Also include manual compensation saved directly on Order if not already present
  if (order && Number(order.compensationAmount || 0) > 0 && order.compensationStatus === 'compensated') {
    const hasComp = Array.from(adjustmentsMap.values()).some(a => a.type === 'compensation');
    if (!hasComp) {
      pushAdj({
        id: `ord_comp_${order.id}`,
        type: 'compensation',
        label: 'تعويض مسجّل على الأوردر',
        amount: round2(Number(order.compensationAmount || 0)),
        date: order.compensationDate || order.updatedAt?.slice(0, 10),
        reference: order.orderNumber
      });
    }
  }

  const linkedAdjustments = Array.from(adjustmentsMap.values());
  const compensationsTotal = round2(
    linkedAdjustments
      .filter(a => a.type === 'compensation')
      .reduce((s, a) => s + a.amount, 0)
  );
  const packingTotal = round2(
    linkedAdjustments.filter(a => a.type === 'packing').reduce((s, a) => s + a.amount, 0)
  );
  const pickupTotal = round2(
    linkedAdjustments.filter(a => a.type === 'pickup').reduce((s, a) => s + a.amount, 0)
  );
  const adjustmentsTotal = round2(linkedAdjustments.reduce((s, a) => s + a.amount, 0));

  // --- 2. Linked Claims ---
  const linkedClaims = claims.filter(cl => {
    if (cl.trackingKey && candidateCodes.has(normKey(cl.trackingKey))) {
      return true;
    }
    if (cashoutId && cl.cashoutId && normKey(cl.cashoutId) === normKey(cashoutId)) {
      return true;
    }
    return false;
  });

  // --- 3. Linked Treasury Transactions (Platform Collections Treasury + Store Treasury) ---
  const platformAccounts = settings?.codCloudState?.platformTreasuryAccounts || [];
  const platformTxsRaw = settings?.codCloudState?.platformTreasuryTransactions || [];
  const treasuryTxsRaw: any[] = [
    ...platformTxsRaw.map(ptx => ({
      id: ptx.id,
      date: ptx.date,
      amount: ptx.amount,
      type: ptx.type === 'merchant_payout' ? 'سحب' : 'إيداع',
      toAccountId: ptx.accountId,
      accountName: ptx.accountName,
      reference: ptx.reference || ptx.cashoutId,
      note: ptx.description
    })),
    ...(Array.isArray(treasury?.transactions) ? treasury!.transactions : [])
  ];
  const accountNameById = new Map<string, string>();
  treasuryAccounts.forEach(acc => accountNameById.set(acc.id, acc.name));
  platformAccounts.forEach(acc => accountNameById.set(acc.id, acc.name));

  const targetTreasuryTxId = bankConfirmation?.treasuryTxId || snap?.treasuryTxId || '';
  const linkedTreasuryTxs = treasuryTxsRaw
    .filter(tx => {
      if (!tx) return false;
      if (targetTreasuryTxId && tx.id === targetTreasuryTxId) return true;
      if (order && (tx.orderId === order.id || (tx.orderNumber && normKey(tx.orderNumber) === normKey(order.orderNumber)))) {
        return true;
      }
      const txt = `${tx.note || ''} ${tx.description || ''} ${tx.reference || ''}`.toUpperCase();
      if (cashoutId && cashoutId.length >= 5 && txt.includes(normKey(cashoutId))) return true;
      if (waybillNumber && waybillNumber.length >= 7 && txt.includes(normKey(waybillNumber))) {
        return true;
      }
      return false;
    })
    .slice(0, 12)
    .map(tx => ({
      id: String(tx.id || ''),
      date: String(tx.date || tx.createdAt || '').slice(0, 10),
      amount: round2(Number(tx.amount) || 0),
      type: String(tx.type || 'إيداع'),
      accountName:
        accountNameById.get(tx.toAccountId || tx.accountId) || tx.accountName || undefined,
      note: String(tx.note || tx.description || 'قيد خزينة التحصيلات')
    }));

  // --- 4. Linked Store Wallet Transactions ---
  const walletTxsRaw = Array.isArray(wallet?.transactions) ? wallet!.transactions : [];
  const linkedWalletTxs = walletTxsRaw
    .filter(tx => {
      if (!tx) return false;
      if (order && (tx.orderId === order.id || (tx.orderNumber && normKey(tx.orderNumber) === normKey(order.orderNumber)))) {
        return true;
      }
      const txt = `${tx.note || ''}`.toUpperCase();
      if (waybillNumber && waybillNumber.length >= 7 && txt.includes(normKey(waybillNumber))) {
        return true;
      }
      if (cashoutId && cashoutId.length >= 5 && txt.includes(normKey(cashoutId))) {
        return true;
      }
      return false;
    })
    .slice(0, 12)
    .map(tx => ({
      id: String(tx.id || ''),
      date: String(tx.date || '').slice(0, 10),
      amount: round2(Number(tx.amount) || 0),
      type: String(tx.type || ''),
      note: String(tx.note || 'حركة محفظة')
    }));

  // --- 5. Bank & Treasury Proof Resolution ---
  const bankVerified = Boolean(
    forensicCashout?.bankMatchStatus === 'bank_matched_exact' ||
      bankConfirmation ||
      snap?.bankVerified
  );
  const bankRejected = Boolean(
    forensicCashout?.bankMatchStatus === 'bank_rejected_advice' ||
      snap?.bankStatus === 'bank_rejected_advice'
  );
  const bankMissingOrShort = Boolean(
    forensicCashout?.bankMatchStatus === 'bank_missing_deposit' ||
      forensicCashout?.bankMatchStatus === 'bank_short_deposit'
  );

  const bankProof = {
    verified: bankVerified,
    statusLabel: bankRejected
      ? 'إشعار بنكي مرفوض!'
      : bankMissingOrShort
      ? forensicCashout?.bankMatchStatus === 'bank_short_deposit'
        ? 'وصل البنك ناقصاً'
        : 'لم يظهر بكشف البنك'
      : bankVerified
      ? 'تم التحقق من وصول المبلغ للبنك'
      : cashoutId
      ? 'صدر من شركة الشحن · بانتظار إثبات البنك'
      : 'لم يصدر في دفعة تحويل بعد',
    sourceType: forensicCashout?.bankSourceType || snap?.bankSourceType,
    date:
      forensicCashout?.bankMatchedDate ||
      bankConfirmation?.confirmedAt?.slice(0, 10) ||
      snap?.bankMatchedDate,
    reference:
      forensicCashout?.bankMatchedRef ||
      bankConfirmation?.transactionId ||
      snap?.bankMatchedRef,
    creditorBank: forensicCashout?.bankCreditorBank || snap?.bankCreditorBank,
    fileId: forensicCashout?.bankMatchedFileId || snap?.bankMatchedFileId,
    fileName: forensicCashout?.bankMatchedFileName || snap?.bankMatchedFileName,
    pageNumber: forensicCashout?.bankMatchedPageNumber || snap?.bankMatchedPageNumber,
    rejected: bankRejected,
    ibanMismatch: Boolean(forensicCashout?.bankIbanMismatch)
  };

  const treasuryAccountId = bankConfirmation?.treasuryAccountId || snap?.treasuryAccountId;
  const treasuryDeposited = Boolean(
    targetTreasuryTxId ||
      snap?.treasuryDeposited ||
      linkedTreasuryTxs.some(t => t.type === 'إيداع' || t.type === 'deposit')
  );
  const treasuryProof = {
    deposited: treasuryDeposited,
    txId: targetTreasuryTxId || linkedTreasuryTxs[0]?.id,
    accountName:
      (treasuryAccountId ? accountNameById.get(treasuryAccountId) : undefined) ||
      snap?.treasuryAccountName ||
      linkedTreasuryTxs[0]?.accountName,
    depositedAt:
      bankConfirmation?.confirmedAt?.slice(0, 10) ||
      snap?.treasuryDepositedAt ||
      linkedTreasuryTxs[0]?.date
  };

  // --- 6. Financials & True Net Profit ---
  const grossCod = round2(
    sheetRow
      ? sheetRow.sheetGrossAmount
      : snap?.sheetGrossCod ?? (Number(order?.totalPrice) || Number(order?.productPrice) || 0)
  );
  const carrierFees = round2(
    sheetRow ? sheetRow.sheetFeesAmount : snap?.sheetCarrierFees ?? Number(order?.shippingFee || 0)
  );
  const netPayout = round2(
    sheetRow
      ? sheetRow.sheetNetPayout
      : snap?.sheetNetPayout ?? round2(grossCod - carrierFees)
  );
  const netVariance = round2(sheetRow ? sheetRow.netVariance : snap?.netVariance ?? 0);
  const productCost = extractOrderProductCost(order);

  const hasReturnStatus =
    sheetRow?.category === 'not_collected_customer' ||
    (order &&
      ['مرتجع', 'فشل_التوصيل', 'مرتجع_بعد_الاستلام', 'ملغي'].includes(order.status));

  // If returned, goods return to warehouse (cost isn't lost unless damaged & uncompensated); if delivered, subtract productCost
  const effectiveProductCostForProfit = hasReturnStatus ? 0 : productCost;
  const trueNetProfit =
    sheetRow || snap || order
      ? round2(netPayout + adjustmentsTotal - effectiveProductCostForProfit)
      : null;

  // --- 7. Lifecycle Stage ---
  const hasOpenClaim = linkedClaims.some(
    c => c.status === 'new' || c.status === 'sent' || c.status === 'under_review'
  );
  const isRowDiscrepancy =
    sheetRow?.category === 'short_paid' || sheetRow?.category === 'over_paid';
  const hasFinancialIssue = Boolean(
    hasOpenClaim ||
      bankRejected ||
      bankMissingOrShort ||
      isRowDiscrepancy ||
      sheetRow?.category === 'collected_untransferred' ||
      forensicCashout?.verdict === 'short_cashout_deficit'
  );

  let lifecycleStage: OrderCodLifecycleStage = 'in_carrier_custody';
  if (hasFinancialIssue) {
    lifecycleStage = 'issue_or_claim';
  } else if (treasuryProof.deposited) {
    lifecycleStage = 'in_treasury';
  } else if (bankProof.verified) {
    lifecycleStage = 'bank_confirmed';
  } else if (cashoutId) {
    lifecycleStage = 'in_cashout_batch';
  } else if (hasReturnStatus) {
    lifecycleStage = 'returned_settled';
  }

  const isDelivered = Boolean(
    sheetRow?.sheetDeliveredAt ||
      snap?.deliveredAt ||
      (order && ['تم_توصيلها', 'تم_التوصيل', 'تم_التحصيل', 'مدفوعة'].includes(order.status))
  );

  const lifecycleSteps = [
    {
      id: 'order',
      label: 'الأوردر بالمتجر',
      done: Boolean(order),
      active: !order
    },
    {
      id: 'delivery',
      label: hasReturnStatus ? 'مرتجع شحن' : 'تسليم الشحنة',
      done: isDelivered || Boolean(hasReturnStatus),
      alert: Boolean(hasReturnStatus && compensationsTotal === 0)
    },
    {
      id: 'cycle',
      label: 'دورة التحصيل',
      done: Boolean(sheetRow || snap),
      alert: isRowDiscrepancy
    },
    {
      id: 'cashout',
      label: 'دفعة التحويل',
      done: Boolean(cashoutId),
      alert: forensicCashout?.verdict === 'short_cashout_deficit'
    },
    {
      id: 'bank',
      label: 'وصول البنك',
      done: bankProof.verified,
      alert: bankRejected || bankMissingOrShort
    },
    {
      id: 'treasury',
      label: 'الخزينة',
      done: treasuryProof.deposited
    }
  ];

  // --- 8. Chronological 360° Timeline ---
  const timeline: Order360TimelineEvent[] = [];

  if (order) {
    timeline.push({
      id: `tl_order_${order.id}`,
      stage: 'order_created',
      title: `إنشاء الأوردر #${order.orderNumber || order.id.slice(0, 6)} بالمتجر`,
      subtitle: `${order.customerName || '-'}${order.items?.length ? ` · ${order.items.length} صنف` : ''}${order.shippingCompany ? ` · ${order.shippingCompany}` : ''}`,
      date: String(order.date || order.createdAt || '').slice(0, 10),
      amount: round2(Number(order.totalPrice) || Number(order.productPrice) || 0),
      amountSign: 'neutral',
      status: 'done',
      badge: order.status
    });

    // Shipment timeline events (keep up to 4 most recent carrier checkpoints)
    if (Array.isArray(order.shipmentTimeline) && order.shipmentTimeline.length > 0) {
      order.shipmentTimeline.slice(-4).forEach((ev, idx) => {
        timeline.push({
          id: `tl_ship_${idx}_${ev.eventAt}`,
          stage: 'shipping',
          title: `حركة شحن (${ev.carrier || order!.shippingCompany}): ${ev.externalStatus}`,
          subtitle: ev.reason || (ev.trackingNumber ? `بوليصة ${ev.trackingNumber}` : undefined),
          date: String(ev.eventAt || ev.receivedAt || '').slice(0, 10),
          status: 'info'
        });
      });
    }

    // WhatsApp logs summary
    if (Array.isArray(order.whatsappLogs) && order.whatsappLogs.length > 0) {
      const lastWa = order.whatsappLogs[order.whatsappLogs.length - 1];
      timeline.push({
        id: `tl_wa_${order.id}`,
        stage: 'whatsapp',
        title: `تواصل واتساب مع العميل (${order.whatsappLogs.length} رسالة)`,
        subtitle: (lastWa as any)?.templateName || (lastWa as any)?.message?.slice(0, 80),
        date: String((lastWa as any)?.sentAt || (lastWa as any)?.timestamp || '').slice(0, 10),
        status: 'info'
      });
    }
  }

  if (sheetRow || snap) {
    const statusText = sheetRow?.sheetStatus || snap?.sheetStatus || 'مسجّلة بدورة التحصيل';
    timeline.push({
      id: `tl_cycle_${waybillNumber || orderNumber}`,
      stage: 'cash_cycle',
      title: `تحصيل ومصاريف شركة الشحن (${statusText})`,
      subtitle: `تحصيل COD: ${grossCod.toLocaleString('en-US')} ج.م · مصاريف الشحن: -${carrierFees.toLocaleString('en-US')} ج.م${
        Math.abs(netVariance) > 0.01
          ? ` · فرق عن المتوقع: ${netVariance > 0 ? '+' : ''}${netVariance.toLocaleString('en-US')} ج.م`
          : ''
      }`,
      date: sheetRow?.sheetDeliveredAt || sheetRow?.sheetDate || snap?.deliveredAt,
      amount: netPayout,
      amountSign: netPayout >= 0 ? 'credit' : 'debit',
      status:
        isRowDiscrepancy || sheetRow?.category === 'collected_untransferred'
          ? 'warning'
          : 'done',
      reference: waybillNumber || undefined
    });
  }

  // Linked Adjustments (Compensations, Packing, Pickup, etc.)
  linkedAdjustments.forEach(adj => {
    timeline.push({
      id: `tl_adj_${adj.id}`,
      stage: 'adjustment',
      title: adj.label,
      subtitle: adj.cashoutId ? `مرتبط بدفعة ${adj.cashoutId}` : 'حركة تسوية مرتبطة بنفس البوليصة',
      date: adj.date,
      amount: adj.amount,
      amountSign: adj.amount >= 0 ? 'credit' : 'debit',
      status: adj.amount >= 0 ? 'done' : 'warning',
      reference: adj.reference
    });
  });

  // Cashout Batch
  if (cashoutId) {
    const batchAmount = forensicCashout?.cashoutAmount ?? cashoutEntry?.cashoutAmount ?? snap?.cashoutAmount;
    const batchDate = forensicCashout?.date || cashoutEntry?.date || snap?.cashoutDate;
    timeline.push({
      id: `tl_cashout_${cashoutId}`,
      stage: 'cashout',
      title: `إدراج البوليصة في دفعة التحويل ${cashoutId}`,
      subtitle: batchAmount
        ? `إجمالي الدفعة: ${batchAmount.toLocaleString('en-US')} ج.م${
            forensicCashout?.verdict === 'short_cashout_deficit'
              ? ` · تنبيه: عجز بالدفعة ${Math.abs(forensicCashout.unexplainedVariance).toLocaleString('en-US')} ج.م`
              : ' · الدفعة مطابقة 100%'
          }`
        : 'مشمولة في كشف السحب النقدي',
      date: batchDate,
      amount: netPayout,
      amountSign: netPayout >= 0 ? 'credit' : 'debit',
      status: forensicCashout?.verdict === 'short_cashout_deficit' ? 'error' : 'done',
      reference: cashoutId,
      cashoutId
    });
  }

  // Bank Proof
  if (bankProof.verified || bankProof.rejected || bankMissingOrShort) {
    timeline.push({
      id: `tl_bank_${cashoutId || waybillNumber}`,
      stage: 'bank_proof',
      title: bankProof.statusLabel,
      subtitle: [
        bankProof.creditorBank ? `البنك: ${bankProof.creditorBank}` : '',
        bankProof.reference ? `مرجع: ${bankProof.reference}` : '',
        bankProof.fileName ? `الملف: ${bankProof.fileName}` : ''
      ]
        .filter(Boolean)
        .join(' · '),
      date: bankProof.date,
      status: bankProof.rejected || bankMissingOrShort ? 'error' : 'done',
      reference: bankProof.reference,
      canPreviewBankProof: true,
      cashoutId
    });
  }

  // Treasury Transactions
  if (linkedTreasuryTxs.length > 0) {
    linkedTreasuryTxs.forEach(tx => {
      timeline.push({
        id: `tl_tr_${tx.id}`,
        stage: 'treasury',
        title: `خزينة التحصيلات البنكية (${tx.type})${tx.accountName ? ` — ${tx.accountName}` : ''}`,
        subtitle: tx.note,
        date: tx.date,
        amount: tx.amount,
        amountSign: tx.type === 'سحب' || tx.type === 'withdraw' ? 'debit' : 'credit',
        status: 'done',
        reference: tx.id
      });
    });
  } else if (treasuryProof.deposited) {
    timeline.push({
      id: `tl_tr_snap_${cashoutId || waybillNumber}`,
      stage: 'treasury',
      title: `تم الترحيل إلى خزينة التحصيلات البنكية${treasuryProof.accountName ? ` (${treasuryProof.accountName})` : ''}`,
      subtitle: treasuryProof.txId ? `رقم القيد: ${treasuryProof.txId}` : 'تم اعتماد الإيداع بخزينة التحصيلات',
      date: treasuryProof.depositedAt,
      status: 'done',
      reference: treasuryProof.txId
    });
  }

  // Merchant / Partner Settlement
  if (order && (order.settlementStatus === 'settled' || order.payoutStatus === 'paid' || order.merchantName)) {
    timeline.push({
      id: `tl_merch_${order.id}`,
      stage: 'merchant_settlement',
      title: `حساب الموكل / الشريك (${order.merchantName || 'موكل'})`,
      subtitle:
        order.payoutStatus === 'paid'
          ? `تم صرف مستحقات الموكل${order.payoutReferenceId ? ` · مرجع ${order.payoutReferenceId}` : ''}`
          : order.settlementStatus === 'settled'
          ? `تمت تسوية الأوردر${order.settlementId ? ` · كشف ${order.settlementId}` : ''}`
          : 'قيد الانتظار لتسوية الموكل',
      date: (order.paidOutAt || order.settledAt || '').slice(0, 10) || undefined,
      status: order.payoutStatus === 'paid' || order.settlementStatus === 'settled' ? 'done' : 'pending'
    });
  }

  // Claims
  linkedClaims.forEach(cl => {
    timeline.push({
      id: `tl_claim_${cl.id}`,
      stage: 'claim',
      title: `تذكرة مطالبة: ${cl.title}`,
      subtitle: `الحالة: ${
        cl.status === 'compensated'
          ? 'تم التعويض'
          : cl.status === 'rejected'
          ? 'مرفوضة'
          : cl.status === 'under_review'
          ? 'قيد المراجعة'
          : cl.status === 'sent'
          ? 'تم الإرسال'
          : 'جديدة'
      }${cl.notes ? ` · ${cl.notes}` : ''}`,
      date: cl.openedAt?.slice(0, 10),
      amount: cl.amount,
      amountSign: 'neutral',
      status: cl.status === 'compensated' ? 'done' : cl.status === 'rejected' ? 'info' : 'error',
      reference: cl.ticketNumber || cl.id
    });
  });

  // Store wallet transactions (if not duplicated by treasury)
  linkedWalletTxs.slice(0, 4).forEach(wtx => {
    timeline.push({
      id: `tl_wal_${wtx.id}`,
      stage: 'adjustment',
      title: `حركة محفظة المتجر (${wtx.type || 'قيد'})`,
      subtitle: wtx.note,
      date: wtx.date,
      amount: wtx.amount,
      amountSign: wtx.type === 'سحب' ? 'debit' : 'credit',
      status: 'info',
      reference: wtx.id
    });
  });

  return {
    key: order?.id || waybillNumber || orderNumber || 'unknown',
    order,
    sheetRow,
    cashoutEntry,
    forensicCashout,
    bankConfirmation,
    linkedAdjustments,
    linkedClaims,
    linkedTreasuryTxs,
    linkedWalletTxs,
    waybillNumber,
    orderNumber,
    customerName:
      order?.customerName || sheetRow?.customerName || 'عميل غير مسجّل بالمتجر',
    customerPhone: order?.customerPhone || sheetRow?.phoneRaw || '',
    carrierName:
      sheetRow?.carrierName || order?.shippingCompany || snap?.carrierName || 'بوسطة',
    cashoutId,
    lifecycleStage,
    lifecycleSteps,
    financials: {
      grossCod,
      carrierFees,
      netPayout,
      adjustmentsTotal,
      compensationsTotal,
      packingTotal,
      pickupTotal,
      productCost,
      trueNetProfit,
      netVariance
    },
    bankProof,
    treasuryProof,
    timeline
  };
}

export function buildOrderCodOperationsSnapshot(dossier: Order360Dossier): OrderCodOperationsSnapshot {
  const activeClaim = dossier.linkedClaims.find(
    c => c.status === 'new' || c.status === 'sent' || c.status === 'under_review'
  ) || dossier.linkedClaims[0];

  return {
    lifecycleStage: dossier.lifecycleStage,
    waybillNumber: dossier.waybillNumber || undefined,
    carrierName: dossier.carrierName || undefined,
    sheetStatus: dossier.sheetRow?.sheetStatus || dossier.order?.codOperations?.sheetStatus,
    sheetPaymentStatus:
      dossier.sheetRow?.sheetPaymentStatus || dossier.order?.codOperations?.sheetPaymentStatus,
    deliveredAt: dossier.sheetRow?.sheetDeliveredAt || dossier.order?.codOperations?.deliveredAt,
    matchedBy: dossier.sheetRow?.matchedBy || dossier.order?.codOperations?.matchedBy,
    sheetGrossCod: dossier.financials.grossCod,
    sheetCarrierFees: dossier.financials.carrierFees,
    sheetNetPayout: dossier.financials.netPayout,
    netVariance: dossier.financials.netVariance,
    category: dossier.sheetRow?.category || dossier.order?.codOperations?.category,
    cashoutId: dossier.cashoutId || undefined,
    cashoutDate:
      dossier.forensicCashout?.date ||
      dossier.cashoutEntry?.date ||
      dossier.order?.codOperations?.cashoutDate,
    cashoutAmount:
      dossier.forensicCashout?.cashoutAmount ??
      dossier.cashoutEntry?.cashoutAmount ??
      dossier.order?.codOperations?.cashoutAmount,
    bankVerified: dossier.bankProof.verified,
    bankStatus:
      dossier.forensicCashout?.bankMatchStatus || dossier.order?.codOperations?.bankStatus,
    bankSourceType: dossier.bankProof.sourceType,
    bankMatchedDate: dossier.bankProof.date,
    bankMatchedRef: dossier.bankProof.reference,
    bankCreditorBank: dossier.bankProof.creditorBank,
    bankMatchedFileId: dossier.bankProof.fileId,
    bankMatchedFileName: dossier.bankProof.fileName,
    bankMatchedPageNumber: dossier.bankProof.pageNumber,
    treasuryDeposited: dossier.treasuryProof.deposited,
    treasuryTxId: dossier.treasuryProof.txId,
    treasuryAccountId: dossier.bankConfirmation?.treasuryAccountId,
    treasuryAccountName: dossier.treasuryProof.accountName,
    treasuryDepositedAt: dossier.treasuryProof.depositedAt,
    adjustments: dossier.linkedAdjustments.slice(0, 12),
    adjustmentsTotal: dossier.financials.adjustmentsTotal,
    activeClaimId: activeClaim?.id,
    activeClaimStatus: activeClaim?.status,
    activeClaimAmount: activeClaim?.amount,
    trueNetProfit: dossier.financials.trueNetProfit ?? undefined,
    lastSyncedAt: new Date().toISOString()
  };
}

export function searchOrder360Entities(params: {
  query: string;
  orders: Order[];
  auditResult: TwoWayCodAuditResult | null;
  bankConfirmedCashouts?: Record<string, CodBankConfirmationRecord>;
  claims?: CodClaimTicket[];
  limit?: number;
}): Order360SearchHit[] {
  const q = params.query.trim().toLowerCase();
  if (q.length < 2) return [];
  const limit = params.limit ?? 14;
  const results: Order360SearchHit[] = [];
  const seen = new Set<string>();

  const forensicByCashout = new Map<string, CashoutForensicAuditEntry>();
  params.auditResult?.cashoutForensicSummary?.cashoutAudits.forEach(ca => {
    forensicByCashout.set(ca.cashoutId, ca);
  });

  // 1. Search audit sheetRows first (richest COD + bank linkage)
  if (params.auditResult) {
    for (const row of params.auditResult.sheetRows) {
      if (results.length >= limit) break;
      const hay = [
        row.trackingKey,
        row.businessRefKey,
        row.matchedOrder?.orderNumber,
        row.matchedOrder?.customerName,
        row.customerName,
        row.matchedOrder?.customerPhone,
        row.phoneRaw,
        row.sheetCashoutId
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) continue;

      const dedupeKey = row.matchedOrder?.id || row.trackingKey || row.id;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const fc = row.sheetCashoutId ? forensicByCashout.get(row.sheetCashoutId) : undefined;
      const confirmed = row.sheetCashoutId
        ? params.bankConfirmedCashouts?.[row.sheetCashoutId]
        : undefined;

      let stage: OrderCodLifecycleStage = 'in_carrier_custody';
      if (
        row.category === 'short_paid' ||
        row.category === 'over_paid' ||
        row.category === 'collected_untransferred'
      ) {
        stage = 'issue_or_claim';
      } else if (confirmed?.treasuryTxId) {
        stage = 'in_treasury';
      } else if (fc?.bankMatchStatus === 'bank_matched_exact' || confirmed) {
        stage = 'bank_confirmed';
      } else if (row.sheetCashoutId && row.sheetCashoutId !== '-') {
        stage = 'in_cashout_batch';
      } else if (row.category === 'not_collected_customer') {
        stage = 'returned_settled';
      }

      results.push({
        id: row.id,
        trackingKey: row.trackingKey || row.businessRefKey || '',
        orderId: row.matchedOrder?.id,
        orderNumber: row.matchedOrder?.orderNumber || row.businessRefKey || undefined,
        customerName: row.matchedOrder?.customerName || row.customerName || 'غير مسجّل بالمتجر',
        customerPhone: row.matchedOrder?.customerPhone || row.phoneRaw || '',
        cashoutId: row.sheetCashoutId && row.sheetCashoutId !== '-' ? row.sheetCashoutId : undefined,
        amount: row.sheetNetPayout || row.sheetGrossAmount,
        lifecycleStage: stage,
        sourceLabel: row.matchedOrder ? 'مربوط بالمتجر + الشيت' : 'شيت الشحن فقط',
        matchHighlight: row.sheetCashoutId && row.sheetCashoutId.toLowerCase().includes(q)
          ? `دفعة ${row.sheetCashoutId}`
          : row.trackingKey
          ? `بوليصة ${row.trackingKey}`
          : ''
      });
    }
  }

  // 2. Also search Store Orders that weren't in sheetRows
  for (const ord of params.orders) {
    if (results.length >= limit) break;
    if (seen.has(ord.id)) continue;
    const hay = [
      ord.orderNumber,
      ord.referenceNumber,
      ord.waybillNumber,
      ord.bostaTrackingNumber,
      ord.turboTrackingNumber,
      ord.customerName,
      ord.customerPhone,
      ord.codOperations?.cashoutId,
      ord.codPayoutBatchId
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!hay.includes(q)) continue;
    seen.add(ord.id);

    const trackingKey =
      ord.bostaTrackingNumber || ord.waybillNumber || ord.turboTrackingNumber || ord.orderNumber;

    results.push({
      id: ord.id,
      trackingKey,
      orderId: ord.id,
      orderNumber: ord.orderNumber,
      customerName: ord.customerName || '-',
      customerPhone: ord.customerPhone || '',
      cashoutId: ord.codOperations?.cashoutId || ord.codPayoutBatchId || undefined,
      amount: round2(Number(ord.totalPrice) || Number(ord.productPrice) || 0),
      lifecycleStage: ord.codOperations?.lifecycleStage || 'in_carrier_custody',
      sourceLabel: ord.codOperations ? 'أوردر متجر + سجل مالي' : 'أوردر متجر',
      matchHighlight: ord.orderNumber ? `أوردر #${ord.orderNumber}` : ''
    });
  }

  return results;
}
