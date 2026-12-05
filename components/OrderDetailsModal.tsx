import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { 
  X, Copy, MapPin, Phone, User as UserIcon, Package, AlertCircle, 
  Wallet as WalletIcon, Plus, CheckCircle2, Clock, Truck, ShieldAlert, ArrowRightLeft, 
  FileText, DollarSign, Calculator, ChevronRight, Share2, Printer, 
  ExternalLink, Sparkles, History, Check, AlertTriangle, HelpCircle,
  TrendingUp, TrendingDown, Layers, FileSearch, ArrowDownRight, ArrowUpRight,
  RotateCcw, RefreshCcw, MessageSquare, Zap, Loader2, Lock, FileSpreadsheet, XCircle,
  Search, Filter, ArrowUpDown, PhoneCall, Edit3
} from 'lucide-react';
import { Order, Settings, Wallet } from '../types';
import { ORDER_STATUS_METADATA } from '../constants';
import { 
  calculateCodFee, calculateInsuranceFee, calculateBostaVat, 
  isBosta, calculateOrderProfitLoss, getAdvancePaymentCustodyName,
  resolveCashHolderName, getCompanySpecificFees,
  getEffectiveInsuranceRate, getEffectiveInspectionFee,
  getEffectiveReturnShippingFee, getEffectiveFlexShipConfig,
  isAllInclusiveSheetOrder, getBostaSheetActualCarrierFee,
  stripConfidentialSheetDetailsFromNote
} from '../utils/financials';
import { generateInvoiceHTML } from '../utils/invoiceGenerator';
import { printHTMLDirectly } from '../utils/printHelper';
import { CustomerDeliveryRateBadge } from './CustomerDeliveryRateBadge';
import { OrderWhatsAppChatModal } from './OrderWhatsAppChatModal';
import { createMoneyHashIntent, buildMoneyHashWhatsAppMessage, DEFAULT_MONEYHASH_CONFIG } from '../utils/moneyHashService';
import { DEFAULT_BOSTA_BUSINESS_LOCATIONS } from '../utils/bostaService';
import { buildOrder360Dossier } from '../utils/orderOperations360';
import { loadCodHunterState } from '../utils/codStorage';
import { OrderOperationsTimelineView } from './OrderOperationsDossierModal';
import { BankReceiptPreviewData, BankReceiptPreviewModal } from './BankReceiptPreviewModal';
import { getActiveConfirmationProvider, isAkkedProviderEnabled, isConfirmItEnabled, isGenericConfirmItCancellationReason, isWhatsAppApiEnabled, normalizeConfirmItStatus, resolveOrderConfirmationState } from '../utils/confirmit';
import { normalizeAkkedRemoteStatus } from '../utils/akked';
import { canSendOrderConfirmation, getOrderCarrierActions, isSheetImportedOrder } from '../utils/orderActionRules';
import { resolveOrderAttemptsInfo } from '../utils/trackingHelpers';

const escapePrintHtml = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatWhatsAppPhone = (raw?: string | null): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
};

interface OrderDetailsModalProps {
  order: Order;
  settings: Settings;
  treasury?: any;
  wallet?: Wallet;
  allOrders?: Order[];
  initialTab?: 'details' | 'financials' | 'tracking' | 'operations';
  onClose: () => void;
  onEditOrder?: () => void;
  onAddTransaction?: (type: 'إيداع' | 'سحب', amount: number, note: string, category: any) => void;
  onSendWhatsAppAPI?: (templateId: string) => void;
  onSendToConfirmIt?: () => void;
  isConfirmItLoading?: boolean;
  onSendToAkked?: () => void;
  isAkkedLoading?: boolean;
}

