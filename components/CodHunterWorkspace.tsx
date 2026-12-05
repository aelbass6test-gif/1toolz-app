import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Barcode,
  BookmarkCheck,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Clock,
  Cloud,
  CreditCard,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Landmark,
  Layers,
  LayoutGrid,
  Link2,
  ListFilter,
  Lock,
  MessageSquare,
  Package,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Power,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Trash2,
  TrendingUp,
  Truck,
  Unlink,
  Upload,
  UserX,
  Wallet,
  X,
  XCircle
} from 'lucide-react';
import {
  CodAuditActivityEntry,
  CodBankConfirmationRecord,
  CodCarrierPresetId,
  CodClaimCategory,
  CodClaimTicket,
  CodCloudState,
  CodLockedPeriod,
  CodPeriodSnapshot,
  CodPlatformTreasuryAccount,
  CodPlatformTreasuryTransaction,
  CodScannedReturnRecord,
  CodSettlementBatch,
  CodSheetAmountMode,
  CodSheetColumnProfile,
  Order,
  OrderCodOperationsSnapshot,
  Settings,
  TreasuryAccount,
  Wallet as StoreWallet
} from '../types';
import {
  autoDetectSheetMapping,
  BankStatementRow,
  BOSTA_PACKAGE_SIZE_META,
  BOSTA_SERVICE_TYPE_META,
  BOSTA_ZONE_META,
  BostaPackageSizeId,
  BostaRateMatrix,
  BostaServiceTypeId,
  BostaZoneId,
  buildWhatsappClaimMessage,
  CashoutForensicAuditEntry,
  ColumnMappingConfig,
  CrossBrandPickupSwapAlert,
  DEFAULT_BOSTA_RATE_MATRIX,
  DEFAULT_ZONE_RATE_CONFIG,
  exportCodClaimWorkbook,
  InternalFraudCategory,
  isCustomerReturnPickupShipmentType,
  isExchangeShipmentType,
  isPickAndChooseShipmentType,
  LinkedCashoutAdjustmentItem,
  normalizeTrackingCode,
  parseExcelOrCsvFiles,
  resolveSheetFlexShipOrderFields,
  runTwoWayCodAudit,
  SheetAuditRow,
  TransactionCashoutEntry,
  UploadedSheetFile,
  UploadedSheetRole,
  ZoneRateConfig
} from '../utils/codReconciliation';
import {
  BankConfirmationRecord,
  clearCodHunterFiles,
  loadCodHunterState,
  saveCodHunterState,
  WalletCostConfig,
  WalletLedgerEntry
} from '../utils/codStorage';
import { CARRIER_PRESETS } from '../utils/codCarrierPresets';
import {
  extractBostaProofPdfUrls,
  fetchBostaProofPdfFromUrl,
  isPdfFile,
  parsePdfBankAdviceFiles
} from '../utils/pdfBankParser';
import {
  isReceiptImageFile,
  parseBankSmsOrEmailText,
  parseReceiptImagesToBankSheets
} from '../utils/receiptBankParser';
import { LiveTrackingCheckResult, runLiveTrackingBatch } from '../utils/codLiveTracking';
import { BlacklistEntry, getStoredBlacklist, saveBlacklistEntry } from '../utils/fraudShield';
import { notificationService } from '../services/notificationService';
import {
  buildCodCashFlowForecast,
  buildExecutiveDigestMessage,
  computeCodRoiRecovered,
  createAuditLogEntry,
  createCodPeriodSnapshot,
  fetchBostaDeliveriesAsUploadedFile,
  isDateLockedByPeriods,
  sendExecutiveCodDigest
} from '../utils/codExecutiveTools';
import CashoutForensicAuditPanel from './CashoutForensicAuditPanel';
import BankReceiptPreviewModal, { BankReceiptPreviewData } from './BankReceiptPreviewModal';
import NetPositionWalletPanel from './NetPositionWalletPanel';
import OrdersLifecycleHub from './OrdersLifecycleHub';
import ClaimsTrackerPanel from './ClaimsTrackerPanel';
import DailyPrioritiesStrip, { DailyPriorityAction } from './DailyPrioritiesStrip';
import ErrorsCenterPanel, {
  collectUnifiedErrors,
  computeDailyAutomatedAuditSummary,
  UnifiedErrorRecord
} from './ErrorsCenterPanel';
import CodScorecardsAndForecastPanel, {
  ExecutiveInsightsSubTab
} from './CodScorecardsAndForecastPanel';
import CodBarcodeReturnModal from './CodBarcodeReturnModal';
import SheetOrderLinkAndImportModal, {
  SheetOrderImportPayload,
  SheetOrderLinkUpdatePayload,
  SheetOrderUpdatePayload
} from './SheetOrderLinkAndImportModal';
import {
  buildOrder360Dossier,
  buildOrderCodOperationsSnapshot,
  getOrderLifecycleBadgeMeta,
  searchOrder360Entities
} from '../utils/orderOperations360';
import { OrderOperationsTimelineView } from './OrderOperationsDossierModal';
import CollectionsTreasuryPanel from './CollectionsTreasuryPanel';

export interface CodHunterWorkspaceProps {
  storeId: string;
  storeName: string;
  orders: Order[];
  settings: Settings;
  treasuryAccounts?: TreasuryAccount[];
  treasuryTransactions?: any[];
  storeWallet?: StoreWallet;
  allowBatchSettlement?: boolean;
  isDark?: boolean;
  showBackToDashboard?: boolean;
  orderDetailBasePath?: string;
  onSaveCarrierProfile?: (profileKey: string, profile: CodSheetColumnProfile, graceDays: number) => void;
  onUpdateGraceDays?: (graceDays: number) => void;
  onSettleBatch?: (params: {
    batchNumber: string;
    notes: string;
    treasuryAccountId: string;
    selectedRows: SheetAuditRow[];
    carrierFilter: string;
    fileNames: string[];
    amountMode: CodSheetAmountMode;
    totalSheetRows: number;
    totalSheetNet: number;
    totalExpectedNet: number;
    totalDiscrepancy: number;
  }) => void;
  onReverseBatch?: (batch: CodSettlementBatch) => void;
  onCreateOrderFromSheet?: (payload: SheetOrderImportPayload) => void;
  onLinkOrderWithSettlement?: (payload: SheetOrderLinkUpdatePayload) => void;
  onUpdateOrderFromSheet?: (payload: SheetOrderUpdatePayload) => void;
  onDeleteOrderFromStore?: (orderId: string) => {
    orderNumber: string;
    removedWalletTxs: number;
    restoredUnits: number;
  } | null | void;
  onBulkSyncSheetStatuses?: (
    items: Array<{
      orderId: string;
      targetStatus: 'مرتجع' | 'تم_توصيلها';
      row: SheetAuditRow;
    }>
  ) => { updatedCount: number; restoredUnits: number; returnFeesCount: number };
  onBulkCreateOrdersFromSheet?: (params: {
    rows: SheetAuditRow[];
    billingMode: 'store_company_fees' | 'carrier_all_inclusive';
    deductInventory: boolean;
  }) => {
    importedCount: number;
    skippedNoMatch: number;
    skippedDuplicate: number;
    totalDeductedUnits: number;
  };
  onOpenOrder?: (order: Order) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
  currentUserName?: string;
  codCloudState?: CodCloudState;
  onUpdateCodCloudState?: (nextState: CodCloudState) => void;
  onDepositBankAdviceToTreasury?: (params: {
    cashoutId: string;
    amount: number;
    treasuryAccountId: string;
    description: string;
    reference?: string;
    bankName?: string;
    beneficiaryName?: string;
    creditorIban?: string;
  }) => { treasuryTxId: string; treasuryAccountId?: string; treasuryAccountName?: string } | null;
  onRecordMerchantWalletPayout?: (params: {
    amount: number;
    accountName: string;
    reference?: string;
    note?: string;
  }) => { walletTxId: string } | null;
  onBlockFraudCustomers?: (entries: BlacklistEntry[]) => number;
  onSyncOrdersCodOperations?: (
    updates: Array<{
      orderId: string;
      waybillNumber?: string;
      codOperations: OrderCodOperationsSnapshot;
      flexShip?: {
        enableFlexShip: boolean;
        flexShipFee: number;
        flexShipCompanyFee: number;
        flexShipFeePaidByCustomer: boolean;
      };
    }>
  ) => number;
}

type AuditTabId =
  | 'net_wallet'
  | 'untransferred'
  | 'cashout_audit'
  | 'claims_tracker'
  | 'executive_insights'
  | 'uncollected'
  | 'discrepancy'
  | 'not_collected'
  | 'missing_comp'
  | 'fee_anomalies'
  | 'fraud_alerts'
  | 'zero_attempt_returns'
  | 'customer_risk'
  | 'exchange_audits'
  | 'stuck_returns'
  | 'online_flex'
  | 'in_transit_sheet'
  | 'overdue'
  | 'matched'
  | 'transactions_ledger'
  | 'compensations'
  | 'pickup_requests'
  | 'bosta_credits'
  | 'duplicate'
  | 'not_found'
  | 'batches';

type AuditGroupId = 'claims' | 'audits' | 'logistics' | 'finance' | 'archive';

const TAB_TO_GROUP: Record<AuditTabId, AuditGroupId> = {
  net_wallet: 'claims',
  untransferred: 'claims',
  cashout_audit: 'claims',
  claims_tracker: 'claims',
  executive_insights: 'finance',
  uncollected: 'claims',
  discrepancy: 'claims',
  missing_comp: 'claims',
  matched: 'claims',
  fee_anomalies: 'audits',
  fraud_alerts: 'audits',
  zero_attempt_returns: 'audits',
  exchange_audits: 'audits',
  customer_risk: 'audits',
  pickup_requests: 'logistics',
  stuck_returns: 'logistics',
  not_collected: 'logistics',
  in_transit_sheet: 'logistics',
  overdue: 'logistics',
  transactions_ledger: 'finance',
  compensations: 'finance',
  bosta_credits: 'finance',
  online_flex: 'finance',
  duplicate: 'archive',
  not_found: 'archive',
  batches: 'archive'
};

const ROLE_LABELS: Record<UploadedSheetRole, string> = {
  cash_cycles: 'Cash Cycles (دورات التحصيل)',
  bosta_orders: 'أوردرات بوسطة / الشحن',
  transactions: 'Transactions (حركة الحساب)',
  compensations: 'جدول التعويضات (Compensations)',
  pickup_requests: 'طلبات البيك أب (Pickup Requests)',
  bosta_credits: 'محفظة رصيد بوسطة (Bosta Credits)',
  warehouse_orders: 'أوردرات المستودع (خارجي)',
  bank_statement: 'كشف حساب البنك / إنستاباي (Bank Statement)'
};

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

const formatDateShort = (iso?: string): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' });
};

const ARABIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9'
};

function normalizeDigitsOnlyText(raw: string): string {
  return raw.replace(/[٠-٩]/g, ch => ARABIC_DIGITS_MAP[ch] ?? ch);
}

/**
 * Parses copied rows from Bosta Points Wallet UI ("قائمة المعاملات" / Customer Care Voucher)
 * Supports multi-line table copies, TSV, CSV, or "txId -> tracking" pairs while ignoring
 * decimal amounts (e.g. 102.60) and timestamps (e.g. 08:02).
 */
function parseBostaCreditsUiPaste(
  rawText: string,
  knownVoucherTxIds?: Set<string>
): Array<{ transactionId: string; trackingNumber: string }> {
  const clean = normalizeDigitsOnlyText(rawText || '').trim();
  if (!clean) return [];

  const resultMap = new Map<string, string>();

  // 1) Fast path: explicit line pairs "2038811 -> 8500877172" or tab/comma/dash separated
  const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    const explicit = line.match(
      /^[^\d]*(\d{6,9})\s*(?:->|=>|:|,|\t|\||-|↔)\s*(\d{8,14})(?!\.\d)/
    );
    if (explicit) {
      const txId = explicit[1];
      const tracking = explicit[2];
      if (txId !== tracking) {
        resultMap.set(txId, tracking);
      }
    }
  }

  // 2) Structured UI block / table scan:
  // Remove decimal currency numbers (e.g. 102.60, 718.20, 555.00-) and HH:MM timestamps
  const sanitized = clean
    .replace(/\d+[.,]\d{1,3}-?/g, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ');

  const tokenRegex = /\b\d{6,14}\b/g;
  const tokens: Array<{ val: string; idx: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(sanitized)) !== null) {
    tokens.push({ val: match[0], idx: match.index });
  }

  for (let i = 0; i < tokens.length; i++) {
    const curr = tokens[i];
    const isKnownTx = knownVoucherTxIds ? knownVoucherTxIds.has(curr.val) : false;
    const looksLikeTxId =
      knownVoucherTxIds && knownVoucherTxIds.size > 0
        ? isKnownTx
        : curr.val.length >= 6 && curr.val.length <= 8;
    if (!looksLikeTxId) continue;
    if (resultMap.has(curr.val)) continue;

    // Look ahead for the closest tracking number (8..14 digits, not another known txId)
    for (let j = i + 1; j < Math.min(i + 5, tokens.length); j++) {
      const candidate = tokens[j];
      if (candidate.idx - curr.idx > 260) break;
      if (knownVoucherTxIds && knownVoucherTxIds.has(candidate.val)) break;
      if (candidate.val === curr.val) continue;
      if (candidate.val.length >= 8 && candidate.val.length <= 14) {
        resultMap.set(curr.val, candidate.val);
        break;
      }
    }
  }

  return Array.from(resultMap.entries()).map(([transactionId, trackingNumber]) => ({
    transactionId,
    trackingNumber
  }));
}

function splitPackageDescriptionItems(rawDesc?: string): string[] {
  const clean = String(rawDesc || '').trim();
  if (!clean) return [];

  const result: string[] = [];
  const lines = clean
    .split(/\n+/)
    .map(l => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Only split between distinct items on Bosta quantity boundaries (e.g. "X 1" or "1 X"),
    // NOT on "+" inside a single product's own accessory title (e.g. "دريل + شاحن + شنطه X 1").
    const tokenRegex = /(?:^|\s)([x×*]\s*\d+|\d+\s*[x×*])(?=\s|$|[+،,])/gi;
    const splitEndIndices: number[] = [];
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(line)) !== null) {
      const token = match[1];
      const matchStart = match.index;
      const tokenStart = matchStart + (match[0].length - token.length);
      const tokenEnd = matchStart + match[0].length;
      const beforeText = line.slice(0, tokenStart).trimEnd();
      const afterText = line.slice(tokenEnd).trimStart();

      // Ignore dimension expressions such as "10 x 20" that have numbers on both sides
      const startsWithX = /^[x×*]/i.test(token);
      if (startsWithX && /\d$/.test(beforeText)) continue;
      const endsWithX = /[x×*]$/i.test(token);
      if (endsWithX && /^\d/.test(afterText)) continue;

      if (afterText.length > 0) {
        splitEndIndices.push(tokenEnd);
      }
    }

    if (splitEndIndices.length === 0) {
      result.push(line);
    } else {
      let cursor = 0;
      for (const endIdx of splitEndIndices) {
        const part = line.slice(cursor, endIdx).replace(/^[+\s،,]+|[+\s،,]+$/g, '').trim();
        if (part) result.push(part);
        cursor = endIdx;
      }
      const tail = line.slice(cursor).replace(/^[+\s،,]+|[+\s،,]+$/g, '').trim();
      if (tail) result.push(tail);
    }
  }

  return result.length > 0 ? result : [clean];
}

function renderFullProductLines(rawDesc?: string, fallbackText?: string) {
  const clean = String(rawDesc || '').trim();
  if (!clean) {
    return fallbackText ? (
      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{fallbackText}</span>
    ) : null;
  }
  const parts = splitPackageDescriptionItems(clean);
  if (parts.length <= 1) {
    return (
      <div className="text-[11.5px] font-bold text-slate-800 dark:text-slate-100 whitespace-normal break-words leading-relaxed">
        {parts[0] || clean}
      </div>
    );
  }
  return (
    <ul className="space-y-1 text-[11.5px] font-bold text-slate-800 dark:text-slate-100 whitespace-normal break-words leading-relaxed">
      {parts.map((part, idx) => (
        <li key={idx} className="flex items-start gap-1.5">
          <span className="text-indigo-500 dark:text-indigo-400 font-black mt-0.5 shrink-0">•</span>
          <span>{part}</span>
        </li>
      ))}
    </ul>
  );
}

function escapePrintHtml(value?: string | number | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function printCrossBrandSwapReport(
  sw: CrossBrandPickupSwapAlert,
  storeName?: string,
  fitSinglePage = false,
  orientation: 'landscape' | 'portrait' = 'landscape'
) {
  const isPaired = sw.kind === 'paired_two_way_swap';
  const isPortrait = orientation === 'portrait';
  const printedAt = new Date().toLocaleString('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });

  const formatProductHtml = (rawDesc?: string) => {
    const clean = String(rawDesc || '').trim();
    if (!clean) return '<span style="color:#64748b;">—</span>';
    const parts = splitPackageDescriptionItems(clean);
    if (parts.length <= 1) {
      return `<div style="font-weight:700;color:#0f172a;line-height:1.45;word-break:break-word;">${escapePrintHtml(parts[0] || clean)}</div>`;
    }
    return `<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px;">
      ${parts
        .map(
          part =>
            `<li style="display:flex;align-items:flex-start;gap:4px;font-weight:700;color:#0f172a;line-height:1.4;word-break:break-word;"><span style="color:#4f46e5;font-weight:900;">•</span><span>${escapePrintHtml(part)}</span></li>`
        )
        .join('')}
    </ul>`;
  };

  const warehouseGroupsMap = new Map<
    string,
    { warehouse: string; contact?: string; expectedTarget: string; count: number }
  >();
  sw.affectedReturnedShipments.forEach(ret => {
    const key = `${ret.routedReturnWarehouse}||${ret.expectedReturnWarehouse}`;
    const existing = warehouseGroupsMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      warehouseGroupsMap.set(key, {
        warehouse: ret.routedReturnWarehouse,
        contact: ret.routedReturnContact,
        expectedTarget: ret.expectedReturnWarehouse,
        count: 1
      });
    }
  });

  const dispatchSummaryHtml = Array.from(warehouseGroupsMap.values())
    .map(
      grp => `
        <div class="dispatch-item">
          <span class="dispatch-count">${grp.count} بوليصة</span>
          <div class="dispatch-text">
            <strong>موجّهة خطأً إلى:</strong> ${escapePrintHtml(grp.warehouse)}
            ${grp.contact ? ` <span class="num-ltr" style="color:#be123c;font-weight:700;">(${escapePrintHtml(grp.contact)})</span>` : ''}
            <span style="margin:0 6px;color:#64748b;font-weight:800;">←</span>
            <strong style="color:#047857;">تُسلَّم إلى:</strong> <span style="color:#047857;font-weight:800;">${escapePrintHtml(grp.expectedTarget)}</span>
          </div>
        </div>
      `
    )
    .join('');

  const rowsHtml =
    sw.affectedReturnedShipments.length === 0
      ? `<tr><td colspan="8" style="text-align:center;padding:24px;color:#64748b;font-weight:700;">لا توجد بوالص مرتجعة مسجلة في هذا البيك أب حتى الآن</td></tr>`
      : sw.affectedReturnedShipments
          .map(
            (ret, idx) => `
            <tr>
              <td style="text-align:center;font-weight:700;color:#64748b;"><span class="num-ltr">${idx + 1}</span></td>
              <td style="font-weight:900;color:#0f172a;"><span class="num-ltr">${escapePrintHtml(ret.trackingKey)}</span></td>
              <td style="font-weight:800;color:#4338ca;">${escapePrintHtml(ret.actualBrandName)}</td>
              <td>
                <div style="font-weight:800;color:#0f172a;">${escapePrintHtml(ret.customerName || '—')}</div>
                ${ret.dropoffCity ? `<div style="font-size:0.9em;color:#64748b;margin-top:2px;">${escapePrintHtml(ret.dropoffCity)}</div>` : ''}
              </td>
              <td>${formatProductHtml(ret.packageDescription)}</td>
              <td>
                <span class="state-chip ${ret.isAlreadyReturnedToOrigin ? 'state-rose' : 'state-amber'}">
                  ${escapePrintHtml(ret.deliveryState)}
                </span>
                ${ret.currentHub ? `<div style="font-size:0.9em;color:#64748b;margin-top:2px;">${escapePrintHtml(ret.currentHub)}</div>` : ''}
              </td>
              <td class="wrong-cell">
                <div style="font-weight:800;color:#9f1239;line-height:1.35;">${escapePrintHtml(ret.routedReturnWarehouse)}</div>
                ${ret.routedReturnContact ? `<div style="margin-top:2px;"><span class="num-ltr" style="font-size:0.92em;font-weight:700;color:#be123c;">${escapePrintHtml(ret.routedReturnContact)}</span></div>` : ''}
              </td>
              <td class="right-cell">
                <div style="font-weight:800;color:#065f46;line-height:1.35;">${escapePrintHtml(ret.expectedReturnWarehouse)}</div>
                ${ret.expectedReturnContact ? `<div style="margin-top:2px;"><span class="num-ltr" style="font-size:0.92em;font-weight:700;color:#047857;">${escapePrintHtml(ret.expectedReturnContact)}</span></div>` : ''}
              </td>
            </tr>
          `
          )
          .join('');

  const pickupsHtml = isPaired
    ? `
      <div class="pickup-grid">
        <div class="pickup-card pickup-a">
          <div class="pickup-head">
            <span style="font-weight:900;font-size:1.12em;color:#0f172a;">بيك أب <span class="num-ltr">#${escapePrintHtml(sw.pickupId)}</span></span>
            <span class="count-chip">سحب <span class="num-ltr">${sw.pickedUpCount}</span> / مؤكد <span class="num-ltr">${sw.confirmedCount ?? '—'}</span></span>
          </div>
          <div class="pickup-line">
            <strong>عنوان المخزن المسجل:</strong> ${escapePrintHtml(sw.warehouseAddress)}
            ${sw.warehouseContact ? ` (<span class="num-ltr">${escapePrintHtml(sw.warehouseContact)}</span>)` : ''}
            · <strong style="color:#4338ca;">مخزن ${escapePrintHtml(sw.warehouseHomeBrand)}</strong>
          </div>
          <div class="pickup-alert">
            البوالص المسحوبة تخص «${escapePrintHtml(sw.actualShipmentsBrand)}» (عينة: <span class="num-ltr">${escapePrintHtml(sw.sampleTrackingNumber || '—')}</span>) — أي مرتجع منها سيعود خطأً إلى مخزن «${escapePrintHtml(sw.warehouseHomeBrand)}»
          </div>
        </div>

        <div class="pickup-card pickup-b">
          <div class="pickup-head">
            <span style="font-weight:900;font-size:1.12em;color:#0f172a;">بيك أب <span class="num-ltr">#${escapePrintHtml(sw.partnerPickupId)}</span></span>
            <span class="count-chip">سحب <span class="num-ltr">${sw.partnerPickedUpCount ?? 0}</span> / مؤكد <span class="num-ltr">${sw.partnerConfirmedCount ?? '—'}</span></span>
          </div>
          <div class="pickup-line">
            <strong>عنوان المخزن المسجل:</strong> ${escapePrintHtml(sw.partnerWarehouseAddress)}
            ${sw.partnerWarehouseContact ? ` (<span class="num-ltr">${escapePrintHtml(sw.partnerWarehouseContact)}</span>)` : ''}
            · <strong style="color:#4338ca;">مخزن ${escapePrintHtml(sw.partnerWarehouseHomeBrand)}</strong>
          </div>
          <div class="pickup-alert">
            البوالص المسحوبة تخص «${escapePrintHtml(sw.partnerActualShipmentsBrand)}» (عينة: <span class="num-ltr">${escapePrintHtml(sw.partnerSampleTrackingNumber || '—')}</span>) — أي مرتجع منها سيعود خطأً إلى مخزن «${escapePrintHtml(sw.partnerWarehouseHomeBrand)}»
          </div>
        </div>
      </div>
    `
    : `<div class="single-alert">${escapePrintHtml(sw.reasonSummary)}</div>`;

  const html = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8" />
  <title>تقرير تبديل المرتجعات بين المخازن - ${escapePrintHtml(sw.date)}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap');
    @page { size: A4 ${orientation}; margin: ${fitSinglePage ? '6mm' : '10mm'}; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
      direction: rtl;
      background: #ffffff;
      color: #0f172a;
      font-size: ${fitSinglePage ? (isPortrait ? '9.2px' : '10px') : isPortrait ? '10.2px' : '11px'};
      line-height: ${fitSinglePage ? '1.32' : '1.45'};
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #print-sheet-root {
      width: 100%;
    }
    .num-ltr {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      direction: ltr;
      unicode-bidi: isolate;
      display: inline-block;
    }
    .top-banner {
      background: linear-gradient(135deg, #1e1b4b 0%, #312e81 55%, #0f172a 100%);
      color: #ffffff;
      padding: ${fitSinglePage ? '9px 13px' : '14px 18px'};
      border-radius: 9px;
      display: flex;
      flex-wrap: ${isPortrait ? 'wrap' : 'nowrap'};
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: ${fitSinglePage ? '7px' : '11px'};
    }
    .top-title { font-size: ${fitSinglePage ? '15px' : '17px'}; font-weight: 900; margin-bottom: 2px; }
    .top-sub { font-size: ${fitSinglePage ? '10px' : '11px'}; color: #c7d2fe; font-weight: 600; }
    .verify-badge {
      background: rgba(16, 185, 129, 0.16);
      border: 1px solid rgba(52, 211, 153, 0.55);
      color: #a7f3d0;
      padding: ${fitSinglePage ? '5px 10px' : '7px 12px'};
      border-radius: 7px;
      font-size: ${fitSinglePage ? '10px' : '11px'};
      font-weight: 800;
      white-space: nowrap;
    }
    .meta-strip {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: ${fitSinglePage ? '6px 12px' : '8px 14px'};
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      margin-bottom: ${fitSinglePage ? '7px' : '11px'};
      font-size: ${fitSinglePage ? '10px' : '11px'};
      font-weight: 700;
      color: #334155;
    }
    .pickup-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: ${fitSinglePage ? '8px' : '10px'};
      margin-bottom: ${fitSinglePage ? '7px' : '11px'};
    }
    .pickup-card {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: ${fitSinglePage ? '7px 10px' : '10px 13px'};
      background: #ffffff;
      border-top: 3px solid #4f46e5;
    }
    .pickup-card.pickup-b { border-top-color: #e11d48; }
    .pickup-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: ${fitSinglePage ? '4px' : '6px'};
      padding-bottom: ${fitSinglePage ? '3px' : '5px'};
      border-bottom: 1px solid #e2e8f0;
    }
    .count-chip {
      background: #ffe4e6;
      color: #be123c;
      font-weight: 800;
      font-size: ${fitSinglePage ? '9.5px' : '10px'};
      padding: 2px 8px;
      border-radius: 5px;
      white-space: nowrap;
    }
    .pickup-line { color: #334155; margin-bottom: ${fitSinglePage ? '4px' : '5px'}; font-size: ${fitSinglePage ? '9.8px' : '10.5px'}; }
    .pickup-alert {
      background: #fff1f2;
      border: 1px solid #fecdd3;
      color: #9f1239;
      font-weight: 700;
      font-size: ${fitSinglePage ? '9.6px' : '10.5px'};
      padding: ${fitSinglePage ? '4px 7px' : '5px 8px'};
      border-radius: 6px;
    }
    .single-alert {
      background: #fffbeb;
      border: 1px solid #fde68a;
      color: #92400e;
      font-weight: 700;
      padding: ${fitSinglePage ? '7px 10px' : '10px 14px'};
      border-radius: 8px;
      margin-bottom: ${fitSinglePage ? '7px' : '11px'};
    }
    table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      border: 1px solid #cbd5e1;
      margin-bottom: ${fitSinglePage ? '7px' : '11px'};
    }
    thead { display: table-header-group; }
    th {
      background: #1e293b;
      color: #ffffff;
      padding: ${fitSinglePage ? '6px 6px' : '8px 8px'};
      text-align: right;
      font-size: ${fitSinglePage ? '9.8px' : '10.5px'};
      font-weight: 800;
      border: 1px solid #334155;
      vertical-align: middle;
    }
    td {
      display: table-cell;
      padding: ${fitSinglePage ? '4px 6px' : '7px 8px'};
      border: 1px solid #e2e8f0;
      vertical-align: top;
      font-size: ${fitSinglePage ? '9.6px' : '10.5px'};
      word-wrap: break-word;
      overflow-wrap: break-word;
    }
    tr { break-inside: avoid; page-break-inside: avoid; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    .wrong-cell { background: #fff1f2 !important; }
    .right-cell { background: #ecfdf5 !important; }
    .state-chip {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: ${fitSinglePage ? '9px' : '9.8px'};
      font-weight: 800;
      white-space: nowrap;
    }
    .state-rose { background: #ffe4e6; color: #be123c; }
    .state-amber { background: #fef3c7; color: #92400e; }
    .dispatch-box {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: ${fitSinglePage ? '6px 10px' : '9px 14px'};
      margin-bottom: ${fitSinglePage ? '6px' : '9px'};
    }
    .dispatch-title {
      font-size: ${fitSinglePage ? '10px' : '11px'};
      font-weight: 900;
      color: #1e293b;
      margin-bottom: ${fitSinglePage ? '3px' : '5px'};
    }
    .dispatch-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: ${fitSinglePage ? '2px 0' : '3px 0'};
      font-size: ${fitSinglePage ? '9.8px' : '10.5px'};
    }
    .dispatch-count {
      background: #4f46e5;
      color: #ffffff;
      font-weight: 800;
      font-size: ${fitSinglePage ? '9.2px' : '10px'};
      padding: 2px 8px;
      border-radius: 5px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: ${fitSinglePage ? '5px' : '7px'};
      border-top: 2px solid #e2e8f0;
      font-size: ${fitSinglePage ? '9.5px' : '10.5px'};
      color: #475569;
      font-weight: 700;
    }
  </style>
</head>
<body>
<div id="print-sheet-root">
  <div class="top-banner">
    <div>
      <div class="top-title">${isPaired ? 'تقرير تبديل مرتجعات متبادل بين مخزنين' : 'تقرير تداخل براند أو مخزن عند البيك أب'}</div>
      <div class="top-sub">
        ${storeName ? `${escapePrintHtml(storeName)} · ` : ''}توجيه رسمي للمخازن لتسليم واستلام البوالص المتبادلة
      </div>
    </div>
    <div class="verify-badge">
      ✓ تم الفحص والمطابقة آلياً بنظام منصة عبده ميديا بدون تدخل بشري
    </div>
  </div>

  <div class="meta-strip">
    <div>
      التاريخ: <span class="num-ltr">${escapePrintHtml(sw.date)}</span>
      &nbsp;|&nbsp;
      رقم البيك أب: ${
        sw.partnerPickupId
          ? `<span class="num-ltr">#${escapePrintHtml(sw.pickupId)}</span> ↔ <span class="num-ltr">#${escapePrintHtml(sw.partnerPickupId)}</span>`
          : `<span class="num-ltr">#${escapePrintHtml(sw.pickupId)}</span>`
      }
      &nbsp;|&nbsp;
      إجمالي الشحنات المسحوبة: <span class="num-ltr">${sw.affectedTotalShipmentsCount}</span>
      &nbsp;|&nbsp;
      المرتجعات المتأثرة: <span class="num-ltr" style="color:#be123c;font-weight:800;">${sw.affectedReturnedShipments.length}</span>
    </div>
    <div>تاريخ الطباعة: <span class="num-ltr">${escapePrintHtml(printedAt)}</span></div>
  </div>

  ${pickupsHtml}

  <table>
    <colgroup>
      ${
        isPortrait
          ? `<col style="width: 3.5%;" />
      <col style="width: 11%;" />
      <col style="width: 10%;" />
      <col style="width: 12.5%;" />
      <col style="width: 21%;" />
      <col style="width: 12%;" />
      <col style="width: 15%;" />
      <col style="width: 15%;" />`
          : `<col style="width: 3%;" />
      <col style="width: 9%;" />
      <col style="width: 9%;" />
      <col style="width: 12%;" />
      <col style="width: 23%;" />
      <col style="width: 12%;" />
      <col style="width: 16%;" />
      <col style="width: 16%;" />`
      }
    </colgroup>
    <thead>
      <tr>
        <th style="text-align:center;">#</th>
        <th>رقم البوليصة</th>
        <th>البراند الفعلي</th>
        <th>العميل والمحافظة</th>
        <th>المنتجات بالكامل</th>
        <th>الحالة في الشحن</th>
        <th style="background:#9f1239;border-color:#be123c;">رجعت خطأ لمخزن</th>
        <th style="background:#065f46;border-color:#047857;">المفروض ترجع لمخزن</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  ${
    dispatchSummaryHtml
      ? `<div class="dispatch-box">
          <div class="dispatch-title">ملخص التوجيه والتسليم المتبادل للمخازن:</div>
          ${dispatchSummaryHtml}
        </div>`
      : ''
  }

  <div class="footer">
    <span>تم الفحص والمطابقة آلياً بنظام منصة عبده ميديا بدون تدخل بشري</span>
    <span>إجمالي البوالص بالتقرير: <span class="num-ltr">${sw.affectedReturnedShipments.length}</span> بوليصة</span>
  </div>
</div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = isPortrait ? '746px' : '1076px';
  iframe.style.height = isPortrait ? '1076px' : '760px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();

    const triggerPrint = () => {
      if (fitSinglePage) {
        const rootEl = doc.getElementById('print-sheet-root');
        if (rootEl) {
          const contentW = Math.max(1, rootEl.scrollWidth);
          const contentH = Math.max(1, rootEl.scrollHeight);
          // A4 at 6mm margins: landscape ~1077x748px, portrait ~748x1077px at 96dpi
          const maxW = isPortrait ? 742 : 1072;
          const maxH = isPortrait ? 1038 : 718;
          const scale = Math.max(0.45, Math.min(1, maxW / contentW, maxH / contentH));
          if (scale < 0.995) {
            const rootStyle = rootEl.style;
            const hasZoomSupport =
              typeof (rootStyle as unknown as Record<string, unknown>).zoom === 'string';
            if (hasZoomSupport) {
              rootStyle.setProperty('zoom', scale.toFixed(4));
            } else {
              rootStyle.setProperty('transform-origin', 'top right');
              rootStyle.setProperty('transform', `scale(${scale.toFixed(4)})`);
            }
          }
          doc.documentElement.style.overflow = 'hidden';
          doc.body.style.overflow = 'hidden';
        }
      }
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 2500);
      }, 90);
    };

    const fontsReady = (doc as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
    if (fontsReady) {
      Promise.race([fontsReady, new Promise(res => setTimeout(res, 750))]).then(() => {
        setTimeout(triggerPrint, 80);
      });
    } else {
      setTimeout(triggerPrint, 550);
    }
  }
}

export default function CodHunterWorkspace({
  storeId,
  storeName,
  orders,
  settings,
  treasuryAccounts = [],
  treasuryTransactions = [],
  storeWallet,
  allowBatchSettlement = true,
  isDark = false,
  showBackToDashboard = true,
  orderDetailBasePath,
  onSaveCarrierProfile,
  onUpdateGraceDays,
  onSettleBatch,
  onReverseBatch,
  onCreateOrderFromSheet,
  onLinkOrderWithSettlement,
  onUpdateOrderFromSheet,
  onDeleteOrderFromStore,
  onBulkSyncSheetStatuses,
  onBulkCreateOrdersFromSheet,
  onOpenOrder,
  onNotify,
  currentUserName,
  codCloudState,
  onUpdateCodCloudState,
  onDepositBankAdviceToTreasury,
  onRecordMerchantWalletPayout,
  onBlockFraudCustomers,
  onSyncOrdersCodOperations
}: CodHunterWorkspaceProps) {
  const savedProfiles = settings?.codCarrierColumnProfiles || {};
  const savedBatches = useMemo(
    () =>
      [...(settings?.codReconciliationBatches || [])].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [settings?.codReconciliationBatches]
  );

  // Upload & files state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedSheetFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);

  // ON / OFF Toggle Switch: match against live store orders vs uploaded sheets only
  const [matchWithStoreOrders, setMatchWithStoreOrders] = useState<boolean>(true);
  // Radar #5 ON / OFF Toggle Switch + Comparison Source (Unified Inventory / Hybrid / Sheet Median)
  const [enableProductPriceAudit, setEnableProductPriceAudit] = useState<boolean>(true);
  const [productPriceAuditSource, setProductPriceAuditSource] = useState<
    'hybrid' | 'inventory_only' | 'sheet_median'
  >('hybrid');

  // Configuration & mapping state
  const [carrierFilter, setCarrierFilter] = useState<string>('all');
  const [sheetBrandFilter, setSheetBrandFilter] = useState<string>('all');
  const [graceDays, setGraceDays] = useState<number>(settings?.codExpectedPayoutGraceDays ?? 5);
  const [toleranceEgp, setToleranceEgp] = useState<number>(2);
  const [maxExpectedShippingFee, setMaxExpectedShippingFee] = useState<number>(110);
  const [zoneRates, setZoneRates] = useState<ZoneRateConfig>(DEFAULT_ZONE_RATE_CONFIG);
  const [activeRatePlanZone, setActiveRatePlanZone] = useState<BostaZoneId>('cairo_giza');
  const [showMappingDrawer, setShowMappingDrawer] = useState(false);
  const [showUploadConfigPanel, setShowUploadConfigPanel] = useState(false);
  const [showAdvancedControls, setShowAdvancedControls] = useState(false);
  const [railSearchQuery, setRailSearchQuery] = useState('');
  const [showLifecycleDeck, setShowLifecycleDeck] = useState(false);
  const [showBankCashoutsPanel, setShowBankCashoutsPanel] = useState(false);
  const [tabViewMode, setTabViewMode] = useState<'grouped' | 'alerts_all'>('grouped');
  const [isAuditRailOpen, setIsAuditRailOpen] = useState(true);
  const [railOnlyActive, setRailOnlyActive] = useState(false);
  const [showRateMatrixPanel, setShowRateMatrixPanel] = useState(false);

  const [mapping, setMapping] = useState<ColumnMappingConfig>({
    amountMode: 'gross_and_fees',
    trackingCol: '',
    netAmountCol: '',
    grossAmountCol: '',
    feesAmountCol: '',
    codFeeCol: '',
    statusCol: '',
    phoneCol: '',
    dateCol: '',
    paymentStatusCol: '',
    cashoutIdCol: '',
    deliveredAtCol: '',
    businessRefCol: ''
  });

  // Primary workspace view: Main Orders Screen, Unified Errors Center, Collections Treasury, or Full Audit/Wallet mode
  const [workspaceView, setWorkspaceView] = useState<
    'orders_hub' | 'errors_center' | 'collections_treasury' | 'audit'
  >('orders_hub');
  const [linkOrImportRow, setLinkOrImportRow] = useState<SheetAuditRow | null>(null);
  const [linkModalInitialMode, setLinkModalInitialMode] = useState<'create' | 'link' | 'edit' | undefined>(
    undefined
  );
  const [confirmDeleteWaybillOrderId, setConfirmDeleteWaybillOrderId] = useState<string | null>(null);
  // Audit workspace navigation & filters
  const [activeTab, setActiveTab] = useState<AuditTabId>('untransferred');
  const [searchQuery, setSearchQuery] = useState('');
  const [delayFilterDays, setDelayFilterDays] = useState<'all' | '3' | '7' | '14'>('all');
  const [fraudTypeFilter, setFraudTypeFilter] = useState<'all' | InternalFraudCategory>('all');
  const [feeAnomalyFilter, setFeeAnomalyFilter] = useState<
    | 'all'
    | 'rate_size'
    | 'returned_insurance'
    | 'untouched_opening'
    | 'forbidden_open_fee'
    | 'zero_cod_delivered'
  >('all');
  const [returnWarehouseFilter, setReturnWarehouseFilter] = useState<
    'all' | 'returned_to_merchant' | 'not_returned_yet' | 'stock_mismatch'
  >('all');
  const [showSlaDelayedTable, setShowSlaDelayedTable] = useState(false);
  const [showDeliverySlaTable, setShowDeliverySlaTable] = useState(false);
  const [collapsedSwapIds, setCollapsedSwapIds] = useState<Set<string>>(new Set());
  const [copiedSwapTrackingKey, setCopiedSwapTrackingKey] = useState<string | null>(null);
  const [swapPrintOrientation, setSwapPrintOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [swapPrintSinglePage, setSwapPrintSinglePage] = useState<boolean>(true);
  const [txCategoryFilter, setTxCategoryFilter] = useState<
    'all' | 'cashout_fees' | 'compensations' | 'packing_pickup' | 'cycles'
  >('all');
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());

  // Modals & action states
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [batchNumberInput, setBatchNumberInput] = useState('');
  const [selectedTreasuryId, setSelectedTreasuryId] = useState<string>('');
  const [batchNotes, setBatchNotes] = useState('');
  const [isSettling, setIsSettling] = useState(false);
  const [batchToReverse, setBatchToReverse] = useState<CodSettlementBatch | null>(null);
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false);

  // Manual row-to-order linking & unlinked Transactions cashout assignment & Bank confirm checklist
  const [manualMatches, setManualMatches] = useState<Record<string, string>>({});
  const [manualCreditTrackingMap, setManualCreditTrackingMap] = useState<Record<string, string>>({});
  const [showCreditsPasteBox, setShowCreditsPasteBox] = useState(false);
  const [creditsPasteText, setCreditsPasteText] = useState('');
  const [editingCreditTxId, setEditingCreditTxId] = useState<string | null>(null);
  const [editingCreditTrackingInput, setEditingCreditTrackingInput] = useState('');
  const [bankConfirmedCashouts, setBankConfirmedCashouts] = useState<
    Record<string, BankConfirmationRecord>
  >({});
  const [manualBankMatches, setManualBankMatches] = useState<Record<string, string>>({});
  const [activeCarrierPreset, setActiveCarrierPreset] = useState<CodCarrierPresetId>('auto');
  const [expectedCreditorIban, setExpectedCreditorIban] = useState<string>('');
  const [claimTickets, setClaimTickets] = useState<CodClaimTicket[]>([]);
  const [periodSnapshots, setPeriodSnapshots] = useState<CodPeriodSnapshot[]>([]);
  const [lockedPeriods, setLockedPeriods] = useState<CodLockedPeriod[]>([]);
  const [auditLog, setAuditLog] = useState<CodAuditActivityEntry[]>([]);
  const [scannedReturnAwbs, setScannedReturnAwbs] = useState<Record<string, CodScannedReturnRecord>>({});
  const [platformTreasuryAccounts, setPlatformTreasuryAccounts] = useState<
    CodPlatformTreasuryAccount[]
  >([]);
  const [platformTreasuryTransactions, setPlatformTreasuryTransactions] = useState<
    CodPlatformTreasuryTransaction[]
  >([]);
  const platformTreasuryAccountsRef = useRef<CodPlatformTreasuryAccount[]>([]);
  platformTreasuryAccountsRef.current = platformTreasuryAccounts;
  const platformTreasuryTransactionsRef = useRef<CodPlatformTreasuryTransaction[]>([]);
  platformTreasuryTransactionsRef.current = platformTreasuryTransactions;
  const [executiveSubTab, setExecutiveSubTab] = useState<ExecutiveInsightsSubTab>('forecast');
  const [isFetchingCarrierApi, setIsFetchingCarrierApi] = useState(false);
  const [isSendingDigest, setIsSendingDigest] = useState(false);
  const [showBarcodeReturnModal, setShowBarcodeReturnModal] = useState(false);
  const [fraudBlacklistVersion, setFraudBlacklistVersion] = useState(0);
  const notifiedBankAlertsRef = useRef<Set<string>>(new Set());
  const autoLinkedSuggestionRowIdsRef = useRef<Set<string>>(new Set());
  const autoDepositedIdsRef = useRef<Set<string>>(new Set());
  const bankConfirmedCashoutsRef = useRef<Record<string, BankConfirmationRecord>>({});
  bankConfirmedCashoutsRef.current = bankConfirmedCashouts;
  const readAutoDepositEnabled = (sid: string): boolean => {
    try {
      return window.localStorage.getItem(`cod_auto_deposit_pref_v2_${sid}`) !== 'off';
    } catch {
      return true;
    }
  };
  const [autoDepositOnBankMatch, setAutoDepositOnBankMatch] = useState<boolean>(() =>
    readAutoDepositEnabled(storeId)
  );
  const [autoDepositTreasuryId, setAutoDepositTreasuryId] = useState('');
  const [isStorageHydrated, setIsStorageHydrated] = useState(false);
  const [dailyAutoAuditEnabled, setDailyAutoAuditEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(`cod_daily_auto_audit_enabled_${storeId}`) !== 'off';
    } catch {
      return true;
    }
  });
  const [lastDailyAuditAt, setLastDailyAuditAt] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(`cod_last_daily_audit_at_${storeId}`) || null;
    } catch {
      return null;
    }
  });
  const [showBankSmsModal, setShowBankSmsModal] = useState(false);
  const [bankSmsInput, setBankSmsInput] = useState('');
  const [isParsingBankSms, setIsParsingBankSms] = useState(false);
  const [previewedBankProof, setPreviewedBankProof] = useState<BankReceiptPreviewData | null>(null);
  const [showOmniboxResults, setShowOmniboxResults] = useState(false);
  const lastCodOrdersSyncSigRef = useRef<string>('');
  const [parseProgress, setParseProgress] = useState<{ percent: number; label: string } | null>(null);
  const [liveTrackingMap, setLiveTrackingMap] = useState<Record<string, LiveTrackingCheckResult>>({});
  const [isLiveChecking, setIsLiveChecking] = useState(false);
  const [liveCheckProgress, setLiveCheckProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const lastCloudSyncStampRef = useRef<string>('');
  const lastPushedCloudSigRef = useRef<string>('');
  const skipNextCloudPushRef = useRef<boolean>(false);
  const [walletLedgerEntries, setWalletLedgerEntries] = useState<WalletLedgerEntry[]>([]);
  const [walletCostConfig, setWalletCostConfig] = useState<WalletCostConfig>({
    calculationMode: 'verified_only',
    dataScope: 'orders_period',
    useAutoCogsFromOrders: true,
    includeStoreExpensesFromWallet: false,
    includeTreasuryBalances: false,
    deductEstimatedShippingOnDeliveriesOnly: true
  });
  const hasHydratedStorageRef = useRef(false);
  const [manualLinkRow, setManualLinkRow] = useState<SheetAuditRow | null>(null);
  const [manualOrderSearch, setManualOrderSearch] = useState('');
  const [activeLinkedCashoutId, setActiveLinkedCashoutId] = useState('');
  const [inspectedCashout, setInspectedCashout] = useState<TransactionCashoutEntry | null>(null);
  const [inspectedCashoutOrders, setInspectedCashoutOrders] =
    useState<TransactionCashoutEntry | null>(null);
  const [cashoutOrdersSearch, setCashoutOrdersSearch] = useState('');
  const [cashoutOrdersFilter, setCashoutOrdersFilter] = useState<
    'all' | 'delivered' | 'returned' | 'linked_store' | 'unlinked_store' | 'formula_mismatch'
  >('all');
  const [inspectedQuickRef, setInspectedQuickRef] = useState<
    | { mode: 'waybill'; trackingCode: string; cashoutId?: string }
    | { mode: 'tx_adjustment'; item: LinkedCashoutAdjustmentItem; cashoutId: string }
    | null
  >(null);
  const workspaceTabsRef = useRef<HTMLDivElement | null>(null);

  const openCashoutOrdersModal = (tx: TransactionCashoutEntry) => {
    setCashoutOrdersSearch('');
    setCashoutOrdersFilter('all');
    setInspectedCashoutOrders(tx);
  };

  const jumpToAuditTab = (
    tab: AuditTabId,
    opts?: {
      search?: string;
      txCategory?: 'all' | 'cashout_fees' | 'compensations' | 'packing_pickup' | 'cycles';
    }
  ) => {
    if (opts?.txCategory !== undefined) {
      setTxCategoryFilter(opts.txCategory);
    } else if (tab === 'transactions_ledger' && opts?.search) {
      setTxCategoryFilter('all');
    }
    if (opts?.search !== undefined) {
      setSearchQuery(opts.search);
    }
    setWorkspaceView('audit');
    setActiveTab(tab);
    window.requestAnimationFrame(() => {
      workspaceTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // Internal fallback toast
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
    if (onNotify) onNotify(msg, type);
  };

  useEffect(() => {
    if (typeof settings?.codExpectedPayoutGraceDays === 'number') {
      setGraceDays(settings.codExpectedPayoutGraceDays);
    }
  }, [settings?.codExpectedPayoutGraceDays]);

  // Hydrate persisted uploaded sheets, bank confirmations & settings per store from IndexedDB + Cloud State
  useEffect(() => {
    let cancelled = false;
    hasHydratedStorageRef.current = false;
    setIsStorageHydrated(false);
    autoDepositedIdsRef.current.clear();

    loadCodHunterState(storeId)
      .then(saved => {
        if (cancelled) return;
        const cloud = codCloudState;
        const cloudIsNewer =
          Boolean(cloud?.updatedAt) &&
          (!saved?.updatedAt ||
            new Date(cloud!.updatedAt!).getTime() >= new Date(saved.updatedAt).getTime());

        if (saved) {
          if (Array.isArray(saved.uploadedFiles) && saved.uploadedFiles.length > 0) {
            setUploadedFiles(saved.uploadedFiles);
            setActiveTab(prev => (prev === 'uncollected' ? 'untransferred' : prev));
          } else {
            setUploadedFiles([]);
            setActiveTab(prev =>
              prev === 'untransferred' && matchWithStoreOrders ? 'uncollected' : prev
            );
          }

          const mergedBankConfirms: Record<string, BankConfirmationRecord> = {
            ...(saved.bankConfirmedCashouts || {}),
            ...(cloud?.bankConfirmedCashouts || {})
          };
          setBankConfirmedCashouts(mergedBankConfirms);
          setManualMatches(
            cloudIsNewer && cloud?.manualMatches
              ? { ...(saved.manualMatches || {}), ...cloud.manualMatches }
              : saved.manualMatches || {}
          );
          setManualCreditTrackingMap(
            cloudIsNewer && cloud?.manualCreditTrackingMap
              ? { ...(saved.manualCreditTrackingMap || {}), ...cloud.manualCreditTrackingMap }
              : saved.manualCreditTrackingMap || {}
          );
          setManualBankMatches(
            cloudIsNewer && cloud?.manualBankMatches
              ? { ...(saved.manualBankMatches || {}), ...cloud.manualBankMatches }
              : saved.manualBankMatches || {}
          );
          setActiveCarrierPreset(
            (cloudIsNewer && cloud?.activeCarrierPreset) || saved.activeCarrierPreset || 'auto'
          );
          setExpectedCreditorIban(
            (cloudIsNewer && cloud?.expectedCreditorIban !== undefined
              ? cloud.expectedCreditorIban
              : saved.expectedCreditorIban) || ''
          );
          setAutoDepositOnBankMatch(readAutoDepositEnabled(storeId));
          setAutoDepositTreasuryId(
            (cloudIsNewer && cloud?.autoDepositTreasuryId !== undefined
              ? cloud.autoDepositTreasuryId
              : saved.autoDepositTreasuryId) || ''
          );

          const ticketMap = new Map<string, CodClaimTicket>();
          (saved.claimTickets || []).forEach(t => ticketMap.set(t.id, t));
          (cloud?.claimTickets || []).forEach(t => {
            const existing = ticketMap.get(t.id);
            if (!existing || new Date(t.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
              ticketMap.set(t.id, t);
            }
          });
          setClaimTickets(Array.from(ticketMap.values()));

          setPeriodSnapshots(
            (cloudIsNewer && cloud?.periodSnapshots ? cloud.periodSnapshots : saved.periodSnapshots) || []
          );
          setLockedPeriods(
            (cloudIsNewer && cloud?.lockedPeriods ? cloud.lockedPeriods : saved.lockedPeriods) || []
          );
          setAuditLog(
            (cloudIsNewer && cloud?.auditLog ? cloud.auditLog : saved.auditLog) || []
          );
          setScannedReturnAwbs(
            (cloudIsNewer && cloud?.scannedReturnAwbs ? cloud.scannedReturnAwbs : saved.scannedReturnAwbs) || {}
          );
          setPlatformTreasuryAccounts(
            (cloudIsNewer && Array.isArray(cloud?.platformTreasuryAccounts)
              ? cloud.platformTreasuryAccounts
              : saved.platformTreasuryAccounts) || []
          );
          setPlatformTreasuryTransactions(
            (cloudIsNewer && Array.isArray(cloud?.platformTreasuryTransactions)
              ? cloud.platformTreasuryTransactions
              : saved.platformTreasuryTransactions) || []
          );

          const ledgerMap = new Map<string, WalletLedgerEntry>();
          (saved.walletLedgerEntries || []).forEach(e => ledgerMap.set(e.id, e));
          (cloud?.walletLedgerEntries || []).forEach(e => ledgerMap.set(e.id, e));
          setWalletLedgerEntries(Array.from(ledgerMap.values()));

          const srcCostCfg = (cloudIsNewer && cloud?.walletCostConfig) || saved.walletCostConfig;
          if (srcCostCfg) {
            setWalletCostConfig({
              calculationMode: 'verified_only',
              dataScope: 'orders_period',
              useAutoCogsFromOrders: true,
              includeStoreExpensesFromWallet: false,
              includeTreasuryBalances: false,
              deductEstimatedShippingOnDeliveriesOnly: true,
              ...srcCostCfg
            });
          } else {
            setWalletCostConfig({
              calculationMode: 'verified_only',
              dataScope: 'orders_period',
              useAutoCogsFromOrders: true,
              includeStoreExpensesFromWallet: false,
              includeTreasuryBalances: false,
              deductEstimatedShippingOnDeliveriesOnly: true
            });
          }

          setMaxExpectedShippingFee(
            cloudIsNewer && typeof cloud?.maxExpectedShippingFee === 'number'
              ? cloud.maxExpectedShippingFee
              : typeof saved.maxExpectedShippingFee === 'number'
              ? saved.maxExpectedShippingFee
              : 110
          );
          const srcZones = cloudIsNewer && cloud?.zoneRates ? cloud.zoneRates : null;
          if (srcZones) {
            setZoneRates({
              ...DEFAULT_ZONE_RATE_CONFIG,
              cairoGizaMax: srcZones.cairo_giza ?? DEFAULT_ZONE_RATE_CONFIG.cairoGizaMax,
              deltaAlexMax: srcZones.delta_alex ?? DEFAULT_ZONE_RATE_CONFIG.deltaAlexMax,
              upperCanalRedSeaMax:
                srcZones.upper_egypt ?? DEFAULT_ZONE_RATE_CONFIG.upperCanalRedSeaMax,
              rateMatrix:
                (srcZones.rateMatrix as ZoneRateConfig['rateMatrix']) ||
                DEFAULT_ZONE_RATE_CONFIG.rateMatrix
            });
          } else if (saved.zoneRates) {
            setZoneRates({ ...DEFAULT_ZONE_RATE_CONFIG, ...saved.zoneRates });
          } else {
            setZoneRates(DEFAULT_ZONE_RATE_CONFIG);
          }
          if (typeof saved.matchWithStoreOrders === 'boolean') {
            setMatchWithStoreOrders(saved.matchWithStoreOrders);
          }
          if (typeof saved.enableProductPriceAudit === 'boolean') {
            setEnableProductPriceAudit(saved.enableProductPriceAudit);
          }
          if (saved.productPriceAuditSource) {
            setProductPriceAuditSource(saved.productPriceAuditSource);
          }
          setSheetBrandFilter(saved.sheetBrandFilter || 'all');
          if (cloud?.updatedAt) {
            lastCloudSyncStampRef.current = cloud.updatedAt;
          }
        } else if (cloud) {
          setBankConfirmedCashouts(cloud.bankConfirmedCashouts || {});
          setManualMatches(cloud.manualMatches || {});
          setManualCreditTrackingMap(cloud.manualCreditTrackingMap || {});
          setManualBankMatches(cloud.manualBankMatches || {});
          setActiveCarrierPreset(cloud.activeCarrierPreset || 'auto');
          setExpectedCreditorIban(cloud.expectedCreditorIban || '');
          setAutoDepositOnBankMatch(readAutoDepositEnabled(storeId));
          setAutoDepositTreasuryId(cloud.autoDepositTreasuryId || '');
          setClaimTickets(cloud.claimTickets || []);
          setPeriodSnapshots(cloud.periodSnapshots || []);
          setLockedPeriods(cloud.lockedPeriods || []);
          setAuditLog(cloud.auditLog || []);
          setScannedReturnAwbs(cloud.scannedReturnAwbs || {});
          setPlatformTreasuryAccounts(
            Array.isArray(cloud.platformTreasuryAccounts) ? cloud.platformTreasuryAccounts : []
          );
          setPlatformTreasuryTransactions(
            Array.isArray(cloud.platformTreasuryTransactions)
              ? cloud.platformTreasuryTransactions
              : []
          );
          setWalletLedgerEntries(cloud.walletLedgerEntries || []);
          if (cloud.walletCostConfig) {
            setWalletCostConfig(cloud.walletCostConfig);
          }
          if (typeof cloud.maxExpectedShippingFee === 'number') {
            setMaxExpectedShippingFee(cloud.maxExpectedShippingFee);
          }
          if (cloud.zoneRates) {
            setZoneRates({
              ...DEFAULT_ZONE_RATE_CONFIG,
              cairoGizaMax: cloud.zoneRates.cairo_giza ?? DEFAULT_ZONE_RATE_CONFIG.cairoGizaMax,
              deltaAlexMax: cloud.zoneRates.delta_alex ?? DEFAULT_ZONE_RATE_CONFIG.deltaAlexMax,
              upperCanalRedSeaMax:
                cloud.zoneRates.upper_egypt ?? DEFAULT_ZONE_RATE_CONFIG.upperCanalRedSeaMax,
              rateMatrix:
                (cloud.zoneRates.rateMatrix as ZoneRateConfig['rateMatrix']) ||
                DEFAULT_ZONE_RATE_CONFIG.rateMatrix
            });
          }
          if (cloud.updatedAt) {
            lastCloudSyncStampRef.current = cloud.updatedAt;
          }
        } else if (matchWithStoreOrders) {
          setActiveTab('uncollected');
        }
        skipNextCloudPushRef.current = true;
      })
      .finally(() => {
        if (!cancelled) {
          hasHydratedStorageRef.current = true;
          setIsStorageHydrated(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [storeId]);

  // Apply live incoming cloud updates from other devices when App.tsx refreshes storeData
  useEffect(() => {
    if (!hasHydratedStorageRef.current || !codCloudState?.updatedAt) return;
    if (codCloudState.updatedAt === lastCloudSyncStampRef.current) return;
    lastCloudSyncStampRef.current = codCloudState.updatedAt;
    skipNextCloudPushRef.current = true;

    if (codCloudState.bankConfirmedCashouts) {
      setBankConfirmedCashouts(codCloudState.bankConfirmedCashouts);
    }
    if (codCloudState.manualMatches) {
      setManualMatches(codCloudState.manualMatches);
    }
    if (codCloudState.manualCreditTrackingMap) {
      setManualCreditTrackingMap(codCloudState.manualCreditTrackingMap);
    }
    if (codCloudState.manualBankMatches) {
      setManualBankMatches(codCloudState.manualBankMatches);
    }
    if (Array.isArray(codCloudState.claimTickets)) {
      setClaimTickets(codCloudState.claimTickets);
    }
    if (Array.isArray(codCloudState.periodSnapshots)) {
      setPeriodSnapshots(codCloudState.periodSnapshots);
    }
    if (Array.isArray(codCloudState.lockedPeriods)) {
      setLockedPeriods(codCloudState.lockedPeriods);
    }
    if (Array.isArray(codCloudState.auditLog)) {
      setAuditLog(codCloudState.auditLog);
    }
    if (codCloudState.scannedReturnAwbs) {
      setScannedReturnAwbs(codCloudState.scannedReturnAwbs);
    }
    if (Array.isArray(codCloudState.platformTreasuryAccounts)) {
      setPlatformTreasuryAccounts(codCloudState.platformTreasuryAccounts);
    }
    if (Array.isArray(codCloudState.platformTreasuryTransactions)) {
      setPlatformTreasuryTransactions(codCloudState.platformTreasuryTransactions);
    }
    if (Array.isArray(codCloudState.walletLedgerEntries)) {
      setWalletLedgerEntries(codCloudState.walletLedgerEntries);
    }
    if (codCloudState.activeCarrierPreset) {
      setActiveCarrierPreset(codCloudState.activeCarrierPreset);
    }
    if (typeof codCloudState.expectedCreditorIban === 'string') {
      setExpectedCreditorIban(codCloudState.expectedCreditorIban);
    }
    if (typeof codCloudState.autoDepositOnBankMatch === 'boolean') {
      setAutoDepositOnBankMatch(
        readAutoDepositEnabled(storeId) ? true : codCloudState.autoDepositOnBankMatch
      );
    }
    if (typeof codCloudState.autoDepositTreasuryId === 'string') {
      setAutoDepositTreasuryId(codCloudState.autoDepositTreasuryId);
    }
  }, [codCloudState?.updatedAt]);

  // Debounced auto-save to IndexedDB + Cloud Sync whenever files, confirmations, claims, or config change
  useEffect(() => {
    if (!hasHydratedStorageRef.current || !storeId) return;
    const timer = window.setTimeout(() => {
      const nowIso = new Date().toISOString();
      const safeMaxFee = Math.max(0, Number(maxExpectedShippingFee) || 110);
      saveCodHunterState({
        storeId,
        uploadedFiles,
        bankConfirmedCashouts,
        manualMatches,
        manualCreditTrackingMap,
        manualBankMatches,
        walletLedgerEntries,
        walletCostConfig,
        maxExpectedShippingFee: safeMaxFee,
        zoneRates,
        matchWithStoreOrders,
        enableProductPriceAudit,
        productPriceAuditSource,
        sheetBrandFilter,
        activeCarrierPreset,
        expectedCreditorIban,
        autoDepositOnBankMatch,
        autoDepositTreasuryId,
        claimTickets,
        periodSnapshots,
        lockedPeriods,
        auditLog,
        scannedReturnAwbs,
        platformTreasuryAccounts,
        platformTreasuryTransactions,
        updatedAt: nowIso
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    storeId,
    uploadedFiles,
    bankConfirmedCashouts,
    manualMatches,
    manualCreditTrackingMap,
    manualBankMatches,
    walletLedgerEntries,
    walletCostConfig,
    maxExpectedShippingFee,
    zoneRates,
    matchWithStoreOrders,
    enableProductPriceAudit,
    productPriceAuditSource,
    sheetBrandFilter,
    activeCarrierPreset,
    expectedCreditorIban,
    autoDepositOnBankMatch,
    autoDepositTreasuryId,
    claimTickets,
    periodSnapshots,
    lockedPeriods,
    auditLog,
    scannedReturnAwbs,
    platformTreasuryAccounts,
    platformTreasuryTransactions
  ]);

  const cloudSyncPayload = useMemo(
    () => ({
      bankConfirmedCashouts,
      manualMatches,
      manualCreditTrackingMap,
      manualBankMatches,
      walletLedgerEntries,
      walletCostConfig,
      zoneRates: {
        cairo_giza: zoneRates.cairoGizaMax,
        delta_alex: zoneRates.deltaAlexMax,
        upper_egypt: zoneRates.upperCanalRedSeaMax,
        remote_canal: zoneRates.upperCanalRedSeaMax,
        return_multiplier: 1,
        rateMatrix: zoneRates.rateMatrix as Record<string, Record<string, Record<string, number>>>
      },
      maxExpectedShippingFee: Math.max(0, Number(maxExpectedShippingFee) || 110),
      activeCarrierPreset,
      expectedCreditorIban,
      autoDepositOnBankMatch,
      autoDepositTreasuryId,
      claimTickets,
      periodSnapshots: periodSnapshots.slice(0, 6),
      lockedPeriods,
      auditLog: auditLog.slice(0, 150),
      scannedReturnAwbs,
      platformTreasuryAccounts,
      platformTreasuryTransactions: platformTreasuryTransactions.slice(0, 400)
    }),
    [
      bankConfirmedCashouts,
      manualMatches,
      manualCreditTrackingMap,
      manualBankMatches,
      walletLedgerEntries,
      walletCostConfig,
      zoneRates,
      maxExpectedShippingFee,
      activeCarrierPreset,
      expectedCreditorIban,
      autoDepositOnBankMatch,
      autoDepositTreasuryId,
      claimTickets,
      periodSnapshots,
      lockedPeriods,
      auditLog,
      scannedReturnAwbs,
      platformTreasuryAccounts,
      platformTreasuryTransactions
    ]
  );
  const cloudSyncSig = useMemo(() => JSON.stringify(cloudSyncPayload), [cloudSyncPayload]);

  // Push cloud-shared accounting state ONLY when user edits financial/team fields (never on hydration or remote sync)
  useEffect(() => {
    if (!hasHydratedStorageRef.current || !storeId || !onUpdateCodCloudState) return;
    if (skipNextCloudPushRef.current) {
      skipNextCloudPushRef.current = false;
      lastPushedCloudSigRef.current = cloudSyncSig;
      return;
    }
    if (cloudSyncSig === lastPushedCloudSigRef.current) return;

    const timer = window.setTimeout(() => {
      const nowIso = new Date().toISOString();
      lastPushedCloudSigRef.current = cloudSyncSig;
      lastCloudSyncStampRef.current = nowIso;
      onUpdateCodCloudState({
        ...cloudSyncPayload,
        updatedAt: nowIso,
        updatedBy: currentUserName || 'المحاسب'
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [storeId, cloudSyncSig, cloudSyncPayload, currentUserName, onUpdateCodCloudState]);

  const handleAddWalletLedgerEntry = (
    entry: Omit<WalletLedgerEntry, 'id' | 'createdAt'>
  ) => {
    const newEntry: WalletLedgerEntry = {
      ...entry,
      id: `wl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString()
    };
    setWalletLedgerEntries(prev => [newEntry, ...prev]);
    notify(
      entry.direction === 'in'
        ? `تم تسجيل إضافة بقيمة ${formatEgp(entry.amount)} في محفظة الصافي.`
        : `تم خصم قيد بقيمة ${formatEgp(entry.amount)} من محفظة الصافي.`
    );
  };

  const handleDeleteWalletLedgerEntry = (id: string) => {
    setWalletLedgerEntries(prev => prev.filter(item => item.id !== id));
    notify('تم حذف القيد من سجل محفظة الصافي.');
  };

  const appendAuditLog = (action: string, detail: string, targetId?: string) => {
    const entry = createAuditLogEntry(currentUserName || 'المحاسب', action, detail, targetId);
    setAuditLog(prev => [entry, ...prev].slice(0, 150));
  };

  const formatEgyptianBankLabel = (rawBank?: string): string => {
    const clean = (rawBank || '').trim();
    if (!clean) return '';
    const low = clean.toLowerCase();
    if (low.includes('national bank of egypt') || low === 'nbe') return 'البنك الأهلي المصري';
    if (low.includes('banque misr') || low.includes('bank misr')) return 'بنك مصر';
    if (low.includes('commercial international bank') || low === 'cib') return 'بنك CIB';
    if (low.includes('qatar national') || low.includes('qnb')) return 'بنك QNB';
    if (low.includes('bank of alexandria') || low.includes('alexbank')) return 'بنك الإسكندرية';
    if (low.includes('arab african')) return 'البنك العربي الأفريقي';
    if (low.includes('banque du caire')) return 'بنك القاهرة';
    if (low.includes('hsbc')) return 'بنك HSBC';
    if (low.includes('abu dhabi islamic') || low === 'adib') return 'مصرف أبوظبي الإسلامي';
    if (low.includes('faisal islamic')) return 'بنك فيصل الإسلامي';
    if (low.includes('emirates nbd')) return 'بنك الإمارات دبي الوطني';
    if (low.includes('mashreq')) return 'بنك المشرق';
    if (low.includes('arab bank')) return 'البنك العربي';
    if (low.includes('credit agricole')) return 'بنك كريدي أجريكول';
    return clean;
  };

  const areSameBankAccountIdentifiers = (idA?: string, idB?: string): boolean => {
    const normA = (idA || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const normB = (idB || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!normA || !normB) return false;
    if (normA === normB) return true;
    const digitsA = normA.replace(/[^0-9]/g, '').replace(/^0+/, '');
    const digitsB = normB.replace(/[^0-9]/g, '').replace(/^0+/, '');
    if (!digitsA || !digitsB) return false;
    if (digitsA === digitsB) return true;
    const shorter = digitsA.length <= digitsB.length ? digitsA : digitsB;
    const longer = digitsA.length <= digitsB.length ? digitsB : digitsA;
    // An Egyptian IBAN (29 chars) embeds the local bank account number (typically 10–20 digits)
    return shorter.length >= 8 && longer.includes(shorter);
  };

  const isCashoutInPlatformTreasury = (cashoutId: string): boolean => {
    const norm = (cashoutId || '').trim().toUpperCase();
    if (!norm) return false;
    const deterministicId = `tx_pbank_${cashoutId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    return platformTreasuryTransactionsRef.current.some(
      t =>
        t.id === deterministicId ||
        (t.type === 'carrier_deposit' && (t.cashoutId || '').trim().toUpperCase() === norm)
    );
  };

  const handleToggleAutoDepositOnBankMatch = (enabled: boolean, tid?: string) => {
    try {
      window.localStorage.setItem(`cod_auto_deposit_pref_v2_${storeId}`, enabled ? 'on' : 'off');
    } catch {
      // Ignore storage quota errors
    }
    if (enabled) {
      autoDepositedIdsRef.current.clear();
    }
    setAutoDepositOnBankMatch(enabled);
    if (tid !== undefined) setAutoDepositTreasuryId(tid);
    notify(
      enabled
        ? 'تم تفعيل الترحيل التلقائي لخزينة التحصيلات البنكية فور وصول الفاتورة البنكية.'
        : 'تم إيقاف الترحيل التلقائي مؤقتاً (سيتم تأكيد الوصول فقط حتى ترحّلها يدوياً).'
    );
  };

  /**
   * Isolated Platform Collections Bank Treasury (NEVER touches storeData.treasury / store liquidity boxes).
   * Automatically creates or matches a dedicated bank account named after "Bank Name — Account Holder" + IBAN.
   */
  const depositIntoPlatformTreasury = (params: {
    cashoutId: string;
    amount: number;
    preferredAccountId?: string;
    description: string;
    reference?: string;
    bankName?: string;
    beneficiaryName?: string;
    creditorIban?: string;
  }): { treasuryTxId: string; treasuryAccountId: string; treasuryAccountName: string } | null => {
    const cleanAmount = Math.round(Math.max(0, Number(params.amount) || 0) * 100) / 100;
    if (cleanAmount <= 0 || !params.cashoutId) return null;

    const deterministicTxId = `tx_pbank_${params.cashoutId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const existingTxs = platformTreasuryTransactionsRef.current;
    const existingAccounts = platformTreasuryAccountsRef.current;

    const dupTx = existingTxs.find(
      t =>
        t.id === deterministicTxId ||
        (t.type === 'carrier_deposit' &&
          t.cashoutId &&
          t.cashoutId.toUpperCase() === params.cashoutId.toUpperCase())
    );
    if (dupTx) {
      return {
        treasuryTxId: dupTx.id,
        treasuryAccountId: dupTx.accountId,
        treasuryAccountName: dupTx.accountName
      };
    }

    const nowIso = new Date().toISOString();
    const cleanBankRaw = (params.bankName || '').trim();
    const displayBank = formatEgyptianBankLabel(cleanBankRaw);
    const cleanHolder = (params.beneficiaryName || '').trim();
    const cleanIban = (params.creditorIban || '').replace(/\s+/g, '').toUpperCase();
    const normStr = (v?: string) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');

    const generatedName =
      displayBank && cleanHolder
        ? `${displayBank} — ${cleanHolder}`
        : displayBank
        ? displayBank
        : cleanHolder
        ? `حساب بنكي — ${cleanHolder}`
        : cleanIban
        ? `حساب بنكي (${cleanIban.slice(-6)})`
        : 'خزينة التحصيلات البنكية (عام)';

    const nextAccounts = existingAccounts.map(a => ({ ...a }));
    let accIdx = -1;

    if (cleanIban) {
      accIdx = nextAccounts.findIndex(a => areSameBankAccountIdentifiers(a.iban, cleanIban));
    }
    if (accIdx === -1 && displayBank && cleanHolder) {
      accIdx = nextAccounts.findIndex(
        a =>
          (normStr(a.bankName) === normStr(displayBank) ||
            normStr(a.bankName) === normStr(cleanBankRaw)) &&
          normStr(a.beneficiaryName) === normStr(cleanHolder)
      );
    }
    if (accIdx === -1 && generatedName) {
      accIdx = nextAccounts.findIndex(a => normStr(a.name) === normStr(generatedName));
    }
    if (accIdx === -1 && params.preferredAccountId && !cleanIban && !displayBank && !cleanHolder) {
      accIdx = nextAccounts.findIndex(a => a.id === params.preferredAccountId);
    }

    if (accIdx !== -1) {
      const target = nextAccounts[accIdx];
      if (displayBank && !target.bankName) target.bankName = displayBank;
      if (cleanHolder && !target.beneficiaryName) target.beneficiaryName = cleanHolder;
      // Prefer full IBAN (e.g. EG...) over raw account number
      if (
        cleanIban &&
        (!target.iban ||
          (cleanIban.startsWith('EG') && !target.iban.toUpperCase().startsWith('EG')) ||
          cleanIban.length > target.iban.length)
      ) {
        target.iban = cleanIban;
      }
      // Upgrade fallback name like "حساب بنكي (501018)" once full bank/holder name arrives
      const hasFallbackName =
        target.name.startsWith('حساب بنكي (') || target.name.startsWith('خزينة التحصيلات البنكية');
      if (hasFallbackName && (target.bankName || target.beneficiaryName)) {
        target.name =
          target.bankName && target.beneficiaryName
            ? `${target.bankName} — ${target.beneficiaryName}`
            : target.bankName || `حساب بنكي — ${target.beneficiaryName}`;
      }
      target.balance = Math.round((target.balance + cleanAmount) * 100) / 100;
      target.totalDeposited = Math.round((target.totalDeposited + cleanAmount) * 100) / 100;
      target.updatedAt = nowIso;
    } else {
      const seedKey = cleanIban || `${normStr(displayBank)}_${normStr(cleanHolder)}_${normStr(generatedName)}`;
      let hash = 0;
      for (let i = 0; i < seedKey.length; i++) {
        hash = (hash * 31 + seedKey.charCodeAt(i)) >>> 0;
      }
      const newAccId = `pbank_${hash.toString(36)}`;
      const newAcc: CodPlatformTreasuryAccount = {
        id: newAccId,
        name: generatedName,
        bankName: displayBank || undefined,
        beneficiaryName: cleanHolder || undefined,
        iban: cleanIban || undefined,
        balance: cleanAmount,
        totalDeposited: cleanAmount,
        totalPaidOutToMerchants: 0,
        currency: 'EGP',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      nextAccounts.push(newAcc);
      accIdx = nextAccounts.length - 1;
    }

    const resolvedAcc = nextAccounts[accIdx];
    const newTx: CodPlatformTreasuryTransaction = {
      id: deterministicTxId,
      accountId: resolvedAcc.id,
      accountName: resolvedAcc.name,
      date: nowIso,
      type: 'carrier_deposit',
      amount: cleanAmount,
      cashoutId: params.cashoutId,
      reference: params.reference || params.cashoutId,
      description: params.description,
      operatorName: currentUserName || 'المحاسب',
      storeId,
      storeName
    };

    const nextTxs = [newTx, ...existingTxs];
    platformTreasuryAccountsRef.current = nextAccounts;
    platformTreasuryTransactionsRef.current = nextTxs;
    setPlatformTreasuryAccounts(nextAccounts);
    setPlatformTreasuryTransactions(nextTxs);

    return {
      treasuryTxId: deterministicTxId,
      treasuryAccountId: resolvedAcc.id,
      treasuryAccountName: resolvedAcc.name
    };
  };

  const handlePayoutMerchantFromPlatformTreasury = (params: {
    accountId: string;
    amount: number;
    reference?: string;
    note?: string;
  }) => {
    const cleanAmount = Math.round(Math.max(0, Number(params.amount) || 0) * 100) / 100;
    if (cleanAmount <= 0) {
      notify('أدخل مبلغ سحب صحيح أكبر من صفر.', 'error');
      return;
    }
    const existingAccounts = platformTreasuryAccountsRef.current;
    const accIdx = existingAccounts.findIndex(a => a.id === params.accountId);
    if (accIdx === -1) {
      notify('لم يتم العثور على الحساب البنكي المحدد في خزينة التحصيلات.', 'error');
      return;
    }
    const targetAcc = existingAccounts[accIdx];
    const nowIso = new Date().toISOString();
    const txId = `tx_payout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const nextAccounts = existingAccounts.map((a, idx) =>
      idx === accIdx
        ? {
            ...a,
            balance: Math.round((a.balance - cleanAmount) * 100) / 100,
            totalPaidOutToMerchants:
              Math.round((a.totalPaidOutToMerchants + cleanAmount) * 100) / 100,
            updatedAt: nowIso
          }
        : a
    );
    const newTx: CodPlatformTreasuryTransaction = {
      id: txId,
      accountId: targetAcc.id,
      accountName: targetAcc.name,
      date: nowIso,
      type: 'merchant_payout',
      amount: cleanAmount,
      reference: params.reference?.trim() || undefined,
      description:
        params.note?.trim() ||
        `صرف طلب سحب لصاحب متجر «${storeName}» من ${targetAcc.name}`,
      operatorName: currentUserName || 'المحاسب',
      storeId,
      storeName
    };
    const nextTxs = [newTx, ...platformTreasuryTransactionsRef.current];
    platformTreasuryAccountsRef.current = nextAccounts;
    platformTreasuryTransactionsRef.current = nextTxs;
    setPlatformTreasuryAccounts(nextAccounts);
    setPlatformTreasuryTransactions(nextTxs);

    // Deduct matching payout from the store owner's wallet (محفظة المتجر) without touching store liquidity boxes
    if (onRecordMerchantWalletPayout) {
      onRecordMerchantWalletPayout({
        amount: cleanAmount,
        accountName: targetAcc.name,
        reference: params.reference?.trim() || undefined,
        note: params.note?.trim() || undefined
      });
    }

    appendAuditLog(
      'صرف سحب للتاجر من خزينة التحصيلات',
      `صرف ${formatEgp(cleanAmount)} من «${targetAcc.name}» لصاحب المتجر «${storeName}»${
        params.reference ? ` (مرجع: ${params.reference})` : ''
      }`,
      txId
    );
    notify(
      `تم صرف ${formatEgp(cleanAmount)} من خزينة التحصيلات «${targetAcc.name}» وخصمها من محفظة صاحب المتجر بنجاح.`
    );
  };

  const handleCreatePlatformTreasuryAccount = (params: {
    bankName: string;
    beneficiaryName: string;
    iban?: string;
    openingBalance?: number;
  }) => {
    const nowIso = new Date().toISOString();
    const displayBank = formatEgyptianBankLabel(params.bankName);
    const cleanHolder = (params.beneficiaryName || '').trim();
    const cleanIban = (params.iban || '').replace(/\s+/g, '').toUpperCase();
    const name =
      displayBank && cleanHolder
        ? `${displayBank} — ${cleanHolder}`
        : displayBank || (cleanHolder ? `حساب بنكي — ${cleanHolder}` : 'حساب بنكي');
    const openBal = Math.round(Math.max(0, Number(params.openingBalance) || 0) * 100) / 100;

    const existing = platformTreasuryAccountsRef.current;
    const dup = existing.find(
      a =>
        (cleanIban && areSameBankAccountIdentifiers(a.iban, cleanIban)) ||
        a.name.trim().toLowerCase() === name.trim().toLowerCase()
    );
    if (dup) {
      notify(`الحساب «${dup.name}» موجود بالفعل في خزينة التحصيلات.`, 'error');
      return;
    }

    const seedKey = cleanIban || `${displayBank}_${cleanHolder}_${Date.now()}`;
    let hash = 0;
    for (let i = 0; i < seedKey.length; i++) {
      hash = (hash * 31 + seedKey.charCodeAt(i)) >>> 0;
    }
    const newAcc: CodPlatformTreasuryAccount = {
      id: `pbank_${hash.toString(36)}`,
      name,
      bankName: displayBank || undefined,
      beneficiaryName: cleanHolder || undefined,
      iban: cleanIban || undefined,
      balance: openBal,
      totalDeposited: openBal,
      totalPaidOutToMerchants: 0,
      currency: 'EGP',
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const nextAccounts = [...existing, newAcc];
    platformTreasuryAccountsRef.current = nextAccounts;
    setPlatformTreasuryAccounts(nextAccounts);

    if (openBal > 0) {
      const openTx: CodPlatformTreasuryTransaction = {
        id: `tx_popen_${Date.now()}`,
        accountId: newAcc.id,
        accountName: newAcc.name,
        date: nowIso,
        type: 'carrier_deposit',
        amount: openBal,
        description: `رصيد افتتاحي لحساب ${newAcc.name}`,
        operatorName: currentUserName || 'المحاسب',
        storeId,
        storeName
      };
      const nextTxs = [openTx, ...platformTreasuryTransactionsRef.current];
      platformTreasuryTransactionsRef.current = nextTxs;
      setPlatformTreasuryTransactions(nextTxs);
    }

    appendAuditLog('إنشاء حساب بخزينة التحصيلات', `إضافة حساب بنكي «${newAcc.name}»`, newAcc.id);
    notify(`تم إضافة الحساب البنكي «${newAcc.name}» داخل خزينة التحصيلات بنجاح.`);
  };

  const handleDepositAllReadyCashouts = (entries: CashoutForensicAuditEntry[]) => {
    if (!entries.length) return;
    const confirmAdditions: Record<string, BankConfirmationRecord> = {};
    let count = 0;
    let totalAmount = 0;
    for (const entry of entries) {
      const key = entry.cashoutId;
      if (!key || isCashoutInPlatformTreasury(key)) continue;
      const amt = entry.bankMatchedAmount ?? entry.cashoutAmount;
      if (amt <= 0) continue;
      const res = depositIntoPlatformTreasury({
        cashoutId: key,
        amount: amt,
        description: `إيداع دفعة تحصيل ${key}${entry.bankMatchedRef ? ` (مرجع: ${entry.bankMatchedRef})` : ''}`,
        reference: entry.bankMatchedRef || key,
        bankName: entry.bankCreditorBank,
        beneficiaryName: entry.bankCreditorName,
        creditorIban: entry.bankCreditorIban
      });
      if (!res?.treasuryTxId) continue;
      const existing = bankConfirmedCashoutsRef.current[key];
      confirmAdditions[key] = {
        ...(existing || {}),
        cashoutId: key,
        confirmedAt: existing?.confirmedAt || new Date().toISOString(),
        confirmedBy: currentUserName || existing?.confirmedBy || 'المحاسب',
        amount: amt,
        transactionId: existing?.transactionId || entry.bankMatchedRef,
        creditorIban: existing?.creditorIban || entry.bankCreditorIban,
        sourceType: existing?.sourceType || entry.bankSourceType,
        note: `مرحّل لخزينة: ${res.treasuryAccountName}`,
        treasuryAccountId: res.treasuryAccountId,
        treasuryTxId: res.treasuryTxId
      };
      count += 1;
      totalAmount += amt;
    }
    if (count === 0) return;
    setBankConfirmedCashouts(prev => ({ ...prev, ...confirmAdditions }));
    appendAuditLog(
      'ترحيل جماعي لخزينة التحصيلات',
      `ترحيل ${count} دفعة بإجمالي ${formatEgp(Math.round(totalAmount * 100) / 100)}`
    );
    notify(
      `تم ترحيل ${count} دفعة بإجمالي ${formatEgp(
        Math.round(totalAmount * 100) / 100
      )} إلى خزينة التحصيلات البنكية.`
    );
  };

  const resolveEffectiveAutoTreasuryId = () => {
    const explicit = autoDepositTreasuryId || selectedTreasuryId;
    if (explicit && platformTreasuryAccountsRef.current.some(a => a.id === explicit)) return explicit;
    return platformTreasuryAccountsRef.current[0]?.id || 'auto_bank';
  };

  const openBankAttachmentPreview = (params: {
    cashoutId?: string;
    forensic?: CashoutForensicAuditEntry;
    bankRow?: BankStatementRow;
  }) => {
    const cid = params.cashoutId || params.forensic?.cashoutId || params.bankRow?.matchedCashoutId;
    const forensic =
      params.forensic ||
      (cid
        ? auditResult.cashoutForensicSummary.cashoutAudits.find(a => a.cashoutId === cid)
        : undefined);
    const bankRow =
      params.bankRow ||
      (cid
        ? auditResult.cashoutForensicSummary.bankRows.find(
            r => r.matchedCashoutId === cid || (r.matchedCashoutIds && r.matchedCashoutIds.includes(cid))
          )
        : undefined);
    const confirmedRec = cid ? bankConfirmedCashouts[cid] : undefined;

    const targetFileId = bankRow?.fileId || forensic?.bankMatchedFileId;
    const targetFileName = bankRow?.fileName || forensic?.bankMatchedFileName;
    const attachedFile =
      (targetFileId ? uploadedFiles.find(f => f.id === targetFileId) : undefined) ||
      (targetFileName
        ? uploadedFiles.find(
            f =>
              f.fileName === targetFileName &&
              Boolean(f.attachmentDataUrl)
          ) || uploadedFiles.find(f => f.fileName === targetFileName)
        : undefined);

    const rawSource =
      bankRow?.sourceType ||
      forensic?.bankSourceType ||
      (confirmedRec?.sourceType && confirmedRec.sourceType !== 'manual'
        ? confirmedRec.sourceType === 'bank_csv'
          ? 'csv_xlsx'
          : confirmedRec.sourceType
        : undefined);

    setPreviewedBankProof({
      cashoutId: cid,
      fileName: attachedFile?.fileName || targetFileName,
      sourceType: rawSource,
      attachmentDataUrl: attachedFile?.attachmentDataUrl,
      attachmentMimeType: attachedFile?.attachmentMimeType,
      initialPageNumber: bankRow?.attachmentPageNumber || forensic?.bankMatchedPageNumber || 1,
      amount: bankRow?.amount ?? forensic?.bankMatchedAmount ?? confirmedRec?.amount ?? forensic?.cashoutAmount,
      expectedAmount: forensic?.cashoutAmount,
      date: bankRow?.date || forensic?.bankMatchedDate || confirmedRec?.confirmedAt?.slice(0, 10),
      reference:
        bankRow?.transactionId ||
        bankRow?.reference ||
        forensic?.bankMatchedRef ||
        confirmedRec?.transactionId,
      creditorBank: bankRow?.creditorBank || forensic?.bankCreditorBank,
      creditorIban: bankRow?.creditorIban || forensic?.bankCreditorIban || confirmedRec?.creditorIban,
      debtorName: bankRow?.debtorName || forensic?.bankDebtorName,
      description: bankRow?.description || forensic?.bankMatchedDescription || confirmedRec?.note,
      achStatus: bankRow?.achStatus || forensic?.bankAchStatus,
      achReason: bankRow?.achReason || forensic?.bankAchReason,
      ibanMismatch: bankRow?.ibanMismatch || forensic?.bankIbanMismatch,
      treasuryDeposited: Boolean(confirmedRec?.treasuryTxId)
    });
  };

  const handleManualLinkBankRow = (bankRowId: string, cashoutIdsInput: string | string[]) => {
    const ids = (Array.isArray(cashoutIdsInput) ? cashoutIdsInput : [cashoutIdsInput])
      .map(id => String(id || '').trim())
      .filter(Boolean);
    if (!bankRowId || ids.length === 0) return;

    const auditMap = new Map<string, CashoutForensicAuditEntry>(
      auditResult.cashoutForensicSummary.cashoutAudits.map(a => [a.cashoutId, a])
    );
    const unlockedIds = ids.filter(cid => {
      const ca = auditMap.get(cid);
      return !isDateLockedByPeriods(ca?.date || '', lockedPeriods);
    });
    if (unlockedIds.length === 0) {
      notify('الدفعة المحددة تقع ضمن فترة محاسبية مقفلة ولا يمكن تعديلها.', 'error');
      return;
    }

    setManualBankMatches(prev => ({ ...prev, [bankRowId]: unlockedIds[0] }));
    const targetTreasuryId = autoDepositOnBankMatch ? resolveEffectiveAutoTreasuryId() : '';
    const existingConfirms = bankConfirmedCashoutsRef.current;
    const depositMeta: Record<string, { treasuryAccountId?: string; treasuryTxId?: string }> = {};

    for (const cid of unlockedIds) {
      const ca = auditMap.get(cid);
      const amount = ca?.cashoutAmount || ca?.bankMatchedAmount || 0;
      if (
        autoDepositOnBankMatch &&
        amount > 0 &&
        !isCashoutInPlatformTreasury(cid) &&
        !autoDepositedIdsRef.current.has(cid)
      ) {
        autoDepositedIdsRef.current.add(cid);
        const res = depositIntoPlatformTreasury({
          cashoutId: cid,
          amount,
          preferredAccountId: targetTreasuryId,
          description: `إيداع دفعة تحصيل ${cid} (ربط ذكي بكشف البنك)`,
          reference: ca?.bankMatchedRef || cid,
          bankName: ca?.bankCreditorBank,
          beneficiaryName: ca?.bankCreditorName,
          creditorIban: ca?.bankCreditorIban
        });
        if (res?.treasuryTxId) {
          depositMeta[cid] = {
            treasuryAccountId: res.treasuryAccountId,
            treasuryTxId: res.treasuryTxId
          };
        }
      }
    }

    setBankConfirmedCashouts(prev => {
      const next = { ...prev };
      for (const cid of unlockedIds) {
        if (next[cid] && !depositMeta[cid]) continue;
        const ca = auditMap.get(cid);
        const dep = depositMeta[cid];
        const base = next[cid];
        next[cid] = {
          cashoutId: cid,
          confirmedAt: base?.confirmedAt || new Date().toISOString(),
          confirmedBy: base?.confirmedBy || currentUserName || 'المحاسب',
          amount: base?.amount || ca?.cashoutAmount || ca?.bankMatchedAmount || 0,
          sourceType: base?.sourceType || ca?.bankSourceType || 'csv_xlsx',
          autoConfirmed: false,
          note:
            dep?.treasuryTxId
              ? 'ربط ذكي بكشف البنك + ترحيل للخزينة'
              : unlockedIds.length > 1
              ? 'ربط ذكي مجمّع بكشف البنك'
              : 'ربط ذكي بكشف البنك',
          treasuryAccountId: dep?.treasuryAccountId || base?.treasuryAccountId,
          treasuryTxId: dep?.treasuryTxId || base?.treasuryTxId
        };
      }
      return next;
    });

    const label = unlockedIds.join(' + ');
    appendAuditLog(
      'ربط ذكي بكشف البنك',
      `ربط الحركة ${bankRowId} بـ (${label})${
        Object.keys(depositMeta).length > 0 ? ' + ترحيل للخزينة' : ''
      }`,
      unlockedIds[0]
    );
    notify(
      unlockedIds.length > 1
        ? `تم ربط وتأكيد ${unlockedIds.length} دفعات مجمّعة (${label}) مع حركة كشف البنك.`
        : `تم ربط وتأكيد الدفعة ${label} مع حركة كشف البنك.`
    );
  };

  const handleBatchLinkBankMatches = (
    links: Array<{ bankRowId: string; cashoutIds: string[] }>
  ) => {
    if (!links || links.length === 0) return;
    const auditMap = new Map<string, CashoutForensicAuditEntry>(
      auditResult.cashoutForensicSummary.cashoutAudits.map(a => [a.cashoutId, a])
    );
    const targetTreasuryId = autoDepositOnBankMatch ? resolveEffectiveAutoTreasuryId() : '';
    const existingConfirms = bankConfirmedCashoutsRef.current;

    const bankRowUpdates: Record<string, string> = {};
    const confirmAdditions: Record<string, BankConfirmationRecord> = {};
    let linkedCashoutCount = 0;
    let depositedCount = 0;

    for (const link of links) {
      const ids = link.cashoutIds.map(id => String(id || '').trim()).filter(Boolean);
      const unlockedIds = ids.filter(cid => {
        const ca = auditMap.get(cid);
        return !isDateLockedByPeriods(ca?.date || '', lockedPeriods);
      });
      if (!link.bankRowId || unlockedIds.length === 0) continue;
      bankRowUpdates[link.bankRowId] = unlockedIds[0];

      for (const cid of unlockedIds) {
        const ca = auditMap.get(cid);
        const base = confirmAdditions[cid] || existingConfirms[cid];
        const amount = base?.amount || ca?.cashoutAmount || ca?.bankMatchedAmount || 0;
        let treasuryTxId = base?.treasuryTxId;
        let treasuryAccountId = base?.treasuryAccountId;

        if (
          autoDepositOnBankMatch &&
          amount > 0 &&
          !isCashoutInPlatformTreasury(cid) &&
          !autoDepositedIdsRef.current.has(cid)
        ) {
          autoDepositedIdsRef.current.add(cid);
          const res = depositIntoPlatformTreasury({
            cashoutId: cid,
            amount,
            preferredAccountId: targetTreasuryId,
            description: `إيداع دفعة تحصيل ${cid} (اعتماد جماعي ذكي)`,
            reference: ca?.bankMatchedRef || cid,
            bankName: ca?.bankCreditorBank,
            beneficiaryName: ca?.bankCreditorName,
            creditorIban: ca?.bankCreditorIban
          });
          if (res?.treasuryTxId) {
            treasuryTxId = res.treasuryTxId;
            treasuryAccountId = res.treasuryAccountId;
            depositedCount += 1;
          }
        }

        if (!base) linkedCashoutCount += 1;
        confirmAdditions[cid] = {
          cashoutId: cid,
          confirmedAt: base?.confirmedAt || new Date().toISOString(),
          confirmedBy: base?.confirmedBy || currentUserName || 'المحاسب',
          amount,
          sourceType: base?.sourceType || ca?.bankSourceType || 'csv_xlsx',
          autoConfirmed: false,
          note: treasuryTxId
            ? 'اعتماد ذكي جماعي + ترحيل للخزينة'
            : unlockedIds.length > 1
            ? 'اعتماد ذكي جماعي (دفعة مجمّعة)'
            : 'اعتماد ذكي جماعي بكشف البنك',
          treasuryAccountId,
          treasuryTxId
        };
      }
    }

    if (Object.keys(bankRowUpdates).length === 0) {
      notify('لا توجد اقتراحات قابلة للاعتماد (قد تكون مقفلة محاسبياً).', 'error');
      return;
    }

    setManualBankMatches(prev => ({ ...prev, ...bankRowUpdates }));
    setBankConfirmedCashouts(prev => ({ ...prev, ...confirmAdditions }));
    appendAuditLog(
      'اعتماد جماعي لمقترحات البنك',
      `تم ربط ${Object.keys(bankRowUpdates).length} حركة بنكية وتأكيد ${
        Object.keys(confirmAdditions).length
      } دفعة${depositedCount > 0 ? ` وترحيل ${depositedCount} للخزينة` : ''}`
    );
    notify(
      `تم اعتماد ${Object.keys(bankRowUpdates).length} مطابقة ذكية (${linkedCashoutCount} دفعة جديدة${
        depositedCount > 0 ? ` + ترحيل ${depositedCount} للخزينة` : ''
      }).`
    );
  };

  const handleConfirmAndDepositCashout = (
    entry: CashoutForensicAuditEntry,
    treasuryAccountId?: string
  ) => {
    const key = entry.cashoutId;
    if (!key) return;
    const locked = isDateLockedByPeriods(entry.date, lockedPeriods);
    if (locked) {
      notify(`الدفعة ${key} تقع ضمن الفترة المقفلة (${locked.label}).`, 'error');
      return;
    }
    if (isCashoutInPlatformTreasury(key)) {
      notify(`الدفعة ${key} مرحّلة بالفعل إلى خزينة التحصيلات.`, 'error');
      return;
    }
    const depositAmount = entry.bankMatchedAmount ?? entry.cashoutAmount;
    const effectiveTreasuryId = treasuryAccountId || resolveEffectiveAutoTreasuryId();
    let treasuryTxId: string | undefined;
    let resolvedTreasuryAccountId = effectiveTreasuryId || undefined;
    let resolvedTreasuryAccountName: string | undefined;
    if (depositAmount > 0) {
      const res = depositIntoPlatformTreasury({
        cashoutId: key,
        amount: depositAmount,
        preferredAccountId: effectiveTreasuryId,
        description: `إيداع دفعة تحصيل ${key}${entry.bankMatchedRef ? ` (مرجع: ${entry.bankMatchedRef})` : ''}`,
        reference: entry.bankMatchedRef || key,
        bankName: entry.bankCreditorBank,
        beneficiaryName: entry.bankCreditorName,
        creditorIban: entry.bankCreditorIban
      });
      treasuryTxId = res?.treasuryTxId;
      if (res?.treasuryAccountId) {
        resolvedTreasuryAccountId = res.treasuryAccountId;
      }
      if (res?.treasuryAccountName) {
        resolvedTreasuryAccountName = res.treasuryAccountName;
      }
    }
    setBankConfirmedCashouts(prev => {
      const existing = prev[key];
      return {
        ...prev,
        [key]: {
          ...(existing || {}),
          cashoutId: key,
          confirmedAt: existing?.confirmedAt || new Date().toISOString(),
          confirmedBy: currentUserName || existing?.confirmedBy || 'المحاسب',
          amount: depositAmount,
          transactionId: existing?.transactionId || entry.bankMatchedRef,
          creditorIban: existing?.creditorIban || entry.bankCreditorIban,
          sourceType: existing?.sourceType || entry.bankSourceType,
          note: treasuryTxId
            ? resolvedTreasuryAccountName
              ? `مرحّل لخزينة: ${resolvedTreasuryAccountName}`
              : 'مؤكد ومرحّل للخزينة'
            : 'تأكيد دخول البنك',
          treasuryAccountId: resolvedTreasuryAccountId,
          treasuryTxId
        }
      };
    });
    appendAuditLog(
      treasuryTxId ? 'تأكيد وترحيل للخزينة' : 'تأكيد وصول البنك',
      `الدفعة ${key} بمبلغ ${formatEgp(depositAmount)}${
        resolvedTreasuryAccountName ? ` ← ${resolvedTreasuryAccountName}` : ''
      }`,
      key
    );
    notify(
      treasuryTxId
        ? `تم ترحيل الدفعة ${key} (${formatEgp(depositAmount)}) إلى خزينة «${
            resolvedTreasuryAccountName || 'الحساب البنكي'
          }» وتحديث سجل أوردراتها.`
        : `تعذّر ترحيل الدفعة ${key} للخزينة — تأكد من وجود حساب خزينة فعّال.`,
      treasuryTxId ? 'success' : 'error'
    );
  };

  const handleAddClaimTicket = (
    draft: Omit<CodClaimTicket, 'id' | 'ticketNumber' | 'openedAt' | 'updatedAt'>
  ) => {
    const nowIso = new Date().toISOString();
    const datePart = nowIso.slice(0, 10).replace(/-/g, '');
    const seq = String(claimTickets.length + 1).padStart(3, '0');
    const ticket: CodClaimTicket = {
      ...draft,
      id: `clm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ticketNumber: `CLM-${datePart}-${seq}`,
      openedAt: nowIso,
      updatedAt: nowIso,
      openedBy: draft.openedBy || currentUserName || 'المحاسب'
    };
    setClaimTickets(prev => [ticket, ...prev]);
    appendAuditLog('فتح تذكرة مطالبة', `${ticket.ticketNumber}: ${ticket.title} (${formatEgp(ticket.amount)})`, ticket.ticketNumber);
    notify(`تم فتح تذكرة مطالبة ${ticket.ticketNumber} بقيمة ${formatEgp(ticket.amount)}.`);
  };

  const handleUpdateClaimTicket = (id: string, patch: Partial<CodClaimTicket>) => {
    setClaimTickets(prev =>
      prev.map(t =>
        t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t
      )
    );
  };

  const handleDeleteClaimTicket = (id: string) => {
    setClaimTickets(prev => prev.filter(t => t.id !== id));
    notify('تم حذف تذكرة المطالبة.');
  };

  const handleAutoCloseClaimTickets = (
    matches: Array<{ ticketId: string; reason: string }>
  ) => {
    if (matches.length === 0) return;
    const reasonById = new Map(matches.map(m => [m.ticketId, m.reason]));
    const nowIso = new Date().toISOString();
    setClaimTickets(prev =>
      prev.map(t => {
        const reason = reasonById.get(t.id);
        if (!reason) return t;
        return {
          ...t,
          status: 'compensated',
          autoClosedAt: nowIso,
          updatedAt: nowIso,
          autoClosedReason: reason
        };
      })
    );
    appendAuditLog('إغلاق تلقائي لمطالبات', `إغلاق ${matches.length} تذكرة بعد ظهور تعويضها بالشيتات`);
    notify(`تم إغلاق ${matches.length} مطالبة تلقائياً بعد ظهور تعويضها/تحصيلها في الشيتات.`);
  };

  const openClaimFromUnifiedError = (err: UnifiedErrorRecord) => {
    const categoryMap: Record<UnifiedErrorRecord['category'], CodClaimCategory> = {
      untransferred_cod: 'untransferred_cod',
      amount_or_bank_variance: 'cashout_shortfall',
      fee_anomaly: 'fee_overcharge',
      missing_compensation: 'missing_compensation',
      logistics_or_pickup: 'stuck_return',
      fraud_or_price: 'other',
      unlinked_order: 'other'
    };
    handleAddClaimTicket({
      category: categoryMap[err.category] || 'other',
      carrierName:
        err.sheetRow?.carrierName ||
        CARRIER_PRESETS[activeCarrierPreset]?.orderCarrierName ||
        'بوسطة',
      trackingKey: err.trackingKey,
      cashoutId: err.cashoutId,
      amount: Math.max(0, err.financialImpact),
      title: err.title || err.categoryLabel,
      status: 'new',
      notes: `${err.customerName ? `العميل: ${err.customerName} — ` : ''}${err.description}`,
      openedBy: currentUserName || 'المحاسب'
    });
    setWorkspaceView('audit');
    setActiveTab('claims_tracker');
  };

  const openClaimFromForensicCashout = (entry: CashoutForensicAuditEntry) => {
    const isBankIssue =
      entry.bankMatchStatus === 'bank_missing_deposit' ||
      entry.bankMatchStatus === 'bank_short_deposit' ||
      entry.bankMatchStatus === 'bank_rejected_advice';
    const claimedAmount = isBankIssue
      ? entry.bankMatchStatus === 'bank_short_deposit'
        ? Math.abs(entry.bankDepositDiff || 0)
        : entry.cashoutAmount
      : Math.abs(entry.unexplainedVariance || 0);
    handleAddClaimTicket({
      category: isBankIssue ? 'bank_missing_deposit' : 'cashout_shortfall',
      carrierName: CARRIER_PRESETS[activeCarrierPreset]?.orderCarrierName || 'بوسطة',
      cashoutId: entry.cashoutId,
      amount: Math.max(0, claimedAmount),
      title: isBankIssue
        ? `مشكلة تحويل بنكي للدفعة ${entry.cashoutId}`
        : `عجز في دفعة التحويل ${entry.cashoutId}`,
      status: 'new',
      notes: entry.reasonSummary,
      openedBy: currentUserName || 'المحاسب'
    });
    setActiveTab('claims_tracker');
  };

  const openClaimFromPriority = (prio: DailyPriorityAction) => {
    if (prio.claimCategory) {
      handleAddClaimTicket({
        category: prio.claimCategory,
        carrierName: CARRIER_PRESETS[activeCarrierPreset]?.orderCarrierName || 'بوسطة',
        amount: Math.max(0, prio.amount),
        title: prio.title,
        status: 'new',
        notes: prio.subtitle,
        openedBy: currentUserName || 'المحاسب'
      });
      setWorkspaceView('audit');
      setActiveTab('claims_tracker');
    } else {
      jumpToAuditTab(prio.targetTab as AuditTabId);
    }
  };

  const handleRunLiveTrackingCheck = async (
    items: Array<{ trackingKey: string; carrierHint?: string }>
  ) => {
    if (isLiveChecking || items.length === 0) return;
    setIsLiveChecking(true);
    setLiveCheckProgress({ done: 0, total: Math.min(items.length, 20) });
    try {
      const results = await runLiveTrackingBatch({
        items,
        bostaConfig: settings?.bostaConfig,
        turboConfig: settings?.turboConfig,
        maxItems: 20,
        onItemComplete: (res, done, total) => {
          setLiveCheckProgress({ done, total });
          setLiveTrackingMap(prev => ({
            ...prev,
            [res.trackingKey.toUpperCase()]: res
          }));
        }
      });
      const vals = Object.values(results);
      const okCount = vals.filter(v => v.success).length;
      const deliveredCount = vals.filter(v => v.bucket === 'delivered').length;
      notify(
        `تم فحص ${okCount}/${vals.length} شحنة حياً من API${
          deliveredCount > 0 ? ` — اكتشفنا ${deliveredCount} شحنة تم تسليمها فعلياً!` : '.'
        }`
      );
    } catch {
      notify('تعذر إتمام الفحص الحي للشحنات.', 'error');
    } finally {
      setIsLiveChecking(false);
      setLiveCheckProgress(null);
    }
  };

  // Merge headers from primary shipment sheets (exclude ledger/pickup/credits sheets unless no primary sheet exists)
  const allHeaders = useMemo(() => {
    const set = new Set<string>();
    const primarySheets = uploadedFiles.filter(
      f =>
        f.role !== 'transactions' &&
        f.role !== 'compensations' &&
        f.role !== 'pickup_requests' &&
        f.role !== 'bosta_credits'
    );
    const source = primarySheets.length > 0 ? primarySheets : uploadedFiles;
    source.forEach(f => f.headers.forEach(h => set.add(h)));
    return Array.from(set);
  }, [uploadedFiles]);

  const availableCarriers = useMemo(() => {
    const set = new Set<string>();
    orders.forEach(o => {
      if (o.shippingCompany && o.shippingCompany !== 'كاشير - بيع مباشر') {
        set.add(o.shippingCompany);
      }
    });
    Object.values(savedProfiles).forEach(p => {
      if (p.carrierName && p.carrierName !== 'all') set.add(p.carrierName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [orders, savedProfiles]);

  useEffect(() => {
    if (allHeaders.length === 0) return;
    const profileKey = carrierFilter === 'all' ? '__default__' : carrierFilter;
    const saved = savedProfiles[profileKey] || savedProfiles['__default__'];
    setMapping(autoDetectSheetMapping(allHeaders, saved, activeCarrierPreset));
  }, [allHeaders, carrierFilter, activeCarrierPreset]);

  useEffect(() => {
    if (treasuryAccounts.length > 0 && !selectedTreasuryId) {
      const def = treasuryAccounts.find(a => a.isDefault) || treasuryAccounts[0];
      if (def) setSelectedTreasuryId(def.id);
    }
  }, [treasuryAccounts, selectedTreasuryId]);

  const unifiedPricedProductsCount = useMemo(() => {
    return (settings?.products || []).filter(p => (p.price || 0) > 0 || (p.variants || []).some(v => (v.price || 0) > 0)).length;
  }, [settings?.products]);

  const auditResult = useMemo(() => {
    return runTwoWayCodAudit({
      orders,
      settings,
      uploadedFiles,
      mapping,
      toleranceEgp: Math.max(0, Number(toleranceEgp) || 0),
      graceDaysForInTransit: Math.max(1, Number(graceDays) || 1),
      maxExpectedShippingFee: Math.max(0, Number(maxExpectedShippingFee) || 110),
      zoneRates,
      carrierFilter,
      sheetBrandFilter,
      matchWithStoreOrders,
      enableProductPriceAudit,
      productPriceAuditSource,
      manualMatches,
      manualCreditTrackingMap,
      manualBankMatches,
      expectedCreditorIban,
      carrierPreset: activeCarrierPreset
    });
  }, [
    orders,
    settings,
    uploadedFiles,
    mapping,
    toleranceEgp,
    graceDays,
    maxExpectedShippingFee,
    zoneRates,
    carrierFilter,
    sheetBrandFilter,
    matchWithStoreOrders,
    enableProductPriceAudit,
    productPriceAuditSource,
    manualMatches,
    manualCreditTrackingMap,
    manualBankMatches,
    expectedCreditorIban,
    activeCarrierPreset
  ]);

  const unifiedErrorsCount = useMemo(
    () => collectUnifiedErrors(auditResult, storeName).length,
    [auditResult, storeName]
  );

  const cashFlowForecast = useMemo(
    () => buildCodCashFlowForecast({ auditResult, bankConfirmedCashouts, horizonDays: 14 }),
    [auditResult, bankConfirmedCashouts]
  );

  const roiSummary = useMemo(
    () =>
      computeCodRoiRecovered({
        auditResult,
        claimTickets,
        bankConfirmedCashouts,
        scannedReturnAwbs
      }),
    [auditResult, claimTickets, bankConfirmedCashouts, scannedReturnAwbs]
  );

  const fraudBlacklistPhonesSet = useMemo(() => {
    const norm10 = (p: string) => String(p || '').replace(/\D/g, '').slice(-10);
    const set = new Set<string>();
    for (const e of getStoredBlacklist(storeId)) {
      const k = norm10(e.phone);
      if (k) set.add(k);
    }
    for (const e of settings?.fraudBlacklist || []) {
      const k = norm10(e.phone);
      if (k) set.add(k);
    }
    return set;
  }, [storeId, settings?.fraudBlacklist, fraudBlacklistVersion]);

  useEffect(() => {
    if (!hasHydratedStorageRef.current || uploadedFiles.length === 0) return;
    for (const entry of auditResult.cashoutForensicSummary.cashoutAudits) {
      if (
        entry.bankMatchStatus === 'bank_rejected_advice' ||
        entry.bankIbanMismatch
      ) {
        const alertKey = `${entry.cashoutId}_${entry.bankMatchStatus}_${entry.bankIbanMismatch ? 'iban' : 'rej'}`;
        if (notifiedBankAlertsRef.current.has(alertKey)) continue;
        notifiedBankAlertsRef.current.add(alertKey);
        const title = entry.bankIbanMismatch
          ? `تحذير IBAN غير مطابق للدفعة ${entry.cashoutId}`
          : `رفض بنكي لإيصال تحويل ${entry.cashoutId}`;
        notificationService.triggerNotification({
          title,
          body: `${entry.reasonSummary || 'راجع مطابقة البنك فوراً'} — المبلغ: ${formatEgp(entry.cashoutAmount)}`,
          type: 'treasury',
          amount: entry.cashoutAmount
        });
      }
    }
  }, [auditResult.cashoutForensicSummary.cashoutAudits, uploadedFiles.length]);

  const handleToggleDailyAutoAudit = (enabled: boolean) => {
    try {
      window.localStorage.setItem(
        `cod_daily_auto_audit_enabled_${storeId}`,
        enabled ? 'on' : 'off'
      );
    } catch {
      // Ignore storage errors
    }
    setDailyAutoAuditEnabled(enabled);
    notify(
      enabled
        ? 'تم تفعيل نظام المقارنة الآلي اليومي لفواتير الشحن وتنبيه المسؤول تلقائياً.'
        : 'تم إيقاف التنبيه اليومي التلقائي (يمكنك تشغيل الفحص يدوياً في أي وقت).'
    );
  };

  const runDailyAutomatedAudit = async (opts?: {
    manual?: boolean;
    dispatchToAdmin?: boolean;
  }) => {
    const summary = computeDailyAutomatedAuditSummary(auditResult);
    const nowIso = new Date().toISOString();
    try {
      window.localStorage.setItem(`cod_last_daily_audit_at_${storeId}`, nowIso);
      window.localStorage.setItem(
        `cod_daily_audit_sig_${storeId}`,
        `${summary.dateKey}_${summary.totalActionableIssuesCount}_${summary.totalLeakageAmount}`
      );
    } catch {
      // Ignore storage errors
    }
    setLastDailyAuditAt(nowIso);

    if (summary.totalActionableIssuesCount > 0) {
      const parts: string[] = [];
      if (summary.priceDiscrepancyCount > 0) {
        parts.push(
          `${summary.priceDiscrepancyCount} فرق سعر/تحصيل (${formatEgp(
            summary.priceDiscrepancyAmount
          )})`
        );
      }
      if (summary.commissionOverchargeCount > 0) {
        parts.push(
          `${summary.commissionOverchargeCount} عمولة/شحن زائد (${formatEgp(
            summary.commissionOverchargeAmount
          )})`
        );
      }
      if (summary.formulaMismatchCount > 0) {
        parts.push(
          `${summary.formulaMismatchCount} فرق معادلة فاتورة (${formatEgp(
            summary.formulaMismatchAmount
          )})`
        );
      }
      const bodyText = `فحص ${summary.scannedWaybillsCount} بوليصة اكتشف: ${parts.join(
        ' · '
      )} — إجمالي الفروقات: ${formatEgp(summary.totalLeakageAmount)}`;

      notificationService.triggerNotification({
        title: `تنبيه كاشف التحصيلات اليومي: ${summary.totalActionableIssuesCount} فرق أسعار وعمولات شحن`,
        body: bodyText,
        type: 'treasury',
        amount: summary.totalLeakageAmount
      });
      appendAuditLog('فحص آلي يومي لفواتير الشحن', bodyText);
      if (opts?.manual && !opts?.dispatchToAdmin) {
        notify(`تم فحص الفواتير وتنبيه المسؤول: ${bodyText}`);
      }
    } else if (opts?.manual && !opts?.dispatchToAdmin) {
      notify(
        `تم فحص ${summary.scannedWaybillsCount} بوليصة — لا توجد فروق أسعار أو عمولات شحن محتسبة بالخطأ.`
      );
    }

    if (opts?.dispatchToAdmin) {
      await handleSendExecutiveDigest();
    }
  };

  // Automated Daily Comparison of Carrier Invoices vs Store Records (runs automatically once per day or when new discrepancies appear)
  useEffect(() => {
    if (!isStorageHydrated || !hasHydratedStorageRef.current || uploadedFiles.length === 0) return;
    if (!dailyAutoAuditEnabled) return;

    const summary = computeDailyAutomatedAuditSummary(auditResult);
    if (summary.scannedWaybillsCount === 0 || summary.totalActionableIssuesCount === 0) return;

    const currentSig = `${summary.dateKey}_${summary.totalActionableIssuesCount}_${summary.totalLeakageAmount}`;
    let prevSig = '';
    try {
      prevSig = window.localStorage.getItem(`cod_daily_audit_sig_${storeId}`) || '';
    } catch {
      prevSig = '';
    }
    if (prevSig === currentSig) return;

    void runDailyAutomatedAudit({ manual: false, dispatchToAdmin: false });
  }, [
    isStorageHydrated,
    uploadedFiles.length,
    dailyAutoAuditEnabled,
    auditResult,
    storeId
  ]);

  // Auto-link high-confidence smart bank matches & auto-verify exact matches + auto-deposit to Platform Collections Treasury on invoice arrival
  useEffect(() => {
    if (
      !isStorageHydrated ||
      !hasHydratedStorageRef.current ||
      !auditResult.cashoutForensicSummary.hasBankStatementSheet
    ) {
      return;
    }

    // Step 1: Automatically link high-confidence bank fee / ±day smart suggestions
    const autoSugLinks: Record<string, string> = {};
    for (const sug of auditResult.cashoutForensicSummary.bankSuggestedMatches || []) {
      if (sug.confidence !== 'high') continue;
      if (!sug.bankRowId || !sug.cashoutIds?.length) continue;
      if (manualBankMatches[sug.bankRowId] || autoLinkedSuggestionRowIdsRef.current.has(sug.bankRowId)) {
        continue;
      }
      const primaryId = sug.cashoutIds[0];
      const ca = auditResult.cashoutForensicSummary.cashoutAudits.find(
        a => a.cashoutId === primaryId
      );
      if (ca && (ca.bankIbanMismatch || isDateLockedByPeriods(ca.date, lockedPeriods))) continue;
      autoLinkedSuggestionRowIdsRef.current.add(sug.bankRowId);
      autoSugLinks[sug.bankRowId] = primaryId;
    }
    if (Object.keys(autoSugLinks).length > 0) {
      setManualBankMatches(prev => ({ ...prev, ...autoSugLinks }));
    }

    const existingMap = bankConfirmedCashoutsRef.current;
    const targetTreasuryId = autoDepositOnBankMatch ? resolveEffectiveAutoTreasuryId() : '';
    const additions: Record<string, BankConfirmationRecord> = {};
    let autoConfirmedCount = 0;
    let autoConfirmedTotal = 0;
    let autoDepositedCount = 0;
    let autoDepositedTotal = 0;

    for (const entry of auditResult.cashoutForensicSummary.cashoutAudits) {
      if (entry.bankMatchStatus !== 'bank_matched_exact') continue;
      if (entry.bankIbanMismatch) continue;
      if (isDateLockedByPeriods(entry.date, lockedPeriods)) continue;

      const existing = existingMap[entry.cashoutId];
      const needsConfirm = !existing;
      const isCombined = (entry.bankCombinedCashoutIds?.length || 0) > 1;
      const confirmedAmount = isCombined
        ? entry.cashoutAmount
        : entry.bankMatchedAmount ?? entry.cashoutAmount;

      const alreadyInPlatformTreasury = isCashoutInPlatformTreasury(entry.cashoutId);
      const needsDeposit =
        Boolean(autoDepositOnBankMatch) &&
        confirmedAmount > 0 &&
        !alreadyInPlatformTreasury &&
        !autoDepositedIdsRef.current.has(entry.cashoutId);

      if (!needsConfirm && !needsDeposit) continue;

      let treasuryTxId = existing?.treasuryTxId;
      let treasuryAccountId = existing?.treasuryAccountId;
      let depositedAccountName: string | undefined;

      if (needsDeposit) {
        autoDepositedIdsRef.current.add(entry.cashoutId);
        const res = depositIntoPlatformTreasury({
          cashoutId: entry.cashoutId,
          amount: confirmedAmount,
          preferredAccountId: targetTreasuryId,
          description: `إيداع تلقائي لدفعة ${entry.cashoutId}${
            entry.bankMatchedRef ? ` (مرجع: ${entry.bankMatchedRef})` : ''
          }`,
          reference: entry.bankMatchedRef || entry.cashoutId,
          bankName: entry.bankCreditorBank,
          beneficiaryName: entry.bankCreditorName,
          creditorIban: entry.bankCreditorIban
        });
        if (res?.treasuryTxId) {
          treasuryTxId = res.treasuryTxId;
          treasuryAccountId = res.treasuryAccountId;
          depositedAccountName = res.treasuryAccountName;
          autoDepositedCount += 1;
          autoDepositedTotal += confirmedAmount;
        }
      }

      if (needsConfirm) {
        autoConfirmedCount += 1;
        autoConfirmedTotal += confirmedAmount;
      }

      const sourceType = existing?.sourceType || entry.bankSourceType || 'csv_xlsx';
      const autoLabel =
        sourceType === 'pdf_ach'
          ? 'تأكيد آلي (EG-ACH PDF)'
          : sourceType === 'receipt_ocr'
          ? 'تأكيد آلي (إيصال OCR)'
          : sourceType === 'bank_sms'
          ? 'تأكيد آلي (رسالة بنك)'
          : 'تأكيد آلي (كشف البنك)';

      additions[entry.cashoutId] = {
        cashoutId: entry.cashoutId,
        confirmedAt: existing?.confirmedAt || new Date().toISOString(),
        confirmedBy: existing?.confirmedBy || autoLabel,
        amount: existing?.amount || confirmedAmount,
        transactionId: existing?.transactionId || entry.bankMatchedRef,
        creditorIban: existing?.creditorIban || entry.bankCreditorIban,
        sourceType,
        autoConfirmed: existing ? existing.autoConfirmed : true,
        treasuryAccountId,
        treasuryTxId,
        note: depositedAccountName
          ? `مرحّل لخزينة: ${depositedAccountName}`
          : treasuryTxId
          ? 'تم التحقق تلقائياً من البنك + الترحيل لخزينة التحصيلات'
          : existing?.note || 'تم التحقق تلقائياً من مستند البنك'
      };
    }

    if (Object.keys(additions).length === 0) return;

    setBankConfirmedCashouts(prev => ({ ...prev, ...additions }));
    if (autoConfirmedCount > 0 || autoDepositedCount > 0) {
      const parts: string[] = [];
      if (autoConfirmedCount > 0) {
        parts.push(
          `تأكيد وصول ${autoConfirmedCount} دفعة تلقائياً (${formatEgp(
            Math.round(autoConfirmedTotal * 100) / 100
          )})`
        );
      }
      if (autoDepositedCount > 0) {
        parts.push(
          `ترحيل ${autoDepositedCount} دفعة (${formatEgp(
            Math.round(autoDepositedTotal * 100) / 100
          )}) تلقائياً إلى خزينة التحصيلات`
        );
      }
      const msg = `تم ${parts.join(' و ')}.`;
      appendAuditLog('تأكيد وترحيل بنكي تلقائي', msg);
      notify(msg);
    }
  }, [
    isStorageHydrated,
    auditResult.cashoutForensicSummary.hasBankStatementSheet,
    auditResult.cashoutForensicSummary.cashoutAudits,
    auditResult.cashoutForensicSummary.bankSuggestedMatches,
    manualBankMatches,
    autoDepositOnBankMatch,
    autoDepositTreasuryId,
    lockedPeriods
  ]);

  // Automatically consolidate duplicate platform bank accounts where one has full IBAN (EG...) and another has the embedded raw account number
  useEffect(() => {
    if (!isStorageHydrated || !hasHydratedStorageRef.current) return;
    if (platformTreasuryAccounts.length < 2) return;

    const normStr = (v?: string) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const richnessScore = (acc: CodPlatformTreasuryAccount) => {
      let score = 0;
      if (acc.bankName) score += 4;
      if (acc.beneficiaryName) score += 4;
      if ((acc.iban || '').toUpperCase().startsWith('EG')) score += 3;
      if (acc.iban) score += 1;
      if (acc.name.startsWith('حساب بنكي (')) score -= 3;
      if (acc.name.startsWith('خزينة التحصيلات البنكية')) score -= 4;
      return score;
    };

    const sorted = [...platformTreasuryAccounts].sort(
      (a, b) => richnessScore(b) - richnessScore(a)
    );
    const mergedAccounts: CodPlatformTreasuryAccount[] = [];
    const redirectMap = new Map<string, { targetId: string; targetName: string }>();

    for (const acc of sorted) {
      const match = mergedAccounts.find(canonical => {
        if (areSameBankAccountIdentifiers(canonical.iban, acc.iban)) return true;
        if (
          canonical.bankName &&
          acc.bankName &&
          canonical.beneficiaryName &&
          acc.beneficiaryName &&
          normStr(canonical.bankName) === normStr(acc.bankName) &&
          normStr(canonical.beneficiaryName) === normStr(acc.beneficiaryName)
        ) {
          return true;
        }
        return false;
      });

      if (match) {
        match.balance = Math.round(((match.balance || 0) + (acc.balance || 0)) * 100) / 100;
        match.totalDeposited =
          Math.round(((match.totalDeposited || 0) + (acc.totalDeposited || 0)) * 100) / 100;
        match.totalPaidOutToMerchants =
          Math.round(
            ((match.totalPaidOutToMerchants || 0) + (acc.totalPaidOutToMerchants || 0)) * 100
          ) / 100;
        if (acc.bankName && !match.bankName) match.bankName = acc.bankName;
        if (acc.beneficiaryName && !match.beneficiaryName) match.beneficiaryName = acc.beneficiaryName;
        if (
          acc.iban &&
          (!match.iban ||
            (acc.iban.toUpperCase().startsWith('EG') && !match.iban.toUpperCase().startsWith('EG')) ||
            acc.iban.length > match.iban.length)
        ) {
          match.iban = acc.iban;
        }
        match.updatedAt = new Date().toISOString();
        redirectMap.set(acc.id, { targetId: match.id, targetName: match.name });
      } else {
        mergedAccounts.push({ ...acc });
      }
    }

    if (redirectMap.size === 0) return;

    const nextTxs = platformTreasuryTransactionsRef.current.map(tx => {
      const redir = redirectMap.get(tx.accountId);
      if (!redir) return tx;
      return {
        ...tx,
        accountId: redir.targetId,
        accountName: redir.targetName
      };
    });

    platformTreasuryAccountsRef.current = mergedAccounts;
    platformTreasuryTransactionsRef.current = nextTxs;
    setPlatformTreasuryAccounts(mergedAccounts);
    setPlatformTreasuryTransactions(nextTxs);

    setBankConfirmedCashouts(prev => {
      let changed = false;
      const next = { ...prev };
      Object.keys(next).forEach(cid => {
        const rec = next[cid];
        if (!rec?.treasuryAccountId) return;
        const redir = redirectMap.get(rec.treasuryAccountId);
        if (redir) {
          changed = true;
          next[cid] = {
            ...rec,
            treasuryAccountId: redir.targetId,
            note: `مرحّل لخزينة: ${redir.targetName}`
          };
        }
      });
      return changed ? next : prev;
    });

    appendAuditLog(
      'دمج تلقائي لحسابات بنكية متطابقة',
      `تم توحيد ${redirectMap.size} حساب برقم حساب محلي داخل نفس الـ IBAN في خزينة التحصيلات`
    );
  }, [isStorageHydrated, platformTreasuryAccounts]);

  // --- Feature 2: Smart Suggested Order Links (Phone+Date / Amount+Name) ---
  const suggestedOrderMatchRows = useMemo(() => {
    return auditResult.sheetRows.filter(
      r => !r.matchedOrder && r.suggestedOrderMatch && r.category !== 'duplicate'
    );
  }, [auditResult.sheetRows]);

  const handleBatchLinkSuggestedOrders = (rowsToLink: SheetAuditRow[]) => {
    if (!rowsToLink.length) return;
    const additions: Record<string, string> = {};
    let count = 0;
    for (const r of rowsToLink) {
      if (!r.suggestedOrderMatch) continue;
      const rowKey = r.trackingKey || r.id;
      if (rowKey) {
        additions[rowKey] = r.suggestedOrderMatch.orderId;
        count += 1;
      }
    }
    if (count === 0) return;
    setManualMatches(prev => ({ ...prev, ...additions }));
    appendAuditLog(
      'ربط ذكي للأوردرات المقترحة',
      `تم ربط ${count} بوليصة بأوردرات المتجر المقترحة تلقائياً`
    );
    notify(`تم ربط ${count} بوليصة بأوردرات المتجر بنجاح، وتحديث سجل عملياتها تلقائياً.`);
  };

  const settingsWithLivePlatformTreasury = useMemo<Settings>(() => {
    return {
      ...settings,
      codCloudState: {
        ...(settings?.codCloudState || {
          bankConfirmedCashouts: {},
          manualMatches: {},
          manualCreditTrackingMap: {},
          walletLedgerEntries: [],
          claimTickets: [],
          updatedAt: ''
        }),
        platformTreasuryAccounts,
        platformTreasuryTransactions
      }
    };
  }, [settings, platformTreasuryAccounts, platformTreasuryTransactions]);

  // --- Feature 3: Auto-Sync COD Operations Snapshot onto Store Orders ---
  useEffect(() => {
    if (!onSyncOrdersCodOperations || !matchWithStoreOrders) return;
    const matchedRows = auditResult.sheetRows.filter(
      r => r.matchedOrder && r.category !== 'duplicate'
    );
    if (matchedRows.length === 0) return;

    const updates: Array<{
      orderId: string;
      waybillNumber?: string;
      codOperations: OrderCodOperationsSnapshot;
      flexShip?: {
        enableFlexShip: boolean;
        flexShipFee: number;
        flexShipCompanyFee: number;
        flexShipFeePaidByCustomer: boolean;
      };
    }> = [];
    const seenOrderIds = new Set<string>();
    const sigParts: string[] = [];

    for (const row of matchedRows) {
      const ord = row.matchedOrder;
      if (!ord || seenOrderIds.has(ord.id)) continue;
      seenOrderIds.add(ord.id);
      const dossier = buildOrder360Dossier({
        order: ord,
        sheetRow: row,
        auditResult,
        bankConfirmedCashouts,
        claims: claimTickets,
        treasury: { accounts: treasuryAccounts, transactions: treasuryTransactions },
        treasuryAccounts,
        wallet: storeWallet,
        settings: settingsWithLivePlatformTreasury
      });
      const snapshot = buildOrderCodOperationsSnapshot(dossier);
      const resolvedFlex = resolveSheetFlexShipOrderFields(
        row,
        settingsWithLivePlatformTreasury,
        ord
      );
      const flexPayload = resolvedFlex.hasExplicitSheetSignal
        ? {
            enableFlexShip: resolvedFlex.enableFlexShip,
            flexShipFee: resolvedFlex.flexShipFee,
            flexShipCompanyFee: resolvedFlex.flexShipCompanyFee,
            flexShipFeePaidByCustomer: resolvedFlex.flexShipFeePaidByCustomer
          }
        : undefined;
      updates.push({
        orderId: ord.id,
        waybillNumber: row.trackingKey || undefined,
        codOperations: snapshot,
        ...(flexPayload ? { flexShip: flexPayload } : {})
      });
      sigParts.push(
        `${ord.id}:${snapshot.lifecycleStage}:${snapshot.cashoutId || ''}:${snapshot.bankVerified ? 1 : 0}:${snapshot.treasuryDeposited ? 1 : 0}:${snapshot.treasuryAccountName || ''}:${snapshot.sheetNetPayout}:${snapshot.adjustmentsTotal || 0}:${snapshot.activeClaimId || ''}:${flexPayload ? `${flexPayload.enableFlexShip ? 1 : 0},${flexPayload.flexShipFee},${flexPayload.flexShipCompanyFee},${flexPayload.flexShipFeePaidByCustomer ? 1 : 0}` : ''}`
      );
    }

    const nextSig = sigParts.join('|');
    if (nextSig === lastCodOrdersSyncSigRef.current) return;
    lastCodOrdersSyncSigRef.current = nextSig;
    onSyncOrdersCodOperations(updates);
  }, [
    auditResult,
    bankConfirmedCashouts,
    claimTickets,
    treasuryAccounts,
    treasuryTransactions,
    storeWallet,
    settingsWithLivePlatformTreasury,
    matchWithStoreOrders
  ]);

  // --- Feature 6: Unified 360° Omnibox Search ---
  const omniboxSearchHits = useMemo(() => {
    if (searchQuery.trim().length < 2) return [];
    return searchOrder360Entities({
      query: searchQuery,
      orders,
      auditResult,
      bankConfirmedCashouts,
      claims: claimTickets,
      limit: 10
    });
  }, [searchQuery, orders, auditResult, bankConfirmedCashouts, claimTickets]);

  const handleFetchCarrierApi = async () => {
    if (isFetchingCarrierApi) return;
    setIsFetchingCarrierApi(true);
    setParseProgress({ percent: 20, label: 'جاري سحب الشحنات والتسويات الحية من Bosta API...' });
    try {
      const res = await fetchBostaDeliveriesAsUploadedFile({
        bostaConfig: settings?.bostaConfig,
        maxPages: 5,
        perPage: 100,
        onProgress: (page, count) => {
          setParseProgress({
            percent: Math.min(92, 20 + page * 14),
            label: `جاري سحب صفحة ${page} (${count} شحنة) من Bosta API...`
          });
        }
      });
      if (!res.file) {
        notify(res.error || 'تعذر جلب شحنات من Bosta API.', 'error');
        return;
      }
      setUploadedFiles(prev => [
        ...prev.filter(f => !f.id.startsWith('api_bosta_')),
        res.file!
      ]);
      setActiveCarrierPreset('bosta');
      setWorkspaceView('audit');
      appendAuditLog(
        'جلب مباشر من Bosta API',
        `تم استيراد ${res.totalFetched} شحنة حية من بوسطة للمطابقة الفورية`
      );
      notify(`تم جلب ${res.totalFetched.toLocaleString('en-US')} شحنة حية من Bosta API ودمجها في الكاشف.`);
    } catch {
      notify('حدث خطأ غير متوقع أثناء سحب الشحنات من Bosta API.', 'error');
    } finally {
      setIsFetchingCarrierApi(false);
      setParseProgress(null);
    }
  };

  const handleSaveSnapshot = (label?: string) => {
    const snap = createCodPeriodSnapshot({
      auditResult,
      bankConfirmedCashouts,
      actor: currentUserName || 'المحاسب',
      label
    });
    setPeriodSnapshots(prev => [snap, ...prev].slice(0, 6));
    appendAuditLog(
      'حفظ لقطة فترة للمقارنة',
      `${snap.label} (${Object.keys(snap.rowMap).length} بوليصة)`,
      snap.id
    );
    notify(`تم حفظ لقطة "${snap.label}" للمقارنة مع الرفعات القادمة.`);
  };

  const handleLockPeriod = (params: {
    label: string;
    fromDate: string;
    toDate: string;
    notes?: string;
  }) => {
    const totalConfirmedEgp = Object.values(bankConfirmedCashouts).reduce((sum, rec) => {
      const day = (rec.confirmedAt || '').slice(0, 10);
      if (day && day >= params.fromDate && day <= params.toDate) {
        return sum + (Number(rec.amount) || 0);
      }
      return sum;
    }, 0);
    const lock: CodLockedPeriod = {
      id: `lock_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: params.label.trim() || `فترة ${params.fromDate} → ${params.toDate}`,
      fromDate: params.fromDate,
      toDate: params.toDate,
      lockedAt: new Date().toISOString(),
      lockedBy: currentUserName || 'المحاسب',
      totalConfirmedEgp: Math.round(totalConfirmedEgp * 100) / 100,
      notes: params.notes?.trim() || undefined
    };
    setLockedPeriods(prev => [lock, ...prev]);
    appendAuditLog(
      'إقفال فترة محاسبية',
      `${lock.label} (${lock.fromDate} إلى ${lock.toDate})`,
      lock.id
    );
    notify(`تم إقفال الفترة المحاسبية "${lock.label}" ومنع تعديل أو عكس دفعاتها.`);
  };

  const handleUnlockPeriod = (periodId: string) => {
    const target = lockedPeriods.find(p => p.id === periodId);
    setLockedPeriods(prev => prev.filter(p => p.id !== periodId));
    if (target) {
      appendAuditLog('فك قفل فترة محاسبية', `${target.label}`, target.id);
      notify(`تم فك قفل الفترة "${target.label}".`);
    }
  };

  const handleSendExecutiveDigest = async () => {
    if (isSendingDigest) return;
    setIsSendingDigest(true);
    try {
      const msg = buildExecutiveDigestMessage({
        storeName,
        auditResult,
        claimTickets,
        forecast: cashFlowForecast,
        roi: roiSummary
      });
      const res = await sendExecutiveCodDigest({
        storeName,
        settings,
        message: msg
      });
      if (res.sentTelegram || res.sentWhatsappCount > 0) {
        const channels: string[] = [];
        if (res.sentTelegram) channels.push('تليجرام');
        if (res.sentWhatsappCount > 0) channels.push(`واتساب (${res.sentWhatsappCount})`);
        appendAuditLog('إرسال ملخص للإدارة', `تم إرسال التقرير التنفيذي عبر ${channels.join(' و ')}`);
        notify(`تم إرسال ملخص الكاشف للإدارة عبر ${channels.join(' و ')}.`);
      } else if (res.copiedFallback) {
        notify('تم نسخ ملخص الكاشف للحافظة (فعّل تليجرام أو واتساب الإدارة للإرسال التلقائي).');
      } else {
        notify(res.errors[0] || 'تعذر إرسال ملخص الإدارة.', 'error');
      }
    } finally {
      setIsSendingDigest(false);
    }
  };

  const handleBlockSingleFraudCustomer = (
    item: (typeof auditResult.customerRiskAlerts)[number]
  ) => {
    const entry: BlacklistEntry = {
      phone: item.phone,
      customerName: item.customerNames[0] || undefined,
      reason: `كاشف التحصيلات: ${item.returnedCount} مرتجع من ${item.totalOrders} (${item.returnRatePercent}%) — شحن محروق ${formatEgp(item.totalReturnedFees)}`,
      severity: item.riskLevel === 'critical' ? 'high' : 'medium',
      addedAt: new Date().toISOString(),
      addedBy: currentUserName || 'المحاسب',
      orderNumber: item.sampleTrackingKeys[0],
      tags: ['cod_hunter', 'serial_returner']
    };
    saveBlacklistEntry(entry, storeId);
    onBlockFraudCustomers?.([entry]);
    setFraudBlacklistVersion(v => v + 1);
    appendAuditLog(
      'حظر عميل في Fraud Shield',
      `${item.phone} (${item.customerNames[0] || 'عميل'}) — ${item.returnedCount} مرتجع`,
      item.phone
    );
    notify(`تم حظر رقم ${item.phone} في درع الاحتيال (Fraud Shield).`);
  };

  const handleBulkBlockCriticalFraudCustomers = () => {
    const candidates = filteredCustomerRisk.filter(item => {
      const norm10 = String(item.phone || '').replace(/\D/g, '').slice(-10);
      return (
        norm10 &&
        !fraudBlacklistPhonesSet.has(norm10) &&
        (item.riskLevel === 'critical' || item.returnRatePercent >= 75)
      );
    });
    if (candidates.length === 0) {
      notify('جميع العملاء ذوي الخطورة العالية محظورون بالفعل في Fraud Shield.');
      return;
    }
    const entries: BlacklistEntry[] = candidates.map(item => ({
      phone: item.phone,
      customerName: item.customerNames[0] || undefined,
      reason: `حظر تلقائي من كاشف التحصيلات: ${item.returnedCount} مرتجع من ${item.totalOrders} (${item.returnRatePercent}%)`,
      severity: item.riskLevel === 'critical' ? 'high' : 'medium',
      addedAt: new Date().toISOString(),
      addedBy: currentUserName || 'المحاسب',
      orderNumber: item.sampleTrackingKeys[0],
      tags: ['cod_hunter', 'serial_returner']
    }));
    for (const e of entries) {
      saveBlacklistEntry(e, storeId);
    }
    onBlockFraudCustomers?.(entries);
    setFraudBlacklistVersion(v => v + 1);
    appendAuditLog(
      'حظر جماعي في Fraud Shield',
      `تم حظر ${entries.length} عميل عالي المخاطر من سجل المرتجعات المتكررة`
    );
    notify(`تم حظر ${entries.length} رقم عالي الخطورة في درع الاحتيال (Fraud Shield).`);
  };

  useEffect(() => {
    if (uploadedFiles.length === 0) {
      setSelectedRowIds(new Set());
      return;
    }
    setSelectedRowIds(new Set(auditResult.matchedReady.map(r => r.id)));
  }, [
    uploadedFiles,
    mapping.trackingCol,
    mapping.amountMode,
    mapping.netAmountCol,
    mapping.grossAmountCol,
    mapping.feesAmountCol,
    mapping.codFeeCol,
    mapping.paymentStatusCol,
    mapping.cashoutIdCol,
    carrierFilter,
    sheetBrandFilter,
    toleranceEgp,
    matchWithStoreOrders,
    manualMatches
  ]);

  const manualCandidateOrders = useMemo(() => {
    if (!manualLinkRow) return [];
    const term = manualOrderSearch.trim().toLowerCase();
    const list = term
      ? orders.filter(
          o =>
            o.orderNumber.toLowerCase().includes(term) ||
            o.customerName.toLowerCase().includes(term) ||
            o.customerPhone.toLowerCase().includes(term) ||
            (o.waybillNumber || '').toLowerCase().includes(term) ||
            (o.bostaTrackingNumber || '').toLowerCase().includes(term)
        )
      : orders;
    return list.slice(0, 30);
  }, [manualLinkRow, manualOrderSearch, orders]);

  const parseSheetsWithWorkerFallback = async (
    sheetFiles: File[],
    forcedRole?: UploadedSheetRole
  ): Promise<UploadedSheetFile[]> => {
    if (sheetFiles.length === 0) return [];
    try {
      const buffers = await Promise.all(
        sheetFiles.map(async f => ({
          fileName: f.name,
          buffer: await f.arrayBuffer(),
          forcedRole,
          preferredPreset: activeCarrierPreset
        }))
      );
      const worker = new Worker(new URL('../workers/codAuditWorker.ts', import.meta.url), {
        type: 'module'
      });
      const requestId = `req_${Date.now()}`;
      return await new Promise<UploadedSheetFile[]>((resolve, reject) => {
        worker.onmessage = ev => {
          const data = ev.data;
          if (!data || data.requestId !== requestId) return;
          if (data.type === 'progress') {
            setParseProgress({ percent: data.percent, label: data.label });
          } else if (data.type === 'parsed_files') {
            worker.terminate();
            resolve(data.files);
          } else if (data.type === 'error') {
            worker.terminate();
            reject(new Error(data.error));
          }
        };
        worker.onerror = err => {
          worker.terminate();
          reject(err);
        };
        worker.postMessage(
          { type: 'parse_files', requestId, files: buffers },
          buffers.map(b => b.buffer)
        );
      });
    } catch {
      return parseExcelOrCsvFiles(sheetFiles, forcedRole, activeCarrierPreset);
    }
  };

  const handleFilesProcess = async (fileList: FileList | File[], forcedRole?: UploadedSheetRole) => {
    if (!fileList || fileList.length === 0) return;
    setIsParsing(true);
    setParseProgress({ percent: 5, label: 'جاري قراءة الملفات المحددة...' });
    try {
      const allFiles = Array.from(fileList);
      const pdfFiles = allFiles.filter(isPdfFile);
      const imageFiles = allFiles.filter(f => !isPdfFile(f) && isReceiptImageFile(f));
      const sheetFiles = allFiles.filter(f => !isPdfFile(f) && !isReceiptImageFile(f));

      const parsedPdf: UploadedSheetFile[] =
        pdfFiles.length > 0
          ? await parsePdfBankAdviceFiles(pdfFiles, (pct, label) =>
              setParseProgress({ percent: pct, label })
            )
          : [];

      const parsedImages: UploadedSheetFile[] =
        imageFiles.length > 0
          ? await parseReceiptImagesToBankSheets(imageFiles, (pct, label) =>
              setParseProgress({ percent: pct, label })
            )
          : [];

      const parsedSheets: UploadedSheetFile[] =
        sheetFiles.length > 0 ? await parseSheetsWithWorkerFallback(sheetFiles, forcedRole) : [];

      const parsed = [...parsedSheets, ...parsedPdf, ...parsedImages];
      if (parsed.length === 0) {
        notify('الملفات المحددة فارغة أو لم يتم استخراج أي بيانات تحويل صالحة منها.', 'error');
        return;
      }
      const incomingNames = new Set(parsed.map(f => f.fileName.trim().toLowerCase()));
      const sameNameRemovedCount = uploadedFiles.filter(f =>
        incomingNames.has(f.fileName.trim().toLowerCase())
      ).length;
      const remainingAfterName = uploadedFiles.filter(
        f => !incomingNames.has(f.fileName.trim().toLowerCase())
      );

      const extractRowKeysForMerge = (file: UploadedSheetFile): Set<string> => {
        const keys = new Set<string>();
        const keyCols =
          file.role === 'transactions'
            ? ['transactions id', 'transaction id', 'المعرف']
            : [
                'order id',
                'tracking number',
                'tracking',
                'waybill',
                'بوليصة',
                'رقم الشحنة',
                'business reference number',
                'business reference'
              ];
        file.rows.forEach(entry => {
          const raw = entry.raw;
          for (const k of Object.keys(raw)) {
            const low = k.trim().toLowerCase();
            if (keyCols.some(pat => low === pat || low.includes(pat))) {
              const norm = normalizeTrackingCode(raw[k]);
              if (norm) {
                keys.add(norm);
                return;
              }
            }
          }
        });
        return keys;
      };

      const mergeableRoles = new Set<UploadedSheetRole>([
        'cash_cycles',
        'bosta_orders',
        'warehouse_orders',
        'transactions'
      ]);
      const incomingKeysByRole = new Map<UploadedSheetRole, Set<string>>();
      parsed.forEach(pf => {
        if (!mergeableRoles.has(pf.role)) return;
        const bucket = incomingKeysByRole.get(pf.role) || new Set<string>();
        extractRowKeysForMerge(pf).forEach(k => bucket.add(k));
        incomingKeysByRole.set(pf.role, bucket);
      });

      let supersededFileCount = sameNameRemovedCount;
      const overlappingKeys = new Set<string>();
      const remainingOld = remainingAfterName.filter(oldFile => {
        const incomingKeys = incomingKeysByRole.get(oldFile.role);
        if (!incomingKeys || incomingKeys.size === 0) return true;
        const oldKeys = extractRowKeysForMerge(oldFile);
        if (oldKeys.size === 0) return true;
        let matched = 0;
        oldKeys.forEach(k => {
          if (incomingKeys.has(k)) {
            matched += 1;
            overlappingKeys.add(k);
          }
        });
        if (matched === oldKeys.size) {
          supersededFileCount += 1;
          return false;
        }
        return true;
      });

      const nextFiles = [...remainingOld, ...parsed];
      setUploadedFiles(nextFiles);
      const totalRows = parsed.reduce((s, f) => s + f.rows.length, 0);
      const roleSummary = parsed.map(f => ROLE_LABELS[f.role]).join('، ');
      const mergeSuffix =
        supersededFileCount > 0 && overlappingKeys.size > 0
          ? ` · استبدال ${supersededFileCount} ملف قديم + تحديث ${overlappingKeys.size.toLocaleString('en-US')} شحنة`
          : supersededFileCount > 0
          ? ` · تم استبدال ${supersededFileCount} نسخة أقدم تلقائياً`
          : overlappingKeys.size > 0
          ? ` · تم تحديث ${overlappingKeys.size.toLocaleString('en-US')} شحنة للأحدث ودمج الإضافي`
          : '';
      notify(
        `تم تحميل ${parsed.length} ملف (${totalRows.toLocaleString('en-US')} صف) — ${roleSummary}${mergeSuffix}`,
        'success'
      );
      if ((parsedPdf.length > 0 || parsedImages.length > 0) && parsedSheets.length === 0) {
        setWorkspaceView('audit');
        setActiveTab('cashout_audit');
      } else if (nextFiles.every(f => f.role === 'compensations') || parsed.every(f => f.role === 'compensations')) {
        setActiveTab('compensations');
      } else if (
        nextFiles.every(f => f.role === 'pickup_requests') ||
        parsed.every(f => f.role === 'pickup_requests')
      ) {
        setActiveTab('pickup_requests');
      } else if (
        nextFiles.every(f => f.role === 'bosta_credits') ||
        parsed.every(f => f.role === 'bosta_credits')
      ) {
        setActiveTab('bosta_credits');
      } else if (nextFiles.every(f => f.role === 'transactions') || parsed.every(f => f.role === 'transactions')) {
        setActiveTab('transactions_ledger');
      } else if (
        activeTab === 'batches' ||
        activeTab === 'uncollected' ||
        activeTab === 'transactions_ledger' ||
        activeTab === 'compensations' ||
        activeTab === 'pickup_requests' ||
        activeTab === 'bosta_credits'
      ) {
        setActiveTab('untransferred');
      }
    } catch (err) {
      console.error(err);
      notify(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر قراءة أحد الملفات. تأكد من صيغة (.xlsx, .xls, .csv, .pdf, PNG/JPG).',
        'error'
      );
    } finally {
      setIsParsing(false);
      setParseProgress(null);
    }
  };

  const handleParseBankSmsSubmit = async () => {
    const clean = bankSmsInput.trim();
    if (!clean || isParsingBankSms) return;
    setIsParsingBankSms(true);
    try {
      const bostaPdfUrls = extractBostaProofPdfUrls(clean);
      const newSheets: UploadedSheetFile[] = [];
      let failedUrlCount = 0;
      let lastUrlError = '';

      if (bostaPdfUrls.length > 0) {
        const fetchedFiles: File[] = [];
        for (const pdfUrl of bostaPdfUrls) {
          try {
            const pdfFile = await fetchBostaProofPdfFromUrl(pdfUrl);
            fetchedFiles.push(pdfFile);
          } catch (uErr) {
            failedUrlCount += 1;
            lastUrlError = uErr instanceof Error ? uErr.message : 'تعذر تحميل رابط إثبات بوسطة.';
          }
        }
        if (fetchedFiles.length > 0) {
          const parsedPdfs = await parsePdfBankAdviceFiles(fetchedFiles);
          newSheets.push(...parsedPdfs);
        }
      }

      // Check if there is remaining non-URL SMS/email text
      let remainingText = clean;
      for (const pdfUrl of bostaPdfUrls) {
        remainingText = remainingText.replace(pdfUrl, ' ');
      }
      remainingText = remainingText.trim();

      if (remainingText.length >= 6 && !/^https?:\/\//i.test(remainingText)) {
        const smsSheet = await parseBankSmsOrEmailText(remainingText);
        if (smsSheet) {
          newSheets.push(smsSheet);
        }
      }

      if (newSheets.length === 0) {
        notify(
          lastUrlError ||
            'لم يتم العثور على مبلغ أو رابط إثبات بوسطة صالح داخل النص (تأكد أن الرابط غير منتهي الصلاحية).',
          'error'
        );
        return;
      }

      const totalRows = newSheets.reduce((s, sh) => s + sh.rows.length, 0);
      setUploadedFiles(prev => [...prev, ...newSheets]);
      setShowBankSmsModal(false);
      setBankSmsInput('');
      setWorkspaceView('audit');
      setActiveTab('cashout_audit');
      appendAuditLog(
        bostaPdfUrls.length > 0 ? 'استيراد إثبات تحويل بوسطة (PDF)' : 'استيراد رسالة/إيميل بنكي',
        `تم استيراد ${newSheets.length} ملف/إشعار (${totalRows} حركة إيداع) وحفظ نسخة المرفق للمعاينة`
      );
      if (failedUrlCount > 0) {
        notify(
          `تم استيراد ${totalRows} حركة بنكية وحفظ ملفات الـ PDF بنجاح (تعذر جلب ${failedUrlCount} رابط ربما انتهت صلاحيته).`
        );
      } else if (bostaPdfUrls.length > 0) {
        notify(
          `تم سحب إثبات بوسطة PDF وحفظه للمعاينة واستخراج ${totalRows} حركة إيداع للمطابقة التلقائية.`
        );
      } else {
        notify(`تم تحليل الرسالة واستخراج ${totalRows} حركة إيداع للمطابقة التلقائية.`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر تحليل إثبات البنك.', 'error');
    } finally {
      setIsParsingBankSms(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      await handleFilesProcess(e.dataTransfer.files);
    }
  };

  const handleRoleChange = (fileId: string, newRole: UploadedSheetRole) => {
    setUploadedFiles(prev => prev.map(f => (f.id === fileId ? { ...f, role: newRole } : f)));
  };

  const handleRemoveFile = (fileId: string) => {
    setUploadedFiles(prev => prev.filter(f => f.id !== fileId));
  };

  const handleSaveCarrierProfile = () => {
    if (!onSaveCarrierProfile || allHeaders.length === 0) {
      notify('يرجى رفع شيت إكسيل أولاً لتعيين الأعمدة وحفظ القالب.', 'error');
      return;
    }
    const profileKey = carrierFilter === 'all' ? '__default__' : carrierFilter;
    const carrierName = carrierFilter === 'all' ? 'القالب العام الافتراضي' : carrierFilter;

    const newProfile: CodSheetColumnProfile = {
      profileKey,
      carrierName,
      amountMode: mapping.amountMode,
      trackingCol: mapping.trackingCol,
      netAmountCol: mapping.netAmountCol,
      grossAmountCol: mapping.grossAmountCol,
      feesAmountCol: mapping.feesAmountCol,
      codFeeCol: mapping.codFeeCol,
      statusCol: mapping.statusCol,
      phoneCol: mapping.phoneCol,
      dateCol: mapping.dateCol,
      updatedAt: new Date().toISOString()
    };

    onSaveCarrierProfile(profileKey, newProfile, Math.max(1, Number(graceDays) || 5));
    notify(`تم حفظ قالب أعمدة "${carrierName}" وسيتعرف عليه النظام تلقائياً مستقبلاً.`);
  };

  const handleSaveGraceDays = (val: number) => {
    const clean = Math.max(1, Math.min(60, Number(val) || 5));
    setGraceDays(clean);
    if (onUpdateGraceDays) onUpdateGraceDays(clean);
  };

  const selectableSheetRows = useMemo(() => {
    return [
      ...auditResult.matchedReady,
      ...auditResult.shortPaid,
      ...auditResult.overPaid,
      ...auditResult.collectedUntransferred
    ];
  }, [auditResult]);

  const selectedRowsList = useMemo(() => {
    return selectableSheetRows.filter(r => selectedRowIds.has(r.id) && r.matchedOrder);
  }, [selectableSheetRows, selectedRowIds]);

  const selectedSummary = useMemo(() => {
    const totalSheetNet =
      Math.round(selectedRowsList.reduce((s, r) => s + r.sheetNetPayout, 0) * 100) / 100;
    const totalExpectedNet =
      Math.round(
        selectedRowsList.reduce((s, r) => s + (r.expectation?.expectedNetPayout || 0), 0) * 100
      ) / 100;
    const totalExpectedBankNet =
      Math.round(
        selectedRowsList.reduce(
          (s, r) => s + (r.expectation?.expectedCarrierBankNet ?? r.expectation?.expectedNetPayout ?? 0),
          0
        ) * 100
      ) / 100;
    const totalDiscrepancy = Math.round((totalSheetNet - totalExpectedBankNet) * 100) / 100;
    return {
      count: selectedRowsList.length,
      totalSheetNet,
      totalExpectedNet,
      totalDiscrepancy
    };
  }, [selectedRowsList]);

  const toggleRowSelection = (rowId: string) => {
    setSelectedRowIds(prev => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const toggleSelectAllInTab = (rows: SheetAuditRow[]) => {
    const ids = rows.map(r => r.id);
    const allSelected = ids.length > 0 && ids.every(id => selectedRowIds.has(id));
    setSelectedRowIds(prev => {
      const next = new Set(prev);
      if (allSelected) ids.forEach(id => next.delete(id));
      else ids.forEach(id => next.add(id));
      return next;
    });
  };

  const openSettleModal = (overrideBatchNumber?: string) => {
    if (!matchWithStoreOrders) {
      notify('فعّل زر المطابقة مع أوردرات الطلبات (ON) أولاً لاعتماد التحصيل على أوردرات المتجر.', 'error');
      return;
    }
    if (selectedRowsList.length === 0) {
      notify('حدد أوردراً واحداً على الأقل مرتبطاً بأوردرات النظام لاعتماد تحصيله.', 'error');
      return;
    }
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const seq = String(savedBatches.length + 1).padStart(2, '0');
    setBatchNumberInput(overrideBatchNumber || activeLinkedCashoutId || `COD-${dateStamp}-${seq}`);
    setBatchNotes(activeLinkedCashoutId ? `ربط وتحميل على دفعة ${activeLinkedCashoutId}` : '');
    setShowSettleModal(true);
  };

  const handleConfirmSettlement = () => {
    if (!onSettleBatch || selectedRowsList.length === 0) return;
    setIsSettling(true);
    try {
      const cleanBatchNum = batchNumberInput.trim() || `COD-${Date.now()}`;
      onSettleBatch({
        batchNumber: cleanBatchNum,
        notes: batchNotes.trim(),
        treasuryAccountId: selectedTreasuryId,
        selectedRows: selectedRowsList,
        carrierFilter,
        fileNames: uploadedFiles.map(f => f.fileName),
        amountMode: mapping.amountMode,
        totalSheetRows: auditResult.sheetRows.length,
        totalSheetNet: selectedSummary.totalSheetNet,
        totalExpectedNet: selectedSummary.totalExpectedNet,
        totalDiscrepancy: selectedSummary.totalDiscrepancy
      });
      setShowSettleModal(false);
      setSelectedRowIds(new Set());
      setActiveLinkedCashoutId('');
      notify(`تم اعتماد الدفعة ${cleanBatchNum} وتحصيل ${selectedRowsList.length} أوردر بنجاح.`);
    } catch (err) {
      console.error(err);
      notify('حدث خطأ أثناء حفظ تسوية التحصيل.', 'error');
    } finally {
      setIsSettling(false);
    }
  };

  const handleConfirmReverseBatch = () => {
    if (!onReverseBatch || !batchToReverse) return;
    onReverseBatch(batchToReverse);
    notify(`تم عكس الدفعة ${batchToReverse.batchNumber} وإرجاع أوردراتها لقائمة المتابعة.`);
    setBatchToReverse(null);
  };

  const handleCopyWhatsappClaim = async () => {
    const text = buildWhatsappClaimMessage(auditResult, storeName, carrierFilter);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhatsapp(true);
      setTimeout(() => setCopiedWhatsapp(false), 2600);
      notify('تم نسخ رسالة المطالبة بصيغة واتساب جاهزة للإرسال لشركة الشحن.');
    } catch {
      notify('تعذر النسخ التلقائي للحافظة.', 'error');
    }
  };

  const handleExportClaimWorkbook = () => {
    exportCodClaimWorkbook(auditResult, storeName);
    notify('تم تصدير شيت المطالبة التفصيلي بالإكسيل.');
  };

  const q = searchQuery.trim().toLowerCase();

  const filterSheetRows = (rows: SheetAuditRow[]) => {
    if (!q) return rows;
    return rows.filter(r => {
      return (
        r.trackingKey.toLowerCase().includes(q) ||
        (r.businessRefKey || '').toLowerCase().includes(q) ||
        r.fileName.toLowerCase().includes(q) ||
        (r.sheetCashoutId || '').toLowerCase().includes(q) ||
        (r.customerName || '').toLowerCase().includes(q) ||
        (r.brandName || '').toLowerCase().includes(q) ||
        (r.dropoffCity || '').toLowerCase().includes(q) ||
        (r.currentHub || '').toLowerCase().includes(q) ||
        (r.exceptionReason || '').toLowerCase().includes(q) ||
        (r.packageDescription || '').toLowerCase().includes(q) ||
        (r.matchedOrder?.orderNumber || '').toLowerCase().includes(q) ||
        (r.matchedOrder?.customerName || '').toLowerCase().includes(q) ||
        (r.matchedOrder?.customerPhone || '').toLowerCase().includes(q) ||
        (r.sheetType || '').toLowerCase().includes(q) ||
        (r.oldType || '').toLowerCase().includes(q) ||
        (r.isExchangeShipment ? 'تبديل استبدال exchange' : '').includes(q) ||
        (r.isCustomerReturnPickup ? 'استرجاع إسترجاع ارجاع صيانة crp customer return pickup' : '').includes(q) ||
        (r.isCarrierOnlinePayment || (r.onlinePaymentAmount || 0) > 0 ? 'أونلاين اونلاين فيزا كارت online card visa' : '').includes(q) ||
        ((r.pointsCreditsUsed || 0) > 0 ? 'نقاط النقاط بونص points credits' : '').includes(q) ||
        r.phoneRaw.toLowerCase().includes(q)
      );
    });
  };

  const filteredUntransferred = useMemo(
    () => filterSheetRows(auditResult.collectedUntransferred),
    [auditResult.collectedUntransferred, q]
  );

  const filteredUncollected = useMemo(() => {
    return auditResult.uncollectedDelivered.filter(item => {
      if (delayFilterDays !== 'all' && item.daysElapsed < Number(delayFilterDays)) return false;
      if (!q) return true;
      return (
        item.trackingDisplay.toLowerCase().includes(q) ||
        item.order.orderNumber.toLowerCase().includes(q) ||
        item.order.customerName.toLowerCase().includes(q) ||
        item.order.customerPhone.toLowerCase().includes(q) ||
        (item.order.shippingCompany || '').toLowerCase().includes(q)
      );
    });
  }, [auditResult.uncollectedDelivered, delayFilterDays, q]);

  const filteredDiscrepancies = useMemo(
    () => filterSheetRows([...auditResult.shortPaid, ...auditResult.overPaid]),
    [auditResult.shortPaid, auditResult.overPaid, q]
  );

  const filteredNotCollectedCustomer = useMemo(() => {
    const base = filterSheetRows(auditResult.notCollectedCustomer);
    if (returnWarehouseFilter === 'all') return base;
    if (returnWarehouseFilter === 'returned_to_merchant') {
      return base.filter(
        r =>
          r.warehouseReturnStatus === 'returned_to_merchant_confirmed' ||
          r.warehouseReturnStatus === 'returned_stock_not_restored'
      );
    }
    if (returnWarehouseFilter === 'not_returned_yet') {
      return base.filter(
        r =>
          r.warehouseReturnStatus === 'still_at_bosta_hub' ||
          r.warehouseReturnStatus === 'no_return_proof'
      );
    }
    if (returnWarehouseFilter === 'stock_mismatch') {
      return base.filter(r => r.warehouseReturnStatus === 'returned_stock_not_restored');
    }
    return base;
  }, [auditResult.notCollectedCustomer, q, returnWarehouseFilter]);

  const filteredInTransitSheet = useMemo(
    () => filterSheetRows(auditResult.inTransitInSheet),
    [auditResult.inTransitInSheet, q]
  );

  const filteredOverdue = useMemo(() => {
    return auditResult.inTransitOverdue.filter(item => {
      if (!q) return true;
      return (
        item.trackingDisplay.toLowerCase().includes(q) ||
        item.order.orderNumber.toLowerCase().includes(q) ||
        item.order.customerName.toLowerCase().includes(q) ||
        item.order.customerPhone.toLowerCase().includes(q) ||
        (item.order.shippingCompany || '').toLowerCase().includes(q)
      );
    });
  }, [auditResult.inTransitOverdue, q]);

  const filteredMatched = useMemo(
    () => filterSheetRows(auditResult.matchedReady),
    [auditResult.matchedReady, q]
  );

  const filteredDuplicates = useMemo(
    () => filterSheetRows(auditResult.duplicates),
    [auditResult.duplicates, q]
  );

  const filteredNotFound = useMemo(
    () => filterSheetRows(auditResult.notFound),
    [auditResult.notFound, q]
  );

  const filteredTxLedger = useMemo(() => {
    return auditResult.transactionsSummary.ledgerRows.filter(row => {
      const catLow = row.category.toLowerCase();
      if (txCategoryFilter === 'cashout_fees') {
        if (
          !catLow.includes('cash out') &&
          !catLow.includes('transfer fee') &&
          !catLow.includes('balance adjustment')
        ) {
          return false;
        }
      } else if (txCategoryFilter === 'compensations') {
        if (!catLow.includes('compensation')) return false;
      } else if (txCategoryFilter === 'packing_pickup') {
        if (
          !catLow.includes('packing') &&
          !catLow.includes('packaging') &&
          !catLow.includes('flyer') &&
          !catLow.includes('تغليف') &&
          !catLow.includes('pickup') &&
          !catLow.includes('بيك اب') &&
          !catLow.includes('بيك أب')
        ) {
          return false;
        }
      } else if (txCategoryFilter === 'cycles') {
        if (!catLow.includes('cycle')) return false;
      }
      if (!q) return true;
      return (
        row.transactionId.toLowerCase().includes(q) ||
        (row.orderRef || '').toLowerCase().includes(q) ||
        (row.description || '').toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        row.categoryAr.toLowerCase().includes(q) ||
        (row.cashoutId || '').toLowerCase().includes(q) ||
        row.date.toLowerCase().includes(q)
      );
    });
  }, [auditResult.transactionsSummary.ledgerRows, txCategoryFilter, q]);

  const filteredCompensations = useMemo(() => {
    const entries = auditResult.compensationsSummary.entries;
    if (!q) return entries;
    return entries.filter(c => {
      return (
        c.orderId.toLowerCase().includes(q) ||
        c.compensationId.toLowerCase().includes(q) ||
        (c.orderReference || '').toLowerCase().includes(q) ||
        (c.cashoutId || '').toLowerCase().includes(q) ||
        (c.customerName || '').toLowerCase().includes(q) ||
        (c.customerPhone || '').toLowerCase().includes(q) ||
        (c.brandName || '').toLowerCase().includes(q) ||
        (c.packageDescription || '').toLowerCase().includes(q) ||
        (c.dropoffCity || '').toLowerCase().includes(q) ||
        (c.pickupCity || '').toLowerCase().includes(q) ||
        c.compensationDate.toLowerCase().includes(q) ||
        c.orderStatusLabel.toLowerCase().includes(q) ||
        (c.matchedOrder?.orderNumber || '').toLowerCase().includes(q)
      );
    });
  }, [auditResult.compensationsSummary.entries, q]);

  const compensationsByCashoutId = useMemo(() => {
    const map = new Map<string, typeof auditResult.compensationsSummary.entries>();
    auditResult.compensationsSummary.entries.forEach(c => {
      if (!c.cashoutId) return;
      const list = map.get(c.cashoutId) || [];
      list.push(c);
      map.set(c.cashoutId, list);
    });
    return map;
  }, [auditResult.compensationsSummary.entries]);

  const filteredMissingComp = useMemo(() => {
    if (!q) return auditResult.missingCompensations;
    return auditResult.missingCompensations.filter(
      item =>
        item.trackingKey.toLowerCase().includes(q) ||
        (item.orderNumber || '').toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerPhone || '').toLowerCase().includes(q) ||
        (item.brandName || '').toLowerCase().includes(q) ||
        (item.dropoffCity || '').toLowerCase().includes(q) ||
        item.sheetStatus.toLowerCase().includes(q) ||
        (item.exceptionReason || '').toLowerCase().includes(q)
    );
  }, [auditResult.missingCompensations, q]);

  const filteredFeeAnomalies = useMemo(() => {
    return auditResult.feeAnomalies.filter(item => {
      if (feeAnomalyFilter === 'rate_size' && !item.isRateOrSizeOvercharge) return false;
      if (feeAnomalyFilter === 'returned_insurance' && !item.isReturnedInsuranceAnomaly) return false;
      if (feeAnomalyFilter === 'untouched_opening' && !item.isInvalidOpeningOnUntouchedReturn) return false;
      if (feeAnomalyFilter === 'forbidden_open_fee' && !item.isForbiddenOpenFeeAnomaly) return false;
      if (feeAnomalyFilter === 'zero_cod_delivered' && !item.isZeroCodDeliveredAnomaly) return false;
      if (!q) return true;
      return (
        item.trackingKey.toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerPhone || '').toLowerCase().includes(q) ||
        (item.brandName || '').toLowerCase().includes(q) ||
        (item.packageSize || '').toLowerCase().includes(q) ||
        (item.packageDescription || '').toLowerCase().includes(q) ||
        (item.orderNotes || '').toLowerCase().includes(q) ||
        (item.exceptionReason || '').toLowerCase().includes(q) ||
        (item.creditVoucherTxId || '').toLowerCase().includes(q) ||
        (item.sheetCashoutId || '').toLowerCase().includes(q) ||
        (item.matchedOrder?.orderNumber || '').toLowerCase().includes(q) ||
        item.anomalyTags.some(t => t.toLowerCase().includes(q))
      );
    });
  }, [auditResult.feeAnomalies, feeAnomalyFilter, q]);

  const filteredStuckReturns = useMemo(() => {
    if (!q) return auditResult.stuckReturns;
    return auditResult.stuckReturns.filter(
      item =>
        item.trackingKey.toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerPhone || '').toLowerCase().includes(q) ||
        (item.brandName || '').toLowerCase().includes(q) ||
        (item.currentHub || '').toLowerCase().includes(q) ||
        (item.dropoffCity || '').toLowerCase().includes(q) ||
        (item.exceptionReason || '').toLowerCase().includes(q) ||
        (item.matchedOrder?.orderNumber || '').toLowerCase().includes(q)
    );
  }, [auditResult.stuckReturns, q]);

  const filteredOnlineFlex = useMemo(() => {
    if (!q) return auditResult.onlineAndFlexAlerts;
    return auditResult.onlineAndFlexAlerts.filter(
      item =>
        item.trackingKey.toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerPhone || '').toLowerCase().includes(q) ||
        (item.brandName || '').toLowerCase().includes(q) ||
        (item.sheetCashoutId || '').toLowerCase().includes(q) ||
        (item.matchedOrder?.orderNumber || '').toLowerCase().includes(q)
    );
  }, [auditResult.onlineAndFlexAlerts, q]);

  const filteredPickupRequests = useMemo(() => {
    const entries = auditResult.pickupRequestsSummary.entries;
    if (!q) return entries;
    return entries.filter(
      p =>
        p.pickupId.toLowerCase().includes(q) ||
        p.scheduledDate.toLowerCase().includes(q) ||
        (p.brandName || '').toLowerCase().includes(q) ||
        (p.businessTier || '').toLowerCase().includes(q) ||
        (p.parcelType || '').toLowerCase().includes(q) ||
        (p.firstMileDistrictCode || '').toLowerCase().includes(q) ||
        (p.hubName || '').toLowerCase().includes(q) ||
        (p.starName || '').toLowerCase().includes(q) ||
        (p.starPhone || '').toLowerCase().includes(q) ||
        (p.contactName || '').toLowerCase().includes(q) ||
        (p.contactNumber || '').toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q) ||
        (p.zone || '').toLowerCase().includes(q) ||
        p.status.toLowerCase().includes(q) ||
        (p.sampleTrackingNumber || '').toLowerCase().includes(q) ||
        (p.sampleTrackingBrand || '').toLowerCase().includes(q) ||
        (p.expectedWarehouseBrand || '').toLowerCase().includes(q) ||
        (p.exceptionReason || '').toLowerCase().includes(q) ||
        p.reasonSummary.toLowerCase().includes(q)
    );
  }, [auditResult.pickupRequestsSummary.entries, q]);

  const pickupFeeAuditByTxId = useMemo(() => {
    const map = new Map<string, (typeof auditResult.pickupFeeAudits)[number]>();
    auditResult.pickupFeeAudits.forEach(a => map.set(a.transactionId, a));
    return map;
  }, [auditResult.pickupFeeAudits]);

  const filteredBostaCredits = useMemo(() => {
    const entries = auditResult.bostaCreditsSummary.entries;
    if (!q) return entries;
    return entries.filter(
      c =>
        c.transactionId.toLowerCase().includes(q) ||
        (c.trackingNumber || '').toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.categoryAr.toLowerCase().includes(q) ||
        (c.inferredReasonAr || '').toLowerCase().includes(q) ||
        (c.matchedAnomalyTrackingKey || '').toLowerCase().includes(q) ||
        (c.matchedAnomalyCustomerName || '').toLowerCase().includes(q) ||
        (c.matchedAnomalyProduct || '').toLowerCase().includes(q) ||
        (c.matchedAnomalyState || '').toLowerCase().includes(q) ||
        (c.candidateTrackingKeys || []).some(k => k.toLowerCase().includes(q)) ||
        (c.subCategory || '').toLowerCase().includes(q) ||
        c.date.toLowerCase().includes(q)
    );
  }, [auditResult.bostaCreditsSummary.entries, q]);

  const filteredWalletCompensations = useMemo(() => {
    const entries = auditResult.transactionsSummary.walletCompensations;
    if (!q) return entries;
    return entries.filter(
      w =>
        w.transactionId.toLowerCase().includes(q) ||
        w.category.toLowerCase().includes(q) ||
        w.categoryAr.toLowerCase().includes(q) ||
        (w.cashoutId || '').toLowerCase().includes(q) ||
        (w.matchedCompensationOrderId || '').toLowerCase().includes(q) ||
        (w.matchedCustomerName || '').toLowerCase().includes(q) ||
        (w.matchedProduct || '').toLowerCase().includes(q) ||
        w.inferredNoteAr.toLowerCase().includes(q) ||
        w.date.toLowerCase().includes(q)
    );
  }, [auditResult.transactionsSummary.walletCompensations, q]);

  const parsedCreditsPastePreview = useMemo(() => {
    if (!creditsPasteText.trim()) return [];
    const knownTxIds = new Set(
      auditResult.bostaCreditsSummary.entries.map(e => e.transactionId).filter(Boolean)
    );
    return parseBostaCreditsUiPaste(creditsPasteText, knownTxIds);
  }, [creditsPasteText, auditResult.bostaCreditsSummary.entries]);

  const filteredFraudAlerts = useMemo(() => {
    return auditResult.internalFraudAlerts.filter(item => {
      if (fraudTypeFilter !== 'all' && item.fraudType !== fraudTypeFilter) return false;
      if (!q) return true;
      return (
        item.trackingKey.toLowerCase().includes(q) ||
        (item.secondaryTrackingKey || '').toLowerCase().includes(q) ||
        (item.orderNumber || '').toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerPhone || '').toLowerCase().includes(q) ||
        (item.brandName || '').toLowerCase().includes(q) ||
        (item.referenceSourceLabel || '').toLowerCase().includes(q) ||
        item.reasonSummary.toLowerCase().includes(q)
      );
    });
  }, [auditResult.internalFraudAlerts, fraudTypeFilter, q]);

  const filteredZeroAttempt = useMemo(() => {
    if (!q) return auditResult.zeroAttemptReturns;
    return auditResult.zeroAttemptReturns.filter(
      item =>
        item.trackingKey.toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerPhone || '').toLowerCase().includes(q) ||
        (item.brandName || '').toLowerCase().includes(q) ||
        (item.dropoffCity || '').toLowerCase().includes(q) ||
        (item.shipmentType || '').toLowerCase().includes(q) ||
        (item.exceptionReason || '').toLowerCase().includes(q) ||
        (item.translatedExceptionReason || '').toLowerCase().includes(q) ||
        (item.reasonSummary || '').toLowerCase().includes(q) ||
        (item.matchedOrder?.orderNumber || '').toLowerCase().includes(q)
    );
  }, [auditResult.zeroAttemptReturns, q]);

  const filteredCustomerRisk = useMemo(() => {
    if (!q) return auditResult.customerRiskAlerts;
    return auditResult.customerRiskAlerts.filter(
      item =>
        item.phone.toLowerCase().includes(q) ||
        item.customerNames.some(n => n.toLowerCase().includes(q)) ||
        item.cities.some(c => c.toLowerCase().includes(q)) ||
        item.sampleTrackingKeys.some(t => t.toLowerCase().includes(q))
    );
  }, [auditResult.customerRiskAlerts, q]);

  const filteredExchangeAudits = useMemo(() => {
    if (!q) return auditResult.exchangeAudits;
    return auditResult.exchangeAudits.filter(
      item =>
        item.trackingKey.toLowerCase().includes(q) ||
        (item.secondaryTrackingKey || '').toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        (item.customerPhone || '').toLowerCase().includes(q) ||
        (item.dropoffCity || '').toLowerCase().includes(q) ||
        item.orderType.toLowerCase().includes(q) ||
        'تبديل استبدال exchange'.includes(q) ||
        item.reasonSummary.toLowerCase().includes(q)
    );
  }, [auditResult.exchangeAudits, q]);

  const bankConfirmStats = useMemo(() => {
    const payouts = auditResult.transactionsSummary.entries.filter(e => e.cashoutAmount > 0);
    let confirmedCount = 0;
    let confirmedAmount = 0;
    let totalAmount = 0;
    payouts.forEach(tx => {
      const key = tx.cashoutId && tx.cashoutId !== '-' ? tx.cashoutId : tx.id;
      totalAmount += tx.cashoutAmount;
      if (bankConfirmedCashouts[key]) {
        confirmedCount += 1;
        confirmedAmount += tx.cashoutAmount;
      }
    });
    return {
      totalCount: payouts.length,
      confirmedCount,
      confirmedAmount: Math.round(confirmedAmount * 100) / 100,
      totalAmount: Math.round(totalAmount * 100) / 100
    };
  }, [auditResult.transactionsSummary.entries, bankConfirmedCashouts]);

  const forensicAlertsCount =
    auditResult.totals.cashoutShortfallCount +
    auditResult.totals.phantomCashoutCount +
    auditResult.totals.deliveriesCyclesMismatchCount +
    auditResult.totals.bankMissingDepositCount +
    auditResult.totals.bankShortDepositCount;

  const forensicClaimsAmount =
    Math.round(
      (auditResult.totals.cashoutShortfallAmount +
        auditResult.totals.phantomCashoutAmount +
        auditResult.totals.bankMissingDepositAmount +
        auditResult.totals.bankShortDepositAmount) *
        100
    ) / 100;

  const totalClaimsAmount =
    Math.round(
      (auditResult.totals.collectedUntransferredAmount +
        auditResult.totals.uncollectedDeliveredAmount +
        auditResult.totals.shortPaidDeficitAmount +
        forensicClaimsAmount) *
        100
    ) / 100;

  const totalClaimsCount =
    auditResult.collectedUntransferred.length +
    auditResult.uncollectedDelivered.length +
    auditResult.shortPaid.length +
    forensicAlertsCount;

  const orderBasePath = orderDetailBasePath || `/store/${storeId}/orders`;

  const renderOrderTrigger = (
    order: Order,
    content: React.ReactNode,
    className = 'font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
  ) => {
    const landedBadge =
      order.platform === 'bosta_sheet_import' ? (
        <span
          title="نزل في أوردرات المتجر من الشيت"
          className="inline-flex items-center gap-0.5 mr-1.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700/60 text-[9px] font-black font-sans align-middle"
        >
          ✓ نزل بالمتجر
        </span>
      ) : null;

    if (onOpenOrder) {
      return (
        <button type="button" onClick={() => onOpenOrder(order)} className={className}>
          {content}
          {landedBadge}
        </button>
      );
    }
    return (
      <Link to={`${orderBasePath}/${order.id}`} className={className}>
        {content}
        {landedBadge}
      </Link>
    );
  };

  const renderDeliverySlaPanel = () => {
    const dsla = auditResult.deliverySlaSummary;
    if (!dsla.hasDeliveriesSlaData) return null;
    const wa = dsla.whatsappStats;
    return (
      <div className="mx-4 mt-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              رادار الالتزام بمواعيد التسليم والبيك أب (Expected Dates) + تأثير الواتساب والتعليق (On-Hold)
            </span>
          </div>
          {dsla.items.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDeliverySlaTable(v => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <span>
                {showDeliverySlaTable
                  ? 'إخفاء جدول التأخيرات'
                  : `عرض جدول الشحنات المتأخرة (${dsla.items.length})`}
              </span>
              {showDeliverySlaTable ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">تأخر التسليم رغم التوقع</div>
            <div className="font-mono tabular-nums font-black text-sm text-amber-600 dark:text-amber-400 mt-0.5">
              {dsla.delayedDeliveredCount} متأخرة
            </div>
            <div className="font-mono tabular-nums text-[10px] text-slate-400">
              من {dsla.totalWithExpectedDate} بموعد متوقع
            </div>
          </div>
          <div
            className={`p-2.5 rounded-lg border ${
              dsla.returnedAfterDelayCount > 0
                ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="text-[11px] text-slate-500">مرتجع بعد تأخير التسليم</div>
            <div
              className={`font-mono tabular-nums font-black text-sm mt-0.5 ${
                dsla.returnedAfterDelayCount > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {dsla.returnedAfterDelayCount} شحنة
            </div>
            <div className="font-mono tabular-nums text-[10px] text-slate-500">
              {dsla.overdueActiveCount > 0 ? `+ ${dsla.overdueActiveCount} جارية متجاوزة` : 'شحنات جارية سليمة'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">تأخر البيك أب / On-Hold</div>
            <div className="font-mono tabular-nums font-black text-sm text-slate-800 dark:text-slate-100 mt-0.5">
              {dsla.pickupDelayedCount} بيك أب
            </div>
            <div className="font-mono tabular-nums text-[10px] text-slate-500">
              محاولات تعليق: {dsla.onHoldAffectedCount} شحنة
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">واتساب: Confirmed</div>
            <div className="font-mono tabular-nums font-black text-sm text-emerald-600 dark:text-emerald-400 mt-0.5">
              {wa.confirmedCount} شحنة
            </div>
            <div className="font-mono tabular-nums text-[10px] text-slate-500">
              ارتجع {wa.confirmedReturnedCount} ({wa.confirmedReturnRate}%)
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50">
            <div className="text-[11px] text-amber-700 dark:text-amber-300">واتساب: No Response</div>
            <div className="font-mono tabular-nums font-black text-sm text-amber-600 dark:text-amber-400 mt-0.5">
              {wa.noResponseCount} شحنة
            </div>
            <div className="font-mono tabular-nums text-[10px] text-slate-500">
              ارتجع {wa.noResponseReturnedCount} ({wa.noResponseReturnRate}%)
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50">
            <div className="text-[11px] text-rose-700 dark:text-rose-300">واتساب: Failed</div>
            <div className="font-mono tabular-nums font-black text-sm text-rose-600 dark:text-rose-400 mt-0.5">
              {wa.failedCount} شحنة
            </div>
            <div className="font-mono tabular-nums text-[10px] text-slate-500">
              ارتجع {wa.failedReturnedCount} ({wa.failedReturnRate}%)
            </div>
          </div>
        </div>

        {showDeliverySlaTable && dsla.items.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 max-h-72">
            <table className="w-full text-right text-[11px]">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700 sticky top-0">
                <tr>
                  <th className="py-2 px-3 font-bold">البوليصة</th>
                  <th className="py-2 px-3 font-bold">العميل والمدينة</th>
                  <th className="py-2 px-3 font-bold">الحالة وواتساب</th>
                  <th className="py-2 px-3 font-bold">المتوقع ← الفعلي</th>
                  <th className="py-2 px-3 font-bold text-center">التأخير / On-Hold</th>
                  <th className="py-2 px-3 font-bold">التشخيص</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dsla.items.slice(0, 80).map(item => (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                      {item.trackingKey}
                    </td>
                    <td className="py-2 px-3">
                      <div className="font-bold text-slate-800 dark:text-slate-100">
                        {item.customerName || '-'}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {item.dropoffCity || '-'}
                        {item.brandName ? ` · ${item.brandName}` : ''}
                      </div>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="font-bold text-slate-700 dark:text-slate-200">
                        {item.deliveryState}
                      </div>
                      {item.whatsappStatus && (
                        <div className="text-[10px] text-slate-500">
                          WA: {item.whatsappStatus}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      <div>متوقع: {item.expectedDeliveryDate || item.expectedPickupDate || '-'}</div>
                      <div>
                        {item.actualDeliveredAt
                          ? `فعلي: ${item.actualDeliveredAt}`
                          : item.scheduledAt
                          ? `مجدول: ${item.scheduledAt}`
                          : item.pickedUpDate
                          ? `بيك أب: ${item.pickedUpDate}`
                          : ''}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                      {item.delayDays > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-black">
                          +{item.delayDays}ي تسليم
                        </span>
                      )}
                      {item.pickupDelayDays > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold ml-1">
                          +{item.pickupDelayDays}ي بيك أب
                        </span>
                      )}
                      {item.onHoldTrials > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold ml-1">
                          تعليق {item.onHoldTrials}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 max-w-[280px] text-slate-600 dark:text-slate-300">
                      {item.reasonSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  // Modern 2-Tier Grouped Tab Architecture (all 22 AuditTabIds cleanly categorized)
  const allAuditTabs: Array<{
    id: AuditTabId;
    group: AuditGroupId;
    label: string;
    count: number;
    accent: string;
    isAlert?: boolean;
    hidden: boolean;
  }> = [
    // 1. Claims & Collections
    {
      id: 'net_wallet',
      group: 'claims',
      label: 'محفظة الصافي النهائي',
      count: walletLedgerEntries.length,
      accent: 'text-[#008060] dark:text-[#00ab84]',
      isAlert: false,
      hidden: false
    },
    {
      id: 'untransferred',
      group: 'claims',
      label: 'متحصل ولم يُحوّل',
      count: auditResult.collectedUntransferred.length,
      accent: 'text-rose-600 dark:text-rose-400',
      isAlert: auditResult.collectedUntransferred.length > 0,
      hidden: false
    },
    {
      id: 'cashout_audit',
      group: 'claims',
      label: 'تدقيق الدفعات والبنك',
      count:
        forensicAlertsCount > 0
          ? forensicAlertsCount
          : auditResult.cashoutForensicSummary.cashoutAudits.length,
      accent:
        forensicAlertsCount > 0
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-emerald-600 dark:text-emerald-400',
      isAlert: forensicAlertsCount > 0,
      hidden: uploadedFiles.length === 0
    },
    {
      id: 'claims_tracker',
      group: 'claims',
      label: 'سجل المطالبات المفتوحة',
      count: claimTickets.filter(t => t.status !== 'compensated' && t.status !== 'rejected').length,
      accent: 'text-rose-600 dark:text-rose-400',
      isAlert: claimTickets.some(
        t => t.status === 'new' || t.status === 'sent' || t.status === 'under_review'
      ),
      hidden: false
    },
    {
      id: 'uncollected',
      group: 'claims',
      label: 'مسلّمة لم تظهر بالشيت',
      count: auditResult.uncollectedDelivered.length,
      accent: 'text-rose-600 dark:text-rose-400',
      isAlert: auditResult.uncollectedDelivered.length > 0,
      hidden: !matchWithStoreOrders
    },
    {
      id: 'discrepancy',
      group: 'claims',
      label: 'عجز وفروقات الشيت',
      count: auditResult.shortPaid.length + auditResult.overPaid.length,
      accent: 'text-amber-600 dark:text-amber-400',
      isAlert: auditResult.shortPaid.length > 0,
      hidden: false
    },
    {
      id: 'missing_comp',
      group: 'claims',
      label: 'تعويضات مفقودة',
      count: auditResult.missingCompensations.length,
      accent: 'text-rose-600 dark:text-rose-400',
      isAlert: auditResult.missingCompensations.length > 0,
      hidden: uploadedFiles.length === 0
    },
    {
      id: 'matched',
      group: 'claims',
      label: 'مثبت ومطابق',
      count: auditResult.matchedReady.length,
      accent: 'text-emerald-600 dark:text-emerald-400',
      isAlert: false,
      hidden: false
    },

    // 2. Audits, Fees & Anti-Fraud Radars
    {
      id: 'fee_anomalies',
      group: 'audits',
      label: 'مصاريف ووزن وبيك أب',
      count: auditResult.feeAnomalies.length + auditResult.totals.wrongfulPickupFeeCount,
      accent:
        auditResult.totals.wrongfulPickupFeeCount > 0
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-amber-600 dark:text-amber-400',
      isAlert: auditResult.feeAnomalies.length + auditResult.totals.wrongfulPickupFeeCount > 0,
      hidden: uploadedFiles.length === 0
    },
    {
      id: 'fraud_alerts',
      group: 'audits',
      label: 'كاشف النصب والتلاعب',
      count: auditResult.internalFraudAlerts.length,
      accent: 'text-rose-600 dark:text-rose-400',
      isAlert: auditResult.internalFraudAlerts.length > 0,
      hidden: uploadedFiles.length === 0 && !matchWithStoreOrders
    },
    {
      id: 'zero_attempt_returns',
      group: 'audits',
      label: 'مرتجعات بدون محاولات',
      count: auditResult.zeroAttemptReturns.length,
      accent: 'text-amber-600 dark:text-amber-400',
      isAlert: auditResult.zeroAttemptReturns.length > 0,
      hidden: uploadedFiles.length === 0
    },
    {
      id: 'exchange_audits',
      group: 'audits',
      label: 'الاستبدال والجزئي',
      count:
        auditResult.totals.exchangeIssueCount > 0
          ? auditResult.totals.exchangeIssueCount
          : auditResult.exchangeAudits.length,
      accent:
        auditResult.totals.exchangeIssueCount > 0
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-indigo-600 dark:text-indigo-400',
      isAlert: auditResult.totals.exchangeIssueCount > 0,
      hidden: uploadedFiles.length === 0 && auditResult.exchangeAudits.length === 0
    },
    {
      id: 'customer_risk',
      group: 'audits',
      label: 'العملاء الخطِرين',
      count: auditResult.customerRiskAlerts.length,
      accent: 'text-rose-600 dark:text-rose-400',
      isAlert: auditResult.customerRiskAlerts.length > 0,
      hidden: uploadedFiles.length === 0 && !matchWithStoreOrders
    },

    // 3. Logistics, Returns & Pickups
    {
      id: 'pickup_requests',
      group: 'logistics',
      label: 'طلبات البيك أب',
      count: auditResult.pickupRequestsSummary.totalPickups,
      accent:
        auditResult.pickupRequestsSummary.crossBrandSwapCount > 0 ||
        auditResult.pickupRequestsSummary.wrongfulPickupFeeCount > 0
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-indigo-600 dark:text-indigo-400',
      isAlert:
        auditResult.pickupRequestsSummary.crossBrandSwapCount > 0 ||
        auditResult.pickupRequestsSummary.wrongfulPickupFeeCount > 0,
      hidden: !auditResult.pickupRequestsSummary.hasPickupSheet
    },
    {
      id: 'stuck_returns',
      group: 'logistics',
      label: 'مرتجعات محتجزة بالفروع',
      count: auditResult.stuckReturns.length,
      accent: 'text-amber-600 dark:text-amber-400',
      isAlert: auditResult.stuckReturns.length > 0,
      hidden: uploadedFiles.length === 0
    },
    {
      id: 'not_collected',
      group: 'logistics',
      label: 'لم يُحصّل (مرتجع)',
      count: auditResult.notCollectedCustomer.length,
      accent: 'text-slate-600 dark:text-slate-400',
      isAlert: false,
      hidden: false
    },
    {
      id: 'in_transit_sheet',
      group: 'logistics',
      label: 'قيد التشغيل بالشيت',
      count: auditResult.inTransitInSheet.length,
      accent: 'text-indigo-600 dark:text-indigo-400',
      isAlert: false,
      hidden: auditResult.inTransitInSheet.length === 0
    },
    {
      id: 'overdue',
      group: 'logistics',
      label: 'متأخرة بالشحن',
      count: auditResult.inTransitOverdue.length,
      accent: 'text-amber-600 dark:text-amber-400',
      isAlert: auditResult.inTransitOverdue.length > 0,
      hidden: !matchWithStoreOrders
    },

    // 4. Finance, Wallets & Credits
    {
      id: 'transactions_ledger',
      group: 'finance',
      label: 'سجل Transactions',
      count: auditResult.transactionsSummary.ledgerRows.length,
      accent: 'text-indigo-600 dark:text-indigo-400',
      isAlert: auditResult.transactionsSummary.walletGaps.length > 0,
      hidden: !auditResult.transactionsSummary.hasTransactionsSheet
    },
    {
      id: 'compensations',
      group: 'finance',
      label: 'مركز التعويضات',
      count:
        auditResult.compensationsSummary.entries.length +
        auditResult.transactionsSummary.walletCompensations.length,
      accent:
        auditResult.totals.underCompensatedCount > 0 ||
        auditResult.totals.undocumentedWalletCompCount > 0
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-600 dark:text-emerald-400',
      isAlert:
        auditResult.totals.underCompensatedCount > 0 ||
        auditResult.totals.undocumentedWalletCompCount > 0,
      hidden:
        !auditResult.compensationsSummary.hasCompensationsSheet &&
        auditResult.transactionsSummary.walletCompensations.length === 0
    },
    {
      id: 'bosta_credits',
      group: 'finance',
      label: 'رصيد بوسطة (Credits)',
      count: auditResult.bostaCreditsSummary.entries.length,
      accent: 'text-emerald-600 dark:text-emerald-400',
      isAlert: false,
      hidden: !auditResult.bostaCreditsSummary.hasCreditsSheet
    },
    {
      id: 'online_flex',
      group: 'finance',
      label: 'أونلاين و FlexShip',
      count: auditResult.onlineAndFlexAlerts.length,
      accent: 'text-indigo-600 dark:text-indigo-400',
      isAlert: auditResult.onlineAndFlexAlerts.length > 0,
      hidden: uploadedFiles.length === 0
    },
    {
      id: 'executive_insights',
      group: 'finance',
      label: 'التوقعات والـ VAT والأداء',
      count: lockedPeriods.length + periodSnapshots.length,
      accent: 'text-emerald-600 dark:text-emerald-400',
      isAlert: false,
      hidden: false
    },

    // 5. Records & Archive
    {
      id: 'duplicate',
      group: 'archive',
      label: 'مكرر / محصّل سابقاً',
      count: auditResult.duplicates.length,
      accent: 'text-amber-600 dark:text-amber-400',
      isAlert: auditResult.duplicates.length > 0,
      hidden: false
    },
    {
      id: 'not_found',
      group: 'archive',
      label: 'غير مسجل',
      count: auditResult.notFound.length,
      accent: 'text-slate-500 dark:text-slate-400',
      isAlert: false,
      hidden: false
    },
    {
      id: 'batches',
      group: 'archive',
      label: 'أرشيف الدفعات',
      count: savedBatches.length,
      accent: 'text-indigo-600 dark:text-indigo-400',
      isAlert: false,
      hidden: !allowBatchSettlement
    }
  ];

  const visibleAuditTabs = allAuditTabs.filter(t => !t.hidden);
  const activeGroupId: AuditGroupId = TAB_TO_GROUP[activeTab] || 'claims';

  const auditGroupDefs: Array<{
    id: AuditGroupId;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    tabs: typeof visibleAuditTabs;
    alertCount: number;
    hasAlert: boolean;
  }> = (
    [
      { id: 'claims' as AuditGroupId, label: 'المطالبات والتحصيل', Icon: ShieldAlert },
      { id: 'audits' as AuditGroupId, label: 'رادارات التدقيق والرسوم', Icon: Scale },
      { id: 'logistics' as AuditGroupId, label: 'الشحن والبيك أب', Icon: Truck },
      { id: 'finance' as AuditGroupId, label: 'المحفظة والتعويضات', Icon: Wallet },
      { id: 'archive' as AuditGroupId, label: 'السجلات والأرشيف', Icon: Archive }
    ] as const
  )
    .map(g => {
      const tabs = visibleAuditTabs.filter(t => t.group === g.id);
      const alertTabs = tabs.filter(t => t.isAlert);
      const alertCount =
        alertTabs.length > 0
          ? alertTabs.reduce((sum, t) => sum + t.count, 0)
          : tabs.reduce((sum, t) => sum + t.count, 0);
      return {
        ...g,
        tabs,
        alertCount,
        hasAlert: alertTabs.length > 0
      };
    })
    .filter(g => g.tabs.length > 0);

  const activeGroupTabs = visibleAuditTabs.filter(t => t.group === activeGroupId);
  const activeTabMeta = visibleAuditTabs.find(t => t.id === activeTab) || visibleAuditTabs[0];
  const activeGroupMeta = auditGroupDefs.find(g => g.id === activeGroupId) || auditGroupDefs[0];
  const nonEmptyTabs = visibleAuditTabs.filter(t => t.count > 0);
  const totalRadarSignals =
    auditResult.internalFraudAlerts.length +
    auditResult.totals.returnedInsuranceCount +
    auditResult.totals.returnedUntouchedOpeningCount +
    auditResult.zeroAttemptReturns.length +
    auditResult.customerRiskAlerts.length +
    auditResult.totals.exchangeIssueCount +
    auditResult.pickupRequestsSummary.crossBrandSwapCount +
    forensicAlertsCount;

  const renderShipmentTypeChip = (
    row: Pick<
      SheetAuditRow,
      | 'sheetType'
      | 'oldType'
      | 'isExchangeShipment'
      | 'isCustomerReturnPickup'
      | 'isCarrierOnlinePayment'
      | 'onlinePaymentAmount'
      | 'pointsCreditsUsed'
      | 'codFeeDifferenceDeducted'
      | 'pointsUsageMode'
      | 'matchedOrder'
    >
  ) => {
    const isExch =
      Boolean(row.isExchangeShipment) ||
      isExchangeShipmentType(
        row.sheetType,
        row.oldType,
        row.matchedOrder?.shipmentType,
        row.matchedOrder?.orderType,
        row.matchedOrder?.bostaDeliveryType
      );
    const isCrp =
      !isExch &&
      (Boolean(row.isCustomerReturnPickup) ||
        isCustomerReturnPickupShipmentType(
          row.sheetType,
          row.oldType,
          row.matchedOrder?.shipmentType,
          row.matchedOrder?.orderType,
          row.matchedOrder?.bostaDeliveryType
        ));
    const isOnline =
      Boolean(row.isCarrierOnlinePayment) || (row.onlinePaymentAmount || 0) > 0;
    const pointsUsed = row.pointsCreditsUsed || 0;

    if (!isExch && !isCrp && !isOnline && pointsUsed <= 0) return null;
    const isPartial = isExch && isPickAndChooseShipmentType(row.sheetType, row.oldType);
    return (
      <div className="flex flex-wrap items-center gap-1 mt-0.5">
        {isExch && (
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black ${
              isPartial
                ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                : 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
            }`}
            title={
              row.oldType && row.oldType !== row.sheetType
                ? `النوع السابق بالشيت: ${row.oldType}`
                : row.sheetType || 'EXCHANGE'
            }
          >
            <span>{isPartial ? '📦 تسليم جزئي' : '🔄 تبديل'}</span>
          </span>
        )}
        {isCrp && (
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
            title={
              row.oldType && row.oldType !== row.sheetType
                ? `النوع السابق بالشيت: ${row.oldType}`
                : row.sheetType || 'Customer Return Pickup'
            }
          >
            <span>↩️ استرجاع من العميل</span>
          </span>
        )}
        {isOnline && (
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
            title="العميل دفع لشركة الشحن أونلاين / بالبطاقة"
          >
            <span>💳 دفع أونلاين</span>
          </span>
        )}
        {pointsUsed > 0 && (
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800"
            title={
              row.pointsUsageMode === 'partial_points_cod_diff'
                ? `خصم من النقاط (${formatEgp(pointsUsed)}) + فرق المصاريف من المبلغ المحصل (${formatEgp(row.codFeeDifferenceDeducted || 0)})`
                : `خصم مصاريف الشحنة من رصيد النقاط (${formatEgp(pointsUsed)})`
            }
          >
            <span>
              {row.pointsUsageMode === 'partial_points_cod_diff'
                ? '⭐ نقاط + فرق من التحصيل'
                : '⭐ خصم نقاط'}
            </span>
          </span>
        )}
      </div>
    );
  };

  return (
    <div
      data-cod-workspace="true"
      className={`space-y-4 text-slate-900 dark:text-slate-100 ${isDark ? 'dark' : ''}`}
      dir="rtl"
    >
      {/* Hidden Global File Input (always mounted so "+ إضافة شيتات" works even when drawer is collapsed) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".xlsx,.xls,.csv,.tsv,.txt,.pdf,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={e => {
          if (e.target.files?.length) {
            handleFilesProcess(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Floating Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 left-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold transition-all duration-200 ${
            toast.type === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-700 dark:border-emerald-600'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Executive Header — Calm, Scannable Workspace Shell */}
      <header className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 overflow-hidden shadow-xs">
        {/* Top Row: Identity & Primary Actions */}
        <div className="px-4 sm:px-6 pt-4 pb-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {showBackToDashboard && (
              <Link
                to={`/store/${storeId}/dashboard`}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors shrink-0"
                title="العودة للوحة التحكم"
              >
                <ArrowLeft className="w-4 h-4" />
              </Link>
            )}
            <div className="w-10 h-10 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-600/15 dark:border-emerald-500/20 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                كاشف التحصيلات ومطابقة الإكسيل
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{storeName}</span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {orders.length.toLocaleString('en-US')} طلب بالمتجر
                </span>
                {matchWithStoreOrders && auditResult.alreadySettledCount > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                      {auditResult.alreadySettledCount.toLocaleString('en-US')} محصّل
                    </span>
                  </>
                )}
                {uploadedFiles.length > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 font-semibold">
                      {uploadedFiles.length} ملف مرفوع
                    </span>
                  </>
                )}
                {onUpdateCodCloudState && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <Cloud className="w-3 h-3" />
                      <span>مزامنة سحابية نشطة</span>
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Primary Actions — Clean Hierarchy (1 Primary CTA + Calm Secondary Actions) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isParsing ? (
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : uploadedFiles.length > 0 ? (
                <Plus className="w-3.5 h-3.5" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{uploadedFiles.length > 0 ? 'إضافة شيت / PDF / إيصال' : 'رفع شيت / كشف PDF / إيصال'}</span>
            </button>

            {allowBatchSettlement && onSettleBatch && uploadedFiles.length > 0 && matchWithStoreOrders && selectedRowsList.length > 0 && (
              <button
                type="button"
                onClick={() => openSettleModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-bold shadow-xs transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                <span>اعتماد وتحصيل ({selectedRowsList.length.toLocaleString('en-US')})</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportClaimWorkbook}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>تصدير Excel</span>
            </button>

            <button
              type="button"
              onClick={handleCopyWhatsappClaim}
              disabled={
                totalClaimsCount === 0 &&
                auditResult.missingCompensations.length === 0 &&
                auditResult.totals.uncompensatedRateSizeOverchargeAmount === 0 &&
                auditResult.totals.returnedInsuranceCount === 0 &&
                auditResult.totals.returnedUntouchedOpeningCount === 0 &&
                auditResult.totals.wrongfulPickupFeeCount === 0 &&
                auditResult.totals.crossBrandSwapCount === 0
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedWhatsapp ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>{copiedWhatsapp ? 'تم النسخ' : 'مطالبة واتساب'}</span>
            </button>

            <button
              type="button"
              onClick={handleFetchCarrierApi}
              disabled={isFetchingCarrierApi}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/40 text-xs font-bold text-indigo-700 dark:text-indigo-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="سحب الشحنات والتسويات مباشرة من بوسطة API دون تنزيل شيت"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetchingCarrierApi ? 'animate-spin' : ''}`} />
              <span>{isFetchingCarrierApi ? 'جاري السحب...' : 'جلب من Bosta API'}</span>
            </button>

            <button
              type="button"
              onClick={handleSendExecutiveDigest}
              disabled={isSendingDigest}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 text-xs font-bold text-emerald-700 dark:text-emerald-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="إرسال ملخص الكاشف اليومي للإدارة عبر تليجرام أو واتساب"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isSendingDigest ? 'جاري الإرسال...' : 'ملخص للإدارة'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAdvancedControls(v => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showAdvancedControls
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title="خيارات المطابقة والربط المتقدمة"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>الإعدادات</span>
            </button>
          </div>
        </div>

        {/* Row 2: Clean Primary View Navigation Tabs */}
        <div className="px-4 sm:px-6 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2">
          <nav className="flex items-center gap-1 overflow-x-auto -mb-px" aria-label="أقسام كاشف التحصيلات">
            <button
              type="button"
              onClick={() => setWorkspaceView('orders_hub')}
              className={`inline-flex items-center gap-2 px-3.5 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'orders_hub'
                  ? 'border-emerald-600 dark:border-emerald-400 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>نظرة عامة والأوردرات</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceView('errors_center')}
              className={`inline-flex items-center gap-2 px-3.5 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'errors_center'
                  ? 'border-rose-600 dark:border-rose-400 text-rose-700 dark:text-rose-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ShieldAlert className={`w-3.5 h-3.5 shrink-0 ${unifiedErrorsCount > 0 ? 'text-rose-500' : ''}`} />
              <span>الأخطاء والمطالبات</span>
              {unifiedErrorsCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-extrabold text-rose-600 dark:text-rose-400">
                  ({unifiedErrorsCount.toLocaleString('en-US')})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceView('collections_treasury')}
              className={`inline-flex items-center gap-2 px-3.5 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'collections_treasury'
                  ? 'border-emerald-600 dark:border-emerald-400 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Landmark className="w-3.5 h-3.5 shrink-0" />
              <span>خزينة التحصيلات</span>
              {platformTreasuryAccounts.length > 0 && (
                <span className="font-mono tabular-nums text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-400">
                  (
                  {Math.round(
                    platformTreasuryAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
                  ).toLocaleString('en-US')}{' '}
                  ج.م)
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setWorkspaceView('audit');
                setActiveTab('net_wallet');
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'audit' && activeTab === 'net_wallet'
                  ? 'border-emerald-600 dark:border-emerald-400 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span>محفظة الصافي</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setWorkspaceView('audit');
                if (activeTab === 'net_wallet') {
                  setActiveTab('untransferred');
                }
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceView === 'audit' && activeTab !== 'net_wallet'
                  ? 'border-slate-900 dark:border-white text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span>التدقيق المتقدم</span>
            </button>
          </nav>

          {/* Compact Status + Sheet Config Trigger */}
          <div className="flex items-center gap-3 py-2 text-[11px]">
            <span className="hidden md:inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium">
              <span>الربط بالمتجر:</span>
              <strong className={matchWithStoreOrders ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'}>
                {matchWithStoreOrders ? 'مفعّل' : 'شيتات فقط'}
              </strong>
            </span>
            {uploadedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => setShowUploadConfigPanel(v => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showUploadConfigPanel
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>إدارة الشيتات والأعمدة ({uploadedFiles.length})</span>
                {showUploadConfigPanel ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Progressive Disclosure Drawer: Advanced Sync Toggles & Global Filters */}
        {showAdvancedControls && (
          <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Toggle 1: Match with Store Orders */}
              <button
                type="button"
                role="switch"
                aria-checked={matchWithStoreOrders}
                onClick={() => {
                  const next = !matchWithStoreOrders;
                  setMatchWithStoreOrders(next);
                  notify(
                    next
                      ? 'تم تفعيل المطابقة مع أوردرات قسم الطلبات بالمتجر.'
                      : 'تم التحويل لوضع الشيتات فقط بدون مطابقة أوردرات المتجر.'
                  );
                  if (!next && activeTab === 'uncollected') {
                    setActiveTab('untransferred');
                  }
                }}
                className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  matchWithStoreOrders
                    ? 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Power
                  className={`w-3.5 h-3.5 shrink-0 ${
                    matchWithStoreOrders ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <span>{matchWithStoreOrders ? 'ربط أوردرات المتجر: مفعّل' : 'ربط أوردرات المتجر: متوقف'}</span>
                <span
                  className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                    matchWithStoreOrders
                      ? 'bg-emerald-600 justify-start'
                      : 'bg-slate-300 dark:bg-slate-600 justify-end'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
                </span>
              </button>

              {/* Toggle 2: Product Price Radar */}
              <button
                type="button"
                role="switch"
                aria-checked={enableProductPriceAudit}
                onClick={() => {
                  const next = !enableProductPriceAudit;
                  setEnableProductPriceAudit(next);
                  notify(
                    next
                      ? 'تم تفعيل رادار أسعار المنتجات لمقارنة السعر مع المخزون الموحد.'
                      : 'تم إيقاف رادار أسعار المنتجات.'
                  );
                }}
                className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  enableProductPriceAudit
                    ? 'bg-white dark:bg-slate-900 border-indigo-300 dark:border-indigo-700 text-slate-900 dark:text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
                title="مقارنة سعر COD الفعلي للمنتج مع المخزون الموحد"
              >
                <Power
                  className={`w-3.5 h-3.5 shrink-0 ${
                    enableProductPriceAudit ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'
                  }`}
                />
                <span>رادار أسعار المخزون</span>
                <span
                  className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                    enableProductPriceAudit
                      ? 'bg-indigo-600 justify-start'
                      : 'bg-slate-300 dark:bg-slate-600 justify-end'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
                </span>
              </button>

              {uploadedFiles.length > 0 && auditResult.availableSheetBrands.length > 0 && (
                <select
                  value={sheetBrandFilter}
                  onChange={e => setSheetBrandFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer"
                  title="تصفية البراند / الحساب بالشيت"
                >
                  <option value="all">كل البراندات ({auditResult.availableSheetBrands.length})</option>
                  {auditResult.availableSheetBrands.map(b => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={activeCarrierPreset}
                onChange={e => {
                  const nextPreset = e.target.value as CodCarrierPresetId;
                  setActiveCarrierPreset(nextPreset);
                  const def = CARRIER_PRESETS[nextPreset];
                  if (def && nextPreset !== 'auto') {
                    setMaxExpectedShippingFee(def.defaultMaxExpectedShippingFee);
                  }
                }}
                className="px-3 py-2 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer"
                title="قالب شركة الشحن (بوسطة، تيربو، أرامكس، مايلرز، J&T، R2S)"
              >
                {Object.values(CARRIER_PRESETS).map(preset => (
                  <option key={preset.id} value={preset.id}>
                    شركة الشحن: {preset.shortLabel}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={expectedCreditorIban}
                onChange={e => setExpectedCreditorIban(e.target.value)}
                placeholder="IBAN حساب المتجر (اختياري للتحقق من إشعار PDF)"
                className="w-60 px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 placeholder:text-slate-400"
                title="لمطابقة Creditor IBAN داخل إشعارات EG-ACH PDF"
              />
            </div>

            {uploadedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowUploadConfigPanel(true);
                  setShowAdvancedControls(false);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>فتح إعدادات الأعمدة والملفات</span>
              </button>
            )}
          </div>
        )}
      </header>

      {parseProgress && (
        <div className="bg-white dark:bg-[#0b1120] rounded-xl border border-emerald-200 dark:border-emerald-800/70 px-4 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-xs font-bold text-slate-800 dark:text-slate-100">
            <span className="w-4 h-4 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin shrink-0" />
            <span>{parseProgress.label}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0 w-44">
            <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(5, parseProgress.percent))}%` }}
              />
            </div>
            <span className="text-[11px] font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
              {parseProgress.percent}%
            </span>
          </div>
        </div>
      )}

      {/* UNIVERSAL GUIDED UPLOAD HERO (Shown when no sheets uploaded yet — guides user clearly in 3 steps) */}
      {uploadedFiles.length === 0 ? (
        <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 p-5 sm:p-6 shadow-xs">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            {/* Drag & Drop Target */}
            <div
              onDragOver={e => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`lg:col-span-7 cursor-pointer rounded-2xl border-2 border-dashed p-6 sm:p-8 flex flex-col items-center justify-center text-center transition-all duration-150 ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                  : 'border-slate-300/90 dark:border-slate-700 hover:border-emerald-500 hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3">
                {isParsing ? (
                  <div className="w-5 h-5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Upload className="w-5 h-5" />
                )}
              </div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                اسحب شيتات شركة الشحن وأفلتها هنا، أو اضغط للاختيار
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md leading-relaxed">
                يمكنك رفع ملفات Excel / CSV أو إشعارات البنك EG-ACH PDF معاً — يدعم بوسطة وتيربو وأرامكس ومايلرز وJ&T وR2S وكشوف الحساب البنكية.
              </p>
              <span className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-xs">
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار ملفات Excel / PDF</span>
              </span>
            </div>

            {/* Simple 3-Step Guide */}
            <div className="lg:col-span-5 space-y-3.5 lg:pr-2">
              <div className="text-xs font-extrabold text-slate-400 dark:text-slate-500 uppercase tracking-wide">
                كيف يعمل الكاشف في 3 خطوات؟
              </div>
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono tabular-nums text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      ارفع شيتات بوسطة أو شركة الشحن
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      يتم قراءة الأعمدة وتصنيف كل شيت تلقائياً بدون إعداد يدوي.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono tabular-nums text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      راجع الأوردرات والأخطاء في مكان واحد
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      شاهد فوراً ما وصل للبنك، ما لم يُسحب بعد، وأي فروقات شحن أو تحصيل.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono tabular-nums text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      اعتمد التحصيل أو انسخ مطالبة واتساب
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      حدّث حالات المتجر والدفعات أو صدّر ملف Excel جاهز للمراجعة.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : !showUploadConfigPanel ? (
        /* COMPACT LOADED FILES BAR (Always visible across all views when sheets are loaded) */
        <div
          onDragOver={e => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 transition-colors ${
            isDragging
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400'
              : 'bg-white dark:bg-[#0b1120] border-slate-200/80 dark:border-slate-800/90'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
              <Layers className="w-3.5 h-3.5 text-emerald-600" />
              <span>الشيتات النشطة:</span>
            </span>
            {uploadedFiles.map(f => (
              <span
                key={f.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100/90 dark:bg-slate-800/80 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="max-w-[140px] truncate">{f.fileName}</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                  ({f.rows.length.toLocaleString('en-US')})
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveFile(f.id)}
                  className="text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                  title="إزالة الملف"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowUploadConfigPanel(true)}
              className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
            >
              تخصيص الأعمدة والأنواع
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                setUploadedFiles([]);
                clearCodHunterFiles(storeId);
                notify('تم مسح الشيتات المرفوعة مع الاحتفاظ بتأكيدات البنك المحفوظة.');
              }}
              className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              مسح الكل
            </button>
          </div>
        </div>
      ) : (
        /* EXPANDED MULTI-SHEET UPLOAD + SETTINGS & COLUMN MAPPING PANEL (Accessible from ANY view) */
        <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                إدارة الشيتات المرفوعة وقواعد الحساب
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                أضف ملفات إضافية، عدّل تصنيف أي شيت، أو اضبط حدود الشحن والأعمدة يدوياً
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowUploadConfigPanel(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>إغلاق</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Drag & Drop Upload Box */}
            <div
              onDragOver={e => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`lg:col-span-4 cursor-pointer rounded-xl border-2 border-dashed p-5 flex flex-col justify-center items-center text-center transition-all duration-150 ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                  : 'border-slate-200 dark:border-slate-700/80 hover:border-emerald-400 hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-2">
                {isParsing ? (
                  <div className="w-5 h-5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Upload className="w-5 h-5" />
                )}
              </div>
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                اسحب وأفلت شيتات إضافية هنا
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Orders · Cash Cycles · Transactions · Compensations · Pickup · كشف البنك
              </p>
            </div>

            {/* Right Side: Calculation Mode & Thresholds */}
            <div className="lg:col-span-8 flex flex-col justify-between gap-3.5">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    نظام احتساب المبالغ
                  </label>
                  {allHeaders.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowMappingDrawer(v => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>تخصيص ربط الأعمدة</span>
                      {showMappingDrawer ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100/90 dark:bg-slate-800/70 rounded-xl border border-slate-200/60 dark:border-slate-700/50">
                  {(
                    [
                      {
                        id: 'net_payout' as CodSheetAmountMode,
                        title: 'صافي التحويل مباشرة',
                        desc: 'الشحن مخصوم مسبقاً بالشيت'
                      },
                      {
                        id: 'gross_and_fees' as CodSheetAmountMode,
                        title: 'إجمالي التحصيل + الشحن',
                        desc: 'يدقق COD و Total Fees و Net'
                      },
                      {
                        id: 'gross_only' as CodSheetAmountMode,
                        title: 'إجمالي التحصيل فقط',
                        desc: 'مقارنة قيمة الكاش المحصّل فقط'
                      }
                    ] as const
                  ).map(modeOpt => {
                    const active = mapping.amountMode === modeOpt.id;
                    return (
                      <button
                        key={modeOpt.id}
                        type="button"
                        onClick={() => setMapping(prev => ({ ...prev, amountMode: modeOpt.id }))}
                        className={`text-right px-3 py-2 rounded-lg transition-all duration-150 cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-white border border-slate-200/80 dark:border-slate-700'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <div className="text-xs font-bold flex items-center justify-between gap-1">
                          <span>{modeOpt.title}</span>
                          {active && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {modeOpt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`grid grid-cols-1 gap-3 ${auditResult.availableSheetBrands.length > 0 ? 'sm:grid-cols-2 lg:grid-cols-5' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    تصفية شركة الشحن
                  </label>
                  <div className="relative">
                    <Truck className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={carrierFilter}
                      onChange={e => setCarrierFilter(e.target.value)}
                      className="w-full pr-8 pl-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
                    >
                      <option value="all">جميع شركات الشحن</option>
                      {availableCarriers.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {auditResult.availableSheetBrands.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                      تصفية البراند / الحساب
                    </label>
                    <select
                      value={sheetBrandFilter}
                      onChange={e => setSheetBrandFilter(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
                    >
                      <option value="all">كل البراندات ({auditResult.availableSheetBrands.length})</option>
                      {auditResult.availableSheetBrands.map(b => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    مهلة الشحنات (أيام)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={graceDays}
                    onChange={e => handleSaveGraceDays(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    سماحية الكسور (ج.م)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={toleranceEgp}
                    onChange={e => setToleranceEgp(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    حد الشحن المتوقع (ج.م)
                  </label>
                  <input
                    type="number"
                    min={20}
                    step={5}
                    value={maxExpectedShippingFee}
                    onChange={e =>
                      setMaxExpectedShippingFee(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
                    title="أي شحنة تتجاوز مصاريفها هذا الحد تظهر تلقائياً في تبويب مصاريف ووزن زائد"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Uploaded Files List with Role Selector */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" />
                <span>الشيتات المرفوعة ({uploadedFiles.length}):</span>
              </span>
              {uploadedFiles.map(f => (
                <div
                  key={f.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="max-w-[150px] truncate font-bold">{f.fileName}</span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    ({f.rows.length})
                  </span>
                  <select
                    value={f.role}
                    onChange={e => handleRoleChange(f.id, e.target.value as UploadedSheetRole)}
                    className="text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-0.5 text-indigo-600 dark:text-indigo-400"
                    title="تصنيف نوع الشيت"
                  >
                    <option value="cash_cycles">Cash Cycles (دورات)</option>
                    <option value="bosta_orders">أوردرات بوسطة/الشحن</option>
                    <option value="transactions">Transactions (تحويلات)</option>
                    <option value="compensations">تعويضات (Compensations)</option>
                    <option value="pickup_requests">طلبات البيك أب (Pickup)</option>
                    <option value="bosta_credits">رصيد بوسطة (Bosta Credits)</option>
                    <option value="warehouse_orders">أوردرات المستودع</option>
                    <option value="bank_statement">كشف حساب البنك / إنستاباي</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => handleRemoveFile(f.id)}
                    className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                    title="إزالة الملف"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {Object.keys(manualMatches).length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setManualMatches({});
                    notify('تم مسح جميع المطابقات اليدوية.');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 hover:text-amber-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>مسح الربط اليدوي ({Object.keys(manualMatches).length})</span>
                </button>
              )}
              {Object.keys(manualCreditTrackingMap).length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setManualCreditTrackingMap({});
                    notify('تم مسح ربط قسائم النقاط اليدوي.');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:text-indigo-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>مسح ربط النقاط ({Object.keys(manualCreditTrackingMap).length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setUploadedFiles([]);
                  clearCodHunterFiles(storeId);
                  notify('تم مسح الشيتات المرفوعة مع الاحتفاظ بتأكيدات البنك المحفوظة.');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-600 hover:text-rose-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح جميع الشيتات</span>
              </button>
            </div>
          </div>

          {/* Collapsible Column Mapping Panel */}
          {showMappingDrawer && allHeaders.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
                  <span>ضبط أعمدة الشيتات يدوياً</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMapping(autoDetectSheetMapping(allHeaders))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>كشف تلقائي</span>
                  </button>
                  {onSaveCarrierProfile && (
                    <button
                      type="button"
                      onClick={handleSaveCarrierProfile}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <BookmarkCheck className="w-3.5 h-3.5" />
                      <span>حفظ قالب {carrierFilter === 'all' ? 'عام' : carrierFilter}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود البوليصة / Order Id *
                  </label>
                  <select
                    value={mapping.trackingCol}
                    onChange={e => setMapping(p => ({ ...p, trackingCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- غير محدد --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود صافي التحويل (Net Value)
                  </label>
                  <select
                    value={mapping.netAmountCol}
                    onChange={e => setMapping(p => ({ ...p, netAmountCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- غير محدد --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود إجمالي التحصيل (COD)
                  </label>
                  <select
                    value={mapping.grossAmountCol}
                    onChange={e => setMapping(p => ({ ...p, grossAmountCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- غير محدد --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود مصاريف الشحن (Total Fees)
                  </label>
                  <select
                    value={mapping.feesAmountCol}
                    onChange={e => setMapping(p => ({ ...p, feesAmountCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- غير محدد --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود حالة الدفع (Payment Status)
                  </label>
                  <select
                    value={mapping.paymentStatusCol || ''}
                    onChange={e => setMapping(p => ({ ...p, paymentStatusCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- لا يوجد بالشيت --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود كود التحويل (Cash-out ID)
                  </label>
                  <select
                    value={mapping.cashoutIdCol || ''}
                    onChange={e => setMapping(p => ({ ...p, cashoutIdCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- لا يوجد بالشيت --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود الحالة (Delivery State)
                  </label>
                  <select
                    value={mapping.statusCol}
                    onChange={e => setMapping(p => ({ ...p, statusCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- غير محدد --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود المرجع الداخلي (Business Reference)
                  </label>
                  <select
                    value={mapping.businessRefCol || ''}
                    onChange={e => setMapping(p => ({ ...p, businessRefCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- غير محدد --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    عمود الهاتف للمطابقة الاحتياطية (Phone)
                  </label>
                  <select
                    value={mapping.phoneCol || ''}
                    onChange={e => setMapping(p => ({ ...p, phoneCol: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">-- غير محدد --</option>
                    {allHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {workspaceView !== 'orders_hub' && workspaceView !== 'collections_treasury' && (
        <div className="space-y-3">
          {/* ROI Counter + 7-Day Cash Flow + Executive Quick Jumps Strip */}
          <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 px-4 py-3 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 sm:gap-6">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-600/15 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    عدّاد المسترد والفاقد المكتشف (ROI)
                  </div>
                  <div className="text-sm sm:text-base font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatEgp(roiSummary.totalProtectedAndRecovered)}
                  </div>
                </div>
              </div>

              <div className="h-7 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />

              <div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  السيولة البنكية المتوقعة (7 أيام)
                </div>
                <div className="text-sm sm:text-base font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                  {formatEgp(cashFlowForecast.total7Days)}
                </div>
              </div>

              {roiSummary.bankVerifiedAmount > 0 && (
                <>
                  <div className="h-7 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      مؤكد وصوله للبنك
                    </div>
                    <div className="text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatEgp(roiSummary.bankVerifiedAmount)}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'forecast', label: 'توقّع السيولة', Icon: TrendingUp },
                  { id: 'vat_closing', label: 'تقرير 14% VAT', Icon: Receipt },
                  { id: 'period_delta', label: 'مقارنة الرفعة', Icon: Camera },
                  { id: 'scorecards', label: 'الفروع والموظفين', Icon: ShieldCheck },
                  { id: 'locks_log', label: `قفل الفترة (${lockedPeriods.length})`, Icon: Lock }
                ] as const
              ).map(btn => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setExecutiveSubTab(btn.id);
                    jumpToAuditTab('executive_insights');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <btn.Icon className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span>{btn.label}</span>
                </button>
              ))}
            </div>
          </section>

          <DailyPrioritiesStrip
            auditResult={auditResult}
            claimTickets={claimTickets}
            hasUploadedFiles={uploadedFiles.length > 0}
            onJumpToTab={tab => jumpToAuditTab(tab as AuditTabId)}
            onQuickCreateClaim={openClaimFromPriority}
          />
        </div>
      )}

      {/* MAIN MODERN ORDERS LIFECYCLE SCREEN vs UNIFIED ERRORS CENTER vs FULL AUDIT WORKSPACE */}
      {workspaceView === 'orders_hub' ? (
        <OrdersLifecycleHub
          storeName={storeName}
          orders={orders}
          settings={settings}
          auditResult={auditResult}
          uploadedFilesCount={uploadedFiles.length}
          matchWithStoreOrders={matchWithStoreOrders}
          bankConfirmedCashouts={bankConfirmedCashouts}
          orderBasePath={orderBasePath}
          manualMatches={manualMatches}
          onInspectWaybill={(trackingCode, cashoutId) =>
            setInspectedQuickRef({ mode: 'waybill', trackingCode, cashoutId })
          }
          onInspectCashout={tx => openCashoutOrdersModal(tx)}
          onOpenLinkOrImportModal={row => {
            setLinkModalInitialMode(undefined);
            setLinkOrImportRow(row);
          }}
          onOpenEditOrderModal={row => {
            setLinkModalInitialMode('edit');
            setLinkOrImportRow(row);
          }}
          onDeleteOrderFromStore={
            onDeleteOrderFromStore
              ? orderId => {
                  const res = onDeleteOrderFromStore(orderId);
                  setManualMatches(prev => {
                    const next = { ...prev };
                    for (const [k, v] of Object.entries(next)) {
                      if (v === orderId) delete next[k];
                    }
                    return next;
                  });
                  if (res) {
                    notify(
                      `تم فك ربط وحذف الأوردر #${res.orderNumber} من المتجر · مسح ${res.removedWalletTxs} حركة من المحفظة${
                        res.restoredUnits > 0
                          ? ` · رد ${res.restoredUnits} قطعة للمخزون الموحّد`
                          : ''
                      }.`
                    );
                  } else {
                    notify('تم فك ربط وحذف الأوردر وحركاته من المحفظة.');
                  }
                }
              : undefined
          }
          onUploadSheets={() => fileInputRef.current?.click()}
          onOpenAuditWorkspace={() => {
            setWorkspaceView('audit');
            if (activeTab === 'net_wallet') setActiveTab('untransferred');
          }}
          onOpenWallet={() => {
            setWorkspaceView('audit');
            setActiveTab('net_wallet');
          }}
          onOpenErrorsCenter={() => setWorkspaceView('errors_center')}
          errorsCount={unifiedErrorsCount}
          onBulkSyncSheetStatuses={onBulkSyncSheetStatuses}
          onBulkCreateOrdersFromSheet={onBulkCreateOrdersFromSheet}
          onNotify={notify}
        />
      ) : workspaceView === 'errors_center' ? (
        <ErrorsCenterPanel
          storeName={storeName}
          auditResult={auditResult}
          orderBasePath={orderBasePath}
          dailyAutoAuditEnabled={dailyAutoAuditEnabled}
          lastDailyAuditAt={lastDailyAuditAt}
          isSendingDailyAlert={isSendingDigest}
          onToggleDailyAutoAudit={handleToggleDailyAutoAudit}
          onRunDailyAutomatedAuditNow={dispatchToAdmin =>
            void runDailyAutomatedAudit({ manual: true, dispatchToAdmin })
          }
          onInspectWaybill={(trackingCode, cashoutId) =>
            setInspectedQuickRef({ mode: 'waybill', trackingCode, cashoutId })
          }
          onInspectCashout={tx => openCashoutOrdersModal(tx)}
          onOpenLinkOrImportModal={row => setLinkOrImportRow(row)}
          onJumpToAuditTab={(tab, search) =>
            jumpToAuditTab(tab as AuditTabId, search ? { search } : undefined)
          }
          onOpenClaimTicket={openClaimFromUnifiedError}
          onNotify={notify}
        />
      ) : workspaceView === 'collections_treasury' ? (
        <CollectionsTreasuryPanel
          storeName={storeName}
          storeWalletBalance={storeWallet?.balance}
          accounts={platformTreasuryAccounts}
          transactions={platformTreasuryTransactions}
          bankConfirmedCashouts={bankConfirmedCashouts}
          auditResult={auditResult}
          lockedPeriods={lockedPeriods}
          autoDepositOnBankMatch={autoDepositOnBankMatch}
          onToggleAutoDepositOnBankMatch={enabled => handleToggleAutoDepositOnBankMatch(enabled)}
          onCreateAccount={handleCreatePlatformTreasuryAccount}
          onDepositCashout={handleConfirmAndDepositCashout}
          onDepositAllReadyCashouts={handleDepositAllReadyCashouts}
          onPayoutMerchant={handlePayoutMerchantFromPlatformTreasury}
          onInspectCashoutId={cashoutId => {
            const found = auditResult.transactionsSummary.entries.find(
              e => e.cashoutId.trim().toUpperCase() === cashoutId.trim().toUpperCase()
            );
            if (found) {
              openCashoutOrdersModal(found);
            } else {
              jumpToAuditTab('cashout_audit', { search: cashoutId });
            }
          }}
          onNotify={notify}
        />
      ) : (
        <>
      {/* Executive 4-KPI Strip — Clean Financial Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* KPI 1: Collected by Courier, NOT Transferred */}
        <button
          type="button"
          onClick={() => setActiveTab('untransferred')}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            activeTab === 'untransferred'
              ? 'border-rose-400 dark:border-rose-500/80 ring-2 ring-rose-500/10'
              : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              متحصل ولم يُحوّل بعد
            </span>
            <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-rose-600 dark:text-rose-400 leading-none">
            {formatEgp(auditResult.totals.collectedUntransferredAmount)}
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {auditResult.collectedUntransferred.length.toLocaleString('en-US')} شحنة · تحصيل{' '}
            {formatEgp(auditResult.totals.collectedUntransferredGross)}
          </div>
        </button>

        {/* KPI 2: Delivered in Store Orders Missing From Sheets */}
        <button
          type="button"
          onClick={() => matchWithStoreOrders && setActiveTab('uncollected')}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            activeTab === 'uncollected'
              ? 'border-rose-400 dark:border-rose-500/80 ring-2 ring-rose-500/10'
              : 'border-slate-200/90 dark:border-slate-800/90'
          } ${!matchWithStoreOrders ? 'opacity-60' : 'hover:border-slate-300 dark:hover:border-slate-700'}`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              مسلّمة بالمتجر بدون شيت
            </span>
            <Clock className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-rose-600 dark:text-rose-400 leading-none">
            {matchWithStoreOrders
              ? formatEgp(auditResult.totals.uncollectedDeliveredAmount)
              : 'متوقف'}
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {matchWithStoreOrders
              ? `${auditResult.uncollectedDelivered.length.toLocaleString('en-US')} أوردر مسلّم لم يظهر بالشيت`
              : 'فعّل ربط أوردرات المتجر من الإعدادات'}
          </div>
        </button>

        {/* KPI 3: Short Paid + Returned / Not Collected */}
        <button
          type="button"
          onClick={() => setActiveTab('discrepancy')}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            activeTab === 'discrepancy'
              ? 'border-amber-400 dark:border-amber-500/80 ring-2 ring-amber-500/10'
              : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              فروقات وخصومات زائدة
            </span>
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-amber-600 dark:text-amber-400 leading-none">
            {formatEgp(auditResult.totals.shortPaidDeficitAmount)}
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {auditResult.shortPaid.length} عجز · {auditResult.notCollectedCustomer.length} مرتجع (شحن{' '}
            {formatEgp(auditResult.totals.returnedFeesDeducted)})
          </div>
        </button>

        {/* KPI 4: Paid & Matched Ready for Settlement */}
        <button
          type="button"
          onClick={() => setActiveTab('matched')}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            activeTab === 'matched'
              ? 'border-emerald-400 dark:border-emerald-500/80 ring-2 ring-emerald-500/10'
              : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              مطابق وجاهز للتحصيل
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400 leading-none">
            {formatEgp(auditResult.totals.matchedReadyNetAmount)}
          </div>
          <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {auditResult.matchedReady.length.toLocaleString('en-US')} بوليصة مطابقة وجاهزة للاعتماد
          </div>
        </button>
      </div>

      {/* Compact Executive Command Ribbon (Lifecycle + Radars + Bank Wallet — Progressive Disclosure) */}
      {uploadedFiles.length > 0 && (
        <div className="bg-white dark:bg-slate-900/95 rounded-2xl border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          {/* Top Compact Insights Summary Bar */}
          <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              <button
                type="button"
                onClick={() => setShowLifecycleDeck(v => !v)}
                className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
              >
                <Layers className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>خريطة المراحل والرادارات</span>
                {totalRadarSignals > 0 && (
                  <span className="font-mono tabular-nums text-[11px] font-black text-rose-600 dark:text-rose-400">
                    · {totalRadarSignals} تنبيه
                  </span>
                )}
                {showLifecycleDeck ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>

              {/* Quick Glance Telemetry Metrics (Unboxed, Clickable) */}
              {auditResult.pickupRequestsSummary.hasPickupSheet && (
                <button
                  type="button"
                  onClick={() => setActiveTab('pickup_requests')}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="font-mono tabular-nums">
                    بيك أب: {auditResult.pickupRequestsSummary.totalPickedUpParcels.toLocaleString('en-US')} طرد
                  </span>
                  {auditResult.pickupRequestsSummary.crossBrandSwapCount > 0 && (
                    <span className="font-black text-rose-600 dark:text-rose-400 font-mono tabular-nums">
                      ({auditResult.pickupRequestsSummary.crossBrandSwapCount} تبديل مخزن)
                    </span>
                  )}
                </button>
              )}

              {auditResult.stuckReturns.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('stuck_returns')}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer font-mono tabular-nums"
                >
                  <Truck className="w-3.5 h-3.5 shrink-0" />
                  <span>{auditResult.stuckReturns.length} مرتجع عالق</span>
                </button>
              )}

              {auditResult.feeAnomalies.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('fee_anomalies')}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer font-mono tabular-nums"
                >
                  <Scale className="w-3.5 h-3.5 shrink-0" />
                  <span>رسوم زائدة +{formatEgp(auditResult.totals.totalFeeOverchargeAmount)}</span>
                </button>
              )}

              {forensicAlertsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('cashout_audit')}
                  className="inline-flex items-center gap-1 text-[11px] font-black text-rose-600 dark:text-rose-400 hover:underline cursor-pointer font-mono tabular-nums"
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    تدقيق الدفعات: {forensicAlertsCount} تنبيه
                    {forensicClaimsAmount > 0 ? ` (${formatEgp(forensicClaimsAmount)})` : ''}
                  </span>
                </button>
              )}

              {auditResult.transactionsSummary.hasTransactionsSheet && (
                <button
                  type="button"
                  onClick={() => setShowBankCashoutsPanel(v => !v)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200 transition-colors cursor-pointer"
                >
                  <Landmark className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>
                    دفعات البنك{' '}
                    <span className="font-mono tabular-nums">
                      ({bankConfirmStats.confirmedCount}/{bankConfirmStats.totalCount})
                    </span>
                  </span>
                  {auditResult.transactionsSummary.currentWalletBalance !== null && (
                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      · المحفظة {formatEgp(auditResult.transactionsSummary.currentWalletBalance)}
                    </span>
                  )}
                  {showBankCashoutsPanel ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              {auditResult.transactionsSummary.hasTransactionsSheet &&
                auditResult.transactionsSummary.walletIntegrityStatus === 'mismatch_found' && (
                  <button
                    type="button"
                    onClick={() => setShowBankCashoutsPanel(true)}
                    className="inline-flex items-center gap-1 font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{auditResult.transactionsSummary.walletGaps.length} فجوة رصيد</span>
                  </button>
                )}
              <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                {uploadedFiles.length} شيت محفوظ تلقائياً
              </span>
            </div>
          </div>

          {/* Expandable 4-Stage Lifecycle & 4-Radar Deck */}
          {showLifecycleDeck && (
            <div className="px-4 pb-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/40 dark:bg-slate-950/30">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
                {/* Stage 1: Pickup */}
                <button
                  type="button"
                  onClick={() => {
                    if (auditResult.pickupRequestsSummary.hasPickupSheet) {
                      setActiveTab('pickup_requests');
                    } else {
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`text-right p-3.5 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 cursor-pointer ${
                    activeTab === 'pickup_requests'
                      ? 'border-indigo-400 dark:border-indigo-600 ring-1 ring-indigo-500/15'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      1. الاستلام (Pickup)
                    </span>
                    <Package className="w-4 h-4 text-indigo-600 shrink-0" />
                  </div>
                  {auditResult.pickupRequestsSummary.hasPickupSheet ? (
                    <>
                      <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                        {auditResult.pickupRequestsSummary.totalPickedUpParcels.toLocaleString('en-US')} مسحوب ·{' '}
                        {auditResult.pickupRequestsSummary.totalReceivedParcels.toLocaleString('en-US')} بالفرع
                      </div>
                      <div
                        className={`mt-1 text-[11px] font-semibold font-mono tabular-nums ${
                          auditResult.pickupRequestsSummary.crossBrandSwapCount > 0 ||
                          auditResult.pickupRequestsSummary.wrongfulPickupFeeCount > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : auditResult.pickupRequestsSummary.varianceGapCount > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {auditResult.pickupRequestsSummary.wrongfulPickupFeeCount > 0
                          ? `${auditResult.pickupRequestsSummary.wrongfulPickupFeeCount} خصم بيك أب خاطئ (-${formatEgp(auditResult.pickupRequestsSummary.wrongfulPickupFeeAmount)})`
                          : `${auditResult.pickupRequestsSummary.totalPickups} طلب · ${
                              auditResult.pickupRequestsSummary.varianceGapCount > 0
                                ? `${auditResult.pickupRequestsSummary.varianceGapCount} فرق استلام بالفرع`
                                : 'كل المسحوب مستلم بالفرع'
                            }`}
                        {auditResult.pickupRequestsSummary.crossBrandSwapCount > 0 && (
                          <span className="block text-[10px] font-black text-rose-600 dark:text-rose-400 mt-0.5">
                            {auditResult.pickupRequestsSummary.crossBrandSwapCount} تبديل مخزن/براند (
                            {auditResult.pickupRequestsSummary.crossBrandSwappedReturnsCount} مرتجع)
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="font-semibold text-slate-500 dark:text-slate-400">
                        شيت البيك أب غير مرفوع
                      </div>
                      <div className="mt-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">
                        اضغط لرفع Pickup Requests وتتبع استلام الفرع
                      </div>
                    </>
                  )}
                </button>

                {/* Stage 2: Deliveries & Hubs */}
                <button
                  type="button"
                  onClick={() =>
                    setActiveTab(auditResult.stuckReturns.length > 0 ? 'stuck_returns' : 'in_transit_sheet')
                  }
                  className={`text-right p-3.5 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 cursor-pointer ${
                    activeTab === 'stuck_returns' || activeTab === 'in_transit_sheet'
                      ? 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-500/15'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      2. الشحن والفروع (Deliveries)
                    </span>
                    <Truck className="w-4 h-4 text-amber-500 shrink-0" />
                  </div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                    {auditResult.inTransitInSheet.length.toLocaleString('en-US')} قيد التشغيل ·{' '}
                    {auditResult.notCollectedCustomer.length.toLocaleString('en-US')} مرتجع
                  </div>
                  <div
                    className={`mt-1 text-[11px] font-semibold font-mono tabular-nums ${
                      auditResult.stuckReturns.length > 0 ||
                      auditResult.deliverySlaSummary.returnedAfterDelayCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {auditResult.stuckReturns.length > 0
                      ? `${auditResult.stuckReturns.length} مرتجع عالق بالفروع (${formatEgp(auditResult.totals.stuckReturnsValueAmount)})`
                      : 'لا توجد مرتجعات عالقة بالفروع'}
                    {auditResult.deliverySlaSummary.hasDeliveriesSlaData &&
                      (auditResult.deliverySlaSummary.returnedAfterDelayCount > 0 ||
                        auditResult.deliverySlaSummary.delayedDeliveredCount > 0 ||
                        auditResult.deliverySlaSummary.overdueActiveCount > 0) && (
                        <span className="block text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                          SLA التسليم: {auditResult.deliverySlaSummary.returnedAfterDelayCount} ارتجع بعد تأخير ·{' '}
                          {auditResult.deliverySlaSummary.delayedDeliveredCount} تسليم متأخر
                        </span>
                      )}
                  </div>
                </button>

                {/* Stage 3: Cash Cycles & Fees */}
                <button
                  type="button"
                  onClick={() =>
                    setActiveTab(
                      auditResult.collectedUntransferred.length > 0
                        ? 'untransferred'
                        : auditResult.feeAnomalies.length > 0
                        ? 'fee_anomalies'
                        : 'matched'
                    )
                  }
                  className={`text-right p-3.5 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 cursor-pointer ${
                    activeTab === 'untransferred' || activeTab === 'fee_anomalies' || activeTab === 'matched'
                      ? 'border-emerald-400 dark:border-emerald-600 ring-1 ring-emerald-500/15'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      3. التحصيل والخصم (Cash Cycles)
                    </span>
                    <Scale className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                    {auditResult.matchedReady.length.toLocaleString('en-US')} محوّل مطابق ·{' '}
                    <span
                      className={
                        auditResult.collectedUntransferred.length > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }
                    >
                      {auditResult.collectedUntransferred.length.toLocaleString('en-US')} معلق
                    </span>
                  </div>
                  <div
                    className={`mt-1 text-[11px] font-semibold font-mono tabular-nums ${
                      auditResult.feeAnomalies.length > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {auditResult.feeAnomalies.length > 0
                      ? `${auditResult.feeAnomalies.length} شحنة بمصاريف زائدة (+${formatEgp(auditResult.totals.totalFeeOverchargeAmount)})`
                      : `إجمالي صافي الشيتات ${formatEgp(auditResult.totals.totalSheetNetAmount)}`}
                  </div>
                </button>

                {/* Stage 4: Bank Cashouts, Dual-Wallet Compensations & Bosta Credits */}
                <button
                  type="button"
                  onClick={() =>
                    setActiveTab(
                      auditResult.missingCompensations.length > 0
                        ? 'missing_comp'
                        : auditResult.bostaCreditsSummary.hasCreditsSheet &&
                          !auditResult.transactionsSummary.hasTransactionsSheet
                        ? 'bosta_credits'
                        : auditResult.compensationsSummary.hasCompensationsSheet ||
                          auditResult.transactionsSummary.walletCompensations.length > 0
                        ? 'compensations'
                        : auditResult.bostaCreditsSummary.hasCreditsSheet
                        ? 'bosta_credits'
                        : 'transactions_ledger'
                    )
                  }
                  className={`text-right p-3.5 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 cursor-pointer ${
                    activeTab === 'transactions_ledger' ||
                    activeTab === 'compensations' ||
                    activeTab === 'bosta_credits' ||
                    activeTab === 'missing_comp'
                      ? 'border-indigo-400 dark:border-indigo-600 ring-1 ring-indigo-500/15'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      4. البنك والتعويضات (محفظة + نقاط)
                    </span>
                    <Landmark className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                    {bankConfirmStats.totalCount > 0
                      ? `${bankConfirmStats.confirmedCount}/${bankConfirmStats.totalCount} دفعة مؤكدة بالبنك`
                      : auditResult.bostaCreditsSummary.hasCreditsSheet
                      ? `نقاط Credits: ${formatEgp(auditResult.bostaCreditsSummary.currentCreditsBalance || 0)}`
                      : 'لا توجد دفعات Transactions'}
                  </div>
                  <div
                    className={`mt-1 text-[11px] font-semibold font-mono tabular-nums ${
                      auditResult.missingCompensations.length > 0 ||
                      auditResult.totals.underCompensatedCount > 0 ||
                      auditResult.totals.undocumentedWalletCompCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {auditResult.missingCompensations.length > 0
                      ? `${auditResult.missingCompensations.length} تالف/مفقود/منقوص يستحق مطالبة`
                      : auditResult.totals.undocumentedWalletCompCount > 0
                      ? `${auditResult.totals.undocumentedWalletCompCount} تعويض محفظة غير موثق (${formatEgp(auditResult.totals.undocumentedWalletCompAmount)})`
                      : auditResult.bostaCreditsSummary.hasCreditsSheet && bankConfirmStats.totalCount > 0
                      ? `محفظة ${formatEgp(auditResult.transactionsSummary.totalCompensations)} · نقاط +${formatEgp(auditResult.bostaCreditsSummary.voucherCreditsAmount)}`
                      : auditResult.compensationsSummary.hasCompensationsSheet
                      ? `${auditResult.compensationsSummary.entries.length} تعويض (${formatEgp(auditResult.compensationsSummary.totalCompensatedAmount)})`
                      : auditResult.bostaCreditsSummary.hasCreditsSheet
                      ? `قسائم نقاط +${formatEgp(auditResult.bostaCreditsSummary.totalAddedCredits)} · صرف -${formatEgp(auditResult.bostaCreditsSummary.totalSpentCredits)}`
                      : 'كل التالف/المفقود مغطى أو غير موجود'}
                  </div>
                </button>
              </div>

              {/* Anti-Fraud & 7 Loopholes Defense Radar Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('fraud_alerts')}
                  className={`text-right p-3 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 flex items-center justify-between gap-2 cursor-pointer ${
                    activeTab === 'fraud_alerts'
                      ? 'border-rose-400 dark:border-rose-600 ring-1 ring-rose-500/15'
                      : auditResult.internalFraudAlerts.length > 0
                      ? 'border-rose-200 dark:border-rose-900/60 hover:border-rose-300'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span className="truncate">التلاعب و0 COD وشذوذ الأسعار</span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5 truncate">
                      {auditResult.internalFraudAlerts.length > 0
                        ? `${auditResult.internalFraudAlerts.length} شبهة (${formatEgp(auditResult.totals.internalFraudRiskAmount)})`
                        : enableProductPriceAudit
                        ? `مقارنة المخزون مفعّلة (${unifiedPricedProductsCount} منتج)`
                        : 'رادار الأسعار OFF'}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-black text-base shrink-0 ${
                      auditResult.internalFraudAlerts.length > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {auditResult.internalFraudAlerts.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeeAnomalyFilter(
                      auditResult.totals.returnedUntouchedOpeningCount > 0
                        ? 'untouched_opening'
                        : auditResult.totals.returnedInsuranceCount > 0
                        ? 'returned_insurance'
                        : 'all'
                    );
                    setActiveTab('fee_anomalies');
                  }}
                  className={`text-right p-3 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 flex items-center justify-between gap-2 cursor-pointer ${
                    activeTab === 'fee_anomalies'
                      ? 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-500/15'
                      : auditResult.totals.returnedInsuranceCount > 0 ||
                        auditResult.totals.returnedUntouchedOpeningCount > 0 ||
                        auditResult.totals.zeroCodDeliveredCount > 0
                      ? 'border-amber-200 dark:border-amber-900/60 hover:border-amber-300'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span className="truncate">تأمين وفتح باطل وتأخير SLA</span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5 truncate">
                      {auditResult.totals.returnedInsuranceCount > 0 || auditResult.totals.returnedUntouchedOpeningCount > 0
                        ? `${auditResult.totals.returnedInsuranceCount} تأمين مرتجع · ${auditResult.totals.returnedUntouchedOpeningCount} فتح باطل`
                        : auditResult.payoutSlaSummary.delayedCount > 0
                        ? `${auditResult.payoutSlaSummary.delayedCount} شحنة متأخرة التحويل`
                        : 'لا توجد خصومات غير مستحقة'}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-black text-base shrink-0 ${
                      auditResult.totals.returnedInsuranceCount + auditResult.totals.returnedUntouchedOpeningCount > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {auditResult.totals.returnedInsuranceCount + auditResult.totals.returnedUntouchedOpeningCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('zero_attempt_returns')}
                  className={`text-right p-3 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 flex items-center justify-between gap-2 cursor-pointer ${
                    activeTab === 'zero_attempt_returns'
                      ? 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-500/15'
                      : auditResult.zeroAttemptReturns.length > 0
                      ? 'border-amber-200 dark:border-amber-900/60 hover:border-amber-300'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="truncate">مرتجعات بـ 0 محاولة توصيل</span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5 truncate">
                      {auditResult.zeroAttemptReturns.length > 0
                        ? `${auditResult.zeroAttemptReturns.length} مرتجع وهمي (خصم ${formatEgp(auditResult.totals.zeroAttemptFeesAmount)})`
                        : 'كل المرتجعات تمت محاولة تسليمها'}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-black text-base shrink-0 ${
                      auditResult.zeroAttemptReturns.length > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {auditResult.zeroAttemptReturns.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setActiveTab(auditResult.exchangeAudits.length > 0 ? 'exchange_audits' : 'customer_risk')
                  }
                  className={`text-right p-3 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 flex items-center justify-between gap-2 cursor-pointer ${
                    activeTab === 'customer_risk' || activeTab === 'exchange_audits'
                      ? 'border-indigo-400 dark:border-indigo-600 ring-1 ring-indigo-500/15'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <UserX className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span className="truncate">العملاء الخطرين والاستبدال</span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5 truncate">
                      {auditResult.exchangeAudits.length > 0
                        ? auditResult.totals.exchangeIssueCount > 0
                          ? `${auditResult.totals.exchangeIssueCount} مخالفة استبدال · ${auditResult.customerRiskAlerts.length} رقم خطر`
                          : `${auditResult.exchangeAudits.length} استبدال سليم · ${auditResult.customerRiskAlerts.length} رقم خطر`
                        : auditResult.customerRiskAlerts.length > 0
                        ? `${auditResult.customerRiskAlerts.length} رقم خطر (حرق ${formatEgp(auditResult.totals.customerRiskBurnedFees)})`
                        : 'سليم (لا أرقام خطرة أو أخطاء استبدال)'}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-black text-base shrink-0 ${
                      auditResult.customerRiskAlerts.length + auditResult.totals.exchangeIssueCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {auditResult.customerRiskAlerts.length + auditResult.totals.exchangeIssueCount}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Expandable Bank & Transactions Reconciliation Deck */}
          {auditResult.transactionsSummary.hasTransactionsSheet && showBankCashoutsPanel && (
            <div className="px-4 pb-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Receipt className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="font-black text-slate-900 dark:text-white">
                    مطابقة كشف الحساب والتحويلات البنكية (Transactions)
                  </span>
                  {auditResult.transactionsSummary.walletIntegrityStatus === 'verified' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>تسلسل المحفظة سليم 100%</span>
                    </span>
                  )}
                  {auditResult.transactionsSummary.walletIntegrityStatus === 'mismatch_found' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{auditResult.transactionsSummary.walletGaps.length} فجوة بالرصيد التراكمي</span>
                    </span>
                  )}
                  {auditResult.transactionsSummary.walletIntegrityStatus === 'partial_filtered' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>كشف فئة جزئية</span>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {auditResult.transactionsSummary.unlinkedCashoutTotal > 0 && (
                    <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                      تحويلات عامة غير مربوطة: {formatEgp(auditResult.transactionsSummary.unlinkedCashoutTotal)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => jumpToAuditTab('transactions_ledger')}
                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    فتح السجل الكامل ({auditResult.transactionsSummary.ledgerRows.length.toLocaleString('en-US')})
                  </button>
                </div>
              </div>

              {auditResult.transactionsSummary.walletGaps.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/60 text-xs space-y-1">
                  <div className="font-black text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>تم رصد فجوة أو حذف/تعديل في تسلسل الرصيد التراكمي لملف Transactions:</span>
                  </div>
                  {auditResult.transactionsSummary.walletGaps.slice(0, 5).map(g => (
                    <div key={g.id} className="text-[11px] font-mono tabular-nums text-rose-700 dark:text-rose-200">
                      • {g.reasonSummary}
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <div className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-slate-500 text-[11px]">دورات التحصيل</div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white mt-0.5">
                    {formatEgp(auditResult.transactionsSummary.totalCollectionCycles)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-slate-500 text-[11px]">مصاريف بوسطة</div>
                  <div className="font-mono tabular-nums font-black text-rose-600 mt-0.5">
                    -{formatEgp(auditResult.transactionsSummary.totalBostaFeesCycles)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-slate-500 text-[11px]">صافي الدورات</div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white mt-0.5">
                    {formatEgp(auditResult.transactionsSummary.netCycleBalance)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-slate-500 text-[11px]">إجمالي المحوّل للبنك</div>
                  <div className="font-mono tabular-nums font-black text-emerald-600 mt-0.5">
                    {formatEgp(auditResult.transactionsSummary.totalCashouts)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-slate-500 text-[11px]">تعويضات بوسطة</div>
                  <div className="font-mono tabular-nums font-black text-emerald-600 mt-0.5">
                    +{formatEgp(auditResult.transactionsSummary.totalCompensations)}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="text-slate-500 text-[11px]">تحويل + تغليف + بيك أب</div>
                  <div className="font-mono tabular-nums font-bold text-slate-600 dark:text-slate-300 mt-0.5 text-[11px]">
                    رسوم {formatEgp(auditResult.transactionsSummary.totalTransferFees)} · تغليف {formatEgp(auditResult.transactionsSummary.packingMaterialNet)} · بيك أب {formatEgp(auditResult.transactionsSummary.pickupFeesTotal)}
                  </div>
                  {auditResult.totals.wrongfulPickupFeeCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveTab(
                          auditResult.pickupRequestsSummary.hasPickupSheet
                            ? 'pickup_requests'
                            : 'fee_anomalies'
                        )
                      }
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>
                        منها {formatEgp(auditResult.totals.wrongfulPickupFeeAmount)} خصم خاطئ ({auditResult.totals.wrongfulPickupFeeCount})
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {auditResult.transactionsSummary.entries.filter(e => e.cashoutAmount > 0).length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <table className="w-full text-right text-xs">
                    <thead className="text-slate-500">
                      <tr>
                        <th className="py-2.5 px-3 font-bold whitespace-nowrap">كود التحويل (Cashout ID)</th>
                        <th className="py-2.5 px-3 font-bold whitespace-nowrap">التاريخ</th>
                        <th className="py-2.5 px-3 font-bold text-left whitespace-nowrap">مبلغ التحويل للبنك</th>
                        <th className="py-2.5 px-3 font-bold text-left whitespace-nowrap">رسوم التحويل</th>
                        <th className="py-2.5 px-3 font-bold text-center whitespace-nowrap">أوردرات Cash Cycles</th>
                        <th className="py-2.5 px-3 font-bold">التعويضات وخصم التغليف</th>
                        <th className="py-2.5 px-3 font-bold">الحالة والمطابقة البنكية</th>
                        <th className="py-2.5 px-3 font-bold whitespace-nowrap">وصول البنك</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {auditResult.transactionsSummary.entries
                        .filter(e => e.cashoutAmount > 0)
                        .map(tx => {
                          const bankMatched =
                            !tx.isUnlinkedGeneralPayout &&
                            tx.linkedOrderCount > 0 &&
                            Math.abs(tx.bankVariance) <= 1;
                          const otherAdj =
                            Math.round(
                              (tx.linkedAdjustmentsTotal -
                                tx.linkedCompensationsTotal -
                                tx.linkedPackingTotal -
                                tx.linkedPickupTotal) *
                                100
                            ) / 100;
                          const hasAnyAdj =
                            tx.linkedCompensationsTotal !== 0 ||
                            tx.linkedPackingTotal !== 0 ||
                            tx.linkedPickupTotal !== 0 ||
                            otherAdj !== 0;

                          const eqParts: string[] = [tx.linkedNetTotal.toLocaleString('en-US')];
                          if (tx.linkedCompensationsTotal !== 0) {
                            eqParts.push(
                              `${tx.linkedCompensationsTotal > 0 ? '+' : '-'} ${Math.abs(tx.linkedCompensationsTotal).toLocaleString('en-US')}`
                            );
                          }
                          if (tx.linkedPackingTotal !== 0) {
                            eqParts.push(
                              `${tx.linkedPackingTotal > 0 ? '+' : '-'} ${Math.abs(tx.linkedPackingTotal).toLocaleString('en-US')}`
                            );
                          }
                          if (tx.linkedPickupTotal !== 0) {
                            eqParts.push(
                              `${tx.linkedPickupTotal > 0 ? '+' : '-'} ${Math.abs(tx.linkedPickupTotal).toLocaleString('en-US')}`
                            );
                          }
                          if (otherAdj !== 0) {
                            eqParts.push(
                              `${otherAdj > 0 ? '+' : '-'} ${Math.abs(otherAdj).toLocaleString('en-US')}`
                            );
                          }
                          if (tx.transferFees !== 0) {
                            eqParts.push(`- ${tx.transferFees.toLocaleString('en-US')}`);
                          }

                          return (
                            <tr key={tx.id}>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setInspectedCashout(tx)}
                                  className="font-mono tabular-nums font-black text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1.5 cursor-pointer"
                                  title="فتح فاتورة السحب النقدي التفصيلية"
                                >
                                  <span>{tx.cashoutId}</span>
                                  <span className="text-[10px] font-sans font-bold text-indigo-500 dark:text-indigo-300">
                                    · الفاتورة
                                  </span>
                                </button>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                                {tx.date || '-'}
                              </td>
                              <td className="py-2.5 px-3 text-left font-mono tabular-nums whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => openCashoutOrdersModal(tx)}
                                  title="اضغط لعرض الأوردرات والبوالص المرتبطة بمبلغ التحويل"
                                  className="group inline-flex flex-col items-end font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                                >
                                  <span className="group-hover:underline decoration-emerald-500/60 underline-offset-4">
                                    {formatEgp(tx.cashoutAmount)}
                                  </span>
                                  <span className="text-[10px] font-sans font-semibold text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                                    {tx.linkedOrderCount > 0
                                      ? `عرض ${tx.linkedOrderCount} أوردر`
                                      : 'عرض التفاصيل'}
                                  </span>
                                </button>
                              </td>
                              <td className="py-2.5 px-3 text-left font-mono tabular-nums text-slate-500 whitespace-nowrap">
                                {tx.transferFees > 0 ? `-${formatEgp(tx.transferFees)}` : '0 ج.م'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono tabular-nums font-bold whitespace-nowrap">
                                {tx.linkedOrderCount > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => openCashoutOrdersModal(tx)}
                                    title="عرض الأوردرات المرتبطة بهذه الدفعة"
                                    className="inline-flex flex-col items-center hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
                                  >
                                    <span className="hover:underline">{formatEgp(tx.linkedNetTotal)}</span>
                                    <span className="text-[11px] font-normal text-slate-500 block">
                                      ({tx.linkedDeliveredCount} مسلّم · {tx.linkedReturnedCount} مرتجع)
                                    </span>
                                  </button>
                                ) : (
                                  <span className="text-slate-400">0</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {hasAnyAdj ? (
                                  <div className="space-y-0.5 text-[11px]">
                                    {tx.linkedCompensationsTotal !== 0 && (
                                      <div className="flex items-center gap-1.5 font-mono tabular-nums">
                                        <span className="text-slate-500 font-sans">تعويض:</span>
                                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                          +{formatEgp(tx.linkedCompensationsTotal)}
                                        </span>
                                      </div>
                                    )}
                                    {compensationsByCashoutId.get(tx.cashoutId)?.map(comp => (
                                      <button
                                        key={comp.id}
                                        type="button"
                                        onClick={() =>
                                          setInspectedQuickRef({
                                            mode: 'waybill',
                                            trackingCode: comp.orderId,
                                            cashoutId: tx.cashoutId
                                          })
                                        }
                                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline block cursor-pointer text-right"
                                        title="عرض تفاصيل البوليصة والتعويض فوراً"
                                      >
                                        بوليصة {comp.orderId} ({comp.customerName || formatEgp(comp.compensationAmount)})
                                      </button>
                                    ))}
                                    {tx.linkedPackingTotal !== 0 && (
                                      <div className="space-y-0.5">
                                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                                          <span className="text-slate-500 font-sans">تغليف:</span>
                                          <span
                                            className={`font-bold ${
                                              tx.linkedPackingTotal < 0
                                                ? 'text-rose-600 dark:text-rose-400'
                                                : 'text-emerald-600 dark:text-emerald-400'
                                            }`}
                                          >
                                            {tx.linkedPackingTotal > 0 ? '+' : ''}
                                            {formatEgp(tx.linkedPackingTotal)}
                                          </span>
                                        </div>
                                        {tx.linkedAdjustmentItems
                                          ?.filter(item => item.kind === 'packing')
                                          .map(item => {
                                            const refCode = item.orderRef || item.transactionId;
                                            return (
                                              <button
                                                key={item.id}
                                                type="button"
                                                onClick={() =>
                                                  setInspectedQuickRef({
                                                    mode: 'tx_adjustment',
                                                    item,
                                                    cashoutId: tx.cashoutId
                                                  })
                                                }
                                                className="text-[10px] font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 hover:underline block cursor-pointer text-right"
                                                title="عرض تفاصيل طلب التغليف فوراً"
                                              >
                                                طلب تغليف #{refCode}
                                                {item.date ? ` (${item.date})` : ''}
                                              </button>
                                            );
                                          })}
                                      </div>
                                    )}
                                    {tx.linkedPickupTotal !== 0 && (
                                      <div className="space-y-0.5">
                                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                                          <span className="text-slate-500 font-sans">بيك أب:</span>
                                          <span className="font-bold text-rose-600 dark:text-rose-400">
                                            {formatEgp(tx.linkedPickupTotal)}
                                          </span>
                                        </div>
                                        {tx.linkedAdjustmentItems
                                          ?.filter(item => item.kind === 'pickup')
                                          .map(item => {
                                            const refCode = item.orderRef || item.transactionId;
                                            return (
                                              <button
                                                key={item.id}
                                                type="button"
                                                onClick={() =>
                                                  setInspectedQuickRef({
                                                    mode: 'tx_adjustment',
                                                    item,
                                                    cashoutId: tx.cashoutId
                                                  })
                                                }
                                                className="text-[10px] font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 hover:underline block cursor-pointer text-right"
                                                title="عرض تفاصيل طلب البيك أب فوراً"
                                              >
                                                طلب بيك أب #{refCode}
                                                {item.date ? ` (${item.date})` : ''}
                                              </button>
                                            );
                                          })}
                                      </div>
                                    )}
                                    {otherAdj !== 0 && (
                                      <div className="space-y-0.5">
                                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                                          <span className="text-slate-500 font-sans">تسوية:</span>
                                          <span
                                            className={`font-bold ${
                                              otherAdj < 0
                                                ? 'text-rose-600 dark:text-rose-400'
                                                : 'text-emerald-600 dark:text-emerald-400'
                                            }`}
                                          >
                                            {otherAdj > 0 ? '+' : ''}
                                            {formatEgp(otherAdj)}
                                          </span>
                                        </div>
                                        {tx.linkedAdjustmentItems
                                          ?.filter(item => item.kind === 'adjustment')
                                          .map(item => {
                                            const refCode = item.orderRef || item.transactionId;
                                            return (
                                              <button
                                                key={item.id}
                                                type="button"
                                                onClick={() =>
                                                  setInspectedQuickRef({
                                                    mode: 'tx_adjustment',
                                                    item,
                                                    cashoutId: tx.cashoutId
                                                  })
                                                }
                                                className="text-[10px] font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 hover:underline block cursor-pointer text-right"
                                                title="عرض تفاصيل التسوية فوراً"
                                              >
                                                حركة #{refCode}
                                                {item.date ? ` (${item.date})` : ''}
                                              </button>
                                            );
                                          })}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">لا يوجد</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                {tx.isUnlinkedGeneralPayout ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-amber-600 dark:text-amber-400 font-bold">
                                      تحويل إجمالي غير مربوط بشيت Cash Cycles
                                    </span>
                                    {allowBatchSettlement && matchWithStoreOrders && tx.cashoutId !== '-' && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveLinkedCashoutId(tx.cashoutId);
                                          setActiveTab('untransferred');
                                          notify(
                                            `اختر الشحنات المرتبطة بالتحويل ${tx.cashoutId} من التبويب ثم اضغط اعتماد وتحصيل.`
                                          );
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 hover:bg-amber-200 dark:hover:bg-amber-900/60 text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        <Link2 className="w-3 h-3" />
                                        <span>ربط وتوزيع على شحنات</span>
                                      </button>
                                    )}
                                  </div>
                                ) : bankMatched ? (
                                  <div>
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold block whitespace-nowrap">
                                      مطابق 100% للبنك (فرق {formatEgp(tx.bankVariance)})
                                    </span>
                                    <span
                                      dir="ltr"
                                      className="text-[11px] text-slate-500 font-mono tabular-nums inline-block whitespace-nowrap mt-0.5"
                                    >
                                      {`${eqParts.join(' ')} = ${tx.cashoutAmount.toLocaleString('en-US')}`}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-rose-600 dark:text-rose-400 font-bold font-mono tabular-nums whitespace-nowrap">
                                    مربوط بـ {tx.linkedOrderCount} شحنة · فرق بنكي {formatEgp(tx.bankVariance)}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {(() => {
                                  const confirmKey =
                                    tx.cashoutId && tx.cashoutId !== '-' ? tx.cashoutId : tx.id;
                                  const confirmed = bankConfirmedCashouts[confirmKey];
                                  const forensic = auditResult.cashoutForensicSummary.cashoutAudits.find(
                                    a => a.cashoutId === confirmKey
                                  );
                                  const isAutoMatched =
                                    forensic?.bankMatchStatus === 'bank_matched_exact' &&
                                    !forensic?.bankIbanMismatch;
                                  const resolvedSource =
                                    confirmed?.sourceType && confirmed.sourceType !== 'manual'
                                      ? confirmed.sourceType
                                      : forensic?.bankSourceType;
                                  const sourceTag =
                                    resolvedSource === 'pdf_ach'
                                      ? 'EG-ACH PDF'
                                      : resolvedSource === 'receipt_ocr'
                                      ? 'إيصال OCR'
                                      : resolvedSource === 'bank_sms'
                                      ? 'رسالة بنك'
                                      : resolvedSource === 'csv_xlsx' ||
                                        resolvedSource === 'bank_csv'
                                      ? 'كشف البنك'
                                      : null;

                                  if (confirmed || isAutoMatched) {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openBankAttachmentPreview({
                                            cashoutId: confirmKey,
                                            forensic
                                          })
                                        }
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                                        title={`تم التحقق تلقائياً من وصول المبلغ للبنك${
                                          confirmed?.confirmedAt
                                            ? ` (${formatDateShort(confirmed.confirmedAt)})`
                                            : ''
                                        }${confirmed?.treasuryTxId ? ' · مرحّل للخزينة' : ''} — اضغط لعرض الفاتورة / الإيصال المرفق`}
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                        <span>وصل البنك</span>
                                        {sourceTag && (
                                          <span className="px-1.5 py-0.5 rounded bg-emerald-600/15 dark:bg-emerald-400/15 text-[9px] font-black">
                                            {sourceTag}
                                          </span>
                                        )}
                                        <Eye className="w-3 h-3 text-emerald-600/80 shrink-0" />
                                        {confirmed?.treasuryTxId && (
                                          <span className="text-[9px] font-black text-emerald-800 dark:text-emerald-200">
                                            · خزينة ✓
                                          </span>
                                        )}
                                      </button>
                                    );
                                  }

                                  if (forensic?.bankMatchStatus === 'bank_rejected_advice') {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => jumpToAuditTab('cashout_audit', { search: confirmKey })}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800"
                                        title="إشعار البنك لهذه الدفعة مرفوض — راجع التبويب المالي فوراً"
                                      >
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                        <span>إشعار بنكي مرفوض!</span>
                                      </button>
                                    );
                                  }

                                  if (forensic?.bankMatchStatus === 'bank_short_deposit') {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => jumpToAuditTab('cashout_audit', { search: confirmKey })}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                                        title="المبلغ الواصل بالبنك أقل من دفعة شركة الشحن"
                                      >
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                        <span>إيداع ناقص ({formatEgp(forensic.bankDepositDiff || 0)})</span>
                                      </button>
                                    );
                                  }

                                  if (forensic?.bankIbanMismatch) {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => jumpToAuditTab('cashout_audit', { search: confirmKey })}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                                        title="حساب الآيبان المستفيد في الإشعار لا يطابق حساب المتجر"
                                      >
                                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                        <span>IBAN غير مطابق</span>
                                      </button>
                                    );
                                  }

                                  if (forensic?.bankMatchStatus === 'bank_missing_deposit') {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => jumpToAuditTab('cashout_audit', { search: confirmKey })}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer bg-rose-600 text-white hover:bg-rose-700"
                                        title="تم فحص كشف البنك المرفوع ولم يظهر هذا الإيداع داخله"
                                      >
                                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                        <span>لم يظهر بكشف البنك!</span>
                                      </button>
                                    );
                                  }

                                  return (
                                    <button
                                      type="button"
                                      onClick={() => fileInputRef.current?.click()}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                                      title="ارفع إشعار البنك PDF أو كشف الحساب أو صورة الإيصال ليتم التحقق تلقائياً"
                                    >
                                      <Upload className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                      <span>ارفع إثبات البنك للفحص الآلي</span>
                                    </button>
                                  );
                                })()}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Upload & mapping panel is now rendered universally above all views */}

      {/* Main Audit Workspace — Modern Master-Detail Financial Console (Desktop Collapsible Audit Rail + Responsive Mobile Tabs) */}
      <div
        ref={workspaceTabsRef}
        className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden flex flex-col lg:flex-row scroll-mt-4"
      >
        {/* DESKTOP AUDIT NAVIGATION RAIL (RTL Right-Hand Split Pane) */}
        {isAuditRailOpen && (
          <aside className="hidden lg:flex flex-col w-[268px] shrink-0 border-l border-slate-200/80 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-950/45">
            {/* Rail Header + Fast Search */}
            <div className="p-3 border-b border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                    أقسام التدقيق
                  </span>
                  <span className="font-mono tabular-nums text-[10px] font-bold text-slate-400 dark:text-slate-500">
                    {nonEmptyTabs.length}/{visibleAuditTabs.length}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setRailOnlyActive(v => !v)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                      railOnlyActive
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title="إظهار الأقسام التي تحتوي على بيانات فقط"
                  >
                    النشط فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAuditRailOpen(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="طي قائمة التدقيق وتوسيع الجدول"
                  >
                    <PanelRightClose className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Fast Search Inside Audit Sections */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={railSearchQuery}
                  onChange={e => setRailSearchQuery(e.target.value)}
                  placeholder="ابحث عن قسم أو رادار..."
                  className="w-full pr-8 pl-6 py-1.5 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
                {railSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setRailSearchQuery('')}
                    className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Organized 5-Category Rail List */}
            <nav className="flex-1 overflow-y-auto cod-rail-scroll p-2.5 space-y-4 max-h-[calc(100vh-11rem)]">
              {auditGroupDefs.map((group, idx) => {
                const GroupIcon = group.Icon;
                const q = railSearchQuery.trim().toLowerCase();
                const railTabs = group.tabs.filter(t => {
                  const passesActive = !railOnlyActive || t.count > 0 || t.id === activeTab;
                  const passesSearch =
                    !q ||
                    t.label.toLowerCase().includes(q) ||
                    group.label.toLowerCase().includes(q);
                  return passesActive && passesSearch;
                });
                if (railTabs.length === 0) return null;

                return (
                  <div
                    key={group.id}
                    className={
                      idx > 0
                        ? 'pt-3 border-t border-slate-200/70 dark:border-slate-800/70'
                        : ''
                    }
                  >
                    <div className="px-2 pb-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GroupIcon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            group.hasAlert
                              ? 'text-rose-500 dark:text-rose-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                          {group.label}
                        </span>
                      </div>
                      {group.alertCount > 0 && (
                        <span
                          className={`font-mono tabular-nums text-[10px] font-bold ${
                            group.hasAlert
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {group.alertCount.toLocaleString('en-US')}
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      {railTabs.map(tab => {
                        const isActive = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id)}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-right text-xs transition-all duration-150 cursor-pointer ${
                              isActive
                                ? 'bg-emerald-600 text-white font-bold shadow-xs'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100 font-semibold'
                            }`}
                          >
                            <span className="truncate">{tab.label}</span>
                            <span
                              className={`font-mono tabular-nums text-[11px] shrink-0 ${
                                isActive
                                  ? 'text-white/95 font-bold'
                                  : tab.count === 0
                                  ? 'text-slate-400 dark:text-slate-600 font-medium'
                                  : `font-bold ${tab.accent}`
                              }`}
                            >
                              {tab.count.toLocaleString('en-US')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
          </aside>
        )}

        {/* MAIN DATA VIEWPORT */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* MOBILE / TABLET (< lg): Compact 2-Tier Category & Underline Sub-Tabs */}
          <div className="lg:hidden">
            <div className="px-3 pt-3 pb-2 bg-slate-50/75 dark:bg-slate-950/40 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {auditGroupDefs.map(group => {
                  const GroupIcon = group.Icon;
                  const isGroupActive = tabViewMode === 'grouped' && activeGroupId === group.id;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => {
                        setTabViewMode('grouped');
                        if (activeGroupId !== group.id) {
                          const preferred =
                            group.tabs.find(t => t.isAlert && t.count > 0) ||
                            group.tabs.find(t => t.count > 0) ||
                            group.tabs[0];
                          if (preferred) setActiveTab(preferred.id);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        isGroupActive
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                      }`}
                    >
                      <GroupIcon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isGroupActive
                            ? 'text-emerald-400 dark:text-emerald-600'
                            : group.hasAlert
                            ? 'text-rose-500'
                            : 'text-slate-400'
                        }`}
                      />
                      <span>{group.label}</span>
                      {group.alertCount > 0 && (
                        <span
                          className={`font-mono tabular-nums text-[11px] font-black ${
                            isGroupActive
                              ? group.hasAlert
                                ? 'text-rose-300 dark:text-rose-600'
                                : 'text-emerald-300 dark:text-emerald-600'
                              : group.hasAlert
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {group.alertCount.toLocaleString('en-US')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  setTabViewMode(prev => (prev === 'grouped' ? 'alerts_all' : 'grouped'))
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  tabViewMode === 'alerts_all'
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {tabViewMode === 'alerts_all' ? (
                  <ListFilter className="w-3.5 h-3.5" />
                ) : (
                  <LayoutGrid className="w-3.5 h-3.5" />
                )}
                <span>{tabViewMode === 'alerts_all' ? 'تصنيفات' : `النشط (${nonEmptyTabs.length})`}</span>
              </button>
            </div>

            <div className="px-3 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0b1120]">
              {tabViewMode === 'grouped' ? (
                <div className="flex items-center gap-1 overflow-x-auto -mb-px">
                  {activeGroupTabs.map(tab => {
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? 'border-emerald-600 dark:border-emerald-400 text-slate-900 dark:text-white'
                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`font-mono tabular-nums text-[11px] font-black ${
                            tab.count === 0 ? 'text-slate-400 dark:text-slate-600 font-medium' : tab.accent
                          }`}
                        >
                          {tab.count.toLocaleString('en-US')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="py-2 flex flex-wrap items-center gap-1.5">
                  {(nonEmptyTabs.length > 0 ? nonEmptyTabs : visibleAuditTabs).map(tab => {
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`font-mono tabular-nums text-[11px] font-black ${
                            isActive ? 'opacity-90' : tab.accent
                          }`}
                        >
                          {tab.count.toLocaleString('en-US')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* DEDICATED WORKSPACE VIEWPORT HEADER (Active View Title + Search + Contextual Filters) */}
          <div className="px-4 sm:px-5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0b1120] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {!isAuditRailOpen && (
                <button
                  type="button"
                  onClick={() => setIsAuditRailOpen(true)}
                  className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors shrink-0 cursor-pointer"
                  title="إظهار قائمة أقسام التدقيق"
                >
                  <PanelRightOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>الأقسام</span>
                </button>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500 font-semibold">
                  <span className="truncate">{activeGroupMeta?.label}</span>
                  <span>/</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {(activeTabMeta?.count ?? 0).toLocaleString('en-US')} سجل
                  </span>
                </div>
                <h2 className="text-sm sm:text-[15px] font-black text-slate-900 dark:text-white tracking-tight truncate">
                  {activeTabMeta?.label}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Contextual Delay Filter (only when uncollected tab is active) */}
              {activeTab === 'uncollected' && matchWithStoreOrders && (
                <div className="flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-1 rounded-lg shrink-0">
                  <Filter className="w-3.5 h-3.5 text-slate-400 mx-1" />
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: '3', label: '+3 أيام' },
                      { id: '7', label: '+7 أيام' },
                      { id: '14', label: '+14 يوم' }
                    ] as const
                  ).map(d => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDelayFilterDays(d.id)}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        delayFilterDays === d.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="relative flex-1 sm:w-72 md:w-80">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setShowOmniboxResults(true)}
                  onBlur={() => setTimeout(() => setShowOmniboxResults(false), 180)}
                  onChange={e => {
                    setSearchQuery(e.target.value);
                    setShowOmniboxResults(true);
                  }}
                  placeholder="بحث شامل 360°: أوردر، بوليصة، هاتف، عميل، Cash-out..."
                  className="w-full pr-8 pl-7 py-1.5 text-xs bg-slate-50/90 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-700/80 rounded-xl transition-all placeholder:text-slate-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setShowOmniboxResults(false);
                    }}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    title="مسح البحث"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {showOmniboxResults && omniboxSearchHits.length > 0 && (
                  <div className="absolute right-0 left-0 top-full mt-1.5 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-80 overflow-y-auto">
                    <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                      <span>نتائج البحث الموحّد 360° ({omniboxSearchHits.length})</span>
                      <span>اضغط لفتح ملف العمليات</span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {omniboxSearchHits.map(hit => {
                        const meta = getOrderLifecycleBadgeMeta(hit.lifecycleStage);
                        return (
                          <button
                            key={hit.id}
                            type="button"
                            onMouseDown={e => {
                              e.preventDefault();
                              setShowOmniboxResults(false);
                              setInspectedQuickRef({
                                mode: 'waybill',
                                trackingCode: hit.trackingKey || hit.orderNumber || '',
                                cashoutId: hit.cashoutId
                              });
                            }}
                            className="w-full text-right px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                                <span className="font-mono tabular-nums">
                                  {hit.orderNumber ? `#${hit.orderNumber}` : hit.trackingKey}
                                </span>
                                <span className="text-slate-300 dark:text-slate-600">·</span>
                                <span className="truncate">{hit.customerName}</span>
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                                {hit.trackingKey}
                                {hit.cashoutId ? ` · ${hit.cashoutId}` : ''}
                                {hit.customerPhone ? ` · ${hit.customerPhone}` : ''}
                              </div>
                            </div>
                            <div className="text-left shrink-0">
                              <div className="text-[11px] font-mono tabular-nums font-black text-slate-800 dark:text-slate-100">
                                {formatEgp(hit.amount)}
                              </div>
                              <div
                                className={`text-[10px] font-bold ${
                                  meta.tone === 'emerald'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : meta.tone === 'rose'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : meta.tone === 'indigo'
                                    ? 'text-indigo-600 dark:text-indigo-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {meta.shortLabel}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Smart Unlinked Store Order Suggestions Banner */}
          {matchWithStoreOrders && suggestedOrderMatchRows.length > 0 && (
            <div className="px-4 py-2.5 bg-indigo-50/75 dark:bg-indigo-950/30 border-b border-indigo-200/80 dark:border-indigo-900/50 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200 font-bold min-w-0">
                <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>
                  اقتراح ربط ذكي: تم اكتشاف{' '}
                  <span className="font-mono tabular-nums font-black">
                    {suggestedOrderMatchRows.length}
                  </span>{' '}
                  بوليصة غير مربوطة تطابق أوردرات متجر (بالهاتف والتاريخ أو الاسم والمبلغ).
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleBatchLinkSuggestedOrders(suggestedOrderMatchRows)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span>ربط الكل تلقائياً ({suggestedOrderMatchRows.length})</span>
              </button>
            </div>
          )}

          {/* Active Linked General Cashout Guidance Banner */}
          {activeLinkedCashoutId && allowBatchSettlement && matchWithStoreOrders && activeTab !== 'batches' && (
            <div className="px-4 py-2.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-bold">
                <Link2 className="w-4 h-4 shrink-0" />
                <span>
                  وضع ربط التحويل العام{' '}
                  <span className="font-mono tabular-nums font-black">{activeLinkedCashoutId}</span>: حدد الشحنات المشمولة ثم اضغط اعتماد.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={selectedRowsList.length === 0}
                  onClick={() => openSettleModal(activeLinkedCashoutId)}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  اعتماد ({selectedRowsList.length}) برقم {activeLinkedCashoutId}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveLinkedCashoutId('')}
                  className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-bold text-[11px] cursor-pointer whitespace-nowrap"
                >
                  إلغاء التوجيه
                </button>
              </div>
            </div>
          )}

          {/* Claim Summary Ribbon */}
          {totalClaimsAmount > 0 && activeTab !== 'batches' && activeTab !== 'net_wallet' && (
            <div className="px-4 sm:px-5 py-2 bg-rose-50/45 dark:bg-rose-950/20 border-b border-rose-100 dark:border-rose-900/40 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-bold">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>إجمالي المطالبة المالية المعلّقة أو الناقصة:</span>
                <span className="font-mono tabular-nums text-sm font-black">
                  {formatEgp(totalClaimsAmount)}
                </span>
              </div>
              <span className="text-[11px] text-rose-600/80 dark:text-rose-300/80 font-mono tabular-nums">
                {auditResult.collectedUntransferred.length} متحصل بلا تحويل ·{' '}
                {auditResult.uncollectedDelivered.length} مسلّم لم يظهر بالشيت ·{' '}
                {auditResult.shortPaid.length} عجز
                {forensicAlertsCount > 0 ? ` · ${forensicAlertsCount} تدقيق دفعات وبنك` : ''}
              </span>
            </div>
          )}

        {/* TAB: NET POSITION & RECONCILIATION WALLET */}
        {activeTab === 'net_wallet' && (
          <NetPositionWalletPanel
            storeName={storeName}
            auditResult={auditResult}
            sheetBrandFilter={sheetBrandFilter}
            settings={settings}
            zoneRates={zoneRates}
            treasuryAccounts={treasuryAccounts}
            storeWallet={storeWallet}
            savedBatches={savedBatches}
            bankConfirmedCashouts={bankConfirmedCashouts}
            ledgerEntries={walletLedgerEntries}
            costConfig={walletCostConfig}
            onAddLedgerEntry={handleAddWalletLedgerEntry}
            onDeleteLedgerEntry={handleDeleteWalletLedgerEntry}
            onUpdateCostConfig={setWalletCostConfig}
            onNavigateTab={(targetTab, search) =>
              jumpToAuditTab(targetTab, search ? { search } : undefined)
            }
            searchQuery={searchQuery}
          />
        )}

        {/* TAB: FORENSIC CASHOUT, PHANTOM PAYOUT, DELIVERIES↔CYCLES & BANK STATEMENT AUDIT */}
        {activeTab === 'cashout_audit' && (
          <CashoutForensicAuditPanel
            summary={auditResult.cashoutForensicSummary}
            auditResult={auditResult}
            settings={settings}
            lockedPeriods={lockedPeriods}
            searchQuery={searchQuery}
            onInspectCashoutId={cashoutId => {
              const found = auditResult.transactionsSummary.entries.find(
                e => e.cashoutId === cashoutId
              );
              if (found) {
                openCashoutOrdersModal(found);
              } else {
                jumpToAuditTab('matched', { search: cashoutId });
              }
            }}
            onJumpToWaybill={trackingKey => {
              setInspectedQuickRef({ mode: 'waybill', trackingCode: trackingKey });
            }}
            onUploadBankStatement={() => fileInputRef.current?.click()}
            bankConfirmedCashouts={bankConfirmedCashouts}
            treasuryAccounts={treasuryAccounts}
            platformTreasuryAccounts={platformTreasuryAccounts}
            platformTreasuryTransactions={platformTreasuryTransactions}
            storeName={storeName}
            storeWalletBalance={storeWallet?.balance}
            onPayoutMerchantFromPlatformTreasury={handlePayoutMerchantFromPlatformTreasury}
            autoDepositOnBankMatch={autoDepositOnBankMatch}
            autoDepositTreasuryId={autoDepositTreasuryId || selectedTreasuryId}
            onToggleAutoDepositOnBankMatch={(enabled, tid) =>
              handleToggleAutoDepositOnBankMatch(enabled, tid)
            }
            onManualLinkBankRow={handleManualLinkBankRow}
            onBatchLinkBankMatches={handleBatchLinkBankMatches}
            onOpenPasteBankSms={() => setShowBankSmsModal(true)}
            onPreviewBankAttachment={openBankAttachmentPreview}
            onConfirmAndDepositCashout={handleConfirmAndDepositCashout}
            onOpenClaimForCashout={openClaimFromForensicCashout}
            onNotify={notify}
          />
        )}

        {/* TAB: CARRIER CLAIMS TRACKER */}
        {activeTab === 'claims_tracker' && (
          <ClaimsTrackerPanel
            storeName={storeName}
            whatsappConfig={settings?.whatsappConfig}
            tickets={claimTickets}
            auditResult={auditResult}
            searchQuery={searchQuery}
            currentUserName={currentUserName}
            onAddTicket={handleAddClaimTicket}
            onUpdateTicket={handleUpdateClaimTicket}
            onDeleteTicket={handleDeleteClaimTicket}
            onAutoCloseTickets={handleAutoCloseClaimTickets}
            onInspectWaybill={(trackingCode, cashoutId) =>
              setInspectedQuickRef({ mode: 'waybill', trackingCode, cashoutId })
            }
            onNotify={notify}
          />
        )}

        {/* TAB: EXECUTIVE FORECAST, VAT CLOSING, SNAPSHOT DELTA, SCORECARDS & PERIOD LOCKS */}
        {activeTab === 'executive_insights' && (
          <CodScorecardsAndForecastPanel
            key={`exec_insights_${executiveSubTab}`}
            storeName={storeName}
            orders={orders}
            auditResult={auditResult}
            bankConfirmedCashouts={bankConfirmedCashouts}
            periodSnapshots={periodSnapshots}
            lockedPeriods={lockedPeriods}
            auditLog={auditLog}
            initialSubTab={executiveSubTab}
            onSaveSnapshot={handleSaveSnapshot}
            onLockPeriod={handleLockPeriod}
            onUnlockPeriod={handleUnlockPeriod}
            onJumpToWaybill={trackingKey =>
              setInspectedQuickRef({ mode: 'waybill', trackingCode: trackingKey })
            }
            onNotify={notify}
          />
        )}

        {/* TAB: COLLECTED BY COURIER, NOT TRANSFERRED TO YOU (Bosta Not Paid / Missing Cash-out ID) */}
        {activeTab === 'untransferred' && (
          <div className="overflow-x-auto">
            {uploadedFiles.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <Upload className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  ارفع شيت أوردرات بوسطة أو Cash Cycles لاصطياد الشحنات المتحصلة التي لم تُحوّل لك.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  يمسك النظام تلقائياً أي شحنة حالتها DELIVERED و COD &gt; 0 لكن حالة دفعها Not Paid أو بدون Cash-out ID.
                </p>
              </div>
            ) : filteredUntransferred.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  لا توجد شحنات متحصلة بدون تحويل (Not Paid) في الشيتات المرفوعة!
                </p>
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    {allowBatchSettlement && matchWithStoreOrders && (
                      <th className="py-3 px-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={
                            filteredUntransferred.some(r => r.matchedOrder) &&
                            filteredUntransferred
                              .filter(r => r.matchedOrder)
                              .every(r => selectedRowIds.has(r.id))
                          }
                          onChange={() =>
                            toggleSelectAllInTab(filteredUntransferred.filter(r => r.matchedOrder))
                          }
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                      </th>
                    )}
                    <th className="py-3 px-4 font-bold">رقم التتبع / البوليصة</th>
                    <th className="py-3 px-3 font-bold">الأوردر والعميل</th>
                    <th className="py-3 px-3 font-bold">حالة الشحنة والدفع بالشيت</th>
                    <th className="py-3 px-3 font-bold text-left">قيمة COD</th>
                    <th className="py-3 px-3 font-bold text-left">المصاريف</th>
                    <th className="py-3 px-3 font-bold text-left">صافي مستحق لم يُحوّل</th>
                    <th className="py-3 px-4 font-bold">التشخيص</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUntransferred.map(row => {
                    const checked = selectedRowIds.has(row.id);
                    return (
                      <tr
                        key={row.id}
                        className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        {allowBatchSettlement && matchWithStoreOrders && (
                          <td className="py-3 px-3 text-center">
                            {row.matchedOrder ? (
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRowSelection(row.id)}
                                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                              />
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        )}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{row.trackingKey}</span>
                            {renderShipmentTypeChip(row)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.fileName} (صف {row.rowIndex})
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {row.matchedOrder ? (
                            <>
                              <div className="flex items-center gap-1.5">
                                {renderOrderTrigger(
                                  row.matchedOrder,
                                  `#${row.matchedOrder.orderNumber}`
                                )}
                                {manualMatches[row.id] && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setManualMatches(prev => {
                                        const next = { ...prev };
                                        delete next[row.id];
                                        return next;
                                      })
                                    }
                                    className="text-[10px] text-amber-600 hover:underline cursor-pointer"
                                    title="إلغاء الربط اليدوي"
                                  >
                                    فك
                                  </button>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.matchedOrder.customerName}
                              </div>
                            </>
                          ) : (
                            <div className="space-y-1">
                              <div className="font-bold text-slate-800 dark:text-slate-100">
                                {row.customerName || row.businessRefKey || 'عميل الشيت'}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                {row.phoneRaw || row.businessRefKey || '-'}
                                {row.dropoffCity ? ` · ${row.dropoffCity}` : ''}
                                {row.brandName ? ` · ${row.brandName}` : ''}
                              </div>
                              {matchWithStoreOrders && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManualLinkRow(row);
                                    setManualOrderSearch(row.phoneRaw || row.businessRefKey || row.customerName || '');
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 text-[10px] font-bold cursor-pointer"
                                >
                                  <Link2 className="w-3 h-3" />
                                  <span>ربط بأوردر</span>
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-bold text-slate-700 dark:text-slate-200">
                            {row.sheetStatus || 'DELIVERED'} ·{' '}
                            <span className="text-rose-600 dark:text-rose-400">
                              {row.sheetPaymentStatus || 'Not Paid'}
                            </span>
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            Cash-out: {row.sheetCashoutId || 'N/A'}
                            {(row.sheetDeliveredAt || row.sheetDate) ? ` · ${row.sheetDeliveredAt || row.sheetDate}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatEgp(row.sheetGrossAmount)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatEgp(row.sheetFeesAmount)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {formatEgp(row.sheetNetPayout)}
                        </td>
                        <td className="py-3 px-4 max-w-[280px] text-[11px] text-slate-600 dark:text-slate-300">
                          <div className="font-bold text-rose-600 dark:text-rose-400 mb-0.5">
                            {row.moneyStatusLabel}
                          </div>
                          <div>{row.reasonSummary}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB: DELIVERED IN LIVE ORDERS MISSING FROM SHEETS */}
        {activeTab === 'uncollected' && matchWithStoreOrders && (
          <div className="overflow-x-auto">
            {filteredUncollected.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  ممتاز! لا توجد أوردرات مسلّمة بالطلبات بدون شيت أو دفعة تحصيل.
                </p>
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-bold">الأوردر والبوليصة</th>
                    <th className="py-3 px-3 font-bold">العميل والهاتف</th>
                    <th className="py-3 px-3 font-bold">شركة الشحن</th>
                    <th className="py-3 px-3 font-bold">التاريخ والتأخير</th>
                    <th className="py-3 px-3 font-bold text-left">إجمالي التحصيل</th>
                    <th className="py-3 px-3 font-bold text-left">شحن متوقع</th>
                    <th className="py-3 px-3 font-bold text-left">صافي مستحق لك</th>
                    <th className="py-3 px-4 font-bold">تشخيص النظام</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUncollected.map(item => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        {renderOrderTrigger(item.order, `#${item.order.orderNumber}`)}
                        <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                          {item.trackingDisplay}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {item.order.customerName}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                          {item.order.customerPhone}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-semibold text-slate-700 dark:text-slate-300">
                        {item.order.shippingCompany || 'غير محدد'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDateShort(item.order.date)}
                        </div>
                        <div
                          className={`font-mono tabular-nums text-[11px] font-bold mt-0.5 ${
                            item.daysElapsed >= 7 ? 'text-rose-600' : 'text-amber-600'
                          }`}
                        >
                          منذ {item.daysElapsed} يوم
                        </div>
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatEgp(item.expectation.expectedGrossCod)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatEgp(item.expectation.expectedCarrierFees)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {formatEgp(item.expectation.expectedNetPayout)}
                      </td>
                      <td className="py-3 px-4 max-w-[260px] text-[11px] text-slate-600 dark:text-slate-400">
                        {item.reasonSummary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB: DISCREPANCIES (SHORT PAID / OVER PAID) */}
        {activeTab === 'discrepancy' && (
          <div className="overflow-x-auto">
            {uploadedFiles.length === 0 ? (
              <div className="py-16 px-4 text-center text-slate-500 text-xs">
                ارفع شيتات الإكسيل أولاً لكشف أي عجز في التحويل أو خصم مصاريف شحن زائدة.
              </div>
            ) : filteredDiscrepancies.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  لا توجد أي فروقات مالية أو عجز في الشيتات المرفوعة!
                </p>
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    {allowBatchSettlement && matchWithStoreOrders && (
                      <th className="py-3 px-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={
                            filteredDiscrepancies.some(r => r.matchedOrder) &&
                            filteredDiscrepancies
                              .filter(r => r.matchedOrder)
                              .every(r => selectedRowIds.has(r.id))
                          }
                          onChange={() =>
                            toggleSelectAllInTab(filteredDiscrepancies.filter(r => r.matchedOrder))
                          }
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                      </th>
                    )}
                    <th className="py-3 px-3 font-bold">البوليصة والأوردر</th>
                    <th className="py-3 px-3 font-bold">الشيت</th>
                    <th className="py-3 px-3 font-bold text-left">صافي الشيت</th>
                    <th className="py-3 px-3 font-bold text-left">مصاريف الشيت</th>
                    <th className="py-3 px-3 font-bold text-left">المستحق</th>
                    <th className="py-3 px-3 font-bold text-left">الفرق (العجز)</th>
                    <th className="py-3 px-4 font-bold">سبب الفرق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDiscrepancies.map(row => {
                    const isShort = row.category === 'short_paid';
                    const checked = selectedRowIds.has(row.id);
                    return (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          checked ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''
                        }`}
                      >
                        {allowBatchSettlement && matchWithStoreOrders && (
                          <td className="py-3 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRowSelection(row.id)}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                          </td>
                        )}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-bold flex items-center gap-1.5">
                            <span>{row.trackingKey}</span>
                            {renderShipmentTypeChip(row)}
                          </div>
                          {row.matchedOrder &&
                            renderOrderTrigger(
                              row.matchedOrder,
                              `#${row.matchedOrder.orderNumber} · ${row.matchedOrder.customerName}`,
                              'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block mt-0.5 text-right cursor-pointer'
                            )}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-500">
                          <div className="max-w-[140px] truncate">{row.fileName}</div>
                          <div className="font-mono tabular-nums">صف {row.rowIndex}</div>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums font-bold whitespace-nowrap">
                          {formatEgp(row.sheetNetPayout)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatEgp(row.sheetFeesAmount)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums font-bold whitespace-nowrap">
                          <div>
                            {formatEgp(row.expectation?.expectedNetPayout ?? row.sheetGrossAmount - row.sheetFeesAmount)}
                          </div>
                          {(row.expectation?.prepaidShippingPointsUsed || 0) > 0 && (
                            <div className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                              بنك: {formatEgp(row.expectation!.expectedCarrierBankNet)} · مقدم: {formatEgp(row.expectation!.prepaidShippingPointsUsed)}
                            </div>
                          )}
                        </td>
                        <td
                          className={`py-3 px-3 text-left font-mono tabular-nums font-black whitespace-nowrap ${
                            isShort
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {row.netVariance > 0
                            ? `+${formatEgp(row.netVariance)}`
                            : formatEgp(row.netVariance)}
                        </td>
                        <td className="py-3 px-4 max-w-[260px] text-[11px] text-slate-600 dark:text-slate-300">
                          {row.reasonSummary}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB: NOT COLLECTED FROM CUSTOMER (RETURNED / EXCEPTION / CANCELED IN SHEET) */}
        {activeTab === 'not_collected' && (
          <div className="space-y-3">
            {auditResult.notCollectedCustomer.length > 0 && (
              <div className="mx-4 mt-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-slate-700 dark:text-slate-200">
                    <span>إجمالي رسوم المرتجعات المخصومة:</span>
                    <span className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                      -{formatEgp(auditResult.totals.returnedFeesDeducted)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px]">
                    <span
                      className={`px-2.5 py-1 rounded-lg border font-bold ${
                        auditResult.totals.returnedInsuranceCount > 0
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      تأمين مخصوم على مرتجعات: {auditResult.totals.returnedInsuranceCount} شحنة (
                      {formatEgp(auditResult.totals.returnedInsuranceWithVat)} شاملة الضريبة)
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-lg border font-bold ${
                        auditResult.totals.returnedOpeningCount > 0
                          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      رسوم فتح شحنة على مرتجعات: {auditResult.totals.returnedOpeningCount} شحنة (
                      {formatEgp(auditResult.totals.returnedOpeningWithVat)} شاملة الضريبة)
                    </span>
                    {auditResult.totals.returnedUntouchedOpeningCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFeeAnomalyFilter('untouched_opening');
                          setActiveTab('fee_anomalies');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-100/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 font-black hover:underline cursor-pointer"
                      >
                        منها فتح باطل (لم يلمسها العميل): {auditResult.totals.returnedUntouchedOpeningCount} شحنة (
                        {formatEgp(auditResult.totals.returnedUntouchedOpeningWithVat)}) ↗
                      </button>
                    )}
                  </div>
                </div>

                {/* Warehouse Return Proof Summary & Quick Filter Pills */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-slate-600 dark:text-slate-300 ml-1">
                      تأكيد رجوع البضاعة لمخزنك:
                    </span>
                    <button
                      type="button"
                      onClick={() => setReturnWarehouseFilter('all')}
                      className={`px-2.5 py-1 rounded-lg border font-bold transition-all cursor-pointer ${
                        returnWarehouseFilter === 'all'
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      الكل ({auditResult.notCollectedCustomer.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReturnWarehouseFilter('returned_to_merchant')}
                      className={`px-2.5 py-1 rounded-lg border font-bold transition-all cursor-pointer font-mono tabular-nums ${
                        returnWarehouseFilter === 'returned_to_merchant'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      رجع لمخزنك ✅ ({auditResult.totals.returnedConfirmedToWarehouseCount + auditResult.totals.returnedStockNotRestoredCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReturnWarehouseFilter('not_returned_yet')}
                      className={`px-2.5 py-1 rounded-lg border font-bold transition-all cursor-pointer font-mono tabular-nums ${
                        returnWarehouseFilter === 'not_returned_yet'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      لسه ببوسطة / بلا إثبات ⚠️ ({auditResult.totals.returnedNotInWarehouseCount})
                    </button>
                    {auditResult.totals.returnedStockNotRestoredCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setReturnWarehouseFilter('stock_mismatch')}
                        className={`px-2.5 py-1 rounded-lg border font-black transition-all cursor-pointer font-mono tabular-nums ${
                          returnWarehouseFilter === 'stock_mismatch'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        رجع ببوسطة ولم يُردّ للمخزون 🚨 ({auditResult.totals.returnedStockNotRestoredCount})
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="overflow-x-auto">
              {filteredNotCollectedCustomer.length === 0 ? (
                <div className="py-16 px-4 text-center text-slate-500 text-xs">
                  لا توجد شحنات مرتجعة مطابقة للتصفية المحددة.
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                    <th className="py-3 px-3 font-bold">العميل والبراند</th>
                    <th className="py-3 px-3 font-bold">حالة رجوع البضاعة لمخزنك</th>
                    <th className="py-3 px-3 font-bold">التسوية والحالة</th>
                    <th className="py-3 px-3 font-bold text-left">تفصيل رسوم الشحن</th>
                    <th className="py-3 px-3 font-bold text-left">صافي الشيت</th>
                    <th className="py-3 px-4 font-bold">التشخيص وسبب الارتجاع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredNotCollectedCustomer.map(row => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-bold flex items-center gap-1.5">
                          <span>{row.trackingKey}</span>
                          {renderShipmentTypeChip(row)}
                        </div>
                        {row.matchedOrder &&
                          renderOrderTrigger(
                            row.matchedOrder,
                            `#${row.matchedOrder.orderNumber}`,
                            'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                          )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {row.matchedOrder?.customerName || row.customerName || '-'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.brandName || '-'}
                          {row.dropoffCity ? ` · ${row.dropoffCity}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[230px]">
                        {row.warehouseReturnStatus === 'returned_to_merchant_confirmed' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-black text-[11px]">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            رجع لمخزنك بتأكيد بوسطة
                          </span>
                        ) : row.warehouseReturnStatus === 'returned_stock_not_restored' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 font-black text-[11px]">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            رجع ببوسطة ولم يُردّ للمخزون!
                          </span>
                        ) : row.warehouseReturnStatus === 'still_at_bosta_hub' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-black text-[11px]">
                            <Clock className="w-3 h-3 shrink-0" />
                            مازال في بوسطة — لم يرجع
                          </span>
                        ) : row.warehouseReturnStatus === 'canceled_before_pickup' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-[11px]">
                            ملغي قبل الخروج (بمخزنك)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-bold text-[11px]">
                            <ShieldAlert className="w-3 h-3 shrink-0" />
                            بدون إثبات تسليم للراسل
                          </span>
                        )}
                        {row.wrongReturnWarehouseNote && (
                          <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>مرتجع لمخزن خاطئ (تبديل بيك أب!)</span>
                          </div>
                        )}
                        {row.warehouseReturnNote && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            {row.warehouseReturnNote}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-bold text-slate-700 dark:text-slate-200">
                          {row.sheetStatus || '-'}
                        </div>
                        {row.sheetCashoutId && (
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {row.sheetCashoutId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-left whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300 font-bold">
                          {formatEgp(row.sheetFeesAmount)}
                        </div>
                        {row.feeBreakdown && (
                          <div className="font-mono tabular-nums text-[10px] text-slate-500 mt-0.5">
                            شحن {row.feeBreakdown.shippingFees} · تأمين {row.feeBreakdown.insuranceFees} · فتح {row.feeBreakdown.openingPackageFees} · ض {row.feeBreakdown.vat}
                            {row.feeBreakdown.flexShipAmount > 0 ? ` · Flex -${row.feeBreakdown.flexShipAmount}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {formatEgp(row.sheetNetPayout)}
                      </td>
                      <td className="py-3 px-4 max-w-[260px] text-[11px] text-slate-600 dark:text-slate-400">
                        {row.reasonSummary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            </div>
          </div>
        )}

        {/* TAB: MISSING COMPENSATIONS (LOST / DAMAGED / MISSING UNCOMPENSATED OR UNDER-COMPENSATED) */}
        {activeTab === 'missing_comp' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  شحنات تالفة أو مفقودة بلا تعويض أو تعويضها منقوص ولم يثبت رجوعها للمخزن في Deliveries Export
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                {auditResult.totals.underCompensatedCount > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 font-black text-amber-700 dark:text-amber-300 text-[11px]">
                    {auditResult.totals.underCompensatedCount} تعويض منقوص (عجز{' '}
                    {formatEgp(auditResult.totals.underCompensatedShortfallAmount)})
                  </span>
                )}
                {auditResult.totals.missingCompensationsAmount > 0 && (
                  <div className="font-black text-rose-600 dark:text-rose-400">
                    إجمالي المستحق للمطالبة: {formatEgp(auditResult.totals.missingCompensationsAmount)}
                  </div>
                )}
              </div>
            </div>

            {(auditResult.compensationsSummary.returnedRtoShippingRefundCount > 0 ||
              auditResult.compensationsSummary.outsideDeliveriesRtoCount > 0) && (
              <div className="mx-4 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2 text-emerald-800 dark:text-emerald-200 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {auditResult.compensationsSummary.returnedRtoShippingRefundCount > 0 && (
                      <>
                        تم استبعاد{' '}
                        <strong className="font-mono tabular-nums">
                          {auditResult.compensationsSummary.returnedRtoShippingRefundCount}
                        </strong>{' '}
                        تعويض مرتجع (RTO 46) أوتوماتيكياً بعد إثبات عودة البضاعة لمخزنك في{' '}
                        <code className="font-mono">Deliveries Export</code> + استرداد مصاريف الشحن.
                      </>
                    )}
                    {auditResult.compensationsSummary.outsideDeliveriesRtoCount > 0 && (
                      <>
                        {' '}
                        يوجد{' '}
                        <strong className="font-mono tabular-nums text-amber-700 dark:text-amber-300">
                          {auditResult.compensationsSummary.outsideDeliveriesRtoCount}
                        </strong>{' '}
                        تعويض RTO (46) أقدم من شيت Deliveries المرفوع (تحقق منه في تبويب التعويضات).
                      </>
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('compensations')}
                  className="font-black text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer shrink-0"
                >
                  عرض تحليل التعويضات ↗
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              {filteredMissingComp.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد شحنات مفقودة أو تالفة غير معوضة أو منقوصة في الشيتات المرفوعة.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                      <th className="py-3 px-3 font-bold">العميل والبراند</th>
                      <th className="py-3 px-3 font-bold">الحالة بالشيت ونوع التنبيه</th>
                      <th className="py-3 px-3 font-bold">التاريخ</th>
                      <th className="py-3 px-3 font-bold text-left">العجز / المطالبة</th>
                      <th className="py-3 px-4 font-bold">التشخيص والمطالبة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredMissingComp.map(item => {
                      const isUnder = item.alertKind === 'under_compensated';
                      return (
                        <tr
                          key={item.id}
                          className={
                            isUnder
                              ? 'bg-amber-50/35 dark:bg-amber-950/15 hover:bg-amber-50/60'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                              {item.trackingKey}
                            </div>
                            {item.matchedOrder ? (
                              renderOrderTrigger(
                                item.matchedOrder,
                                `#${item.matchedOrder.orderNumber}`,
                                'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                              )
                            ) : item.orderNumber ? (
                              <div className="font-mono tabular-nums text-[11px] text-slate-500">
                                #{item.orderNumber}
                              </div>
                            ) : null}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-800 dark:text-slate-100">
                              {item.customerName || '-'}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-500">
                              {item.customerPhone || '-'}
                              {item.brandName ? ` · ${item.brandName}` : ''}
                              {item.dropoffCity ? ` · ${item.dropoffCity}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`font-bold ${
                                  isUnder
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {item.sheetStatus}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                  isUnder
                                    ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                    : 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {isUnder
                                  ? `تعويض منقوص · دُفع +${formatEgp(item.paidCompensationAmount || 0)} فقط`
                                  : 'بلا تعويض'}
                              </span>
                            </div>
                            {item.exceptionReason && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {item.exceptionReason}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {item.sheetDate || '-'}
                          </td>
                          <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                            {formatEgp(item.estimatedValue)}
                          </td>
                          <td className="py-3 px-4 max-w-[280px] text-[11px] text-slate-600 dark:text-slate-300">
                            {item.reasonSummary}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: FEE ANOMALIES & OVERWEIGHT AUDIT + ZONE RATE CARD */}
        {activeTab === 'fee_anomalies' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-2">
                <Scale className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  فاحص تعريفة المحافظات، السحب السريع/POS الخفي، الوزن الزائد، ودقة معادلات Cash Cycles (الحد العام:{' '}
                  <strong className="font-mono tabular-nums">{formatEgp(maxExpectedShippingFee)}</strong>)
                </span>
              </div>
              {auditResult.totals.totalFeeOverchargeAmount > 0 && (
                <div className="font-mono tabular-nums font-black text-amber-600 dark:text-amber-400">
                  إجمالي التجاوز التقديري: {formatEgp(auditResult.totals.totalFeeOverchargeAmount)}
                </div>
              )}
            </div>

            {/* Collapsible Interactive 7-Zone x 6-Size x 5-DeliveryType Bosta Rate Plan */}
            <div className="mx-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/90 dark:border-slate-700/70 overflow-hidden">
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowRateMatrixPanel(v => !v)}
                  className="flex items-center gap-2.5 text-right cursor-pointer group"
                >
                  <span className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors shrink-0">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </span>
                  <div>
                    <span className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>جدول أسعار بوسطة المرجعي (7 مناطق × 6 أحجام × 5 خدمات)</span>
                      {showRateMatrixPanel ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      الأسعار قبل الضريبة 14% · الحد المجاني للبيك أب:{' '}
                      <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {zoneRates.minFreePickupShipments ?? 3} شحنات
                      </strong>
                    </span>
                  </div>
                </button>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowRateMatrixPanel(v => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100/80 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <span>{showRateMatrixPanel ? 'إخفاء جدول الأسعار' : 'تعديل جدول الأسعار'}</span>
                  </button>
                </div>
              </div>

              {showRateMatrixPanel && (
                <div className="px-4 pb-4 pt-3 border-t border-slate-200/80 dark:border-slate-700/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>الحد المجاني للبيك أب (شحنات):</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        step={1}
                        value={zoneRates.minFreePickupShipments ?? 3}
                        onChange={e =>
                          setZoneRates(p => ({
                            ...p,
                            minFreePickupShipments: Math.max(1, Number(e.target.value) || 3)
                          }))
                        }
                        className="w-16 px-2 py-1 text-center font-mono tabular-nums font-black bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setZoneRates(DEFAULT_ZONE_RATE_CONFIG);
                        notify('تمت إعادة ضبط خطة الأسعار الكاملة (7 مناطق × 6 أحجام) للقيم الافتراضية.');
                      }}
                      className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      إعادة لخطة بوسطة الافتراضية
                    </button>
                  </div>

                  {/* 7 Bosta Zone Tabs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
                    {BOSTA_ZONE_META.map(z => {
                      const isActive = activeRatePlanZone === z.id;
                      return (
                        <button
                          key={z.id}
                          type="button"
                          onClick={() => setActiveRatePlanZone(z.id)}
                          className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-all duration-150 border text-center cursor-pointer ${
                            isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-700 dark:text-emerald-300 shadow-xs'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          {z.labelAr}
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Zone Subtitle */}
                  <div className="text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {BOSTA_ZONE_META.find(z => z.id === activeRatePlanZone)?.subtitleAr}
                  </div>

                  {/* 6 Sizes x 5 Service Types Editable Matrix Table */}
                  <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2.5 px-3 font-bold">حجم الشحنة</th>
                          {BOSTA_SERVICE_TYPE_META.map(srv => (
                            <th key={srv.id} className="py-2.5 px-3 font-bold text-center whitespace-nowrap">
                              {srv.labelAr}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {BOSTA_PACKAGE_SIZE_META.map(sz => {
                          const activeMatrix: BostaRateMatrix =
                            zoneRates.rateMatrix || DEFAULT_BOSTA_RATE_MATRIX;
                          const rowRates =
                            activeMatrix[activeRatePlanZone]?.[sz.id] ||
                            DEFAULT_BOSTA_RATE_MATRIX[activeRatePlanZone][sz.id];

                          const updateCell = (srvId: BostaServiceTypeId, val: number) => {
                            setZoneRates(prev => {
                              const baseMatrix: BostaRateMatrix =
                                prev.rateMatrix || DEFAULT_BOSTA_RATE_MATRIX;
                              const nextZoneTable = {
                                ...baseMatrix[activeRatePlanZone],
                                [sz.id]: {
                                  ...baseMatrix[activeRatePlanZone][sz.id],
                                  [srvId]: Math.max(0, val)
                                }
                              };
                              return {
                                ...prev,
                                rateMatrix: {
                                  ...baseMatrix,
                                  [activeRatePlanZone]: nextZoneTable
                                }
                              };
                            });
                          };

                          return (
                            <tr key={sz.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                              <td className="py-2 px-3 whitespace-nowrap">
                                <div className="font-bold text-slate-800 dark:text-slate-100">
                                  {sz.labelAr}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {sz.bostaCsvValues}
                                </div>
                              </td>
                              {BOSTA_SERVICE_TYPE_META.map(srv => (
                                <td key={srv.id} className="py-1.5 px-2 text-center">
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    value={rowRates[srv.id]}
                                    onChange={e => updateCell(srv.id, Number(e.target.value) || 0)}
                                    className="w-20 px-2 py-1 text-center font-mono tabular-nums font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:border-indigo-500 focus:outline-none"
                                  />
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {auditResult.pickupFeeAudits.length > 0 && (
              <div className="mx-4 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Truck className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      تدقيق خصومات البيك أب في Transactions (القاعدة: أقل من{' '}
                      <span className="font-mono tabular-nums">{zoneRates.minFreePickupShipments ?? 3}</span> شحنات = 70 ج.م، ≥{' '}
                      <span className="font-mono tabular-nums">{zoneRates.minFreePickupShipments ?? 3}</span> شحنات = مجاني)
                    </span>
                  </div>
                  {auditResult.totals.wrongfulPickupFeeCount > 0 ? (
                    <span className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                      خصم خاطئ مستحق الاسترداد: +{formatEgp(auditResult.totals.wrongfulPickupFeeAmount)} ({auditResult.totals.wrongfulPickupFeeCount})
                    </span>
                  ) : (
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      كل خصومات البيك أب المسجلة سليمة
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 font-bold">معرف الحركة والتاريخ</th>
                        <th className="py-2 px-3 font-bold">البيك أب / التاريخ المطابق</th>
                        <th className="py-2 px-3 font-bold text-center">الشحنات المسحوبة</th>
                        <th className="py-2 px-3 font-bold text-left">الخصم</th>
                        <th className="py-2 px-3 font-bold">الحكم والتشخيص</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {auditResult.pickupFeeAudits.map(a => (
                        <tr
                          key={a.id}
                          className={
                            a.verdict === 'wrongful_deduction'
                              ? 'bg-rose-50/50 dark:bg-rose-950/20'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                            <div className="font-black text-slate-900 dark:text-white">{a.transactionId}</div>
                            <div className="text-[11px] text-slate-500">{a.txDate || '-'}</div>
                            {a.cashoutId && <div className="text-[10px] text-slate-400">{a.cashoutId}</div>}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                            <div className="font-bold text-slate-800 dark:text-slate-100">
                              {a.matchedPickupIds.length > 0
                                ? `Pickup #${a.matchedPickupIds.join(' / ')}`
                                : a.matchedSource === 'deliveries_export'
                                ? 'من شيت الشحنات'
                                : 'غير مطابق'}
                            </div>
                            <div className="text-[11px] text-slate-500">{a.pickupDates.join(' · ') || '-'}</div>
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums font-black whitespace-nowrap">
                            {a.matchedSource === 'none' ? (
                              <span className="text-slate-400">-</span>
                            ) : (
                              <span
                                className={
                                  a.verdict === 'wrongful_deduction'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }
                              >
                                {a.shipmentsPickedCount} / {a.minRequiredForFree}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono tabular-nums font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                            -{formatEgp(a.feeAmount)}
                          </td>
                          <td className="py-2.5 px-3 text-[11px]">
                            <span
                              className={`inline-block font-black mb-0.5 ${
                                a.verdict === 'wrongful_deduction'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : a.verdict === 'valid_under_limit'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {a.verdict === 'wrongful_deduction'
                                ? `خصم خاطئ مستحق الاسترداد (+${formatEgp(a.overchargeAmount)})`
                                : a.verdict === 'valid_under_limit'
                                ? 'خصم سليم (أقل من الحد المجاني)'
                                : 'يحتاج شيت Pickup Requests لهذا التاريخ'}
                            </span>
                            <div className="text-slate-600 dark:text-slate-300">{a.reasonSummary}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {(auditResult.bostaCreditsSummary.hasCreditsSheet ||
              auditResult.transactionsSummary.walletCompensations.length > 0 ||
              auditResult.compensationsSummary.hasCompensationsSheet) && (
              <div className="mx-4 p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/25 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>
                      الربط المزدوج للتعويضات: محفظة النقاط (Bosta Credits) + المحفظة النقدية (Cash Wallet & Compensations)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    تم فحص الشحنات ذات الفروقات مقابل قسائم <strong>Bosta Credits</strong> و<strong>تعويضات المحفظة النقدية</strong> وشيت <strong>Compensations</strong> لمنع المطالبة المزدوجة وفصل المستحق فعلياً.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-xs">
                  <div className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 font-sans ml-1">إجمالي الفروقات:</span>
                    <span className="font-black text-slate-800 dark:text-slate-100">
                      {formatEgp(auditResult.totals.grossFeeOverchargeAmount)}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800">
                    <span className="text-emerald-700 dark:text-emerald-300 font-sans ml-1">
                      عُوّض (نقاط + محفظة):
                    </span>
                    <span className="font-black text-emerald-600 dark:text-emerald-400">
                      -{formatEgp(auditResult.totals.compensatedInCreditsFeeAmount)}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800">
                    <span className="text-rose-700 dark:text-rose-300 font-sans ml-1">متبقي للمطالبة:</span>
                    <span className="font-black text-rose-600 dark:text-rose-400">
                      +{formatEgp(auditResult.totals.totalFeeOverchargeAmount)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {auditResult.payoutSlaSummary.hasPaidAtData && (
              <div className="mx-4 space-y-2">
                <div
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                    auditResult.payoutSlaSummary.delayedCount > 0 ||
                    auditResult.payoutSlaSummary.skippedOutOfOrderCount > 0 ||
                    auditResult.payoutSlaSummary.unpaidOverdueCount > 0
                      ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60'
                      : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/70'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      رادار تجميد الكاش وسرعة التحويل (Paid At vs Confirmed · مهلة SLA{' '}
                      <span className="font-mono tabular-nums">{auditResult.payoutSlaSummary.slaThresholdDays}</span>{' '}
                      أيام):
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums text-[11px]">
                    <span className="text-slate-600 dark:text-slate-300">
                      المتوسط: <strong>{auditResult.payoutSlaSummary.avgLagDays} يوم</strong> · الأقصى:{' '}
                      <strong>{auditResult.payoutSlaSummary.maxLagDays} يوم</strong> ({auditResult.payoutSlaSummary.evaluatedCount} شحنة)
                    </span>
                    {auditResult.payoutSlaSummary.skippedOutOfOrderCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-black">
                        تم تخطيها وتحويل الأحدث: {auditResult.payoutSlaSummary.skippedOutOfOrderCount}
                      </span>
                    )}
                    {auditResult.payoutSlaSummary.unpaidOverdueCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-black">
                        معلقة متأخرة بلا Cash-out: {auditResult.payoutSlaSummary.unpaidOverdueCount}
                      </span>
                    )}
                    {auditResult.payoutSlaSummary.delayedCount > 0 ? (
                      <span className="px-2.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-black">
                        إجمالي المتأخر: {auditResult.payoutSlaSummary.delayedCount} شحنة (
                        {formatEgp(auditResult.payoutSlaSummary.delayedAmount)})
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-black">
                        كل التحويلات ضمن المهلة
                      </span>
                    )}
                    {auditResult.payoutSlaSummary.delayedRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSlaDelayedTable(p => !p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-sans font-bold hover:bg-amber-50 cursor-pointer"
                      >
                        {showSlaDelayedTable ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>إخفاء تفاصيل التأخير</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>عرض البوالص المتأخرة ({auditResult.payoutSlaSummary.delayedRows.length})</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {showSlaDelayedTable && auditResult.payoutSlaSummary.delayedRows.length > 0 && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-amber-50/70 dark:bg-amber-950/30 text-slate-600 dark:text-slate-300 border-b border-amber-200 dark:border-amber-800/60">
                        <tr>
                          <th className="py-2 px-3 font-bold">البوليصة</th>
                          <th className="py-2 px-3 font-bold">العميل</th>
                          <th className="py-2 px-3 font-bold">الحالة بالرادار</th>
                          <th className="py-2 px-3 font-bold">تاريخ التسليم</th>
                          <th className="py-2 px-3 font-bold">تاريخ التحويل</th>
                          <th className="py-2 px-3 font-bold text-center">أيام التجميد</th>
                          <th className="py-2 px-3 font-bold">Cash-out ID</th>
                          <th className="py-2 px-3 font-bold text-left">الصافي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {auditResult.payoutSlaSummary.delayedRows.slice(0, 60).map((d, idx) => (
                          <tr key={`${d.trackingKey}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2 px-3 font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                              {d.trackingKey}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-700 dark:text-slate-200">
                              {d.customerName || '-'}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                  d.statusFlag === 'skipped_out_of_order' || d.statusFlag === 'unpaid_overdue'
                                    ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {d.statusFlag === 'skipped_out_of_order'
                                  ? 'تم تخطيها (حُوّل الأحدث قبلها)'
                                  : d.statusFlag === 'unpaid_overdue'
                                  ? 'مسلّمة ومتأخرة بلا Cash-out'
                                  : 'تحويل متأخر عن المهلة'}
                              </span>
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {d.confirmedDate}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {d.paidDate || <span className="text-rose-600 font-bold">غير محوّل</span>}
                            </td>
                            <td className="py-2 px-3 text-center font-mono tabular-nums font-black text-amber-600 dark:text-amber-400">
                              {d.lagDays} يوم
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                              {d.cashoutId || '-'}
                            </td>
                            <td className="py-2 px-3 text-left font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                              {formatEgp(d.netAmount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Filter pills for Fee Anomaly Categories (Radars #2, #3, #4, Rate/Size) */}
            <div className="mx-4 flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: `الكل (${auditResult.feeAnomalies.length})` },
                  {
                    id: 'rate_size',
                    label: `تسعير ومقاسات (${auditResult.feeAnomalies.filter(f => f.isRateOrSizeOvercharge).length})`
                  },
                  {
                    id: 'returned_insurance',
                    label: `تأمين على مرتجعات (${auditResult.totals.returnedInsuranceCount})`
                  },
                  {
                    id: 'untouched_opening',
                    label: `فتح باطل (لم يفتحها العميل) (${auditResult.totals.returnedUntouchedOpeningCount})`
                  },
                  {
                    id: 'forbidden_open_fee',
                    label: `رغم منع المعاينة Notes (${auditResult.totals.forbiddenOpenFeeCount})`
                  },
                  {
                    id: 'zero_cod_delivered',
                    label: `تسليم بـ 0 COD (${auditResult.totals.zeroCodDeliveredCount})`
                  }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFeeAnomalyFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    feeAnomalyFilter === opt.id
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              {filteredFeeAnomalies.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد مصاريف شحن شاذة أو مخالفات في هذا التصنيف حالياً.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                      <th className="py-3 px-3 font-bold">العميل والمنطقة والحالة</th>
                      <th className="py-3 px-3 font-bold">نوع المخالفة</th>
                      <th className="py-3 px-3 font-bold text-left">COD</th>
                      <th className="py-3 px-3 font-bold text-left">إجمالي المصاريف والتفصيل</th>
                      <th className="py-3 px-3 font-bold text-left">فرق الرسوم وحالة التعويض</th>
                      <th className="py-3 px-4 font-bold">التشخيص</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredFeeAnomalies.map(item => (
                      <tr
                        key={item.id}
                        className={
                          item.compensatedInCredits
                            ? 'bg-emerald-50/30 dark:bg-emerald-950/15 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/25'
                            : item.isZeroCodDeliveredAnomaly
                            ? 'bg-rose-50/35 dark:bg-rose-950/20 hover:bg-rose-50/55'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{item.trackingKey}</span>
                            {isExchangeShipmentType(
                              item.orderType,
                              item.matchedOrder?.shipmentType,
                              item.matchedOrder?.orderType,
                              item.matchedOrder?.bostaDeliveryType
                            ) ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-black bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                {isPickAndChooseShipmentType(item.orderType) ? '📦 جزئي' : '🔄 تبديل'}
                              </span>
                            ) : isCustomerReturnPickupShipmentType(
                                item.orderType,
                                item.matchedOrder?.shipmentType,
                                item.matchedOrder?.orderType,
                                item.matchedOrder?.bostaDeliveryType
                              ) ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-black bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                ↩️ استرجاع من العميل
                              </span>
                            ) : null}
                          </div>
                          {item.matchedOrder &&
                            renderOrderTrigger(
                              item.matchedOrder,
                              `#${item.matchedOrder.orderNumber}`,
                              'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                            )}
                          {item.sheetCashoutId && (
                            <div className="font-mono tabular-nums text-[10px] text-slate-500">
                              {item.sheetCashoutId}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {item.customerName || '-'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.dropoffCity ? `${item.dropoffCity}` : ''}
                            {item.zoneLabelAr ? ` (${item.zoneLabelAr})` : ''}
                            {item.serviceLabelAr ? ` · ${item.serviceLabelAr}` : ` · ${item.sheetStatus}`}
                            {item.packageSize && item.packageSize !== '-' ? ` · حجم ${item.packageSize}` : ''}
                            {item.dominantProductSize ? ` (المعتاد: ${item.dominantProductSize})` : ''}
                          </div>
                          {item.packageDescription && (
                            <div className="mt-1 min-w-[200px] max-w-[360px]">
                              {renderFullProductLines(item.packageDescription)}
                            </div>
                          )}
                          {(item.exceptionReason || typeof item.forwardAttempts === 'number') && (
                            <div className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold mt-0.5">
                              {typeof item.forwardAttempts === 'number' ? `محاولات: ${item.forwardAttempts}` : ''}
                              {item.exceptionReason ? `${typeof item.forwardAttempts === 'number' ? ' · ' : ''}${item.exceptionReason}` : ''}
                            </div>
                          )}
                          {item.orderNotes && (
                            <div className="text-[10px] text-indigo-700 dark:text-indigo-300 font-semibold mt-0.5 truncate max-w-[240px]" title={item.orderNotes}>
                              ملاحظات البوليصة: {item.orderNotes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 max-w-[230px]">
                          <div className="flex flex-wrap gap-1 mb-1">
                            {item.isZeroCodDeliveredAnomaly && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                تسليم بـ 0 COD
                              </span>
                            )}
                            {item.isForbiddenOpenFeeAnomaly && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                فتح رغم منع المعاينة
                              </span>
                            )}
                            {item.isInvalidOpeningOnUntouchedReturn && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                فتح باطل بدون لمس
                              </span>
                            )}
                            {item.isReturnedInsuranceAnomaly && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-black">
                                تأمين على مرتجع
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                            {item.anomalyTags.join(' · ')}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatEgp(item.sheetGrossAmount)}
                        </td>
                        <td className="py-3 px-3 text-left whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                            {formatEgp(item.sheetFeesAmount)}
                          </div>
                          <div className="font-mono tabular-nums text-[10px] text-slate-500 mt-0.5">
                            شحن فعلي {item.shippingFees}
                            {item.expectedBaseShippingFee !== undefined
                              ? ` (بالخطة ${item.expectedBaseShippingFee})`
                              : ''}{' '}
                            · فتح {item.openingPackageFees} · تأمين {item.insuranceFees} · ض {item.vat}
                            {item.nextDayFees ? ` · سريع ${item.nextDayFees}` : ''}
                            {item.posFees ? ` · POS ${item.posFees}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums whitespace-nowrap">
                          <div
                            className={`font-black ${
                              item.compensatedInCredits
                                ? 'text-slate-400 line-through'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {item.overchargeEstimate > 0 ? `+${formatEgp(item.overchargeEstimate)}` : '-'}
                          </div>
                          {item.compensatedInCredits ? (
                            <button
                              type="button"
                              onClick={() =>
                                setActiveTab(
                                  item.compensatedVia === 'cash_wallet' ||
                                    item.compensatedVia === 'compensations_sheet'
                                    ? 'compensations'
                                    : 'bosta_credits'
                                )
                              }
                              className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-sans font-black hover:underline cursor-pointer"
                              title="عرض مستند التعويض"
                            >
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>
                                {item.compensatedVia === 'cash_wallet'
                                  ? `عُوّض بالمحفظة النقدية (#${item.creditVoucherTxId})`
                                  : item.compensatedVia === 'compensations_sheet'
                                  ? `عُوّض بجدول التعويضات (#${item.creditVoucherTxId})`
                                  : item.creditVoucherTxId?.startsWith('مجموعة')
                                  ? `عُوّض بالنقاط (${item.creditVoucherTxId})`
                                  : `عُوّض بالنقاط (#${item.creditVoucherTxId})`}
                              </span>
                            </button>
                          ) : item.isRateOrSizeOvercharge ||
                            item.isReturnedInsuranceAnomaly ||
                            item.isInvalidOpeningOnUntouchedReturn ? (
                            <span className="mt-1 inline-block px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-sans font-black">
                              لم يُعوض — طالب به
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 max-w-[260px] text-[11px] text-slate-600 dark:text-slate-300">
                          {item.reasonSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: INTERNAL FRAUD, STAFF TAMPERING, PRODUCT PRICE ANOMALY (#5) & CROSS-SHEET CONFLICTS */}
        {activeTab === 'fraud_alerts' && (
          <div className="space-y-3">
            {/* Radar #5 Control Bar: ON/OFF + Unified Inventory Comparison Mode */}
            <div className="mx-4 mt-3 p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/25 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Package className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>رادار شذوذ تسعير المنتجات قبل التحصيل أو بعد التسليم (#5 — مقارنة بالمخزون الموحد)</span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  يكشف كتابة COD أقل من السعر الرسمي بـ 15% فأكثر (مثلاً بيع ميزان أو ماكينة لحام بسعر منخفض بالخطأ أو بالتلاعب).{' '}
                  <span className="font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300">
                    ({unifiedPricedProductsCount} منتج مسعّر بالمخزون الموحد)
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableProductPriceAudit}
                  onClick={() => setEnableProductPriceAudit(v => !v)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                    enableProductPriceAudit
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{enableProductPriceAudit ? 'مفعّل: ON' : 'متوقف: OFF'}</span>
                </button>

                {enableProductPriceAudit && (
                  <select
                    value={productPriceAuditSource}
                    onChange={e =>
                      setProductPriceAuditSource(e.target.value as 'hybrid' | 'inventory_only' | 'sheet_median')
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none"
                  >
                    <option value="hybrid">المصدر: المخزون الموحد أولاً ثم متوسط الشيتات (موصى به)</option>
                    <option value="inventory_only">المصدر: المخزون الموحد فقط ({unifiedPricedProductsCount} منتج)</option>
                    <option value="sheet_median">المصدر: متوسط أسعار الشيتات السابقة فقط</option>
                  </select>
                )}
              </div>
            </div>

            <div className="px-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'كل الشبهات' },
                    { id: 'cancelled_in_store_delivered_in_bosta', label: 'ملغي بالمتجر ومسلّم ببوسطة' },
                    { id: 'cod_downgraded_or_zero', label: 'تخفيض / تصفير COD (و 0 COD)' },
                    { id: 'product_price_anomaly', label: `شذوذ أسعار المنتجات (${auditResult.totals.productPriceAnomalyCount})` },
                    { id: 'settled_in_store_no_cashout', label: 'مُقفل بالمتجر بلا Cash-out' },
                    { id: 'double_waybill_same_order', label: 'تكرار بوالص / شحن مزدوج' },
                    { id: 'status_conflict_between_sheets', label: 'تعارض شيتات بوسطة' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFraudTypeFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      fraudTypeFilter === opt.id
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {auditResult.totals.internalFraudRiskAmount > 0 && (
                <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                  إجمالي المبالغ المعرضة للخطر: {formatEgp(auditResult.totals.internalFraudRiskAmount)}
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              {filteredFraudAlerts.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد مؤشرات تلاعب داخلي أو شذوذ تسعير أو تعارض بين الشيتات في البيانات الحالية.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                      <th className="py-3 px-3 font-bold">العميل والهاتف</th>
                      <th className="py-3 px-3 font-bold">مقارنة الحالة / المرجع</th>
                      <th className="py-3 px-3 font-bold text-left">المرجع / المتجر vs بوسطة</th>
                      <th className="py-3 px-3 font-bold text-left">الخطر المالي</th>
                      <th className="py-3 px-4 font-bold">التشخيص وخطوة المراجعة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredFraudAlerts.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                            {item.trackingKey}
                            {item.secondaryTrackingKey ? ` ↔ ${item.secondaryTrackingKey}` : ''}
                          </div>
                          {item.matchedOrder ? (
                            renderOrderTrigger(
                              item.matchedOrder,
                              `#${item.matchedOrder.orderNumber}`,
                              'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                            )
                          ) : item.orderNumber ? (
                            <div className="font-mono tabular-nums text-[11px] text-slate-500">
                              #{item.orderNumber}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {item.customerName || '-'}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {item.customerPhone || '-'}
                            {item.brandName ? ` · ${item.brandName}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-bold text-slate-700 dark:text-slate-200">
                            {item.storeStatus || '-'} →{' '}
                            <span className="text-rose-600 dark:text-rose-400">{item.bostaStatus || '-'}</span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                            {item.sheetDate || '-'}
                          </div>
                          {item.referenceSourceLabel && (
                            <div className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                              {item.referenceSourceLabel}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-700 dark:text-slate-200 font-bold">
                            {formatEgp(item.storeAmount)}
                            {item.priceDropPercent ? (
                              <span className="mr-1 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px]">
                                -{item.priceDropPercent}%
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-slate-500">بوسطة: {formatEgp(item.bostaAmount)}</div>
                        </td>
                        <td
                          className={`py-3 px-3 text-left font-mono tabular-nums font-black whitespace-nowrap ${
                            item.severity === 'critical'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {formatEgp(item.financialRiskAmount)}
                        </td>
                        <td className="py-3 px-4 max-w-[290px] text-[11px] text-slate-600 dark:text-slate-300">
                          <span
                            className={`font-bold block mb-0.5 ${
                              item.severity === 'critical'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {item.severity === 'critical'
                              ? 'حرج (تلاعب / خسارة فورية)'
                              : item.severity === 'high'
                              ? 'أولوية عالية'
                              : 'تنبيه مراجعة'}
                          </span>
                          <span>{item.reasonSummary}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: ZERO-ATTEMPT FAKE RETURNS */}
        {activeTab === 'zero_attempt_returns' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  شحنات عادت كمرتجع رغم أن عدد محاولات التوصيل للعميل (Forward Attempts Count) = 0 — يحق لك الاعتراض على رسوم الشحن!
                </span>
              </div>
              {auditResult.totals.zeroAttemptFeesAmount > 0 && (
                <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                  رسوم مخصومة بلا محاولة توصيل: {formatEgp(auditResult.totals.zeroAttemptFeesAmount)}
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              {filteredZeroAttempt.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد مرتجعات بـ 0 محاولة توصيل في شيتات Deliveries المرفوعة.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                      <th className="py-3 px-3 font-bold">العميل والمدينة</th>
                      <th className="py-3 px-3 font-bold">الحالة وسبب الاستثناء</th>
                      <th className="py-3 px-3 font-bold text-center">محاولات التسليم</th>
                      <th className="py-3 px-3 font-bold text-left">رسوم شحن مخصومة</th>
                      <th className="py-3 px-4 font-bold">التشخيص</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredZeroAttempt.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                            {item.trackingKey}
                          </div>
                          {item.matchedOrder &&
                            renderOrderTrigger(
                              item.matchedOrder,
                              `#${item.matchedOrder.orderNumber}`,
                              'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                            )}
                          {item.sheetCashoutId && (
                            <div className="font-mono tabular-nums text-[10px] text-slate-500">
                              {item.sheetCashoutId}
                            </div>
                          )}
                          {item.isPickAndChoose ? (
                            <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                              <span>📦 توصيل جزئي</span>
                              <span className="font-mono text-[9px] opacity-80">(PICK_AND_CHOOSE)</span>
                            </div>
                          ) : item.isExchangeShipment ? (
                            <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                              <span>🔄 استبدال</span>
                              <span className="font-mono text-[9px] opacity-80">(EXCHANGE)</span>
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {item.customerName || '-'}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {item.customerPhone || '-'}
                            {item.dropoffCity ? ` · ${item.dropoffCity}` : ''}
                            {item.brandName ? ` · ${item.brandName}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-amber-700 dark:text-amber-300">
                            {item.sheetStatus}
                          </div>
                          {item.isOutOfCoverage && (
                            <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                              <span>⚠️ خارج نطاق التغطية (Out of coverage)</span>
                            </div>
                          )}
                          {item.exceptionReason && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {item.translatedExceptionReason || item.exceptionReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                          <span className="font-black text-rose-600 dark:text-rose-400">
                            {item.forwardAttempts} تسليم
                          </span>
                          <div className="text-[10px] text-slate-500">
                            الإجمالي: {item.totalAttempts}
                            {item.returnAttempts ? ` (مرتجع: ${item.returnAttempts})` : ''}
                          </div>
                        </td>
                        <td
                          className={`py-3 px-3 text-left font-mono tabular-nums font-black whitespace-nowrap ${
                            item.shippingFeesDeducted > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {item.shippingFeesDeducted > 0 ? formatEgp(item.shippingFeesDeducted) : '0 ج.م'}
                        </td>
                        <td className="py-3 px-4 max-w-[300px] text-[11px] text-slate-600 dark:text-slate-300">
                          {item.reasonSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: SERIAL RETURNERS & RISKY CUSTOMER PHONES */}
        {activeTab === 'customer_risk' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-2">
                <UserX className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  رادار أرقام الهواتف متكررة المرتجعات (مرتجعان فأكثر) لتأكيد الطلب قبل الشحن أو طلب عربون مقدم
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {auditResult.totals.customerRiskBurnedFees > 0 && (
                  <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                    شحن محروق بسببهم: {formatEgp(auditResult.totals.customerRiskBurnedFees)}
                  </div>
                )}
                {filteredCustomerRisk.length > 0 && (
                  <button
                    type="button"
                    onClick={handleBulkBlockCriticalFraudCustomers}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>حظر العملاء الخطرين تلقائياً</span>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              {filteredCustomerRisk.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد أرقام عملاء بـ 2 مرتجع فأكثر في البيانات المحملة حالياً.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">هاتف العميل والأسماء</th>
                      <th className="py-3 px-3 font-bold">المحافظات وأمثلة البوالص</th>
                      <th className="py-3 px-3 font-bold text-center">مرتجع / إجمالي</th>
                      <th className="py-3 px-3 font-bold text-center">نسبة الرفض</th>
                      <th className="py-3 px-3 font-bold text-left">مصاريف شحن محروقة</th>
                      <th className="py-3 px-3 font-bold">التقييم والتشخيص</th>
                      <th className="py-3 px-4 font-bold text-center">درع Fraud Shield</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCustomerRisk.map(item => {
                      const norm10 = String(item.phone || '').replace(/\D/g, '').slice(-10);
                      const isBlocked = Boolean(norm10 && fraudBlacklistPhonesSet.has(norm10));
                      return (
                        <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                              {item.phone}
                            </div>
                            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 mt-0.5">
                              {item.customerNames.join(' / ') || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-3 max-w-[230px]">
                            <div className="text-slate-700 dark:text-slate-200 font-semibold">
                              {item.cities.join('، ') || '-'}
                            </div>
                            <div className="font-mono tabular-nums text-[10px] text-slate-500 mt-0.5 truncate">
                              {item.sampleTrackingKeys.join(' · ')}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                            <span className="font-black text-rose-600 dark:text-rose-400">
                              {item.returnedCount} مرتجع
                            </span>
                            <div className="text-[11px] text-slate-500">
                              من {item.totalOrders} ({item.deliveredCount} مسلّم)
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center font-mono tabular-nums font-black whitespace-nowrap">
                            <span
                              className={
                                item.returnRatePercent >= 75
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {item.returnRatePercent}%
                            </span>
                          </td>
                          <td className="py-3 px-3 text-left font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                            {formatEgp(item.totalReturnedFees)}
                          </td>
                          <td className="py-3 px-3 max-w-[260px] text-[11px] text-slate-600 dark:text-slate-300">
                            <span
                              className={`font-bold block mb-0.5 ${
                                item.riskLevel === 'critical'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : item.riskLevel === 'high'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {item.riskLevel === 'critical'
                                ? 'قائمة حظر / عربون إجباري'
                                : item.riskLevel === 'high'
                                ? 'مخاطرة عالية جداً'
                                : 'يحتاج تأكيد هاتفي'}
                            </span>
                            <span>{item.reasonSummary}</span>
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            {isBlocked ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-bold">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>محظور بـ Fraud Shield</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleBlockSingleFraudCustomer(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-600 hover:text-white text-rose-700 dark:text-rose-300 text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                                <span>حظر بـ Fraud Shield</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: EXCHANGE AUDIT RADAR (#6) */}
        {activeTab === 'exchange_audits' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  رادار تدقيق الاستبدال (Exchange) والتسليم الجزئي (PICK_AND_CHOOSE): يفحص تعريفة الخطة، محاولات الإرجاع (Return Attempts)، مقارنة الـ COD، وكشف تجزئة الاستبدال (SEND + CRP)
                </span>
              </div>
              {auditResult.totals.exchangeRiskAmount > 0 && (
                <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                  فروقات / مخاطر الاستبدال: {formatEgp(auditResult.totals.exchangeRiskAmount)}
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              {filteredExchangeAudits.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد مخالفات تسعير أو طرود استبدال/جزئي غير مرتجعة في الشيتات المرفوعة.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">البوليصة والنوع</th>
                      <th className="py-3 px-3 font-bold">العميل والمنطقة</th>
                      <th className="py-3 px-3 font-bold">النتيجة / المخالفة</th>
                      <th className="py-3 px-3 font-bold text-left">الشحن المخصوم vs الخطة</th>
                      <th className="py-3 px-3 font-bold text-left">الخطر / المطالبة</th>
                      <th className="py-3 px-4 font-bold">التشخيص</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredExchangeAudits.map(ex => (
                      <tr key={ex.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                          <div>
                            {ex.trackingKey}
                            {ex.secondaryTrackingKey ? ` ↔ ${ex.secondaryTrackingKey}` : ''}
                          </div>
                          <div className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">
                            {ex.orderType}
                            {ex.returnAttemptsCount !== undefined ? ` · Ret: ${ex.returnAttemptsCount}` : ''}
                          </div>
                          {ex.sheetDate && (
                            <div className="text-[10px] font-normal text-slate-500">{ex.sheetDate}</div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {ex.customerName || '-'}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {ex.customerPhone || '-'}
                            {ex.dropoffCity ? ` · ${ex.dropoffCity}` : ''}
                            {ex.sheetStatus ? ` · ${ex.sheetStatus}` : ''}
                            {ex.collectedCod ? ` · COD ${formatEgp(ex.collectedCod)}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                              ex.oldItemStatusFlag === 'old_item_unreturned'
                                ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                : ex.oldItemStatusFlag === 'exchange_ok'
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {ex.oldItemStatusFlag === 'fee_overcharge'
                              ? 'رسوم استبدال/جزئي زائدة'
                              : ex.oldItemStatusFlag === 'old_item_unreturned'
                              ? ex.isPickAndChoose
                                ? 'صنف جزئي غير مرتجع'
                                : 'طرد قديم غير مرتجع'
                              : ex.oldItemStatusFlag === 'split_send_and_crp'
                              ? 'استبدال مجزأ SEND+CRP'
                              : ex.isPickAndChoose
                              ? (ex.returnAttemptsCount || 0) > 0
                                ? 'مرتجع جزئي مستلم ✅'
                                : 'استلم كل الأصناف (سليم ✅)'
                              : 'استبدال مطابق ✅'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums whitespace-nowrap">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {formatEgp(ex.shippingFees)}
                          </span>
                          {ex.expectedExchangeFee !== undefined && (
                            <span className="text-[11px] text-slate-500 mr-1">
                              (متوقع {formatEgp(ex.expectedExchangeFee)})
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {ex.feeOvercharge > 0 ? formatEgp(ex.feeOvercharge) : '-'}
                        </td>
                        <td className="py-3 px-4 max-w-[290px] text-[11px] text-slate-600 dark:text-slate-300">
                          {ex.reasonSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: STUCK RETURNS / INVENTORY HUNTER */}
        {activeTab === 'stuck_returns' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-2">
                <Package className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  بضاعة متوقفة أو مرتجعات متأخرة بفروع شركة الشحن وتحتاج متابعة للاستلام للمخزن
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {auditResult.totals.stuckReturnsValueAmount > 0 && (
                  <div className="font-mono tabular-nums font-black text-amber-600 dark:text-amber-400">
                    قيمة البضاعة المحتجزة: {formatEgp(auditResult.totals.stuckReturnsValueAmount)}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setShowBarcodeReturnModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold transition-colors cursor-pointer"
                >
                  <Barcode className="w-3.5 h-3.5" />
                  <span>
                    جرد المرتجع بالباركود
                    {Object.keys(scannedReturnAwbs).length > 0
                      ? ` (${Object.keys(scannedReturnAwbs).length})`
                      : ''}
                  </span>
                </button>
                {filteredStuckReturns.length > 0 && (
                  <button
                    type="button"
                    disabled={isLiveChecking}
                    onClick={() =>
                      handleRunLiveTrackingCheck(
                        filteredStuckReturns.map(s => ({
                          trackingKey: s.trackingKey,
                          carrierHint:
                            s.matchedOrder?.shippingCompany ||
                            CARRIER_PRESETS[activeCarrierPreset]?.orderCarrierName ||
                            'بوسطة'
                        }))
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLiveChecking ? 'animate-spin' : ''}`} />
                    <span>
                      {isLiveChecking && liveCheckProgress
                        ? `فحص حي (${liveCheckProgress.done}/${liveCheckProgress.total})...`
                        : 'تحديث الحالة الحية من API'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {renderDeliverySlaPanel()}

            <div className="overflow-x-auto">
              {filteredStuckReturns.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد مرتجعات محتجزة أو متجاوزة لموعد الإرجاع في شيت الأوردرات!
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                      <th className="py-3 px-3 font-bold">العميل والمنتج</th>
                      <th className="py-3 px-3 font-bold">الحالة والمحطة (Hub)</th>
                      <th className="py-3 px-3 font-bold">موعد الإرجاع والتأخير</th>
                      <th className="py-3 px-3 font-bold text-left">قيمة البضاعة (COD)</th>
                      <th className="py-3 px-4 font-bold">التشخيص</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredStuckReturns.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                            {item.trackingKey}
                          </div>
                          {item.matchedOrder &&
                            renderOrderTrigger(
                              item.matchedOrder,
                              `#${item.matchedOrder.orderNumber}`,
                              'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                            )}
                          <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                            {item.returnAttemptsCount > 0 ? `محاولات إرجاع: ${item.returnAttemptsCount}` : ''}
                            {item.onHoldTrials > 0 ? ` · تعليق: ${item.onHoldTrials}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {item.customerName || '-'}
                          </div>
                          <div className="mt-1 min-w-[200px] max-w-[340px]">
                            {renderFullProductLines(item.packageDescription, item.customerPhone || '-')}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-amber-700 dark:text-amber-300">
                            {item.sheetStatus}
                          </div>
                          {item.sheetStatus.toLowerCase().includes('received at warehouse') && (
                            <div className="text-[10px] font-black text-rose-600 dark:text-rose-400">
                              (مخزن بوسطة — لم يرجع لمخزنك!)
                            </div>
                          )}
                          {item.wrongReturnWarehouseNote && (
                            <div className="text-[10px] font-black text-rose-600 dark:text-rose-400 mt-0.5">
                              🔀 موجه لمخزن خاطئ (تبديل بيك أب)
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500">
                            {item.currentHub || item.dropoffCity || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                          <div className="text-slate-600 dark:text-slate-300">
                            {item.expectedReturnDate || item.updatedAt || '-'}
                          </div>
                          {item.daysOverdue > 0 && (
                            <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                              متأخر {item.daysOverdue} يوم
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                          {formatEgp(item.codAmount)}
                        </td>
                        <td className="py-3 px-4 max-w-[260px] text-[11px] text-slate-600 dark:text-slate-300">
                          <div>{item.reasonSummary}</div>
                          {liveTrackingMap[item.trackingKey.toUpperCase()] && (
                            <div
                              className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold text-[10px] ${
                                liveTrackingMap[item.trackingKey.toUpperCase()].bucket === 'delivered'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : liveTrackingMap[item.trackingKey.toUpperCase()].success
                                  ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                                  : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              <span>
                                حي ({liveTrackingMap[item.trackingKey.toUpperCase()].carrier}):{' '}
                                {liveTrackingMap[item.trackingKey.toUpperCase()].arabicLabel}
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: ONLINE PAYMENTS & FLEXSHIP CHECKER */}
        {activeTab === 'online_flex' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  فحص شحنات الدفع الإلكتروني (Online / Deposit) وخدمات FlexShip والمرتجعات المرتبطة بها
                </span>
              </div>
              {auditResult.totals.onlineAndFlexAmount > 0 && (
                <div className="font-mono tabular-nums font-black text-indigo-600 dark:text-indigo-400">
                  إجمالي المبالغ المرصودة: {formatEgp(auditResult.totals.onlineAndFlexAmount)}
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              {filteredOnlineFlex.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد شحنات Online Payment أو FlexShip معلقة أو مخالفة في الشيتات المرفوعة.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                      <th className="py-3 px-3 font-bold">العميل والبراند</th>
                      <th className="py-3 px-3 font-bold">الحالة وكود التحويل</th>
                      <th className="py-3 px-3 font-bold text-left">أونلاين / عربون</th>
                      <th className="py-3 px-3 font-bold text-left">بيانات FlexShip</th>
                      <th className="py-3 px-3 font-bold text-left">صافي الشيت</th>
                      <th className="py-3 px-4 font-bold">التشخيص</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredOnlineFlex.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                            {item.trackingKey}
                          </div>
                          {item.matchedOrder &&
                            renderOrderTrigger(
                              item.matchedOrder,
                              `#${item.matchedOrder.orderNumber}`,
                              'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                            )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {item.customerName || '-'}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {item.customerPhone || '-'}
                            {item.brandName ? ` · ${item.brandName}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-bold text-slate-700 dark:text-slate-200">
                            {item.sheetStatus}
                            {item.sheetPaymentStatus ? ` · ${item.sheetPaymentStatus}` : ''}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {item.sheetCashoutId || 'بدون Cash-out ID'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums whitespace-nowrap">
                          {item.onlinePaymentAmount > 0 && (
                            <div className="font-bold text-indigo-600 dark:text-indigo-400">
                              Online: {formatEgp(item.onlinePaymentAmount)}
                            </div>
                          )}
                          {item.depositAmount > 0 && (
                            <div className="text-[11px] text-slate-500">
                              Deposit: {formatEgp(item.depositAmount)}
                            </div>
                          )}
                          {item.onlinePaymentAmount === 0 && item.depositAmount === 0 && '-'}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums whitespace-nowrap">
                          {item.hasFlexShip || item.flexShipAmount > 0 || item.flexShipValue > 0 ? (
                            <div>
                              <div
                                className={`font-bold ${
                                  item.flexShipPaid === false
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {formatEgp(item.flexShipAmount || item.flexShipValue)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {item.flexShipPaid === false
                                  ? 'Flex غير مدفوع'
                                  : item.flexShipPaid === true
                                  ? 'Flex مدفوع'
                                  : `رسوم Flex: ${formatEgp(item.flexShipFees)}`}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td
                          className={`py-3 px-3 text-left font-mono tabular-nums font-bold whitespace-nowrap ${
                            item.sheetNetPayout < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {formatEgp(item.sheetNetPayout)}
                        </td>
                        <td className="py-3 px-4 max-w-[260px] text-[11px] text-slate-600 dark:text-slate-300">
                          <span
                            className={`font-bold block mb-0.5 ${
                              item.statusFlag === 'unpaid_flex' || item.statusFlag === 'untransferred_online'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {item.statusFlag === 'unpaid_flex'
                              ? 'FlexShip غير مدفوع'
                              : item.statusFlag === 'untransferred_online'
                              ? 'تحصيل أونلاين لم يُحوّل'
                              : item.statusFlag === 'returned_with_flex'
                              ? 'مرتجع عليه تسوية FlexShip'
                              : 'مطابق'}
                          </span>
                          <span>{item.reasonSummary}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: IN TRANSIT IN UPLOADED BOSTA SHEET (Ready to Dispatch / Warehouse / Picked up) */}
        {activeTab === 'in_transit_sheet' && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                شحنات قيد التشغيل في الشيتات المرفوعة
              </span>
              {filteredInTransitSheet.length > 0 && (
                <button
                  type="button"
                  disabled={isLiveChecking}
                  onClick={() =>
                    handleRunLiveTrackingCheck(
                      filteredInTransitSheet.map(r => ({
                        trackingKey: r.trackingKey,
                        carrierHint: r.carrierName || r.matchedOrder?.shippingCompany || 'بوسطة'
                      }))
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLiveChecking ? 'animate-spin' : ''}`} />
                  <span>
                    {isLiveChecking && liveCheckProgress
                      ? `فحص حي (${liveCheckProgress.done}/${liveCheckProgress.total})...`
                      : 'تحديث الحالة الحية من API'}
                  </span>
                </button>
              )}
            </div>
            {renderDeliverySlaPanel()}
            <div className="overflow-x-auto">
              {filteredInTransitSheet.length === 0 ? (
                <div className="py-16 px-4 text-center text-slate-500 text-xs">
                  لا توجد شحنات قيد التشغيل في شيتات بوسطة المرفوعة.
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">رقم البوليصة</th>
                      <th className="py-3 px-3 font-bold">العميل والهاتف</th>
                      <th className="py-3 px-3 font-bold">البراند والمدينة</th>
                      <th className="py-3 px-3 font-bold">الحالة والمحطة (Hub)</th>
                      <th className="py-3 px-3 font-bold text-left">قيمة التحصيل (COD)</th>
                      <th className="py-3 px-4 font-bold">الموعد المتوقع وتفاصيل التشغيل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredInTransitSheet.map(row => (
                      <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-black flex items-center gap-1.5">
                            <span>{row.trackingKey}</span>
                            {renderShipmentTypeChip(row)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.sheetType || 'SEND'} {row.attemptsCount ? `· ${row.attemptsCount} محاولة` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {row.matchedOrder?.customerName || row.customerName || '-'}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {row.phoneRaw || row.matchedOrder?.customerPhone || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-700 dark:text-slate-200">
                            {row.brandName || '-'}
                          </div>
                          <div className="text-[11px] text-slate-500">{row.dropoffCity || '-'}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-bold text-indigo-600 dark:text-indigo-400">
                            {row.sheetStatus || '-'}
                          </div>
                          {row.wrongReturnWarehouseNote && (
                            <div className="text-[10px] font-black text-rose-600 dark:text-rose-400 mt-0.5">
                              🔀 موجه لمخزن خاطئ (تبديل بيك أب)
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500">
                            {row.currentHub || '-'}
                            {row.whatsappStatus ? ` · WA: ${row.whatsappStatus}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {formatEgp(row.sheetGrossAmount)}
                        </td>
                        <td className="py-3 px-4 max-w-[280px] text-[11px] text-slate-600 dark:text-slate-400">
                          {(row.expectedDeliveryDate || row.scheduledAt || row.onHoldTrials) && (
                            <div className="font-mono tabular-nums text-[10px] text-amber-700 dark:text-amber-300 font-bold mb-0.5">
                              {row.expectedDeliveryDate ? `متوقع: ${row.expectedDeliveryDate}` : ''}
                              {row.scheduledAt ? ` · مجدول: ${row.scheduledAt}` : ''}
                              {row.onHoldTrials ? ` · تعليق On-Hold: ${row.onHoldTrials}` : ''}
                            </div>
                          )}
                          <div>{row.reasonSummary}</div>
                          {liveTrackingMap[row.trackingKey.toUpperCase()] && (
                            <div
                              className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold text-[10px] ${
                                liveTrackingMap[row.trackingKey.toUpperCase()].bucket === 'delivered'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : liveTrackingMap[row.trackingKey.toUpperCase()].success
                                  ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                                  : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              <span>
                                حي ({liveTrackingMap[row.trackingKey.toUpperCase()].carrier}):{' '}
                                {liveTrackingMap[row.trackingKey.toUpperCase()].arabicLabel}
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: FULL BOSTA TRANSACTIONS LEDGER */}
        {activeTab === 'transactions_ledger' && auditResult.transactionsSummary.hasTransactionsSheet && (
          <div className="space-y-3">
            <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'كل الحركات' },
                    { id: 'cashout_fees', label: 'التحويلات والرسوم' },
                    { id: 'compensations', label: 'التعويضات' },
                    { id: 'packing_pickup', label: 'التغليف والبيك أب' },
                    { id: 'cycles', label: 'دورات التحصيل والمصاريف' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTxCategoryFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      txCategoryFilter === opt.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500">
                المعروض: {filteredTxLedger.length.toLocaleString('en-US')} من أصل{' '}
                {auditResult.transactionsSummary.ledgerRows.length.toLocaleString('en-US')} حركة
              </div>
            </div>

            {auditResult.transactionsSummary.walletCompensations.length > 0 && (
              <div className="mx-4 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
                  <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    رصد النظام{' '}
                    <span className="font-mono tabular-nums font-black">
                      {auditResult.transactionsSummary.walletCompensations.length}
                    </span>{' '}
                    حركة تعويض/رد مبلغ بالمحفظة النقدية (إجمالي{' '}
                    <span className="font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400">
                      +{formatEgp(auditResult.transactionsSummary.totalCompensations)}
                    </span>
                    )
                    {auditResult.totals.undocumentedWalletCompCount > 0 && (
                      <span className="mr-2 text-amber-700 dark:text-amber-300 font-black">
                        · منها {auditResult.totals.undocumentedWalletCompCount} غير موثق بشيت Compensations (
                        {formatEgp(auditResult.totals.undocumentedWalletCompAmount)})
                      </span>
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('compensations')}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  فتح مركز التعويضات الموحّد
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              {filteredTxLedger.length === 0 ? (
                <div className="py-12 px-4 text-center text-slate-500 text-xs">
                  لا توجد حركات مطابقة للتصفية الحالية.
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">معرف الحركة (ID)</th>
                      <th className="py-3 px-3 font-bold">التاريخ</th>
                      <th className="py-3 px-3 font-bold">التصنيف (البيان)</th>
                      <th className="py-3 px-3 font-bold text-left">القيمة</th>
                      <th className="py-3 px-3 font-bold text-left">الرصيد بعد الحركة</th>
                      <th className="py-3 px-4 font-bold">كود التحويل (Cashout ID)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredTxLedger.map(tx => {
                      const isPositive = tx.amount > 0;
                      const isNegative = tx.amount < 0;
                      const pickupAudit = pickupFeeAuditByTxId.get(tx.transactionId);
                      return (
                        <tr
                          key={tx.id}
                          className={
                            pickupAudit?.verdict === 'wrongful_deduction'
                              ? 'bg-rose-50/50 dark:bg-rose-950/20'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            <div>{tx.transactionId}</div>
                            {tx.orderRef && tx.orderRef !== tx.transactionId && (
                              <div className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                                طلب #{tx.orderRef}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {tx.date || '-'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="font-bold text-slate-800 dark:text-slate-100">
                              {tx.categoryAr}
                            </span>
                            <span className="text-[11px] text-slate-400 mr-1.5 font-mono">
                              ({tx.category})
                            </span>
                            {tx.description && (
                              <span className="block text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {tx.description}
                              </span>
                            )}
                            {pickupAudit && (
                              <span
                                className={`mr-2 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black font-mono tabular-nums ${
                                  pickupAudit.verdict === 'wrongful_deduction'
                                    ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                    : pickupAudit.verdict === 'valid_under_limit'
                                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {pickupAudit.verdict === 'wrongful_deduction'
                                  ? `خصم خاطئ (سُحب ${pickupAudit.shipmentsPickedCount} ≥ ${pickupAudit.minRequiredForFree})`
                                  : pickupAudit.verdict === 'valid_under_limit'
                                  ? `سليم (سُحب ${pickupAudit.shipmentsPickedCount} < ${pickupAudit.minRequiredForFree})`
                                  : 'ارفع شيت البيك أب للتحقق'}
                              </span>
                            )}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-left font-mono tabular-nums font-black whitespace-nowrap ${
                              isPositive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : isNegative
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {isPositive ? `+${formatEgp(tx.amount)}` : formatEgp(tx.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {tx.balance !== null ? formatEgp(tx.balance) : '-'}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {(() => {
                              const linkedCashout = tx.cashoutId
                                ? auditResult.transactionsSummary.entries.find(
                                    e =>
                                      e.cashoutId.trim().toUpperCase() ===
                                      tx.cashoutId!.trim().toUpperCase()
                                  )
                                : undefined;
                              if (linkedCashout) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => openCashoutOrdersModal(linkedCashout)}
                                    title="اضغط لعرض الأوردرات المرتبطة بمبلغ التحويل"
                                    className="text-emerald-700 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                                  >
                                    {tx.cashoutId}
                                    {tx.cashoutAmount ? ` (${formatEgp(tx.cashoutAmount)})` : ''}
                                  </button>
                                );
                              }
                              return (
                                <>
                                  {tx.cashoutId || '-'}
                                  {tx.cashoutAmount ? ` (${formatEgp(tx.cashoutAmount)})` : ''}
                                </>
                              );
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: UNIFIED DUAL-WALLET COMPENSATIONS (CASH WALLET + COMPENSATIONS CSV + POINTS LINK) */}
        {activeTab === 'compensations' &&
          (auditResult.compensationsSummary.hasCompensationsSheet ||
            auditResult.transactionsSummary.walletCompensations.length > 0) && (
            <div className="space-y-4 pb-4">
              {/* Dual-Wallet KPI Strip */}
              <div className="px-4 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                  <div className="text-slate-500 text-[11px]">تعويضات شيت Compensations</div>
                  <div className="font-mono tabular-nums font-black text-base text-slate-900 dark:text-white mt-0.5">
                    +{formatEgp(auditResult.compensationsSummary.totalCompensatedAmount)}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                    {auditResult.compensationsSummary.entries.length} شحنة موثّقة (محوّل{' '}
                    {formatEgp(auditResult.compensationsSummary.paidOutCompensationAmount)})
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/50">
                  <div className="text-emerald-700 dark:text-emerald-300 text-[11px]">
                    تعويضات المحفظة النقدية (Cash Wallet)
                  </div>
                  <div className="font-mono tabular-nums font-black text-base text-emerald-600 dark:text-emerald-400 mt-0.5">
                    +{formatEgp(auditResult.transactionsSummary.totalCompensations)}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {auditResult.transactionsSummary.walletCompensations.length} حركة بـ Transactions (كاش للبنك)
                  </div>
                </div>

                <div
                  className={`p-3 rounded-lg border ${
                    auditResult.compensationsSummary.underCompensatedCount > 0
                      ? 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800/70'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60'
                  }`}
                >
                  <div className="text-slate-600 dark:text-slate-300 text-[11px]">
                    فحص عودة البضاعة والتعويض
                  </div>
                  <div
                    className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                      auditResult.compensationsSummary.underCompensatedCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {auditResult.compensationsSummary.underCompensatedCount > 0
                      ? `-${formatEgp(auditResult.compensationsSummary.underCompensatedShortfallAmount)}`
                      : '0 ج.م (سليم ✅)'}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                    {auditResult.compensationsSummary.underCompensatedCount > 0
                      ? `${auditResult.compensationsSummary.underCompensatedCount} تعويض لبضاعة غير راجعة`
                      : `${auditResult.compensationsSummary.returnedRtoShippingRefundCount} رجع لمخزنك · ${auditResult.compensationsSummary.outsideDeliveriesRtoCount} خارج مدى Deliveries`}
                  </div>
                </div>

                <div
                  className={`p-3 rounded-lg border ${
                    auditResult.transactionsSummary.undocumentedWalletCompCount > 0
                      ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60'
                  }`}
                >
                  <div className="text-amber-800 dark:text-amber-300 text-[11px]">
                    بالمحفظة وغير موثق بشيت Compensations
                  </div>
                  <div
                    className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                      auditResult.transactionsSummary.undocumentedWalletCompCount > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {formatEgp(auditResult.transactionsSummary.undocumentedWalletCompAmount)}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                    {auditResult.transactionsSummary.undocumentedWalletCompCount} حركة بدون سجل تفصيلي بالبوليصة
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => auditResult.bostaCreditsSummary.hasCreditsSheet && setActiveTab('bosta_credits')}
                  className="text-right p-3 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/50 hover:border-indigo-400 transition-colors cursor-pointer"
                >
                  <div className="text-indigo-700 dark:text-indigo-300 text-[11px]">
                    تعويضات محفظة النقاط (Bosta Credits)
                  </div>
                  <div className="font-mono tabular-nums font-black text-base text-indigo-700 dark:text-indigo-300 mt-0.5">
                    +{formatEgp(auditResult.bostaCreditsSummary.voucherCreditsAmount)}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-indigo-600 dark:text-indigo-400 mt-0.5">
                    {auditResult.bostaCreditsSummary.hasCreditsSheet
                      ? `${auditResult.bostaCreditsSummary.entries.filter(e => e.amount > 0).length} قسيمة نقاط ← اضغط للعرض`
                      : 'شيت Bosta Credits غير مرفوع'}
                  </div>
                </button>
              </div>

              {/* Section 1: Compensations Sheet Table */}
              {auditResult.compensationsSummary.hasCompensationsSheet && (
                <div className="space-y-2">
                  <div className="px-4 flex items-center justify-between text-xs">
                    <span className="font-black text-slate-800 dark:text-slate-100">
                      1) سجل التعويضات التفصيلي (Compensations Sheet)
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      ({filteredCompensations.length} شحنة)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    {filteredCompensations.length === 0 ? (
                      <div className="py-10 px-4 text-center text-slate-500 text-xs">
                        لا توجد سجلات تعويضات مطابقة للبحث أو البراند المحدد.
                      </div>
                    ) : (
                      <table className="w-full text-right text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-3 px-4 font-bold">البوليصة والتعويض</th>
                            <th className="py-3 px-3 font-bold">العميل والبراند والمسار</th>
                            <th className="py-3 px-3 font-bold">المنتج وقيمته المعتادة</th>
                            <th className="py-3 px-3 font-bold">حالة الشحنة والتواريخ</th>
                            <th className="py-3 px-3 font-bold">كود التحويل (Cash-out ID)</th>
                            <th className="py-3 px-4 font-bold text-left">قيمة التعويض والتدقيق</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredCompensations.map(comp => (
                            <tr
                              key={comp.id}
                              className={
                                comp.isUnderCompensated
                                  ? 'bg-rose-50/50 dark:bg-rose-950/20 hover:bg-rose-50/70'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }
                            >
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                                  {comp.orderId}
                                </div>
                                {comp.matchedOrder &&
                                  renderOrderTrigger(
                                    comp.matchedOrder,
                                    `#${comp.matchedOrder.orderNumber}`,
                                    'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block text-right cursor-pointer'
                                  )}
                                <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                                  تعويض #{comp.compensationId} · {comp.orderType}
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-bold text-slate-800 dark:text-slate-100">
                                  {comp.matchedOrder?.customerName || comp.customerName || '-'}
                                </div>
                                <div className="font-mono tabular-nums text-[11px] text-slate-500">
                                  {comp.customerPhone || '-'}
                                  {comp.brandName ? ` · ${comp.brandName}` : ''}
                                </div>
                                {(comp.pickupCity || comp.dropoffCity) && (
                                  <div className="text-[11px] text-slate-400">
                                    {comp.pickupCity || '-'} → {comp.dropoffCity || '-'}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 min-w-[230px] max-w-[380px]">
                                {renderFullProductLines(comp.packageDescription, '-')}
                                <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                                  {comp.packageSize ? `الحجم: ${comp.packageSize}` : ''}
                                  {comp.expectedProductValue
                                    ? `${comp.packageSize ? ' · ' : ''}سعر معتاد ~${formatEgp(comp.expectedProductValue)}`
                                    : ''}
                                </div>
                              </td>
                              <td className="py-3 px-3 max-w-[260px]">
                                <div className="font-bold text-indigo-600 dark:text-indigo-400">
                                  {comp.orderStatusLabel}
                                </div>
                                <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                                  {comp.confirmedAt ? `تأكيد: ${comp.confirmedAt}` : ''}
                                  {comp.confirmedAt && comp.completedAt ? ' · ' : ''}
                                  {comp.completedAt ? `اكتمال: ${comp.completedAt}` : ''}
                                </div>
                                {comp.compAuditVerdict === 'returned_to_warehouse_shipping_refund' && (
                                  <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                                    رجع لمخزنك ({comp.deliveriesReturnedAt || '-'} · {Math.max(1, comp.deliveriesReturnAttempts || 1)} محاولة)
                                  </div>
                                )}
                                {comp.compAuditVerdict === 'rto_status_shipping_refund_outside_deliveries' && (
                                  <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                    <Clock className="w-3 h-3 shrink-0" />
                                    أقدم من مدى Deliveries — تأكد من الجرد
                                  </div>
                                )}
                                {comp.shippingRefundBreakdownAr && (
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                    {comp.shippingRefundBreakdownAr}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <div
                                  className={`font-mono tabular-nums font-bold ${
                                    comp.isPaidOut
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {comp.cashoutId || 'لم يُحوّل بعد'}
                                </div>
                                <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                                  تاريخ التعويض: {comp.compensationDate || '-'}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-left whitespace-nowrap">
                                <div className="font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400">
                                  +{formatEgp(comp.compensationAmount)}
                                </div>
                                {comp.preVatEquivalent !== undefined && (
                                  <div className="text-[10px] font-mono tabular-nums text-slate-500">
                                    قبل 14% ض: {formatEgp(comp.preVatEquivalent)}
                                  </div>
                                )}
                                {comp.compAuditVerdict === 'returned_to_warehouse_shipping_refund' && (
                                  <div className="mt-1 inline-block px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                                    استرداد شحن + رجع المخزن ✅
                                  </div>
                                )}
                                {comp.compAuditVerdict === 'rto_status_shipping_refund_outside_deliveries' && (
                                  <div className="mt-1 inline-block px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                    استرداد شحن (RTO 46) · خارج Deliveries
                                  </div>
                                )}
                                {comp.isUnderCompensated && (
                                  <div className="mt-1 inline-block px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                    عجز -{formatEgp(comp.shortfallAmount || 0)} (بضاعة لم ترجع!)
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {/* Section 2: Cash Wallet Compensations & Refunds (from Transactions Sheet) */}
              {auditResult.transactionsSummary.walletCompensations.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="px-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        2) تعويضات واستردادات المحفظة النقدية (Transactions Cash Wallet — منفصلة عن محفظة النقاط)
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      ({filteredWalletCompensations.length} حركة بالمحفظة)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2.5 px-4 font-bold">معرف الحركة</th>
                          <th className="py-2.5 px-3 font-bold">التاريخ</th>
                          <th className="py-2.5 px-3 font-bold">البند بالمحفظة النقدية</th>
                          <th className="py-2.5 px-3 font-bold">كود التحويل للبنك</th>
                          <th className="py-2.5 px-3 font-bold">التوثيق والملاحظة</th>
                          <th className="py-2.5 px-4 font-bold text-left">المبلغ (وقبل الضريبة)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredWalletCompensations.map(w => (
                          <tr
                            key={w.id}
                            className={
                              w.auditStatus === 'undocumented_in_comp_sheet'
                                ? 'bg-amber-50/40 dark:bg-amber-950/15 hover:bg-amber-50/60'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }
                          >
                            <td className="py-2.5 px-4 font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                              {w.transactionId}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {w.date || '-'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-bold text-slate-800 dark:text-slate-100">
                                {w.categoryAr}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400">{w.category}</div>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {w.cashoutId || '-'}
                            </td>
                            <td className="py-2.5 px-3 max-w-[320px]">
                              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                    w.auditStatus === 'documented_in_comp_sheet'
                                      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                      : w.auditStatus === 'undocumented_in_comp_sheet'
                                      ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {w.auditStatus === 'documented_in_comp_sheet'
                                    ? `موثق ببوليصة #${w.matchedCompensationOrderId}`
                                    : w.auditStatus === 'undocumented_in_comp_sheet'
                                    ? 'نزل بالمحفظة مباشرة · غير موثق في Compensations'
                                    : w.auditStatus === 'packing_refund'
                                    ? 'استرداد تغليف'
                                    : 'تسوية رصيد'}
                                </span>
                                {w.isSuspectedShippingOnlyRefund && (
                                  <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                    مشتبه: رد شحن فقط
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                {w.inferredNoteAr}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-left whitespace-nowrap">
                              <div className="font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400">
                                +{formatEgp(w.amount)}
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-slate-500">
                                قبل 14% ض: {formatEgp(w.preVatEquivalent)}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

        {/* TAB: BOSTA PICKUP REQUESTS AUDIT */}
        {activeTab === 'pickup_requests' && auditResult.pickupRequestsSummary.hasPickupSheet && (
          <div className="space-y-3">
            <div className="px-4 pt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                <div className="flex items-center justify-between gap-1 text-slate-500 text-[11px]">
                  <span>إجمالي طلبات البيك أب</span>
                  {auditResult.pickupRequestsSummary.businessTier && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-black">
                      Tier: {auditResult.pickupRequestsSummary.businessTier}
                    </span>
                  )}
                </div>
                <div className="font-mono tabular-nums font-black text-base text-slate-900 dark:text-white mt-0.5">
                  {auditResult.pickupRequestsSummary.totalPickups.toLocaleString('en-US')} طلب
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                  {auditResult.pickupRequestsSummary.pickedUpRequestsCount} منفّذ ·{' '}
                  {auditResult.pickupRequestsSummary.canceledRequestsCount} ملغي
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                <div className="text-slate-500 text-[11px]">طرود سحبها المندوب / المستلم</div>
                <div className="font-mono tabular-nums font-black text-base text-slate-900 dark:text-white mt-0.5">
                  {auditResult.pickupRequestsSummary.totalPickedUpParcels.toLocaleString('en-US')} /{' '}
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {auditResult.pickupRequestsSummary.totalReceivedParcels.toLocaleString('en-US')}
                  </span>
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                  مسحوب من المندوب / مستلم بالفرع
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  auditResult.pickupRequestsSummary.confirmedByBusinessMismatchCount > 0
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60'
                }`}
              >
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">فروق تأكيد التاجر (Confirmed)</div>
                <div
                  className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                    auditResult.pickupRequestsSummary.confirmedByBusinessMismatchCount > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {auditResult.pickupRequestsSummary.confirmedByBusinessMismatchCount.toLocaleString('en-US')} طلب
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Confirmed By Business &lt; المسحوب
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  auditResult.pickupRequestsSummary.varianceGapCount > 0
                    ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60'
                }`}
              >
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">فروقات / لم يُستلم بالفرع</div>
                <div
                  className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                    auditResult.pickupRequestsSummary.varianceGapCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {auditResult.pickupRequestsSummary.varianceGapCount.toLocaleString('en-US')} طلب
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                  تأخير/إعادة جدولة: {auditResult.pickupRequestsSummary.rescheduledOrDelayedCount}
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  auditResult.pickupRequestsSummary.smallPickupCount > 0
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60'
                }`}
              >
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                  بيك أب أقل من {(zoneRates.minFreePickupShipments ?? 3)} شحنات
                </div>
                <div
                  className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                    auditResult.pickupRequestsSummary.smallPickupCount > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {auditResult.pickupRequestsSummary.smallPickupCount.toLocaleString('en-US')} طلب
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  auditResult.pickupRequestsSummary.wrongfulPickupFeeCount > 0
                    ? 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800/70'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60'
                }`}
              >
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">خصم 70 ج.م خاطئ</div>
                <div
                  className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                    auditResult.pickupRequestsSummary.wrongfulPickupFeeCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {auditResult.pickupRequestsSummary.wrongfulPickupFeeCount > 0
                    ? `${auditResult.pickupRequestsSummary.wrongfulPickupFeeCount} (${formatEgp(auditResult.pickupRequestsSummary.wrongfulPickupFeeAmount)})`
                    : '0 (سليم)'}
                </div>
              </div>
            </div>

            {auditResult.pickupRequestsSummary.crossBrandSwaps.length > 0 && (
              <div className="mx-4 space-y-4">
                {auditResult.pickupRequestsSummary.crossBrandSwaps.map(sw => {
                  const isPaired = sw.kind === 'paired_two_way_swap';
                  const isExpanded = !collapsedSwapIds.has(sw.id);
                  const toggleExpand = () => {
                    setCollapsedSwapIds(prev => {
                      const next = new Set(prev);
                      if (next.has(sw.id)) next.delete(sw.id);
                      else next.add(sw.id);
                      return next;
                    });
                  };
                  const handleCopyTracking = (tracking: string) => {
                    if (typeof navigator !== 'undefined' && navigator.clipboard) {
                      navigator.clipboard.writeText(tracking).catch(() => {});
                    }
                    setCopiedSwapTrackingKey(tracking);
                    setTimeout(() => {
                      setCopiedSwapTrackingKey(prev => (prev === tracking ? null : prev));
                    }, 1800);
                  };
                  return (
                    <div
                      key={sw.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden text-xs"
                    >
                      {/* Unified Top Header */}
                      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span
                              className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border shrink-0 ${
                                isPaired
                                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400'
                                  : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80 text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {isPaired ? (
                                <RotateCcw className="w-4 h-4" />
                              ) : (
                                <AlertTriangle className="w-4 h-4" />
                              )}
                            </span>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                              {isPaired ? 'تبديل متبادل بين مخزنين' : 'تداخل براند أو حساب عند البيك أب'}
                            </h4>
                            <span className="text-slate-300 dark:text-slate-700">|</span>
                            <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-300">
                              {sw.date} ·{' '}
                              {sw.partnerPickupId
                                ? `#${sw.pickupId} ↔ #${sw.partnerPickupId}`
                                : `#${sw.pickupId}`}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-600 dark:text-slate-400">
                            <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                              {sw.affectedTotalShipmentsCount} شحنة مسحوبة · {sw.affectedReturnsCount} مرتجع متأثر بالعنوان العكسي
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>تم الفحص والمطابقة آلياً بنظام منصة عبده ميديا بدون تدخل بشري</span>
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {/* Orientation Selector (Landscape / Portrait) */}
                          <div
                            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shrink-0"
                            role="group"
                            aria-label="اتجاه ورقة الطباعة"
                          >
                            <button
                              type="button"
                              onClick={() => setSwapPrintOrientation('landscape')}
                              className={`py-1.5 px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                swapPrintOrientation === 'landscape'
                                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              عرض
                            </button>
                            <button
                              type="button"
                              onClick={() => setSwapPrintOrientation('portrait')}
                              className={`py-1.5 px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                swapPrintOrientation === 'portrait'
                                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              طول
                            </button>
                          </div>

                          {/* Single-Page Fit Toggle */}
                          <label className="inline-flex items-center gap-1.5 py-2 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none whitespace-nowrap shrink-0">
                            <input
                              type="checkbox"
                              checked={swapPrintSinglePage}
                              onChange={e => setSwapPrintSinglePage(e.target.checked)}
                              className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
                            />
                            <span>ورقة واحدة</span>
                          </label>

                          {/* Primary Colored Print Button */}
                          <button
                            type="button"
                            onClick={() =>
                              printCrossBrandSwapReport(
                                sw,
                                storeName,
                                swapPrintSinglePage,
                                swapPrintOrientation
                              )
                            }
                            className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Printer className="w-4 h-4 shrink-0" />
                            <span>
                              {isPaired ? 'طباعة تقرير ملون للمخزنين' : 'طباعة تقرير ملون'}
                            </span>
                          </button>

                          {sw.affectedReturnedShipments.length > 0 && (
                            <button
                              type="button"
                              onClick={toggleExpand}
                              className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span>
                                {isExpanded
                                  ? 'إخفاء بوالص المرتجعات'
                                  : `عرض البوالص المتأثرة (${sw.affectedReturnedShipments.length})`}
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Hairline-Divided Comparison Strip (No Nested Cards) */}
                      {isPaired ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 border-b border-slate-200 dark:border-slate-800 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-slate-200 dark:divide-slate-800">
                          <div className="px-5 py-3.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-white">
                                بيك أب #{sw.pickupId}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                سحب {sw.pickedUpCount} / مؤكد {sw.confirmedCount ?? '-'}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                              <span className="font-semibold text-slate-800 dark:text-slate-200">عنوان المخزن:</span>{' '}
                              {sw.warehouseAddress}
                              {sw.warehouseContact ? ` (${sw.warehouseContact})` : ''} ·{' '}
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                مخزن {sw.warehouseHomeBrand}
                              </span>
                            </div>
                            <div className="text-[11.5px] font-medium text-rose-700 dark:text-rose-300 leading-relaxed">
                              البوالص المسحوبة تخص «{sw.actualShipmentsBrand}» (عينة:{' '}
                              <span className="font-mono tabular-nums font-semibold">
                                {sw.sampleTrackingNumber || '-'}
                              </span>
                              ) — أي مرتجع منها سيعود خطأ إلى مخزن «{sw.warehouseHomeBrand}»
                            </div>
                          </div>

                          <div className="px-5 py-3.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-white">
                                بيك أب #{sw.partnerPickupId}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                سحب {sw.partnerPickedUpCount} / مؤكد {sw.partnerConfirmedCount ?? '-'}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                              <span className="font-semibold text-slate-800 dark:text-slate-200">عنوان المخزن:</span>{' '}
                              {sw.partnerWarehouseAddress}
                              {sw.partnerWarehouseContact ? ` (${sw.partnerWarehouseContact})` : ''} ·{' '}
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                مخزن {sw.partnerWarehouseHomeBrand}
                              </span>
                            </div>
                            <div className="text-[11.5px] font-medium text-rose-700 dark:text-rose-300 leading-relaxed">
                              البوالص المسحوبة تخص «{sw.partnerActualShipmentsBrand}» (عينة:{' '}
                              <span className="font-mono tabular-nums font-semibold">
                                {sw.partnerSampleTrackingNumber || '-'}
                              </span>
                              ) — أي مرتجع منها سيعود خطأ إلى مخزن «{sw.partnerWarehouseHomeBrand}»
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/20 text-[11.5px] font-medium text-amber-900 dark:text-amber-200">
                          {sw.reasonSummary}
                        </div>
                      )}

                      {/* Modern High-Density Data Table */}
                      {isExpanded && sw.affectedReturnedShipments.length > 0 && (
                        <>
                          <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs border-collapse">
                              <thead className="bg-slate-50/90 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                                <tr>
                                  <th className="py-3 px-4 whitespace-nowrap">رقم البوليصة</th>
                                  <th className="py-3 px-4 whitespace-nowrap">البراند الفعلي</th>
                                  <th className="py-3 px-4 whitespace-nowrap">العميل</th>
                                  <th className="py-3 px-4 min-w-[260px]">المنتجات بالكامل</th>
                                  <th className="py-3 px-4 whitespace-nowrap">الحالة في شركة الشحن</th>
                                  <th className="py-3 px-4 whitespace-nowrap text-rose-600 dark:text-rose-400">
                                    رجعت خطأ لمخزن
                                  </th>
                                  <th className="py-3 px-4 whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                                    المفروض ترجع لمخزن
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                {sw.affectedReturnedShipments.map(ret => {
                                  const isCopied = copiedSwapTrackingKey === ret.trackingKey;
                                  return (
                                    <tr
                                      key={`${sw.id}_${ret.trackingKey}`}
                                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors align-top"
                                    >
                                      <td className="py-3.5 px-4 whitespace-nowrap">
                                        <div className="inline-flex items-center gap-1.5">
                                          <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                                            {ret.trackingKey}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleCopyTracking(ret.trackingKey)}
                                            title="نسخ رقم البوليصة"
                                            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                          >
                                            {isCopied ? (
                                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                            ) : (
                                              <Clipboard className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        </div>
                                      </td>
                                      <td className="py-3.5 px-4 font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                                        {ret.actualBrandName}
                                      </td>
                                      <td className="py-3.5 px-4 whitespace-nowrap">
                                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                                          {ret.customerName || '-'}
                                        </div>
                                        {ret.dropoffCity && (
                                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                            {ret.dropoffCity}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-3.5 px-4 min-w-[260px] max-w-[440px]">
                                        {renderFullProductLines(ret.packageDescription, '-')}
                                      </td>
                                      <td className="py-3.5 px-4 whitespace-nowrap">
                                        <div
                                          className={`font-semibold text-[11.5px] ${
                                            ret.isAlreadyReturnedToOrigin
                                              ? 'text-rose-600 dark:text-rose-400'
                                              : 'text-amber-600 dark:text-amber-400'
                                          }`}
                                        >
                                          {ret.deliveryState}
                                        </div>
                                        {ret.currentHub && (
                                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                            {ret.currentHub}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-3.5 px-4">
                                        <div className="font-semibold text-rose-600 dark:text-rose-400 leading-snug">
                                          {ret.routedReturnWarehouse}
                                        </div>
                                        {ret.routedReturnContact && (
                                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                                            {ret.routedReturnContact}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-3.5 px-4">
                                        <div className="font-semibold text-emerald-700 dark:text-emerald-300 leading-snug">
                                          {ret.expectedReturnWarehouse}
                                        </div>
                                        {ret.expectedReturnContact && (
                                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                                            {ret.expectedReturnContact}
                                          </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {/* Quiet Verification Footer */}
                          <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono tabular-nums font-medium">
                              إجمالي البوالص المتأثرة في هذا الفحص: {sw.affectedReturnedShipments.length} بوليصة
                            </span>
                            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span>تم الفحص والمطابقة آلياً بنظام منصة عبده ميديا بدون تدخل بشري</span>
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {auditResult.pickupFeeAudits.length > 0 && (
              <div className="mx-4 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>تدقيق خصومات رسوم البيك أب في كشف Transactions</span>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    <span>الحد المجاني (شحنات فأكثر):</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      value={zoneRates.minFreePickupShipments ?? 3}
                      onChange={e =>
                        setZoneRates(p => ({
                          ...p,
                          minFreePickupShipments: Math.max(1, Number(e.target.value) || 3)
                        }))
                      }
                      className="w-16 px-2 py-1 text-center font-mono tabular-nums font-black bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                  {auditResult.pickupFeeAudits.map(a => (
                    <div
                      key={a.id}
                      className={`p-3 rounded-lg border ${
                        a.verdict === 'wrongful_deduction'
                          ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800'
                          : a.verdict === 'valid_under_limit'
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60'
                          : 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                          حركة {a.transactionId} ({a.txDate})
                          {a.matchedPickupIds.length > 0 ? ` ← Pickup #${a.matchedPickupIds.join(', ')}` : ''}
                        </span>
                        <span
                          className={`font-mono tabular-nums font-black ${
                            a.verdict === 'wrongful_deduction'
                              ? 'text-rose-600 dark:text-rose-400'
                              : a.verdict === 'valid_under_limit'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          -{formatEgp(a.feeAmount)}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] font-bold ${
                          a.verdict === 'wrongful_deduction'
                            ? 'text-rose-700 dark:text-rose-300'
                            : a.verdict === 'valid_under_limit'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {a.reasonSummary}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              {filteredPickupRequests.length === 0 ? (
                <div className="py-12 px-4 text-center text-slate-500 text-xs">
                  لا توجد طلبات بيك أب مطابقة للبحث أو البراند المحدد.
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">Pickup ID والتاريخ</th>
                      <th className="py-3 px-3 font-bold">الفرع والبراند والمنطقة</th>
                      <th className="py-3 px-3 font-bold">المندوب (Star)</th>
                      <th className="py-3 px-3 font-bold">الحالة والجدولة</th>
                      <th className="py-3 px-3 font-bold text-center">مطلوب / مسحوب</th>
                      <th className="py-3 px-3 font-bold text-center">مستلم بالفرع / مؤكد</th>
                      <th className="py-3 px-4 font-bold">التشخيص والملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredPickupRequests.map(p => (
                      <tr
                        key={p.id}
                        className={
                          p.isCrossBrandSwapped || p.alertFlag === 'wrongful_pickup_fee'
                            ? 'bg-rose-50/50 dark:bg-rose-950/20'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                              {p.pickupId}
                            </span>
                            {p.isCrossBrandSwapped && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black">
                                تبديل براند/مخزن
                              </span>
                            )}
                            {p.isFirstPickup && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                                أول بيك أب
                              </span>
                            )}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                            {p.scheduledDate || p.creationDate || '-'}
                            {p.firstPickedUpDate && p.firstPickedUpDate !== p.scheduledDate
                              ? ` · أول سحب ${p.firstPickedUpDate}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {p.hubName || '-'}
                            {p.firstMileDistrictCode ? ` (${p.firstMileDistrictCode})` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500" title={p.addressLine}>
                            {p.brandName || '-'}
                            {p.zone || p.city ? ` · ${p.zone || p.city}` : ''}
                            {p.parcelType ? ` · ${p.parcelType}` : ''}
                            {p.businessTier ? ` · ${p.businessTier}` : ''}
                          </div>
                          {p.isCrossBrandSwapped && p.expectedWarehouseBrand && (
                            <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                              عنوان مخزن: {p.expectedWarehouseBrand}
                              {p.sampleTrackingBrand ? ` · العينة: ${p.sampleTrackingBrand}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-700 dark:text-slate-200">
                            {p.starName || '-'}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {p.starPhone || p.contactNumber || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              p.alertFlag === 'wrongful_pickup_fee' ||
                              p.alertFlag === 'pending_hub_receipt'
                                ? 'text-rose-600 dark:text-rose-400'
                                : p.alertFlag === 'variance_gap' ||
                                  p.alertFlag === 'small_pickup_fee_risk'
                                ? 'text-amber-600 dark:text-amber-400'
                                : p.alertFlag === 'canceled'
                                ? 'text-slate-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {p.status}
                          </span>
                          {(p.noOfSchedulings || p.isRescheduledOrDelayed) && (
                            <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                              {p.isRescheduledOrDelayed ? (
                                <span className="text-amber-600 dark:text-amber-400 font-bold">
                                  إعادة جدولة / تأخير
                                  {p.pickupDelayDays ? ` (+${p.pickupDelayDays} يوم)` : ''}
                                </span>
                              ) : (
                                `الجدولة: ${p.noOfSchedulings}`
                              )}
                              {p.newPickupId ? ` → ${p.newPickupId}` : ''}
                              {p.oldPickupId ? ` ← ${p.oldPickupId}` : ''}
                            </div>
                          )}
                          {p.sampleTrackingNumber && (
                            <div className="font-mono tabular-nums text-[10px] text-slate-500 mt-0.5">
                              بوليصة عينة: {p.sampleTrackingNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                          <span className="text-slate-500">{p.requestedCount}</span>
                          <span className="mx-1 text-slate-400">/</span>
                          <span className="font-black text-slate-900 dark:text-white">
                            {p.pickedUpCount}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                          <div>
                            <span
                              className={`font-black ${
                                p.alertFlag === 'pending_hub_receipt' || p.alertFlag === 'variance_gap'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {typeof p.receivedCount === 'number' ? p.receivedCount : '-'}
                            </span>
                            <span className="mx-1 text-slate-400">/</span>
                            <span
                              className={`font-bold ${
                                (p.variancePickedVsConfirmed || 0) > 0
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {typeof p.confirmedCount === 'number' ? p.confirmedCount : '-'}
                            </span>
                          </div>
                          {(p.variancePickedVsConfirmed || 0) > 0 && (
                            <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                              فارق تأكيد (-{p.variancePickedVsConfirmed})
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 max-w-[300px] text-[11px] text-slate-600 dark:text-slate-300">
                          <div
                            className={`font-bold mb-0.5 ${
                              p.isCrossBrandSwapped ||
                              p.alertFlag === 'wrongful_pickup_fee' ||
                              p.alertFlag === 'pending_hub_receipt'
                                ? 'text-rose-600 dark:text-rose-400'
                                : p.alertFlag === 'variance_gap' ||
                                  p.alertFlag === 'small_pickup_fee_risk'
                                ? 'text-amber-600 dark:text-amber-400'
                                : p.alertFlag === 'canceled'
                                ? 'text-slate-500'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {p.isCrossBrandSwapped
                              ? 'تبديل / تداخل براند ومخزن!'
                              : p.alertFlag === 'wrongful_pickup_fee'
                              ? `خصم -${formatEgp(p.chargedPickupFee || 70)} خاطئ (حركة ${p.chargedTxId})`
                              : p.alertFlag === 'pending_hub_receipt'
                              ? 'سُحب ولم يُسجّل استلامه بالفرع بعد'
                              : p.alertFlag === 'variance_gap'
                              ? `فرق استلام (${p.variancePickedVsReceived} طرد)`
                              : p.alertFlag === 'small_pickup_fee_risk'
                              ? `عدد قليل (< ${(zoneRates.minFreePickupShipments ?? 3)} شحنات${p.chargedPickupFee ? ` · خُصم ${formatEgp(p.chargedPickupFee)}` : ''})`
                              : p.alertFlag === 'canceled'
                              ? 'طلب ملغي'
                              : 'مستلم ومطابق'}
                          </div>
                          <div>{p.reasonSummary}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: BOSTA CREDITS WALLET */}
        {activeTab === 'bosta_credits' && auditResult.bostaCreditsSummary.hasCreditsSheet && (
          <div className="space-y-3">
            <div className="px-4 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/50">
                <div className="flex items-center justify-between gap-1 text-indigo-700 dark:text-indigo-300 text-[11px]">
                  <span>الرصيد المتاح بالـ Credits</span>
                  {auditResult.bostaCreditsSummary.walletIntegrityStatus === 'verified' && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                      متسلسل 100%
                    </span>
                  )}
                </div>
                <div className="font-mono tabular-nums font-black text-base text-indigo-700 dark:text-indigo-300 mt-0.5">
                  {auditResult.bostaCreditsSummary.currentCreditsBalance !== null
                    ? formatEgp(auditResult.bostaCreditsSummary.currentCreditsBalance)
                    : '-'}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/50">
                <div className="text-emerald-700 dark:text-emerald-300 text-[11px]">إجمالي قسائم النقاط (Vouchers)</div>
                <div className="font-mono tabular-nums font-black text-base text-emerald-600 dark:text-emerald-400 mt-0.5">
                  +{formatEgp(auditResult.bostaCreditsSummary.totalAddedCredits)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {auditResult.bostaCreditsSummary.entries.filter(e => e.amount > 0).length} قسيمة تعويض نقاط
                </div>
              </div>

              <div className="p-3 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-800/70">
                <div className="text-emerald-800 dark:text-emerald-200 text-[11px]">طابقت شحنات (حالية + سابقة)</div>
                <div className="font-mono tabular-nums font-black text-base text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {formatEgp(
                    auditResult.bostaCreditsSummary.matchedVoucherAmount +
                      auditResult.bostaCreditsSummary.earlierCycleMatchedAmount
                  )}
                </div>
                <div className="text-[10px] text-emerald-700 dark:text-emerald-300 mt-0.5 font-mono tabular-nums">
                  {auditResult.bostaCreditsSummary.matchedVoucherCount} دورة حالية ·{' '}
                  {auditResult.bostaCreditsSummary.earlierCycleMatchedCount} دورة سابقة
                </div>
              </div>

              <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60">
                <div className="text-amber-800 dark:text-amber-300 text-[11px]">قسائم غير مربوطة ببوليصة</div>
                <div className="font-mono tabular-nums font-black text-base text-amber-600 dark:text-amber-400 mt-0.5">
                  {formatEgp(auditResult.bostaCreditsSummary.surplusUnmatchedVoucherAmount)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {auditResult.bostaCreditsSummary.surplusUnmatchedVoucherCount} قسيمة تحتاج لصق/ربط أو شيت أقدم
                </div>
              </div>

              <div
                className={`p-3 rounded-lg border ${
                  auditResult.bostaCreditsSummary.uncompensatedRateSizeAnomaliesCount > 0
                    ? 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800/70'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60'
                }`}
              >
                <div className="text-slate-600 dark:text-slate-300 text-[11px]">فروقات شحن/مقاس لم تُعوض</div>
                <div
                  className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                    auditResult.bostaCreditsSummary.uncompensatedRateSizeAnomaliesCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {auditResult.bostaCreditsSummary.uncompensatedRateSizeAnomaliesCount > 0
                    ? `+${formatEgp(auditResult.bostaCreditsSummary.uncompensatedRateSizeAnomaliesAmount)}`
                    : '0 ج.م (مُغطى)'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {auditResult.bostaCreditsSummary.uncompensatedRateSizeAnomaliesCount} شحنة مستحقة المطالبة
                </div>
              </div>

              <div className="p-3 rounded-lg bg-rose-50/60 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900/50">
                <div className="text-rose-700 dark:text-rose-300 text-[11px]">المسحوب من النقاط (شحن وتغليف)</div>
                <div className="font-mono tabular-nums font-black text-base text-rose-600 dark:text-rose-400 mt-0.5">
                  -{formatEgp(auditResult.bostaCreditsSummary.totalSpentCredits)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  نُزل بالمحفظة كتعويض: +{formatEgp(auditResult.transactionsSummary.totalCompensations)}
                </div>
              </div>
            </div>

            {/* Smart Paste Bar for Bosta Points Wallet UI ("Customer Care Vouchers" missing CSV tracking_number) */}
            <div className="mx-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-black text-slate-800 dark:text-slate-100">
                    كيف نربط قسائم محفظة النقاط حتى لو CSV بوسطة ساب خانة البوليصة فاضية؟
                  </div>
                  <p className="text-[11px] leading-relaxed mt-0.5">
                    انسخ جدول «قائمة المعاملات» من صفحة نقاط بوسطة والصقه هنا دفعة واحدة (مثال: رقم المعاملة + رقم البوليصة الأزرق) لربط القسائم بشيت <strong>Cash Cycles</strong> وشيت <strong>Deliveries</strong> للأشهر السابقة، بينما باقي التعويضات التي نزلت كاش تظهر في{' '}
                    <button
                      type="button"
                      onClick={() => setActiveTab('compensations')}
                      className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      مركز التعويضات الموحّد (المحفظة النقدية)
                    </button>
                    .
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {Object.keys(manualCreditTrackingMap).length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualCreditTrackingMap({});
                        notify('تم مسح ربط البوالص اليدوي لمحفظة النقاط.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] font-bold hover:bg-amber-100 transition-colors cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>مسح الربط ({Object.keys(manualCreditTrackingMap).length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCreditsPasteBox(v => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    <Clipboard className="w-3.5 h-3.5" />
                    <span>{showCreditsPasteBox ? 'إغلاق صندوق اللصق' : 'لصق ذكي من صفحة نقاط بوسطة'}</span>
                  </button>
                </div>
              </div>

              {showCreditsPasteBox && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                  <textarea
                    value={creditsPasteText}
                    onChange={e => setCreditsPasteText(e.target.value)}
                    rows={4}
                    dir="auto"
                    placeholder="حدد صفوف قائمة المعاملات من صفحة نقاط بوسطة (Ctrl+C) والصقها هنا (Ctrl+V)، أو الصق كل سطر بصيغة: 2038811 -> 8500877172"
                    className="w-full p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold">
                      {parsedCreditsPastePreview.length > 0 ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                          تم التقاط {parsedCreditsPastePreview.length} قسيمة ↔ بوليصة (
                          {parsedCreditsPastePreview
                            .slice(0, 3)
                            .map(p => `${p.transactionId}→${p.trackingNumber}`)
                            .join(' · ')}
                          {parsedCreditsPastePreview.length > 3 ? ' ...' : ''})
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          في انتظار لصق النص لاستخراج أرقام المعاملات والبوالص تلقائياً...
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCreditsPasteText('');
                          setShowCreditsPasteBox(false);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        disabled={parsedCreditsPastePreview.length === 0}
                        onClick={() => {
                          const next = { ...manualCreditTrackingMap };
                          parsedCreditsPastePreview.forEach(p => {
                            next[p.transactionId] = p.trackingNumber;
                          });
                          setManualCreditTrackingMap(next);
                          setCreditsPasteText('');
                          setShowCreditsPasteBox(false);
                          notify(`تم ربط ${parsedCreditsPastePreview.length} قسيمة نقاط بأرقام البوالص بنجاح.`);
                        }}
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        تطبيق وربط ({parsedCreditsPastePreview.length})
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              {filteredBostaCredits.length === 0 ? (
                <div className="py-12 px-4 text-center text-slate-500 text-xs">
                  لا توجد حركات رصيد مطابقة للبحث الحالي.
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">معرف الحركة (transaction_id)</th>
                      <th className="py-3 px-3 font-bold">التاريخ</th>
                      <th className="py-3 px-3 font-bold">البيان والبصمة السعرية المكتشفة</th>
                      <th className="py-3 px-3 font-bold">الشحنة المقابلة وحالة المطابقة</th>
                      <th className="py-3 px-3 font-bold text-left">القيمة</th>
                      <th className="py-3 px-4 font-bold text-left">الرصيد بعد الحركة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredBostaCredits.map(cr => {
                      const isPos = cr.amount > 0;
                      const isNeg = cr.amount < 0;
                      const isEditing = editingCreditTxId === cr.transactionId;
                      return (
                        <tr key={cr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                            {cr.transactionId}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {cr.date || '-'}
                          </td>
                          <td className="py-3 px-3 max-w-[320px]">
                            <div className="font-bold text-slate-800 dark:text-slate-100">
                              {cr.categoryAr}
                            </div>
                            {cr.inferredReasonAr && (
                              <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                                {cr.inferredReasonAr}
                              </div>
                            )}
                            <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                              {cr.category}
                              {cr.subCategory ? ` · ${cr.subCategory}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editingCreditTrackingInput}
                                  onChange={e => setEditingCreditTrackingInput(e.target.value)}
                                  placeholder="رقم البوليصة (مثال: 8500877172)"
                                  className="w-40 px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-900 border border-indigo-400 rounded-md focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const cleanTrk = normalizeDigitsOnlyText(editingCreditTrackingInput).replace(/[^\dA-Za-z-]/g, '');
                                    if (!cleanTrk) return;
                                    setManualCreditTrackingMap(prev => ({
                                      ...prev,
                                      [cr.transactionId]: cleanTrk
                                    }));
                                    setEditingCreditTxId(null);
                                    setEditingCreditTrackingInput('');
                                    notify(`تم ربط القسيمة ${cr.transactionId} بالبوليصة ${cleanTrk}.`);
                                  }}
                                  className="px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  حفظ
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCreditTxId(null);
                                    setEditingCreditTrackingInput('');
                                  }}
                                  className="px-1.5 py-1 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-bold cursor-pointer"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : cr.matchStatus === 'matched_by_tracking' ||
                              cr.matchStatus === 'matched_by_fingerprint' ||
                              cr.matchStatus === 'matched_in_deliveries_earlier_cycle' ? (
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSearchQuery(cr.matchedAnomalyTrackingKey || '');
                                      setActiveTab(
                                        cr.matchStatus === 'matched_in_deliveries_earlier_cycle'
                                          ? 'matched'
                                          : 'fee_anomalies'
                                      );
                                    }}
                                    className="font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                                    title="البحث بهذه البوليصة"
                                  >
                                    بوليصة #{cr.matchedAnomalyTrackingKey}
                                  </button>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      cr.matchStatus === 'matched_in_deliveries_earlier_cycle'
                                        ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                                        : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                    }`}
                                  >
                                    {cr.matchStatus === 'matched_in_deliveries_earlier_cycle'
                                      ? 'شيت الشحنات · دورة سابقة'
                                      : cr.matchStatus === 'matched_by_tracking'
                                      ? 'مطابقة بالبوليصة'
                                      : 'مطابقة بالبصمة السعرية'}
                                  </span>
                                  {cr.manualBoundTracking && (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                                      يدوي/ذكي
                                    </span>
                                  )}
                                  {isPos && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingCreditTxId(cr.transactionId);
                                        setEditingCreditTrackingInput(cr.matchedAnomalyTrackingKey || cr.trackingNumber || '');
                                      }}
                                      className="text-slate-400 hover:text-indigo-600 cursor-pointer"
                                      title="تعديل رقم البوليصة"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                  {cr.manualBoundTracking && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setManualCreditTrackingMap(prev => {
                                          const next = { ...prev };
                                          delete next[cr.transactionId];
                                          return next;
                                        });
                                      }}
                                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                      title="فك الربط اليدوي"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                                {(cr.matchedAnomalyCustomerName || cr.matchedAnomalyZone || cr.matchedAnomalyState) && (
                                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                    {cr.matchedAnomalyCustomerName || '-'}
                                    {cr.matchedAnomalyZone ? ` · ${cr.matchedAnomalyZone}` : ''}
                                    {cr.matchedAnomalySize ? ` (${cr.matchedAnomalySize})` : ''}
                                    {cr.matchedAnomalyState ? ` · ${cr.matchedAnomalyState}` : ''}
                                    {cr.matchedAnomalyDate ? ` · ${cr.matchedAnomalyDate}` : ''}
                                  </div>
                                )}
                                {cr.matchedAnomalyProduct && (
                                  <div className="mt-1 min-w-[200px] max-w-[340px]">
                                    {renderFullProductLines(cr.matchedAnomalyProduct)}
                                  </div>
                                )}
                              </div>
                            ) : cr.matchStatus === 'ambiguous_pool_needs_binding' ? (
                              (() => {
                                const alreadyBoundSet = new Set(Object.values(manualCreditTrackingMap));
                                const availableCandidates = (cr.candidateTrackingKeys || []).filter(
                                  k => !alreadyBoundSet.has(k)
                                );
                                return (
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="inline-block px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                        الـ CSV بدون بوليصة — تحتاج ربط/لصق لتأكيد أي شحنة
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setShowCreditsPasteBox(true)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold transition-colors cursor-pointer"
                                      >
                                        <Clipboard className="w-3 h-3" />
                                        <span>لصق جدول النقاط</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingCreditTxId(cr.transactionId);
                                          setEditingCreditTrackingInput('');
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold hover:bg-indigo-100 cursor-pointer"
                                      >
                                        <Link2 className="w-3 h-3" />
                                        <span>ربط ببوليصة</span>
                                      </button>
                                    </div>
                                    {availableCandidates.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                        <span className="text-slate-500">
                                          مُغطاة مالياً ضمن مجموعة — بوالص متوقعة بنفس القيمة:
                                        </span>
                                        {availableCandidates.map(candKey => (
                                          <button
                                            key={candKey}
                                            type="button"
                                            onClick={() => {
                                              setManualCreditTrackingMap(prev => ({
                                                ...prev,
                                                [cr.transactionId]: candKey
                                              }));
                                              notify(`تم ربط القسيمة ${cr.transactionId} بالبوليصة #${candKey}.`);
                                            }}
                                            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 font-mono tabular-nums font-bold border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                                            title="اضغط لربط هذه القسيمة بهذه البوليصة"
                                          >
                                            #{candKey}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()
                            ) : cr.matchStatus === 'surplus_unmatched_voucher' ? (
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="inline-block px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                    {cr.trackingNumber
                                      ? `مرتبطة ببوليصة #${cr.trackingNumber} (شيت دورة أقدم غير مرفوع)`
                                      : 'قسيمة تعويض إضافية / تخص دورة سابقة'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCreditTxId(cr.transactionId);
                                      setEditingCreditTrackingInput(cr.trackingNumber || '');
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold hover:bg-indigo-100 cursor-pointer"
                                  >
                                    <Link2 className="w-3 h-3" />
                                    <span>{cr.trackingNumber ? 'تعديل البوليصة' : 'ربط ببوليصة'}</span>
                                  </button>
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  الصق من صفحة النقاط أو ارفع شيت Cash Cycles الأقدم لربطها بالعميل تلقائياً
                                </div>
                              </div>
                            ) : (
                              <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {cr.trackingNumber ? `بوليصة تغليف #${cr.trackingNumber}` : '-'}
                              </div>
                            )}
                          </td>
                          <td
                            className={`py-3 px-3 text-left font-mono tabular-nums font-black whitespace-nowrap ${
                              isPos
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : isNeg
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {isPos ? `+${formatEgp(cr.amount)}` : formatEgp(cr.amount)}
                          </td>
                          <td className="py-3 px-4 text-left font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {cr.balance !== null ? formatEgp(cr.balance) : '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: OVERDUE IN TRANSIT */}
        {activeTab === 'overdue' && matchWithStoreOrders && (
          <div className="space-y-3">
            {filteredOverdue.length > 0 && (
              <div className="px-4 pt-3 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  الشحنات المتأخرة عن مهلة {graceDays} أيام
                </span>
                <button
                  type="button"
                  disabled={isLiveChecking}
                  onClick={() =>
                    handleRunLiveTrackingCheck(
                      filteredOverdue.map(item => ({
                        trackingKey: item.trackingDisplay,
                        carrierHint: item.order.shippingCompany || 'بوسطة'
                      }))
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLiveChecking ? 'animate-spin' : ''}`} />
                  <span>
                    {isLiveChecking && liveCheckProgress
                      ? `فحص حي (${liveCheckProgress.done}/${liveCheckProgress.total})...`
                      : 'تحديث الحالة الحية من API'}
                  </span>
                </button>
              </div>
            )}
            <div className="overflow-x-auto">
              {filteredOverdue.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <Truck className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    لا توجد شحنات في الطريق متجاوزة لمهلة {graceDays} أيام.
                  </p>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-bold">الأوردر والبوليصة</th>
                      <th className="py-3 px-3 font-bold">العميل</th>
                      <th className="py-3 px-3 font-bold">شركة الشحن والحالة</th>
                      <th className="py-3 px-3 font-bold">مدة التوقف</th>
                      <th className="py-3 px-3 font-bold text-left">صافي متوقع</th>
                      <th className="py-3 px-4 font-bold">التنبيه</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredOverdue.map(item => {
                      const liveRes =
                        liveTrackingMap[(item.trackingDisplay || '').trim().toUpperCase()];
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 whitespace-nowrap">
                            {renderOrderTrigger(item.order, `#${item.order.orderNumber}`)}
                            <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                              {item.trackingDisplay}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-800 dark:text-slate-100">
                              {item.order.customerName}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-500">
                              {item.order.customerPhone}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-semibold">{item.order.shippingCompany || 'غير محدد'}</div>
                            <div className="text-[11px] text-slate-500">{item.order.status}</div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400">
                            {item.daysElapsed} يوم
                          </td>
                          <td className="py-3 px-3 text-left font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                            {formatEgp(item.expectation.expectedNetPayout)}
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400">
                            <div>{item.reasonSummary}</div>
                            {liveRes && (
                              <div
                                className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold text-[10px] ${
                                  liveRes.bucket === 'delivered'
                                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                    : liveRes.success
                                    ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                                    : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                <span>
                                  حي ({liveRes.carrier}): {liveRes.arabicLabel}
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: MATCHED READY FOR SETTLEMENT */}
        {activeTab === 'matched' && (
          <div className="overflow-x-auto">
            {uploadedFiles.length === 0 ? (
              <div className="py-16 px-4 text-center text-slate-500 text-xs">
                ارفع ملف إكسيل واحد أو أكثر لعرض البوالص المطابقة المثبت تحويلها.
              </div>
            ) : filteredMatched.length === 0 ? (
              <div className="py-16 px-4 text-center text-slate-500 text-xs">
                لا توجد صفوف مثبت تحويلها ومطابقة تماماً حالياً. راجع تبويب «متحصل ولم يُحوّل» أو «عجز وفروقات الشيت».
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    {allowBatchSettlement && matchWithStoreOrders && (
                      <th className="py-3 px-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={
                            filteredMatched.length > 0 &&
                            filteredMatched.every(r => selectedRowIds.has(r.id))
                          }
                          onChange={() => toggleSelectAllInTab(filteredMatched)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                      </th>
                    )}
                    <th className="py-3 px-3 font-bold">البوليصة والأوردر</th>
                    <th className="py-3 px-3 font-bold">Cash-out ID / الدفع</th>
                    <th className="py-3 px-3 font-bold text-left">إجمالي الشيت</th>
                    <th className="py-3 px-3 font-bold text-left">صافي المحوّل</th>
                    <th className="py-3 px-3 font-bold text-left">صافي الطلب</th>
                    <th className="py-3 px-4 font-bold">النتيجة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredMatched.map(row => {
                    const checked = selectedRowIds.has(row.id);
                    return (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          checked ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''
                        }`}
                      >
                        {allowBatchSettlement && matchWithStoreOrders && (
                          <td className="py-3 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRowSelection(row.id)}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                          </td>
                        )}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono tabular-nums font-bold flex items-center gap-1.5">
                            <span>{row.trackingKey}</span>
                            {renderShipmentTypeChip(row)}
                          </div>
                          {row.matchedOrder ? (
                            renderOrderTrigger(
                              row.matchedOrder,
                              `#${row.matchedOrder.orderNumber} · ${row.matchedOrder.customerName}`,
                              'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block mt-0.5 text-right cursor-pointer'
                            )
                          ) : (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {row.customerName || '-'}
                              {row.brandName ? ` · ${row.brandName}` : ''}
                              {row.dropoffCity ? ` · ${row.dropoffCity}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          <div>{row.sheetCashoutId || '-'}</div>
                          <div className="text-[11px] text-emerald-600">
                            {row.sheetPaymentStatus || 'مطابق'}
                            {row.sheetDate ? ` · ${row.sheetDate}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatEgp(row.sheetGrossAmount)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {formatEgp(row.sheetNetPayout)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          <div>
                            {formatEgp(
                              row.expectation?.expectedNetPayout ??
                                row.sheetGrossAmount - row.sheetFeesAmount
                            )}
                          </div>
                          {(row.expectation?.prepaidShippingPointsUsed || 0) > 0 && (
                            <div className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                              بنك: {formatEgp(row.expectation!.expectedCarrierBankNet)} · مقدم: {formatEgp(row.expectation!.prepaidShippingPointsUsed)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-emerald-700 dark:text-emerald-300">
                          {row.reasonSummary}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB: DUPLICATES */}
        {activeTab === 'duplicate' && (
          <div className="overflow-x-auto">
            {filteredDuplicates.length === 0 ? (
              <div className="py-16 px-4 text-center text-slate-500 text-xs">
                لا توجد بوالص مكررة أو محصّلة مسبقاً في الشيتات المرفوعة.
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-bold">البوليصة والأوردر</th>
                    <th className="py-3 px-3 font-bold">الشيت</th>
                    <th className="py-3 px-3 font-bold text-left">صافي الشيت</th>
                    <th className="py-3 px-4 font-bold">سبب الحظر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDuplicates.map(row => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-bold flex items-center gap-1.5">
                          <span>{row.trackingKey}</span>
                          {renderShipmentTypeChip(row)}
                        </div>
                        {row.matchedOrder &&
                          renderOrderTrigger(
                            row.matchedOrder,
                            `#${row.matchedOrder.orderNumber} · ${row.matchedOrder.customerName}`,
                            'font-mono tabular-nums text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block mt-0.5 text-right cursor-pointer'
                          )}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-500">
                        {row.fileName} (صف {row.rowIndex})
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums font-bold whitespace-nowrap">
                        {formatEgp(row.sheetNetPayout)}
                      </td>
                      <td className="py-3 px-4 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        {row.reasonSummary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB: NOT FOUND */}
        {activeTab === 'not_found' && (
          <div className="overflow-x-auto">
            {filteredNotFound.length === 0 ? (
              <div className="py-16 px-4 text-center text-slate-500 text-xs">
                كل صفوف الشيتات المرفوعة مطابقة.
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-bold">رقم البوليصة / المرجع بالشيت</th>
                    <th className="py-3 px-3 font-bold">الهاتف بالشيت</th>
                    <th className="py-3 px-3 font-bold">الشيت</th>
                    <th className="py-3 px-3 font-bold">حالة الشيت</th>
                    <th className="py-3 px-3 font-bold text-left">صافي الشيت</th>
                    <th className="py-3 px-4 font-bold">ملاحظة</th>
                    {matchWithStoreOrders && <th className="py-3 px-4 font-bold">مطابقة يدوية</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredNotFound.map(row => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono tabular-nums font-bold whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{row.trackingKey}</span>
                          {renderShipmentTypeChip(row)}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-500">
                        {row.phoneRaw || '-'}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-500">
                        {row.fileName} (صف {row.rowIndex})
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {row.sheetStatus || '-'}
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums font-bold whitespace-nowrap">
                        {formatEgp(row.sheetNetPayout)}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{row.reasonSummary}</span>
                        </div>
                      </td>
                      {matchWithStoreOrders && (
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setManualLinkRow(row);
                              setManualOrderSearch(row.phoneRaw || row.businessRefKey || '');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>ربط يدوي بأوردر</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB: BATCHES ARCHIVE */}
        {activeTab === 'batches' && allowBatchSettlement && (
          <div className="overflow-x-auto">
            {savedBatches.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <Archive className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  لا توجد دفعات تحصيل معتمدة في الأرشيف بعد.
                </p>
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 font-bold">رقم الدفعة والتاريخ</th>
                    <th className="py-3 px-3 font-bold">الشركة والملفات</th>
                    <th className="py-3 px-3 font-bold text-center">عدد الأوردرات</th>
                    <th className="py-3 px-3 font-bold text-left">صافي الشيت المورد</th>
                    <th className="py-3 px-3 font-bold text-left">صافي المتجر</th>
                    <th className="py-3 px-3 font-bold text-left">فرق الدفعة</th>
                    <th className="py-3 px-4 font-bold">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {savedBatches.map(batch => (
                    <tr key={batch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                          {batch.batchNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {formatDateShort(batch.createdAt)} · {batch.createdBy}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-700 dark:text-slate-200">
                          {batch.carrierName}
                        </div>
                        <div className="text-[11px] text-slate-500 max-w-[220px] truncate">
                          {batch.fileNames.join('، ') || '-'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums font-bold">
                        {batch.settledOrderIds.length.toLocaleString('en-US')}
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {formatEgp(batch.totalSheetNetAmount)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatEgp(batch.totalExpectedNetAmount)}
                      </td>
                      <td
                        className={`py-3 px-3 text-left font-mono tabular-nums font-bold whitespace-nowrap ${
                          batch.totalDiscrepancyAmount < 0
                            ? 'text-rose-600'
                            : batch.totalDiscrepancyAmount > 0
                            ? 'text-amber-600'
                            : 'text-slate-500'
                        }`}
                      >
                        {batch.totalDiscrepancyAmount === 0
                          ? '0 ج.م'
                          : batch.totalDiscrepancyAmount > 0
                          ? `+${formatEgp(batch.totalDiscrepancyAmount)}`
                          : formatEgp(batch.totalDiscrepancyAmount)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {onReverseBatch && (
                          <button
                            type="button"
                            onClick={() => setBatchToReverse(batch)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-bold text-[11px] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>عكس الدفعة</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        </div>
      </div>
        </>
      )}

      {/* Modal 1: Approve & Settle Batch */}
      {showSettleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-lg w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>اعتماد وتحصيل دفعة COD</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  سيتم تحديث حالة الأوردرات المحددة في الطلبات إلى «تم التحصيل» وحفظها في أرشيف الدفعات لمنع تكرار صرفها.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettleModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center">
              <div>
                <div className="text-[11px] text-slate-500">الأوردرات المحددة</div>
                <div className="text-base font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {selectedSummary.count}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">صافي التوريد الفعلي</div>
                <div className="text-base font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {formatEgp(selectedSummary.totalSheetNet)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">صافي فرق المطابقة</div>
                <div
                  className={`text-base font-black font-mono tabular-nums mt-0.5 ${
                    selectedSummary.totalDiscrepancy < 0
                      ? 'text-rose-600'
                      : selectedSummary.totalDiscrepancy > 0
                      ? 'text-amber-600'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {selectedSummary.totalDiscrepancy > 0
                    ? `+${formatEgp(selectedSummary.totalDiscrepancy)}`
                    : formatEgp(selectedSummary.totalDiscrepancy)}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  رقم مرجع الدفعة / كود التحويل (Cashout / Batch ID)
                </label>
                <input
                  type="text"
                  value={batchNumberInput}
                  onChange={e => setBatchNumberInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                  <Landmark className="w-3.5 h-3.5 text-emerald-600" />
                  <span>إيداع صافي التحصيل تلقائياً في الخزينة / البنك</span>
                </label>
                <select
                  value={selectedTreasuryId}
                  onChange={e => setSelectedTreasuryId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">بدون إيداع خزينة — تصفية أوردرات فقط</option>
                  {treasuryAccounts.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} (الرصيد الحالي: {formatEgp(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات محاسبية (اختياري)
                </label>
                <input
                  type="text"
                  value={batchNotes}
                  onChange={e => setBatchNotes(e.target.value)}
                  placeholder="مثال: دفعة بوسطة MONCOD16NOV26"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowSettleModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isSettling}
                onClick={handleConfirmSettlement}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>تأكيد الاعتماد والتحصيل</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Confirm Batch Reversal */}
      {batchToReverse && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  تأكيد عكس الدفعة {batchToReverse.batchNumber}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  سيتم إرجاع {batchToReverse.settledOrderIds.length} أوردر إلى حالة «تم التوصيل» وعكس حركة إيداع الخزينة بقيمة{' '}
                  <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
                    {formatEgp(batchToReverse.totalSheetNetAmount)}
                  </span>
                  .
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setBatchToReverse(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={handleConfirmReverseBatch}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                نعم، عكس الدفعة الآن
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal 3: Manual Link Sheet Row to Store Order */}
      {manualLinkRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Link2 className="w-5 h-5 text-indigo-600" />
                  <span>مطابقة يدوية — ربط صف الشيت بأوردر بالنظام</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                  البوليصة: {manualLinkRow.trackingKey} · صافي الشيت: {formatEgp(manualLinkRow.sheetNetPayout)}
                  {manualLinkRow.phoneRaw ? ` · هاتف: ${manualLinkRow.phoneRaw}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualLinkRow(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={manualOrderSearch}
                onChange={e => setManualOrderSearch(e.target.value)}
                placeholder="ابحث برقم الأوردر، اسم العميل، الهاتف، أو البوليصة..."
                className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="overflow-y-auto flex-1 divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
              {manualCandidateOrders.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  لا توجد أوردرات مطابقة لكلمة البحث.
                </div>
              ) : (
                manualCandidateOrders.map(order => {
                  const totalCod =
                    Number(order.totalPrice) > 0
                      ? Number(order.totalPrice)
                      : Number(order.productPrice || 0) +
                        Number(order.shippingFee || 0) +
                        Number(order.tax || 0) -
                        Number(order.discount || 0);
                  return (
                    <div
                      key={order.id}
                      className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
                          <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                            #{order.orderNumber}
                          </span>
                          <span className="truncate">{order.customerName}</span>
                          <span className="text-[11px] font-normal text-slate-500">
                            ({order.status})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {order.customerPhone} · تحصيل: {formatEgp(totalCod)}
                          {order.waybillNumber ? ` · بوليصة: ${order.waybillNumber}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setManualMatches(prev => ({ ...prev, [manualLinkRow.id]: order.id }));
                          notify(
                            `تم ربط البوليصة ${manualLinkRow.trackingKey} يدوياً بالأوردر #${order.orderNumber}.`
                          );
                          setManualLinkRow(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        ربط بالأوردر
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Bosta Cash-out Invoice Drawer/Modal */}
      {inspectedCashout && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Receipt className="w-5 h-5 text-indigo-600" />
                  <span>فاتورة السحب النقدي — {inspectedCashout.cashoutId}</span>
                </h2>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  تاريخ الحركة: {inspectedCashout.date || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedCashout(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(inspectedCashout.balanceBeforeCashout !== null || inspectedCashout.balanceAfterCashout !== null) && (
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 text-xs">
                <div>
                  <div className="text-slate-500 text-[11px]">الرصيد السابق (قبل التحويل)</div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white mt-0.5">
                    {inspectedCashout.balanceBeforeCashout !== null
                      ? formatEgp(inspectedCashout.balanceBeforeCashout)
                      : '-'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 text-[11px]">الرصيد الحالي (بعد التحويل)</div>
                  <div
                    className={`font-mono tabular-nums font-black mt-0.5 ${
                      (inspectedCashout.balanceAfterCashout ?? 0) < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {inspectedCashout.balanceAfterCashout !== null
                      ? formatEgp(inspectedCashout.balanceAfterCashout)
                      : '-'}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <div>
                  <div className="font-bold text-slate-800 dark:text-slate-100">دورات المبالغ المجمعة (COD)</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {inspectedCashout.linkedOrderCount > 0
                      ? `مقابل ${inspectedCashout.linkedOrderCount} شحنة في Cash Cycles (${inspectedCashout.linkedDeliveredCount} مسلّم · ${inspectedCashout.linkedReturnedCount} مرتجع)`
                      : 'ارفع شيت Cash Cycles الخاص بهذه الدفعة لعرض الشحنات'}
                  </div>
                  {inspectedCashout.linkedOrderCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = inspectedCashout;
                        setInspectedCashout(null);
                        openCashoutOrdersModal(target);
                      }}
                      className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <Package className="w-3.5 h-3.5" />
                      <span>عرض قائمة الأوردرات المرتبطة ({inspectedCashout.linkedOrderCount})</span>
                    </button>
                  )}
                </div>
                <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                  {inspectedCashout.linkedOrderCount > 0
                    ? formatEgp(inspectedCashout.linkedGrossTotal)
                    : '-'}
                </div>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <div>
                  <div className="font-bold text-slate-800 dark:text-slate-100">مصاريف بوسطة (شحن + تأمين + ضريبة)</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {inspectedCashout.linkedOrderCount > 0
                      ? `صافي الدورات بعد المصاريف: ${formatEgp(inspectedCashout.linkedNetTotal)}`
                      : 'مشمولة في صافي الدورات بعد رفع Cash Cycles'}
                  </div>
                </div>
                <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                  {inspectedCashout.linkedOrderCount > 0
                    ? `-${formatEgp(inspectedCashout.linkedFeesTotal)}`
                    : '-'}
                </div>
              </div>

              {inspectedCashout.linkedCompensationsTotal !== 0 && (
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/50">
                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-100">تعويض</div>
                    {compensationsByCashoutId.get(inspectedCashout.cashoutId)?.length ? (
                      <div className="mt-1 space-y-0.5">
                        {compensationsByCashoutId.get(inspectedCashout.cashoutId)!.map(c => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setInspectedCashout(null);
                              setInspectedQuickRef({
                                mode: 'waybill',
                                trackingCode: c.orderId,
                                cashoutId: inspectedCashout.cashoutId
                              });
                            }}
                            className="text-[11px] font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 hover:underline block cursor-pointer text-right"
                          >
                            بوليصة {c.orderId} ({c.customerName || c.orderType})
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500 mt-0.5">مقابل شحنات تمت مراجعتها</div>
                    )}
                  </div>
                  <div className="font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400">
                    +{formatEgp(inspectedCashout.linkedCompensationsTotal)}
                  </div>
                </div>
              )}

              {inspectedCashout.transferFees !== 0 && (
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                  <div className="font-bold text-slate-800 dark:text-slate-100">رسوم التحويل البنكي</div>
                  <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                    -{formatEgp(inspectedCashout.transferFees)}
                  </div>
                </div>
              )}

              {inspectedCashout.linkedPackingTotal !== 0 && (() => {
                const packingItems =
                  inspectedCashout.linkedAdjustmentItems?.filter(i => i.kind === 'packing') || [];
                return (
                  <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-slate-100">طلبات مواد التغليف</div>
                      {packingItems.length > 0 ? (
                        <div className="mt-1 space-y-0.5">
                          {packingItems.map(item => {
                            const refCode = item.orderRef || item.transactionId;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setInspectedCashout(null);
                                  setInspectedQuickRef({
                                    mode: 'tx_adjustment',
                                    item,
                                    cashoutId: inspectedCashout.cashoutId
                                  });
                                }}
                                className="text-[11px] font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 hover:underline block cursor-pointer text-right"
                              >
                                طلب تغليف #{refCode}
                                {item.date ? ` · ${item.date}` : ''} ({formatEgp(item.amount)})
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 mt-0.5">مقابل خامات تغليف</div>
                      )}
                    </div>
                    <div
                      className={`font-mono tabular-nums font-black shrink-0 ${
                        inspectedCashout.linkedPackingTotal < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {inspectedCashout.linkedPackingTotal > 0 ? '+' : ''}
                      {formatEgp(inspectedCashout.linkedPackingTotal)}
                    </div>
                  </div>
                );
              })()}

              {inspectedCashout.linkedPickupTotal !== 0 && (() => {
                const pickupItems =
                  inspectedCashout.linkedAdjustmentItems?.filter(i => i.kind === 'pickup') || [];
                return (
                  <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-slate-100">رسوم البيك أب</div>
                      {pickupItems.length > 0 && (
                        <div className="mt-1 space-y-0.5">
                          {pickupItems.map(item => {
                            const refCode = item.orderRef || item.transactionId;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setInspectedCashout(null);
                                  setInspectedQuickRef({
                                    mode: 'tx_adjustment',
                                    item,
                                    cashoutId: inspectedCashout.cashoutId
                                  });
                                }}
                                className="text-[11px] font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 hover:underline block cursor-pointer text-right"
                              >
                                طلب بيك أب #{refCode}
                                {item.date ? ` · ${item.date}` : ''} ({formatEgp(item.amount)})
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400 shrink-0">
                      {formatEgp(inspectedCashout.linkedPickupTotal)}
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const modalConfirmKey =
                  inspectedCashout.cashoutId && inspectedCashout.cashoutId !== '-'
                    ? inspectedCashout.cashoutId
                    : inspectedCashout.id;
                const modalConfirmed = bankConfirmedCashouts[modalConfirmKey];
                const modalForensic = auditResult.cashoutForensicSummary.cashoutAudits.find(
                  a => a.cashoutId === modalConfirmKey
                );
                const hasBankProof = Boolean(
                  modalConfirmed ||
                    modalForensic?.bankMatchedFileName ||
                    modalForensic?.bankMatchedRef ||
                    modalForensic?.bankMatchStatus === 'bank_matched_exact' ||
                    modalForensic?.bankMatchStatus === 'bank_short_deposit' ||
                    modalForensic?.bankMatchStatus === 'bank_rejected_advice'
                );
                const isVerifiedBank = Boolean(
                  modalConfirmed ||
                    (modalForensic?.bankMatchStatus === 'bank_matched_exact' &&
                      !modalForensic?.bankIbanMismatch)
                );

                return (
                  <>
                    <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 dark:text-white">إثبات التحويل البنكي</div>
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5 font-mono tabular-nums">
                            {inspectedCashout.linkedOrderCount > 0
                              ? Math.abs(inspectedCashout.bankVariance) <= 1
                                ? `مطابق 100% للبنك (فرق ${formatEgp(inspectedCashout.bankVariance)})`
                                : `فرق بنكي: ${formatEgp(inspectedCashout.bankVariance)}`
                              : `التحويل من حساب بوسطة بتاريخ ${inspectedCashout.date || '-'}`}
                          </div>
                        </div>
                        <div className="font-mono tabular-nums font-black text-base text-emerald-600 dark:text-emerald-400 shrink-0">
                          {formatEgp(inspectedCashout.cashoutAmount)}
                        </div>
                      </div>

                      {hasBankProof && (
                        <div className="pt-2.5 border-t border-emerald-200/70 dark:border-emerald-800/50 flex flex-wrap items-center justify-between gap-2">
                          <div className="text-[11px] text-emerald-800 dark:text-emerald-200 min-w-0 space-y-0.5">
                            {modalForensic?.bankMatchedFileName && (
                              <div className="font-bold truncate" title={modalForensic.bankMatchedFileName}>
                                الملف: {modalForensic.bankMatchedFileName}
                                {modalForensic.bankMatchedPageNumber
                                  ? ` (ص ${modalForensic.bankMatchedPageNumber})`
                                  : ''}
                              </div>
                            )}
                            {(modalForensic?.bankMatchedRef || modalConfirmed?.transactionId || modalForensic?.bankCreditorBank) && (
                              <div className="text-[10px] font-mono tabular-nums text-emerald-700/90 dark:text-emerald-300/80 truncate">
                                {modalForensic?.bankMatchedRef || modalConfirmed?.transactionId
                                  ? `مرجع: ${modalForensic?.bankMatchedRef || modalConfirmed?.transactionId}`
                                  : ''}
                                {modalForensic?.bankCreditorBank
                                  ? ` · ${modalForensic.bankCreditorBank}`
                                  : ''}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              openBankAttachmentPreview({
                                cashoutId: modalConfirmKey,
                                forensic: modalForensic
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                            <span>عرض الفاتورة المرفقة</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        {isVerifiedBank ? (
                          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>
                              تم التحقق تلقائياً من وصول المبلغ للبنك
                              {modalConfirmed?.confirmedAt
                                ? ` (${formatDateShort(modalConfirmed.confirmedAt)})`
                                : ''}
                              {modalConfirmed?.treasuryTxId ? ' · مرحّل للخزينة ✓' : ''}
                            </span>
                          </span>
                        ) : modalForensic?.bankMatchStatus === 'bank_rejected_advice' ? (
                          <span className="text-rose-600 dark:text-rose-400 font-bold">
                            تحذير: إشعار البنك مرفوض لهذه الدفعة!
                          </span>
                        ) : modalForensic?.bankIbanMismatch ? (
                          <span className="text-amber-700 dark:text-amber-300 font-bold">
                            تحذير: رقم IBAN المستفيد في الإشعار لا يطابق المتجر.
                          </span>
                        ) : modalForensic?.bankMatchStatus === 'bank_missing_deposit' ? (
                          <span className="text-rose-600 dark:text-rose-400 font-bold">
                            لم يظهر هذا الإيداع في كشف البنك المرفوع — راجع التدقيق البنكي.
                          </span>
                        ) : (
                          'بانتظار رفع إثبات البنك (PDF / كشف / صورة إيصال) للتحقق تلقائياً'
                        )}
                      </div>
                      {!isVerifiedBank && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedCashout(null);
                              setShowBankSmsModal(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-100 transition cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                            <span>لصق رابط بوسطة / رسالة بنك</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5 shrink-0" />
                            <span>رفع إثبات البنك للفحص الآلي</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* CASHOUT LINKED ORDERS MODAL (triggered by clicking Bank Transfer Amount) */}
      {inspectedCashoutOrders && (() => {
        const cashoutIdUpper = inspectedCashoutOrders.cashoutId.trim().toUpperCase();
        const allLinkedRows = auditResult.sheetRows.filter(
          r =>
            r.category !== 'duplicate' &&
            (r.sheetCashoutId || '').trim().toUpperCase() === cashoutIdUpper
        );
        const isRowReturned = (r: SheetAuditRow) => {
          const s = (r.sheetStatus || '').toLowerCase();
          if (s.includes('exchanged') || s.includes('تم الاستبدال') || s.includes('تم التبديل')) {
            return false;
          }
          return (
            r.category === 'not_collected_customer' ||
            s.includes('return') ||
            s.includes('cancel') ||
            s.includes('fail') ||
            s.includes('مرتجع') ||
            s.includes('ملغي') ||
            (r.sheetGrossAmount === 0 && r.sheetNetPayout <= 0 && !r.isExchangeShipment)
          );
        };
        const getRowFormulaDelta = (r: SheetAuditRow) =>
          Math.round((r.sheetNetPayout - (r.sheetGrossAmount - r.sheetFeesAmount)) * 100) / 100;
        const deliveredCount = allLinkedRows.filter(r => !isRowReturned(r)).length;
        const returnedCount = allLinkedRows.filter(r => isRowReturned(r)).length;
        const linkedStoreCount = allLinkedRows.filter(r => Boolean(r.matchedOrder)).length;
        const unlinkedStoreCount = allLinkedRows.length - linkedStoreCount;
        const formulaMismatchRows = allLinkedRows.filter(r => Math.abs(getRowFormulaDelta(r)) >= 0.05);
        const formulaMismatchTotal =
          Math.round(formulaMismatchRows.reduce((s, r) => s + getRowFormulaDelta(r), 0) * 100) /
          100;

        const q = cashoutOrdersSearch.trim().toLowerCase();
        const filteredRows = allLinkedRows.filter(r => {
          if (cashoutOrdersFilter === 'delivered' && isRowReturned(r)) return false;
          if (cashoutOrdersFilter === 'returned' && !isRowReturned(r)) return false;
          if (cashoutOrdersFilter === 'linked_store' && !r.matchedOrder) return false;
          if (cashoutOrdersFilter === 'unlinked_store' && r.matchedOrder) return false;
          if (cashoutOrdersFilter === 'formula_mismatch' && Math.abs(getRowFormulaDelta(r)) < 0.05) {
            return false;
          }
          if (!q) return true;
          return (
            r.trackingKey.toLowerCase().includes(q) ||
            (r.businessRefKey || '').toLowerCase().includes(q) ||
            (r.matchedOrder?.orderNumber || '').toLowerCase().includes(q) ||
            (r.matchedOrder?.customerName || r.customerName || '').toLowerCase().includes(q) ||
            (r.matchedOrder?.customerPhone || r.phoneRaw || '').toLowerCase().includes(q) ||
            (r.brandName || '').toLowerCase().includes(q)
          );
        });

        const sumGross = Math.round(
          filteredRows.reduce((s, r) => s + r.sheetGrossAmount, 0) * 100
        ) / 100;
        const sumFees = Math.round(
          filteredRows.reduce((s, r) => s + r.sheetFeesAmount, 0) * 100
        ) / 100;
        const sumNet = Math.round(
          filteredRows.reduce((s, r) => s + r.sheetNetPayout, 0) * 100
        ) / 100;

        const linkedComps = compensationsByCashoutId.get(inspectedCashoutOrders.cashoutId) || [];
        const linkedAdjItems = inspectedCashoutOrders.linkedAdjustmentItems || [];
        const bankMatched = Math.abs(inspectedCashoutOrders.bankVariance) < 0.05;

        const compAdjItems = linkedAdjItems.filter(i => i.kind === 'compensation');
        const packingAdjItems = linkedAdjItems.filter(i => i.kind === 'packing');
        const pickupAdjItems = linkedAdjItems.filter(i => i.kind === 'pickup');
        const compsSheetTotal =
          Math.round(linkedComps.reduce((s, c) => s + (Number(c.compensationAmount) || 0), 0) * 100) /
          100;
        const compensationsDisplayTotal =
          inspectedCashoutOrders.linkedCompensationsTotal !== 0
            ? inspectedCashoutOrders.linkedCompensationsTotal
            : linkedComps.length > 0
            ? compsSheetTotal
            : 0;
        const compensationsCount =
          compAdjItems.length > 0 ? compAdjItems.length : linkedComps.length;
        const packingDisplayTotal = inspectedCashoutOrders.linkedPackingTotal;
        const pickupDisplayTotal = inspectedCashoutOrders.linkedPickupTotal;
        const otherAdjustmentsTotal =
          Math.round(
            (inspectedCashoutOrders.linkedAdjustmentsTotal -
              inspectedCashoutOrders.linkedCompensationsTotal -
              packingDisplayTotal -
              pickupDisplayTotal) *
              100
          ) / 100;
        const uncategorizedAdjRemainder =
          inspectedCashoutOrders.linkedCompensationsTotal === 0 && linkedComps.length > 0
            ? Math.round((otherAdjustmentsTotal - compsSheetTotal) * 100) / 100
            : otherAdjustmentsTotal;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            onClick={() => setInspectedCashoutOrders(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-5xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      <Landmark className="w-4 h-4" />
                      <span>الأوردرات المرتبطة بمبلغ التحويل للبنك</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono tabular-nums text-xs font-black">
                      {inspectedCashoutOrders.cashoutId}
                    </span>
                    {inspectedCashoutOrders.date && (
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {inspectedCashoutOrders.date}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>المحوّل للبنك فعلياً:</span>
                    <span className="font-mono tabular-nums font-black text-base text-emerald-600 dark:text-emerald-400">
                      {formatEgp(inspectedCashoutOrders.cashoutAmount)}
                    </span>
                    {bankMatched ? (
                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        · مطابق 100% للبنك
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        · فرق بنكي {formatEgp(inspectedCashoutOrders.bankVariance)}
                      </span>
                    )}
                    {(() => {
                      const ordersModalConfirm = bankConfirmedCashouts[inspectedCashoutOrders.cashoutId];
                      if (!ordersModalConfirm) return null;
                      return (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>وصل البنك ✓</span>
                          {ordersModalConfirm.treasuryTxId && <span>· خزينة ✓</span>}
                        </span>
                      );
                    })()}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {(() => {
                    const ordersForensic = auditResult.cashoutForensicSummary.cashoutAudits.find(
                      a => a.cashoutId === inspectedCashoutOrders.cashoutId
                    );
                    const hasAttachedProof = Boolean(
                      bankConfirmedCashouts[inspectedCashoutOrders.cashoutId] ||
                        ordersForensic?.bankMatchedFileName ||
                        ordersForensic?.bankMatchedRef
                    );
                    if (!hasAttachedProof) return null;
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          openBankAttachmentPreview({
                            cashoutId: inspectedCashoutOrders.cashoutId,
                            forensic: ordersForensic
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>الفاتورة المرفقة</span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectedCashoutOrders;
                      setInspectedCashoutOrders(null);
                      setInspectedCashout(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>فاتورة التحويل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectedCashoutOrders(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Mini KPI Strip */}
              <div className="px-5 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs shrink-0">
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500">الأوردرات المرتبطة</div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white text-sm mt-0.5">
                    {allLinkedRows.length} أوردر
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {deliveredCount} مسلّم · {returnedCount} مرتجع ({linkedStoreCount} بالمتجر)
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500">إجمالي تحصيل الـ COD</div>
                  <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white text-sm mt-0.5">
                    {formatEgp(inspectedCashoutOrders.linkedGrossTotal)}
                  </div>
                  <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 font-mono tabular-nums">
                    مصاريف بوسطة: -{formatEgp(inspectedCashoutOrders.linkedFeesTotal)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500">صافي الأوردرات (Net)</div>
                  <div className="font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 text-sm mt-0.5">
                    {formatEgp(inspectedCashoutOrders.linkedNetTotal)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    رسوم التحويل: -{formatEgp(inspectedCashoutOrders.transferFees)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500">التعويضات</div>
                  <div
                    className={`font-mono tabular-nums font-black text-sm mt-0.5 ${
                      compensationsDisplayTotal > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : compensationsDisplayTotal < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {compensationsDisplayTotal > 0 ? '+' : ''}
                    {formatEgp(compensationsDisplayTotal)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 truncate font-mono tabular-nums">
                    {compensationsCount > 0
                      ? `${compensationsCount} تعويض مرتبط`
                      : Math.abs(uncategorizedAdjRemainder) >= 0.05
                      ? `تسويات أخرى: ${uncategorizedAdjRemainder > 0 ? '+' : ''}${formatEgp(uncategorizedAdjRemainder)}`
                      : 'لا توجد تعويضات'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500">التغليف</div>
                  <div
                    className={`font-mono tabular-nums font-black text-sm mt-0.5 ${
                      packingDisplayTotal < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : packingDisplayTotal > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {packingDisplayTotal > 0 ? '+' : ''}
                    {formatEgp(packingDisplayTotal)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 truncate font-mono tabular-nums">
                    {packingAdjItems.length > 0
                      ? `${packingAdjItems.length} حركة تغليف مرتبطة`
                      : packingDisplayTotal !== 0
                      ? 'مقابل خامات تغليف'
                      : 'لا توجد رسوم تغليف'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500">البيك أب</div>
                  <div
                    className={`font-mono tabular-nums font-black text-sm mt-0.5 ${
                      pickupDisplayTotal < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : pickupDisplayTotal > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {pickupDisplayTotal > 0 ? '+' : ''}
                    {formatEgp(pickupDisplayTotal)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 truncate font-mono tabular-nums">
                    {pickupAdjItems.length > 0
                      ? `${pickupAdjItems.length} حركة بيك أب مرتبطة`
                      : pickupDisplayTotal !== 0
                      ? 'مقابل رسوم استلام'
                      : 'لا توجد رسوم بيك أب'}
                  </div>
                </div>
              </div>

              {/* Search & Filter Controls */}
              {allLinkedRows.length > 0 && (
                <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={cashoutOrdersSearch}
                      onChange={e => setCashoutOrdersSearch(e.target.value)}
                      placeholder="بحث برقم البوليصة، الأوردر، العميل، الهاتف..."
                      className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {(
                      [
                        { id: 'all', label: `الكل (${allLinkedRows.length})` },
                        { id: 'delivered', label: `مسلّم (${deliveredCount})` },
                        { id: 'returned', label: `مرتجع (${returnedCount})` },
                        { id: 'linked_store', label: `بالمتجر (${linkedStoreCount})` },
                        ...(unlinkedStoreCount > 0
                          ? [{ id: 'unlinked_store' as const, label: `غير مربوط (${unlinkedStoreCount})` }]
                          : []),
                        ...(formulaMismatchRows.length > 0
                          ? [
                              {
                                id: 'formula_mismatch' as const,
                                label: `فروق معادلة (${formulaMismatchRows.length})`
                              }
                            ]
                          : [])
                      ] as const
                    ).map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setCashoutOrdersFilter(tab.id)}
                        className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                          cashoutOrdersFilter === tab.id
                            ? tab.id === 'formula_mismatch'
                              ? formulaMismatchTotal < 0
                                ? 'bg-rose-600 text-white'
                                : 'bg-amber-600 text-white'
                              : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : tab.id === 'formula_mismatch'
                            ? formulaMismatchTotal < 0
                              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100'
                              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Row-Level Carrier Formula Discrepancy Alert */}
              {formulaMismatchRows.length > 0 && (
                <div
                  className={`px-5 py-2 border-b text-[11px] flex flex-wrap items-center justify-between gap-2 shrink-0 ${
                    formulaMismatchTotal < 0
                      ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                      : 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {formulaMismatchTotal < 0
                        ? `عجز حسابي في شيت شركة الشحن: ${formulaMismatchRows.length} بوليصة صافيها أقل من (COD − المصاريف) بـ ${formatEgp(
                            formulaMismatchTotal
                          )} — راجعها للمطالبة.`
                        : `فرق معادلة في شيت شركة الشحن: ${formulaMismatchRows.length} بوليصة صافيها أعلى من (COD − المصاريف) بـ +${formatEgp(
                            formulaMismatchTotal
                          )} (راجع البوليصة للتأكد هل هو تحصيل فتح طرد/تسليم جزئي أم خطأ في عمود الـ COD).`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCashoutOrdersFilter(prev =>
                        prev === 'formula_mismatch' ? 'all' : 'formula_mismatch'
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg font-bold text-[10.5px] cursor-pointer transition-colors ${
                      formulaMismatchTotal < 0
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-amber-600 hover:bg-amber-700 text-white'
                    }`}
                  >
                    {cashoutOrdersFilter === 'formula_mismatch'
                      ? 'عرض كل البوالص'
                      : `عرض ${formulaMismatchRows.length} بوليصة مسببة للفرق`}
                  </button>
                </div>
              )}

              {/* Orders Table Body */}
              <div className="flex-1 overflow-auto">
                {allLinkedRows.length === 0 ? (
                  <div className="py-12 px-6 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                      <Package className="w-6 h-6" />
                    </div>
                    <div className="text-sm font-black text-slate-900 dark:text-white">
                      لا توجد بوالص محمّلة من شيت Cash Cycles مرتبطة بالكود {inspectedCashoutOrders.cashoutId}
                    </div>
                    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                      ارفع شيت <strong>Cash Cycles</strong> الخاص بفترة هذا التحويل ليظهر كل أوردر وبوليصة بالتفصيل، أو راجع فاتورة السحب النقدي.
                    </p>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const target = inspectedCashoutOrders;
                          setInspectedCashoutOrders(null);
                          setInspectedCashout(target);
                        }}
                        className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 cursor-pointer"
                      >
                        فتح فاتورة التحويل
                      </button>
                      {inspectedCashoutOrders.isUnlinkedGeneralPayout && (
                        <button
                          type="button"
                          onClick={() => {
                            const cid = inspectedCashoutOrders.cashoutId;
                            setInspectedCashoutOrders(null);
                            setActiveLinkedCashoutId(cid);
                            jumpToAuditTab('untransferred');
                          }}
                          className="px-4 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-bold hover:bg-amber-100 cursor-pointer"
                        >
                          عرض الشحنات غير المحوّلة للربط
                        </button>
                      )}
                    </div>
                  </div>
                ) : filteredRows.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    لا توجد أوردرات تطابق البحث أو الفلتر المحدد.
                  </div>
                ) : (
                  <table className="w-full text-right text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800/95 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="py-2.5 px-3 font-bold w-10">#</th>
                        <th className="py-2.5 px-3 font-bold">البوليصة والأوردر</th>
                        <th className="py-2.5 px-3 font-bold">العميل</th>
                        <th className="py-2.5 px-3 font-bold">الحالة</th>
                        <th className="py-2.5 px-3 font-bold text-left">تحصيل COD</th>
                        <th className="py-2.5 px-3 font-bold text-left">مصاريف بوسطة</th>
                        <th className="py-2.5 px-3 font-bold text-left">الصافي (Net)</th>
                        <th className="py-2.5 px-3 font-bold text-center">إجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredRows.map((row, idx) => {
                        const returned = isRowReturned(row);
                        const orderNum = row.matchedOrder?.orderNumber || row.businessRefKey;
                        const custName = row.matchedOrder?.customerName || row.customerName || '-';
                        const custPhone = row.matchedOrder?.customerPhone || row.phoneRaw || '';
                        const rowFormulaDelta = getRowFormulaDelta(row);
                        const hasFormulaMismatch = Math.abs(rowFormulaDelta) >= 0.05;
                        return (
                          <tr
                            key={row.id}
                            className={`transition-colors ${
                              hasFormulaMismatch
                                ? rowFormulaDelta < 0
                                  ? 'bg-rose-50/60 dark:bg-rose-950/25 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                  : 'bg-amber-50/50 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/35'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setInspectedQuickRef({
                                    mode: 'waybill',
                                    trackingCode: row.trackingKey,
                                    cashoutId: inspectedCashoutOrders.cashoutId
                                  })
                                }
                                title="فحص تفاصيل البوليصة"
                                className="font-mono tabular-nums font-black text-indigo-600 dark:text-indigo-400 hover:underline block cursor-pointer"
                              >
                                {row.trackingKey}
                              </button>
                              <div className="flex items-center gap-1.5 mt-0.5 text-[11px]">
                                {row.matchedOrder ? (
                                  <Link
                                    to={`${orderBasePath}/${row.matchedOrder.id}`}
                                    className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                                  >
                                    أوردر #{row.matchedOrder.orderNumber}
                                  </Link>
                                ) : orderNum ? (
                                  <span className="font-mono tabular-nums text-slate-500">
                                    مرجع: {orderNum}
                                  </span>
                                ) : (
                                  <span className="text-amber-600 dark:text-amber-400 text-[10px]">
                                    غير مربوط بأوردر متجر
                                  </span>
                                )}
                                {row.brandName && (
                                  <span className="text-[10px] text-slate-400">· {row.brandName}</span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 max-w-[180px]">
                              <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                {custName}
                              </div>
                              {custPhone && (
                                <div className="text-[10px] font-mono tabular-nums text-slate-400">
                                  {custPhone}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                  returned
                                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                                    : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {returned ? 'مرتجع / غير محصّل' : 'تم التسليم'}
                              </span>
                              {row.sheetDeliveredAt && (
                                <div className="text-[10px] font-mono tabular-nums text-slate-400 mt-0.5">
                                  {row.sheetDeliveredAt}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-left font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                              {formatEgp(row.sheetGrossAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-left font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                              {row.sheetFeesAmount > 0 ? `-${formatEgp(row.sheetFeesAmount)}` : '0 ج.م'}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-left font-mono tabular-nums font-black whitespace-nowrap ${
                                row.sheetNetPayout < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              <div>{formatEgp(row.sheetNetPayout)}</div>
                              {hasFormulaMismatch && (
                                <div
                                  className={`text-[9.5px] font-bold mt-0.5 ${
                                    rowFormulaDelta < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                  }`}
                                  title={`الحساب النظري (COD - المصاريف) = ${formatEgp(
                                    Math.round((row.sheetGrossAmount - row.sheetFeesAmount) * 100) /
                                      100
                                  )} بينما الصافي المسجل بالشيت = ${formatEgp(row.sheetNetPayout)}`}
                                >
                                  {rowFormulaDelta < 0 ? 'عجز معادلة: ' : 'فرق معادلة: +'}
                                  {formatEgp(rowFormulaDelta)}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {row.matchedOrder && (
                                  <Link
                                    to={`${orderBasePath}/${row.matchedOrder.id}`}
                                    className="px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[10px] font-bold transition-colors"
                                  >
                                    فتح الأوردر
                                  </Link>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInspectedQuickRef({
                                      mode: 'waybill',
                                      trackingCode: row.trackingKey,
                                      cashoutId: inspectedCashoutOrders.cashoutId
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-bold cursor-pointer"
                                >
                                  فحص
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Linked Adjustments + Footer Totals */}
              <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60 space-y-2 shrink-0">
                {(linkedComps.length > 0 || linkedAdjItems.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-slate-500">تسويات مرتبطة بنفس الدفعة:</span>
                    {linkedComps.map(comp => (
                      <button
                        key={comp.id}
                        type="button"
                        onClick={() =>
                          setInspectedQuickRef({
                            mode: 'waybill',
                            trackingCode: comp.orderId,
                            cashoutId: inspectedCashoutOrders.cashoutId
                          })
                        }
                        className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-mono tabular-nums font-bold hover:underline cursor-pointer"
                      >
                        تعويض بوليصة {comp.orderId} (+{formatEgp(comp.compensationAmount)})
                      </button>
                    ))}
                    {linkedAdjItems.map(item => {
                      const refCode = item.orderRef || item.transactionId;
                      const prefix =
                        item.kind === 'packing'
                          ? 'تغليف'
                          : item.kind === 'pickup'
                          ? 'بيك أب'
                          : 'تسوية';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            setInspectedQuickRef({
                              mode: 'tx_adjustment',
                              item,
                              cashoutId: inspectedCashoutOrders.cashoutId
                            })
                          }
                          className={`px-2 py-0.5 rounded-lg border font-mono tabular-nums font-bold hover:underline cursor-pointer ${
                            item.amount < 0
                              ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                              : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {prefix} #{refCode} ({item.amount > 0 ? '+' : ''}
                          {formatEgp(item.amount)})
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500 font-sans ml-1">إجمالي المعروض ({filteredRows.length}):</span>
                      <span className="font-bold text-slate-900 dark:text-white">{formatEgp(sumGross)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-sans ml-1">مصاريف:</span>
                      <span className="font-bold text-rose-600 dark:text-rose-400">-{formatEgp(sumFees)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-sans ml-1">صافي:</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400">{formatEgp(sumNet)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const cid = inspectedCashoutOrders.cashoutId;
                        setInspectedCashoutOrders(null);
                        jumpToAuditTab('matched', { search: cid });
                      }}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      عرضها بالجدول الرئيسي
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectedCashoutOrders(null)}
                      className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 cursor-pointer"
                    >
                      إغلاق
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* INSTANT WAYBILL / PACKING / PICKUP QUICK-INSPECTOR MODAL */}
      {inspectedQuickRef && (() => {
        if (inspectedQuickRef.mode === 'tx_adjustment') {
          const { item, cashoutId } = inspectedQuickRef;
          const refCode = item.orderRef || item.transactionId;
          const ledgerHit = auditResult.transactionsSummary.ledgerRows.find(
            r => r.id === item.id || r.transactionId === item.transactionId
          );
          const kindLabel =
            item.kind === 'packing'
              ? 'طلب مستلزمات تغليف'
              : item.kind === 'pickup'
              ? 'طلب بيك أب (Pickup)'
              : item.kind === 'compensation'
              ? 'تعويض شحنة'
              : 'تسوية رصيد';
          return (
            <div
              className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setInspectedQuickRef(null)}
            >
              <div
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-5 space-y-4 shadow-xl"
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                      {kindLabel}
                    </div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white font-mono tabular-nums mt-0.5">
                      #{refCode}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedQuickRef(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-[11px] text-slate-500">قيمة الحركة</div>
                    <div
                      className={`font-mono tabular-nums font-black text-base mt-0.5 ${
                        item.amount < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {item.amount > 0 ? '+' : ''}
                      {formatEgp(item.amount)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-[11px] text-slate-500">التاريخ</div>
                    <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
                      {item.date || '-'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-[11px] text-slate-500">معرف الحركة في Transactions</div>
                    <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5 break-all">
                      {item.transactionId}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-[11px] text-slate-500">دفعة التحويل المرتبطة</div>
                    <div className="font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                      {cashoutId || ledgerHit?.cashoutId || '-'}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">التصنيف بالشيت:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      {item.categoryAr} ({item.category})
                    </span>
                  </div>
                  {ledgerHit?.balance !== null && ledgerHit?.balance !== undefined && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">رصيد محفظة بوسطة بعد الحركة:</span>
                      <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                        {formatEgp(ledgerHit.balance)}
                      </span>
                    </div>
                  )}
                  {item.description && (
                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      {item.description}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setInspectedQuickRef(null)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    إغلاق
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedQuickRef(null);
                      setInspectedCashoutOrders(null);
                      jumpToAuditTab('transactions_ledger', {
                        search: item.transactionId,
                        txCategory: 'all'
                      });
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 cursor-pointer"
                  >
                    عرض السطر في سجل Transactions
                  </button>
                </div>
              </div>
            </div>
          );
        }

        // Mode === 'waybill'
        const code = inspectedQuickRef.trackingCode;
        const codeLower = code.trim().toLowerCase();
        const normCode = normalizeTrackingCode(code);
        const sheetRow = auditResult.sheetRows.find(
          r =>
            r.trackingKey.toLowerCase() === codeLower ||
            (r.businessRefKey || '').toLowerCase() === codeLower ||
            (normCode &&
              (normalizeTrackingCode(r.trackingKey) === normCode ||
                normalizeTrackingCode(r.businessRefKey) === normCode))
        );
        const compEntry = auditResult.compensationsSummary.entries.find(
          c => c.orderId.toLowerCase() === codeLower
        );
        const creditEntry = auditResult.bostaCreditsSummary.entries.find(
          cr => (cr.trackingNumber || '').toLowerCase() === codeLower
        );
        const manualMatchedId =
          (sheetRow?.trackingKey && manualMatches[sheetRow.trackingKey]) ||
          (normCode && manualMatches[normCode]) ||
          '';
        const normRowRef = normalizeTrackingCode(sheetRow?.businessRefKey);
        const matchedOrder =
          sheetRow?.matchedOrder ||
          compEntry?.matchedOrder ||
          (manualMatchedId ? orders.find(o => o.id === manualMatchedId) : undefined) ||
          orders.find(o => {
            const candidates = [
              o.waybillNumber,
              o.bostaTrackingNumber,
              o.turboTrackingNumber,
              o.returnTrackingNumber,
              o.referenceNumber,
              o.orderNumber,
              o.id
            ]
              .map(normalizeTrackingCode)
              .filter(Boolean);
            return (normCode && candidates.includes(normCode)) || (normRowRef && candidates.includes(normRowRef));
          }) ||
          null;

        const targetTabForWaybill: AuditTabId = compEntry
          ? 'compensations'
          : sheetRow
          ? sheetRow.category === 'collected_untransferred'
            ? 'untransferred'
            : sheetRow.category === 'short_paid' || sheetRow.category === 'over_paid'
            ? 'discrepancy'
            : sheetRow.category === 'not_collected_customer'
            ? 'not_collected'
            : sheetRow.category === 'not_found'
            ? 'not_found'
            : sheetRow.category === 'in_transit_sheet'
            ? 'in_transit_sheet'
            : sheetRow.category === 'duplicate'
            ? 'duplicate'
            : 'matched'
          : creditEntry
          ? 'bosta_credits'
          : 'matched';

        const dossier360 = buildOrder360Dossier({
          order: matchedOrder,
          sheetRow,
          trackingKey: code,
          auditResult,
          bankConfirmedCashouts,
          claims: claimTickets,
          treasury: { accounts: treasuryAccounts, transactions: treasuryTransactions },
          treasuryAccounts,
          wallet: storeWallet,
          settings: settingsWithLivePlatformTreasury
        });

        return (
          <div
            className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            onClick={() => setInspectedQuickRef(null)}
          >
            <div
              className="bg-white dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
              dir="rtl"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    ملف عمليات الأوردر والبوليصة الموحّد (360°)
                  </div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 flex flex-wrap items-center gap-2">
                    <span>بوليصة {dossier360.waybillNumber || code}</span>
                    {isExchangeShipmentType(
                      sheetRow?.sheetType,
                      sheetRow?.oldType,
                      sheetRow?.isExchangeShipment ? 'EXCHANGE' : '',
                      matchedOrder?.shipmentType,
                      matchedOrder?.orderType,
                      matchedOrder?.bostaDeliveryType
                    ) && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-sans font-black bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                        {isPickAndChooseShipmentType(sheetRow?.sheetType, sheetRow?.oldType)
                          ? '📦 تسليم جزئي'
                          : '🔄 شحنة تبديل / استبدال'}
                      </span>
                    )}
                    {(sheetRow?.isCustomerReturnPickup ||
                      isCustomerReturnPickupShipmentType(
                        sheetRow?.sheetType,
                        sheetRow?.oldType,
                        matchedOrder?.shipmentType,
                        matchedOrder?.orderType,
                        matchedOrder?.bostaDeliveryType
                      )) && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-sans font-black bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                        ↩️ استرجاع من العميل (CRP / صيانة)
                      </span>
                    )}
                    {(sheetRow?.isCarrierOnlinePayment || (sheetRow?.onlinePaymentAmount || 0) > 0) && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-sans font-black bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                        💳 دفع أونلاين لشركة الشحن
                      </span>
                    )}
                    {(sheetRow?.pointsCreditsUsed || 0) > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-sans font-black bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800">
                        {sheetRow?.pointsUsageMode === 'partial_points_cod_diff'
                          ? '⭐ خصم نقاط + فرق من التحصيل'
                          : '⭐ خصم شحنة من النقاط'}
                      </span>
                    )}
                    {(matchedOrder?.orderNumber || sheetRow?.businessRefKey) && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700 font-sans">·</span>
                        <span className="text-indigo-700 dark:text-indigo-300">
                          أوردر #{matchedOrder?.orderNumber || sheetRow?.businessRefKey}
                        </span>
                      </>
                    )}
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {dossier360.customerName}
                    </span>
                    {dossier360.customerPhone && (
                      <>
                        <span>·</span>
                        <span className="font-mono tabular-nums">{dossier360.customerPhone}</span>
                      </>
                    )}
                    {sheetRow?.brandName && (
                      <>
                        <span>·</span>
                        <span>{sheetRow.brandName}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedQuickRef(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                <OrderOperationsTimelineView
                  dossier={dossier360}
                  onPreviewBankProof={
                    dossier360.cashoutId || dossier360.forensicCashout
                      ? () =>
                          openBankAttachmentPreview({
                            cashoutId: dossier360.cashoutId || undefined,
                            forensic: dossier360.forensicCashout || undefined
                          })
                      : undefined
                  }
                  onInspectCashout={cid => {
                    setInspectedQuickRef(null);
                    const foundCashout = (auditResult.transactionsSummary?.entries || []).find(
                      e => e.cashoutId.trim().toUpperCase() === cid.trim().toUpperCase()
                    );
                    if (foundCashout) {
                      openCashoutOrdersModal(foundCashout);
                    } else {
                      jumpToAuditTab('transactions_ledger', { search: cid });
                    }
                  }}
                  onLinkToSuggestedOrder={
                    sheetRow && !matchedOrder && sheetRow.suggestedOrderMatch
                      ? () => handleBatchLinkSuggestedOrders([sheetRow])
                      : undefined
                  }
                />

                {!sheetRow && !compEntry && !creditEntry && !matchedOrder && (
                  <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200">
                    هذه البوليصة غير موجودة في شيتات الدورات المرفوعة حالياً — يمكنك البحث عنها في الجدول أو رفع شيت Deliveries_Export / Cash Cycles الخاص بفترتها.
                  </div>
                )}
              </div>

              <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex flex-wrap items-center justify-end gap-2 shrink-0">
                {sheetRow && matchedOrder && onUpdateOrderFromSheet && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetRow = sheetRow.matchedOrder
                        ? sheetRow
                        : { ...sheetRow, matchedOrder };
                      setInspectedQuickRef(null);
                      setLinkModalInitialMode('edit');
                      setLinkOrImportRow(targetRow);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>تعديل الأوردر</span>
                  </button>
                )}
                {sheetRow && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetRow =
                        matchedOrder && !sheetRow.matchedOrder
                          ? { ...sheetRow, matchedOrder }
                          : sheetRow;
                      setInspectedQuickRef(null);
                      setLinkModalInitialMode(undefined);
                      setLinkOrImportRow(targetRow);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#008060] hover:bg-[#006b50] text-white text-xs font-bold cursor-pointer"
                  >
                    {matchedOrder ? 'تسوية فرق الشحن' : 'ربط أو تنزيل بالأوردرات'}
                  </button>
                )}
                {matchedOrder && (
                  <>
                    <Link
                      to={`${orderBasePath}/edit/${matchedOrder.id}`}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-100 dark:hover:bg-indigo-900/50"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تعديل بالمتجر</span>
                    </Link>
                    <Link
                      to={`${orderBasePath}/${matchedOrder.id}`}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      فتح صفحة الأوردر بالمتجر
                    </Link>
                  </>
                )}
                {matchedOrder && onDeleteOrderFromStore && (
                  confirmDeleteWaybillOrderId === matchedOrder.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = matchedOrder.id;
                          setConfirmDeleteWaybillOrderId(null);
                          setInspectedQuickRef(null);
                          const res = onDeleteOrderFromStore(targetId);
                          setManualMatches(prev => {
                            const next = { ...prev };
                            for (const [k, v] of Object.entries(next)) {
                              if (v === targetId) delete next[k];
                            }
                            return next;
                          });
                          if (res) {
                            notify(
                              `تم فك ربط وحذف الأوردر #${res.orderNumber} من المتجر · مسح ${res.removedWalletTxs} حركة من المحفظة${
                                res.restoredUnits > 0
                                  ? ` · رد ${res.restoredUnits} قطعة للمخزون الموحّد`
                                  : ''
                              }.`
                            );
                          } else {
                            notify('تم فك ربط وحذف الأوردر وحركاته من المحفظة.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>تأكيد فك الربط وحذف #{matchedOrder.orderNumber}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteWaybillOrderId(null)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500 cursor-pointer"
                      >
                        تراجع
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteWaybillOrderId(matchedOrder.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer"
                      title="فك الربط وحذف الأوردر من أوردرات المتجر وعكس المحفظة ورد المخزون"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>فك ربط / حذف من المتجر</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteWaybillOrderId(null);
                    setInspectedQuickRef(null);
                    setInspectedCashoutOrders(null);
                    jumpToAuditTab(targetTabForWaybill, { search: code });
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 cursor-pointer"
                >
                  عرضها في الجدول وتصفيتها
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteWaybillOrderId(null);
                    setInspectedQuickRef(null);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* LINK / IMPORT / EDIT ORDER + SHIPPING SPREAD SETTLEMENT + OPTIONAL UNIFIED INVENTORY DEDUCTION MODAL */}
      {linkOrImportRow && (
        <SheetOrderLinkAndImportModal
          sheetRow={linkOrImportRow}
          orders={orders}
          settings={settings}
          storeName={storeName}
          canWriteStore={Boolean(onCreateOrderFromSheet)}
          initialMode={linkModalInitialMode}
          orderBasePath={orderBasePath}
          onClose={() => {
            setLinkModalInitialMode(undefined);
            setLinkOrImportRow(null);
          }}
          onCreateOrderFromSheet={payload => {
            onCreateOrderFromSheet?.(payload);
            notify(
              `تم تنزيل الأوردر #${payload.orderNumber} في أوردرات المتجر${
                payload.deductFromInventory ? ' وخصم الكمية من المخزون الموحّد' : ''
              } (فرق الشحن ${payload.shippingSpread >= 0 ? '+' : ''}${formatEgp(payload.shippingSpread)}).`
            );
          }}
          onLinkOrderWithSettlement={payload => {
            onLinkOrderWithSettlement?.(payload);
            setManualMatches(prev => ({
              ...prev,
              [payload.sheetRow.trackingKey]: payload.orderId
            }));
            notify(
              `تم ربط البوليصة ${payload.sheetRow.trackingKey} بالأوردر وحفظ تسوية فرق الشحن (${
                payload.shippingSpread >= 0 ? '+' : ''
              }${formatEgp(payload.shippingSpread)})${
                payload.deductFromInventory ? ' مع الخصم من المخزون الموحّد' : ''
              }.`
            );
          }}
          onUpdateOrderFromSheet={
            onUpdateOrderFromSheet
              ? payload => {
                  onUpdateOrderFromSheet(payload);
                  notify(`تم تعديل بيانات الأوردر #${payload.orderNumber} وتحديث المحفظة بنجاح.`);
                }
              : undefined
          }
          onLocalManualLinkOnly={(trackingKey, orderId) => {
            setManualMatches(prev => ({ ...prev, [trackingKey]: orderId }));
            notify(`تم ربط البوليصة ${trackingKey} بالأوردر يدوياً.`);
          }}
          onDeleteOrderFromStore={
            onDeleteOrderFromStore
              ? orderId => {
                  const res = onDeleteOrderFromStore(orderId);
                  setManualMatches(prev => {
                    const next = { ...prev };
                    for (const [k, v] of Object.entries(next)) {
                      if (v === orderId) delete next[k];
                    }
                    return next;
                  });
                  if (res) {
                    notify(
                      `تم إلغاء النزول وحذف الأوردر #${res.orderNumber} من المتجر · مسح ${res.removedWalletTxs} حركة من المحفظة${
                        res.restoredUnits > 0
                          ? ` · رد ${res.restoredUnits} قطعة للمخزون الموحّد`
                          : ''
                      }.`
                    );
                  } else {
                    notify('تم إلغاء النزول وحذف الأوردر وحركاته من المحفظة.');
                  }
                }
              : undefined
          }
        />
      )}

      {showBarcodeReturnModal && (
        <CodBarcodeReturnModal
          isOpen={showBarcodeReturnModal}
          onClose={() => setShowBarcodeReturnModal(false)}
          auditResult={auditResult}
          scannedReturnAwbs={scannedReturnAwbs}
          currentUserName={currentUserName}
          onSaveScannedAwbs={next => setScannedReturnAwbs(next)}
          onConfirmHealReturns={
            onBulkSyncSheetStatuses
              ? items => {
                  onBulkSyncSheetStatuses(items);
                  appendAuditLog(
                    'استلام وجرد مرتجع بالباركود',
                    `تم جرد ورد مخزون ${items.length} طرد مرتجع إلى المتجر`
                  );
                }
              : undefined
          }
          onNotify={notify}
        />
      )}

      {/* Paste Bank SMS / Email Alert Modal */}
      {showBankSmsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => !isParsingBankSms && setShowBankSmsModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-5 shadow-xl space-y-4"
            dir="rtl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    لصق رابط إثبات بوسطة (PDF) أو رسالة البنك / إنستاباي
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    الصق رابط إثبات التحويل المباشر من بوسطة (أو أكثر من رابط) وسيسحب النظام ملف الـ PDF ويحفظه للمعاينة ويطابق الدفعة تلقائياً — أو الصق نص رسالة SMS/إيميل البنك.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isParsingBankSms}
                onClick={() => setShowBankSmsModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                رابط إثبات بوسطة (PDF) أو نص رسالة البنك / الإيميل
              </label>
              <textarea
                rows={5}
                value={bankSmsInput}
                onChange={e => setBankSmsInput(e.target.value)}
                placeholder={`مثال رابط بوسطة:\nhttps://storage.googleapis.com/businesses_cashout_ach_production/...\n\nأو نص رسالة بنك:\nتم إضافة مبلغ 102,698.22 جم لحسابكم من BOSTA بتاريخ 23/11/2026`}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 font-sans leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isParsingBankSms}
                onClick={() => setShowBankSmsModal(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isParsingBankSms || !bankSmsInput.trim()}
                onClick={handleParseBankSmsSubmit}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                {isParsingBankSms ? (
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{isParsingBankSms ? 'جاري التحليل...' : 'تحليل ومطابقة الإيداع تلقائياً'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Attached Bank Receipt / PDF Invoice Preview Modal */}
      <BankReceiptPreviewModal
        data={previewedBankProof}
        onClose={() => setPreviewedBankProof(null)}
        onReuploadAttachment={() => fileInputRef.current?.click()}
      />
    </div>
  );
}
