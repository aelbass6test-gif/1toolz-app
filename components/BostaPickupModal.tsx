import React, { useState, useMemo, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  X,
  Calendar,
  Clock,
  MapPin,
  Phone,
  User,
  CheckCircle2,
  AlertTriangle,
  Truck,
  Loader2,
  Package,
  Printer,
  Search,
  CheckSquare,
  Square,
  Scale,
  Wine,
  Settings as SettingsIcon,
  ArrowLeft,
} from 'lucide-react';
import { bostaService } from '../utils/bostaService';
import { Settings, Order, BostaPickupRequest } from '../types';

interface BostaPickupModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: Settings;
  setSettings?: React.Dispatch<React.SetStateAction<Settings>>;
  orders?: Order[];
  onSuccess?: (pickupId: string) => void;
  businessLocations?: any[];
  onManageLocations?: () => void;
  skipReadinessChecklist?: boolean;
}

interface QuickPickupDay {
  dateStr: string;
  label: string;
  isToday: boolean;
}

const ARABIC_WEEKDAYS = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

function getNextAvailablePickupDays(count: number = 3): QuickPickupDay[] {
  const days: QuickPickupDay[] = [];
  const now = new Date();
  const currentHour = now.getHours();
  // Bosta cutoff in Egypt is typically around 15:00 local time for same-day pickup
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (currentHour >= 15) {
    cursor.setDate(cursor.getDate() + 1);
  }

  let guard = 0;
  while (days.length < count && guard < 14) {
    guard += 1;
    const dayOfWeek = cursor.getDay(); // 5 = Friday
    if (dayOfWeek !== 5) {
      const yyyy = cursor.getFullYear();
      const mm = String(cursor.getMonth() + 1).padStart(2, '0');
      const dd = String(cursor.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;
      const isToday =
        cursor.getFullYear() === now.getFullYear() &&
        cursor.getMonth() === now.getMonth() &&
        cursor.getDate() === now.getDate();
      const label = isToday
        ? `اليوم، ${dd}/${mm}`
        : `${ARABIC_WEEKDAYS[dayOfWeek]}، ${dd}/${mm}`;
      days.push({ dateStr, label, isToday });
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return days;
}

function extractLocationFields(loc: any) {
  if (!loc) {
    return {
      id: '',
      name: '',
      cityName: 'Cairo',
      firstLine: '',
      contactName: '',
      contactPhone: '',
      secPhone: '',
      email: '',
    };
  }
  const addrObj = typeof loc.address === 'object' && loc.address ? loc.address : null;
  const firstContact = Array.isArray(loc.contacts) && loc.contacts.length > 0 ? loc.contacts[0] : null;
  const cityName =
    loc.city?.nameAr ||
    loc.city?.name ||
    addrObj?.city?.nameAr ||
    addrObj?.city?.name ||
    (typeof loc.city === 'string' ? loc.city : '') ||
    'Cairo';
  const districtName =
    loc.districtName ||
    loc.district?.nameAr ||
    loc.district?.name ||
    addrObj?.district?.nameAr ||
    addrObj?.district?.name ||
    '';
  const firstLine =
    loc.firstLine ||
    addrObj?.firstLine ||
    [cityName, districtName].filter(Boolean).join(' - ') ||
    loc.locationName ||
    loc.name ||
    '';
  const contactName =
    loc.contactPersonName ||
    loc.contactName ||
    loc.contactPerson?.name ||
    loc.contactPerson?.fullName ||
    loc.contact?.name ||
    (firstContact ? [firstContact.firstName, firstContact.lastName].filter(Boolean).join(' ') : '') ||
    '';
  const contactPhone =
    loc.contactPersonPhone ||
    loc.contactPhone ||
    loc.contactPerson?.phone ||
    loc.contactPerson?.phoneNumber ||
    loc.contact?.phone ||
    firstContact?.phone ||
    '';
  const secPhone =
    loc.contactPersonSecondPhone ||
    loc.contactPerson?.secPhone ||
    firstContact?.secPhone ||
    '';
  const email =
    loc.contactPersonEmail ||
    loc.contactPerson?.email ||
    firstContact?.email ||
    '';

  return {
    id: String(loc._id || loc.id || ''),
    name: loc.locationName || loc.name || 'مخزن الاستلام',
    cityName,
    districtName,
    firstLine,
    contactName,
    contactPhone,
    secPhone,
    email,
  };
}

export const BostaPickupModal: React.FC<BostaPickupModalProps> = ({
  isOpen,
  onClose,
  settings,
  setSettings,
  orders = [],
  onSuccess,
  businessLocations,
  onManageLocations,
  skipReadinessChecklist = false,
}) => {
  const effectiveLocations = useMemo(() => {
    const propList = Array.isArray(businessLocations) && businessLocations.length > 0 ? businessLocations : null;
    const cfgList =
      Array.isArray(settings?.bostaConfig?.businessLocations) && settings.bostaConfig!.businessLocations!.length > 0
        ? settings.bostaConfig!.businessLocations!
        : [];
    return propList || cfgList;
  }, [businessLocations, settings?.bostaConfig?.businessLocations]);

  const defaultLocation = useMemo(() => {
    if (effectiveLocations.length === 0) return null;
    const defId = settings?.bostaConfig?.defaultBusinessLocationId;
    if (defId) {
      const byId = effectiveLocations.find((l: any) => String(l._id || l.id) === String(defId));
      if (byId) return byId;
    }
    return (
      effectiveLocations.find((l: any) => l.isDefault || l.isDefaultLocation) ||
      effectiveLocations.find((l: any) => l._id && !String(l._id).startsWith('loc_')) ||
      effectiveLocations[0]
    );
  }, [effectiveLocations, settings?.bostaConfig?.defaultBusinessLocationId]);

  const quickDays = useMemo(() => getNextAvailablePickupDays(3), []);

  // Orders prepared in Bosta and ready for courier pickup (exclude delivered/cancelled/returned)
  const readyOrders = useMemo(() => {
    return orders.filter((o) => {
      const hasBostaRef = Boolean(o.bostaTrackingNumber || o.waybillNumber || o.bostaDeliveryId);
      if (!hasBostaRef) return false;
      const st = String(o.status || '').trim();
      const bst = String((o as any).bostaState || '').toLowerCase();
      if (
        st === 'ملغي' ||
        st === 'تم التسليم' ||
        st === 'مرتجع' ||
        bst === 'delivered' ||
        bst === 'canceled' ||
        bst === 'cancelled' ||
        bst === 'terminated'
      ) {
        return false;
      }
      return true;
    });
  }, [orders]);

  // Step 0: Readiness Checklist Modal state
  const [readinessConfirmed, setReadinessConfirmed] = useState<boolean>(skipReadinessChecklist);
  const [isWrappedConfirmed, setIsWrappedConfirmed] = useState<boolean>(false);
  const [isAwbPrintedConfirmed, setIsAwbPrintedConfirmed] = useState<boolean>(false);

  // Step 1: Split Scheduling Form state
  const initialLocFields = extractLocationFields(defaultLocation);
  const [selectedLocationId, setSelectedLocationId] = useState<string>(initialLocFields.id);
  const [scheduledDate, setScheduledDate] = useState<string>(quickDays[0]?.dateStr || new Date().toISOString().split('T')[0]);
  const [scheduledSlot, setScheduledSlot] = useState<string>('10:00 to 13:00');
  const [showMoreDateOptions, setShowMoreDateOptions] = useState<boolean>(false);

  const [pickupAddress, setPickupAddress] = useState<string>(
    initialLocFields.firstLine ||
      settings?.bostaConfig?.pickupAddress?.firstLine ||
      (settings as any)?.storeAddress ||
      'المقر الرئيسي للمتجر'
  );
  const [city, setCity] = useState<string>(
    initialLocFields.cityName || settings?.bostaConfig?.pickupAddress?.city || 'Cairo'
  );
  const [contactName, setContactName] = useState<string>(
    initialLocFields.contactName ||
      settings?.bostaConfig?.pickupAddress?.contactPersonName ||
      settings?.storeName ||
      'مسؤول التجهيز'
  );
  const [contactPhone, setContactPhone] = useState<string>(
    initialLocFields.contactPhone ||
      settings?.bostaConfig?.pickupAddress?.contactPersonPhone ||
      (settings as any)?.storePhone ||
      ''
  );
  const [secPhone, setSecPhone] = useState<string>(initialLocFields.secPhone || '');
  const [contactEmail, setContactEmail] = useState<string>(initialLocFields.email || '');

  const [hasFragileItems, setHasFragileItems] = useState<boolean>(false);
  const [hasBigItems, setHasBigItems] = useState<boolean>(false);
  const [bulkySize, setBulkySize] = useState<'Light Bulky' | 'Heavy Bulky'>('Light Bulky');
  const [repeatedType, setRepeatedType] = useState<'One Time' | 'Daily' | 'Weekly'>('One Time');
  const [notes, setNotes] = useState<string>('');

  // Left Panel: Order Selection & Search
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [orderSearchQuery, setOrderSearchQuery] = useState<string>('');
  const [orderSearchBy, setOrderSearchBy] = useState<'all' | 'tracking' | 'phone' | 'reference'>('tracking');
  const [manualParcelMode, setManualParcelMode] = useState<boolean>(false);
  const [manualNumberOfParcels, setManualNumberOfParcels] = useState<number>(1);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successPickup, setSuccessPickup] = useState<any | null>(null);
  const [showLowParcelFeeWarning, setShowLowParcelFeeWarning] = useState<boolean>(false);

  // Sync defaults when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccessPickup(null);
    setShowLowParcelFeeWarning(false);
    setReadinessConfirmed(skipReadinessChecklist);
    setIsWrappedConfirmed(false);
    setIsAwbPrintedConfirmed(false);

    if (defaultLocation) {
      const f = extractLocationFields(defaultLocation);
      setSelectedLocationId(f.id);
      if (f.firstLine) setPickupAddress(f.firstLine);
      if (f.cityName) setCity(f.cityName);
      if (f.contactName) setContactName(f.contactName);
      if (f.contactPhone) setContactPhone(f.contactPhone);
      setSecPhone(f.secPhone || '');
      setContactEmail(f.email || '');
    }
  }, [isOpen, skipReadinessChecklist]);

  const handleSelectLocation = (locId: string) => {
    setSelectedLocationId(locId);
    const found = effectiveLocations.find((l: any) => String(l._id || l.id) === String(locId));
    if (found) {
      const f = extractLocationFields(found);
      setPickupAddress(f.firstLine || f.name);
      setCity(f.cityName || 'Cairo');
      if (f.contactName) setContactName(f.contactName);
      if (f.contactPhone) setContactPhone(f.contactPhone);
      setSecPhone(f.secPhone || '');
      setContactEmail(f.email || '');
    }
  };

  const filteredOrders = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    if (!q) return readyOrders;
    return readyOrders.filter((o) => {
      const tracking = String(o.bostaTrackingNumber || o.waybillNumber || '').toLowerCase();
      const phone = String(o.customerPhone || '').toLowerCase();
      const ref = String(o.orderNumber || o.id || '').toLowerCase();
      const name = String(o.customerName || '').toLowerCase();
      if (orderSearchBy === 'tracking') return tracking.includes(q);
      if (orderSearchBy === 'phone') return phone.includes(q);
      if (orderSearchBy === 'reference') return ref.includes(q);
      return tracking.includes(q) || phone.includes(q) || ref.includes(q) || name.includes(q);
    });
  }, [readyOrders, orderSearchQuery, orderSearchBy]);

  const allFilteredSelected =
    filteredOrders.length > 0 && filteredOrders.every((o) => selectedOrderIds.includes(o.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredOrders.map((o) => o.id));
      setSelectedOrderIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedOrderIds((prev) => {
        const merged = new Set([...prev, ...filteredOrders.map((o) => o.id)]);
        return Array.from(merged);
      });
      setManualParcelMode(false);
    }
  };

  const toggleOrderSelection = (orderId: string) => {
    setManualParcelMode(false);
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const selectedOrdersList = useMemo(
    () => readyOrders.filter((o) => selectedOrderIds.includes(o.id)),
    [readyOrders, selectedOrderIds]
  );

  const selectedTrackingNumbers = useMemo(
    () =>
      selectedOrdersList
        .map((o) => String(o.bostaTrackingNumber || o.waybillNumber || '').trim())
        .filter(Boolean),
    [selectedOrdersList]
  );

  const effectiveParcelCount =
    selectedOrdersList.length > 0 ? selectedOrdersList.length : Math.max(1, Number(manualNumberOfParcels) || 1);

  if (!isOpen) return null;

  const executePickupCreate = async () => {
    const effectivePackageType: 'Normal' | 'Light Bulky' | 'Heavy Bulky' = hasBigItems
      ? bulkySize
      : 'Normal';

    setShowLowParcelFeeWarning(false);
    setLoading(true);
    try {
      const res = await bostaService.createPickup({
        businessLocationId:
          selectedLocationId && !selectedLocationId.startsWith('loc_') ? selectedLocationId : undefined,
        scheduledDate,
        scheduledSlot,
        pickupAddress: {
          firstLine: pickupAddress,
          city,
        },
        contactPerson: {
          name: contactName.trim(),
          phone: contactPhone.trim(),
          ...(secPhone.trim() ? { secPhone: secPhone.trim() } : {}),
          ...(contactEmail.trim() ? { email: contactEmail.trim() } : {}),
        },
        numberOfParcels: effectiveParcelCount,
        packageType: effectivePackageType,
        hasFragileItems,
        hasBigItems,
        ...(selectedTrackingNumbers.length > 0 ? { trackingNumbers: selectedTrackingNumbers } : {}),
        repeatedData: { repeatedType },
        notes: notes.trim() || undefined,
        config: settings?.bostaConfig,
      });

      if (res.success) {
        const pickupData = res.pickup;
        const pickupId = pickupData?._id || pickupData?.id || `pk_${Date.now()}`;
        const puid = pickupData?.puid || pickupId;

        const selectedLocObj = effectiveLocations.find(
          (l: any) => String(l._id || l.id) === String(selectedLocationId)
        );
        const locationLabel = selectedLocObj
          ? `${selectedLocObj.locationName || selectedLocObj.name} (${pickupAddress})`
          : pickupAddress;

        const newPickupRecord: BostaPickupRequest = {
          id: pickupId,
          bostaPickupId: String(puid),
          scheduledDate,
          scheduledSlot,
          status: 'مجدول (Requested)',
          ordersCount: effectiveParcelCount,
          orderIds: selectedOrdersList.map((o) => o.id),
          pickupAddress: locationLabel,
          contactPhone: contactPhone.trim(),
          contactName: contactName.trim(),
          notes: notes.trim(),
          createdAt: new Date().toISOString(),
        };

        if (setSettings) {
          setSettings((prev) => ({
            ...prev,
            bostaPickups: [newPickupRecord, ...(prev.bostaPickups || [])],
          }));
        }

        setSuccessPickup(pickupData || newPickupRecord);
        if (onSuccess) onSuccess(String(puid));
      } else {
        setError(res.error || 'فشل إنشاء إذن الاستلام في خوادم بوسطة');
      }
    } catch (err: any) {
      setError(err.message || 'حدث خطأ غير متوقع أثناء إرسال الطلب');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!contactName.trim()) {
      setError('يرجى إدخال اسم جهة الاتصال للاستلام');
      return;
    }
    if (!contactPhone.trim()) {
      setError('يرجى إدخال رقم هاتف مسؤول الاستلام');
      return;
    }
    if (!selectedLocationId && !pickupAddress.trim()) {
      setError('يرجى اختيار مكان الاستلام أو كتابة العنوان');
      return;
    }
    if (readyOrders.length > 0 && selectedOrdersList.length === 0 && !manualParcelMode) {
      setError('يرجى تحديد أوردر واحد على الأقل من القائمة (أو تفعيل الجدولة اليدوية لعدد الطرود)');
      return;
    }

    if (effectiveParcelCount < 3) {
      setShowLowParcelFeeWarning(true);
      return;
    }

    await executePickupCreate();
  };

  // Step 0: Pre-pickup Readiness Checklist Modal («لنكن مستعدين قبل جدولة الاستلام»)
  if (!readinessConfirmed && !successPickup) {
    const canProceed = isWrappedConfirmed && isAwbPrintedConfirmed;
    return (
      <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-slate-900/70 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200 dir-rtl text-right">
        <motion.div
          initial={{ scale: 0.96, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.96, opacity: 0 }}
          className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
        >
          <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-lg font-black text-slate-800 dark:text-white">
              لنكن مستعدين قبل جدولة الاستلام
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-6 divide-y divide-slate-100 dark:divide-slate-800 space-y-4">
            {/* Check 1: Packaging */}
            <div className="flex items-start justify-between gap-4 pt-1">
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 p-2 rounded-xl ${
                    isWrappedConfirmed
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                      : 'bg-teal-50 text-teal-600 dark:bg-teal-950/40 dark:text-teal-400'
                  }`}
                >
                  <Package size={20} />
                </div>
                <div>
                  <p
                    className={`text-sm font-black transition ${
                      isWrappedConfirmed
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-800 dark:text-white'
                    }`}
                  >
                    هل قمت بتغليف الأوردر؟
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    إذا لم تفعل، يرجى تغليفه ليتم استلامه من المندوب بأمان
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer shrink-0 select-none pt-1">
                <input
                  type="checkbox"
                  checked={isWrappedConfirmed}
                  onChange={(e) => setIsWrappedConfirmed(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600 accent-emerald-600 cursor-pointer"
                />
                <span
                  className={`text-xs font-black ${
                    isWrappedConfirmed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  نعم، قمت بالتغليف
                </span>
              </label>
            </div>

            {/* Check 2: AWB Print */}
            <div className="flex items-start justify-between gap-4 pt-5">
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 p-2 rounded-xl ${
                    isAwbPrintedConfirmed
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                      : 'bg-teal-50 text-teal-600 dark:bg-teal-950/40 dark:text-teal-400'
                  }`}
                >
                  <Printer size={20} />
                </div>
                <div>
                  <p
                    className={`text-sm font-black transition ${
                      isAwbPrintedConfirmed
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-800 dark:text-white'
                    }`}
                  >
                    هل قمت بطباعة بوليصة الشحن؟
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    إذا لم تفعل، يرجى طباعتها ولصقها على الطرد ليتم الاستلام
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer shrink-0 select-none pt-1">
                <input
                  type="checkbox"
                  checked={isAwbPrintedConfirmed}
                  onChange={(e) => setIsAwbPrintedConfirmed(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600 accent-emerald-600 cursor-pointer"
                />
                <span
                  className={`text-xs font-black ${
                    isAwbPrintedConfirmed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  نعم، قمت بالطباعة
                </span>
              </label>
            </div>
          </div>

          <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="text-[11px] font-bold text-slate-400">
              {readyOrders.length > 0
                ? `${readyOrders.length} شحنة جاهزة ببوليصة بوسطة`
                : 'جدولة استلام يدوي أو مخصص'}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!canProceed}
                onClick={() => setReadinessConfirmed(true)}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400/50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black shadow transition"
              >
                تأكيد
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200 dir-rtl text-right">
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        className="bg-white dark:bg-slate-900 w-full max-w-5xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-l from-teal-50/70 to-white dark:from-slate-800 dark:to-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-md shadow-teal-600/20">
              <Calendar size={20} />
            </div>
            <div>
              <h3 className="font-black text-slate-800 dark:text-white text-base sm:text-lg">
                جدولة استلام
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                أدخل بيانات الاستلام وحدد الأوردرات المطلوب استلامها
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Success View */}
        {successPickup ? (
          <div className="p-8 overflow-y-auto text-center space-y-5 flex-1">
            <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 size={36} />
            </div>
            <div>
              <h4 className="text-lg font-black text-slate-800 dark:text-white">
                تم جدولة إذن الاستلام بنجاح في بوسطة!
              </h4>
              <p className="text-xs text-slate-500 font-mono mt-1">
                رقم طلب الاستلام: #{successPickup.puid || successPickup._id || successPickup.id || 'معتمد'}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto space-y-2.5 text-right">
              <div className="flex justify-between">
                <span className="text-slate-400">تاريخ الحضور:</span>
                <span className="font-bold font-mono">{scheduledDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">الفترة الزمنية:</span>
                <span className="font-bold">{scheduledSlot}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">مكان الاستلام:</span>
                <span className="font-bold">{pickupAddress}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">جهة الاتصال:</span>
                <span className="font-bold">{contactName} ({contactPhone})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">عدد الطرود المجدولة:</span>
                <span className="font-black text-teal-600">{effectiveParcelCount} طرد</span>
              </div>
              {(hasFragileItems || hasBigItems) && (
                <div className="flex justify-between">
                  <span className="text-slate-400">تنبيهات الشحنة:</span>
                  <span className="font-bold text-amber-600">
                    {[hasFragileItems ? 'قابل للكسر' : '', hasBigItems ? `عناصر كبيرة (${bulkySize})` : '']
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black shadow-lg transition"
            >
              تم، إغلاق النافذة
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
            {/* Split Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {error && (
                <div className="mb-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Right Column (in RTL): Pickup Details */}
                <div className="lg:col-span-5 space-y-4">
                  {/* مكان الاستلام */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <MapPin size={14} className="text-teal-600" /> مكان الاستلام
                      </label>
                      {onManageLocations && (
                        <button
                          type="button"
                          onClick={onManageLocations}
                          className="text-[11px] font-bold text-teal-600 hover:text-teal-700 dark:text-teal-400 flex items-center gap-1 transition"
                        >
                          <SettingsIcon size={12} /> إدارة الأماكن
                        </button>
                      )}
                    </div>

                    {effectiveLocations.length > 0 ? (
                      <select
                        value={selectedLocationId}
                        onChange={(e) => handleSelectLocation(e.target.value)}
                        className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                      >
                        {effectiveLocations.map((loc: any, idx: number) => {
                          const f = extractLocationFields(loc);
                          const isDef =
                            Boolean(loc.isDefault || loc.isDefaultLocation) ||
                            String(f.id) === String(settings?.bostaConfig?.defaultBusinessLocationId || '');
                          return (
                            <option key={f.id || idx} value={f.id}>
                              {f.name} ({[f.cityName, f.districtName].filter(Boolean).join('، ')})
                              {isDef ? ' — أساسي' : ''}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <input
                        type="text"
                        required
                        value={pickupAddress}
                        onChange={(e) => setPickupAddress(e.target.value)}
                        placeholder="أدخل عنوان استلام الشحنات بالكامل"
                        className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    )}
                  </div>

                  {/* ميعاد الاستلام: 3 quick date buttons */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Calendar size={14} className="text-teal-600" /> ميعاد الاستلام
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowMoreDateOptions((prev) => !prev)}
                        className="text-[11px] font-bold text-slate-500 hover:text-teal-600 transition"
                      >
                        {showMoreDateOptions ? 'إخفاء الموعد المخصص' : 'موعد وفترة مخصصة'}
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {quickDays.map((day) => {
                        const active = scheduledDate === day.dateStr;
                        return (
                          <button
                            key={day.dateStr}
                            type="button"
                            onClick={() => setScheduledDate(day.dateStr)}
                            className={`py-2.5 px-2 rounded-xl text-[11px] font-black border transition text-center ${
                              active
                                ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-500 text-teal-700 dark:text-teal-300 shadow-sm'
                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-teal-300'
                            }`}
                          >
                            {day.label}
                          </button>
                        );
                      })}
                    </div>

                    {showMoreDateOptions && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-500 block">تاريخ مخصص</span>
                          <input
                            type="date"
                            value={scheduledDate}
                            onChange={(e) => setScheduledDate(e.target.value)}
                            className="w-full p-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-bold dark:text-white outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-500 block">الفترة الزمنية</span>
                          <select
                            value={scheduledSlot}
                            onChange={(e) => setScheduledSlot(e.target.value)}
                            className="w-full p-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-bold dark:text-white outline-none"
                          >
                            <option value="10:00 to 13:00">10:00 ص - 01:00 م</option>
                            <option value="13:00 to 16:00">01:00 م - 04:00 م</option>
                            <option value="16:00 to 19:00">04:00 م - 07:00 م</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-500 block">التكرار</span>
                          <select
                            value={repeatedType}
                            onChange={(e) => setRepeatedType(e.target.value as any)}
                            className="w-full p-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-bold dark:text-white outline-none"
                          >
                            <option value="One Time">مرة واحدة</option>
                            <option value="Daily">يومياً</option>
                            <option value="Weekly">أسبوعياً</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* جهة الاتصال */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <User size={14} className="text-teal-600" /> جهة الاتصال
                      </label>
                      {onManageLocations && (
                        <button
                          type="button"
                          onClick={onManageLocations}
                          className="text-[11px] font-bold text-teal-600 hover:text-teal-700 dark:text-teal-400 flex items-center gap-1 transition"
                        >
                          إعدادات جهات الاتصال <ArrowLeft size={11} />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="relative">
                        <User size={13} className="absolute right-3 top-3 text-slate-400 pointer-events-none" />
                        <input
                          type="text"
                          required
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="اسم مسؤول التسليم"
                          className="w-full pr-8 pl-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div className="relative">
                        <Phone size={13} className="absolute right-3 top-3 text-slate-400 pointer-events-none" />
                        <input
                          type="text"
                          required
                          dir="ltr"
                          value={contactPhone}
                          onChange={(e) => setContactPhone(e.target.value)}
                          placeholder="+201xxxxxxxxx"
                          className="w-full pr-8 pl-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500 text-right"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      تأكد من أن رقم هذا الشخص يحتوي على واتساب ومتاح لاستلام الشحنة.
                    </p>
                  </div>

                  {/* خيارات الشحنة: Fragile & Big Items */}
                  <div className="space-y-2.5">
                    <label
                      className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition ${
                        hasFragileItems
                          ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700'
                          : 'bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="p-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-600">
                          <Wine size={15} />
                        </span>
                        <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                          يوجد عناصر قابلة للكسر
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={hasFragileItems}
                        onChange={(e) => setHasFragileItems(e.target.checked)}
                        className="w-4 h-4 rounded accent-teal-600 cursor-pointer"
                      />
                    </label>

                    <div
                      className={`rounded-xl border transition ${
                        hasBigItems
                          ? 'bg-indigo-50/60 dark:bg-indigo-950/20 border-indigo-300 dark:border-indigo-700'
                          : 'bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <label className="flex items-center justify-between p-3 cursor-pointer">
                        <div className="flex items-center gap-2.5">
                          <span className="p-1.5 rounded-lg bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600">
                            <Scale size={15} />
                          </span>
                          <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                            يوجد عناصر كبيرة
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={hasBigItems}
                          onChange={(e) => setHasBigItems(e.target.checked)}
                          className="w-4 h-4 rounded accent-teal-600 cursor-pointer"
                        />
                      </label>

                      {hasBigItems && (
                        <div className="px-3 pb-3 pt-1 flex items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-500">تصنيف الحجم:</span>
                          <select
                            value={bulkySize}
                            onChange={(e) => setBulkySize(e.target.value as any)}
                            className="flex-1 p-1.5 text-xs bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-lg font-bold dark:text-white outline-none"
                          >
                            <option value="Light Bulky">كبير خفيف (Light Bulky)</option>
                            <option value="Heavy Bulky">كبير ثقيل (Heavy Bulky)</option>
                          </select>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ملاحظات (اختياري) */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      ملاحظات <span className="text-[11px] font-normal text-slate-400">اختياري</span>
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="مثال: يرجى إبلاغ المندوب بالحضور قبل الظهر."
                      className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>

                {/* Left Column (in RTL): «الأوردرات الجديدة» Order Selection Table */}
                <div className="lg:col-span-7 bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h4 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                      <Truck size={16} className="text-teal-600" />
                      الأوردرات الجديدة
                      <span className="px-2 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 text-[11px] font-mono">
                        {filteredOrders.length}
                      </span>
                    </h4>

                    <button
                      type="button"
                      disabled={filteredOrders.length === 0}
                      onClick={toggleSelectAllFiltered}
                      className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-teal-400 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-black transition disabled:opacity-40"
                    >
                      {allFilteredSelected ? 'إلغاء تحديد الكل' : 'تحديد كل الأوردرات'}
                    </button>
                  </div>

                  {/* Search bar + Search-by selector */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={orderSearchBy}
                      onChange={(e) => setOrderSearchBy(e.target.value as any)}
                      className="sm:w-36 p-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="tracking">رقم التتبع</option>
                      <option value="phone">رقم التليفون</option>
                      <option value="reference">مرجع الطلب</option>
                      <option value="all">بحث شامل</option>
                    </select>
                    <div className="relative flex-1">
                      <Search size={14} className="absolute right-3 top-2.5 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={orderSearchQuery}
                        onChange={(e) => setOrderSearchQuery(e.target.value)}
                        placeholder="ابحث عن أوردر..."
                        className="w-full pr-9 pl-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  {/* Orders Table */}
                  {readyOrders.length === 0 ? (
                    <div className="py-10 px-4 text-center bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 space-y-3">
                      <Package size={32} className="mx-auto text-slate-300 dark:text-slate-600" />
                      <div>
                        <p className="text-xs font-black text-slate-600 dark:text-slate-300">
                          لا توجد أوردرات جاهزة في القائمة حالياً
                        </p>
                        <p className="text-[11px] text-slate-400 mt-1">
                          يمكنك تحديد عدد الطرود يدوياً لاستدعاء المندوب لاستلام الشحنات الجاهزة لديك.
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-2 bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">عدد الطرود:</span>
                        <input
                          type="number"
                          min={1}
                          value={manualNumberOfParcels}
                          onChange={(e) =>
                            setManualNumberOfParcels(Math.max(1, parseInt(e.target.value, 10) || 1))
                          }
                          className="w-16 p-1 text-center text-xs font-mono font-black bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg dark:text-white"
                        />
                      </div>
                    </div>
                  ) : filteredOrders.length === 0 ? (
                    <div className="py-10 text-center bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-400">
                      لا توجد نتائج مطابقة لبحثك
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[340px] overflow-y-auto">
                      <table className="w-full text-xs text-right">
                        <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-black border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
                          <tr>
                            <th className="p-3 w-10 text-center">
                              <button
                                type="button"
                                onClick={toggleSelectAllFiltered}
                                className="text-teal-600 inline-flex items-center justify-center"
                                title="تحديد الكل"
                              >
                                {allFilteredSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                              </button>
                            </th>
                            <th className="p-3">رقم الأوردر</th>
                            <th className="p-3">العميل</th>
                            <th className="p-3">العنوان</th>
                            <th className="p-3">تفاصيل الأوردر</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredOrders.map((ord) => {
                            const isSelected = selectedOrderIds.includes(ord.id);
                            const awb = ord.bostaTrackingNumber || ord.waybillNumber || ord.orderNumber || ord.id.slice(0, 8);
                            const itemsSummary =
                              Array.isArray(ord.items) && ord.items.length > 0
                                ? ord.items.map((it: any) => it.productName || it.name).filter(Boolean).join('، ')
                                : ord.productName || ord.notes || 'طرد متجر';

                            return (
                              <tr
                                key={ord.id}
                                onClick={() => toggleOrderSelection(ord.id)}
                                className={`cursor-pointer transition ${
                                  isSelected
                                    ? 'bg-teal-50/70 dark:bg-teal-950/30'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                }`}
                              >
                                <td className="p-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleOrderSelection(ord.id)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-4 h-4 rounded accent-teal-600 cursor-pointer"
                                  />
                                </td>
                                <td className="p-3 font-mono font-black text-slate-800 dark:text-white">
                                  {awb}
                                </td>
                                <td className="p-3">
                                  <div className="font-bold text-slate-800 dark:text-slate-200">
                                    {ord.customerName || 'عميل'}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                                    {ord.customerPhone || '—'}
                                  </div>
                                </td>
                                <td className="p-3">
                                  <div className="font-bold text-slate-700 dark:text-slate-300">
                                    {ord.governorate || '—'}
                                  </div>
                                  <div className="text-[11px] text-slate-400 truncate max-w-[140px]">
                                    {ord.customerAddress || '—'}
                                  </div>
                                </td>
                                <td className="p-3">
                                  <div className="font-mono font-black text-slate-800 dark:text-white">
                                    {ord.totalPrice || 0} ج.م
                                  </div>
                                  <div
                                    className="text-[11px] text-teal-600 dark:text-teal-400 truncate max-w-[150px]"
                                    title={itemsSummary}
                                  >
                                    {itemsSummary}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {readyOrders.length > 0 && selectedOrdersList.length === 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={manualParcelMode}
                          onChange={(e) => setManualParcelMode(e.target.checked)}
                          className="w-4 h-4 rounded accent-teal-600 cursor-pointer"
                        />
                        <span>أو جدولة بعدد طرود يدوي بدون ربط أوردرات</span>
                      </label>
                      {manualParcelMode && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-500">العدد:</span>
                          <input
                            type="number"
                            min={1}
                            value={manualNumberOfParcels}
                            onChange={(e) =>
                              setManualNumberOfParcels(Math.max(1, parseInt(e.target.value, 10) || 1))
                            }
                            className="w-16 p-1 text-center text-xs font-mono font-black bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg dark:text-white"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer Bar */}
            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-black">
                {readyOrders.length > 0 && selectedOrdersList.length === 0 && !manualParcelMode ? (
                  <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle size={15} />
                    الأوردرات المحددة (0/{filteredOrders.length})
                  </span>
                ) : (
                  <>
                    <span className="text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
                      <CheckCircle2 size={15} />
                      {selectedOrdersList.length > 0
                        ? `الأوردرات المحددة (${selectedOrdersList.length}/${filteredOrders.length})`
                        : `عدد الطرود المجدولة: ${effectiveParcelCount} طرد`}
                    </span>
                    {effectiveParcelCount < 3 && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                        أقل من 3 شحنات (تُطبق رسوم استلام 70 ج.م)
                      </span>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={
                    loading ||
                    (readyOrders.length > 0 && selectedOrdersList.length === 0 && !manualParcelMode)
                  }
                  className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400/50 disabled:cursor-not-allowed text-white font-black rounded-xl text-xs shadow-lg transition flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="animate-spin" size={16} /> جاري الجدولة...
                    </>
                  ) : (
                    'جدولة استلام'
                  )}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Low-Parcel (< 3 shipments) Fee Warning Overlay matching Bosta */}
        {showLowParcelFeeWarning && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-500 flex items-center justify-center mx-auto border border-amber-200 dark:border-amber-800">
                <AlertTriangle size={24} />
              </div>

              <div className="space-y-2">
                <h4 className="text-base font-black text-slate-800 dark:text-white">
                  تسليم 3 شحنات أو أقل!
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  رسوم الاستلام <span className="font-black text-amber-600">70 ج.م</span> في حالة استلام المندوب أقل من 3 شحنات، اختار تسليم شحنات أكثر لتفادي دفع الرسوم.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => executePickupCreate()}
                  disabled={loading}
                  className="py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black shadow transition disabled:opacity-50"
                >
                  تأكيد الاستلام
                </button>
                <button
                  type="button"
                  onClick={() => setShowLowParcelFeeWarning(false)}
                  className="py-2.5 px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition"
                >
                  رجوع
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </motion.div>
    </div>
  );
};
