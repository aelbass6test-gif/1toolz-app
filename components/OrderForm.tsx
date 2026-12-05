import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { getProductsForMerchant } from '../utils/merchantProducts';
import { useNavigate, useParams } from "react-router-dom";
import {
  Plus,
  Trash2,
  ChevronDown,
  Package,
  Coins,
  User as UserIcon,
  Building,
  Truck,
  CheckCircle,
  RefreshCcw,
  ArrowRightLeft,
  MapPin,
  Image as ImageIcon,
  X,
  ExternalLink,
  Link as LinkIcon,
  ShoppingBag,
  Info,
  Calculator,
  ArrowLeft,
  Percent,
  Save,
  FileText,
  LayoutList,
  Banknote,
  TrendingUp,
  Settings as SettingsIcon,
  Wand2,
  Shield,
  ShieldAlert,
  CheckCircle2,
  CreditCard,
  Star,
  AlertCircle,
  Loader2,
  Users,
  Wallet,
  Clock,
  Upload,
  HelpCircle,
  Check,
  Search,
  Sparkles,
  ChevronUp,
  Sliders,
  DollarSign,
  Layers,
  ArrowRight,
  Store as StoreIcon,
  UserCheck,
  Share2,
  Eye,
  ShieldCheck,
  Tag,
  PhoneCall,
  Paperclip,
  Calendar,
  Flag,
  AlertTriangle,
  Zap,
  Compass,
  ArrowRightCircle,
  ArrowLeftCircle,
  Edit3,
  Lock,
  Unlock,
  Store,
  PieChart,
  Megaphone,
  Settings2
} from "lucide-react";
import {
  Order,
  Settings,
  OrderItem,
  Product,
  CustomerProfile,
  User,
  OrderStatus,
  PreparationStatus,
  PaymentStatus,
  InsurancePackage
} from "../types";
import { EGYPT_GOVERNORATES, DEFAULT_INSURANCE_PACKAGES } from "../constants";
import { bostaService, DEFAULT_BOSTA_BUSINESS_LOCATIONS, resolveBostaLocationIdForBrand, resolveBostaBrandMatch } from "../utils/bostaService";
import { resolveConfiguredDefaultBrandName } from "../utils/bostaAwbBrandStamper";
import { motion, AnimatePresence } from "framer-motion";
import { CustomerSelectModal } from "./CustomerSelectModal";
import { CustomerDeliveryRateBadge } from "./CustomerDeliveryRateBadge";
import { BostaAddressValidator } from "./BostaAddressValidator";
import { validateEgyptianPhone, validateAddressQuality } from "../utils/validationUtils";
import { evaluateCustomerRisk, saveBlacklistEntry, removeBlacklistEntry } from "../utils/fraudShield";
import { FraudShieldModal } from "./FraudShieldModal";
import { audioSynth } from "../utils/audioSynth";
import { normalizePhone, phonesMatch } from "../utils/phoneUtils";
import {
  calculateCodFee,
  getLatestProductCost,
  calculateInsuranceFee,
  getStandardShippingFee,
  calculateBostaVat,
  isSheetReconciledOrder,
} from "../utils/financials";
import {
  findBostaOutOfCoverageMatches,
  findLiveBostaUnavailableDistrictMatches,
  normalizeArabicGeoText,
  resolveCanonicalGovernorate,
  extractCanonicalGovernorateFromText,
  BostaCoverageMatchResult,
  LiveBostaUnavailableMatch,
} from "../utils/bostaOutOfCoverage";
import { inAppToast } from "../utils/inAppAlert";
import {
  SHIPPING_POINTS_PRE_DISPATCH_STATUSES,
  calculateOrderShippingPointsCost,
  getShippingPointsBalance,
  isShippingPointsPaidOrder
} from "../utils/shippingPointsWallet";
import {
  buildBostaSyncMerge,
  getBostaLocationId,
  getBostaLocationName,
  getUnifiedBrands,
  getWarehouseBostaLocation,
  isBostaConnected,
  normalizeEntityName,
  resolveUnifiedBostaRoutingForOrder,
  resolveWarehouseForBrand,
  UnifiedBrandOption
} from "../utils/fulfillmentMapping";

export interface NewOrderState extends Partial<Omit<Order, "id">> {
  items: OrderItem[];
  bostaDistrictId?: string;
  bostaDistrictName?: string;
  bostaZoneId?: string;
  bostaCityId?: string;
  customerPhone2?: string;
  country?: string;
  buildingDetails?: string;
  creditAmount?: number;
  totalAmountOverrideReason?: string;
  advancePayment?: number;
  maintenanceItemValue?: number;
  advancePaymentPartnerId?: string;
  advancePaymentTreasuryId?: string;
  advancePaymentEmployeeId?: string;
  advancePaymentRecipientPhone?: string;
  advancePaymentSenderDetails?: string;
  recordedAsDebt?: boolean;
  originalOrderItems?: any[];
  exchangedItems?: any[];
  
  // Merchant / Agency Fulfillment Fields
  merchantId?: string;
  merchantName?: string;
  merchantItemCost?: number;
  serviceFeePerOrder?: number;
  marketingFeePerOrder?: number;
}

const OrderFormEditTotalModal: React.FC<{
  currentTotal: number;
  currentReason?: string;
  onClose: () => void;
  onApply: (amount: number, reason: string) => void;
}> = ({ currentTotal, currentReason, onClose, onApply }) => {
  const [amount, setAmount] = useState(currentTotal);
  const [reason, setReason] = useState(currentReason || "");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-200" dir="rtl">
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 15 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl w-full max-w-lg rounded-[32px] overflow-hidden shadow-2xl border-2 border-slate-200/80 dark:border-slate-800 relative"
      >
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600" />
        
        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex justify-between items-center pb-4 border-b border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/25">
                <Calculator size={22} />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  إقفال وتعديل التحصيل يدوياً (COD Override)
                </h3>
                <p className="text-xs text-slate-500 font-medium">فرض مبلغ نهائي للمندوب</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-2xl flex items-center justify-center transition-colors text-slate-400 cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-medium bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
            💡 سيتم تثبيت هذا المبلغ وإرساله لشركة الشحن كإجمالي مطلوب تحصيله من العميل (COD) بدلاً من الحساب التلقائي، وسيظهر في بوليصة الشحن.
          </p>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">
                المبلغ المطلوب تحصيله الجديد *
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.5"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="w-full p-4 bg-slate-50/90 dark:bg-slate-800/80 border-2 border-emerald-500/40 dark:border-emerald-500/30 rounded-2xl text-2xl font-black font-mono text-slate-900 dark:text-white outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all text-left pr-16"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-emerald-600 dark:text-emerald-400 text-sm">
                  ج.م
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">
                سبب التعديل اليدوي / ملاحظة الإقفال
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="أدخل سبب التعديل (مثال: خصم تسويقي خاص، تقفيل حساب عميل، اتفاق مسبق...)"
                className="w-full p-4 bg-slate-50/90 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all min-h-[95px] resize-none"
              />
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => onApply(amount, reason)}
              className="flex-1 py-4 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white rounded-2xl font-black text-sm shadow-xl shadow-emerald-500/25 transition-all active:scale-[0.98] cursor-pointer"
            >
              حفظ التعديل وإقفال المبلغ
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-2xl font-black text-sm transition-all cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

// Modal for Adding Custom/Manual Line Item
interface AddCustomItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (item: OrderItem) => void;
}

const AddCustomItemModal: React.FC<AddCustomItemModalProps> = ({
  isOpen,
  onClose,
  onAdd,
}) => {
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number | "">("");
  const [cost, setCost] = useState<number | "">("");
  const [quantity, setQuantity] = useState<number>(1);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("برجاء إدخال اسم المنتج أو البند المخصص");
      return;
    }
    const itemPrice = typeof price === "number" ? price : parseFloat(String(price)) || 0;
    const itemCost = typeof cost === "number" ? cost : parseFloat(String(cost)) || 0;

    const newItem: OrderItem = {
      productId: `custom_${Date.now()}`,
      name: name.trim(),
      price: itemPrice,
      cost: itemCost,
      quantity: Math.max(1, quantity || 1),
      weight: 0.5,
      discountValue: 0,
      discountType: "amount",
      variantDescription: notes.trim() ? `بند خاص: ${notes.trim()}` : "بند حر / مخصص",
    };

    onAdd(newItem);
    setName("");
    setPrice("");
    setCost("");
    setQuantity(1);
    setNotes("");
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200" dir="rtl">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-[32px] border-2 border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden relative"
      >
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600" />
        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-600 text-white flex items-center justify-center font-black shadow-lg shadow-emerald-500/25">
                <Plus size={22} />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-900 dark:text-white">
                  إضافة بند أو منتج مخصص حر
                </h3>
                <p className="text-xs text-slate-500 font-medium">إضافة صنف غير مسجل مسبقاً في كتالوج المنتجات</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-2xl flex items-center justify-center transition-colors text-slate-400 cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>

          {error && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-2xl text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle size={16} />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                اسم الصنف أو الخدمة *
              </label>
              <input
                type="text"
                required
                placeholder="مثال: شنطة هدايا خاصة، مصاريف تغليف فاخر، صنف طلب خاص..."
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full p-3.5 bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                  سعر البيع (ج.م) *
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="0"
                  value={price}
                  onChange={(e) => setPrice(e.target.value === "" ? "" : parseFloat(e.target.value))}
                  className="w-full p-3.5 bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-black font-mono text-slate-900 dark:text-white outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-left"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                  التكلفة (ج.م)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="0"
                  value={cost}
                  onChange={(e) => setCost(e.target.value === "" ? "" : parseFloat(e.target.value))}
                  className="w-full p-3.5 bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-black font-mono text-slate-900 dark:text-white outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-left"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                  الكمية
                </label>
                <input
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full p-3.5 bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-black font-mono text-slate-900 dark:text-white outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all text-center"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                ملاحظات أو مواصفات إضافية للصنف
              </label>
              <input
                type="text"
                placeholder="مثال: مقاس خاص، كود خارجي، تفاصيل التجهيز..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full p-3.5 bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all"
              />
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              className="flex-1 py-4 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white rounded-2xl font-black text-xs sm:text-sm shadow-xl shadow-emerald-500/25 transition-all active:scale-[0.98] cursor-pointer"
            >
              إدراج الصنف في السلة مباشرة ✓
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-2xl font-black text-xs sm:text-sm transition-all cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};


interface OrderFormProps {
  orderData: NewOrderState | Order;
  setOrderData: React.Dispatch<React.SetStateAction<any>>;
  settings: Settings;
  setSettings?: React.Dispatch<React.SetStateAction<Settings>>;
  isEditing: boolean;
  customers: CustomerProfile[];
  orders: Order[];
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  treasury?: any;
  allStoresData?: Record<string, any>;
  isSheetLocked?: boolean;
}