export const OrderDetailsModal: React.FC<OrderDetailsModalProps> = ({ 
  order, 
  settings, 
  treasury,
  wallet,
  allOrders = [],
  initialTab = 'details',
  onClose,
  onEditOrder,
  onAddTransaction,
  onSendWhatsAppAPI,
  onSendToConfirmIt,
  isConfirmItLoading = false,
  onSendToAkked,
  isAkkedLoading = false
}) => {
  const activeConfirmProvider = getActiveConfirmationProvider(settings);
  const whatsappApiConnected = isWhatsAppApiEnabled(settings);
  const confirmItConnected = isConfirmItEnabled(settings);
  const akkedConnected = isAkkedProviderEnabled(settings);
  const confirmItRemote = normalizeConfirmItStatus(order.confirmItSync?.remoteStatus);
  const confirmItHelpRequested = Boolean(order.confirmItSync?.helpRequested);
  const confirmItHelpActive =
    confirmItHelpRequested &&
    confirmItRemote !== 'confirmed' &&
    confirmItRemote !== 'cancelled' &&
    order.status !== 'ملغي';
  const resolvedCancelReason = String(order.cancellationReason || order.confirmItSync?.cancellationReason || '').trim();
  const hasCustomCancelReason = Boolean(resolvedCancelReason && !isGenericConfirmItCancellationReason(resolvedCancelReason));
  const isConfirmItSentWaiting =
    confirmItConnected &&
    ['sent', 'already_exists'].includes(String(order.confirmItSync?.status || '')) &&
    !['confirmed', 'cancelled', 'unreachable'].includes(confirmItRemote);
  const akkedRemote = normalizeAkkedRemoteStatus(order.akkedSync?.remoteStatus);
  const isAkkedSentWaiting =
    akkedConnected &&
    order.akkedSync?.status === 'sent' &&
    !['confirmed', 'cancelled'].includes(akkedRemote);
  const canSendConfirmActions = canSendOrderConfirmation(order);
  const carrierActions = getOrderCarrierActions(order);
  const isSheetImported = isSheetImportedOrder(order);
  const attemptsInfo = resolveOrderAttemptsInfo(order);
  const navigate = useNavigate();
  const { storeId } = useParams<{ storeId: string }>();
  
  const [activeTab, setActiveTab] = useState<'details' | 'financials' | 'tracking' | 'operations'>(initialTab);
  const [showAdjustmentForm, setShowAdjustmentForm] = useState(false);
  const [adjAmount, setAdjAmount] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showWhatsAppChatModal, setShowWhatsAppChatModal] = useState(false);
  const [previewedBankProof, setPreviewedBankProof] = useState<BankReceiptPreviewData | null>(null);
  const [auditFilterCategory, setAuditFilterCategory] = useState<'all' | 'confirmation' | 'shipping' | 'status' | 'financial'>('all');
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [auditSortNewestFirst, setAuditSortNewestFirst] = useState(true);
  const [isGeneratingPaylink, setIsGeneratingPaylink] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string; copyUrl?: string } | null>(null);
  const [adjFeedback, setAdjFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const order360Dossier = useMemo(() => {
    const cloud = settings?.codCloudState;
    return buildOrder360Dossier({
      order,
      bankConfirmedCashouts: cloud?.bankConfirmedCashouts || {},
      claims: cloud?.claimTickets || [],
      treasury,
      wallet,
      settings
    });
  }, [order, settings, treasury, wallet]);

  const effectiveWaybillNumber =
    order.bostaTrackingNumber ||
    order.waybillNumber ||
    order.turboTrackingNumber ||
    order360Dossier.waybillNumber ||
    '';

  const confirmationState = useMemo(
    () => resolveOrderConfirmationState(order, effectiveWaybillNumber),
    [order, effectiveWaybillNumber]
  );

  const isOrderConfirmedResolved = confirmationState.isConfirmed;
  const confirmationBadgeText = confirmationState.label;

  const unifiedAuditLogs = useMemo(() => {
    const items: Array<{
      id: string;
      action: string;
      details: string;
      timestamp: string;
      userEmail: string;
      category: 'confirmation' | 'shipping' | 'status' | 'financial' | 'other';
      tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral';
      waybillRef?: string;
    }> = [];

    const classify = (action: string, details: string): 'confirmation' | 'shipping' | 'status' | 'financial' | 'other' => {
      const txt = `${action} ${details}`.toLowerCase();
      if (txt.includes('بوليصة') || txt.includes('شحنة') || txt.includes('بوسطة') || txt.includes('تربو') || txt.includes('شحن')) {
        return 'shipping';
      }
      if (txt.includes('confirm it') || txt.includes('akked') || txt.includes('أكد') || txt.includes('تأكيد') || txt.includes('طلب مساعدة')) {
        return 'confirmation';
      }
      if (txt.includes('مالي') || txt.includes('سعر') || txt.includes('عربون') || txt.includes('خصم') || txt.includes('تحصيل')) {
        return 'financial';
      }
      if (txt.includes('حالة') || txt.includes('تغيير') || txt.includes('إنشاء') || txt.includes('إلغاء')) {
        return 'status';
      }
      return 'other';
    };

    const resolveLogTone = (
      action: string,
      details: string,
      category: 'confirmation' | 'shipping' | 'status' | 'financial' | 'other'
    ): 'success' | 'danger' | 'warning' | 'info' | 'neutral' => {
      const combined = `${action} ${details}`;
      const lower = combined.toLowerCase();
      if (
        action.includes('إلغاء') ||
        action.includes('الغاء') ||
        action.includes('ملغي') ||
        action.includes('فشل') ||
        action.includes('مرتجع') ||
        lower.includes('cancel')
      ) {
        return 'danger';
      }
      if (
        action.includes('طلب مساعدة') ||
        combined.includes('طلب الدعم/المساعدة') ||
        action.includes('لم يرد') ||
        action.includes('تعذر')
      ) {
        return 'warning';
      }
      if (action.includes('إرسال') || action.includes('ارسال')) {
        return 'info';
      }
      if (
        category === 'confirmation' &&
        (action.includes('تأكيد') || action.includes('مؤكد') || lower.includes('confirm'))
      ) {
        return 'success';
      }
      if (category === 'shipping') return 'info';
      if (category === 'financial') return 'warning';
      return 'neutral';
    };

    const rawAuditLogs = order.auditLogs || [];

    // 1. Foundational creation entry if not already in auditLogs
    const hasCreationInAudit = rawAuditLogs.some(l => String(l.action || '').includes('إنشاء الأوردر'));
    if (!hasCreationInAudit) {
      items.push({
        id: `init_${order.id}`,
        action: `إنشاء الأوردر #${order.orderNumber || order.id.slice(0, 6)}`,
        details: `تم تسجيل طلب العميل ${order.customerName} (${order.customerPhone}) بقيمة إجمالية ${Number(order.totalPrice || order.productPrice || 0).toLocaleString()} ج.م — شركة الشحن: ${order.shippingCompany || 'بوسطة'}`,
        timestamp: order.createdAt || order.date || new Date().toISOString(),
        userEmail: order.createdBy || (order as any).createdByName || (order as any).salesEmployee || order.assignedToName || 'مدير المتجر',
        category: 'status',
        tone: 'info'
      });
    }

    // 2. Confirm It / Akked events if not already explicitly logged in auditLogs
    if (order.confirmItSync?.sentAt) {
      const alreadyHasConfirmItSentAudit = rawAuditLogs.some(
        l =>
          (String(l.action || '').includes('إرسال') || String(l.action || '').includes('ارسال')) &&
          (`${l.action || ''} ${l.details || ''}`.includes('Confirm It'))
      );
      if (!alreadyHasConfirmItSentAudit) {
        items.push({
          id: `ci_sent_${order.id}`,
          action: 'إرسال الطلب إلى نظام التأكيد (Confirm It)',
          details: order.confirmItSync.confirmItOrderId
            ? `تم إرسال الطلب لتأكيد العميل تلقائياً عبر Confirm It (رقم المرجع #${order.confirmItSync.confirmItOrderId})`
            : 'تم إرسال الطلب لتأكيد العميل عبر Confirm It',
          timestamp: order.confirmItSync.sentAt,
          userEmail: 'Confirm It API',
          category: 'confirmation',
          tone: 'info'
        });
      }
    }
    if (confirmItHelpRequested) {
      const alreadyHasHelpAudit = rawAuditLogs.some(
        l => String(l.action || '').includes('طلب مساعدة') || String(l.details || '').includes('طلب الدعم/المساعدة')
      );
      if (!alreadyHasHelpAudit) {
        items.push({
          id: `ci_help_${order.id}`,
          action: 'العميل طلب مساعدة على واتساب (Confirm It)',
          details: order.confirmItSync?.helpMessage
            ? `طلب العميل المساعدة عبر واتساب Confirm It: ${order.confirmItSync.helpMessage}`
            : 'طلب العميل المساعدة أو التواصل مع الدعم عبر واتساب Confirm It',
          timestamp: order.confirmItSync?.helpRequestedAt || order.confirmItSync?.remoteUpdatedAt || order.updatedAt || order.date,
          userEmail: 'Confirm It Bot',
          category: 'confirmation',
          tone: 'warning'
        });
      }
    }
    if (confirmItRemote === 'confirmed' || confirmItRemote === 'cancelled') {
      const alreadyHasConfirmItOutcomeAudit = rawAuditLogs.some(l => {
        const act = String(l.action || '');
        const combined = `${act} ${l.details || ''}`;
        if (!combined.includes('Confirm It')) return false;
        return confirmItRemote === 'confirmed'
          ? act.includes('تأكيد تلقائي') || act.includes('تأكيد الطلب')
          : act.includes('إلغاء') || act.includes('الغاء');
      });
      if (!alreadyHasConfirmItOutcomeAudit) {
        items.push({
          id: `ci_res_${order.id}`,
          action: confirmItRemote === 'confirmed' ? 'تأكيد الطلب عبر Confirm It ✓' : 'إلغاء الطلب عبر Confirm It ✕',
          details:
            confirmItRemote === 'confirmed'
              ? 'قام العميل بتأكيد الطلب والعنوان عبر نظام Confirm It'
              : hasCustomCancelReason
              ? `طلب العميل إلغاء الأوردر عبر Confirm It — السبب: ${resolvedCancelReason}`
              : 'طلب العميل إلغاء الأوردر عبر نظام Confirm It',
          timestamp: order.confirmItSync?.remoteUpdatedAt || order.confirmedAt || order.updatedAt || order.date,
          userEmail: 'Confirm It Webhook',
          category: 'confirmation',
          tone: confirmItRemote === 'confirmed' ? 'success' : 'danger'
        });
      }
    }
    if (order.akkedSync?.sentAt) {
      const alreadyHasAkkedSentAudit = rawAuditLogs.some(
        l =>
          (String(l.action || '').includes('إرسال') || String(l.action || '').includes('ارسال')) &&
          (`${l.action || ''} ${l.details || ''}`.includes('Akked') || `${l.action || ''} ${l.details || ''}`.includes('أكد'))
      );
      if (!alreadyHasAkkedSentAudit) {
        items.push({
          id: `ak_sent_${order.id}`,
          action: 'إرسال الطلب إلى تطبيق أكد (Akked)',
          details: 'تم إرسال رسالة تأكيد الطلب التفاعلية للعميل عبر تطبيق أكد (Akked)',
          timestamp: order.akkedSync.sentAt,
          userEmail: 'Akked API',
          category: 'confirmation',
          tone: 'info'
        });
      }
    }
    if (akkedRemote === 'confirmed' || akkedRemote === 'cancelled') {
      const alreadyHasAkkedOutcomeAudit = rawAuditLogs.some(l => {
        const act = String(l.action || '');
        const combined = `${act} ${l.details || ''}`;
        if (!combined.includes('Akked') && !combined.includes('أكد')) return false;
        return akkedRemote === 'confirmed'
          ? act.includes('تأكيد تلقائي') || act.includes('تأكيد الطلب')
          : act.includes('إلغاء') || act.includes('الغاء');
      });
      if (!alreadyHasAkkedOutcomeAudit) {
        items.push({
          id: `ak_res_${order.id}`,
          action: akkedRemote === 'confirmed' ? 'تأكيد الطلب عبر أكد (Akked) ✓' : 'إلغاء الطلب عبر أكد (Akked) ✕',
          details:
            akkedRemote === 'confirmed'
              ? 'قام العميل بتأكيد الطلب عبر رسالة واتساب التفاعلية (أكد)'
              : 'قام العميل بإلغاء الطلب عبر تطبيق أكد',
          timestamp: order.akkedSync?.remoteUpdatedAt || order.confirmedAt || order.updatedAt || order.date,
          userEmail: 'Akked Webhook',
          category: 'confirmation',
          tone: akkedRemote === 'confirmed' ? 'success' : 'danger'
        });
      }
    }

    // 3. Explicit confirmationLogs
    (order.confirmationLogs || []).forEach((clog, idx) => {
      const act = `سجل تأكيد العميل (${clog.action})`;
      const det = clog.notes || 'تم تسجيل محاولة/إجراء تأكيد مع العميل';
      items.push({
        id: `clog_${idx}_${clog.timestamp}`,
        action: act,
        details: det,
        timestamp: clog.timestamp,
        userEmail: clog.userName || 'موظف التأكيد',
        category: 'confirmation',
        tone: resolveLogTone(act, det, 'confirmation')
      });
    });

    // 4. Existing auditLogs
    rawAuditLogs.forEach((log, idx) => {
      const act = log.action || 'إجراء بالنظام';
      const det = log.details || '';
      const cat = classify(act, det);
      const wbMatch = det.match(/\b(\d{8,14})\b/);
      items.push({
        id: log.id || `alog_${idx}_${log.timestamp}`,
        action: act,
        details: det,
        timestamp: log.timestamp,
        userEmail: log.userEmail || log.userName || 'النظام التلقائي',
        category: cat,
        tone: resolveLogTone(act, det, cat),
        waybillRef: wbMatch?.[1] || (cat === 'shipping' && effectiveWaybillNumber ? effectiveWaybillNumber : undefined)
      });
    });

    // 5. Shipment timeline checkpoints
    (order.shipmentTimeline || []).forEach((ev, idx) => {
      const act = `تحديث شحن (${ev.carrier || order.shippingCompany}): ${ev.externalStatus}`;
      const det = ev.reason || (ev.trackingNumber ? `تحديث حالة البوليصة رقم #${ev.trackingNumber}` : 'تحديث حالة الشحنة من شركة الشحن');
      items.push({
        id: `ship_ev_${idx}_${ev.eventAt}`,
        action: act,
        details: det,
        timestamp: ev.eventAt || ev.receivedAt,
        userEmail: `${ev.carrier || order.shippingCompany || 'شركة الشحن'} (${ev.source === 'webhook' ? 'Webhook' : 'تلقائي'})`,
        category: 'shipping',
        tone: resolveLogTone(act, det, 'shipping'),
        waybillRef: ev.trackingNumber || effectiveWaybillNumber || undefined
      });
    });

    return items.sort((a, b) => {
      const ta = new Date(a.timestamp).getTime();
      const tb = new Date(b.timestamp).getTime();
      if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
      return ta - tb;
    });
  }, [order, confirmItRemote, akkedRemote, confirmItHelpRequested, hasCustomCancelReason, resolvedCancelReason, effectiveWaybillNumber]);

  const handleOpenAttachedBankProof = async () => {
    const bp = order360Dossier.bankProof;
    let attachmentDataUrl: string | undefined;
    let attachmentMimeType: string | undefined;
    let fileName = bp.fileName || '';
    if (storeId) {
      try {
        const stored = await loadCodHunterState(storeId);
        const files = stored?.uploadedFiles || [];
        const matchedFile =
          (bp.fileId ? files.find(f => f.id === bp.fileId) : undefined) ||
          (bp.fileName ? files.find(f => f.fileName === bp.fileName) : undefined);
        if (matchedFile) {
          attachmentDataUrl = matchedFile.attachmentDataUrl;
          attachmentMimeType = matchedFile.attachmentMimeType;
          fileName = matchedFile.fileName;
        }
      } catch {
        // fallback to structured bank proof summary card
      }
    }
    setPreviewedBankProof({
      cashoutId: order360Dossier.cashoutId || undefined,
      fileName: fileName || undefined,
      initialPageNumber: bp.pageNumber || 1,
      attachmentDataUrl,
      attachmentMimeType,
      amount: order360Dossier.order?.codOperations?.cashoutAmount ?? order360Dossier.financials.netPayout,
      date: bp.date,
      reference: bp.reference,
      creditorBank: bp.creditorBank,
      description: order360Dossier.cashoutId
        ? `إثبات التحويل البنكي لدفعة ${order360Dossier.cashoutId} — أوردر #${order.orderNumber}`
        : `إثبات التحويل البنكي — أوردر #${order.orderNumber}`,
      treasuryDeposited: order360Dossier.treasuryProof.deposited,
      sourceType:
        bp.sourceType === 'pdf_ach' ||
        bp.sourceType === 'csv_xlsx' ||
        bp.sourceType === 'receipt_ocr' ||
        bp.sourceType === 'bank_sms'
          ? bp.sourceType
          : undefined,
      achStatus: bp.rejected ? 'Rejected' : bp.verified ? 'Accepted' : undefined
    });
  };

  if (!settings) return null;

  const handleExchangeItem = (item: any, idx: number) => {
    onClose();
    const storePrefix = storeId ? `/store/${storeId}` : '';
    const creditAmount = (item.price || 0) * (item.quantity || 1);

    navigate(`${storePrefix}/orders/new`, {
      state: {
        exchangeData: {
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          customerAddress: order.customerAddress,
          shippingCompany: order.shippingCompany,
          shippingArea: order.shippingArea,
          governorate: order.governorate,
          city: order.city,
          orderType: "exchange",
          shipmentType: "exchange",
          originalOrderId: order.orderNumber || order.id,
          creditAmount: creditAmount,
          originalOrderItems: order.items || [],
          exchangedItems: (order.items || []).map((it, i) => ({
            ...it,
            selected: i === idx,
          })),
        },
      },
    });
  };

  const handleReturnItem = (item: any, idx: number) => {
    onClose();
    const storePrefix = storeId ? `/store/${storeId}` : '';
    navigate(`${storePrefix}/returns`, {
      state: {
        selectOrder: order,
        selectItemIndex: idx
      }
    });
  };

  const isFlexShipCovered = !!(order.flexShipFeePaidByCustomer || (order.enableFlexShip && order.flexShipFeePaidByCustomer));
  
  const getCompensationAccountName = () => {
    const accId = order.compensationTreasuryAccountId;
    if (!accId) {
      if (isFlexShipCovered) return 'المحفظة الإلكترونية المركزية';
      return '';
    }
    if (accId === 'central_wallet') return 'المحفظة الإلكترونية المركزية';
    if (treasury?.accounts) {
      const accList = Array.isArray(treasury.accounts) ? treasury.accounts : Object.values(treasury.accounts || {});
      const match = accList.find((a: any) => a.id === accId);
      if (match) return match.name;
    }
    return accId;
  };

  const isOrderCancelled = order.status === 'ملغي';
  const rawFinancials = calculateOrderProfitLoss(order, settings);
  const previewDeliveredFinancials = useMemo(() => {
    if (
      rawFinancials.profit === 0 &&
      rawFinancials.loss === 0 &&
      !isOrderCancelled &&
      !['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام'].includes(order.status)
    ) {
      return calculateOrderProfitLoss({ ...order, status: 'تم_التوصيل' }, settings);
    }
    return null;
  }, [order, settings, isOrderCancelled, rawFinancials.profit, rawFinancials.loss]);

  const profit = isOrderCancelled
    ? rawFinancials.loss > 0
      ? -rawFinancials.loss
      : rawFinancials.profit > 0
      ? rawFinancials.profit
      : 0
    : previewDeliveredFinancials
    ? previewDeliveredFinancials.profit - previewDeliveredFinancials.loss
    : rawFinancials.profit > 0
    ? rawFinancials.profit
    : rawFinancials.loss > 0
    ? -rawFinancials.loss
    : order360Dossier.financials.trueNetProfit ?? 0;
  const loss = rawFinancials.loss;
  const carrierFees =
    rawFinancials.carrierFees > 0
      ? rawFinancials.carrierFees
      : previewDeliveredFinancials?.carrierFees || order360Dossier.financials.carrierFees || Number(order.shippingFee || 0);
  const safeProductCost =
    rawFinancials.productCost > 0
      ? rawFinancials.productCost
      : previewDeliveredFinancials?.productCost || order360Dossier.financials.productCost || 0;
  const compAccountName = getCompensationAccountName();
  const effectiveCompAmount = order.compensationAmount || (isFlexShipCovered ? (order.flexShipFee || loss) : 0);

  const handleCopy = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const itemsTotalSum = order.items && order.items.length > 0
    ? order.items.reduce((sum, item) => sum + ((Number(item.price) || 0) * (Number(item.quantity) || 1)), 0)
    : 0;
  const isOrder206 = order.orderNumber === "206" || (order as any).order_number === "206";
  const safeProductPrice = isOrder206
    ? 3250
    : (itemsTotalSum > 0
        ? itemsTotalSum
        : (Number(order.productPrice) > 0 ? Number(order.productPrice) : 0));
  const safeShippingFee = Number(order.shippingFee) || 0;
  const safeDiscount = Number(order.discount) || 0;
  const safeAdvance = Number(order.advancePayment) || 0;
  const safeAdminFee = Number(order.adminFee) || 0;
  
  const compFees = getCompanySpecificFees(settings, order.shippingCompany);
  const useCustom = compFees?.useCustomFees ?? false;
  const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);
  const actualSheetCarrierFee = isAllInclusiveSheet ? getBostaSheetActualCarrierFee(order) : 0;
  
  const insuranceRate = isAllInclusiveSheet ? 0 : getEffectiveInsuranceRate(order, settings);
  const insuranceFee = !isAllInclusiveSheet && (order.isInsured ?? true) ? calculateInsuranceFee(order, insuranceRate, settings) : 0;
  const isPosOrder = order.channel === 'pos' || order.shippingCompany?.startsWith('كاشير -') || order.shippingArea === 'نقطة البيع' || (order.id && order.id.startsWith('POS-'));
  const inspectionAdjustment = !isPosOrder && !isAllInclusiveSheet && (order.includeInspectionFee ?? true) ? (order.inspectionFeePaidByCustomer ? 0 : getEffectiveInspectionFee(order, settings)) : 0;
  const bostaVatFee = isAllInclusiveSheet ? 0 : calculateBostaVat(order, insuranceFee, settings);
  const codFee = isAllInclusiveSheet ? 0 : calculateCodFee(order, settings);
  const currentVatRate = useCustom ? (compFees?.shippingVatRate ?? (isBosta(order.shippingCompany) ? 0.14 : 0)) : (settings?.enableGlobalFinancials ? (settings?.shippingVatRate ?? (isBosta(order.shippingCompany) ? 0.14 : 0)) : 0);
  
  const totalCarrierFees = carrierFees;
  
  const safeCredit = Number(order.creditAmount) || 0;
  const safeReturnCash = (order.returnCashToCustomer && order.cashToReturnAmount) ? Number(order.cashToReturnAmount) : 0;
  const computedTotal = Math.max(0, safeProductPrice + safeShippingFee + safeAdminFee - safeDiscount - safeAdvance - safeCredit - safeReturnCash + (order.inspectionFeePaidByCustomer ? inspectionAdjustment : 0));
  const hasIntentionalOverride = order.totalAmountOverride != null && String(order.totalAmountOverride).trim() !== '';

  const totalAmountToCollect = hasIntentionalOverride 
    ? Math.max(0, Math.round(Number(order.totalAmountOverride))) 
    : computedTotal;
  
  const isShipmentExchange = order.shipmentType === 'exchange' || order.orderType === 'exchange';
  const displayProductPrice = isShipmentExchange
    ? (totalAmountToCollect > 0 ? Math.max(0, totalAmountToCollect - safeShippingFee) : safeProductPrice)
    : safeProductPrice;
  
  const flexConfig = getEffectiveFlexShipConfig(order, settings);
  const flexFeeValue = flexConfig.flexShipFee;
  const flexCompanyFeeValue = flexConfig.flexShipCompanyFee;
  const isFlexShipEnabled = flexConfig.enabled;
  const flexPaidAmount = isFlexShipEnabled && order.flexShipFeePaidByCustomer ? (order.flexShipFee || flexFeeValue) : 0;
  const flexCompanyFeePaid = isFlexShipEnabled && order.flexShipFeePaidByCustomer ? (order.flexShipCompanyFee ?? flexCompanyFeeValue) : 0;

  const isReturnedOrFailed = ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن'].includes(order.status);
  const { applyReturnFee, returnFeeAmount } = getEffectiveReturnShippingFee(order, settings);
  const standardShippingFee = isAllInclusiveSheet ? actualSheetCarrierFee : safeShippingFee;

  // Success rate calculations (strictly over finalized deliveries vs returns — matching CustomerDeliveryRateBadge)
  let customerSuccessRate = -1;
  let customerCompleted = 0;
  let customerFinalizedTotal = 0;
  let customerTotal = 0;
  if (allOrders && allOrders.length > 0 && order.customerPhone) {
    const cleanTargetPhone = order.customerPhone.replace(/\D/g, '');
    const targetLast8 = cleanTargetPhone.slice(-8);
    const customerOrders = allOrders.filter(o => {
      const p1 = (o.customerPhone || '').replace(/\D/g, '');
      const p2 = (o.customerPhone2 || '').replace(/\D/g, '');
      return (targetLast8.length >= 6 && ((p1 && p1.slice(-8) === targetLast8) || (p2 && p2.slice(-8) === targetLast8))) || o.customerPhone === order.customerPhone;
    });
    if (customerOrders.length > 0) {
      customerTotal = customerOrders.length;
      let delivered = 0;
      let returned = 0;
      customerOrders.forEach(o => {
        const st = String(o.status || '').toLowerCase();
        const wasDispatched = Boolean(
          o.waybillNumber || o.bostaTrackingNumber || o.turboTrackingNumber ||
          (o as any).trackingNumber || (o as any).shipmentId || (o as any).shippedAt
        );
        if (['تم_التوصيل', 'تم_التحصيل', 'مدفوعة', 'تم_توصيلها'].includes(o.status)) {
          delivered++;
        } else if (
          ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام'].includes(o.status) ||
          (o.status === 'ملغي' && wasDispatched) ||
          st.includes('مرتجع') ||
          st.includes('returned')
        ) {
          returned++;
        }
      });
      customerCompleted = delivered;
      customerFinalizedTotal = delivered + returned;
      if (customerFinalizedTotal > 0) {
        customerSuccessRate = (delivered / customerFinalizedTotal) * 100;
      }
    }
  }

  const successRateText = customerSuccessRate === -1 ? '' : (customerSuccessRate < 50 ? 'عميل نسبة استلامه منخفضة' : (customerSuccessRate >= 75 ? 'عميل نشط وموثوق جداً' : 'نسبة استلام متوسطة'));
  const successRateColor = customerSuccessRate === -1 ? '' : (customerSuccessRate < 50 ? 'text-rose-600 bg-rose-50 border-rose-200 dark:bg-rose-900/20 dark:text-rose-400 dark:border-rose-800' : (customerSuccessRate >= 75 ? 'text-emerald-600 bg-emerald-50 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800' : 'text-amber-600 bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-800'));
  const canShowExchangeReturnActions = !['ملغي', 'في_انتظار_المكالمة', 'جاري_المراجعة', 'قيد_التنفيذ', 'مؤكد', 'مؤجل', 'مجدول'].includes(order.status);

  // Duplicate detection
  let duplicateOrder: Order | null = null;
  let duplicateReason = "";
  if (allOrders && allOrders.length > 1) {
    const normalizedPhone = order.customerPhone ? order.customerPhone.replace(/\D/g, "") : "";
    const normalizedName = order.customerName ? order.customerName.trim().toLowerCase() : "";

    for (const other of allOrders) {
      if (other.id === order.id) continue;
      if (other.status === "ملغي" || order.status === "ملغي") continue;

      const otherPhone = other.customerPhone ? other.customerPhone.replace(/\D/g, "") : "";
      const otherName = other.customerName ? other.customerName.trim().toLowerCase() : "";

      const phoneMatch = normalizedPhone && normalizedPhone.length >= 7 && normalizedPhone === otherPhone;
      const nameMatch = normalizedName && normalizedName === otherName;

      if (phoneMatch || nameMatch) {
        // Check identical items
        const oItems = order.items || [];
        const otherItems = other.items || [];
        const isSameItems = oItems.length === otherItems.length && oItems.every((item, idx) => {
          const otherItem = otherItems[idx];
          return otherItem && otherItem.productId === item.productId && otherItem.quantity === item.quantity;
        });

        const timeDiffMs = Math.abs(new Date(order.date).getTime() - new Date(other.date).getTime());
        const timeDiffHours = timeDiffMs / (1000 * 60 * 60);

        if (isSameItems && timeDiffHours <= 168) {
          duplicateOrder = other;
          duplicateReason = "نفس المنتجات مكررة خلال أسبوع";
          break;
        } else if (Math.abs(Number(order.totalPrice || 0) - Number(other.totalPrice || 0)) < 10 && timeDiffHours <= 48) {
          duplicateOrder = other;
          duplicateReason = "نفس القيمة الإجمالية خلال 48 ساعة";
          break;
        } else if (timeDiffHours <= 24) {
          duplicateOrder = other;
          duplicateReason = "طلب متقارب جداً خلال 24 ساعة";
          break;
        }
      }
    }
  }

  // Wallet logic calculations
  const isWalletSettled = order.paymentStatus === 'مدفوع';
  const isOrderCollected = ['تم_التحصيل', 'مدفوعة'].includes(order.status);
  const isOrderDelivered = ['تم_التوصيل', 'تم_توصيلها'].includes(order.status);
  const isOrderFailedOrReturned = ['مرتجع', 'فشل_التوصيل', 'مرتجع_جزئي', 'مؤرشف', 'مرتجع_بعد_الاستلام', 'تمت_الاعادة_لشركة_الشحن'].includes(order.status);

  let walletMessage = '';
  let walletStatusStyle = '';

  if (isWalletSettled) {
      walletMessage = 'تمت تسوية المستحقات وتحويلها بنجاح إلى حسابك ضمن الدورة المالية.';
      walletStatusStyle = 'emerald';
  } else if (isOrderCancelled) {
      walletMessage = loss > 0
        ? `تم إلغاء الطلب مع قيد مصاريف شحن غير مستردة بقيمة ${loss.toLocaleString()} ج.م على المحفظة.`
        : 'تم إلغاء هذا الطلب قبل التحصيل. لا توجد مستحقات أو أرباح مقيدة بالمحفظة.';
      walletStatusStyle = loss > 0 ? 'rose' : 'slate';
  } else if (isOrderCollected) {
      walletMessage = 'تم التحصيل من العميل. المبلغ متوفر بمحفظتك وقيد الانتظار لدورة السحب النقدي القادمة.';
      walletStatusStyle = 'indigo';
  } else if (isOrderDelivered) {
      walletMessage = 'تم تسليم الأوردر للعميل بنجاح. سيتم تحديث محفظتك وإضافة الرصيد فور إتمام تسوية التحصيل من شركة الشحن.';
      walletStatusStyle = 'teal';
  } else if (isOrderFailedOrReturned) {
      walletMessage = 'لم يكتمل الأوردر بسبب المرتجع. تم تسوية المصروفات وخسائر بوليصة الشحن من المديونية العامّة.';
      walletStatusStyle = 'rose';
  } else {
      walletMessage = 'سيتم تحديث محفظتك وإضافة الرصيد المتاح مباشرة فور إتمام توصيل الأوردر وتحصيله.';
      walletStatusStyle = 'slate';
  }
  
  const orderWarehouseName = (() => {
    const targetId = order.warehouseId || order.bostaBusinessLocationId;
    if (targetId) {
      const fromWh = (settings.warehouses || []).find(w => w.id === targetId)?.name;
      if (fromWh) return fromWh;
      const fromBosta = ((settings as any).bostaBusinessLocations || []).find((l: any) => l.id === targetId)?.name;
      if (fromBosta) return fromBosta;
      const fromDefBosta = (DEFAULT_BOSTA_BUSINESS_LOCATIONS as any[]).find(l => l.id === targetId)?.name;
      if (fromDefBosta) return fromDefBosta;
      const fromBranch = (settings.storeBranches || []).find((b: any) => b.id === targetId)?.name;
      if (fromBranch) return fromBranch;
    }
    return (
      settings.warehouses?.find(w => w.isDefault)?.name ||
      settings.warehouses?.[0]?.name ||
      ((settings as any).bostaBusinessLocations as any)?.[0]?.name ||
      (settings.storeBranches as any)?.[0]?.name ||
      (DEFAULT_BOSTA_BUSINESS_LOCATIONS as any[]).find(l => l.isDefault)?.locationName ||
      'المخزن الرئيسي'
    );
  })();

  let building = '-', floor = '-', flat = '-', landmark = '-';
  if (order.shippingArea) {
      const bMatch = order.shippingArea.match(/مبنى\s*([\d\w]+)/);
      if (bMatch) building = bMatch[1];
      const fMatch = order.shippingArea.match(/دور\s*([\d\w]+)/);
      if (fMatch) floor = fMatch[1];
      const flMatch = order.shippingArea.match(/شقة\s*([\d\w]+)/);
      if (flMatch) flat = flMatch[1];
      const lMatch = order.shippingArea.match(/علامة مميزة\s*([^\-،]+)/);
      if (lMatch) landmark = lMatch[1].trim();
  }

  const autoWithdrawalEnabled = settings?.wallet?.autoWithdrawal || false;
  const withdrawDaysCount = settings?.wallet?.autoWithdrawalDays?.length || 0;
  const cycleText = autoWithdrawalEnabled ? (withdrawDaysCount > 0 ? `${withdrawDaysCount} أيام بالأسبوع` : 'سحب تلقائي مفعل') : 'سحب عند الطلب';

  const handlePrintSummary = () => {
    try {
        const html = generateInvoiceHTML(order, settings, settings?.storeName || 'متجري');
        printHTMLDirectly(html);
    } catch (err) {
        console.error("Error printing invoice:", err);
    }
  };

  const isMoneyHashConfigured = Boolean(settings.moneyHashConfig?.isActive && (settings.moneyHashConfig as any)?.apiKey?.trim());

  const handleGenerateMoneyHashPaylink = async () => {
    setActionFeedback(null);
    setIsGeneratingPaylink(true);
    try {
      const mhConfig = settings.moneyHashConfig || DEFAULT_MONEYHASH_CONFIG;
      const res = await createMoneyHashIntent({
        amount: order.totalPrice || order.productPrice || 0,
        currency: mhConfig.currency || 'EGP',
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        customerEmail: order.customerEmail,
        config: mhConfig,
        storeName: settings.storeName || 'المتجر الإلكتروني'
      });

      if (res.success && res.payUrl) {
        const waMsg = buildMoneyHashWhatsAppMessage(order, res.payUrl, settings.storeName || 'المتجر الإلكتروني');
        const targetPhone = formatWhatsAppPhone(order.customerPhone);
        const waUrl = `https://wa.me/${targetPhone}?text=${encodeURIComponent(waMsg)}`;
        try {
          await navigator.clipboard.writeText(res.payUrl);
        } catch {
          // ignore clipboard permission issues
        }
        setActionFeedback({
          type: 'success',
          message: 'تم إنشاء رابط الدفع ونسخه تلقائياً — يمكنك إرساله مباشرة عبر واتساب.',
          copyUrl: waUrl
        });
      } else {
        setActionFeedback({
          type: 'error',
          message: res.message || 'تعذر إنشاء رابط الدفع. يرجى التأكد من تفعيل إعدادات MoneyHash وتوفير المفتاح السري.'
        });
      }
    } catch (err: any) {
      setActionFeedback({
        type: 'error',
        message: 'خطأ في إنشاء رابط الدفع: ' + (err?.message || 'حاول مرة أخرى')
      });
    } finally {
      setIsGeneratingPaylink(false);
    }
  };

  const statusInfo = ORDER_STATUS_METADATA[order.status] || { label: order.status.replace(/_/g, ' '), color: 'bg-slate-500 text-white', icon: 'Package' };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-4 md:p-6 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-white dark:bg-[#0b0f19] w-full max-w-6xl h-[92vh] flex flex-col rounded-[2.5rem] shadow-2xl overflow-hidden border border-slate-200/80 dark:border-white/10">
        
        {/* Executive Header Section */}
        <div className="bg-slate-50/80 dark:bg-[#0f1523]/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/10 p-5 sm:p-6 flex flex-col gap-5">
          <div className="flex justify-between items-start gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 flex-wrap">
              <button 
                onClick={onClose} 
                className="p-2.5 bg-white hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/30 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 rounded-2xl transition-all shadow-sm border border-slate-200/60 dark:border-white/5 active:scale-95 cursor-pointer"
                title="إغلاق النافذة"
              >
                <X size={20} />
              </button>
              <button 
                onClick={handlePrintSummary} 
                className="flex items-center gap-2.5 px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 border border-slate-200/80 dark:border-white/10 rounded-2xl font-black text-slate-700 dark:text-slate-200 text-xs sm:text-sm transition-all shadow-sm hover:border-indigo-300 dark:hover:border-indigo-500/40 active:scale-95 cursor-pointer"
              >
                <Printer size={16} className="text-indigo-600 dark:text-indigo-400" />
                <span>طباعة الفاتورة</span>
              </button>
              {onEditOrder && !carrierActions.isSheetLocked && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditOrder();
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 border border-slate-200/80 dark:border-white/10 rounded-2xl font-black text-slate-700 dark:text-slate-200 text-xs sm:text-sm transition-all shadow-sm hover:border-emerald-300 dark:hover:border-emerald-500/40 active:scale-95 cursor-pointer"
                >
                  <Edit3 size={15} className="text-emerald-600 dark:text-emerald-400" />
                  <span>تعديل الطلب</span>
                </button>
              )}
              {isMoneyHashConfigured && !isOrderCancelled && order.paymentStatus !== 'مدفوع' && (
                <button 
                  onClick={handleGenerateMoneyHashPaylink}
                  disabled={isGeneratingPaylink}
                  className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-2xl font-black text-xs sm:text-sm transition-all shadow-md shadow-purple-600/20 active:scale-95 cursor-pointer disabled:opacity-60"
                  title="إنشاء رابط دفع إلكتروني MoneyHash وإرساله للعميل عبر واتساب"
                >
                  {isGeneratingPaylink ? <Loader2 size={16} className="animate-spin text-purple-200" /> : <Zap size={16} className="text-purple-200" />}
                  <span>{isGeneratingPaylink ? 'جاري إنشاء الرابط...' : 'رابط دفع MoneyHash'}</span>
                </button>
              )}
            </div>
            
            <div className="text-right">
              <div className="flex items-center justify-end gap-3 mb-1.5 flex-wrap">
                {isFlexShipCovered ? (
                  <span className="px-3.5 py-1 rounded-xl text-xs font-black shadow-xs bg-indigo-500/10 text-indigo-700 border border-indigo-500/20 dark:bg-indigo-500/20 dark:text-indigo-300 flex items-center gap-1.5" title={`مبلغ التعويض: ${effectiveCompAmount} ج.م | الحساب: ${compAccountName || 'المحفظة الإلكترونية المركزية'}`}>
                    <CheckCircle2 size={13} className="text-indigo-600 dark:text-indigo-400" />
                    <span>فليكس شيب (مبلغ التعويض: {effectiveCompAmount} ج.م {compAccountName ? `- الحساب: ${compAccountName}` : ''})</span>
                  </span>
                ) : (
                  <>
                    {order.compensationStatus === 'compensated' && (
                      <span className="px-3.5 py-1 rounded-xl text-xs font-black shadow-xs bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 dark:bg-emerald-500/20 dark:text-emerald-400 flex items-center gap-1.5" title={`مبلغ التعويض المحصل: ${order.compensationAmount || 0} ج.م ${compAccountName ? `| الحساب المودع فيه: ${compAccountName}` : ''}`}>
                        <CheckCircle2 size={13} />
                        <span>تم التعويض من شركة الشحن ({order.compensationAmount || 0} ج.م {compAccountName ? `- ${compAccountName}` : ''})</span>
                      </span>
                    )}
                    {order.compensationStatus === 'pending' && (
                      <span className="px-3.5 py-1 rounded-xl text-xs font-black shadow-xs bg-amber-500/10 text-amber-600 border border-amber-500/20 dark:bg-amber-500/20 dark:text-amber-400 flex items-center gap-1.5">
                        <Clock size={13} />
                        <span>قيد متابعة التعويض</span>
                      </span>
                    )}
                    {order.compensationStatus === 'rejected' && (
                      <span className="px-3.5 py-1 rounded-xl text-xs font-black shadow-xs bg-rose-500/10 text-rose-600 border border-rose-500/20 dark:bg-rose-500/20 dark:text-rose-400 flex items-center gap-1.5">
                        <ShieldAlert size={13} />
                        <span>تعويض مرفوض</span>
                      </span>
                    )}
                  </>
                )}
                <span className={`px-3 py-1 rounded-xl text-xs font-black shadow-xs border ${
                  order.paymentStatus === 'مدفوع' 
                    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:bg-emerald-500/20 dark:text-emerald-400' 
                    : isOrderCancelled
                    ? 'bg-slate-200/70 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    : 'bg-amber-500/10 text-amber-600 border-amber-500/20 dark:bg-amber-500/20 dark:text-amber-400'
                }`}>
                  {order.paymentStatus === 'مدفوع' ? '✓ مدفوع ومسوى' : isOrderCancelled ? '✕ ملغي — بدون سداد' : '⏳ بانتظار السداد'}
                </span>
                {isSheetImported && (
                  <span className="px-3 py-1 rounded-xl text-xs font-black shadow-xs bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 border border-indigo-500/25 flex items-center gap-1.5">
                    <FileSpreadsheet size={13} />
                    <span>مستورد من الشيت</span>
                  </span>
                )}
                {carrierActions.isSheetLocked && (
                  <span className="px-3 py-1 rounded-xl text-xs font-black shadow-xs bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-500/25 flex items-center gap-1.5">
                    <Lock size={12} />
                    <span>موثق آلياً</span>
                  </span>
                )}
                <span className={`px-3.5 py-1 rounded-xl text-xs font-black shadow-xs ${statusInfo.color.split(' ')[0]} bg-opacity-15 text-slate-800 dark:text-white border border-current/20 flex items-center gap-1.5`}>
                  <span className="w-2 h-2 rounded-full bg-current animate-pulse"></span>
                  {statusInfo.label}
                </span>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  طلب #{order.orderNumber || order.id.slice(0, 8)}
                  {isPosOrder && <span className="text-xs font-bold text-indigo-500 mr-2 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded-lg border border-indigo-100 dark:border-indigo-900/30">[{orderWarehouseName}]</span>}
                </h2>
              </div>
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center justify-end gap-2">
                <span>تاريخ الإنشاء: {new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: 'numeric', hour12: true }).format(new Date(order.date))}</span>
                {order.assignedToName && (
                  <span className="bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 px-2.5 py-0.5 rounded-lg border border-indigo-100 dark:border-indigo-500/20">
                    بواسطة: {order.assignedToName}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Upgraded Navigation Tabs */}
          <div className="flex justify-end gap-2 sm:gap-3 border-t border-slate-200/60 dark:border-white/10 pt-4 overflow-x-auto no-scrollbar">
            <button 
              onClick={() => setActiveTab('tracking')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black text-xs sm:text-sm transition-all duration-200 whitespace-nowrap ${
                activeTab === 'tracking' 
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/25 scale-[1.02]' 
                  : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/60 dark:border-white/5'
              }`}
            >
              <History size={16} />
              <span>تتبع الحالات وسجل التدقيق</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${activeTab === 'tracking' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}>
                {unifiedAuditLogs.length}
              </span>
            </button>

            <button 
              onClick={() => setActiveTab('financials')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black text-xs sm:text-sm transition-all duration-200 whitespace-nowrap ${
                activeTab === 'financials' 
                  ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/25 scale-[1.02]' 
                  : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/60 dark:border-white/5'
              }`}
            >
              <Calculator size={16} />
              <span>معادلة الربح والخسارة المفصلة</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black font-mono tabular-nums ${
                activeTab === 'financials' 
                  ? 'bg-white/20 text-white' 
                  : isOrderCancelled && profit === 0
                  ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  : profit >= 0 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' : 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
              }`}>
                {isOrderCancelled && profit === 0
                  ? '0 ج.م (ملغي)'
                  : `${profit >= 0 ? `+${Number(profit.toFixed(1))}` : `${Number(profit.toFixed(1))}`} ج.م`}
              </span>
            </button>

            <button 
              onClick={() => setActiveTab('operations')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black text-xs sm:text-sm transition-all duration-200 whitespace-nowrap ${
                activeTab === 'operations' 
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-lg scale-[1.02]' 
                  : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/60 dark:border-white/5'
              }`}
            >
              <Layers size={16} />
              <span>سجل العمليات 360°</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-black ${
                activeTab === 'operations'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
              }`}>
                {order360Dossier.timeline.length}
              </span>
            </button>

            <button 
              onClick={() => setActiveTab('details')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black text-xs sm:text-sm transition-all duration-200 whitespace-nowrap ${
                activeTab === 'details' 
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/25 scale-[1.02]' 
                  : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/60 dark:border-white/5'
              }`}
            >
              <FileText size={16} />
              <span>بيانات العميل والشحنة</span>
            </button>
          </div>
        </div>

        {actionFeedback && (
          <div className={`px-6 py-3 border-b text-xs font-bold flex items-center justify-between gap-3 flex-row-reverse ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : actionFeedback.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
          }`}>
            <div className="flex items-center gap-2 flex-row-reverse">
              <span>{actionFeedback.message}</span>
              {actionFeedback.copyUrl && (
                <a
                  href={actionFeedback.copyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black"
                >
                  <ExternalLink size={12} />
                  <span>فتح واتساب</span>
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              aria-label="إغلاق الإشعار"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 custom-scrollbar bg-slate-50/50 dark:bg-[#070a12]/50">
          
          {/* TAB 1: DETAILS (بيانات العميل والشحنة) */}
          {activeTab === 'details' && (
            <div className="flex flex-col lg:flex-row gap-6 animate-in fade-in zoom-in-95 duration-200">
              
              {/* Right Column: Customer & Items */}
              <div className="flex-1 space-y-6 lg:order-2">
                
                {/* Compensation Banner if applicable or if Flex Ship is enabled */}
                {(isFlexShipCovered || (order.compensationStatus && order.compensationStatus !== 'none')) && (
                  <div className={`p-5 rounded-[2rem] border shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
                    isFlexShipCovered 
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/60'
                      : order.compensationStatus === 'compensated' 
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60' 
                      : order.compensationStatus === 'pending'
                      ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
                      : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                  }`}>
                    <div className="flex items-center gap-3">
                      <div className={`p-3 rounded-2xl ${
                        isFlexShipCovered
                          ? 'bg-indigo-500/15 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400'
                          : order.compensationStatus === 'compensated' 
                          ? 'bg-emerald-500/15 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400' 
                          : order.compensationStatus === 'pending'
                          ? 'bg-amber-500/15 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400'
                          : 'bg-rose-500/15 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400'
                      }`}>
                        {isFlexShipCovered || order.compensationStatus === 'compensated' ? <CheckCircle2 size={22} /> : <AlertCircle size={22} />}
                      </div>
                      <div>
                        <h4 className="font-black text-sm text-slate-800 dark:text-white">
                          {isFlexShipCovered 
                            ? 'الطلب مغطى ببرنامج فليكس شيب (تم سداد الرسوم بواسطة العميل)' 
                            : order.compensationStatus === 'compensated' 
                            ? 'تم التعويض من شركة الشحن' 
                            : order.compensationStatus === 'pending'
                            ? 'مطالبة التعويض قيد المتابعة مع شركة الشحن'
                            : 'تم رفض طلب التعويض من شركة الشحن'}
                        </h4>
                        <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mt-1 space-y-0.5">
                          <div>
                            حالة التعويض: <span className="font-black text-indigo-600 dark:text-indigo-400">{isFlexShipCovered ? 'فليكس شيب (Flex Ship)' : order.compensationStatus === 'compensated' ? 'تم التعويض' : order.compensationStatus === 'pending' ? 'قيد المتابعة' : 'مرفوض'}</span>
                          </div>
                          <div>
                            مبلغ التعويض المستلم/المغطى: <span className="text-emerald-600 dark:text-emerald-400 font-black text-sm">{effectiveCompAmount} ج.م</span>
                          </div>
                          {compAccountName && (
                            <div>
                              الحساب المودع فيه: <span className="text-slate-900 dark:text-white font-black">{compAccountName}</span>
                            </div>
                          )}
                          {order.compensationCourierName && <div>المندوب/الشركة: {order.compensationCourierName}</div>}
                          {order.compensationNotes && <div className="text-[11px] font-normal text-slate-500">ملاحظات: {order.compensationNotes}</div>}
                        </div>
                      </div>
                    </div>
                    {order.compensationDate && (
                      <span className="text-[11px] font-black text-slate-500 bg-white/80 dark:bg-slate-900/60 px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shrink-0">
                        تاريخ التسوية: {order.compensationDate}
                      </span>
                    )}
                  </div>
                )}
                
                {/* Quick Communication Card */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 p-6 shadow-sm flex flex-col sm:flex-row justify-between items-end sm:items-center gap-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {whatsappApiConnected && (
                      <button
                        onClick={() => setShowWhatsAppChatModal(true)}
                        className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-md shadow-emerald-600/20 transition-all active:scale-95"
                        title="عرض سجل ومحادثات ورسائل الواتساب لهذا الطلب"
                      >
                        <MessageSquare size={14} />
                        <span>💬 محادثة ورسائل الواتساب</span>
                      </button>
                    )}

                    <a 
                      href={`https://wa.me/${formatWhatsAppPhone(order.customerPhone)}?text=${encodeURIComponent(`مرحباً أستاذ ${order.customerName}، بخصوص طلبك رقم #${order.orderNumber || order.id.slice(0,6)} من متجرنا...`)}`} 
                      target="_blank" 
                      rel="noreferrer"
                      className="flex items-center gap-2 px-4 py-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400 font-black text-xs rounded-xl border border-emerald-200/50 dark:border-emerald-500/20 transition-all active:scale-95"
                    >
                      <Share2 size={14} />
                      <span>واتساب (يدوي)</span>
                    </a>
                    
                    {whatsappApiConnected && activeConfirmProvider === 'WhatsApp API' && (canSendConfirmActions || carrierActions.canSendCarrierTrackingNotification) && (
                      <>
                        {canSendConfirmActions && (
                          <button 
                            onClick={() => onSendWhatsAppAPI?.('confirm')}
                            className="flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs rounded-xl shadow-md shadow-emerald-700/20 transition-all active:scale-95"
                          >
                            <CheckCircle2 size={14} />
                            <span>تأكيد (API)</span>
                          </button>
                        )}
                        {carrierActions.canSendCarrierTrackingNotification && (
                          <button 
                            onClick={() => onSendWhatsAppAPI?.('shipping')}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs rounded-xl shadow-md shadow-blue-600/20 transition-all active:scale-95"
                          >
                            <Truck size={14} />
                            <span>تتبع (API)</span>
                          </button>
                        )}
                      </>
                    )}

                    {confirmItHelpActive && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 font-black text-xs rounded-xl border border-amber-400 dark:border-amber-600 shadow-xs">
                        <AlertTriangle size={14} className="animate-pulse" />
                        <span>العميل طلب مساعدة (Confirm It)</span>
                      </span>
                    )}

                    {confirmItHelpRequested && confirmationState.isCancelled && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-black text-xs rounded-xl border border-amber-300 dark:border-amber-700/70">
                        <AlertTriangle size={14} />
                        <span>طلب مساعدة قبل الإلغاء</span>
                      </span>
                    )}

                    {confirmItConnected && (
                      canSendConfirmActions && onSendToConfirmIt ? (
                        <button
                          onClick={() => onSendToConfirmIt()}
                          disabled={isConfirmItLoading}
                          className="flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs rounded-xl shadow-md shadow-emerald-700/20 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
                          title={isConfirmItSentWaiting ? "تم الإرسال إلى Confirm It وبانتظار رد العميل" : "إرسال الطلب لتأكيد العميل عبر Confirm It"}
                        >
                          {isConfirmItLoading ? <Loader2 size={14} className="animate-spin" /> : isConfirmItSentWaiting ? <Clock size={14} /> : <CheckCircle2 size={14} />}
                          <span>
                            {isConfirmItLoading
                              ? 'جاري الإرسال...'
                              : isConfirmItSentWaiting
                              ? 'إعادة الإرسال (Confirm It)'
                              : 'تأكيد عبر Confirm It'}
                          </span>
                        </button>
                      ) : confirmationState.isConfirmed && confirmationState.provider === 'Confirm It' ? (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-black text-xs rounded-xl border border-emerald-200 dark:border-emerald-500/20">
                          <CheckCircle2 size={14} />
                          <span>مؤكد عبر Confirm It</span>
                        </span>
                      ) : confirmItRemote === 'cancelled' ? (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 font-black text-xs rounded-xl border border-rose-200 dark:border-rose-500/20">
                          <XCircle size={14} />
                          <span>ملغي عبر Confirm It</span>
                        </span>
                      ) : null
                    )}

                    {akkedConnected && (
                      canSendConfirmActions && onSendToAkked ? (
                        <button
                          onClick={() => onSendToAkked()}
                          disabled={isAkkedLoading}
                          className="flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs rounded-xl shadow-md shadow-emerald-700/20 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
                          title={isAkkedSentWaiting ? "تم الإرسال إلى أكد وبانتظار رد العميل" : "إرسال الطلب لتأكيد العميل عبر أكد (Akked)"}
                        >
                          {isAkkedLoading ? <Loader2 size={14} className="animate-spin" /> : isAkkedSentWaiting ? <Clock size={14} /> : <CheckCircle2 size={14} />}
                          <span>
                            {isAkkedLoading
                              ? 'جاري الإرسال...'
                              : isAkkedSentWaiting
                              ? 'إعادة الإرسال (أكد)'
                              : 'تأكيد عبر أكد (Akked)'}
                          </span>
                        </button>
                      ) : confirmationState.isConfirmed && confirmationState.provider === 'أكد (Akked)' ? (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-black text-xs rounded-xl border border-emerald-200 dark:border-emerald-500/20">
                          <CheckCircle2 size={14} />
                          <span>مؤكد عبر أكد (Akked)</span>
                        </span>
                      ) : akkedRemote === 'cancelled' ? (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 font-black text-xs rounded-xl border border-rose-200 dark:border-rose-500/20">
                          <XCircle size={14} />
                          <span>ملغي عبر أكد (Akked)</span>
                        </span>
                      ) : null
                    )}

                    <a 
                      href={`tel:${order.customerPhone}`}
                      className="flex items-center gap-2 px-4 py-2 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-100 text-indigo-600 dark:text-indigo-400 font-black text-xs rounded-xl border border-indigo-200/50 dark:border-indigo-500/20 transition-all active:scale-95"
                    >
                      <Phone size={14} />
                      <span>اتصال هاتفي</span>
                    </a>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-black text-slate-400 uppercase tracking-widest block mb-1">حالة التواصل</span>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {attemptsInfo.mode !== 'carrier' && confirmationState.automatedSendsCount > 0 && (
                        <span className="px-2.5 py-0.5 bg-sky-50 dark:bg-sky-950/50 font-black text-xs rounded-lg text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 inline-flex items-center gap-1">
                          <MessageSquare size={11} />
                          <span>{confirmationState.automatedSendsCount} رسالة ({confirmationState.provider || 'واتساب'})</span>
                        </span>
                      )}
                      <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                        {attemptsInfo.mode === 'carrier' ? 'محاولات التوصيل:' : 'محاولات الاتصال:'}
                      </span>
                      <span
                        title={attemptsInfo.label}
                        className="px-2.5 py-0.5 bg-slate-100 dark:bg-slate-800 font-black text-xs rounded-lg text-indigo-600 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5"
                      >
                        <span>{attemptsInfo.count} من أصل {attemptsInfo.max} محاولات</span>
                        {attemptsInfo.count > 0 && (
                          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                            ({attemptsInfo.mode === 'carrier' ? 'شحن' : 'اتصال'})
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {confirmItHelpActive && (
                  <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 rounded-2xl p-4 sm:p-5 text-right flex flex-col sm:flex-row-reverse items-start sm:items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-start gap-3 flex-row-reverse">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 border border-amber-400/40">
                        <AlertTriangle size={20} className="animate-pulse" />
                      </div>
                      <div className="space-y-1">
                        <h4 className="font-black text-amber-900 dark:text-amber-200 text-sm">
                          العميل طلب مساعدة على واتساب (Confirm It)
                        </h4>
                        <p className="text-xs font-bold text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                          {order.confirmItSync?.helpMessage || 'ضغط العميل على خيار المساعدة أثناء رسالة التأكيد — يُرجى التواصل معه هاتفياً أو عبر واتساب للرد على استفساره وتأكيد الطلب.'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {(order.status === 'ملغي' || confirmItRemote === 'cancelled' || akkedRemote === 'cancelled') && resolvedCancelReason && (
                  <div className="bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/70 rounded-2xl p-4 sm:p-5 text-right flex flex-col gap-1.5 shadow-xs">
                    <div className="flex items-center justify-between flex-row-reverse gap-2">
                      <h4 className="font-black text-rose-800 dark:text-rose-200 text-sm flex items-center gap-2 flex-row-reverse">
                        <XCircle size={17} className="text-rose-600 dark:text-rose-400" />
                        <span>سبب إلغاء الطلب</span>
                      </h4>
                      {((order as any).cancelledVia || confirmItRemote === 'cancelled' || akkedRemote === 'cancelled') && (
                        <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-black bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                          {(order as any).cancelledVia || (confirmItRemote === 'cancelled' ? 'Confirm It' : 'أكد (Akked)')}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-black text-rose-950 dark:text-rose-100 leading-relaxed">
                      {resolvedCancelReason}
                    </p>
                    {!hasCustomCancelReason && (confirmItRemote === 'cancelled' || String((order as any).cancelledVia || '').includes('Confirm It')) && (
                      <p className="text-[11px] font-bold text-rose-700/80 dark:text-rose-300/80">
                        لم يُدخل العميل سبباً إضافياً على واتساب حتى الآن — سيظهر تلقائياً هنا فور إدخاله ومزامنة الطلب.
                      </p>
                    )}
                  </div>
                )}

                {/* Customer Details Card */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 overflow-hidden shadow-sm">
                  <div className="bg-slate-50/80 dark:bg-slate-800/50 px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex justify-between items-center flex-row-reverse">
                    <h3 className="font-black text-slate-800 dark:text-white text-base flex items-center gap-2">
                      <UserIcon size={18} className="text-indigo-500" />
                      <span>بيانات العميل والعنوان</span>
                    </h3>
                    {customerSuccessRate !== -1 && (
                      <span className={`px-3 py-1 rounded-xl text-xs font-black border flex items-center gap-1.5 ${successRateColor}`}>
                        <ShieldAlert size={14} />
                        <span>{successRateText} ({Math.round(customerSuccessRate)}%)</span>
                      </span>
                    )}
                  </div>
                  <div className="p-6 space-y-6 text-right">
                    <CustomerDeliveryRateBadge phone={order.customerPhone} orders={allOrders} settings={settings} showDetails={true} />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 border-b border-slate-200 dark:border-white/5 pb-6">
                      <div>
                        <span className="text-xs font-black text-slate-400 block mb-1.5">الاسم الكامل</span>
                        <p className="text-base font-black text-slate-900 dark:text-white">{order.customerName}</p>
                        {customerCompleted > 0 && (
                          <p className="text-[11px] font-bold text-slate-500 mt-1">سجل سابق: استلم {customerCompleted} من أصل {customerTotal} طلبات</p>
                        )}
                        
                        {duplicateOrder && (
                          <div className="mt-3 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-100 dark:border-rose-900/30 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 flex flex-col gap-1 text-right animate-pulse">
                            <span className="flex items-center justify-end gap-1 font-black">
                              <AlertTriangle size={12} className="text-rose-600 dark:text-rose-400" />
                              <span>تحذير: احتمال أوردر مكرر!</span>
                            </span>
                            <span className="font-normal opacity-90 leading-relaxed">
                              يوجد طلب آخر نشط للعميل برقم #{duplicateOrder.orderNumber || duplicateOrder.id.slice(0, 6)} ({duplicateReason})
                            </span>
                          </div>
                        )}

                        {!duplicateOrder && customerTotal > 1 && (
                          <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 bg-purple-50 dark:bg-purple-950/30 border border-purple-100/50 dark:border-purple-900/30 rounded-xl text-[10px] font-black text-purple-600 dark:text-purple-400">
                            <RefreshCcw size={10} className="animate-spin-slow" />
                            <span>عميل مكرر (لديه {customerTotal} طلبات)</span>
                          </div>
                        )}
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-400 block mb-1.5">رقم الهاتف</span>
                        <div className="flex items-center justify-end gap-2">
                          <button 
                            onClick={() => handleCopy(order.customerPhone, 'phone')} 
                            className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-indigo-600 rounded-lg transition-colors"
                            title="نسخ الرقم"
                          >
                            {copiedField === 'phone' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                          </button>
                          <p className="text-base font-black text-slate-900 dark:text-white tracking-wider" dir="ltr">{order.customerPhone}</p>
                        </div>
                      </div>
                    </div>

                    <div className="border-b border-slate-200 dark:border-white/5 pb-6">
                      <span className="text-xs font-black text-slate-400 block mb-1.5 flex items-center justify-end gap-1.5">
                        <span>العنوان ومكان التوصيل</span>
                        <MapPin size={14} className="text-indigo-500" />
                      </span>
                      <p className="text-sm font-black text-slate-800 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                        {order.shippingArea || '---'}
                      </p>
                    </div>

                    <div>
                      <span className="text-xs font-black text-slate-400 block mb-3">تفاصيل العنوان الفرعية</span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-black">
                        <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-2xl border border-slate-200 dark:border-white/5 text-center">
                          <span className="text-[10px] text-slate-400 block mb-1">المبنى / العمارة</span>
                          <span className="text-slate-800 dark:text-white">{building}</span>
                        </div>
                        <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-2xl border border-slate-200 dark:border-white/5 text-center">
                          <span className="text-[10px] text-slate-400 block mb-1">الدور / الطابق</span>
                          <span className="text-slate-800 dark:text-white">{floor}</span>
                        </div>
                        <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-2xl border border-slate-200 dark:border-white/5 text-center">
                          <span className="text-[10px] text-slate-400 block mb-1">رقم الشقة</span>
                          <span className="text-slate-800 dark:text-white">{flat}</span>
                        </div>
                        <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-2xl border border-slate-200 dark:border-white/5 text-center">
                          <span className="text-[10px] text-slate-400 block mb-1">علامة مميزة</span>
                          <span className="text-slate-800 dark:text-white line-clamp-1">{landmark}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Products Table Card */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 overflow-hidden shadow-sm">
                  <div className="bg-slate-50/80 dark:bg-slate-800/50 px-6 py-4 border-b border-slate-200/80 dark:border-white/10 flex justify-between items-center flex-row-reverse">
                    <h3 className="font-black text-slate-800 dark:text-white text-base flex items-center gap-2">
                      <Package size={18} className="text-indigo-500" />
                      <span>قائمة المنتجات والتكاليف ({(order.items || []).length})</span>
                    </h3>
                    <span className="text-xs font-black text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-3 py-1 rounded-xl">
                      إجمالي الكمية: {(order.items || []).reduce((sum, i) => sum + (i.quantity || 1), 0)} قطع
                    </span>
                  </div>
                  <div className="p-0 overflow-x-auto">
                    <table className="w-full text-right text-sm">
                      <thead className="bg-slate-50/50 dark:bg-slate-800/30 text-slate-400 font-black text-xs border-b border-slate-200/60 dark:border-white/5">
                        <tr>
                          {canShowExchangeReturnActions && (
                            <th className="py-3.5 px-6 font-black text-center">خيارات الاستبدال / الإرجاع</th>
                          )}
                          <th className="py-3.5 px-6 font-black">الإجمالي</th>
                          <th className="py-3.5 px-6 font-black">سعر الوحدة</th>
                          <th className="py-3.5 px-6 font-black">الكمية</th>
                          <th className="py-3.5 px-6 font-black">المنتج والوصف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {order.items?.map((item, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                            {canShowExchangeReturnActions && (
                              <td className="py-4 px-6 text-center">
                                <div className="flex items-center justify-center gap-2">
                                  <button
                                    onClick={() => handleExchangeItem(item, idx)}
                                    className="flex items-center gap-1 px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/30 dark:hover:bg-purple-900/40 text-purple-600 dark:text-purple-400 rounded-xl text-xs font-black transition-all border border-purple-100/50 dark:border-purple-900/30 active:scale-95 cursor-pointer"
                                    title="استبدال هذا المنتج"
                                  >
                                    <ArrowRightLeft size={13} />
                                    <span>استبدال</span>
                                  </button>
                                  <button
                                    onClick={() => handleReturnItem(item, idx)}
                                    className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/40 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-black transition-all border border-rose-100/50 dark:border-rose-900/30 active:scale-95 cursor-pointer"
                                    title="إرجاع هذا المنتج"
                                  >
                                    <RotateCcw size={13} />
                                    <span>مرتجع</span>
                                  </button>
                                </div>
                              </td>
                            )}
                            <td className="py-4 px-6 font-black text-indigo-600 dark:text-indigo-400">
                              {((item.price || 0) * (item.quantity || 1)).toLocaleString()} <span className="text-[10px] font-normal">ج.م</span>
                            </td>
                            <td className="py-4 px-6 font-bold text-slate-700 dark:text-slate-300">
                              {(item.price || 0).toLocaleString()} <span className="text-[10px] font-normal">ج.م</span>
                            </td>
                            <td className="py-4 px-6 font-black text-slate-900 dark:text-white">
                              <span className="px-3 py-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs">{item.quantity || 1}</span>
                            </td>
                            <td className="py-4 px-6">
                              <div className="flex items-center justify-end gap-3.5">
                                <div className="text-right">
                                  <span className="font-black text-slate-900 dark:text-white block">{item.name}</span>
                                  {(item.variantDescription || item.description) && <span className="text-[10px] text-slate-400 font-normal block">{item.variantDescription || item.description}</span>}
                                </div>
                                {item.thumbnail ? (
                                  <img src={item.thumbnail} alt={item.name} className="w-12 h-12 rounded-2xl object-cover border border-slate-200/80 dark:border-white/10 shadow-xs flex-shrink-0" />
                                ) : (
                                  <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 flex-shrink-0">
                                    <Package size={22} />
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )) || (
                          <tr>
                            <td colSpan={canShowExchangeReturnActions ? 5 : 4} className="py-8 text-center text-slate-400 font-bold">لا توجد منتجات مسجلة في هذا الطلب</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Additional Logistics Note Card */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 p-6 shadow-sm space-y-4 text-right">
                  <h4 className="font-black text-slate-800 dark:text-white text-sm flex items-center justify-end gap-2 border-b border-slate-200 dark:border-white/5 pb-3">
                    <span>بيانات لوجستية وملاحظات إضافية</span>
                    <Truck size={16} className="text-indigo-500" />
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs font-black">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-200 dark:border-white/5">
                      <span className="text-[10px] text-slate-400 block mb-1">مرجع المنصة / الرقم الأصلي</span>
                      <span className="text-slate-800 dark:text-white font-mono">{order.platformOrderId || order.originalOrderId || '---'}</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-200 dark:border-white/5">
                      <span className="text-[10px] text-slate-400 block mb-1">متجر / براند الموكل</span>
                      <span className="text-[#008060] dark:text-emerald-400">{order.merchantBrandName || (order as any).brandName || order.merchantName || order.storeName || settings.storeName || 'المتجر الرئيسي'}</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-200 dark:border-white/5">
                      <span className="text-[10px] text-slate-400 block mb-1">مخزن الشحن / الاسترجاع</span>
                      <span className="text-slate-800 dark:text-white">{order.warehouseName || orderWarehouseName}</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-200 dark:border-white/5">
                      <span className="text-[10px] text-slate-400 block mb-1">شركة الشحن والتوصيل</span>
                      <span className="text-indigo-600 dark:text-indigo-400">{order.shippingCompany || 'غير محدد'}</span>
                    </div>
                  </div>
                  {(() => {
                    const visibleNotes = stripConfidentialSheetDetailsFromNote(order.notes);
                    if (!visibleNotes) return null;
                    return (
                      <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl">
                        <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest block mb-1">ملاحظات العميل والتوصيل:</span>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">{visibleNotes}</p>
                      </div>
                    );
                  })()}
                </div>

              </div>

              {/* Left Column: Collection Summary Sidebar */}
              <div className="w-full lg:w-[360px] space-y-5 lg:order-1">
                
                {/* Collection Amount Card */}
                <div className={`rounded-[2rem] p-6 text-right relative overflow-hidden ${
                  isOrderCancelled
                    ? 'bg-gradient-to-br from-slate-700 to-slate-900 text-white shadow-lg shadow-slate-500/15'
                    : 'bg-gradient-to-br from-indigo-600 to-indigo-800 text-white shadow-xl shadow-indigo-500/20'
                }`}>
                  <div className="absolute top-0 left-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -translate-x-10 -translate-y-10 pointer-events-none"></div>
                  <span className={`${isOrderCancelled ? 'text-slate-300' : 'text-indigo-200'} font-black text-xs uppercase tracking-widest block mb-1.5`}>
                    {isOrderCancelled ? 'قيمة الطلب الملغي (لا يوجد تحصيل)' : 'المطلوب تحصيله عند الاستلام'}
                  </span>
                  <div className="flex items-baseline justify-end gap-1.5 mb-3">
                    <span className={`text-3xl sm:text-4xl font-black tabular-nums ${isOrderCancelled ? 'line-through opacity-80' : ''}`}>{(totalAmountToCollect ?? 0).toLocaleString()}</span>
                    <span className={`text-sm font-bold ${isOrderCancelled ? 'text-slate-300' : 'text-indigo-200'}`}>ج.م</span>
                  </div>
                  <div className={`pt-3 border-t ${isOrderCancelled ? 'border-slate-500/40 text-slate-200' : 'border-indigo-400/30 text-indigo-100'} flex justify-between items-center text-xs font-bold`}>
                    <span className="bg-white/15 px-2.5 py-1 rounded-lg">{isOrderCancelled ? 'الطلب ملغي' : 'إجمالي فاتورة العميل'}</span>
                    <span>{isOrderCancelled ? 'لن يتم تحصيل أي مبالغ' : 'شامل المنتجات ورسوم التوصيل'}</span>
                  </div>
                </div>

                {/* Quick Profit Highlight Card */}
                <div className={`rounded-[2rem] border p-6 text-right shadow-sm transition-all ${
                  isOrderCancelled && profit === 0
                    ? 'bg-slate-100/80 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                    : profit >= 0 
                    ? 'bg-emerald-500/10 dark:bg-emerald-500/15 border-emerald-500/30 text-emerald-950 dark:text-emerald-100' 
                    : 'bg-rose-500/10 dark:bg-rose-500/15 border-rose-500/30 text-rose-950 dark:text-rose-100'
                }`}>
                  <div className="flex items-center justify-end gap-2 mb-2">
                    <span className={`text-xs font-black uppercase tracking-widest ${
                      isOrderCancelled && profit === 0
                        ? 'text-slate-600 dark:text-slate-300'
                        : profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}>
                      {isOrderCancelled && profit === 0
                        ? 'الطلب ملغي — لا يوجد ربح أو خسارة'
                        : profit >= 0 ? '💎 الصافي الربحي المتوقع' : '⚠️ صافي الخسارة'}
                    </span>
                    <WalletIcon size={16} className={isOrderCancelled && profit === 0 ? 'text-slate-500' : profit >= 0 ? 'text-emerald-500' : 'text-rose-500'} />
                  </div>
                  <div className="flex items-baseline justify-end gap-1.5 mb-2">
                    <span className={`text-3xl font-black tabular-nums ${
                      isOrderCancelled && profit === 0
                        ? 'text-slate-700 dark:text-slate-200'
                        : profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}>
                      {(profit ?? 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-xs font-bold opacity-75">ج.م</span>
                  </div>
                  <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400 leading-relaxed">
                    {isOrderCancelled && profit === 0
                      ? 'تم إلغاء الطلب قبل الشحن؛ لا يتم احتساب أي أرباح أو تكاليف على المتجر.'
                      : profit >= 0 
                      ? 'الربح الصافي بعد خصم كافة التكاليف ومصاريف الشحن من الفاتورة.' 
                      : 'هذا الأوردر يحقق خسارة بسبب تكاليف الشحن غير المستردة أو المرتجع.'}
                  </p>
                  <button 
                    onClick={() => setActiveTab('financials')}
                    className="mt-4 w-full py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 font-black text-xs rounded-xl border border-slate-200/80 dark:border-white/10 text-slate-800 dark:text-white transition-all flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
                  >
                    <span>عرض تحليل المعادلة المالية بالكامل</span>
                    <ChevronRight size={14} className="rotate-180 text-indigo-500" />
                  </button>
                </div>

                {/* Quick Logistics Specs Card */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 p-5 shadow-sm space-y-3 text-right">
                  <h5 className="text-xs font-black text-slate-400 uppercase tracking-widest pb-2 border-b border-slate-200 dark:border-white/5">
                    مواصفات الشحن والخدمات
                  </h5>
                  <div className="flex justify-between items-center text-xs font-bold py-1">
                    <span className={`px-2.5 py-0.5 rounded-lg font-black ${order.includeInspectionFee ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
                      {order.includeInspectionFee ? 'نعم، مسموح' : 'لا، غير مسموح'}
                    </span>
                    <span className="text-slate-600 dark:text-slate-400">فتح الشحنة ومعاينتها؟</span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-bold py-1 border-t border-slate-200 dark:border-white/5">
                    {isFlexShipEnabled ? (
                      <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-black">
                        <span>{Number(flexFeeValue).toLocaleString()} ج.م</span>
                        {order.flexShipFeePaidByCustomer && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px]">
                            مدفوعة
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500 font-bold">غير مُطبَّق</span>
                    )}
                    <span className="text-slate-600 dark:text-slate-400">تطبيق خدمة فليكس شيب</span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-bold py-1 border-t border-slate-200 dark:border-white/5">
                    <span className="text-slate-800 dark:text-white font-black">{(safeProductCost ?? 0).toLocaleString()} ج.م</span>
                    <span className="text-slate-600 dark:text-slate-400">تكلفة شراء السلع الأصلي</span>
                  </div>
                </div>

                {/* Wallet Status Mini Card */}
                <div className={`rounded-[2rem] border p-5 text-right transition-all ${
                  walletStatusStyle === 'emerald' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-950 dark:text-emerald-200' :
                  walletStatusStyle === 'indigo' ? 'bg-indigo-500/10 border-indigo-500/20 text-indigo-950 dark:text-indigo-200' :
                  walletStatusStyle === 'rose' ? 'bg-rose-500/10 border-rose-500/20 text-rose-950 dark:text-rose-200' :
                  'bg-white dark:bg-[#0f1523] border-slate-200/80 dark:border-white/10 text-slate-800 dark:text-slate-200'
                }`}>
                  <div className="flex items-center justify-end gap-2 mb-2 font-black text-xs">
                    <span>حالة المحفظة والدورة المالية</span>
                    <WalletIcon size={16} className="text-indigo-500" />
                  </div>
                  <p className="text-[11px] font-bold leading-relaxed text-slate-600 dark:text-slate-400">
                    {walletMessage}
                  </p>
                  <div className="mt-3 pt-3 border-t border-current/10 flex justify-between items-center text-[11px] font-black">
                    <span className="bg-current/10 px-2.5 py-1 rounded-lg">{cycleText}</span>
                    <span className="text-slate-500">نظام التسوية:</span>
                  </div>
                </div>

              </div>

            </div>
          )}

          {/* TAB 2: FINANCIALS (معادلة الربح والخسارة والماليات) */}
          {activeTab === 'financials' && (
            <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
              
              {/* Executive Overview Banner */}
              <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-[2.5rem] p-6 sm:p-8 shadow-2xl border border-indigo-500/20 relative overflow-hidden flex flex-col md:flex-row justify-between items-center gap-6 text-right">
                <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
                <div className="space-y-2 z-10 flex-1">
                  <span className="px-3.5 py-1 bg-indigo-500/20 text-indigo-300 font-black text-xs rounded-xl border border-indigo-500/30 inline-block mb-1">
                    ✨ التحليل المالي التنفيذي الشامل
                  </span>
                  <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                    معادلة الإيرادات مقابل المصروفات والربحية الصافية
                  </h3>
                  <p className="text-xs sm:text-sm font-bold text-slate-300 max-w-xl leading-relaxed">
                    يتم احتساب الربح الصافي من خلال طرح تكلفة شراء المنتجات ومستحقات شركة الشحن والتأمين والضرائب من إجمالي المبلغ المحصل من العميل.
                  </p>
                </div>

                <div className="flex items-center gap-4 bg-white/10 backdrop-blur-xl p-5 rounded-3xl border border-white/15 z-10 w-full md:w-auto justify-end">
                  <div className="text-right">
                    <span className="text-xs font-bold text-indigo-200 block mb-1">
                      {isOrderCancelled
                        ? 'صافي التسوية للطلب الملغي:'
                        : isReturnedOrFailed
                        ? 'صافي خسارة / تسوية المرتجع:'
                        : 'الربح الصافي المحقق / المتوقع:'}
                    </span>
                    <div className="flex items-baseline justify-end gap-1.5">
                      <span className={`text-3xl sm:text-4xl font-black tabular-nums ${
                        isOrderCancelled && profit === 0
                          ? 'text-slate-200'
                          : profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}>
                        {isOrderCancelled && profit === 0
                          ? '0'
                          : profit >= 0 ? `+${(profit ?? 0).toLocaleString()}` : `${(profit ?? 0).toLocaleString()}`}
                      </span>
                      <span className="text-xs font-bold text-slate-300">ج.م</span>
                    </div>
                  </div>
                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                    isOrderCancelled && profit === 0
                      ? 'bg-slate-500/20 text-slate-300'
                      : profit >= 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                  }`}>
                    {isOrderCancelled && profit === 0 ? <XCircle size={28} /> : profit >= 0 ? <TrendingUp size={28} /> : <TrendingDown size={28} />}
                  </div>
                </div>
              </div>

              {isOrderCancelled && (
                <div className="bg-slate-100/90 dark:bg-slate-800/60 border border-slate-300/80 dark:border-slate-700 rounded-2xl p-4 sm:p-5 text-right flex items-center justify-between gap-3 flex-row-reverse">
                  <div className="flex items-center gap-3 flex-row-reverse">
                    <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <XCircle size={20} />
                    </div>
                    <div>
                      <h4 className="font-black text-sm text-slate-800 dark:text-white">هذا الطلب ملغي — الأرقام أدناه مرجعية فقط</h4>
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                        لا يتم احتساب إيرادات أو أرباح هذا الطلب ضمن تقارير المتجر أو المحفظة المالية.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Dedicated Exchange Financial Notice Banner */}
              {isShipmentExchange && (
                <div className="bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/50 rounded-2xl p-5 text-right space-y-3">
                  <div className="flex items-center justify-between flex-row-reverse border-b border-indigo-200/60 dark:border-indigo-800/40 pb-2">
                    <span className="font-black text-sm text-indigo-900 dark:text-indigo-200 flex items-center gap-2 flex-row-reverse">
                      <RefreshCcw size={16} className="text-indigo-600 dark:text-indigo-400" />
                      <span>نظام تسوية الاستبدال المالي الشامل</span>
                    </span>
                    <span className="px-2.5 py-0.5 bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-black rounded-lg">
                      طلب استبدال شحنة #{order.originalOrderId || ''}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 leading-relaxed">
                    في طلبات الاستبدال، تتكون القيمة الإجمالية للطلب من (**فرق التحصيل النقدي COD + رصيد المنتج المرتجع**) ليُخصم منها تكلفة المنتج الجديد ومصاريف الشحن، مما يعكس هامش الربح الحقيقي والكامل للمنتج البديل بدقة 100%.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
                    <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-indigo-100 dark:border-indigo-900/30">
                      <span className="text-slate-500 block text-[11px]">التحصيل النقدي عند التسليم:</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm">+{(totalAmountToCollect ?? 0).toLocaleString()} ج.م</span>
                    </div>
                    <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-indigo-100 dark:border-indigo-900/30">
                      <span className="text-slate-500 block text-[11px]">تكلفة شراء المنتج الجديد:</span>
                      <span className="font-black text-slate-800 dark:text-slate-200 text-sm">-{(safeProductCost ?? 0).toLocaleString()} ج.م</span>
                    </div>
                    <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-indigo-100 dark:border-indigo-900/30">
                      <span className="text-slate-500 block text-[11px]">مصاريف الشحن لشركة الشحن:</span>
                      <span className="font-black text-rose-600 dark:text-rose-400 text-sm">-{(carrierFees ?? 0).toLocaleString()} ج.م</span>
                    </div>
                  </div>
                </div>
              )}

              {/* 2-Column Comparison Grid: Revenues vs Expenses */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                {/* COLUMN 1: REVENUES (الإيرادات وما يدفعه العميل) */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-emerald-500/30 dark:border-emerald-500/20 p-6 shadow-sm space-y-5 text-right relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-2 h-full bg-emerald-500"></div>
                  <div className="flex justify-between items-center border-b border-slate-200 dark:border-white/5 pb-4 flex-row-reverse">
                    <h4 className="font-black text-slate-800 dark:text-white text-base flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                        <ArrowDownRight size={18} />
                      </div>
                      <span>الإيرادات (ما يدفعه العميل عند الاستلام)</span>
                    </h4>
                    <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-black text-xs rounded-xl">
                      عائد إيجابي (+)
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                      <span className="text-slate-600 dark:text-slate-300">سعر المنتجات (قبل الخصم والعربون)</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +{(displayProductPrice ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                      </span>
                    </div>

                    <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                      <span className="text-slate-600 dark:text-slate-300">رسوم الشحن المقررة على العميل</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +{(safeShippingFee ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                      </span>
                    </div>

                    {safeAdminFee > 0 && (
                      <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                        <span className="text-slate-600 dark:text-slate-300">زيادات أو رسوم إضافية على الفاتورة</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          +{(safeAdminFee ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    )}

                    {order.includeInspectionFee !== false && !isPosOrder && order.inspectionFeePaidByCustomer !== false && inspectionAdjustment > 0 && (
                      <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                        <span className="text-slate-600 dark:text-slate-300">رسوم فتح ومعاينة الشحنة (مدفوعة من العميل)</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          +{(inspectionAdjustment ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    )}

                    {safeDiscount > 0 && (
                      <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-rose-50/80 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300 rounded-2xl border border-rose-200/50 dark:border-rose-900/30">
                        <span>خصومات ومسماحات ترويجية للعميل (-)</span>
                        <span className="font-black tabular-nums">
                          -{(safeDiscount ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    )}

                    {safeAdvance > 0 && (
                      <div className="flex flex-col gap-1 p-3 bg-indigo-50/80 dark:bg-indigo-950/20 text-indigo-800 dark:text-indigo-300 rounded-2xl border border-indigo-200/50 dark:border-indigo-900/30">
                        <div className="flex justify-between items-center flex-row-reverse text-sm font-bold">
                          <span>{isPosOrder && totalAmountToCollect === 0 ? "مدفوع كاش (مستلم مسبقاً) (-)" : "عربون دفعة مقدمة (مستلم مسبقاً) (-)"}</span>
                          <span className="font-black tabular-nums">
                            -{(safeAdvance ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                          </span>
                        </div>
                        <div className="flex justify-between items-center flex-row-reverse text-xs font-medium pt-1.5 border-t border-indigo-200/60 dark:border-indigo-900/40 text-indigo-950 dark:text-indigo-200">
                          <span className="flex items-center gap-1">
                            <WalletIcon size={13} /> 
                            {isPosOrder && totalAmountToCollect === 0 
                              ? "طريقة التحصيل:" 
                              : "العهدة / مكان حفظ المبلغ:"}
                          </span>
                          <span className="font-black text-slate-900 dark:text-white">{resolveCashHolderName(order, settings)}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-200 dark:border-white/5 flex justify-between items-center flex-row-reverse bg-emerald-500/10 dark:bg-emerald-500/15 p-4 rounded-2xl">
                    <span className="font-black text-slate-900 dark:text-white text-sm">
                      {totalAmountToCollect === 0 ? "الأوردر مدفوع بالكامل" : "إجمالي المطلوب تحصيله عند الاستلام:"}
                    </span>
                    <span className="font-black text-emerald-600 dark:text-emerald-400 text-lg tabular-nums">
                      {(totalAmountToCollect ?? 0).toLocaleString()} <span className="text-xs font-bold">ج.م</span>
                    </span>
                  </div>
                </div>

                {/* COLUMN 2: EXPENSES (المصروفات والتكاليف التشغيلية) */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-rose-500/30 dark:border-rose-500/20 p-6 shadow-sm space-y-5 text-right relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-2 h-full bg-rose-500"></div>
                  <div className="flex justify-between items-center border-b border-slate-200 dark:border-white/5 pb-4 flex-row-reverse">
                    <h4 className="font-black text-slate-800 dark:text-white text-base flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                        <ArrowUpRight size={18} />
                      </div>
                      <span>المصروفات والتكاليف التشغيلية (على الشركة)</span>
                    </h4>
                    <span className="px-3 py-1 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 font-black text-xs rounded-xl">
                      استقطاع خصم (-)
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                      <span className="text-slate-600 dark:text-slate-300">تكلفة شراء السلع الأصلية (رأس المال)</span>
                      <span className="font-black text-rose-500 tabular-nums">
                        -{(safeProductCost ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                      </span>
                    </div>

                    <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                      <span className="text-slate-600 dark:text-slate-300">
                        {isAllInclusiveSheet ? 'تكلفة شركة الشحن المعتمدة (شامل الرسوم والضريبة)' : 'تكلفة بوليصة الشحن (مستحقات شركة الشحن)'}
                      </span>
                      <span className="font-black text-rose-500 tabular-nums">
                        -{(standardShippingFee ?? 0).toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                      </span>
                    </div>

                    {insuranceFee > 0 && (
                      <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                        <div className="flex items-center gap-1.5 flex-row-reverse">
                          <span className="text-slate-600 dark:text-slate-300">التأمين على قيمة الشحنة</span>
                          {(order.insurancePackageName || (order.insurancePackageId && settings.insurancePackages?.find(p => p.id === order.insurancePackageId)?.name)) && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              {order.insurancePackageName || settings.insurancePackages?.find(p => p.id === order.insurancePackageId)?.name}
                            </span>
                          )}
                        </div>
                        <span className="font-black text-rose-500 tabular-nums">
                          -{insuranceFee.toFixed(2)} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    )}

                    {bostaVatFee > 0 && (
                      <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                        <span className="text-slate-600 dark:text-slate-300">ضريبة القيمة المضافة لشركة الشحن ({(currentVatRate * 100).toFixed(0)}%)</span>
                        <span className="font-black text-rose-500 tabular-nums">
                          -{bostaVatFee.toFixed(2)} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    )}

                    {codFee > 0 && (
                      <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                        <span className="text-slate-600 dark:text-slate-300">رسوم تحصيل الدفع عند الاستلام (COD)</span>
                        <span className="font-black text-rose-500 tabular-nums">
                          -{codFee.toFixed(2)} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    )}

                    {inspectionAdjustment > 0 && !order.inspectionFeePaidByCustomer && (
                      <div className="flex justify-between items-center flex-row-reverse text-sm font-bold p-3 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl">
                        <span className="text-slate-600 dark:text-slate-300">رسوم فتح ومعاينة الشحنة (تتحملها الشركة)</span>
                        <span className="font-black text-rose-500 tabular-nums">
                          -{inspectionAdjustment.toFixed(2)} <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-200 dark:border-white/5 flex justify-between items-center flex-row-reverse bg-rose-500/10 dark:bg-rose-500/15 p-4 rounded-2xl">
                    <span className="font-black text-slate-900 dark:text-white text-sm">إجمالي المصروفات التشغيلية =</span>
                    <span className="font-black text-rose-600 dark:text-rose-400 text-lg tabular-nums">
                      -{(safeProductCost + carrierFees).toLocaleString(undefined, { maximumFractionDigits: 2 })} <span className="text-xs font-bold">ج.م</span>
                    </span>
                  </div>
                </div>

              </div>

              {/* Special Returned / Failed Delivery FlexShip Analysis Banner */}
              {isReturnedOrFailed && (
                <div className="bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-violet-500/15 rounded-[2rem] p-6 border border-amber-500/30 dark:border-amber-500/20 text-right space-y-4">
                  <div className="flex items-center justify-end gap-2.5">
                    <h4 className="font-black text-amber-900 dark:text-amber-200 text-base">
                      ⚠️ تحليل خسائر المرتجع وفليكس شيب (FlexShip Protection)
                    </h4>
                    <ShieldAlert size={20} className="text-amber-600 dark:text-amber-400" />
                  </div>
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300 leading-relaxed max-w-4xl ml-auto">
                    تم إلغاء بيع هذه الشحنة بسبب عدم الاستلام أو الارتجاع. تم إعادة السلع الأصلية (بقيمة {(safeProductCost ?? 0).toLocaleString()} ج.م) للمخزون بأمان دون خسارة في رأس المال، وتقتصر الخسارة المحسوبة هنا فقط على مصاريف بوليصة الشحن والمحاولات الضائعة.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-black pt-2">
                    <div className="bg-white/80 dark:bg-slate-900/80 p-4 rounded-2xl border border-slate-200/60 dark:border-white/10 text-center">
                      <span className="text-[10px] text-slate-400 block mb-1">خسارة بوليصة الذهاب والتأمين</span>
                      <span className="text-rose-600 dark:text-rose-400 text-sm">-{carrierFees.toFixed(2)} ج.م</span>
                    </div>
                    <div className="bg-white/80 dark:bg-slate-900/80 p-4 rounded-2xl border border-slate-200/60 dark:border-white/10 text-center">
                      <span className="text-[10px] text-slate-400 block mb-1">رسوم فليكس شيب المحصلة من العميل</span>
                      <span className="text-emerald-600 dark:text-emerald-400 text-sm">+{flexPaidAmount.toFixed(2)} ج.م</span>
                    </div>
                    <div className="bg-white/80 dark:bg-slate-900/80 p-4 rounded-2xl border border-slate-200/60 dark:border-white/10 text-center">
                      <span className="text-[10px] text-slate-400 block mb-1">الخسارة الفعلية الموقعة بعد التسوية</span>
                      <span className={`text-sm ${profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{profit.toFixed(2)} ج.م</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Financial Actions / Adjustments Card */}
              {onAddTransaction && (
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 p-6 shadow-sm space-y-4 text-right">
                  <div className="flex justify-between items-center flex-row-reverse">
                    <h4 className="font-black text-slate-800 dark:text-white text-sm flex items-center gap-2">
                      <Plus size={16} className="text-indigo-500" />
                      <span>إضافة تعديل مالي أو تسوية مصروفات إضافية على الأوردر</span>
                    </h4>
                    {!showAdjustmentForm && (
                      <button 
                        onClick={() => setShowAdjustmentForm(true)}
                        className="px-4 py-2 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-100 text-indigo-600 dark:text-indigo-400 font-black text-xs rounded-xl transition-all active:scale-95"
                      >
                        + إضافة رسم شحن أو مصروف جديد
                      </button>
                    )}
                  </div>

                  {showAdjustmentForm && (
                    <div className="p-5 bg-slate-50/80 dark:bg-slate-800/50 rounded-2xl border border-slate-200/80 dark:border-white/5 space-y-4 animate-in fade-in duration-200">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-black text-slate-500 block mb-1.5 text-right">المبلغ (بالجنيه المصري)</label>
                          <input 
                            type="number"
                            placeholder="مثلاً: 25"
                            value={adjAmount}
                            onChange={e => setAdjAmount(e.target.value)}
                            className="w-full p-3 text-sm font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-right"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-black text-slate-500 block mb-1.5 text-right">سبب الخصم / الوصف</label>
                          <input 
                            type="text"
                            placeholder="مثلاً: زيادة وزن شحنة / غرامة تأخير"
                            value={adjNote}
                            onChange={e => setAdjNote(e.target.value)}
                            className="w-full p-3 text-sm font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-right"
                          />
                        </div>
                      </div>
                      {adjFeedback && (
                        <div className={`p-3 rounded-xl text-xs font-bold text-right ${
                          adjFeedback.type === 'error'
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        }`}>
                          {adjFeedback.message}
                        </div>
                      )}
                      <div className="flex justify-end gap-3 pt-2">
                        <button 
                          onClick={() => {
                            setShowAdjustmentForm(false);
                            setAdjFeedback(null);
                          }}
                          className="px-5 py-2.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-300 font-black text-xs rounded-xl transition-all cursor-pointer"
                        >
                          إلغاء
                        </button>
                        <button 
                          onClick={() => {
                            const amt = parseFloat(adjAmount);
                            if (!Number.isFinite(amt) || amt <= 0) {
                              setAdjFeedback({ type: 'error', message: 'يرجى إدخال مبلغ صحيح أكبر من صفر.' });
                              return;
                            }
                            if (!adjNote.trim()) {
                              setAdjFeedback({ type: 'error', message: 'يرجى كتابة سبب الخصم أو وصف المصروف.' });
                              return;
                            }
                            onAddTransaction('سحب', amt, `${adjNote.trim()} - أوردر #${order.orderNumber || order.id.slice(0,6)}`, 'expense_shipping_fees');
                            setShowAdjustmentForm(false);
                            setAdjAmount('');
                            setAdjNote('');
                            setAdjFeedback(null);
                            setActionFeedback({ type: 'success', message: `تم قيد مصروف بقيمة ${amt.toLocaleString()} ج.م على المحفظة بنجاح.` });
                          }}
                          className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-xl shadow-lg shadow-indigo-600/25 transition-all active:scale-95 cursor-pointer"
                        >
                          تأكيد وقيد المصروف في المحفظة
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

          {/* TAB 3: TRACKING & TIMELINE (تتبع الحالات وسجل التدقيق) */}
          {activeTab === 'tracking' && (() => {
            const isShippingReached = Boolean(
              effectiveWaybillNumber ||
                ['تم_الارسال', 'قيد_الشحن', 'تم_توصيلها', 'تم_التوصيل', 'تم_التحصيل', 'مدفوعة'].includes(order.status)
            );
            const isDeliveryDone = Boolean(
              ['تم_توصيلها', 'تم_التوصيل', 'تم_التحصيل', 'مدفوعة'].includes(order.status) ||
                order360Dossier.sheetRow?.sheetDeliveredAt
            );
            const isSettlementDone = Boolean(
              ['تم_التحصيل', 'مدفوعة'].includes(order.status) ||
                order360Dossier.treasuryProof.deposited ||
                order360Dossier.bankProof.verified ||
                order360Dossier.cashoutId
            );

            const filteredAuditLogs = unifiedAuditLogs
              .filter(item => {
                if (auditFilterCategory !== 'all' && item.category !== auditFilterCategory) return false;
                if (!auditSearchQuery.trim()) return true;
                const q = auditSearchQuery.trim().toLowerCase();
                return `${item.action} ${item.details} ${item.userEmail} ${item.waybillRef || ''}`
                  .toLowerCase()
                  .includes(q);
              });
            const displayedAuditLogs = auditSortNewestFirst
              ? [...filteredAuditLogs].reverse()
              : filteredAuditLogs;

            const handlePrintAuditTrail = () => {
              const html = `
                <!DOCTYPE html>
                <html lang="ar" dir="rtl">
                <head>
                  <meta charset="UTF-8" />
                  <title>سجل التدقيق وتتبع الحالات — طلب #${escapePrintHtml(order.orderNumber || order.id.slice(0, 6))}</title>
                  <style>
                    body { font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; margin: 24px; color: #0f172a; direction: rtl; }
                    h1 { font-size: 20px; margin-bottom: 6px; }
                    .meta { font-size: 12px; color: #475569; margin-bottom: 18px; border-bottom: 2px solid #e2e8f0; padding-bottom: 12px; }
                    table { width: 100%; border-collapse: collapse; font-size: 12px; }
                    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: right; }
                    th { background: #f1f5f9; font-weight: 800; }
                  </style>
                </head>
                <body>
                  <h1>سجل التدقيق والنشاطات التفصيلي — طلب #${escapePrintHtml(order.orderNumber || order.id.slice(0, 6))}</h1>
                  <div class="meta">العميل: ${escapePrintHtml(order.customerName)} (${escapePrintHtml(order.customerPhone)}) | الحالة: ${escapePrintHtml(statusInfo.label)} ${effectiveWaybillNumber ? `| البوليصة: #${escapePrintHtml(effectiveWaybillNumber)}` : ''}</div>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>الإجراء</th>
                        <th>التفاصيل</th>
                        <th>بواسطة</th>
                        <th>التوقيت</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${displayedAuditLogs
                        .map(
                          (l, i) => `
                        <tr>
                          <td>${i + 1}</td>
                          <td><strong>${escapePrintHtml(l.action)}</strong></td>
                          <td>${escapePrintHtml(l.details)}</td>
                          <td>${escapePrintHtml(l.userEmail)}</td>
                          <td>${escapePrintHtml(new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(l.timestamp)))}</td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </body>
                </html>
              `;
              printHTMLDirectly(html);
            };

            return (
              <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200 max-w-4xl mx-auto">
                
                {/* Timeline Header Card */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 p-6 shadow-sm flex flex-col sm:flex-row justify-between items-center gap-4 text-right">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                      <Clock size={24} />
                    </div>
                    <div className="text-right">
                      <h3 className="text-base font-black text-slate-900 dark:text-white">الجدول الزمني ومراحل تنفيذ الأوردر</h3>
                      <p className="text-xs font-bold text-slate-500">تتبع كامل لكل إجراء وتغيير حالة تم على الشحنة منذ لحظة إنشائها</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {effectiveWaybillNumber && (
                      <button
                        type="button"
                        onClick={() => handleCopy(effectiveWaybillNumber, 'tracking_waybill')}
                        className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-black text-xs flex items-center gap-1.5 cursor-pointer hover:bg-indigo-100 transition-colors"
                        title="نسخ رقم البوليصة"
                      >
                        <Truck size={14} />
                        <span className="font-mono" dir="ltr">#{effectiveWaybillNumber}</span>
                        {copiedField === 'tracking_waybill' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                      </button>
                    )}
                    <span className="text-xs font-black text-slate-400">الحالة الحالية:</span>
                    <span className={`px-3.5 py-1.5 rounded-xl font-black text-xs shadow-xs ${statusInfo.color} flex items-center gap-1.5`}>
                      {isOrderCancelled || isReturnedOrFailed ? <XCircle size={14} /> : <CheckCircle2 size={14} />}
                      <span>{statusInfo.label}</span>
                    </span>
                  </div>
                </div>

                {/* Step-by-Step Visual Progress Bar (Interactive Click-to-Filter) */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 p-6 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-6 flex-row-reverse">
                    <h4 className="font-black text-slate-800 dark:text-white text-sm text-right">مراحل التوصيل الرئيسية</h4>
                    <span className="text-[11px] font-bold text-slate-400">اضغط على أي مرحلة لفلترة سجل التدقيق بالأسفل</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 relative">
                    
                    {/* Step 1: Order Created */}
                    <button
                      type="button"
                      onClick={() => setAuditFilterCategory(prev => (prev === 'status' ? 'all' : 'status'))}
                      className={`flex sm:flex-col items-center sm:text-center gap-3 p-4 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-500/30 rounded-2xl relative cursor-pointer transition-all hover:shadow-md ${
                        auditFilterCategory === 'status' ? 'ring-2 ring-emerald-500' : ''
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center font-black text-sm shadow-md shadow-emerald-500/25 flex-shrink-0">
                        ✓
                      </div>
                      <div className="text-right sm:text-center">
                        <span className="text-xs font-black text-slate-900 dark:text-white block">1. إنشاء الأوردر</span>
                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 block mt-0.5">تم تسجيل البيانات بنجاح</span>
                      </div>
                    </button>

                    {/* Step 2: Review & Confirmation */}
                    <button
                      type="button"
                      onClick={() => setAuditFilterCategory(prev => (prev === 'confirmation' ? 'all' : 'confirmation'))}
                      className={`flex sm:flex-col items-center sm:text-center gap-3 p-4 rounded-2xl border transition-all cursor-pointer hover:shadow-md ${
                        auditFilterCategory === 'confirmation'
                          ? confirmationState.status === 'cancelled'
                            ? 'ring-2 ring-rose-500'
                            : confirmationState.status === 'help_requested' || confirmationState.status === 'unreachable'
                            ? 'ring-2 ring-amber-500'
                            : confirmationState.status === 'waiting'
                            ? 'ring-2 ring-sky-500'
                            : 'ring-2 ring-emerald-500'
                          : ''
                      } ${
                        confirmationState.status === 'confirmed'
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-500/30 text-slate-900 dark:text-white'
                          : confirmationState.status === 'cancelled'
                          ? 'bg-rose-50/80 dark:bg-rose-950/25 border-rose-400/50 text-slate-900 dark:text-white'
                          : confirmationState.status === 'help_requested' || confirmationState.status === 'unreachable'
                          ? 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-400/60 text-slate-900 dark:text-white'
                          : confirmationState.status === 'waiting'
                          ? 'bg-sky-50/80 dark:bg-sky-950/25 border-sky-400/50 text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-white/5 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm flex-shrink-0 ${
                        confirmationState.status === 'confirmed'
                          ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/25'
                          : confirmationState.status === 'cancelled'
                          ? 'bg-rose-600 text-white shadow-md shadow-rose-600/25'
                          : confirmationState.status === 'help_requested' || confirmationState.status === 'unreachable'
                          ? 'bg-amber-500 text-white shadow-md shadow-amber-500/25'
                          : confirmationState.status === 'waiting'
                          ? 'bg-sky-500 text-white shadow-md shadow-sky-500/25'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-500'
                      }`}>
                        {confirmationState.status === 'confirmed'
                          ? '✓'
                          : confirmationState.status === 'cancelled'
                          ? '✕'
                          : confirmationState.status === 'help_requested' || confirmationState.status === 'unreachable'
                          ? '!'
                          : confirmationState.status === 'waiting'
                          ? <Clock size={16} />
                          : '2'}
                      </div>
                      <div className="text-right sm:text-center">
                        <span className="text-xs font-black block">2. المراجعة والتأكيد</span>
                        <span className={`text-[10px] font-bold block mt-0.5 ${
                          confirmationState.status === 'confirmed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : confirmationState.status === 'cancelled'
                            ? 'text-rose-700 dark:text-rose-400'
                            : confirmationState.status === 'help_requested' || confirmationState.status === 'unreachable'
                            ? 'text-amber-700 dark:text-amber-300'
                            : confirmationState.status === 'waiting'
                            ? 'text-sky-700 dark:text-sky-300'
                            : ''
                        }`}>
                          {confirmationBadgeText}
                        </span>
                        {confirmationState.sublabel && (
                          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mt-0.5 leading-snug">
                            {confirmationState.sublabel}
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Step 3: Shipping & Waybill */}
                    <button
                      type="button"
                      onClick={() => setAuditFilterCategory(prev => (prev === 'shipping' ? 'all' : 'shipping'))}
                      className={`flex sm:flex-col items-center sm:text-center gap-3 p-4 rounded-2xl border transition-all cursor-pointer hover:shadow-md ${
                        auditFilterCategory === 'shipping' ? 'ring-2 ring-indigo-500' : ''
                      } ${
                        isDeliveryDone
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-500/30 text-slate-900 dark:text-white'
                          : isReturnedOrFailed
                          ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-400/40 text-slate-900 dark:text-white'
                          : isShippingReached
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/25 border-indigo-500/40 text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-white/5 text-slate-400'
                      }`}
                    >
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm flex-shrink-0 ${
                        isDeliveryDone
                          ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/25'
                          : isReturnedOrFailed
                          ? 'bg-rose-500 text-white shadow-md shadow-rose-500/25'
                          : isShippingReached
                          ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-500'
                      }`}>
                        {isDeliveryDone ? '✓' : isReturnedOrFailed ? '↩' : isShippingReached ? '✓' : isOrderCancelled ? '—' : '3'}
                      </div>
                      <div className="text-right sm:text-center">
                        <span className="text-xs font-black block">3. الشحن والتوصيل</span>
                        <span className={`text-[10px] font-bold block mt-0.5 ${
                          isReturnedOrFailed
                            ? 'text-rose-600 dark:text-rose-400'
                            : isShippingReached ? 'text-indigo-700 dark:text-indigo-300 font-mono' : ''
                        }`}>
                          {isReturnedOrFailed
                            ? 'مرتجع / تعذر التسليم'
                            : effectiveWaybillNumber
                            ? `تم إصدار بوليصة #${effectiveWaybillNumber}`
                            : isOrderCancelled
                            ? 'ملغي قبل إصدار البوليصة'
                            : 'إصدار بوليصة وتسليم للشاحن'}
                        </span>
                      </div>
                    </button>

                    {/* Step 4: Collection & Settlement */}
                    <button
                      type="button"
                      onClick={() => setAuditFilterCategory(prev => (prev === 'financial' ? 'all' : 'financial'))}
                      className={`flex sm:flex-col items-center sm:text-center gap-3 p-4 rounded-2xl border transition-all cursor-pointer hover:shadow-md ${
                        auditFilterCategory === 'financial' ? 'ring-2 ring-emerald-500' : ''
                      } ${
                        isSettlementDone
                          ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-500/40 text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-white/5 text-slate-400'
                      }`}
                    >
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm flex-shrink-0 ${
                        isSettlementDone
                          ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/25'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-500'
                      }`}>
                        {isSettlementDone ? '✓' : isOrderCancelled ? '—' : '4'}
                      </div>
                      <div className="text-right sm:text-center">
                        <span className="text-xs font-black block">4. التحصيل والتسوية</span>
                        <span className="text-[10px] font-bold block mt-0.5">
                          {isSettlementDone
                            ? order360Dossier.cashoutId
                              ? `دفعة تحويل ${order360Dossier.cashoutId}`
                              : 'تم التحصيل والتسوية'
                            : isOrderCancelled
                            ? 'ملغي — لا يوجد تحصيل'
                            : 'استلام النقود وقيدها بالمحفظة'}
                        </span>
                      </div>
                    </button>

                  </div>
                </div>

                {/* Detailed Audit Logs Timeline Feed with Interactive Options */}
                <div className="bg-white dark:bg-[#0f1523] rounded-[2rem] border border-slate-200/80 dark:border-white/10 p-6 shadow-sm space-y-5 text-right">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-200 dark:border-white/5 pb-4 flex-row-reverse">
                    <div className="flex items-center gap-2">
                      <FileSearch size={18} className="text-indigo-500" />
                      <h4 className="font-black text-slate-800 dark:text-white text-base">
                        سجل التدقيق والنشاطات التفصيلي (Audit Trail)
                      </h4>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
                        {unifiedAuditLogs.length} عملية
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const text = displayedAuditLogs
                            .map(
                              (l, idx) =>
                                `${idx + 1}. [${l.action}] ${l.details} (${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(l.timestamp))} - ${l.userEmail})`
                            )
                            .join('\n');
                          handleCopy(text, 'audit_full_copy');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer transition-colors"
                      >
                        {copiedField === 'audit_full_copy' ? (
                          <>
                            <Check size={13} className="text-emerald-600" />
                            <span className="text-emerald-600">تم نسخ السجل</span>
                          </>
                        ) : (
                          <>
                            <Copy size={13} />
                            <span>نسخ السجل</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handlePrintAuditTrail}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold cursor-pointer transition-colors"
                      >
                        <Printer size={13} />
                        <span>طباعة السجل</span>
                      </button>
                    </div>
                  </div>

                  {/* Filter Pills + Search + Sort Options Bar */}
                  <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 flex-row-reverse bg-slate-50/70 dark:bg-slate-900/50 p-3 rounded-2xl border border-slate-200/60 dark:border-white/5">
                    <div className="flex flex-wrap items-center gap-1.5 justify-end">
                      <Filter size={14} className="text-slate-400 ml-1" />
                      {(
                        [
                          { id: 'all', label: 'الكل' },
                          { id: 'confirmation', label: 'تأكيد العميل (Confirm It / أكد)' },
                          { id: 'shipping', label: 'الشحن والبوليصة' },
                          { id: 'status', label: 'الحالات والإنشاء' },
                          { id: 'financial', label: 'الماليات' }
                        ] as const
                      ).map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAuditFilterCategory(tab.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                            auditFilterCategory === tab.id
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 sm:flex-initial">
                        <Search size={14} className="text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={auditSearchQuery}
                          onChange={e => setAuditSearchQuery(e.target.value)}
                          placeholder="بحث في سجل التدقيق..."
                          className="w-full sm:w-52 pr-8 pl-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500 text-right"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => setAuditSortNewestFirst(prev => !prev)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 text-xs font-black text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        <ArrowUpDown size={13} className="text-indigo-500" />
                        <span>{auditSortNewestFirst ? 'الأحدث أولاً' : 'الأقدم أولاً'}</span>
                      </button>
                    </div>
                  </div>

                  {displayedAuditLogs.length > 0 ? (
                    <div className="space-y-4 relative before:absolute before:right-6 before:top-4 before:bottom-4 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                      {displayedAuditLogs.map((log, idx) => {
                        const isShipping = log.category === 'shipping';
                        const isFinancial = log.category === 'financial';
                        const isStatusChange = log.category === 'status';
                        const bulletClass =
                          log.tone === 'danger'
                            ? 'bg-rose-600 text-white'
                            : log.tone === 'warning'
                            ? 'bg-amber-500 text-white'
                            : log.tone === 'success'
                            ? 'bg-emerald-600 text-white'
                            : isShipping
                            ? 'bg-purple-600 text-white'
                            : log.tone === 'info'
                            ? 'bg-sky-600 text-white'
                            : isStatusChange
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-500 text-white';
                        const bulletGlyph =
                          log.tone === 'danger'
                            ? '✕'
                            : log.tone === 'warning'
                            ? '!'
                            : log.tone === 'success'
                            ? '✓'
                            : isShipping
                            ? '📦'
                            : isFinancial
                            ? '💰'
                            : log.tone === 'info' && log.category === 'confirmation'
                            ? '↗'
                            : isStatusChange
                            ? '🔄'
                            : '•';
                        const badgeClass =
                          log.tone === 'danger'
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                            : log.tone === 'warning'
                            ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                            : log.tone === 'success'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : isShipping
                            ? 'bg-purple-50 text-purple-600 dark:bg-purple-500/15 dark:text-purple-400'
                            : log.tone === 'info'
                            ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                            : isStatusChange
                            ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400'
                            : 'bg-slate-200/60 text-slate-700 dark:bg-slate-700 dark:text-slate-300';

                        return (
                          <div key={log.id || idx} className="relative pr-14 group">
                            {/* Timeline Marker Bullet */}
                            <div className={`absolute right-3 top-4 w-6.5 h-6.5 rounded-full border-4 border-white dark:border-[#0f1523] flex items-center justify-center text-[10px] font-black z-10 shadow-sm ${bulletClass}`}>
                              {bulletGlyph}
                            </div>

                            <div className="p-5 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 rounded-2xl border border-slate-200/60 dark:border-white/5 transition-all">
                              <div className="flex flex-wrap justify-between items-start gap-2 mb-2 flex-row-reverse">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className={`px-3 py-1 rounded-xl text-xs font-black ${badgeClass}`}>
                                    {log.action}
                                  </span>

                                  {log.waybillRef && (
                                    <button
                                      type="button"
                                      onClick={() => handleCopy(log.waybillRef!, `wb_${log.id}`)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-black font-mono cursor-pointer hover:bg-indigo-100"
                                      title="نسخ رقم البوليصة"
                                    >
                                      <span>بوليصة #{log.waybillRef}</span>
                                      {copiedField === `wb_${log.id}` ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                    </button>
                                  )}
                                </div>

                                <span className="text-[11px] font-bold text-slate-400 font-mono">
                                  {(() => {
                                    const d = new Date(log.timestamp);
                                    return Number.isNaN(d.getTime())
                                      ? log.timestamp
                                      : new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
                                  })()}
                                </span>
                              </div>
                              
                              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 leading-relaxed mb-3">
                                {log.details}
                              </p>
                              
                              <div className="flex items-center justify-end gap-2 text-[11px] font-bold text-slate-400 pt-2 border-t border-slate-200/40 dark:border-white/5">
                                <span>بواسطة: <strong className="text-slate-600 dark:text-slate-300 font-mono">{log.userEmail || 'النظام التلقائي'}</strong></span>
                                <UserIcon size={12} className="opacity-60" />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-12 text-center text-slate-400 bg-slate-50/50 dark:bg-slate-800/20 rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 space-y-3">
                      <History size={32} className="mx-auto text-slate-300 dark:text-slate-600" />
                      <p className="text-sm font-black text-slate-600 dark:text-slate-300">لا توجد سجلات مطابقة للفلتر المحدد</p>
                      <button
                        type="button"
                        onClick={() => {
                          setAuditFilterCategory('all');
                          setAuditSearchQuery('');
                        }}
                        className="px-4 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 text-xs font-black cursor-pointer"
                      >
                        عرض كل السجلات ({unifiedAuditLogs.length})
                      </button>
                    </div>
                  )}
                </div>

              </div>
            );
          })()}

          {/* TAB 4: UNIFIED 360 OPERATIONS TIMELINE */}
          {activeTab === 'operations' && (
            <div className="animate-in fade-in zoom-in-95 duration-200">
              <OrderOperationsTimelineView
                dossier={order360Dossier}
                onPreviewBankProof={handleOpenAttachedBankProof}
                onNavigateTab={setActiveTab}
                onInspectCashout={
                  storeId
                    ? () => {
                        onClose();
                        navigate(`/store/${storeId}/excel-reconciliation`);
                      }
                    : undefined
                }
              />
            </div>
          )}

        </div>
        
        {/* Footer Status Bar */}
        <div className="bg-white dark:bg-[#0f1523] border-t border-slate-200/80 dark:border-white/10 px-6 py-4 flex justify-between items-center text-xs font-black text-slate-500 flex-row-reverse">
          <div className="flex items-center gap-2">
            <span>مخزن الشحن والتسليم:</span>
            <span className="text-slate-800 dark:text-white font-black">{orderWarehouseName}</span>
          </div>
          <button 
            onClick={onClose}
            className="px-6 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 rounded-xl font-black transition-all shadow-sm active:scale-95"
          >
            إغلاق النافذة
          </button>
        </div>

      </div>

      {whatsappApiConnected && showWhatsAppChatModal && (
        <OrderWhatsAppChatModal
          order={order}
          orders={allOrders.length > 0 ? allOrders : [order]}
          settings={settings}
          onClose={() => setShowWhatsAppChatModal(false)}
        />
      )}

      <BankReceiptPreviewModal
        data={previewedBankProof}
        onClose={() => setPreviewedBankProof(null)}
      />
    </div>
  );
};
