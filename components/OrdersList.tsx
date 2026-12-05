import React, { useState, useMemo, useEffect, useRef } from "react";
import { parseSafeDate } from "../utils/dateUtils";
import { isOrderDeliveredStatus, isOrderPosOrPrepaid } from "../utils/codReconciliation";
import {
  isCustomerReturnPickupType,
  isExchangeDeliveryType,
  isExchangedStatusText,
  isPickAndChooseDeliveryType,
  mapBostaStatus,
  unwrapBostaDeliveryType,
} from "../utils/shippingStatus";
import {
  applyShippingPointsDeltaToSettings,
  canRefundShippingPointsOnCancel,
  getEffectivePrepaidShippingPoints,
  isShippingPointsPaidOrder
} from "../utils/shippingPointsWallet";
import { resolveUnifiedBostaRoutingForOrder } from "../utils/fulfillmentMapping";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import {
  Plus,
  Loader2,
  FileSpreadsheet,
  Search,
  Trash2,
  Edit3,
  ChevronDown,
  Package,
  MapPin,
  Coins,
  FileSearch,
  AlertCircle,
  ShieldCheck,
  ShieldAlert,
  Banknote,
  ShoppingBag,
  Save,
  XCircle,
  Info,
  UploadCloud,
  User as UserIcon,
  Building,
  Download,
  Filter,
  Truck,
  History,
  CheckCircle,
  RefreshCcw,
  RotateCcw,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Percent,
  Lock,
  Unlock,
  Receipt,
  AlertTriangle,
  MessageCircle,
  Printer,
  Wand2,
  FileText,
  Phone,
  Archive,
  ArrowRightLeft,
  Image as ImageIcon,
  FileDown,
  LayoutList,
  LayoutGrid,
  Settings as SettingsIcon,
  X,
  PhoneForwarded,
  Users,
  ExternalLink,
  Link as LinkIcon,
  MessageSquare,
  Clock,
  Shield,
  Check,
  Copy,
  Boxes,
  TrendingUp,
  TrendingDown,
  Sparkles,
  Calculator,
  ArrowLeft,
  Brain,
  CheckCircle2,
  PackageCheck,
  Hash,
  ShoppingCart,
  BookOpen,
  Wallet as WalletIcon,
  Store as StoreIcon,
} from "lucide-react";
import { deleteStoreItem, deleteStoreItems } from "../services/databaseService";
import { cfFetch, getCfAuthToken } from "../services/cloudflareClient";
import {
  Order,
  Settings,
  OrderStatus,
  Wallet,
  Transaction,
  PaymentStatus,
  PreparationStatus,
  OrderItem,
  Product,
  CustomerProfile,
  Store,
  Employee,
  User,
  AuditLog,
  Quotation,
  MerchantTransaction,
} from "../types";
import {
  ORDER_STATUSES,
  EGYPT_GOVERNORATES,
  ORDER_STATUS_METADATA,
  generateEgyptShippingOptions,
} from "../constants";
import { motion, Variants, AnimatePresence } from "framer-motion";
import { CustomerDeliveryRateBadge } from "./CustomerDeliveryRateBadge";
import { generateInvoiceHTML } from "../utils/invoiceGenerator";
import { generateShippingLabelHTML } from "../utils/shippingLabelGenerator";
import { generateShippingNote } from "../services/geminiService";
import { cancelUnpaidOrderSettlements, getMerchantOrderGroups } from "../utils/merchantAccounting";
import {
  calculateCodFee,
  getLatestProductCost,
  isBosta,
  calculateInsuranceFee,
  calculateBostaVat,
  calculateOrderShippingAndFees,
  resolveCashHolderName,
  getStandardShippingFee,
  getOrderProductCost,
  calculateOrderProfitLoss,
  getAdvancePaymentCustodyName,
  isSheetReconciledOrder,
  getCompanySpecificFees,
  getEffectiveInsuranceRate,
  getEffectiveInspectionFee,
  getEffectiveReturnShippingFee,
  getEffectiveFlexShipConfig,
  isAllInclusiveSheetOrder,
  getBostaSheetActualCarrierFee,
  getOrderCollectionAmount,
  isPosOrDirectOrder,
  isCancelledOrderWithShippingLoss,
  hasRealCarrierWaybill,
} from "../utils/financials";
import { findBostaOutOfCoverageMatches, isBostaCarrierName } from "../utils/bostaOutOfCoverage";
import { generateOrdersReportHTML } from "../utils/reportGenerator";
import { triggerWebhooks } from "../utils/webhook";
import {
  isConfirmItEnabled,
  isAkkedProviderEnabled,
  isWhatsAppApiEnabled,
  getActiveConfirmationProvider,
  normalizeConfirmItStatus,
  maskConfirmItTarget,
  buildConfirmItOrderPayload,
  hasPendingConfirmItOrders,
  isGenericConfirmItCancellationReason,
  withConfirmItAutoSyncLock
} from "../utils/confirmit";
import { buildAkkedPayload, normalizeAkkedRemoteStatus } from "../utils/akked";
import {
  shouldShowConfirmationBadge,
  canSendOrderConfirmation,
  getOrderCarrierActions,
  isSheetImportedOrder,
  isOrderTerminalStatus,
  isOrderArchived,
  archiveOrderPreservingStatus,
  unarchiveOrderRestoringStatus,
  isCarrierWaybillStatusLocked,
  canManagerUnlockCarrierStatus,
} from "../utils/orderActionRules";
import { recordWebhookDeliveryLog } from "../services/webhookDispatcherService";
import { printHTMLDirectly, printPdfBlob } from "../utils/printHelper";
import { exportHTMLToPDF } from "../utils/pdfHelper";
import { OrderDetailsModal } from "./OrderDetailsModal";
import { getOrderLifecycleBadgeMeta } from "../utils/orderOperations360";
import { OrderSlideOverDrawer } from "./OrderSlideOverDrawer";
import { OrderWhatsAppChatModal } from "./OrderWhatsAppChatModal";
import { ConfirmationModal } from "./ConfirmationModal";
import { whatsappService } from "../utils/whatsappService";
import { bostaService, resolveBostaLocationIdForBrand, resolveBostaBrandMatch } from "../utils/bostaService";
import { buildBostaAwbPdfBlobWithBrand, resolveOrderBrandName, resolveConfiguredDefaultBrandName } from "../utils/bostaAwbBrandStamper";
import { turboService } from "../utils/turboService";
import { getShippingAdapter, ShippingAdapter } from "../utils/shippingAdapters";
import { BostaTrackingModal } from "./BostaTrackingModal";
import { extractTrackingSummary, resolveOrderAttemptsInfo, getOrderCarrierExceptionAlert } from "../utils/trackingHelpers";
import { inAppConfirm, inAppAlert, inAppToast } from "../utils/inAppAlert";
import { BulkOrderSettlementModal } from "./BulkOrderSettlementModal";
import { OrdersAnalyticsDashboard } from "./OrdersAnalyticsDashboard";
import * as XLSX from "xlsx";

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

const itemVariants: Variants = {
  hidden: { y: 20, opacity: 0 },
  visible: {
    y: 0,
    opacity: 1,
    transition: { duration: 0.4, ease: "easeOut" },
  },
};

const PREPARATION_STATUSES: PreparationStatus[] = ["بانتظار التجهيز", "جاهز"];
const PAYMENT_STATUSES: PaymentStatus[] = [
  "بانتظار الدفع",
  "مدفوع",
  "مدفوع جزئياً",
  "مرتجع",
];

// Some legacy/imported orders contain a trailing separator in the stored name
// (for example: "أحمد محمود -"). Clean it only for display; never mutate the
// stored order/customer data or the payload sent to external integrations.
const getCustomerDisplayName = (name?: string | null): string =>
  String(name || "").replace(/\s*[-–—]+\s*$/u, "").trim();

const getConfirmationProvider = (settings: Settings): 'Confirm It' | 'Akked' | 'WhatsApp API' | null =>
  getActiveConfirmationProvider(settings);

const getConfirmationStatusMeta = (order: Order, settings: Settings): {
  key: 'pending' | 'confirmed' | 'cancelled' | 'help' | 'failed' | 'unsent';
  provider: 'Confirm It' | 'Akked' | 'WhatsApp API' | 'التأكيد';
  label: string;
  className: string;
  title: string;
  reason?: string;
} => {
  const provider = getConfirmationProvider(settings) || 'Confirm It';
  const sync = order.confirmItSync;
  const akkedSync = order.akkedSync;
  const orderAny = order as any;
  const confirmedVia = String(orderAny.confirmedVia || '').toLowerCase();
  const cancelledVia = String(orderAny.cancelledVia || '').toLowerCase();
  const providerKey = provider.toLowerCase();
  const normalizedRemote = normalizeConfirmItStatus(sync?.remoteStatus);
  const normalizedAkkedRemote = normalizeAkkedRemoteStatus(akkedSync?.remoteStatus);
  const rawCancelReason = String(order.cancellationReason || sync?.cancellationReason || '').trim();
  const customCancelReason = rawCancelReason && !isGenericConfirmItCancellationReason(rawCancelReason) ? rawCancelReason : '';
  const whatsappLogs = Array.isArray(orderAny.whatsappLogs)
    ? orderAny.whatsappLogs
    : Array.isArray(orderAny.whatsapp_logs)
    ? orderAny.whatsapp_logs
    : [];
  const lastWhatsAppLog = whatsappLogs[whatsappLogs.length - 1];

  if (
    confirmedVia.includes(providerKey) ||
    (provider === 'Confirm It' && normalizedRemote === 'confirmed') ||
    (provider === 'Akked' && normalizedAkkedRemote === 'confirmed')
  ) {
    return {
      key: 'confirmed',
      provider,
      label: 'تم التأكيد',
      className: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700',
      title: `تم تأكيد الطلب عبر ${provider === 'Akked' ? 'أكد (Akked)' : provider}`,
    };
  }
  if (
    cancelledVia.includes(providerKey) ||
    (provider === 'Confirm It' && normalizedRemote === 'cancelled') ||
    (provider === 'Akked' && normalizedAkkedRemote === 'cancelled')
  ) {
    return {
      key: 'cancelled',
      provider,
      label: 'تم الإلغاء',
      className: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700',
      title: customCancelReason
        ? `تم إلغاء الطلب عبر ${provider === 'Akked' ? 'أكد (Akked)' : provider} — السبب: ${customCancelReason}`
        : `تم إلغاء الطلب عبر ${provider === 'Akked' ? 'أكد (Akked)' : provider}`,
      ...(customCancelReason ? { reason: customCancelReason } : {}),
    };
  }
  if (provider === 'Confirm It' && sync?.helpRequested) {
    const helpMsg = String(sync.helpMessage || '').trim();
    return {
      key: 'help',
      provider,
      label: 'طلب مساعدة',
      className: 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-600 shadow-xs',
      title: helpMsg
        ? `العميل طلب المساعدة عبر Confirm It: ${helpMsg}`
        : 'العميل طلب المساعدة على واتساب عبر Confirm It',
      ...(helpMsg ? { reason: helpMsg } : {}),
    };
  }
  if (provider === 'Akked' && normalizedAkkedRemote === 'address_updated') {
    return {
      key: 'pending',
      provider,
      label: 'تم تحديث العنوان',
      className: 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-700',
      title: 'طلب العميل تعديل العنوان عبر أكد (Akked)',
    };
  }
  if (
    (provider === 'Confirm It' && (sync?.status === 'failed' || normalizedRemote === 'unreachable')) ||
    (provider === 'Akked' && akkedSync?.status === 'failed') ||
    (provider === 'WhatsApp API' && lastWhatsAppLog?.status === 'failed')
  ) {
    return {
      key: 'failed',
      provider,
      label: 'تعذر الوصول',
      className: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
      title:
        (provider === 'Akked' ? akkedSync?.error : sync?.error) ||
        `تعذر إرسال أو مزامنة حالة الطلب مع ${provider === 'Akked' ? 'أكد (Akked)' : provider}`,
    };
  }
  if (
    (provider === 'Confirm It' &&
      (sync?.status === 'sent' ||
        sync?.status === 'already_exists' ||
        normalizedRemote === 'pending' ||
        Boolean(sync?.confirmItOrderId) ||
        Boolean(sync?.sentAt && sync?.status !== 'failed'))) ||
    (provider === 'Akked' && (akkedSync?.status === 'sent' || normalizedAkkedRemote === 'pending' || Boolean(akkedSync?.sentAt && akkedSync?.status !== 'failed'))) ||
    (provider === 'WhatsApp API' && lastWhatsAppLog?.status === 'sent')
  ) {
    if (order.status === 'ملغي') {
      return {
        key: 'cancelled',
        provider,
        label: 'ملغي يدوياً (بانتظار الرد سابقاً)',
        className: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        title: customCancelReason
          ? `أُرسل الطلب إلى ${provider === 'Akked' ? 'أكد (Akked)' : provider} ثم أُلغي — السبب: ${customCancelReason}`
          : `أُرسل الطلب إلى ${provider === 'Akked' ? 'أكد (Akked)' : provider} ثم أُلغي يدوياً قبل رد العميل`,
        ...(customCancelReason ? { reason: customCancelReason } : {}),
      };
    }
    return {
      key: 'pending',
      provider,
      label: 'بانتظار التأكيد',
      className: 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-700',
      title: `تم إرسال الطلب إلى ${provider === 'Akked' ? 'أكد (Akked)' : provider} وبانتظار رد العميل`,
    };
  }
  if (order.status === 'مؤكد') {
    return {
      key: 'confirmed',
      provider: 'التأكيد',
      label: 'تم التأكيد يدوياً',
      className: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700',
      title: 'تم تأكيد الطلب يدوياً من لوحة التحكم',
    };
  }
  if (order.status === 'ملغي') {
    return {
      key: 'cancelled',
      provider: 'التأكيد',
      label: 'ملغي قبل التأكيد',
      className: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      title: `تم إلغاء الطلب قبل الشحن ولم يُؤكَّد عبر ${provider === 'Akked' ? 'أكد (Akked)' : provider}`,
    };
  }
  return {
    key: 'unsent',
    provider,
    label: 'لم يُرسل للتأكيد',
    className: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    title: `لم يتم إرسال الطلب إلى ${provider === 'Akked' ? 'أكد (Akked)' : provider} بعد`,
  };
};

interface OrdersListProps {
  orders: Order[];
  setOrders: React.Dispatch<React.SetStateAction<Order[]>>;
  products: Product[];
  settings: Settings;
  currentUser: User | null;
  setWallet: React.Dispatch<React.SetStateAction<Wallet>>;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  addLoyaltyPointsForOrder: (order: Order) => void;
  activeStore?: Store;
  customers: CustomerProfile[];
  setCustomers: React.Dispatch<React.SetStateAction<CustomerProfile[]>>;
  treasury?: any;
  setTreasury?: (updater: any) => void;
  defaultShowAdd?: boolean;
  quotations?: Quotation[];
  setQuotations?: (updater: any) => void;
}

interface NewOrderState extends Partial<Omit<Order, "id">> {
  items: OrderItem[];
  customerPhone2?: string;
  country?: string;
  buildingDetails?: string;
  creditAmount?: number;
  totalAmountOverrideReason?: string;
  advancePayment?: number;
  advancePaymentPartnerId?: string;
  advancePaymentTreasuryId?: string;
  advancePaymentRecipientPhone?: string;
  advancePaymentSenderDetails?: string;
}

const EditTotalModal: React.FC<{
  currentTotal: number;
  onClose: () => void;
  onApply: (amount: number, reason: string) => void;
}> = ({ currentTotal, onClose, onApply }) => {
  const [amount, setAmount] = useState(currentTotal);
  const [reason, setReason] = useState("");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-[32px] overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800"
      >
        <div className="p-8 space-y-6">
          <div className="flex justify-between items-center">
            <h3 className="text-xl font-black text-slate-800 dark:text-white">
              تعديل إجمالي الطلب
            </h3>
            <button
              onClick={onClose}
              className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
            >
              <X size={20} className="text-slate-400" />
            </button>
          </div>

          <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            عميلك سيدفع هذا المبلغ لمندوب الشحن عند استلام الطلب
          </p>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">
                إجمالي الطلب
              </label>
              <div className="relative">
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="w-full p-4 bg-slate-50 dark:bg-slate-800 border-2 border-emerald-500/30 dark:border-emerald-500/20 rounded-2xl text-2xl font-black text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-all text-left pr-16"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400">
                  ج.م
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">
                Reason
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="أدخل سببًا..."
                className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all min-h-[100px] resize-none"
              />
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              onClick={() => onApply(amount, reason)}
              className="flex-1 py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-lg shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98]"
            >
              تطبيق
            </button>
            <button
              onClick={onClose}
              className="flex-1 py-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-2xl font-black text-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
            >
              إلغاء
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

const WaybillModal: React.FC<{
  order: Order;
  onClose: () => void;
  onSave: (waybill: string) => void;
}> = ({ order, onClose, onSave }) => {
  const [waybill, setWaybill] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!waybill.trim()) return;
    onSave(waybill);
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl p-8 text-right animate-in zoom-in duration-300 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3 text-blue-600 dark:text-blue-400 mb-6">
          <div className="p-3 bg-blue-50 dark:bg-blue-500/10 rounded-2xl border border-blue-100 dark:border-blue-500/20">
            <FileSearch size={24} />
          </div>
          <h3 className="text-xl font-black dark:text-white">
            إدخال رقم بوليصة الشحن
          </h3>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
          لتغيير حالة الطلب إلى "تم الارسال"، يجب إدخال رقم بوليصة الشحن أولاً.
        </p>
        <form onSubmit={handleSubmit}>
          <input
            type="text"
            value={waybill}
            onChange={(e) => setWaybill(e.target.value)}
            className="w-full p-4 bg-slate-50 dark:bg-slate-800/50 border-2 border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-center text-lg outline-none focus:ring-4 focus:ring-blue-500/20 focus:border-blue-500 transition-all dark:text-white"
            placeholder="رقم البوليصة"
            autoFocus
          />
          <div className="flex gap-3 mt-8">
            <button
              type="submit"
              disabled={!waybill.trim()}
              className="flex-1 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 shadow-sm hover:shadow"
            >
              حفظ وتغيير الحالة
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-all"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const OrdersList: React.FC<OrdersListProps & { onRefresh?: () => void }> = ({
  orders,
  setOrders,
  products,
  settings,
  currentUser,
  setWallet,
  setSettings,
  addLoyaltyPointsForOrder,
  activeStore,
  customers,
  setCustomers,
  onRefresh,
  treasury,
  setTreasury,
  defaultShowAdd,
  quotations,
  setQuotations,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const storePrefix = activeStore ? `/store/${activeStore.id}` : "";
  const confirmItAutoSyncEnabled = isConfirmItEnabled(settings);
  const confirmItHasPendingOrders = hasPendingConfirmItOrders(orders);
  const onRefreshRef = useRef(onRefresh);
  const setOrdersRef = useRef(setOrders);
  const activeStoreIdRef = useRef(activeStore?.id);
  onRefreshRef.current = onRefresh;
  setOrdersRef.current = setOrders;
  activeStoreIdRef.current = activeStore?.id;
  const [confirmItRefreshVersion, setConfirmItRefreshVersion] = useState(0);
  const confirmItForceSyncRef = useRef(false);
  const confirmItInitialSyncedStoreRef = useRef<string | null>(null);
  const confirmItAuthWarnedRef = useRef<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  useEffect(() => {
    if (defaultShowAdd) {
      navigate(`${storePrefix}/orders/new`, { replace: true });
    }
  }, [defaultShowAdd, navigate]);

  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
  const [pendingFlexShipConfirm, setPendingFlexShipConfirm] = useState<{
    orderId: string;
    newStatus: OrderStatus;
    fee: number;
    companyName: string;
    orderNumber: string;
  } | null>(null);
  const [pendingInspectionConfirm, setPendingInspectionConfirm] = useState<{
    order: Order;
    newPaymentStatus: PaymentStatus;
    inspectionFee: number;
  } | null>(null);
  const [autoWhatsappData, setAutoWhatsappData] = useState<{
    order: Order;
    newStatus: string;
  } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [showSummaryModal, setShowSummaryModal] = useState<Order | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState<Order | null>(null);
  const [detailsInitialTab, setDetailsInitialTab] = useState<'details' | 'financials' | 'tracking' | 'operations'>('details');
  const [quickViewOrder, setQuickViewOrder] = useState<Order | null>(null);
  const [showBulkSettlementModal, setShowBulkSettlementModal] = useState(false);

  const customerHistoryMap = useMemo(() => {
    const map: Record<string, {
      totalCount: number;
      orders: any[];
    }> = {};

    // Group active/all orders by customer phone (and name as fallback)
    (orders || []).forEach((o) => {
      const phone = o.customerPhone ? o.customerPhone.replace(/\D/g, "") : "";
      const name = o.customerName ? o.customerName.trim().toLowerCase() : "";
      
      const key = phone.length >= 7 ? `phone:${phone}` : name ? `name:${name}` : null;
      if (!key) return;

      if (!map[key]) {
        map[key] = { totalCount: 0, orders: [] };
      }
      map[key].totalCount += 1;
      map[key].orders.push(o);
    });

    // Now, let's identify duplicate relationships
    const duplicateMap: Record<string, {
      isDuplicate: boolean;
      otherOrderNumber?: string;
      otherOrderId?: string;
      reason?: string;
      totalOrdersCount: number;
    }> = {};

    (orders || []).forEach((o) => {
      const phone = o.customerPhone ? o.customerPhone.replace(/\D/g, "") : "";
      const name = o.customerName ? o.customerName.trim().toLowerCase() : "";
      const key = phone.length >= 7 ? `phone:${phone}` : name ? `name:${name}` : null;

      if (!key || !map[key]) {
        duplicateMap[o.id] = { isDuplicate: false, totalOrdersCount: 1 };
        return;
      }

      const clientOrders = map[key].orders;
      const totalCount = map[key].totalCount;

      // Find if there is a suspected duplicate order
      let duplicateRelation: any = null;

      for (const other of clientOrders) {
        if (other.id === o.id) continue;

        // Skip if either is cancelled (so we don't spam warnings for orders already handled)
        if (other.status === "ملغي" || o.status === "ملغي") continue;

        // Check if items are identical
        const oItems = o.items || [];
        const otherItems = other.items || [];
        const isSameItems = oItems.length === otherItems.length && oItems.every((item, idx) => {
          const otherItem = otherItems[idx];
          return otherItem && otherItem.productId === item.productId && otherItem.quantity === item.quantity;
        });

        // Time difference in hours
        const timeDiffMs = Math.abs(new Date(o.date).getTime() - new Date(other.date).getTime());
        const timeDiffHours = timeDiffMs / (1000 * 60 * 60);

        // Suspicion criteria:
        // 1. Same items and within 7 days
        // 2. Same total value and within 48 hours
        // 3. Any order within 24 hours (very likely double click or double submission)
        let suspicionReason = "";
        if (isSameItems && timeDiffHours <= 168) {
          suspicionReason = "نفس المنتجات مكررة خلال أسبوع";
        } else if (Math.abs(Number(o.totalPrice || 0) - Number(other.totalPrice || 0)) < 10 && timeDiffHours <= 48) {
          suspicionReason = "نفس القيمة الإجمالية خلال 48 ساعة";
        } else if (timeDiffHours <= 24) {
          suspicionReason = "أوردر متقارب جداً خلال 24 ساعة";
        }

        if (suspicionReason) {
          duplicateRelation = {
            isDuplicate: true,
            otherOrderNumber: other.orderNumber || other.id.substring(0, 6),
            otherOrderId: other.id,
            reason: suspicionReason,
          };
          break; // Stop at first match
        }
      }

      duplicateMap[o.id] = {
        isDuplicate: !!duplicateRelation,
        otherOrderNumber: duplicateRelation?.otherOrderNumber,
        otherOrderId: duplicateRelation?.otherOrderId,
        reason: duplicateRelation?.reason,
        totalOrdersCount: totalCount,
      };
    });

    return duplicateMap;
  }, [orders]);

  const [showDuplicateFinder, setShowDuplicateFinder] = useState(false);

  const duplicateGroups = useMemo(() => {
    const groups: Array<{
      key: string;
      customerName: string;
      customerPhone: string;
      orders: Order[];
      hasSuspectedDuplicate: boolean;
    }> = [];

    const map: Record<string, {
      customerName: string;
      customerPhone: string;
      orders: Order[];
      hasSuspectedDuplicate: boolean;
    }> = {};

    (orders || []).forEach((o) => {
      const phone = o.customerPhone ? o.customerPhone.replace(/\D/g, "") : "";
      const name = o.customerName ? o.customerName.trim() : "";
      
      const key = phone.length >= 7 ? `phone:${phone}` : name ? `name:${name.toLowerCase()}` : null;
      if (!key) return;

      if (!map[key]) {
        map[key] = {
          customerName: o.customerName,
          customerPhone: o.customerPhone,
          orders: [],
          hasSuspectedDuplicate: false,
        };
      }
      map[key].orders.push(o);
    });

    Object.entries(map).forEach(([key, group]) => {
      if (group.orders.length > 1) {
        let hasSuspectedDuplicate = false;
        
        group.orders.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        for (let i = 0; i < group.orders.length; i++) {
          for (let j = i + 1; j < group.orders.length; j++) {
            const o = group.orders[i];
            const other = group.orders[j];

            if (o.status === "ملغي" || other.status === "ملغي") continue;

            const oItems = o.items || [];
            const otherItems = other.items || [];
            const isSameItems = oItems.length === otherItems.length && oItems.every((item, idx) => {
              const otherItem = otherItems[idx];
              return otherItem && otherItem.productId === item.productId && otherItem.quantity === item.quantity;
            });

            const timeDiffMs = Math.abs(new Date(o.date).getTime() - new Date(other.date).getTime());
            const timeDiffHours = timeDiffMs / (1000 * 60 * 60);

            if (
              (isSameItems && timeDiffHours <= 168) || 
              (Math.abs(Number(o.totalPrice || 0) - Number(other.totalPrice || 0)) < 10 && timeDiffHours <= 48) ||
              (timeDiffHours <= 24)
            ) {
              hasSuspectedDuplicate = true;
              break;
            }
          }
          if (hasSuspectedDuplicate) break;
        }

        group.hasSuspectedDuplicate = hasSuspectedDuplicate;
        groups.push({
          key,
          ...group
        });
      }
    });

    return groups.sort((a, b) => {
      if (a.hasSuspectedDuplicate && !b.hasSuspectedDuplicate) return -1;
      if (!a.hasSuspectedDuplicate && b.hasSuspectedDuplicate) return 1;
      return b.orders.length - a.orders.length;
    });
  }, [orders]);
  const confirmItNeedsReasonBackfill = useMemo(
    () =>
      orders.some((o) => {
        const sync = o.confirmItSync;
        if (!sync) return false;
        const norm = normalizeConfirmItStatus(sync.remoteStatus);
        return norm === 'cancelled' && isGenericConfirmItCancellationReason(o.cancellationReason || sync.cancellationReason);
      }),
    [orders]
  );
  useEffect(() => {
    const storeId = activeStore?.id;
    const token = getCfAuthToken();
    const shouldRunOnce = confirmItForceSyncRef.current || confirmItNeedsReasonBackfill;
    if (!storeId || !token || !confirmItAutoSyncEnabled || (!confirmItHasPendingOrders && !shouldRunOnce)) return;

    const runConfirmItSync = async (options: { force?: boolean; cooldownMs?: number } = {}) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const latestToken = getCfAuthToken();
      if (!latestToken) return;
      await withConfirmItAutoSyncLock(storeId, async () => {
        try {
          const response = await fetch("/api/v1/confirmit/sync-statuses", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${latestToken}`,
            },
            body: JSON.stringify({ storeId }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data?.success) {
            if (data?.requiresAuth || response.status === 401) {
              if (confirmItAuthWarnedRef.current !== storeId) {
                confirmItAuthWarnedRef.current = storeId;
                inAppToast(
                  "مزامنة حالات Confirm It تحتاج ربط حساب Confirm It أو رابط Webhook من صفحة التطبيقات -> Confirm It.",
                  "warning"
                );
              }
              return;
            }
            throw new Error(data?.error || `HTTP ${response.status}`);
          }
          confirmItAuthWarnedRef.current = null;
          if (activeStoreIdRef.current !== storeId) return;

          const patches: any[] = Array.isArray(data.syncedOrders) && data.syncedOrders.length > 0
            ? data.syncedOrders
            : Array.isArray(data.updatedOrders)
            ? data.updatedOrders
            : [];
          if (patches.length > 0) {
            const patchById = new Map(patches.map((p: any) => [String(p.id), p]));
            let shouldRefreshStore = false;
            setOrdersRef.current((prev) => {
              let anyChanged = false;
              const next = prev.map((order) => {
                const patch = patchById.get(String(order.id));
                if (!patch) return order;
                const orderAny = order as any;
                const sameRemote =
                  order.confirmItSync?.remoteStatus === patch.confirmItSync?.remoteStatus &&
                  Boolean(order.confirmItSync?.helpRequested) === Boolean(patch.confirmItSync?.helpRequested) &&
                  String(order.confirmItSync?.helpMessage || "") === String(patch.confirmItSync?.helpMessage ?? order.confirmItSync?.helpMessage ?? "") &&
                  String(order.confirmItSync?.cancellationReason || "") === String(patch.confirmItSync?.cancellationReason ?? order.confirmItSync?.cancellationReason ?? "") &&
                  String(order.cancellationReason || "") === String(patch.cancellationReason ?? order.cancellationReason ?? "") &&
                  order.status === (patch.status ?? order.status) &&
                  order.waybillNumber === (patch.waybillNumber ?? order.waybillNumber) &&
                  order.bostaTrackingNumber === (patch.bostaTrackingNumber ?? order.bostaTrackingNumber) &&
                  order.bostaDeliveryId === (patch.bostaDeliveryId ?? order.bostaDeliveryId) &&
                  order.turboTrackingNumber === (patch.turboTrackingNumber ?? order.turboTrackingNumber) &&
                  orderAny.bostaTerminatedAt === (patch.bostaTerminatedAt ?? orderAny.bostaTerminatedAt) &&
                  (patch.shippingAndInsuranceDeducted === undefined || order.shippingAndInsuranceDeducted === patch.shippingAndInsuranceDeducted) &&
                  (patch.inspectionFeeDeducted === undefined || order.inspectionFeeDeducted === patch.inspectionFeeDeducted) &&
                  (patch.returnFeeDeducted === undefined || order.returnFeeDeducted === patch.returnFeeDeducted) &&
                  (patch.shippingPointsRefundedAt === undefined || order.shippingPointsRefundedAt === patch.shippingPointsRefundedAt);
                if (sameRemote) return order;
                anyChanged = true;
                if (
                  (patch.bostaTerminatedAt && !orderAny.bostaTerminatedAt) ||
                  (patch.shippingPointsRefundedAt && !order.shippingPointsRefundedAt) ||
                  (patch.shippingAndInsuranceDeducted === false && order.shippingAndInsuranceDeducted === true) ||
                  (patch.inspectionFeeDeducted === false && order.inspectionFeeDeducted === true)
                ) {
                  shouldRefreshStore = true;
                }
                return {
                  ...order,
                  status: patch.status ?? order.status,
                  confirmItSync: patch.confirmItSync ?? order.confirmItSync,
                  confirmedAt: patch.confirmedAt ?? order.confirmedAt,
                  ...(patch.confirmedVia !== undefined ? { confirmedVia: patch.confirmedVia } : orderAny.confirmedVia !== undefined ? { confirmedVia: orderAny.confirmedVia } : {}),
                  ...(patch.cancelledAt !== undefined ? { cancelledAt: patch.cancelledAt } : orderAny.cancelledAt !== undefined ? { cancelledAt: orderAny.cancelledAt } : {}),
                  ...(patch.cancelledVia !== undefined ? { cancelledVia: patch.cancelledVia } : orderAny.cancelledVia !== undefined ? { cancelledVia: orderAny.cancelledVia } : {}),
                  cancellationReason: patch.cancellationReason ?? order.cancellationReason,
                  notes: patch.notes ?? order.notes,
                  internalNotes: patch.internalNotes ?? order.internalNotes,
                  auditLogs: patch.auditLogs ?? order.auditLogs,
                  confirmationLogs: patch.confirmationLogs ?? order.confirmationLogs,
                  waybillNumber: patch.waybillNumber ?? order.waybillNumber,
                  bostaTrackingNumber: patch.bostaTrackingNumber ?? order.bostaTrackingNumber,
                  bostaDeliveryId: patch.bostaDeliveryId ?? order.bostaDeliveryId,
                  ...(patch.turboTrackingNumber !== undefined ? { turboTrackingNumber: patch.turboTrackingNumber } : {}),
                  ...(patch.turboDeliveryId !== undefined ? { turboDeliveryId: patch.turboDeliveryId } : {}),
                  ...(patch.cancelledWaybillNumber !== undefined ? { cancelledWaybillNumber: patch.cancelledWaybillNumber } : {}),
                  ...(patch.bostaStatus !== undefined ? { bostaStatus: patch.bostaStatus } : {}),
                  ...(patch.bostaStatusCode !== undefined ? { bostaStatusCode: patch.bostaStatusCode } : {}),
                  ...(patch.bostaTerminatedAt !== undefined ? { bostaTerminatedAt: patch.bostaTerminatedAt } : {}),
                  ...(patch.bostaTerminatedBeforePickup !== undefined ? { bostaTerminatedBeforePickup: patch.bostaTerminatedBeforePickup } : {}),
                  ...(patch.shippingAndInsuranceDeducted !== undefined ? { shippingAndInsuranceDeducted: patch.shippingAndInsuranceDeducted } : {}),
                  ...(patch.inspectionFeeDeducted !== undefined ? { inspectionFeeDeducted: patch.inspectionFeeDeducted } : {}),
                  ...(patch.returnFeeDeducted !== undefined ? { returnFeeDeducted: patch.returnFeeDeducted } : {}),
                  ...(patch.shippingPointsRefundedAt !== undefined ? { shippingPointsRefundedAt: patch.shippingPointsRefundedAt } : {}),
                  updatedAt: patch.updatedAt ?? order.updatedAt,
                } as Order;
              });
              return anyChanged ? next : prev;
            });
            if (shouldRefreshStore) {
              void onRefreshRef.current?.();
            }
          } else if (Number(data.updatedCount || 0) > 0) {
            await onRefreshRef.current?.();
          }
        } catch (error) {
          console.warn("[CONFIRM-IT-AUTO-SYNC] Status refresh failed:", error);
        }
      }, options);
    };

    // Always force-pull once on fresh page load / browser refresh so F5 immediately reflects WhatsApp replies.
    const isInitialMountForStore = confirmItInitialSyncedStoreRef.current !== storeId;
    if (isInitialMountForStore) {
      confirmItInitialSyncedStoreRef.current = storeId;
    }
    const force = confirmItForceSyncRef.current || isInitialMountForStore;
    confirmItForceSyncRef.current = false;
    void runConfirmItSync({ force, cooldownMs: 15_000 });

    // Auto-pull when the user returns from WhatsApp / Confirm It tab (only while pending orders exist).
    const handleTabReturn = () => {
      if (confirmItHasPendingOrders && typeof document !== "undefined" && document.visibilityState === "visible") {
        void runConfirmItSync({ cooldownMs: 15_000 });
      }
    };
    const handleWindowFocus = () => {
      if (confirmItHasPendingOrders) {
        void runConfirmItSync({ cooldownMs: 15_000 });
      }
    };

    // Live background polling every 30s while the Orders tab is visible and pending orders exist.
    const intervalId = confirmItHasPendingOrders
      ? window.setInterval(() => {
          if (typeof document === "undefined" || document.visibilityState === "visible") {
            void runConfirmItSync({ cooldownMs: 25_000 });
          }
        }, 30_000)
      : null;

    document.addEventListener("visibilitychange", handleTabReturn);
    window.addEventListener("focus", handleWindowFocus);

    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleTabReturn);
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, [activeStore?.id, confirmItAutoSyncEnabled, confirmItHasPendingOrders, confirmItNeedsReasonBackfill, confirmItRefreshVersion]);

  const handleManualRefresh = async () => {
    if (!onRefresh) return;
    const refreshOrdersAndTriggerConfirmIt = async () => {
      await onRefresh();
      confirmItForceSyncRef.current = true;
      setConfirmItRefreshVersion((version) => version + 1);
    };
    setIsRefreshing(true);
    try {
      if (activeStore?.id) {
        const connectedPlatforms = settings?.connectedPlatforms || [];
        const platformConfigs = settings?.platformConfigs || {};
        const PULL_SYNC_PLATFORMS = new Set(["wuilt", "shopify", "salla", "zid", "taager"]);
        const activePlatforms = connectedPlatforms.filter(
          (p: string) => PULL_SYNC_PLATFORMS.has(p) && platformConfigs[p]?.isActive,
        );

        if (activePlatforms.length === 0) {
          await refreshOrdersAndTriggerConfirmIt();
          alert(
            "لا توجد منصات ربط نشطة (مثل سلة أو وويلت) لمزامنة الطلبات منها حالياً. تم تحديث سجل الطلبات من السحابة بنجاح.",
          );
          return;
        }

        let anySuccess = false;
        let totalSynced = 0;
        let totalUpdated = 0;
        let errors: string[] = [];

        for (const platformId of activePlatforms) {
          try {
            const res = await fetch(
              `/api/sync/platform/${platformId}/${activeStore.id}?type=orders`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
              },
            );
            if (res.ok) {
              const data = await res.json();
              anySuccess = true;
              totalSynced += data.processed || 0;
              totalUpdated += data.actualWrites || 0;
            } else {
              const errData = await res.json().catch(() => ({}));
              errors.push(
                `فشلت المزامنة مع ${platformId}: ${errData.error || res.statusText}`,
              );
            }
          } catch (err: any) {
            errors.push(`خطأ اتصال مع ${platformId}: ${err.message || err}`);
          }
        }

        await refreshOrdersAndTriggerConfirmIt();

        if (errors.length > 0) {
          alert(
            `تنبيهات أثناء المزامنة مع بعض المنصات:\n${errors.join("\n")}\n\nتم تحديث وعرض الطلبات السحابية والمحلية المتوفرة.`,
          );
        } else if (anySuccess) {
          if (totalSynced > 0 || totalUpdated > 0) {
            alert(
              `تمت المزامنة بنجاح من كافة المنصات!\n- تم معالجة ${totalSynced} سجل.\n- تم تحديث ${totalUpdated} طلب في قاعدة البيانات.`,
            );
          } else {
            alert(
              "تمت المزامنة بنجاح: لا توجد طلبات جديدة أو تحديثات حالية في متاجرك المتصلة.",
            );
          }
        } else {
          alert(
            "لم نتمكن من المزامنة مع المنصات المتصلة. يرجى التحقق من إعدادات الربط ومفاتيح API في صفحة الإعدادات.",
          );
        }
      } else {
        await refreshOrdersAndTriggerConfirmIt();
      }
    } catch (e: any) {
      alert(`فشلت مزامنة التطبيق: ${e.message || e}`);
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  const [activeTab, setActiveTab] = useState("الجميع");
  const [mainSection, setMainSection] = useState<'orders' | 'analytics'>('orders');
  const [showStatusGuide, setShowStatusGuide] = useState(false);
  const [showAnalyticsHub, setShowAnalyticsHub] = useState(false);
  const [analyticsTab, setAnalyticsTab] = useState<
    "summary" | "chart" | "govs" | "products" | "carriers"
  >("summary");
  const [viewMode, setViewMode] = useState<"list" | "kanban">("list");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [displayDensity, setDisplayDensity] = useState<'comfortable' | 'compact'>(() => {
    return (localStorage.getItem('orders_display_density') as 'comfortable' | 'compact') || 'comfortable';
  });
  const [smartActionFilter, setSmartActionFilter] = useState<'all' | 'high_risk' | 'pending_bosta' | 'pending_compensation' | 'pending_confirmation' | 'uncollected_cod' | 'carrier_exception'>('all');
  const [unlockedWaybillOrderIds, setUnlockedWaybillOrderIds] = useState<Set<string>>(new Set());
  const canUnlockWaybillStatus = useMemo(
    () => canManagerUnlockCarrierStatus(currentUser, activeStore),
    [currentUser, activeStore]
  );
  
  // Real Bosta Shipping Integration States
  const [bostaTrackingOrder, setBostaTrackingOrder] = useState<Order | null>(null);
  const [bostaTrackingNumber, setBostaTrackingNumber] = useState<string | null>(null);
  const [bostaModalInitialTab, setBostaModalInitialTab] = useState<'tracking' | 'notify' | 'manage'>('tracking');
  const [isBostaLoading, setIsBostaLoading] = useState<string | null>(null);
  const [confirmItLoadingId, setConfirmItLoadingId] = useState<string | null>(null);
  const [akkedLoadingId, setAkkedLoadingId] = useState<string | null>(null);
  const [sentWhatsAppOrders, setSentWhatsAppOrders] = useState<Set<string>>(new Set());
  const [isBulkSendingBosta, setIsBulkSendingBosta] = useState(false);
  const [isBulkPrintingBosta, setIsBulkPrintingBosta] = useState(false);
  const [orderToConfirm, setOrderToConfirm] = useState<Omit<
    Order,
    "id"
  > | null>(null);
  const [orderForWaybill, setOrderForWaybill] = useState<{
    orderId: string;
    newStatus: OrderStatus;
  } | null>(null);

  // Advanced Filters
  const [filterGov, setFilterGov] = useState("");
  const [filterCompany, setFilterCompany] = useState("");
  const [filterEmployee, setFilterEmployee] = useState("");
  const [dateRange, setDateRange] = useState({ start: "", end: "" });
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showAuditLog, setShowAuditLog] = useState<Order | null>(null);
  const [showAssignment, setShowAssignment] = useState<Order | null>(null);
  const [reportPreviewHtml, setReportPreviewHtml] = useState<string | null>(
    null,
  );
  const [reportIsContinuous, setReportIsContinuous] = useState(false);
  const [reportOrientation, setReportOrientation] = useState<"portrait" | "landscape">("landscape");

  useEffect(() => {
    if (reportPreviewHtml !== null) {
      try {
        const storeName = activeStore?.name || "متجري";
        const html = generateOrdersReportHTML(
          filteredOrders || [],
          settings,
          storeName,
          undefined,
          reportIsContinuous,
          reportOrientation
        );
        if (html) {
          setReportPreviewHtml(html);
        }
      } catch (err) {
        console.error("Error regenerating report HTML:", err);
      }
    }
  }, [reportIsContinuous, reportOrientation]);

  const addAuditLog = (orderId: string, action: string, details: string) => {
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id === orderId) {
          const newLog: AuditLog = {
            id: Math.random().toString(36).substr(2, 9),
            action,
            details,
            timestamp: new Date().toISOString(),
            userEmail: currentUser?.email || "System",
          };
          return {
            ...o,
            auditLogs: [...(o.auditLogs || []), newLog],
          };
        }
        return o;
      }),
    );
  };

  const activeCompanies = useMemo(
    () => {
      const keys = new Set<string>([
        "بوسطة",
        "تربو",
        ...Object.keys(settings.shippingOptions || {}),
        ...Object.keys(settings.activeCompanies || {}),
        ...(settings.companyNames ? Object.keys(settings.companyNames) : [])
      ]);
      return Array.from(keys).filter(
        (company) => settings.activeCompanies?.[company] !== false,
      );
    },
    [settings.shippingOptions, settings.activeCompanies, settings.companyNames],
  );

  const uniqueCustomers = useMemo(() => {
    const customerMap = new Map<
      string,
      Pick<CustomerProfile, "name" | "phone" | "address">
    >();
    orders.forEach((order) => {
      const cleanPhone = (order.customerPhone || "")
        .replace(/\s/g, "")
        .replace("+2", "");
      if (cleanPhone && !customerMap.has(cleanPhone)) {
        customerMap.set(cleanPhone, {
          name: order.customerName,
          phone: order.customerPhone,
          address: order.customerAddress,
        });
      }
    });
    return Array.from(customerMap.values());
  }, [orders]);

  const handleEditOrder = (order: Order) => {
    navigate(`${storePrefix}/orders/edit/${order.id}`);
  };

  const handleSendToConfirmIt = async (order: Order) => {
    if (!canSendOrderConfirmation(order)) {
      inAppToast("لا يمكن إرسال هذا الطلب للتأكيد (مستورد أو معتمد من الشحن أو تجاوز مرحلة التأكيد).", "warning");
      return;
    }
    if (!activeStore?.id) {
      inAppToast("تعذر تحديد المتجر الحالي.", "error");
      return;
    }
    if (!isConfirmItEnabled(settings)) {
      inAppToast("تطبيق Confirm It غير مفعل في المتجر حالياً.", "warning");
      return;
    }
    setConfirmItLoadingId(order.id);
    try {
      const cfAuthToken = getCfAuthToken();
      if (!cfAuthToken) {
        inAppToast("جلسة الدخول غير موجودة أو انتهت. يرجى تسجيل الدخول من جديد.", "error");
        return;
      }
      const res = await fetch("/api/v1/confirmit/send-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfAuthToken}`,
        },
        body: JSON.stringify({
          storeId: activeStore.id,
          order,
          manual: true,
          persistOrderStatus: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const preview = buildConfirmItOrderPayload(order, {
        includeShippingLines: settings.confirmItConfig?.includeShippingLines !== false,
      });

      recordWebhookDeliveryLog(
        {
          id: `confirmit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          storeId: activeStore.id,
          eventId: `confirmit_${order.id}`,
          event: "order.completed",
          url: data.maskedUrl || maskConfirmItTarget(),
          statusCode: data.statusCode || res.status,
          statusText: data.success
            ? data.alreadyExists
              ? "Confirm It: Order already exists"
              : "Confirm It: 201 Created"
            : "Confirm It: Failed",
          success: Boolean(data.success),
          durationMs: data.durationMs,
          error: data.success ? undefined : data.error || "Confirm It dispatch failed",
          timestamp: new Date().toISOString(),
          payloadSummary: {
            orderNumber: order.orderNumber || order.id,
            customerName: order.customerName,
            customerPhone: order.customerPhone,
            totalPrice: order.totalPrice ?? order.productPrice,
            productName: order.productName,
          },
          fullPayload: preview.payload || undefined,
        },
        activeStore.id,
      );

      if (data.syncRecord) {
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? { ...o, confirmItSync: data.syncRecord } : o)),
        );
      }

      if (data.success) {
        inAppToast(data.message || "تم إرسال الطلب إلى Confirm It بنجاح!", "success");
      } else {
        inAppToast(data.error || "فشل إرسال الطلب إلى Confirm It.", "error");
      }
    } catch (err: any) {
      inAppToast(err?.message || "تعذر الاتصال بخادم Confirm It.", "error");
    } finally {
      setConfirmItLoadingId(null);
    }
  };

  const handleSendToAkked = async (order: Order) => {
    if (!canSendOrderConfirmation(order)) {
      inAppToast("لا يمكن إرسال هذا الطلب للتأكيد (مستورد أو معتمد من الشحن أو تجاوز مرحلة التأكيد).", "warning");
      return;
    }
    if (!activeStore?.id) {
      inAppToast("تعذر تحديد المتجر الحالي.", "error");
      return;
    }
    if (!isAkkedProviderEnabled(settings)) {
      inAppToast("تطبيق أكد (Akked) غير مفعل في المتجر حالياً.", "warning");
      return;
    }
    setAkkedLoadingId(order.id);
    try {
      const cfAuthToken = getCfAuthToken();
      if (!cfAuthToken) {
        inAppToast("جلسة الدخول غير موجودة أو انتهت. يرجى تسجيل الدخول من جديد.", "error");
        return;
      }
      const res = await fetch("/api/v1/akked/send-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfAuthToken}`,
        },
        body: JSON.stringify({
          storeId: activeStore.id,
          order,
          manual: true,
          persistOrderStatus: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const previewPayload = buildAkkedPayload("order.completed", order, {
        storeName: activeStore.name || settings.storeName,
        language: settings.akkedIntegration?.language || "ar",
        templateKey: settings.akkedIntegration?.defaultTemplateKey || "order_confirmation",
      });

      recordWebhookDeliveryLog(
        {
          id: `akked_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          storeId: activeStore.id,
          eventId: `akked_${order.id}`,
          event: "order.completed",
          url: data.maskedTarget || "https://akked.app/api/v1/messages",
          statusCode: data.statusCode || res.status,
          statusText: data.success ? "Akked: Sent" : "Akked: Failed",
          success: Boolean(data.success),
          durationMs: data.durationMs,
          error: data.success ? undefined : data.error || "Akked dispatch failed",
          timestamp: new Date().toISOString(),
          payloadSummary: {
            orderNumber: order.orderNumber || order.id,
            customerName: order.customerName,
            customerPhone: order.customerPhone,
            totalPrice: order.totalPrice ?? order.productPrice,
            productName: order.productName,
          },
          fullPayload: previewPayload,
        },
        activeStore.id,
      );

      if (data.syncRecord) {
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? { ...o, akkedSync: data.syncRecord } : o)),
        );
      }

      if (data.success) {
        inAppToast(data.message || "تم إرسال الطلب عبر منصة أكد بنجاح!", "success");
      } else {
        inAppToast(data.error || "فشل إرسال الطلب عبر منصة أكد.", "error");
      }
    } catch (err: any) {
      inAppToast(err?.message || "تعذر الاتصال بمنصة أكد.", "error");
    } finally {
      setAkkedLoadingId(null);
    }
  };

  const handleSendWhatsAppAPI = async (order: Order, templateId: string, silent = false) => {
    if (templateId === 'confirm' && !canSendOrderConfirmation(order)) {
      if (!silent) inAppToast('لا يمكن إرسال رسالة تأكيد لهذا الطلب لأنه مستورد من الشيت أو تجاوز مرحلة التأكيد.', 'warning');
      return;
    }
    if (templateId === 'shipping' && !getOrderCarrierActions(order).canSendCarrierTrackingNotification) {
      if (!silent) inAppToast('إرسال إشعار التتبع متاح فقط للشحنات النشطة غير المقفولة أو المنتهية.', 'warning');
      return;
    }
    const isWaConfigured = isWhatsAppApiEnabled(settings);
    if (!isWaConfigured) {
      if (!silent) inAppToast('نظام Meta WhatsApp API غير مفعل حالياً.', 'warning');
      return;
    }

    let template = (settings.whatsappTemplates || []).find(t => t.id === templateId || t.label?.includes(templateId === 'confirm' ? 'تأكيد' : 'شحن'));
    if (!template) {
      if (templateId === 'confirm') {
        template = {
          id: 'confirm',
          label: 'تأكيد الطلب',
          text: `مرحباً بك عزيزي {customerName} 🌸\nنشكرك على طلبك من متجر {storeName}.\n\n📦 تفاصيل الطلب: رقم #{orderNumber}\n🛍️ المنتجات المطلوبة:\n{products}\n\n💰 إجمالي المبلغ: {total} {currency}\n📍 عنوان التوصيل: {address} - {city}\n\nيرجى تأكيد طلبك للبدء في شحنه إليك فوراً:`,
          buttons: ['تأكيد الطلب 👍', 'تعديل العنوان ✍️', 'إلغاء الطلب ❌'],
          footer: 'خدمة عملاء {storeName}'
        };
      } else if (templateId === 'shipping') {
        template = {
          id: 'shipping',
          label: 'تتبع الشحنة',
          text: `عزيزي {customerName} 🚚\nتم تسليم طلبك رقم #{orderNumber} إلى شركة الشحن ({shippingCompany}).\nرقم التتبع: {trackingNumber}\nقيمة الطلب: {total} {currency}`,
          buttons: ['تتبع الشحنة 📦', 'مساعدة 💬'],
          footer: 'خدمة عملاء {storeName}'
        };
      } else {
        template = {
          id: templateId,
          label: 'إشعار بالطلب',
          text: `مرحباً {customerName}، تحديث بخصوص طلبك رقم #{orderNumber} من متجر {storeName}. الإجمالي: {total} {currency}.`,
          buttons: ['متابعة الطلب 👍'],
          footer: 'خدمة عملاء {storeName}'
        };
      }
    }

    let phone = order.customerPhone || '';
    // Clean phone number: remove all non-digits
    const cleanPhone = phone.replace(/\D/g, '');
    // If it starts with 0 and is 11 digits (Egyptian format), prepend 2
    if (cleanPhone.startsWith('0') && cleanPhone.length === 11) {
      phone = '2' + cleanPhone;
    } else {
      phone = cleanPhone;
    }

    const storeDisplayName = activeStore?.name || (settings as any)?.storeName || (settings as any)?.general?.storeName || 'متجرنا';
    const formattedFooter = template.footer ? template.footer.replace(/{storeName}/g, storeDisplayName).replace(/\[اسم المتجر\]/g, storeDisplayName) : undefined;
    const formattedButtons = template.buttons?.map(btn => btn.replace(/{storeName}/g, storeDisplayName).replace(/\[اسم المتجر\]/g, storeDisplayName));
    const message = whatsappService.formatMessage(template.text, order, settings, formattedButtons, formattedFooter, storeDisplayName);
    const activeConfig = {
      ...settings.whatsappConfig,
      isActive: true
    };
    const result = await whatsappService.sendMessage(phone, message, activeConfig, formattedButtons, formattedFooter, storeDisplayName);
    
    if (result.success) {
      if (!silent) alert(`تم إرسال رسالة تأكيد الطلب بنجاح إلى ${order.customerPhone} عبر WhatsApp API ✅`);
      addAuditLog(order.id, 'إرسال واتساب API', `تم إرسال قالب: ${template.label}`);
      setSentWhatsAppOrders((prev) => {
        const next = new Set(prev);
        next.add(order.id);
        return next;
      });
    } else {
      if (!silent) alert(`فشل إرسال الرسالة: ${result.error} ❌`);
      else console.error(`WhatsApp API Auto-send failed for order ${order.orderNumber}:`, result.error);
    }
  };

  // Unified Shipping Adapter Handler
  const handleSendToShipping = async (order: Order, preferredCarrier?: string) => {
    if (!getOrderCarrierActions(order).canDispatchToCarrier) {
      inAppToast('لا يمكن إرسال هذا الطلب لشركة الشحن لأنه معتمد من الشيت أو منتهٍ أو لديه بوليصة بالفعل.', 'warning');
      return;
    }
    const carrierToUse = preferredCarrier || order.shippingCompany;
    const adapter = getShippingAdapter(carrierToUse);
    if (!adapter) {
      await inAppAlert(`شركة الشحن "${carrierToUse || 'غير المحددة'}" غير مدعومة للربط الآلي حالياً. يرجى اختيار "تربو" أو "بوسطة".`, { type: 'warning' });
      return;
    }

    const carrierName = adapter.getCarrierName();
    const config = carrierName === 'بوسطة' ? settings?.bostaConfig : settings?.turboConfig;

    const hasKey = Boolean(config?.apiKey || (config as any)?.authenticationKey);
    if (!hasKey) {
      await inAppAlert(`يرجى ضبط إعدادات الربط مع شركة ${carrierName} أولاً في تبويب الشحن.`, { type: 'error' });
      return;
    }

    if (carrierName === 'بوسطة') {
      const bostaMatches = findBostaOutOfCoverageMatches(
        {
          governorate: order.governorate,
          city: order.city,
          shippingArea: order.shippingArea,
          customerAddress: order.customerAddress,
        },
        settings?.bostaConfig
      );
      if (bostaMatches.length > 0) {
        const proceed = await inAppConfirm(
          `⚠️ منطقة هذا الطلب (${bostaMatches[0].item.governorate} · ${bostaMatches[0].item.fullName}) مسجلة حالياً ضمن قائمة المناطق «خارج تغطية بوسطة».\n\nهل تريد المتابعة وإرسال الشحنة لبوسطة على أي حال؟`,
          {
            title: 'تنبيه: منطقة خارج تغطية بوسطة',
            type: 'warning',
            confirmText: 'متابعة الإرسال لبوسطة',
            cancelText: 'إلغاء وتعديل الشركة',
          }
        );
        if (!proceed) return;
      }
    }

    setIsBostaLoading(order.id);
    try {
      const enrichedItems = Array.isArray(order.items)
        ? order.items.map((item) => {
            const matchedProduct = (settings.products || []).find(
              (p) => p.id === item.productId || p.name === item.name
            );
            if (!matchedProduct) return item;
            const allProductImages = Array.from(
              new Set([matchedProduct.thumbnail, ...(matchedProduct.images || [])].filter(Boolean))
            ) as string[];
            const resolvedShippingImages =
              Array.isArray(item.shippingImages) && item.shippingImages.length > 0
                ? item.shippingImages
                : Array.isArray(matchedProduct.shippingImages) && matchedProduct.shippingImages.length > 0
                ? matchedProduct.shippingImages
                : matchedProduct.thumbnail
                ? [matchedProduct.thumbnail]
                : allProductImages.slice(0, 1);
            return {
              ...item,
              shippingImages: resolvedShippingImages,
              thumbnail: resolvedShippingImages[0] || item.thumbnail || matchedProduct.thumbnail || matchedProduct.images?.[0],
              images: resolvedShippingImages.length > 0 ? resolvedShippingImages : ((item as any).images || matchedProduct.images),
            };
          })
        : order.items;
      const orderBrandLabel = resolveOrderBrandName(
        order,
        settings?.bostaConfig?.bostaBrands,
        activeStore?.name || settings?.storeName,
        settings?.bostaConfig
      );
      const matchedBostaBrand = resolveBostaBrandMatch(
        orderBrandLabel,
        settings?.bostaConfig?.bostaBrands,
        order.bostaBrandId || settings?.bostaConfig?.defaultBrandId
      );
      const unifiedRouting = resolveUnifiedBostaRoutingForOrder(order, settings);
      const resolvedPickupAndReturnLocId =
        unifiedRouting.pickupAndReturnLocationId ||
        matchedBostaBrand?.returnLocationId ||
        resolveBostaLocationIdForBrand(
          orderBrandLabel,
          settings?.bostaConfig?.businessLocations
        );
      const resolvedBostaBrandId = unifiedRouting.bostaBrandId || matchedBostaBrand?._id;
      const baseOrderWithImages = {
        ...order,
        items: enrichedItems,
        ...(orderBrandLabel ? {
          subSenderName: order.subSenderName || orderBrandLabel,
          storeName: (order as any).storeName || orderBrandLabel
        } : {}),
        ...(resolvedBostaBrandId ? { bostaBrandId: resolvedBostaBrandId } : {}),
        ...(resolvedPickupAndReturnLocId ? {
          bostaBusinessLocationId: resolvedPickupAndReturnLocId,
          bostaReturnLocationId: resolvedPickupAndReturnLocId
        } : {}),
      };
      const orderToSend = preferredCarrier && baseOrderWithImages.shippingCompany !== carrierName
        ? { ...baseOrderWithImages, shippingCompany: carrierName }
        : baseOrderWithImages;

      const res = await adapter.createShipment(orderToSend, config);
      if (res.success && res.waybillNumber) {
        const trackingNum = res.waybillNumber;

        const orderWithWaybill: Order = {
          ...orderToSend,
          waybillNumber: trackingNum,
          shippingCompany: carrierName,
          status: 'تم_الارسال' as OrderStatus,
        };

        if (carrierName === 'بوسطة') {
          orderWithWaybill.bostaTrackingNumber = trackingNum;
          orderWithWaybill.bostaDeliveryId = res.shipmentId || trackingNum;
        } else if (carrierName === 'تربو') {
          orderWithWaybill.turboTrackingNumber = trackingNum;
          orderWithWaybill.turboDeliveryId = res.shipmentId || trackingNum;
        }

        // 1. Sync Inventory
        const { updatedProducts, stockDeducted } = updateInventoryForOrder(
          orderWithWaybill,
          'تم_الارسال' as OrderStatus,
          settings.products,
        );
        if (stockDeducted !== order.stockDeducted) {
          setSettings((prev) => ({ ...prev, products: updatedProducts }));
        }

        // 2. Update Financials / Wallet
        const { updatedOrderData: financialUpdatedOrder, newTransactions } =
          processFinancialsForStatusChange(orderWithWaybill, 'تم_الارسال' as OrderStatus);
        const finalUpdatedOrder = { ...financialUpdatedOrder, stockDeducted };

        if (newTransactions.length > 0) {
          setWallet((prev) => appendWalletTransactions(prev, newTransactions));
        }

        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? finalUpdatedOrder : o)),
        );

        addAuditLog(order.id, `إنشاء بوليصة ${carrierName} وتغيير الحالة تلقائياً`, `تم إنشاء البوليصة رقم ${trackingNum} بنجاح وتم تغيير حالة الطلب تلقائياً إلى "تم الإرسال"`);

        // Auto-send tracking link via WhatsApp API if configured
        if (carrierName === 'بوسطة' && settings?.bostaConfig?.autoSendWhatsAppTracking && isWhatsAppApiEnabled(settings)) {
          try {
            const trackingMsg = bostaService.formatTrackingMessage(
              order,
              trackingNum,
              settings.storeName || 'متجرنا',
              settings.bostaConfig.whatsappTrackingMessageTemplate
            );
            let phone = order.customerPhone || '';
            const cleanPhone = phone.replace(/\D/g, '');
            if (cleanPhone.startsWith('01') && cleanPhone.length === 11) {
              phone = '2' + cleanPhone;
            } else {
              phone = cleanPhone;
            }
            if (phone) {
              whatsappService.sendMessage(phone, trackingMsg, settings.whatsappConfig).then((waRes) => {
                if (waRes.success) {
                  addAuditLog(order.id, 'إرسال رابط تتبع بوسطة', `تم إرسال رابط التتبع (${trackingNum}) للعميل عبر WhatsApp`);
                }
              });
            }
          } catch (waErr) {
            console.error('Error auto-sending Bosta tracking link via WhatsApp:', waErr);
          }
        } else if (isWhatsAppApiEnabled(settings) && settings.whatsappConfig?.autoSendOnStatusChange) {
          try {
            handleSendWhatsAppAPI(finalUpdatedOrder, 'shipping', true);
          } catch (waErr) {
            console.error('Error auto-sending status change WhatsApp notification:', waErr);
          }
        }

        if (carrierName === 'بوسطة' || carrierName === 'تربو') {
          const shouldPrint = await inAppConfirm(
            `تم إنشاء الشحنة بنجاح في ${carrierName} وتحديث حالة الطلب إلى "تم الإرسال"! ✅\nرقم البوليصة الرسمية (AWB): ${trackingNum}\n\nهل ترغب في فتح وطباعة بوليصة الشحن الرسمية (PDF) الآن؟`,
            {
              title: `تم إنشاء شحنة ${carrierName} بنجاح`,
              type: 'success',
              confirmText: 'طباعة البوليصة الآن',
              cancelText: 'لاحقاً',
            }
          );
          if (shouldPrint) {
            handlePrintShippingAwb(orderWithWaybill);
          }
        } else {
          inAppToast(`تم إرسال الطلب إلى شركة ${carrierName} بنجاح! رقم البوليصة: ${trackingNum}`, 'success');
        }
      } else {
        await inAppAlert(`فشل إنشاء الشحنة في ${carrierName}: ${res.error || 'خطأ غير معروف'}`, { type: 'error' });
      }
    } catch (err: any) {
      await inAppAlert(`خطأ أثناء الاتصال بشركة ${carrierName}: ${err.message || 'خطأ غير متوقع'}`, { type: 'error' });
    } finally {
      setIsBostaLoading(null);
    }
  };

  const handleSendOrderToShipping = (order: Order) => handleSendToShipping(order);
  const handleSendOrderToBosta = (order: Order) => handleSendToShipping(order);
  const handleSendOrderToTurbo = (order: Order) => handleSendToShipping(order, 'تربو');


  const handleCancelShipping = async (order: Order) => {
    if (isSheetReconciledOrder(order) || isOrderTerminalStatus(order)) {
      inAppToast(
        "لا يمكن إلغاء البوليصة لطلب معتمد من الشيت أو في حالة نهائية (مسلّم/مرتجع/ملغي)",
        "warning"
      );
      return;
    }
    let adapter: ShippingAdapter | null = null;
    if (order.turboTrackingNumber || order.turboDeliveryId) {
      adapter = getShippingAdapter('تربو');
    } else if (order.bostaDeliveryId || order.bostaTrackingNumber) {
      adapter = getShippingAdapter('بوسطة');
    } else {
      adapter = getShippingAdapter(order.shippingCompany);
    }

    if (!adapter) {
      adapter = getShippingAdapter('تربو') || getShippingAdapter('بوسطة');
    }

    const carrierName = adapter?.getCarrierName() || order.shippingCompany || 'شركة الشحن';
    const config = carrierName === 'بوسطة' ? settings?.bostaConfig : settings?.turboConfig;
    const trackingId = order.turboTrackingNumber || order.bostaTrackingNumber || order.waybillNumber || order.bostaDeliveryId;

    if (!trackingId) {
      await inAppAlert('لا يوجد رقم بوليصة أو معرّف شحنة لهذا الطلب.', { type: 'warning' });
      return;
    }

    const confirmCancel = await inAppConfirm(
      `هل أنت متأكد من إلغاء الشحنة رقم ${trackingId} وحذفها تماماً من شركة ${carrierName}؟\n\n(سيتم مسح بيانات البوليصة وإعادة حالة الطلب إلى "قيد التنفيذ")`,
      {
        title: `تأكيد إلغاء بوليصة ${carrierName}`,
        type: 'warning',
        confirmText: 'نعم، إلغاء الشحنة',
        cancelText: 'تراجع',
      }
    );

    if (!confirmCancel) return;

    setIsBostaLoading(order.id);
    try {
      let isSuccess = false;
      if (adapter) {
        const res = await adapter.cancelShipment(trackingId, config);
        isSuccess = !!res.success;
        if (!isSuccess) {
          const forceClear = await inAppConfirm(
            `تعذر إلغاء الشحنة على خوادم ${carrierName}: ${res.error || 'خطأ غير معروف'}.\n\n(قد تكون الشحنة ملغية مسبقاً على السيرفر أو أن رقم التتبع لا يطابق خوادم الشركة).\n\nهل ترغب في مسح بيانات البوليصة محلياً وإعادة الطلب إلى "قيد التنفيذ"؟`,
            {
              title: 'مسح بيانات البوليصة محلياً',
              type: 'warning',
              confirmText: 'نعم، مسح البيانات محلياً',
              cancelText: 'إلغاء',
            }
          );
          if (forceClear) {
            isSuccess = true;
          }
        }
      } else {
        isSuccess = true;
      }

      if (isSuccess) {
        // 1. Sync Inventory using 'قيد_التنفيذ' status
        const { updatedProducts, stockDeducted } = updateInventoryForOrder(
          { ...order, status: 'قيد_التنفيذ' as OrderStatus },
          'قيد_التنفيذ' as OrderStatus,
          settings.products,
        );
        if (stockDeducted !== order.stockDeducted) {
          setSettings((prev) => ({ ...prev, products: updatedProducts }));
        }

        // 2. Update Financials / Wallet
        const { updatedOrderData: financialUpdatedOrder, newTransactions } =
          processFinancialsForStatusChange(order, 'قيد_التنفيذ' as OrderStatus);

        // 3. Construct the final order with cleared out tracking info
        const finalUpdatedOrder: Order = {
          ...financialUpdatedOrder,
          waybillNumber: '',
          bostaDeliveryId: '',
          bostaTrackingNumber: '',
          turboTrackingNumber: '',
          turboDeliveryId: '',
          status: 'قيد_التنفيذ' as OrderStatus,
          stockDeducted,
        };

        if (newTransactions.length > 0) {
          setWallet((prev) => appendWalletTransactions(prev, newTransactions));
        }

        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? finalUpdatedOrder : o)),
        );

        addAuditLog(order.id, `إلغاء وحذف بوليصة ${carrierName}`, `تم إلغاء الشحنة بنجاح ومسح رقم البوليصة ${trackingId} وإرجاع حالة الطلب إلى "قيد التنفيذ"`);

        await inAppAlert(`تم إلغاء الشحنة ومسح بيانات البوليصة وإعادة الطلب إلى قيد التنفيذ! ✅`, { type: 'success' });
      }
    } catch (err: any) {
      await inAppAlert(`خطأ أثناء الاتصال بـ ${carrierName} للإلغاء: ${err.message || 'خطأ غير متوقع'}`, { type: 'error' });
    } finally {
      setIsBostaLoading(null);
    }
  };

  const handleCancelBostaDelivery = handleCancelShipping;

  const handleSyncShippingStatus = async (order: Order) => {
    if (isSheetReconciledOrder(order) || isOrderTerminalStatus(order)) {
      inAppToast(
        "هذا الطلب حالته معتمدة أو منتهية ولا يحتاج إلى مزامنة يدوية",
        "warning"
      );
      return;
    }
    let adapter = getShippingAdapter(order.shippingCompany);
    if (!adapter) {
      if (order.bostaDeliveryId || order.bostaTrackingNumber) {
        adapter = getShippingAdapter('بوسطة');
      } else if (order.turboTrackingNumber || order.waybillNumber) {
        adapter = getShippingAdapter('تربو');
      }
    }

    if (!adapter) {
      await inAppAlert(`شركة الشحن "${order.shippingCompany || 'غير المحددة'}" غير مدعومة للمزامنة الآلية حالياً.`, { type: 'warning' });
      return;
    }

    const carrierName = adapter.getCarrierName();
    const config = carrierName === 'بوسطة' 
      ? (settings?.bostaConfig || (settings as any)?.integration?.bosta) 
      : (settings?.turboConfig || (settings as any)?.integration?.turbo);
    const trackingNumber = order.bostaTrackingNumber || order.turboTrackingNumber || order.waybillNumber || order.bostaDeliveryId;

    if (!trackingNumber) {
      await inAppAlert(`لا توجد بوليصة شحن أو رقم تتبع لـ ${carrierName} لهذا الطلب.`, { type: "warning" });
      return;
    }

    setIsBostaLoading(order.id);
    try {
      const res = await adapter.trackShipment(trackingNumber, config);
      if (res.success && (res.status || res.statusArabic || res.data)) {
        const isTurboCarrier = carrierName === 'تربو';
        const trackingPayload = res.data || {
          status: res.status,
          statusArabic: res.statusArabic,
          timeline: res.timeline,
        };
        const syncedSummary = extractTrackingSummary(trackingPayload, order, isTurboCarrier);
        const rawCode =
          trackingPayload?.state?.code ??
          trackingPayload?.status_code ??
          trackingPayload?.statusCode ??
          null;
        const resolvedDeliveryType = !isTurboCarrier
          ? (unwrapBostaDeliveryType(syncedSummary.deliveryType) ||
            unwrapBostaDeliveryType(order.bostaDeliveryType) ||
            (order.shipmentType === 'partial_delivery'
              ? 'PICK_AND_CHOOSE'
              : order.shipmentType === 'exchange' || order.orderType === 'exchange'
              ? 'EXCHANGE'
              : order.shipmentType === 'return' || order.shipmentType === 'maintenance_pickup'
              ? 'CRP'
              : ''))
          : '';
        const carrierStatus = (res.status || res.statusArabic || "").toLowerCase();
        const isSyncedPickAndChoose =
          !isTurboCarrier && isPickAndChooseDeliveryType(resolvedDeliveryType);
        const isSyncedExchange =
          !isTurboCarrier &&
          !isSyncedPickAndChoose &&
          (isExchangeDeliveryType(resolvedDeliveryType) || isExchangedStatusText(carrierStatus));
        const isSyncedCrp = !isTurboCarrier && !isSyncedPickAndChoose && !isSyncedExchange && isCustomerReturnPickupType(resolvedDeliveryType);

        let newStatus: OrderStatus | null = null;

        if (carrierName === 'بوسطة') {
          const bostaMapped = mapBostaStatus(res.status || res.statusArabic, rawCode !== null ? Number(rawCode) : null, {
            deliveryType: resolvedDeliveryType || undefined,
          });
          if (bostaMapped) {
            newStatus = bostaMapped;
          } else if (isExchangedStatusText(carrierStatus)) {
            newStatus = "تم_الاستبدال";
          } else if (["delivered", "delivered_to_receiver", "تم التسليم", "تم التوصيل", "توصيل", "مستلم", "تم استلامها", "تسليم", "delivered to customer"].some(s => carrierStatus.includes(s.toLowerCase()))) {
            newStatus = (isSyncedExchange ? "تم_الاستبدال" : isSyncedCrp ? "مرتجع" : "تم_توصيلها") as OrderStatus;
          } else if (["returned", "returned_to_business", "cancel", "cancelled", "canceled", "terminate", "terminated", "مرتجع", "ملغي", "ملغى", "إرجاع", "مرفوض", "rejected", "failed"].some(s => carrierStatus.includes(s.toLowerCase()))) newStatus = "مرتجع";
          else if (["postpone", "postponed", "delay", "delayed", "rescheduled", "مؤجل", "تأجيل", "مؤجلة"].some(s => carrierStatus.includes(s.toLowerCase()))) newStatus = "مؤجل";
          else if (["transit", "in_transit", "picked", "picked_up", "package_received", "out", "out_for_delivery", "waiting_for_route", "created", "تم الارسال", "في الطريق", "مع المندوب", "تم الاستلام", "جارى التوصيل", "تم الشحن", "شحن"].some(s => carrierStatus.includes(s.toLowerCase()))) newStatus = "تم_الارسال";
        } else if (carrierName === 'تربو') {
           if (["delivered", "تم التسليم", "تم التوصيل", "مكتمل", "مستلم"].some(s => carrierStatus.includes(s.toLowerCase()))) newStatus = "تم_توصيلها" as OrderStatus;
           else if (["returned", "cancel", "مرتجع", "ملغي", "مرفوض", "فشل التوصيل"].some(s => carrierStatus.includes(s.toLowerCase()))) newStatus = "مرتجع";
           else if (["picked", "out", "transit", "تم الارسال", "في الطريق", "مع المندوب", "مقبولة", "مقبول", "جارى التوصيل", "تم الشحن"].some(s => carrierStatus.includes(s.toLowerCase()))) newStatus = "تم_الارسال";
        }

        const syncedAttempts = Math.max(
          Number(order.deliveryAttempts) || 0,
          syncedSummary.attemptsCount || 0
        );
        const syncedExceptionReason = !isTurboCarrier
          ? (syncedSummary.translatedExceptionReason || syncedSummary.exceptionReason || undefined)
          : undefined;
        const syncedPromiseDate = !isTurboCarrier
          ? (syncedSummary.deliveryPromiseDate || undefined)
          : undefined;
        const hasCarrierMetaUpdate =
          syncedAttempts !== (Number(order.deliveryAttempts) || 0) ||
          Boolean(syncedSummary.bostaDeliveryId && syncedSummary.bostaDeliveryId !== order.bostaDeliveryId) ||
          Boolean(!isTurboCarrier && syncedSummary.status.raw && syncedSummary.status.raw !== (order as any).bostaStatus) ||
          Boolean(resolvedDeliveryType && resolvedDeliveryType !== order.bostaDeliveryType) ||
          Boolean(isSyncedPickAndChoose && order.shipmentType !== 'partial_delivery') ||
          Boolean(isSyncedExchange && (order.shipmentType !== 'exchange' || order.orderType !== 'exchange')) ||
          Boolean(isSyncedCrp && order.shipmentType !== 'return' && order.shipmentType !== 'maintenance_pickup') ||
          Boolean(syncedExceptionReason && syncedExceptionReason !== order.bostaReason) ||
          Boolean(syncedPromiseDate && syncedPromiseDate !== order.bostaPromiseDate);

        const displayStatus = res.statusArabic || res.status || syncedSummary.status.arabic || "تم جلب التحديث بنجاح";

        if (newStatus && newStatus !== order.status) {
          await updateOrderStatus(order.id, newStatus);
        }

        if (hasCarrierMetaUpdate) {
          const nowSyncIso = new Date().toISOString();
          setOrders((prev) =>
            prev.map((o) =>
              o.id === order.id
                ? {
                    ...o,
                    deliveryAttempts: syncedAttempts,
                    ...(syncedSummary.bostaDeliveryId && !o.bostaDeliveryId
                      ? { bostaDeliveryId: syncedSummary.bostaDeliveryId }
                      : {}),
                    ...(resolvedDeliveryType ? { bostaDeliveryType: resolvedDeliveryType } : {}),
                    ...(isSyncedPickAndChoose
                      ? { shipmentType: 'partial_delivery' as const }
                      : isSyncedExchange
                      ? { shipmentType: 'exchange' as const, orderType: 'exchange' as const }
                      : isSyncedCrp
                      ? {
                          shipmentType:
                            o.shipmentType === 'maintenance_pickup' || o.orderType === 'maintenance'
                              ? ('maintenance_pickup' as const)
                              : ('return' as const),
                        }
                      : {}),
                    ...(!isTurboCarrier && syncedSummary.status.raw
                      ? {
                          bostaStatus: syncedSummary.status.raw,
                          ...(Number.isFinite(Number(rawCode)) ? { bostaStatusCode: Number(rawCode) } : {}),
                        }
                      : {}),
                    ...(syncedExceptionReason ? { bostaReason: syncedExceptionReason } : {}),
                    ...(syncedPromiseDate ? { bostaPromiseDate: syncedPromiseDate } : {}),
                    ...(isTurboCarrier && Number.isFinite(Number(rawCode))
                      ? { turboStatus: Number(rawCode) }
                      : {}),
                    updatedAt: nowSyncIso,
                  }
                : o
            )
          );
        }

        if (newStatus && newStatus !== order.status) {
          inAppToast(`تم تحديث حالة الطلب تلقائياً إلى "${newStatus}" بناءً على تحديثات ${carrierName} (${displayStatus}) · محاولات التوصيل: ${syncedAttempts}/3`, "success");
        } else if (syncedAttempts !== (Number(order.deliveryAttempts) || 0)) {
          inAppToast(`تم تحديث عدد محاولات التوصيل من ${carrierName} إلى ${syncedAttempts}/3 (${displayStatus})`, "success");
        } else {
          inAppAlert(`حالة الشحنة الحالية في ${carrierName} هي: ${displayStatus} · محاولات التوصيل: ${syncedAttempts}/3 (الطلب متزامن بالفعل)`, { type: "info" });
        }
      } else {
        await inAppAlert(`فشل جلب التحديثات من ${carrierName}: ${res.error || 'تعذر العثور على بيانات التتبع للشحنة'}`, { type: "error" });
      }
    } catch (err: any) {
      await inAppAlert(`خطأ أثناء مزامنة الحالة مع ${carrierName}: ${err.message || "خطأ غير متوقع"}`, { type: "error" });
    } finally {
      setIsBostaLoading(null);
    }
  };

  const handleSyncBostaStatus = handleSyncShippingStatus;

  const handlePrintShippingAwb = async (order: Order, awbTypeOverride?: 'A4' | 'A6') => {
    const isTurbo = Boolean(
      (order.shippingCompany && (
        order.shippingCompany.toLowerCase().includes('turbo') ||
        order.shippingCompany.includes('تربو') ||
        order.shippingCompany.includes('توربو')
      )) || order.turboTrackingNumber
    );
    const isBosta = Boolean(
      (order.shippingCompany && (
        order.shippingCompany.toLowerCase().includes('bosta') ||
        order.shippingCompany.includes('بوسطة') ||
        order.shippingCompany.includes('بوسطه')
      )) || order.bostaDeliveryId || order.bostaTrackingNumber
    );

    const trackingNum = order.turboTrackingNumber || order.bostaTrackingNumber || order.waybillNumber || order.bostaDeliveryId;

    if (isTurbo) {
      if (!trackingNum) {
        await inAppAlert('لا يوجد رقم بوليصة لشحنة تربو لهذا الطلب. يرجى إرسال الشحنة أولاً.', { type: 'warning' });
        return;
      }
      setIsBostaLoading(order.id);
      try {
        const res = await turboService.getAwb(trackingNum, settings?.turboConfig, order);
        if (res.success && res.data) {
          if (res.data.startsWith('http://') || res.data.startsWith('https://')) {
            window.open(res.data, '_blank');
          } else if (res.data.startsWith('data:application/pdf;base64,') || !res.data.includes('<html')) {
            const cleanBase64 = res.data.startsWith('data:application/pdf;base64,')
              ? res.data.replace('data:application/pdf;base64,', '')
              : res.data;
            try {
              const byteCharacters = atob(cleanBase64);
              const byteNumbers = new Array(byteCharacters.length);
              for (let i = 0; i < byteCharacters.length; i++) {
                byteNumbers[i] = byteCharacters.charCodeAt(i);
              }
              const byteArray = new Uint8Array(byteNumbers);
              const blob = new Blob([byteArray], { type: 'application/pdf' });
              const blobUrl = URL.createObjectURL(blob);
              printPdfBlob(blobUrl, `turbo-awb-${trackingNum}.pdf`);
            } catch {
              window.open(res.data, '_blank');
            }
          } else {
            const printWin = window.open('', '_blank');
            if (printWin) {
              printWin.document.write(res.data);
              printWin.document.close();
              printWin.focus();
              printWin.print();
            } else {
              // Sandboxed iframe fallback for printing
              const iframe = document.createElement('iframe');
              iframe.style.position = 'fixed';
              iframe.style.right = '0';
              iframe.style.bottom = '0';
              iframe.style.width = '0';
              iframe.style.height = '0';
              iframe.style.border = '0';
              document.body.appendChild(iframe);
              iframe.contentDocument?.write(res.data);
              iframe.contentDocument?.close();
              iframe.contentWindow?.focus();
              setTimeout(() => {
                iframe.contentWindow?.print();
                setTimeout(() => {
                  try { document.body.removeChild(iframe); } catch (_) {}
                }, 1000);
              }, 300);
            }
          }
        } else {
          const authKey = settings?.turboConfig?.apiToken || settings?.turboConfig?.authenticationKey || '';
          if (authKey) {
            const directUrl = `https://turbocourier.net/external-api/print-airwaybill?authentication_key=${encodeURIComponent(authKey)}&remote_shipment_id=${encodeURIComponent(trackingNum)}`;
            window.open(directUrl, '_blank');
          } else {
            await inAppAlert(res.error || 'فشل تحميل بوليصة تربو. يرجى التأكد من صحة مفتاح الربط API في الإعدادات.', { type: 'error' });
          }
        }
      } catch (err: any) {
        await inAppAlert(`خطأ أثناء طباعة بوليصة تربو: ${err.message || 'خطأ غير متوقع'}`, { type: 'error' });
      } finally {
        setIsBostaLoading(null);
      }
      return;
    }

    if (isBosta) {
      if (!trackingNum) {
        await inAppAlert('لا يوجد رقم بوليصة لشحنة بوسطة لهذا الطلب.', { type: 'warning' });
        return;
      }
      setIsBostaLoading(order.id);
      try {
        const orderBrandName = resolveOrderBrandName(
          order,
          settings?.bostaConfig?.bostaBrands,
          activeStore?.name || settings?.storeName,
          settings?.bostaConfig
        );
        const resolvedAwbType: 'A4' | 'A6' = awbTypeOverride || settings?.bostaConfig?.defaultAwbType || 'A4';
        const res = await bostaService.getAwb(
          trackingNum,
          settings?.bostaConfig?.apiKey,
          settings?.bostaConfig?.environment === 'staging',
          orderBrandName,
          settings?.bostaConfig?.businessId,
          resolvedAwbType,
          settings?.bostaConfig?.defaultAwbLang || 'ar'
        );
        if (res.success && res.data) {
          const blob = await buildBostaAwbPdfBlobWithBrand(
            res.data,
            orderBrandName,
            [order],
            settings?.bostaConfig?.bostaBrands,
            settings?.bostaConfig
          );
          const blobUrl = URL.createObjectURL(blob);
          printPdfBlob(blobUrl, `bosta-awb-${resolvedAwbType}-${trackingNum}.pdf`);
        } else {
          await inAppAlert(res.error || 'فشل تحميل بوليصة الشحن من بوسطة', { type: 'error' });
        }
      } catch (err: any) {
        await inAppAlert(err.message || 'خطأ في طباعة البوليصة', { type: 'error' });
      } finally {
        setIsBostaLoading(null);
      }
      return;
    }

    handlePrintShippingLabel(order);
  };

  const handlePrintBostaAwb = async (deliveryIdOrTracking: string, awbTypeOverride?: 'A4' | 'A6') => {
    try {
      const matchedOrder = orders.find(
        (o) =>
          o.bostaTrackingNumber === deliveryIdOrTracking ||
          o.waybillNumber === deliveryIdOrTracking ||
          o.bostaDeliveryId === deliveryIdOrTracking
      );
      const orderBrandName = resolveOrderBrandName(
        matchedOrder,
        settings?.bostaConfig?.bostaBrands,
        activeStore?.name || settings?.storeName,
        settings?.bostaConfig
      );
      const resolvedAwbType: 'A4' | 'A6' = awbTypeOverride || settings?.bostaConfig?.defaultAwbType || 'A4';
      const res = await bostaService.getAwb(
        deliveryIdOrTracking,
        settings?.bostaConfig?.apiKey,
        settings?.bostaConfig?.environment === 'staging',
        orderBrandName,
        settings?.bostaConfig?.businessId,
        resolvedAwbType,
        settings?.bostaConfig?.defaultAwbLang || 'ar'
      );
      if (res.success && res.data) {
        const blob = await buildBostaAwbPdfBlobWithBrand(
          res.data,
          orderBrandName,
          matchedOrder ? [matchedOrder] : orders,
          settings?.bostaConfig?.bostaBrands,
          settings?.bostaConfig
        );
        const blobUrl = URL.createObjectURL(blob);
        printPdfBlob(blobUrl, `bosta-awb-${resolvedAwbType}-${deliveryIdOrTracking}.pdf`);
      } else {
        alert(res.error || 'فشل تحميل بوليصة الشحن من بوسطة');
      }
    } catch (err: any) {
      alert(err.message || 'خطأ في طباعة البوليصة');
    }
  };

  const handleBulkSendOrdersToBosta = async (selectedOrderIds: string[]) => {
    if (!selectedOrderIds.length) return;
    const targets = orders.filter((o) => selectedOrderIds.includes(o.id) && getOrderCarrierActions(o).canDispatchToCarrier);
    if (!targets.length) {
      await inAppAlert('لا توجد طلبات مؤهلة للإرسال إلى بوسطة ضمن التحديد (تم استبعاد الطلبات المعتمدة من الشيت أو المنتهية أو التي لديها بوالص بالفعل).', { type: 'warning' });
      return;
    }
    const outOfCoverageTargets = targets.filter((o) =>
      findBostaOutOfCoverageMatches(
        {
          governorate: o.governorate,
          city: o.city,
          shippingArea: o.shippingArea,
          customerAddress: o.customerAddress,
        },
        settings?.bostaConfig
      ).length > 0
    );
    const coverageWarningNote = outOfCoverageTargets.length > 0
      ? `\n\n⚠️ تنبيه بوسطة: يوجد عدد (${outOfCoverageTargets.length}) طلب ضمن مناطق مسجلة خارج تغطية بوسطة (#${outOfCoverageTargets.slice(0, 5).map((o) => o.orderNumber || o.id).join('، #')}).`
      : '';
    const ok = await inAppConfirm(
      `هل أنت متأكد من إرسال ${targets.length} طلب إلى بوسطة وتوليد بوالص الشحن الرسمية وتغيير حالتها إلى "تم الإرسال" تلقائياً الآن؟${coverageWarningNote}`,
      {
        title: outOfCoverageTargets.length > 0 ? 'تنبيه تغطية وإرسال لبوسطة' : 'إرسال شحنات جماعية لبوسطة',
        type: outOfCoverageTargets.length > 0 ? 'warning' : 'question',
        confirmText: 'نعم، إرسال وتغيير الحالة',
        cancelText: 'إلغاء',
      }
    );
    if (!ok) return;

    setIsBulkSendingBosta(true);
    let successCount = 0;
    let failCount = 0;

    let currentProducts = [...settings.products];
    const allNewTransactions: Transaction[] = [];
    const successfulUpdatesMap = new Map<string, Order>();

    for (const order of targets) {
      try {
        const orderBrandLabel = resolveOrderBrandName(
          order,
          settings?.bostaConfig?.bostaBrands,
          activeStore?.name || settings?.storeName,
          settings?.bostaConfig
        );
        const matchedBostaBrand = resolveBostaBrandMatch(
          orderBrandLabel,
          settings?.bostaConfig?.bostaBrands,
          order.bostaBrandId || settings?.bostaConfig?.defaultBrandId
        );
        const unifiedRouting = resolveUnifiedBostaRoutingForOrder(order, settings);
        const resolvedPickupAndReturnLocId =
          unifiedRouting.pickupAndReturnLocationId ||
          matchedBostaBrand?.returnLocationId ||
          resolveBostaLocationIdForBrand(
            orderBrandLabel,
            settings?.bostaConfig?.businessLocations
          );
        const resolvedBostaBrandId = unifiedRouting.bostaBrandId || matchedBostaBrand?._id;
        const enrichedOrder = {
          ...order,
          ...(orderBrandLabel ? {
            subSenderName: order.subSenderName || orderBrandLabel,
            storeName: (order as any).storeName || orderBrandLabel
          } : {}),
          ...(resolvedBostaBrandId ? { bostaBrandId: resolvedBostaBrandId } : {}),
          ...(resolvedPickupAndReturnLocId ? {
            bostaBusinessLocationId: resolvedPickupAndReturnLocId,
            bostaReturnLocationId: resolvedPickupAndReturnLocId
          } : {}),
          items: Array.isArray(order.items)
            ? order.items.map((item) => {
                const matchedProduct = (settings.products || []).find(
                  (p) => p.id === item.productId || p.name === item.name
                );
                if (!matchedProduct) return item;
                const allProductImages = Array.from(
                  new Set([matchedProduct.thumbnail, ...(matchedProduct.images || [])].filter(Boolean))
                ) as string[];
                const resolvedShippingImages =
                  Array.isArray(item.shippingImages) && item.shippingImages.length > 0
                    ? item.shippingImages
                    : Array.isArray(matchedProduct.shippingImages) && matchedProduct.shippingImages.length > 0
                    ? matchedProduct.shippingImages
                    : matchedProduct.thumbnail
                    ? [matchedProduct.thumbnail]
                    : allProductImages.slice(0, 1);
                return {
                  ...item,
                  shippingImages: resolvedShippingImages,
                  thumbnail: resolvedShippingImages[0] || item.thumbnail || matchedProduct.thumbnail || matchedProduct.images?.[0],
                  images: resolvedShippingImages.length > 0 ? resolvedShippingImages : ((item as any).images || matchedProduct.images),
                };
              })
            : order.items,
        };
        const bostaCustomFees = settings?.companySpecificFees?.['بوسطة'];
        const resolvedBostaConfig = settings?.bostaConfig
          ? ({
              ...settings.bostaConfig,
              insuranceBasis:
                (bostaCustomFees?.useCustomFees ? bostaCustomFees?.insuranceBasis : undefined) ||
                settings?.insuranceBasis,
            } as any)
          : undefined;
        const res = await bostaService.createDelivery(enrichedOrder, resolvedBostaConfig);
        if (res.success && res.trackingNumber) {
          const trackingNum = res.trackingNumber;
          const deliveryId = res.deliveryId || trackingNum;

          const orderWithWaybill: Order = {
            ...order,
            waybillNumber: trackingNum,
            bostaDeliveryId: deliveryId,
            bostaTrackingNumber: trackingNum,
            shippingCompany: 'بوسطة',
            status: 'تم_الارسال' as OrderStatus,
          };

          // 1. Sync Inventory locally in the loop to be robust and thread-safe
          const { updatedProducts: nextProducts, stockDeducted } = updateInventoryForOrder(
            orderWithWaybill,
            'تم_الارسال' as OrderStatus,
            currentProducts,
          );
          currentProducts = nextProducts;

          // 2. Financials / Wallet
          const { updatedOrderData: financialUpdatedOrder, newTransactions } =
            processFinancialsForStatusChange(orderWithWaybill, 'تم_الارسال' as OrderStatus);
          
          const finalUpdatedOrder = { ...financialUpdatedOrder, stockDeducted };
          allNewTransactions.push(...newTransactions);
          successfulUpdatesMap.set(order.id, finalUpdatedOrder);

          addAuditLog(order.id, 'إنشاء بوليصة بوسطة وتغيير الحالة تلقائياً (جماعي)', `تم إنشاء البوليصة رقم ${trackingNum} بنجاح وتم تغيير حالة الطلب تلقائياً إلى "تم الإرسال"`);

          // Auto-send tracking link via WhatsApp API if configured
          if (settings?.bostaConfig?.autoSendWhatsAppTracking && isWhatsAppApiEnabled(settings)) {
            try {
              const trackingMsg = bostaService.formatTrackingMessage(
                order,
                trackingNum,
                settings.storeName || 'متجرنا',
                settings.bostaConfig.whatsappTrackingMessageTemplate
              );
              let phone = order.customerPhone || '';
              const cleanPhone = phone.replace(/\D/g, '');
              if (cleanPhone.startsWith('01') && cleanPhone.length === 11) {
                phone = '2' + cleanPhone;
              } else {
                phone = cleanPhone;
              }
              if (phone) {
                whatsappService.sendMessage(phone, trackingMsg, settings.whatsappConfig).catch(() => {});
              }
            } catch (waErr) {
              console.error('Error auto-sending Bosta bulk tracking WhatsApp:', waErr);
            }
          } else if (isWhatsAppApiEnabled(settings) && settings.whatsappConfig?.autoSendOnStatusChange) {
            try {
              handleSendWhatsAppAPI(finalUpdatedOrder, 'shipping', true);
            } catch (waErr) {
              console.error('Error auto-sending status change WhatsApp in bulk Bosta:', waErr);
            }
          }

          successCount++;
        } else {
          failCount++;
        }
      } catch (err) {
        console.error('Error sending order in bulk Bosta:', err);
        failCount++;
      }
    }

    // Apply accumulated states exactly once after processing all items
    if (successCount > 0) {
      setSettings((prev) => ({ ...prev, products: currentProducts }));

      if (allNewTransactions.length > 0) {
        setWallet((prev) => appendWalletTransactions(prev, allNewTransactions));
      }

      setOrders((prev) =>
        prev.map((o) => {
          const updated = successfulUpdatesMap.get(o.id);
          return updated ? updated : o;
        })
      );
    }

    setIsBulkSendingBosta(false);
    await inAppAlert(
      `اكتملت معالجة الشحنات في بوسطة وتحديث حالات الطلبات الناجحة إلى "تم الإرسال"!\n\n✅ تم بنجاح: ${successCount} شحنة\n❌ تعذر أو فشل: ${failCount} شحنة`,
      {
        title: 'نتيجة الإرسال لبوسطة',
        type: failCount === 0 ? 'success' : 'warning',
      }
    );
  };

  const handleBulkPrintBostaAwb = async (selectedOrderIds: string[], awbType?: 'A4' | 'A6') => {
    const resolvedAwbType: 'A4' | 'A6' = awbType || settings?.bostaConfig?.defaultAwbType || 'A4';
    const targets = orders.filter(
      (o) =>
        selectedOrderIds.includes(o.id) &&
        getOrderCarrierActions(o).canPrintShippingWaybill &&
        (o.bostaTrackingNumber || o.waybillNumber || o.bostaDeliveryId)
    );
    if (!targets.length) {
      await inAppAlert('لا توجد طلبات نشطة ومؤهلة لطباعة بوالص بوسطة ضمن التحديد (الطلبات المعتمدة من الشيت أو المنتهية مستبعدة).', { type: 'warning' });
      return;
    }
    const trackingNumbers = targets.map(o => o.bostaTrackingNumber || o.waybillNumber || o.bostaDeliveryId || '').filter(Boolean);
    const defaultConfiguredBrand = resolveConfiguredDefaultBrandName(
      settings?.bostaConfig,
      settings?.bostaConfig?.bostaBrands,
      activeStore?.name || settings?.storeName
    );
    const firstTargetBrand =
      targets.map(o => resolveOrderBrandName(o, settings?.bostaConfig?.bostaBrands, undefined, settings?.bostaConfig)).find(Boolean) ||
      defaultConfiguredBrand;
    setIsBulkPrintingBosta(true);
    try {
      const res = await bostaService.getMassAwb(
        trackingNumbers,
        settings?.bostaConfig?.apiKey,
        settings?.bostaConfig?.environment === 'staging',
        resolvedAwbType,
        settings?.bostaConfig?.defaultAwbLang || 'ar',
        firstTargetBrand,
        settings?.bostaConfig?.businessId
      );
      if (res.success && res.data) {
        const blob = await buildBostaAwbPdfBlobWithBrand(
          res.data,
          firstTargetBrand,
          targets,
          settings?.bostaConfig?.bostaBrands,
          settings?.bostaConfig
        );
        const blobUrl = URL.createObjectURL(blob);
        printPdfBlob(blobUrl, `bosta-mass-awb-${resolvedAwbType}-${Date.now()}.pdf`);
      } else {
        await inAppAlert(res.error || 'تعذر تحميل البوالص المجمعة من بوسطة', { type: 'error' });
      }
    } catch (err: any) {
      await inAppAlert(err.message || 'حدث خطأ أثناء طباعة البوالص', { type: 'error' });
    } finally {
      setIsBulkPrintingBosta(false);
    }
  };

  useEffect(() => {
    if (onRefresh && orders.length > 0) {
      // Logic for refresh if needed
    }
  }, [orders.length, onRefresh]);

  const smartActionCounts = useMemo(() => {
    let highRisk = 0;
    let pendingBosta = 0;
    let pendingComp = 0;
    let pendingConfirmation = 0;
    let uncollectedCod = 0;
    let carrierExceptions = 0;

    orders.forEach(o => {
      if (isOrderArchived(o)) return;

      // 0. Pending confirmation
      if (canSendOrderConfirmation(o)) {
        pendingConfirmation++;
      }

      // 1. High risk
      const phone = o.customerPhone;
      const matchingOrders = orders.filter((x) => x.customerPhone === phone);
      const delivered = matchingOrders.filter((x) =>
        ["تم_الاستلام", "تم_التوصيل", "تم_توصيلها", "تم_التحصيل"].includes(x.status)
      ).length;
      const total = matchingOrders.length;
      const rate = total > 0 ? (delivered / total) * 100 : null;
      if ((rate !== null && rate < 50) || o.status === 'في_انتظار_المكالمة') {
        highRisk++;
      }

      // 2. Pending Bosta
      if (o.status === 'قيد_التنفيذ' && getOrderCarrierActions(o).canDispatchToCarrier) {
        pendingBosta++;
      }

      // 3. Pending compensation
      if (o.compensationStatus === 'pending' || (['مرتجع', 'فشل_التوصيل'].includes(o.status) && o.compensationStatus !== 'compensated')) {
        pendingComp++;
      }

      // 4. Delivered COD not yet settled/collected in any batch
      if (
        !isOrderPosOrPrepaid(o) &&
        o.status !== 'تم_التحصيل' &&
        !o.collectionProcessed &&
        !o.codPayoutBatchId &&
        (isOrderDeliveredStatus(o) || o.paymentStatus === 'مدفوع')
      ) {
        uncollectedCod++;
      }

      // 5. Carrier exception / postponed / urgent 2/3 delivery attempts before return
      if (getOrderCarrierExceptionAlert(o).hasAlert) {
        carrierExceptions++;
      }
    });

    return { highRisk, pendingBosta, pendingComp, pendingConfirmation, uncollectedCod, carrierExceptions };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    let baseFilter;
    if (activeTab === "مؤرشف") {
      baseFilter = orders.filter((o) => isOrderArchived(o));
    } else if (activeTab === "canceled_group") {
      baseFilter = orders.filter((o) => o.status === "ملغي" || isOrderArchived(o));
    } else if (activeTab === "ملغي") {
      baseFilter = orders.filter((o) => o.status === "ملغي" && !isOrderArchived(o));
    } else {
      baseFilter = orders.filter((o) => !isOrderArchived(o));
    }

    const searched = baseFilter.filter((o: Order) => {
      const matchesSearch =
        (o.customerName || "")
          .toLowerCase()
          .includes(searchTerm.toLowerCase()) ||
        (o.orderNumber &&
          o.orderNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (o.waybillNumber &&
          o.waybillNumber.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesGov =
        !filterGov || (o.governorate || o.shippingArea) === filterGov;
      const matchesCompany =
        !filterCompany || o.shippingCompany === filterCompany;
      const matchesEmployee =
        !filterEmployee || o.assignedTo === filterEmployee;

      let matchesDate = true;
      if (dateRange.start || dateRange.end) {
        const parsedOrderDate = parseSafeDate(o.date);
        if (!parsedOrderDate) {
          matchesDate = false;
        } else {
          const orderTime = parsedOrderDate.getTime();
          if (dateRange.start) {
            const startDate = parseSafeDate(dateRange.start);
            if (startDate) {
              startDate.setHours(0,0,0,0);
              matchesDate = matchesDate && orderTime >= startDate.getTime();
            }
          }
          if (dateRange.end) {
            const endDate = parseSafeDate(dateRange.end);
            if (endDate) {
              endDate.setHours(23, 59, 59, 999);
              matchesDate = matchesDate && orderTime <= endDate.getTime();
            }
          }
        }
      }

      return (
        matchesSearch &&
        matchesGov &&
        matchesCompany &&
        matchesEmployee &&
        matchesDate
      );
    });

    let tabFiltered = searched;
    if (activeTab === "processing_group") {
      tabFiltered = searched.filter((o) => ["في_انتظار_المكالمة", "جاري_المراجعة", "قيد_التنفيذ"].includes(o.status));
    } else if (activeTab === "transit_group") {
      tabFiltered = searched.filter((o) => o.status === "تم_الارسال");
    } else if (activeTab === "delivered_group") {
      tabFiltered = searched.filter((o) => o.status === "تم_التحصيل");
    } else if (activeTab === "failed_group") {
      tabFiltered = searched.filter((o) => ["مرتجع", "فشل_التوصيل"].includes(o.status));
    } else if (activeTab === "compensated") {
      tabFiltered = searched.filter((o) => o.compensationStatus === "compensated" && !(o.flexShipFeePaidByCustomer || (o.enableFlexShip && o.flexShipFeePaidByCustomer)));
    } else if (activeTab === "pending_compensation") {
      tabFiltered = searched.filter((o) => o.compensationStatus === "pending" && !(o.flexShipFeePaidByCustomer || (o.enableFlexShip && o.flexShipFeePaidByCustomer)));
    } else if (activeTab === "canceled_group") {
      tabFiltered = searched.filter((o) => o.status === "ملغي" || isOrderArchived(o));
    } else if (activeTab === "مؤرشف") {
      tabFiltered = searched.filter((o) => isOrderArchived(o));
    } else if (activeTab !== "الجميع") {
      tabFiltered = searched.filter((o) => o.status === activeTab);
    }

    if (smartActionFilter === 'pending_confirmation') {
      tabFiltered = tabFiltered.filter(o => ['في_انتظار_المكالمة', 'pending', 'بانتظار_المكالمة', 'جاري_المراجعة'].includes(o.status));
    } else if (smartActionFilter === 'high_risk') {
      tabFiltered = tabFiltered.filter(o => {
        const phone = o.customerPhone;
        const matchingOrders = orders.filter((x) => x.customerPhone === phone);
        const delivered = matchingOrders.filter((x) =>
          ["تم_الاستلام", "تم_التوصيل", "تم_توصيلها", "تم_التحصيل"].includes(x.status)
        ).length;
        const total = matchingOrders.length;
        const rate = total > 0 ? (delivered / total) * 100 : null;
        return (rate !== null && rate < 50) || o.status === 'في_انتظار_المكالمة';
      });
    } else if (smartActionFilter === 'pending_bosta') {
      tabFiltered = tabFiltered.filter(o => o.status === 'قيد_التنفيذ' && getOrderCarrierActions(o).canDispatchToCarrier);
    } else if (smartActionFilter === 'pending_compensation') {
      tabFiltered = tabFiltered.filter(o => o.compensationStatus === 'pending' || (['مرتجع', 'فشل_التوصيل'].includes(o.status) && o.compensationStatus !== 'compensated'));
    } else if (smartActionFilter === 'uncollected_cod') {
      tabFiltered = tabFiltered.filter(o =>
        !isOrderPosOrPrepaid(o) &&
        o.status !== 'تم_التحصيل' &&
        !o.collectionProcessed &&
        !o.codPayoutBatchId &&
        (isOrderDeliveredStatus(o) || o.paymentStatus === 'مدفوع')
      );
    } else if (smartActionFilter === 'carrier_exception') {
      tabFiltered = tabFiltered.filter(o => getOrderCarrierExceptionAlert(o).hasAlert);
    }

    return tabFiltered.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
  }, [orders, searchTerm, activeTab, filterGov, filterCompany, filterEmployee, dateRange, smartActionFilter]);

  const paginatedOrders = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredOrders.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredOrders, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(filteredOrders.length / itemsPerPage);

  const anyFlexShipEnabled = useMemo(() => {
    if (!settings) return false;
    return filteredOrders.some((o) => getEffectiveFlexShipConfig(o, settings).enabled);
  }, [filteredOrders, settings]);

  // 5. Excel Advanced Exporter
  const handleExportExcel = () => {
    try {
      const dataToExport = filteredOrders.map((o, idx) => {
        const pNames =
          o.items
            ?.map((it) => `${it.name || it.productName || o.productName || "منتج"} (x${it.quantity})`)
            .join(" + ") || o.productName || "منتج غير مسمى";
        const profit = calculateOrderProfitLoss(o, settings).net;
        return {
          م: idx + 1,
          "كود الطلب": o.id || "",
          "بوليصة الشحن": o.waybill || "غير محدد",
          العميل: o.customerName || "",
          "رقم الهاتف": o.customerPhone || "",
          "رقم هاتف إضافي": o.customerPhone2 || "",
          المحافظة:
            EGYPT_GOVERNORATES[
              o.governorate as keyof typeof EGYPT_GOVERNORATES
            ] ||
            o.governorate ||
            "",
          "العنوان التفصيلي": o.address || "",
          "المنتجات المطلوبية": pNames,
          "المصدر / القناة": o.channel || "ويب",
          "حالة الطلب":
            ORDER_STATUS_METADATA[
              o.status as keyof typeof ORDER_STATUS_METADATA
            ]?.label || o.status,
          "حالة الدفع": o.paymentStatus || "",
          "إجمالي بيع المنتجات": Number(o.productPrice) || 0,
          "مصاريف الشحن للمستلم": Number(o.shippingFee) || 0,
          الخصم: Number(o.discount) || 0,
          "المقدم المدفوع": Number(o.advancePayment) || 0,
          "إجمالي الحساب (COD)":
            o.totalAmountOverride != null
              ? Number(o.totalAmountOverride)
              : o.platform === "bosta_sheet_import" && o.totalPrice != null
                ? Number(o.totalPrice)
                : Number(o.productPrice) +
                  Number(o.shippingFee) -
                  Number(o.discount) -
                  Number(o.advancePayment),
          "تكلفة البضاعة الأصلية (COGS)": getOrderProductCost(o, settings),
          "الصافي الربحي": profit,
          "شركة الشحن": o.shippingCompany || "",
          "حالة التجهيز": o.preparationStatus || "",
          "تاريخ الإنشاء": o.date
            ? new Date(o.date).toLocaleDateString("ar-EG")
            : "",
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(dataToExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "طلبات متجري المفلترة");

      const max_cols = Object.keys(dataToExport[0] || {}).length;
      worksheet["!cols"] = Array(max_cols).fill({ wch: 20 });

      const fileName = `تقرير_طلبيات_${activeStore?.name || "متجري"}_${new Date().toISOString().split("T")[0]}.xlsx`;
      XLSX.writeFile(workbook, fileName);
    } catch (error) {
      console.error("Error exporting to Excel:", error);
    }
  };

  const handleToggleArchiveOrder = (targetOrder: Order, reason: 'archived' | 'deleted' = 'archived') => {
    const nowIso = new Date().toISOString();
    const currentlyArchived = isOrderArchived(targetOrder);
    const nextOrder = currentlyArchived
      ? unarchiveOrderRestoringStatus(targetOrder, nowIso)
      : archiveOrderPreservingStatus(targetOrder, reason, nowIso);

    const logAction = currentlyArchived
      ? "استعادة من الأرشيف"
      : reason === "deleted"
      ? "نقل إلى الأرشيف (حذف)"
      : "أرشفة الطلب";
    const statusLabel = ORDER_STATUS_METADATA[nextOrder.status]?.label || nextOrder.status.replace(/_/g, " ");
    const logDetails = currentlyArchived
      ? `تم استعادة الطلب من الأرشيف بنفس حالته (${statusLabel})`
      : `تم نقل الطلب إلى الأرشيف مع الاحتفاظ بحالته الحالية (${statusLabel})`;

    const newLog: AuditLog = {
      id: `log_arch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      action: logAction,
      details: logDetails,
      timestamp: nowIso,
      userEmail: currentUser?.email || "موظف",
    };

    const updatedOrder: Order = {
      ...nextOrder,
      auditLogs: [...(targetOrder.auditLogs || []), newLog],
    };

    setOrders((prev) => prev.map((o) => (o.id === targetOrder.id ? updatedOrder : o)));
    inAppToast(
      currentlyArchived
        ? `تم استعادة الطلب #${targetOrder.orderNumber} إلى القائمة النشطة بحالته (${statusLabel}).`
        : `تم نقل الطلب #${targetOrder.orderNumber} إلى الأرشيف بنفس حالته (${statusLabel}).`,
      "info"
    );
  };

  const handleDeleteOrder = (deleteRelated?: boolean) => {
    if (!orderToDelete) {
      console.error("handleDeleteOrder called with no order to delete.");
      return;
    }

    // Soft-delete: if the order is NOT in the archive yet, move it to the archive preserving its status!
    if (!isOrderArchived(orderToDelete)) {
      handleToggleArchiveOrder(orderToDelete, "deleted");
      setOrderToDelete(null);
      return;
    }

    if (isSheetReconciledOrder(orderToDelete)) {
      inAppToast(
        "لا يمكن حذف أوردر معتمد ومقفل من شركة الشحن نهائياً؛ يمكنك الإبقاء عليه داخل الأرشيف.",
        "warning"
      );
      setOrderToDelete(null);
      return;
    }

    // Logic for deleting related maintenance request in Cloudflare D1...
    if (deleteRelated && orderToDelete.orderType === "maintenance" && orderToDelete.orderNumber && activeStore?.id) {
      cfFetch<{ requests?: any[] }>(`/api/db/maintenance?storeId=${encodeURIComponent(activeStore.id)}`)
        .then((res) => {
          const matching = (res?.requests || []).filter(
            (r: any) => r.orderNumber === orderToDelete.orderNumber || r.order_number === orderToDelete.orderNumber
          );
          return Promise.all(
            matching.map((m: any) => cfFetch(`/api/db/maintenance/${encodeURIComponent(m.id)}`, { method: "DELETE" }))
          );
        })
        .catch((err) => console.error("Error deleting maintenance request:", err));
    }

    const orderIdToDelete = orderToDelete.id;
    const orderNumberToDelete = orderToDelete.orderNumber;

    // Check if the deleted order indicates whether stock was deducted
    const isPos =
      orderToDelete.channel === "pos" ||
      orderToDelete.id.startsWith("POS-") ||
      orderToDelete.shippingCompany === "كاشير - بيع مباشر";
    const isStockDeducted = orderToDelete.stockDeducted || isPos;

    setSettings((prev) => {
      let updatedSettings = { ...prev };

      // 1. Return stock to inventory if needed
      if (isStockDeducted) {
        let updatedProducts = [...(updatedSettings.products || [])];
        const whId =
          orderToDelete.warehouseId ||
          (updatedSettings as any).defaultWarehouseId ||
          updatedSettings.warehouses?.find((w) => w.isDefault)?.id ||
          updatedSettings.warehouses?.[0]?.id ||
          "wh_main";

        (orderToDelete.items || []).forEach((orderItem) => {
          const qty = Math.max(0, Number(orderItem.quantity) || 0);
          if (qty <= 0) return;
          const pIdx = updatedProducts.findIndex(
            (p) =>
              p.id === orderItem.productId ||
              (orderItem.variantId &&
                p.variants?.some((v) => v.id === orderItem.variantId)),
          );
          if (pIdx > -1) {
            const prod = { ...updatedProducts[pIdx] };
            let newQty = (prod.stockQuantity ?? prod.stock ?? 0) + qty;

            // Return to warehouse stock
            let updatedWhStock = prod.warehouseStock
              ? { ...prod.warehouseStock }
              : {};
            if (whId) {
              updatedWhStock[whId] = (updatedWhStock[whId] || 0) + qty;
            }

            // Return variant stock if variantId is matched
            if (orderItem.variantId && prod.variants?.length) {
              prod.variants = prod.variants.map((v) => {
                if (v.id === orderItem.variantId) {
                  const vUpdated = { ...v };
                  const nextVQty = (vUpdated.stockQuantity ?? vUpdated.stock ?? 0) + qty;
                  vUpdated.stockQuantity = nextVQty;
                  if (typeof vUpdated.stock === "number") {
                    vUpdated.stock = nextVQty;
                  }
                  vUpdated.warehouseStock = vUpdated.warehouseStock
                    ? { ...vUpdated.warehouseStock }
                    : {};
                  if (whId) {
                    vUpdated.warehouseStock[whId] =
                      (vUpdated.warehouseStock[whId] || 0) + qty;
                  }
                  return vUpdated;
                }
                return v;
              });
              newQty = prod.variants.reduce(
                (sum, v) => sum + (v.stockQuantity ?? v.stock ?? 0),
                0,
              );
            } else {
              newQty = (prod.stockQuantity ?? prod.stock ?? 0) + qty;
            }

            updatedProducts[pIdx] = {
              ...prod,
              stockQuantity: newQty,
              ...(typeof prod.stock === "number" ? { stock: newQty } : {}),
              warehouseStock: updatedWhStock,
            };
          }
        });
        updatedSettings.products = updatedProducts;
      }

      // 2. Remove from posSales
      if (isPos || isStockDeducted) {
        updatedSettings.posSales = (updatedSettings.posSales || []).filter(
          (sale) => sale.id !== orderIdToDelete,
        );
      } else {
        updatedSettings.posSales = (updatedSettings.posSales || []).filter(
          (sale) => sale.id !== orderIdToDelete,
        );
      }

      // 3. Remove from Partner Transactions and adjust Partner Balances
      let ptToRemove: any[] = [];
      updatedSettings.partnerTransactions = (updatedSettings.partnerTransactions || []).filter(
        (tx: any) => {
          const note = tx.note || "";
          const matchOrderNumber = orderNumberToDelete
            ? note.includes(`#${orderNumberToDelete}`) || note.includes(orderNumberToDelete)
            : false;
          const matchOrderId = orderIdToDelete
            ? note.includes(orderIdToDelete)
            : false;
          
          const isMatch = (tx.orderId && String(tx.orderId) === String(orderIdToDelete)) || matchOrderNumber || matchOrderId;
          if (isMatch) ptToRemove.push(tx);
          return !isMatch;
        }
      );
      if (ptToRemove.length > 0) {
        updatedSettings.partners = [...(updatedSettings.partners || [])];
        ptToRemove.forEach((tx: any) => {
          // If transaction was a customer advance (the partner took money), we added debt (reduced balance)
          // To reverse, we add the amount back to balance.
          if (tx.partnerId && tx.type === 'customer_advance') {
            const pIdx = updatedSettings.partners.findIndex((p: any) => p.id === tx.partnerId);
            if (pIdx > -1) {
              updatedSettings.partners[pIdx] = { ...updatedSettings.partners[pIdx], balance: (updatedSettings.partners[pIdx].balance || 0) + tx.amount };
            }
          }
        });
      }

      // 4. Remove from Cash Handovers and adjust Cash Holders Balances
      const matchHolderId = (id1?: string, id2?: string) => {
        if (!id1 || !id2) return false;
        if (String(id1) === String(id2)) return true;
        const c1 = String(id1).replace(/^(emp_|part_|treas_)/, '');
        const c2 = String(id2).replace(/^(emp_|part_|treas_)/, '');
        return c1 === c2 && c1 !== '';
      };

      let handoversToRemove: any[] = [];
      updatedSettings.cashHandovers = (updatedSettings.cashHandovers || []).filter(
        (tx: any) => {
          const notes = tx.notes || "";
          const matchOrderNumber = orderNumberToDelete
            ? notes.includes(`#${orderNumberToDelete}`) || notes.includes(orderNumberToDelete)
            : false;
          const matchOrderId = orderIdToDelete
            ? notes.includes(orderIdToDelete) || tx.orderId === orderIdToDelete || tx.orderId === orderNumberToDelete
            : false;
          
          const isMatch = (tx.orderId && String(tx.orderId) === String(orderIdToDelete)) || matchOrderNumber || matchOrderId;
          if (isMatch) handoversToRemove.push(tx);
          return !isMatch;
        }
      );
      
      updatedSettings.cashHolders = [...(updatedSettings.cashHolders || [])];
      if (handoversToRemove.length > 0) {
          handoversToRemove.forEach((tx: any) => {
              if (tx.toUserId) {
                  const toIdx = updatedSettings.cashHolders.findIndex((h: any) => matchHolderId(h.userId, tx.toUserId));
                  if (toIdx > -1) {
                      updatedSettings.cashHolders[toIdx] = { ...updatedSettings.cashHolders[toIdx], currentBalance: Math.max(0, (updatedSettings.cashHolders[toIdx].currentBalance || 0) - tx.amount), lastUpdated: new Date().toISOString() };
                  }
              }
              if (tx.fromUserId && tx.fromUserId !== 'system' && tx.fromUserId !== 'customer') {
                  const fromIdx = updatedSettings.cashHolders.findIndex((h: any) => matchHolderId(h.userId, tx.fromUserId));
                  if (fromIdx > -1) {
                      updatedSettings.cashHolders[fromIdx] = { ...updatedSettings.cashHolders[fromIdx], currentBalance: (updatedSettings.cashHolders[fromIdx].currentBalance || 0) + tx.amount, lastUpdated: new Date().toISOString() };
                  }
              }
          });
      } else if (orderToDelete.cashHolderId && orderToDelete.cashHolderId !== 'credit' && orderToDelete.cashHolderId !== 'wallet') {
          const deductAmount = Number(orderToDelete.totalPrice || (orderToDelete as any).totalAmount || orderToDelete.advancePayment || 0);
          if (deductAmount > 0) {
              const hIdx = updatedSettings.cashHolders.findIndex((h: any) => matchHolderId(h.userId, orderToDelete.cashHolderId));
              if (hIdx > -1) {
                  updatedSettings.cashHolders[hIdx] = { ...updatedSettings.cashHolders[hIdx], currentBalance: Math.max(0, (updatedSettings.cashHolders[hIdx].currentBalance || 0) - deductAmount), lastUpdated: new Date().toISOString() };
              }
          }
      }

      return updatedSettings;
    });

    // Cascade delete from Treasury if treasury set_treasury is available
    if (setTreasury && treasury) {
      setTreasury((prev: any) => {
        if (!prev) return prev;
        
        let txsToRemove: any[] = [];
        const updatedTransactions = (prev.transactions || []).filter(
          (tx: any) => {
            const desc = tx.description || "";
            const ref = tx.reference || "";
            const matchOrderNumber = orderNumberToDelete
              ? desc.includes(`#${orderNumberToDelete}`) ||
                ref.includes(orderNumberToDelete)
              : false;
            const matchOrderId = orderIdToDelete
              ? desc.includes(orderIdToDelete) || ref.includes(orderIdToDelete)
              : false;
            const isMatch = (tx.orderId && String(tx.orderId) === String(orderIdToDelete)) || matchOrderNumber || matchOrderId;
            if (isMatch) {
                txsToRemove.push(tx);
            }
            return !isMatch;
          },
        );

        let updatedAccounts = [...(prev.accounts || [])];
        txsToRemove.forEach(tx => {
            if (tx.type === 'deposit' && tx.toAccountId) {
                const accIdx = updatedAccounts.findIndex(a => a.id === tx.toAccountId);
                if (accIdx > -1) {
                    updatedAccounts[accIdx] = { ...updatedAccounts[accIdx], balance: updatedAccounts[accIdx].balance - tx.amount };
                }
            } else if (tx.type === 'withdrawal' && tx.fromAccountId) {
                const accIdx = updatedAccounts.findIndex(a => a.id === tx.fromAccountId);
                if (accIdx > -1) {
                    updatedAccounts[accIdx] = { ...updatedAccounts[accIdx], balance: updatedAccounts[accIdx].balance + tx.amount };
                }
            }
        });

        return {
          ...prev,
          accounts: updatedAccounts,
          transactions: updatedTransactions,
        };
      });
    }

    // Preserve the customer's current stats before deleting the order so we don't lose the success rate!
    if (setCustomers && orderToDelete) {
      setCustomers((prev: CustomerProfile[]) => {
        const cleanPhone = (orderToDelete.customerPhone || "")
          .replace(/\s/g, "")
          .replace("+2", "");
        if (!cleanPhone) return prev;

        // First, calculate the current customer stats from ALL existing orders (BEFORE DELETION)
        let currentTotal = 0;
        let currentSuccess = 0;
        let currentReturn = 0;
        let currentSpent = 0;

        orders.forEach((o) => {
          const p = (o.customerPhone || "")
            .replace(/\s/g, "")
            .replace("+2", "");
          if (p === cleanPhone) {
            currentTotal++;
            if (
              ["تم_توصيلها", "تم_التوصيل", "تم_التحصيل", "مدفوعة"].includes(
                o.status,
              )
            ) {
              currentSuccess++;
              const tax = Number((o as any).tax) || 0;
              const insp = (o.includeInspectionFee && o.inspectionFeePaidByCustomer !== false) ? (settings.enableInspection ? settings.inspectionFee : 0) : 0;
              currentSpent +=
                o.productPrice + o.shippingFee + tax + insp - (o.discount || 0);
            } else if (
              ["مرتجع", "فشل_التوصيل", "تمت_الاعادة_لشركة_الشحن"].includes(
                o.status,
              )
            ) {
              currentReturn++;
            }
          }
        });

        const existingIdx = prev.findIndex(
          (c) =>
            c.phone &&
            c.phone.replace(/\s/g, "").replace("+2", "") === cleanPhone,
        );
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...updated[existingIdx],
            totalOrders: Math.max(
              updated[existingIdx].totalOrders || 0,
              currentTotal,
            ),
            successfulOrders: Math.max(
              updated[existingIdx].successfulOrders || 0,
              currentSuccess,
            ),
            returnedOrders: Math.max(
              updated[existingIdx].returnedOrders || 0,
              currentReturn,
            ),
            totalSpent: Math.max(
              updated[existingIdx].totalSpent || 0,
              currentSpent,
            ),
          };
          return updated;
        } else {
          return [
            ...prev,
            {
              id: `cust-${Date.now()}`,
              name: orderToDelete.customerName || "",
              phone: orderToDelete.customerPhone || "",
              address: orderToDelete.customerAddress || "",
              totalOrders: currentTotal,
              successfulOrders: currentSuccess,
              returnedOrders: currentReturn,
              totalSpent: currentSpent,
              lastOrderDate: orderToDelete.date,
              firstOrderDate: orderToDelete.date,
              averageOrderValue:
                currentSuccess > 0 ? currentSpent / currentSuccess : 0,
              loyaltyPoints: 0,
            },
          ];
        }
      });
    }

    // 1. Remove Order from the main orders list
    setOrders((prevOrders) =>
      prevOrders.filter((o) => o.id !== orderIdToDelete),
    );

    // If order was converted from a quotation, safely restore the quotation back to 'تمت_الموافقة' (approved) so the user does not lose it and can re-convert or edit it
    if (setQuotations && (orderToDelete.quotationNumber || (orderToDelete as any).quotationId)) {
      const qNum = orderToDelete.quotationNumber;
      const oId = orderToDelete.id;
      setQuotations((prev: Quotation[]) =>
        (prev || []).map((q) => {
          if (q.quotationNumber === qNum || q.convertedOrderId === oId) {
            return {
              ...q,
              status: 'تمت_الموافقة',
              convertedOrderId: undefined,
              convertedOrderNumber: undefined,
              convertedAt: undefined,
            };
          }
          return q;
        })
      );
    }

    // 2. Remove associated transactions from Wallet & accurately reverse wallet balance
    let singleWalletDeleteDispatched = false;
    setWallet((prevWallet) => {
      const currentTransactions = prevWallet.transactions || [];
      let balanceDelta = 0;
      const cleanNum = String(orderNumberToDelete || "").trim();
      const removedIds: string[] = [];

      const updatedTransactions = currentTransactions.filter((t) => {
        const note = t.note || "";
        const id = t.id || "";

        const relatedByNote = cleanNum ? note.includes(`#${cleanNum}`) : false;
        const relatedByOrderNumber =
          Boolean(cleanNum) && String(t.orderNumber || "").trim() === cleanNum;
        const relatedByField = t.orderId === orderIdToDelete;
        const relatedById = id.endsWith(`_${orderIdToDelete}`);

        const isRelated =
          relatedByNote || relatedByOrderNumber || relatedById || relatedByField;

        if (isRelated) {
          if (t.id) removedIds.push(t.id);
          const amt = Number(t.amount) || 0;
          if (t.type === "إيداع" && t.status === "completed") {
            balanceDelta -= amt;
          } else if (t.type === "سحب" && t.status !== "cancelled") {
            balanceDelta += amt;
          }
        }

        return !isRelated;
      });

      if (updatedTransactions.length === currentTransactions.length) {
        return prevWallet;
      }

      if (activeStore?.id && removedIds.length > 0 && !singleWalletDeleteDispatched) {
        singleWalletDeleteDispatched = true;
        const storeIdForDelete = activeStore.id;
        queueMicrotask(() => {
          void deleteStoreItems(storeIdForDelete, 'transactions', removedIds);
        });
      }

      return {
        ...prevWallet,
        balance:
          Math.round(((Number(prevWallet.balance) || 0) + balanceDelta) * 100) /
          100,
        transactions: updatedTransactions,
      };
    });

    if (activeStore?.id) {
      deleteStoreItem(activeStore.id, 'orders', orderIdToDelete);
      if (orderNumberToDelete) {
        deleteStoreItem(activeStore.id, 'orders', orderNumberToDelete);
      }
    }

    // 3. Close the confirmation modal
    setOrderToDelete(null);
  };

  const updateOrderField = (id: string, field: keyof Order, value: any) => {
    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === id ? { ...o, [field]: value } : o)),
    );
  };

  const appendWalletTransactions = (prev: Wallet, incoming: Transaction[]): Wallet => {
    if (!incoming || incoming.length === 0) return prev;
    const existingTxs = prev.transactions || [];
    const existingIds = new Set(existingTxs.map((t) => t.id));
    const activeSlotCounts = new Map<string, number>();
    const revertSlotCounts = new Map<string, number>();

    existingTxs.forEach((tx) => {
      if (!tx.id) return;
      if (tx.id.startsWith("revert_")) {
        const base = tx.id.replace(/^revert_/, "").replace(/_\d{10,}(?:_\d+)?$/, "");
        const mapped = base.startsWith("insp_") ? base.replace(/^insp_/, "insp_expense_") : base;
        revertSlotCounts.set(mapped, (revertSlotCounts.get(mapped) || 0) + 1);
      } else {
        const clean = tx.id.replace(/_re_\d+.*$/, "").replace(/^collect_heal_/, "collect_");
        activeSlotCounts.set(clean, (activeSlotCounts.get(clean) || 0) + 1);
      }
    });

    const filteredNew: Transaction[] = [];
    let suffixCounter = 0;

    for (const t of incoming) {
      if (!t.id) continue;
      const isRevert = t.id.startsWith("revert_");
      if (isRevert) {
        const base = t.id.replace(/^revert_/, "").replace(/_\d{10,}(?:_\d+)?$/, "");
        const mapped = base.startsWith("insp_") ? base.replace(/^insp_/, "insp_expense_") : base;
        const revCount = revertSlotCounts.get(mapped) || 0;
        const actCount = activeSlotCounts.get(mapped) || 0;
        if (!existingIds.has(t.id)) {
          existingIds.add(t.id);
          revertSlotCounts.set(mapped, revCount + 1);
          filteredNew.push(t);
        } else if (actCount > revCount) {
          const nextId = `${t.id}_${Date.now()}_${++suffixCounter}`;
          existingIds.add(nextId);
          revertSlotCounts.set(mapped, revCount + 1);
          filteredNew.push({ ...t, id: nextId });
        }
        continue;
      }

      const baseSlotId = t.id.replace(/^collect_heal_/, "collect_");
      const actCount = activeSlotCounts.get(baseSlotId) || 0;
      const revCount = revertSlotCounts.get(baseSlotId) || 0;

      if (
        !existingIds.has(t.id) &&
        !(t.id === `collect_${t.orderId}` && existingIds.has(`collect_heal_${t.orderId}`))
      ) {
        existingIds.add(t.id);
        activeSlotCounts.set(baseSlotId, actCount + 1);
        filteredNew.push(t);
      } else if (revCount >= actCount && revCount > 0) {
        const nextId = `${t.id}_re_${Date.now()}_${++suffixCounter}`;
        existingIds.add(nextId);
        activeSlotCounts.set(baseSlotId, actCount + 1);
        filteredNew.push({ ...t, id: nextId });
      }
    }

    if (filteredNew.length === 0) return prev;
    let newBalance = prev.balance || 0;
    filteredNew.forEach((t) => {
      if (t.type === "إيداع") newBalance += t.amount;
      else if (t.type === "سحب") newBalance -= t.amount;
    });
    return {
      ...prev,
      balance: Math.round(newBalance * 100) / 100,
      transactions: [...filteredNew, ...existingTxs],
    };
  };

  const processFinancialsForStatusChange = (
    orderToUpdate: Order,
    newStatus: OrderStatus,
    previousStatusOverride?: OrderStatus,
  ): { updatedOrderData: Order; newTransactions: Transaction[] } => {
    let updatedOrderData = { ...orderToUpdate, status: newStatus };
    const newTransactions: Transaction[] = [];
    const compFees = getCompanySpecificFees(settings, orderToUpdate.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    const isPosOrder = isPosOrDirectOrder(orderToUpdate);
    const isAllInclusiveSheet = isAllInclusiveSheetOrder(orderToUpdate);
    const allowInspection =
      !isPosOrder &&
      !isAllInclusiveSheet &&
      (orderToUpdate.includeInspectionFee ?? (orderToUpdate.platform !== "bosta_sheet_import")) &&
      orderToUpdate.allowOpenShipment !== false;
    const companyInspectionFee = allowInspection ? getEffectiveInspectionFee(orderToUpdate, settings) : 0;
    const isPrepaidPoints = isShippingPointsPaidOrder(orderToUpdate) && !orderToUpdate.shippingPointsRefundedAt;
    const prevStatusForCancelCheck = previousStatusOverride || orderToUpdate.status;
    const isCancelledBeforeDispatchPointsRefund =
      newStatus === "ملغي" && canRefundShippingPointsOnCancel(prevStatusForCancelCheck, orderToUpdate);

    const dispatchOrSettledStatuses = [
      "تم_الارسال",
      "قيد_الشحن",
      "تم_توصيلها",
      "تم_التوصيل",
      "تم_التحصيل",
      "تم_الاستبدال",
    ];
    const postpaidSettledCarrierFeeStatuses = [
      "تم_التحصيل",
      "تم_الاستبدال",
      "مرتجع",
      "فشل_التوصيل",
      "مدفوعة",
    ];
    const hasCarrierTracking = hasRealCarrierWaybill(orderToUpdate);
    const hasNegativeSheetPayout =
      orderToUpdate.codPayoutNetReceived !== undefined &&
      orderToUpdate.codPayoutNetReceived !== null &&
      !isNaN(Number(orderToUpdate.codPayoutNetReceived)) &&
      Number(orderToUpdate.codPayoutNetReceived) < 0;
    const dispatchedStatusesForCancelCheck = [
      "تم_الارسال",
      "قيد_الشحن",
      "تم_توصيلها",
      "تم_التوصيل",
      "تم_التحصيل",
      "تم_الاستبدال",
      "مرتجع",
      "فشل_التوصيل",
      "مرتجع_جزئي",
      "مرتجع_بعد_الاستلام",
      "تمت_الاعادة_لشركة_الشحن",
      "مدفوعة",
    ];
    const wasDispatchedBeforeStatusChange = Boolean(
      hasCarrierTracking ||
      hasNegativeSheetPayout ||
      orderToUpdate.collectionProcessed ||
      dispatchedStatusesForCancelCheck.includes(String(prevStatusForCancelCheck || ""))
    );
    const shouldDeductCarrierNow =
      !isPosOrder &&
      !updatedOrderData.shippingAndInsuranceDeducted &&
      (
        isPrepaidPoints || isAllInclusiveSheet
          ? dispatchOrSettledStatuses.includes(newStatus)
          : postpaidSettledCarrierFeeStatuses.includes(newStatus) ||
            (newStatus === "ملغي" && wasDispatchedBeforeStatusChange)
      );

    if (shouldDeductCarrierNow) {
      if (isPrepaidPoints) {
        // Shipping & carrier fees already paid upfront from Shipping Points Wallet
        updatedOrderData.shippingAndInsuranceDeducted = true;
        if (allowInspection && companyInspectionFee > 0) {
          updatedOrderData.inspectionFeeDeducted = true;
        }
      } else if (isAllInclusiveSheet) {
        const sheetFee = getBostaSheetActualCarrierFee(orderToUpdate);
        if (sheetFee > 0) {
          newTransactions.push({
            id: `ship_${orderToUpdate.id}`,
            type: "سحب",
            amount: sheetFee,
            date: new Date().toISOString(),
            note: `مصاريف شحن أوردر #${orderToUpdate.orderNumber} (شامل الضريبة والرسوم)`,
            category: "shipping",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }
        updatedOrderData.shippingAndInsuranceDeducted = true;
      } else {
        const manualShippingFee = (orderToUpdate.isManualShippingOverride && orderToUpdate.shippingFee !== undefined) ? orderToUpdate.shippingFee : null;
        const standardShippingFee = manualShippingFee !== null ? manualShippingFee : getStandardShippingFee(
          orderToUpdate,
          settings,
        );
        if (standardShippingFee > 0) {
          newTransactions.push({
            id: `ship_${orderToUpdate.id}`,
            type: "سحب",
            amount: standardShippingFee,
            date: new Date().toISOString(),
            note: `مصاريف شحن أوردر #${orderToUpdate.orderNumber}`,
            category: "shipping",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }

        const insuranceRate = getEffectiveInsuranceRate(orderToUpdate, settings);
        let insuranceFee = 0;
        if ((orderToUpdate.isInsured ?? true) && insuranceRate > 0) {
          insuranceFee = calculateInsuranceFee(
            orderToUpdate,
            insuranceRate,
            settings,
          );
          if (insuranceFee > 0) {
            newTransactions.push({
              id: `insure_${orderToUpdate.id}`,
              type: "سحب",
              amount: insuranceFee,
              date: new Date().toISOString(),
              note: `خصم رسوم تأمين أوردر #${orderToUpdate.orderNumber}`,
              category: "insurance",
              status: "completed",
              orderId: orderToUpdate.id,
              orderNumber: orderToUpdate.orderNumber,
            });
          }
        }

        const bostaVatAmount = calculateBostaVat(
          orderToUpdate,
          insuranceFee,
          settings,
        );
        if (bostaVatAmount > 0) {
          const companySpecificVat = useCustom
            ? (compFees?.shippingVatRate ??
              (isBosta(orderToUpdate.shippingCompany) ? 0.14 : 0))
            : (settings?.enableGlobalFinancials
                ? (settings?.shippingVatRate ?? (isBosta(orderToUpdate.shippingCompany) ? 0.14 : 0))
                : 0);
          const vatPercentageText = `${(companySpecificVat * 100).toFixed(0)}%`;
          newTransactions.push({
            id: `vat_${orderToUpdate.id}`,
            type: "سحب",
            amount: bostaVatAmount,
            date: new Date().toISOString(),
            note: `خصم ضريبة القيمة المضافة لطلب شحن (${vatPercentageText}) #${orderToUpdate.orderNumber}`,
            category: "vat",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }

        if (
          allowInspection &&
          companyInspectionFee > 0 &&
          !updatedOrderData.inspectionFeeDeducted &&
          !newTransactions.some(
            (tx) => tx.category === "inspection" && tx.orderId === orderToUpdate.id
          )
        ) {
          newTransactions.push({
            id: `insp_expense_${orderToUpdate.id}`,
            type: "سحب",
            amount: companyInspectionFee,
            date: new Date().toISOString(),
            note: `خصم رسوم معاينة أوردر #${orderToUpdate.orderNumber}`,
            category: "inspection",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
          updatedOrderData.inspectionFeeDeducted = true;
        }

        updatedOrderData.shippingAndInsuranceDeducted = true;
      }
    }

    if (newStatus === "ملغي") {
      if (isCancelledBeforeDispatchPointsRefund || !wasDispatchedBeforeStatusChange) {
        updatedOrderData.shippingAndInsuranceDeducted = false;
        updatedOrderData.inspectionFeeDeducted = false;
        updatedOrderData.returnFeeDeducted = false;
      } else {
        updatedOrderData.shippingAndInsuranceDeducted = true;
      }
    }

    if (
      !isCancelledBeforeDispatchPointsRefund &&
      !isPrepaidPoints &&
      !isPosOrder &&
      (newStatus === "مرتجع" || newStatus === "فشل_التوصيل" || (newStatus === "ملغي" && wasDispatchedBeforeStatusChange)) &&
      !updatedOrderData.returnFeeDeducted
    ) {
      const { applyReturnFee, returnFeeAmount } = getEffectiveReturnShippingFee(
        orderToUpdate,
        settings,
      );
      if (applyReturnFee && returnFeeAmount > 0) {
        newTransactions.push({
          id: `return_${orderToUpdate.id}`,
          type: "سحب",
          amount: returnFeeAmount,
          date: new Date().toISOString(),
          note: `خصم مصاريف مرتجع أوردر #${orderToUpdate.orderNumber}`,
          category: "return",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });
        updatedOrderData.returnFeeDeducted = true;
      }
    }

    if (
      (["مرتجع", "فشل_التوصيل"].includes(newStatus) || (newStatus === "ملغي" && updatedOrderData.shippingAndInsuranceDeducted)) &&
      updatedOrderData.flexShipFeePaidByCustomer
    ) {
      const flexShipFeeAmount =
        updatedOrderData.flexShipFee ??
        (useCustom
          ? (compFees?.flexShipFee ?? 0)
          : (settings.flexShipFee ?? 0));
      if (flexShipFeeAmount > 0 && updatedOrderData.flexShipFeePaidByCustomer && !updatedOrderData.flexShipTransactionAdded) {
        newTransactions.push({
          id: `flexship_${orderToUpdate.id}`,
          type: "إيداع",
          amount: flexShipFeeAmount,
          date: new Date().toISOString(),
          note: `تحصيل رسوم خدمة فليكس شيب أوردر #${orderToUpdate.orderNumber}`,
          category: "collection",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });

        updatedOrderData.flexShipTransactionAdded = true;

        const flexShipCompanyFee =
          updatedOrderData.flexShipCompanyFee ??
          (useCustom
            ? (compFees?.flexShipCompanyFee ?? 0)
            : (settings.flexShipCompanyFee ?? 0));
        if (flexShipCompanyFee > 0) {
          newTransactions.push({
            id: `flexship_company_${orderToUpdate.id}`,
            type: "سحب",
            amount: flexShipCompanyFee,
            date: new Date().toISOString(),
            note: `خصم حصة شركة الشحن من خدمة فليكس شيب أوردر #${orderToUpdate.orderNumber}`,
            category: "expense_other",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }
      }
    }

    // Handling reversal of collection if it was already processed
    if (orderToUpdate.collectionProcessed && newStatus !== "تم_التحصيل" && newStatus !== "تم_الاستبدال") {
      const baseAmountToCollect = getOrderCollectionAmount(orderToUpdate, settings, "cod");

      if (baseAmountToCollect > 0) {
        newTransactions.push({
          id: `revert_collect_${orderToUpdate.id}`,
          type: "سحب",
          amount: baseAmountToCollect,
          date: new Date().toISOString(),
          note: `عكس عملية تحصيل أوردر #${orderToUpdate.orderNumber} (تغيير الحالة)`,
          category: "collection",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });
      }

      if (!isPrepaidPoints && !isPosOrder && !isAllInclusiveSheet) {
        const codFeeToRevert = Number(orderToUpdate.codFee ?? calculateCodFee(orderToUpdate, settings)) || 0;
        if (codFeeToRevert > 0) {
          newTransactions.push({
            id: `revert_cod_${orderToUpdate.id}`,
            type: "إيداع",
            amount: codFeeToRevert,
            date: new Date().toISOString(),
            note: `إعادة رسوم COD لأوردر #${orderToUpdate.orderNumber} (تغيير الحالة)`,
            category: "cod",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }
      }

      if (Number(orderToUpdate.shippingOverageDeducted || 0) > 0) {
        newTransactions.push({
          id: `revert_ship_diff_${orderToUpdate.id}`,
          type: "إيداع",
          amount: Number(orderToUpdate.shippingOverageDeducted),
          date: new Date().toISOString(),
          note: `إعادة خصم فرق وزن/حجم شركة الشحن أوردر #${orderToUpdate.orderNumber} (تغيير الحالة)`,
          category: "shipping",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });
        updatedOrderData.shippingOverageDeducted = undefined;
      }

      updatedOrderData.collectionProcessed = false;
      updatedOrderData.paymentStatus = "بانتظار الدفع";
    }

    // Handling reversal of shipping, vat, insurance, and inspection fees if transitioned back to pre-shipping status
    const preShippingStatuses = [
      "في_انتظار_المكالمة",
      "جاري_المراجعة",
      "قيد_التنفيذ",
      "مؤجل",
      "مجدول",
      "مؤكد",
    ];
    const isRevertingPreDispatchCancel = newStatus === "ملغي" && !wasDispatchedBeforeStatusChange;
    if (
      orderToUpdate.shippingAndInsuranceDeducted &&
      (preShippingStatuses.includes(newStatus) || isRevertingPreDispatchCancel) &&
      !isPrepaidPoints &&
      !isPosOrder
    ) {
      if (isAllInclusiveSheet) {
        const sheetFeeToRevert = getBostaSheetActualCarrierFee(orderToUpdate);
        if (sheetFeeToRevert > 0) {
          newTransactions.push({
            id: `revert_ship_${orderToUpdate.id}`,
            type: "إيداع",
            amount: sheetFeeToRevert,
            date: new Date().toISOString(),
            note: `إعادة مصاريف شحن أوردر #${orderToUpdate.orderNumber} (تغيير الحالة إلى ${newStatus})`,
            category: "shipping",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }
      } else {
        // 1. Revert exact standard shipping fee that was deducted
        const manualShippingFee = (orderToUpdate.isManualShippingOverride && orderToUpdate.shippingFee !== undefined) ? orderToUpdate.shippingFee : null;
        const standardShippingFeeToRevert = manualShippingFee !== null ? manualShippingFee : getStandardShippingFee(orderToUpdate, settings);
        if (standardShippingFeeToRevert > 0) {
          newTransactions.push({
            id: `revert_ship_${orderToUpdate.id}`,
            type: "إيداع",
            amount: standardShippingFeeToRevert,
            date: new Date().toISOString(),
            note: `إعادة مصاريف شحن أوردر #${orderToUpdate.orderNumber} (تغيير الحالة إلى ${newStatus})`,
            category: "shipping",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }

        // 2. Revert insurance fee if any
        const insuranceRate = getEffectiveInsuranceRate(orderToUpdate, settings);
        let insuranceFee = 0;
        if ((orderToUpdate.isInsured ?? true) && insuranceRate > 0) {
          insuranceFee = calculateInsuranceFee(
            orderToUpdate,
            insuranceRate,
            settings,
          );
          if (insuranceFee > 0) {
            newTransactions.push({
              id: `revert_insure_${orderToUpdate.id}`,
              type: "إيداع",
              amount: insuranceFee,
              date: new Date().toISOString(),
              note: `إعادة رسوم تأمين أوردر #${orderToUpdate.orderNumber} (تغيير الحالة)`,
              category: "insurance",
              status: "completed",
              orderId: orderToUpdate.id,
              orderNumber: orderToUpdate.orderNumber,
            });
          }
        }

        // 3. Revert VAT fee if any
        const bostaVatAmount = calculateBostaVat(
          orderToUpdate,
          insuranceFee,
          settings,
        );
        if (bostaVatAmount > 0) {
          newTransactions.push({
            id: `revert_vat_${orderToUpdate.id}`,
            type: "إيداع",
            amount: bostaVatAmount,
            date: new Date().toISOString(),
            note: `إعادة ضريبة القيمة المضافة لطلب شحن أوردر #${orderToUpdate.orderNumber}`,
            category: "vat",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }

        // 4. Revert inspection fee if any
        if (
          allowInspection &&
          orderToUpdate.inspectionFeeDeducted
        ) {
          const feeAmount = companyInspectionFee;
          if (feeAmount > 0) {
            newTransactions.push({
              id: `revert_insp_${orderToUpdate.id}`,
              type: "إيداع",
              amount: feeAmount,
              date: new Date().toISOString(),
              note: `إعادة رسوم معاينة أوردر #${orderToUpdate.orderNumber} (تغيير الحالة)`,
              category: "inspection",
              status: "completed",
              orderId: orderToUpdate.id,
              orderNumber: orderToUpdate.orderNumber,
            });
          }
        }
      }

      updatedOrderData.shippingAndInsuranceDeducted = false;
      updatedOrderData.inspectionFeeDeducted = false;
    }

    // Handling reversal of return shipping fee if moved out of return status
    if (
      orderToUpdate.returnFeeDeducted &&
      !["مرتجع", "فشل_التوصيل", "ملغي"].includes(newStatus)
    ) {
      const { applyReturnFee, returnFeeAmount } = getEffectiveReturnShippingFee(
        orderToUpdate,
        settings,
      );
      if (applyReturnFee && returnFeeAmount > 0) {
        newTransactions.push({
          id: `revert_return_${orderToUpdate.id}`,
          type: "إيداع",
          amount: returnFeeAmount,
          date: new Date().toISOString(),
          note: `إعادة مصاريف مرتجع أوردر #${orderToUpdate.orderNumber} (تغيير الحالة إلى ${newStatus})`,
          category: "return",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });
        updatedOrderData.returnFeeDeducted = false;
      }
    }

    if (newStatus === "تم_توصيلها" && !updatedOrderData.collectionProcessed) {
      // Order delivered, now pending collection
      updatedOrderData.status = "تم_توصيلها" as OrderStatus;
      updatedOrderData.paymentStatus = "بانتظار الدفع";
    } else if (
      (newStatus === "تم_التحصيل" || newStatus === "تم_الاستبدال") &&
      !updatedOrderData.collectionProcessed
    ) {
      // Order payment processed
      const advancePayment = Number(updatedOrderData.advancePayment) || 0;
      const baseAmountToCollect = getOrderCollectionAmount(updatedOrderData, settings, "cod");

      if (baseAmountToCollect > 0) {
        newTransactions.push({
          id: `collect_${orderToUpdate.id}`,
          type: "إيداع",
          amount: baseAmountToCollect,
          date: new Date().toISOString(),
          note: `رصيد من الدفع عند الاستلام أوردر #${orderToUpdate.orderNumber}${advancePayment > 0 ? ` (بعد خصم عربون ${advancePayment} ج.م)` : ""}`,
          category: "collection",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });
      }

      if (!isPrepaidPoints && !isPosOrder && !isAllInclusiveSheet) {
        const codFee = calculateCodFee(updatedOrderData, settings);
        if (codFee > 0) {
          updatedOrderData.codFee = codFee;
          newTransactions.push({
            id: `cod_${orderToUpdate.id}`,
            type: "سحب",
            amount: codFee,
            date: new Date().toISOString(),
            note: `خصم رسوم COD أوردر #${orderToUpdate.orderNumber}`,
            category: "cod",
            status: "completed",
            orderId: orderToUpdate.id,
            orderNumber: orderToUpdate.orderNumber,
          });
        }
      }

      const overageAmt =
        isPrepaidPoints
          ? Math.max(0, Number(orderToUpdate.shippingOverageDeducted || 0))
          : 0;
      if (overageAmt > 0) {
        newTransactions.push({
          id: `ship_diff_${orderToUpdate.id}`,
          type: "سحب",
          amount: overageAmt,
          date: new Date().toISOString(),
          note: `خصم فرق وزن/حجم شركة الشحن عن الشحن المقدم أوردر #${orderToUpdate.orderNumber}`,
          category: "shipping",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });
      }

      updatedOrderData.collectionProcessed = true;
      updatedOrderData.paymentStatus = "مدفوع";
      updatedOrderData.status = newStatus;
    } else {
      updatedOrderData.status = newStatus;
    }

    return { updatedOrderData, newTransactions };
  };

  const updateInventoryForOrder = (
    order: Order,
    newStatus: OrderStatus,
    currentProducts: Product[],
  ): { updatedProducts: Product[]; stockDeducted: boolean } => {
    const deductStatuses: OrderStatus[] = [
      "قيد_التنفيذ",
      "تم_الارسال",
      "قيد_الشحن",
      "تم_توصيلها",
      "تم_التحصيل",
      "مدفوعة",
      "مؤرشف",
      "تم_الاستبدال",
    ];
    // All other statuses are considered "returnable" to stock if they were deducted
    const shouldBeDeducted = deductStatuses.includes(newStatus);
    const isCurrentlyDeducted = order.stockDeducted || false;
    const isExternalFulfillment = Boolean(order.merchantId || order.isExternalDropship);
    let updatedProducts = [...currentProducts];
    let newStockDeducted = isCurrentlyDeducted;

    const whId =
      order.warehouseId ||
      settings.warehouses?.find((w) => w.isDefault)?.id;

    const deductItemFromStock = (item: { productId: string; variantId?: string; quantity: number }) => {
      const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
      if (pIdx > -1) {
        const prod = { ...updatedProducts[pIdx] };
        let newQty = Math.max(0, (prod.stockQuantity || 0) - item.quantity);

        let updatedWhStock = prod.warehouseStock ? { ...prod.warehouseStock } : {};
        if (whId) {
          updatedWhStock[whId] = Math.max(0, (updatedWhStock[whId] || 0) - item.quantity);
        }

        if (item.variantId && prod.variants) {
          prod.variants = prod.variants.map((v) => {
            if (v.id === item.variantId) {
              const vUpdated = { ...v };
              vUpdated.stockQuantity = Math.max(0, (vUpdated.stockQuantity || 0) - item.quantity);
              vUpdated.warehouseStock = vUpdated.warehouseStock ? { ...vUpdated.warehouseStock } : {};
              if (whId) {
                vUpdated.warehouseStock[whId] = Math.max(0, (vUpdated.warehouseStock[whId] || 0) - item.quantity);
              }
              return vUpdated;
            }
            return v;
          });
          newQty = prod.variants.reduce((sum, v) => sum + (v.stockQuantity || 0), 0);
        } else {
          newQty = Math.max(0, (prod.stockQuantity || 0) - item.quantity);
        }

        updatedProducts[pIdx] = {
          ...prod,
          stockQuantity: newQty,
          warehouseStock: updatedWhStock,
        };
      }
    };

    const addItemToStock = (item: { productId: string; variantId?: string; quantity: number }) => {
      const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
      if (pIdx > -1) {
        const prod = { ...updatedProducts[pIdx] };
        let newQty = (prod.stockQuantity || 0) + item.quantity;

        let updatedWhStock = prod.warehouseStock ? { ...prod.warehouseStock } : {};
        if (whId) {
          updatedWhStock[whId] = (updatedWhStock[whId] || 0) + item.quantity;
        }

        if (item.variantId && prod.variants) {
          prod.variants = prod.variants.map((v) => {
            if (v.id === item.variantId) {
              const vUpdated = { ...v };
              vUpdated.stockQuantity = (vUpdated.stockQuantity || 0) + item.quantity;
              vUpdated.warehouseStock = vUpdated.warehouseStock ? { ...vUpdated.warehouseStock } : {};
              if (whId) {
                vUpdated.warehouseStock[whId] = (vUpdated.warehouseStock[whId] || 0) + item.quantity;
              }
              return vUpdated;
            }
            return v;
          });
          newQty = prod.variants.reduce((sum, v) => sum + (v.stockQuantity || 0), 0);
        } else {
          newQty = (prod.stockQuantity || 0) + item.quantity;
        }

        updatedProducts[pIdx] = {
          ...prod,
          stockQuantity: newQty,
          warehouseStock: updatedWhStock,
        };
      }
    };

    // الطلب الخارجي لا يستهلك مخزوننا. إذا كان طلب قديمًا تم وسمه بالخطأ
    // كمخصوم، نعيد كميته مرة واحدة ونثبت العلامة على false.
    if (isExternalFulfillment) {
      if (isCurrentlyDeducted) {
        (order.items || []).forEach(orderItem => addItemToStock(orderItem));
      }
      return { updatedProducts, stockDeducted: false };
    }

    if (shouldBeDeducted && !isCurrentlyDeducted) {
      // 1. Deduct standard outgoing items of this order from stock
      (order.items || []).forEach((orderItem) => {
        deductItemFromStock(orderItem);
      });

      // 2. ADD back the exchanged (returned) items of the original order to stock!
      const isExchange = order.orderType === "exchange" || (order as any).shipmentType === "exchange";
      if (isExchange && (order as any).exchangedItems) {
        const exchangedItems = ((order as any).exchangedItems || []).filter((item: any) => item && (item.selected === true || item.selected === undefined));
        exchangedItems.forEach((exItem: any) => {
          addItemToStock({
            productId: exItem.productId,
            variantId: exItem.variantId,
            quantity: exItem.quantity || 1,
          });
        });
      }

      newStockDeducted = true;
    } else if (!shouldBeDeducted && isCurrentlyDeducted) {
      // 1. Return standard outgoing items of this order back to stock
      (order.items || []).forEach((orderItem) => {
        addItemToStock(orderItem);
      });

      // 2. Deduct the exchanged (returned) items from stock (since the exchange is no longer processed)
      const isExchange = order.orderType === "exchange" || (order as any).shipmentType === "exchange";
      if (isExchange && (order as any).exchangedItems) {
        const exchangedItems = ((order as any).exchangedItems || []).filter((item: any) => item && (item.selected === true || item.selected === undefined));
        exchangedItems.forEach((exItem: any) => {
          deductItemFromStock({
            productId: exItem.productId,
            variantId: exItem.variantId,
            quantity: exItem.quantity || 1,
          });
        });
      }

      newStockDeducted = false;
    }

    return { updatedProducts, stockDeducted: newStockDeducted };
  };

  const processEmployeeCommission = (
    order: Order,
    oldStatus: OrderStatus,
    newStatus: OrderStatus,
    currentSettings: Settings,
  ): Settings => {
    const empId = order.assignedEmployeeId || order.assignedTo || order.createdBy;
    if (!empId || !currentSettings.employees) return currentSettings;

    const empIndex = currentSettings.employees.findIndex((e) => e.id === empId || e.phone === empId);
    if (empIndex === -1) return currentSettings;

    const employee = currentSettings.employees[empIndex];
    const commType = employee.commissionType || "fixed";
    const commValue = employee.commissionValue || 0;

    if (commValue <= 0) return currentSettings;

    let commissionAmount = 0;
    if (commType === "percentage") {
      const orderTotal = Number(order.productPrice) || 0;
      commissionAmount = Number((orderTotal * (commValue / 100)).toFixed(2));
    } else {
      commissionAmount = Number(commValue);
    }

    const isOldDelivered = ["تم_توصيلها", "تم_التحصيل", "تم_الاستبدال"].includes(oldStatus);
    const isNewDelivered = ["تم_توصيلها", "تم_التحصيل", "تم_الاستبدال"].includes(newStatus);

    if (isOldDelivered === isNewDelivered) {
      return currentSettings;
    }

    const updatedEmployees = [...currentSettings.employees];
    const targetEmployee = { ...updatedEmployees[empIndex] };
    const currentBalance = targetEmployee.balance || 0;
    const txs = targetEmployee.commissionTransactions ? [...targetEmployee.commissionTransactions] : [];

    if (isNewDelivered && !isOldDelivered) {
      const txId = `comm_add_${order.id}_${Date.now()}`;
      const newTx = {
        id: txId,
        amount: commissionAmount,
        type: "deposit" as const,
        orderId: order.id,
        orderNumber: order.orderNumber,
        date: new Date().toISOString(),
        status: "completed",
      };
      targetEmployee.balance = Number((currentBalance + commissionAmount).toFixed(2));
      targetEmployee.commissionTransactions = [newTx, ...txs];
    } else if (!isNewDelivered && isOldDelivered) {
      const txId = `comm_rev_${order.id}_${Date.now()}`;
      const newTx = {
        id: txId,
        amount: commissionAmount,
        type: "reversal" as const,
        orderId: order.id,
        orderNumber: order.orderNumber,
        date: new Date().toISOString(),
        status: "completed",
      };
      targetEmployee.balance = Number((currentBalance - commissionAmount).toFixed(2));
      targetEmployee.commissionTransactions = [newTx, ...txs];
    }

    updatedEmployees[empIndex] = targetEmployee;
    return { ...currentSettings, employees: updatedEmployees };
  };

  const handleToggleWaybillStatusUnlock = (order: Order) => {
    if (!canUnlockWaybillStatus) {
      inAppToast("فك قفل حالة البوليصة متاح لمدير المتجر أو مدير المنصة فقط.", "warning");
      return;
    }
    const isCurrentlyUnlocked = unlockedWaybillOrderIds.has(order.id);
    setUnlockedWaybillOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(order.id)) next.delete(order.id);
      else next.add(order.id);
      return next;
    });
    if (!isCurrentlyUnlocked) {
      const actorName = currentUser?.fullName || currentUser?.email || "مدير المتجر";
      const waybillRef =
        order.bostaTrackingNumber ||
        order.turboTrackingNumber ||
        order.waybillNumber ||
        order.bostaDeliveryId ||
        "";
      addAuditLog(
        order.id,
        "فك قفل حالة البوليصة (صلاحية مدير)",
        `[تجاوز إداري لقفل البوليصة] قام المدير (${actorName}) بفك قفل التعديل اليدوي لحالة الطلب المرتبط ببوليصة الشحن (${waybillRef}).`
      );
      inAppToast(`تم فك قفل حالة الطلب #${order.orderNumber} للتعديل اليدوي بصلاحية المدير.`, "info");
    } else {
      inAppToast(`تم إعادة قفل حالة الطلب #${order.orderNumber} وربطها التلقائي بشركة الشحن.`, "info");
    }
  };

  const updateOrderStatus = async (
    id: string,
    incomingStatus: OrderStatus,
    forcePaidFlexShip?: boolean,
  ) => {
    const newStatus =
      incomingStatus === "تم_التوصيل"
        ? ("تم_توصيلها" as OrderStatus)
        : incomingStatus;
    const orderToUpdate = orders.find((o) => o.id === id);
    if (!orderToUpdate) return;

    // Intercept "مؤرشف": archive the order while keeping its current status untouched!
    if (newStatus === "مؤرشف") {
      handleToggleArchiveOrder(orderToUpdate, "archived");
      return;
    }

    if (isSheetReconciledOrder(orderToUpdate)) {
      inAppToast(
        "لا يمكن تعديل حالة طلب معتمد ومقفل من شركة الشحن يدوياً",
        "warning"
      );
      return;
    }

    const isWaybillLockedOrder = isCarrierWaybillStatusLocked(orderToUpdate);
    if (isWaybillLockedOrder && !unlockedWaybillOrderIds.has(orderToUpdate.id)) {
      if (!canUnlockWaybillStatus) {
        inAppToast(
          "الحالة مقفولة تلقائياً بعد خروج بوليصة الشحن؛ التعديل اليدوي وفك القفل متاح لمدير المتجر فقط.",
          "warning"
        );
        return;
      }
      const waybillRef =
        orderToUpdate.bostaTrackingNumber ||
        orderToUpdate.turboTrackingNumber ||
        orderToUpdate.waybillNumber ||
        orderToUpdate.bostaDeliveryId ||
        "";
      const managerConfirmed = await inAppConfirm(
        `الطلب #${orderToUpdate.orderNumber} مرتبط ببوليصة شحن نشطة (${waybillRef}) وتُحدَّث حالته آلياً من شركة الشحن.\nهل تريد فك القفل وتعديل الحالة يدوياً بصلاحية المدير؟`,
        { title: "فك قفل حالة البوليصة (صلاحية مدير)" }
      );
      if (!managerConfirmed) return;
      setUnlockedWaybillOrderIds((prev) => {
        const next = new Set(prev);
        next.add(orderToUpdate.id);
        return next;
      });
    }

    if (newStatus === "تم_الارسال" && !orderToUpdate.waybillNumber) {
      setOrderForWaybill({ orderId: id, newStatus: newStatus });
      return;
    }

    const compSpecificFees =
      settings.companySpecificFees?.[orderToUpdate.shippingCompany];
    const useCustomFees = compSpecificFees?.useCustomFees ?? false;
    const isFlexShipEnabled =
      orderToUpdate.enableFlexShip !== undefined
        ? orderToUpdate.enableFlexShip
        : useCustomFees
          ? (compSpecificFees?.enableFlexShip ?? false)
          : (settings.enableFlexShip ?? false);
    const configuredFlexShipFee =
      orderToUpdate.flexShipFee !== undefined
        ? orderToUpdate.flexShipFee
        : useCustomFees
          ? (compSpecificFees?.flexShipFee ?? 0)
          : (settings.flexShipFee ?? 0);

    let isFlexShipPaid = false;
    if (
      ["مرتجع", "فشل_التوصيل"].includes(newStatus) &&
      isFlexShipEnabled &&
      configuredFlexShipFee > 0 &&
      !orderToUpdate.flexShipFeePaidByCustomer &&
      forcePaidFlexShip === undefined
    ) {
      setPendingFlexShipConfirm({
        orderId: id,
        newStatus,
        fee: configuredFlexShipFee,
        companyName: orderToUpdate.shippingCompany || "",
        orderNumber: orderToUpdate.orderNumber,
      });
      return;
    }

    if (forcePaidFlexShip !== undefined) {
      isFlexShipPaid = forcePaidFlexShip;
    }

    const orderWithFlexShip = {
      ...orderToUpdate,
      ...(isFlexShipPaid
        ? {
            flexShipFeePaidByCustomer: true,
            flexShipFee:
              orderToUpdate.flexShipFee !== undefined
                ? orderToUpdate.flexShipFee
                : configuredFlexShipFee,
            flexShipCompanyFee:
              orderToUpdate.flexShipCompanyFee !== undefined
                ? orderToUpdate.flexShipCompanyFee
                : useCustomFees
                  ? (compSpecificFees?.flexShipCompanyFee ?? 0)
                  : (settings.flexShipCompanyFee ?? 0),
          }
        : {}),
    };

    const shouldRefundPoints =
      newStatus === "ملغي" && canRefundShippingPointsOnCancel(orderToUpdate.status, orderToUpdate);
    const refundPointsAmount = shouldRefundPoints ? getEffectivePrepaidShippingPoints(orderToUpdate) : 0;

    // 1. Sync Inventory
    const { updatedProducts, stockDeducted } = updateInventoryForOrder(
      orderWithFlexShip,
      newStatus,
      settings.products,
    );
    const isReturnStatus = ["مرتجع", "فشل_التوصيل", "تمت_الاعادة_لشركة_الشحن", "مرتجع_جزئي", "مرتجع_بعد_الاستلام", "ملغي"].includes(newStatus);
    setSettings((prev) => {
      let nextSettings = prev;
      if (stockDeducted !== orderToUpdate.stockDeducted) {
        nextSettings = { ...nextSettings, products: updatedProducts };
      }
      nextSettings = processEmployeeCommission(orderToUpdate, orderToUpdate.status, newStatus, nextSettings);
      if (isReturnStatus) {
        nextSettings = { ...nextSettings, merchantSettlements: cancelUnpaidOrderSettlements(nextSettings.merchantSettlements || [], orderToUpdate.id) };
      }
      if (shouldRefundPoints && refundPointsAmount > 0) {
        nextSettings = applyShippingPointsDeltaToSettings({
          settings: nextSettings,
          storeId: activeStore?.id,
          deltaPoints: refundPointsAmount,
          type: 'order_refund',
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
          txId: `SPT-REF-${orderToUpdate.id}`,
          titleAr: `استرداد مصاريف الشحن المقدم لإلغاء أوردر #${orderToUpdate.orderNumber} قبل الإرسال`,
          notes: `تم إلغاء الطلب قبل إنشاء البوليصة أو التسليم للناقل`,
          performedBy: currentUser?.fullName || currentUser?.name || 'النظام'
        }).nextSettings;
      }
      return nextSettings;
    });

    // 2. Update State
    const { updatedOrderData: financialUpdatedOrder, newTransactions } =
      processFinancialsForStatusChange(orderWithFlexShip, newStatus, orderToUpdate.status);

    const nowIso = new Date().toISOString();
    const updatedOrderData = { 
      ...financialUpdatedOrder, 
      stockDeducted,
      status: newStatus,
      updatedAt: nowIso,
      statusUpdatedAt: nowIso,
      ...(isWaybillLockedOrder
        ? {
            waybillStatusUnlockedBy: currentUser?.fullName || currentUser?.email || "مدير المتجر",
            waybillStatusUnlockedAt: nowIso,
          }
        : {}),
      ...(shouldRefundPoints && refundPointsAmount > 0
        ? {
            shippingPointsRefundedAt: nowIso,
            shippingAndInsuranceDeducted: false,
            inspectionFeeDeducted: false
          }
        : {})
    };
    if (shouldRefundPoints && refundPointsAmount > 0) {
      inAppToast(`تم استرداد ${refundPointsAmount.toLocaleString()} ج.م إلى محفظة الشحن المقدم.`, 'info');
    }

    // 2.1 Return handling: cancel unpaid rows, then reverse each explicitly identified merchant separately.
    const wasDeliveredOrSettled = ["تم_توصيلها", "تم_التوصيل", "تم_التحصيل", "تم_الاستبدال", "مدفوعة"].includes(orderToUpdate.status) || orderToUpdate.settlementStatus === 'settled';
    const merchantGroupsForReturn = getMerchantOrderGroups(orderToUpdate);
    if (isReturnStatus && wasDeliveredOrSettled && merchantGroupsForReturn.size > 0 && !orderToUpdate.merchantLateReturnDebited) {
      const refs = orderToUpdate.merchantSettlementRefs || [];
      const returnShareDenominator = [...merchantGroupsForReturn.values()].flat().reduce((sum, item) => sum + Math.max(0, Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1), 0);
      const returnCharges = [...merchantGroupsForReturn.entries()].map(([merchantId, lines], index) => {
        const lineRevenue = lines.reduce((sum, item) => sum + Math.max(0, Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1), 0);
        const share = returnShareDenominator > 0 ? lineRevenue / returnShareDenominator : 1 / merchantGroupsForReturn.size;
        const refId = refs.find(ref => ref.merchantId === merchantId)?.settlementId;
        const settlement = (settings.merchantSettlements || []).find(row => row.id === refId)
          || (settings.merchantSettlements || []).find(row => row.orderId === orderToUpdate.id && row.merchantId === merchantId);
        if (settlement && settlement.status !== 'approved' && settlement.status !== 'paid') return null;
        if (!settlement && orderToUpdate.settlementStatus !== 'settled') return null;
        const snapshot = settlement?.orderSnapshots?.find(row => row.orderId === orderToUpdate.id);
        const lineCost = lines.reduce((sum, item) => sum + (Number(item.cost) || 0) * Math.max(1, Number(item.quantity) || 1), 0);
        const creditedGoods = Math.max(0, Number(snapshot?.netMerchantAmount ?? snapshot?.merchantGoodsCost ?? settlement?.netPayoutToMerchant ?? lineCost) || 0);
        const returnShippingCharge = Number(((settings.returnShippingFee ?? 35) * share).toFixed(2));
        return { merchantId, creditedGoods, returnShippingCharge, totalDebit: Number((creditedGoods + returnShippingCharge).toFixed(2)), reverseApprovedCredit: settlement?.status === 'approved', index };
      }).filter((row): row is NonNullable<typeof row> => Boolean(row && row.totalDebit > 0));

      if (returnCharges.length > 0) {
        const returnedAt = new Date().toISOString();
        setSettings(prevSettings => {
          const reversalTransactions: MerchantTransaction[] = [];
          const updateList = (list: any[]) => (list || []).map(supplier => {
            const charge = returnCharges.find(row => row.merchantId === supplier.id);
            if (!charge) return supplier;
            const curBal = Number(supplier.balance || 0);
            const nextBal = Number((curBal - charge.totalDebit).toFixed(2));
            const revTx: MerchantTransaction = {
              id: `mtx-rev-${orderToUpdate.id}-${charge.merchantId}`,
              merchantId: supplier.id,
              merchantName: supplier.name,
              date: returnedAt,
              type: 'order_returned',
              amount: -(charge.reverseApprovedCredit ? charge.returnShippingCharge : charge.totalDebit),
              balanceAfter: nextBal,
              notes: `قيد مرتجع للوكيل بمعرّف ${supplier.id} (طلب #${orderToUpdate.orderNumber}) — عكس مستحق ${charge.creditedGoods} ج.م + شحن ${charge.returnShippingCharge} ج.م`,
              referenceId: `${orderToUpdate.id}:${supplier.id}`,
              performedBy: currentUser?.fullName || 'النظام التلقائي'
            };
            if (!reversalTransactions.some(tx => tx.id === revTx.id)) {
              reversalTransactions.push(revTx);
            }
            return { ...supplier, balance: nextBal, transactions: [revTx, ...(supplier.transactions || [])] };
          });

          const updatedSuppliers = updateList(prevSettings.suppliers || []);
          const updatedPartners = updateList(prevSettings.partners || []);

          return {
            ...prevSettings,
            suppliers: updatedSuppliers,
            partners: updatedPartners,
            merchantTransactions: [...reversalTransactions, ...(prevSettings.merchantTransactions || [])]
          };
        });

        const totalDebit = returnCharges.reduce((sum, row) => sum + row.totalDebit, 0);
        updatedOrderData.merchantLateReturnDebited = true;
        updatedOrderData.settlementStatus = 'returned_after_settlement';
        updatedOrderData.lateReturnDebitAmount = totalDebit;
        addAuditLog(id, "عكس تسويات الوكلاء للمرتجع", `تم تسجيل قيود عكس مستقلة بمعرّف كل وكيل بإجمالي ${totalDebit} ج.م؛ لم تتم مطابقة أي حساب بالاسم.`);
        inAppToast(`تم حفظ قيود المرتجع المستقلة للوكلاء بإجمالي ${totalDebit.toLocaleString()} ج.م.`, 'info');
      }
    }

    if (newTransactions.length > 0) {
      setWallet((prev) => appendWalletTransactions(prev, newTransactions));
    }

    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === id ? updatedOrderData : o)),
    );
    addAuditLog(
      id,
      isWaybillLockedOrder ? "تغيير الحالة (تجاوز إداري لقفل البوليصة)" : "تغيير الحالة",
      isWaybillLockedOrder
        ? `[تجاوز إداري لقفل البوليصة] قام المدير (${currentUser?.fullName || currentUser?.email || "مدير المتجر"}) بتغيير حالة الطلب يدوياً من ${orderToUpdate.status} إلى ${newStatus} بعد خروج البوليصة`
        : `تغيير حالة الطلب من ${orderToUpdate.status} إلى ${newStatus}`,
    );

    // Trigger WhatsApp notification prompt
    if (orderToUpdate.customerPhone && orderToUpdate.status !== newStatus) {
      setAutoWhatsappData({ order: updatedOrderData, newStatus });
      
      // Auto WhatsApp API send (only when WhatsApp API is active)
      if (isWhatsAppApiEnabled(settings) && settings.whatsappConfig?.autoSendOnStatusChange) {
        if (newStatus === 'تم_الارسال') {
          handleSendWhatsAppAPI(updatedOrderData, 'shipping', true);
        } else if (newStatus === 'في_انتظار_المكالمة' || newStatus === 'جاري_المراجعة') {
          handleSendWhatsAppAPI(updatedOrderData, 'confirm', true);
        }
      }
    }

    // 3. Push to External Platform if Synced (Two-Way Sync)
    if (
      orderToUpdate.platform === "wuilt" ||
      orderToUpdate.source === "synced"
    ) {
      try {
        const res = await fetch(
          `/api/sync/platform/wuilt/${orderToUpdate.store_id}/push-status`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orderId: id,
              newStatus: newStatus,
            }),
          },
        );
        const result = await res.json();
        if (!res.ok) console.error("Failed to push status to Wuilt:", result);
        else console.log("Wuilt Sync Push Triggered:", result);
      } catch (e) {
        console.error("Two-way sync fetch error:", e);
      }
    }
  };

  const handleSaveWaybill = (waybill: string) => {
    if (!orderForWaybill || !waybill.trim()) return;
    const { orderId, newStatus } = orderForWaybill;

    const orderToUpdate = orders.find((o) => o.id === orderId);
    if (!orderToUpdate) return;

    const orderWithWaybill = { ...orderToUpdate, waybillNumber: waybill };

    // Inventory Sync for Waybill update too
    const { updatedProducts, stockDeducted } = updateInventoryForOrder(
      orderWithWaybill,
      newStatus,
      settings.products,
    );
    if (stockDeducted !== orderToUpdate.stockDeducted) {
      setSettings((prev) => ({ ...prev, products: updatedProducts }));
    }

    const { updatedOrderData: financialUpdatedOrder, newTransactions } =
      processFinancialsForStatusChange(orderWithWaybill, newStatus);
    const updatedOrderData = { ...financialUpdatedOrder, stockDeducted };

    if (newTransactions.length > 0) {
      setWallet((prev) => appendWalletTransactions(prev, newTransactions));
    }

    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === orderId ? updatedOrderData : o)),
    );

    setOrderForWaybill(null);
    addAuditLog(
      orderId,
      "إضافة بوليصة",
      `تم إضافة بوليصة رقم ${waybill} وتغيير الحالة إلى ${newStatus}`,
    );
  };

  const handleToggleFlexShipPaid = (orderId: string) => {
    const orderToUpdate = orders.find((o) => o.id === orderId);
    if (!orderToUpdate) return;

    const compFees =
      settings.companySpecificFees?.[orderToUpdate.shippingCompany];
    const useCustom = compFees?.useCustomFees ?? false;
    const flexShipFeeAmount =
      orderToUpdate.flexShipFee ??
      (useCustom ? (compFees?.flexShipFee ?? 0) : (settings.flexShipFee ?? 0));

    if (flexShipFeeAmount <= 0) return;

    const isCurrentlyPaid = !!orderToUpdate.flexShipFeePaidByCustomer;
    const isNowPaid = !isCurrentlyPaid;

    const newTransactions: Transaction[] = [];
    
    const flexShipCompanyFee =
        orderToUpdate.flexShipCompanyFee ??
        (useCustom
          ? (compFees?.flexShipCompanyFee ?? 0)
          : (settings.flexShipCompanyFee ?? 0));

    if (isNowPaid) {
      newTransactions.push({
        id: `flexship_${orderToUpdate.id}_${Date.now()}`,
        type: "إيداع",
        amount: flexShipFeeAmount,
        date: new Date().toISOString(),
        note: `تحصيل رسوم خدمة فليكس شيب أوردر #${orderToUpdate.orderNumber}`,
        category: "collection",
        status: "completed",
        orderId: orderToUpdate.id,
        orderNumber: orderToUpdate.orderNumber,
      });

      if (flexShipCompanyFee > 0) {
        newTransactions.push({
          id: `flexship_company_${orderToUpdate.id}_${Date.now()}`,
          type: "سحب",
          amount: flexShipCompanyFee,
          date: new Date().toISOString(),
          note: `خصم حصة شركة الشحن من خدمة فليكس شيب أوردر #${orderToUpdate.orderNumber}`,
          category: "expense_other",
          status: "completed",
          orderId: orderToUpdate.id,
          orderNumber: orderToUpdate.orderNumber,
        });
      }
    } else {
      newTransactions.push({
        id: `revert_flexship_${orderToUpdate.id}_${Date.now()}`,
        type: "سحب",
        amount: flexShipFeeAmount,
        date: new Date().toISOString(),
        note: `عكس تحصيل رسوم فليكس شيب أوردر #${orderToUpdate.orderNumber} (رفض الدفع / إلغاء)`,
        category: "collection",
        status: "completed",
        orderId: orderToUpdate.id,
        orderNumber: orderToUpdate.orderNumber,
      });
    }

    setWallet((prev) => {
      let newBalance = prev.balance || 0;
      newTransactions.forEach((t) => {
        if (t.type === "إيداع") newBalance += t.amount;
        else if (t.type === "سحب") newBalance -= t.amount;
      });
      return {
        ...prev,
        balance: newBalance,
        transactions: [...newTransactions, ...prev.transactions],
      };
    });

    const updatedOrderData = {
      ...orderToUpdate,
      flexShipFeePaidByCustomer: isNowPaid,
      flexShipFee: flexShipFeeAmount,
      flexShipCompanyFee: flexShipCompanyFee,
    };

    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === orderId ? updatedOrderData : o)),
    );
    addAuditLog(
      orderId,
      "تعديل رسوم الشحن",
      isNowPaid
        ? "تم تسجيل سداد رسوم فليكس شيب من العميل"
        : "تم تفريغ/إلغاء رسوم فليكس شيب بسبب رفض العميل الدفع",
    );
  };

  const handleCollectAction = (
    order: Order,
    customerPaidInspection: boolean,
  ) => {
    if (isSheetReconciledOrder(order)) {
      inAppToast(
        "لا يمكن تعديل تحصيل أو حالة طلب معتمد ومقفل من شركة الشحن يدوياً",
        "warning"
      );
      return;
    }
    const isMaintenance =
      order.orderType === "maintenance" ||
      (order.status as string) === "سحب_للصيانة";
    const isEligibleStatus =
      isMaintenance ||
      order.status === "تم_توصيلها" ||
      order.status === "تم_التوصيل" ||
      order.status === "تم_الارسال" ||
      order.status === "قيد_الشحن" ||
      order.status === "تم_التحصيل";
    if (!isEligibleStatus || order.collectionProcessed) return;

    const isPosOrder = isPosOrDirectOrder(order);
    const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);
    const isPrepaidShipping =
      isShippingPointsPaidOrder(order) && !order.shippingPointsRefundedAt;

    const updatedOrderData: Order = {
      ...order,
      status: isMaintenance ? order.status : ("تم_التحصيل" as OrderStatus),
      paymentStatus: "مدفوع" as PaymentStatus,
      inspectionFeePaidByCustomer: customerPaidInspection,
      collectionProcessed: true,
      shippingAndInsuranceDeducted: true,
    };

    const newTransactions: Transaction[] = [];

    // Ensure carrier deductions are recorded if the order skipped "تم_الارسال"
    if (!order.shippingAndInsuranceDeducted && !isPrepaidShipping && !isPosOrder) {
      if (isAllInclusiveSheet) {
        const sheetFee = getBostaSheetActualCarrierFee(order);
        if (sheetFee > 0) {
          newTransactions.push({
            id: `ship_${order.id}`,
            type: "سحب",
            amount: sheetFee,
            date: new Date().toISOString(),
            note: `مصاريف شحن أوردر #${order.orderNumber} (شامل الضريبة والرسوم)`,
            category: "shipping",
            status: "completed",
            orderId: order.id,
            orderNumber: order.orderNumber,
          });
        }
      } else {
        const manualShippingFee =
          order.isManualShippingOverride && order.shippingFee !== undefined
            ? order.shippingFee
            : null;
        const standardShippingFee =
          manualShippingFee !== null
            ? manualShippingFee
            : getStandardShippingFee(order, settings);
        if (standardShippingFee > 0) {
          newTransactions.push({
            id: `ship_${order.id}`,
            type: "سحب",
            amount: standardShippingFee,
            date: new Date().toISOString(),
            note: `مصاريف شحن أوردر #${order.orderNumber}`,
            category: "shipping",
            status: "completed",
            orderId: order.id,
            orderNumber: order.orderNumber,
          });
        }

        const insuranceRate = getEffectiveInsuranceRate(order, settings);
        let insuranceFee = 0;
        if ((order.isInsured ?? true) && insuranceRate > 0) {
          insuranceFee = calculateInsuranceFee(order, insuranceRate, settings);
          if (insuranceFee > 0) {
            newTransactions.push({
              id: `insure_${order.id}`,
              type: "سحب",
              amount: insuranceFee,
              date: new Date().toISOString(),
              note: `خصم رسوم تأمين أوردر #${order.orderNumber}`,
              category: "insurance",
              status: "completed",
              orderId: order.id,
              orderNumber: order.orderNumber,
            });
          }
        }

        const bostaVatAmount = calculateBostaVat(order, insuranceFee, settings);
        if (bostaVatAmount > 0) {
          newTransactions.push({
            id: `vat_${order.id}`,
            type: "سحب",
            amount: bostaVatAmount,
            date: new Date().toISOString(),
            note: `خصم ضريبة القيمة المضافة لطلب شحن أوردر #${order.orderNumber}`,
            category: "vat",
            status: "completed",
            orderId: order.id,
            orderNumber: order.orderNumber,
          });
        }

        const allowInspection =
          (order.includeInspectionFee ?? order.platform !== "bosta_sheet_import") &&
          order.allowOpenShipment !== false;
        const companyInspectionFee = allowInspection
          ? getEffectiveInspectionFee(order, settings)
          : 0;
        if (
          allowInspection &&
          companyInspectionFee > 0 &&
          !order.inspectionFeeDeducted
        ) {
          newTransactions.push({
            id: `insp_expense_${order.id}`,
            type: "سحب",
            amount: companyInspectionFee,
            date: new Date().toISOString(),
            note: `خصم رسوم معاينة أوردر #${order.orderNumber}`,
            category: "inspection",
            status: "completed",
            orderId: order.id,
            orderNumber: order.orderNumber,
          });
          updatedOrderData.inspectionFeeDeducted = true;
        }
      }
    }

    const safeAdvance = Number(updatedOrderData.advancePayment) || 0;
    const baseAmountToCollect = getOrderCollectionAmount(
      updatedOrderData,
      settings,
      "cod",
    );

    const txnNote = isMaintenance
      ? `رصيد من سداد أوردر صيانة #${order.orderNumber}`
      : `رصيد من الدفع عند الاستلام أوردر #${order.orderNumber}${safeAdvance > 0 ? ` (بعد خصم عربون ${safeAdvance} ج.م)` : ""}`;

    if (baseAmountToCollect > 0) {
      newTransactions.push({
        id: `collect_${order.id}`,
        type: "إيداع",
        amount: baseAmountToCollect,
        date: new Date().toISOString(),
        note: txnNote,
        category: "collection",
        status: "completed",
        orderId: order.id,
        orderNumber: order.orderNumber,
      });
    }

    const codFee =
      !isPrepaidShipping && !isPosOrder && !isAllInclusiveSheet
        ? calculateCodFee(updatedOrderData, settings)
        : 0;
    if (codFee > 0) {
      updatedOrderData.codFee = codFee;
      newTransactions.push({
        id: `cod_${order.id}`,
        type: "سحب",
        amount: codFee,
        date: new Date().toISOString(),
        note: `خصم رسوم COD أوردر #${order.orderNumber}`,
        category: "cod",
        status: "completed",
        orderId: order.id,
        orderNumber: order.orderNumber,
      });
    }

    const overageAmt = isPrepaidShipping
      ? Math.max(0, Number(order.shippingOverageDeducted || 0))
      : 0;
    if (overageAmt > 0) {
      newTransactions.push({
        id: `ship_diff_${order.id}`,
        type: "سحب",
        amount: overageAmt,
        date: new Date().toISOString(),
        note: `خصم فرق وزن/حجم شركة الشحن عن الشحن المقدم أوردر #${order.orderNumber}`,
        category: "shipping",
        status: "completed",
        orderId: order.id,
        orderNumber: order.orderNumber,
      });
    }

    setWallet((prev) => appendWalletTransactions(prev, newTransactions));
    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === order.id ? updatedOrderData : o)),
    );
    addLoyaltyPointsForOrder(updatedOrderData);
  };

  const handlePaymentStatusChange = (
    order: Order,
    newPaymentStatus: PaymentStatus,
  ) => {
    if (isSheetReconciledOrder(order)) {
      inAppToast(
        "لا يمكن تعديل حالة الدفع لطلب معتمد ومقفل من شركة الشحن يدوياً",
        "warning"
      );
      return;
    }
    const updatedOrder = { ...order, paymentStatus: newPaymentStatus };
    const isMaintenance =
      order.orderType === "maintenance" ||
      (order.status as string) === "سحب_للصيانة";

    if (
      newPaymentStatus === "مدفوع" &&
      !order.collectionProcessed &&
      (order.status === "تم_توصيلها" ||
        order.status === "تم_التوصيل" ||
        order.status === "تم_الارسال" ||
        order.status === "قيد_الشحن" ||
        order.status === "تم_التحصيل" ||
        isMaintenance)
    ) {
      const inspectionFee = getEffectiveInspectionFee(order, settings);
      const allowInspection =
        (order.includeInspectionFee ?? order.platform !== "bosta_sheet_import") &&
        order.allowOpenShipment !== false;

      if (allowInspection && inspectionFee > 0) {
        setPendingInspectionConfirm({
          order,
          newPaymentStatus,
          inspectionFee,
        });
      } else {
        handleCollectAction(updatedOrder, order.inspectionFeePaidByCustomer !== false);
      }
    } else if (newPaymentStatus !== "مدفوع" && order.collectionProcessed) {
      const isPrepaidShipping =
        isShippingPointsPaidOrder(order) && !order.shippingPointsRefundedAt;
      const isPosOrder = isPosOrDirectOrder(order);
      const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);
      const baseAmountToCollect = getOrderCollectionAmount(order, settings, "cod");
      const revertTxs: Transaction[] = [];

      if (baseAmountToCollect > 0) {
        revertTxs.push({
          id: `revert_collect_${order.id}`,
          type: "سحب",
          amount: baseAmountToCollect,
          date: new Date().toISOString(),
          note: `عكس عملية تحصيل أوردر #${order.orderNumber} (إلغاء حالة الدفع)`,
          category: "collection",
          status: "completed",
          orderId: order.id,
          orderNumber: order.orderNumber,
        });
      }
      if (!isPrepaidShipping && !isPosOrder && !isAllInclusiveSheet) {
        const codFeeToRevert = Number(order.codFee ?? calculateCodFee(order, settings)) || 0;
        if (codFeeToRevert > 0) {
          revertTxs.push({
            id: `revert_cod_${order.id}`,
            type: "إيداع",
            amount: codFeeToRevert,
            date: new Date().toISOString(),
            note: `إعادة رسوم COD لأوردر #${order.orderNumber} (إلغاء حالة الدفع)`,
            category: "cod",
            status: "completed",
            orderId: order.id,
            orderNumber: order.orderNumber,
          });
        }
      }
      if (Number(order.shippingOverageDeducted || 0) > 0) {
        revertTxs.push({
          id: `revert_ship_diff_${order.id}`,
          type: "إيداع",
          amount: Number(order.shippingOverageDeducted),
          date: new Date().toISOString(),
          note: `إعادة خصم فرق وزن/حجم شركة الشحن أوردر #${order.orderNumber} (إلغاء حالة الدفع)`,
          category: "shipping",
          status: "completed",
          orderId: order.id,
          orderNumber: order.orderNumber,
        });
      }

      if (revertTxs.length > 0) {
        setWallet((prev) => appendWalletTransactions(prev, revertTxs));
      }
      setOrders((prevOrders) =>
        prevOrders.map((o) =>
          o.id === order.id
            ? {
                ...o,
                paymentStatus: newPaymentStatus,
                collectionProcessed: false,
                shippingOverageDeducted: undefined,
              }
            : o,
        ),
      );
    } else {
      updateOrderField(order.id, "paymentStatus", newPaymentStatus);
    }
    addAuditLog(
      order.id,
      "تغيير حالة الدفع",
      `تغيير حالة الدفع إلى ${newPaymentStatus}`,
    );
  };

  const handlePostCollectionReturn = (order: Order) => {
    if (isSheetReconciledOrder(order)) {
      inAppToast(
        "لا يمكن تنفيذ مرتجع يدوي لطلب معتمد ومقفل من شركة الشحن",
        "warning"
      );
      return;
    }
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;

    const shouldRefundProduct = useCustom
      ? (compFees?.postCollectionReturnRefundsProductPrice ?? true)
      : true;
    const { returnFeeAmount: returnShippingFee } = getEffectiveReturnShippingFee(
      order,
      settings,
    );
    const inspectionFee = getEffectiveInspectionFee(order, settings);

    let confirmationMessage = `هل أنت متأكد من إرجاع الطلب #${order.orderNumber}؟\n`;
    const transactions: Transaction[] = [];

    if (shouldRefundProduct) {
      const returnAmount =
        order.totalAmountOverride ??
        order.productPrice + order.shippingFee - (order.discount || 0);

      let inspectionFeeMessage = "";
      if (order.inspectionFeePaidByCustomer !== false) {
        inspectionFeeMessage = `\nلن يتم إرجاع رسوم المعاينة (${inspectionFee} ج.م) لأنها غير قابلة للاسترداد.`;
      }

      confirmationMessage += `سيتم إرجاع مبلغ (${returnAmount.toLocaleString()} ج.م) للعميل وخصمه من المحفظة.${inspectionFeeMessage}`;
      transactions.push({
        id: `post_return_refund_${order.id}`,
        type: "سحب",
        amount: returnAmount,
        date: new Date().toISOString(),
        note: `إرجاع مبلغ للعميل بعد استلام الطلب #${order.orderNumber}`,
        category: "return",
        status: "completed",
      });
    } else {
      confirmationMessage += `لن يتم خصم قيمة المنتج من المحفظة حسب سياسة الشركة.`;
    }

    if (returnShippingFee > 0) {
      confirmationMessage += `\nسيتم خصم مصاريف شحن المرتجع (${returnShippingFee} ج.م).`;
      transactions.push({
        id: `post_return_fee_${order.id}`,
        type: "سحب",
        amount: returnShippingFee,
        date: new Date().toISOString(),
        note: `مصاريف شحن مرتجع بعد الاستلام للطلب #${order.orderNumber}`,
        category: "return",
        status: "completed",
      });
    }

    const confirmCollectionReturn = () => {
      confirmAction({
        title: "إرجاع بعد الاستلام",
        message: confirmationMessage,
        type: "warning",
        confirmText: "تأكيد الإرجاع",
        onConfirm: () => {
          if (transactions.length > 0) {
            setWallet((prev) => {
              let newBalance = prev.balance || 0;
              transactions.forEach((t) => {
                if (t.type === "إيداع") newBalance += t.amount;
                else if (t.type === "سحب") newBalance -= t.amount;
              });
              return {
                ...prev,
                balance: newBalance,
                transactions: [...transactions, ...prev.transactions],
              };
            });
          }

          // Return Stock
          const { updatedProducts, stockDeducted } = updateInventoryForOrder(
            order,
            "مرتجع_بعد_الاستلام" as OrderStatus,
            settings.products,
          );
          if (stockDeducted !== order.stockDeducted) {
            setSettings((prev) => ({ ...prev, products: updatedProducts }));
          }

          setOrders((prev) =>
            prev.map((o) =>
              o.id === order.id
                ? { ...o, status: "مرتجع_بعد_الاستلام", stockDeducted }
                : o,
            ),
          );
          setConfirmation((prev) => ({ ...prev, isOpen: false }));
          addAuditLog(
            order.id,
            "إرجاع بعد الاستلام",
            "تم إرجاع الطلب وإعادة المخزون",
          );
        },
      });
    };

    confirmCollectionReturn();
  };

  const handleStartExchange = (originalOrder: Order) => {
    // Under the new logic: original shipping fee is NOT credited because the shipping company already took it.
    // So the credit amount is the value of the products being returned (original productPrice minus discount).
    const creditAmount = Math.max(
      0,
      (originalOrder.totalAmountOverride !== undefined && originalOrder.totalAmountOverride !== null)
        ? originalOrder.totalAmountOverride - (originalOrder.shippingFee || 0)
        : originalOrder.productPrice - (originalOrder.discount || 0)
    );

    navigate(`${storePrefix}/orders/new`, {
      state: {
        exchangeData: {
          customerName: originalOrder.customerName,
          customerPhone: originalOrder.customerPhone,
          customerAddress: originalOrder.customerAddress,
          shippingCompany: originalOrder.shippingCompany,
          shippingArea: originalOrder.shippingArea,
          governorate: originalOrder.governorate,
          city: originalOrder.city,
          orderType: "exchange",
          shipmentType: "exchange",
          originalOrderId: originalOrder.orderNumber || originalOrder.id,
          creditAmount: creditAmount,
          originalOrderItems: originalOrder.items || [],
          // By default, assume they are returning all items from the original order
          exchangedItems: (originalOrder.items || []).map(item => ({
            ...item,
            selected: true, // checked by default
          })),
        },
      },
    });
  };

  const handlePrintInvoice = (order: Order) => {
    const html = generateInvoiceHTML(
      order,
      settings,
      activeStore?.name || "متجري",
    );
    printHTMLDirectly(html);
  };

  const handlePrintShippingLabel = (order: Order) => {
    if (!activeStore) {
      alert("لا يمكن طباعة البوليصة: اسم المتجر غير معروف.");
      return;
    }
    const html = generateShippingLabelHTML(order, activeStore.name, settings);
    printHTMLDirectly(html);
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedOrders(paginatedOrders.map((o) => o.id));
    } else {
      setSelectedOrders([]);
    }
  };

  const handleSelectRow = (id: string) => {
    setSelectedOrders((prev) =>
      prev.includes(id) ? prev.filter((oId) => oId !== id) : [...prev, id],
    );
  };

  const [confirmation, setConfirmation] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    type: "danger" | "warning" | "info";
    confirmText?: string;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
    type: "info",
  });

  const confirmAction = (config: Omit<typeof confirmation, "isOpen">) => {
    setConfirmation({ ...config, isOpen: true });
  };

  const handleBulkDelete = () => {
    if (selectedOrders.length === 0) return;

    const selectedOrderObjs = orders.filter((o) => selectedOrders.includes(o.id));
    const unarchivedOrders = selectedOrderObjs.filter((o) => !isOrderArchived(o));

    // If any selected orders are not yet archived, move them to the archive preserving their status
    if (unarchivedOrders.length > 0) {
      const targetIds = new Set(unarchivedOrders.map((o) => o.id));
      confirmAction({
        title: "نقل الطلبات المحددة إلى الأرشيف",
        message: `سيتم نقل ${unarchivedOrders.length} طلب إلى قسم (طلبات مؤرشفة) مع الاحتفاظ بحالة كل طلب وحساباته كما هي، ويمكنك استعادتها في أي وقت.`,
        type: "warning",
        confirmText: "نقل إلى الأرشيف",
        onConfirm: () => {
          const nowIso = new Date().toISOString();
          setOrders((prev) =>
            prev.map((o) => {
              if (!targetIds.has(o.id)) return o;
              const nextOrder = archiveOrderPreservingStatus(o, "deleted", nowIso);
              const statusLabel = ORDER_STATUS_METADATA[nextOrder.status]?.label || nextOrder.status;
              const newLog: AuditLog = {
                id: `log_bulk_del_arch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                action: "نقل إلى الأرشيف (حذف جماعي)",
                details: `تم نقل الطلب إلى الأرشيف مع الاحتفاظ بحالته (${statusLabel})`,
                timestamp: nowIso,
                userEmail: currentUser?.email || "موظف",
              };
              return { ...nextOrder, auditLogs: [...(o.auditLogs || []), newLog] };
            })
          );
          inAppToast(`تم نقل ${unarchivedOrders.length} طلب إلى الأرشيف بنفس حالتها.`, "info");
          setSelectedOrders([]);
          setConfirmation((prev) => ({ ...prev, isOpen: false }));
        },
      });
      return;
    }

    const deletableOrders = selectedOrderObjs.filter((o) => !isSheetReconciledOrder(o));
    const protectedCount = selectedOrderObjs.length - deletableOrders.length;

    if (deletableOrders.length === 0) {
      inAppToast(
        "جميع الطلبات المحددة معتمدة من شركة الشحن ومقفولة ولا يمكن حذفها نهائياً.",
        "warning"
      );
      return;
    }

    const deletableIds = new Set(deletableOrders.map((o) => o.id));

    confirmAction({
      title: "حذف جماعي نهائي من الأرشيف",
      message:
        protectedCount > 0
          ? `هل أنت متأكد من حذف ${deletableOrders.length} طلبات نهائياً من الأرشيف؟ (سيتم تخطي ${protectedCount} طلبات معتمدة ومحمية من شركة الشحن ولن تُحذف).`
          : `هل أنت متأكد من حذف ${deletableOrders.length} طلبات نهائياً من الأرشيف؟ هذا الإجراء سيقوم بإزالة بياناتهم وعكس حركات المحفظة ورد المخزون.`,
      type: "danger",
      confirmText: "حذف نهائي",
      onConfirm: () => {
        let updatedProducts = [...(settings.products || [])];
        let listChanged = false;
        let updatedPosSales = [...(settings.posSales || [])];
        let posSalesChanged = false;

        const ordersBeingDeleted = deletableOrders;

        ordersBeingDeleted.forEach((orderToDelete) => {
          const isPos =
            orderToDelete.channel === "pos" ||
            orderToDelete.id.startsWith("POS-") ||
            orderToDelete.shippingCompany === "كاشير - بيع مباشر";
          const isStockDeducted = orderToDelete.stockDeducted || isPos;

          if (isStockDeducted) {
            listChanged = true;
            (orderToDelete.items || []).forEach((orderItem) => {
              const pIdx = updatedProducts.findIndex(
                (p) => p.id === orderItem.productId,
              );
              if (pIdx > -1) {
                const prod = { ...updatedProducts[pIdx] };
                const newQty = (prod.stockQuantity || 0) + orderItem.quantity;

                // Return to warehouse stock
                let updatedWhStock = prod.warehouseStock
                  ? { ...prod.warehouseStock }
                  : {};
                const whId =
                  orderToDelete.warehouseId ||
                  settings.warehouses?.find((w) => w.isDefault)?.id;
                if (whId) {
                  updatedWhStock[whId] =
                    (updatedWhStock[whId] || 0) + orderItem.quantity;
                }

                // Return variant stock if variantId is matched
                if (orderItem.variantId && prod.variants) {
                  prod.variants = prod.variants.map((v) => {
                    if (v.id === orderItem.variantId) {
                      const vUpdated = { ...v };
                      vUpdated.stockQuantity =
                        (vUpdated.stockQuantity || 0) + orderItem.quantity;
                      vUpdated.warehouseStock = vUpdated.warehouseStock
                        ? { ...vUpdated.warehouseStock }
                        : {};
                      if (whId) {
                        vUpdated.warehouseStock[whId] =
                          (vUpdated.warehouseStock[whId] || 0) +
                          orderItem.quantity;
                      }
                      return vUpdated;
                    }
                    return v;
                  });
                }

                updatedProducts[pIdx] = {
                  ...prod,
                  stockQuantity: newQty,
                  warehouseStock: updatedWhStock,
                };
              }
            });
          }

          if (isPos) {
            const originalLength = updatedPosSales.length;
            updatedPosSales = updatedPosSales.filter(
              (sale) => sale.id !== orderToDelete.id,
            );
            if (updatedPosSales.length !== originalLength) {
              posSalesChanged = true;
            }
          }
        });

        // Keep partner transactions intact as per user request
        let updatedPartnerTransactions = [
          ...(settings.partnerTransactions || []),
        ];

        const matchHolderId = (id1?: string, id2?: string) => {
          if (!id1 || !id2) return false;
          if (String(id1) === String(id2)) return true;
          const c1 = String(id1).replace(/^(emp_|part_|treas_)/, '');
          const c2 = String(id2).replace(/^(emp_|part_|treas_)/, '');
          return c1 === c2 && c1 !== '';
        };

        let updatedCashHolders = [...(settings.cashHolders || [])];
        let updatedCashHandovers = [...(settings.cashHandovers || [])];

        ordersBeingDeleted.forEach((orderToDelete) => {
          const orderIdToDelete = orderToDelete.id;
          const orderNumberToDelete = orderToDelete.orderNumber;
          let handoversToRemove: any[] = [];
          updatedCashHandovers = updatedCashHandovers.filter((tx: any) => {
            const notes = tx.notes || "";
            const matchOrderNumber = orderNumberToDelete ? notes.includes(`#${orderNumberToDelete}`) || notes.includes(orderNumberToDelete) : false;
            const matchOrderId = orderIdToDelete ? notes.includes(orderIdToDelete) || tx.orderId === orderIdToDelete || tx.orderId === orderNumberToDelete : false;
            const isMatch = (tx.orderId && String(tx.orderId) === String(orderIdToDelete)) || matchOrderNumber || matchOrderId;
            if (isMatch) handoversToRemove.push(tx);
            return !isMatch;
          });

          if (handoversToRemove.length > 0) {
            handoversToRemove.forEach((tx: any) => {
              if (tx.toUserId) {
                const toIdx = updatedCashHolders.findIndex((h: any) => matchHolderId(h.userId, tx.toUserId));
                if (toIdx > -1) {
                  updatedCashHolders[toIdx] = { ...updatedCashHolders[toIdx], currentBalance: Math.max(0, (updatedCashHolders[toIdx].currentBalance || 0) - tx.amount), lastUpdated: new Date().toISOString() };
                }
              }
              if (tx.fromUserId && tx.fromUserId !== 'system' && tx.fromUserId !== 'customer') {
                const fromIdx = updatedCashHolders.findIndex((h: any) => matchHolderId(h.userId, tx.fromUserId));
                if (fromIdx > -1) {
                  updatedCashHolders[fromIdx] = { ...updatedCashHolders[fromIdx], currentBalance: (updatedCashHolders[fromIdx].currentBalance || 0) + tx.amount, lastUpdated: new Date().toISOString() };
                }
              }
            });
          } else if (orderToDelete.cashHolderId && orderToDelete.cashHolderId !== 'credit' && orderToDelete.cashHolderId !== 'wallet') {
            const deductAmount = Number(orderToDelete.totalPrice || (orderToDelete as any).totalAmount || orderToDelete.advancePayment || 0);
            if (deductAmount > 0) {
              const hIdx = updatedCashHolders.findIndex((h: any) => matchHolderId(h.userId, orderToDelete.cashHolderId));
              if (hIdx > -1) {
                updatedCashHolders[hIdx] = { ...updatedCashHolders[hIdx], currentBalance: Math.max(0, (updatedCashHolders[hIdx].currentBalance || 0) - deductAmount), lastUpdated: new Date().toISOString() };
              }
            }
          }
        });

        setSettings((prev) => ({
          ...prev,
          products: updatedProducts,
          posSales: updatedPosSales,
          partnerTransactions: updatedPartnerTransactions,
          cashHolders: updatedCashHolders,
          cashHandovers: updatedCashHandovers,
        }));

        // Cascade delete from Wallet & accurately reverse wallet balance
        let bulkWalletDeleteDispatched = false;
        setWallet((prevWallet) => {
          const currentTransactions = prevWallet.transactions || [];
          let balanceDelta = 0;
          const removedIds: string[] = [];

          const updatedTransactions = currentTransactions.filter((t) => {
            const note = t.note || "";
            const id = t.id || "";

            const isRelated = ordersBeingDeleted.some((orderToDelete) => {
              const orderIdToDelete = orderToDelete.id;
              const cleanNum = String(orderToDelete.orderNumber || "").trim();
              const relatedByNote = cleanNum ? note.includes(`#${cleanNum}`) : false;
              const relatedByOrderNumber =
                Boolean(cleanNum) && String(t.orderNumber || "").trim() === cleanNum;
              const relatedByField = t.orderId === orderIdToDelete;
              const relatedById = id.endsWith(`_${orderIdToDelete}`);
              return relatedByNote || relatedByOrderNumber || relatedByField || relatedById;
            });

            if (isRelated) {
              if (t.id) removedIds.push(t.id);
              const amt = Number(t.amount) || 0;
              if (t.type === "إيداع" && t.status === "completed") {
                balanceDelta -= amt;
              } else if (t.type === "سحب" && t.status !== "cancelled") {
                balanceDelta += amt;
              }
            }

            return !isRelated;
          });

          if (updatedTransactions.length === currentTransactions.length) {
            return prevWallet;
          }

          if (activeStore?.id && removedIds.length > 0 && !bulkWalletDeleteDispatched) {
            bulkWalletDeleteDispatched = true;
            const storeIdForDelete = activeStore.id;
            queueMicrotask(() => {
              void deleteStoreItems(storeIdForDelete, 'transactions', removedIds);
            });
          }

          return {
            ...prevWallet,
            balance:
              Math.round(((Number(prevWallet.balance) || 0) + balanceDelta) * 100) /
              100,
            transactions: updatedTransactions,
          };
        });

        // Cascade delete from Treasury
        if (setTreasury && treasury) {
          setTreasury((prev: any) => {
            if (!prev) return prev;
            let txs = [...(prev.transactions || [])];
            ordersBeingDeleted.forEach((orderToDelete) => {
              const orderIdToDelete = orderToDelete.id;
              const orderNumberToDelete = orderToDelete.orderNumber;
              txs = txs.filter((tx: any) => {
                const desc = tx.description || "";
                const ref = tx.reference || "";
                const matchOrderNumber = orderNumberToDelete
                  ? desc.includes(`#${orderNumberToDelete}`) ||
                    ref.includes(orderNumberToDelete)
                  : false;
                const matchOrderId = orderIdToDelete
                  ? desc.includes(orderIdToDelete) ||
                    ref.includes(orderIdToDelete)
                  : false;
                return !(matchOrderNumber || matchOrderId);
              });
            });
            return {
              ...prev,
              transactions: txs,
            };
          });
        }

        setOrders((prevOrders) =>
          prevOrders.filter((o) => !deletableIds.has(o.id)),
        );

        if (activeStore?.id) {
          ordersBeingDeleted.forEach((o) => {
            deleteStoreItem(activeStore.id, 'orders', o.id);
            if (o.orderNumber) {
              deleteStoreItem(activeStore.id, 'orders', o.orderNumber);
            }
          });
          if (typeof onRefresh === 'function') {
            setTimeout(() => onRefresh(), 300);
          }
        }

        setSelectedOrders([]);
        setConfirmation((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const handleBulkStatusChange = (newStatus: string) => {
    const selectElement = document.getElementById(
      "bulk-status-select",
    ) as HTMLSelectElement;
    if (!newStatus || newStatus === "default") {
      if (selectElement) selectElement.value = "default";
      return;
    }

    const selectedOrderObjs = orders.filter((o) => selectedOrders.includes(o.id));

    // If bulk archiving, archive all selected orders while preserving each order's current status
    if (newStatus === "مؤرشف") {
      if (selectedOrderObjs.length === 0) return;
      const targetIds = new Set(selectedOrderObjs.map((o) => o.id));
      confirmAction({
        title: "أرشفة الطلبات المحددة",
        message: `سيتم نقل ${selectedOrderObjs.length} طلب إلى الأرشيف مع الاحتفاظ بحالة كل طلب كما هي دون تغيير.`,
        type: "warning",
        confirmText: "أرشفة بنفس الحالة",
        onConfirm: () => {
          const nowIso = new Date().toISOString();
          setOrders((prev) =>
            prev.map((o) => {
              if (!targetIds.has(o.id)) return o;
              const nextOrder = archiveOrderPreservingStatus(o, "archived", nowIso);
              const statusLabel = ORDER_STATUS_METADATA[nextOrder.status]?.label || nextOrder.status;
              const newLog: AuditLog = {
                id: `log_bulk_arch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                action: "أرشفة الطلب (جماعي)",
                details: `تم أرشفة الطلب مع الاحتفاظ بحالته (${statusLabel})`,
                timestamp: nowIso,
                userEmail: currentUser?.email || "موظف",
              };
              return { ...nextOrder, auditLogs: [...(o.auditLogs || []), newLog] };
            })
          );
          inAppToast(`تم أرشفة ${selectedOrderObjs.length} طلب مع الاحتفاظ بحالتها.`, "info");
          setSelectedOrders([]);
          if (selectElement) selectElement.value = "default";
          setConfirmation((prev) => ({ ...prev, isOpen: false }));
        },
      });
      return;
    }

    const editableOrders = selectedOrderObjs.filter(
      (o) =>
        !isSheetReconciledOrder(o) &&
        (!isCarrierWaybillStatusLocked(o) || unlockedWaybillOrderIds.has(o.id))
    );
    const protectedCount = selectedOrderObjs.length - editableOrders.length;

    if (editableOrders.length === 0) {
      inAppToast(
        "جميع الطلبات المحددة مقفولة (بوليصة شحن نشطة أو معتمدة من شركة الشحن). فك قفل البوليصة متاح لمدير المتجر من صف الطلب.",
        "warning"
      );
      if (selectElement) selectElement.value = "default";
      return;
    }

    const editableIds = new Set(editableOrders.map((o) => o.id));

    confirmAction({
      title: "تغيير الحالة جماعياً",
      message:
        protectedCount > 0
          ? `هل أنت متأكد من تغيير حالة ${editableOrders.length} طلبات إلى "${newStatus.replace(/_/g, " ")}"؟ (سيتم تخطي ${protectedCount} طلبات معتمدة ومقفولة من شركة الشحن).`
          : `هل أنت متأكد من تغيير حالة ${editableOrders.length} طلبات إلى "${newStatus.replace(/_/g, " ")}"?`,
      type: "warning",
      confirmText: "تأكيد التغيير",
      onConfirm: () => {
        const allNewTransactions: Transaction[] = [];
        const pointsRefunds: Array<{ orderId: string; orderNumber: string; points: number }> = [];
        const bulkNowIso = new Date().toISOString();
        let currentProducts = [...settings.products];
        const updatedOrders = orders.map((o) => {
          if (editableIds.has(o.id)) {
            const canRefundOrderPoints =
              newStatus === "ملغي" && canRefundShippingPointsOnCancel(o.status, o);
            const refundPts = canRefundOrderPoints ? getEffectivePrepaidShippingPoints(o) : 0;

            // 1. Inventory Sync
            const { updatedProducts: nextProducts, stockDeducted } =
              updateInventoryForOrder(
                o,
                newStatus as OrderStatus,
                currentProducts,
              );
            currentProducts = nextProducts;

            // 2. Create a copy to avoid side effects during financial processing
            let orderToUpdate: Order = {
              ...o,
              status: newStatus as OrderStatus,
              stockDeducted,
            };

            // 3. Add Audit Log
            const newLog: AuditLog = {
              id: `log_bulk_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
              action: "تغيير الحالة (جماعي)",
              details: `تم تغيير حالة الطلب من ${o.status.replace(/_/g, " ")} إلى ${newStatus.replace(/_/g, " ")} خلال عملية تحديث جماعية`,
              timestamp: bulkNowIso,
              userEmail: currentUser?.email || "موظف",
            };
            orderToUpdate.auditLogs = [...(o.auditLogs || []), newLog];

            // Financial logic consolidated from processFinancialsForStatusChange
            const { updatedOrderData, newTransactions } =
              processFinancialsForStatusChange(
                orderToUpdate,
                newStatus as OrderStatus,
                o.status,
              );
            orderToUpdate = updatedOrderData;
            if (canRefundOrderPoints && refundPts > 0) {
              orderToUpdate = {
                ...orderToUpdate,
                shippingPointsRefundedAt: bulkNowIso,
                shippingAndInsuranceDeducted: false,
                inspectionFeeDeducted: false
              };
              pointsRefunds.push({ orderId: o.id, orderNumber: o.orderNumber, points: refundPts });
            }
            allNewTransactions.push(...newTransactions);

            return orderToUpdate;
          }
          return o;
        });

        // Update Both states once
        if (allNewTransactions.length > 0) {
          setWallet((prev) => appendWalletTransactions(prev, allNewTransactions));
        }
        setSettings((prev) => {
          let nextSettings = { ...prev, products: currentProducts };
          orders.forEach((o) => {
            if (editableIds.has(o.id)) {
              nextSettings = processEmployeeCommission(o, o.status, newStatus as OrderStatus, nextSettings);
            }
          });
          pointsRefunds.forEach(ref => {
            nextSettings = applyShippingPointsDeltaToSettings({
              settings: nextSettings,
              storeId: activeStore?.id,
              deltaPoints: ref.points,
              type: 'order_refund',
              orderId: ref.orderId,
              orderNumber: ref.orderNumber,
              txId: `SPT-REF-${ref.orderId}`,
              titleAr: `استرداد مصاريف الشحن المقدم لإلغاء أوردر #${ref.orderNumber} قبل الإرسال`,
              notes: 'إلغاء جماعي قبل إنشاء البوليصة أو التسليم للناقل',
              performedBy: currentUser?.fullName || currentUser?.name || 'النظام'
            }).nextSettings;
          });
          return nextSettings;
        });
        setOrders(updatedOrders);
        if (pointsRefunds.length > 0) {
          const totalRefunded = pointsRefunds.reduce((s, r) => s + r.points, 0);
          inAppToast(`تم استرداد ${totalRefunded.toLocaleString()} ج.م إلى محفظة الشحن المقدم لعدد ${pointsRefunds.length} طلب.`, 'info');
        }

        setSelectedOrders([]);
        if (selectElement) selectElement.value = "default";
        setConfirmation((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const handleBulkPrintLabels = () => {
    const selected = orders.filter((o) => selectedOrders.includes(o.id) && getOrderCarrierActions(o).canPrintShippingWaybill);
    if (selected.length === 0) {
      inAppToast("لا توجد طلبات مؤهلة لطباعة بوالص الشحن (الطلبات المعتمدة من الشيت أو المنتهية مستبعدة).", "warning");
      return;
    }

    const html = selected
      .map((o) => generateShippingLabelHTML(o, activeStore?.name || "متجري", settings))
      .join('<div style="page-break-after: always;"></div>');
    printHTMLDirectly(
      `<html><head><title>طباعة بوالص</title></head><body>${html}</body></html>`,
    );
  };

  const handleExportCSV = () => {
    const headers = [
      "رقم الطلب",
      "رقم البوليصة",
      "العميل",
      "الهاتف",
      "المحافظة",
      "المدينة",
      "المنتجات",
      "الإجمالي",
      "الحالة",
      "التاريخ",
    ];
    const rows = filteredOrders.map((o) => {
      const isPosOrder = o.channel === 'pos' || o.shippingCompany === 'كاشير - بيع مباشر' || o.shippingArea === 'نقطة البيع' || (o.id && o.id.startsWith('POS-'));
      const compFees = settings?.companySpecificFees?.[o.shippingCompany];
      const useCustom = compFees?.useCustomFees ?? false;
      const isBostaSheetImport = o.platform === 'bosta_sheet_import';
      const isAllInclusiveSheet = isAllInclusiveSheetOrder(o);
      const inspectionFeeParams = !isPosOrder && (o.includeInspectionFee ?? !isAllInclusiveSheet) ? (useCustom ? (compFees?.inspectionFee ?? 0) : (settings?.enableInspection ? settings.inspectionFee : 0)) : 0;
      const computedTotal = (Number(o.productPrice) || 0) + (Number(o.shippingFee) || 0) - (Number(o.discount) || 0) - (Number(o.advancePayment) || 0) + inspectionFeeParams;
      const amountToCollect = o.totalAmountOverride != null ? Math.max(0, Math.round(Number(o.totalAmountOverride))) : computedTotal;
      const displayTotal = isBostaSheetImport && o.totalPrice != null ? Math.max(0, Number(o.totalPrice)) : (o.source === 'synced' && o.totalPrice != null ? Number(o.totalPrice) + inspectionFeeParams : amountToCollect);

      return [
        o.orderNumber,
        o.waybillNumber || "-",
        o.customerName,
        o.customerPhone,
        o.governorate || o.shippingArea,
        o.city || "-",
        o.items.map((i) => `${i.name} (x${i.quantity})`).join(" | "),
        displayTotal,
        o.status,
        new Date(o.date).toLocaleDateString("ar-EG"),
      ];
    });
    const csvContent =
      "data:text/csv;charset=utf-8,\uFEFF" +
      headers.join(",") +
      "\n" +
      rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `orders_export_${new Date().toISOString().slice(0, 10)}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportOrders = () => {
    try {
      const storeName = activeStore?.name || "متجري";
      setReportIsContinuous(false);
      setReportOrientation("landscape");
      const html = generateOrdersReportHTML(filteredOrders || [], settings, storeName, undefined, false, "landscape");
      if (html) {
        setReportPreviewHtml(html);
      }
    } catch (err) {
      console.error("PDF export error:", err);
    }
  };

  const handleExportPDF = () => {
    try {
      const storeName = activeStore?.name || "متجري";
      setReportIsContinuous(false);
      setReportOrientation("landscape");
      const html = generateOrdersReportHTML(filteredOrders || [], settings, storeName, undefined, false, "landscape");
      if (html) {
        setReportPreviewHtml(html);
      }
    } catch (err) {
      console.error("PDF export error:", err);
    }
  };

  const handleAutoAssign = () => {
    const activeEmployees =
      settings.employees?.filter((e) => e.status === "active" || !e.status) ||
      [];
    if (activeEmployees.length === 0) {
      confirmAction({
        title: "تنبيه",
        message:
          "لا يوجد موظفين نشطين متاحين للتوزيع. يرجى تفعيل موظف واحد على الأقل في الإعدادات.",
        type: "warning",
        onConfirm: () => {},
      });
      return;
    }
    const unassignedOrders = orders.filter(
      (o) => !o.assignedTo && o.status === "في_انتظار_المكالمة",
    );
    if (unassignedOrders.length === 0) {
      confirmAction({
        title: "تنبيه",
        message: "لا توجد طلبات غير معينة في حالة انتظار المكالمة لتوزيعها.",
        type: "info",
        onConfirm: () => {},
      });
      return;
    }

    confirmAction({
      title: "توزيع الطلبات تلقائياً",
      message: `سيتم توزيع ${unassignedOrders.length} طلب على ${activeEmployees.length} موظف دليفري/اتصالات نشطين بالتساوي. هل تريد الاستمرار بالفعل؟`,
      type: "info",
      confirmText: "تأكيد وتوزيع الآن",
      onConfirm: () => {
        let empIndex = 0;
        setOrders((prev) =>
          prev.map((o) => {
            if (!o.assignedTo && o.status === "في_انتظار_المكالمة") {
              const emp = activeEmployees[empIndex];
              empIndex = (empIndex + 1) % activeEmployees.length;
              return {
                ...o,
                assignedTo: emp.phone || emp.id,
                assignedToName: emp.name,
              };
            }
            return o;
          }),
        );
      },
    });
  };

  const getWhatsAppLink = (order: Order) => {
    const templates = settings.whatsappTemplates || [];
    let template = templates.find(t => t.id === 'confirm' || t.label?.includes('تأكيد')) || templates[0];
    if (!template) {
      template = {
        id: 'confirm',
        label: 'تأكيد الطلب',
        text: 'أهلاً بك عزيزي {customerName} 🌸\nنشكرك على طلبك من متجر {storeName}.\n\n📦 تفاصيل الطلب: رقم #{orderNumber}\n🛍️ المنتجات المطلوبة:\n{products}\n\n💰 المبلغ الإجمالي: {totalPrice} {currency}\n📍 عنوان التوصيل: {address} - {city}\n\nيرجى تأكيد طلبك للبدء في شحنه إليك فوراً:',
        footer: 'خدمة عملاء {storeName}',
        buttons: ['تأكيد الطلب 👍', 'تعديل العنوان ✍️', 'إلغاء الطلب ❌']
      };
    }
    const storeDisplayName = activeStore?.name || (settings as any)?.storeName || (settings as any)?.general?.storeName || 'متجرنا';
    const message = whatsappService.formatMessage(template.text, order, settings, template.buttons, template.footer, storeDisplayName);
    let phone = (order.customerPhone || "").replace(/\D/g, "");
    if (phone.startsWith("0") && phone.length === 11) {
      phone = "2" + phone;
    } else if (phone.length === 10 && !phone.startsWith("0")) {
      phone = "20" + phone;
    }
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  };

  const quickStats = useMemo(() => {
    const nonArchivedOrders = orders.filter((o) => !isOrderArchived(o));
    return {
      allActive: nonArchivedOrders.length,
      processingGroup: nonArchivedOrders.filter((o) =>
        ["في_انتظار_المكالمة", "جاري_المراجعة", "قيد_التنفيذ"].includes(o.status)
      ).length,
      awaitingWaybill: nonArchivedOrders.filter(
        (o) => o.status === "جاري_المراجعة",
      ).length,
      onTheWay: nonArchivedOrders.filter((o) => o.status === "تم_الارسال")
        .length,
      delivered: nonArchivedOrders.filter((o) => o.status === "تم_التحصيل")
        .length,
      failed: nonArchivedOrders.filter((o) =>
        ["مرتجع", "فشل_التوصيل"].includes(o.status),
      ).length,
      canceled: orders.filter((o) => o.status === "ملغي" || isOrderArchived(o)).length,
    };
  }, [orders]);

  const uncompensatedFailedOrders = useMemo(() => {
    return orders.filter(o =>
      (
        ['مرتجع', 'فشل_التوصيل', 'فشل_التوصيل_معالجة', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي', 'جاري_الاسترجاع'].includes(o.status) ||
        isCancelledOrderWithShippingLoss(o)
      ) &&
      (o as any).compensationStatus !== 'compensated'
    );
  }, [orders]);

  const orderForModal = useMemo(() => {
    if (!orderForWaybill) return null;
    return orders.find((o) => o.id === orderForWaybill.orderId);
  }, [orderForWaybill, orders]);

  return (
    <motion.div
      className="space-y-5 pb-20 max-w-[1680px] mx-auto"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {uncompensatedFailedOrders.length > 0 && (
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row items-center justify-between gap-4 shadow-sm"
        >
          <div className="flex items-center gap-4 text-right">
            <div className="p-3 bg-rose-100 dark:bg-rose-900/40 rounded-2xl text-rose-600 dark:text-rose-400">
              <ShieldAlert size={28} />
            </div>
            <div>
              <h3 className="text-lg font-black text-rose-900 dark:text-rose-100">تحذير: أوردرات فاشلة بدون تعويض</h3>
              <p className="text-sm font-bold text-rose-700/80 dark:text-rose-400/80">
                يوجد <span className="font-black text-rose-600 dark:text-rose-400">{uncompensatedFailedOrders.length}</span> أوردرات مرتجعة أو فشل توصيلها ولم يتم تسجيل تعويض لها بعد.
              </p>
            </div>
          </div>
          <button 
            onClick={() => navigate(`${storePrefix}/failed-compensation`)}
            className="flex items-center gap-2 px-6 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl font-black text-sm transition-all shadow-lg shadow-rose-600/20 active:scale-95"
          >
            <span>فتح صفحة التعويضات</span>
            <ArrowLeft size={18} />
          </button>
        </motion.div>
      )}

      {/* Header & Main Actions */}
      <div
        className="relative overflow-hidden flex flex-col lg:flex-row lg:items-center justify-between gap-6 p-7 sm:p-9 rounded-[2.5rem] bg-gradient-to-br from-slate-900 via-[#0d211c] to-emerald-950 text-white border border-emerald-500/20 shadow-xl"
        dir="rtl"
      >
        <div className="pointer-events-none absolute top-0 left-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl -translate-x-1/3 -translate-y-1/3" />
        <div className="pointer-events-none absolute bottom-0 right-0 w-80 h-80 bg-teal-500/10 rounded-full blur-3xl translate-x-1/4 translate-y-1/4" />
        
        <div className="relative z-10 min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-black border border-emerald-500/30 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              نظام اللوجستيات والشحن المركزي
            </span>
            <div className="px-3 py-1 bg-white/10 text-emerald-100 rounded-full text-xs font-bold border border-white/10 backdrop-blur-md">
              {filteredOrders.length} طلب مطابق للفلتر
            </div>
            {activeStore?.id && (
              <div className="px-3 py-1 bg-cyan-400/10 text-cyan-200 rounded-full text-xs font-bold border border-cyan-400/20 backdrop-blur-md">
                المتجر: {activeStore?.name || activeStore?.id}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight leading-tight flex items-center gap-3">
                إدارة الطلبات وسجل المبيعات
              </h1>
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleManualRefresh}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-white/15 bg-white/10 text-slate-100 hover:text-white hover:border-white/40 transition-all cursor-pointer backdrop-blur-md text-xs font-bold ${isRefreshing ? "animate-spin text-emerald-200 border-emerald-200/60" : ""}`}
                title="مزامنة الطلبات السحابية"
              >
                <RefreshCcw size={14} />
                <span>مزامنة سحابية</span>
              </motion.button>
            </div>
            <p className="text-xs sm:text-sm font-medium text-slate-300/90 max-w-2xl leading-relaxed">
              غرفة العمليات المركزية لمتابعة الشحنات، تتبع حالات التوصيل مع شركات الشحن، ومعالجة الطلبات لحظياً.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => navigate(`${storePrefix}/orders/new`)}
            className="px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-black shadow-lg shadow-emerald-950/30 transition-all flex items-center gap-2 text-xs sm:text-sm cursor-pointer"
          >
            <Plus size={18} />
            <span>+ إنشاء طلب جديد</span>
          </motion.button>

          <button
            onClick={() => setShowDuplicateFinder(true)}
            className={`flex items-center gap-2 px-4 py-3 rounded-2xl border transition-all font-bold text-xs cursor-pointer backdrop-blur-md relative ${
              duplicateGroups.some(g => g.hasSuspectedDuplicate)
                ? "bg-rose-500/20 text-rose-200 border-rose-500/40 hover:bg-rose-500/30"
                : "bg-white/10 text-white border-white/10 hover:bg-white/20"
            }`}
            title="كشف الطلبات المكررة والعملاء ذوي الطلبات المتعددة"
          >
            {duplicateGroups.some(g => g.hasSuspectedDuplicate) ? (
              <>
                <AlertTriangle size={16} className="text-rose-400 animate-pulse shrink-0" />
                <span>كاشف التكرار ({duplicateGroups.filter(g => g.hasSuspectedDuplicate).length})</span>
                <span className="absolute -top-1.5 -left-1.5 flex h-3.5 w-3.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-rose-500 text-[8px] font-black text-white items-center justify-center">!</span>
                </span>
              </>
            ) : (
              <>
                <Users size={16} className="text-purple-300 shrink-0" />
                <span>كاشف التكرار ({duplicateGroups.length})</span>
              </>
            )}
          </button>

          <button
            onClick={() => setShowStatusGuide(true)}
            className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white border border-white/10 transition-all font-bold text-xs backdrop-blur-md cursor-pointer shrink-0"
            title="شرح مبسط لحالات الطلبات"
          >
            <Info size={16} className="text-amber-300 shrink-0" />
            <span>دليل الحالات</span>
          </button>
        </div>
      </div>

        {/* Main Section Switcher: Operational Orders vs Sales Analytics */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white dark:bg-[#101817] p-2 rounded-2xl border border-slate-200 dark:border-emerald-950/80 shadow-sm">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar p-1 bg-slate-100/80 dark:bg-slate-950/60 rounded-xl border border-slate-200/80 dark:border-slate-800/70 w-full sm:w-auto">
            <button
              onClick={() => { setMainSection('orders'); setShowAnalyticsHub(false); }}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl font-black text-sm transition-all whitespace-nowrap ${
                mainSection === 'orders'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'text-slate-500 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <ShoppingCart size={18} />
              <span>📦 سجل الطلبات ومتابعة الشحنات</span>
            </button>
            <button
              onClick={() => { setMainSection('analytics'); setShowAnalyticsHub(true); }}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl font-black text-sm transition-all whitespace-nowrap ${
                mainSection === 'analytics'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'text-slate-500 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <TrendingUp size={18} />
              <span>📊 تحليلات ومؤشرات المبيعات والأرباح</span>
            </button>
          </div>

          {mainSection === 'orders' && (
            <div className="flex items-center justify-end gap-4 px-2 flex-wrap">
              {/* كثافة البيانات */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-400">كثافة البيانات:</span>
                <div className="flex items-center gap-1 p-0.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                  {[
                    { id: "comfortable", label: "مريح" },
                    { id: "compact", label: "مكثف" },
                  ].map((density) => (
                    <button
                      key={density.id}
                      onClick={() => {
                        setDisplayDensity(density.id as any);
                        localStorage.setItem('orders_display_density', density.id);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${displayDensity === density.id ? "bg-indigo-600 text-white shadow-sm" : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"}`}
                    >
                      {density.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* طريقة العرض */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-400">طريقة العرض:</span>
                <div className="flex items-center gap-1.5 p-1 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                  {[
                    { id: "list", icon: LayoutList, title: "عرض جدول" },
                    { id: "kanban", icon: LayoutGrid, title: "عرض كانبان" },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      onClick={() => setViewMode(mode.id as any)}
                      className={`p-2 rounded-lg transition-all ${viewMode === mode.id ? "bg-indigo-600 text-white shadow-sm" : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"}`}
                      title={mode.title}
                    >
                      <mode.icon size={18} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Status Guide Modal */}
        <AnimatePresence>
          {showStatusGuide && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowStatusGuide(false)}>
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                onClick={(e) => e.stopPropagation()}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-2xl w-full shadow-2xl max-h-[85vh] overflow-y-auto text-right space-y-4"
                dir="rtl"
              >
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-xl">
                      <Info size={20} />
                    </div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white">💡 دليل استخدام حالات الطلبات والمبيعات</h3>
                  </div>
                  <button onClick={() => setShowStatusGuide(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400">
                    <X size={18} />
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  هذا الدليل يساعدك على فهم دورة حياة الطلب داخل المتجر لتسهيل العمل والتعامل مع الشحنات:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 rounded-2xl">
                    <div className="font-black text-amber-800 dark:text-amber-300 mb-1">📞 في انتظار المكالمة</div>
                    <div className="text-slate-600 dark:text-slate-400">العميل قام بتسجيل الطلب حديثاً ولم يتم التواصل معه بعد لتأكيد العنوان والبيانات.</div>
                  </div>
                  <div className="p-3 bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-200/50 dark:border-indigo-900/30 rounded-2xl">
                    <div className="font-black text-indigo-800 dark:text-indigo-300 mb-1">🔍 جاري المراجعة</div>
                    <div className="text-slate-600 dark:text-slate-400">تم تأكيد البيانات مع العميل، والطلب جاهز لطباعة بوليصة الشحن وتجهيزه في المخزن.</div>
                  </div>
                  <div className="p-3 bg-purple-50 dark:bg-purple-950/20 border border-purple-200/50 dark:border-purple-900/30 rounded-2xl">
                    <div className="font-black text-purple-800 dark:text-purple-300 mb-1">📦 قيد التنفيذ (تغليف)</div>
                    <div className="text-slate-600 dark:text-slate-400">الشحنة يتم تغليفها حالياً وبانتظار تسليمها لمندوب شركة الشحن.</div>
                  </div>
                  <div className="p-3 bg-blue-50 dark:bg-blue-950/20 border border-blue-200/50 dark:border-blue-900/30 rounded-2xl">
                    <div className="font-black text-blue-800 dark:text-blue-300 mb-1">🚚 تم الارسال (قيد الشحن)</div>
                    <div className="text-slate-600 dark:text-slate-400">الشحنة خرجت مع المندوب وفي طريقها للتسليم النهائي للعميل.</div>
                  </div>
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200/50 dark:border-emerald-900/30 rounded-2xl">
                    <div className="font-black text-emerald-800 dark:text-emerald-300 mb-1">✅ تم التحصيل (ناجح)</div>
                    <div className="text-slate-600 dark:text-slate-400">تم تسليم الشحنة للعميل بنجاح واستلام المبلغ المحصل (إيراد مؤكد).</div>
                  </div>
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/20 border border-rose-200/50 dark:border-rose-900/30 rounded-2xl">
                    <div className="font-black text-rose-800 dark:text-rose-300 mb-1">↩️ مرتجع / فشل التوصيل</div>
                    <div className="text-slate-600 dark:text-slate-400">تعذر تسليم الشحنة (إلغاء، رفض، أو عدم رد) وتم إرجاعها إلى المخزون.</div>
                  </div>
                </div>
                <div className="pt-2 flex justify-end">
                  <button onClick={() => setShowStatusGuide(false)} className="px-6 py-2 bg-slate-900 dark:bg-slate-800 text-white font-bold rounded-xl text-xs hover:bg-slate-800 transition-all">
                    فهمت، إغلاق الدليل
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      {/* 6 Operational Category Cards (Rendered when mainSection === 'orders') */}
      {mainSection === 'orders' && (
        <div className="space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
          {/* Smart Action Center Banner */}
          <div className="bg-slate-50 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-800 rounded-[2rem] p-5 space-y-3.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <h4 className="text-xs font-black text-slate-800 dark:text-slate-200 tracking-wider">🛠️ مركز التنبيهات والأعمال العاجلة (مهمة اليوم)</h4>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigate(activeStore?.id ? `/store/${activeStore.id}/reconciliation` : '/reconciliation')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black transition-all shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileSpreadsheet size={13} />
                    <span>مراجعة ومطابقة تحصيل بوسطة (COD)</span>
                  </button>
                  {smartActionFilter !== 'all' && (
                    <button 
                      onClick={() => setSmartActionFilter('all')}
                      className="text-[11px] font-black text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300 cursor-pointer"
                    >
                      إلغاء التصفية الذكية ×
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* Always-visible Carrier Exceptions / Stalled Shipments Card */}
                <button
                  type="button"
                  onClick={() => setSmartActionFilter(smartActionFilter === 'carrier_exception' ? 'all' : 'carrier_exception')}
                  className={`flex items-start gap-3 p-3.5 rounded-2xl text-right transition-all border cursor-pointer ${
                    smartActionFilter === 'carrier_exception'
                      ? 'bg-rose-500/15 border-rose-500 text-rose-800 dark:text-rose-300 shadow-sm ring-2 ring-rose-500/30'
                      : smartActionCounts.carrierExceptions > 0
                        ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800/80 hover:border-rose-400'
                        : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-rose-300 dark:hover:border-rose-900/30'
                  }`}
                >
                  <div className={`p-2 rounded-xl mt-0.5 shrink-0 ${
                    smartActionCounts.carrierExceptions > 0
                      ? 'bg-rose-500/15 text-rose-600'
                      : 'bg-amber-500/10 text-amber-600'
                  }`}>
                    <AlertCircle size={16} className={smartActionCounts.carrierExceptions > 0 ? "animate-pulse" : ""} />
                  </div>
                  <div className="space-y-0.5 flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>⚠️ شحنات متعثرة / تحتاج إجراء اليوم</span>
                        {smartActionCounts.carrierExceptions > 0 && (
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
                        )}
                      </span>
                      <span className={`px-2 py-0.5 text-[10px] font-black rounded-full tabular-nums ${
                        smartActionCounts.carrierExceptions > 0
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}>
                        {smartActionCounts.carrierExceptions}
                      </span>
                    </div>
                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 line-clamp-1">
                      {smartActionCounts.carrierExceptions > 0
                        ? 'شحنات مؤجلة أو متعثرة أو بمحاولتين (2/3) قبل تحولها لمرتجع'
                        : 'فلتر الشحنات المتعثرة والمؤجلة والإنذار المبكر قبل المرتجع'}
                    </p>
                  </div>
                </button>

                {/* 0. Pending Confirmation Card (New Orders) */}
                {smartActionCounts.pendingConfirmation > 0 && (
                  <button
                    onClick={() => setSmartActionFilter(smartActionFilter === 'pending_confirmation' ? 'all' : 'pending_confirmation')}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl text-right transition-all border ${
                      smartActionFilter === 'pending_confirmation'
                        ? 'bg-amber-500/15 border-amber-500 text-amber-800 dark:text-amber-300 shadow-sm ring-2 ring-amber-500/30'
                        : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-900/30'
                    }`}
                  >
                    <div className="p-2 bg-amber-500/15 text-amber-600 rounded-xl mt-0.5 shrink-0">
                      <PhoneForwarded size={16} className="animate-pulse" />
                    </div>
                    <div className="space-y-0.5 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span>🔔 طلبات بانتظار التأكيد</span>
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-black bg-amber-500 text-white rounded-full tabular-nums">
                          {smartActionCounts.pendingConfirmation}
                        </span>
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 line-clamp-1">طلبات جديدة واردة تحتاج مكالمة تأكيد وتجهيز فوري</p>
                    </div>
                  </button>
                )}

                {/* 1. High Risk Card */}
                {smartActionCounts.highRisk > 0 && (
                  <button
                    onClick={() => setSmartActionFilter(smartActionFilter === 'high_risk' ? 'all' : 'high_risk')}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl text-right transition-all border ${
                      smartActionFilter === 'high_risk'
                        ? 'bg-rose-500/10 border-rose-500 text-rose-700 dark:text-rose-400 shadow-sm'
                        : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-rose-200 dark:hover:border-rose-900/30'
                    }`}
                  >
                    <div className="p-2 bg-rose-500/10 text-rose-600 rounded-xl mt-0.5 shrink-0">
                      <AlertTriangle size={16} className="animate-bounce" />
                    </div>
                    <div className="space-y-0.5 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 dark:text-white">مخاطرة عالية (تأكيد هاتف)</span>
                        <span className="px-2 py-0.5 text-[10px] font-black bg-rose-500 text-white rounded-full tabular-nums">
                          {smartActionCounts.highRisk}
                        </span>
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 line-clamp-1">عملاء بنسبة استلام ضعيفة تتطلب مكالمة هاتفية فورية</p>
                    </div>
                  </button>
                )}

                {/* 2. Pending Bosta Card */}
                {smartActionCounts.pendingBosta > 0 && (
                  <button
                    onClick={() => setSmartActionFilter(smartActionFilter === 'pending_bosta' ? 'all' : 'pending_bosta')}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl text-right transition-all border ${
                      smartActionFilter === 'pending_bosta'
                        ? 'bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 shadow-sm'
                        : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-amber-200 dark:hover:border-amber-900/30'
                    }`}
                  >
                    <div className="p-2 bg-amber-500/10 text-amber-600 rounded-xl mt-0.5 shrink-0">
                      <Truck size={16} />
                    </div>
                    <div className="space-y-0.5 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 dark:text-white">معلق الرفع لبوسطة</span>
                        <span className="px-2 py-0.5 text-[10px] font-black bg-amber-500 text-white rounded-full tabular-nums">
                          {smartActionCounts.pendingBosta}
                        </span>
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 line-clamp-1">أوردرات جاهزة للشحن لم يتم رفعها لتوليد بوالص رسمية</p>
                    </div>
                  </button>
                )}

                {/* 3. Pending Compensation Card */}
                {smartActionCounts.pendingComp > 0 && (
                  <button
                    onClick={() => setSmartActionFilter(smartActionFilter === 'pending_compensation' ? 'all' : 'pending_compensation')}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl text-right transition-all border ${
                      smartActionFilter === 'pending_compensation'
                        ? 'bg-indigo-500/10 border-indigo-500 text-indigo-700 dark:text-indigo-400 shadow-sm'
                        : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-900/30'
                    }`}
                  >
                    <div className="p-2 bg-indigo-500/10 text-indigo-600 rounded-xl mt-0.5 shrink-0">
                      <Coins size={16} />
                    </div>
                    <div className="space-y-0.5 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 dark:text-white">معلق تسوية التعويضات</span>
                        <span className="px-2 py-0.5 text-[10px] font-black bg-indigo-500 text-white rounded-full tabular-nums">
                          {smartActionCounts.pendingComp}
                        </span>
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 line-clamp-1">أوردرات مرتجعة أو ملغاة بانتظار استحقاق التعويض المالي</p>
                    </div>
                  </button>
                )}

                {/* 4. Delivered Uncollected COD Card */}
                {smartActionCounts.uncollectedCod > 0 && (
                  <button
                    onClick={() => setSmartActionFilter(smartActionFilter === 'uncollected_cod' ? 'all' : 'uncollected_cod')}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl text-right transition-all border ${
                      smartActionFilter === 'uncollected_cod'
                        ? 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300 shadow-sm ring-2 ring-rose-500/25'
                        : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-rose-300 dark:hover:border-rose-900/30'
                    }`}
                  >
                    <div className="p-2 bg-rose-500/10 text-rose-600 rounded-xl mt-0.5 shrink-0">
                      <ShieldAlert size={16} />
                    </div>
                    <div className="space-y-0.5 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 dark:text-white">مسلّمة لم يُثبت تحويلها</span>
                        <span className="px-2 py-0.5 text-[10px] font-black bg-rose-600 text-white rounded-full tabular-nums">
                          {smartActionCounts.uncollectedCod}
                        </span>
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 line-clamp-1">أوردرات COD مسلّمة بدون دفعة تسوية (اضغط لتصفيتها)</p>
                    </div>
                  </button>
                )}
              </div>
            </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            {[
              { id: "الجميع", label: "كل الطلبات النشطة", subtitle: "جميع الأوردرات الحالية", count: quickStats.allActive, color: "indigo", icon: LayoutList },
              { id: "processing_group", label: "قيد المراجعة والتجهيز", subtitle: "بانتظار التأكيد أو التغليف", count: quickStats.processingGroup, color: "amber", icon: FileSearch },
              { id: "transit_group", label: "جاري الشحن والتوصيل", subtitle: "مع مندوب التوصيل بالطريق", count: quickStats.onTheWay, color: "blue", icon: Truck },
              { id: "delivered_group", label: "تم التوصيل والتحصيل", subtitle: "شحنات ناجحة ومحصلة", count: quickStats.delivered, color: "emerald", icon: CheckCircle },
              { id: "failed_group", label: "مرتجع وفشل التوصيل", subtitle: "تعذر التسليم أو مرتجع", count: quickStats.failed, color: "rose", icon: XCircle },
              { id: "canceled_group", label: "ملغي ومؤرشف", subtitle: "طلبات ملغاة أو مؤرشفة", count: quickStats.canceled, color: "slate", icon: Trash2 },
            ].map((cat) => {
              const isSelected = activeTab === cat.id || (
                cat.id === "processing_group" && ["في_انتظار_المكالمة", "جاري_المراجعة", "قيد_التنفيذ"].includes(activeTab)
              ) || (
                cat.id === "failed_group" && ["مرتجع", "فشل_التوصيل", "compensated", "pending_compensation"].includes(activeTab)
              ) || (
                cat.id === "canceled_group" && ["ملغي", "مؤرشف"].includes(activeTab)
              ) || (
                cat.id === "transit_group" && activeTab === "تم_الارسال"
              ) || (
                cat.id === "delivered_group" && activeTab === "تم_التحصيل"
              );

              const borderBg = {
                indigo: "border-indigo-500/70 bg-indigo-50/90 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 ring-2 ring-indigo-500/30 shadow-md",
                amber: "border-amber-500/70 bg-amber-50/90 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 ring-2 ring-amber-500/30 shadow-md",
                blue: "border-blue-500/70 bg-blue-50/90 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 ring-2 ring-blue-500/30 shadow-md",
                emerald: "border-emerald-500/70 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 ring-2 ring-emerald-500/30 shadow-md",
                rose: "border-rose-500/70 bg-rose-50/90 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 ring-2 ring-rose-500/30 shadow-md",
                slate: "border-slate-500/70 bg-slate-100/90 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200 ring-2 ring-slate-500/30 shadow-md",
              }[cat.color];

              const iconBg = {
                indigo: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
                amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
                blue: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
                emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
                slate: "bg-slate-500/10 text-slate-600 dark:text-slate-400",
              }[cat.color];

              return (
                <div
                  key={cat.id}
                  onClick={() => setActiveTab(isSelected && cat.id === activeTab ? "الجميع" : cat.id)}
                  className={`cursor-pointer select-none active:scale-[0.98] p-4 sm:p-5 rounded-[1.75rem] transition-all duration-300 flex flex-col justify-between relative overflow-hidden group ${
                    isSelected
                      ? `${borderBg}`
                      : "surface-card border-slate-200/80 dark:border-white/[0.06] hover:border-emerald-500/40 hover:-translate-y-0.5 hover:shadow-md"
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className={`p-2.5 rounded-2xl transition-transform group-hover:scale-110 ${iconBg}`}>
                      <cat.icon size={18} />
                    </div>
                    <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
                      {cat.count}
                    </span>
                  </div>
                  <div className="text-right">
                    <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 mb-0.5">
                      {cat.label}
                    </p>
                    <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 line-clamp-1">
                      {cat.subtitle}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sub-filter drilldown bars */}
          {(activeTab === "processing_group" || ["في_انتظار_المكالمة", "جاري_المراجعة", "قيد_التنفيذ"].includes(activeTab)) && (
            <div className="flex items-center gap-2 p-3 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 rounded-2xl overflow-x-auto no-scrollbar text-xs">
              <span className="font-black text-amber-800 dark:text-amber-300 whitespace-nowrap px-2 flex items-center gap-1.5">
                <FileSearch size={14} /> تحديد فرعي داخل قسم التجهيز:
              </span>
              {[
                { id: "processing_group", label: "⭐ كل طلبات التجهيز" },
                { id: "في_انتظار_المكالمة", label: "📞 في انتظار المكالمة" },
                { id: "جاري_المراجعة", label: "🔍 جاري المراجعة (تأكيد)" },
                { id: "قيد_التنفيذ", label: "📦 قيد التنفيذ (تغليف)" },
              ].map(sub => (
                <button
                  key={sub.id}
                  onClick={() => setActiveTab(sub.id)}
                  className={`px-3.5 py-1.5 rounded-xl font-bold transition-all whitespace-nowrap ${
                    activeTab === sub.id ? "bg-amber-600 text-white shadow-sm" : "bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200/60 dark:border-amber-800/40"
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {(activeTab === "failed_group" || ["مرتجع", "فشل_التوصيل", "compensated", "pending_compensation"].includes(activeTab)) && (
            <div className="flex items-center gap-2 p-3 bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200/50 dark:border-rose-900/30 rounded-2xl overflow-x-auto no-scrollbar text-xs">
              <span className="font-black text-rose-800 dark:text-rose-300 whitespace-nowrap px-2 flex items-center gap-1.5">
                <XCircle size={14} /> تحديد فرعي للرفض والفشل:
              </span>
              {[
                { id: "failed_group", label: "⭐ كل المرتجعات والفشل" },
                { id: "مرتجع", label: "↩️ مرتجع إلى المخزن" },
                { id: "فشل_التوصيل", label: "❌ فشل التوصيل مع المندوب" },
                { id: "compensated", label: "✅ تم التعويض" },
                { id: "pending_compensation", label: "⏳ بانتظار التعويض" },
              ].map(sub => (
                <button
                  key={sub.id}
                  onClick={() => setActiveTab(sub.id)}
                  className={`px-3.5 py-1.5 rounded-xl font-bold transition-all whitespace-nowrap ${
                    activeTab === sub.id ? "bg-rose-600 text-white shadow-sm" : "bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 border border-rose-200/60 dark:border-rose-800/40"
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {(activeTab === "canceled_group" || ["ملغي", "مؤرشف"].includes(activeTab)) && (
            <div className="flex items-center gap-2 p-3 bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-x-auto no-scrollbar text-xs">
              <span className="font-black text-slate-700 dark:text-slate-300 whitespace-nowrap px-2 flex items-center gap-1.5">
                <Trash2 size={14} /> تحديد فرعي للملغي والمؤرشف:
              </span>
              {[
                { id: "canceled_group", label: "⭐ الكل" },
                { id: "ملغي", label: "🗑️ طلبات ملغاة" },
                { id: "مؤرشف", label: "🗄️ طلبات مؤرشفة" },
              ].map(sub => (
                <button
                  key={sub.id}
                  onClick={() => setActiveTab(sub.id)}
                  className={`px-3.5 py-1.5 rounded-xl font-bold transition-all whitespace-nowrap ${
                    activeTab === sub.id ? "bg-slate-700 text-white shadow-sm" : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600"
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sales Analytics Dashboard (Rendered when mainSection === 'analytics') */}
      {mainSection === 'analytics' && (
        <OrdersAnalyticsDashboard
          orders={filteredOrders}
          settings={settings}
          activeTab={analyticsTab}
          onTabChange={setAnalyticsTab}
          onExportExcel={handleExportExcel}
        />
      )}

      {/* Floating Smart Search & Actions Toolbar (Rendered when mainSection === 'orders') */}
      {mainSection === 'orders' && (
        <div className="sticky top-2 z-40 px-0 mt-3">
          <div className="bg-white/95 dark:bg-[#101817]/95 backdrop-blur-2xl p-3 rounded-2xl shadow-[0_8px_24px_rgb(15,23,42,0.06)] dark:shadow-none border border-slate-200/80 dark:border-emerald-950/80 flex flex-col sm:flex-row gap-3 items-center justify-between">
            {/* Search Input */}
            <div className="relative w-full sm:flex-1">
              <Search
                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400"
                size={18}
              />
              <input
                type="text"
                placeholder="🔍 بحث ذكي برقم الطلب، اسم العميل، الهاتف، أو رقم البوليصة..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pr-11 pl-4 py-3 bg-slate-50/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-xl text-xs font-bold focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all outline-none dark:text-white shadow-inner"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end overflow-x-auto no-scrollbar py-1">
              <button
                onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
                className={`px-4 py-2.5 rounded-2xl border transition-all shrink-0 active:scale-95 flex items-center gap-2 text-xs font-black ${
                  showAdvancedFilters || filterGov || filterCompany || filterEmployee || dateRange.start || dateRange.end
                    ? "bg-emerald-600 border-emerald-600 text-white shadow-md shadow-emerald-500/25"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-750 shadow-sm"
                }`}
              >
                <Filter size={16} />
                <span>تصفية وفلاتر</span>
                {(filterGov || filterCompany || filterEmployee || dateRange.start || dateRange.end) && (
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                )}
              </button>

              <button
                onClick={handleAutoAssign}
                className="px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 hover:text-indigo-600 transition-all shadow-sm flex items-center gap-1.5 text-xs font-bold shrink-0"
                title="توزيع الطلبات على الموظفين"
              >
                <Users size={16} />
                <span className="hidden md:inline">توزيع الطلبات</span>
              </button>

              <button
                onClick={handleExportPDF}
                className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-600 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 transition-all shadow-sm shrink-0"
                title="تصدير قائمة الطلبات PDF"
              >
                <FileText size={16} />
              </button>

              <button
                onClick={handleExportExcel}
                className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:text-emerald-600 transition-all shadow-sm shrink-0"
                title="تصدير Excel"
              >
                <FileDown size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Advanced Filters Panel */}
      <AnimatePresence>
        {showAdvancedFilters && (
          <motion.div
            initial={{ height: 0, opacity: 0, y: -20 }}
            animate={{ height: "auto", opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: -20 }}
            className="bg-white dark:bg-slate-900 p-8 rounded-[3rem] border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                {
                  label: "المحافظة",
                  element: (
                    <select
                      value={filterGov}
                      onChange={(e) => setFilterGov(e.target.value)}
                      className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-black outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all text-right"
                    >
                      <option value="">كل المحافظات</option>
                      {EGYPT_GOVERNORATES.map((g) => (
                        <option key={g.name} value={g.name}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  ),
                },
                {
                  label: "شركة الشحن",
                  element: (
                    <select
                      value={filterCompany}
                      onChange={(e) => setFilterCompany(e.target.value)}
                      className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-black outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all text-right"
                    >
                      <option value="">كل الشركات</option>
                      {activeCompanies.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ),
                },
                {
                  label: "تاريخ البداية",
                  element: (
                    <input
                      type="date"
                      value={dateRange.start}
                      onChange={(e) =>
                        setDateRange((prev) => ({
                          ...prev,
                          start: e.target.value,
                        }))
                      }
                      className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-black outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all text-right"
                    />
                  ),
                },
                {
                  label: "تاريخ النهاية",
                  element: (
                    <input
                      type="date"
                      value={dateRange.end}
                      onChange={(e) =>
                        setDateRange((prev) => ({
                          ...prev,
                          end: e.target.value,
                        }))
                      }
                      className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-black outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all text-right"
                    />
                  ),
                },
              ].map((field, i) => (
                <div key={i} className="space-y-3">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">
                    {field.label}
                  </p>
                  {field.element}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bulk Actions Bar */}
      {selectedOrders.length > 0 && (
        <motion.div
          initial={{ y: 50, opacity: 0, scale: 0.95 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 50, opacity: 0, scale: 0.95 }}
          className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 dark:bg-slate-800/95 backdrop-blur-2xl text-white px-6 py-4 rounded-full shadow-[0_20px_40px_-15px_rgba(0,0,0,0.5)] border border-white/10 flex items-center gap-6 sm:gap-8 min-w-[max-content] transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-indigo-500/20 text-indigo-300 flex items-center justify-center font-black tabular-nums border border-indigo-500/30">
              {selectedOrders.length}
            </div>
            <span className="text-sm font-bold whitespace-nowrap hidden sm:block">
              تم التحديد
            </span>
          </div>

          <div className="h-8 w-[1px] bg-white/10" />

          <div className="flex items-center gap-3 sm:gap-4 overflow-x-auto no-scrollbar">
            <select
              id="bulk-status-select"
              onChange={(e) => handleBulkStatusChange(e.target.value)}
              className="bg-white/10 hover:bg-white/15 border border-white/5 rounded-xl px-4 py-2 text-sm font-bold focus:ring-2 focus:ring-indigo-500/50 cursor-pointer outline-none transition-all appearance-none pr-8 relative"
              style={{
                paddingRight: "2rem",
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='white'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E")`,
                backgroundRepeat: "no-repeat",
                backgroundPosition: "right 0.5rem center",
                backgroundSize: "1.2em",
              }}
            >
              <option value="default" className="text-slate-900">
                تغيير الحالة لـ...
              </option>
              {ORDER_STATUSES.filter((s) => s !== "مؤرشف").map((s) => (
                <option key={s} value={s} className="text-slate-900">
                  {ORDER_STATUS_METADATA[s]?.label || s}
                </option>
              ))}
            </select>

            <button
              onClick={() => handleBulkStatusChange("مؤرشف")}
              className="p-2 sm:px-4 flex items-center gap-2 hover:bg-amber-500/20 hover:text-amber-400 border border-transparent hover:border-amber-500/30 transition-all bg-white/5 rounded-xl text-xs font-bold"
              title="أرشفة المحددة"
            >
              <Archive size={16} />{" "}
              <span className="hidden sm:block">أرشفة</span>
            </button>
            <button
              onClick={() => handleBulkStatusChange("ملغي")}
              className="p-2 sm:px-4 flex items-center gap-2 hover:bg-rose-500/20 hover:text-rose-400 border border-transparent hover:border-rose-500/30 transition-all bg-white/5 rounded-xl text-xs font-bold"
              title="إلغاء المحددة"
            >
              <XCircle size={16} />{" "}
              <span className="hidden sm:block">إلغاء</span>
            </button>
            <button
              onClick={handleBulkPrintLabels}
              className="p-2 sm:px-4 flex items-center gap-2 hover:bg-indigo-500/20 hover:text-indigo-400 border border-transparent hover:border-indigo-500/30 transition-all bg-white/5 rounded-xl text-xs font-bold"
              title="طباعة بوالص الشحن"
            >
              <Printer size={18} />{" "}
              <span className="hidden sm:block">بوالص الشحن</span>
            </button>
            <button
              onClick={() => handleBulkSendOrdersToBosta(selectedOrders)}
              disabled={isBulkSendingBosta}
              className="p-2 sm:px-4 flex items-center gap-2 hover:bg-emerald-500/25 hover:text-emerald-300 border border-emerald-500/30 transition-all bg-emerald-600/20 text-emerald-400 rounded-xl text-xs font-black disabled:opacity-50"
              title="إرسال الطلبات المحددة لشركة بوسطة وإنشاء بوالص رسمية"
            >
              <Truck size={18} className={isBulkSendingBosta ? "animate-spin" : ""} />{" "}
              <span className="hidden sm:block">{isBulkSendingBosta ? "جاري الإرسال..." : "إرسال لبوسطة"}</span>
            </button>
            <div className="flex items-center gap-1 bg-indigo-600/20 border border-indigo-500/30 rounded-xl p-0.5">
              <button
                onClick={() => handleBulkPrintBostaAwb(selectedOrders)}
                disabled={isBulkPrintingBosta}
                className="p-2 sm:px-3 flex items-center gap-1.5 hover:bg-indigo-500/25 hover:text-indigo-200 transition-all text-indigo-300 rounded-lg text-xs font-black disabled:opacity-50"
                title="طباعة البوالص المجمعة لبوسطة بالمقاس الافتراضي"
              >
                <Printer size={16} className={isBulkPrintingBosta ? "animate-spin" : ""} />{" "}
                <span className="hidden sm:block">{isBulkPrintingBosta ? "جاري التجهيز..." : "بوالص بوسطة"}</span>
              </button>
              <button
                onClick={() => handleBulkPrintBostaAwb(selectedOrders, 'A6')}
                disabled={isBulkPrintingBosta}
                className={`px-2 py-1.5 rounded-lg text-[10px] font-black transition ${
                  (settings?.bostaConfig?.defaultAwbType || 'A4') === 'A6'
                    ? 'bg-indigo-500 text-white shadow'
                    : 'text-indigo-300 hover:bg-indigo-500/30'
                }`}
                title="طباعة حرارية طولية A6 (100×150 مم)"
              >
                A6
              </button>
              <button
                onClick={() => handleBulkPrintBostaAwb(selectedOrders, 'A4')}
                disabled={isBulkPrintingBosta}
                className={`px-2 py-1.5 rounded-lg text-[10px] font-black transition ${
                  (settings?.bostaConfig?.defaultAwbType || 'A4') === 'A4'
                    ? 'bg-indigo-500 text-white shadow'
                    : 'text-indigo-300 hover:bg-indigo-500/30'
                }`}
                title="طباعة ورق عادي عريض A4"
              >
                A4
              </button>
            </div>
            <button
              onClick={() => setShowBulkSettlementModal(true)}
              className="p-2 sm:px-4 flex items-center gap-2 hover:bg-emerald-500/25 hover:text-emerald-300 border border-emerald-500/30 transition-all bg-emerald-600/30 text-emerald-300 rounded-xl text-xs font-black shadow-md cursor-pointer"
              title="تسوية مالية للأوردرات المحددة للموكلين"
            >
              <Calculator size={18} />{" "}
              <span className="hidden sm:block">تسوية الموكلين 💼</span>
            </button>
            <button
              onClick={handleBulkDelete}
              className="p-2 sm:px-4 flex items-center gap-2 hover:bg-red-500/20 hover:text-red-400 border border-transparent hover:border-red-500/30 transition-all bg-white/5 rounded-xl text-xs font-bold text-red-400/80"
              title="حذف"
            >
              <Trash2 size={18} /> <span className="hidden sm:block">حذف</span>
            </button>
          </div>
          <button
            onClick={() => setSelectedOrders([])}
            className="p-2 hover:bg-white/10 rounded-full transition-all ml-1 bg-white/5"
          >
            <X size={18} />
          </button>
        </motion.div>
      )}

      {/* Orders View Section */}
      {mainSection === 'orders' && (
        <div className="space-y-6 animate-in fade-in duration-300">
          {/* Orders View */}
          {viewMode === "list" ? (
        <div className="space-y-6">
          {/* Table for Desktop */}
          <div className="overflow-x-auto hidden lg:block bg-white dark:bg-[#101817] rounded-2xl border border-slate-200 dark:border-emerald-950/80 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.05)] pb-4 transition-all duration-300">
            <table className="w-full text-right border-collapse whitespace-nowrap">
              <thead className="bg-[#f6f7f5] dark:bg-[#14201d] text-slate-500 dark:text-slate-400 text-[10px] tracking-widest font-black border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-4 w-12 text-center rounded-tr-[2rem]">
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        className="w-4 h-4 rounded-md border-slate-300 dark:bg-slate-900 dark:border-slate-700 text-indigo-600 focus:ring-indigo-600/20 transition-all cursor-pointer"
                        onChange={handleSelectAll}
                        checked={
                          selectedOrders.length === paginatedOrders.length &&
                          paginatedOrders.length > 0
                        }
                      />
                    </div>
                  </th>
                  <th className="p-4 text-right">الطلب والعميل</th>
                  <th className="p-4 text-right">المنتجات</th>
                  <th className="p-4 text-right">مبلغ التحصيل</th>
                  {anyFlexShipEnabled && (
                    <th className="p-4 text-right">رسوم فليكس شيب</th>
                  )}
                  <th className="p-4 text-right">الحالة</th>
                  <th className="p-4 text-center">المحاولات</th>
                  <th className="p-4 text-center">الحالة المالية</th>
                  <th className="p-4 text-left rounded-tl-[2rem]">العمليات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {paginatedOrders.map((order) => (
                  <OrderRow
                    key={order.id}
                    order={order}
                    allOrders={orders}
                    isSelected={selectedOrders.includes(order.id)}
                    activeStore={activeStore}
                    anyFlexShipEnabled={anyFlexShipEnabled}
                    treasury={treasury}
                    isWhatsAppSent={sentWhatsAppOrders.has(order.id)}
                    onSelect={() => handleSelectRow(order.id)}
                    onStatusChange={(status) =>
                      updateOrderStatus(order.id, status)
                    }
                    onPaymentChange={(status) =>
                      handlePaymentStatusChange(order, status)
                    }
                    onEdit={() => handleEditOrder(order)}
                    onDelete={() => setOrderToDelete(order)}
                    onToggleArchive={() => handleToggleArchiveOrder(order, "archived")}
                    onPrintInvoice={() => handlePrintInvoice(order)}
                    onPrintLabel={() => handlePrintShippingLabel(order)}
                    onCollect={(inspectionPaid) =>
                      handleCollectAction(order, inspectionPaid)
                    }
                    onStartExchange={() => handleStartExchange(order)}
                    onPostReturn={() => handlePostCollectionReturn(order)}
                    onShowSummary={() => setShowSummaryModal(order)}
                    onShowAudit={() => setShowAuditLog(order)}
                    onShowAssignment={() => setShowAssignment(order)}
                    onShowDetails={() => setQuickViewOrder(order)}
                    onShowOperations360={() => {
                      setDetailsInitialTab('operations');
                      setShowDetailsModal(order);
                    }}
                    onSendWhatsAppAPI={(templateId) => handleSendWhatsAppAPI(order, templateId)}
                    onToggleFlexShipPaid={() =>
                      handleToggleFlexShipPaid(order.id)
                    }
                    whatsappLink={getWhatsAppLink(order)}
                    settings={settings}
                    storePrefix={storePrefix}
                    customerHistory={customerHistoryMap[order.id]}
                    onSendToBosta={() => handleSendToShipping(order)}
                    onCancelBostaDelivery={() => handleCancelShipping(order)}
                    onPrintBostaAwb={(awbType) => handlePrintShippingAwb(order, awbType)}
                    onTrackBosta={() => {
                      setBostaModalInitialTab('tracking');
                      setBostaTrackingOrder(order);
                      setBostaTrackingNumber(order.turboTrackingNumber || order.bostaTrackingNumber || order.waybillNumber || order.bostaDeliveryId || null);
                    }}
                    onEditBostaWaybill={() => {
                      setBostaModalInitialTab('manage');
                      setBostaTrackingOrder(order);
                      setBostaTrackingNumber(order.bostaTrackingNumber || order.waybillNumber || order.bostaDeliveryId || null);
                    }}
                    onSyncBosta={() => handleSyncShippingStatus(order)}
                    isBostaLoading={isBostaLoading === order.id}
                    onSendToConfirmIt={() => handleSendToConfirmIt(order)}
                    isConfirmItLoading={confirmItLoadingId === order.id}
                    onSendToAkked={() => handleSendToAkked(order)}
                    isAkkedLoading={akkedLoadingId === order.id}
                    displayDensity={displayDensity}
                    isWaybillStatusUnlocked={unlockedWaybillOrderIds.has(order.id)}
                    canUnlockWaybillStatus={canUnlockWaybillStatus}
                    onToggleWaybillStatusUnlock={() => handleToggleWaybillStatusUnlock(order)}
                  />
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards for Mobile/Tablet */}
          <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-white dark:bg-[#101817] rounded-2xl border border-slate-200 dark:border-emerald-950/80 shadow-sm">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
              <Package size={14} className="text-indigo-500" />
              قائمة الطلبات ({paginatedOrders.length})
            </span>
            <button
              onClick={() => {
                if (selectedOrders.length === paginatedOrders.length) {
                  setSelectedOrders([]);
                } else {
                  setSelectedOrders(paginatedOrders.map((o) => o.id));
                }
              }}
              className={`text-[10px] font-black px-4 py-2 rounded-xl transition-all ${
                selectedOrders.length === paginatedOrders.length
                  ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  : "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400 hover:bg-indigo-100"
              }`}
            >
              {selectedOrders.length === paginatedOrders.length
                ? "إلغاء التحديد"
                : "تحديد الكل"}
            </button>
          </div>
          <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-4 px-2">
            {paginatedOrders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                isSelected={selectedOrders.includes(order.id)}
                isWhatsAppSent={sentWhatsAppOrders.has(order.id)}
                onSelect={() => handleSelectRow(order.id)}
                onStatusChange={(status) => updateOrderStatus(order.id, status)}
                onPaymentChange={(status) =>
                  handlePaymentStatusChange(order, status)
                }
                onEdit={() => handleEditOrder(order)}
                onDelete={() => setOrderToDelete(order)}
                onToggleArchive={() => handleToggleArchiveOrder(order, "archived")}
                onPrintInvoice={() => handlePrintInvoice(order)}
                onPrintLabel={() => handlePrintShippingLabel(order)}
                onCollect={(inspectionPaid) =>
                  handleCollectAction(order, inspectionPaid)
                }
                onStartExchange={() => handleStartExchange(order)}
                onPostReturn={() => handlePostCollectionReturn(order)}
                onShowSummary={() => setShowSummaryModal(order)}
                onShowAudit={() => setShowAuditLog(order)}
                onShowAssignment={() => setShowAssignment(order)}
                onSendWhatsAppAPI={(templateId) => handleSendWhatsAppAPI(order, templateId)}
                whatsappLink={getWhatsAppLink(order)}
                settings={settings}
                storePrefix={storePrefix}
                customerHistory={customerHistoryMap[order.id]}
                onSendToBosta={() => handleSendToShipping(order)}
                onCancelBostaDelivery={() => handleCancelShipping(order)}
                onPrintBostaAwb={(awbType) => handlePrintShippingAwb(order, awbType)}
                onTrackBosta={() => {
                  setBostaModalInitialTab('tracking');
                  setBostaTrackingOrder(order);
                  setBostaTrackingNumber(order.turboTrackingNumber || order.bostaTrackingNumber || order.waybillNumber || order.bostaDeliveryId || null);
                }}
                onEditBostaWaybill={() => {
                  setBostaModalInitialTab('manage');
                  setBostaTrackingOrder(order);
                  setBostaTrackingNumber(order.bostaTrackingNumber || order.waybillNumber || order.bostaDeliveryId || null);
                }}
                onSyncBosta={() => handleSyncShippingStatus(order)}
                isBostaLoading={isBostaLoading === order.id}
                onSendToConfirmIt={() => handleSendToConfirmIt(order)}
                isConfirmItLoading={confirmItLoadingId === order.id}
                onSendToAkked={() => handleSendToAkked(order)}
                isAkkedLoading={akkedLoadingId === order.id}
                isWaybillStatusUnlocked={unlockedWaybillOrderIds.has(order.id)}
                canUnlockWaybillStatus={canUnlockWaybillStatus}
                onToggleWaybillStatusUnlock={() => handleToggleWaybillStatusUnlock(order)}
              />
            ))}
          </div>
        </div>
      ) : (
        <KanbanView
          orders={filteredOrders}
          onStatusChange={updateOrderStatus}
          onEdit={handleEditOrder}
          onShowOperations360={(ord) => {
            setDetailsInitialTab('operations');
            setShowDetailsModal(ord);
          }}
          settings={settings}
          treasury={treasury}
        />
      )}

      {/* Empty State */}
      {filteredOrders.length === 0 && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center justify-center py-32 text-slate-400 bg-white/40 dark:bg-slate-900/40 backdrop-blur-md rounded-[3rem] border border-slate-200/50 dark:border-slate-800/50 shadow-inner"
        >
          <div className="relative mb-8 group">
            <div className="absolute inset-0 bg-indigo-500/20 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-700"></div>
            <div className="w-32 h-32 bg-slate-100 dark:bg-slate-800/80 backdrop-blur-xl rounded-full flex items-center justify-center border border-white dark:border-slate-700 shadow-xl relative z-10">
              <Package
                size={56}
                className="text-indigo-400 dark:text-indigo-500/70"
              />
            </div>
            <div className="absolute top-0 right-0 w-10 h-10 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-500 rounded-2xl flex items-center justify-center -mr-2 -mt-2 shadow-lg border border-white dark:border-slate-800 animate-bounce">
              <Search size={20} />
            </div>
          </div>
          <h3 className="text-3xl font-black mb-3 text-slate-800 dark:text-white tracking-tight">
            لا توجد طلبات مطابقة
          </h3>
          <p className="text-base text-slate-500 max-w-sm text-center font-bold font-sans leading-relaxed">
            لم نتمكن من العثور على أي طلبات تطابق معايير البحث أو الفلاتر
            الحالية. جرب تغييرها وتوسيع النطاق.
          </p>
        </motion.div>
      )}

      {/* Pagination */}
      {filteredOrders.length > 0 && (
        <div className="mx-4 my-6 px-6 py-4 bg-white/70 dark:bg-[#0b0f19]/70 backdrop-blur-xl rounded-[2rem] border border-slate-200/50 dark:border-white/5 shadow-2xl shadow-indigo-500/[0.02] flex flex-col md:flex-row justify-between items-center gap-4 transition-all hover:border-slate-300/50 dark:hover:border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Package size={18} />
            </div>
            <div className="flex flex-col text-right">
              <span className="text-sm font-black text-slate-800 dark:text-slate-200 tracking-tight">
                عرض {paginatedOrders.length} طلبات
              </span>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                من إجمالي {filteredOrders.length}
              </span>
            </div>
          </div>

          {/* Items Per Page Selector */}
          <div className="flex items-center gap-2 bg-slate-50/50 dark:bg-slate-900/50 px-3 py-1.5 rounded-[1.25rem] border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              عدد الطلبات بالصفحة:
            </span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="text-xs font-black bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-800 dark:text-slate-200 outline-none cursor-pointer"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={30}>30</option>
              <option value={50}>50</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-50/50 dark:bg-slate-900/50 p-1.5 rounded-[1.25rem] border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-2.5 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-800 rounded-xl transition-all shadow-sm text-slate-700 dark:text-slate-300 disabled:shadow-none bg-white dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 disabled:border-transparent disabled:bg-transparent"
            >
              <ChevronRight size={18} />
            </button>
            <div className="px-4 py-1 flex items-center gap-1.5 text-xs font-black">
              <span className="text-slate-800 dark:text-slate-200">
                صفحة {currentPage}
              </span>
              <span className="text-slate-400">من {totalPages || 1}</span>
            </div>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages || totalPages <= 1}
              className="p-2.5 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-800 rounded-xl transition-all shadow-sm text-slate-700 dark:text-slate-300 disabled:shadow-none bg-white dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 disabled:border-transparent disabled:bg-transparent"
            >
              <ChevronLeft size={18} />
            </button>
          </div>
        </div>
      )}
        </div>
      )}

      {/* Report Preview Modal */}
      {reportPreviewHtml && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-7xl h-[90vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800">
            <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                  <FileText size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white">
                    معاينة التقرير
                  </h3>
                  <p className="text-xs font-bold text-slate-500">
                    راجع البيانات قبل الطباعة أو التحميل
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                {/* Pages / Continuous Toggle */}
                <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700" dir="rtl">
                  <button
                    onClick={() => setReportIsContinuous(false)}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${!reportIsContinuous ? 'bg-white dark:bg-slate-700 shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}
                  >
                    صفحات
                  </button>
                  <button
                    onClick={() => setReportIsContinuous(true)}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${reportIsContinuous ? 'bg-white dark:bg-slate-700 shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}
                  >
                    متصل
                  </button>
                </div>

                {/* Portrait / Landscape Toggle */}
                <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700" dir="rtl">
                  <button
                    onClick={() => setReportOrientation("portrait")}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${reportOrientation === "portrait" ? 'bg-white dark:bg-slate-700 shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}
                  >
                    طولي
                  </button>
                  <button
                    onClick={() => setReportOrientation("landscape")}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${reportOrientation === "landscape" ? 'bg-white dark:bg-slate-700 shadow-sm text-primary' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}
                  >
                    عرضي
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={async () => {
                    const filename = `تقرير_الطلبات_${new Date().toISOString().split('T')[0]}.pdf`;
                    await exportHTMLToPDF(reportPreviewHtml, reportOrientation, filename, reportIsContinuous);
                  }}
                  className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition-all shadow-lg shadow-emerald-600/10"
                >
                  <Download size={18} />
                  <span>تصدير PDF</span>
                </button>
                <button
                  onClick={() => {
                    printHTMLDirectly(reportPreviewHtml);
                  }}
                  className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white rounded-xl font-bold hover:bg-primary/90 transition-all shadow-lg shadow-primary/20"
                >
                  <Printer size={18} />
                  <span>طباعة / تحميل</span>
                </button>
                <button
                  onClick={() => setReportPreviewHtml(null)}
                  className="p-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 dark:bg-slate-950 p-6 overflow-hidden">
              <iframe
                srcDoc={reportPreviewHtml}
                className="w-full h-full border-none rounded-xl shadow-inner bg-white"
                title="Report Preview"
              />
            </div>
          </div>
        </div>
      )}

      {/* Modals */}

      {/* Duplicate Finder Modal */}
      <AnimatePresence>
        {showDuplicateFinder && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowDuplicateFinder(false)}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-4xl w-full shadow-2xl max-h-[90vh] overflow-hidden flex flex-col text-right"
              dir="rtl"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4 flex-shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 rounded-xl">
                    <AlertTriangle size={22} className="animate-pulse" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white">🔎 كاشف الطلبات المكررة والعملاء النشطين</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-bold">
                      تصفية ومطابقة الطلبات التي قد تكون مكررة بالخطأ أو لعملاء لديهم سجل طلبات متعددة.
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowDuplicateFinder(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 cursor-pointer">
                  <X size={20} />
                </button>
              </div>

              {/* Info summary row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-4 flex-shrink-0">
                <div className="p-3.5 bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/20 rounded-2xl">
                  <div className="text-xs text-slate-400 font-bold mb-1">الاشتباه في التكرار</div>
                  <div className="text-lg font-black text-rose-600 dark:text-rose-400">
                    {duplicateGroups.filter(g => g.hasSuspectedDuplicate).length} عملاء مشتبه بهم
                  </div>
                </div>
                <div className="p-3.5 bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/20 rounded-2xl">
                  <div className="text-xs text-slate-400 font-bold mb-1">العملاء ذوي الطلبات المتعددة</div>
                  <div className="text-lg font-black text-purple-600 dark:text-purple-400">
                    {duplicateGroups.length} عملاء مكررين
                  </div>
                </div>
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/50 dark:border-slate-800 rounded-2xl">
                  <div className="text-xs text-slate-400 font-bold mb-1">إجمالي الطلبات النشطة لهم</div>
                  <div className="text-lg font-black text-slate-700 dark:text-slate-300">
                    {duplicateGroups.reduce((acc, g) => acc + g.orders.length, 0)} طلبات
                  </div>
                </div>
              </div>

              {/* Scrollable list */}
              <div className="flex-1 overflow-y-auto pr-1 pl-3 space-y-4 py-2 min-h-[200px]">
                {duplicateGroups.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                    <CheckCircle size={48} className="text-emerald-500 mb-3" />
                    <p className="text-sm font-black">لا يوجد عملاء مكررين أو طلبات مكررة حالياً في القائمة</p>
                    <p className="text-xs opacity-75 mt-1">كل الطلبات لعملاء فريدين حالياً.</p>
                  </div>
                ) : (
                  duplicateGroups.map((group) => (
                    <div 
                      key={group.key}
                      className={`p-4 rounded-3xl border transition-all ${
                        group.hasSuspectedDuplicate
                          ? "bg-rose-50/20 dark:bg-rose-950/10 border-rose-200/80 dark:border-rose-900/30 shadow-md shadow-rose-500/5"
                          : "bg-slate-50 dark:bg-slate-800/30 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      {/* Client details header */}
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800/60 pb-3 mb-3">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base font-black text-slate-900 dark:text-white">
                              {getCustomerDisplayName(group.customerName) || "عميل غير مسمى"}
                            </span>
                            {group.hasSuspectedDuplicate && (
                              <span className="px-2 py-0.5 bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-400 rounded-lg text-[10px] font-black border border-rose-200/40 dark:border-rose-900/40 animate-pulse">
                                اشتباه تكرار عالي
                              </span>
                            )}
                            <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400 rounded-lg text-[10px] font-black border border-indigo-100 dark:border-indigo-900/40">
                              {group.orders.length} طلبات
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="flex items-center gap-1 font-bold">
                              <Phone size={11} />
                              <span className="tabular-nums select-all">{group.customerPhone || "بدون رقم هاتف"}</span>
                            </span>
                            {group.orders[0]?.city && (
                              <>
                                <span className="opacity-40">•</span>
                                <span>📍 {group.orders[0].governorate}، {group.orders[0].city}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Quick WhatsApp or call link */}
                        {group.customerPhone && (
                          <div className="flex items-center gap-1.5 self-end sm:self-auto">
                            <a
                              href={`https://wa.me/${group.customerPhone.replace(/\D/g, "")}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400 rounded-xl border border-emerald-100/50 dark:border-emerald-900/20 text-xs font-black transition-all flex items-center gap-1"
                            >
                              <MessageCircle size={14} />
                              <span>واتساب</span>
                            </a>
                            <a
                              href={`tel:${group.customerPhone}`}
                              className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200/50 dark:border-slate-700/50 text-xs font-black transition-all flex items-center gap-1"
                            >
                              <Phone size={14} />
                              <span>اتصال</span>
                            </a>
                          </div>
                        )}
                      </div>

                      {/* Group Orders Timeline / List */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {group.orders.map((o) => {
                          const oStatusInfo = ORDER_STATUS_METADATA[o.status] || { label: o.status, color: "text-slate-600 bg-slate-100 border-slate-200" };
                          
                          let isFlagged = false;
                          let oReason = "";
                          const otherActiveOrders = group.orders.filter(item => item.id !== o.id && item.status !== "ملغي" && o.status !== "ملغي");
                          
                          for (const other of otherActiveOrders) {
                            const oItems = o.items || [];
                            const otherItems = other.items || [];
                            const isSameItems = oItems.length === otherItems.length && oItems.every((it, idx) => {
                              const otherItem = otherItems[idx];
                              return otherItem && otherItem.productId === it.productId && otherItem.quantity === it.quantity;
                            });

                            const timeDiffMs = Math.abs(new Date(o.date).getTime() - new Date(other.date).getTime());
                            const timeDiffHours = timeDiffMs / (1000 * 60 * 60);

                            if (isSameItems && timeDiffHours <= 168) {
                              isFlagged = true;
                              oReason = `نفس المنتجات مكررة مع الطلب #${other.orderNumber || other.id.slice(0, 6)} خلال أسبوع`;
                              break;
                            } else if (Math.abs(Number(o.totalPrice || 0) - Number(other.totalPrice || 0)) < 10 && timeDiffHours <= 48) {
                              isFlagged = true;
                              oReason = `نفس القيمة مع الطلب #${other.orderNumber || other.id.slice(0, 6)} خلال 48 ساعة`;
                              break;
                            } else if (timeDiffHours <= 24) {
                              isFlagged = true;
                              oReason = `طلب متقارب جداً مع الطلب #${other.orderNumber || other.id.slice(0, 6)} خلال 24 ساعة`;
                              break;
                            }
                          }

                          return (
                            <div
                              key={o.id}
                              onClick={() => setShowDetailsModal(o)}
                              className={`p-3.5 rounded-2xl border text-right cursor-pointer hover:border-indigo-400 dark:hover:border-indigo-600 transition-all flex flex-col justify-between gap-2 relative group/item overflow-hidden ${
                                isFlagged
                                  ? "bg-rose-50/40 dark:bg-rose-950/20 border-rose-200/60 dark:border-rose-900/20"
                                  : "bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-800"
                              }`}
                            >
                              <div className="absolute top-0 left-0 bottom-0 w-1 bg-indigo-500 opacity-0 group-hover/item:opacity-100 transition-opacity" />
                              
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-black text-slate-800 dark:text-white">
                                    #{o.orderNumber || o.id.slice(0, 6)}
                                  </span>
                                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold tabular-nums">
                                    {new Date(o.date).toLocaleDateString("ar-EG", {
                                      month: "short",
                                      day: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                </div>
                                <span className={`px-2 py-0.5 rounded-lg text-[9px] font-black border ${oStatusInfo.color}`}>
                                  {oStatusInfo.label}
                                </span>
                              </div>

                              <div className="text-xs font-bold text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-1 bg-slate-50 dark:bg-slate-800/40 px-2 py-1 rounded-xl">
                                📦 {o.productName || "طلب مخصص"}
                                {o.items && o.items.length > 0 && (
                                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mr-1">
                                    ({o.items.map(it => `${it.name} x${it.quantity}`).join("، ")})
                                  </span>
                                )}
                              </div>

                              {isFlagged && (
                                <div className="text-[9px] font-black text-rose-600 dark:text-rose-400 flex items-center gap-1">
                                  <AlertTriangle size={10} className="shrink-0" />
                                  <span className="leading-tight">{oReason}</span>
                                </div>
                              )}

                              <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2 mt-1">
                                <span className="text-[10px] font-bold text-slate-400">
                                  بواسطة: {o.createdBy || "غير محدد"}
                                </span>
                                <div className="flex items-center gap-1 text-xs font-black text-indigo-600 dark:text-indigo-400">
                                  <span>{o.totalPrice} ج.م</span>
                                  <ExternalLink size={11} className="opacity-0 group-hover/item:opacity-100 transition-opacity ml-1" />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-4 mt-3 flex-shrink-0 text-xs text-slate-400 font-bold">
                <span>💡 اضغط على أي كارت طلب لفتح تفاصيله وإدارته أو إلغائه مباشرة.</span>
                <button
                  onClick={() => setShowDuplicateFinder(false)}
                  className="px-5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-200 rounded-xl font-black transition-all cursor-pointer"
                >
                  إغلاق النافذة
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {quickViewOrder && (
        <OrderSlideOverDrawer
          order={quickViewOrder}
          onClose={() => setQuickViewOrder(null)}
          onStatusChange={updateOrderStatus}
          onEdit={handleEditOrder}
          onOpenFullDetails={(ord) => {
            setQuickViewOrder(null);
            setShowDetailsModal(ord);
          }}
          onDelete={
            isSheetReconciledOrder(quickViewOrder)
              ? undefined
              : (ord) => {
                  setQuickViewOrder(null);
                  setOrderToDelete(ord);
                }
          }
          deleteLockedReason={
            isSheetReconciledOrder(quickViewOrder)
              ? "هذا الأوردر معتمد ومقفل من شركة الشحن ومقفول ضد الحذف المباشر"
              : undefined
          }
          settings={settings}
        />
      )}

      {showDetailsModal && (() => {
        const liveDetailsOrder = orders.find(o => o.id === showDetailsModal.id) || showDetailsModal;
        return (
          <OrderDetailsModal
            order={liveDetailsOrder}
            settings={settings}
            treasury={treasury}
            allOrders={orders}
            initialTab={detailsInitialTab}
            onClose={() => {
              setShowDetailsModal(null);
              setDetailsInitialTab('details');
            }}
            onEditOrder={() => handleEditOrder(liveDetailsOrder)}
            onSendWhatsAppAPI={(templateId) => handleSendWhatsAppAPI(liveDetailsOrder, templateId)}
            onSendToConfirmIt={() => handleSendToConfirmIt(liveDetailsOrder)}
            isConfirmItLoading={confirmItLoadingId === liveDetailsOrder.id}
            onSendToAkked={() => handleSendToAkked(liveDetailsOrder)}
            isAkkedLoading={akkedLoadingId === liveDetailsOrder.id}
            onAddTransaction={(type, amount, note, category) => {
              const newTx: Transaction = {
                id: `adj-${Date.now()}`,
                type,
                amount,
                date: new Date().toISOString(),
                note,
                category,
                status: 'completed',
                orderId: liveDetailsOrder.id,
                orderNumber: liveDetailsOrder.orderNumber
              };
              setWallet(prev => ({
                ...prev,
                balance: type === 'إيداع' ? prev.balance + amount : prev.balance - amount,
                transactions: [newTx, ...prev.transactions]
              }));
            }}
          />
        );
      })()}
      {showBulkSettlementModal && (
        <BulkOrderSettlementModal
          isOpen={showBulkSettlementModal}
          onClose={() => {
            setShowBulkSettlementModal(false);
            setSelectedOrders([]);
          }}
          orderIds={selectedOrders}
          orders={orders}
          settings={settings}
          updateSettings={setSettings}
          setOrders={setOrders}
          treasury={treasury}
          setTreasury={setTreasury}
          currentUser={currentUser}
        />
      )}
      {orderToDelete && (
        <ConfirmationModal
          title={
            !isOrderArchived(orderToDelete)
              ? `نقل الطلب #${orderToDelete.orderNumber} إلى الأرشيف؟`
              : `حذف الطلب #${orderToDelete.orderNumber} نهائياً من الأرشيف؟`
          }
          description={
            !isOrderArchived(orderToDelete)
              ? `سيتم نقل طلب العميل "${orderToDelete.customerName}" إلى قسم (طلبات مؤرشفة) مع الاحتفاظ بحالته الحالية (${ORDER_STATUS_METADATA[orderToDelete.status]?.label || orderToDelete.status.replace(/_/g, " ")}) وجميع بياناته وحركاته كما هي.\n\n• يمكنك استعادة الطلب من الأرشيف في أي وقت، أو حذفه نهائياً من داخل الأرشيف.`
              : orderToDelete.quotationNumber
              ? `هل أنت متأكد من حذف طلب العميل "${orderToDelete.customerName}" نهائياً من الأرشيف؟\n\n• سيتم مسح جميع عمليات الطلب من محفظة المتجر وإعادة ضبط الرصيد تلقائياً.${
                  orderToDelete.stockDeducted
                    ? `\n• سيتم رد الكميات المسحوبة (${(orderToDelete.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0)} قطعة) إلى المخزون الموحّد.`
                    : ''
                }\n• هذا الطلب تم تحويله من عرض السعر #${orderToDelete.quotationNumber} وسيعود العرض لحالة (معمد ومقبول).`
              : `هل أنت متأكد من حذف طلب العميل "${orderToDelete.customerName}" نهائياً من الأرشيف؟\n\n• سيتم مسح جميع عمليات الطلب من محفظة المتجر وإعادة ضبط الرصيد تلقائياً.${
                  orderToDelete.stockDeducted
                    ? `\n• سيتم رد الكميات المسحوبة (${(orderToDelete.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0)} قطعة) إلى المخزون الموحّد.`
                    : '\n• هذا الطلب لم يخصم من المخزون.'
                }`
          }
          onConfirm={handleDeleteOrder}
          onCancel={() => setOrderToDelete(null)}
          checkboxLabel={
            isOrderArchived(orderToDelete) && orderToDelete.orderType === "maintenance"
              ? "حذف طلب الصيانة المرتبط أيضاً"
              : undefined
          }
        />
      )}
      {orderForWaybill && orderForModal && (
        <WaybillModal
          order={orderForModal}
          onClose={() => setOrderForWaybill(null)}
          onSave={handleSaveWaybill}
        />
      )}

      {autoWhatsappData && (
        <AutoWhatsappModal
          order={autoWhatsappData.order}
          newStatus={autoWhatsappData.newStatus}
          onClose={() => setAutoWhatsappData(null)}
          settings={settings}
        />
      )}

      {pendingFlexShipConfirm && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl p-6 text-center animate-in zoom-in-95 duration-200 border border-slate-200 dark:border-slate-800"
            style={{ direction: "rtl" }}
          >
            <div className="w-16 h-16 bg-violet-50 dark:bg-violet-500/10 text-violet-600 dark:text-violet-400 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-violet-100 dark:border-violet-500/20">
              <Truck size={32} />
            </div>
            <h3 className="text-xl font-black text-slate-800 dark:text-white mb-2">
              تأكيد رسوم الفليكس شيب (Flex Ship)
            </h3>
            <p className="text-sm font-bold text-slate-500 dark:text-slate-400 mb-6">
              الطلب رقم{" "}
              <span className="text-slate-800 dark:text-slate-200 font-extrabold">
                #{pendingFlexShipConfirm.orderNumber}
              </span>{" "}
              لشركة الشحن ({pendingFlexShipConfirm.companyName}).
              <br />
              هل قام المستلم بدفع الرسوم الإضافية بقيمة{" "}
              <span className="text-violet-600 dark:text-violet-400 font-black">
                {pendingFlexShipConfirm.fee} ج.م
              </span>{" "}
              لرفضه استلام الشحنة؟
            </p>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                onClick={() => {
                  updateOrderStatus(
                    pendingFlexShipConfirm.orderId,
                    pendingFlexShipConfirm.newStatus,
                    true,
                  );
                  setPendingFlexShipConfirm(null);
                }}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-2xl transition-all shadow-md active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>نعم، تم الدفع والمستلم سدد الرسوم ✓</span>
              </button>
              <button
                onClick={() => {
                  updateOrderStatus(
                    pendingFlexShipConfirm.orderId,
                    pendingFlexShipConfirm.newStatus,
                    false,
                  );
                  setPendingFlexShipConfirm(null);
                }}
                className="w-full py-3 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/10 dark:hover:bg-rose-950/20 text-rose-600 dark:text-rose-400 font-extrabold rounded-2xl transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>لا، رفض الدفع (لم يتم التحصيل) ✗</span>
              </button>
              <button
                onClick={() => {
                  setPendingFlexShipConfirm(null);
                }}
                className="w-full py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-xs font-bold rounded-xl transition-all cursor-pointer"
              >
                <span>إلغاء التغيير والرجوع</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingInspectionConfirm && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-[32px] shadow-2xl p-8 text-center animate-in zoom-in duration-200 border border-slate-200 dark:border-slate-800"
            style={{ direction: "rtl" }}
          >
            <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-3xl flex items-center justify-center mx-auto mb-4 border border-emerald-100 dark:border-emerald-500/20 shadow-sm">
              <Coins size={32} />
            </div>
            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-2">
              تأكيد رسوم المعاينة
            </h3>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-6 font-sans leading-relaxed">
              الطلب رقم{" "}
              <span className="text-slate-800 dark:text-slate-200 font-extrabold">
                #{pendingInspectionConfirm.order.orderNumber}
              </span>
              .
              <br />
              هل قام العميل بدفع رسوم المعاينة بقيمة{" "}
              <span className="text-emerald-600 dark:text-emerald-400 font-black">
                {pendingInspectionConfirm.inspectionFee} ج.م
              </span>
              ؟
            </p>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                onClick={() => {
                  const updatedOrder = {
                    ...pendingInspectionConfirm.order,
                    paymentStatus: pendingInspectionConfirm.newPaymentStatus,
                    inspectionFeePaidByCustomer: true,
                  };
                  handleCollectAction(updatedOrder, true);
                  setPendingInspectionConfirm(null);
                }}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-2xl transition-all shadow-md active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer text-xs"
              >
                <span>✓ نعم، العميل سدد كامل رسوم المعاينة</span>
              </button>
              <button
                onClick={() => {
                  const updatedOrder = {
                    ...pendingInspectionConfirm.order,
                    paymentStatus: pendingInspectionConfirm.newPaymentStatus,
                    inspectionFeePaidByCustomer: false,
                  };
                  handleCollectAction(updatedOrder, false);
                  setPendingInspectionConfirm(null);
                }}
                className="w-full py-3 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/10 dark:hover:bg-rose-950/20 text-rose-600 dark:text-rose-400 font-extrabold rounded-2xl transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer text-xs"
              >
                <span>✗ لا، لم يسدد رسوم المعاينة بالزيادة</span>
              </button>
              <button
                onClick={() => {
                  setPendingInspectionConfirm(null);
                }}
                className="w-full py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-xs font-bold rounded-xl transition-all cursor-pointer"
              >
                <span>إلغاء الإجراء</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmation.isOpen && (
        <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-[32px] shadow-2xl p-8 text-center animate-in zoom-in duration-200 border border-slate-200 dark:border-slate-800">
            <div
              className={`w-20 h-20 rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-lg rotate-3 ${
                confirmation.type === "danger"
                  ? "bg-red-50 dark:bg-red-500/10 text-red-500"
                  : confirmation.type === "warning"
                    ? "bg-amber-50 dark:bg-amber-500/10 text-amber-500"
                    : "bg-indigo-50 dark:bg-indigo-500/10 text-indigo-500"
              }`}
            >
              <AlertTriangle size={40} />
            </div>
            <h3 className="text-2xl font-black text-slate-800 dark:text-white mb-3 tracking-tight">
              {confirmation.title}
            </h3>
            <p className="text-slate-500 dark:text-slate-400 mb-8 leading-relaxed font-medium">
              {confirmation.message}
            </p>
            <div className="flex flex-col gap-3">
              <button
                onClick={confirmation.onConfirm}
                className={`w-full py-4 text-white rounded-2xl font-black text-lg shadow-lg transition-all active:scale-[0.98] ${
                  confirmation.type === "danger"
                    ? "bg-red-600 hover:bg-red-700 shadow-red-500/20"
                    : confirmation.type === "warning"
                      ? "bg-amber-600 hover:bg-amber-700 shadow-amber-500/20"
                      : "bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/20"
                }`}
              >
                {confirmation.confirmText || "تأكيد"}
              </button>
              <button
                onClick={() =>
                  setConfirmation((prev) => ({ ...prev, isOpen: false }))
                }
                className="w-full py-4 text-slate-500 dark:text-slate-400 font-bold hover:bg-slate-100 dark:hover:bg-slate-800 rounded-2xl transition-all"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {showAuditLog && (
        <AuditLogModal
          order={showAuditLog}
          onClose={() => setShowAuditLog(null)}
        />
      )}

      {showAssignment && (
        <AssignmentModal
          order={showAssignment}
          employees={settings.employees || []}
          onClose={() => setShowAssignment(null)}
          onAssign={(empId, empName) => {
            updateOrderField(showAssignment.id, "assignedTo", empId);
            updateOrderField(showAssignment.id, "assignedToName", empName);
            setShowAssignment(null);
          }}
        />
      )}

      {/* Status Guide Modal for Employees */}
      {showStatusGuide && (
        <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-[2.5rem] shadow-2xl p-6 sm:p-8 text-right border border-slate-200 dark:border-slate-800 max-h-[85vh] overflow-y-auto no-scrollbar"
            style={{ direction: "rtl" }}
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 mb-6">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl">
                  <BookOpen size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-800 dark:text-white">
                    دليل حالات الطلبات وسير العمل
                  </h3>
                  <p className="text-xs text-slate-500">
                    شرح مبسط لدورة حياة الطلب من لحظة تسجيله حتى تحصيل المبلغ
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowStatusGuide(false)}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4 text-xs leading-relaxed">
              {[
                {
                  title: "1. قيد المراجعة والتجهيز 📦",
                  color: "amber",
                  desc: "المرحلة الأولى للطلب في المخزن. تشمل ثلاث حالات فرعية:",
                  points: [
                    "📞 في انتظار المكالمة: طلب جديد يحتاج اتصال هاتفي لتأكيد العنوان والجدية.",
                    "🔍 جاري المراجعة: تم التأكيد ومراجعة الأصناف والأسعار وبانتظار أمر التجهيز.",
                    "📦 قيد التنفيذ: يتم الآن جمع المنتجات وتغليفها وتجهيز البوليصة في المخزن.",
                  ],
                },
                {
                  title: "2. جاري الشحن والتوصيل 🚚",
                  color: "blue",
                  desc: "تم تسليم الشحنة لشركة الشحن أو مندوب التوصيل (تم الارسال). الشحنة الآن في الطريق للعميل وبانتظار التحديث النهائي.",
                  points: [],
                },
                {
                  title: "3. تم التوصيل والتحصيل ✅",
                  color: "emerald",
                  desc: "المرحلة الناجحة للطلب (تم التحصيل). استلم العميل الشحنة وتم توريد المبلغ النقدي للخزينة أو الكاشير.",
                  points: [],
                },
                {
                  title: "4. مرتجع وفشل التوصيل ↩️",
                  color: "rose",
                  desc: "الشحنات التي لم تكتمل بنجاح لأحد الأسباب التالية:",
                  points: [
                    "❌ فشل التوصيل: تعذر الوصول للعميل، الهاتف مغلق، أو تم تأجيل التسليم عدة مرات.",
                    "↩️ مرتجع: رفض العميل استلام الشحنة وعادت الفاتورة والأصناف إلى المخزن مرة أخرى.",
                  ],
                },
                {
                  title: "5. طلبات ملغاة ومؤرشفة 🗑️",
                  color: "slate",
                  desc: "طلبات تم إلغاؤها من قِبل العميل أو الإدارة قبل خروجها للشحن، أو طلبات قديمة تم نقلها للأرشيف لتخفيف زحام القائمة النشطة.",
                  points: [],
                },
              ].map((item, idx) => {
                const badgeBg = {
                  amber: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/40 text-amber-900 dark:text-amber-200",
                  blue: "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/40 text-blue-900 dark:text-blue-200",
                  emerald: "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/40 text-emerald-900 dark:text-emerald-200",
                  rose: "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/40 text-rose-900 dark:text-rose-200",
                  slate: "bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-300",
                }[item.color];

                return (
                  <div key={idx} className={`p-4 rounded-2xl border ${badgeBg} space-y-2`}>
                    <h4 className="font-black text-sm">{item.title}</h4>
                    <p className="font-bold opacity-90">{item.desc}</p>
                    {item.points.length > 0 && (
                      <ul className="list-disc list-inside space-y-1 pt-1 opacity-85 font-semibold">
                        {item.points.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => setShowStatusGuide(false)}
                className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-2xl text-xs transition-all shadow-lg shadow-indigo-500/20 active:scale-95"
              >
                فهمت الدليل، إغلاق <CheckCircle size={16} className="inline ml-1" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real Shipping Tracking Modal (Turbo / Bosta) */}
      {bostaTrackingNumber && (
        <BostaTrackingModal
          isOpen={!!bostaTrackingNumber}
          onClose={() => {
            setBostaTrackingNumber(null);
            setBostaTrackingOrder(null);
            setBostaModalInitialTab('tracking');
          }}
          initialTab={bostaModalInitialTab}
          trackingNumber={bostaTrackingNumber}
          orderNumber={bostaTrackingOrder ? String(bostaTrackingOrder.orderNumber || bostaTrackingOrder.id) : undefined}
          customerName={bostaTrackingOrder?.customerName}
          customerPhone={bostaTrackingOrder?.customerPhone}
          totalPrice={bostaTrackingOrder?.totalPrice}
          carrier={bostaTrackingOrder?.shippingCompany || (bostaTrackingOrder?.turboTrackingNumber ? 'تربو' : 'بوسطة')}
          turboApiKey={settings?.turboConfig?.apiToken || settings?.turboConfig?.authenticationKey}
          turboConfig={settings?.turboConfig}
          apiKey={settings?.bostaConfig?.apiKey}
          order={bostaTrackingOrder}
          bostaConfig={settings?.bostaConfig}
          isStaging={settings?.bostaConfig?.environment === 'staging'}
          storeName={settings?.storeName}
          onSyncOrderStatus={handleSyncShippingStatus}
          onPrintAwb={handlePrintShippingAwb}
          onCancelShipment={handleCancelShipping}
          onOrderUpdated={(updated) => {
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            setBostaTrackingOrder(updated);
          }}
        />
      )}
    </motion.div>
  );
};

const ShipmentTypeBadge: React.FC<{ type?: string; order?: Order }> = ({ type, order }) => {
  const isOrderPickAndChoose =
    order &&
    (order.shipmentType === "partial_delivery" ||
      isPickAndChooseDeliveryType(order.bostaDeliveryType) ||
      isPickAndChooseDeliveryType(order.shipmentType));
  const isOrderExchange =
    order &&
    !isOrderPickAndChoose &&
    (order.shipmentType === "exchange" ||
      order.orderType === "exchange" ||
      isExchangeDeliveryType(order.bostaDeliveryType) ||
      isExchangeDeliveryType(order.shipmentType));
  const isOrderCrp =
    order &&
    !isOrderPickAndChoose &&
    !isOrderExchange &&
    (order.shipmentType === "return" ||
      order.shipmentType === "maintenance_pickup" ||
      order.orderType === "maintenance" ||
      isCustomerReturnPickupType(order.bostaDeliveryType) ||
      isCustomerReturnPickupType(order.shipmentType));
  const isMaintenanceCrp =
    order &&
    (order.shipmentType === "maintenance_pickup" ||
      order.orderType === "maintenance" ||
      /صيانة|صيانه|maintenance/i.test(String(order.bostaDeliveryType || "")));
  const effectiveFromOrder = isOrderPickAndChoose
    ? "partial_delivery"
    : isOrderExchange
    ? "exchange"
    : isOrderCrp
    ? isMaintenanceCrp
      ? "maintenance_pickup"
      : "return"
    : order?.shipmentType;
  const rawType = type || effectiveFromOrder || "delivery";
  const t = isPickAndChooseDeliveryType(rawType)
    ? "partial_delivery"
    : isExchangeDeliveryType(rawType)
    ? "exchange"
    : isCustomerReturnPickupType(rawType)
    ? isMaintenanceCrp
      ? "maintenance_pickup"
      : "return"
    : rawType;
  switch (t) {
    case "partial_delivery":
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-sky-55/60 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-850 whitespace-nowrap">
          <Package size={12} />
          <span>توصيل جزئي</span>
          <span className="px-1 py-0.5 bg-cyan-400 dark:bg-cyan-500 text-white rounded-[4px] text-[8px] font-black leading-none animate-pulse">
            جديد
          </span>
        </span>
      );
    case "exchange":
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-indigo-55/60 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-205 dark:border-indigo-850 whitespace-nowrap">
          <ArrowRightLeft size={12} />
          <span>تبديل شحنات</span>
        </span>
      );
    case "return":
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-rose-55/60 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-205 dark:border-rose-850 whitespace-nowrap">
          <RefreshCcw size={12} />
          <span>استرجاع من العميل</span>
        </span>
      );
    case "cash_collection":
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-emerald-55/60 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-205 dark:border-emerald-850 whitespace-nowrap">
          <Coins size={12} />
          <span>تحصيل نقدي</span>
        </span>
      );
    case "maintenance_pickup":
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-orange-50 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800/50 whitespace-nowrap">
          <SettingsIcon size={12} />
          <span>سحب للصيانة</span>
        </span>
      );
    case "maintenance_return":
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-cyan-50 dark:bg-cyan-900/40 text-cyan-600 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-800/50 whitespace-nowrap">
          <Wand2 size={12} />
          <span>توصيل صيانة</span>
        </span>
      );
    case "delivery":
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-750 whitespace-nowrap">
          <Truck size={12} />
          <span>توصيل شحنة</span>
        </span>
      );
  }
};

const PosSourceBadge: React.FC<{ order: Order }> = ({ order }) => {
  if (order.channel !== "pos" && !order.shippingCompany?.startsWith("كاشير -"))
    return null;
  const storeName =
    order.shippingCompany?.replace("كاشير - ", "") || "بيع مباشر";
  const posName = order.shippingArea && order.shippingArea !== 'نقطة البيع' ? order.shippingArea : storeName;
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-900/40 whitespace-nowrap">
      <Building size={12} />
      <span>{posName}</span>
    </span>
  );
};

const OrderCard = ({
  order,
  isSelected,
  onSelect,
  onStatusChange,
  onPaymentChange,
  onEdit,
  onDelete,
  onToggleArchive,
  onPrintInvoice,
  onPrintLabel,
  onCollect,
  onStartExchange,
  onPostReturn,
  onShowSummary,
  onShowAudit,
  onShowAssignment,
  onSendWhatsAppAPI,
  whatsappLink,
  settings,
  storePrefix = "",
  customerHistory,
  onSendToBosta,
  onCancelBostaDelivery,
  onPrintBostaAwb,
  onTrackBosta,
  onEditBostaWaybill,
  onSyncBosta,
  isBostaLoading,
  onSendToConfirmIt,
  isConfirmItLoading,
  onSendToAkked,
  isAkkedLoading,
  isWhatsAppSent,
  isWaybillStatusUnlocked,
  canUnlockWaybillStatus,
  onToggleWaybillStatusUnlock,
}: {
  order: Order;
  isSelected: boolean;
  onSelect: () => void;
  onStatusChange: (status: OrderStatus) => void;
  onPaymentChange: (status: PaymentStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleArchive?: () => void;
  onPrintInvoice: () => void;
  onPrintLabel: () => void;
  onCollect: (inspectionPaid: boolean) => void;
  onStartExchange: () => void;
  onPostReturn: () => void;
  onShowSummary: () => void;
  onShowAudit: () => void;
  onShowAssignment: () => void;
  onSendWhatsAppAPI: (templateId: string) => void;
  whatsappLink: string;
  settings: Settings;
  storePrefix?: string;
  key?: any;
  customerHistory?: {
    isDuplicate: boolean;
    otherOrderNumber?: string;
    otherOrderId?: string;
    reason?: string;
    totalOrdersCount: number;
  };
  onSendToBosta?: () => void;
  onCancelBostaDelivery?: () => void;
  onPrintBostaAwb?: (awbType?: 'A4' | 'A6') => void;
  onTrackBosta?: () => void;
  onEditBostaWaybill?: () => void;
  onSyncBosta?: () => void;
  isBostaLoading?: boolean;
  onSendToConfirmIt?: () => void;
  isConfirmItLoading?: boolean;
  onSendToAkked?: () => void;
  isAkkedLoading?: boolean;
  isWhatsAppSent?: boolean;
  isWaybillStatusUnlocked?: boolean;
  canUnlockWaybillStatus?: boolean;
  onToggleWaybillStatusUnlock?: () => void;
}) => {
  const navigate = useNavigate();

  const activeConfirmProvider = getConfirmationProvider(settings);
  const confirmItRemoteStatus = normalizeConfirmItStatus(order.confirmItSync?.remoteStatus);
  const akkedRemoteStatus = normalizeAkkedRemoteStatus(order.akkedSync?.remoteStatus);
  const showConfirmBadge = shouldShowConfirmationBadge(order);
  const allowSendConfirmation = canSendOrderConfirmation(order);
  const carrierActions = getOrderCarrierActions(order);
  const isConfirmed = showConfirmBadge && (order.status === 'مؤكد' || (order.status === 'قيد_التنفيذ' && !allowSendConfirmation) || confirmItRemoteStatus === 'confirmed' || akkedRemoteStatus === 'confirmed');
  const isCancelled = showConfirmBadge && (confirmItRemoteStatus === 'cancelled' || akkedRemoteStatus === 'cancelled');
  const isConfirmItWaiting = allowSendConfirmation && activeConfirmProvider === 'Confirm It' && ['sent', 'already_exists'].includes(String(order.confirmItSync?.status || '')) && !['confirmed', 'cancelled', 'unreachable'].includes(confirmItRemoteStatus);
  const isAkkedWaiting = allowSendConfirmation && activeConfirmProvider === 'Akked' && order.akkedSync?.status === 'sent' && !['confirmed', 'cancelled'].includes(akkedRemoteStatus);
  const isWaiting = allowSendConfirmation && (activeConfirmProvider === 'Confirm It'
    ? isConfirmItWaiting
    : activeConfirmProvider === 'Akked'
    ? isAkkedWaiting
    : Boolean(isWhatsAppSent || (order.notes && order.notes.includes('[واتساب] تم إرسال رسالة تأكيد'))));

  const statusInfo = ORDER_STATUS_METADATA[order.status] || {
    label: order.status,
    color: "bg-slate-500",
    icon: "Package",
  };
  const StatusIcon =
    {
      PhoneForwarded,
      FileSearch,
      Package,
      Truck,
      CheckCircle,
      Coins,
      RefreshCcw,
      XCircle,
      Archive,
    }[statusInfo.icon as string] || Package;
  const safeProductPrice = Number(order.productPrice) || 0;
  const safeShippingFee = Number(order.shippingFee) || 0;
  const safeTax = Number(order.tax) || 0;
  const safeDiscount = Number(order.discount) || 0;
  const safeAdvance = Number(order.advancePayment) || 0;

  const compFees = settings.companySpecificFees?.[order.shippingCompany];
  const useCustom = compFees?.useCustomFees ?? false;
  const isPosOrder =
    order.channel === "pos" || order.shippingCompany === "كاشير - بيع مباشر";
  const insuranceRate = useCustom
    ? (compFees?.insuranceFeePercent ?? 0)
    : settings.enableInsurance
      ? settings.insuranceFeePercent
      : 0;
  const insuranceFee = isPosOrder
    ? 0
    : (order.isInsured ?? true)
      ? calculateInsuranceFee(order, insuranceRate, settings)
      : 0;
  const isBostaSheetImport = order.platform === "bosta_sheet_import";
  const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);
  const inspectionFeeAmount =
    !isPosOrder && (order.includeInspectionFee ?? !isAllInclusiveSheet)
      ? useCustom
        ? (compFees?.inspectionFee ?? 0)
        : settings.enableInspection
          ? settings.inspectionFee
          : 0
      : 0;
  const inspectionFee = (order.inspectionFeePaidByCustomer !== false && order.includeInspectionFee !== false) ? inspectionFeeAmount : 0;
  const bostaVatFee = isPosOrder
    ? 0
    : calculateBostaVat(order, insuranceFee, settings);

  const safeCredit = Number(order.creditAmount) || 0;
  const safeReturnCash =
    order.returnCashToCustomer && order.cashToReturnAmount
      ? Number(order.cashToReturnAmount)
      : 0;
  const orderTotalValue = Math.max(0, Math.round(safeProductPrice + safeShippingFee + safeTax + inspectionFee - safeDiscount));
  const computedTotal = Math.max(
    0,
    Math.round(
      orderTotalValue -
        safeAdvance -
        safeCredit -
        safeReturnCash,
    ),
  );
  const totalAmount =
    order.totalAmountOverride !== undefined &&
    order.totalAmountOverride !== null
      ? Math.max(0, Math.round(Number(order.totalAmountOverride)))
      : computedTotal;
  const displayTotal =
    isBostaSheetImport && order.totalPrice != null
      ? Math.max(0, Number(order.totalPrice))
      : order.source === "synced" && order.totalPrice != null
        ? Number(order.totalPrice) + inspectionFee
        : totalAmount;

  const standardInspectionFee = (order.includeInspectionFee !== false) ? inspectionFeeAmount : 0;
  const standardRequiredTotal = Math.max(
    0,
    Math.round(
      safeProductPrice +
        safeShippingFee +
        safeTax +
        standardInspectionFee -
        safeDiscount -
        safeAdvance -
        safeCredit -
        safeReturnCash,
    ),
  );

  const negativeCarrierSettlement: number | null = (() => {
    if (isPosOrder || displayTotal !== 0) return null;
    const isCarrierSettled =
      order.collectionProcessed ||
      order.shippingAndInsuranceDeducted ||
      [
        "تم_التحصيل",
        "تم_التوصيل",
        "تم_توصيلها",
        "مدفوعة",
        "تم_الاستبدال",
        "مرتجع",
        "فشل_التوصيل",
      ].includes(order.status);
    if (!isCarrierSettled) return null;
    if (order.codPayoutNetReceived != null && Number(order.codPayoutNetReceived) < 0) {
      return Math.round(Number(order.codPayoutNetReceived) * 100) / 100;
    }
    const noteText = `${order.internalNotes || ""} ${order.notes || ""}`;
    const matchActual =
      noteText.match(/شحن بوسطة الفعلي:\s*([\d.,]+)/) ||
      noteText.match(/تكلفة بوسطة\s*([\d.,]+)/);
    if (matchActual && matchActual[1]) {
      const parsed = parseFloat(matchActual[1].replace(/,/g, ""));
      if (Number.isFinite(parsed) && parsed > 0) {
        return -Math.round(parsed * 100) / 100;
      }
    }
    if (isAllInclusiveSheet && order.codPayoutDiff != null && Number(order.shippingFee) > 0) {
      const reconstructed = Math.round((Number(order.shippingFee) - Number(order.codPayoutDiff)) * 100) / 100;
      if (reconstructed > 0) return -reconstructed;
    }
    const totalCarrierCharge = Math.round((safeShippingFee + insuranceFee + bostaVatFee) * 100) / 100;
    return totalCarrierCharge > 0 ? -totalCarrierCharge : null;
  })();

  return (
    <motion.div
      variants={itemVariants}
      className={`bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-[2.5rem] border-2 transition-all relative group shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)] hover:shadow-xl ${
        isSelected
          ? "border-indigo-600 ring-4 ring-indigo-500/10 shadow-indigo-500/20"
          : "border-slate-200 dark:border-slate-800 shadow-slate-200/10 dark:shadow-none hover:border-indigo-300 dark:hover:border-indigo-500/30"
      }`}
    >
      <div
        className={`absolute inset-0 bg-gradient-to-br from-transparent to-indigo-50/50 dark:to-indigo-500/5 rounded-[2.5rem] pointer-events-none transition-opacity ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
      />

      {/* Selection Hub */}
      <div className="absolute top-6 right-6 flex items-center gap-3 z-10">
        <button
          onClick={(e) => {
            e.stopPropagation();
            onShowAudit();
          }}
          className="p-2 sm:p-2.5 bg-white dark:bg-slate-800 rounded-xl text-slate-400 hover:text-indigo-600 border border-slate-200 dark:border-slate-700 shadow-sm transition-all opacity-100 sm:opacity-0 group-hover:opacity-100 active:scale-95"
          title="سجل النشاط"
        >
          <Shield size={16} />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          className={`w-7 h-7 sm:w-6 sm:h-6 rounded-xl border-[2.5px] transition-all flex items-center justify-center ${
            isSelected
              ? "bg-indigo-600 border-indigo-600 shadow-md shadow-indigo-500/20"
              : "bg-white/80 dark:bg-slate-800/80 border-slate-300 dark:border-slate-600 group-hover:border-indigo-400 backdrop-blur-sm"
          }`}
        >
          {isSelected && <Check size={14} className="text-white" />}
        </button>
      </div>

      {/* Card Header & Status */}
      <div className="flex items-start justify-between mb-8">
        <div className="flex items-center gap-4">
          <div className="relative">
            <div
              className={`w-16 h-16 rounded-2xl ${statusInfo.color} flex items-center justify-center text-white shadow-lg group-hover:scale-105 transition-transform duration-500`}
            >
              <StatusIcon size={32} />
            </div>
            {order.platform && order.platform !== "system" && (
              <div className="absolute -bottom-2 -right-2 bg-white dark:bg-slate-800 p-1 rounded-full shadow-md border border-slate-200 dark:border-slate-700">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-white uppercase ${
                    order.platform === "wuilt"
                      ? "bg-black"
                      : order.platform === "salla"
                        ? "bg-[#004d5a]"
                        : order.platform === "shopify"
                          ? "bg-[#95bf47]"
                          : "bg-indigo-600"
                  }`}
                >
                  {order.platform.substring(0, 1)}
                </div>
              </div>
            )}
          </div>
          <div className="text-right">
            <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter leading-none mb-1">
              #{order.orderNumber}
            </h3>
            <div className="flex items-center gap-2 flex-row-reverse">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                {new Date(order.date).toLocaleDateString("ar-EG", {
                  day: "numeric",
                  month: "short",
                })}
              </span>
              <span className="w-1 h-1 bg-slate-200 rounded-full"></span>
              <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400">
                {order.shippingCompany}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Status & Shipment Type Badges */}
      <div className="flex flex-wrap items-center gap-3 mb-8">
        <div
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl ${statusInfo.color} text-white text-[10px] font-black uppercase tracking-[0.2em] shadow-md`}
          title={
            isSheetReconciledOrder(order)
              ? "الحالة مقفولة — هذا الأوردر معتمد آلياً من شركة الشحن ولا يمكن تعديل حالته يدوياً"
              : isCarrierWaybillStatusLocked(order) && !isWaybillStatusUnlocked
                ? "الحالة مقفولة تلقائياً بعد خروج بوليصة الشحن — تتحدث آلياً من شركة الشحن"
                : undefined
          }
        >
          <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></div>
          <span>{statusInfo.label}</span>
          {(isSheetReconciledOrder(order) || (isCarrierWaybillStatusLocked(order) && !isWaybillStatusUnlocked)) && (
            <Lock size={11} className="opacity-90 shrink-0" />
          )}
        </div>
        {!isSheetReconciledOrder(order) && isCarrierWaybillStatusLocked(order) && canUnlockWaybillStatus && onToggleWaybillStatusUnlock && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWaybillStatusUnlock();
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[10px] font-black border transition-all cursor-pointer ${
              isWaybillStatusUnlocked
                ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
            }`}
            title={
              isWaybillStatusUnlocked
                ? "إعادة قفل الحالة وربطها التلقائي بشركة الشحن"
                : "فك قفل البوليصة للتعديل اليدوي (صلاحية مدير فقط)"
            }
          >
            {isWaybillStatusUnlocked ? <Lock size={11} /> : <Unlock size={11} />}
            <span>{isWaybillStatusUnlocked ? "قفل البوليصة" : "فك القفل (للمدير)"}</span>
          </button>
        )}
        {order.compensationStatus === 'compensated' && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-indigo-50/60 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-850 whitespace-nowrap shadow-sm">
            <CheckCircle2 size={12} />
            <span>معوّض ({order.compensationAmount} ج.م) {order.compensationCourierName ? `من ${order.compensationCourierName}` : ''}</span>
          </div>
        )}
        {order.channel !== "pos" &&
          !order.shippingCompany?.startsWith("كاشير -") && (
            <ShipmentTypeBadge order={order} />
          )}
        <PosSourceBadge order={order} />
        {isSheetImportedOrder(order) && (
          <div
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800 whitespace-nowrap shadow-sm"
            title="طلب مستورد مباشرة من شيت شركة الشحن للتسوية"
          >
            <FileSpreadsheet size={12} />
            <span>مستورد من الشيت</span>
          </div>
        )}
        {showConfirmBadge && activeConfirmProvider && (() => {
          const confirmStatus = getConfirmationStatusMeta(order, settings);
          const ConfirmIcon = confirmStatus.key === 'confirmed'
            ? CheckCircle2
            : confirmStatus.key === 'cancelled'
            ? XCircle
            : confirmStatus.key === 'help' || confirmStatus.key === 'failed'
            ? AlertTriangle
            : Clock;
          return (
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black border whitespace-nowrap ${confirmStatus.className}`}
                title={confirmStatus.title}
              >
                <ConfirmIcon size={12} className={confirmStatus.key === 'help' ? 'animate-pulse' : ''} />
                <span>{confirmStatus.provider}: {confirmStatus.label}</span>
              </div>
              {confirmStatus.key === 'cancelled' && confirmStatus.reason && (
                <div
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70 max-w-full"
                  title={confirmStatus.reason}
                >
                  <span className="font-black shrink-0">السبب:</span>
                  <span className="truncate max-w-[200px]">{confirmStatus.reason}</span>
                </div>
              )}
              {confirmStatus.key !== 'help' && confirmStatus.provider === 'Confirm It' && order.confirmItSync?.helpRequested && (
                <div
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700 whitespace-nowrap"
                  title={order.confirmItSync.helpMessage || 'طلب العميل مساعدة على واتساب عبر Confirm It'}
                >
                  <AlertTriangle size={11} />
                  <span>طلب مساعدة</span>
                </div>
              )}
            </div>
          );
        })()}
        {(() => {
          const rawReason = String(order.cancellationReason || order.confirmItSync?.cancellationReason || '').trim();
          const hasStandaloneReason =
            order.status === 'ملغي' &&
            rawReason &&
            !isGenericConfirmItCancellationReason(rawReason) &&
            !(showConfirmBadge && activeConfirmProvider);
          if (!hasStandaloneReason) return null;
          return (
            <div
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70 max-w-full"
              title={rawReason}
            >
              <span className="font-black shrink-0">سبب الإلغاء:</span>
              <span className="truncate max-w-[220px]">{rawReason}</span>
            </div>
          );
        })()}
        {(() => {
          const hasOtpConfirmed = Boolean((order as any).bostaIsConfirmedDelivery);
          const codDiffNum = (order as any).bostaWebhookCodDiff !== undefined ? Number((order as any).bostaWebhookCodDiff) : NaN;
          const hasCodDiff = Number.isFinite(codDiffNum) && Math.abs(codDiffNum) >= 1;
          if (!hasOtpConfirmed && !hasCodDiff) return null;
          return (
            <div className="flex flex-wrap items-center justify-end gap-1.5 mt-1">
              {hasOtpConfirmed && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                  <ShieldCheck size={11} />
                  <span>تسليم مؤكد OTP</span>
                </span>
              )}
              {hasCodDiff && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[10px] font-black"
                  title={`المُحصّل في بوسطة: ${(order as any).bostaWebhookCollectedCod ?? 0} ج.م`}
                >
                  <ShieldAlert size={11} />
                  <span>فرق COD: {codDiffNum > 0 ? `+${codDiffNum}` : codDiffNum} ج.م</span>
                </span>
              )}
            </div>
          );
        })()}
        {(() => {
          const exceptionAlert = getOrderCarrierExceptionAlert(order);
          if (!exceptionAlert.hasAlert) return null;
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTrackBosta?.();
              }}
              className={`w-full text-right mt-1 p-3 rounded-2xl border text-[11px] font-black transition-all flex flex-col gap-1 ${
                exceptionAlert.isUrgentBeforeReturn
                  ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
              }`}
              title="اضغط لفتح التتبع المباشر ومتابعة العميل أو تعديل البوليصة الحية"
            >
              {exceptionAlert.isUrgentBeforeReturn && (
                <div className="flex items-center justify-between gap-2 text-rose-600 dark:text-rose-400">
                  <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-black">
                    إنذار قبل المرتجع ({exceptionAlert.attemptsCount}/{exceptionAlert.maxAttempts})
                  </span>
                  <span className="text-[10px] font-black">تواصل مع العميل قبل المحاولة الثالثة!</span>
                </div>
              )}
              {(exceptionAlert.reasonText || exceptionAlert.exceptionCategoryLabel) && (
                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                  {exceptionAlert.exceptionCategoryLabel && (
                    <span className="px-1.5 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/60 border border-current/20 text-[9px] font-black">
                      {exceptionAlert.exceptionCategoryLabel}
                      {exceptionAlert.exceptionCode != null ? ` #${exceptionAlert.exceptionCode}` : ''}
                    </span>
                  )}
                  <span className="truncate">
                    سبب التعثر/التأجيل: {exceptionAlert.reasonText || exceptionAlert.exceptionCategoryLabel}
                  </span>
                  <AlertTriangle size={13} className="shrink-0" />
                </div>
              )}
              {exceptionAlert.promiseDateText && (
                <div className="flex items-center justify-end gap-1.5 text-indigo-700 dark:text-indigo-300 text-[10px]">
                  <span>المحاولة القادمة: {exceptionAlert.promiseDateText}</span>
                  <Clock size={12} className="shrink-0" />
                </div>
              )}
            </button>
          );
        })()}
      </div>

      {/* Profile Section */}
      <div className="space-y-6 mb-8">
        <div className="flex items-center gap-4 flex-row-reverse">
          <div className="w-10 h-10 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-400 group-hover:text-indigo-600 transition-colors">
            <UserIcon size={20} />
          </div>
          <div className="text-right flex-1">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">
              العميل
            </p>
            <h4 className="text-sm font-black text-slate-800 dark:text-white flex items-center justify-end gap-1.5 flex-wrap">
              {getCustomerDisplayName(order.customerName)}
            </h4>
            {customerHistory?.isDuplicate && (
              <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-900/30 animate-pulse">
                <AlertTriangle size={9} />
                <span>طلب مكرر! (#{customerHistory.otherOrderNumber})</span>
              </div>
            )}
            {!customerHistory?.isDuplicate && customerHistory && customerHistory.totalOrdersCount > 1 && (
              <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border border-purple-100/50 dark:border-purple-900/30">
                <RefreshCcw size={9} className="animate-spin-slow" />
                <span>عميل مكرر ({customerHistory.totalOrdersCount})</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-4 flex-row-reverse">
          <div className="w-10 h-10 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-400">
            <MapPin size={20} />
          </div>
          <div className="text-right flex-1">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">
              العنوان
            </p>
            <h4 className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
              {order.governorate} - {order.shippingArea}
            </h4>
          </div>
        </div>

        <div className="flex items-center gap-4 flex-row-reverse">
          <div className="w-10 h-10 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-400">
            <Phone size={20} />
          </div>
          <div className="text-right flex-1">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">
              اتصال
            </p>
            <div className="flex items-center gap-2 justify-end">
              {allowSendConfirmation && activeConfirmProvider === 'WhatsApp API' && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSendWhatsAppAPI('confirm');
                  }}
                  className="p-2 bg-emerald-600 text-white rounded-xl hover:scale-110 transition-transform shadow-md shadow-emerald-600/20"
                  title="تأكيد الطلب آلياً (WhatsApp API)"
                >
                  <CheckCircle2 size={16} />
                </button>
              )}
              {allowSendConfirmation && activeConfirmProvider === 'Confirm It' && onSendToConfirmIt && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isConfirmItLoading) onSendToConfirmIt();
                  }}
                  disabled={isConfirmItLoading}
                  className="p-2 bg-emerald-600 text-white rounded-xl hover:scale-110 transition-transform shadow-md shadow-emerald-600/20 disabled:opacity-50"
                  title={isConfirmItWaiting ? "بانتظار رد العميل عبر Confirm It" : "إرسال تأكيد الطلب عبر Confirm It"}
                >
                  {isConfirmItLoading ? <Loader2 size={16} className="animate-spin" /> : isConfirmItWaiting ? <Clock size={16} /> : <CheckCircle2 size={16} />}
                </button>
              )}
              {allowSendConfirmation && activeConfirmProvider === 'Akked' && onSendToAkked && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isAkkedLoading) onSendToAkked();
                  }}
                  disabled={isAkkedLoading}
                  className="p-2 bg-emerald-600 text-white rounded-xl hover:scale-110 transition-transform shadow-md shadow-emerald-600/20 disabled:opacity-50"
                  title={isAkkedWaiting ? "بانتظار رد العميل عبر أكد (Akked)" : "إرسال تأكيد الطلب عبر أكد (Akked)"}
                >
                  {isAkkedLoading ? <Loader2 size={16} className="animate-spin" /> : isAkkedWaiting ? <Clock size={16} /> : <CheckCircle2 size={16} />}
                </button>
              )}
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-xl hover:scale-110 transition-transform"
                title="فتح محادثة واتساب يدوية"
              >
                <MessageCircle size={16} />
              </a>
              <h4 className="text-sm font-black text-slate-800 dark:text-white tabular-nums">
                {order.customerPhone}
              </h4>
            </div>
          </div>
        </div>
      </div>

      {/* Order Items Micro-view */}
      <div className="p-5 bg-slate-50 dark:bg-slate-800/50 rounded-3xl border border-slate-200 dark:border-slate-800/50 mb-8">
        <div className="flex items-center justify-between flex-row-reverse mb-4">
          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
            محتويات الطلب
          </span>
          <span className="px-2 py-0.5 bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[9px] font-black">
            {(order.items || []).length} قطع
          </span>
        </div>
        <div className="space-y-3">
          {(order.items || []).slice(0, 2).map((item, idx) => {
            const product = settings.products.find(
              (p) =>
                p.id === item.productId ||
                p.variants?.some((v) => v.id === item.productId),
            );
            return (
              <div
                key={idx}
                className="flex gap-3 items-center flex-row-reverse"
              >
                <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 p-1 flex-shrink-0 shadow-sm">
                  {product?.thumbnail ? (
                    <img
                      src={product.thumbnail}
                      className="w-full h-full object-cover rounded-lg"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <Package size={16} className="m-auto text-slate-300" />
                  )}
                </div>
                <div className="text-right min-w-0 flex-1">
                  <p className="text-slate-800 dark:text-slate-200 font-black text-[11px] truncate leading-tight">
                    {item.name}
                  </p>
                  <p className="text-[10px] text-slate-400 font-bold">
                    {item.variantDescription || "وحدة قياسية"}{" "}
                    <span className="text-slate-700 dark:text-slate-300">
                      × {item.quantity}
                    </span>
                  </p>
                </div>
              </div>
            );
          })}
          {(order.items || []).length > 2 && (
            <button
              onClick={onShowSummary}
              className="w-full text-center py-2 bg-white dark:bg-slate-800/50 rounded-xl text-[10px] font-black text-indigo-600 dark:text-indigo-400 hover:bg-slate-100 transition-all"
            >
              + {(order.items || []).length - 2} منتجات أخرى
            </button>
          )}
        </div>
      </div>

      {/* Financial Statement */}
      <div className="flex items-center justify-between flex-row-reverse mb-8 group/total">
        <div className="text-right">
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
            {negativeCarrierSettlement !== null ? "صافي تحصيل شركة الشحن" : "المبلغ الإجمالي"}
          </p>
          <div className="flex flex-col items-end gap-1 text-right">
            <div className="flex items-baseline gap-1 justify-end">
              <span className={`text-xs font-black ${negativeCarrierSettlement !== null ? "text-rose-600 dark:text-rose-400" : "text-indigo-600"}`}>ج.م</span>
              <h4
                dir="ltr"
                className={`text-3xl font-black tabular-nums group-hover/total:scale-105 transition-transform origin-right ${
                  negativeCarrierSettlement !== null
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-slate-900 dark:text-white"
                }`}
              >
                {(negativeCarrierSettlement !== null ? negativeCarrierSettlement : displayTotal).toLocaleString("en-US", {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 2,
                })}
              </h4>
            </div>
            {negativeCarrierSettlement !== null ? (
              <div className="flex flex-col items-end gap-1 text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-medium bg-rose-50/70 dark:bg-rose-950/25 p-2 rounded-xl border border-rose-200/70 dark:border-rose-900/50">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-[10px]">تحصيل العميل (COD):</span>
                  <span className="font-black text-slate-700 dark:text-slate-200 tabular-nums">0 ج.م</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-[10px]">خصم شركة الشحن:</span>
                  <span dir="ltr" className="font-black text-rose-600 dark:text-rose-400 tabular-nums">
                    {negativeCarrierSettlement.toLocaleString("en-US", {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })} ج.م
                  </span>
                </div>
                {safeProductPrice > 0 && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[10px]">قيمة المنتج:</span>
                    <span className="font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {safeProductPrice.toLocaleString("en-US", {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })} ج.م
                    </span>
                  </div>
                )}
              </div>
            ) : (
              displayTotal !== standardRequiredTotal && (
                <div className="flex flex-col items-end gap-1 text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-medium bg-slate-50 dark:bg-slate-800/40 p-2 rounded-xl border border-slate-200/50 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[10px]">المطلوب تحصيله:</span>
                    <span className="font-black text-indigo-600 dark:text-indigo-400">
                      {standardRequiredTotal.toLocaleString(undefined, {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })} ج.م
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[10px]">المحصل فعلياً:</span>
                    <span className="font-black text-slate-700 dark:text-slate-300">
                      {displayTotal.toLocaleString(undefined, {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })} ج.م
                    </span>
                  </div>
                </div>
              )
            )}
          </div>
          {(order.advancePayment || 0) > 0 && (
            <div className="text-[10px] font-bold mt-1 text-right space-y-1">
              <div className="flex items-center gap-1 justify-end">
                {isPosOrder && displayTotal === 0 ? (
                  <span className="text-indigo-600 bg-indigo-50 dark:bg-indigo-950/30 px-2 py-1 rounded-lg border border-indigo-100 dark:border-indigo-900/30 flex items-center gap-1.5">
                    <Coins size={12} />
                    مدفوع بالكامل (كاشير): {order.advancePayment} ج.م
                  </span>
                ) : (
                  <span className="text-teal-600 bg-teal-50 dark:bg-teal-950/30 px-2 py-1 rounded-lg border border-teal-100 dark:border-teal-900/30 flex items-center gap-1.5">
                    <WalletIcon size={12} />
                    عربون مقدم: {order.advancePayment} ج.م
                  </span>
                )}
                <div className="w-1 h-1 bg-slate-300 rounded-full" />
                <span className="text-indigo-600 bg-indigo-50 dark:bg-indigo-900/20 px-2 py-1 rounded-lg text-[9px] font-black flex items-center gap-1">
                  👤 {isPosOrder && displayTotal === 0 ? (order.cashHolderId === 'wallet' ? "جهة الإيداع:" : "المحصل:") : "العهدة:"} {resolveCashHolderName(order, settings)}
                </span>
              </div>
              {order.advancePaymentRecipientPhone && (
                <p className="text-[9px] text-slate-500 pr-2">
                  المستلم: {order.advancePaymentRecipientPhone}
                </p>
              )}
              {order.advancePaymentSenderDetails && (
                <p className="text-[9px] text-slate-400 font-medium bg-slate-50 dark:bg-slate-800/50 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-800 inline-block">
                  المحول: {order.advancePaymentSenderDetails}
                </p>
              )}
            </div>
          )}
          {isPosOrder && (order.advancePayment || 0) === 0 && (
            <div className="flex items-center gap-1 justify-end mt-1">
              <span className="text-[10px] font-bold text-slate-500 italic">
                {order.paymentStatus === 'بانتظار الدفع' ? 'بانتظار التحصيل' : 'مدفوع'}
              </span>
              <div className="w-1 h-1 bg-slate-300 rounded-full" />
              <span className="text-indigo-600 bg-indigo-50 dark:bg-indigo-900/20 px-1.5 py-0.5 rounded-md text-[9px] font-black">
                👤 {resolveCashHolderName(order, settings)}
              </span>
            </div>
          )}
          {!isPosOrder && displayTotal > 0 && (
            <div className="text-[9px] font-black text-amber-600 mt-1 text-right flex items-center justify-end gap-1">
              <span>المتبقي عند الاستلام: {displayTotal.toLocaleString()} ج.م</span>
              <Truck size={10} />
            </div>
          )}
        </div>
        <div className="p-4 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 rounded-2xl">
          <Receipt size={24} />
        </div>
      </div>

      {/* Card Actions Overlay */}
      <div className="flex items-center gap-3 opacity-0 group-hover:opacity-100 transition-all translate-y-2 group-hover:translate-y-0 duration-300">
        {allowSendConfirmation && activeConfirmProvider === 'WhatsApp API' && (
          <button
            onClick={() => {
              if (!isWaiting) onSendWhatsAppAPI('confirm');
            }}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-white rounded-2xl text-xs font-black transition-all shadow-lg ${
              isWaiting
                ? "bg-slate-300 text-slate-500 cursor-not-allowed shadow-none dark:bg-slate-700"
                : "bg-emerald-600 hover:bg-emerald-700 hover:scale-[1.02] active:scale-[0.98] shadow-emerald-600/20"
            }`}
            title={isWaiting ? "بانتظار رد العميل ⏳" : "تأكيد الطلب آلياً (WhatsApp API)"}
          >
            {isWaiting ? "بانتظار الرد" : "تأكيد"} {isWaiting ? <Clock size={14} /> : <MessageSquare size={14} />}
          </button>
        )}
        {allowSendConfirmation && activeConfirmProvider === 'Confirm It' && onSendToConfirmIt && (
          <button
            onClick={() => {
              if (!isConfirmItLoading) onSendToConfirmIt();
            }}
            disabled={isConfirmItLoading}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-white rounded-2xl text-xs font-black transition-all shadow-lg disabled:opacity-60 ${
              isConfirmItWaiting
                ? "bg-sky-600 hover:bg-sky-700 shadow-sky-600/20"
                : "bg-emerald-600 hover:bg-emerald-700 hover:scale-[1.02] active:scale-[0.98] shadow-emerald-600/20"
            }`}
            title={isConfirmItWaiting ? "بانتظار رد العميل عبر Confirm It ⏳" : "إرسال تأكيد الطلب عبر Confirm It"}
          >
            {isConfirmItLoading ? "جاري الإرسال" : isConfirmItWaiting ? "بانتظار التأكيد" : "تأكيد (Confirm It)"}{" "}
            {isConfirmItLoading ? <Loader2 size={14} className="animate-spin" /> : isConfirmItWaiting ? <Clock size={14} /> : <CheckCircle2 size={14} />}
          </button>
        )}
        {allowSendConfirmation && activeConfirmProvider === 'Akked' && onSendToAkked && (
          <button
            onClick={() => {
              if (!isAkkedLoading) onSendToAkked();
            }}
            disabled={isAkkedLoading}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-white rounded-2xl text-xs font-black transition-all shadow-lg disabled:opacity-60 ${
              isAkkedWaiting
                ? "bg-sky-600 hover:bg-sky-700 shadow-sky-600/20"
                : "bg-emerald-600 hover:bg-emerald-700 hover:scale-[1.02] active:scale-[0.98] shadow-emerald-600/20"
            }`}
            title={isAkkedWaiting ? "بانتظار رد العميل عبر أكد ⏳" : "إرسال تأكيد الطلب عبر أكد (Akked)"}
          >
            {isAkkedLoading ? "جاري الإرسال" : isAkkedWaiting ? "بانتظار التأكيد" : "تأكيد (أكد)"}{" "}
            {isAkkedLoading ? <Loader2 size={14} className="animate-spin" /> : isAkkedWaiting ? <Clock size={14} /> : <CheckCircle2 size={14} />}
          </button>
        )}
        {isConfirmed && (
          <div className="flex-1 flex items-center justify-center gap-2 py-3 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-2xl text-xs font-black" title="تم التأكيد ✅">
            تم التأكيد <CheckCircle2 size={14} />
          </div>
        )}
        {isCancelled && (
          <div className="flex-1 flex items-center justify-center gap-2 py-3 bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 rounded-2xl text-xs font-black" title="ملغي عبر التأكيد ❌">
            ملغي <XCircle size={14} />
          </div>
        )}
        <button
          onClick={onEdit}
          className="flex-1 flex items-center justify-center gap-2 py-3 bg-slate-900 dark:bg-black text-white rounded-2xl text-xs font-black hover:scale-[1.02] active:scale-[0.98] transition-all"
        >
          تعديل <Edit3 size={14} />
        </button>
        <button
          onClick={onPrintInvoice}
          className="flex-1 flex items-center justify-center gap-2 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-2xl text-xs font-black hover:bg-slate-50 dark:hover:bg-slate-700 transition-all shadow-sm"
        >
          فاتورة <Printer size={14} />
        </button>

        <div className="relative group/more-card">
          <button className="p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-400 hover:text-indigo-600 transition-all shadow-sm">
            <MoreVertical size={18} />
          </button>
          <div className="absolute bottom-full left-0 mb-3 w-52 bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl border border-slate-200 dark:border-slate-800 p-2 hidden group-hover/more-card:block z-20">
            {carrierActions.canPrintShippingWaybill && (
              <button
                onClick={() => {
                  if (
                    order.source === "synced" &&
                    order.waybillNumber?.startsWith("http")
                  ) {
                    window.open(order.waybillNumber, "_blank");
                  } else {
                    onPrintLabel();
                  }
                }}
                className="w-full text-right px-4 py-3 text-xs font-black text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-2xl flex items-center justify-end gap-3 transition-colors"
              >
                بوليصة شحن <LayoutList size={16} />{" "}
                {order.source === "synced" &&
                  order.waybillNumber?.startsWith("http") && (
                    <ExternalLink size={12} className="text-blue-500 mr-auto" />
                  )}
              </button>
            )}
            {carrierActions.canStartExchangeOrReturn && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onStartExchange();
                }}
                className="w-full text-right px-4 py-3 text-xs font-black text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-2xl flex items-center justify-end gap-3 transition-colors"
              >
                إنشاء بوليصة استبدال <RefreshCcw size={16} />
              </button>
            )}
            <button
              onClick={onShowAudit}
              className="w-full text-right px-4 py-3 text-xs font-black text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-2xl flex items-center justify-end gap-3 transition-colors"
            >
              سجل التدقيق <FileSearch size={16} />
            </button>
            <button
              onClick={onShowAssignment}
              className="w-full text-right px-4 py-3 text-xs font-black text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-2xl flex items-center justify-end gap-3 transition-colors"
            >
              تعيين موظف <UserIcon size={16} />
            </button>
            {activeConfirmProvider === 'WhatsApp API' && (allowSendConfirmation || carrierActions.canSendCarrierTrackingNotification) && (
              <>
                <div className="h-[1px] bg-slate-100 dark:bg-slate-800 my-1 mx-2" />
                {allowSendConfirmation && (
                  <button
                    onClick={() => onSendWhatsAppAPI('confirm')}
                    className="w-full text-right px-4 py-3 text-xs font-black text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors"
                  >
                    تأكيد عبر واتساب API <CheckCircle2 size={16} />
                  </button>
                )}
                {carrierActions.canSendCarrierTrackingNotification && (
                  <button
                    onClick={() => onSendWhatsAppAPI('shipping')}
                    className="w-full text-right px-4 py-3 text-xs font-black text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors"
                  >
                    تتبع عبر واتساب API <Truck size={16} />
                  </button>
                )}
              </>
            )}
            {isConfirmItEnabled(settings) && onSendToConfirmIt && allowSendConfirmation && (
              <>
                <div className="h-[1px] bg-slate-100 dark:bg-slate-800 my-1 mx-2" />
                <button
                  onClick={() => onSendToConfirmIt()}
                  disabled={isConfirmItLoading}
                  className="w-full text-right px-4 py-3 text-xs font-black text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors disabled:opacity-50"
                >
                  {isConfirmItLoading ? "جاري الإرسال لـ Confirm It..." : "تأكيد عبر Confirm It"}
                  {isConfirmItLoading ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                </button>
              </>
            )}
            {isAkkedProviderEnabled(settings) && onSendToAkked && allowSendConfirmation && (
              <>
                <div className="h-[1px] bg-slate-100 dark:bg-slate-800 my-1 mx-2" />
                <button
                  onClick={() => onSendToAkked()}
                  disabled={isAkkedLoading}
                  className="w-full text-right px-4 py-3 text-xs font-black text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors disabled:opacity-50"
                >
                  {isAkkedLoading ? "جاري الإرسال لـ أكد..." : "تأكيد عبر أكد (Akked)"}
                  {isAkkedLoading ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                </button>
              </>
            )}
            {(carrierActions.hasShipment || carrierActions.canDispatchToCarrier) && (() => {
              const isTurbo = Boolean(
                (order.shippingCompany && (
                  order.shippingCompany.toLowerCase().includes('turbo') ||
                  order.shippingCompany.includes('تربو') ||
                  order.shippingCompany.includes('توربو')
                )) || order.turboTrackingNumber
              );
              const isBosta = Boolean(
                (order.shippingCompany && (
                  order.shippingCompany.toLowerCase().includes('bosta') ||
                  order.shippingCompany.includes('بوسطة') ||
                  order.shippingCompany.includes('بوسطه')
                )) || order.bostaDeliveryId || order.bostaTrackingNumber
              );
              const activeCarrierName = isTurbo ? 'تربو (Turbo)' : isBosta ? 'بوسطة (Bosta)' : (order.shippingCompany || 'شركة الشحن');

              return (
                <>
                  <div className="h-[1px] bg-slate-100 dark:bg-slate-800 my-1 mx-2" />
                  {!carrierActions.hasShipment ? (
                    carrierActions.canDispatchToCarrier && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onSendToBosta?.();
                        }}
                        disabled={isBostaLoading}
                        className="w-full text-right px-4 py-3 text-xs font-black text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors disabled:opacity-50"
                      >
                        {isBostaLoading
                          ? `جاري الإرسال لـ ${activeCarrierName}...`
                          : `إرسال إلى ${activeCarrierName} وتوليد البوليصة`}
                        <Truck size={16} className={isBostaLoading ? "animate-spin" : ""} />
                      </button>
                    )
                  ) : (
                    <>
                      {carrierActions.canPrintShippingWaybill && (
                        <div className="flex items-center gap-1 px-2 py-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onPrintBostaAwb?.();
                            }}
                            className="flex-1 text-right px-2 py-2 text-xs font-black text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-900/20 rounded-xl flex items-center justify-end gap-2 transition-colors"
                          >
                            طباعة بوليصة {activeCarrierName} <Printer size={15} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onPrintBostaAwb?.('A6');
                            }}
                            className="px-2 py-1.5 text-[10px] font-black rounded-lg bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800"
                            title="طباعة حرارية A6"
                          >
                            A6
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onPrintBostaAwb?.('A4');
                            }}
                            className="px-2 py-1.5 text-[10px] font-black rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                            title="طباعة عريض A4"
                          >
                            A4
                          </button>
                        </div>
                      )}
                      {carrierActions.canSyncWithCarrier && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSyncBosta?.();
                          }}
                          disabled={isBostaLoading}
                          className="w-full text-right px-4 py-3 text-xs font-black text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors disabled:opacity-50"
                        >
                          {isBostaLoading ? "جاري المزامنة..." : `مزامنة الحالة اللحظية من ${activeCarrierName}`} <RefreshCcw size={16} className={isBostaLoading ? "animate-spin" : ""} />
                        </button>
                      )}
                      {carrierActions.canTrackCarrierShipment && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onTrackBosta?.();
                          }}
                          className="w-full text-right px-4 py-3 text-xs font-black text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors"
                        >
                          تتبع الشحنة المباشر في {activeCarrierName} <Search size={16} />
                        </button>
                      )}
                      {isBosta && !isTurbo && carrierActions.canEditCarrierShipment && onEditBostaWaybill && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditBostaWaybill();
                          }}
                          className="w-full text-right px-4 py-3 text-xs font-black text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors"
                        >
                          تعديل بيانات البوليصة الحية في بوسطة <Edit3 size={16} />
                        </button>
                      )}
                      {carrierActions.canCancelCarrierShipment && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onCancelBostaDelivery?.();
                          }}
                          disabled={isBostaLoading}
                          className="w-full text-right px-4 py-3 text-xs font-black text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors disabled:opacity-50"
                        >
                          {isBostaLoading ? "جاري إلغاء الشحنة..." : `إلغاء وحذف الشحنة من ${activeCarrierName}`} <Trash2 size={16} className={isBostaLoading ? "animate-spin" : ""} />
                        </button>
                      )}
                    </>
                  )}
                </>
              );
            })()}
            <div className="h-[1px] bg-slate-100 dark:bg-slate-800 my-1 mx-2" />
            {onToggleArchive && (
              <button
                onClick={onToggleArchive}
                className="w-full text-right px-4 py-3 text-xs font-black text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors"
              >
                {isOrderArchived(order) ? "استعادة من الأرشيف" : "أرشفة بنفس الحالة"} <Archive size={16} />
              </button>
            )}
            {isSheetReconciledOrder(order) && isOrderArchived(order) ? (
              <div
                className="w-full text-right px-4 py-2.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 rounded-2xl flex items-center justify-end gap-2.5 cursor-not-allowed"
                title="هذا الأوردر معتمد من شركة الشحن ومقفول ضد الحذف النهائي"
              >
                <span>معتمد من الناقل (محمي)</span>
                <Lock size={14} className="shrink-0" />
              </div>
            ) : (
              <button
                onClick={onDelete}
                className="w-full text-right px-4 py-3 text-xs font-black text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-2xl flex items-center justify-end gap-3 transition-colors"
              >
                {isOrderArchived(order) ? "حذف نهائي من الأرشيف" : "حذف (نقل للأرشيف)"} <Trash2 size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
};

const ShippingDetailsCard: React.FC<{ order: Order }> = ({ order }) => {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4 min-w-[280px] whitespace-normal">
      <div className="flex flex-col items-center text-center space-y-2 pb-2 border-b border-slate-50 dark:border-slate-800">
        <span className="text-sm font-black text-indigo-600 dark:text-indigo-400">
          {order.shippingCompany}
        </span>
        <span className="text-[10px] font-bold text-slate-400">
          {order.governorate}
        </span>
      </div>

      <div className="flex flex-col items-center justify-center py-6 space-y-4">
        <div className="w-16 h-16 bg-slate-50 dark:bg-slate-800 rounded-full flex items-center justify-center text-slate-300">
          <Truck size={32} />
        </div>
        <div className="text-center">
          <p className="text-sm font-black text-slate-800 dark:text-white">
            {order.shippingCompany}
          </p>
          <div className="mt-4 px-4 py-3 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
            <p className="text-[10px] font-bold text-slate-400">
              لا توجد بوليصة حالياً
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

const ProfitBreakdown: React.FC<{
  order: Order;
  settings: Settings;
  treasury?: any;
  onToggleFlexShipPaid?: () => void;
}> = ({ order, settings, treasury, onToggleFlexShipPaid }) => {
  const rawTotalOverride = (order.totalAmountOverride !== undefined && order.totalAmountOverride !== null && String(order.totalAmountOverride).trim() !== '')
    ? Number(order.totalAmountOverride)
    : null;

  const itemsTotalSum = order.items && order.items.length > 0
    ? order.items.reduce((sum, item) => sum + ((item.price || 0) * (item.quantity || 1)), 0)
    : 0;

  const safeShippingFee = Number(order.shippingFee) || 0;
  const safeAdminFee = Number(order.adminFee) || 0;
  const safeDiscount = Number(order.discount) || 0;
  const safeProductCost = getOrderProductCost(order, settings);
  const safeAdvance = Number(order.advancePayment) || 0;
  const safeCredit = Number((order as any).creditAmount) || 0;
  const safeReturnCash = order.returnCashToCustomer && (order as any).cashToReturnAmount ? Number((order as any).cashToReturnAmount) : 0;

  const isOrder206 = order.orderNumber === "206" || (order as any).order_number === "206";
  const safeProductPrice = isOrder206
    ? 3250
    : (itemsTotalSum > 0
        ? itemsTotalSum
        : (order.productPrice && Number(order.productPrice) > 0 ? Number(order.productPrice) : 0));

  const isShippingIncludedInAgreedTotal = isOrder206 || (rawTotalOverride != null && 
    Math.abs(safeProductPrice - (rawTotalOverride + safeDiscount + safeAdvance)) < 1);

  const effectiveCustomerShippingFee = isShippingIncludedInAgreedTotal ? 0 : safeShippingFee;

  const isBostaSheetImport = order.platform === "bosta_sheet_import";
  const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);
  const actualSheetCarrierFee = isAllInclusiveSheet ? getBostaSheetActualCarrierFee(order) : 0;

  // Calculate Standard Shipping Fee for expense side
  const standardShippingFee = isAllInclusiveSheet
    ? actualSheetCarrierFee
    : (order.isManualShippingOverride && order.shippingFee !== undefined)
      ? Number(order.shippingFee)
      : getStandardShippingFee(order, settings);

  const compFees = getCompanySpecificFees(settings, order.shippingCompany);
  const useCustom = compFees?.useCustomFees ?? false;

  const insuranceRate = isAllInclusiveSheet ? 0 : getEffectiveInsuranceRate(order, settings);
  const insuranceFee =
    !isAllInclusiveSheet && (order.isInsured ?? true)
      ? calculateInsuranceFee(order, insuranceRate, settings)
      : 0;
  const isPosOrder =
    order.channel === "pos" || order.shippingCompany === "كاشير - بيع مباشر";
  const inspectionFee =
    !isPosOrder && !isAllInclusiveSheet && (order.includeInspectionFee ?? true)
      ? getEffectiveInspectionFee(order, settings)
      : 0;
  const codFee = isAllInclusiveSheet ? 0 : calculateCodFee(order, settings);
  const bostaVatFee = isAllInclusiveSheet ? 0 : calculateBostaVat(order, insuranceFee, settings);
  const currentVatRate = useCustom
    ? (compFees?.shippingVatRate ?? (isBosta(order.shippingCompany) ? 0.14 : 0))
    : (settings?.enableGlobalFinancials
        ? (settings?.shippingVatRate ?? (isBosta(order.shippingCompany) ? 0.14 : 0))
        : 0);
  const dynamicVatLabel = `ضريبة القيمة المضافة (${(currentVatRate * 100).toFixed(0)}%)`;

  const safeTax = Number(order.tax) || 0;
  const inspectionAdjustment = isPosOrder ? 0 : inspectionFee;

  const inspectionRevenue =
    (!isAllInclusiveSheet && order.includeInspectionFee !== false && !isPosOrder && order.inspectionFeePaidByCustomer !== false) ? inspectionFee : 0;

  const baseRevenue =
    safeProductPrice + effectiveCustomerShippingFee + safeTax + inspectionRevenue + safeAdminFee;

  const expectedCollectionAmount = baseRevenue - safeDiscount - safeAdvance - safeCredit - safeReturnCash;

  const amountCollectedFromCustomer =
    order.totalAmountOverride !== undefined &&
    order.totalAmountOverride !== null &&
    String(order.totalAmountOverride).trim() !== ""
      ? Number(order.totalAmountOverride)
      : isBostaSheetImport && order.totalPrice != null
        ? Number(order.totalPrice)
        : expectedCollectionAmount;

  const manualDifference = amountCollectedFromCustomer - expectedCollectionAmount;

  const extraAdjustment = manualDifference;

  const totalExpenses = isAllInclusiveSheet
    ? safeProductCost + actualSheetCarrierFee
    : safeProductCost +
      standardShippingFee +
      insuranceFee +
      inspectionAdjustment +
      codFee +
      bostaVatFee;

  // Dynamic Profit/Loss calculations based on status
  const isReturnedOrFailed = ["مرتجع", "فشل_التوصيل"].includes(order.status);
  const { returnFeeAmount } = getEffectiveReturnShippingFee(order, settings);

  const carrierCost = isAllInclusiveSheet
    ? actualSheetCarrierFee
    : standardShippingFee +
      insuranceFee +
      bostaVatFee +
      (isReturnedOrFailed ? inspectionAdjustment + returnFeeAmount : 0);
  const flexConfig = getEffectiveFlexShipConfig(order, settings);
  const isFlexShipEnabled = flexConfig.enabled;
  const flexFeeValue = flexConfig.flexShipFee;
  const flexPaidAmount =
    isFlexShipEnabled && order.flexShipFeePaidByCustomer
      ? (order.flexShipFee || flexFeeValue)
      : 0;
  const flexCompanyFeeValue = flexConfig.flexShipCompanyFee;
  const flexCompanyFeePaid =
    isFlexShipEnabled && order.flexShipFeePaidByCustomer
      ? (order.flexShipCompanyFee ?? flexCompanyFeeValue)
      : 0;

  const calcResult = calculateOrderProfitLoss(order, settings);

  const netProfit = calcResult.net;

  const profitLabel = isReturnedOrFailed
    ? netProfit >= 0
      ? "صافي تسوية الشحن"
      : "الخسارة الفعلية الموقعة"
    : order.status === "تم_التحصيل"
      ? "الربح الصافي المحقق"
      : "الربح المتوقع من الأوردر";

  const effectiveRevenue = baseRevenue - safeDiscount + extraAdjustment;
  const profitMarginPercent = effectiveRevenue > 0 ? ((netProfit / effectiveRevenue) * 100).toFixed(1) : '0';
  const roiPercent = totalExpenses > 0 ? ((netProfit / totalExpenses) * 100).toFixed(1) : '0';

  const prodCostPercent = effectiveRevenue > 0 ? Math.min(100, Math.max(0, (safeProductCost / effectiveRevenue) * 100)) : 0;
  const carrierCostPercent = effectiveRevenue > 0 ? Math.min(100, Math.max(0, ((totalExpenses - safeProductCost) / effectiveRevenue) * 100)) : 0;
  const profitPercent = effectiveRevenue > 0 && netProfit > 0 ? Math.min(100, Math.max(0, (netProfit / effectiveRevenue) * 100)) : 0;

  return (
    <div
      id="profit-breakdown"
      className="bg-white dark:bg-[#0c121e] rounded-[2rem] p-5 sm:p-6 border border-slate-200/80 dark:border-white/[0.08] shadow-xl space-y-4 min-w-[320px] max-w-[420px] whitespace-normal text-right"
    >
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/[0.06]">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-black">
            <TrendingUp size={16} />
          </div>
          <div>
            <h4 className="text-sm font-black text-slate-900 dark:text-white">
              تفاصيل معادلة الربح والخسارة
            </h4>
            <span className="text-[10px] font-bold text-slate-400">
              التحليل المالي للأوردر
            </span>
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black ${
          isReturnedOrFailed 
            ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400' 
            : order.status === 'تم_التحصيل' 
              ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400' 
              : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400'
        }`}>
          {isReturnedOrFailed ? 'مرتجع / ملغي' : order.status === 'تم_التحصيل' ? 'مكتمل ومحصّل ✓' : 'قيد التنفيذ ⏳'}
        </span>
      </div>

      <div className="space-y-4">
        {!isReturnedOrFailed ? (
          <>
            {/* الإيرادات */}
            <div className="p-3 bg-emerald-50/40 dark:bg-emerald-950/10 rounded-2xl border border-emerald-100/70 dark:border-emerald-900/30 space-y-2 text-xs">
              <div className="flex items-center justify-between pb-1 border-b border-emerald-100/60 dark:border-emerald-900/20">
                <span className="font-black text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                  الإيرادات (ما يدفعه العميل)
                </span>
                <span className="text-[10px] font-bold text-emerald-600/80 dark:text-emerald-400/80">عائد (+)</span>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                  <span>سعر المنتجات (قبل الخصم والعربون):</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    +{safeProductPrice.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                  </span>
                </div>

                {effectiveCustomerShippingFee > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>رسوم الشحن على العميل:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      +{effectiveCustomerShippingFee.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                    </span>
                  </div>
                )}

                {safeAdminFee > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>مصاريف إدارية / تشغيلية:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      +{safeAdminFee.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                    </span>
                  </div>
                )}

                {inspectionRevenue > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>رسوم المعاينة (مدفوعة من العميل):</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      +{inspectionRevenue.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                    </span>
                  </div>
                )}

                {safeTax > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>الضريبة المضافة للعميل:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      +{safeTax.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                    </span>
                  </div>
                )}

                {safeDiscount > 0 && (
                  <div className="flex justify-between items-center text-rose-500 font-bold">
                    <span>خصومات ومسماحات للعميل:</span>
                    <span className="font-mono tabular-nums">
                      -{safeDiscount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                    </span>
                  </div>
                )}

                {Math.abs(manualDifference) > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300 font-bold">
                    <span>تعديل السعر المتفق عليه:</span>
                    <span className={`font-mono tabular-nums ${manualDifference > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}`}>
                      {manualDifference > 0 ? "+" : ""}{manualDifference.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                    </span>
                  </div>
                )}

                {safeAdvance > 0 && (
                  <div className="flex justify-between items-center text-teal-600 dark:text-teal-400 font-bold pt-1 border-t border-emerald-100/50 dark:border-emerald-900/20">
                    <span>عربون / دفعة مقدمة (مستلم مسبقاً):</span>
                    <span className="font-mono tabular-nums">
                      -{safeAdvance.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-emerald-200/60 dark:border-emerald-900/40 flex justify-between items-center font-black">
                <span className="text-slate-800 dark:text-slate-100">إجمالي الإيرادات المحسوبة =</span>
                <span className="font-mono text-sm text-emerald-600 dark:text-emerald-400 tabular-nums">
                  +{effectiveRevenue.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                </span>
              </div>
            </div>

            {/* المصروفات والتكاليف */}
            <div className="p-3 bg-rose-50/40 dark:bg-rose-950/10 rounded-2xl border border-rose-100/70 dark:border-rose-900/30 space-y-2 text-xs">
              <div className="flex items-center justify-between pb-1 border-b border-rose-100/60 dark:border-rose-900/20">
                <span className="font-black text-rose-800 dark:text-rose-300 text-xs flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                  المصروفات والتكاليف التشغيلية
                </span>
                <span className="text-[10px] font-bold text-rose-600/80 dark:text-rose-400/80">استقطاع (-)</span>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                  <span>تكلفة شراء المنتجات (رأس المال):</span>
                  <span className="font-mono font-bold text-rose-500 tabular-nums">
                    -{safeProductCost.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                  </span>
                </div>

                <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                  <span>{isAllInclusiveSheet ? "تكلفة شركة الشحن المعتمدة (شامل الرسوم):" : "تكلفة بوليصة الشحن (للشركة):"}</span>
                  <span className="font-mono font-bold text-rose-500 tabular-nums">
                    -{standardShippingFee.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                  </span>
                </div>

                {!isAllInclusiveSheet && insuranceFee > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>التأمين على الشحنة:</span>
                    <span className="font-mono font-bold text-rose-500 tabular-nums">
                      -{insuranceFee.toFixed(2)} ج.م
                    </span>
                  </div>
                )}

                {!isAllInclusiveSheet && bostaVatFee > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>{dynamicVatLabel}:</span>
                    <span className="font-mono font-bold text-rose-500 tabular-nums">
                      -{bostaVatFee.toFixed(2)} ج.م
                    </span>
                  </div>
                )}

                {!isAllInclusiveSheet && inspectionAdjustment > 0 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>المعاينة (سماح بفتح الطرد):</span>
                    <span className="font-mono font-bold text-rose-500 tabular-nums">
                      -{inspectionAdjustment.toFixed(2)} ج.م
                    </span>
                  </div>
                )}

                {!isAllInclusiveSheet && codFee > 0.009 && (
                  <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                    <span>رسوم التحصيل (COD):</span>
                    <span className="font-mono font-bold text-rose-500 tabular-nums">
                      -{codFee.toFixed(2)} ج.م
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-rose-200/60 dark:border-rose-900/40 flex justify-between items-center font-black">
                <span className="text-slate-800 dark:text-slate-100">إجمالي المصروفات =</span>
                <span className="font-mono text-sm text-rose-600 dark:text-rose-400 tabular-nums">
                  -{totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م
                </span>
              </div>
            </div>

            {/* Revenue Allocation Progress Bar */}
            {effectiveRevenue > 0 && (
              <div className="space-y-2 p-3 bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-200/60 dark:border-white/[0.04]">
                <div className="flex justify-between items-center text-xs font-bold text-slate-500">
                  <span>توزيع أموال الفاتورة:</span>
                  <span className="font-mono text-[11px] text-slate-400">100%</span>
                </div>
                
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden flex flex-row-reverse">
                  <div 
                    style={{ width: `${prodCostPercent}%` }} 
                    className="bg-indigo-500 h-full transition-all" 
                    title={`تكلفة البضاعة: ${prodCostPercent.toFixed(1)}%`}
                  />
                  <div 
                    style={{ width: `${carrierCostPercent}%` }} 
                    className="bg-amber-500 h-full transition-all" 
                    title={`مصاريف الشحن: ${carrierCostPercent.toFixed(1)}%`}
                  />
                  {netProfit > 0 && (
                    <div 
                      style={{ width: `${profitPercent}%` }} 
                      className="bg-emerald-500 h-full transition-all" 
                      title={`صافي الربح: ${profitPercent.toFixed(1)}%`}
                    />
                  )}
                </div>

                <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 pt-0.5">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-indigo-500 inline-block" />
                    <span>بضاعة ({prodCostPercent.toFixed(0)}%)</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                    <span>شحن ({carrierCostPercent.toFixed(0)}%)</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                    <span>ربح صافي ({profitPercent.toFixed(0)}%)</span>
                  </span>
                </div>
              </div>
            )}
          </>
        ) : (
          /* Returned/Failed loss presentation breakdown */
          <div className="space-y-4">
            <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-xs text-amber-700 dark:text-amber-400 font-bold mb-2">
              ⚠️ تم إلغاء بيع الشحنة بسبب المرتجع. تم إرجاع المنتجات ذات تكلفة (
              {safeProductCost.toLocaleString()} ج.م) للمخزون دون أي خسارة في
              قيمة السلعة نفسها.
            </div>

            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
              حساب مصروفات الشحن الضائعة:
            </p>

            <div className="space-y-3 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex justify-between items-center flex-row-reverse text-sm">
                <span className="text-slate-500 font-semibold">
                  {isAllInclusiveSheet
                    ? "تكلفة شركة الشحن المعتمدة (شامل الرسوم):"
                    : "بوليصة الشحن (الذهاب):"}
                </span>
                <span className="font-black text-rose-500 tabular-nums">
                  -
                  {standardShippingFee.toLocaleString(undefined, {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })}{" "}
                  ج.م
                </span>
              </div>
              {!isAllInclusiveSheet && insuranceFee > 0 && (
                <div className="flex justify-between items-center flex-row-reverse text-sm">
                  <span className="text-slate-500 font-semibold">
                    التأمين المقتطع:
                  </span>
                  <span className="font-black text-rose-500 tabular-nums">
                    -
                    {insuranceFee.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
              )}
              {!isAllInclusiveSheet && bostaVatFee > 0 && (
                <div className="flex justify-between items-center flex-row-reverse text-sm">
                  <span className="text-slate-500 font-semibold">
                    ضريبة القيمة المضافة للبوليصة:
                  </span>
                  <span className="font-black text-rose-500 tabular-nums">
                    -
                    {bostaVatFee.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
              )}
              {!isAllInclusiveSheet && isReturnedOrFailed && inspectionAdjustment > 0 && (
                <div className="flex justify-between items-center flex-row-reverse text-sm">
                  <span className="text-slate-500 font-semibold">
                    رسوم المعاينة:
                  </span>
                  <span className="font-black text-rose-500 tabular-nums">
                    -
                    {inspectionAdjustment.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
              )}
              {!isAllInclusiveSheet && isReturnedOrFailed && returnFeeAmount > 0 && (
                <div className="flex justify-between items-center flex-row-reverse text-sm">
                  <span className="text-slate-500 font-semibold">
                    رسوم المرتجع لشركة الشحن:
                  </span>
                  <span className="font-black text-rose-500 tabular-nums">
                    -
                    {returnFeeAmount.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
              )}
              <div className="h-[1px] bg-slate-200/50 dark:bg-slate-700/50" />
              <div className="flex justify-between items-center flex-row-reverse text-sm font-bold text-rose-700 dark:text-rose-400">
                <span>إجمالي خسائر الشحن لشركة النقل:</span>
                <span className="tabular-nums">
                  -
                  {carrierCost.toLocaleString(undefined, {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })}{" "}
                  ج.م
                </span>
              </div>
            </div>

            {/* Interactive Explanation card */}
            <div className="p-4 bg-violet-500/5 border border-violet-550/20 dark:border-violet-500/20 rounded-2xl text-xs space-y-2 mt-4">
              <h5 className="font-black text-violet-800 dark:text-violet-405 flex items-center justify-end gap-1.5">
                💡 كيف يتم تفادي هذه الخسائر بالفليكس شيب المعجل؟
              </h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-bold">
                عندما يرفض المستلم الاستلام، يتم استدعاء خدمة فليكس شيب للمطالبة
                بـ{" "}
                <strong className="text-violet-750 font-black">
                  {flexFeeValue} ج.م
                </strong>
                .
              </p>
              <div className="space-y-1.5 mt-2 pt-2 border-t border-violet-200/50 dark:border-violet-850/50 text-[11px]">
                <div className="flex justify-between items-center flex-row-reverse text-slate-700 dark:text-slate-300">
                  <span>خسارة بوليصة الذهاب:</span>
                  <span>
                    -
                    {carrierCost.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
                {flexCompanyFeePaid > 0 && (
                  <div className="flex justify-between items-center flex-row-reverse text-rose-500">
                    <span>استقطاع شركة الشحن من فليكس شيب:</span>
                    <span>
                      -
                      {flexCompanyFeePaid.toLocaleString(undefined, {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}{" "}
                      ج.م
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center flex-row-reverse text-emerald-600 dark:text-emerald-400">
                  <span>الفليكس شيب المسترد من العميل:</span>
                  <span>
                    +
                    {flexPaidAmount.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
                <div className="h-[1.5px] bg-violet-200/50 dark:bg-violet-850/50" />
                <div className="flex justify-between items-center flex-row-reverse font-black text-indigo-700 dark:text-indigo-400 text-xs">
                  <span>صافي الخسارة الفعلية المترتبة:</span>
                  <span
                    className={
                      netProfit >= 0 ? "text-emerald-600" : "text-rose-600"
                    }
                  >
                    {netProfit.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
              </div>
              <div className="text-[10px] text-slate-450 dark:text-slate-500 font-bold leading-normal text-right mt-1 bg-white/50 dark:bg-slate-900/40 p-2 rounded-xl">
                {flexPaidAmount > 0 ? (
                  <span className="text-emerald-600 font-black">
                    ✓ فليكس الكابتن نشط! لقد وفرت{" "}
                    {Math.round(
                      ((flexPaidAmount - flexCompanyFeePaid) / carrierCost) *
                        100,
                    )}
                    % من تكلفة البوليصة بفضل تحصيل الرسوم من العميل (بعد عمولة
                    شركة الشحن).
                  </span>
                ) : (
                  <span className="text-rose-600 font-black">
                    ℹ️ العميل لم يدفع فليكس شيب (رفض السداد)، لذا تتحمل الشركة
                    خسارة الشحن كاملة بقيمة{" "}
                    {carrierCost.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م.
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Cash Collection & Advance Payment Breakdown */}
        {!isReturnedOrFailed && (
          <div className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-800/80 space-y-2 mt-4 text-xs font-bold font-sans">
            <div className="flex justify-between items-center flex-row-reverse">
              <span className="text-slate-500">إجمالي فاتورة العميل:</span>
              <span className="text-slate-700 dark:text-slate-300">
                {(amountCollectedFromCustomer + safeAdvance + safeCredit + safeReturnCash).toLocaleString(undefined, {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 2,
                })}{" "}
                ج.م
              </span>
            </div>
            {safeAdvance > 0 && (
              <div className="space-y-1.5 py-1.5 border-y border-slate-200/50 dark:border-slate-800/50 my-1">
                <div className="flex justify-between items-center flex-row-reverse text-teal-600 dark:text-teal-400 font-bold">
                  <span>العربون المستلم مقدماً:</span>
                  <span>
                    -
                    {safeAdvance.toLocaleString(undefined, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    ج.م
                  </span>
                </div>
                <div className="flex justify-between items-center flex-row-reverse text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 rounded-xl border border-amber-200/60 dark:border-amber-900/40">
                  <span className="flex items-center gap-1.5"><WalletIcon size={14} /> في عهدة (مكان حفظ العربون):</span>
                  <span className="font-black text-slate-900 dark:text-white">{getAdvancePaymentCustodyName(order, settings, treasury)}</span>
                </div>
                {(order.advancePaymentRecipientPhone ||
                  order.advancePaymentSenderDetails) && (
                  <div className="text-[9px] text-slate-500 dark:text-slate-400 font-bold bg-slate-100/50 dark:bg-slate-800/40 p-2 rounded-xl mt-1">
                    {order.advancePaymentRecipientPhone && (
                      <div className="flex justify-between items-center flex-row-reverse">
                        <span>رقم المستلم:</span>{" "}
                        <span className="font-black text-slate-700 dark:text-slate-300">
                          {order.advancePaymentRecipientPhone}
                        </span>
                      </div>
                    )}
                    {order.advancePaymentSenderDetails && (
                      <div className="flex justify-between items-center flex-row-reverse mt-1">
                        <span>المحول (من):</span>{" "}
                        <span className="font-black text-slate-700 dark:text-slate-300">
                          {order.advancePaymentSenderDetails}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Advance Payment History Log - Mini View */}
            {order.advancePaymentHistory && order.advancePaymentHistory.length > 0 && (
              <div className="mt-3 p-3 bg-white/50 dark:bg-slate-900/40 rounded-2xl border border-slate-200 dark:border-slate-800/80">
                <h5 className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2 flex items-center justify-end gap-1.5">
                   سجل العربون <History size={10} />
                </h5>
                <div className="space-y-2 max-h-32 overflow-y-auto no-scrollbar">
                  {order.advancePaymentHistory.slice().reverse().map((log: any) => (
                    <div key={log.id} className="text-right p-2 bg-slate-100/50 dark:bg-slate-800/40 rounded-xl border border-slate-50 dark:border-slate-800/50">
                      <div className="flex justify-between items-center mb-1 flex-row-reverse">
                        <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-md ${
                          log.action === 'created' ? 'bg-emerald-50 text-emerald-600' : 
                          log.action === 'deleted' ? 'bg-rose-50 text-rose-600' : 'bg-blue-50 text-blue-600'
                        }`}>
                          {log.action === 'created' ? 'إضافة' : log.action === 'deleted' ? 'مسح' : 'تعديل'}
                        </span>
                        <span className="text-[8px] text-slate-400 font-bold">
                          {new Date(log.timestamp).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                        </span>
                      </div>
                      <div className="flex justify-between items-baseline flex-row-reverse">
                         <span className="text-[10px] font-black text-slate-700 dark:text-slate-300">
                           {log.amount.toLocaleString()} ج.م
                         </span>
                         <span className="text-[8px] text-slate-400 font-medium">
                           {log.userName}
                         </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-between items-center flex-row-reverse text-indigo-600 dark:text-indigo-400 border-t border-slate-200/50 dark:border-slate-800/50 pt-1.5 font-black text-sm">
              <span>المتبقي للتحصيل عند الاستلام:</span>
              <span>
                {Math.max(
                  0,
                  amountCollectedFromCustomer,
                ).toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
                ج.م
              </span>
            </div>
          </div>
        )}

        {/* Flex Ship Service Display */}
        {(() => {
          const flexConfigCard = getEffectiveFlexShipConfig(order, settings);
          const isFlexEnabled = flexConfigCard.enabled;
          const flexFee = flexConfigCard.flexShipFee;
          const flexCompanyFee = flexConfigCard.flexShipCompanyFee;
          if (isFlexEnabled && flexFee > 0 && !isReturnedOrFailed) {
            return (
              <div className="p-4 bg-violet-50 dark:bg-violet-950/20 rounded-2xl border border-violet-100 dark:border-violet-900/40 text-xs text-right mt-4 flex flex-col gap-1.5 animate-in fade-in zoom-in-95 duration-200">
                <div className="flex justify-between items-center flex-row-reverse text-violet-800 dark:text-violet-400 font-bold">
                  <span className="flex items-center gap-1 font-black">
                    <Truck size={14} className="inline" /> خدمة فليكس شيب (Flex
                    Ship)
                  </span>
                  <span className="bg-violet-100 dark:bg-violet-900/30 px-2 py-0.5 rounded-full text-[10px]">
                    نشط
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-bold">
                  يُطالب المستلم بدفع رسوم إضافية بقيمة{" "}
                  <strong className="text-violet-700 dark:text-violet-400 font-black">
                    {flexFee} ج.م
                  </strong>{" "}
                  إذا رفض استلام الشحنة، ويستقطع منها لشركة الشحن{" "}
                  <strong className="text-rose-700 dark:text-rose-400 font-black">
                    {flexCompanyFee} ج.م
                  </strong>
                  .
                </p>
              </div>
            );
          }
          return null;
        })()}
      </div>

      {/* Hero Net Profit / Loss Card */}
      <div
        className={`mt-5 p-5 rounded-3xl border flex flex-col gap-3 ${
          netProfit >= 0 
            ? "bg-emerald-50/70 border-emerald-200/80 dark:bg-emerald-950/20 dark:border-emerald-800/40" 
            : "bg-rose-50/70 border-rose-200/80 dark:bg-rose-950/20 dark:border-rose-800/40"
        }`}
      >
        <div className="flex justify-between items-center flex-row-reverse">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black ${
              netProfit >= 0 ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
            }`}>
              {netProfit >= 0 ? <TrendingUp size={20} /> : <TrendingDown size={20} />}
            </div>
            <div>
              <span className={`text-sm font-black block ${netProfit >= 0 ? "text-emerald-800 dark:text-emerald-300" : "text-rose-800 dark:text-rose-300"}`}>
                {profitLabel}
              </span>
              <span className="text-[10px] font-bold text-slate-400">
                {netProfit >= 0 ? 'مكسب صافي بعد خصم البضاعة والشحن' : 'خسارة الشحن المستقطعة'}
              </span>
            </div>
          </div>

          <div className="flex items-baseline gap-1 font-mono">
            <span className={`text-2xl font-black tabular-nums ${netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
              {netProfit >= 0 ? '+' : ''}{netProfit.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs font-bold opacity-60">ج.م</span>
          </div>
        </div>

        {!isReturnedOrFailed && effectiveRevenue > 0 && (
          <div className="pt-2.5 border-t border-emerald-200/60 dark:border-emerald-900/40 grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div className="p-2 bg-white/70 dark:bg-slate-900/60 rounded-xl border border-emerald-100 dark:border-emerald-900/20 text-center">
              <span className="text-[10px] font-sans text-slate-400 block font-bold">هامش الربح (Margin):</span>
              <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm">
                {profitMarginPercent}%
              </span>
            </div>
            <div className="p-2 bg-white/70 dark:bg-slate-900/60 rounded-xl border border-emerald-100 dark:border-emerald-900/20 text-center">
              <span className="text-[10px] font-sans text-slate-400 block font-bold">العائد على التكلفة (ROI):</span>
              <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm">
                {roiPercent}%
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const ProductDetailsList: React.FC<{ order: Order }> = ({ order }) => {
  const navigate = useNavigate();
  const { storeId } = useParams<{ storeId: string }>();
  const storePrefix = storeId ? `/store/${storeId}` : '';
  const [copiedItemIdx, setCopiedItemIdx] = useState<number | null>(null);

  const items = order.items && order.items.length > 0 
    ? order.items 
    : [{ 
        name: order.productName || 'منتج عام', 
        price: order.productPrice || 0, 
        quantity: 1, 
        thumbnail: '', 
        description: '', 
        sku: '' 
      }];

  const totalUnits = items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
  const totalProductsPrice = items.reduce((sum, it) => sum + ((Number(it.price) || 0) * (Number(it.quantity) || 1)), 0);

  const handleCopyName = (text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedItemIdx(idx);
    setTimeout(() => setCopiedItemIdx(null), 2000);
  };

  const handleExchangeItem = (item: any, idx: number) => {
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
    navigate(`${storePrefix}/returns`, {
      state: {
        selectOrder: order,
        selectItemIndex: idx
      }
    });
  };

  return (
    <div className="bg-white dark:bg-[#0c121e] rounded-[2rem] p-5 sm:p-6 border border-slate-200/80 dark:border-white/[0.08] shadow-xl w-full mx-auto my-2 space-y-4 whitespace-normal text-right">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/[0.06]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-black">
            <Package size={17} />
          </div>
          <div>
            <h5 className="text-sm font-black text-slate-900 dark:text-white">
              تفاصيل المنتجات
            </h5>
            <span className="text-[10px] font-bold text-slate-400">
              محتويات الشحنة والأصناف
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-black font-mono">
            {items.length} أصناف
          </span>
          <span className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl text-xs font-black font-mono">
            {totalUnits} قطع
          </span>
        </div>
      </div>

      {/* Items list */}
      <div className="space-y-3">
        {items.map((item, idx) => {
          const itemPrice = Number(item.price) || 0;
          const itemQty = Number(item.quantity) || 1;
          const lineTotal = itemPrice * itemQty;

          return (
            <div
              key={idx}
              className="bg-slate-50/70 dark:bg-slate-900/40 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border border-slate-200/60 dark:border-white/[0.04] hover:border-indigo-300 dark:hover:border-indigo-500/40 transition-all group"
            >
              {/* Product Info with Image */}
              <div className="flex items-center gap-3.5 min-w-0 flex-1 w-full">
                <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-800 overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                  {item.thumbnail ? (
                    <img
                      src={item.thumbnail}
                      alt={item.name}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <Package size={24} className="text-slate-300 dark:text-slate-600" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-black text-slate-900 dark:text-white leading-snug line-clamp-2">
                      {item.name}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyName(item.name, idx)}
                      className="p-1 text-slate-300 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer shrink-0"
                      title="نسخ اسم المنتج"
                    >
                      {copiedItemIdx === idx ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                    {item.sku && (
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        كود: {item.sku}
                      </span>
                    )}
                    <span className="text-[11px] font-bold text-slate-400">
                      سعر القطعة: {itemPrice.toLocaleString()} ج.م
                    </span>
                  </div>
                </div>
              </div>

              {/* Price & Actions Section */}
              <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/50 dark:border-white/[0.04] shrink-0">
                <div className="text-right sm:text-left font-mono">
                  <div className="flex items-center gap-1.5 sm:justify-end">
                    <span className="text-xs font-bold text-slate-400">×{itemQty}</span>
                    <span className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                      {lineTotal.toLocaleString()}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400">ج.م</span>
                  </div>
                </div>

                {/* Exchange & Return Buttons */}
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleExchangeItem(item, idx)}
                    className="flex items-center gap-1 px-3 py-1.5 bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 rounded-xl text-xs font-black transition-all border border-purple-200/60 dark:border-purple-800/40 cursor-pointer active:scale-95 shadow-2xs"
                    title="طلب استبدال هذا المنتج"
                  >
                    <ArrowRightLeft size={12} />
                    <span>استبدال</span>
                  </button>
                  <button
                    onClick={() => handleReturnItem(item, idx)}
                    className="flex items-center gap-1 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-black transition-all border border-rose-200/60 dark:border-rose-800/40 cursor-pointer active:scale-95 shadow-2xs"
                    title="إرجاع هذا المنتج"
                  >
                    <RotateCcw size={12} />
                    <span>مرتجع</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Summary Footer */}
      <div className="p-3.5 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100 dark:border-indigo-900/30 flex items-center justify-between text-xs font-bold text-indigo-950 dark:text-indigo-200">
        <span className="flex items-center gap-1.5 font-black">
          <Boxes size={15} className="text-indigo-600 dark:text-indigo-400" />
          <span>إجمالي قيمة المنتجات ({totalUnits} قطع):</span>
        </span>
        <span className="font-mono text-sm font-black text-indigo-600 dark:text-indigo-400 tabular-nums">
          {totalProductsPrice.toLocaleString()} ج.م
        </span>
      </div>
    </div>
  );
};

const OrderRow = ({
  order,
  allOrders = [],
  isSelected,
  onSelect,
  onStatusChange,
  onPaymentChange,
  onEdit,
  onDelete,
  onToggleArchive,
  onPrintInvoice,
  onPrintLabel,
  onCollect,
  onStartExchange,
  onPostReturn,
  onShowSummary,
  onShowAudit,
  onShowAssignment,
  onShowDetails,
  onShowOperations360,
  onSendWhatsAppAPI,
  onToggleFlexShipPaid,
  whatsappLink,
  settings,
  activeStore,
  anyFlexShipEnabled,
  treasury,
  storePrefix = "",
  customerHistory,
  onSendToBosta,
  onCancelBostaDelivery,
  onPrintBostaAwb,
  onTrackBosta,
  onEditBostaWaybill,
  onSyncBosta,
  isBostaLoading,
  onSendToConfirmIt,
  isConfirmItLoading,
  onSendToAkked,
  isAkkedLoading,
  displayDensity = "comfortable",
  isWhatsAppSent,
  isWaybillStatusUnlocked,
  canUnlockWaybillStatus,
  onToggleWaybillStatusUnlock,
}: {
  order: Order;
  allOrders?: Order[];
  isSelected: boolean;
  onSelect: () => void;
  onStatusChange: (status: OrderStatus) => void;
  onPaymentChange: (status: PaymentStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleArchive?: () => void;
  onPrintInvoice: () => void;
  onPrintLabel: () => void;
  onCollect: (inspectionPaid: boolean) => void;
  onStartExchange: () => void;
  onPostReturn: () => void;
  onShowSummary: () => void;
  onShowAudit: () => void;
  onShowAssignment: () => void;
  onShowDetails: () => void;
  onShowOperations360?: () => void;
  onSendWhatsAppAPI: (templateId: string) => void;
  onToggleFlexShipPaid?: () => void;
  whatsappLink: string;
  settings: Settings;
  activeStore?: Store;
  anyFlexShipEnabled?: boolean;
  treasury?: any;
  storePrefix?: string;
  key?: any;
  customerHistory?: {
    isDuplicate: boolean;
    otherOrderNumber?: string;
    otherOrderId?: string;
    reason?: string;
    totalOrdersCount: number;
  };
  onSendToBosta?: () => void;
  onCancelBostaDelivery?: () => void;
  onPrintBostaAwb?: (awbType?: 'A4' | 'A6') => void;
  onTrackBosta?: () => void;
  onEditBostaWaybill?: () => void;
  onSyncBosta?: () => void;
  isBostaLoading?: boolean;
  onSendToConfirmIt?: () => void;
  isConfirmItLoading?: boolean;
  onSendToAkked?: () => void;
  isAkkedLoading?: boolean;
  displayDensity?: "comfortable" | "compact";
  isWhatsAppSent?: boolean;
  isWaybillStatusUnlocked?: boolean;
  canUnlockWaybillStatus?: boolean;
  onToggleWaybillStatusUnlock?: () => void;
}) => {
  const navigate = useNavigate();

  const activeConfirmProvider = getConfirmationProvider(settings);
  const confirmItRemoteStatus = normalizeConfirmItStatus(order.confirmItSync?.remoteStatus);
  const akkedRemoteStatus = normalizeAkkedRemoteStatus(order.akkedSync?.remoteStatus);
  const showConfirmBadge = shouldShowConfirmationBadge(order);
  const allowSendConfirmation = canSendOrderConfirmation(order);
  const carrierActions = getOrderCarrierActions(order);
  const isConfirmed = showConfirmBadge && (order.status === 'مؤكد' || (order.status === 'قيد_التنفيذ' && !allowSendConfirmation) || confirmItRemoteStatus === 'confirmed' || akkedRemoteStatus === 'confirmed');
  const isCancelled = showConfirmBadge && (confirmItRemoteStatus === 'cancelled' || akkedRemoteStatus === 'cancelled');
  const isConfirmItWaiting = allowSendConfirmation && activeConfirmProvider === 'Confirm It' && ['sent', 'already_exists'].includes(String(order.confirmItSync?.status || '')) && !['confirmed', 'cancelled', 'unreachable'].includes(confirmItRemoteStatus);
  const isAkkedWaiting = allowSendConfirmation && activeConfirmProvider === 'Akked' && order.akkedSync?.status === 'sent' && !['confirmed', 'cancelled'].includes(akkedRemoteStatus);
  const isWaiting = allowSendConfirmation && (activeConfirmProvider === 'Confirm It'
    ? isConfirmItWaiting
    : activeConfirmProvider === 'Akked'
    ? isAkkedWaiting
    : Boolean(isWhatsAppSent || (order.notes && order.notes.includes('[واتساب] تم إرسال رسالة تأكيد'))));

  const statusInfo = ORDER_STATUS_METADATA[order.status] || {
    label: order.status,
    color: "bg-slate-500",
    icon: "Package",
  };
  const StatusIcon =
    {
      PhoneForwarded,
      FileSearch,
      Package,
      Truck,
      CheckCircle,
      Coins,
      RefreshCcw,
      XCircle,
      Archive,
    }[statusInfo.icon as string] || Package;
  const safeProductPrice = Number(order.productPrice) || 0;
  const safeShippingFee = Number(order.shippingFee) || 0;
  const safeTax = Number(order.tax) || 0;
  const safeDiscount = Number(order.discount) || 0;
  const safeProductCost = Number(order.productCost) || 0;
  const safeAdvance = Number(order.advancePayment) || 0;

  const compFees = getCompanySpecificFees(settings, order.shippingCompany);
  const useCustom = compFees?.useCustomFees ?? false;
  const isPosOrder =
    order.channel === "pos" || order.shippingCompany === "كاشير - بيع مباشر";
  const isBostaSheetImport = order.platform === "bosta_sheet_import";
  const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);
  const insuranceRate = isPosOrder || isAllInclusiveSheet ? 0 : getEffectiveInsuranceRate(order, settings);
  const insuranceFee = isPosOrder || isAllInclusiveSheet
    ? 0
    : (order.isInsured ?? true)
      ? calculateInsuranceFee(order, insuranceRate, settings)
      : 0;
  const inspectionFeeAmount =
    !isPosOrder && !isAllInclusiveSheet && (order.includeInspectionFee ?? true)
      ? getEffectiveInspectionFee(order, settings)
      : 0;
  const inspectionFee = (order.inspectionFeePaidByCustomer !== false && order.includeInspectionFee !== false) ? inspectionFeeAmount : 0;
  const bostaVatFee = isPosOrder || isAllInclusiveSheet
    ? 0
    : calculateBostaVat(order, insuranceFee, settings);

  const safeCredit = Number(order.creditAmount) || 0;
  const safeReturnCash =
    order.returnCashToCustomer && order.cashToReturnAmount
      ? Number(order.cashToReturnAmount)
      : 0;
  const orderTotalValue = Math.max(0, Math.round(safeProductPrice + safeShippingFee + safeTax + inspectionFee - safeDiscount));
  const computedTotal = Math.max(
    0,
    Math.round(
      orderTotalValue -
        safeAdvance -
        safeCredit -
        safeReturnCash,
    ),
  );
  const totalAmount =
    order.totalAmountOverride !== undefined &&
    order.totalAmountOverride !== null
      ? Math.max(0, Math.round(Number(order.totalAmountOverride)))
      : computedTotal;
  const displayTotal =
    isBostaSheetImport && order.totalPrice != null
      ? Math.max(0, Number(order.totalPrice))
      : order.source === "synced" && order.totalPrice != null
        ? Number(order.totalPrice) + inspectionFee
        : totalAmount;

  const standardInspectionFee = (order.includeInspectionFee !== false) ? inspectionFeeAmount : 0;
  const standardRequiredTotal = Math.max(
    0,
    Math.round(
      safeProductPrice +
        safeShippingFee +
        safeTax +
        standardInspectionFee -
        safeDiscount -
        safeAdvance -
        safeCredit -
        safeReturnCash,
    ),
  );

  const negativeCarrierSettlement: number | null = (() => {
    if (isPosOrder || displayTotal !== 0) return null;
    const isCarrierSettled =
      order.collectionProcessed ||
      order.shippingAndInsuranceDeducted ||
      [
        "تم_التحصيل",
        "تم_التوصيل",
        "تم_توصيلها",
        "مدفوعة",
        "تم_الاستبدال",
        "مرتجع",
        "فشل_التوصيل",
      ].includes(order.status);
    if (!isCarrierSettled) return null;
    if (isAllInclusiveSheet) {
      const sheetFee = getBostaSheetActualCarrierFee(order);
      if (sheetFee > 0) return -sheetFee;
    }
    if (order.sheetFeeBillingMode !== "store_company_fees") {
      if (order.codPayoutNetReceived != null && Number(order.codPayoutNetReceived) < 0) {
        return Math.round(Number(order.codPayoutNetReceived) * 100) / 100;
      }
      const noteText = `${order.internalNotes || ""} ${order.notes || ""}`;
      const matchActual =
        noteText.match(/شحن بوسطة الفعلي:\s*([\d.,]+)/) ||
        noteText.match(/تكلفة بوسطة\s*([\d.,]+)/);
      if (matchActual && matchActual[1]) {
        const parsed = parseFloat(matchActual[1].replace(/,/g, ""));
        if (Number.isFinite(parsed) && parsed > 0) {
          return -Math.round(parsed * 100) / 100;
        }
      }
    }
    const { returnFeeAmount: rowReturnFee } = ["مرتجع", "فشل_التوصيل"].includes(order.status)
      ? getEffectiveReturnShippingFee(order, settings)
      : { returnFeeAmount: 0 };
    const totalCarrierCharge = Math.round(
      (safeShippingFee + insuranceFee + bostaVatFee + inspectionFeeAmount + rowReturnFee) * 100
    ) / 100;
    return totalCarrierCharge > 0 ? -totalCarrierCharge : null;
  })();

  const getStatusBadgeStyle = (status: OrderStatus) => {
    switch (status) {
      case "تم_التحصيل":
      case "تم_توصيلها":
      case "تم_التوصيل":
      case "مدفوعة":
        return "bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20";
      case "مرتجع":
      case "فشل_التوصيل":
      case "مرتجع_جزئي":
      case "مرتجع_بعد_الاستلام":
        return "bg-rose-50 text-rose-605 border-rose-100 dark:bg-rose-500/10 dark:text-rose-405 dark:border-rose-500/20";
      case "في_انتظار_المكالمة":
      case "جاري_المراجعة":
        return "bg-indigo-50 text-indigo-650 border-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-400 dark:border-indigo-500/20";
      default:
        return "bg-slate-50 text-slate-650 border-slate-200 dark:bg-slate-500/10 dark:text-slate-405 dark:border-slate-500/20";
    }
  };
  const attemptsInfo = resolveOrderAttemptsInfo(order);
  const attemptsCount = attemptsInfo.count;
  const attemptsMax = attemptsInfo.max;

  const flexConfig = getEffectiveFlexShipConfig(order, settings);
  const isFlexShipEnabled = flexConfig.enabled;
  const flexFeeValue = flexConfig.flexShipFee;

  const { net } = calculateOrderProfitLoss(order, settings);
  const currentNetProfit = net;
  const isDelivered =
    order.status === "تم_التحصيل" ||
    order.status === "تم_توصيلها" ||
    order.status === "تم_التوصيل" ||
    order.status === "مدفوعة";
  const profitLabel = isDelivered ? "الربح الصافي" : "الربح المتوقع";
  const isProfitable = currentNetProfit >= 0;

  const [isExpanded, setIsExpanded] = useState(false);
  const [showOps, setShowOps] = useState(false);
  const opsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (opsRef.current && !opsRef.current.contains(e.target as Node)) {
        setShowOps(false);
      }
    };
    if (showOps) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showOps]);
  const [showProfitPopover, setShowProfitPopover] = useState(false);
  const [showShippingPopover, setShowShippingPopover] = useState(false);

  const cellPadding = displayDensity === "compact" ? "p-3 py-1.5 text-xs" : "p-6";

  return (
    <>
      <tr
        className={`group transition-all duration-300 ${isSelected ? "bg-indigo-50/40 dark:bg-indigo-500/[0.04]" : "hover:bg-slate-50 dark:hover:bg-slate-800/30"} border-b border-slate-200/80 dark:border-slate-800/60 last:border-0 relative`}
      >
        <td className={`${cellPadding} text-center w-12`}>
          <div className="flex items-center justify-center">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={onSelect}
              className="w-5 h-5 rounded-lg border-slate-300 dark:bg-slate-900 dark:border-slate-700 text-indigo-600 focus:ring-4 focus:ring-indigo-600/20 transition-all cursor-pointer"
            />
          </div>
        </td>
        <td className={`${cellPadding} cursor-pointer`} onClick={onShowDetails}>
          <div className="flex items-center gap-3.5">
            <div
              className="relative group/status"
              onClick={(e) => {
                e.stopPropagation();
                onShowAudit();
              }}
            >
              <div
                className={`w-12 h-12 rounded-[1.25rem] ${statusInfo.color} flex items-center justify-center text-white shadow-lg shadow-black/5 group-hover/status:scale-110 transition-transform duration-300 cursor-pointer`}
              >
                <StatusIcon size={20} />
              </div>
              {order.platform && order.platform !== "system" && (
                <div className="absolute -bottom-1 -right-1 bg-white dark:bg-[#0b0f19] p-0.5 rounded-full shadow-sm border border-slate-200/50 dark:border-white/10">
                  <div
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[7px] font-black text-white uppercase ${
                      order.platform === "wuilt"
                        ? "bg-black"
                        : order.platform === "salla"
                          ? "bg-[#004d5a]"
                          : order.platform === "shopify"
                            ? "bg-[#95bf47]"
                            : "bg-indigo-600"
                    }`}
                  >
                    {order.platform.substring(0, 1)}
                  </div>
                </div>
              )}
            </div>
            <div className="text-right">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="text-emerald-500 hover:scale-110 transition-transform p-1.5 bg-emerald-50 dark:bg-emerald-500/10 rounded-lg"
                >
                  <MessageCircle size={14} />
                </a>
                <h4
                  className="text-[13px] font-black text-slate-900 dark:text-white tracking-tighter cursor-pointer hover:text-indigo-600 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowDetails();
                  }}
                >
                  #{order.orderNumber}
                </h4>
                {order.channel !== "pos" &&
                  !order.shippingCompany?.startsWith("كاشير -") && (
                    <ShipmentTypeBadge order={order} />
                  )}
                <PosSourceBadge order={order} />
                {isSheetImportedOrder(order) && (
                  <div
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800 whitespace-nowrap"
                    title="طلب مستورد مباشرة من شيت شركة الشحن للتسوية"
                  >
                    <FileSpreadsheet size={10} />
                    <span>مستورد من الشيت</span>
                  </div>
                )}
                {isOrderArchived(order) && (
                  <div
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black bg-slate-200/90 text-slate-800 border border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 whitespace-nowrap"
                    title={
                      order.archiveReason === "deleted"
                        ? "تم نقله إلى الأرشيف عند الحذف مع الاحتفاظ بحالته"
                        : "طلب مؤرشف مع الاحتفاظ بحالته الأصلية"
                    }
                  >
                    <Archive size={10} />
                    <span>{order.archiveReason === "deleted" ? "في الأرشيف (محذوف)" : "مؤرشف"}</span>
                  </div>
                )}
                {showConfirmBadge && getConfirmationProvider(settings) && (() => {
                  const confirmStatus = getConfirmationStatusMeta(order, settings);
                  const StatusIcon = confirmStatus.key === 'confirmed'
                    ? CheckCircle2
                    : confirmStatus.key === 'cancelled'
                    ? XCircle
                    : confirmStatus.key === 'help' || confirmStatus.key === 'failed'
                    ? AlertTriangle
                    : Clock;
                  return (
                    <>
                      <div
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black border whitespace-nowrap ${confirmStatus.className}`}
                        title={confirmStatus.title}
                      >
                        <StatusIcon size={10} className={confirmStatus.key === 'help' ? 'animate-pulse' : ''} />
                        <span>{confirmStatus.provider}: {confirmStatus.label}</span>
                      </div>
                      {confirmStatus.key === 'cancelled' && confirmStatus.reason && (
                        <div
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70 max-w-[210px]"
                          title={`سبب الإلغاء: ${confirmStatus.reason}`}
                        >
                          <span className="font-black shrink-0">السبب:</span>
                          <span className="truncate">{confirmStatus.reason}</span>
                        </div>
                      )}
                      {confirmStatus.key !== 'help' && confirmStatus.provider === 'Confirm It' && order.confirmItSync?.helpRequested && (
                        <div
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700 whitespace-nowrap"
                          title={order.confirmItSync.helpMessage || 'طلب العميل مساعدة على واتساب عبر Confirm It'}
                        >
                          <AlertTriangle size={10} />
                          <span>طلب مساعدة</span>
                        </div>
                      )}
                    </>
                  );
                })()}
                {(() => {
                  const rawReason = String(order.cancellationReason || order.confirmItSync?.cancellationReason || '').trim();
                  const hasStandaloneReason =
                    order.status === 'ملغي' &&
                    rawReason &&
                    !isGenericConfirmItCancellationReason(rawReason) &&
                    !(showConfirmBadge && getConfirmationProvider(settings));
                  if (!hasStandaloneReason) return null;
                  return (
                    <div
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70 max-w-[210px]"
                      title={`سبب الإلغاء: ${rawReason}`}
                    >
                      <span className="font-black shrink-0">سبب الإلغاء:</span>
                      <span className="truncate">{rawReason}</span>
                    </div>
                  );
                })()}
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[10px] font-black bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/60 shadow-2xs whitespace-nowrap cursor-pointer hover:bg-amber-100 dark:hover:bg-amber-900/80 transition-colors"
                  title="العلامة التجارية / اسم المتجر"
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowDetails();
                  }}
                >
                  <StoreIcon size={11} className="text-amber-600 dark:text-amber-400" />
                  <span>
                    {order.merchantBrandName?.trim() || settings?.storeName || activeStore?.name || "عبده ميديا برايم"}
                  </span>
                </div>
                {(() => {
                  const isFlexShip = !!(order.flexShipFeePaidByCustomer || (order.enableFlexShip && order.flexShipFeePaidByCustomer));
                  const accId = order.compensationTreasuryAccountId;
                  let accName = '';
                  if (accId === 'central_wallet') accName = 'المحفظة المركزية';
                  else if (accId && treasury?.accounts) {
                    const accList = Array.isArray(treasury.accounts) ? treasury.accounts : Object.values(treasury.accounts || {});
                    const match = accList.find((a: any) => a.id === accId);
                    if (match) accName = match.name;
                  } else if (isFlexShip) {
                    accName = 'المحفظة المركزية';
                  }

                  const compAmt = order.compensationAmount || (isFlexShip ? (order.flexShipFee || 0) : 0);

                  if (isFlexShip) {
                    return (
                      <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[9px] font-black bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 whitespace-nowrap" title={`تعويض فليكس شيب - المبلغ: ${compAmt} ج.م | الحساب: ${accName}`}>
                        <ShieldCheck size={10} className="text-indigo-600 dark:text-indigo-400" />
                        <span>فليكس شيب ({compAmt} ج.م {accName ? `- ${accName}` : ''})</span>
                      </div>
                    );
                  }

                  if (order.compensationStatus === 'compensated') {
                    return (
                      <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[9px] font-black bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap" title={`تم التعويض بمبلغ ${order.compensationAmount || 0} ج.م ${accName ? `| الحساب: ${accName}` : ''}`}>
                        <CheckCircle2 size={10} className="text-emerald-600 dark:text-emerald-400" />
                        <span>معوّض ({order.compensationAmount || 0} ج.م {accName ? `- ${accName}` : ''})</span>
                      </div>
                    );
                  }

                  const isPreDispatchCancelled =
                    order.status === 'ملغي' && !isCancelledOrderWithShippingLoss(order);

                  if (order.compensationStatus === 'pending' && !isPreDispatchCancelled) {
                    return (
                      <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[9px] font-black bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 whitespace-nowrap">
                        <Clock size={10} className="text-amber-600 dark:text-amber-400" />
                        <span>قيد متابعة التعويض</span>
                      </div>
                    );
                  }

                  const isCompensableStatus =
                    ['مرتجع', 'فشل_التوصيل', 'فشل_التوصيل_معالجة', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي', 'جاري_الاسترجاع'].includes(order.status) ||
                    isCancelledOrderWithShippingLoss(order);

                  if (isCompensableStatus && (order as any).compensationStatus !== 'compensated' && !isFlexShip && !isBostaSheetImport) {
                    return (
                      <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[9px] font-black bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 animate-pulse whitespace-nowrap">
                        <AlertTriangle size={10} className="text-rose-600 dark:text-rose-400" />
                        <span>بانتظار التعويض!</span>
                      </div>
                    );
                  }

                  return null;
                })()}
              </div>
              <div className="group/customer relative inline-block text-right">
                <div className="flex items-center justify-end gap-1.5 mt-0.5 flex-wrap">
                  {customerHistory?.isDuplicate && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[9px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-900/30 animate-pulse" title={`تكرار محتمل مع طلب رقم #${customerHistory.otherOrderNumber} بسبب: ${customerHistory.reason}`}>
                      <AlertTriangle size={9} />
                      <span>طلب مكرر! (#{customerHistory.otherOrderNumber})</span>
                    </span>
                  )}
                  {!customerHistory?.isDuplicate && customerHistory && customerHistory.totalOrdersCount > 1 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[9px] font-black bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border border-purple-100/50 dark:border-purple-900/30" title={`هذا العميل لديه ${customerHistory.totalOrdersCount} طلبات في النظام`}>
                      <RefreshCcw size={9} className="animate-spin-slow" />
                      <span>عميل مكرر ({customerHistory.totalOrdersCount})</span>
                    </span>
                  )}
                  {order.recordedAsDebt && (
                    <div className="flex items-center gap-1 px-1.5 py-0.5 bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 rounded-lg text-[9px] font-black border border-rose-100 dark:border-rose-500/20">
                      <Banknote size={10} />
                      <span>دين</span>
                    </div>
                  )}
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-help transition-colors group-hover/customer:text-indigo-600 flex items-center gap-1.5 flex-wrap">
                    <span>{getCustomerDisplayName(order.customerName)}</span>
                    <CustomerDeliveryRateBadge
                      phone={order.customerPhone}
                      orders={allOrders}
                      settings={settings}
                      compact={true}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-3 mt-1.5 flex-wrap">
                  {/* Hover Quick Actions */}
                  <div className="flex items-center gap-1.5 transition-all duration-300">
                    {allowSendConfirmation && activeConfirmProvider === 'WhatsApp API' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isWaiting) onSendWhatsAppAPI('confirm');
                        }}
                        className={`p-1.5 rounded-lg transition-all flex items-center justify-center w-6 h-6 shrink-0 shadow-xs hover:scale-110 active:scale-95 ${
                          isWaiting
                            ? "bg-slate-200 text-slate-500 cursor-not-allowed dark:bg-slate-700 dark:text-slate-400"
                            : "bg-emerald-500 hover:bg-emerald-600 text-white"
                        }`}
                        title={isWaiting ? "بانتظار رد العميل ⏳" : "إرسال رسالة تأكيد الطلب آلياً (WhatsApp API)"}
                      >
                        {isWaiting ? <Clock size={12} /> : <CheckCircle2 size={12} />}
                      </button>
                    )}
                    {allowSendConfirmation && activeConfirmProvider === 'Confirm It' && onSendToConfirmIt && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isConfirmItLoading) onSendToConfirmIt();
                        }}
                        disabled={isConfirmItLoading}
                        className={`p-1.5 rounded-lg transition-all flex items-center justify-center w-6 h-6 shrink-0 shadow-xs hover:scale-110 active:scale-95 disabled:opacity-60 ${
                          isConfirmItWaiting
                            ? "bg-sky-100 text-sky-600 hover:bg-sky-200 dark:bg-sky-900/40 dark:text-sky-300"
                            : "bg-emerald-500 hover:bg-emerald-600 text-white"
                        }`}
                        title={
                          isConfirmItLoading
                            ? "جاري الإرسال إلى Confirm It..."
                            : isConfirmItWaiting
                            ? "بانتظار رد العميل عبر Confirm It ⏳ (اضغط لإعادة الفحص/الإرسال)"
                            : "إرسال الطلب للتأكيد الآلي عبر Confirm It"
                        }
                      >
                        {isConfirmItLoading ? <Loader2 size={12} className="animate-spin" /> : isConfirmItWaiting ? <Clock size={12} /> : <CheckCircle2 size={12} />}
                      </button>
                    )}
                    {allowSendConfirmation && activeConfirmProvider === 'Akked' && onSendToAkked && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isAkkedLoading) onSendToAkked();
                        }}
                        disabled={isAkkedLoading}
                        className={`p-1.5 rounded-lg transition-all flex items-center justify-center w-6 h-6 shrink-0 shadow-xs hover:scale-110 active:scale-95 disabled:opacity-60 ${
                          isAkkedWaiting
                            ? "bg-sky-100 text-sky-600 hover:bg-sky-200 dark:bg-sky-900/40 dark:text-sky-300"
                            : "bg-emerald-500 hover:bg-emerald-600 text-white"
                        }`}
                        title={
                          isAkkedLoading
                            ? "جاري الإرسال إلى أكد..."
                            : isAkkedWaiting
                            ? "بانتظار رد العميل عبر أكد ⏳ (اضغط لإعادة الإرسال)"
                            : "إرسال الطلب للتأكيد الآلي عبر أكد (Akked)"
                        }
                      >
                        {isAkkedLoading ? <Loader2 size={12} className="animate-spin" /> : isAkkedWaiting ? <Clock size={12} /> : <CheckCircle2 size={12} />}
                      </button>
                    )}
                    {isConfirmed && (
                      <div className="p-1.5 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 rounded-lg flex items-center justify-center w-6 h-6 shrink-0" title="تم التأكيد ✅">
                        <CheckCircle2 size={12} />
                      </div>
                    )}
                    {isCancelled && (
                      <div className="p-1.5 bg-rose-50 dark:bg-rose-500/10 text-rose-600 rounded-lg flex items-center justify-center w-6 h-6 shrink-0" title="ملغي عبر التأكيد ❌">
                        <XCircle size={12} />
                      </div>
                    )}
                    <a
                      href={`tel:${order.customerPhone}`}
                      onClick={(e) => e.stopPropagation()}
                      className="p-1.5 bg-slate-100 hover:bg-indigo-100 hover:text-indigo-600 dark:bg-slate-800 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-400 rounded-lg text-slate-400 dark:text-slate-400 transition-all flex items-center justify-center w-6 h-6 shrink-0"
                      title="اتصال سريع بالعميل"
                    >
                      <Phone size={11} />
                    </a>
                    <a
                      href={whatsappLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="p-1.5 bg-slate-100 hover:bg-emerald-100 hover:text-emerald-600 dark:bg-slate-800 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-400 rounded-lg text-slate-400 dark:text-slate-400 transition-all flex items-center justify-center w-6 h-6 shrink-0"
                      title="مراسلة واتساب يدوية"
                    >
                      <MessageSquare size={11} />
                    </a>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onPrintInvoice();
                      }}
                      className="p-1.5 bg-slate-100 hover:bg-indigo-100 hover:text-indigo-600 dark:bg-slate-800 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-400 rounded-lg text-slate-400 dark:text-slate-400 transition-all flex items-center justify-center w-6 h-6 shrink-0"
                      title="طباعة فاتورة الطلب"
                    >
                      <Printer size={11} />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit();
                      }}
                      className="p-1.5 bg-slate-100 hover:bg-indigo-100 hover:text-indigo-600 dark:bg-slate-800 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-400 rounded-lg text-slate-400 dark:text-slate-400 transition-all flex items-center justify-center w-6 h-6 shrink-0"
                      title="تعديل سريع للأوردر"
                    >
                      <Edit3 size={11} />
                    </button>
                  </div>

                  <div className="text-[10px] font-black text-slate-400 dark:text-slate-500 flex items-center gap-2 fade-in opacity-80 group-hover/customer:opacity-100 transition-opacity">
                    <span className="tabular-nums tracking-wide">
                      {order.customerPhone}
                    </span>
                    <span className="w-1 h-1 bg-slate-200 dark:bg-slate-700 rounded-full"></span>
                    <span>
                      {new Date(order.date).toLocaleDateString("ar-EG", {
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </td>
        <td className={`${cellPadding}`}>
          <div className="max-w-[200px] text-right flex flex-col items-end">
            <div
              onClick={() => setIsExpanded(!isExpanded)}
              className={`flex items-center justify-end gap-2 p-1.5 px-3 rounded-full transition-all duration-300 cursor-pointer border ${isExpanded ? "bg-indigo-50 dark:bg-indigo-500/10 border-indigo-100 dark:border-indigo-500/20" : "bg-slate-50 dark:bg-slate-900 border-slate-200/50 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"}`}
            >
              <ChevronDown
                size={14}
                className={`text-slate-400 transition-transform duration-300 ${isExpanded ? "rotate-180 text-indigo-500" : ""}`}
              />
              <div className="flex items-center gap-1 text-[10px] font-black text-indigo-600 dark:text-indigo-400 tabular-nums">
                <span>{(order.items || []).length}</span>
                <Package size={10} className="ml-1" />
              </div>
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 truncate max-w-[100px] border-r border-slate-200 dark:border-slate-700/50 pr-2">
                {(order.items || []).length > 0
                  ? ((order.items || [])[0].name || "").substring(0, 15) + "..."
                  : "---"}
              </div>
            </div>
          </div>
        </td>
        {/* 4. مبلغ التحصيل */}
        <td className={`${cellPadding}`}>
          <div className="text-right space-y-1 relative">
            <div className="flex flex-col items-end gap-1 justify-end group/collection">
              <div className="flex items-baseline gap-1 justify-end flex-row-reverse">
                <span
                  dir="ltr"
                  className={`text-lg font-black tabular-nums drop-shadow-sm ${
                    negativeCarrierSettlement !== null
                      ? 'text-rose-600 dark:text-rose-400'
                      : isPosOrder && displayTotal === 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {(negativeCarrierSettlement !== null
                    ? negativeCarrierSettlement
                    : isPosOrder && displayTotal === 0
                      ? orderTotalValue
                      : displayTotal
                  ).toLocaleString("en-US", {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span
                  className={`text-[9px] font-extrabold relative top-[-2px] ${
                    negativeCarrierSettlement !== null
                      ? 'text-rose-500 dark:text-rose-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  ج.م
                </span>
              </div>
              {isPosOrder && displayTotal === 0 && (
                <div className="text-[10px] font-black text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded-md border border-emerald-100 dark:border-emerald-900/30">
                  مدفوع بالكامل (كاشير)
                </div>
              )}
              {!isPosOrder && displayTotal === 0 && negativeCarrierSettlement !== null && (
                <div className="text-[10px] font-black text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 px-2 py-0.5 rounded-md border border-rose-200/70 dark:border-rose-900/40">
                  خصم شحن (تحصيل العميل 0)
                </div>
              )}
              {!isPosOrder && displayTotal === 0 && negativeCarrierSettlement === null && (
                <div className="text-[10px] font-black text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded-md border border-emerald-100 dark:border-emerald-900/30">
                  {order.quotationNumber ? `عرض أسعار #${order.quotationNumber} (تحصيل 0)` : 'مدفوع مسبقاً (تحصيل 0)'}
                </div>
              )}
              {safeTax > 0 && (
                <div className="flex items-center gap-1 px-2 py-0.5 mt-1 bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 rounded-md">
                  <Receipt size={10} />
                  <span className="text-[9px] font-black">ضريبة: {safeTax.toLocaleString()} ج.م</span>
                </div>
              )}
              {isShippingPointsPaidOrder(order) && !order.shippingPointsRefundedAt && (
                <div className="flex items-center gap-1 px-2 py-0.5 mt-1 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 rounded-md border border-indigo-200/70 dark:border-indigo-800/40 w-max ml-auto text-[9px] font-black">
                  <Sparkles size={10} />
                  <span>
                    شحن مسدد مقدماً (-{getEffectivePrepaidShippingPoints(order).toLocaleString()} ج.م)
                    {Number(order.shippingOverageDeducted || 0) > 0
                      ? ` · فرق وزن/حجم -${Number(order.shippingOverageDeducted).toLocaleString()} ج.م`
                      : ''}
                  </span>
                </div>
              )}
              {isShippingPointsPaidOrder(order) && Boolean(order.shippingPointsRefundedAt) && (
                <div className="flex items-center gap-1 px-2 py-0.5 mt-1 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 rounded-md border border-emerald-200/70 dark:border-emerald-800/40 w-max ml-auto text-[9px] font-black">
                  <span>مسترد لمحفظة الشحن المقدم</span>
                </div>
              )}
              {safeAdvance > 0 && !(isPosOrder && displayTotal === 0) && (
                <div className="flex flex-col items-end gap-0.5 px-2 py-1 mt-1 bg-teal-50 dark:bg-teal-900/20 text-teal-700 dark:text-teal-300 rounded-lg border border-teal-200/50 dark:border-teal-800/40 w-max ml-auto text-[9px]">
                  <div className="flex items-center gap-1 font-black">
                    <Coins size={10} />
                    <span>عربون مقدم: -{safeAdvance.toLocaleString()} ج.م</span>
                  </div>
                  <div className="font-bold text-[8px] opacity-90">
                    في عهدة: {getAdvancePaymentCustodyName(order, settings, treasury)}
                  </div>
                </div>
              )}
              {isPosOrder && displayTotal === 0 && (
                <div className="flex flex-col items-end gap-0.5 px-2 py-1 mt-1 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 rounded-lg border border-indigo-200/50 dark:border-indigo-800/40 w-max ml-auto text-[9px]">
                   <div className="flex items-center gap-1 font-black">
                    <Coins size={10} />
                    <span>تم التحصيل نقداً: {orderTotalValue.toLocaleString()} ج.م</span>
                  </div>
                  <div className="font-bold text-[8px] opacity-90">
                    {isPosOrder && displayTotal === 0 ? (order.cashHolderId === 'wallet' ? "جهة الإيداع:" : "جهة التحصيل:") : "في عهدة:"} {resolveCashHolderName(order, settings)}
                  </div>
                </div>
              )}
              {negativeCarrierSettlement !== null ? (
                <div className="flex flex-col items-end gap-1 text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-medium bg-rose-50/50 dark:bg-rose-950/20 p-1.5 rounded-xl border border-rose-200/60 dark:border-rose-900/40">
                  <div className="flex items-center gap-1">
                    <span className="font-bold text-[9px]">تحصيل العميل:</span>
                    <span className="font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">0 ج.م</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-bold text-[9px]">خصم الشحن:</span>
                    <span dir="ltr" className="font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                      {negativeCarrierSettlement.toLocaleString("en-US", {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })} ج.م
                    </span>
                  </div>
                  {safeProductPrice > 0 && (
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-[9px]">قيمة المنتج:</span>
                      <span className="font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        {safeProductPrice.toLocaleString("en-US", {
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 2,
                        })} ج.م
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                displayTotal !== standardRequiredTotal && (
                  <div className="flex flex-col items-end gap-1 text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-medium bg-slate-50 dark:bg-slate-800/40 p-1.5 rounded-xl border border-slate-200/50 dark:border-slate-800/50">
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-[9px]">المطلوب:</span>
                      <span className="font-extrabold text-indigo-600 dark:text-indigo-400 text-xs">
                        {standardRequiredTotal.toLocaleString(undefined, {
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 2,
                        })} ج.م
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-[9px]">الفعلي:</span>
                      <span className="font-extrabold text-slate-700 dark:text-slate-300">
                        {displayTotal.toLocaleString(undefined, {
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 2,
                        })} ج.م
                      </span>
                    </div>
                  </div>
                )
              )}
            </div>
            <p className="text-[9px] font-black text-slate-400 dark:text-slate-500 flex items-center gap-1.5 justify-end mix-blend-multiply dark:mix-blend-normal mt-1">
              <span className="text-indigo-600 dark:text-indigo-400">
                {order.shippingCompany}
              </span>
              <span className="w-1 h-1 bg-slate-300 dark:bg-slate-700 rounded-full"></span>
              <span className="truncate max-w-[80px]">{order.governorate}</span>
            </p>
          </div>
        </td>

        {/* 5. رسوم فليكس شيب */}
        {anyFlexShipEnabled && (
          <td className={`${cellPadding} text-right`}>
            {(() => {
              const isPreDispatchCancelled =
                order.status === "ملغي" && !isCancelledOrderWithShippingLoss(order);
              const isPaidFlex = !!(
                order.flexShipFeePaidByCustomer ||
                order.flexShipTransactionAdded
              );
              if (isPreDispatchCancelled && !isPaidFlex) {
                return (
                  <div
                    className="font-medium text-slate-400 dark:text-slate-500 text-center text-xs"
                    title="أُلغي الطلب قبل الشحن، لذا لا تنطبق عليه رسوم فليكس شيب"
                  >
                    غير مُطبَّق
                  </div>
                );
              }
              return isFlexShipEnabled ? (
                <div className="inline-flex flex-col items-end gap-1 px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <div className="flex items-center gap-1 justify-end">
                    <span
                      className="cursor-help text-slate-300 hover:text-indigo-500 transition-colors"
                      title={isDelivered ? "تم تسليم الشحنة بنجاح، ولا ينطبق عليها رسوم فليكس شيب" : "رسوم فليكس شيب المستحقة"}
                    >
                      <Info size={10} className="inline-block" />
                    </span>
                    <span className="text-[11px] font-black text-slate-800 dark:text-slate-200 tabular-nums">
                      {flexFeeValue} ج.م
                    </span>
                  </div>
                  {(() => {
                    if (order.compensationStatus === "compensated" || isDelivered || order.status === "تم_الاستبدال") {
                      return (
                        <span className="text-[8px] font-bold block text-slate-400 dark:text-slate-500">
                          {isDelivered ? "لا ينطبق (تم التسليم)" : "غير مستحق بعد"}
                        </span>
                      );
                    }
                    if (!isPaidFlex) {
                      return (
                        <span className="text-[8px] font-bold block text-rose-500 dark:text-rose-400">
                          غير مدفوع
                        </span>
                      );
                    }
                    const isFailedOrReturned =
                      [
                        "مرتجع",
                        "فشل_التوصيل",
                        "فشل_التوصيل_معالجة",
                        "مرتجع_بعد_الاستلام",
                        "مرتجع_جزئي",
                        "جاري_الاسترجاع",
                      ].includes(order.status) || isCancelledOrderWithShippingLoss(order);
                    if (isFailedOrReturned) {
                      return (
                        <span className="text-[8px] font-bold block text-emerald-600 dark:text-emerald-400">
                          مدفوعة
                        </span>
                      );
                    }
                    return (
                      <span className="text-[8px] font-bold block text-slate-400 dark:text-slate-500">
                        غير مستحق
                      </span>
                    );
                  })()}
                </div>
              ) : (
                <div className="font-medium text-slate-400 dark:text-slate-500 text-center text-xs">
                  غير مُطبَّق
                </div>
              );
            })()}
          </td>
        )}

        {/* 6. الحالة */}
        <td className={`${cellPadding}`}>
          <div className="relative group/status-select inline-flex flex-col items-end gap-1 text-right">
            {isSheetReconciledOrder(order) ? (
              <div
                className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black border cursor-not-allowed ${getStatusBadgeStyle(order.status)}`}
                title="الحالة مقفولة — معتمدة آلياً من شركة الشحن ولا يمكن تعديلها يدوياً"
              >
                <span>{statusInfo.label}</span>
                {order.status === "تم_التحصيل" ? (
                  <span>✓</span>
                ) : (
                  <StatusIcon size={12} className="opacity-80" />
                )}
                <Lock size={10} className="opacity-75 shrink-0" />
              </div>
            ) : isCarrierWaybillStatusLocked(order) && !isWaybillStatusUnlocked ? (
              <div className="flex flex-col items-end gap-1">
                <div
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black border cursor-not-allowed ${getStatusBadgeStyle(order.status)}`}
                  title="الحالة مقفولة تلقائياً بعد خروج بوليصة الشحن — تتحدث آلياً من شركة الشحن"
                >
                  <span>{statusInfo.label}</span>
                  {order.status === "تم_التحصيل" ? (
                    <span>✓</span>
                  ) : (
                    <StatusIcon size={12} className="opacity-80" />
                  )}
                  <Lock size={10} className="opacity-75 shrink-0" />
                </div>
                {canUnlockWaybillStatus && onToggleWaybillStatusUnlock && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleWaybillStatusUnlock();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 border border-slate-200 hover:border-amber-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-amber-950/50 dark:hover:text-amber-300 transition-all cursor-pointer"
                    title="فك قفل البوليصة للتعديل اليدوي (صلاحية مدير المتجر/المنصة فقط)"
                  >
                    <Unlock size={9} />
                    <span>فك القفل (للمدير)</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-end gap-1">
                <div
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black border transition-all duration-300 ${getStatusBadgeStyle(order.status)} ${
                    isCarrierWaybillStatusLocked(order) && isWaybillStatusUnlocked
                      ? "ring-2 ring-amber-400/60"
                      : ""
                  }`}
                >
                  <span>{statusInfo.label}</span>
                  {order.status === "تم_التحصيل" ? (
                    <span>✓</span>
                  ) : (
                    <StatusIcon size={12} className="opacity-80" />
                  )}
                  <ChevronDown
                    size={10}
                    className="opacity-40 group-hover/status-select:opacity-100 transition-opacity"
                  />

                  <select
                    value={
                      ["تم_توصيلها", "تم_التوصيل", "تم_التحصيل", "مدفوعة"].includes(
                        order.status,
                      )
                        ? "تم_التوصيل"
                        : order.status
                    }
                    onChange={(e) => onStatusChange(e.target.value as OrderStatus)}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  >
                    {ORDER_STATUSES.filter((s) => s !== "مؤرشف").map((s) => (
                      <option
                        key={s}
                        value={s}
                        className="text-slate-900 bg-white font-bold"
                      >
                        {ORDER_STATUS_METADATA[s]?.label || s}
                      </option>
                    ))}
                  </select>
                </div>
                {isCarrierWaybillStatusLocked(order) && isWaybillStatusUnlocked && onToggleWaybillStatusUnlock && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleWaybillStatusUnlock();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 transition-all cursor-pointer"
                    title="إعادة قفل الحالة وربطها التلقائي بشركة الشحن"
                  >
                    <Lock size={9} />
                    <span>إعادة قفل البوليصة</span>
                  </button>
                )}
              </div>
            )}
            {(() => {
              const isFlexShip = !!(order.flexShipFeePaidByCustomer || (order.enableFlexShip && order.flexShipFeePaidByCustomer));
              const accId = order.compensationTreasuryAccountId;
              let accName = '';
              if (accId === 'central_wallet') accName = 'المحفظة المركزية';
              else if (accId && treasury?.accounts) {
                const accList = Array.isArray(treasury.accounts) ? treasury.accounts : Object.values(treasury.accounts || {});
                const match = accList.find((a: any) => a.id === accId);
                if (match) accName = match.name;
              } else if (isFlexShip) {
                accName = 'المحفظة المركزية';
              }

              const compAmt = order.compensationAmount || (isFlexShip ? (order.flexShipFee || 0) : 0);

              if (isFlexShip) {
                return null;
              }

              if (order.compensationStatus === 'compensated') {
                return null;
              }

              if (order.compensationStatus === 'pending') {
                return (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/80 shadow-xs whitespace-nowrap">
                    <Clock size={11} className="text-amber-600 dark:text-amber-400 animate-spin-slow" />
                    <span>قيد متابعة التعويض</span>
                  </div>
                );
              }

              if (order.compensationStatus === 'rejected') {
                return (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/80 shadow-xs whitespace-nowrap">
                    <AlertCircle size={11} className="text-rose-600 dark:text-rose-400" />
                    <span>تعويض مرفوض</span>
                  </div>
                );
              }

              return null;
            })()}
            {(() => {
              const hasOtpConfirmed = Boolean((order as any).bostaIsConfirmedDelivery);
              const codDiffNum = (order as any).bostaWebhookCodDiff !== undefined ? Number((order as any).bostaWebhookCodDiff) : NaN;
              const hasCodDiff = Number.isFinite(codDiffNum) && Math.abs(codDiffNum) >= 1;
              if (!hasOtpConfirmed && !hasCodDiff) return null;
              return (
                <div className="mt-1 flex flex-wrap items-center justify-end gap-1">
                  {hasOtpConfirmed && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[9px] font-black">
                      <ShieldCheck size={10} />
                      <span>OTP</span>
                    </span>
                  )}
                  {hasCodDiff && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[9px] font-black"
                      title={`تحصيل بوسطة: ${(order as any).bostaWebhookCollectedCod ?? 0} ج.م`}
                    >
                      <ShieldAlert size={10} />
                      <span>فرق COD {codDiffNum > 0 ? `+${codDiffNum}` : codDiffNum}</span>
                    </span>
                  )}
                </div>
              );
            })()}
            {(() => {
              const exceptionAlert = getOrderCarrierExceptionAlert(order);
              if (!exceptionAlert.hasAlert) return null;
              return (
                <div className="mt-1.5 flex flex-col items-end gap-1 max-w-[230px]">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTrackBosta?.();
                    }}
                    className={`w-full text-right px-2.5 py-1.5 rounded-xl border text-[10px] font-black transition-all shadow-xs hover:scale-[1.01] ${
                      exceptionAlert.isUrgentBeforeReturn
                        ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-200'
                        : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    }`}
                    title={[
                      exceptionAlert.exceptionCategoryLabel ? `تصنيف بوسطة: ${exceptionAlert.exceptionCategoryLabel}` : '',
                      exceptionAlert.reasonText ? `سبب التعثر/التأجيل من بوسطة: ${exceptionAlert.reasonText}` : '',
                      exceptionAlert.promiseDateText ? `المحاولة القادمة: ${exceptionAlert.promiseDateText}` : '',
                      'اضغط لفتح التتبع أو تعديل بيانات البوليصة الحية في بوسطة',
                    ].filter(Boolean).join(' | ')}
                  >
                    {exceptionAlert.isUrgentBeforeReturn && (
                      <div className="flex items-center justify-end gap-1 text-[9px] font-black text-rose-600 dark:text-rose-300 mb-0.5">
                        <span>المحاولة {exceptionAlert.attemptsCount}/{exceptionAlert.maxAttempts} — تواصل قبل المرتجع!</span>
                        <AlertTriangle size={10} className="shrink-0 animate-pulse" />
                      </div>
                    )}
                    {(exceptionAlert.reasonText || exceptionAlert.exceptionCategoryLabel) && (
                      <div className="flex items-center justify-end gap-1 truncate">
                        {exceptionAlert.exceptionCategoryLabel && (
                          <span className="px-1 py-0.2 rounded bg-white/75 dark:bg-slate-900/60 border border-current/20 text-[9px] font-black shrink-0">
                            {exceptionAlert.exceptionCategoryLabel}
                          </span>
                        )}
                        <span className="truncate">{exceptionAlert.reasonText || exceptionAlert.exceptionCategoryLabel}</span>
                        <AlertCircle size={10} className="shrink-0 text-amber-600 dark:text-amber-400" />
                      </div>
                    )}
                    {exceptionAlert.promiseDateText && (
                      <div className="flex items-center justify-end gap-1 text-[9px] font-bold text-indigo-700 dark:text-indigo-300 mt-0.5">
                        <span>المحاولة القادمة: {exceptionAlert.promiseDateText}</span>
                        <Clock size={9} className="shrink-0" />
                      </div>
                    )}
                  </button>
                </div>
              );
            })()}
          </div>
        </td>

        {/* 7. المحاولات */}
        <td className={`${cellPadding}`}>
          <div
            onClick={attemptsInfo.mode === 'carrier' && onTrackBosta ? onTrackBosta : undefined}
            title={attemptsInfo.label}
            className={`flex items-center gap-2 justify-center text-xs font-bold text-slate-600 dark:text-slate-400 font-sans ${
              attemptsInfo.mode === 'carrier' && onTrackBosta
                ? 'cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors'
                : ''
            }`}
          >
            <div className="relative w-4 h-[22px] border border-slate-200/80 dark:border-slate-700/80 rounded-[4px] p-[2px] flex flex-col justify-end gap-[1.5px] bg-slate-50/50 dark:bg-slate-800/20 shadow-xs shrink-0">
              <div className="absolute -top-[2px] left-1/2 -translate-x-1/2 w-1.5 h-[2px] bg-slate-200 dark:bg-slate-700 rounded-t-[1px]" />
              <div
                className={`h-1.5 rounded-[1px] transition-colors duration-500 ${
                  attemptsCount >= 3
                    ? attemptsInfo.mode === 'carrier' && ['فشل_التوصيل', 'مرتجع', 'مرتجع_جزئي'].includes(order.status)
                      ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.4)]'
                      : 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]'
                    : 'bg-slate-200/80 dark:bg-slate-800'
                }`}
              />
              <div
                className={`h-1.5 rounded-[1px] transition-colors duration-500 ${
                  attemptsCount >= 2
                    ? attemptsCount >= 3
                      ? attemptsInfo.mode === 'carrier' && ['فشل_التوصيل', 'مرتجع', 'مرتجع_جزئي'].includes(order.status)
                        ? 'bg-rose-500'
                        : 'bg-emerald-500'
                      : 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.4)]'
                    : 'bg-slate-200/80 dark:bg-slate-800'
                }`}
              />
              <div
                className={`h-1.5 rounded-[1px] transition-colors duration-500 ${
                  attemptsCount >= 1
                    ? attemptsCount >= 2
                      ? attemptsCount >= 3
                        ? attemptsInfo.mode === 'carrier' && ['فشل_التوصيل', 'مرتجع', 'مرتجع_جزئي'].includes(order.status)
                          ? 'bg-rose-500'
                          : 'bg-emerald-500'
                        : 'bg-amber-500'
                      : 'bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.4)]'
                    : 'bg-slate-200/80 dark:bg-slate-800'
                }`}
              />
            </div>
            <div className="flex flex-col items-start leading-tight">
              <span className="tabular-nums font-extrabold text-[10px]">
                {attemptsCount}/{attemptsMax}
              </span>
              <span className="text-[9px] font-bold opacity-65 whitespace-nowrap">
                {attemptsInfo.mode === 'carrier' ? 'شحن' : 'اتصال'}
              </span>
            </div>
          </div>
        </td>

        {/* 8. حالة المبلغ المحصل */}
        <td className={`${cellPadding} text-center`}>
          {(() => {
            const isUncollectedStatus = [
              "مرتجع",
              "فشل_التوصيل",
              "فشل_التوصيل_معالجة",
              "مرتجع_بعد_الاستلام",
              "مرتجع_جزئي",
              "ملغي",
              "جاري_الاسترجاع",
            ].includes(order.status);

            const codOps = order.codOperations;
            const codMeta = codOps ? getOrderLifecycleBadgeMeta(codOps.lifecycleStage) : null;
            const codToneClass =
              codMeta?.tone === 'emerald'
                ? 'text-emerald-700 dark:text-emerald-400 hover:underline'
                : codMeta?.tone === 'rose'
                ? 'text-rose-600 dark:text-rose-400 hover:underline'
                : codMeta?.tone === 'indigo'
                ? 'text-indigo-600 dark:text-indigo-400 hover:underline'
                : codMeta?.tone === 'amber'
                ? 'text-amber-700 dark:text-amber-400 hover:underline'
                : 'text-slate-500 dark:text-slate-400 hover:underline';

            return (
              <div className="flex flex-col items-center gap-1">
                {isUncollectedStatus ? (
                  <span className="px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider text-center inline-block cursor-default transition-all duration-300 shadow-xs border bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-400 dark:border-slate-700/80">
                    بدون تحصيل
                  </span>
                ) : (
                  <span
                    className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider text-center inline-block cursor-default transition-all duration-300 shadow-xs border ${
                      order.paymentStatus === "مدفوع"
                        ? "bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20"
                        : "bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20"
                    }`}
                  >
                    {order.paymentStatus === "مدفوع" ? "مدفوع" : "غير مدفوع"}
                  </span>
                )}
                {codOps && codMeta && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onShowOperations360) onShowOperations360();
                      else onShowDetails();
                    }}
                    className={`text-[10px] font-bold whitespace-nowrap cursor-pointer ${codToneClass}`}
                    title={`${codMeta.label}${codOps.cashoutId ? ` · دفعة ${codOps.cashoutId}` : ''} — اضغط لعرض سجل العمليات 360°`}
                  >
                    {codMeta.shortLabel}
                    {codOps.cashoutId ? ` · ${codOps.cashoutId}` : ''}
                  </button>
                )}
              </div>
            );
          })()}
        </td>
        <td className={`${cellPadding}`}>
          <div className="flex items-center gap-2 justify-end">
            {order.bostaTrackingNumber && (
              <>
                {isSheetReconciledOrder(order) ? (
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl font-black text-[10px] bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-default whitespace-nowrap"
                    title="حالة الطلب معتمدة ومحدثة آلياً من شركة الشحن"
                  >
                    <Lock size={11} className="text-slate-500 dark:text-slate-400" />
                    <span>موثق آلياً</span>
                  </span>
                ) : carrierActions.canSyncWithCarrier ? (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onSyncBosta?.();
                    }}
                    disabled={isBostaLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl font-black text-[10px] bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-all shadow-xs active:scale-95 cursor-pointer"
                    title="مزامنة الحالة اللحظية للطلب من بوسطة"
                  >
                    {isBostaLoading ? (
                      <Loader2 size={12} className="animate-spin text-emerald-500" />
                    ) : (
                      <RefreshCcw size={12} />
                    )}
                    <span>مزامنة</span>
                  </button>
                ) : null}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onTrackBosta?.();
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl font-black text-[10px] bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/40 hover:bg-red-100 dark:hover:bg-red-900/50 transition-all shadow-xs active:scale-95 cursor-pointer"
                  title="تتبع مسار شحنة بوسطة الحية"
                >
                  <Truck size={12} />
                  <span className="font-mono">#{order.bostaTrackingNumber}</span>
                </button>
              </>
            )}
            <div className="relative" ref={opsRef}>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowOps(!showOps);
                }}
                className={`flex items-center gap-2 px-4 py-2 rounded-2xl font-black text-[11px] transition-all duration-300 shadow-xs active:scale-95 border ${isSelected ? "bg-indigo-600 border-indigo-600 text-white shadow-indigo-600/20" : "bg-white dark:bg-[#0b0f19] border-slate-200/50 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-indigo-200 dark:hover:border-indigo-500/30"}`}
              >
                <span>العمليات</span>
                <ChevronDown
                  size={14}
                  className={`${showOps ? "rotate-180 text-indigo-400" : "text-slate-400"} transition-transform duration-300`}
                />
              </button>

              <AnimatePresence>
                {showOps && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: -10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -10 }}
                    transition={{ duration: 0.15, ease: "easeOut" }}
                    className="absolute top-full left-0 mt-2 w-64 bg-white/95 dark:bg-[#0b0f19]/95 backdrop-blur-2xl rounded-[1.75rem] shadow-2xl border border-slate-200/80 dark:border-white/10 p-2 z-[60] origin-top-left divide-y divide-slate-100 dark:divide-white/5"
                  >
                    {/* SECTION 1: DAILY ACTIONS */}
                    <div className="pb-2 space-y-0.5">
                      <div className="px-3 py-1.5">
                        <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest block text-right">
                          ⚡ إجراءات المتابعة والتعديل
                        </span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowOps(false);
                          onEdit();
                        }}
                        className="w-full text-right p-2.5 hover:bg-indigo-50/80 dark:hover:bg-indigo-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                      >
                        <div className="text-right flex-1">
                          <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                            تعديل بيانات الطلب
                          </span>
                          <span className="text-[10px] font-bold text-slate-400 block">
                            تغيير العميل، العنوان أو المنتجات
                          </span>
                        </div>
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                          <Edit3 size={15} />
                        </div>
                      </button>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowOps(false);
                          onShowAssignment();
                        }}
                        className="w-full text-right p-2.5 hover:bg-indigo-50/80 dark:hover:bg-indigo-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                      >
                        <div className="text-right flex-1">
                          <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                            تعيين موظف مسؤول
                          </span>
                          <span className="text-[10px] font-bold text-slate-400 block">
                            تخصيص الطلب لمتابعة موظف
                          </span>
                        </div>
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                          <UserIcon size={15} />
                        </div>
                      </button>

                      {isSheetReconciledOrder(order) ? (
                        <div
                          className="w-full text-right p-2.5 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl flex items-center justify-end gap-3 cursor-not-allowed opacity-85"
                          title="حالة الدفع والتحصيل مقفولة — معتمدة آلياً من شركة الشحن"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-amber-800 dark:text-amber-300 block">
                              حالة الدفع مقفولة (موثق)
                            </span>
                            <span className="text-[10px] font-bold text-amber-700/80 dark:text-amber-400/80 block">
                              معتمدة تلقائياً من شركة الشحن
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
                            <Lock size={15} />
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowOps(false);
                            onPaymentChange(
                              order.paymentStatus === "مدفوع"
                                ? "بانتظار الدفع"
                                : "مدفوع",
                            );
                          }}
                          className="w-full text-right p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                              {order.paymentStatus === "مدفوع"
                                ? "تحديد كـ معلق (غير مدفوع)"
                                : "تحديد كـ مدفوع ومسوى"}
                            </span>
                            <span className="text-[10px] font-bold text-slate-400 block">
                              تحديث حالة التحصيل والمحفظة
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                            <Coins size={15} />
                          </div>
                        </button>
                      )}
                    </div>

                    {/* SECTION 2: DOCUMENTS & SHIPPING */}
                    <div className="py-2 space-y-0.5">
                      <div className="px-3 py-1.5">
                        <span className="text-[10px] font-black text-purple-600 dark:text-purple-400 uppercase tracking-widest block text-right">
                          📦 المستندات والشحن
                        </span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowOps(false);
                          onPrintInvoice();
                        }}
                        className="w-full text-right p-2.5 hover:bg-purple-50/80 dark:hover:bg-purple-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                      >
                        <div className="text-right flex-1">
                          <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-purple-600 dark:group-hover:text-purple-400">
                            طباعة الفاتورة للعميل
                          </span>
                          <span className="text-[10px] font-bold text-slate-400 block">
                            إصدار فاتورة ضريبية منسقة
                          </span>
                        </div>
                        <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                          <Printer size={15} />
                        </div>
                      </button>

                      {carrierActions.canPrintShippingWaybill && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowOps(false);
                            onPrintLabel();
                          }}
                          className="w-full text-right p-2.5 hover:bg-purple-50/80 dark:hover:bg-purple-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-purple-600 dark:group-hover:text-purple-400">
                              بوليصة الشحن والتجهيز
                            </span>
                            <span className="text-[10px] font-bold text-slate-400 block">
                              طباعة بوليصة ولصقة الطرد
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                            <LayoutList size={15} />
                          </div>
                        </button>
                      )}

                      {carrierActions.canStartExchangeOrReturn && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowOps(false);
                            onStartExchange();
                          }}
                          className="w-full text-right p-2.5 hover:bg-purple-50/80 dark:hover:bg-purple-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-purple-600 dark:group-hover:text-purple-400">
                              إنشاء استبدال أو مرتجع
                            </span>
                            <span className="text-[10px] font-bold text-slate-400 block">
                              فتح طلب بديل أو تسوية مرتجع
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                            <RefreshCcw size={15} />
                          </div>
                        </button>
                      )}
                    </div>

                    {/* SECTION 3: WHATSAPP API ACTIONS */}
                    {activeConfirmProvider === 'WhatsApp API' && (allowSendConfirmation || carrierActions.canSendCarrierTrackingNotification) && (
                      <div className="py-2 space-y-0.5 border-t border-slate-200 dark:border-white/5">
                        <div className="px-3 py-1.5">
                          <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest block text-right">
                            💬 WhatsApp API
                          </span>
                        </div>
                        {allowSendConfirmation && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowOps(false);
                              onSendWhatsAppAPI('confirm');
                            }}
                            className="w-full text-right p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                          >
                            <div className="text-right flex-1">
                              <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                                تأكيد الطلب تلقائياً
                              </span>
                              <span className="text-[10px] font-bold text-slate-400 block">
                                إرسال رسالة التأكيد عبر الـ API
                              </span>
                            </div>
                            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                              <CheckCircle2 size={15} />
                            </div>
                          </button>
                        )}
                        {carrierActions.canSendCarrierTrackingNotification && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowOps(false);
                              onSendWhatsAppAPI('shipping');
                            }}
                            className="w-full text-right p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                          >
                            <div className="text-right flex-1">
                              <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                                إرسال بيانات التتبع
                              </span>
                              <span className="text-[10px] font-bold text-slate-400 block">
                                إرسال رابط التتبع للعميل آلياً
                              </span>
                            </div>
                            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                              <Truck size={15} />
                            </div>
                          </button>
                        )}
                      </div>
                    )}

                    {/* SECTION 3B: CONFIRM IT ORDER API */}
                    {isConfirmItEnabled(settings) && allowSendConfirmation && (
                      <div className="py-2 space-y-0.5 border-t border-slate-200 dark:border-white/5">
                        <div className="px-3 py-1.5 flex items-center justify-between">
                          {order.confirmItSync?.status === "sent" || order.confirmItSync?.status === "already_exists" ? (
                            <span className="text-[9px] font-black bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                              تم الإرسال ✓
                            </span>
                          ) : order.confirmItSync?.status === "failed" ? (
                            <span className="text-[9px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-800">
                              فشل سابقاً
                            </span>
                          ) : null}
                          <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-400 uppercase tracking-widest block text-right">
                            ✅ Confirm It
                          </span>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowOps(false);
                            onSendToConfirmIt?.();
                          }}
                          disabled={isConfirmItLoading}
                          className="w-full text-right p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group disabled:opacity-50"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                              {isConfirmItLoading
                                ? "جاري الإرسال لـ Confirm It..."
                                : order.confirmItSync?.status === "sent" || order.confirmItSync?.status === "already_exists"
                                ? "إعادة الفحص / الإرسال لـ Confirm It"
                                : "إرسال إلى Confirm It (تأكيد آلي)"}
                            </span>
                            <span className="text-[10px] font-bold text-slate-400 block">
                              إرسال بيانات الطلب لتأكيد العميل عبر واتساب
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                            {isConfirmItLoading ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <CheckCircle2 size={15} />
                            )}
                          </div>
                        </button>
                      </div>
                    )}

                    {/* SECTION 3C: AKKED ORDER API */}
                    {isAkkedProviderEnabled(settings) && allowSendConfirmation && (
                      <div className="py-2 space-y-0.5 border-t border-slate-200 dark:border-white/5">
                        <div className="px-3 py-1.5 flex items-center justify-between">
                          {order.akkedSync?.status === "sent" ? (
                            <span className="text-[9px] font-black bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                              تم الإرسال ✓
                            </span>
                          ) : order.akkedSync?.status === "failed" ? (
                            <span className="text-[9px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-800">
                              فشل سابقاً
                            </span>
                          ) : null}
                          <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-400 uppercase tracking-widest block text-right">
                            ✅ أكد (Akked)
                          </span>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowOps(false);
                            onSendToAkked?.();
                          }}
                          disabled={isAkkedLoading}
                          className="w-full text-right p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group disabled:opacity-50"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                              {isAkkedLoading
                                ? "جاري الإرسال لـ أكد..."
                                : order.akkedSync?.status === "sent"
                                ? "إعادة الإرسال إلى أكد (Akked)"
                                : "إرسال إلى أكد (تأكيد آلي)"}
                            </span>
                            <span className="text-[10px] font-bold text-slate-400 block">
                              إرسال رسالة تأكيد الطلب عبر منصة أكد
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                            {isAkkedLoading ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <CheckCircle2 size={15} />
                            )}
                          </div>
                        </button>
                      </div>
                    )}

                    {/* SECTION: DYNAMIC SHIPPING CARRIER INTEGRATION */}
                    {(carrierActions.hasShipment || carrierActions.canDispatchToCarrier) && (() => {
                      const isTurbo = Boolean(
                        (order.shippingCompany && (
                          order.shippingCompany.toLowerCase().includes('turbo') ||
                          order.shippingCompany.includes('تربو') ||
                          order.shippingCompany.includes('توربو')
                        )) || order.turboTrackingNumber
                      );
                      const isBosta = Boolean(
                        (order.shippingCompany && (
                          order.shippingCompany.toLowerCase().includes('bosta') ||
                          order.shippingCompany.includes('بوسطة') ||
                          order.shippingCompany.includes('بوسطه')
                        )) || order.bostaDeliveryId || order.bostaTrackingNumber
                      );
                      const activeCarrierName = isTurbo ? 'تربو (Turbo)' : isBosta ? 'بوسطة (Bosta)' : (order.shippingCompany || 'شركة الشحن');
                      const trackingNum = order.turboTrackingNumber || order.bostaTrackingNumber || order.waybillNumber;

                      return (
                        <div className="py-2 space-y-0.5 border-t border-slate-200 dark:border-white/5">
                          <div className="px-3 py-1.5 flex items-center justify-between">
                            {trackingNum && (
                              <span className="text-[9px] font-mono font-bold bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-300 px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800">
                                #{trackingNum}
                              </span>
                            )}
                            <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest block text-right">
                              📦 {activeCarrierName}
                            </span>
                          </div>

                          {!carrierActions.hasShipment ? (
                            carrierActions.canDispatchToCarrier && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShowOps(false);
                                  onSendToBosta?.();
                                }}
                                disabled={isBostaLoading}
                                className="w-full text-right p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group disabled:opacity-50"
                              >
                                <div className="text-right flex-1">
                                  <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                                    {isBostaLoading ? `جاري الإرسال لـ ${activeCarrierName}...` : `إرسال إلى ${activeCarrierName} وتوليد البوليصة`}
                                  </span>
                                  <span className="text-[10px] font-bold text-slate-400 block">
                                    إنشاء الشحنة رسمياً وجلب رقم البوليصة AWB
                                  </span>
                                </div>
                                <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                                  <Truck size={15} className={isBostaLoading ? "animate-spin" : ""} />
                                </div>
                              </button>
                            )
                          ) : (
                            <>
                              {carrierActions.canPrintShippingWaybill && (
                                <div className="flex items-center gap-1 p-1.5 hover:bg-purple-50/50 dark:hover:bg-purple-500/10 rounded-xl transition-all">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setShowOps(false);
                                      onPrintBostaAwb?.();
                                    }}
                                    className="flex-1 text-right p-1 rounded-lg flex items-center justify-end gap-2.5 group"
                                  >
                                    <div className="text-right flex-1">
                                      <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-purple-600 dark:group-hover:text-purple-400">
                                        طباعة بوليصة {activeCarrierName}
                                      </span>
                                      <span className="text-[10px] font-bold text-slate-400 block">
                                        المقاس الافتراضي ({settings?.bostaConfig?.defaultAwbType || 'A4'})
                                      </span>
                                    </div>
                                    <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center flex-shrink-0">
                                      <Printer size={15} />
                                    </div>
                                  </button>
                                  <div className="flex flex-col gap-1 shrink-0">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setShowOps(false);
                                        onPrintBostaAwb?.('A6');
                                      }}
                                      className="px-2 py-0.5 text-[10px] font-black rounded-md bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800"
                                      title="طباعة حرارية طولية A6"
                                    >
                                      A6
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setShowOps(false);
                                        onPrintBostaAwb?.('A4');
                                      }}
                                      className="px-2 py-0.5 text-[10px] font-black rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                                      title="طباعة عريض A4"
                                    >
                                      A4
                                    </button>
                                  </div>
                                </div>
                              )}

                              {carrierActions.canTrackCarrierShipment && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShowOps(false);
                                    onTrackBosta?.();
                                  }}
                                  className="w-full text-right p-2.5 hover:bg-indigo-50/80 dark:hover:bg-indigo-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                                >
                                  <div className="text-right flex-1">
                                    <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                                      تتبع الشحنة المباشر في {activeCarrierName}
                                    </span>
                                    <span className="text-[10px] font-bold text-slate-400 block">
                                      استعلام لحظي عن مسار وحالة الطرد
                                    </span>
                                  </div>
                                  <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                                    <Search size={15} />
                                  </div>
                                </button>
                              )}

                              {carrierActions.canSyncWithCarrier && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShowOps(false);
                                    onSyncBosta?.();
                                  }}
                                  className="w-full text-right p-2.5 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                                >
                                  <div className="text-right flex-1">
                                    <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                                      مزامنة الحالة اللحظية من {activeCarrierName}
                                    </span>
                                    <span className="text-[10px] font-bold text-slate-400 block">
                                      تحديث حالة وتفاصيل الشحنة والعمولات فوراً
                                    </span>
                                  </div>
                                  <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                                    <RefreshCcw size={15} />
                                  </div>
                                </button>
                              )}

                              {isBosta && !isTurbo && carrierActions.canEditCarrierShipment && onEditBostaWaybill && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShowOps(false);
                                    onEditBostaWaybill();
                                  }}
                                  className="w-full text-right p-2.5 hover:bg-amber-50/80 dark:hover:bg-amber-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                                >
                                  <div className="text-right flex-1">
                                    <span className="text-xs font-black text-slate-800 dark:text-white block group-hover:text-amber-600 dark:group-hover:text-amber-400">
                                      تعديل بيانات البوليصة الحية في بوسطة
                                    </span>
                                    <span className="text-[10px] font-bold text-slate-400 block">
                                      تعديل مبلغ الـ COD أو العنوان أو الهاتف في بوسطة بدون إلغاء البوليصة
                                    </span>
                                  </div>
                                  <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                                    <Edit3 size={15} />
                                  </div>
                                </button>
                              )}

                              {carrierActions.canCancelCarrierShipment && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShowOps(false);
                                    onCancelBostaDelivery?.();
                                  }}
                                  disabled={isBostaLoading}
                                  className="w-full text-right p-2.5 hover:bg-rose-50/80 dark:hover:bg-rose-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group disabled:opacity-50"
                                >
                                  <div className="text-right flex-1">
                                    <span className="text-xs font-black text-rose-600 dark:text-rose-400 block group-hover:text-rose-700 dark:group-hover:text-rose-300">
                                      {isBostaLoading ? "جاري إلغاء الشحنة..." : `إلغاء الشحنة وحذف البوليصة من ${activeCarrierName}`}
                                    </span>
                                    <span className="text-[10px] font-bold text-rose-400 block">
                                      إلغاء الطلب رسمياً من {activeCarrierName} ومسح بيانات البوليصة
                                    </span>
                                  </div>
                                  <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                                    <Trash2 size={15} className={isBostaLoading ? "animate-spin" : ""} />
                                  </div>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })()}

                    {/* SECTION 3: MANAGEMENT & DELETION */}
                    <div className="pt-2 space-y-0.5">
                      {onToggleArchive && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowOps(false);
                            onToggleArchive();
                          }}
                          className="w-full text-right p-2.5 hover:bg-amber-50 dark:hover:bg-amber-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-amber-700 dark:text-amber-400 block">
                              {isOrderArchived(order) ? "استعادة الطلب من الأرشيف" : "أرشفة الطلب بنفس حالته"}
                            </span>
                            <span className="text-[10px] font-bold text-amber-600/80 dark:text-amber-400/70 block">
                              {isOrderArchived(order)
                                ? "إعادة الطلب للقائمة النشطة بنفس حالته الحالية"
                                : "نقل للأرشيف مع الاحتفاظ بالحالة والحسابات كما هي"}
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                            <Archive size={15} />
                          </div>
                        </button>
                      )}
                      {isSheetReconciledOrder(order) && isOrderArchived(order) ? (
                        <div
                          className="w-full text-right p-2.5 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 rounded-xl flex items-center justify-end gap-3 cursor-not-allowed"
                          title="هذا الأوردر معتمد من شركة الشحن ومقفول ضد الحذف النهائي"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-amber-800 dark:text-amber-300 block">
                              معتمد من شركة الشحن
                            </span>
                            <span className="text-[10px] font-bold text-amber-700/80 dark:text-amber-400/80 block">
                              السجل محمي ضد الحذف النهائي
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
                            <Lock size={15} />
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowOps(false);
                            onDelete();
                          }}
                          className="w-full text-right p-2.5 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-xl flex items-center justify-end gap-3 transition-all group"
                        >
                          <div className="text-right flex-1">
                            <span className="text-xs font-black text-rose-600 dark:text-rose-400 block">
                              {isOrderArchived(order) ? "حذف الطلب نهائياً من الأرشيف" : "حذف الطلب (نقل للأرشيف)"}
                            </span>
                            <span className="text-[10px] font-bold text-rose-400/80 block">
                              {isOrderArchived(order)
                                ? "مسح السجل نهائياً وعكس حركات المحفظة ورد المخزون"
                                : "نقل الطلب إلى الأرشيف بنفس حالته مع إمكانية استعادته"}
                            </span>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                            <Trash2 size={15} />
                          </div>
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </td>
      </tr>
      <AnimatePresence>
        {isExpanded && (
          <tr className="border-b border-indigo-100/50 dark:border-indigo-500/10 bg-indigo-50/30 dark:bg-indigo-500/5 relative before:absolute before:inset-y-0 before:right-0 before:w-1 before:bg-indigo-500">
            <td colSpan={12} className="p-0 border-none">
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="flex flex-col md:flex-row gap-6 p-6 md:p-8">
                  <div className="flex-1">
                    <ProductDetailsList order={order} />
                  </div>
                  <div className="w-full md:w-[350px]">
                    <ProfitBreakdown
                      order={order}
                      settings={settings}
                      onToggleFlexShipPaid={onToggleFlexShipPaid}
                    />
                  </div>
                </div>
              </motion.div>
            </td>
          </tr>
        )}
      </AnimatePresence>
    </>
  );
};

const KanbanView: React.FC<{
  orders: Order[];
  onStatusChange: (id: string, newStatus: OrderStatus) => void;
  onEdit: (order: Order) => void;
  onShowOperations360?: (order: Order) => void;
  settings: Settings;
  treasury?: any;
}> = ({ orders, onStatusChange, onEdit, onShowOperations360, settings, treasury }) => {
  const [activeStatusDropdown, setActiveStatusDropdown] = useState<string | null>(null);
  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);

  const columns: OrderStatus[] = [
    "في_انتظار_المكالمة",
    "جاري_المراجعة",
    "قيد_التنفيذ",
    "تم_الارسال",
    "تم_التحصيل",
    "مرتجع",
    "فشل_التوصيل",
    "ملغي",
  ];

  const statusColors: Record<OrderStatus, string> = {
    في_انتظار_المكالمة: "border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    جاري_المراجعة: "border-purple-500 bg-purple-500/10 text-purple-700 dark:text-purple-300",
    قيد_التنفيذ: "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    تم_الارسال: "border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    قيد_الشحن: "border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    تم_توصيلها: "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    تم_التوصيل: "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    تم_التحصيل: "border-teal-500 bg-teal-500/10 text-teal-700 dark:text-teal-300",
    مدفوعة: "border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300",
    مرتجع: "border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300",
    مرتجع_بعد_الاستلام: "border-orange-500 bg-orange-500/10 text-orange-700 dark:text-orange-300",
    تم_الاستبدال: "border-slate-500 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    مرتجع_جزئي: "border-orange-500 bg-orange-500/10 text-orange-700 dark:text-orange-300",
    فشل_التوصيل: "border-rose-600 bg-rose-600/10 text-rose-700 dark:text-rose-300",
    تمت_الاعادة_لشركة_الشحن: "border-rose-800 bg-rose-800/10 text-rose-800 dark:text-rose-300",
    ملغي: "border-slate-500 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    مؤرشف: "border-slate-500 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    مؤجل: "border-amber-600 bg-amber-600/10 text-amber-700 dark:text-amber-300",
    مجدول: "border-indigo-600 bg-indigo-600/10 text-indigo-700 dark:text-indigo-300",
    مؤكد: "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  };

  return (
    <div className="flex gap-6 p-4 md:p-6 overflow-x-auto min-h-[75vh] no-scrollbar scroll-smooth">
      {columns.map((status, idx) => {
        const columnOrders = orders.filter((o) => o.status === status);
        const columnTotalSum = columnOrders.reduce(
          (sum, o) => sum + (Number(o.totalAmountOverride ?? o.productPrice) || 0),
          0,
        );

        const isDraggingOverThis = dragOverColumn === status;
        return (
          <div
            key={status}
            className={`flex-shrink-0 w-[350px] flex flex-col gap-4 rounded-[2rem] p-1.5 transition-all duration-200 ${
              isDraggingOverThis
                ? "bg-indigo-500/10 dark:bg-indigo-500/20 ring-2 ring-indigo-500 ring-dashed scale-[1.01]"
                : ""
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dragOverColumn !== status) setDragOverColumn(status);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) return;
              if (dragOverColumn === status) setDragOverColumn(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const orderId = e.dataTransfer.getData("orderId") || draggedOrderId;
              setDragOverColumn(null);
              setDraggedOrderId(null);
              if (orderId) {
                onStatusChange(orderId, status);
              }
            }}
          >
            {/* Upgraded Column Header with Stats */}
            <div
              className={`p-4 rounded-[1.75rem] border-t-4 shadow-sm ${statusColors[status].split(" ")[0]} bg-white/95 dark:bg-[#0f1523]/95 backdrop-blur-xl border border-x-slate-200/80 border-b-slate-200/80 dark:border-x-white/10 dark:border-b-white/10 flex flex-col gap-2`}
            >
              <div className="flex justify-between items-center">
                <h3 className="font-black text-slate-900 dark:text-white text-sm tracking-tight flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${statusColors[status].split(" ")[0].replace("border-", "bg-")}`}></span>
                  <span>{ORDER_STATUS_METADATA[status]?.label || status.replace(/_/g, " ")}</span>
                </h3>
                <span className="bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-xl text-xs font-black text-slate-700 dark:text-slate-300 shadow-inner">
                  {columnOrders.length} طلب
                </span>
              </div>
              <div className="flex justify-between items-center text-[11px] font-bold text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-200 dark:border-white/5">
                <span>إجمالي القيمة:</span>
                <span className="font-black text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {columnTotalSum.toLocaleString()} <span className="text-[10px] font-normal">ج.م</span>
                </span>
              </div>
            </div>

            {/* Column Cards Container */}
            <div className="flex-1 space-y-3.5">
              {columnOrders.map((order, oIdx) => {
                const safeTax = Number(order.tax) || 0;
                const safeAdvance = Number(order.advancePayment) || 0;
                const isSheetLocked = isSheetReconciledOrder(order);
                return (
                  <motion.div
                    key={order.id}
                    layoutId={order.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.05 + oIdx * 0.03 }}
                    draggable={!isSheetLocked}
                    onDragStart={(e) => {
                      if (isSheetLocked) {
                        e.preventDefault();
                        return;
                      }
                      (e as any).dataTransfer.setData("orderId", order.id);
                      setDraggedOrderId(order.id);
                    }}
                    onDragEnd={() => {
                      setDraggedOrderId(null);
                      setDragOverColumn(null);
                    }}
                    className={`bg-white/90 dark:bg-[#0f1523]/90 backdrop-blur-md p-5 rounded-[1.75rem] border border-slate-200/70 dark:border-white/10 shadow-sm hover:shadow-xl hover:-translate-y-1 hover:border-indigo-300 dark:hover:border-indigo-500/40 transition-all ${
                      isSheetLocked ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
                    } group relative overflow-visible ${
                      draggedOrderId === order.id ? "opacity-40 scale-95" : ""
                    }`}
                    onClick={() => onEdit(order)}
                  >
                  {/* Left status color accent line */}
                  <div
                    className={`absolute top-0 right-0 w-1.5 h-full rounded-r-[1.75rem] opacity-70 ${statusColors[status].split(" ")[0].replace("border-", "bg-")}`}
                  ></div>

                  {/* Top Bar: Order number & Payment pill */}
                  <div className="flex justify-between items-center mb-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-black text-slate-900 dark:text-white font-mono bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-lg">
                        #{order.orderNumber || order.id.slice(0, 5)}
                      </span>
                      {isSheetLocked && (
                        <span
                          className="inline-flex items-center gap-1 text-[9px] font-black bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800/50"
                          title="الحالة مقفولة — معتمدة آلياً من شركة الشحن"
                        >
                          <Lock size={9} />
                          موثق من الناقل
                        </span>
                      )}
                      {order.paymentStatus === "مدفوع" ? (
                        <span className="text-[9px] font-black bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 px-2 py-0.5 rounded-md border border-emerald-500/20">
                          ✓ مدفوع
                        </span>
                      ) : (
                        <span className="text-[9px] font-black bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 px-2 py-0.5 rounded-md border border-amber-500/20">
                          ⏳ معلق
                        </span>
                      )}
                      {order.codOperations && (() => {
                        const m = getOrderLifecycleBadgeMeta(order.codOperations.lifecycleStage);
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onShowOperations360?.(order);
                            }}
                            className={`text-[9px] font-black px-2 py-0.5 rounded-md border cursor-pointer ${
                              m.tone === 'emerald'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : m.tone === 'rose'
                                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                            }`}
                          >
                            {m.shortLabel}
                          </button>
                        );
                      })()}
                    </div>

                    <div className="flex gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          window.open(`https://wa.me/${order.customerPhone.replace(/\D/g, "")}`, "_blank");
                        }}
                        className="p-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-lg transition-colors shadow-2xs"
                        title="مراسلة واتساب"
                      >
                        <MessageCircle size={13} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          window.open(`tel:${order.customerPhone}`);
                        }}
                        className="p-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-lg transition-colors shadow-2xs"
                        title="اتصال مباشر"
                      >
                        <Phone size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Customer & Product */}
                  <h4 className="font-black text-slate-900 dark:text-white text-sm mb-1 line-clamp-1">
                    {getCustomerDisplayName(order.customerName)}
                  </h4>
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-3 line-clamp-1 bg-slate-50 dark:bg-slate-800/40 px-2.5 py-1 rounded-xl">
                    📦 {order.productName || "منتج عام"} <span className="opacity-60 font-normal">({order.items?.length || 1} أصناف)</span>
                  </p>

                  {/* Financial & Location Bottom Bar */}
                  <div className="flex justify-between items-center flex-row-reverse border-t border-slate-200 dark:border-white/5 pt-3">
                    <div className="flex items-baseline gap-1">
                      <span className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                        {(order.totalAmountOverride ?? order.productPrice).toLocaleString()}
                      </span>
                      <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400">
                        ج.م
                      </span>
                    </div>
                    <div className="flex items-center gap-1 px-2 py-1 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                      <MapPin size={11} className="text-indigo-500" />
                      <span className="text-[10px] font-black text-slate-600 dark:text-slate-300">
                        {order.governorate || order.shippingArea?.split("-")[0] || "---"}
                      </span>
                    </div>
                  </div>

                  {safeTax > 0 && (
                    <div className="mt-2 flex items-center justify-end gap-1 px-2 py-1 bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 rounded-lg text-[10px] font-black w-max ml-auto">
                      <Receipt size={11} />
                      <span>ضريبة: {safeTax.toLocaleString()} ج.م</span>
                    </div>
                  )}
                  {safeAdvance > 0 && (
                    <div className="mt-2 flex flex-col items-end gap-0.5 px-2 py-1 bg-teal-50 dark:bg-teal-900/20 text-teal-700 dark:text-teal-300 rounded-lg text-[10px] font-black w-max ml-auto border border-teal-200/50 dark:border-teal-800/40">
                      <div className="flex items-center gap-1">
                        <Coins size={11} />
                        <span>عربون مقدم: -{safeAdvance.toLocaleString()} ج.م</span>
                      </div>
                      <span className="text-[9px] font-bold opacity-90">في عهدة: {getAdvancePaymentCustodyName(order, settings, treasury)}</span>
                    </div>
                  )}

                  {/* Assigned Employee Tag if available */}
                  {order.assignedToName && (
                    <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-white/5 flex items-center justify-end gap-1.5 text-[10px] font-bold text-slate-400">
                      <span>👤 مسؤول التوصيل: <strong className="text-slate-600 dark:text-slate-300">{order.assignedToName}</strong></span>
                    </div>
                  )}
                </motion.div>
              );
            })}

              {/* Clean Executive Empty State */}
              {columnOrders.length === 0 && (
                <div className="h-40 border-2 border-dashed border-slate-200/80 dark:border-white/10 rounded-[1.75rem] flex flex-col items-center justify-center gap-2 text-slate-400 dark:text-slate-600 p-6 text-center bg-white/40 dark:bg-slate-900/40">
                  <Package size={24} className="opacity-40" />
                  <span className="text-xs font-black text-slate-500 dark:text-slate-400">لا توجد شحنات هنا حالياً</span>
                  <span className="text-[10px] font-bold opacity-60">سيتم إدراج الطلبات تلقائياً فور انتقالها لهذه المرحلة</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

const AuditLogModal: React.FC<{ order: Order; onClose: () => void }> = ({
  order,
  onClose,
}) => {
  const [filter, setFilter] = useState<'all' | 'creation' | 'confirmation' | 'shipping' | 'financial' | 'status'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedFullLog, setCopiedFullLog] = useState(false);

  const effectiveWaybill = order.waybillNumber || order.bostaTrackingNumber || '';
  const orderNumLabel = order.orderNumber || order.id.slice(0, 6);

  const creatorName = useMemo(() => {
    const existingCreateLog = (order.auditLogs || []).find((l) =>
      String(l.action || '').includes('إنشاء الأوردر') || String(l.action || '').includes('إنشاء الطلب')
    );
    const raw =
      order.createdBy ||
      (order as any).createdByName ||
      (order as any).salesEmployee ||
      existingCreateLog?.userName ||
      existingCreateLog?.userEmail ||
      order.assignedToName ||
      'إدارة المتجر';
    return String(raw).trim() || 'إدارة المتجر';
  }, [order]);

  const creatorInitials = useMemo(() => {
    const parts = creatorName.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`;
    return creatorName.slice(0, 2);
  }, [creatorName]);

  type UnifiedAuditEntry = {
    id: string;
    action: string;
    details: string;
    timestamp: string;
    actor: string;
    category: 'creation' | 'confirmation' | 'shipping' | 'financial' | 'status' | 'other';
    waybillRef?: string;
    isCreation?: boolean;
  };

  const unifiedLogs = useMemo<UnifiedAuditEntry[]>(() => {
    const list: UnifiedAuditEntry[] = [];
    const rawLogs = Array.isArray(order.auditLogs) ? order.auditLogs : [];

    const classifyEntry = (action: string, details: string): UnifiedAuditEntry['category'] => {
      const txt = `${action} ${details}`.toLowerCase();
      if (txt.includes('إنشاء الأوردر') || txt.includes('إنشاء الطلب') || txt.includes('تسجيل الطلب')) return 'creation';
      if (txt.includes('بوليصة') || txt.includes('شحنة') || txt.includes('بوسطة') || txt.includes('تربو') || txt.includes('شحن')) return 'shipping';
      if (txt.includes('confirm it') || txt.includes('akked') || txt.includes('أكد') || txt.includes('تأكيد')) return 'confirmation';
      if (txt.includes('مالي') || txt.includes('سعر') || txt.includes('عربون') || txt.includes('خصم') || txt.includes('تحصيل') || txt.includes('سحب') || txt.includes('إيداع') || txt.includes('تأمين')) return 'financial';
      if (txt.includes('حالة') || txt.includes('تغيير')) return 'status';
      return 'other';
    };

    // 1. Always guarantee the foundational Order Creation entry with creator's exact name
    const existingCreationLog = rawLogs.find((l) => {
      const act = String(l.action || '');
      return act.includes('إنشاء الأوردر') || act.includes('إنشاء الطلب');
    });

    if (!existingCreationLog) {
      const itemsSummary =
        Array.isArray(order.items) && order.items.length > 0
          ? order.items.map((it) => `${it.name} × ${it.quantity || 1}`).join(' + ')
          : order.productName || '';
      const totalVal = Number(order.totalPrice || order.productPrice || 0);
      list.push({
        id: `origin_create_${order.id}`,
        action: `إنشاء الأوردر #${orderNumLabel}`,
        details: `تم إنشاء وتسجيل الطلب للعميل ${order.customerName || '—'} (${order.customerPhone || '—'})${itemsSummary ? ` • المنتجات: ${itemsSummary}` : ''} • الإجمالي: ${totalVal.toLocaleString()} ج.م • شركة الشحن: ${order.shippingCompany || 'بوسطة'}`,
        timestamp: (order as any).createdAt || order.date || new Date().toISOString(),
        actor: creatorName,
        category: 'creation',
        isCreation: true,
      });
    }

    // 2. Existing auditLogs
    rawLogs.forEach((log, idx) => {
      const act = log.action || 'إجراء بالنظام';
      const det = log.details || '';
      const cat = classifyEntry(act, det);
      const isCreate = cat === 'creation';
      const wbMatch = det.match(/\b(\d{8,14})\b/);
      list.push({
        id: log.id || `audit_${idx}_${log.timestamp}`,
        action: act,
        details: det,
        timestamp: log.timestamp || order.date || new Date().toISOString(),
        actor: isCreate
          ? (log.userName || log.userEmail || creatorName)
          : (log.userName || log.userEmail || 'النظام التلقائي'),
        category: cat,
        waybillRef: wbMatch?.[1] || (cat === 'shipping' && effectiveWaybill ? effectiveWaybill : undefined),
        isCreation: isCreate,
      });
    });

    // 3. Explicit confirmationLogs if any
    (order.confirmationLogs || []).forEach((clog, idx) => {
      list.push({
        id: `clog_${idx}_${clog.timestamp}`,
        action: `محاولة تأكيد العميل (${clog.action})`,
        details: clog.notes || 'تم تسجيل متابعة/تأكيد مع العميل',
        timestamp: clog.timestamp,
        actor: clog.userName || 'موظف التأكيد',
        category: 'confirmation',
      });
    });

    // 4. Confirm It / Akked milestones if not already represented
    const hasConfirmItInRaw = rawLogs.some((l) => `${l.action} ${l.details}`.toLowerCase().includes('confirm it'));
    const hasAkkedInRaw = rawLogs.some((l) => `${l.action} ${l.details}`.toLowerCase().includes('akked') || `${l.action}`.includes('أكد'));

    if (order.confirmItSync?.sentAt && !hasConfirmItInRaw) {
      list.push({
        id: `ci_sent_${order.id}`,
        action: 'إرسال الطلب للتأكيد عبر Confirm It',
        details: order.confirmItSync.confirmItOrderId
          ? `تم إرسال الطلب للعميل عبر Confirm It (مرجع #${order.confirmItSync.confirmItOrderId})`
          : 'تم إرسال الطلب لتأكيد العميل عبر Confirm It',
        timestamp: order.confirmItSync.sentAt,
        actor: 'Confirm It Bot',
        category: 'confirmation',
      });
    }
    if (order.akkedSync?.sentAt && !hasAkkedInRaw) {
      list.push({
        id: `ak_sent_${order.id}`,
        action: 'إرسال الطلب للتأكيد عبر أكد (Akked)',
        details: 'تم إرسال رسالة التأكيد التفاعلية للعميل عبر تطبيق أكد',
        timestamp: order.akkedSync.sentAt,
        actor: 'Akked API',
        category: 'confirmation',
      });
    }

    // 5. Carrier shipmentTimeline checkpoints (avoiding duplicates with auditLogs)
    (order.shipmentTimeline || []).forEach((ev, idx) => {
      list.push({
        id: `ship_${idx}_${ev.eventAt || ev.receivedAt}`,
        action: `تحديث شركة الشحن (${ev.carrier || order.shippingCompany || 'بوسطة'}): ${ev.externalStatus}`,
        details: ev.reason || (ev.trackingNumber ? `تحديث حالة البوليصة #${ev.trackingNumber}` : 'تحديث تلقائي لحالة الشحنة'),
        timestamp: ev.eventAt || ev.receivedAt || order.updatedAt || order.date,
        actor: `${ev.carrier || order.shippingCompany || 'شركة الشحن'} (${ev.source === 'webhook' ? 'Webhook' : 'مزامنة'})`,
        category: 'shipping',
        waybillRef: ev.trackingNumber || effectiveWaybill || undefined,
      });
    });

    // Sort chronologically — always keep Order Creation first in ascending order
    return list.sort((a, b) => {
      if (a.isCreation && !b.isCreation) return -1;
      if (!a.isCreation && b.isCreation) return 1;
      const ta = new Date(a.timestamp).getTime() || 0;
      const tb = new Date(b.timestamp).getTime() || 0;
      return ta - tb;
    });
  }, [order, creatorName, effectiveWaybill, orderNumLabel]);

  const categoryCounts = useMemo(() => {
    const counts = { all: unifiedLogs.length, creation: 0, confirmation: 0, shipping: 0, financial: 0, status: 0 };
    unifiedLogs.forEach((l) => {
      if (l.category in counts) {
        (counts as any)[l.category] += 1;
      }
    });
    return counts;
  }, [unifiedLogs]);

  const displayedLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = unifiedLogs.filter((log) => {
      if (filter !== 'all' && log.category !== filter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.actor.toLowerCase().includes(q) ||
        (log.waybillRef || '').toLowerCase().includes(q)
      );
    });
    return sortOrder === 'asc' ? filtered : [...filtered].reverse();
  }, [unifiedLogs, filter, searchQuery, sortOrder]);

  // 4-Stage Visual Order Journey status
  const isConfirmedStageDone = Boolean(
    order.confirmedAt ||
    order.confirmItSync?.remoteStatus === 'confirmed' ||
    order.akkedSync?.remoteStatus === 'confirmed' ||
    unifiedLogs.some((l) => l.category === 'confirmation' && (l.action.includes('تأكيد') || l.details.includes('تأكيد'))) ||
    ['تم_التاكيد', 'قيد_التنفيذ', 'جاري_الشحن', 'تم_الارسال', 'قيد_التوصيل', 'تم_التوصيل', 'تم_التحصيل'].includes(order.status)
  );
  const isShippedStageDone = Boolean(
    effectiveWaybill ||
    ['جاري_الشحن', 'تم_الارسال', 'قيد_التوصيل', 'تم_التوصيل', 'تم_التحصيل'].includes(order.status)
  );
  const isDeliveredStageDone = ['تم_التوصيل', 'تم_التحصيل'].includes(order.status);

  const formatAuditTimestamp = (ts: string) => {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  };

  const handleCopyValue = (text: string, id: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleCopyFullAudit = () => {
    const lines = [
      `سجل التدقيق الكامل — طلب #${orderNumLabel}`,
      `العميل: ${order.customerName} (${order.customerPhone})`,
      `أنشأ الأوردر: ${creatorName}`,
      ...(effectiveWaybill ? [`رقم البوليصة: ${effectiveWaybill}`] : []),
      `الحالة الحالية: ${order.status.replace(/_/g, ' ')}`,
      `----------------------------------------`,
      ...unifiedLogs.map((l, i) => `${i + 1}. [${formatAuditTimestamp(l.timestamp)}] ${l.action}\n   ${l.details}\n   بواسطة: ${l.actor}`),
    ];
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
    setCopiedFullLog(true);
    setTimeout(() => setCopiedFullLog(false), 2000);
  };

  const handlePrintAudit = () => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    const rowsHtml = unifiedLogs
      .map(
        (l, idx) => `
          <tr>
            <td style="padding:8px;border:1px solid #e2e8f0;text-align:center;font-weight:700;">${idx + 1}</td>
            <td style="padding:8px;border:1px solid #e2e8f0;font-weight:700;">${l.action}</td>
            <td style="padding:8px;border:1px solid #e2e8f0;">${l.details}</td>
            <td style="padding:8px;border:1px solid #e2e8f0;font-weight:700;">${l.actor}</td>
            <td style="padding:8px;border:1px solid #e2e8f0;direction:ltr;text-align:right;">${formatAuditTimestamp(l.timestamp)}</td>
          </tr>`
      )
      .join('');
    doc.open();
    doc.write(`
      <html dir="rtl" lang="ar">
        <head>
          <meta charset="utf-8" />
          <title>سجل التدقيق - طلب #${orderNumLabel}</title>
          <style>
            body { font-family: Tahoma, Arial, sans-serif; padding: 24px; color: #0f172a; }
            h1 { margin: 0 0 6px; font-size: 20px; }
            .meta { color: #475569; font-size: 13px; margin-bottom: 18px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th { background: #f1f5f9; padding: 9px 8px; border: 1px solid #cbd5e1; text-align: right; }
          </style>
        </head>
        <body>
          <h1>سجل التدقيق وتاريخ الحالات — طلب #${orderNumLabel}</h1>
          <div class="meta">
            <strong>منشئ الأوردر:</strong> ${creatorName} &nbsp;|&nbsp;
            <strong>العميل:</strong> ${order.customerName} (${order.customerPhone})
            ${effectiveWaybill ? `&nbsp;|&nbsp; <strong>البوليصة:</strong> ${effectiveWaybill}` : ''}
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>الإجراء</th>
                <th>التفاصيل</th>
                <th>المستخدم / المصدر</th>
                <th>التاريخ والوقت</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </body>
      </html>
    `);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }, 200);
  };

  const filterOptions: Array<{
    key: 'all' | 'creation' | 'confirmation' | 'shipping' | 'financial' | 'status';
    label: string;
    count: number;
    activeCls: string;
  }> = [
    { key: 'all', label: 'الكل', count: categoryCounts.all, activeCls: 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm' },
    { key: 'creation', label: 'الإنشاء', count: categoryCounts.creation, activeCls: 'bg-indigo-600 text-white shadow-sm' },
    { key: 'confirmation', label: 'تأكيد العميل', count: categoryCounts.confirmation, activeCls: 'bg-teal-600 text-white shadow-sm' },
    { key: 'shipping', label: 'بوليصة وشحن', count: categoryCounts.shipping, activeCls: 'bg-purple-600 text-white shadow-sm' },
    { key: 'financial', label: 'تعديلات مالية', count: categoryCounts.financial, activeCls: 'bg-emerald-600 text-white shadow-sm' },
    { key: 'status', label: 'تغييرات الحالة', count: categoryCounts.status, activeCls: 'bg-amber-600 text-white shadow-sm' },
  ];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        dir="rtl"
        className="bg-white dark:bg-[#0b101d] w-full max-w-4xl rounded-[2rem] overflow-hidden shadow-2xl border border-slate-200/90 dark:border-white/10 flex flex-col max-h-[90vh]"
      >
        {/* Top Executive Header */}
        <div className="relative p-5 sm:p-6 bg-gradient-to-l from-indigo-600/[0.07] via-slate-50 to-emerald-500/[0.06] dark:from-indigo-500/15 dark:via-[#0f1629] dark:to-emerald-500/10 border-b border-slate-200/80 dark:border-white/10 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
                <History size={22} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                    سجل التدقيق الكامل
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-black font-mono">
                    #{orderNumLabel}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-500/30 text-[11px] font-black">
                    {order.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-1 truncate">
                  العميل: <span className="text-slate-800 dark:text-slate-200">{order.customerName}</span> • {order.customerPhone}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyFullAudit}
                title="نسخ السجل الكامل"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-white dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/10 hover:border-indigo-400 dark:hover:border-indigo-500/50 transition-all shadow-2xs"
              >
                {copiedFullLog ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                <span className="hidden sm:inline">{copiedFullLog ? 'تم النسخ' : 'نسخ السجل'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrintAudit}
                title="طباعة سجل التدقيق"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-white dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/10 hover:border-indigo-400 dark:hover:border-indigo-500/50 transition-all shadow-2xs"
              >
                <Printer size={14} />
                <span className="hidden sm:inline">طباعة</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 rounded-xl transition-colors border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-800/90"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Creator Hero Strip + Waybill Quick Pill */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-2xl bg-white/90 dark:bg-[#11192e]/90 border border-slate-200/80 dark:border-white/10 shadow-2xs">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-black text-xs flex items-center justify-center shadow-sm shrink-0">
                {creatorInitials}
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 block leading-none mb-0.5">
                  منشئ الأوردر (أول خطوة)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-black text-slate-900 dark:text-white truncate">
                    {creatorName}
                  </span>
                  <span className="text-[11px] font-bold text-slate-400 font-mono">
                    • {formatAuditTimestamp((order as any).createdAt || order.date)}
                  </span>
                </div>
              </div>
            </div>

            {effectiveWaybill && (
              <button
                type="button"
                onClick={() => handleCopyValue(effectiveWaybill, 'header_wb')}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-200/80 dark:border-purple-500/30 text-xs font-black hover:bg-purple-100 dark:hover:bg-purple-500/25 transition-colors"
              >
                <Truck size={14} />
                <span className="font-mono">{effectiveWaybill}</span>
                {copiedId === 'header_wb' ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} className="opacity-70" />}
              </button>
            )}
          </div>

          {/* 4-Stage Visual Order Journey Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { title: '1. إنشاء الأوردر', sub: creatorName, done: true, icon: Sparkles },
              { title: '2. تأكيد العميل', sub: isConfirmedStageDone ? 'تم التأكيد' : 'بانتظار التأكيد', done: isConfirmedStageDone, icon: CheckCircle2 },
              { title: '3. الشحن والبوليصة', sub: effectiveWaybill ? `#${effectiveWaybill}` : 'لم يُشحن بعد', done: isShippedStageDone, icon: Truck },
              { title: '4. التسليم والتحصيل', sub: isDeliveredStageDone ? 'مكتمل ومسلّم' : order.status.replace(/_/g, ' '), done: isDeliveredStageDone, icon: PackageCheck },
            ].map((stage, i) => {
              const IconComp = stage.icon;
              return (
                <div
                  key={i}
                  className={`px-3 py-2 rounded-xl border transition-all flex items-center gap-2.5 ${
                    stage.done
                      ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200/80 dark:border-emerald-500/25'
                      : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/70 dark:border-white/5 opacity-75'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      stage.done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <IconComp size={14} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-black text-slate-800 dark:text-slate-100 block truncate">
                      {stage.title}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block truncate">
                      {stage.sub}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Search + Sort + Filter Chips */}
          <div className="flex flex-col gap-2.5 pt-1">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search size={15} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث باسم الموظف، رقم البوليصة، أو تفاصيل الحركة..."
                  className="w-full pr-10 pl-3 py-2 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200/90 dark:border-white/10 text-xs font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-all"
                />
              </div>
              <button
                type="button"
                onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200/90 dark:border-white/10 text-xs font-black text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition-all shrink-0"
              >
                <ArrowRightLeft size={14} className="text-indigo-500" />
                <span>{sortOrder === 'asc' ? 'الترتيب: من أول الإنشاء' : 'الترتيب: الأحدث أولاً'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {filterOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
                  className={`px-3 py-1.5 rounded-xl font-black text-[11px] transition-all whitespace-nowrap flex items-center gap-1.5 ${
                    filter === opt.key
                      ? opt.activeCls
                      : 'bg-white dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-white/5'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono ${filter === opt.key ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'}`}>
                    {opt.count}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Timeline Feed */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 custom-scrollbar bg-slate-50/40 dark:bg-[#080c17]">
          {displayedLogs.length > 0 ? (
            <div className="space-y-4 relative before:absolute before:right-[1.15rem] before:top-5 before:bottom-5 before:w-0.5 before:bg-gradient-to-b before:from-emerald-400/70 before:via-indigo-300/60 before:to-slate-200 dark:before:from-emerald-500/50 dark:before:via-indigo-500/40 dark:before:to-slate-800">
              {displayedLogs.map((log, idx) => {
                const stepNumber = sortOrder === 'asc' ? idx + 1 : displayedLogs.length - idx;
                const isCreation = log.category === 'creation' || log.isCreation;
                const isConfirm = log.category === 'confirmation';
                const isShip = log.category === 'shipping';
                const isFin = log.category === 'financial';
                const isStatus = log.category === 'status';

                const dotCls = isCreation
                  ? 'bg-emerald-600 text-white ring-4 ring-emerald-500/15'
                  : isConfirm
                    ? 'bg-teal-600 text-white ring-4 ring-teal-500/15'
                    : isShip
                      ? 'bg-purple-600 text-white ring-4 ring-purple-500/15'
                      : isFin
                        ? 'bg-amber-600 text-white ring-4 ring-amber-500/15'
                        : isStatus
                          ? 'bg-indigo-600 text-white ring-4 ring-indigo-500/15'
                          : 'bg-slate-600 text-white';

                const badgeCls = isCreation
                  ? 'bg-emerald-100/90 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-500/30'
                  : isConfirm
                    ? 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300 border border-teal-200/70 dark:border-teal-500/25'
                    : isShip
                      ? 'bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300 border border-purple-200/70 dark:border-purple-500/25'
                      : isFin
                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 border border-amber-200/70 dark:border-amber-500/25'
                        : isStatus
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-500/25'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

                const StepIcon = isCreation
                  ? Sparkles
                  : isConfirm
                    ? CheckCircle2
                    : isShip
                      ? Truck
                      : isFin
                        ? Coins
                        : RefreshCcw;

                return (
                  <div key={log.id} className="relative pr-12 group">
                    <div
                      className={`absolute right-0 top-4 w-9 h-9 rounded-2xl border-2 border-white dark:border-[#080c17] flex items-center justify-center z-10 shadow-sm ${dotCls}`}
                    >
                      <StepIcon size={15} />
                    </div>

                    <div
                      className={`p-4 sm:p-5 rounded-2xl border transition-all shadow-2xs ${
                        isCreation
                          ? 'bg-gradient-to-l from-emerald-50/80 via-white to-white dark:from-emerald-950/30 dark:via-[#0f1629] dark:to-[#0f1629] border-emerald-200/90 dark:border-emerald-500/30'
                          : 'bg-white dark:bg-[#0f1629] border-slate-200/80 dark:border-white/10 hover:border-indigo-300 dark:hover:border-indigo-500/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-black font-mono px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            #{stepNumber}
                          </span>
                          <span className={`px-3 py-1 rounded-xl text-xs font-black ${badgeCls}`}>
                            {log.action}
                          </span>
                          {log.waybillRef && (
                            <button
                              type="button"
                              onClick={() => handleCopyValue(log.waybillRef!, log.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-200/70 dark:border-purple-500/25 text-[11px] font-black font-mono hover:bg-purple-100 transition-colors"
                            >
                              <span>{log.waybillRef}</span>
                              {copiedId === log.id ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                            </button>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 font-mono">
                          <Clock size={12} className="opacity-70" />
                          {formatAuditTimestamp(log.timestamp)}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 leading-relaxed mb-3">
                        {log.details}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-white/5">
                        <div className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-black ${
                            isCreation
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}>
                            <UserIcon size={12} />
                          </div>
                          <span>{isCreation ? 'أنشأ الأوردر:' : 'بواسطة:'}</span>
                          <strong className={`font-black ${isCreation ? 'text-emerald-700 dark:text-emerald-300 text-xs' : 'text-slate-800 dark:text-slate-200'}`}>
                            {log.actor}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-16 text-slate-400 bg-white dark:bg-[#0f1629] rounded-3xl border border-dashed border-slate-200 dark:border-white/10 space-y-2">
              <History size={36} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-base font-black text-slate-600 dark:text-slate-300">لا توجد حركات مطابقة للبحث أو الفلتر</p>
              <p className="text-xs font-bold text-slate-400">جرّب مسح نص البحث أو اختيار تبويب «الكل»</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white dark:bg-[#0f1629] border-t border-slate-200/80 dark:border-white/10 flex flex-wrap justify-between items-center gap-3">
          <div className="flex items-center gap-3 text-xs font-black text-slate-500 dark:text-slate-400">
            <span>إجمالي الحركات: <strong className="text-slate-900 dark:text-white font-mono">{unifiedLogs.length}</strong> حركة</span>
            {displayedLogs.length !== unifiedLogs.length && (
              <span className="text-indigo-600 dark:text-indigo-400">
                (معروض {displayedLogs.length})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 rounded-xl font-black text-xs transition-all shadow-sm active:scale-95"
          >
            إغلاق النافذة
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const AssignmentModal: React.FC<{
  order: Order;
  employees: Employee[];
  onClose: () => void;
  onAssign: (id: string, name: string) => void;
}> = ({ order, employees, onClose, onAssign }) => {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-[32px] overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800"
      >
        <div className="p-8">
          <div className="flex justify-between items-center mb-6">
            <h3 className="text-xl font-black text-slate-800 dark:text-white">
              تعيين موظف للطلب
            </h3>
            <button
              onClick={onClose}
              className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
            >
              <X size={20} className="text-slate-400" />
            </button>
          </div>

          <div className="space-y-3">
            {employees.length > 0 ? (
              employees.map((emp) => (
                <button
                  key={emp.id}
                  onClick={() => onAssign(emp.id, emp.name)}
                  className={`w-full p-4 rounded-2xl border-2 text-right transition-all flex justify-between items-center ${order.assignedTo === emp.id ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-900/20" : "border-slate-200 dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-800"}`}
                >
                  <span className="font-bold text-slate-800 dark:text-white">
                    {emp.name}
                  </span>
                  {order.assignedTo === emp.id && (
                    <CheckCircle size={18} className="text-indigo-500" />
                  )}
                </button>
              ))
            ) : (
              <div className="text-center py-8 text-slate-500 dark:text-slate-400">
                <Users size={40} className="mx-auto mb-3 opacity-20" />
                <p className="font-bold">لا يوجد موظفين مضافين حالياً.</p>
                <p className="text-xs mt-1">
                  يمكنك إضافة موظفين من صفحة الإعدادات.
                </p>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
};

const LowStockAlert: React.FC<{ products: Product[] }> = ({ products }) => {
  if (!products) return null;
  const lowStockProducts = products.filter(
    (p) =>
      p.stockQuantity !== null &&
      p.stockQuantity !== undefined &&
      p.stockQuantity <= (p.stockThreshold || 5),
  );

  if (lowStockProducts.length === 0) return null;

  return (
    <motion.div
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 rounded-2xl mb-6 flex items-start gap-3"
    >
      <AlertTriangle className="text-red-500 flex-shrink-0 mt-0.5" size={20} />
      <div>
        <h4 className="font-bold text-red-800 dark:text-red-300 text-sm mb-1">
          تنبيه: مخزون منخفض
        </h4>
        <p className="text-xs text-red-600 dark:text-red-400 mb-2">
          المنتجات التالية وصلت للحد الأدنى للمخزون:
        </p>
        <div className="flex flex-wrap gap-2">
          {lowStockProducts.map((p) => (
            <span
              key={p.id}
              className="bg-white dark:bg-slate-800 px-2 py-1 rounded-lg text-[10px] font-bold border border-red-100 dark:border-red-900/50 shadow-sm"
            >
              {p.name} ({p.stockQuantity} قطعة)
            </span>
          ))}
        </div>
      </div>
    </motion.div>
  );
};
interface QuickStatProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  color: string;
}
const QuickStat: React.FC<QuickStatProps> = ({ icon, label, value, color }) => {
  const colors: Record<string, string> = {
    purple:
      "text-purple-600 bg-purple-50/80 dark:bg-purple-500/10 border-purple-100 dark:border-purple-500/20",
    sky: "text-sky-600 bg-sky-50/80 dark:bg-sky-500/10 border-sky-100 dark:border-sky-500/20",
    emerald:
      "text-emerald-600 bg-emerald-50/80 dark:bg-emerald-500/10 border-emerald-100 dark:border-emerald-500/20",
    red: "text-red-600 bg-red-50/80 dark:bg-red-500/10 border-red-100 dark:border-red-500/20",
  };
  return (
    <div
      className={`p-5 rounded-2xl border flex flex-col gap-4 transition-all hover:shadow-md hover:-translate-y-0.5 ${colors[color]}`}
    >
      <div className="flex items-center justify-between">
        <div className="p-2.5 bg-white/80 dark:bg-slate-800/80 rounded-xl shadow-sm backdrop-blur-sm">
          {icon}
        </div>
        <div className="text-3xl font-black tracking-tight">{value}</div>
      </div>
      <div className="text-sm font-bold opacity-80">{label}</div>
    </div>
  );
};
interface TabButtonProps {
  label: string;
  activeTab: string;
  setActiveTab: (label: string) => void;
  count: number;
}
const TabButton: React.FC<TabButtonProps> = ({
  label,
  activeTab,
  setActiveTab,
  count,
}) => {
  const isActive = activeTab === label;
  return (
    <button
      onClick={() => setActiveTab(label)}
      className={`flex-shrink-0 flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all whitespace-nowrap border ${
        isActive
          ? "bg-indigo-600 text-white border-transparent shadow-md hover:bg-indigo-700"
          : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white"
      }`}
    >
      <span>{label}</span>
      <span
        className={`px-2 py-0.5 rounded-lg text-xs font-black transition-colors ${
          isActive
            ? "bg-white/20 text-white"
            : "bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400"
        }`}
      >
        {count}
      </span>
    </button>
  );
};

const AutoWhatsappModal: React.FC<{
  order: Order;
  newStatus: string;
  onClose: () => void;
  settings: Settings;
}> = ({ order, newStatus, onClose, settings }) => {
  const getWhatsAppUrl = () => {
    let phone = (order.customerPhone || "").replace(/\D/g, "");
    if (phone.startsWith("0") && phone.length === 11) {
      phone = "2" + phone;
    } else if (phone.length === 10 && !phone.startsWith("0")) {
      phone = "20" + phone;
    }

    const template = ((settings.whatsappConfig as any)?.templates || []).find(
      (t: any) => t.id === newStatus || t.label === newStatus
    ) || {
      text: "أهلاً " + (order.customerName || "") + " 👋 تم تحديث حالة طلبك رقم " + order.orderNumber + " إلى: " + newStatus,
    };

    const storeDisplayName = (order as any)?.storeName || (settings as any)?.storeName || (settings as any)?.general?.storeName || 'متجرنا';
    const message = whatsappService?.formatMessage
      ? whatsappService.formatMessage(template.text, order, settings, (template as any).buttons, (template as any).footer, storeDisplayName)
      : "أهلاً " + (order.customerName || "") + " 👋 تم تحديث حالة طلبك رقم " + order.orderNumber + " إلى: " + newStatus;

    return "https://wa.me/" + phone + "?text=" + encodeURIComponent(message);
  };

  const handleSend = () => {
    window.open(getWhatsAppUrl(), "_blank");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl p-6 text-right border border-slate-200 dark:border-slate-800"
      >
        <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mb-4">
          <MessageCircle size={24} />
        </div>
        <h3 className="text-lg font-black text-slate-800 dark:text-white mb-2">
          إرسال تحديث عبر واتساب؟
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
          تم تغيير حالة الطلب <strong>#{order.orderNumber}</strong> للعميل <strong>{order.customerName}</strong> إلى (<strong>{newStatus}</strong>). هل ترغب في إرسال رسالة واتساب للعميل لإبلاغه؟
        </p>
        <div className="flex items-center gap-3 justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={handleSend}
            className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-lg shadow-emerald-600/20 flex items-center gap-2 transition-all"
          >
            <MessageSquare size={16} />
            <span>إرسال عبر واتساب</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};

interface OrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  orderData: NewOrderState | Order;
  setOrderData: React.Dispatch<React.SetStateAction<any>>;
  settings: Settings;
  isEditing: boolean;
  customers: any[];
  orders: Order[];
  treasury?: any;
}

const OrderModal: React.FC<OrderModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  orderData,
  setOrderData,
  settings,
  isEditing,
  customers,
  orders,
  treasury,
}) => {
  if (!isOpen) return null;

  const isExchange =
    (orderData as NewOrderState).orderType === "exchange" ||
    (orderData as NewOrderState).shipmentType === "exchange";
  const isReturn = (orderData as NewOrderState).shipmentType === "return";
  const isCashCollection =
    (orderData as NewOrderState).shipmentType === "cash_collection";
  let creditAmount = (orderData as NewOrderState).creditAmount || 0;

  // Customer Search State
  const [customerSearch, setCustomerSearch] = useState("");
  const [isCustomerListOpen, setIsCustomerListOpen] = useState(false);
  const [showEditTotalModal, setShowEditTotalModal] = useState(false);
  const customerSearchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        customerSearchRef.current &&
        !customerSearchRef.current.contains(event.target as Node)
      ) {
        setIsCustomerListOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredCustomers = useMemo(() => {
    if (!customerSearch) return [];
    return customers.filter(
      (c) =>
        (c.name || "").toLowerCase().includes(customerSearch.toLowerCase()) ||
        (c.phone || "").includes(customerSearch),
    );
  }, [customerSearch, customers]);

  if (isEditing && isExchange && !creditAmount && orderData.originalOrderId) {
    const originalOrder = orders.find(
      (o) => o.id === orderData.originalOrderId,
    );
    if (originalOrder) {
      creditAmount = Math.max(
        0,
        originalOrder.totalAmountOverride !== undefined && originalOrder.totalAmountOverride !== null
          ? originalOrder.totalAmountOverride - (originalOrder.shippingFee || 0)
          : originalOrder.productPrice - (originalOrder.discount || 0)
      );
    }
  }

  const subtotal = useMemo(() => {
    if (
      (isExchange && orderData.useProductsForShipment === false) ||
      isCashCollection
    ) {
      return Number(orderData.customShipmentPrice) || 0;
    }
    if (isReturn) {
      return 0;
    }
    return (orderData.items || []).reduce(
      (sum, item) => sum + (item.price || 0) * (item.quantity || 1),
      0,
    );
  }, [
    orderData.items,
    isExchange,
    orderData.useProductsForShipment,
    orderData.customShipmentPrice,
    isReturn,
    isCashCollection,
  ]);

  // Custom Product Dropdown Component
  const ProductSelect = ({
    value,
    onChange,
    products,
    index,
  }: {
    value: string;
    onChange: (val: string) => void;
    products: any[];
    index: number;
  }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);

    const selectedProduct = products.find((p) => p.id === value);
    const filtered = products.filter((p) =>
      p.name.toLowerCase().includes(search.toLowerCase()),
    );

    useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
        if (
          containerRef.current &&
          !containerRef.current.contains(event.target as Node)
        ) {
          setIsOpen(false);
        }
      };
      document.addEventListener("mousedown", handleClickOutside);
      return () =>
        document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    return (
      <div className="relative" ref={containerRef}>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="w-full flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-right hover:bg-slate-100 dark:hover:bg-slate-700 transition-all outline-none"
        >
          <div className="w-10 h-10 rounded-lg bg-slate-200 dark:bg-slate-700 flex-shrink-0 overflow-hidden">
            {selectedProduct?.thumbnail ? (
              <img
                src={selectedProduct.thumbnail}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-slate-400">
                <Package size={20} />
              </div>
            )}
          </div>
          <div className="flex-1 text-right">
            <p className="text-slate-800 dark:text-slate-200 leading-tight">
              {selectedProduct?.name || "اختر منتجاً"}
            </p>
            <p className="text-[10px] text-slate-500 font-medium">
              #{selectedProduct?.id.slice(-6)}
            </p>
          </div>
          <ChevronDown
            size={18}
            className={`text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        </button>

        {isOpen && (
          <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl z-[150] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-2 border-b border-slate-200 dark:border-slate-700">
              <input
                autoFocus
                type="text"
                placeholder="ابحث عن منتج..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>
            <div className="max-h-60 overflow-y-auto custom-scrollbar">
              {filtered.length > 0 ? (
                filtered.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      onChange(p.id);
                      setIsOpen(false);
                    }}
                    className={`flex items-center gap-3 p-3 hover:bg-amber-50 dark:hover:bg-amber-500/10 cursor-pointer border-b border-slate-50 dark:border-slate-700/50 last:border-0 transition-colors ${value === p.id ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}
                  >
                    <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-700 flex-shrink-0 overflow-hidden">
                      {p.thumbnail ? (
                        <img
                          src={p.thumbnail}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <Package size={24} className="m-auto text-slate-300" />
                      )}
                    </div>
                    <div className="flex-1 text-right">
                      <p className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                        {p.name}
                      </p>
                      <div className="flex justify-between items-center mt-1">
                        <span className="text-xs font-black text-amber-600 truncate">
                          {p.price} ج.م
                        </span>
                        <span
                          className={`text-[10px] font-bold ${(p.stock || p.stockQuantity || 0) <= 0 ? "text-red-500" : "text-emerald-500"}`}
                        >
                          مخزون: {p.stock || p.stockQuantity || 0}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-8 text-center text-slate-400 text-sm">
                  لا توجد نتائج للبحث
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const itemDiscounts = useMemo(
    () =>
      (orderData.items || []).reduce((sum, item) => {
        let discount = 0;
        if (item.discountValue) {
          if (item.discountType === "percentage") {
            discount =
              (item.price || 0) *
              (item.quantity || 1) *
              (item.discountValue / 100);
          } else {
            discount = item.discountValue * (item.quantity || 1);
          }
        }
        return sum + discount;
      }, 0),
    [orderData.items],
  );

  const inspectionFee = useMemo(() => {
    if (!orderData.includeInspectionFee) return 0;
    const compFees = settings.companySpecificFees?.[orderData.shippingCompany!];
    const useCustom = compFees?.useCustomFees ?? false;
    return useCustom
      ? compFees?.inspectionFee || 0
      : settings.enableInspection
        ? settings.inspectionFee
        : 0;
  }, [orderData.includeInspectionFee, orderData.shippingCompany, settings]);

  const totalBeforeCredit = useMemo(
    () =>
      subtotal -
      itemDiscounts +
      (orderData.shippingFee || 0) -
      (orderData.discount || 0),
    [subtotal, itemDiscounts, orderData.shippingFee, orderData.discount],
  );
  const finalAmount = useMemo(() => {
    const tax = Number(orderData.tax) || 0;
    const inspection = (orderData.includeInspectionFee && orderData.inspectionFeePaidByCustomer !== false) ? inspectionFee : 0;
    return totalBeforeCredit + tax + inspection - creditAmount - (orderData.advancePayment || 0);
  }, [totalBeforeCredit, creditAmount, orderData.advancePayment, orderData.includeInspectionFee, orderData.inspectionFeePaidByCustomer, inspectionFee, orderData.tax]);

  const liveProfitMargin = useMemo(() => {
    const costOfItems = (orderData.items || []).reduce(
      (sum: number, item: any) => {
        const prod = settings.products.find(
          (p) =>
            p.id === item.productId ||
            p.variants?.some((v) => v.id === item.productId),
        );
        let itemCostByQty = Number(prod?.costPrice) || 0;
        const targetId = item.variantId || item.productId;
        if (prod?.hasVariants && targetId) {
          const variant = prod.variants?.find((v) => v.id === targetId);
          itemCostByQty = Number(variant?.costPrice) || itemCostByQty;
        }
        return sum + itemCostByQty * (Number(item.quantity) || 1);
      },
      0,
    );

    const totalCollected =
      orderData.totalAmountOverride !== undefined &&
      orderData.totalAmountOverride !== null &&
      (orderData.totalAmountOverride as any) !== ""
        ? Number(orderData.totalAmountOverride)
        : Number(finalAmount || 0);

    const compFees = settings.companySpecificFees?.[orderData.shippingCompany!];
    const useCustom = compFees?.useCustomFees ?? false;

    const insuranceRate = useCustom
      ? (compFees?.insuranceFeePercent ?? 0)
      : settings.enableInsurance
        ? settings.insuranceFeePercent
        : 0;
    const inspectionCost = useCustom
      ? (compFees?.inspectionFee ?? 0)
      : settings.enableInspection
        ? settings.inspectionFee
        : 0;

    const mockOrderForInsurance = {
      ...orderData,
      productPrice: subtotal - itemDiscounts,
      shippingFee: Number(orderData.shippingFee) || 0,
      isInsured: orderData.isInsured !== false,
      items: orderData.items || [],
    } as any;
    const insuranceFee = calculateInsuranceFee(
      mockOrderForInsurance,
      insuranceRate,
      settings,
    );
    const effectiveInspectionCost = (orderData.includeInspectionFee)
      ? Number(inspectionCost)
      : 0;
    const codFee =
      Number(
        calculateCodFee(
          {
            status: "تم_التحصيل",
            totalPrice: totalCollected,
            shippingFee: orderData.shippingFee || 0,
          } as any,
          settings,
        ),
      ) || 0;

    const taxAmount = Number(orderData.tax) || 0;

    const totalExpenses =
      costOfItems +
      Number(orderData.shippingFee || 0) +
      insuranceFee +
      effectiveInspectionCost +
      codFee +
      taxAmount;
    const profit = totalCollected - totalExpenses;

    return {
      costOfItems,
      insuranceFee,
      effectiveInspectionCost,
      codFee,
      totalExpenses,
      profit,
      profitPercent:
        totalCollected > 0 ? Math.round((profit / totalCollected) * 100) : 0,
    };
  }, [
    orderData.items,
    orderData.totalAmountOverride,
    orderData.shippingFee,
    orderData.discount,
    orderData.isInsured,
    orderData.includeInspectionFee,
    orderData.shippingCompany,
    finalAmount,
    settings,
  ]);

  const handleFieldChange = (field: keyof NewOrderState, value: any) =>
    setOrderData((prev: any) => ({ ...prev, [field]: value }));
  const handleReturnProductChange = (productId: string) => {
    const prod = settings.products.find((p) => p.id === productId);
    handleFieldChange("returnProductId", productId);
    handleFieldChange("returnVariantId", undefined);
    const qty = orderData.returnQuantity || 1;
    const desc = prod ? `${prod.name}` : "";
    handleFieldChange("returnDescription", desc);
  };

  const handleReturnVariantChange = (variantId: string) => {
    const prod = settings.products.find(
      (p) => p.id === orderData.returnProductId,
    );
    const variant = prod?.variants?.find((v) => v.id === variantId);
    handleFieldChange("returnVariantId", variantId);
    let desc = prod ? prod.name : "";
    if (variant) {
      const varDesc = Object.entries(variant.options || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ");
      desc += ` (${varDesc})`;
    }
    handleFieldChange("returnDescription", desc);
  };
  const handleCustomerSelect = (
    customer: Pick<CustomerProfile, "name" | "phone" | "address">,
  ) => {
    setOrderData((prev: any) => ({
      ...prev,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerAddress: customer.address,
    }));
    setCustomerSearch("");
    setIsCustomerListOpen(false);
  };

  const handleItemChange = (
    index: number,
    field: keyof OrderItem,
    value: any,
  ) => {
    let newItems = [...(orderData.items || [])];

    if (field === "productId") {
      const product = settings.products.find((p) => p.id === value);
      if (!product) {
        handleFieldChange("items", newItems);
        return;
      }

      const existingItemIndex = newItems.findIndex(
        (item, i) => item.productId === value && !item.variantId && i !== index,
      );

      if (existingItemIndex !== -1) {
        // Product exists, merge them
        const existingItem = newItems[existingItemIndex];
        const currentItem = newItems[index];

        newItems[existingItemIndex] = {
          ...existingItem,
          quantity: existingItem.quantity + currentItem.quantity,
        };

        newItems = newItems.filter((_, i) => i !== index);
      } else {
        newItems[index] = {
          ...newItems[index],
          productId: value,
          name: product.name,
          price: product.price,
          cost: getLatestProductCost(value, settings),
          weight: product.weight,
          thumbnail: product.thumbnail,
          variantId: undefined,
          variantDescription: undefined,
        };
      }
    } else if (field === "variantId") {
      const product = settings.products.find(
        (p) => p.id === newItems[index].productId,
      );
      const variant = product?.variants?.find((v) => v.id === value);
      if (variant) {
        newItems[index] = {
          ...newItems[index],
          variantId: value,
          variantDescription: Object.entries(variant.options || {})
            .map(([k, v]) => `${k}: ${v}`)
            .join(", "),
          price: variant.price,
          cost: variant.costPrice,
          weight: variant.weight,
        };
      } else {
        newItems[index] = {
          ...newItems[index],
          variantId: undefined,
          variantDescription: undefined,
          price: product?.price || 0,
          cost: product?.costPrice || 0,
          weight: product?.weight || 0,
        };
      }
    } else {
      const updatedItem = { ...newItems[index], [field]: value };
      newItems[index] = updatedItem;
    }

    handleFieldChange("items", newItems);
  };

  const addItem = () => {
    const firstProduct = settings.products[0];
    if (!firstProduct) return;
    handleFieldChange("items", [
      ...(orderData.items || []),
      {
        productId: firstProduct.id,
        name: firstProduct.name,
        quantity: 1,
        price: firstProduct.price,
        cost: firstProduct.costPrice,
        weight: firstProduct.weight,
        thumbnail: firstProduct.thumbnail,
        discountValue: 0,
        discountType: "amount",
      },
    ]);
  };

  const removeItem = (index: number) =>
    handleFieldChange(
      "items",
      (orderData.items || []).filter((_, i) => i !== index),
    );
  const activeCompanies = useMemo(() => {
    const keys = new Set<string>([
      "بوسطة",
      "تربو",
      ...Object.keys(settings.shippingOptions || {}),
      ...Object.keys(settings.activeCompanies || {}),
      ...(settings.companyNames ? Object.keys(settings.companyNames) : [])
    ]);
    return Array.from(keys).filter(
      (company) => settings.activeCompanies?.[company] !== false,
    );
  }, [settings.shippingOptions, settings.activeCompanies, settings.companyNames]);
  const shippingOptions = useMemo(() => {
    const options =
      settings.shippingOptions?.[orderData.shippingCompany!] || [];
    if (options.length > 0) return options;
    return EGYPT_GOVERNORATES.map((gov, index) => ({
      id: `gov_fallback_${index}`,
      label: gov.name,
      cities: gov.cities.map((city, cIndex) => ({
        id: `city_fallback_${index}_${cIndex}`,
        name: city,
      })),
    })) as any[];
  }, [settings.shippingOptions, orderData.shippingCompany]);

  useEffect(() => {
    const selectedOption = shippingOptions.find(
      (opt) => opt.label === (orderData.governorate || orderData.shippingArea),
    );
    if (selectedOption) {
      const getPriceKey = (
        type?: string,
      ):
        | "deliveryPrice"
        | "exchangePrice"
        | "returnPrice"
        | "cashCollectionPrice"
        | "returnToSenderPrice" => {
        if (type === "exchange") return "exchangePrice";
        if (type === "return") return "returnPrice";
        if (type === "cash_collection") return "cashCollectionPrice";
        return "deliveryPrice";
      };
      const priceKey = getPriceKey(orderData.shipmentType);
      let fee =
        (selectedOption[priceKey] as number) ||
        selectedOption.deliveryPrice ||
        0;
      let extraKgPrice = selectedOption.extraKgPrice || 0;
      if (orderData.city) {
        const cityOpt = selectedOption.cities?.find(
          (c) => c.name === orderData.city,
        );
        if (cityOpt) {
          if (cityOpt.useParentFees) {
            fee =
              (selectedOption[priceKey] as number) ||
              selectedOption.deliveryPrice ||
              0;
            extraKgPrice = selectedOption.extraKgPrice || 0;
          } else {
            const cityFee =
              cityOpt[priceKey] !== undefined && cityOpt[priceKey] !== null
                ? cityOpt[priceKey]
                : cityOpt.deliveryPrice;
            if (cityFee !== undefined && cityFee !== null) {
              fee = cityFee;
              extraKgPrice = cityOpt.extraKgPrice || 0;
            }
          }
        }
      }

      const compFees =
        settings.companySpecificFees?.[orderData.shippingCompany!];
      const baseWeight =
        compFees?.useCustomFees && compFees.baseWeight !== undefined
          ? compFees.baseWeight
          : settings.baseWeight !== undefined
            ? settings.baseWeight
            : 5;

      const totalWeight =
        orderData.items?.reduce((sum: number, item: any) => {
          const itemWeight = parseFloat(item.weight?.toString() || "0");
          const itemQuantity = parseInt(item.quantity?.toString() || "1");
          return sum + itemWeight * itemQuantity;
        }, 0) || 0;
      const extraWeight = Math.max(0, totalWeight - baseWeight);
      const totalFee = fee + Math.ceil(extraWeight) * extraKgPrice;

      if (totalFee !== orderData.shippingFee) {
        handleFieldChange("shippingFee", totalFee);
      }
    }
  }, [
    orderData.governorate,
    orderData.shippingArea,
    orderData.city,
    shippingOptions,
    orderData.items,
    orderData.shipmentType,
  ]);

  const totalWeight = useMemo(
    () =>
      (orderData.items || []).reduce((sum, item) => {
        const itemWeight = parseFloat(item.weight?.toString() || "0");
        const itemQuantity = parseInt(item.quantity?.toString() || "1");
        return sum + itemWeight * itemQuantity;
      }, 0),
    [orderData.items],
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-md overflow-hidden">
      <motion.form
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        onSubmit={onSubmit}
        className="bg-white/95 dark:bg-slate-900/95 w-full max-w-6xl h-[92vh] rounded-[2.5rem] shadow-[0_32px_64px_-12px_rgba(0,0,0,0.15)] flex flex-col border border-white/20 dark:border-slate-800/50 backdrop-blur-xl"
      >
        {/* Header Section */}
        <div className="px-8 py-7 flex justify-between items-center bg-gradient-to-l from-slate-50/80 to-white/80 dark:from-slate-900/80 dark:to-slate-900 rounded-t-[2.5rem] border-b border-slate-200 dark:border-slate-800/50">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-500/30 text-white transform -rotate-3">
              <ShoppingBag size={28} strokeWidth={2.5} />
            </div>
            <div>
              <h3 className="text-2xl font-black text-slate-800 dark:text-white leading-none">
                {isEditing
                  ? `تعديل الطلب #${orderData.orderNumber}`
                  : "إنشاء طلب جديد"}
              </h3>
              <p className="text-slate-500 dark:text-slate-400 text-sm mt-1.5 font-medium">
                أكمل بيانات الطلب لبدء عملية الشحن والتحصيل.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-12 h-12 flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-2xl transition-all duration-300"
          >
            <X size={28} />
          </button>
        </div>

        {/* Shipment Type Selector - Modern Segmented Control */}
        <div className="px-8 py-5 border-b border-slate-200 dark:border-slate-800/50 flex flex-wrap gap-2 items-center justify-start bg-white/30 dark:bg-slate-900/30">
          <div className="flex p-1.5 bg-slate-100/80 dark:bg-slate-800/80 rounded-[1.25rem] border border-slate-200/50 dark:border-slate-700/50 gap-1 overflow-x-auto no-scrollbar">
            {(() => {
              const compFees = (settings.companySpecificFees?.[
                orderData.shippingCompany
              ] || {}) as any;
              const tabs: {
                id: string;
                label: string;
                icon: React.ReactNode;
                badge?: string;
              }[] = [
                {
                  id: "delivery",
                  label: "توصيل شحنة",
                  icon: <Truck size={17} />,
                },
              ];
              if (compFees.enablePartialDelivery !== false) {
                tabs.push({
                  id: "partial_delivery",
                  label: "توصيل جزئي",
                  icon: <Package size={17} />,
                  badge: "جديد",
                });
              }
              if (compFees.enableExchange !== false) {
                tabs.push({
                  id: "exchange",
                  label: "تبديل شحنات",
                  icon: <ArrowRightLeft size={17} />,
                });
              }
              if (compFees.enableReturn !== false) {
                tabs.push({
                  id: "return",
                  label: "إرجاع شحنة",
                  icon: <RefreshCcw size={17} />,
                });
              }
              if (compFees.enableCashCollection !== false) {
                tabs.push({
                  id: "cash_collection",
                  label: "تحصيل نقدي",
                  icon: <Coins size={17} />,
                });
              }
              return tabs;
            })().map((tab) => {
              const isActive =
                (orderData.shipmentType || "delivery") === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleFieldChange("shipmentType", tab.id)}
                  className={`relative flex items-center gap-2.5 py-2.5 px-6 rounded-xl text-xs font-black transition-all duration-300 shrink-0 ${
                    isActive
                      ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm ring-1 ring-slate-200 dark:ring-slate-600"
                      : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span className="text-[10px] px-2 py-0.5 bg-indigo-500 text-white rounded-lg font-bold leading-none">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 custom-scrollbar bg-slate-50/30 dark:bg-slate-900/50">
          <div className="lg:col-span-7 space-y-8">
            {/* Customer Details Card */}
            <div className="p-8 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-sm relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/5 rounded-full -mr-16 -mt-16 transition-transform duration-700 group-hover:scale-110"></div>
              <h4 className="font-extrabold text-slate-800 dark:text-white mb-8 flex items-center gap-3 text-lg">
                <div className="w-10 h-10 bg-blue-50 dark:bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-600">
                  <UserIcon size={20} />
                </div>
                بيانات العميل
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="relative" ref={customerSearchRef}>
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                    اسم العميل
                  </label>
                  <input
                    type="text"
                    placeholder="اسم العميل أو رقم الهاتف"
                    required
                    value={customerSearch || orderData.customerName || ""}
                    onChange={(e) => {
                      setCustomerSearch(e.target.value);
                      handleFieldChange("customerName", e.target.value);
                    }}
                    onFocus={() => setIsCustomerListOpen(true)}
                    className="p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl w-full focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition-all dark:text-white font-bold"
                  />
                  {isCustomerListOpen && filteredCustomers.length > 0 && (
                    <div className="absolute top-full mt-2 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-[1.5rem] shadow-[0_20px_50px_rgba(0,0,0,0.1)] z-20 max-h-60 overflow-y-auto custom-scrollbar">
                      {filteredCustomers.map((c) => (
                        <div
                          key={c.phone}
                          onClick={() => handleCustomerSelect(c)}
                          className="p-5 hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer border-b border-slate-50 dark:border-slate-700/50 last:border-0 transition-colors"
                        >
                          <p className="font-black text-slate-800 dark:text-slate-200">
                            {c.name}
                          </p>
                          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 flex items-center gap-2">
                            <div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div>
                            {c.phone}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                    رقم الهاتف الأساسي
                  </label>
                  <input
                    type="tel"
                    placeholder="01xxxxxxxxx"
                    required
                    value={orderData.customerPhone || ""}
                    onChange={(e) =>
                      handleFieldChange("customerPhone", e.target.value)
                    }
                    className="p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl w-full focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition-all dark:text-white font-bold text-right"
                    dir="rtl"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                    رقم هاتف إضافي (اختياري)
                  </label>
                  <input
                    type="tel"
                    placeholder="رقم بديل للعميل"
                    value={(orderData as NewOrderState).customerPhone2 || ""}
                    onChange={(e) =>
                      handleFieldChange("customerPhone2", e.target.value)
                    }
                    className="p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl w-full focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition-all dark:text-white font-bold text-right"
                    dir="rtl"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                    الدولة
                  </label>
                  <input
                    type="text"
                    placeholder="مصر"
                    value={(orderData as NewOrderState).country || "مصر"}
                    onChange={(e) =>
                      handleFieldChange("country", e.target.value)
                    }
                    className="p-4 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl w-full opacity-70 cursor-not-allowed dark:text-slate-400 font-bold"
                    disabled
                  />
                </div>
              </div>
              <div className="mt-5">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                  العنوان بالتفصيل
                </label>
                <textarea
                  placeholder="المحافظة، المنطقة، واسم الشارع..."
                  required
                  value={orderData.customerAddress || ""}
                  onChange={(e) =>
                    handleFieldChange("customerAddress", e.target.value)
                  }
                  className="w-full p-5 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-3xl h-28 focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition-all resize-none dark:text-white font-medium"
                />
              </div>
              <div className="mt-5">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                  تفاصيل المبنى (رقم الشقة، الدور...)
                </label>
                <input
                  type="text"
                  placeholder="مثال: عمارة رقم 5، الدور الثالث، شقة 10"
                  value={(orderData as NewOrderState).buildingDetails || ""}
                  onChange={(e) =>
                    handleFieldChange("buildingDetails", e.target.value)
                  }
                  className="w-full p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition-all dark:text-white font-medium"
                />
              </div>
            </div>

            {/* Shipping Details Card */}
            <div className="p-8 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-sm">
              <h4 className="font-extrabold text-slate-800 dark:text-white mb-8 flex items-center gap-3 text-lg">
                <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-600">
                  <Building size={20} />
                </div>
                بيانات الشحن والطلب
              </h4>

              {orderData.waybillNumber && (
                <div className="mb-6 p-4 bg-blue-50 dark:bg-blue-500/10 border border-blue-100 dark:border-blue-500/20 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-blue-600 dark:text-blue-400 font-bold mb-1 uppercase tracking-wider">
                      رقم البوليصة (Waybill)
                    </p>
                    {orderData.waybillNumber.startsWith("http") ? (
                      <a
                        href={orderData.waybillNumber}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 mt-1 px-4 py-2 bg-blue-100 text-blue-700 hover:bg-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:hover:bg-blue-900/60 font-black rounded-xl text-sm transition-all"
                      >
                        <ExternalLink size={16} /> فتح البوليصة بصيغة PDF
                      </a>
                    ) : (
                      <p className="text-lg font-black text-blue-800 dark:text-blue-200 tabular-nums break-all">
                        {orderData.waybillNumber}
                      </p>
                    )}
                  </div>
                  {orderData.trackingUrl && (
                    <a
                      href={orderData.trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white font-black rounded-xl text-sm shadow-md hover:bg-blue-700 transition-all hover:scale-105 active:scale-95"
                    >
                      <LinkIcon size={16} /> تتبع الشحنة
                    </a>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                    شركة الشحن
                  </label>
                  <select
                    required
                    value={orderData.shippingCompany}
                    onChange={(e) =>
                      handleFieldChange("shippingCompany", e.target.value)
                    }
                    className="w-full p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all dark:text-white font-bold cursor-pointer"
                  >
                    {activeCompanies.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                      المحافظة
                    </label>
                    <select
                      required
                      value={
                        orderData.governorate || orderData.shippingArea || ""
                      }
                      onChange={(e) => {
                        const gov = e.target.value;
                        setOrderData((prev: any) => ({
                          ...prev,
                          governorate: gov,
                          shippingArea: gov,
                          city: "",
                        }));
                      }}
                      className="w-full p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all dark:text-white font-bold cursor-pointer"
                    >
                      <option value="" disabled>
                        اختر المحافظة
                      </option>
                      {shippingOptions.map((opt) => (
                        <option key={opt.id} value={opt.label}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1">
                      المدينة
                    </label>
                    <select
                      required
                      value={orderData.city || ""}
                      onChange={(e) =>
                        handleFieldChange("city", e.target.value)
                      }
                      className="w-full p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all dark:text-white font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      disabled={
                        !(orderData.governorate || orderData.shippingArea)
                      }
                    >
                      <option value="" disabled>
                        اختر المدينة
                      </option>
                      {(
                        shippingOptions.find(
                          (o) =>
                            o.label ===
                            (orderData.governorate || orderData.shippingArea),
                        )?.cities || []
                      ).map((city) => (
                        <option key={city.id} value={city.name}>
                          {city.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              {(() => {
                if (!isBostaCarrierName(orderData.shippingCompany)) return null;
                const modalBostaMatch = findBostaOutOfCoverageMatches(
                  {
                    governorate: orderData.governorate,
                    city: orderData.city,
                    shippingArea: orderData.shippingArea,
                    customerAddress: orderData.customerAddress,
                  },
                  settings?.bostaConfig
                )[0];
                if (!modalBostaMatch) return null;
                return (
                  <div className="mt-4 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                    <ShieldAlert size={18} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div>
                      <p className="font-black">تنبيه بوسطة: المنطقة ({modalBostaMatch.item.governorate} · {modalBostaMatch.item.fullName}) مسجلة خارج التغطية</p>
                      <p className="text-[11px] opacity-85 mt-0.5">هذا التنبيه خاص بشركة بوسطة فقط — يمكنك تغيير شركة الشحن أو تعديل حالة التغطية من بوابة بوسطة ← مناطق التغطية.</p>
                    </div>
                  </div>
                );
              })()}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mt-6">
                <div>
                  <label
                    htmlFor="orderNumberInput"
                    className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1"
                  >
                    رقم الطلب (اختياري)
                  </label>
                  <input
                    id="orderNumberInput"
                    type="text"
                    placeholder="تلقائي"
                    value={orderData.orderNumber || ""}
                    onChange={(e) =>
                      handleFieldChange("orderNumber", e.target.value)
                    }
                    className="p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl w-full font-mono focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all dark:text-white text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="referenceNumberInput"
                    className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 block mr-1"
                  >
                    رقام المرجع للفاتورة
                  </label>
                  <input
                    id="referenceNumberInput"
                    type="text"
                    placeholder="#"
                    value={orderData.referenceNumber || ""}
                    onChange={(e) =>
                      handleFieldChange("referenceNumber", e.target.value)
                    }
                    className="p-4 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl w-full font-mono focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all dark:text-white text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="p-8 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-sm">
              <h4 className="font-extrabold text-slate-800 dark:text-white mb-6 flex items-center gap-3 text-lg">
                <div className="w-10 h-10 bg-slate-50 dark:bg-slate-500/10 rounded-xl flex items-center justify-center text-slate-600">
                  <FileText size={20} />
                </div>
                ملاحظات إضافية
              </h4>
              <textarea
                placeholder="اكتب أي ملاحظات للمندوب أو الطلب هنا..."
                value={orderData.notes || ""}
                onChange={(e) => handleFieldChange("notes", e.target.value)}
                className="w-full p-5 bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-3xl h-28 focus:ring-4 focus:ring-slate-500/10 focus:border-slate-500 outline-none transition-all resize-none dark:text-white text-right font-medium"
              />
            </div>

            <div className="p-8 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-sm overflow-hidden">
              <h4 className="font-extrabold text-slate-800 dark:text-white mb-6 flex items-center gap-3 text-lg">
                <div className="w-10 h-10 bg-pink-50 dark:bg-pink-500/10 rounded-xl flex items-center justify-center text-pink-600">
                  <ImageIcon size={20} />
                </div>
                صور ومرفقات الطلب
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-4 mb-5">
                {(orderData.images || []).map((img: string, idx: number) => (
                  <div
                    key={idx}
                    className="relative aspect-square rounded-[1.5rem] overflow-hidden border border-slate-200/50 dark:border-slate-700/50 group shadow-sm transition-transform duration-300 hover:scale-[1.03]"
                  >
                    <img
                      src={img}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          handleFieldChange(
                            "images",
                            (orderData.images || []).filter(
                              (_: any, i: number) => i !== idx,
                            ),
                          )
                        }
                        className="p-2 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors shadow-lg"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    const url = prompt("أدخل رابط الصورة:");
                    if (url)
                      handleFieldChange("images", [
                        ...(orderData.images || []),
                        url,
                      ]);
                  }}
                  className="aspect-square rounded-[1.5rem] border-2 border-dashed border-slate-200 dark:border-slate-700/50 flex flex-col items-center justify-center text-slate-400 hover:border-pink-300 hover:text-pink-500 hover:bg-pink-50/10 transition-all bg-slate-50/30 dark:bg-slate-800/30 group"
                >
                  <div className="w-10 h-10 rounded-full bg-white dark:bg-slate-700 flex items-center justify-center mb-2 shadow-sm group-hover:scale-110 transition-transform">
                    <Plus size={22} />
                  </div>
                  <span className="text-[11px] font-black uppercase tracking-tight">
                    إضافة صورة
                  </span>
                </button>
              </div>
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700/50">
                <p className="text-[11px] text-slate-400 font-bold italic leading-relaxed text-center">
                  إرفاق صور المنتج أو بوليصة الشحن يسهل عملية المتابعة ويقلل من
                  الأخطاء في التوصيل أو الإرجاع.
                </p>
              </div>
            </div>
            {/* Products Section */}
            {!isExchange && !isReturn && !isCashCollection && (
              <div className="p-8 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-sm">
                <h4 className="font-extrabold text-slate-800 dark:text-white mb-8 flex items-center justify-between text-lg">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-amber-50 dark:bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-600">
                      <Package size={20} />
                    </div>
                    المنتجات المطلوبة
                  </div>
                  <span className="text-xs font-black px-3 py-1 bg-slate-100 dark:bg-slate-800 rounded-full text-slate-500">
                    {(orderData.items || []).length} صنف
                  </span>
                </h4>
                <div className="space-y-5">
                  {(orderData.items || []).length === 0 && (
                    <div className="p-10 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-[2rem] text-center bg-slate-50/30 dark:bg-slate-900/10">
                      <div className="w-16 h-16 bg-white dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm">
                        <Package size={28} className="text-slate-300" />
                      </div>
                      <p className="text-sm font-black text-slate-800 dark:text-white">
                        قائمة المنتجات فارغة
                      </p>
                      <p className="text-xs text-slate-500 mt-1.5 font-medium">
                        ابدأ بإضافة المنتجات التي طلبها العميل لتفصيل الفاتورة.
                      </p>
                    </div>
                  )}
                  {(orderData.items || []).map((item, index) => {
                    const product = settings.products.find(
                      (p) =>
                        p.id === item.productId ||
                        p.variants?.some((v) => v.id === item.productId),
                    );
                    const hasVariants =
                      product?.variants && product.variants.length > 0;
                    const selectedVariant = hasVariants
                      ? product.variants?.find(
                          (v) => v.id === (item.variantId || item.productId),
                        )
                      : null;
                    const stock = hasVariants
                      ? selectedVariant?.stock || 0
                      : product?.stock || 0;

                    return (
                      <div
                        key={index}
                        className="p-6 bg-slate-50/50 dark:bg-slate-800/40 border border-slate-200/50 dark:border-slate-700/50 rounded-3xl relative group transition-all hover:bg-white dark:hover:bg-slate-800 hover:shadow-md hover:border-slate-200 dark:hover:border-slate-600"
                      >
                        <button
                          type="button"
                          onClick={() => removeItem(index)}
                          className="absolute -top-3 -left-3 w-8 h-8 bg-white dark:bg-slate-700 text-slate-400 hover:text-red-500 rounded-full flex items-center justify-center shadow-lg border border-slate-200 dark:border-slate-600 opacity-0 group-hover:opacity-100 transition-all z-10"
                        >
                          <X size={16} />
                        </button>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                          <div className="space-y-4">
                            <ProductSelect
                              value={item.productId}
                              onChange={(val) =>
                                handleItemChange(index, "productId", val)
                              }
                              products={settings.products}
                              index={index}
                            />

                            {hasVariants && (
                              <div className="space-y-1.5">
                                <label className="text-[10px] text-slate-500 font-bold uppercase mr-1">
                                  المتغير (المقاس / اللون)
                                </label>
                                <select
                                  value={item.variantId || ""}
                                  onChange={(e) =>
                                    handleItemChange(
                                      index,
                                      "variantId",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 outline-none transition-all dark:text-white font-bold cursor-pointer"
                                >
                                  <option value="">اختر المتغير...</option>
                                  {product?.variants?.map((v) => (
                                    <option key={v.id} value={v.id}>
                                      {Object.entries(v.options || {})
                                        .map(([k, val]) => `${k}: ${val}`)
                                        .join(", ")}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            <div className="grid grid-cols-3 gap-3">
                              <div>
                                <label className="text-[10px] text-slate-500 font-bold uppercase mr-1">
                                  الكمية
                                </label>
                                <input
                                  type="number"
                                  min="1"
                                  value={item.quantity}
                                  onChange={(e) =>
                                    handleItemChange(
                                      index,
                                      "quantity",
                                      Number(e.target.value),
                                    )
                                  }
                                  className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none dark:text-white text-xs"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] text-slate-500 font-bold uppercase mr-1">
                                  السعر
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={item.price}
                                  onChange={(e) =>
                                    handleItemChange(
                                      index,
                                      "price",
                                      Number(e.target.value),
                                    )
                                  }
                                  className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none dark:text-white text-xs"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] text-slate-500 font-bold uppercase mr-1">
                                  الخصم
                                </label>
                                <div className="flex gap-1">
                                  <input
                                    type="number"
                                    min="0"
                                    value={item.discountValue || 0}
                                    onChange={(e) =>
                                      handleItemChange(
                                        index,
                                        "discountValue",
                                        Number(e.target.value),
                                      )
                                    }
                                    className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none dark:text-white text-xs"
                                  />
                                  <select
                                    value={item.discountType || "amount"}
                                    onChange={(e) =>
                                      handleItemChange(
                                        index,
                                        "discountType",
                                        e.target.value,
                                      )
                                    }
                                    className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-[10px] font-bold outline-none dark:text-white"
                                  >
                                    <option value="amount">ج.م</option>
                                    <option value="percentage">%</option>
                                  </select>
                                </div>
                              </div>
                            </div>
                            <div className="flex justify-between items-center pt-2">
                              <span
                                className={`text-[10px] font-bold ${stock < item.quantity ? "text-red-500" : "text-emerald-500"}`}
                              >
                                المخزون المتوفر: {stock} قطعة
                              </span>
                              <span className="text-xs font-black text-indigo-600 dark:text-indigo-400">
                                المجموع:{" "}
                                {(
                                  item.price * item.quantity -
                                  (item.discountType === "amount"
                                    ? item.discountValue || 0
                                    : (item.price *
                                        item.quantity *
                                        (item.discountValue || 0)) /
                                      100)
                                ).toLocaleString()}{" "}
                                ج.م
                              </span>
                            </div>
                          </div>

                          <div className="bg-slate-100/50 dark:bg-slate-800/50 rounded-2xl flex flex-col items-center justify-center p-4 border border-slate-200 dark:border-slate-700/50">
                            {item.thumbnail ? (
                              <img
                                src={item.thumbnail}
                                className="w-full aspect-square object-cover rounded-xl shadow-sm mb-3"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-full aspect-square bg-white dark:bg-slate-700 rounded-xl flex items-center justify-center mb-3">
                                <Package size={40} className="text-slate-300" />
                              </div>
                            )}
                            <div className="text-center">
                              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-1">
                                الوزن التقديري
                              </p>
                              <p className="text-xs font-black text-slate-700 dark:text-slate-200">
                                {item.weight || 0} كجم
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={addItem}
                    className="w-full py-4 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-black rounded-2xl border-2 border-dashed border-indigo-200 dark:border-indigo-500/30 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition-all flex items-center justify-center gap-2"
                  >
                    <Plus size={20} />
                    <span>إضافة منتج آخر</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-8">
            {isExchange && (
              <>
                {/* تفاصيل الشحنة المرسلة جديدة */}
                <div className="p-6 bg-slate-50/50 dark:bg-slate-800/30 rounded-2xl border border-slate-200 dark:border-slate-700/50 space-y-5 text-right">
                  <div className="flex justify-between items-center pb-3 border-b border-slate-200/50 dark:border-slate-700/50">
                    <h4 className="font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-2 text-sm sm:text-base">
                      <Package size={18} className="text-indigo-500" />
                      تفاصيل الشحنة
                    </h4>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        اختر من المنتجات
                      </span>
                      <div className="relative">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={!!orderData.useProductsForShipment}
                          onChange={(e) =>
                            handleFieldChange(
                              "useProductsForShipment",
                              e.target.checked,
                            )
                          }
                        />
                        <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none dark:bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:content-[''] after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
                      </div>
                    </label>
                  </div>

                  {orderData.useProductsForShipment ? (
                    <div className="space-y-3">
                      <div className="space-y-3 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                        {(orderData.items || []).length === 0 && (
                          <div className="p-5 border border-dashed border-slate-200 dark:border-slate-700/60 rounded-xl text-center bg-white/40 dark:bg-slate-900/10">
                            <Package
                              className="mx-auto mb-2 opacity-35 text-slate-400"
                              size={20}
                            />
                            <p className="text-xs font-bold text-slate-500">
                              لم يتم إضافة أي منتج للطلب بعد
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              اضغط على زر "إضافة منتج" بالأسفل لبدء التحديد.
                            </p>
                          </div>
                        )}
                        {(orderData.items || []).map((item, index) => {
                          const product = settings.products.find(
                            (p) =>
                              p.id === item.productId ||
                              p.variants?.some((v) => v.id === item.productId),
                          );
                          const hasVariants =
                            product?.variants && product.variants.length > 0;
                          const selectedVariant = hasVariants
                            ? product.variants?.find(
                                (v) =>
                                  v.id === (item.variantId || item.productId),
                              )
                            : null;
                          const stock = hasVariants
                            ? selectedVariant?.stock || 0
                            : product?.stock || 0;

                          return (
                            <div
                              key={index}
                              className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3 relative group text-right"
                            >
                              <button
                                type="button"
                                onClick={() => removeItem(index)}
                                className="absolute top-3 left-3 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity bg-white dark:bg-slate-900 rounded-full z-10"
                              >
                                <XCircle size={20} />
                              </button>
                              <ProductSelect
                                value={item.productId}
                                onChange={(val) =>
                                  handleItemChange(index, "productId", val)
                                }
                                products={settings.products}
                                index={index}
                              />

                              {hasVariants && (
                                <select
                                  value={item.variantId || ""}
                                  onChange={(e) =>
                                    handleItemChange(
                                      index,
                                      "variantId",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none transition-all dark:text-white"
                                >
                                  <option value="">بدون متغيرات</option>
                                  {product.variants?.map((v) => (
                                    <option key={v.id} value={v.id}>
                                      {Object.entries(v.options || {})
                                        .map(([k, val]) => `${k}: ${val}`)
                                        .join(", ")}
                                    </option>
                                  ))}
                                </select>
                              )}

                              <div className="flex gap-3 items-center">
                                <div className="w-20 font-sans">
                                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">
                                    الكمية
                                  </label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={item.quantity}
                                    onChange={(e) =>
                                      handleItemChange(
                                        index,
                                        "quantity",
                                        Number(e.target.value),
                                      )
                                    }
                                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold outline-none dark:text-white text-xs"
                                  />
                                </div>
                                <div className="flex-1 font-sans">
                                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">
                                    السعر
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    value={item.price}
                                    onChange={(e) =>
                                      handleItemChange(
                                        index,
                                        "price",
                                        Number(e.target.value),
                                      )
                                    }
                                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold outline-none dark:text-white text-xs"
                                  />
                                </div>
                                <div className="flex-1 font-sans">
                                  <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">
                                    الخصم
                                  </label>
                                  <div className="flex gap-1">
                                    <input
                                      type="number"
                                      min="0"
                                      value={item.discountValue || 0}
                                      onChange={(e) =>
                                        handleItemChange(
                                          index,
                                          "discountValue",
                                          Number(e.target.value),
                                        )
                                      }
                                      className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold outline-none dark:text-white text-xs"
                                    />
                                    <select
                                      value={item.discountType || "amount"}
                                      onChange={(e) =>
                                        handleItemChange(
                                          index,
                                          "discountType",
                                          e.target.value,
                                        )
                                      }
                                      className="p-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[10px] outline-none dark:text-white"
                                    >
                                      <option value="amount">مبلغ</option>
                                      <option value="percentage">%</option>
                                    </select>
                                  </div>
                                </div>
                                <div className="flex-1 text-center text-[10px] font-bold text-slate-500 pt-5">
                                  المخزون:{" "}
                                  <span
                                    className={
                                      stock < item.quantity
                                        ? "text-red-500"
                                        : "text-emerald-500"
                                    }
                                  >
                                    {stock}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={addItem}
                        className="w-full mt-2 p-3 bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400 font-bold rounded-xl text-sm border border-amber-100 dark:border-amber-500/20 hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors flex items-center justify-center gap-2"
                      >
                        <Plus size={16} /> إضافة منتج
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="sm:col-span-1">
                          <label className="text-xs font-bold text-slate-600 dark:text-slate-400 mb-1 block">
                            عدد القطع
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={orderData.shipmentQuantity || 1}
                            onChange={(e) =>
                              handleFieldChange(
                                "shipmentQuantity",
                                Math.max(1, parseInt(e.target.value) || 1),
                              )
                            }
                            className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none dark:text-white text-sm focus:ring-1 focus:ring-amber-500"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-xs font-bold text-slate-605 dark:text-slate-400 mb-1 block flex justify-between">
                            <span>وصف المنتج</span>
                            <span className="text-[10px] text-slate-400">
                              اختياري
                            </span>
                          </label>
                          <input
                            type="text"
                            placeholder="تيشيرت، إكسسوارات، عطر، كتاب ...إلخ"
                            value={orderData.shipmentDescription || ""}
                            onChange={(e) =>
                              handleFieldChange(
                                "shipmentDescription",
                                e.target.value,
                              )
                            }
                            className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none dark:text-white text-sm focus:ring-1 focus:ring-amber-500"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400 mb-1 block">
                          سعر الشحنة المرسلة جديدة (ج.م)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={orderData.customShipmentPrice || 0}
                          onChange={(e) =>
                            handleFieldChange(
                              "customShipmentPrice",
                              Math.max(0, parseFloat(e.target.value) || 0),
                            )
                          }
                          className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none dark:text-white text-sm focus:ring-1 focus:ring-amber-500"
                          placeholder="أدخل قيمة المنتجات المرسلة"
                        />
                      </div>
                    </div>
                  )}

                  <div className="p-3 bg-cyan-50/50 dark:bg-cyan-950/20 border border-cyan-100/50 dark:border-cyan-900/40 rounded-xl flex gap-3.5 text-right items-start">
                    <Info
                      size={16}
                      className="text-cyan-500 dark:text-cyan-400 mt-0.5 flex-shrink-0"
                    />
                    <p className="text-xs text-cyan-850 dark:text-cyan-300 leading-relaxed font-medium">
                      إضافة صورة ووصف للمنتج تساعدنا علي التحقق من الشحنة في
                      حالات الإرجاع أو الاستبدال و تقلل إمكانية فقد الشحنة.
                    </p>
                  </div>
                </div>
              </>
            )}

            {(isExchange || isReturn) && (
              <>
                {/* تفاصيل الشحنة المرتجعة */}
                <div className="p-6 bg-slate-50/50 dark:bg-slate-800/30 rounded-2xl border border-slate-200 dark:border-slate-700/50 space-y-5 text-right">
                  <div className="flex justify-between items-center pb-3 border-b border-slate-200/50 dark:border-slate-700/50">
                    <h4 className="font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-2 text-sm sm:text-base">
                      <RefreshCcw
                        size={18}
                        className="text-rose-500 animate-spin-slow"
                      />
                      تفاصيل الشحنة المرتجعة
                    </h4>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        اختر من المنتجات
                      </span>
                      <div className="relative">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={!!orderData.useProductsForReturn}
                          onChange={(e) =>
                            handleFieldChange(
                              "useProductsForReturn",
                              e.target.checked,
                            )
                          }
                        />
                        <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none dark:bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:content-[''] after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
                      </div>
                    </label>
                  </div>

                  {orderData.useProductsForReturn ? (
                    <div className="space-y-4 text-right">
                      <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3 relative">
                        <label className="text-xs font-black text-slate-600 dark:text-slate-400 mb-1 block">
                          المنتج المرتجع
                        </label>
                        <ProductSelect
                          value={orderData.returnProductId || ""}
                          onChange={(val) => handleReturnProductChange(val)}
                          products={settings.products}
                          index={0}
                        />

                        {(() => {
                          const prod = settings.products.find(
                            (p) => p.id === orderData.returnProductId,
                          );
                          const hasVariants =
                            prod?.variants && prod.variants.length > 0;
                          if (!hasVariants) return null;
                          return (
                            <div className="space-y-1">
                              <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1 block">
                                اختر نوع/متغير المنتج المرتجع
                              </label>
                              <select
                                value={orderData.returnVariantId || ""}
                                onChange={(e) =>
                                  handleReturnVariantChange(e.target.value)
                                }
                                className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-205 dark:border-slate-700 rounded-lg text-sm focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none transition-all dark:text-white"
                              >
                                <option value="">بدون متغيرات</option>
                                {prod.variants?.map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {Object.entries(v.options || {})
                                      .map(([k, val]) => `${k}: ${val}`)
                                      .join(", ")}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })()}

                        <div className="flex gap-4 items-center">
                          <div className="w-24 font-sans">
                            <label className="text-xs font-bold text-slate-600 dark:text-slate-400 mb-1 block">
                              الكمية
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={orderData.returnQuantity || 1}
                              onChange={(e) => {
                                const val = Math.max(
                                  1,
                                  parseInt(e.target.value) || 1,
                                );
                                handleFieldChange("returnQuantity", val);
                              }}
                              className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold outline-none dark:text-white text-sm"
                            />
                          </div>
                          <div className="flex-1">
                            <label className="text-xs font-bold text-slate-600 dark:text-slate-400 mb-1 block">
                              الوصف للمستودع
                            </label>
                            <input
                              type="text"
                              disabled
                              value={
                                orderData.returnDescription ||
                                "يرجى اختيار المنتج مرتجع"
                              }
                              className="w-full p-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-150 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-500"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="sm:col-span-1">
                          <label className="text-xs font-bold text-slate-600 dark:text-slate-400 mb-1 block">
                            عدد القطع
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={orderData.returnQuantity || 1}
                            onChange={(e) =>
                              handleFieldChange(
                                "returnQuantity",
                                Math.max(1, parseInt(e.target.value) || 1),
                              )
                            }
                            className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold outline-none dark:text-white text-sm focus:ring-1 focus:ring-amber-500"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-xs font-bold text-slate-605 dark:text-slate-400 mb-1 block flex justify-between">
                            <span>وصف المنتج</span>
                            <span className="text-[10px] text-slate-400">
                              اختياري
                            </span>
                          </label>
                          <input
                            type="text"
                            placeholder="تيشيرت، إكسسوارات، عطر، كتاب ...إلخ"
                            value={orderData.returnDescription || ""}
                            onChange={(e) =>
                              handleFieldChange(
                                "returnDescription",
                                e.target.value,
                              )
                            }
                            className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none dark:text-white text-sm focus:ring-1 focus:ring-amber-500"
                          />
                        </div>
                      </div>

                      {/* صورة المنتج اختياري */}
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block flex justify-between">
                          <span>صورة المنتج المرتجع</span>
                          <span className="text-[10px] text-slate-400">
                            اختياري
                          </span>
                        </label>

                        {orderData.returnImage ? (
                          <div className="relative border border-slate-200 dark:border-slate-850 p-2.5 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shadow-sm">
                            <div className="flex items-center gap-3">
                              <div className="w-12 h-12 rounded-lg bg-slate-50 dark:bg-slate-800 overflow-hidden border border-slate-200 dark:border-slate-700 flex-shrink-0">
                                <img
                                  src={orderData.returnImage}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                              <span className="text-xs text-slate-500 select-none truncate max-w-[150px] font-mono">
                                {orderData.returnImage}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleFieldChange("returnImage", "")
                              }
                              className="p-1 px-3 bg-red-50 hover:bg-red-100 text-red-550 text-xs font-bold rounded-lg transition-colors border border-red-200/50"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <div
                            onClick={() => {
                              const url = prompt(
                                "أدخل رابط الصورة أو الصق رابط صورة المنتج المرتجع:",
                              );
                              if (url) {
                                handleFieldChange("returnImage", url);
                              }
                            }}
                            className="border-2 border-dashed border-slate-205 dark:border-slate-700/80 hover:border-amber-400 dark:hover:border-amber-500/80 p-8 rounded-2xl flex flex-col items-center justify-center gap-3 transition-colors cursor-pointer bg-white/50 dark:bg-slate-900/40 text-center shadow-inner"
                          >
                            <div className="p-3 bg-amber-50 dark:bg-amber-950/20 text-amber-500 rounded-full">
                              <UploadCloud size={22} />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-amber-600 dark:text-amber-400">
                                اضغط للرفع أو اسحب وأرفق صورة المنتجات
                              </p>
                              <p className="text-[10px] text-slate-400 mt-1">
                                يدعم JPG, PNG - بحد أقصى (800x400px)
                              </p>
                            </div>
                          </div>
                        )}
                        <p className="text-[10px] text-slate-400 font-bold block mt-1">
                          هذا سيساعدنا في استلام الشحنة الصحيحة من عميلك.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="p-3 bg-cyan-50/50 dark:bg-cyan-950/20 border border-cyan-100/50 dark:border-cyan-900/40 rounded-xl flex gap-3.5 text-right items-start">
                    <Info
                      size={16}
                      className="text-cyan-500 dark:text-cyan-400 mt-0.5 flex-shrink-0"
                    />
                    <p className="text-xs text-cyan-850 dark:text-cyan-300 leading-relaxed font-medium">
                      إضافة صورة ووصف للمنتج تساعدنا علي التحقق من الشحنة في
                      حالات الإرجاع أو الاستبدال و تقلل إمكانية فقد الشحنة.
                    </p>
                  </div>
                </div>
              </>
            )}

            {isCashCollection && (
              <div className="p-8 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-sm">
                <h4 className="font-extrabold text-slate-800 dark:text-white mb-6 flex items-center gap-3 text-lg">
                  <div className="w-10 h-10 bg-amber-50 dark:bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-600">
                    <Coins size={20} />
                  </div>
                  تفاصيل التحصيل النقدي
                </h4>
                <div className="space-y-5">
                  <div>
                    <label className="text-[10px] text-slate-500 font-bold uppercase mr-1 mb-2 block">
                      المبلغ المطلوب تحصيله من العميل
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={orderData.customShipmentPrice || 0}
                      onChange={(e) =>
                        handleFieldChange(
                          "customShipmentPrice",
                          Number(e.target.value),
                        )
                      }
                      className="w-full p-5 bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-3xl font-black text-xl text-center text-amber-600 outline-none focus:border-amber-400 transition-all"
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-500 font-bold uppercase mr-1 mb-2 block">
                      سبب التحصيل / ملاحظات
                    </label>
                    <textarea
                      value={orderData.shipmentDescription || ""}
                      onChange={(e) =>
                        handleFieldChange("shipmentDescription", e.target.value)
                      }
                      className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl h-24 text-sm font-bold resize-none outline-none dark:text-white"
                      placeholder="مثال: تحصيل مديونية سابقة، عربون طلب كبير..."
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Financial Summary */}
            <div className="p-8 bg-indigo-900 dark:bg-indigo-950 rounded-[2.5rem] shadow-2xl relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full -mr-32 -mt-32 transition-transform duration-700 group-hover:scale-110"></div>
              <h4 className="font-black text-white mb-8 flex items-center gap-3 text-lg relative z-10">
                <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center backdrop-blur-md">
                  <FileText size={20} className="text-indigo-200" />
                </div>
                الملخص المالي للطلب
              </h4>

              <div className="space-y-4">
                <div className="flex justify-between font-bold text-slate-300 text-sm">
                  <span>
                    المجموع الفرعي{" "}
                    {orderData.source === "synced" ? "(المنصة)" : ""}
                  </span>
                  <span>
                    {(orderData.source === "synced" && orderData.totalPrice
                      ? orderData.totalPrice
                      : subtotal
                    ).toLocaleString()}{" "}
                    ج.م
                  </span>
                </div>

                {!isReturn && !isCashCollection && (
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-slate-400 font-bold uppercase flex justify-between">
                        <span>مصاريف الشحن</span>
                        <span className="text-indigo-400">تلقائي</span>
                      </label>
                      <input
                        type="number"
                        value={orderData.shippingFee || 0}
                        onChange={(e) =>
                          handleFieldChange(
                            "shippingFee",
                            Number(e.target.value),
                          )
                        }
                        className="w-full p-3 bg-white/5 border border-white/10 rounded-xl font-bold text-white outline-none focus:bg-white/10 transition-all text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-slate-400 font-bold uppercase">
                        خصم إضافي
                      </label>
                      <input
                        type="number"
                        value={orderData.discount || 0}
                        onChange={(e) =>
                          handleFieldChange("discount", Number(e.target.value))
                        }
                        className="w-full p-3 bg-white/5 border border-white/10 rounded-xl font-bold text-white outline-none focus:bg-white/10 transition-all text-sm"
                      />
                    </div>
                  </div>
                )}

                {isExchange && (
                  <div className="flex justify-between font-bold text-orange-400 bg-orange-400/10 p-3.5 rounded-2xl border border-orange-400/20 text-xs">
                    <span>رصيد سابق (إستبدال)</span>
                    <span>-{creditAmount.toLocaleString()} ج.م</span>
                  </div>
                )}

                <div className="p-5 bg-white/5 rounded-2xl border border-white/10 flex justify-between items-center group transition-all hover:bg-white/10">
                  <div>
                    <span className="font-black text-indigo-200 text-sm flex items-center gap-2">
                      {finalAmount >= 0 ? "المطلوب تحصيله" : "المستحق للعميل"}
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="font-black text-white text-2xl">
                        {Math.abs(
                          orderData.totalAmountOverride ??
                            (orderData.source === "synced" &&
                            orderData.totalPrice
                              ? orderData.totalPrice
                              : finalAmount),
                        ).toLocaleString()}{" "}
                        ج.م
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowEditTotalModal(true)}
                        className="p-1.5 bg-indigo-500 text-white rounded-lg hover:bg-indigo-400 shadow-lg group-hover:scale-110 transition-transform"
                      >
                        <Edit3 size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="w-12 h-12 bg-indigo-500/20 rounded-xl flex items-center justify-center text-indigo-200 border border-indigo-500/30">
                    <Calculator size={20} />
                  </div>
                </div>
              </div>
            </div>

            {/* Advance Payment Section */}
            <div className="p-8 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-sm relative overflow-hidden">
              <h4 className="font-extrabold text-slate-800 dark:text-white mb-6 flex items-center justify-between text-lg">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-600">
                    <Coins size={20} />
                  </div>
                  العربون والدفع المقدم
                </div>
                {orderData.advancePayment > 0 && (
                  <span className="text-xs font-black px-3 py-1 bg-emerald-500 text-white rounded-full">
                    مفعل
                  </span>
                )}
              </h4>

              <div className="space-y-5">
                <div className="relative group">
                  <label className="text-[10px] text-slate-500 font-bold uppercase mr-1 mb-2 block tracking-wider">
                    مبلغ العربون المستلم من العميل
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={orderData.advancePayment || 0}
                    onChange={(e) =>
                      handleFieldChange(
                        "advancePayment",
                        Number(e.target.value),
                      )
                    }
                    className="w-full p-5 bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-3xl font-black text-xl text-center text-emerald-600 outline-none focus:border-emerald-400 dark:focus:border-emerald-500/50 transition-all"
                    placeholder="0"
                  />
                  <div className="absolute top-[3.25rem] left-5 pointer-events-none text-slate-400 group-focus-within:text-emerald-500 transition-colors text-xs font-black uppercase">
                    ج.م
                  </div>
                </div>

                {orderData.advancePayment > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-4 p-5 bg-slate-50/50 dark:bg-slate-800/50 rounded-3xl border border-slate-200/50 dark:border-slate-700/50"
                  >
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-slate-500 font-bold uppercase mr-1 tracking-wider leading-none mb-1 block">
                        حساب الاستلام / الخزينة
                      </label>
                      <select
                        value={
                          orderData.advancePaymentTreasuryId
                            ? `treasury_${orderData.advancePaymentTreasuryId}`
                            : orderData.advancePaymentPartnerId
                              ? `partner_${orderData.advancePaymentPartnerId}`
                              : orderData.advancePaymentEmployeeId
                                ? `employee_${orderData.advancePaymentEmployeeId}`
                                : ""
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val.startsWith("treasury_")) {
                            handleFieldChange(
                              "advancePaymentTreasuryId",
                              val.replace("treasury_", ""),
                            );
                            handleFieldChange("advancePaymentPartnerId", "");
                            handleFieldChange("advancePaymentEmployeeId", "");
                          } else if (val.startsWith("partner_")) {
                            handleFieldChange(
                              "advancePaymentPartnerId",
                              val.replace("partner_", ""),
                            );
                            handleFieldChange("advancePaymentTreasuryId", "");
                            handleFieldChange("advancePaymentEmployeeId", "");
                          } else if (val.startsWith("employee_")) {
                            handleFieldChange(
                              "advancePaymentEmployeeId",
                              val.replace("employee_", ""),
                            );
                            handleFieldChange("advancePaymentPartnerId", "");
                            handleFieldChange("advancePaymentTreasuryId", "");
                          } else {
                            handleFieldChange("advancePaymentPartnerId", "");
                            handleFieldChange("advancePaymentTreasuryId", "");
                            handleFieldChange("advancePaymentEmployeeId", "");
                          }
                        }}
                        className="w-full p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-black outline-none"
                      >
                        <option value="">-- اختر حساب الاستلام --</option>
                        {treasury?.accounts && (
                          <optgroup label="الحسابات البنكية">
                            {(Array.isArray(treasury.accounts) ? treasury.accounts : Object.values(treasury.accounts || {})).map((acc: any, idx: number) => {
                              const accId = acc?.id || acc?._id || `acc_${idx}`;
                              return (
                                <option
                                  key={`treasury_${accId}`}
                                  value={`treasury_${accId}`}
                                >
                                  {acc.name || `حساب #${idx + 1}`}
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                        {(settings.employees || []).length >= 0 && (
                          <optgroup label="العهدة النقدية (شركاء وموظفين)">
                            <option value="employee_admin">المدير (أنت)</option>
                            {(Array.isArray(settings.partners) ? settings.partners : Object.values(settings.partners || {})).map((p: any, idx: number) => {
                              const pId = p?.id || p?._id || `partner_${idx}`;
                              return (
                                <option
                                  key={`partner_${pId}`}
                                  value={`partner_${pId}`}
                                >
                                  {p.name || `شريك #${idx + 1}`} (شريك)
                                </option>
                              );
                            })}
                            {(settings.employees || []).map((emp: any, idx: number) => {
                              const empId = emp?.id || emp?._id || `emp_${idx}`;
                              return (
                                <option
                                  key={`employee_${empId}`}
                                  value={`employee_${empId}`}
                                >
                                  {emp.name || `موظف #${idx + 1}`} (موظف)
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="هاتف المستلم..."
                        value={orderData.advancePaymentRecipientPhone || ""}
                        onChange={(e) =>
                          handleFieldChange(
                            "advancePaymentRecipientPhone",
                            e.target.value
                          )
                        }
                        className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl text-[10px] font-black outline-none"
                      />
                      <input
                        type="text"
                        placeholder="بيانات المحول..."
                        value={orderData.advancePaymentSenderDetails || ""}
                        onChange={(e) =>
                          handleFieldChange(
                            "advancePaymentSenderDetails",
                            e.target.value
                          )
                        }
                        className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl text-[10px] font-black outline-none"
                      />
                    </div>
                  </motion.div>
                )}

                {/* Advance Payment History Log */}
                {isEditing && orderData.advancePaymentHistory && orderData.advancePaymentHistory.length > 0 && (
                  <div className="mt-4 p-5 bg-slate-100/50 dark:bg-slate-800/30 rounded-3xl border border-slate-200/50 dark:border-slate-700/50">
                    <h5 className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-4 flex items-center gap-2">
                       <History size={14} className="text-slate-400" />
                       سجل تحديثات العربون
                    </h5>
                    <div className="space-y-3 max-h-40 overflow-y-auto no-scrollbar">
                      {orderData.advancePaymentHistory.slice().reverse().map((log) => (
                        <div key={log.id} className="text-right p-3 bg-white dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
                          <div className="flex justify-between items-center mb-1">
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg ${
                              log.action === "created" ? "bg-emerald-50 text-emerald-600" : 
                              log.action === "deleted" ? "bg-rose-50 text-rose-600" : "bg-blue-50 text-blue-600"
                            }`}>
                              {log.action === "created" ? "إضافة" : log.action === "deleted" ? "مسح" : "تعديل"}
                            </span>
                            <span className="text-[9px] text-slate-400 font-bold tabular-nums">
                              {new Date(log.timestamp).toLocaleString("ar-EG")}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            مبلغ: {log.amount.toLocaleString()} - {log.recipientName || "غير محدد"}
                          </p>
                          <span className="text-[9px] text-slate-400 block mt-1">
                            بواسطة: {log.userName}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-8 py-5 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800/50 rounded-b-[2.5rem] flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-3 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-2xl font-bold text-sm hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
          >
            إلغاء
          </button>
          <button
            type="submit"
            className="px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-sm shadow-lg shadow-indigo-600/30 flex items-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-all"
          >
            <Save size={18} />
            <span>{isEditing ? "حفظ التعديلات" : "إنشاء الطلب"}</span>
          </button>
        </div>
      </motion.form>
    </div>
  );
};

export default OrdersList;