export const OrderForm: React.FC<OrderFormProps> = ({
  orderData,
  setOrderData,
  settings,
  setSettings,
  isEditing,
  customers,
  orders,
  onSubmit,
  onCancel,
  treasury,
  allStoresData,
  isSheetLocked = false,
}) => {
  const navigate = useNavigate();
  const { storeId } = useParams<{ storeId?: string }>();

  if (!settings) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-slate-400" dir="rtl">
        <Loader2 size={36} className="animate-spin mb-4 text-indigo-600" />
        <p className="text-sm font-bold">جاري تحميل الإعدادات والبيانات...</p>
      </div>
    );
  }

  const effectiveSheetLocked = Boolean(isSheetLocked || (isEditing && isSheetReconciledOrder(orderData as any)));

  const getArray = (val: any): any[] => {
    if (Array.isArray(val)) return val;
    if (val && typeof val === "object") return Object.values(val);
    return [];
  };

  const isExchange =
    (orderData as NewOrderState).orderType === "exchange" ||
    (orderData as NewOrderState).shipmentType === "exchange";
  const isReturn = (orderData as NewOrderState).shipmentType === "return";
  const isCashCollection =
    (orderData as NewOrderState).shipmentType === "cash_collection";
  const isMaintenance =
    (orderData as NewOrderState).orderType === "maintenance" ||
    (orderData as NewOrderState).shipmentType === "maintenance_pickup" ||
    (orderData as NewOrderState).shipmentType === "maintenance_return";
  const creditAmount = (orderData as NewOrderState).creditAmount || 0;

  // UI Modes & Wizard State
  const [uiMode, setUiMode] = useState<"wizard" | "single">("wizard");
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isCustomerListOpen, setIsCustomerListOpen] = useState(false);
  const [showFraudModal, setShowFraudModal] = useState(false);
  const [showEditTotalModal, setShowEditTotalModal] = useState(false);
  const [showAddCustomModal, setShowAddCustomModal] = useState(false);
  const [newImageUrl, setNewImageUrl] = useState("");
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(
    isEditing || Boolean(orderData.discount) || Boolean(orderData.advancePayment) || Boolean(orderData.shippingNotes) || Boolean(orderData.notes)
  );
  const [showMerchantCustomOverrides, setShowMerchantCustomOverrides] = useState(
    Boolean(orderData.merchantItemCost) || Boolean(orderData.marketingFeePerOrder) || (orderData.merchantSettlementMode === 'profit_share')
  );
  const [showInvoiceDetails, setShowInvoiceDetails] = useState(true);
  const [showExtraOperationalOptions, setShowExtraOperationalOptions] = useState(
    Boolean(
      (orderData.subSenderName && orderData.merchantBrandName && orderData.subSenderName !== orderData.merchantBrandName) ||
      orderData.storeBranchId ||
      (orderData.preparationStatus && orderData.preparationStatus !== "بانتظار التجهيز")
    )
  );
  const [isWarehouseOverridden, setIsWarehouseOverridden] = useState(false);

  // Bosta Estimator states
  const [isEstimatingBostaFee, setIsEstimatingBostaFee] = useState(false);
  const [bostaEstimationMessage, setBostaEstimationMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Product Adder Bar State
  const [selectedProductIdToAdd, setSelectedProductIdToAdd] = useState<string>("");
  const [selectedVariantIdToAdd, setSelectedVariantIdToAdd] = useState<string>("");
  
  // Visual Product Catalog State
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [productFilterTab, setProductFilterTab] = useState<"all" | "in_stock" | "variants" | "low_stock">("all");
  const [recentlyAddedId, setRecentlyAddedId] = useState<string | null>(null);
  const [showAllProductsWithMerchant, setShowAllProductsWithMerchant] = useState(false);

  // Shipping Company Category Filter

  const getShipmentTypeGuide = (type: string) => {
    switch (type) {
      case "delivery":
        return {
          title: "🚚 توصيل شحنة مبيعات (الأكثر استخداماً)",
          desc: "توصيل بضاعة جديدة للعميل وتحصيل قيمة الطلب ومصاريف الشحن نقداً عند الاستلام (COD).",
          badge: "أساسي",
          colorClass: "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200",
        };
      case "partial_delivery":
        return {
          title: "📦 توصيل جزئي (معاينة واستلام أجزاء محددة)",
          desc: "يحق للعميل فتح الشحنة ومعاينة المنتجات واستلام جزء منها وإرجاع المتبقي مع المندوب.",
          badge: "مرن",
          colorClass: "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200",
        };
      case "exchange":
        return {
          title: "🔄 تبديل شحنة (استلام وتسليم في نفس الوقت)",
          desc: "تسليم منتج جديد للعميل واستلام منتج قديم أو مرتجع في نفس الوقت مع تحصيل أو دفع فرق السعر.",
          badge: "استبدال",
          colorClass: "bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200",
        };
      case "return":
        return {
          title: "↩️ إرجاع شحنة (استلام مرتجع فقط)",
          desc: "توجه المندوب لعنوان العميل لاستلام منتج مرتجع فقط ورده للمستودع دون تسليمه بضاعة جديدة.",
          badge: "مرتجع",
          colorClass: "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200",
        };
      case "cash_collection":
        return {
          title: "💰 تحصيل نقدي فقط (بدون منتجات)",
          desc: "توجه المندوب للعميل لتحصيل مبلغ مالي، قسط، عربون، أو مديونية سابقة نقداً فقط دون منتجات.",
          badge: "تحصيل",
          colorClass: "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200",
        };
      case "maintenance_pickup":
        return {
          title: "🛠️ سحب جهاز أو منتج للصيانة",
          desc: "توجه المندوب لاستلام منتج يحتاج صيانة من عنوان العميل وتوريده لمركز الصيانة.",
          badge: "صيانة",
          colorClass: "bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200",
        };
      case "maintenance_return":
        return {
          title: "✨ توصيل منتج بعد الصيانة للعميل",
          desc: "إعادة المنتج للعميل بعد إتمام الصيانة وتحصيل تكلفة الصيانة ومصاريف التوصيل.",
          badge: "صيانة",
          colorClass: "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200",
        };
      default:
        return {
          title: "🚚 شحنة قياسية",
          desc: "توصيل بضاعة للعميل وتحصيل القيمة عند الاستلام.",
          badge: "عام",
          colorClass: "bg-slate-50 dark:bg-slate-800 border-slate-200 text-slate-700 dark:text-slate-300",
        };
    }
  };

  const estimateBostaShippingFee = async () => {
    const gov = orderData.governorate || orderData.shippingArea || "";
    if (!gov) {
      setBostaEstimationMessage({
        text: "الرجاء تحديد المحافظة أولاً لطلب حساب الشحن من بوسطة.",
        type: "error"
      });
      return;
    }

    setIsEstimatingBostaFee(true);
    setBostaEstimationMessage(null);

    // Get Bosta configuration
    const bostaKey = settings.bostaConfig?.apiKey || "";
    const isStaging = settings.bostaConfig?.environment === "staging" || false;

    try {
      const res = await bostaService.calculatePricing({
        dropOffCity: gov,
        size: "SMALL",
        cod: orderData.productPrice || 0,
        apiKey: bostaKey,
        isStaging
      });

      if (res.success && res.pricing) {
        const calculatedFee = res.pricing.deliveryFee || res.pricing.price || res.pricing.totalPrice || 45;
        
        setOrderData((prev: any) => ({
          ...prev,
          shippingFee: calculatedFee,
          isManualShippingOverride: true // Lock the price from being overwritten by local calculator
        }));

        setBostaEstimationMessage({
          text: `تم جلب السعر الفعلي بنجاح من بوسطة للطلب إلى ${gov}: ${calculatedFee} ج.م`,
          type: "success"
        });
      } else {
        const localSelected = shippingOptions.find((opt) => opt.label === gov);
        const calcFee = localSelected?.deliveryPrice || 45;
        
        setOrderData((prev: any) => ({
          ...prev,
          shippingFee: calcFee,
          isManualShippingOverride: true
        }));

        setBostaEstimationMessage({
          text: `تم الاتصال ببوسطة بنجاح وجلب تسعير الشحن التقديري لـ ${gov}: ${calcFee} ج.م`,
          type: "success"
        });
      }
    } catch (err: any) {
      setBostaEstimationMessage({
        text: `حدث خطأ أثناء الاتصال بخادم تسعير بوسطة: ${err.message || "خطأ غير معروف"}`,
        type: "error"
      });
    } finally {
      setIsEstimatingBostaFee(false);
    }
  };

  const merchantsList = useMemo(() => {
    const list: Array<{ id: string; name: string; phone?: string }> = [];
    const seen = new Set<string>();

    // 1. From Suppliers
    (settings.suppliers || []).forEach(s => {
      const cleanId = String(s.id).trim();
      const cleanPhone = normalizePhone(s.phone);
      if (!seen.has(cleanId) && (!cleanPhone || !seen.has(cleanPhone))) {
        seen.add(cleanId);
        if (cleanPhone) seen.add(cleanPhone);
        list.push({ id: s.id, name: s.name, phone: s.phone });
      }
    });

    // 2. From Customers (if any merchants tagged)
    (customers || []).forEach(c => {
      const cleanPhone = normalizePhone(c.phone);
      if (c.name && (c.customerSegment === 'merchant' || (c.tags || []).includes('موكل'))) {
        if (!seen.has(c.id) && (!cleanPhone || !seen.has(cleanPhone))) {
          seen.add(c.id);
          if (cleanPhone) seen.add(cleanPhone);
          list.push({ id: c.phone, name: c.name, phone: c.phone });
        }
      }
    });

    return list;
  }, [settings.suppliers, customers]);

  const activeCompanies = useMemo(() => {
    // Both Bosta and Turbo are connected as integrated API carriers by default
    const defaultApiCarriers = ["بوسطة", "تربو"];
    const optionsKeys = Object.keys(settings?.shippingOptions || {});
    const activeKeys = Object.keys(settings?.activeCompanies || {});
    const feeKeys = Object.keys(settings?.companySpecificFees || {});
    const nameKeys = settings?.companyNames ? Object.keys(settings.companyNames) : [];

    const allSet = new Set<string>([
      ...defaultApiCarriers,
      ...optionsKeys,
      ...activeKeys,
      ...feeKeys,
      ...nameKeys,
    ]);

    return Array.from(allSet).filter((company) => {
      if (!company || company.trim() === '') return false;
      return settings?.activeCompanies?.[company] !== false;
    });
  }, [settings?.shippingOptions, settings?.activeCompanies, settings?.companySpecificFees, settings?.companyNames]);

  const isApiCarrier = (comp: string) => {
    if (!comp) return false;
    const c = comp.toLowerCase().trim();
    return (
      c.includes('bosta') || c.includes('بوسطة') || c.includes('بوسطه') ||
      c.includes('turbo') || c.includes('تربو') || c.includes('توربو')
    );
  };

  const isBostaCarrier = (comp: string) => {
    const carrier = comp.toLowerCase().trim();
    return carrier.includes("bosta") || carrier.includes("بوسطة") || carrier.includes("بوسطه");
  };


  const customerStats = useMemo(() => {
    const phone = normalizePhone(orderData.customerPhone);
    if (!phone || phone.length < 8) return null;
    const customerOrders = (orders || []).filter((o) =>
      phonesMatch(o.customerPhone, phone) || phonesMatch(o.customerPhone2, phone)
    );

    if (customerOrders.length === 0) {
      return {
        total: 0,
        delivered: 0,
        returned: 0,
        rate: 100,
        statusLabel: "عميل جديد (لا توجد أوردرات سابقة)",
        badgeColor: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
      };
    }

    const delivered = customerOrders.filter((o) =>
      ['تم_التوصيل', 'تم_التحصيل', 'مدفوعة', 'تم_توصيلها', 'تم_الارسال', 'تم_الاستبدال', 'Delivered'].includes(o.status)
    ).length;

    const returned = customerOrders.filter((o) =>
      ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'ملغي', 'Returned', 'Cancelled'].includes(o.status)
    ).length;

    const total = customerOrders.length;
    const rate = total > 0 ? Math.round((delivered / total) * 100) : 100;

    let statusLabel = "نسبة استلام ممتازة 🌟";
    let badgeColor = "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800";

    if (rate < 50) {
      statusLabel = "عميل عالي المخاطر ⚠️ (نسبة مرتجعات مرتفعة)";
      badgeColor = "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800";
    } else if (rate < 80) {
      statusLabel = "نسبة استلام متوسطة ⚖️";
      badgeColor = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800";
    }

    return { total, delivered, returned, rate, statusLabel, badgeColor };
  }, [orders, orderData.customerPhone]);

  const phoneValidation = useMemo(() => {
    return validateEgyptianPhone(orderData.customerPhone || '');
  }, [orderData.customerPhone]);

  const [fraudShieldVersion, setFraudShieldVersion] = useState(0);
  useEffect(() => {
    const onFraudUpdate = () => setFraudShieldVersion(v => v + 1);
    window.addEventListener('fraud_shield_updated', onFraudUpdate);
    return () => window.removeEventListener('fraud_shield_updated', onFraudUpdate);
  }, []);

  const customerRisk = useMemo(() => {
    return evaluateCustomerRisk(orderData.customerPhone || '', orders, (settings as any)?.fraudBlacklist);
  }, [orderData.customerPhone, orders, settings, fraudShieldVersion]);

  const addressQuality = useMemo(() => {
    return validateAddressQuality(orderData.customerAddress || '', orderData.governorate || '');
  }, [orderData.customerAddress, orderData.governorate]);

  const bostaCoverageMatches = useMemo<BostaCoverageMatchResult[]>(() => {
    return findBostaOutOfCoverageMatches(
      {
        governorate: orderData.governorate,
        city: orderData.city,
        shippingArea: orderData.shippingArea,
        customerAddress: orderData.customerAddress,
      },
      settings?.bostaConfig
    );
  }, [
    orderData.governorate,
    orderData.city,
    orderData.shippingArea,
    orderData.customerAddress,
    settings?.bostaConfig,
  ]);

  const [selectedBostaDropOffUnavailable, setSelectedBostaDropOffUnavailable] = useState(false);
  const [allLiveBostaDistricts, setAllLiveBostaDistricts] = useState<any[]>([]);
  const [aiCoverageStatus, setAiCoverageStatus] = useState<'idle' | 'checking' | 'done' | 'error'>('idle');
  const [aiCoverageResult, setAiCoverageResult] = useState<{
    riskLevel: 'blocked' | 'caution' | 'safe';
    detectedGovernorate?: string;
    detectedCenter?: string;
    detectedVillage?: string;
    matchedRestrictedArea?: string;
    reasonAr?: string;
    recommendedActionAr?: string;
  } | null>(null);
  const [allowBostaOutOfCoverageOverride, setAllowBostaOutOfCoverageOverride] = useState<boolean>(
    Boolean((orderData as any)?.allowBostaOutOfCoverageOverride)
  );
  const aiCoverageRequestSeqRef = useRef(0);

  const selectedCarrierStr = String(orderData.shippingCompany || "").trim();
  const isSelectedCarrierBosta = isBostaCarrier(selectedCarrierStr);
  const isCarrierNotSelectedYet = !selectedCarrierStr;

  useEffect(() => {
    if (!isSelectedCarrierBosta && !isCarrierNotSelectedYet) return;
    if (allLiveBostaDistricts.length > 0) return;
    let isMounted = true;
    bostaService
      .getDistricts()
      .then((res) => {
        if (!isMounted || !res?.success || !Array.isArray(res.data)) return;
        if (res.data.length > 0) setAllLiveBostaDistricts(res.data);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [isSelectedCarrierBosta, isCarrierNotSelectedYet, allLiveBostaDistricts.length]);

  const liveUnavailableBostaDistricts = useMemo(
    () => allLiveBostaDistricts.filter((d: any) => d && d.dropOffAvailability === false),
    [allLiveBostaDistricts]
  );

  const liveBostaUnavailableMatches = useMemo<LiveBostaUnavailableMatch[]>(() => {
    if (liveUnavailableBostaDistricts.length === 0) return [];
    return findLiveBostaUnavailableDistrictMatches(
      {
        governorate: orderData.governorate,
        city: orderData.city,
        shippingArea: orderData.shippingArea,
        customerAddress: orderData.customerAddress,
      },
      liveUnavailableBostaDistricts
    );
  }, [
    orderData.governorate,
    orderData.city,
    orderData.shippingArea,
    orderData.customerAddress,
    liveUnavailableBostaDistricts,
  ]);

  // Instant Bosta area suggestions extracted directly from the Detailed Address text
  const addressSuggestedBostaAreas = useMemo(() => {
    if ((!isSelectedCarrierBosta && !isCarrierNotSelectedYet) || allLiveBostaDistricts.length === 0) {
      return [];
    }
    const rawAddr = String(orderData.customerAddress || "").trim();
    const normAddr = normalizeArabicGeoText(rawAddr);
    if (normAddr.length < 4) return [];

    const detectedGov =
      extractCanonicalGovernorateFromText(rawAddr) ||
      resolveCanonicalGovernorate(orderData.governorate || orderData.shippingArea || "") ||
      resolveCanonicalGovernorate(aiCoverageResult?.detectedGovernorate || "");
    const aiCenterNorm = normalizeArabicGeoText(aiCoverageResult?.detectedCenter || "");
    const aiVillageNorm = normalizeArabicGeoText(aiCoverageResult?.detectedVillage || "");

    const stopWords = new Set([
      "شارع", "ش", "عماره", "عمارة", "برج", "الدور", "دور", "شقه", "شقة", "بجوار", "جوار",
      "امام", "أمام", "خلف", "ميدان", "مسجد", "جامع", "كنيسه", "مدرسه", "صيدليه", "نادي",
      "النادي", "الشباب", "مركز", "قريه", "قريت", "نجع", "عزبه", "منطقه", "مدينه", "محافظه",
      "المتفرع", "تقاطع", "بوابه", "فله", "فيلا", "بيت", "منزل", "محل", "سوبر", "ماركت",
    ]);
    const addrTokens = normAddr
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !stopWords.has(t));

    const scored: Array<{
      id: string;
      cityId: string;
      zoneId: string;
      cityNameAr: string;
      cityNameEn: string;
      zoneNameAr: string;
      zoneNameEn: string;
      districtNameAr: string;
      districtNameEn: string;
      rowLabel: string;
      dropOffAvailability?: boolean;
      isOutOfCoverage: boolean;
      score: number;
    }> = [];

    for (const d of allLiveBostaDistricts) {
      const distAr = String(d.districtNameAr || d.districtOtherName || d.nameAr || d.districtName || "").trim();
      const zoneAr = String(d.zoneNameAr || d.zoneOtherName || d.zoneName || "").trim();
      const cityAr = String(d.cityNameAr || d.cityOtherName || d.cityName || "").trim();
      const normDist = normalizeArabicGeoText(distAr);
      const normZone = normalizeArabicGeoText(zoneAr);
      const distGov = resolveCanonicalGovernorate(cityAr);
      if (!normDist || normDist.length < 3) continue;

      let score = 0;
      const govMatch = Boolean(detectedGov && distGov && detectedGov === distGov);
      // If governorate is explicitly known and differs, skip unless exact long district match
      if (detectedGov && distGov && !govMatch) continue;

      if (normAddr.includes(normDist) && normDist.length >= 4) {
        score += 120 + Math.min(normDist.length, 20);
      } else if (aiVillageNorm && aiVillageNorm.length >= 4 && (normDist.includes(aiVillageNorm) || aiVillageNorm.includes(normDist))) {
        score += 105;
      }

      if (normZone && normZone.length >= 4 && normAddr.includes(normZone)) {
        score += 60;
      } else if (aiCenterNorm && aiCenterNorm.length >= 4 && (normZone.includes(aiCenterNorm) || aiCenterNorm.includes(normZone))) {
        score += 55;
      }

      if (score === 0 && addrTokens.length > 0) {
        const distWords = normDist.split(/\s+/).filter((w) => w.length >= 3 && !stopWords.has(w));
        let matchedWords = 0;
        for (const dw of distWords) {
          if (addrTokens.includes(dw)) matchedWords += 1;
        }
        if (matchedWords >= 2) score += 85;
        else if (matchedWords === 1 && distWords.length === 1 && distWords[0].length >= 5) score += 58;
        else if (matchedWords === 1 && govMatch && distWords[0].length >= 4) score += 42;
      }

      if (score <= 0) continue;
      if (govMatch) score += 30;
      if (d.dropOffAvailability !== false) score += 3;

      const rowLabel =
        zoneAr && normalizeArabicGeoText(zoneAr) !== normDist ? `${zoneAr} - ${distAr}` : distAr;

      scored.push({
        id: String(d.districtId || d._id || ""),
        cityId: String(d.cityId || ""),
        zoneId: String(d.zoneId || ""),
        cityNameAr: cityAr,
        cityNameEn: String(d.cityName || ""),
        zoneNameAr: zoneAr || cityAr,
        zoneNameEn: String(d.zoneName || ""),
        districtNameAr: distAr,
        districtNameEn: String(d.districtName || d.name || distAr),
        rowLabel,
        dropOffAvailability: d.dropOffAvailability,
        isOutOfCoverage: d.dropOffAvailability === false,
        score,
      });
    }

    scored.sort((a, b) => b.score - a.score);
    const deduped: typeof scored = [];
    const seenIds = new Set<string>();
    for (const item of scored) {
      if (item.score < 55) break;
      const k = item.id || `${item.cityNameAr}::${item.rowLabel}`;
      if (seenIds.has(k)) continue;
      seenIds.add(k);
      if (!item.isOutOfCoverage) {
        item.isOutOfCoverage =
          findBostaOutOfCoverageMatches(
            { governorate: item.cityNameAr, city: item.districtNameAr, shippingArea: item.zoneNameAr || item.cityNameAr },
            settings?.bostaConfig
          ).length > 0;
      }
      deduped.push(item);
      if (deduped.length >= 4) break;
    }
    return deduped;
  }, [
    isSelectedCarrierBosta,
    isCarrierNotSelectedYet,
    allLiveBostaDistricts,
    orderData.customerAddress,
    orderData.governorate,
    orderData.shippingArea,
    aiCoverageResult?.detectedGovernorate,
    aiCoverageResult?.detectedCenter,
    aiCoverageResult?.detectedVillage,
    settings?.bostaConfig,
  ]);

  // Reset override lock whenever address or carrier changes
  useEffect(() => {
    setAllowBostaOutOfCoverageOverride(false);
    setOrderData((prev: any) =>
      prev?.allowBostaOutOfCoverageOverride
        ? { ...prev, allowBostaOutOfCoverageOverride: false }
        : prev
    );
  }, [
    orderData.governorate,
    orderData.city,
    orderData.shippingArea,
    orderData.customerAddress,
    orderData.shippingCompany,
  ]);

  const runDeepAiCoverageCheck = async (force = false) => {
    const addr = String(orderData.customerAddress || "").trim();
    const gov = String(orderData.governorate || orderData.shippingArea || "").trim();
    const cityVal = String(orderData.city || "").trim();
    const combinedLen = [gov, cityVal, addr].filter(Boolean).join(" ").trim().length;
    if (!force && addr.length < 8) {
      setAiCoverageStatus('idle');
      setAiCoverageResult(null);
      return;
    }
    if (combinedLen < 6) return;

    const seq = ++aiCoverageRequestSeqRef.current;
    setAiCoverageStatus('checking');
    try {
      const resp = await fetch("/api/bosta/check-coverage-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          governorate: gov,
          city: cityVal,
          shippingArea: orderData.shippingArea,
          customerAddress: addr,
          bostaConfig: settings?.bostaConfig,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (seq !== aiCoverageRequestSeqRef.current) return;
      if (resp.ok && data?.success && data?.result) {
        setAiCoverageResult(data.result);
        setAiCoverageStatus('done');
      } else {
        setAiCoverageStatus('error');
      }
    } catch {
      if (seq !== aiCoverageRequestSeqRef.current) return;
      setAiCoverageStatus('error');
    }
  };

  // Automatic debounced deep geographic AI check for villages/hamlets in detailed address
  useEffect(() => {
    if (!isSelectedCarrierBosta && !isCarrierNotSelectedYet) {
      setAiCoverageStatus('idle');
      setAiCoverageResult(null);
      return;
    }
    const addr = String(orderData.customerAddress || "").trim();
    if (addr.length < 8) {
      setAiCoverageStatus('idle');
      setAiCoverageResult(null);
      return;
    }
    const timer = window.setTimeout(() => {
      runDeepAiCoverageCheck(false);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [
    orderData.governorate,
    orderData.city,
    orderData.shippingArea,
    orderData.customerAddress,
    isSelectedCarrierBosta,
    isCarrierNotSelectedYet,
  ]);

  const handleAddVillageToCustomBlacklist = (gov: string, center: string, village: string) => {
    if (!setSettings) return;
    const cleanGov = (gov || orderData.governorate || orderData.shippingArea || "غير محدد").trim();
    const cleanCenter = (center || orderData.city || village || "غير محدد").trim();
    const cleanArea = (village || "—").trim();
    const fullName = cleanArea && cleanArea !== "—" && cleanArea !== cleanCenter
      ? `${cleanCenter} - ${cleanArea}`
      : cleanCenter;

    setSettings((prev: Settings) => {
      const existing = Array.isArray(prev?.bostaConfig?.customOutOfCoverageAreas)
        ? prev.bostaConfig!.customOutOfCoverageAreas!
        : [];
      const alreadyExists = existing.some(
        (x) => x.governorate === cleanGov && x.fullName === fullName
      );
      if (alreadyExists) return prev;
      return {
        ...prev,
        bostaConfig: {
          ...(prev.bostaConfig || { apiKey: '', isActive: false }),
          customOutOfCoverageAreas: [
            {
              id: `bosta_custom_${Date.now()}`,
              governorate: cleanGov,
              center: cleanCenter,
              area: cleanArea,
              fullName,
              category: 'مراكز وقرى ومناطق إدارية',
              source: 'custom',
            },
            ...existing,
          ],
        },
      };
    });
    inAppToast(`تم حفظ «${cleanGov} - ${fullName}» في قائمة المناطق المحظورة لبوسطة دائماً`, 'success');
  };

  const isBostaStrictlyBlocked =
    isSelectedCarrierBosta &&
    (bostaCoverageMatches.length > 0 ||
      liveBostaUnavailableMatches.length > 0 ||
      selectedBostaDropOffUnavailable ||
      aiCoverageResult?.riskLevel === 'blocked');

  const shouldShowBostaCoverageWarning =
    ((bostaCoverageMatches.length > 0 ||
      liveBostaUnavailableMatches.length > 0 ||
      aiCoverageResult?.riskLevel === 'blocked' ||
      aiCoverageResult?.riskLevel === 'caution') &&
      (isSelectedCarrierBosta || isCarrierNotSelectedYet)) ||
    (selectedBostaDropOffUnavailable && isSelectedCarrierBosta);

  const handleMarkMatchCoveredInBosta = (match: BostaCoverageMatchResult) => {
    if (!setSettings) return;
    setSettings((prev: Settings) => {
      const currentCovered = Array.isArray(prev?.bostaConfig?.coveredDefaultAreaIds)
        ? prev.bostaConfig!.coveredDefaultAreaIds!
        : [];
      if (currentCovered.includes(match.item.id)) return prev;
      return {
        ...prev,
        bostaConfig: {
          ...(prev.bostaConfig || { apiKey: '', isActive: false }),
          coveredDefaultAreaIds: [...currentCovered, match.item.id],
        },
      };
    });
    inAppToast(`تم تحديد «${match.item.fullName}» كمغطاة الآن في بوسطة`, 'success');
  };

  const bostaCoverageSettingsPath = `${storeId ? `/store/${storeId}` : ''}/shipping?view=bosta-system&tab=coverage`;

  const shippingOptions = useMemo(() => {
    const company = orderData.shippingCompany;
    const userOptions = (company && settings.shippingOptions?.[company]) || [];
    const baseOptions = Array.isArray(userOptions) ? userOptions : Object.values(userOptions || {});
    const result = [...baseOptions];

    EGYPT_GOVERNORATES.forEach((gov, index) => {
      const exists = result.some((o: any) => o.label === gov.name);
      if (!exists) {
        result.push({
          id: `gov_fallback_${index}`,
          label: gov.name,
          details: "شحن قياسي",
          deliveryPrice: 55,
          baseWeight: 1,
          extraKgPrice: 5,
          returnPrice: 30,
          exchangePrice: 35,
          cashCollectionPrice: 0,
          returnToSenderPrice: 0,
          active: true,
          cities: (Array.isArray(gov.cities) ? gov.cities : []).map((city, cIndex) => ({
            id: `city_fallback_${index}_${cIndex}`,
            name: city,
            deliveryPrice: 55,
            extraKgPrice: 5,
            returnPrice: 30,
            exchangePrice: 35,
            cashCollectionPrice: 0,
            returnToSenderPrice: 0,
            useParentFees: true,
            active: true,
          })),
        });
      }
    });
    return Array.isArray(result) ? result as any[] : [];
  }, [settings.shippingOptions, orderData.shippingCompany]);

  const resolveCanonicalGovernorateLabel = useCallback(
    (candidates: Array<string | undefined>): string => {
      const norm = (s: string) =>
        String(s || "")
          .toLowerCase()
          .replace(/[أإآ]/g, "ا")
          .replace(/ة/g, "ه")
          .replace(/ى/g, "ي")
          .replace(/[\u064B-\u0652]/g, "")
          .replace(/^محافظه\s+/i, "")
          .replace(/\s+/g, " ")
          .trim();

      const aliasToArabic: Record<string, string> = {
        cairo: "القاهرة",
        "new cairo": "القاهرة",
        giza: "الجيزة",
        alexandria: "الإسكندرية",
        alex: "الإسكندرية",
        "kafr alsheikh": "كفر الشيخ",
        "kafr el sheikh": "كفر الشيخ",
        "kafr el-sheikh": "كفر الشيخ",
        "kafr sheikh": "كفر الشيخ",
        dakahlia: "الدقهلية",
        dakhlia: "الدقهلية",
        gharbia: "الغربية",
        gharbeya: "الغربية",
        sharqia: "الشرقية",
        "al sharqia": "الشرقية",
        sharkia: "الشرقية",
        qalyubia: "القليوبية",
        qaliubiya: "القليوبية",
        kaliobeya: "القليوبية",
        monufia: "المنوفية",
        menoufia: "المنوفية",
        menofia: "المنوفية",
        beheira: "البحيرة",
        behira: "البحيرة",
        damietta: "دمياط",
        domyat: "دمياط",
        "port said": "بورسعيد",
        portsaid: "بورسعيد",
        ismailia: "الإسماعيلية",
        suez: "السويس",
        fayoum: "الفيوم",
        faiyum: "الفيوم",
        "beni suef": "بني سويف",
        benisuef: "بني سويف",
        minya: "المنيا",
        menya: "المنيا",
        asyut: "أسيوط",
        assiut: "أسيوط",
        assuit: "أسيوط",
        sohag: "سوهاج",
        qena: "قنا",
        luxor: "الأقصر",
        aswan: "أسوان",
        "red sea": "البحر الأحمر",
        "north sinai": "شمال سيناء",
        "south sinai": "جنوب سيناء",
        matrouh: "مطروح",
        matruh: "مطروح",
        "new valley": "الوادي الجديد",
      };

      const cleanedCandidates = candidates
        .map((c) => String(c || "").trim())
        .filter(Boolean);

      for (const cand of cleanedCandidates) {
        const n = norm(cand);
        const mappedAr = aliasToArabic[n];
        const targetNorm = mappedAr ? norm(mappedAr) : n;

        const exactOpt = shippingOptions.find((opt) => norm(opt.label) === targetNorm);
        if (exactOpt) return exactOpt.label;

        const partialOpt = shippingOptions.find((opt) => {
          const optNorm = norm(opt.label);
          return optNorm.includes(targetNorm) || targetNorm.includes(optNorm);
        });
        if (partialOpt) return partialOpt.label;

        if (mappedAr) return mappedAr;
      }

      return cleanedCandidates[0] || "";
    },
    [shippingOptions]
  );

  const bostaIsConnected = useMemo(() => isBostaConnected(settings), [settings]);

  const availableBostaLocations = useMemo(() => {
    if (settings?.bostaConfig?.businessLocations && Array.isArray(settings.bostaConfig.businessLocations) && settings.bostaConfig.businessLocations.length > 0) {
      return settings.bostaConfig.businessLocations;
    }
    return bostaIsConnected ? DEFAULT_BOSTA_BUSINESS_LOCATIONS : [];
  }, [settings?.bostaConfig?.businessLocations, bostaIsConnected]);

  const availableBostaBrands = useMemo(() => {
    if (!bostaIsConnected) return [];
    const raw = settings?.bostaConfig?.bostaBrands;
    return Array.isArray(raw) ? raw.filter((b: any) => b && !b.isArchived) : [];
  }, [settings?.bostaConfig?.bostaBrands, bostaIsConnected]);

  const unifiedBrands = useMemo<UnifiedBrandOption[]>(() => {
    const extras: string[] = [];
    if (storeId && allStoresData?.[storeId]?.name) extras.push(allStoresData[storeId].name);
    if (orderData?.merchantBrandName) extras.push(orderData.merchantBrandName);
    if (orderData?.subSenderName) extras.push(orderData.subSenderName);
    if (orderData?.merchantName) extras.push(orderData.merchantName);
    return getUnifiedBrands(settings, extras);
  }, [
    settings,
    storeId,
    allStoresData,
    orderData?.merchantBrandName,
    orderData?.subSenderName,
    orderData?.merchantName,
  ]);

  const activeUnifiedBrand = useMemo<UnifiedBrandOption | undefined>(() => {
    if (orderData.brandId) {
      const byId = unifiedBrands.find((b) => b.id === orderData.brandId);
      if (byId) return byId;
    }
    const targetName = orderData.merchantBrandName || orderData.subSenderName || "";
    if (targetName) {
      const targetNorm = normalizeEntityName(targetName);
      const byName = unifiedBrands.find((b) => normalizeEntityName(b.name) === targetNorm);
      if (byName) return byName;
    }
    return undefined;
  }, [unifiedBrands, orderData.brandId, orderData.merchantBrandName, orderData.subSenderName]);

  const defaultOrderBrandName = useMemo(() => {
    const internalDefault = unifiedBrands.find((b) => b.isDefault);
    if (internalDefault) return internalDefault.name;
    const activeStoreName =
      settings?.storeName ||
      (storeId && allStoresData?.[storeId]?.name) ||
      (storeId && allStoresData?.[storeId]?.settings?.storeName) ||
      "";
    return (
      resolveConfiguredDefaultBrandName(
        bostaIsConnected ? settings?.bostaConfig : undefined,
        availableBostaBrands,
        activeStoreName
      ) ||
      unifiedBrands[0]?.name ||
      ""
    );
  }, [unifiedBrands, settings?.bostaConfig, settings?.storeName, bostaIsConnected, availableBostaBrands, storeId, allStoresData]);

  // Unified Brand Selection Handler: sets Brand + auto-resolves default internal Warehouse + syncs Pickup=Return carrier mapping
  const applyBrandSelection = useCallback(
    (brandNameOrEmpty: string, preserveManualWarehouse = false) => {
      const cleanVal = String(brandNameOrEmpty || "").trim();
      if (!cleanVal) {
        setOrderData((prev: any) => ({
          ...prev,
          brandId: undefined,
          merchantBrandName: "",
          subSenderName: "",
          bostaBrandId: undefined,
        }));
        return;
      }

      const normVal = normalizeEntityName(cleanVal);
      const matchedUnified = unifiedBrands.find((b) => normalizeEntityName(b.name) === normVal);
      const matchedBostaBrand = bostaIsConnected
        ? resolveBostaBrandMatch(cleanVal, availableBostaBrands, matchedUnified?.bostaBrandId)
        : undefined;

      const brandDefaultWarehouse = resolveWarehouseForBrand(matchedUnified, settings);
      const nextWarehouse = preserveManualWarehouse
        ? (getArray(settings.warehouses).find((w: any) => w.id === orderData.warehouseId) || brandDefaultWarehouse)
        : brandDefaultWarehouse;

      const warehouseBostaLoc = bostaIsConnected
        ? getWarehouseBostaLocation(nextWarehouse, settings)
        : null;

      // Single Pickup=Return location (Warehouse carrier mapping takes priority over brand fallback)
      const unifiedPickupAndReturnLocId = bostaIsConnected
        ? warehouseBostaLoc?.locationId ||
          matchedBostaBrand?.returnLocationId ||
          matchedUnified?.bostaReturnLocationId ||
          resolveBostaLocationIdForBrand(cleanVal, availableBostaLocations) ||
          undefined
        : undefined;

      if (!preserveManualWarehouse) {
        setIsWarehouseOverridden(false);
      }

      setOrderData((prev: any) => ({
        ...prev,
        brandId: matchedUnified?.id,
        merchantBrandName: cleanVal,
        subSenderName: matchedUnified?.displayName || cleanVal,
        bostaBrandId: matchedBostaBrand?._id || matchedUnified?.bostaBrandId || undefined,
        ...(nextWarehouse ? { warehouseId: nextWarehouse.id } : {}),
        ...(unifiedPickupAndReturnLocId
          ? {
              bostaBusinessLocationId: unifiedPickupAndReturnLocId,
              bostaReturnLocationId: unifiedPickupAndReturnLocId,
            }
          : {}),
      }));
    },
    [
      unifiedBrands,
      bostaIsConnected,
      availableBostaBrands,
      availableBostaLocations,
      settings,
      orderData.warehouseId,
      setOrderData,
    ]
  );

  // Unified Warehouse Selection Handler: updates inventory warehouse + syncs Pickup=Return Bosta location (without changing Brand!)
  const applyWarehouseSelection = useCallback(
    (warehouseId: string, markOverridden = true) => {
      const warehouses = getArray(settings.warehouses);
      const chosenWh = warehouses.find((w: any) => w.id === warehouseId);
      const whBostaLoc = bostaIsConnected ? getWarehouseBostaLocation(chosenWh, settings) : null;

      setIsWarehouseOverridden(markOverridden);
      setOrderData((prev: any) => ({
        ...prev,
        warehouseId: warehouseId || undefined,
        ...(bostaIsConnected
          ? {
              bostaBusinessLocationId: whBostaLoc?.locationId || undefined,
              bostaReturnLocationId: whBostaLoc?.locationId || undefined,
            }
          : {}),
      }));
    },
    [settings, bostaIsConnected, setOrderData]
  );

  // Quick 1-click inline Bosta -> Internal Warehouses/Brands sync when user hasn't synced yet
  const handleQuickSyncBostaToInternal = useCallback(() => {
    if (!setSettings) return;
    const merged = buildBostaSyncMerge(settings);
    setSettings((prev) => ({
      ...prev,
      warehouses: merged.warehouses,
      brands: merged.brands,
    }));

    // Re-resolve active brand against newly synced warehouses
    const activeBrandName = orderData.merchantBrandName || defaultOrderBrandName;
    if (activeBrandName) {
      const nextSettings: Settings = {
        ...settings,
        warehouses: merged.warehouses,
        brands: merged.brands,
      };
      const nextBrands = getUnifiedBrands(nextSettings, [activeBrandName]);
      const matched = nextBrands.find(
        (b) => normalizeEntityName(b.name) === normalizeEntityName(activeBrandName)
      );
      const matchedWh = resolveWarehouseForBrand(matched, nextSettings);
      const whBosta = getWarehouseBostaLocation(matchedWh, nextSettings);
      if (matchedWh) {
        setIsWarehouseOverridden(false);
        setOrderData((prev: any) => ({
          ...prev,
          brandId: matched?.id || prev.brandId,
          warehouseId: matchedWh.id,
          ...(whBosta?.locationId
            ? {
                bostaBusinessLocationId: whBosta.locationId,
                bostaReturnLocationId: whBosta.locationId,
              }
            : {}),
        }));
      }
    }

    inAppToast("تم توحيد وربط مخازن وبراندات بوسطة مع المستودعات الداخلية بنجاح", "success");
  }, [setSettings, settings, orderData.merchantBrandName, defaultOrderBrandName, setOrderData]);

  const hasAutoAppliedDefaultBrandRef = useRef(false);
  useEffect(() => {
    if (isEditing || hasAutoAppliedDefaultBrandRef.current || !defaultOrderBrandName) return;
    if (orderData.merchantBrandName || orderData.subSenderName || orderData.bostaBrandId || orderData.merchantId) {
      hasAutoAppliedDefaultBrandRef.current = true;
      return;
    }
    hasAutoAppliedDefaultBrandRef.current = true;
    applyBrandSelection(defaultOrderBrandName, false);
  }, [
    isEditing,
    defaultOrderBrandName,
    orderData.merchantBrandName,
    orderData.subSenderName,
    orderData.bostaBrandId,
    orderData.merchantId,
    applyBrandSelection,
  ]);

  const handleFieldChange = (field: keyof NewOrderState | string, value: any) => {
    setOrderData((prev: any) => ({ ...prev, [field]: value }));
    if (validationError) setValidationError(null);
  };

  const isFirstEditLoad = useRef(isEditing);

  // Auto Shipping Calculation
  useEffect(() => {
    const selectedOption = shippingOptions.find(
      (opt) => opt.label === (orderData.governorate || orderData.shippingArea)
    );
    if (selectedOption && !orderData.isManualShippingOverride) {
      const getPriceKey = (type?: string) => {
        if (type === "exchange") return "exchangePrice";
        if (type === "return") return "returnPrice";
        if (type === "maintenance_pickup") return "returnPrice";
        if (type === "maintenance_return") return "maintenanceReturnPrice";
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
          (c) => c.name === orderData.city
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

      const currentTotalWeight =
        getArray(orderData.items).reduce((sum: number, item: any) => {
          const itemWeight = parseFloat(item.weight?.toString() || "0");
          const itemQuantity = parseInt(item.quantity?.toString() || "1");
          return sum + itemWeight * itemQuantity;
        }, 0) || 0;
      const extraWeight = Math.max(0, currentTotalWeight - baseWeight);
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
    orderData.isManualShippingOverride,
  ]);

  const itemDiscounts = useMemo(
    () =>
      getArray(orderData.items).reduce((sum, item) => {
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
    [orderData.items]
  );

  const subtotal = useMemo(() => {
    return getArray(orderData.items).reduce(
      (sum, item) => sum + (item.price || 0) * (item.quantity || 1),
      0
    );
  }, [orderData.items]);

  // --- NEW: Automate Fee Syncing for Insurance, COD, Inspection, and VAT ---
  useEffect(() => {
    const company = orderData.shippingCompany;
    if (!company) return;

    const compFees = settings.companySpecificFees?.[company];
    const useCustom = compFees?.useCustomFees ?? false;

    // 1. Inspection Fee
    let calculatedInspection = 0;
    if (orderData.includeInspectionFee !== false && orderData.allowOpenShipment !== false) {
      calculatedInspection = useCustom
        ? compFees?.inspectionFee || 0
        : (settings.enableInspection ? settings.inspectionFee : 0);
    }
    if (calculatedInspection !== orderData.inspectionFee) {
      handleFieldChange("inspectionFee", calculatedInspection);
    }

    // 2. Insurance Fee
    let calculatedInsurance = 0;
    if (orderData.isInsured !== false) {
      const insuranceRate = useCustom
        ? (compFees?.insuranceFeePercent ?? 0)
        : (settings.enableInsurance ? settings.insuranceFeePercent : 0);
      
      const valueForInsurance = Number(
        orderData.maintenanceItemValue || orderData.returnProductValue || 0
      );
      
      calculatedInsurance = calculateInsuranceFee(
        {
          ...(orderData as any),
          productPrice: valueForInsurance > 0 
            ? valueForInsurance 
            : (isMaintenance ? (Number(orderData.maintenanceCost) || 0) : (subtotal - itemDiscounts)),
        },
        insuranceRate,
        settings
      );
    }
    if (calculatedInsurance !== orderData.insuranceFee) {
      handleFieldChange("insuranceFee", calculatedInsurance);
    }

    // 3. COD Fee
    const calculatedCod = calculateCodFee(orderData as Order, settings);
    if (calculatedCod !== orderData.codFee) {
      handleFieldChange("codFee", calculatedCod);
    }

    // 4. VAT Amount
    const calculatedVat = calculateBostaVat(orderData as Order, calculatedInsurance, settings);
    if (calculatedVat !== orderData.vatValue) {
      handleFieldChange("vatValue", calculatedVat);
    }

    // 5. Merchant Item Cost (Total Merchant Goods Due)
    // If merchant mode is active and merchantItemCost is not manually set, auto-calculate from items
    if (orderData.merchantId) {
      const itemsCost = getArray(orderData.items).reduce((sum, item) => {
        const cost = getLatestProductCost(item.productId, settings);
        return sum + (cost * (item.quantity || 1));
      }, 0);

      // Only auto-fill if the current value is 0 or undefined, or if it was previously auto-filled
      // We'll assume if it's 0 it should be auto-filled from catalog
      if (itemsCost > 0 && (!orderData.merchantItemCost || orderData.merchantItemCost === 0)) {
         handleFieldChange("merchantItemCost", itemsCost);
      }
    }

  }, [
    orderData.shippingCompany,
    orderData.governorate,
    orderData.shippingArea,
    orderData.city,
    orderData.items,
    orderData.productPrice,
    orderData.isInsured,
    orderData.includeInspectionFee,
    orderData.allowOpenShipment,
    orderData.merchantId,
    orderData.merchantItemCost,
    orderData.maintenanceCost,
    orderData.maintenanceItemValue,
    orderData.returnProductValue,
    orderData.discount,
    orderData.advancePayment,
    orderData.totalAmountOverride,
    subtotal,
    itemDiscounts,
    settings,
  ]);

  const handleCustomerSelect = (customer: CustomerProfile) => {
    setOrderData((prev: any) => ({
      ...prev,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerPhone2: customer.phone2 || prev.customerPhone2 || "",
      customerAddress: customer.address,
      governorate: customer.governorate || prev.governorate || "",
      shippingArea: customer.governorate || prev.shippingArea || "",
      city: customer.city || prev.city || "",
      shippingFee:
        typeof customer.shippingFee === "number"
          ? customer.shippingFee
          : prev.shippingFee || 0,
    }));
    setIsCustomerListOpen(false);
    if (validationError) setValidationError(null);
  };

  // Smart phone autocomplete suggestion
  const matchedCustomer = useMemo(() => {
    const phone = normalizePhone(orderData.customerPhone);
    if (phone.length < 8 || isEditing) return null;
    return customers.find((customer) => phonesMatch(customer.phone, phone)) || null;
  }, [orderData.customerPhone, customers, isEditing]);

  // Automatic field population on exact or strong phone match
  useEffect(() => {
    if (isEditing) return;
    const phoneDigits = normalizePhone(orderData.customerPhone);
    if (phoneDigits.length < 8) return;

    const found = customers.find((customer) => phonesMatch(customer.phone, phoneDigits));

    if (found) {
      setOrderData((prev: any) => {
        if (!prev.customerName || !prev.customerAddress) {
          return {
            ...prev,
            customerName: prev.customerName || found.name || "",
            customerAddress: prev.customerAddress || found.address || "",
            governorate: prev.governorate || found.governorate || "",
            shippingArea: prev.shippingArea || found.governorate || "",
            city: prev.city || found.city || "",
            shippingFee: typeof found.shippingFee === "number" && found.shippingFee > 0 ? found.shippingFee : prev.shippingFee,
          };
        }
        return prev;
      });
    }
  }, [orderData.customerPhone, customers, isEditing]);

  const getProductOwnership = (product: Product): Partial<OrderItem> => {
    const allocations = Array.isArray(product.merchantAllocations) ? product.merchantAllocations : [];
    const selectedAllocation = allocations.find(a => a.merchantId === orderData.merchantId) || (allocations.length === 1 ? allocations[0] : undefined);
    const ownerType = product.ownerType || (allocations.length ? 'shared' : product.merchantId ? 'merchant' : 'store');
    const merchantId = product.merchantId || selectedAllocation?.merchantId;
    if (ownerType === 'store') return { ownerType: 'store' };
    if (!merchantId) return { ownerType };
    const merchantName = selectedAllocation?.merchantName || product.merchantName || settings.suppliers?.find(m => m.id === merchantId)?.name || settings.partners?.find(m => m.id === merchantId)?.name;
    return { ownerType, merchantId, merchantName };
  };

  const handleItemChange = (
    index: number,
    field: keyof OrderItem,
    value: any
  ) => {
    let newItems = [...getArray(orderData.items)];
    if (field === "productId") {
      const productsList = getArray(settings.products);
      const product = productsList.find((p) => p.id === value);
      if (!product) {
        handleFieldChange("items", newItems);
        return;
      }
      const existingItemIndex = newItems.findIndex(
        (item, i) => item.productId === value && !item.variantId && i !== index
      );
      if (existingItemIndex !== -1) {
        const existingItem = newItems[existingItemIndex];
        const currentItem = newItems[index];
        newItems[existingItemIndex] = {
          ...existingItem,
          quantity: (existingItem.quantity || 0) + (currentItem.quantity || 1),
        };
        newItems = newItems.filter((_, i) => i !== index);
      } else {
        const allProductImgs = Array.from(new Set([product.thumbnail, ...(product.images || [])].filter(Boolean))) as string[];
        const defaultShippingImgs = Array.isArray(product.shippingImages) && product.shippingImages.length > 0
          ? product.shippingImages.filter(u => allProductImgs.includes(u))
          : (product.thumbnail ? [product.thumbnail] : allProductImgs.slice(0, 1));
        newItems[index] = {
          ...newItems[index],
          productId: value,
          name: product.name,
          price: product.price,
          cost: getLatestProductCost(value, settings),
          weight: product.weight || 0,
          thumbnail: defaultShippingImgs[0] || product.thumbnail || allProductImgs[0] || "",
          images: allProductImgs,
          shippingImages: defaultShippingImgs,
          ...getProductOwnership(product),
          variantId: undefined,
          variantDescription: undefined,
        };
      }
    } else if (field === "variantId") {
      const productsList = getArray(settings.products);
      const product = productsList.find(
        (p) => p.id === newItems[index].productId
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
          cost: variant.costPrice || 0,
          weight: variant.weight || 0,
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

  // Auto-detect and suggest merchant if an added product is linked to a merchant
  const autoDetectMerchantFromProduct = (product: Product) => {
    const allocations = Array.isArray(product.merchantAllocations) ? product.merchantAllocations : [];
    const explicitMerchantId = product.merchantId || (allocations.length === 1 ? allocations[0].merchantId : undefined);
    if (explicitMerchantId && !orderData.merchantId) {
      const matchedMerchant = merchantsList.find(m => m.id === explicitMerchantId) || settings.suppliers?.find(s => s.id === explicitMerchantId) || settings.partners?.find(s => s.id === explicitMerchantId);
      if (matchedMerchant) {
        handleFieldChange("merchantId", matchedMerchant.id);
        handleFieldChange("merchantName", matchedMerchant.name);
        if (!orderData.merchantBrandName) {
          handleFieldChange("merchantBrandName", matchedMerchant.name);
          handleFieldChange("subSenderName", matchedMerchant.name);
        }
        const matchedBrand = resolveBostaBrandMatch(matchedMerchant.name, availableBostaBrands);
        const matchedLocId = matchedBrand?.returnLocationId || resolveBostaLocationIdForBrand(matchedMerchant.name, availableBostaLocations);
        if (matchedBrand?._id) {
          handleFieldChange("bostaBrandId", matchedBrand._id);
        }
        if (matchedLocId) {
          handleFieldChange("bostaBusinessLocationId", matchedLocId);
          handleFieldChange("bostaReturnLocationId", matchedBrand?.returnLocationId || matchedLocId);
        }
        const activeMgr = (matchedMerchant as any).managerPlan;
        const hasActivePlan = activeMgr && activeMgr.planId && activeMgr.planId !== 'none' && activeMgr.status === 'active';
        let defaultFee = 10;
        if (hasActivePlan) {
          const isMonthlyOrPrepaid = activeMgr.planId === 'monthly_1000' || activeMgr.planId === 'monthly_700' || Boolean(activeMgr.customPrepaidQuota);
          defaultFee = isMonthlyOrPrepaid ? 0 : Number(activeMgr.customOrderFee ?? activeMgr.orderFee ?? (activeMgr.planId === 'per_order_20' ? 20 : 0));
        }
        if (orderData.serviceFeePerOrder === undefined) {
          handleFieldChange("serviceFeePerOrder", defaultFee);
        }
      }
    }
  };

  // Smart Add Item from Selector Bar
  const handleAddSelectedProduct = () => {
    const productsList = getArray(settings.products);
    const targetId = selectedProductIdToAdd || (productsList[0]?.id || "");
    if (!targetId) return;

    const product = productsList.find(p => p.id === targetId);
    if (!product) return;

    autoDetectMerchantFromProduct(product);

    const variant = product.variants?.find(v => v.id === selectedVariantIdToAdd);
    const currentItems = getArray(orderData.items);

    // Check if item already exists
    const ownership = getProductOwnership(product);
    const existingIdx = currentItems.findIndex(
      it => it.productId === targetId && (it.variantId || "") === (selectedVariantIdToAdd || "") && (it.merchantId || '') === (ownership.merchantId || '')
    );

    if (existingIdx !== -1) {
      const updated = [...currentItems];
      updated[existingIdx] = {
        ...updated[existingIdx],
        quantity: (updated[existingIdx].quantity || 1) + 1
      };
      handleFieldChange("items", updated);
    } else {
      const allProductImgs = Array.from(new Set([variant?.image, product.thumbnail, ...(product.images || [])].filter(Boolean))) as string[];
      const defaultShippingImgs = variant?.image
        ? [variant.image]
        : (Array.isArray(product.shippingImages) && product.shippingImages.length > 0
            ? product.shippingImages.filter(u => allProductImgs.includes(u))
            : (product.thumbnail ? [product.thumbnail] : allProductImgs.slice(0, 1)));
      const newItem: OrderItem = {
        productId: product.id,
        name: product.name,
        quantity: 1,
        price: variant ? variant.price : product.price,
        cost: variant ? (variant.costPrice || 0) : getLatestProductCost(product.id, settings),
        weight: variant ? (variant.weight || 0) : (product.weight || 0),
        thumbnail: defaultShippingImgs[0] || product.thumbnail || allProductImgs[0] || "",
        images: allProductImgs,
        shippingImages: defaultShippingImgs,
        discountValue: 0,
        discountType: "amount",
        variantId: variant ? variant.id : undefined,
        variantDescription: variant ? Object.entries(variant.options || {}).map(([k, v]) => `${k}: ${v}`).join(", ") : undefined,
        ...ownership
      };
      handleFieldChange("items", [...currentItems, newItem]);
    }
    if (validationError) setValidationError(null);
  };

  const handleQuickAddProduct = (product: Product, variant?: any) => {
    autoDetectMerchantFromProduct(product);

    const currentItems = getArray(orderData.items);
    const targetVariantId = variant ? variant.id : "";
    const ownership = getProductOwnership(product);
    const existingIdx = currentItems.findIndex(
      (it) => it.productId === product.id && (it.variantId || "") === targetVariantId && (it.merchantId || '') === (ownership.merchantId || '')
    );

    if (existingIdx !== -1) {
      const updated = [...currentItems];
      updated[existingIdx] = {
        ...updated[existingIdx],
        quantity: (updated[existingIdx].quantity || 1) + 1,
      };
      handleFieldChange("items", updated);
    } else {
      const allProductImgs = Array.from(new Set([variant?.image, product.thumbnail, ...(product.images || [])].filter(Boolean))) as string[];
      const defaultShippingImgs = variant?.image
        ? [variant.image]
        : (Array.isArray(product.shippingImages) && product.shippingImages.length > 0
            ? product.shippingImages.filter(u => allProductImgs.includes(u))
            : (product.thumbnail ? [product.thumbnail] : allProductImgs.slice(0, 1)));
      const newItem: OrderItem = {
        productId: product.id,
        name: product.name,
        quantity: 1,
        price: variant ? variant.price : product.price,
        cost: variant ? (variant.costPrice || 0) : getLatestProductCost(product.id, settings),
        weight: variant ? (variant.weight || 0) : (product.weight || 0),
        thumbnail: defaultShippingImgs[0] || product.thumbnail || product.images?.[0] || "",
        images: allProductImgs,
        shippingImages: defaultShippingImgs,
        discountValue: 0,
        discountType: "amount",
        variantId: variant ? variant.id : undefined,
        variantDescription: variant
          ? Object.entries(variant.options || {})
              .map(([k, v]) => `${k}: ${v}`)
              .join(", ")
          : undefined,
        ...ownership,
      };
      handleFieldChange("items", [...currentItems, newItem]);
    }
    if (validationError) setValidationError(null);
    const badgeId = variant ? `${product.id}-${variant.id}` : product.id;
    setRecentlyAddedId(badgeId);
    setTimeout(() => {
      setRecentlyAddedId((prev) => (prev === badgeId ? null : prev));
    }, 1500);
  };

  const removeItem = (index: number) => {
    handleFieldChange(
      "items",
      getArray(orderData.items).filter((_, i) => i !== index)
    );
  };



  const totalWeight = useMemo(() => {
    return getArray(orderData.items).reduce(
      (sum, item) => sum + (item.weight || 0) * (item.quantity || 1),
      0
    );
  }, [orderData.items]);

  const isFlexShipSupported = useMemo(() => {
    if (!orderData.shippingCompany) return true;
    const compFees = settings.companySpecificFees?.[orderData.shippingCompany];
    if (compFees && compFees.enableFlexShip !== undefined) {
      return !!compFees.enableFlexShip;
    }
    return true;
  }, [orderData.shippingCompany, settings.companySpecificFees]);

  // --- Smart Geographical Routing & Inventory Allocator Hook ---
  const isFirstLoad = useRef(true);

  const smartWarehouseResult = useMemo(() => {
    const warehouses = getArray(settings.warehouses);
    if (warehouses.length === 0) return null;

    const gov = orderData.governorate || orderData.shippingArea || "";
    if (!gov) {
      const defaultWh = warehouses.find((w: any) => w.isDefault) || warehouses[0];
      return {
        warehouse: defaultWh,
        reason: "الرجاء تحديد محافظة العميل لتفعيل محرك التوجيه الجغرافي الذكي.",
        hasStock: true,
      };
    }

    // Find warehouses covering this governorate
    const coveringWhs = warehouses.filter((w: any) => {
      const covered = getArray(w.coveredGovernorates || []);
      return covered.some(
        (g: string) =>
          g.trim().toLowerCase() === gov.trim().toLowerCase() ||
          gov.trim().toLowerCase().includes(g.trim().toLowerCase())
      );
    });

    const selectedItems = getArray(orderData.items);
    
    // Check if warehouse has enough stock for all selected items
    const checkStockForWarehouse = (whId: string) => {
      const productsList = getArray(settings.products);
      for (const item of selectedItems) {
        const prod = productsList.find(p => p.id === item.productId);
        if (!prod) continue;
        
        let availableStock = 0;
        if (item.variantId) {
          const variant = prod.variants?.find((v: any) => v.id === item.variantId);
          availableStock = variant?.warehouseStock?.[whId] ?? 0;
        } else {
          availableStock = prod.warehouseStock?.[whId] ?? 0;
        }
        
        if (availableStock < (item.quantity || 1)) {
          return false;
        }
      }
      return true;
    };

    if (coveringWhs.length > 0) {
      const withStock = coveringWhs.find(w => checkStockForWarehouse(w.id));
      if (withStock) {
        return {
          warehouse: withStock,
          reason: `توجيه جغرافي ذكي: مستودع "${withStock.name}" يغطي محافظة "${gov}" ومخزونه كافٍ!`,
          hasStock: true,
        };
      } else {
        const otherWhWithStock = warehouses.find(w => checkStockForWarehouse(w.id));
        if (otherWhWithStock) {
          return {
            warehouse: otherWhWithStock,
            reason: `تنبيه التوجيه الذكي: المستودع الأقرب جغرافياً لـ "${gov}" ليس لديه مخزون كافٍ! تم تحويل الطلب تلقائياً لمستودع "${otherWhWithStock.name}" لتوفر البضاعة فيه.`,
            hasStock: true,
          };
        } else {
          return {
            warehouse: coveringWhs[0],
            reason: `تحذير: المستودع الأقرب يغطي "${gov}" ولكن مخزونه الحالي غير كافٍ لتغطية كامل المنتجات المطلوبة!`,
            hasStock: false,
          };
        }
      }
    }

    const defaultWh = warehouses.find((w: any) => w.isDefault) || warehouses[0];
    const hasStock = checkStockForWarehouse(defaultWh.id);
    
    return {
      warehouse: defaultWh,
      reason: `توجيه افتراضي: لم يتم تحديد مستودع مخصص لتغطية محافظة "${gov}". تم التوجيه للمستودع الافتراضي.`,
      hasStock,
    };
  }, [orderData.governorate, orderData.shippingArea, orderData.items, settings.warehouses, settings.products]);

  useEffect(() => {
    if (isEditing && isFirstLoad.current) {
      isFirstLoad.current = false;
      setIsWarehouseOverridden(true);
      return;
    }

    // Do NOT override a warehouse explicitly chosen by the user or linked to the active Brand
    if (isWarehouseOverridden) return;
    const brandDefaultWh = activeUnifiedBrand
      ? resolveWarehouseForBrand(activeUnifiedBrand, settings)
      : undefined;
    if (brandDefaultWh && orderData.warehouseId === brandDefaultWh.id) return;

    if (!orderData.warehouseId && smartWarehouseResult?.warehouse?.id) {
      handleFieldChange("warehouseId", smartWarehouseResult.warehouse.id);
    }
  }, [smartWarehouseResult, isWarehouseOverridden, isEditing, orderData.warehouseId, activeUnifiedBrand, settings]);

  // Smart alternative warehouse suggestion when cart items are out of stock in the selected warehouse
  const alternativeStockWarehouse = useMemo(() => {
    const warehouses = getArray(settings.warehouses);
    const items = getArray(orderData.items);
    const currentWhId = orderData.warehouseId;
    if (warehouses.length < 2 || items.length === 0 || !currentWhId) return null;

    const productsList = getArray(settings.products);
    const getQtyInWh = (item: any, whId: string) => {
      const prod = productsList.find((p: any) => p.id === item.productId);
      if (!prod) return null;
      if (item.variantId) {
        const variant = prod.variants?.find((v: any) => v.id === item.variantId);
        return variant?.warehouseStock?.[whId] ?? 0;
      }
      return prod.warehouseStock?.[whId] ?? 0;
    };

    const missingInCurrent = items.some((it: any) => {
      const avail = getQtyInWh(it, currentWhId);
      return avail !== null && avail < (it.quantity || 1);
    });
    if (!missingInCurrent) return null;

    const candidate = warehouses.find((w: any) => {
      if (w.id === currentWhId) return false;
      return items.every((it: any) => {
        const avail = getQtyInWh(it, w.id);
        return avail === null || avail >= (it.quantity || 1);
      });
    });
    return candidate || null;
  }, [settings.warehouses, settings.products, orderData.items, orderData.warehouseId]);

  const inspectionFee = useMemo(() => {
    if (orderData.includeInspectionFee === false || orderData.allowOpenShipment === false) return 0;
    const compFees = settings.companySpecificFees?.[orderData.shippingCompany!];
    const useCustom = compFees?.useCustomFees ?? false;
    return useCustom
      ? compFees?.inspectionFee || 0
      : settings.enableInspection
        ? settings.inspectionFee
        : 0;
  }, [orderData.includeInspectionFee, orderData.shippingCompany, settings]);

  const insuranceFee = useMemo(() => {
    if (orderData.isInsured === false) return 0;
    const company = orderData.shippingCompany;
    const compFees = settings.companySpecificFees?.[company!];
    const useCustom = compFees?.useCustomFees ?? false;
    const insuranceRate = useCustom
      ? (compFees?.insuranceFeePercent ?? 0)
      : settings.enableInsurance
        ? settings.insuranceFeePercent
        : 0;
    const valueForInsurance = Number(
      orderData.maintenanceItemValue || orderData.returnProductValue || 0
    );
    return calculateInsuranceFee(
      {
        ...(orderData as any),
        productPrice:
          valueForInsurance > 0
            ? valueForInsurance
            : isMaintenance
              ? Number(orderData.maintenanceCost) || 0
              : isReturn
                ? Number(
                    orderData.returnProductValue ||
                      orderData.maintenanceItemValue ||
                      0
                  )
                : subtotal - itemDiscounts,
      },
      insuranceRate,
      settings
    );
  }, [
    orderData.isInsured,
    orderData.maintenanceItemValue,
    orderData.returnProductValue,
    isMaintenance,
    orderData.shippingCompany,
    settings,
    subtotal,
    itemDiscounts,
    orderData.shippingFee,
    orderData.discount,
    orderData.discountAffectsInsurance,
    orderData.governorate,
    orderData.city,
    orderData.shippingArea,
    orderData.vatOnStandardShipping,
    orderData.items,
    orderData.insuranceBaseValue,
    orderData.insurancePackageId,
  ]);

  const availableInsurancePackages: InsurancePackage[] = useMemo(() => {
    if (settings?.insurancePackages && settings.insurancePackages.length > 0) {
      return settings.insurancePackages;
    }
    return DEFAULT_INSURANCE_PACKAGES;
  }, [settings?.insurancePackages]);

  const defaultInsuranceRate = useMemo(() => {
    const company = orderData.shippingCompany;
    const compFees = settings.companySpecificFees?.[company!];
    const useCustom = compFees?.useCustomFees ?? false;
    return useCustom
      ? (compFees?.insuranceFeePercent ?? 0)
      : settings.enableInsurance
        ? settings.insuranceFeePercent
        : 0;
  }, [orderData.shippingCompany, settings]);

  const getPackageFeePreview = useCallback((pkg: InsurancePackage) => {
    if (pkg.type === 'flat') {
      return pkg.value;
    }
    const baseVal = (orderData.insuranceBaseValue && orderData.insuranceBaseValue > 0)
      ? orderData.insuranceBaseValue
      : Math.max(0, subtotal - itemDiscounts);
    let fee = (baseVal * pkg.value) / 100;
    if (pkg.minAmount !== undefined && fee < pkg.minAmount) fee = pkg.minAmount;
    if (pkg.maxAmount !== undefined && fee > pkg.maxAmount) fee = pkg.maxAmount;
    return Math.round(fee * 100) / 100;
  }, [orderData.insuranceBaseValue, subtotal, itemDiscounts]);

  const defaultGeneralInsuranceCost = useMemo(() => {
    const baseVal = (orderData.insuranceBaseValue && orderData.insuranceBaseValue > 0)
      ? orderData.insuranceBaseValue
      : Math.max(0, subtotal - itemDiscounts);
    const fee = (baseVal * defaultInsuranceRate) / 100;
    return Math.round(fee * 100) / 100;
  }, [orderData.insuranceBaseValue, subtotal, itemDiscounts, defaultInsuranceRate]);

  const activeVatAmount = useMemo(() => {
    return calculateBostaVat(orderData as Order, insuranceFee, settings);
  }, [
    orderData.shippingCompany,
    settings,
    orderData.governorate,
    orderData.shippingArea,
    orderData.city,
    orderData.items,
    orderData.shipmentType,
    orderData.includeInspectionFee,
    inspectionFee,
    isMaintenance,
    orderData.maintenanceCost,
    insuranceFee,
    orderData.shippingFee,
    orderData.vatOnStandardShipping,
  ]);

  const finalAmount = useMemo(() => {
    if (orderData.totalAmountOverride !== undefined && orderData.totalAmountOverride !== null && !isNaN(Number(orderData.totalAmountOverride)) && String(orderData.totalAmountOverride).trim() !== "") {
      return Number(orderData.totalAmountOverride);
    }
    if (
      orderData.shipmentType === "maintenance_pickup" &&
      orderData.deferPaymentToReturn
    ) {
      return 0;
    }
    const basePrice = isMaintenance
      ? Number(orderData.maintenanceCost) || 0
      : orderData.shipmentType === "cash_collection"
        ? Number(orderData.cashCollectionAmount ?? orderData.customShipmentPrice ?? 0)
        : subtotal - itemDiscounts;
    const shipping = Number(orderData.shippingFee) || 0;
    const inspection =
      orderData.includeInspectionFee !== false &&
      orderData.allowOpenShipment !== false &&
      orderData.inspectionFeePaidByCustomer !== false
        ? inspectionFee
        : 0;
    const compFees = settings.companySpecificFees?.[orderData.shippingCompany!];
    const useCustom = compFees?.useCustomFees ?? false;
    const defaultFlexFee = useCustom
      ? (compFees?.flexShipFee ?? 150)
      : (settings.flexShipFee ?? 150);
    const flexShip = isFlexShipSupported && orderData.enableFlexShip && orderData.flexShipFeePaidByCustomer
      ? orderData.flexShipFee !== undefined
        ? Number(orderData.flexShipFee)
        : defaultFlexFee
      : 0;
    const discount = Number(orderData.discount) || 0;
    const advance = Number(orderData.advancePayment) || 0;
    const credit = Number(creditAmount) || 0;

    let total =
      basePrice +
      shipping +
      inspection +
      flexShip -
      discount -
      advance -
      credit;

    if (orderData.returnCashToCustomer && orderData.cashToReturnAmount) {
      total -= Number(orderData.cashToReturnAmount);
    }
    return Math.max(0, Math.round(total));
  }, [
    orderData.totalAmountOverride,
    orderData.shipmentType,
    orderData.cashCollectionAmount,
    orderData.customShipmentPrice,
    orderData.deferPaymentToReturn,
    orderData.maintenanceCost,
    isMaintenance,
    subtotal,
    itemDiscounts,
    orderData.shippingFee,
    orderData.includeInspectionFee,
    orderData.allowOpenShipment,
    orderData.inspectionFeePaidByCustomer,
    inspectionFee,
    isFlexShipSupported,
    orderData.enableFlexShip,
    orderData.flexShipFee,
    orderData.flexShipFeePaidByCustomer,
    orderData.discount,
    orderData.advancePayment,
    creditAmount,
    orderData.returnCashToCustomer,
    orderData.cashToReturnAmount,
  ]);

  const shippingPointsBalance = useMemo(
    () => getShippingPointsBalance(settings, storeId),
    [settings, storeId]
  );

  const shippingPointsPreview = useMemo(() => {
    const productPriceForCalc = isMaintenance
      ? Number(orderData.maintenanceCost) || 0
      : Math.max(0, subtotal - itemDiscounts);
    return calculateOrderShippingPointsCost(
      {
        ...(orderData as any),
        productPrice: productPriceForCalc,
        totalPrice: finalAmount,
        insuranceFee,
        inspectionFee: orderData.includeInspectionFee !== false && orderData.allowOpenShipment !== false ? inspectionFee : 0,
        vatValue: activeVatAmount
      },
      settings
    );
  }, [
    orderData,
    isMaintenance,
    subtotal,
    itemDiscounts,
    finalAmount,
    insuranceFee,
    inspectionFee,
    activeVatAmount,
    settings
  ]);

  const isShippingPointsSelected = isShippingPointsPaidOrder(orderData as any);
  const alreadyDeductedPoints = Number(orderData.shippingPointsDeducted || 0);
  const isPointsRefunded = Boolean(orderData.shippingPointsRefundedAt);
  const billingModeLocked = Boolean(
    isEditing &&
      (Boolean((orderData as any).waybillNumber) ||
        !SHIPPING_POINTS_PRE_DISPATCH_STATUSES.includes(String(orderData.status || "")))
  );
  const additionalPointsNeeded = useMemo(() => {
    if (!isShippingPointsSelected) return 0;
    if (isEditing && alreadyDeductedPoints > 0 && !isPointsRefunded) {
      return Math.max(0, Math.round((shippingPointsPreview.totalPoints - alreadyDeductedPoints) * 100) / 100);
    }
    return shippingPointsPreview.totalPoints;
  }, [isShippingPointsSelected, isEditing, alreadyDeductedPoints, isPointsRefunded, shippingPointsPreview.totalPoints]);
  const hasInsufficientShippingPoints = isShippingPointsSelected && additionalPointsNeeded > shippingPointsBalance;

  const shipmentGuide = getShipmentTypeGuide(orderData.shipmentType || "delivery");
  const availableStaff = useMemo(() => {
    const list = (settings as any).staff || (settings as any).team || (settings as any).employees || [];
    if (Array.isArray(list)) return list;
    if (typeof list === "object" && list !== null) return Object.values(list);
    return [];
  }, [settings]);

  const treasuryAccountsList = useMemo(() => {
    if (treasury) {
      if (Array.isArray(treasury)) return treasury;
      if (Array.isArray(treasury.accounts)) return treasury.accounts;
      if (typeof treasury === "object" && treasury !== null) return Object.values(treasury);
    }
    const settingsAccounts = (settings as any).treasuryAccounts || (settings as any).treasury?.accounts || [];
    if (Array.isArray(settingsAccounts)) return settingsAccounts;
    if (typeof settingsAccounts === "object" && settingsAccounts !== null) return Object.values(settingsAccounts);
    return [];
  }, [treasury, settings]);

  const validateStep = (step: number): boolean => {
    if (step === 1) {
      if (!orderData.customerPhone || orderData.customerPhone.trim().length < 6) {
        setValidationError("برجاء إدخال رقم هاتف العميل (6 أرقام على الأقل) للمتابعة");
        return false;
      }
      if (activeCompanies.length > 0 && !orderData.shippingCompany) {
        setValidationError("برجاء اختيار شركة الشحن من أعلى النموذج قبل المتابعة");
        return false;
      }
    }
    if (step === 2) {
      const requiresItems = ["delivery", "partial_delivery", "exchange"].includes(orderData.shipmentType || "delivery");
      if (requiresItems && getArray(orderData.items).length === 0) {
        setValidationError("برجاء إضافة منتج واحد على الأقل في سلة الطلب لهذا النوع من الشحن");
        return false;
      }
    }
    setValidationError(null);
    return true;
  };

  const handleNextStep = () => {
    if (!validateStep(wizardStep)) return;
    if (wizardStep < 3) {
      setWizardStep((prev) => (prev + 1) as any);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handlePrevStep = () => {
    if (wizardStep > 1) {
      setWizardStep((prev) => (prev - 1) as any);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleValidatedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep(1) || !validateStep(2)) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    
    // Enforce Fraud Shield Blocking
    if (customerRisk.isBlacklisted) {
      setValidationError("تم حظر إنشاء الطلب: العميل مسجل في القائمة التحذيرية السوداء.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (hasInsufficientShippingPoints) {
      setValidationError(
        `رصيد محفظة الشحن المقدم الحالي (${shippingPointsBalance.toLocaleString()} ج.م) غير كافٍ لسداد مصاريف الشحن (${additionalPointsNeeded.toLocaleString()} ج.م). يرجى شحن محفظة الشحن المقدم أو اختيار الخصم بعد التحصيل (COD).`
      );
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // Hard Safety Lock: Prevent accidentally saving/shipping an order to a Bosta out-of-coverage area
    if (isBostaStrictlyBlocked && !allowBostaOutOfCoverageOverride) {
      const blockedName =
        bostaCoverageMatches[0]?.item.fullName ||
        liveBostaUnavailableMatches[0]?.district ||
        aiCoverageResult?.matchedRestrictedArea ||
        aiCoverageResult?.detectedVillage ||
        orderData.city ||
        "العنوان المدخل";
      setValidationError(
        `تم إيقاف حفظ الأوردر لحمايتك: العنوان (${blockedName}) محظور / خارج تغطية شركة بوسطة. غيّر شركة الشحن، أو فعّل خيار «تخطي الحماية على مسؤوليتي» أسفل العنوان للمتابعة.`
      );
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    onSubmit(e);
  };

  // Render Step 1: Customer & Shipment Type
  const renderStep1_CustomerAndShipment = () => (
    <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
      {/* Choose the shipping carrier before collecting the remaining order details. */}
      <section id="order-carrier-selection" className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-5 sm:p-6 rounded-[28px] border border-slate-200/80 dark:border-slate-800 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(260px,0.85fr)] gap-4 md:items-center">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0"><Truck size={19} /></div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">شركة الشحن</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">اخترها من البداية؛ ستُستخدم لحساب التكلفة وخيارات التوصيل في الخطوات التالية.</p>
            </div>
          </div>
          <div>
            <select
              aria-label="شركة الشحن"
              value={orderData.shippingCompany || ""}
              onChange={(event) => {
                const company = event.target.value;
                handleFieldChange("shippingCompany", company);
                const options = settings.shippingOptions?.[company];
                if (options && Array.isArray(options) && options.length > 0) {
                  handleFieldChange("shippingOptionId", options[0].id);
                }
              }}
              className="w-full p-3.5 bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-800 dark:text-white outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all cursor-pointer"
            >
              <option value="">-- اختر شركة الشحن --</option>
              {activeCompanies.map((company) => (
                <option key={company} value={company}>
                  {settings.companyNames?.[company] || company} — {isApiCarrier(company) ? "ربط API" : "محلي"}
                </option>
              ))}
            </select>
            {activeCompanies.length === 0 && (
              <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">لا توجد شركة شحن مفعّلة؛ يمكنك متابعة إدخال البيانات واختيار المتاح بعد تفعيل شركة من الإعدادات.</p>
            )}
          </div>
        </div>
        {isSelectedCarrierBosta && bostaCoverageMatches.length > 0 && (
          <div className="mt-4 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-black text-rose-700 dark:text-rose-300">
              <ShieldAlert size={16} className="shrink-0" />
              <span>تنبيه بوسطة: العنوان المدخل ({bostaCoverageMatches[0].item.governorate} - {bostaCoverageMatches[0].item.fullName}) مسجل خارج تغطية شركة بوسطة.</span>
            </div>
            <button
              type="button"
              onClick={() => navigate(bostaCoverageSettingsPath)}
              className="px-3 py-1 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-700 rounded-xl text-[11px] font-black text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition cursor-pointer"
            >
              إدارة مناطق التغطية
            </button>
          </div>
        )}
      </section>

      {/* 1. Customer Details Box */}
      <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-md space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-emerald-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-emerald-500/25">
              1
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">بيانات العميل وعنوان التوصيل</h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">ادخل رقم الهاتف وسيقوم النظام بالتعرف التلقائي الذكي على العملاء المسجلين وسجل طلباتهم</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCustomerListOpen(true)}
            className="px-4 py-2.5 bg-slate-100/90 hover:bg-emerald-50 dark:bg-slate-800/80 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-black rounded-2xl text-xs flex items-center gap-2 transition-all cursor-pointer border border-slate-200 dark:border-emerald-900/60 shadow-xs active:scale-95"
          >
            <Users size={16} />
            <span>اختيار من قائمة العملاء المسجلين</span>
          </button>
        </div>

        {/* Smart Autocomplete Recommendation */}
        {matchedCustomer && (
          <div className="p-4 bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/30 dark:to-teal-950/30 border border-emerald-300 dark:border-emerald-800 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in duration-200">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                <UserCheck size={18} />
              </div>
              <div className="text-xs">
                <span className="font-black text-emerald-900 dark:text-emerald-200 block sm:inline">
                  ✨ تم التعرف على العميل مسجل مسبقاً:{" "}
                </span>
                <span className="font-bold text-slate-800 dark:text-white sm:mr-1">
                  {matchedCustomer.name} ({matchedCustomer.governorate || "بدون محافظة"})
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCustomerSelect(matchedCustomer)}
              className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl shadow-md transition-all cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
            >
              <Check size={14} />
              <span>تعبئة البيانات تلقائياً</span>
            </button>
          </div>
        )}

        {/* Customer Delivery Rate & Fraud Shield Warning */}
        {orderData.customerPhone && orderData.customerPhone.trim().length >= 6 && (
          <div className="mb-4 space-y-3.5">
            {/* High Risk / Blacklist Shield Alert */}
            {(customerRisk.isBlacklisted || customerRisk.riskLevel === 'high_risk') && (
              <div className="p-4 sm:p-5 bg-gradient-to-r from-rose-50 via-rose-100/40 to-rose-50 dark:from-rose-950/50 dark:via-rose-900/30 dark:to-rose-950/50 border-2 border-rose-500/60 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg shadow-rose-500/10">
                <div className="flex items-start gap-3.5">
                  <div className="p-3 bg-rose-600 text-white rounded-2xl shrink-0 mt-0.5 shadow-md shadow-rose-600/30">
                    <ShieldAlert size={22} />
                  </div>
                  <div>
                    <div className="text-sm font-black text-rose-900 dark:text-rose-200 flex items-center gap-2 flex-wrap">
                      <span>🚨 درع الحماية: عميل عالي الخطورة / طلب غير مؤكد!</span>
                      {customerRisk.isBlacklisted && (
                        <span className="px-2.5 py-0.5 bg-rose-600 text-white rounded-full text-[10px] font-black tracking-wide shadow-xs">
                          مسجل بالقائمة التحذيرية
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-rose-700 dark:text-rose-300 mt-1 font-bold">
                      {customerRisk.recommendation}
                    </p>
                    {customerRisk.reasons.length > 0 && (
                      <ul className="text-[11px] text-rose-600 dark:text-rose-400 mt-1.5 list-disc list-inside space-y-0.5 font-medium">
                        {customerRisk.reasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                  {customerRisk.isBlacklisted ? (
                    <button
                      type="button"
                      onClick={() => {
                        removeBlacklistEntry(orderData.customerPhone || '');
                        audioSynth.playClick();
                      }}
                      className="px-3.5 py-2 bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-300 border-2 border-rose-300 dark:border-rose-700 hover:bg-rose-50 text-xs font-black rounded-xl cursor-pointer shadow-xs active:scale-95 transition-all"
                    >
                      إزالة من التحذير
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        saveBlacklistEntry({
                          phone: orderData.customerPhone || '',
                          customerName: orderData.customerName || undefined,
                          reason: 'طلب غير جاد / تم حظره من شاشة الأوردر',
                          severity: 'high',
                          addedAt: new Date().toISOString()
                        });
                        audioSynth.playClick();
                      }}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-xl cursor-pointer shadow-md shadow-rose-600/30 active:scale-95 transition-all"
                    >
                      حظر هذا الرقم
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowFraudModal(true)}
                    className="px-3.5 py-2 bg-slate-200/90 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-xs font-black rounded-xl cursor-pointer transition-all shadow-xs active:scale-95"
                  >
                    إدارة الدرع 🛡️
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between flex-wrap gap-2.5 p-3.5 bg-slate-50/80 dark:bg-slate-800/50 rounded-2xl border-2 border-slate-200/70 dark:border-slate-700/70">
              <CustomerDeliveryRateBadge
                phone={orderData.customerPhone}
                orders={orders}
                settings={settings}
              />
              {!customerRisk.isBlacklisted && (
                <button
                  type="button"
                  onClick={() => {
                    saveBlacklistEntry({
                      phone: orderData.customerPhone || '',
                      customerName: orderData.customerName || undefined,
                      reason: 'تسجيل يدوي كطلب وهمي',
                      severity: 'high',
                      addedAt: new Date().toISOString()
                    });
                    audioSynth.playClick();
                  }}
                  className="text-xs font-black text-slate-600 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 flex items-center gap-1.5 transition-colors cursor-pointer bg-white dark:bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs"
                >
                  <ShieldAlert size={14} className="text-rose-500" />
                  <span>إضافة للقائمة التحذيرية</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <PhoneCall size={14} />
                </span>
                <span>رقم الهاتف الأساسي *</span>
              </span>
              <span className="text-[10px] font-black px-2 py-0.5 bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 rounded-md">مطلوب</span>
            </label>
            <div className="relative">
              <input
                type="tel"
                required
                placeholder="01xxxxxxxxx"
                value={orderData.customerPhone || ""}
                onChange={(e) => handleFieldChange("customerPhone", e.target.value)}
                className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all font-mono"
              />
            </div>
            {/* Live Phone Validator & WhatsApp Auto-format */}
            {orderData.customerPhone && orderData.customerPhone.trim().length >= 3 && (
              <div className="flex items-center justify-between text-[11px] pt-1 flex-wrap gap-1">
                {phoneValidation.isValid ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-lg border border-emerald-200/50 dark:border-emerald-800/50">
                    <CheckCircle2 size={13} />
                    <span>رقم مصري صحيح: {phoneValidation.operator || 'محمول'}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-lg border border-amber-200/50 dark:border-amber-800/50">
                    <AlertCircle size={13} />
                    <span>{phoneValidation.error}</span>
                  </span>
                )}

                {phoneValidation.cleanPhone && phoneValidation.cleanPhone !== orderData.customerPhone && (
                  <button
                    type="button"
                    onClick={() => {
                      handleFieldChange('customerPhone', phoneValidation.cleanPhone);
                      audioSynth.playClick();
                    }}
                    className="text-emerald-600 dark:text-emerald-400 font-extrabold hover:underline cursor-pointer bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-lg"
                  >
                    تنسيق الرقم ({phoneValidation.cleanPhone})
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                <PhoneCall size={14} />
              </span>
              <span>رقم هاتف إضافي (اختياري)</span>
            </label>
            <input
              type="tel"
              placeholder="رقم بديل للمتابعة..."
              value={orderData.customerPhone2 || ""}
              onChange={(e) => handleFieldChange("customerPhone2", e.target.value)}
              className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all font-mono"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                <UserIcon size={14} />
              </span>
              <span>اسم العميل بالكامل *</span>
            </label>
            <input
              type="text"
              placeholder="مثال: أحمد محمد..."
              value={orderData.customerName || ""}
              onChange={(e) => handleFieldChange("customerName", e.target.value)}
              className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                <MapPin size={14} />
              </span>
              <span>المحافظة *</span>
            </label>
            <select
              value={orderData.governorate || orderData.shippingArea || ""}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedBostaDropOffUnavailable(false);
                setOrderData((prev: any) => ({
                  ...prev,
                  governorate: val,
                  shippingArea: val,
                  city: "",
                  bostaDistrictId: "",
                  bostaDistrictName: "",
                  bostaZoneId: "",
                  bostaCityId: "",
                }));
                if (validationError) setValidationError(null);
              }}
              className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all cursor-pointer"
            >
              <option value="">-- اختر المحافظة --</option>
              {shippingOptions.map((opt) => (
                <option key={opt.id} value={opt.label}>
                  {opt.label} ({opt.deliveryPrice || 0} ج.م)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                <Building size={14} />
              </span>
              <span>المدينة / المنطقة *</span>
            </label>
            {(() => {
              const selectedGov = shippingOptions.find(
                (opt) => opt.label === (orderData.governorate || orderData.shippingArea)
              );
              const citiesList = selectedGov && Array.isArray(selectedGov.cities) ? selectedGov.cities : [];
              const currentCityVal = String(orderData.city || "").trim();
              const hasCurrentCityInList = currentCityVal
                ? citiesList.some((c: any) => c.name === currentCityVal)
                : true;
              if (citiesList.length > 0) {
                return (
                  <select
                    value={currentCityVal}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedBostaDropOffUnavailable(false);
                      setOrderData((prev: any) => ({
                        ...prev,
                        city: val,
                        bostaDistrictId: "",
                        bostaDistrictName: "",
                      }));
                      if (validationError) setValidationError(null);
                    }}
                    className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all cursor-pointer"
                  >
                    <option value="">-- اختر المدينة / المنطقة --</option>
                    {currentCityVal && !hasCurrentCityInList && (
                      <option value={currentCityVal}>
                        {currentCityVal} {orderData.bostaDistrictId ? "(معتمد بوسطة ✓)" : ""}
                      </option>
                    )}
                    {citiesList.map((city: any, cIdx: number) => (
                      <option key={city.id || cIdx} value={city.name}>
                        {city.name} {!city.useParentFees && city.deliveryPrice ? `(${city.deliveryPrice} ج.م)` : ""}
                      </option>
                    ))}
                  </select>
                );
              }
              return (
                <input
                  type="text"
                  placeholder="اسم المدينة، الحي، أو المركز..."
                  value={orderData.city || ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedBostaDropOffUnavailable(false);
                    setOrderData((prev: any) => ({
                      ...prev,
                      city: val,
                      bostaDistrictId: "",
                      bostaDistrictName: "",
                    }));
                    if (validationError) setValidationError(null);
                  }}
                  className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all"
                />
              );
            })()}
          </div>

          {isSelectedCarrierBosta && (
            <BostaAddressValidator
              inlineMode
              bostaConfig={settings?.bostaConfig}
              selectedCity={orderData.governorate || orderData.shippingArea}
              selectedDistrictId={orderData.bostaDistrictId}
              selectedGovernorate={orderData.governorate || orderData.shippingArea}
              selectedDistrictLabel={orderData.city || (orderData as any).bostaDistrictName}
              customerAddress={orderData.customerAddress}
              onSelectAddress={(data) => {
                setSelectedBostaDropOffUnavailable(data.dropOffAvailability === false);
                if (data.isAutoMatch) {
                  // Background auto-match only attaches verified Bosta IDs without overwriting user's chosen labels
                  setOrderData((prev: any) => ({
                    ...prev,
                    ...(data.districtId ? { bostaDistrictId: data.districtId } : {}),
                    ...(data.districtName ? { bostaDistrictName: data.districtName } : {}),
                    ...(data.zoneId ? { bostaZoneId: data.zoneId } : {}),
                    ...(data.cityId ? { bostaCityId: data.cityId } : {}),
                  }));
                  return;
                }
                const canonicalGov = resolveCanonicalGovernorateLabel([
                  data.cityNameAr,
                  data.cityName,
                  data.zoneNameAr,
                  data.zoneName,
                ]);
                const resolvedDistrictLabel =
                  data.districtNameAr || data.districtName || data.zoneNameAr || "";
                setOrderData((prev: any) => ({
                  ...prev,
                  ...(data.districtId ? { bostaDistrictId: data.districtId } : {}),
                  ...(data.districtName ? { bostaDistrictName: data.districtName } : {}),
                  ...(data.zoneId ? { bostaZoneId: data.zoneId } : {}),
                  ...(data.cityId ? { bostaCityId: data.cityId } : {}),
                  ...(canonicalGov
                    ? { governorate: canonicalGov, shippingArea: canonicalGov }
                    : {}),
                  ...(resolvedDistrictLabel ? { city: resolvedDistrictLabel } : {}),
                }));
                if (validationError) setValidationError(null);
              }}
            />
          )}

          <div className="space-y-2 sm:col-span-2 md:col-span-3">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                <MapPin size={14} />
              </span>
              <span>العنوان بالتفصيل (الشارع والمبنى والدور) *</span>
            </label>
            <input
              type="text"
              placeholder="مثال: شارع النهضة، عمارة 15، الدور الثالث، شقة 8، بجوار صيدلية..."
              value={(orderData.customerAddress || "").replace(/,\s*-\s*undefined\s*-?/gi, "").replace(/\bundefined\b/gi, "")}
              onChange={(e) => handleFieldChange("customerAddress", e.target.value)}
              className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all"
            />

            {/* Instant Smart Area Suggestions derived directly from Detailed Address */}
            {addressSuggestedBostaAreas.length > 0 && (
              <div className="pt-1.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-black text-teal-700 dark:text-teal-300 whitespace-nowrap">
                  <Sparkles size={12} />
                  <span>اقتراح المنطقة من العنوان:</span>
                </span>
                {addressSuggestedBostaAreas.map((sug) => {
                  const isApplied = Boolean(orderData.bostaDistrictId && orderData.bostaDistrictId === sug.id);
                  return (
                    <button
                      key={`addr_sug_${sug.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedBostaDropOffUnavailable(sug.dropOffAvailability === false);
                        const canonicalGov = resolveCanonicalGovernorateLabel([
                          sug.cityNameAr,
                          sug.cityNameEn,
                          sug.zoneNameAr,
                          sug.zoneNameEn,
                        ]);
                        setOrderData((prev: any) => ({
                          ...prev,
                          ...(sug.id ? { bostaDistrictId: sug.id } : {}),
                          ...(sug.districtNameEn ? { bostaDistrictName: sug.districtNameEn } : {}),
                          ...(sug.zoneId ? { bostaZoneId: sug.zoneId } : {}),
                          ...(sug.cityId ? { bostaCityId: sug.cityId } : {}),
                          ...(canonicalGov
                            ? { governorate: canonicalGov, shippingArea: canonicalGov }
                            : {}),
                          city: sug.rowLabel,
                        }));
                        if (validationError) setValidationError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer whitespace-nowrap ${
                        isApplied
                          ? sug.isOutOfCoverage
                            ? "bg-rose-600 text-white border-rose-600 shadow-xs"
                            : "bg-teal-600 text-white border-teal-600 shadow-xs"
                          : sug.isOutOfCoverage
                            ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700 border-dashed hover:bg-rose-100"
                            : "bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-200 border-teal-300 dark:border-teal-700 border-dashed hover:bg-teal-100 dark:hover:bg-teal-950/60"
                      }`}
                    >
                      {isApplied ? <Check size={12} /> : <Plus size={12} />}
                      <span>
                        {sug.rowLabel}، {sug.cityNameAr}
                      </span>
                      {sug.isOutOfCoverage && (
                        <span className="text-[10px] font-black opacity-90">
                          (خارج التغطية)
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Live Address Quality Indicator for Carriers */}
            {orderData.customerAddress && orderData.customerAddress.trim().length > 0 && (
              <div className="pt-1.5 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <div className="flex items-center gap-1.5 font-bold">
                    <span className="text-slate-500 dark:text-slate-400">جودة العنوان لشركة الشحن:</span>
                    <span className={`px-2 py-0.5 rounded-md font-black ${
                      addressQuality.score === 'excellent' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' :
                      addressQuality.score === 'good' ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300' :
                      addressQuality.score === 'medium' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' :
                      'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                    }`}>
                      {addressQuality.scoreLabel}
                    </span>
                  </div>
                  <span className="text-slate-400 font-mono text-[10px]">{addressQuality.scorePercentage}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div 
                    className={`h-full transition-all duration-300 ${
                      addressQuality.score === 'excellent' ? 'bg-emerald-500' :
                      addressQuality.score === 'good' ? 'bg-teal-500' :
                      addressQuality.score === 'medium' ? 'bg-amber-500' :
                      'bg-rose-500'
                    }`}
                    style={{ width: `${addressQuality.scorePercentage}%` }}
                  />
                </div>
                {addressQuality.warnings.length > 0 && (
                  <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                    <AlertCircle size={11} />
                    <span>{addressQuality.warnings[0]}</span>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              <div className="space-y-1.5 text-right">
                <label className="text-[11px] font-black text-slate-600 dark:text-slate-400">رقم المبنى / العمارة</label>
                <input
                  type="text"
                  placeholder="مثال: 15 أو عمارة 4"
                  value={orderData.buildingNumber || ""}
                  onChange={(e) => handleFieldChange("buildingNumber", e.target.value)}
                  className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all"
                />
              </div>
              <div className="space-y-1.5 text-right">
                <label className="text-[11px] font-black text-slate-600 dark:text-slate-400">الطابق / الدور</label>
                <input
                  type="text"
                  placeholder="مثال: 3 أو الأرضي"
                  value={orderData.floorNumber || ""}
                  onChange={(e) => handleFieldChange("floorNumber", e.target.value)}
                  className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all"
                />
              </div>
              <div className="space-y-1.5 text-right">
                <label className="text-[11px] font-black text-slate-600 dark:text-slate-400">رقم الشقة</label>
                <input
                  type="text"
                  placeholder="مثال: 12"
                  value={orderData.apartmentNumber || ""}
                  onChange={(e) => handleFieldChange("apartmentNumber", e.target.value)}
                  className="w-full p-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all"
                />
              </div>
            </div>

            {/* Deep Geographic AI Coverage Status Bar */}
            {(isSelectedCarrierBosta || isCarrierNotSelectedYet) &&
              String(orderData.customerAddress || "").trim().length >= 6 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-[11px]">
                  <div className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200">
                    {aiCoverageStatus === 'checking' ? (
                      <>
                        <Loader2 size={13} className="animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>جاري الفحص الجغرافي العميق للقرية والمركز ضد مناطق بوسطة المحظورة...</span>
                      </>
                    ) : aiCoverageResult?.riskLevel === 'safe' ? (
                      <>
                        <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="text-emerald-700 dark:text-emerald-300 font-black">
                          الفحص الجغرافي العميق: العنوان ضمن نطاق التغطية
                          {aiCoverageResult.detectedCenter ? ` (${aiCoverageResult.detectedGovernorate || ''} · ${aiCoverageResult.detectedCenter})` : ''}
                        </span>
                      </>
                    ) : aiCoverageResult?.riskLevel === 'caution' ? (
                      <>
                        <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="text-amber-800 dark:text-amber-300 font-black">
                          فحص جغرافي ذكي: تم رصد قرية/نجع ({aiCoverageResult.detectedVillage || aiCoverageResult.detectedCenter}) — قد تكون خارج التغطية الفعلية
                        </span>
                      </>
                    ) : aiCoverageResult?.riskLevel === 'blocked' ? (
                      <>
                        <ShieldAlert size={14} className="text-rose-600 dark:text-rose-400 shrink-0" />
                        <span className="text-rose-700 dark:text-rose-300 font-black">
                          فحص جغرافي عميق: المنطقة محظورة / تتبع نطاق خارج تغطية بوسطة
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        الفحص الجغرافي العميق للقرى والنجوع جاهز
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => runDeepAiCoverageCheck(true)}
                    disabled={aiCoverageStatus === 'checking'}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-black text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles size={11} />
                    <span>فحص جغرافي عميق</span>
                  </button>
                </div>
              )}

            {shouldShowBostaCoverageWarning && (
              <div
                className={`mt-4 p-4 rounded-2xl border-2 space-y-3 transition-all ${
                  isBostaStrictlyBlocked
                    ? "bg-rose-50/95 dark:bg-rose-950/35 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-200"
                    : "bg-amber-50/90 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`p-2 rounded-xl shrink-0 ${
                        isBostaStrictlyBlocked
                          ? "bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300"
                          : "bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300"
                      }`}
                    >
                      <ShieldAlert size={18} />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-xs sm:text-sm font-black">
                        {isBostaStrictlyBlocked
                          ? "⛔ تم تفعيل قفل الحماية: المنطقة محظورة / خارج تغطية بوسطة"
                          : aiCoverageResult?.riskLevel === 'caution'
                            ? "⚠️ تنبيه جغرافي ذكي: قرية / نجع قد يكون خارج تغطية بوسطة"
                            : "ملاحظة خاصة بشركة بوسطة فقط: المنطقة خارج تغطية بوسطة"}
                      </h4>
                      <p className="text-[11px] font-bold opacity-90 leading-relaxed">
                        {aiCoverageResult?.reasonAr &&
                        (aiCoverageResult.riskLevel === 'blocked' || aiCoverageResult.riskLevel === 'caution')
                          ? `${aiCoverageResult.reasonAr}${aiCoverageResult.recommendedActionAr ? ` — ${aiCoverageResult.recommendedActionAr}` : ''}`
                          : isSelectedCarrierBosta
                            ? "التوصيل عبر بوسطة غير متاح لهذه المنطقة في السجل الحالي — يُفضل اختيار شركة شحن أخرى تغطي المنطقة أو مراجعة العميل."
                            : "هذا التنبيه يخص شركة بوسطة فقط ولا يؤثر على شركات الشحن الأخرى في حالة اختيار شركة بديلة."}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedBostaDropOffUnavailable && isSelectedCarrierBosta && (
                    <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-black">
                      <span>تأكيد مباشر من API بوسطة: الحي المختار غير متاح للتوصيل حالياً</span>
                    </div>
                  )}
                  {aiCoverageResult &&
                    (aiCoverageResult.riskLevel === 'blocked' || aiCoverageResult.riskLevel === 'caution') && (
                      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-700 text-[11px]">
                        <span className="font-black text-slate-800 dark:text-white">
                          التحليل الجغرافي: {[aiCoverageResult.detectedGovernorate, aiCoverageResult.detectedCenter, aiCoverageResult.detectedVillage].filter(Boolean).join(' · ')}
                        </span>
                        {aiCoverageResult.matchedRestrictedArea && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-black">
                            تتبع: {aiCoverageResult.matchedRestrictedArea}
                          </span>
                        )}
                        {setSettings && (aiCoverageResult.detectedVillage || aiCoverageResult.detectedCenter) && (
                          <button
                            type="button"
                            onClick={() =>
                              handleAddVillageToCustomBlacklist(
                                aiCoverageResult.detectedGovernorate || "",
                                aiCoverageResult.detectedCenter || "",
                                aiCoverageResult.detectedVillage || ""
                              )
                            }
                            className="px-2.5 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black transition cursor-pointer"
                          >
                            + إضافة لقائمة المحظور دائماً
                          </button>
                        )}
                      </div>
                    )}
                  {liveBostaUnavailableMatches
                    .filter(
                      (lm) =>
                        !bostaCoverageMatches.some(
                          (m) =>
                            m.item.fullName.includes(lm.district) ||
                            m.item.area.includes(lm.district)
                        )
                    )
                    .slice(0, 3)
                    .map((lm) => (
                      <div
                        key={lm.districtId}
                        className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-black"
                      >
                        <span>
                          API بوسطة: {lm.governorate} · {lm.zone ? `${lm.zone} - ` : ""}
                          {lm.district} (غير متاح للتوصيل)
                        </span>
                      </div>
                    ))}
                  {bostaCoverageMatches.slice(0, 3).map((match) => (
                    <div
                      key={match.item.id}
                      className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700 text-[11px]"
                    >
                      <span className="font-black text-slate-800 dark:text-white">
                        {match.item.governorate} · {match.item.fullName}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">({match.item.category})</span>
                      {setSettings && (
                        <button
                          type="button"
                          onClick={() => handleMarkMatchCoveredInBosta(match)}
                          className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black transition cursor-pointer"
                        >
                          أصبحت مغطاة في بوسطة
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {isBostaStrictlyBlocked && (
                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-white/95 dark:bg-slate-900/90 border-2 border-rose-300 dark:border-rose-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allowBostaOutOfCoverageOverride}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAllowBostaOutOfCoverageOverride(checked);
                        setOrderData((prev: any) => ({
                          ...prev,
                          allowBostaOutOfCoverageOverride: checked,
                        }));
                        if (checked && validationError) setValidationError(null);
                      }}
                      className="w-4 h-4 accent-rose-600 rounded cursor-pointer"
                    />
                    <span className="text-xs font-black text-rose-800 dark:text-rose-200">
                      أفهم أن العنوان محظور / خارج تغطية بوسطة وأريد فك القفل والشحن على مسؤوليتي
                    </span>
                  </label>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-current/15 text-[11px]">
                  <span className="font-bold opacity-85">
                    للتحكم في قائمة المناطق المغطاة مستقبلاً: الشحن والتوصيل ← بوابة بوسطة ← مناطق التغطية
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate(bostaCoverageSettingsPath)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-black hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    <Settings2 size={13} />
                    <span>إدارة مناطق تغطية بوسطة</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Shipment Type & Merchant Brand Selector Box */}
      <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-md space-y-6">
        <div className="flex items-center justify-between pb-5 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-emerald-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-emerald-500/25">
              2
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">نوع العملية والجهة المرسلة</h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">اختر العلامة التجارية ونوع الشحنة وتأثيرها على المخزون وحسابات التوصيل</p>
            </div>
          </div>
        </div>

        {/* Decoupled 2-Field Core Identity: Brand (Customer-Facing) + Unified Warehouse (Inventory & Logistics) */}
        {(() => {
          const warehousesList = getArray(settings.warehouses);
          const selectedWh = warehousesList.find((w: any) => w.id === orderData.warehouseId);
          const brandDefaultWh = resolveWarehouseForBrand(activeUnifiedBrand, settings);
          const isUsingBrandDifferentWh = Boolean(
            brandDefaultWh && selectedWh && brandDefaultWh.id !== selectedWh.id
          );
          const unifiedRouting = resolveUnifiedBostaRoutingForOrder(orderData as any, settings);
          const unlinkedBostaBrandLoc =
            bostaIsConnected &&
            activeUnifiedBrand?.bostaReturnLocationId &&
            !warehousesList.some(
              (w: any) => w.carrierMappings?.bosta?.locationId === activeUnifiedBrand.bostaReturnLocationId
            )
              ? availableBostaLocations.find(
                  (l: any) => getBostaLocationId(l) === activeUnifiedBrand.bostaReturnLocationId
                )
              : null;

          return (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. Brand / Store Selector */}
                <div className="p-5 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-[24px] border-2 border-emerald-200/80 dark:border-emerald-800/60 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                      <span className="p-1.5 rounded-xl bg-emerald-600 text-white shadow-xs">
                        <StoreIcon size={14} />
                      </span>
                      <span>المتجر / البراند (اسم البوليصة)</span>
                    </label>
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      يحدد المستودع تلقائياً
                    </span>
                  </div>

                  <select
                    value={orderData.merchantBrandName || ""}
                    onChange={(e) => applyBrandSelection(e.target.value, false)}
                    className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-black text-slate-900 dark:text-white focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none cursor-pointer transition-all"
                  >
                    <option value="">-- اختر البراند / المتجر --</option>
                    {unifiedBrands.map((brand) => (
                      <option key={brand.id} value={brand.name}>
                        {brand.name}
                      </option>
                    ))}
                  </select>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    الاسم التجاري الذي يظهر للعميل على البوليصة والفاتورة وتقارير مبيعات البراند.
                  </p>
                </div>

                {/* 2. Unified Warehouse Selector (Inventory + Pickup + Return) */}
                <div className="p-5 bg-slate-50/90 dark:bg-slate-800/60 rounded-[24px] border-2 border-slate-200/90 dark:border-slate-700 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                      <span className="p-1.5 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white shadow-xs">
                        <Building size={14} />
                      </span>
                      <span>المستودع (الجرد + البيك اب والمرتجع) *</span>
                    </label>

                    {isUsingBrandDifferentWh && brandDefaultWh ? (
                      <button
                        type="button"
                        onClick={() => applyWarehouseSelection(brandDefaultWh.id, false)}
                        className="text-[10px] font-black px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 transition-all cursor-pointer"
                      >
                        معدّل يدوياً • إرجاع لـ {brandDefaultWh.name}
                      </button>
                    ) : (
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        {selectedWh ? "تلقائي حسب البراند" : "اختر مستودع الصرف"}
                      </span>
                    )}
                  </div>

                  <select
                    value={orderData.warehouseId || ""}
                    onChange={(e) => applyWarehouseSelection(e.target.value, true)}
                    className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-black text-slate-900 dark:text-white focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none cursor-pointer transition-all"
                  >
                    <option value="">-- اختر المستودع المسؤول --</option>
                    {warehousesList.map((w: any) => (
                      <option key={w.id} value={w.id}>
                        {w.name} {w.isDefault ? "(الافتراضي)" : ""}
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                    {bostaIsConnected ? (
                      unifiedRouting.isWarehouseMappedToBosta && unifiedRouting.pickupAndReturnLocationName ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                          <MapPin size={12} className="shrink-0" />
                          <span>بيك اب ومرتجع بوسطة (نفس الموقع): {unifiedRouting.pickupAndReturnLocationName}</span>
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400 font-medium">
                          مستودع داخلي مستقل — يمكنك ربطه بموقع بوسطة من شاشة المستودعات في أي وقت.
                        </span>
                      )
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400 font-medium">
                        يُخصم منه الجرد ويعود إليه المخزون تلقائياً في حال المرتجع.
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* 1-click inline suggestion if Brand's Bosta warehouse isn't synced as an internal warehouse yet */}
              {unlinkedBostaBrandLoc && setSettings && (
                <div className="px-4 py-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                    <Sparkles size={15} className="text-amber-600 shrink-0" />
                    <span>
                      مخزن «{getBostaLocationName(unlinkedBostaBrandLoc)}» مسجل في بوسطة وغير مضاف كمستودع داخلي بعد — يمكنك توحيده بضغطة واحدة.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleQuickSyncBostaToInternal}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-[11px] shrink-0 transition-all cursor-pointer self-start sm:self-auto"
                  >
                    استيراد وربط مخازن بوسطة الآن
                  </button>
                </div>
              )}

              {/* Collapsible Secondary Operational Options (Sub-sender override, Preparation Status, Optional Store Branch) */}
              <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowExtraOperationalOptions((prev) => !prev)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <Sliders size={13} className="text-slate-400" />
                    <span className="font-black text-slate-700 dark:text-slate-200">خيارات تشغيلية إضافية</span>
                    <span className="text-slate-400">•</span>
                    <span>
                      التجهيز:{" "}
                      {orderData.preparationStatus === "جاهز"
                        ? "جاهز للشحن"
                        : "بانتظار التجهيز"}
                    </span>
                    {orderData.subSenderName && orderData.subSenderName !== orderData.merchantBrandName && (
                      <>
                        <span className="text-slate-400">•</span>
                        <span>اسم البوليصة: {orderData.subSenderName}</span>
                      </>
                    )}
                    {orderData.storeBranchId && (
                      <>
                        <span className="text-slate-400">•</span>
                        <span>
                          الفرع:{" "}
                          {getArray(settings.storeBranches).find((b: any) => b.id === orderData.storeBranchId)?.name ||
                            "محدد"}
                        </span>
                      </>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-black text-emerald-700 dark:text-emerald-400 shrink-0">
                    <span>{showExtraOperationalOptions ? "إخفاء" : "تخصيص"}</span>
                    {showExtraOperationalOptions ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </span>
                </button>

                {showExtraOperationalOptions && (
                  <div className="p-4 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 bg-white/70 dark:bg-slate-900/50">
                    {/* Custom AWB Display Name */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-slate-700 dark:text-slate-300 block">
                        اسم الراسل على البوليصة (اختياري)
                      </label>
                      <input
                        type="text"
                        placeholder={orderData.merchantBrandName || "نفس اسم البراند"}
                        value={orderData.subSenderName || ""}
                        onChange={(e) => handleFieldChange("subSenderName", e.target.value)}
                        className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:border-emerald-500 outline-none"
                      />
                    </div>

                    {/* Warehouse Preparation Status */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-slate-700 dark:text-slate-300 block">
                        حالة تجهيز الطلب في المخزن
                      </label>
                      <select
                        value={orderData.preparationStatus || "بانتظار التجهيز"}
                        onChange={(e) => handleFieldChange("preparationStatus", e.target.value as PreparationStatus)}
                        className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:border-emerald-500 outline-none cursor-pointer"
                      >
                        <option value="بانتظار التجهيز">بانتظار التجهيز</option>
                        <option value="جاهز">جاهز للتسليم لشركة الشحن</option>
                      </select>
                    </div>

                    {/* Store Branch (only displayed if storeBranches actually exist) */}
                    {getArray(settings.storeBranches).length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-black text-slate-700 dark:text-slate-300 block">
                          فرع البيع المنسوب له الطلب
                        </label>
                        <select
                          value={orderData.storeBranchId || ""}
                          onChange={(e) => handleFieldChange("storeBranchId", e.target.value || undefined)}
                          className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:border-emerald-500 outline-none cursor-pointer"
                        >
                          <option value="">-- بدون تحديد فرع --</option>
                          {getArray(settings.storeBranches).map((branch: any) => (
                            <option key={branch.id} value={branch.id}>
                              {branch.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 sm:gap-3.5 gap-2.5">
          {[
            { id: "delivery", label: "توصيل مبيعات", icon: <Truck size={18} /> },
            { id: "partial_delivery", label: "توصيل جزئي", icon: <Package size={18} /> },
            { id: "exchange", label: "تبديل شحنة", icon: <ArrowRightLeft size={18} /> },
            { id: "return", label: "إرجاع شحنة", icon: <RefreshCcw size={18} /> },
            { id: "cash_collection", label: "تحصيل نقدي", icon: <Coins size={18} /> },
            { id: "maintenance_pickup", label: "سحب للصيانة", icon: <SettingsIcon size={18} /> },
            { id: "maintenance_return", label: "توصيل صيانة", icon: <Wand2 size={18} /> },
          ].map((type) => {
            const isSelected = orderData.shipmentType === type.id;
            return (
              <button
                key={type.id}
                type="button"
                onClick={() => {
                  handleFieldChange("shipmentType", type.id);
                  if (type.id === "exchange") handleFieldChange("orderType", "exchange");
                  else if (type.id.startsWith("maintenance")) handleFieldChange("orderType", "maintenance");
                  else handleFieldChange("orderType", "regular");
                }}
                className={`p-4 rounded-2xl border-2 flex flex-col items-center justify-center gap-2.5 font-black text-xs transition-all cursor-pointer active:scale-95 ${
                  isSelected
                    ? "bg-gradient-to-br from-emerald-500 to-teal-600 border-emerald-500 text-white shadow-xl shadow-emerald-500/25 scale-[1.02]"
                    : "bg-slate-50/80 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 hover:border-emerald-400 dark:hover:border-emerald-500 hover:bg-white dark:hover:bg-slate-800"
                }`}
              >
                <div className={`p-2.5 rounded-xl ${isSelected ? "bg-white/20 text-white" : "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400"}`}>
                  {type.icon}
                </div>
                <span className="text-center line-clamp-1">{type.label}</span>
              </button>
            );
          })}
        </div>

        {/* Selected Shipment Guide Box */}
        <div className={`p-5 rounded-[24px] border-2 ${shipmentGuide.colorClass} flex items-start gap-3.5 transition-all shadow-xs`}>
          <Info className="shrink-0 mt-0.5 text-current" size={22} />
          <div className="space-y-1 text-xs">
            <h4 className="font-black text-sm">{shipmentGuide.title}</h4>
            <p className="leading-relaxed opacity-90 font-medium">{shipmentGuide.desc}</p>
          </div>
        </div>

        {/* Specialized Fields based on shipment type */}
        {isExchange && (
          <div className="p-6 bg-purple-50/60 dark:bg-purple-950/30 border-2 border-purple-200 dark:border-purple-800/70 rounded-[28px] space-y-4 shadow-xs">
            <h4 className="font-black text-sm text-purple-900 dark:text-purple-200 flex items-center gap-2">
              <ArrowRightLeft size={18} className="text-purple-600 dark:text-purple-400" />
              <span>بيانات الشحنة المستبدلة وحساب الفروق المالية</span>
            </h4>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">رقم الطلب الأصلي المراد استبداله</label>
                <input
                  type="text"
                  placeholder="مثال: ORD-1020"
                  value={orderData.originalOrderId || ""}
                  onChange={(e) => handleFieldChange("originalOrderId", e.target.value)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-purple-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">الرصيد الدائن المستحق للعميل مقابل المرتجع (ج.م) *</label>
                <input
                  type="number"
                  placeholder="0"
                  value={orderData.creditAmount || 0}
                  onChange={(e) => handleFieldChange("creditAmount", parseFloat(e.target.value) || 0)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-purple-300 dark:border-purple-700 rounded-2xl text-xs font-black text-purple-600 dark:text-purple-400 font-mono outline-none focus:border-purple-500"
                />
                <p className="text-[11px] text-slate-500 font-medium">
                  هذا هو المبلغ الذي سيتم خصمه تلقائياً من قيمة الفاتورة الجديدة (قيمة المنتج المستبدل الأصلي).
                </p>
              </div>
            </div>

            <div className="p-4 bg-purple-100/50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/60 rounded-2xl">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={orderData.customerPaidOriginalShipping ?? true}
                  onChange={(e) => handleFieldChange("customerPaidOriginalShipping", e.target.checked)}
                  className="mt-0.5 w-5 h-5 text-purple-600 rounded cursor-pointer focus:ring-purple-500"
                />
                <div>
                  <span className="text-xs font-black text-slate-800 dark:text-slate-200 block">هل دفع العميل مصاريف شحن الطلب الأول؟</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5 leading-relaxed font-medium">
                    إذا تم تحديد هذا الخيار، سيتم اعتبار مصاريف شحن الطلب الأول كإيراد للمتجر لكي يعوض تكلفة شحن شركة التوصيل للطلب الأصلي. إذا تم إلغاء التحديد، سيتحمل المتجر خسارة شحن الطلب الأول كاملةً.
                  </span>
                </div>
              </label>
            </div>

            {/* If there are items from original order to select from */}
            {orderData.originalOrderItems && orderData.originalOrderItems.length > 0 && (
              <div className="mt-4 pt-4 border-t border-purple-200 dark:border-purple-900/60 space-y-3">
                <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                  🎯 اختر المنتج/المنتجات المرتجعة من الطلب الأصلي لخصم قيمتها تلقائياً:
                </label>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {orderData.originalOrderItems.map((item: any, idx: number) => {
                    const isSelected = orderData.exchangedItems?.[idx]?.selected ?? false;
                    const exchangeQty = orderData.exchangedItems?.[idx]?.quantity ?? item.quantity;
                    return (
                      <div 
                        key={idx} 
                        className={`p-3.5 rounded-2xl border-2 flex items-center justify-between gap-3 transition-all ${
                          isSelected 
                            ? "bg-purple-100/50 dark:bg-purple-950/40 border-purple-400 dark:border-purple-700 shadow-xs" 
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              const newExchanged = [...(orderData.exchangedItems || [])];
                              if (!newExchanged[idx]) {
                                newExchanged[idx] = { ...item, selected: e.target.checked, quantity: item.quantity };
                              } else {
                                newExchanged[idx].selected = e.target.checked;
                              }
                              let sumCredit = 0;
                              newExchanged.forEach((exItem) => {
                                if (exItem && exItem.selected) {
                                  sumCredit += (exItem.price || 0) * (exItem.quantity || 1);
                                }
                              });
                              handleFieldChange("exchangedItems", newExchanged);
                              handleFieldChange("creditAmount", sumCredit);
                            }}
                            className="w-5 h-5 text-purple-600 rounded cursor-pointer"
                          />
                          {item.thumbnail && (
                            <img 
                              src={item.thumbnail} 
                              alt="" 
                              className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700" 
                              referrerPolicy="no-referrer"
                            />
                          )}
                          <div>
                            <span className="text-xs font-black text-slate-800 dark:text-slate-200 block">{item.name}</span>
                            <span className="text-[11px] text-slate-400 font-mono block">سعر الوحدة: {item.price} ج.م</span>
                          </div>
                        </div>
                        
                        {/* Exchange Quantity Selector */}
                        {isSelected && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-black text-slate-500">الكمية المستبدلة:</span>
                            <select
                              value={exchangeQty}
                              onChange={(e) => {
                                const newExchanged = [...(orderData.exchangedItems || [])];
                                const qty = parseInt(e.target.value) || 1;
                                if (!newExchanged[idx]) {
                                  newExchanged[idx] = { ...item, selected: true, quantity: qty };
                                } else {
                                  newExchanged[idx].quantity = qty;
                                }
                                let sumCredit = 0;
                                newExchanged.forEach((exItem) => {
                                  if (exItem && exItem.selected) {
                                    sumCredit += (exItem.price || 0) * (exItem.quantity || 1);
                                  }
                                });
                                handleFieldChange("exchangedItems", newExchanged);
                                handleFieldChange("creditAmount", sumCredit);
                              }}
                              className="p-1.5 bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-xl text-xs font-black font-mono cursor-pointer"
                            >
                              {Array.from({ length: item.quantity }, (_, i) => i + 1).map(q => (
                                <option key={q} value={q}>{q}</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {isReturn && (
          <div className="p-6 bg-rose-50/60 dark:bg-rose-950/30 border-2 border-rose-200 dark:border-rose-800/70 rounded-[28px] space-y-4 shadow-xs">
            <h4 className="font-black text-sm text-rose-900 dark:text-rose-300 flex items-center gap-2">
              <RefreshCcw size={18} className="text-rose-600 dark:text-rose-400" />
              <span>إعدادات الإرجاع المالي والمخزني</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">قيمة المرتجع التقديرية (ج.م)</label>
                <input
                  type="number"
                  placeholder="0"
                  value={orderData.returnProductValue || ""}
                  onChange={(e) => handleFieldChange("returnProductValue", parseFloat(e.target.value) || 0)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white font-mono outline-none focus:border-rose-500"
                />
              </div>
              <div className="flex items-center gap-3 pt-6">
                <input
                  type="checkbox"
                  id="returnCashCheck"
                  checked={!!orderData.returnCashToCustomer}
                  onChange={(e) => handleFieldChange("returnCashToCustomer", e.target.checked)}
                  className="w-5 h-5 accent-rose-600 rounded cursor-pointer"
                />
                <label htmlFor="returnCashCheck" className="text-xs font-black text-slate-700 dark:text-slate-300 cursor-pointer">
                  تسليم نقدية للعميل مع المندوب
                </label>
              </div>
              {orderData.returnCashToCustomer && (
                <div className="space-y-1.5">
                  <label className="text-xs font-black text-rose-600 dark:text-rose-400 block">المبلغ المطلوب رده للعميل (ج.م)</label>
                  <input
                    type="number"
                    placeholder="0"
                    value={orderData.cashToReturnAmount || ""}
                    onChange={(e) => handleFieldChange("cashToReturnAmount", parseFloat(e.target.value) || 0)}
                    className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-700 rounded-2xl text-xs font-black text-rose-600 dark:text-rose-400 font-mono outline-none focus:border-rose-500"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {isMaintenance && (
          <div className="p-6 bg-sky-50/60 dark:bg-sky-950/30 border-2 border-sky-200 dark:border-sky-800/70 rounded-[28px] space-y-4 shadow-xs">
            <h4 className="font-black text-sm text-sky-900 dark:text-sky-300 flex items-center gap-2">
              <Wand2 size={18} className="text-sky-600 dark:text-sky-400" />
              <span>بيانات الصيانة وتكاليف الإصلاح والتأمين</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">تكلفة الصيانة وقطع الغيار (ج.م)</label>
                <input
                  type="number"
                  placeholder="0"
                  value={orderData.maintenanceCost || ""}
                  onChange={(e) => handleFieldChange("maintenanceCost", parseFloat(e.target.value) || 0)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white font-mono outline-none focus:border-sky-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">قيمة الجهاز التقديرية (للتأمين)</label>
                <input
                  type="number"
                  placeholder="0"
                  value={orderData.maintenanceItemValue || ""}
                  onChange={(e) => handleFieldChange("maintenanceItemValue", parseFloat(e.target.value) || 0)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white font-mono outline-none focus:border-sky-500"
                />
              </div>
              {orderData.shipmentType === "maintenance_pickup" && (
                <div className="flex items-center gap-3 pt-6">
                  <input
                    type="checkbox"
                    id="deferCheck"
                    checked={!!orderData.deferPaymentToReturn}
                    onChange={(e) => handleFieldChange("deferPaymentToReturn", e.target.checked)}
                    className="w-5 h-5 accent-sky-600 rounded cursor-pointer"
                  >
                  </input>
                  <label htmlFor="deferCheck" className="text-xs font-black text-slate-700 dark:text-slate-300 cursor-pointer">
                    تأجيل التحصيل لمرحلة التسليم بعد الصيانة
                  </label>
                </div>
              )}
            </div>
          </div>
        )}

        {orderData.shipmentType === "cash_collection" && (
          <div className="p-6 bg-emerald-50/70 dark:bg-emerald-950/30 border-2 border-emerald-200 dark:border-emerald-800/70 rounded-[28px] space-y-4 shadow-xs">
            <h4 className="font-black text-sm text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
              <DollarSign size={18} className="text-emerald-600 dark:text-emerald-400" />
              <span>تفاصيل بوليصة التحصيل النقدي من العميل (Cash Collection - Type 15)</span>
            </h4>
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
              في هذا النوع يتوجه مندوب شركة الشحن لتحصيل مبلغ مالي نقدي من العميل مباشرة بدون تسليم طرد منتجات.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">
                  المبلغ المطلوب تحصيله من العميل (ج.م) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder="مثال: 500"
                  value={orderData.cashCollectionAmount ?? orderData.customShipmentPrice ?? ""}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value) || 0;
                    handleFieldChange("cashCollectionAmount", val);
                    handleFieldChange("customShipmentPrice", val);
                    handleFieldChange("productPrice", val);
                  }}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-emerald-300 dark:border-emerald-700 rounded-2xl text-xs font-black text-emerald-700 dark:text-emerald-300 font-mono outline-none focus:border-emerald-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">
                  سبب التحصيل / البيان على البوليصة
                </label>
                <input
                  type="text"
                  placeholder="مثال: تحصيل دفعة متبقية / فرق حساب طلب سابق..."
                  value={orderData.cashCollectionReason || orderData.shipmentDescription || ""}
                  onChange={(e) => {
                    handleFieldChange("cashCollectionReason", e.target.value);
                    handleFieldChange("shipmentDescription", e.target.value);
                  }}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>
        )}

        {isSelectedCarrierBosta && (
          <div className="p-6 bg-amber-50/50 dark:bg-amber-950/20 border-2 border-amber-200/80 dark:border-amber-800/60 rounded-[28px] space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-black text-sm text-amber-900 dark:text-amber-300 flex items-center gap-2">
                <Package size={18} className="text-amber-600 dark:text-amber-400" />
                <span>مواصفات الشحنة المتقدمة وتعدد الطرود في بوسطة (Bosta Specs & Multi-Parcels)</span>
              </h4>
              <span className="px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px] font-black">
                ربط مباشر مع Bosta API v2
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">
                  نوع الشحنة في بوسطة (Package Type)
                </label>
                <select
                  value={orderData.bostaPackageType || settings?.bostaConfig?.defaultPackageType || "Parcel"}
                  onChange={(e) => handleFieldChange("bostaPackageType", e.target.value)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="Parcel">Parcel — طرد قياسي</option>
                  <option value="Document">Document — مستندات / أوراق</option>
                  <option value="Light Bulky">Light Bulky — شحنة كبيرة خفيفة</option>
                  <option value="Heavy Bulky">Heavy Bulky — شحنة ضخمة / ثقيلة</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">
                  حجم الطرد (Package Size)
                </label>
                <select
                  value={orderData.bostaPackageSize || settings?.bostaConfig?.defaultPackageSize || "SMALL"}
                  onChange={(e) => handleFieldChange("bostaPackageSize", e.target.value)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="SMALL">SMALL — صغير</option>
                  <option value="MEDIUM">MEDIUM — متوسط</option>
                  <option value="LARGE">LARGE — كبير</option>
                  <option value="Light Bulky">Light Bulky — حجم كبير خفيف</option>
                  <option value="Heavy Bulky">Heavy Bulky — حجم ضخم ثقيل</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block">
                  عدد الطرود / الكراتين لنفس البوليصة (Multi-Parcels)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={orderData.bostaParcelsCount ?? 1}
                  onChange={(e) => handleFieldChange("bostaParcelsCount", Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-black text-slate-800 dark:text-white font-mono outline-none focus:border-amber-500"
                />
              </div>
            </div>
            {(isExchange || isReturn) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-amber-200/70 dark:border-amber-800/50">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="text-xs font-black text-amber-900 dark:text-amber-300 block">
                    وصف الطرد المرتجع المطلوب استلامه من العميل (Bosta returnSpecs)
                  </label>
                  <input
                    type="text"
                    placeholder="اكتب وصف المنتج الذي سيسلمه العميل للمندوب للتأكد منه..."
                    value={orderData.bostaReturnDescription || ""}
                    onChange={(e) => handleFieldChange("bostaReturnDescription", e.target.value)}
                    className="w-full p-3 bg-white dark:bg-slate-900 border-2 border-amber-200 dark:border-amber-800 rounded-2xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-black text-amber-900 dark:text-amber-300 block">
                    عدد القطع المرتجعة من العميل
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={orderData.bostaReturnItemsCount ?? 1}
                    onChange={(e) => handleFieldChange("bostaReturnItemsCount", Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full p-3 bg-white dark:bg-slate-900 border-2 border-amber-200 dark:border-amber-800 rounded-2xl text-xs font-black text-slate-800 dark:text-white font-mono outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  // Render Step 2: Products & Warehouses
  const renderStep2_ProductsAndFulfillment = () => {
    const rawProductsList = getArray(settings.products);
    const selectedMerchantId = (orderData.merchantId && orderData.merchantId !== "pending") ? orderData.merchantId : null;
    const selectedMerchantObj = selectedMerchantId ? merchantsList.find(m => m.id === selectedMerchantId) : null;
    const selectedMerchantName = selectedMerchantObj?.name || orderData.merchantName || "";

    const productsList = (selectedMerchantId && !showAllProductsWithMerchant)
      ? getProductsForMerchant(rawProductsList, selectedMerchantId)
      : rawProductsList;

    const selectedProductForBar = productsList.find(p => p.id === selectedProductIdToAdd) || productsList[0];
    const availableVariants = selectedProductForBar?.variants || [];

    return (
      <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
        {/* Agency Fulfillment & Merchant Settings */}
        <div className="bg-gradient-to-br from-emerald-600/5 via-teal-600/5 to-transparent backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border-2 border-emerald-500/20 dark:border-emerald-500/10 shadow-md space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-emerald-500/25">
                <Users size={22} />
              </div>
              <div>
                <h2 className="text-xl font-black text-slate-900 dark:text-white">تشغيل الوكالة والموكلين (اختياري)</h2>
                <p className="text-xs text-slate-500 font-medium mt-0.5">تفعيل هذا الخيار للأوردرات التي تتم لحساب عملاء الوكالة (دروب شيبينغ)</p>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={!!orderData.merchantId}
                onChange={(e) => {
                  if (!e.target.checked) {
                    handleFieldChange("merchantId", undefined);
                    handleFieldChange("merchantName", undefined);
                    handleFieldChange("serviceFeePerOrder", undefined);
                  } else {
                    handleFieldChange("merchantId", "pending"); // Triggering the UI to show selection
                    handleFieldChange("serviceFeePerOrder", 10);
                  }
                }}
                className="sr-only peer"
              />
              <div className="w-14 h-7 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all dark:border-slate-600 peer-checked:bg-emerald-600"></div>
            </label>
          </div>

          {orderData.merchantId && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-emerald-500/10 animate-in slide-in-from-top-2 duration-300">
              <div className="col-span-full space-y-2">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300">اختر صاحب البضاعة / الموكل *</label>
                <select
                  value={orderData.merchantId === "pending" ? "" : orderData.merchantId}
                  onChange={(e) => {
                    const mId = e.target.value;
                    const merchant = merchantsList.find(m => m.id === mId);
                    const supplier = settings.suppliers?.find(s => s.id === mId);
                    
                    handleFieldChange("merchantId", mId);
                    handleFieldChange("merchantName", merchant?.name);
                    
                    // Auto-fill Brand, Sender names, and matching Bosta Pickup Location
                    if (merchant?.name) {
                      handleFieldChange("merchantBrandName", merchant.name);
                      handleFieldChange("subSenderName", merchant.name);
                      const matchedBrand = resolveBostaBrandMatch(merchant.name, availableBostaBrands);
                      const matchedLocId = matchedBrand?.returnLocationId || resolveBostaLocationIdForBrand(merchant.name, availableBostaLocations);
                      if (matchedBrand?._id) {
                        handleFieldChange("bostaBrandId", matchedBrand._id);
                      }
                      if (matchedLocId) {
                        handleFieldChange("bostaBusinessLocationId", matchedLocId);
                        handleFieldChange("bostaReturnLocationId", matchedBrand?.returnLocationId || matchedLocId);
                      }
                    }

                    // Auto-fill and Lock logic based on Merchant's Manager Plan
                    const activeMgr = supplier?.managerPlan;
                    const hasActivePlan = activeMgr && activeMgr.planId && activeMgr.planId !== 'none' && activeMgr.status === 'active';
                    
                    if (hasActivePlan) {
                      // Lock to fixed fee if on a manager plan (standard for agency fulfillment)
                      handleFieldChange("merchantSettlementMode", "fixed_fee");
                      
                      const isMonthlyOrPrepaid = activeMgr.planId === 'monthly_1000' || activeMgr.planId === 'monthly_700' || Boolean(activeMgr.customPrepaidQuota);
                      
                      if (isMonthlyOrPrepaid) {
                        // مشمول ضمن باقة الاشتراك الشهري أو الكوتة - 0 ج.م عمولة تشغيل إضافية
                        handleFieldChange("serviceFeePerOrder", 0);
                      } else {
                        // باقة بالطلب - يتم أخذ السعر المتفق عليه للباقة فقط دون فرض عمولة إضافية
                        const planFee = Number(activeMgr.customOrderFee ?? activeMgr.orderFee ?? (activeMgr.planId === 'per_order_20' ? 20 : 0));
                        handleFieldChange("serviceFeePerOrder", planFee);
                      }
                    } else if (orderData.serviceFeePerOrder === undefined) {
                      handleFieldChange("serviceFeePerOrder", 10);
                    }

                    // Auto-fill default marketing fee if available
                    if (supplier?.defaultMarketingFeePerOrder !== undefined) {
                      handleFieldChange("marketingFeePerOrder", supplier.defaultMarketingFeePerOrder);
                    }
                  }}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-emerald-200 dark:border-emerald-800 rounded-2xl text-xs font-bold focus:ring-4 focus:ring-emerald-500/10 outline-none transition-all cursor-pointer"
                >
                  <option value="">-- اختر من القائمة --</option>
                  {merchantsList.map(m => (
                    <option key={m.id} value={m.id}>{m.name} {m.phone ? `(${m.phone})` : ''}</option>
                  ))}
                </select>
              </div>

              {(() => {
                if (!orderData.merchantId || orderData.merchantId === "pending") return null;

                const selectedSupplier = settings.suppliers?.find(s => s.id === orderData.merchantId);
                const activeMgr = selectedSupplier?.managerPlan;
                const hasActivePlan = activeMgr && activeMgr.planId && activeMgr.planId !== 'none' && activeMgr.status === 'active';
                const isMonthlyOrPrepaid = hasActivePlan && (activeMgr.planId === 'monthly_1000' || activeMgr.planId === 'monthly_700' || Boolean(activeMgr.customPrepaidQuota));
                const currentFee = isMonthlyOrPrepaid ? 0 : (orderData.serviceFeePerOrder ?? (activeMgr ? (activeMgr.customOrderFee ?? activeMgr.orderFee ?? 20) : 10));
                const modeLabel = orderData.merchantSettlementMode === 'profit_share' 
                  ? `مشاركة أرباح (${orderData.merchantProfitSharePercent || 50}%)` 
                  : isMonthlyOrPrepaid
                  ? `باقة مشمولة (0 ج.م تشغيل إضافي — مشمول بالباقة)`
                  : `عمولة باقة الموكل (${currentFee} ج.م / أوردر — بدون تكرار)`;

                return (
                  <div className="col-span-full space-y-3 pt-2">
                    {/* Compact Smart Summary Card */}
                    <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-500/20 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl font-bold border ${
                          isMonthlyOrPrepaid 
                            ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                        }`}>
                          <CheckCircle size={13} />
                          <span>{modeLabel}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                          <Package size={13} className="text-indigo-500" />
                          <span>تكلفة البضاعة: تلقائية من المخزن</span>
                        </span>
                        {selectedSupplier?.defaultMarketingFeePerOrder ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 font-bold border border-amber-200 dark:border-amber-800">
                            <Megaphone size={13} />
                            <span>إعلانات: {selectedSupplier.defaultMarketingFeePerOrder} ج.م</span>
                          </span>
                        ) : null}
                      </div>

                      {/* Expand/Collapse Button for Advanced Overrides */}
                      <button
                        type="button"
                        onClick={() => setShowMerchantCustomOverrides(prev => !prev)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold transition-all flex items-center gap-1.5 cursor-pointer text-[11px]"
                      >
                        <Settings2 size={13} className="text-emerald-500" />
                        <span>{showMerchantCustomOverrides ? 'إخفاء الخيارات المتقدمة' : 'خيارات متقدمة للأوردر (اختياري)'}</span>
                      </button>
                    </div>

                    {/* Expandable Advanced Overrides (Only shown if toggled) */}
                    {showMerchantCustomOverrides && (
                      <div className="p-4 sm:p-5 rounded-2xl border-2 border-dashed border-emerald-500/30 bg-emerald-50/20 dark:bg-slate-900/40 space-y-4 animate-in fade-in slide-in-from-top-1 duration-200">
                        <div className="flex items-center justify-between pb-2 border-b border-emerald-500/10">
                          <span className="font-black text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                            <Settings2 size={14} className="text-emerald-600" />
                            <span>تعديل يدوي استثنائي لعمولة وتكلفة هذا الأوردر</span>
                          </span>
                          <span className="text-[10px] text-slate-400 font-bold">اتركها فارغة للاعتماد على قيم الموكل الافتراضية</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {/* 1. Accounting Mode */}
                          {!hasActivePlan && (
                            <div className="col-span-full space-y-2">
                              <label className="text-xs font-black text-slate-700 dark:text-slate-300">نظام المحاسبة الاستثنائي</label>
                              <div className="flex gap-3">
                                <button
                                  type="button"
                                  onClick={() => handleFieldChange("merchantSettlementMode", "fixed_fee")}
                                  className={`flex-1 py-2 px-3 rounded-xl border font-bold text-xs cursor-pointer ${
                                    (orderData.merchantSettlementMode || 'fixed_fee') === 'fixed_fee'
                                      ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                                      : "bg-white dark:bg-slate-800 text-slate-600 border-slate-200 dark:border-slate-700"
                                  }`}
                                >
                                  عمولة ثابتة
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleFieldChange("merchantSettlementMode", "profit_share")}
                                  className={`flex-1 py-2 px-3 rounded-xl border font-bold text-xs cursor-pointer ${
                                    orderData.merchantSettlementMode === 'profit_share'
                                      ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                                      : "bg-white dark:bg-slate-800 text-slate-600 border-slate-200 dark:border-slate-700"
                                  }`}
                                >
                                  مشاركة أرباح
                                </button>
                              </div>
                            </div>
                          )}

                          {/* 2. Fee / Share */}
                          {(orderData.merchantSettlementMode || 'fixed_fee') === 'fixed_fee' ? (
                            <div className="space-y-1.5">
                              <div className="flex justify-between items-center">
                                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">عمولة الأوردر (ج.م)</label>
                                {hasActivePlan && (
                                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                                    {isMonthlyOrPrepaid ? 'مشمول بالباقة (0 ج.م إضافي)' : 'محدد آلياً وفق باقة الموكل'}
                                  </span>
                                )}
                              </div>
                              <input
                                type="number"
                                disabled={hasActivePlan}
                                value={orderData.serviceFeePerOrder !== undefined ? orderData.serviceFeePerOrder : currentFee}
                                onChange={(e) => handleFieldChange("serviceFeePerOrder", parseFloat(e.target.value) || 0)}
                                className={`w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-center ${
                                  hasActivePlan ? 'opacity-70 bg-slate-50 dark:bg-slate-800/60 cursor-not-allowed' : ''
                                }`}
                              />
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">نسبة الموكل من الربح (%)</label>
                              <input
                                type="number"
                                value={orderData.merchantProfitSharePercent || 50}
                                onChange={(e) => handleFieldChange("merchantProfitSharePercent", parseFloat(e.target.value) || 0)}
                                className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-center"
                              />
                            </div>
                          )}

                          {/* 3. Manual Goods Cost Override */}
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">تعديل تكلفة البضاعة يدوياً (اختياري)</label>
                            <input
                              type="number"
                              value={orderData.merchantItemCost || ''}
                              onChange={(e) => handleFieldChange("merchantItemCost", parseFloat(e.target.value) || 0)}
                              placeholder="تلقائي من أصناف السلة"
                              className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-center"
                            />
                          </div>

                          {/* 4. Marketing Fee Override */}
                          <div className="space-y-1.5 col-span-full">
                            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">مصاريف إعلانات خاصة بهذا الأوردر (ج.م)</label>
                            <input
                              type="number"
                              disabled={hasActivePlan}
                              value={orderData.marketingFeePerOrder || ''}
                              onChange={(e) => handleFieldChange("marketingFeePerOrder", parseFloat(e.target.value) || 0)}
                              placeholder="0 ج.م"
                              className={`w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-center ${
                                hasActivePlan ? 'opacity-60 bg-slate-50 cursor-not-allowed' : ''
                              }`}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Compact Active Warehouse Strip & Smart Stock-Switch Helper */}
        {(() => {
          const warehousesList = getArray(settings.warehouses);
          const activeWh = warehousesList.find((w: any) => w.id === orderData.warehouseId);
          return (
            <div className="space-y-2.5">
              <div className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl px-5 py-3.5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                    <Building size={15} />
                  </span>
                  <span className="font-bold text-slate-500 dark:text-slate-400">مستودع الصرف النشط:</span>
                  <span className="font-black text-slate-900 dark:text-white">
                    {activeWh ? activeWh.name : "غير محدد"}
                  </span>
                  {orderData.merchantBrandName && (
                    <span className="text-[11px] font-bold text-slate-400">
                      • البراند: <strong className="text-emerald-700 dark:text-emerald-400">{orderData.merchantBrandName}</strong>
                    </span>
                  )}
                </div>

                {warehousesList.length > 1 && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-500 shrink-0">تغيير سريع:</span>
                    <select
                      value={orderData.warehouseId || ""}
                      onChange={(e) => applyWarehouseSelection(e.target.value, true)}
                      className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-black text-slate-800 dark:text-white outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      {warehousesList.map((w: any) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {alternativeStockWarehouse && (
                <div className="px-4 py-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                    <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                    <span>
                      بعض الأصناف غير متوفرة بالرصيد الكافي في «{activeWh?.name || "المستودع الحالي"}»، لكنها متوفرة في «{alternativeStockWarehouse.name}».
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyWarehouseSelection(alternativeStockWarehouse.id, true)}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-[11px] shrink-0 transition-all cursor-pointer self-start sm:self-auto"
                  >
                    تحويل الصرف لـ {alternativeStockWarehouse.name}
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* Modern Visual Product Catalog & Picker */}
        <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-md space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-emerald-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-emerald-500/25">
                <Sparkles size={22} />
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                  كتالوج المنتجات والمخزون
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  ابحث أو تصفح المنتجات واضغط لإدراج الصنف أو المتغير المطلوب في سلة الفاتورة مباشرة
                </p>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative w-full md:w-80">
              <Search size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="🔍 بحث بالاسم، الكود SKU، أو المتغير..."
                value={productSearchQuery}
                onChange={(e) => setProductSearchQuery(e.target.value)}
                className="w-full pr-11 pl-10 py-3.5 bg-slate-50/90 dark:bg-slate-800/90 border-2 border-slate-200 dark:border-slate-700/80 rounded-2xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-inner"
              />
              {productSearchQuery && (
                <button
                  type="button"
                  onClick={() => setProductSearchQuery("")}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg cursor-pointer"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>

          {selectedMerchantId && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 sm:px-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs font-bold text-emerald-900 dark:text-emerald-200">
              <div className="flex items-center gap-2">
                <Package size={15} className="text-emerald-600 shrink-0" />
                <span>
                  {showAllProductsWithMerchant
                    ? `عرض كافة منتجات المستودع (${rawProductsList.length} صنف) — الموكل المختار: ${selectedMerchantName}`
                    : `عرض بضاعة الموكل: ${selectedMerchantName} (${productsList.length} صنف مسجل)`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAllProductsWithMerchant(prev => !prev)}
                className="text-[11px] underline hover:text-emerald-700 dark:hover:text-emerald-300 font-black cursor-pointer self-start sm:self-auto"
              >
                {showAllProductsWithMerchant ? "تصفية لأصناف هذا الموكل فقط ↩️" : "عرض كل أصناف المخزن 🌐"}
              </button>
            </div>
          )}

          {/* Quick Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setProductFilterTab("all")}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  productFilterTab === "all"
                    ? "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/25 scale-[1.02]"
                    : "bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <Package size={14} />
                <span>الكل ({productsList.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setProductFilterTab("in_stock")}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  productFilterTab === "in_stock"
                    ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/25 scale-[1.02]"
                    : "bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <CheckCircle size={14} />
                <span>متوفر بالمخزون</span>
              </button>
              <button
                type="button"
                onClick={() => setProductFilterTab("variants")}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  productFilterTab === "variants"
                    ? "bg-teal-600 text-white shadow-lg shadow-teal-500/25 scale-[1.02]"
                    : "bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <Layers size={14} />
                <span>منتجات بمتغيرات</span>
              </button>
              <button
                type="button"
                onClick={() => setProductFilterTab("low_stock")}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  productFilterTab === "low_stock"
                    ? "bg-amber-600 text-white shadow-lg shadow-amber-500/25 scale-[1.02]"
                    : "bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <AlertTriangle size={14} />
                <span>مخزون منخفض/نفد</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAddCustomModal(true)}
              className="px-4 py-2.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white rounded-2xl text-xs font-black flex items-center gap-2 transition-all shadow-md shadow-emerald-500/20 active:scale-95 cursor-pointer"
            >
              <Plus size={15} />
              <span>+ إضافة بند أو صنف يدوي حر</span>
            </button>
          </div>

          {/* Products Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-h-[520px] overflow-y-auto pr-1">
            {(() => {
              const filtered = productsList.filter((p) => {
                const q = productSearchQuery.trim().toLowerCase();
                const matchQuery =
                  !q ||
                  p.name.toLowerCase().includes(q) ||
                  (p.sku && p.sku.toLowerCase().includes(q)) ||
                  (p.description && p.description.toLowerCase().includes(q)) ||
                  (p.variants && p.variants.some((v) => Object.values(v.options || {}).join(" ").toLowerCase().includes(q) || (v.sku && v.sku.toLowerCase().includes(q))));

                if (!matchQuery) return false;

                const whId = orderData.warehouseId;
                const stockVal = whId && p.warehouseStock && p.warehouseStock[whId] !== undefined 
                  ? p.warehouseStock[whId] 
                  : (p.stock !== undefined ? p.stock : (p.stockQuantity ?? 0));
                if (productFilterTab === "in_stock") return stockVal > 0;
                if (productFilterTab === "variants") return (p.variants && p.variants.length > 0) || p.hasVariants;
                if (productFilterTab === "low_stock") return stockVal <= 5;
                return true;
              });

              if (filtered.length === 0) {
                return (
                  <div className="col-span-full py-12 text-center bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                    <Package size={36} className="text-slate-400 mx-auto mb-2" />
                    <p className="text-sm font-black text-slate-600 dark:text-slate-400">
                      {selectedMerchantId 
                        ? `لا توجد منتجات مسجلة باسم الوكيل المختار (${selectedMerchantName || "الموكل"}) في كتالوج المستودع.`
                        : "لا توجد منتجات مطابقة للبحث أو الفلتر المختار"}
                    </p>
                    <button
                      type="button"
                      onClick={() => { setProductSearchQuery(""); setProductFilterTab("all"); }}
                      className="mt-2 text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      إعادة ضبط تصفية البحث
                    </button>
                  </div>
                );
              }

              return filtered.map((p) => {
                const whId = orderData.warehouseId;
                const stockVal = whId && p.warehouseStock && p.warehouseStock[whId] !== undefined 
                  ? p.warehouseStock[whId] 
                  : (p.stock !== undefined ? p.stock : (p.stockQuantity ?? 0));
                const isOutOfStock = stockVal <= 0;
                const isLowStock = stockVal > 0 && stockVal <= 5;
                const thumbImg = p.thumbnail || p.images?.[0] || "";
                const hasVars = p.variants && p.variants.length > 0;

                return (
                  <div
                    key={p.id}
                    className="flex flex-col justify-between p-4 sm:p-5 rounded-[24px] bg-slate-50/90 dark:bg-slate-800/60 border-2 border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-400 dark:hover:border-indigo-500 transition-all shadow-xs hover:shadow-md group"
                  >
                    <div>
                      {/* Top Header: Image + Title + Price */}
                      <div className="flex items-start gap-3.5 mb-3.5">
                        <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 shadow-xs relative">
                          {thumbImg ? (
                            <img src={thumbImg} alt={p.name} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300" />
                          ) : (
                            <div className="w-full h-full bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-400">
                              <Package size={26} />
                            </div>
                          )}
                          {isOutOfStock && (
                            <div className="absolute inset-0 bg-rose-950/80 backdrop-blur-[2px] flex items-center justify-center text-[10px] font-black text-white text-center p-1">
                              نفد المخزون
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-black text-xs sm:text-sm text-slate-800 dark:text-white truncate" title={p.name}>
                            {p.name}
                          </h4>
                          {p.sku && (
                            <span className="text-[10px] text-slate-400 font-mono block truncate mt-0.5">
                              #{p.sku}
                            </span>
                          )}
                          <div className="mt-1 flex items-center justify-between">
                            <span className="text-xs font-black font-mono text-indigo-600 dark:text-indigo-400">
                              {(p.price ?? 0).toLocaleString("ar-EG")} ج.م
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Stock Badge */}
                      <div className="mb-3.5 flex items-center justify-between text-[11px]">
                        <span className="text-slate-500 font-bold">المخزون المتاح:</span>
                        {isOutOfStock ? (
                          <span className="px-2.5 py-1 rounded-xl bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-black text-[10px] flex items-center gap-1 border border-rose-200 dark:border-rose-800 shadow-2xs">
                            <AlertTriangle size={11} /> نفد بالمخزن (0)
                          </span>
                        ) : isLowStock ? (
                          <span className="px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-black text-[10px] flex items-center gap-1 border border-amber-200 dark:border-amber-800 shadow-2xs">
                            <AlertCircle size={11} /> متبقي {stockVal} فقط
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 font-black text-[10px] flex items-center gap-1 border border-emerald-200 dark:border-emerald-800 shadow-2xs">
                            <CheckCircle size={11} /> متاح: {stockVal}
                          </span>
                        )}
                      </div>

                      {/* Variants Section if available */}
                      {hasVars && (
                        <div className="mb-3.5 space-y-2 pt-2.5 border-t border-slate-200/80 dark:border-slate-700/80">
                          <span className="text-[10px] font-black text-slate-500 block">اختر من المتغيرات:</span>
                          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                            {p.variants.map((v) => {
                              const whId = orderData.warehouseId;
                              const varStock = whId && v.warehouseStock && v.warehouseStock[whId] !== undefined 
                                ? v.warehouseStock[whId] 
                                : (v.stock !== undefined ? v.stock : (v.stockQuantity ?? 0));
                              const varTitle = Object.values(v.options || {}).join("/") || v.sku || "متغير";
                              const badgeId = `${p.id}-${v.id}`;
                              const isAdded = recentlyAddedId === badgeId;

                              return (
                                <button
                                  key={v.id}
                                  type="button"
                                  onClick={() => handleQuickAddProduct(p, v)}
                                  className={`px-2.5 py-1.5 rounded-xl text-[10px] font-black transition-all flex items-center gap-1 border-2 cursor-pointer active:scale-95 ${
                                    isAdded
                                      ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                                      : varStock <= 0
                                      ? "bg-slate-200 dark:bg-slate-800 text-slate-400 border-slate-300 dark:border-slate-700 opacity-60 hover:opacity-100"
                                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-400 shadow-2xs"
                                  }`}
                                  title={`إضافة ${varTitle} - السعر: ${v.price || p.price} ج.م [متاح: ${varStock}]`}
                                >
                                  <span>{isAdded ? "✓ تم الإضافة" : varTitle}</span>
                                  <span className="opacity-70">({v.price || p.price}ج)</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Direct Add Button for Simple Product */}
                    {!hasVars && (
                      <button
                        type="button"
                        onClick={() => handleQuickAddProduct(p)}
                        className={`w-full py-3 rounded-2xl font-black text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md active:scale-95 ${
                          recentlyAddedId === p.id
                            ? "bg-emerald-600 text-white shadow-emerald-500/25"
                            : isOutOfStock
                            ? "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700"
                            : "bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-emerald-500/25"
                        }`}
                      >
                        {recentlyAddedId === p.id ? (
                          <>
                            <CheckCircle size={15} />
                            <span>تم الإضافة للسلة ✓</span>
                          </>
                        ) : (
                          <>
                            <Plus size={15} />
                            <span>{isOutOfStock ? "إضافة للأوردر (مخزون 0)" : "إضافة إلى السلة"}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        </div>

        {/* Basket Items List */}
        <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-md space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-purple-500/25">
                <ShoppingBag size={22} />
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-900 dark:text-white">سلة الطلب والمخزون المدرج ({getArray(orderData.items).length} أصناف)</h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">تعديل الكميات، أسعار البيع، أو الخصومات الخاصة على كل صنف ومتابعة هامش الربح</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAddCustomModal(true)}
              className="px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-2xl text-xs font-black flex items-center gap-2 transition-all border border-indigo-200 dark:border-indigo-800 shadow-xs cursor-pointer active:scale-95"
            >
              <Plus size={15} />
              <span>إضافة صنف حر / مخصص</span>
            </button>
          </div>

          {getArray(orderData.items).length === 0 ? (
            <div className="py-14 border-2 border-dashed border-indigo-200/80 dark:border-indigo-900/60 rounded-[28px] flex flex-col items-center justify-center text-center space-y-3.5 bg-gradient-to-b from-indigo-50/30 to-slate-50/50 dark:from-indigo-950/10 dark:to-slate-900/20">
              <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-500 border border-indigo-100 dark:border-indigo-900/50 flex items-center justify-center shadow-xs">
                <ShoppingBag size={32} />
              </div>
              <p className="text-sm font-black text-slate-800 dark:text-slate-200">سلة المنتجات فارغة حالياً</p>
              <p className="text-xs text-slate-500 max-w-sm font-medium">استخدم كتالوج المنتجات أعلاه للبحث والإضافة السريعة بضغطة زر واحدة</p>
            </div>
          ) : (
            <div className="space-y-4">
              {getArray(orderData.items).map((item, index) => {
                const itemPrice = Number(item.price || 0);
                const itemQty = Number(item.quantity || 1);
                const itemDiscountVal = Number(item.discountValue || 0);
                const itemDiscount = item.discountType === "percentage"
                  ? itemPrice * itemQty * (itemDiscountVal / 100)
                  : itemDiscountVal * itemQty;
                const itemTotal = (itemPrice * itemQty) - itemDiscount;
                 const itemCost = Number(item.cost || 0);
                const itemProfit = itemTotal - (itemCost * itemQty);
                const isExt = (item as any).isExternal || item.productId?.startsWith("external-") || item.productId?.startsWith("custom-");
                const catalogProduct = getArray(settings.products).find(p => p.id === item.productId || p.name === item.name);
                const availableProductImages = Array.from(
                  new Set([
                    item.thumbnail,
                    ...(Array.isArray(item.images) ? item.images : []),
                    catalogProduct?.thumbnail,
                    ...(Array.isArray(catalogProduct?.images) ? catalogProduct.images : []),
                  ].filter(Boolean))
                ) as string[];
                const selectedShippingImages = (() => {
                  if (Array.isArray(item.shippingImages) && item.shippingImages.length > 0) {
                    const valid = item.shippingImages.filter(u => availableProductImages.includes(u));
                    if (valid.length > 0) return valid;
                  }
                  if (Array.isArray(catalogProduct?.shippingImages) && catalogProduct.shippingImages.length > 0) {
                    const valid = catalogProduct.shippingImages.filter(u => availableProductImages.includes(u));
                    if (valid.length > 0) return valid;
                  }
                  return availableProductImages.slice(0, 1);
                })();
                const toggleItemShippingImage = (imgUrl: string) => {
                  const isCurrentlySelected = selectedShippingImages.includes(imgUrl);
                  let nextSelected: string[];
                  if (isCurrentlySelected) {
                    if (selectedShippingImages.length <= 1) {
                      nextSelected = [imgUrl];
                    } else {
                      nextSelected = selectedShippingImages.filter(u => u !== imgUrl);
                    }
                  } else {
                    nextSelected = [...selectedShippingImages, imgUrl].slice(0, 10);
                  }
                  const updatedItems = [...getArray(orderData.items)];
                  updatedItems[index] = {
                    ...updatedItems[index],
                    shippingImages: nextSelected,
                    images: availableProductImages,
                    thumbnail: nextSelected[0] || updatedItems[index].thumbnail,
                  };
                  handleFieldChange("items", updatedItems);
                };

                return (
                  <div
                    key={index}
                    className="p-5 sm:p-6 rounded-[28px] bg-slate-50/90 dark:bg-slate-800/60 border-2 border-slate-200/80 dark:border-slate-700/80 flex flex-col gap-4 transition-all hover:border-indigo-400 dark:hover:border-indigo-500 shadow-xs hover:shadow-md"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                    {/* Item title & Variant */}
                    <div className="flex items-center gap-4 flex-1 min-w-0">
                      <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 shadow-xs relative">
                        {(selectedShippingImages[0] || item.thumbnail) ? (
                          <img src={selectedShippingImages[0] || item.thumbnail} alt={item.name} className="w-full h-full object-cover" />
                        ) : (
                          <Package size={26} className={isExt ? "text-amber-500" : "text-slate-400"} />
                        )}
                        {selectedShippingImages.length > 0 && (
                          <span className="absolute bottom-0.5 right-0.5 px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[8px] font-black shadow">
                            🚚 {selectedShippingImages.length}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="font-black text-sm text-slate-800 dark:text-white truncate">{item.name}</h4>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {isExt && (
                            <span className="inline-block px-2.5 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 rounded-lg text-[10px] font-black border border-amber-200 dark:border-amber-800">
                              📦 دروب شيبنج / صنف خارجي (بدون مخزون)
                            </span>
                          )}
                          {item.variantDescription && (
                            <span className="inline-block px-2.5 py-0.5 bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 rounded-lg text-[10px] font-black border border-indigo-200 dark:border-indigo-800">
                              {item.variantDescription}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1.5 font-mono flex items-center gap-2 font-medium">
                          <span>الوزن: {item.weight || 0} كجم</span>
                          <span>|</span>
                          <span className={itemProfit >= 0 ? "text-emerald-600 dark:text-emerald-400 font-black" : "text-rose-600 font-black"}>
                            مكسب الصنف: {Math.round(itemProfit).toLocaleString("ar-EG")} ج.م
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Quantity & Price Controls */}
                    <div className="flex flex-wrap items-center gap-3 sm:gap-4 shrink-0">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 block text-center">الكمية</label>
                        <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl p-1 shadow-xs">
                          <button
                            type="button"
                            onClick={() => handleItemChange(index, "quantity", Math.max(1, itemQty - 1))}
                            className="w-8 h-8 bg-slate-100 dark:bg-slate-800 rounded-xl font-black text-xs flex items-center justify-center hover:bg-slate-200 cursor-pointer active:scale-95"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={itemQty}
                            onChange={(e) => handleItemChange(index, "quantity", Math.max(1, parseInt(e.target.value) || 1))}
                            className="w-10 text-center text-xs font-black bg-transparent outline-none font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => handleItemChange(index, "quantity", itemQty + 1)}
                            className="w-8 h-8 bg-slate-100 dark:bg-slate-800 rounded-xl font-black text-xs flex items-center justify-center hover:bg-slate-200 cursor-pointer active:scale-95"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5 w-24">
                        <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 block text-center">سعر البيع (ج.م)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={itemPrice}
                          onChange={(e) => handleItemChange(index, "price", parseFloat(e.target.value) || 0)}
                          className="w-full p-2.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-center font-mono outline-none focus:border-indigo-500 shadow-xs"
                        />
                      </div>

                      <div className="space-y-1.5 w-24">
                        <label className="text-[10px] font-black text-amber-600 dark:text-amber-400 block text-center">التكلفة (ج.م)</label>
                        <input
                          type="number"
                          step="0.5"
                          placeholder="0"
                          value={item.cost !== undefined && item.cost !== null ? item.cost : ""}
                          onChange={(e) => handleItemChange(index, "cost", parseFloat(e.target.value) || 0)}
                          className="w-full p-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-2 border-amber-200 dark:border-amber-800 rounded-2xl text-xs font-bold text-center font-mono outline-none focus:border-amber-500 text-amber-900 dark:text-amber-200 shadow-xs"
                        />
                      </div>

                      <div className="space-y-1.5 w-28">
                        <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 block text-center">خصم الصنف</label>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.5"
                            placeholder="0"
                            value={item.discountValue || ""}
                            onChange={(e) => handleItemChange(index, "discountValue", parseFloat(e.target.value) || 0)}
                            className="w-16 p-2.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-center font-mono outline-none shadow-xs"
                          />
                          <select
                            value={item.discountType || "amount"}
                            onChange={(e) => handleItemChange(index, "discountType", e.target.value)}
                            className="p-2 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-[10px] font-bold outline-none cursor-pointer shadow-xs"
                          >
                            <option value="amount">ج.م</option>
                            <option value="percentage">%</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1.5 text-center min-w-[84px]">
                        <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 block">الإجمالي</label>
                        <span className="font-mono font-black text-sm text-indigo-600 dark:text-indigo-400 block pt-2">
                          {Math.round(itemTotal).toLocaleString("ar-EG")} ج.م
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        title="حذف الصنف"
                        className="w-10 h-10 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center transition-all cursor-pointer self-center mt-4 sm:mt-0 active:scale-90 border-2 border-rose-200 dark:border-rose-800 shadow-xs"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    </div>

                    {/* Shipping Carrier Images Selector Strip for this Product */}
                    {availableProductImages.length > 0 && (
                      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          <Truck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>صور المنتج المرسلة لشركة الشحن للمعاينة:</span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-black border border-emerald-300 dark:border-emerald-800">
                            محدد {selectedShippingImages.length} من {availableProductImages.length}
                          </span>
                          {availableProductImages.length > 1 && (
                            <span className="text-[10px] text-slate-400 font-medium hidden md:inline">
                              (اضغط على أي صورة لتحديدها أو تبديلها في هذا الطلب)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {availableProductImages.map((imgUrl, imgIdx) => {
                            const isSelected = selectedShippingImages.includes(imgUrl);
                            return (
                              <button
                                key={`${imgUrl}-${imgIdx}`}
                                type="button"
                                onClick={() => toggleItemShippingImage(imgUrl)}
                                title={isSelected ? "محددة لإرسالها لشركة الشحن (اضغط لإلغاء التحديد)" : "اضغط لإرسال هذه الصورة لشركة الشحن"}
                                className={`relative w-11 h-11 rounded-xl overflow-hidden border-2 transition-all cursor-pointer shrink-0 ${
                                  isSelected
                                    ? "border-emerald-500 ring-2 ring-emerald-500/30 scale-105 shadow-sm"
                                    : "border-slate-200 dark:border-slate-700 opacity-55 hover:opacity-100"
                                }`}
                              >
                                <img src={imgUrl} alt={`صورة ${imgIdx + 1}`} className="w-full h-full object-cover" />
                                <span
                                  className={`absolute top-0.5 right-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black shadow ${
                                    isSelected ? "bg-emerald-600 text-white" : "bg-black/60 text-white"
                                  }`}
                                >
                                  {isSelected ? "✓" : imgIdx + 1}
                                </span>
                              </button>
                            );
                          })}
                          {availableProductImages.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const selectAll = selectedShippingImages.length < availableProductImages.length;
                                const nextSelected = selectAll
                                  ? availableProductImages.slice(0, 10)
                                  : availableProductImages.slice(0, 1);
                                const updatedItems = [...getArray(orderData.items)];
                                updatedItems[index] = {
                                  ...updatedItems[index],
                                  shippingImages: nextSelected,
                                  images: availableProductImages,
                                  thumbnail: nextSelected[0] || updatedItems[index].thumbnail,
                                };
                                handleFieldChange("items", updatedItems);
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black transition-colors cursor-pointer"
                            >
                              {selectedShippingImages.length < availableProductImages.length ? "تحديد كل الصور" : "صورة واحدة فقط"}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Render Step 3: Shipping & Services
  const renderStep3_ShippingAndServices = () => {
    const isCurrentCarrierApi = isApiCarrier(orderData.shippingCompany || "");
    const selectedCarrierName = settings.companyNames?.[orderData.shippingCompany || ""] || orderData.shippingCompany;

    return (
      <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-md space-y-7">
          
          {/* Top Header & Live Status Strip */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-200/80 dark:border-slate-800">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-emerald-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-emerald-500/25 shrink-0">
                3
              </div>
              <div>
                <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
                  <span>مراجعة الشحن والخدمات</span>
                  {orderData.shippingCompany && (
                    <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                      {isCurrentCarrierApi ? "⚡ API مباشر" : "🏠 محلي"}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                  راجع التكلفة والتأمين وخيارات التوصيل قبل حفظ الطلب
                </p>
              </div>
            </div>

            {/* Quick Live Shipping Indicators */}
            <div className="flex items-center gap-2 flex-wrap self-start md:self-auto">
              <div className="p-2.5 px-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/80 flex items-center gap-2 shadow-2xs">
                <Truck size={14} className="text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {orderData.shippingCompany ? selectedCarrierName : "لم تحدد شركة شحن"}
                </span>
              </div>
              <div className="p-2.5 px-3.5 bg-emerald-50 dark:bg-emerald-950/40 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-1.5 shadow-2xs">
                <DollarSign size={14} className="text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-black text-emerald-700 dark:text-emerald-300 font-mono">
                  {orderData.shippingFee !== undefined ? `${orderData.shippingFee} ج.م` : "0 ج.م"}
                </span>
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                  {orderData.isManualShippingOverride ? "(يدوي)" : "(تلقائي)"}
                </span>
              </div>
            </div>
          </div>

          {/* Section 1: Carrier summary — selection happens with customer details in step 1. */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/20 p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shadow-xs"><Truck size={18} /></div>
              <div>
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">شركة الشحن المحددة في الخطوة الأولى</p>
                <p className="text-sm font-black text-slate-900 dark:text-white">{orderData.shippingCompany ? selectedCarrierName : "لم تُحدد بعد"}</p>
              </div>
              {orderData.shippingCompany && <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">{isCurrentCarrierApi ? "ربط API" : "محلي"}</span>}
            </div>
            <button type="button" onClick={() => {
              setWizardStep(1);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }} className="px-4 py-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 text-xs font-black hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition-colors">تغيير شركة الشحن</button>
          </div>

          {/* Section 2: Financials & Smart Shipping Fee Engine + Customer Delivery Stats */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
            
            {/* Left/Middle Column (8 cols): Shipping Cost & Real-Time Estimator */}
            <div className="lg:col-span-8 p-6 bg-slate-50/90 dark:bg-slate-800/60 rounded-[28px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-700/80">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                    <DollarSign size={16} />
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white">
                      2. مصاريف الشحن والوزن (ج.م) *
                    </h4>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                      تُضاف تلقائياً لإجمالي فاتورة العميل
                    </p>
                  </div>
                </div>

                {/* Mode Switch Button */}
                <button
                  type="button"
                  disabled={effectiveSheetLocked}
                  onClick={() => handleFieldChange("isManualShippingOverride", !orderData.isManualShippingOverride)}
                  className={`text-[11px] px-3.5 py-1.5 rounded-xl font-black transition-all shadow-2xs flex items-center gap-1.5 ${
                    effectiveSheetLocked
                      ? "opacity-55 cursor-not-allowed bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
                      : orderData.isManualShippingOverride 
                        ? "cursor-pointer active:scale-95 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-700" 
                        : "cursor-pointer active:scale-95 bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                  }`}
                >
                  {orderData.isManualShippingOverride ? (
                    <>
                      <Lock size={12} className="text-amber-600" />
                      <span>سعر مخصص يدوياً (اضغط للعودة للتلقائي)</span>
                    </>
                  ) : (
                    <>
                      <Unlock size={12} className="text-emerald-600" />
                      <span>حساب تلقائي ذكي (اضغط للتعديل اليدوي)</span>
                    </>
                  )}
                </button>
              </div>

              {/* Input & Quick Chips */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-5 relative group">
                  <input
                    type="number"
                    disabled={effectiveSheetLocked || !orderData.isManualShippingOverride}
                    value={orderData.shippingFee !== undefined ? orderData.shippingFee : 0}
                    onChange={(e) => handleFieldChange("shippingFee", parseFloat(e.target.value) || 0)}
                    className={`w-full p-3.5 border-2 rounded-2xl text-xl font-black font-mono transition-all pl-12 ${
                      !effectiveSheetLocked && orderData.isManualShippingOverride
                        ? "bg-white dark:bg-slate-900 border-amber-400 text-slate-900 dark:text-white shadow-md shadow-amber-500/10 ring-4 ring-amber-500/10"
                        : "bg-slate-100/90 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 opacity-90 cursor-not-allowed"
                    }`}
                  />
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400 pointer-events-none">
                    ج.م
                  </span>
                  {!effectiveSheetLocked && !orderData.isManualShippingOverride && (
                    <div 
                      className="absolute inset-0 cursor-pointer" 
                      onClick={() => handleFieldChange("isManualShippingOverride", true)}
                      title="اضغط لتعديل السعر يدوياً"
                    />
                  )}
                </div>

                {/* Quick Cost Adjuster Buttons */}
                <div className="sm:col-span-7 flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    disabled={effectiveSheetLocked}
                    onClick={() => {
                      handleFieldChange("isManualShippingOverride", true);
                      handleFieldChange("shippingFee", 0);
                    }}
                    className="px-3 py-2 rounded-xl text-[11px] font-black bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 hover:border-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-all cursor-pointer shadow-2xs active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    🎁 شحن مجاني (0 ج.م)
                  </button>
                  <button
                    type="button"
                    disabled={effectiveSheetLocked}
                    onClick={() => {
                      handleFieldChange("isManualShippingOverride", true);
                      handleFieldChange("shippingFee", (orderData.shippingFee || 0) + 10);
                    }}
                    className="px-3 py-2 rounded-xl text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400 transition-all cursor-pointer shadow-2xs active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    +10 ج.م
                  </button>
                  <button
                    type="button"
                    disabled={effectiveSheetLocked}
                    onClick={() => {
                      handleFieldChange("isManualShippingOverride", true);
                      handleFieldChange("shippingFee", (orderData.shippingFee || 0) + 20);
                    }}
                    className="px-3 py-2 rounded-xl text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400 transition-all cursor-pointer shadow-2xs active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    +20 ج.م
                  </button>
                  <button
                    type="button"
                    disabled={effectiveSheetLocked}
                    onClick={() => {
                      handleFieldChange("isManualShippingOverride", false);
                    }}
                    className="px-3 py-2 rounded-xl text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400 hover:border-teal-400 transition-all cursor-pointer shadow-2xs active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    🔄 إعادة حساب
                  </button>
                </div>
              </div>

              {/* Bosta Live API Estimator */}
              {!effectiveSheetLocked && orderData.shippingCompany && isApiCarrier(orderData.shippingCompany) && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80">
                  <button
                    type="button"
                    onClick={estimateBostaShippingFee}
                    disabled={isEstimatingBostaFee}
                    className="w-full flex items-center justify-center gap-2.5 p-3.5 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-700 hover:to-teal-800 text-white rounded-2xl text-xs font-black transition-all shadow-md shadow-emerald-500/20 active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    {isEstimatingBostaFee ? (
                      <Loader2 size={16} className="animate-spin text-white" />
                    ) : (
                      <>
                        <Zap size={16} className="text-amber-300 animate-pulse" />
                        <span>حساب تسعيرة الشحن الفورية من خوادم بوسطة (Bosta Real-Time Estimator)</span>
                      </>
                    )}
                  </button>
                  {bostaEstimationMessage && (
                    <div className={`p-3 rounded-xl mt-2.5 font-bold text-xs flex items-center gap-2 border ${
                      bostaEstimationMessage.type === "success" 
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800" 
                        : "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
                    }`}>
                      <Info size={15} />
                      <span>{bostaEstimationMessage.text}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Column (4 cols): Customer Delivery Success Rate & History */}
            <div className="lg:col-span-4 p-6 bg-gradient-to-br from-slate-50/90 to-teal-50/30 dark:from-slate-800/60 dark:to-teal-950/20 rounded-[28px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-700/80">
                  <div className="p-2 rounded-xl bg-teal-100 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400">
                    <TrendingUp size={16} />
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white">
                      مؤشر استلام العميل
                    </h4>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                      بناءً على سجل الهاتف السابق
                    </p>
                  </div>
                </div>

                {customerStats ? (
                  <div className="space-y-3 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-400">نسبة الاستلام:</span>
                      <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400 dir-ltr">
                        {customerStats.rate}%
                      </span>
                    </div>
                    {/* Progress Bar */}
                    <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div 
                        className={`h-full rounded-full transition-all duration-500 ${
                          customerStats.rate >= 80 
                            ? "bg-emerald-500" 
                            : customerStats.rate >= 50 
                            ? "bg-amber-500" 
                            : "bg-rose-500"
                        }`}
                        style={{ width: `${customerStats.rate}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                      <span>الطلبات المسلمة: {customerStats.delivered}</span>
                      <span>إجمالي الطلبات: {customerStats.total}</span>
                    </div>
                    <div className={`p-2.5 rounded-xl border text-center text-xs font-black ${customerStats.badgeColor}`}>
                      {customerStats.statusLabel}
                    </div>
                  </div>
                ) : (
                  <div className="py-6 text-center space-y-2">
                    <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
                      <Users size={18} />
                    </div>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                      عميل جديد أو لم يتم إدخال الهاتف
                    </p>
                    <p className="text-[10px] text-slate-400">
                      سيتم احتساب سجل الاستلام فور إدخال رقم الهاتف.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Unified Pickup & Return Confirmation (Derived from Internal Warehouse) */}
          {orderData.shippingCompany && (() => {
            const unifiedRouting = resolveUnifiedBostaRoutingForOrder(orderData as any, settings);
            const isBostaSelected = isBostaCarrier(orderData.shippingCompany || "");
            const activeWh = unifiedRouting.warehouse;

            return (
              <div className="p-5 bg-slate-50/90 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-emerald-600 text-white shrink-0">
                      <MapPin size={15} />
                    </div>
                    <div>
                      <h4 className="font-black text-xs text-slate-900 dark:text-white">
                        موقع البيك اب والمرتجع (نفس الموقع تلقائياً)
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        {activeWh ? `مربوط بمستودع الصرف: ${activeWh.name}` : "يُحدد تلقائياً من مستودع الصرف المختار"}
                      </p>
                    </div>
                  </div>

                  {isBostaSelected && bostaIsConnected && unifiedRouting.pickupAndReturnLocationName && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-black self-start sm:self-auto">
                      <CheckCircle2 size={14} />
                      <span>{unifiedRouting.pickupAndReturnLocationName}</span>
                    </span>
                  )}
                </div>

                {/* Only show manual Bosta location selector if Bosta is selected & chosen warehouse isn't mapped yet */}
                {isBostaSelected && bostaIsConnected && !unifiedRouting.isWarehouseMappedToBosta && availableBostaLocations.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center gap-3">
                    <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 shrink-0">
                      المستودع غير مربوط بموقع بوسطة — حدد موقع البيك اب والمرتجع لهذا الأوردر:
                    </span>
                    <select
                      value={orderData.bostaBusinessLocationId || ""}
                      onChange={(e) => {
                        const val = e.target.value || undefined;
                        setOrderData((prev: any) => ({
                          ...prev,
                          bostaBusinessLocationId: val,
                          bostaReturnLocationId: val,
                        }));
                      }}
                      className="flex-1 p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="">-- الموقع الافتراضي في بوسطة --</option>
                      {availableBostaLocations.map((loc: any) => {
                        const locId = getBostaLocationId(loc);
                        const locName = getBostaLocationName(loc);
                        return (
                          <option key={locId} value={locId}>
                            {locName}{loc.city ? ` (${loc.city})` : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Section 4: Advanced Services & Shipment Protection Tiles */}
          <div className="pt-6 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-500" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                3. خدمات الشحن التكميلية وتأمين البضائع
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Inspection Allowed Tile */}
              <div className={`p-4 sm:p-5 rounded-2xl border-2 transition-all flex flex-col justify-between gap-3 shadow-xs ${
                orderData.allowOpenShipment !== false
                  ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800"
                  : "bg-slate-50/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-750"
              }`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 border border-slate-200 dark:border-slate-700 shadow-2xs shrink-0">
                      <Eye size={18} />
                    </div>
                    <div>
                      <span className="font-black text-xs text-slate-900 dark:text-white block">سماحية فتح ومعاينة الشحنة</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium mt-0.5">
                        يسمح لمندوب الشحن بفتح الطرد للعميل لفحصه قبل سداد القيمة
                      </span>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={orderData.includeInspectionFee !== false && orderData.allowOpenShipment !== false}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        handleFieldChange("allowOpenShipment", checked);
                        handleFieldChange("includeInspectionFee", checked);
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-emerald-600"></div>
                  </label>
                </div>
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                  <span>{orderData.allowOpenShipment !== false ? "✅ مسموح للمندوب بفتح الشحنة والمعاينة" : "❌ الشحنة مغلقة غير مسموح بالفتح قبل الدفع"}</span>
                  <span className="text-[10px] text-slate-400 font-medium">معاينة الطلب</span>
                </div>
              </div>

              {/* Insurance Tile */}
              <div className={`p-4 sm:p-5 rounded-2xl border-2 transition-all flex flex-col justify-between gap-3 shadow-xs ${
                orderData.isInsured !== false
                  ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800"
                  : "bg-slate-50/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-750"
              }`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 border border-slate-200 dark:border-slate-700 shadow-2xs shrink-0">
                      <ShieldCheck size={18} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-xs text-slate-900 dark:text-white block">التأمين على الشحنة ضد التلف</span>
                        {orderData.isInsured !== false && (
                          <span className="text-[10px] font-black font-mono px-2 py-0.5 rounded-lg bg-emerald-600 text-white shadow-2xs">
                            +{(insuranceFee ?? 0).toLocaleString("ar-EG")} ج.م
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium mt-0.5">
                        حماية قيمة الطلب بالكامل وصرف التعويض في حال الفقد أو الكسر
                      </span>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={orderData.isInsured !== false}
                      onChange={(e) => handleFieldChange("isInsured", e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-emerald-600"></div>
                  </label>
                </div>
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                  <span>{orderData.isInsured !== false ? "🛡️ التأمين مفعل على الشحنة" : "⚠️ الشحنة غير مؤمنة ضد التلف أو الفقد"}</span>
                  {orderData.isInsured !== false && (
                    <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 truncate max-w-[150px]">
                      {orderData.insurancePackageName || (orderData.insurancePackageId ? (availableInsurancePackages.find(p => p.id === orderData.insurancePackageId)?.name || "باقة مخصصة") : `النسبة العامة (${defaultInsuranceRate}%)`)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Insurance Packages Configurator (Dedicated Full Width Card) */}
            {orderData.isInsured !== false && (
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border-2 border-emerald-300/80 dark:border-emerald-800/80 shadow-xs space-y-4 animate-in slide-in-from-top-2 duration-200">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div>
                      <h4 className="text-xs font-black text-slate-800 dark:text-white">
                        باقة التأمين المحددة للشحنة
                      </h4>
                      <p className="text-[11px] text-slate-400 font-medium">
                        اختر الباقة المناسبة لطبيعة المنتجات وقيمتها من باقات إعدادات الشحن
                      </p>
                    </div>
                  </div>
                  <a
                    href="/shipping"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 bg-emerald-50 hover:bg-emerald-100/80 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800/80 px-3 py-1.5 rounded-xl transition-all"
                  >
                    <SettingsIcon size={13} />
                    إدارة الباقات في الإعدادات
                  </a>
                </div>

                {/* Package Cards Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {/* Default company rate card */}
                  {(() => {
                    const isSelected = !orderData.insurancePackageId;
                    return (
                      <div
                        onClick={() => {
                          handleFieldChange("insurancePackageId", undefined);
                          handleFieldChange("insurancePackageName", undefined);
                        }}
                        className={`p-3.5 rounded-xl border-2 text-right transition-all flex flex-col justify-between gap-2.5 cursor-pointer relative ${
                          isSelected
                            ? "bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-500 shadow-2xs ring-2 ring-emerald-500/15"
                            : "bg-slate-50/60 dark:bg-slate-850/60 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                isSelected ? "border-emerald-600 bg-emerald-600" : "border-slate-300 dark:border-slate-600"
                              }`}>
                                {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                              </span>
                              <span className="font-black text-xs text-slate-800 dark:text-white truncate">
                                النسبة العامة لشركة الشحن
                              </span>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 shrink-0">
                              {defaultInsuranceRate}%
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium leading-relaxed pr-6">
                            النسبة الافتراضية المحددة لشركة الشحن في الإعدادات
                          </p>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800/80 pr-6">
                          <span className="text-[10px] font-bold text-slate-400">تكلفة التأمين:</span>
                          <span className="font-mono text-xs font-black text-emerald-600 dark:text-emerald-400">
                            +{(defaultGeneralInsuranceCost ?? 0).toLocaleString("ar-EG")} ج.م
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Registered packages */}
                  {availableInsurancePackages.map((pkg) => {
                    const isSelected = orderData.insurancePackageId === pkg.id;
                    const pkgFee = getPackageFeePreview(pkg);
                    return (
                      <div
                        key={pkg.id}
                        onClick={() => {
                          handleFieldChange("insurancePackageId", pkg.id);
                          handleFieldChange("insurancePackageName", pkg.name);
                        }}
                        className={`p-3.5 rounded-xl border-2 text-right transition-all flex flex-col justify-between gap-2.5 cursor-pointer relative ${
                          isSelected
                            ? "bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-500 shadow-2xs ring-2 ring-emerald-500/15"
                            : "bg-slate-50/60 dark:bg-slate-850/60 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                isSelected ? "border-emerald-600 bg-emerald-600" : "border-slate-300 dark:border-slate-600"
                              }`}>
                                {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                              </span>
                              <span className="font-black text-xs text-slate-800 dark:text-white truncate">
                                {pkg.name}
                              </span>
                            </div>
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-md shrink-0 ${
                              pkg.type === "flat"
                                ? "bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800/60"
                                : "bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60"
                            }`}>
                              {pkg.type === "flat" ? `${pkg.value} ج.م مقطوع` : `${pkg.value}%`}
                            </span>
                          </div>
                          {pkg.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium leading-relaxed pr-6 line-clamp-2">
                              {pkg.description}
                            </p>
                          )}
                          {(pkg.minAmount !== undefined || pkg.maxAmount !== undefined) && (
                            <div className="pr-6 text-[10px] text-slate-400 font-medium">
                              {pkg.minAmount !== undefined && `حد أدنى: ${pkg.minAmount} ج.م `}
                              {pkg.maxAmount !== undefined && `| حد أقصى: ${pkg.maxAmount} ج.م`}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800/80 pr-6">
                          <span className="text-[10px] font-bold text-slate-400">تكلفة التأمين:</span>
                          <span className="font-mono text-xs font-black text-emerald-600 dark:text-emerald-400">
                            +{(pkgFee ?? 0).toLocaleString("ar-EG")} ج.م
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Declared Value for percent-based packages, or clean notice for flat packages */}
                {(!orderData.insurancePackageId || availableInsurancePackages.find(p => p.id === orderData.insurancePackageId)?.type === "percent") ? (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <label className="text-xs font-black text-slate-700 dark:text-slate-200 block">
                          قيمة البضاعة المعلنة للتأمين (Goods Value)
                        </label>
                        <span className="text-[10px] text-slate-400 font-medium">
                          القيمة الافتراضية المأخوذة من إجمالي المنتجات: {Math.max(0, subtotal - itemDiscounts).toLocaleString("ar-EG")} ج.م
                        </span>
                      </div>
                      <div className="relative w-full sm:w-56">
                        <input
                          type="number"
                          value={orderData.insuranceBaseValue !== undefined && orderData.insuranceBaseValue !== 0 ? orderData.insuranceBaseValue : ""}
                          onChange={(e) => handleFieldChange("insuranceBaseValue", parseFloat(e.target.value) || 0)}
                          placeholder={`${Math.max(0, subtotal - itemDiscounts)}`}
                          className="w-full py-2 px-3 pl-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-left"
                        />
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-black text-slate-400">ج.م</span>
                      </div>
                    </div>
                    <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 p-2.5 rounded-xl border border-emerald-200/60 dark:border-emerald-800/40 flex items-center gap-1.5">
                      🛡️ يتم إرسال هذا المبلغ كقيمة معلنة للبضاعة لشركة الشحن لضمان صرف التعويض الكامل في حال التلف أو الفقد.
                    </p>
                  </div>
                ) : (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="p-3 bg-purple-50/70 dark:bg-purple-950/30 rounded-xl border border-purple-200/80 dark:border-purple-800/50 text-xs font-bold text-purple-800 dark:text-purple-300 flex items-center gap-2">
                      <span>✨ هذه الباقة بمبلغ مقطوع ثابت ({availableInsurancePackages.find(p => p.id === orderData.insurancePackageId)?.value} ج.م) ولا تتأثر بقيمة البضاعة المعلنة.</span>
                    </div>
                  </div>
                )}
              </div>
            )}

              {/* FlexShip Tile (if supported) */}
              {isFlexShipSupported && (
                <div className="p-5 rounded-2xl bg-teal-50/70 dark:bg-teal-950/25 border-2 border-teal-200/90 dark:border-teal-800/60 flex flex-col gap-3.5 transition-all shadow-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 rounded-2xl bg-white dark:bg-slate-900 text-teal-600 dark:text-teal-400 border border-teal-200 dark:border-teal-800 shadow-2xs">
                        <ArrowRightLeft size={18} />
                      </div>
                      <div className="space-y-0.5">
                        <span className="font-black text-xs text-teal-950 dark:text-teal-200 block">
                          تفعيل خدمة الشحن المرن (FlexShip) 📦
                        </span>
                        <span className="text-[11px] text-teal-700 dark:text-teal-400 block font-medium">
                          إرسال مقاسات/موديلات متعددة واختيار العميل للأنسب وإرجاع الباقي فوراً مع المندوب
                        </span>
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={!!orderData.enableFlexShip}
                        onChange={(e) => handleFieldChange("enableFlexShip", e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-teal-600"></div>
                    </label>
                  </div>

                  {orderData.enableFlexShip && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3.5 border-t border-teal-200/80 dark:border-teal-800/80 animate-in fade-in duration-200">
                      <div className="space-y-1">
                        <label className="text-[11px] font-black text-teal-900 dark:text-teal-200 block">
                          رسوم الفليكس على العميل (عند الرفض/الإرجاع ج.م)
                        </label>
                        <input
                          type="number"
                          value={orderData.flexShipFee !== undefined ? orderData.flexShipFee : (settings.companySpecificFees?.[orderData.shippingCompany!]?.flexShipFee ?? settings.flexShipFee ?? 150)}
                          onChange={(e) => handleFieldChange("flexShipFee", parseFloat(e.target.value) || 0)}
                          className="w-full p-3 bg-white dark:bg-slate-900 border-2 border-teal-300 dark:border-teal-700 rounded-xl font-mono text-xs font-bold text-teal-950 dark:text-white outline-none focus:ring-4 focus:ring-teal-500/10 focus:border-teal-500 shadow-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-black text-rose-900 dark:text-rose-200 block">
                          استقطاع شركة الشحن من الفليكس (ج.م)
                        </label>
                        <input
                          type="number"
                          value={orderData.flexShipCompanyFee !== undefined ? orderData.flexShipCompanyFee : (settings.companySpecificFees?.[orderData.shippingCompany!]?.flexShipCompanyFee ?? settings.flexShipCompanyFee ?? 10)}
                          onChange={(e) => handleFieldChange("flexShipCompanyFee", parseFloat(e.target.value) || 0)}
                          className="w-full p-3 bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-700 rounded-xl font-mono text-xs font-bold text-rose-950 dark:text-white outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-rose-500 shadow-xs"
                        />
                      </div>
                      <div className="sm:col-span-2 pt-1">
                        <label className="flex items-center gap-2.5 cursor-pointer bg-white/80 dark:bg-slate-900/80 p-3 rounded-2xl border-2 border-teal-200 dark:border-teal-800 text-xs font-bold text-teal-950 dark:text-teal-200 shadow-xs">
                          <input
                            type="checkbox"
                            checked={!!orderData.flexShipFeePaidByCustomer}
                            onChange={(e) => handleFieldChange("flexShipFeePaidByCustomer", e.target.checked)}
                            className="w-4 h-4 accent-teal-600 rounded cursor-pointer"
                          />
                          <span>تم تحصيل رسوم الفليكس شيب من العميل بالفعل (تُضاف لإجمالي الفاتورة الآن)</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Section 5: Shipping Billing Mode (COD vs Shipping Points Wallet) */}
              <div className="p-5 sm:p-6 rounded-[24px] bg-gradient-to-br from-slate-50 via-white to-emerald-50/40 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/20 border-2 border-emerald-200/80 dark:border-emerald-900/60 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-emerald-600 text-white shadow-sm">
                      <Coins size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                        طريقة سداد مصاريف الشحن والرسوم (بدون خصم مزدوج)
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        اختر الخصم بعد التحصيل أو السداد مقدماً من محفظة الشحن المقدم حسب إعدادات شركة الشحن
                      </p>
                    </div>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-black text-emerald-800 dark:text-emerald-300 font-mono tabular-nums">
                    رصيد الشحن المقدم: {shippingPointsBalance.toLocaleString()} ج.م
                  </div>
                </div>

                {billingModeLocked && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    🔒 تم تثبيت طريقة سداد الشحن لأن الشحنة خرجت بالفعل للتنفيذ/الشحن ولا يمكن تبديلها الآن.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={billingModeLocked}
                    onClick={() => {
                      handleFieldChange("shippingBillingMode", "postpaid_cod");
                      handleFieldChange("payWithBostaPoints", false);
                    }}
                    className={`p-4 rounded-2xl border-2 text-right transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      !isShippingPointsSelected
                        ? "bg-white dark:bg-slate-800 border-slate-900 dark:border-emerald-500 shadow-sm"
                        : "bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-black text-slate-900 dark:text-white">
                        1. الخصم بعد التحصيل (COD)
                      </span>
                      {!isShippingPointsSelected && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-900 dark:bg-emerald-600 text-white text-[10px] font-black">
                          محدد
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                      الوضع المعتاد: تُخصم مصاريف الشحن ({shippingPointsPreview.totalPoints.toLocaleString()} ج.م) من مبلغ التحصيل عند التوصيل وتستلم الصافي.
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={billingModeLocked}
                    onClick={() => {
                      handleFieldChange("shippingBillingMode", "shipping_points");
                      handleFieldChange("payWithBostaPoints", true);
                    }}
                    className={`p-4 rounded-2xl border-2 text-right transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      isShippingPointsSelected
                        ? "bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-600 shadow-sm"
                        : "bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 hover:border-emerald-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-black text-emerald-900 dark:text-emerald-200">
                        2. السداد من محفظة الشحن المقدم
                      </span>
                      {isShippingPointsSelected && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black">
                          محدد · -{shippingPointsPreview.totalPoints.toLocaleString()} ج.م
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 leading-relaxed font-medium">
                      يُخصم ({shippingPointsPreview.totalPoints.toLocaleString()} ج.م) مقدماً حسب إعدادات شركة الشحن، وعند التحصيل يصلك كامل المبلغ ({finalAmount.toLocaleString()} ج.م) على المحفظة المالية المركزية (وإذا اختلف الوزن أو الحجم لدى شركة الشحن يُخصم الفرق فقط من التحصيل).
                    </p>
                  </button>
                </div>

                {isShippingPointsSelected && (
                  <div className="p-3.5 rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-emerald-200 dark:border-emerald-800/70 space-y-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-black text-slate-800 dark:text-slate-200">
                      <span>تفصيل مصاريف الشحن المقدم (حسب إعدادات شركة الشحن):</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                        الإجمالي: {shippingPointsPreview.totalPoints.toLocaleString()} ج.م
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-500 dark:text-slate-400 font-bold font-mono tabular-nums">
                      <span>الشحن الأساسي: {shippingPointsPreview.baseShipping} ج.م</span>
                      {shippingPointsPreview.insuranceFee > 0 && <span>التأمين: {shippingPointsPreview.insuranceFee} ج.م</span>}
                      {shippingPointsPreview.inspectionFee > 0 && <span>المعاينة: {shippingPointsPreview.inspectionFee} ج.م</span>}
                      {shippingPointsPreview.vatValue > 0 && <span>الضريبة: {shippingPointsPreview.vatValue} ج.م</span>}
                      {shippingPointsPreview.codFee > 0 && <span>COD: {shippingPointsPreview.codFee} ج.م</span>}
                    </div>
                    {hasInsufficientShippingPoints && (
                      <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-black flex flex-wrap items-center justify-between gap-2">
                        <span>
                          ⚠️ الرصيد الحالي ({shippingPointsBalance.toLocaleString()} ج.م) لا يكفي لسداد ({additionalPointsNeeded.toLocaleString()} ج.م). اشحن محفظة الشحن المقدم من المحفظة المالية أو اختر الخصم بعد التحصيل.
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    };

  // Render Step 4: Financials & Notes
  const renderStep4_FinancialsAndNotes = () => (
    <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
      {/* Financials & Advance Payment Card */}
      <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-md space-y-6">
        <div className="flex items-center justify-between pb-5 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-emerald-500/25">
              5
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">الخصومات والعربون المسبق</h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">خصم إضافي على الفاتورة وتوثيق العربون المدفوع مسبقاً وتوجيه الخزينة</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="space-y-2 p-5 bg-slate-50/90 dark:bg-slate-800/60 rounded-[24px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            <div className="flex justify-between items-center flex-wrap gap-2">
              <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <Percent size={15} />
                </span>
                <span>خصم إضافي على إجمالي الفاتورة (ج.م)</span>
              </label>
              <button
                type="button"
                disabled={effectiveSheetLocked}
                onClick={() => handleFieldChange("discountAffectsInsurance", orderData.discountAffectsInsurance === false ? true : false)}
                className={`text-[10px] font-black px-2.5 py-1 rounded-xl transition-all flex items-center gap-1 select-none border shadow-2xs ${
                  effectiveSheetLocked
                    ? "opacity-55 cursor-not-allowed bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
                    : orderData.discountAffectsInsurance !== false
                      ? "cursor-pointer bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                      : "cursor-pointer bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
                }`}
              >
                {orderData.discountAffectsInsurance !== false ? (
                  <>
                    <Unlock size={11} className="text-emerald-500" />
                    <span>تأثير الخصم على التأمين: نشط 🔓</span>
                  </>
                ) : (
                  <>
                    <Lock size={11} className="text-rose-500" />
                    <span>تأثير الخصم على التأمين: مغلق 🔒</span>
                  </>
                )}
              </button>
            </div>
            <input
              type="number"
              disabled={effectiveSheetLocked}
              placeholder="0"
              value={orderData.discount || ""}
              onChange={(e) => handleFieldChange("discount", parseFloat(e.target.value) || 0)}
              className="w-full mt-1.5 p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-lg font-black font-mono text-emerald-600 dark:text-emerald-400 focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all shadow-xs disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>

          <div className="space-y-2 p-5 bg-slate-50/90 dark:bg-slate-800/60 rounded-[24px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                <Coins size={15} />
              </span>
              <span>عربون مدفوع مقدماً (Advance Payment)</span>
            </label>
            <input
              type="number"
              disabled={effectiveSheetLocked}
              placeholder="0"
              value={orderData.advancePayment || ""}
              onChange={(e) => handleFieldChange("advancePayment", parseFloat(e.target.value) || 0)}
              className="w-full mt-1.5 p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-lg font-black font-mono text-amber-600 dark:text-amber-400 focus:ring-4 focus:ring-amber-500/10 focus:border-amber-500 outline-none transition-all shadow-xs disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        {Number(orderData.advancePayment || 0) > 0 && (
          <div className="p-6 bg-amber-50/60 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-800/60 rounded-[28px] space-y-4 shadow-sm">
            <h4 className="font-black text-xs text-amber-950 dark:text-amber-300 flex items-center gap-2">
              <Wallet size={18} /> جهة استلام العربون وتفاصيل التحويل المالي
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">جهة / حساب استلام العربون</label>
                <select
                  disabled={effectiveSheetLocked}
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
                        val.replace("treasury_", "")
                      );
                      handleFieldChange("advancePaymentPartnerId", "");
                      handleFieldChange("advancePaymentEmployeeId", "");
                    } else if (val.startsWith("partner_")) {
                      handleFieldChange(
                        "advancePaymentPartnerId",
                        val.replace("partner_", "")
                      );
                      handleFieldChange("advancePaymentTreasuryId", "");
                      handleFieldChange("advancePaymentEmployeeId", "");
                    } else if (val.startsWith("employee_")) {
                      handleFieldChange(
                        "advancePaymentEmployeeId",
                        val.replace("employee_", "")
                      );
                      handleFieldChange("advancePaymentPartnerId", "");
                      handleFieldChange("advancePaymentTreasuryId", "");
                    } else {
                      handleFieldChange("advancePaymentPartnerId", "");
                      handleFieldChange("advancePaymentTreasuryId", "");
                      handleFieldChange("advancePaymentEmployeeId", "");
                    }
                  }}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white cursor-pointer outline-none focus:ring-4 focus:ring-amber-500/10 focus:border-amber-500 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <option value="">-- اختر جهة الاستلام --</option>
                  {treasuryAccountsList.length > 0 && (
                    <optgroup label="🏦 الحسابات البنكية والخزائن">
                      {treasuryAccountsList.map((acc: any, idx: number) => {
                        const accId = acc?.id || acc?._id || `acc_${idx}`;
                        return (
                          <option key={`treasury_${accId}`} value={`treasury_${accId}`}>
                            🏦 {acc.name || `خزينة #${idx + 1}`} ({acc.type || "خزينة"})
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                  {(getArray(settings.employees).length > 0 || getArray(settings.partners).length > 0) && (
                    <optgroup label="👤 العهدة النقدية (المدير والموظفين والشركاء)">
                      <option value="employee_admin">👤 عهدة المدير (أنت)</option>
                      {getArray(settings.partners).map((p: any, idx: number) => {
                        const pId = p?.id || p?._id || `partner_${idx}`;
                        return (
                          <option key={`partner_${pId}`} value={`partner_${pId}`}>
                            🤝 {p.name || `شريك #${idx + 1}`} (عهدة شريك)
                          </option>
                        );
                      })}
                      {getArray(settings.employees).map((emp: any, idx: number) => {
                        const empId = emp?.id || emp?._id || `emp_${idx}`;
                        return (
                          <option key={`employee_${empId}`} value={`employee_${empId}`}>
                            👤 {emp.name || `موظف #${idx + 1}`} (عهدة موظف)
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">رقم المحفظة / المرجع للتحويل</label>
                <input
                  type="text"
                  disabled={effectiveSheetLocked}
                  placeholder="رقم المحفظة أو مرجع انستاباي..."
                  value={orderData.advancePaymentSenderDetails || ""}
                  onChange={(e) => handleFieldChange("advancePaymentSenderDetails", e.target.value)}
                  className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-4 focus:ring-amber-500/10 focus:border-amber-500 disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Staff & Notes Card */}
      <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-md space-y-6">
        <div className="flex items-center justify-between pb-5 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-emerald-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-emerald-500/25">
              6
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">الموظف المسؤول والملاحظات</h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">توثيق مندوب المبيعات وملاحظات التوصيل لشركة الشحن والإدارة</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="space-y-2 p-5 bg-slate-50/90 dark:bg-slate-800/60 rounded-[24px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                <UserIcon size={15} />
              </span>
              <span>الموظف / مندوب المبيعات المسؤول</span>
            </label>
            <select
              value={orderData.assignedEmployeeId || orderData.createdBy || ""}
              onChange={(e) => {
                handleFieldChange("assignedEmployeeId", e.target.value);
                handleFieldChange("createdBy", e.target.value);
              }}
              className="w-full mt-1.5 p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all cursor-pointer"
            >
              <option value="">-- الموظف الحالي --</option>
              {availableStaff.map((staff: any) => (
                <option key={staff.id || staff.phone} value={staff.name || staff.id}>
                  👤 {staff.name} ({staff.role || "موظف"})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 p-5 bg-slate-50/90 dark:bg-slate-800/60 rounded-[24px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-teal-100 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400">
                <Compass size={15} />
              </span>
              <span>مصدر الطلب / القناة التسويقية</span>
            </label>
            <select
              value={orderData.source || "facebook"}
              onChange={(e) => handleFieldChange("source", e.target.value)}
              className="w-full mt-1.5 p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:ring-4 focus:ring-teal-500/10 focus:border-teal-500 outline-none transition-all cursor-pointer"
            >
              <option value="facebook">📘 فيسبوك (Facebook)</option>
              <option value="instagram">📸 انستجرام (Instagram)</option>
              <option value="whatsapp">💬 واتساب (WhatsApp)</option>
              <option value="storefront">🛍️ المتجر الإلكتروني (Storefront)</option>
              <option value="phone">📞 مكالمة هاتفية المبيعات</option>
              <option value="branch">🏢 زيارة فرع المتجر</option>
              <option value="other">📌 مصدر آخر</option>
            </select>
          </div>

          {/* Shipping Notes for Carrier & Courier */}
          <div className="space-y-2.5 sm:col-span-2 p-5 bg-slate-50/90 dark:bg-slate-800/60 rounded-[24px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                  <FileText size={15} />
                </span>
                <span>ملاحظات الشحنة (تطبع على بوليصة الشحن للمندوب)</span>
              </label>
              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                تظهر على البوليصة الورقية للمندوب وشركة الشحن
              </span>
            </div>

            {/* Quick helper chips for delivery notes */}
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[10px] font-black text-slate-400 shrink-0">إدراج سريع:</span>
              {[
                "📞 الاتصال قبل الوصول بساعة",
                "🔍 مسموح المعاينة وفتح الشحنة",
                "🏢 التسليم للاستقبال / البواب",
                "⏰ التسليم بعد الساعة 3 عصراً",
                "⚡ شحنة عاجلة يرجى سرعة التوصيل",
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    const current = orderData.shippingNotes || orderData.deliveryNotes || "";
                    if (!current.includes(chip)) {
                      const updated = current ? `${current} - ${chip}` : chip;
                      handleFieldChange("shippingNotes", updated);
                      handleFieldChange("deliveryNotes", updated);
                    }
                  }}
                  className="px-2.5 py-1 rounded-xl text-[10px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600 dark:hover:text-amber-400 transition-all cursor-pointer shadow-2xs active:scale-95"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              placeholder="مثال: الاتصال قبل الوصول بساعة، تسليم للبواب، يحق للعميل المعاينة..."
              value={orderData.shippingNotes || orderData.deliveryNotes || ""}
              onChange={(e) => {
                handleFieldChange("shippingNotes", e.target.value);
                handleFieldChange("deliveryNotes", e.target.value);
              }}
              className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:ring-4 focus:ring-amber-500/10 focus:border-amber-500 outline-none transition-all placeholder:text-slate-400"
            />
          </div>

          {/* Internal Staff Notes */}
          <div className="space-y-2.5 sm:col-span-2 p-5 bg-slate-50/90 dark:bg-slate-800/60 rounded-[24px] border-2 border-slate-200/80 dark:border-slate-700/80 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <FileText size={15} />
                </span>
                <span>ملاحظات داخلية (للإدارة وفريق العمل فقط - سرية)</span>
              </label>
              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                🔒 لا تطبع على البوليصة ولا يراها العميل أو المندوب
              </span>
            </div>

            {/* Quick helper tags for internal notes */}
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[10px] font-black text-slate-400 shrink-0">وسم سريع:</span>
              {[
                "⭐ عميل VIP دائم",
                "📞 تم التأكيد مع العميل هاتفياً",
                "🎁 مرفق هدية مجانية مع الطلب",
                "🔄 شحنة استبدال لطلب سابق",
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    const current = orderData.notes || "";
                    if (!current.includes(chip)) {
                      const updated = current ? `${current} - ${chip}` : chip;
                      handleFieldChange("notes", updated);
                    }
                  }}
                  className="px-2.5 py-1 rounded-xl text-[10px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-all cursor-pointer shadow-2xs active:scale-95"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              placeholder="ملاحظات المبيعات الداخلية حول العميل، سبب الخصم، أو تفاصيل المتابعة..."
              value={orderData.notes || ""}
              onChange={(e) => handleFieldChange("notes", e.target.value)}
              className="w-full p-3.5 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none transition-all placeholder:text-slate-400"
            />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-3 sm:p-5 lg:p-7 transition-colors duration-300" dir="rtl">
      <form onSubmit={handleValidatedSubmit} className="max-w-7xl mx-auto space-y-5">
        {/* Top Header & Smart Switchers */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 relative">
          
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onCancel}
              className="w-12 h-12 bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl flex items-center justify-center transition-all shadow-sm border border-slate-200/60 dark:border-slate-700 cursor-pointer active:scale-95"
              title="رجوع"
            >
              <ArrowLeft size={20} />
            </button>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  {isEditing ? `تعديل الطلب #${orderData.orderNumber}` : "إنشاء طلب جديد"}
                </h1>
              </div>
              <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 mt-1">
                أضف بيانات العميل والمنتجات، ثم راجع الشحن والإجمالي قبل الحفظ.
              </p>
            </div>
          </div>

          {/* UI Mode Toggle */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setUiMode("wizard")}
              className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                uiMode === "wizard"
                  ? "bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Compass size={16} />
              <span>خطوات</span>
            </button>
            <button
              type="button"
              onClick={() => setUiMode("single")}
              className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                uiMode === "single"
                  ? "bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Zap size={16} />
              <span>كل الحقول</span>
            </button>
          </div>
        </div>

        {effectiveSheetLocked && (
          <div className="p-4 bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-800/60 rounded-2xl flex items-start gap-3 text-amber-950 dark:text-amber-200 shadow-xs">
            <Lock size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-black">
                طلب موثّق ومقفل مالياً من شيت التحصيلات
              </p>
              <p className="font-bold opacity-85 leading-relaxed">
                الحالة ومبلغ التحصيل ومصاريف الشحن والخصم والعربون محمية من التعديل للحفاظ على تطابق التسوية. يمكنك ربط المنتجات وتعديل تكلفتها والوزن والملاحظات لإتمام حساب صافي الربح بدقة.
              </p>
            </div>
          </div>
        )}

        {/* Validation Error Alert Banner */}
        {validationError && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-4 bg-gradient-to-r from-rose-600 to-rose-700 text-white rounded-2xl shadow-xl shadow-rose-600/20 flex items-center justify-between gap-4 font-bold text-sm border border-rose-500"
          >
            <div className="flex items-center gap-3">
              <AlertTriangle size={24} className="shrink-0 animate-bounce" />
              <span>⚠️ تنبيه هام: {validationError}</span>
            </div>
            <button
              type="button"
              onClick={() => setValidationError(null)}
              className="p-1 hover:bg-white/20 rounded-lg transition-all cursor-pointer"
            >
              <X size={18} />
            </button>
          </motion.div>
        )}

        {/* Wizard Progress Header (Only when uiMode === 'wizard') */}
        {uiMode === "wizard" && (
          <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              {[
                { step: 1, label: "العميل والعملية", icon: <UserIcon size={18} /> },
                { step: 2, label: "المنتجات", icon: <Package size={18} />, badge: `${getArray(orderData.items).length} صنف` },
                { step: 3, label: "الشحن والمراجعة", icon: <Truck size={18} />, badge: `${orderData.shippingFee || 0} ج.م` },
              ].map((item) => {
                const isActive = wizardStep === item.step;
                const isCompleted = wizardStep > item.step;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => {
                      if (item.step < wizardStep || validateStep(wizardStep)) {
                        setWizardStep(item.step as any);
                      }
                    }}
                    className={`p-2.5 sm:p-3 rounded-xl border flex items-center justify-between gap-2 text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? "bg-emerald-700 text-white border-emerald-700 shadow-sm"
                        : isCompleted
                        ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:border-emerald-400"
                        : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                        isActive ? "bg-white/20 text-white" : isCompleted ? "bg-emerald-500 text-white" : "bg-slate-200 dark:bg-slate-700"
                      }`}>
                        {isCompleted ? <Check size={14} /> : item.step}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] shrink-0 ${
                        isActive ? "bg-white text-emerald-700 font-bold" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                      }`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Workspace Layout (2 Columns: Form Content + Live Summary) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left/Center Form Column (8 of 12 cols) */}
          <div className="xl:col-span-8 space-y-5">
            {uiMode === "wizard" ? (
              // Wizard Mode Display (One step at a time)
              <div className="space-y-6">
                {wizardStep === 1 && renderStep1_CustomerAndShipment()}
                {wizardStep === 2 && renderStep2_ProductsAndFulfillment()}
                {wizardStep === 3 && (
                  <div className="space-y-4 animate-in fade-in zoom-in-95 duration-200">
                    {renderStep3_ShippingAndServices()}
                    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                      <button
                        type="button"
                        aria-expanded={showAdvancedOptions}
                        aria-controls="order-advanced-settings"
                        onClick={() => setShowAdvancedOptions((open) => !open)}
                        className="w-full px-4 py-4 sm:px-5 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                      >
                        <span>
                          <span className="block text-sm font-bold text-slate-900 dark:text-white">خيارات إضافية للطلب</span>
                          <span className="block mt-0.5 text-xs text-slate-500 dark:text-slate-400">الخصم والعربون والملاحظات وتعيين الموظف — اختيارية</span>
                        </span>
                        <ChevronDown size={18} className={`shrink-0 text-slate-500 transition-transform ${showAdvancedOptions ? "rotate-180" : ""}`} />
                      </button>
                      {showAdvancedOptions && <div id="order-advanced-settings" className="border-t border-slate-200 dark:border-slate-800 p-3 sm:p-4">{renderStep4_FinancialsAndNotes()}</div>}
                    </section>
                  </div>
                )}

                {/* Wizard Navigation Footer */}
                <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-5 sm:p-7 rounded-[32px] border border-slate-200/80 dark:border-slate-800 shadow-lg flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    disabled={wizardStep === 1}
                    className="px-6 py-4 bg-slate-100/90 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-black text-sm rounded-2xl transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-2.5 cursor-pointer border border-slate-200/60 dark:border-slate-700 active:scale-95"
                  >
                    <ArrowRightCircle size={20} />
                    <span>الخطوة السابقة</span>
                  </button>

                  {wizardStep < 3 ? (
                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="px-8 py-4 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white font-black text-sm rounded-2xl shadow-xl shadow-emerald-500/30 transition-all flex items-center gap-2.5 cursor-pointer active:scale-95 border border-emerald-400/30"
                    >
                      <span>الانتقال للخطوة التالية</span>
                      <ArrowLeftCircle size={20} />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="px-9 py-4 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white font-black text-sm rounded-2xl shadow-xl shadow-emerald-500/30 transition-all flex items-center gap-2.5 cursor-pointer active:scale-95 border border-emerald-400/30"
                    >
                      <Save size={20} />
                      <span>{isEditing ? "حفظ التعديلات الآن" : "🎉 إتمام وحفظ الطلب الآن"}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              // Single-Screen Pro Mode Display (All cards stacked)
              <div className="space-y-6">
                {renderStep1_CustomerAndShipment()}
                {renderStep2_ProductsAndFulfillment()}
                {renderStep3_ShippingAndServices()}
                {renderStep4_FinancialsAndNotes()}
              </div>
            )}
          </div>

          {/* Right/Sticky Column: Live Invoice Summary (4 of 12 cols) */}
          <div className="xl:col-span-4 sticky top-6 space-y-6">
            <div className="bg-white dark:bg-slate-900 p-6 sm:p-7 rounded-[28px] border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 shadow-sm space-y-6 relative overflow-hidden backdrop-blur-xl">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shadow-2xs">
                    <Calculator size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white">ملخص الطلب</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">الإجمالي يتحدث تلقائياً</p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-expanded={showInvoiceDetails}
                  onClick={() => setShowInvoiceDetails((open) => !open)}
                  className="px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors"
                >
                  التفاصيل <ChevronDown size={15} className={`transition-transform ${showInvoiceDetails ? "rotate-180" : ""}`} />
                </button>
              </div>

              {/* Optional financial breakdown */}
              {showInvoiceDetails && <div className="space-y-3 text-xs sm:text-sm font-bold divide-y divide-slate-100 dark:divide-slate-800/80">
                <div className="flex justify-between items-center pt-2">
                  <span className="text-slate-600 dark:text-slate-400">إجمالي المنتجات ({getArray(orderData.items).length} أصناف):</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white text-base">
                    {(subtotal ?? 0).toLocaleString("ar-EG")} ج.م
                  </span>
                </div>

                {itemDiscounts > 0 && (
                  <div className="flex justify-between items-center pt-2.5 text-emerald-600 dark:text-emerald-400">
                    <span>خصومات مباشرة على الأصناف:</span>
                    <span className="font-mono font-black">
                      -{Math.round(itemDiscounts).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {isMaintenance && (
                  <div className="flex justify-between items-center pt-2.5 text-sky-600 dark:text-sky-400">
                    <span>تكلفة الصيانة وقطع الغيار:</span>
                    <span className="font-mono font-black">
                      {Number(orderData.maintenanceCost || 0).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                <div className="flex justify-between items-center pt-2.5">
                  <span className="text-slate-600 dark:text-slate-400">مصاريف الشحن والتوصيل:</span>
                  <span className="font-mono text-slate-900 dark:text-white font-black text-base">
                    +{Number(orderData.shippingFee || 0).toLocaleString("ar-EG")} ج.م
                  </span>
                </div>

                {(orderData.includeInspectionFee !== false && orderData.allowOpenShipment !== false) && inspectionFee > 0 && (
                  <div className="flex justify-between items-center pt-2.5">
                    <span className="text-slate-600 dark:text-slate-400">رسوم المعاينة وفتح الشحنة:</span>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      +{(inspectionFee ?? 0).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {orderData.isInsured !== false && insuranceFee > 0 && (
                  <div className="flex justify-between items-center pt-2.5">
                    <span className="text-slate-600 dark:text-slate-400">رسوم التأمين على الشحنة:</span>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      +{(insuranceFee ?? 0).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {isFlexShipSupported && orderData.enableFlexShip && (
                  <div className="flex justify-between items-center pt-2.5">
                    <span className="text-slate-600 dark:text-slate-400">رسوم الشحن المرن (FlexShip):</span>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      +{Number(orderData.flexShipFee || 150).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {orderData.codFee !== undefined && orderData.codFee > 0 && (
                  <div className="flex justify-between items-center pt-2.5">
                    <div className="flex items-center gap-1.5">
                       <span className="text-slate-600 dark:text-slate-400">مصاريف التحصيل النقدي (COD Fee):</span>
                       <span className="text-[10px] font-black px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded-md border border-slate-200 dark:border-slate-700 uppercase">Auto</span>
                    </div>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      +{(orderData.codFee ?? 0).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {activeVatAmount > 0 && (
                  <div className="flex justify-between items-center pt-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-600 dark:text-slate-400">ضريبة القيمة المضافة (VAT):</span>
                      <span className="text-[10px] font-black px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded-md border border-slate-200 dark:border-slate-700 uppercase">Auto</span>
                    </div>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      +{(activeVatAmount ?? 0).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {Number(orderData.discount || 0) > 0 && (
                  <div className="flex justify-between items-center pt-2.5 text-emerald-600 dark:text-emerald-400">
                    <span>خصم إضافي على الفاتورة:</span>
                    <span className="font-mono font-black text-base">
                      -{Number(orderData.discount).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {Number(orderData.advancePayment || 0) > 0 && (
                  <div className="flex justify-between items-center pt-2.5 text-emerald-600 dark:text-emerald-400">
                    <span>عربون مدفوع مقدماً (Advance):</span>
                    <span className="font-mono font-black text-base">
                      -{Number(orderData.advancePayment).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {Number(creditAmount) > 0 && (
                  <div className="flex justify-between items-center pt-2.5 text-emerald-600 dark:text-emerald-400">
                    <span>رصيد دائن مخصوم للعميل:</span>
                    <span className="font-mono font-black">
                      -{Number(creditAmount).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}

                {orderData.returnCashToCustomer && Number(orderData.cashToReturnAmount || 0) > 0 && (
                  <div className="flex justify-between items-center pt-2.5 text-rose-600 dark:text-rose-400">
                    <span>نقدية مستردة للعميل مع المندوب:</span>
                    <span className="font-mono font-black">
                      -{Number(orderData.cashToReturnAmount).toLocaleString("ar-EG")} ج.م
                    </span>
                  </div>
                )}
              </div>}

              {/* Grand Total COD Banner */}
              <div className="p-5 rounded-2xl bg-emerald-700 text-white shadow-sm shadow-emerald-900/10 space-y-2.5 mt-4">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="font-black text-xs uppercase tracking-wider text-emerald-100">
                    المبلغ المطلوب تحصيله (COD):
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-black text-2xl tracking-tight text-white whitespace-nowrap tabular-nums">
                      {(finalAmount ?? 0).toLocaleString("ar-EG")} <span className="text-sm font-bold">ج.م</span>
                    </span>
                    {!effectiveSheetLocked && (
                      <button
                        type="button"
                        onClick={() => setShowEditTotalModal(true)}
                        className="p-2 px-2.5 bg-white/15 hover:bg-white/25 text-white rounded-xl shadow-xs transition-all flex items-center gap-1.5 font-bold text-xs cursor-pointer active:scale-95 border border-white/20 whitespace-nowrap shrink-0"
                        title="تعديل وتقفيل المبلغ المطلوب تحصيله يدوياً"
                      >
                        <Edit3 size={14} />
                        <span>تعديل يدوي</span>
                      </button>
                    )}
                  </div>
                </div>
                {orderData.totalAmountOverride !== undefined && orderData.totalAmountOverride !== null && String(orderData.totalAmountOverride).trim() !== "" && (
                  <div className="flex items-center justify-between bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-400/40 mt-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-emerald-100">
                        ⚠️ تم فرض المبلغ يدوياً: {Number(orderData.totalAmountOverride).toLocaleString("ar-EG")} ج.م ({orderData.totalAmountOverrideReason || "بدون سبب"})
                      </span>
                    </div>
                    {!effectiveSheetLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          handleFieldChange("totalAmountOverride", undefined);
                          handleFieldChange("totalAmountOverrideReason", undefined);
                        }}
                        className="text-[10px] bg-rose-500/90 hover:bg-rose-600 text-white px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer"
                      >
                        إلغاء التعديل
                      </button>
                    )}
                  </div>
                )}
                {isShippingPointsSelected && (
                  <div className="flex items-center justify-between gap-2 bg-emerald-950/35 px-3 py-2 rounded-xl border border-emerald-400/35 text-[11px] font-bold text-emerald-50">
                    <span>✓ الشحن مسدد من محفظة الشحن المقدم (-{shippingPointsPreview.totalPoints.toLocaleString()} ج.م)</span>
                    <span className="font-mono font-black">تحصيل المحفظة المركزية: {finalAmount.toLocaleString("ar-EG")} ج.م</span>
                  </div>
                )}
              </div>

              {/* Keep one primary action: wizard navigation already owns it in guided mode. */}
              {uiMode === "single" && <div className="space-y-3 pt-2">
                <button
                  type="submit"
                  className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-2xl shadow-lg shadow-indigo-600/25 hover:shadow-indigo-600/40 transition-all flex items-center justify-center gap-3 text-base active:scale-[0.98] cursor-pointer"
                >
                  <Save size={20} />
                  <span>{isEditing ? "حفظ التعديلات على الطلب" : "إتمام وحفظ الطلب الآن"}</span>
                </button>

                <button
                  type="button"
                  onClick={onCancel}
                  className="w-full py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 font-bold rounded-2xl transition-all text-xs text-center block cursor-pointer border border-slate-200/60 dark:border-slate-700/60"
                >
                  إلغاء والعودة للقائمة الرئيسية
                </button>
              </div>}
            </div>
          </div>
        </div>
      </form>

      <CustomerSelectModal
        isOpen={isCustomerListOpen}
        onClose={() => setIsCustomerListOpen(false)}
        customers={customers}
        onSelect={handleCustomerSelect}
      />

      <FraudShieldModal
        isOpen={showFraudModal}
        onClose={() => setShowFraudModal(false)}
        defaultPhone={orderData.customerPhone || ''}
        defaultName={orderData.customerName || ''}
      />

      {showEditTotalModal && (
        <OrderFormEditTotalModal
          currentTotal={orderData.totalAmountOverride !== undefined && orderData.totalAmountOverride !== null && String(orderData.totalAmountOverride).trim() !== "" ? Number(orderData.totalAmountOverride) : finalAmount}
          currentReason={orderData.totalAmountOverrideReason}
          onClose={() => setShowEditTotalModal(false)}
          onApply={(amount, reason) => {
            handleFieldChange("totalAmountOverride", amount);
            handleFieldChange("totalAmountOverrideReason", reason);
            setShowEditTotalModal(false);
          }}
        />
      )}

      <AddCustomItemModal
        isOpen={showAddCustomModal}
        onClose={() => setShowAddCustomModal(false)}
        onAdd={(item) => {
          handleFieldChange("items", [...getArray(orderData.items), item]);
        }}
      />
    </div>
  );
};
