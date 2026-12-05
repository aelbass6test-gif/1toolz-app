import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  X,
  Truck,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  MessageCircle,
  Copy,
  Check,
  User,
  Phone,
  Printer,
  MapPin,
  PackageCheck,
  Clock,
  SlidersHorizontal,
  Trash2,
  CheckCircle2,
  Send,
  Save,
  Lock,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import { BostaConfig, Order } from '../types';
import { bostaService } from '../utils/bostaService';
import { turboService, TurboConfig } from '../utils/turboService';
import {
  buildCustomerWhatsAppMessage,
  extractNormalizedTimeline,
  extractTrackingSummary,
  TrackingTone,
  WhatsAppMessageTemplateType,
} from '../utils/trackingHelpers';
import { getOrderCarrierActions } from '../utils/orderActionRules';

interface BostaTrackingModalProps {
  isOpen: boolean;
  onClose: () => void;
  trackingNumber: string;
  orderNumber?: string;
  customerName?: string;
  customerPhone?: string;
  totalPrice?: number;
  apiKey?: string;
  carrier?: string;
  turboApiKey?: string;
  turboConfig?: TurboConfig;
  order?: Order | null;
  bostaConfig?: BostaConfig;
  isStaging?: boolean;
  storeName?: string;
  onSyncOrderStatus?: (order: Order) => Promise<void> | void;
  onPrintAwb?: (order: Order, awbType?: 'A4' | 'A6') => Promise<void> | void;
  onCancelShipment?: (order: Order) => Promise<void> | void;
  onOrderUpdated?: (updatedOrder: Order) => void;
  initialTab?: 'tracking' | 'notify' | 'manage';
}

type ModalTab = 'tracking' | 'notify' | 'manage';

const TONE_CLASSES: Record<TrackingTone, string> = {
  neutral: 'text-slate-700 dark:text-slate-200',
  info: 'text-indigo-600 dark:text-indigo-400',
  warning: 'text-amber-600 dark:text-amber-400',
  success: 'text-emerald-600 dark:text-emerald-400',
  danger: 'text-rose-600 dark:text-rose-400',
};

const TONE_BANNER_CLASSES: Record<TrackingTone, string> = {
  neutral: 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800',
  info: 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200/80 dark:border-indigo-900/50',
  warning: 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-900/50',
  success: 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-900/50',
  danger: 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/50',
};

const PROGRESS_STAGES: Array<{ step: 1 | 2 | 3 | 4; label: string }> = [
  { step: 1, label: 'إنشاء البوليصة' },
  { step: 2, label: 'الاستلام والفرز' },
  { step: 3, label: 'مع المندوب' },
  { step: 4, label: 'التسليم / النهائي' },
];

export const BostaTrackingModal: React.FC<BostaTrackingModalProps> = ({
  isOpen,
  onClose,
  trackingNumber,
  orderNumber,
  customerName,
  customerPhone,
  totalPrice,
  apiKey,
  carrier,
  turboApiKey,
  turboConfig,
  order,
  bostaConfig,
  isStaging,
  storeName,
  onSyncOrderStatus,
  onPrintAwb,
  onCancelShipment,
  onOrderUpdated,
  initialTab = 'tracking',
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [trackData, setTrackData] = useState<any>(null);

  const [copiedKey, setCopiedKey] = useState<'url' | 'awb' | 'courier' | 'msg' | null>(null);
  const [waTemplate, setWaTemplate] = useState<WhatsAppMessageTemplateType>('tracking');
  const [waCustomMessage, setWaCustomMessage] = useState<string>('');
  const [showRawTimeline, setShowRawTimeline] = useState<boolean>(false);

  // Carrier management state
  const [syncingStatus, setSyncingStatus] = useState<boolean>(false);
  const [printingFormat, setPrintingFormat] = useState<'A4' | 'A6' | null>(null);
  const [updatingBosta, setUpdatingBosta] = useState<boolean>(false);
  const [cancellingCarrier, setCancellingCarrier] = useState<boolean>(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Edit shipment fields (Bosta PUT /deliveries/:id)
  const [editCod, setEditCod] = useState<string>('');
  const [editCustomerName, setEditCustomerName] = useState<string>('');
  const [editCustomerPhone, setEditCustomerPhone] = useState<string>('');
  const [editCustomerSecondPhone, setEditCustomerSecondPhone] = useState<string>('');
  const [editCustomerAddress, setEditCustomerAddress] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editAllowOpen, setEditAllowOpen] = useState<boolean>(true);

  const resolvedCarrier = carrier || order?.shippingCompany || '';
  const isTurbo = Boolean(
    (resolvedCarrier &&
      (resolvedCarrier.toLowerCase().includes('turbo') ||
        resolvedCarrier.includes('تربو') ||
        resolvedCarrier.includes('توربو'))) ||
      order?.turboTrackingNumber
  );

  const effectiveBostaKey = apiKey || bostaConfig?.apiKey;
  const effectiveIsStaging = Boolean(isStaging || bostaConfig?.environment === 'staging');
  const carrierDisplayName = isTurbo ? 'تربو (Turbo)' : 'بوسطة (Bosta)';
  const trackingUrl = isTurbo
    ? `https://client.turbocourier.net/`
    : bostaService.getTrackingUrl(trackingNumber);

  const effectiveCustomerName = customerName || order?.customerName;
  const effectiveCustomerPhone = customerPhone || order?.customerPhone;
  const effectiveOrderNumber = orderNumber || (order ? String(order.orderNumber || order.id) : undefined);
  const effectiveTotalPrice = totalPrice ?? order?.totalPrice;
  const carrierActions = order ? getOrderCarrierActions(order) : null;

  const copyText = (text: string, key: 'url' | 'awb' | 'courier' | 'msg') => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 2000);
  };

  const fetchTracking = async () => {
    if (!trackingNumber) return;
    setLoading(true);
    setError(null);
    try {
      if (isTurbo) {
        const configToUse =
          turboConfig ||
          (turboApiKey
            ? { apiToken: turboApiKey }
            : effectiveBostaKey
            ? { apiToken: effectiveBostaKey }
            : undefined);
        const res = await turboService.trackShipment(trackingNumber, configToUse);
        if (res.success && res.trackingInfo) {
          setTrackData(res.trackingInfo);
        } else {
          setError(res.error || 'تعذر جلب تفاصيل التتبع من خوادم تربو');
        }
      } else {
        const res = await bostaService.trackShipment(trackingNumber, effectiveBostaKey, effectiveIsStaging);
        if (res.success && res.tracking) {
          setTrackData(res.tracking);
        } else {
          setError(res.error || 'تعذر جلب تفاصيل التتبع من خوادم بوسطة');
        }
      }
    } catch (err: any) {
      setError(err.message || 'خطأ في الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && trackingNumber) {
      setActiveTab(initialTab || 'tracking');
      setActionFeedback(null);
      setConfirmCancelOpen(false);
      fetchTracking();
    }
  }, [isOpen, trackingNumber, resolvedCarrier, initialTab]);

  const summary = useMemo(
    () => extractTrackingSummary(trackData, order, isTurbo),
    [trackData, order, isTurbo]
  );

  const timeline = useMemo(
    () => extractNormalizedTimeline(trackData, (order as any)?.shipmentTimeline, isTurbo),
    [trackData, order, isTurbo]
  );

  // Keep WhatsApp composer synced with selected template and loaded tracking summary
  useEffect(() => {
    setWaCustomMessage(
      buildCustomerWhatsAppMessage(waTemplate, {
        customerName: effectiveCustomerName,
        orderNumber: effectiveOrderNumber,
        trackingNumber,
        trackingUrl,
        carrierDisplayName,
        totalPrice: summary.codAmount ?? effectiveTotalPrice,
        storeName,
        courierPhone: summary.courierPhone,
      })
    );
  }, [
    waTemplate,
    effectiveCustomerName,
    effectiveOrderNumber,
    trackingNumber,
    trackingUrl,
    carrierDisplayName,
    summary.codAmount,
    effectiveTotalPrice,
    storeName,
    summary.courierPhone,
  ]);

  // Pre-fill Bosta edit fields when tracking/order arrives
  useEffect(() => {
    const codVal = summary.codAmount ?? order?.totalAmountOverride ?? effectiveTotalPrice;
    setEditCod(codVal !== undefined ? String(codVal) : '');
    setEditCustomerName(summary.receiverName || effectiveCustomerName || '');
    setEditCustomerPhone(summary.receiverPhone || effectiveCustomerPhone || '');
    setEditCustomerSecondPhone(summary.receiverSecondPhone || order?.customerPhone2 || '');
    setEditCustomerAddress(summary.dropOffAddressLine || order?.customerAddress || '');
    setEditNotes(summary.notes || '');
    setEditAllowOpen(summary.allowToOpenPackage !== false);
  }, [
    summary.codAmount,
    summary.receiverName,
    summary.receiverPhone,
    summary.receiverSecondPhone,
    summary.dropOffAddressLine,
    summary.notes,
    summary.allowToOpenPackage,
    effectiveTotalPrice,
    effectiveCustomerName,
    effectiveCustomerPhone,
    order?.totalAmountOverride,
    order?.customerPhone2,
    order?.customerAddress,
    isOpen,
  ]);

  // Sync live carrier deliveryAttempts, delivery ID, exception reason, and promise date back to the order record automatically
  useEffect(() => {
    if (loading || !trackData || !order || !onOrderUpdated) return;
    const currentAttempts = Number(order.deliveryAttempts) || 0;
    const nextAttempts = Math.max(currentAttempts, Number(summary.attemptsCount) || 0);
    const nextDeliveryId = summary.bostaDeliveryId || order.bostaDeliveryId;
    const nextReason = summary.translatedExceptionReason || summary.exceptionReason || order.bostaReason;
    const nextPromiseDate = summary.deliveryPromiseDate || order.bostaPromiseDate;
    const nextExceptionCode = summary.exceptionCode !== undefined && summary.exceptionCode !== null ? summary.exceptionCode : order.bostaExceptionCode;
    const nextIsConfirmed = summary.isConfirmedDelivery !== undefined ? summary.isConfirmedDelivery : order.bostaIsConfirmedDelivery;
    const nextDeliveryType = summary.deliveryType || order.bostaDeliveryType;

    const needsAttemptsSync = nextAttempts > currentAttempts;
    const needsDeliveryIdSync = Boolean(nextDeliveryId && nextDeliveryId !== order.bostaDeliveryId);
    const needsReasonSync = Boolean(!isTurbo && nextReason && nextReason !== order.bostaReason);
    const needsPromiseSync = Boolean(!isTurbo && nextPromiseDate && nextPromiseDate !== order.bostaPromiseDate);
    const needsExceptionCodeSync = Boolean(!isTurbo && nextExceptionCode !== undefined && nextExceptionCode !== order.bostaExceptionCode);
    const needsConfirmedSync = Boolean(!isTurbo && nextIsConfirmed !== undefined && nextIsConfirmed !== order.bostaIsConfirmedDelivery);
    const needsTypeSync = Boolean(!isTurbo && nextDeliveryType && nextDeliveryType !== order.bostaDeliveryType);

    if (needsAttemptsSync || needsDeliveryIdSync || needsReasonSync || needsPromiseSync || needsExceptionCodeSync || needsConfirmedSync || needsTypeSync) {
      onOrderUpdated({
        ...order,
        ...(needsAttemptsSync ? { deliveryAttempts: nextAttempts } : {}),
        ...(needsDeliveryIdSync ? { bostaDeliveryId: nextDeliveryId } : {}),
        ...(needsReasonSync ? { bostaReason: nextReason } : {}),
        ...(needsPromiseSync ? { bostaPromiseDate: nextPromiseDate } : {}),
        ...(needsExceptionCodeSync ? { bostaExceptionCode: nextExceptionCode } : {}),
        ...(needsConfirmedSync ? { bostaIsConfirmedDelivery: nextIsConfirmed } : {}),
        ...(needsTypeSync ? { bostaDeliveryType: nextDeliveryType } : {}),
      });
    }
  }, [
    loading,
    trackData,
    summary.attemptsCount,
    summary.bostaDeliveryId,
    summary.translatedExceptionReason,
    summary.exceptionReason,
    summary.deliveryPromiseDate,
    summary.exceptionCode,
    summary.isConfirmedDelivery,
    summary.deliveryType,
    isTurbo,
    order,
    onOrderUpdated,
  ]);

  if (!isOpen) return null;

  const formatWaUrl = (phone?: string, message?: string) => {
    let cleanPhone = (phone || '').replace(/\D/g, '');
    if (cleanPhone.startsWith('01') && cleanPhone.length === 11) {
      cleanPhone = `2${cleanPhone}`;
    } else if (cleanPhone.startsWith('00')) {
      cleanPhone = cleanPhone.slice(2);
    }
    const textParam = message ? `?text=${encodeURIComponent(message)}` : '';
    return cleanPhone ? `https://wa.me/${cleanPhone}${textParam}` : `https://wa.me/${textParam}`;
  };

  const customerWaUrl = formatWaUrl(effectiveCustomerPhone, waCustomMessage);
  const courierWaUrl = summary.courierPhone
    ? formatWaUrl(
        summary.courierPhone,
        `السلام عليكم، بخصوص شحنة ${effectiveOrderNumber ? `#${effectiveOrderNumber}` : ''} بوليصة رقم ${trackingNumber}`
      )
    : undefined;

  const handleSyncOrderNow = async () => {
    if (!order || !onSyncOrderStatus) return;
    if (carrierActions && !carrierActions.canSyncWithCarrier) {
      setActionFeedback({ type: 'info', text: 'تم إغلاق مزامنة الحالة لأن الطلب موثق آلياً من الشيت أو في حالة نهائية.' });
      return;
    }
    setSyncingStatus(true);
    setActionFeedback(null);
    try {
      await onSyncOrderStatus(order);
      setActionFeedback({ type: 'success', text: 'تمت مزامنة حالة الطلب مع شركة الشحن.' });
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'تعذر مزامنة حالة الطلب.' });
    } finally {
      setSyncingStatus(false);
    }
  };

  const triggerPdfDownload = (base64OrUrl: string, filename: string) => {
    if (base64OrUrl.startsWith('http://') || base64OrUrl.startsWith('https://')) {
      const a = document.createElement('a');
      a.href = base64OrUrl;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    const cleanBase64 = base64OrUrl.replace(/^data:application\/pdf;base64,/, '');
    const byteCharacters = atob(cleanBase64);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const blob = new Blob([new Uint8Array(byteNumbers)], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  };

  const handlePrintFormat = async (format: 'A4' | 'A6') => {
    if (carrierActions && !carrierActions.canPrintShippingWaybill) {
      setActionFeedback({ type: 'info', text: 'طباعة البوليصة متوقفة للطلبات المسوّاة بالشيت أو المنتهية.' });
      return;
    }
    setPrintingFormat(format);
    setActionFeedback(null);
    try {
      if (order && onPrintAwb) {
        await onPrintAwb(order, format);
        setActionFeedback({ type: 'success', text: `تم فتح بوليصة الشحن (${format}).` });
        return;
      }

      if (isTurbo) {
        const res = await turboService.getAwb(trackingNumber, turboConfig, order || undefined);
        if (res.success && res.data) {
          triggerPdfDownload(res.data, `turbo-awb-${trackingNumber}.pdf`);
          setActionFeedback({ type: 'success', text: 'تم تحميل بوليصة تربو بنجاح.' });
        } else {
          setActionFeedback({ type: 'error', text: res.error || 'تعذر جلب بوليصة تربو.' });
        }
      } else {
        const deliveryKey = summary.bostaDeliveryId || trackingNumber;
        const res = await bostaService.getAwb(
          deliveryKey,
          effectiveBostaKey,
          effectiveIsStaging,
          format,
          'ar'
        );
        if (res.success && res.data) {
          triggerPdfDownload(res.data, `bosta-awb-${trackingNumber}-${format}.pdf`);
          setActionFeedback({ type: 'success', text: `تم تحميل بوليصة بوسطة (${format}) بنجاح.` });
        } else {
          setActionFeedback({ type: 'error', text: res.error || 'تعذر جلب البوليصة من بوسطة.' });
        }
      }
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'حدث خطأ أثناء جلب البوليصة.' });
    } finally {
      setPrintingFormat(null);
    }
  };

  const handleSaveBostaUpdates = async () => {
    if (isTurbo) return;
    const deliveryTarget = summary.bostaDeliveryId || order?.bostaDeliveryId || trackingNumber;
    const parsedCod = Number(editCod);
    if (editCod.trim() !== '' && (!Number.isFinite(parsedCod) || parsedCod < 0)) {
      setActionFeedback({ type: 'error', text: 'يرجى إدخال مبلغ تحصيل صحيح.' });
      return;
    }

    const cleanName = editCustomerName.trim();
    const cleanPhone = editCustomerPhone.trim();
    const cleanSecondPhone = editCustomerSecondPhone.trim();
    const cleanAddress = editCustomerAddress.trim();

    if (!cleanName || !cleanPhone) {
      setActionFeedback({ type: 'error', text: 'يرجى إدخال اسم العميل ورقم الهاتف الأساسي.' });
      return;
    }

    setUpdatingBosta(true);
    setActionFeedback(null);
    try {
      const nameParts = cleanName.split(/\s+/);
      const firstName = nameParts[0] || cleanName;
      const lastName = nameParts.slice(1).join(' ') || '.';

      const payload: Record<string, any> = {
        allowToOpenPackage: editAllowOpen,
        notes: editNotes.trim(),
        receiver: {
          firstName,
          lastName,
          phone: cleanPhone,
          ...(cleanSecondPhone ? { secondPhone: cleanSecondPhone } : {}),
        },
        ...(cleanAddress
          ? {
              dropOffAddress: {
                ...(trackData?.dropOffAddress || {}),
                firstLine: cleanAddress,
              },
            }
          : {}),
      };
      if (editCod.trim() !== '') {
        payload.cod = parsedCod;
      }

      const configPayload: Partial<BostaConfig> = {
        ...(bostaConfig || {}),
        apiKey: effectiveBostaKey || bostaConfig?.apiKey || '',
        environment: effectiveIsStaging ? 'staging' : 'production',
      };

      const res = await bostaService.updateDelivery(deliveryTarget, payload, configPayload);
      if (res.success) {
        if (order && onOrderUpdated) {
          const nowIso = new Date().toISOString();
          onOrderUpdated({
            ...order,
            totalPrice: editCod.trim() !== '' ? parsedCod : order.totalPrice,
            ...(editCod.trim() !== '' ? { totalAmountOverride: parsedCod } : {}),
            customerName: cleanName,
            customerPhone: cleanPhone,
            ...(cleanSecondPhone ? { customerPhone2: cleanSecondPhone } : {}),
            ...(cleanAddress ? { customerAddress: cleanAddress } : {}),
            notes: editNotes.trim(),
            ...({ allowOpenShipment: editAllowOpen } as any),
            bostaDeliveryId: (res as any).bostaDeliveryId || summary.bostaDeliveryId || order.bostaDeliveryId,
            updatedAt: nowIso,
            auditLogs: [
              ...(order.auditLogs || []),
              {
                id: `log_bosta_upd_${Date.now()}`,
                action: 'تحديث بيانات البوليصة الحية في بوسطة',
                details: `تم تعديل البوليصة #${trackingNumber} مباشرة في بوسطة (COD: ${editCod} ج.م، العميل: ${cleanName} - ${cleanPhone})`,
                timestamp: nowIso,
                userEmail: 'تحديث بوسطة المباشر',
              },
            ],
          });
        }
        setActionFeedback({ type: 'success', text: 'تم تحديث بيانات البوليصة (COD / العميل / العنوان) على خوادم بوسطة وفي الطلب بنجاح.' });
        await fetchTracking();
      } else {
        setActionFeedback({ type: 'error', text: res.error || 'تعذر تعديل الشحنة في بوسطة.' });
      }
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'حدث خطأ أثناء تعديل الشحنة.' });
    } finally {
      setUpdatingBosta(false);
    }
  };

  const handleConfirmTerminate = async () => {
    if (order && onCancelShipment) {
      setCancellingCarrier(true);
      try {
        await onCancelShipment(order);
        onClose();
      } finally {
        setCancellingCarrier(false);
      }
      return;
    }

    setCancellingCarrier(true);
    setActionFeedback(null);
    try {
      if (isTurbo && turboConfig) {
        const res = await turboService.cancelShipment(trackingNumber, turboConfig);
        if (res.success) {
          setActionFeedback({ type: 'success', text: 'تم إلغاء الشحنة في تربو بنجاح.' });
          setConfirmCancelOpen(false);
          await fetchTracking();
        } else {
          setActionFeedback({ type: 'error', text: res.error || 'تعذر إلغاء الشحنة في تربو.' });
        }
      } else {
        const deliveryTarget = summary.bostaDeliveryId || trackingNumber;
        const res = await bostaService.terminateDelivery(deliveryTarget, {
          ...(bostaConfig || ({} as BostaConfig)),
          apiKey: effectiveBostaKey || bostaConfig?.apiKey || '',
          environment: effectiveIsStaging ? 'staging' : 'production',
        });
        if (res.success) {
          setActionFeedback({ type: 'success', text: 'تم إلغاء البوليصة في بوسطة بنجاح.' });
          setConfirmCancelOpen(false);
          await fetchTracking();
        } else {
          setActionFeedback({ type: 'error', text: res.error || 'تعذر إلغاء الشحنة في بوسطة.' });
        }
      }
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'حدث خطأ أثناء إلغاء الشحنة.' });
    } finally {
      setCancellingCarrier(false);
    }
  };

  const statusNeedsSystemSync = Boolean(
    order &&
      summary.expectedInternalStatus &&
      summary.expectedInternalStatus !== order.status
  );

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/70 dark:bg-black/80 backdrop-blur-sm dir-rtl text-right">
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-6 py-5 bg-slate-50/70 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Truck size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-slate-900 dark:text-slate-100 text-base truncate">
                تتبع شحنة {carrierDisplayName}
              </h3>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mt-1">
                <button
                  type="button"
                  onClick={() => copyText(trackingNumber, 'awb')}
                  className="inline-flex items-center gap-1 font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap"
                  title="نسخ رقم البوليصة"
                >
                  <span>بوليصة {trackingNumber}</span>
                  {copiedKey === 'awb' ? (
                    <Check size={12} className="text-emerald-600" />
                  ) : (
                    <Copy size={12} />
                  )}
                </button>
                {effectiveOrderNumber && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">طلب #{effectiveOrderNumber}</span>
                  </>
                )}
                {effectiveCustomerName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[160px]">{effectiveCustomerName}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة التتبع"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Segmented Navigation Tabs */}
        <div className="px-6 pt-3 pb-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('tracking')}
              className={`flex-1 sm:flex-initial px-4 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                activeTab === 'tracking'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MapPin size={14} />
              <span>التتبع والمسار</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('notify')}
              className={`flex-1 sm:flex-initial px-4 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                activeTab === 'notify'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MessageCircle size={14} />
              <span>إرسال للعميل</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('manage')}
              className={`flex-1 sm:flex-initial px-4 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                activeTab === 'manage'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <SlidersHorizontal size={14} />
              <span>إدارة البوليصة</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {actionFeedback && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                actionFeedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                  : actionFeedback.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span>{actionFeedback.text}</span>
              <button
                type="button"
                onClick={() => setActionFeedback(null)}
                className="text-current opacity-70 hover:opacity-100"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
              <RefreshCw className="animate-spin text-indigo-600" size={28} />
              <p className="text-xs font-bold">
                جاري الاتصال بخوادم {carrierDisplayName} وتحديث مسار الشحنة...
              </p>
            </div>
          ) : error && activeTab === 'tracking' ? (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 flex items-start gap-3 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="shrink-0 mt-0.5" size={18} />
              <div className="text-xs space-y-2">
                <p className="font-bold">تعذر استرجاع التتبع:</p>
                <p>{error}</p>
                <button
                  type="button"
                  onClick={fetchTracking}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs transition inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw size={12} />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            </div>
          ) : activeTab === 'tracking' ? (
            <>
              {/* Current Status + Progress Stepper */}
              <div className={`p-4 rounded-2xl border space-y-4 ${TONE_BANNER_CLASSES[summary.status.tone]}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-bold block mb-0.5">
                      الحالة الحالية في {carrierDisplayName}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-base font-black ${TONE_CLASSES[summary.status.tone]}`}>
                        {summary.status.arabic}
                      </span>
                      {summary.status.raw && summary.status.raw !== summary.status.arabic && (
                        <span className="text-xs text-slate-400 font-mono">
                          ({summary.status.raw})
                        </span>
                      )}
                      {summary.isConfirmedDelivery && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-[11px] font-black">
                          <ShieldCheck size={12} />
                          <span>تسليم مؤكد (OTP)</span>
                        </span>
                      )}
                      {summary.deliveryType && (summary.deliveryType === '30' || summary.deliveryType.toUpperCase() === 'EXCHANGE') && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200 text-[11px] font-bold">
                          شحنة استبدال
                        </span>
                      )}
                      {summary.deliveryType && (['25', 'CRP', 'CUSTOMER_RETURN_PICKUP'].includes(summary.deliveryType.toUpperCase())) && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-purple-100 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-200 text-[11px] font-bold">
                          استلام مرتجع من العميل
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {statusNeedsSystemSync && order && onSyncOrderStatus && (!carrierActions || carrierActions.canSyncWithCarrier) && (
                      <button
                        type="button"
                        onClick={handleSyncOrderNow}
                        disabled={syncingStatus}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
                      >
                        <RefreshCw size={13} className={syncingStatus ? 'animate-spin' : ''} />
                        <span>مزامنة الطلب</span>
                      </button>
                    )}
                    <a
                      href={trackingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-300 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <ExternalLink size={13} />
                      <span>{isTurbo ? 'بوابة تربو' : 'صفحة بوسطة'}</span>
                    </a>
                  </div>
                </div>

                {/* 4-Stage Visual Progress */}
                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  {PROGRESS_STAGES.map((st) => {
                    const reached = summary.status.stage >= st.step;
                    const isDangerFinal =
                      st.step === 4 &&
                      summary.status.stage === 4 &&
                      summary.status.tone === 'danger';
                    const isWarnStep =
                      st.step === summary.status.stage && summary.status.tone === 'warning';
                    const barColor = !reached
                      ? 'bg-slate-200 dark:bg-slate-700'
                      : isDangerFinal
                      ? 'bg-rose-500'
                      : isWarnStep
                      ? 'bg-amber-500'
                      : summary.status.tone === 'success' && st.step === 4
                      ? 'bg-emerald-500'
                      : 'bg-indigo-600';

                    return (
                      <div key={st.step} className="space-y-1.5">
                        <div className={`h-1.5 rounded-full transition-colors ${barColor}`} />
                        <p
                          className={`text-[11px] font-bold truncate ${
                            reached
                              ? 'text-slate-800 dark:text-slate-100'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {st.label}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Exception / Delay Reason & Next Attempt Promise Date Banner */}
              {(summary.translatedExceptionReason || summary.exceptionReason || summary.formattedPromiseDate || summary.attemptsCount >= 2) && (
                <div className={`p-3.5 rounded-2xl border flex flex-col gap-2 text-xs ${
                  summary.attemptsCount >= 2 && summary.status.stage < 4
                    ? 'bg-rose-50/90 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200'
                    : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200'
                }`}>
                  <div className="flex items-start justify-between gap-2.5 flex-wrap">
                    <div className="flex items-start gap-2">
                      <AlertTriangle size={16} className="shrink-0 mt-0.5 text-current" />
                      <div className="space-y-1">
                        {(summary.translatedExceptionReason || summary.exceptionReason) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-black">سبب التعثر / التأجيل من {carrierDisplayName}: </span>
                            <span className="font-bold">{summary.translatedExceptionReason || summary.exceptionReason}</span>
                            {summary.exceptionCode !== undefined && summary.exceptionCode !== null && (
                              <span className="px-1.5 py-0.5 rounded-md bg-white/70 dark:bg-slate-900/60 border border-current/20 font-mono text-[10px] font-black">
                                كود {summary.exceptionCode}
                              </span>
                            )}
                          </div>
                        )}
                        {summary.formattedPromiseDate && (
                          <div className="flex items-center gap-1.5 font-bold">
                            <Clock size={13} />
                            <span>موعد المحاولة القادمة المجدول: {summary.formattedPromiseDate}</span>
                          </div>
                        )}
                        {summary.attemptsCount >= 2 && summary.status.stage < 4 && (
                          <div className="font-black text-rose-700 dark:text-rose-300">
                            تنبيه: الشحنة في المحاولة ({summary.attemptsCount}/3) — تواصل مع العميل أو عدّل بيانات البوليصة قبل التحول لمرتجع نهائي!
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setWaTemplate('followup');
                          setActiveTab('notify');
                        }}
                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition inline-flex items-center gap-1"
                      >
                        <MessageCircle size={12} />
                        <span>متابعة العميل واتساب</span>
                      </button>
                      {!isTurbo && (!carrierActions || carrierActions.canEditCarrierShipment) && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('manage')}
                          className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-bold transition inline-flex items-center gap-1"
                        >
                          <SlidersHorizontal size={12} />
                          <span>تعديل البوليصة الحية</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Live Telemetry Key-Value Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 bg-slate-50/50 dark:bg-slate-800/30">
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    الموقع / الفرع
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                    {summary.currentLocation || 'غير محدد'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    محاولات التوصيل
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 block">
                    {summary.attemptsCount} محاولة
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    مبلغ التحصيل (COD)
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 block">
                    {summary.codAmount !== undefined ? `${summary.codAmount.toLocaleString()} ج.م` : '—'}
                  </span>
                  {summary.goodsAmount !== undefined && summary.goodsAmount > 0 && (
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5 block">
                      قيمة التأمين: {summary.goodsAmount.toLocaleString()} ج.م
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    آخر تحديث
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 block truncate">
                    {summary.formattedLastUpdatedAt || 'الآن'}
                  </span>
                </div>
              </div>

              {/* COD Reconciliation Warning from Bosta Webhook */}
              {summary.webhookCodDiff !== undefined && Math.abs(summary.webhookCodDiff) >= 1 && (
                <div className="p-3.5 rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/90 dark:bg-rose-950/35 text-rose-800 dark:text-rose-200 flex items-start gap-2.5 text-xs">
                  <ShieldAlert size={16} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <div className="space-y-0.5">
                    <p className="font-black">تنبيه فرق تحصيل COD في Webhook بوسطة</p>
                    <p className="font-bold">
                      المبلغ المتوقع بالطلب: {(summary.codAmount ?? 0).toLocaleString()} ج.م · المُحصّل فعلياً في بوسطة: {(summary.webhookCollectedCod ?? 0).toLocaleString()} ج.م · الفارق:{' '}
                      <span className="font-mono font-black">
                        {summary.webhookCodDiff > 0 ? `+${summary.webhookCodDiff}` : summary.webhookCodDiff} ج.م
                      </span>
                    </p>
                  </div>
                </div>
              )}

              {/* Courier Card (if assigned) */}
              {(summary.courierName || summary.courierPhone) && (
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <User size={17} />
                    </div>
                    <div>
                      <p className="text-xs font-black text-slate-900 dark:text-white">
                        مندوب التوصيل: {summary.courierName || 'مندوب التوصيل'}
                      </p>
                      {summary.courierPhone && (
                        <button
                          type="button"
                          onClick={() => copyText(summary.courierPhone!, 'courier')}
                          className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums inline-flex items-center gap-1 hover:text-indigo-600 mt-0.5"
                        >
                          <span>{summary.courierPhone}</span>
                          {copiedKey === 'courier' ? (
                            <Check size={11} className="text-emerald-600" />
                          ) : (
                            <Copy size={11} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  {summary.courierPhone && (
                    <div className="flex items-center gap-2 shrink-0">
                      {courierWaUrl && (
                        <a
                          href={courierWaUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <MessageCircle size={13} />
                          <span>واتساب</span>
                        </a>
                      )}
                      <a
                        href={`tel:${summary.courierPhone}`}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Phone size={13} />
                        <span>اتصال</span>
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* Quick Actions Bar right inside Tracking Tab */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => copyText(trackingUrl, 'url')}
                  className="px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copiedKey === 'url' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                  <span>{copiedKey === 'url' ? 'تم نسخ رابط التتبع' : 'نسخ رابط التتبع'}</span>
                </button>
                <div className="flex items-center gap-2">
                  {(!carrierActions || carrierActions.canPrintShippingWaybill) && (
                    <button
                      type="button"
                      onClick={() => handlePrintFormat('A4')}
                      disabled={printingFormat !== null}
                      className="px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                    >
                      <Printer size={13} />
                      <span>{printingFormat === 'A4' ? 'جاري التحميل...' : 'طباعة البوليصة'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('notify')}
                    className="px-3.5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageCircle size={13} />
                    <span>مراسلة العميل</span>
                  </button>
                </div>
              </div>

              {/* Chronological Timeline */}
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock size={14} className="text-indigo-600 dark:text-indigo-400" />
                    <span>سجل مراحل وتحركات الشحنة</span>
                  </h4>
                  {timeline.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowRawTimeline((v) => !v)}
                      className="text-[11px] font-bold text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 transition-colors"
                    >
                      {showRawTimeline ? 'إخفاء المسمى الإنجليزي' : 'عرض المسمى الأصلي'}
                    </button>
                  )}
                </div>

                {timeline.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-500 text-center font-bold">
                    تم تسجيل الشحنة بنجاح في {carrierDisplayName} وفي انتظار أول حركة استلام.
                  </div>
                ) : (
                  <div className="space-y-3.5 pr-2 border-r-2 border-slate-200 dark:border-slate-800 mr-2">
                    {timeline.map((ev) => {
                      const dotClass = !ev.done
                        ? 'bg-slate-300 dark:bg-slate-700'
                        : ev.tone === 'success'
                        ? 'bg-emerald-500'
                        : ev.tone === 'danger'
                        ? 'bg-rose-500'
                        : ev.tone === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-indigo-600';

                      return (
                        <div key={ev.id} className={`relative pr-6 ${ev.done ? '' : 'opacity-65'}`}>
                          <span
                            className={`absolute -right-[9px] top-1 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 ${dotClass}`}
                          />
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                            <p className="text-xs font-black text-slate-900 dark:text-white">
                              {ev.arabicLabel}
                              {showRawTimeline && ev.rawLabel && ev.rawLabel !== ev.arabicLabel && (
                                <span className="font-mono font-normal text-[11px] text-slate-400 mr-1.5">
                                  ({ev.rawLabel})
                                </span>
                              )}
                            </p>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {ev.formattedDate || (ev.done ? 'مكتمل' : 'مرحلة قادمة')}
                            </span>
                          </div>
                          {(ev.location || ev.reason) && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {[ev.location, ev.reason ? `السبب: ${ev.reason}` : ''].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : activeTab === 'notify' ? (
            /* Customer WhatsApp & Link Studio */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                  <p className="font-black text-slate-900 dark:text-white">
                    {effectiveCustomerName || 'العميل'}
                  </p>
                  <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {effectiveCustomerPhone || 'رقم الهاتف غير مسجل — يمكنك نسخ الرسالة أو فتح واتساب لاختيار جهة الاتصال'}
                  </p>
                </div>
                {effectiveCustomerPhone && (
                  <a
                    href={`tel:${effectiveCustomerPhone}`}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Phone size={13} />
                    <span>اتصال بالعميل</span>
                  </a>
                )}
              </div>

              {/* Template Presets */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                  اختر قالب الرسالة المناسب:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'tracking' as const, label: 'إرسال رقم ورابط التتبع' },
                    { id: 'out_for_delivery' as const, label: 'تنبيه خروج المندوب اليوم' },
                    { id: 'followup' as const, label: 'متابعة وتأكيد الموعد' },
                  ].map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setWaTemplate(tpl.id)}
                      className={`px-3 py-2 text-xs font-bold rounded-xl border transition-colors whitespace-nowrap ${
                        waTemplate === tpl.id
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editable Message */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    نص الرسالة (قابل للتعديل قبل الإرسال):
                  </label>
                  <button
                    type="button"
                    onClick={() => copyText(waCustomMessage, 'msg')}
                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                  >
                    {copiedKey === 'msg' ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedKey === 'msg' ? 'تم النسخ' : 'نسخ النص'}</span>
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={waCustomMessage}
                  onChange={(e) => setWaCustomMessage(e.target.value)}
                  className="w-full p-3.5 text-xs leading-relaxed bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-800 dark:text-slate-100 outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={customerWaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Send size={14} />
                  <span>فتح وإرسال عبر WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyText(trackingUrl, 'url')}
                  className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copiedKey === 'url' ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  <span>{copiedKey === 'url' ? 'تم النسخ' : 'نسخ الرابط'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Manage Waybill Tab */
            <div className="space-y-5">
              {carrierActions && (carrierActions.isSheetLocked || carrierActions.isTerminal) && (
                <div className="p-4 rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
                  <Lock size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-black">
                      {carrierActions.isSheetLocked
                        ? 'هذه الشحنة موثقة ومقفلة آلياً من شيت التحصيلات'
                        : 'هذه الشحنة في حالة نهائية مقفولة'}
                    </p>
                    <p className="text-[11px] font-bold opacity-90 leading-relaxed">
                      لضمان دقة التسويات المالية، تم إيقاف طباعة البوليصة وتعديل الشحنة وإلغائها أو تغيير حالة الطلب يدوياً. يمكنك متابعة المسار المباشر وتحديث القراءة فقط.
                    </p>
                  </div>
                </div>
              )}

              {/* Sync & Print Section */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(!carrierActions || carrierActions.canPrintShippingWaybill) && (
                  <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-black text-slate-800 dark:text-white">
                      <Printer size={15} className="text-indigo-600 dark:text-indigo-400" />
                      <span>طباعة وتحميل البوليصة</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      اختر مقاس الطباعة الرسمي من {carrierDisplayName}.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePrintFormat('A4')}
                        disabled={printingFormat !== null}
                        className="flex-1 py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition whitespace-nowrap disabled:opacity-60"
                      >
                        {printingFormat === 'A4' ? 'جاري التحميل...' : 'طباعة A4'}
                      </button>
                      {!isTurbo && (
                        <button
                          type="button"
                          onClick={() => handlePrintFormat('A6')}
                          disabled={printingFormat !== null}
                          className="flex-1 py-2 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl transition whitespace-nowrap disabled:opacity-60"
                        >
                          {printingFormat === 'A6' ? 'جاري التحميل...' : 'ستيكر A6'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className={`p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 ${carrierActions && !carrierActions.canPrintShippingWaybill ? 'sm:col-span-2' : ''}`}>
                  <div className="flex items-center gap-2 text-xs font-black text-slate-800 dark:text-white">
                    <PackageCheck size={15} className="text-emerald-600 dark:text-emerald-400" />
                    <span>مزامنة حالة الطلب بالنظام</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {order
                      ? statusNeedsSystemSync
                        ? `حالة الشركة تشير إلى "${summary.expectedInternalStatus?.replace(/_/g, ' ')}" بينما الطلب حالياً "${order.status.replace(/_/g, ' ')}".`
                        : `الطلب متزامن حالياً مع حالة "${summary.status.arabic}".`
                      : `الحالة الحية: ${summary.status.arabic}.`}
                  </p>
                  {order && onSyncOrderStatus && (!carrierActions || carrierActions.canSyncWithCarrier) ? (
                    <button
                      type="button"
                      onClick={handleSyncOrderNow}
                      disabled={syncingStatus}
                      className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                    >
                      <RefreshCw size={13} className={syncingStatus ? 'animate-spin' : ''} />
                      <span>{syncingStatus ? 'جاري المزامنة...' : 'مزامنة حالة الطلب الآن'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={fetchTracking}
                      disabled={loading}
                      className="w-full py-2 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                      <span>تحديث القراءة من الخادم</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Live Edit Delivery on Bosta (PUT /deliveries/:id) */}
              {!isTurbo && (!carrierActions || carrierActions.canEditCarrierShipment) && (
                <div className="p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/20 dark:bg-indigo-950/10 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                        <CheckCircle2 size={15} className="text-indigo-600 dark:text-indigo-400" />
                        <span>تحديث بيانات البوليصة الحية عند بوسطة (PUT /deliveries/:id)</span>
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        تعديل مبلغ التحصيل COD أو الهاتف أو العنوان مباشرة على نفس البوليصة في بوسطة بدون إلغائها.
                      </p>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                      {summary.bostaDeliveryId ? `ID: ${summary.bostaDeliveryId.slice(-8)}` : `#${trackingNumber}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        مبلغ التحصيل المطلوب (COD - ج.م)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editCod}
                        onChange={(e) => setEditCod(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-bold tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        اسم العميل المستلم
                      </label>
                      <input
                        type="text"
                        value={editCustomerName}
                        onChange={(e) => setEditCustomerName(e.target.value)}
                        placeholder="الاسم بالكامل"
                        className="w-full px-3 py-2 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        رقم هاتف العميل الأساسي
                      </label>
                      <input
                        type="tel"
                        dir="ltr"
                        value={editCustomerPhone}
                        onChange={(e) => setEditCustomerPhone(e.target.value)}
                        placeholder="01xxxxxxxxx"
                        className="w-full px-3 py-2 text-xs font-bold tabular-nums text-right bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        رقم هاتف بديل / إضافي (اختياري)
                      </label>
                      <input
                        type="tel"
                        dir="ltr"
                        value={editCustomerSecondPhone}
                        onChange={(e) => setEditCustomerSecondPhone(e.target.value)}
                        placeholder="01xxxxxxxxx"
                        className="w-full px-3 py-2 text-xs font-bold tabular-nums text-right bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      عنوان التوصيل التفصيلي في البوليصة
                    </label>
                    <input
                      type="text"
                      value={editCustomerAddress}
                      onChange={(e) => setEditCustomerAddress(e.target.value)}
                      placeholder="الشارع، رقم العقار، الدور، علامة مميزة..."
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        ملاحظات للمندوب وشركة الشحن
                      </label>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="مثال: يرجى الاتصال بالعميل قبل التوصيل بساعة..."
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          السماح بفتح ومعاينة الشحنة
                        </span>
                        <input
                          type="checkbox"
                          checked={editAllowOpen}
                          onChange={(e) => setEditAllowOpen(e.target.checked)}
                          className="accent-indigo-600 w-4 h-4"
                        />
                      </label>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveBostaUpdates}
                    disabled={updatingBosta}
                    className="py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>{updatingBosta ? 'جاري التحديث في بوسطة...' : 'حفظ وتحديث البوليصة الحية في بوسطة'}</span>
                  </button>
                </div>
              )}

              {/* Cancel / Terminate Shipment with Inline Confirmation */}
              {(!carrierActions || carrierActions.canCancelCarrierShipment) && (
                <div className="p-4 rounded-2xl border border-rose-200/80 dark:border-rose-900/40 bg-rose-50/40 dark:bg-rose-950/15 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                        <Trash2 size={14} />
                        <span>إلغاء البوليصة من {carrierDisplayName}</span>
                      </h4>
                      <p className="text-[11px] text-rose-600/80 dark:text-rose-400/80 mt-0.5">
                        يُلغي الشحنة على خوادم شركة الشحن{order ? ' ويعيد الطلب إلى قيد التنفيذ' : ''}.
                      </p>
                    </div>
                    {!confirmCancelOpen && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelOpen(true)}
                        className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold rounded-xl transition whitespace-nowrap"
                      >
                        إلغاء البوليصة
                      </button>
                    )}
                  </div>

                  {confirmCancelOpen && (
                    <div className="pt-2 border-t border-rose-200/70 dark:border-rose-900/40 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
                        هل أنت متأكد من إلغاء الشحنة #{trackingNumber} نهائياً؟
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmCancelOpen(false)}
                          disabled={cancellingCarrier}
                          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl transition whitespace-nowrap"
                        >
                          تراجع
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmTerminate}
                          disabled={cancellingCarrier}
                          className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition whitespace-nowrap disabled:opacity-60"
                        >
                          {cancellingCarrier ? 'جاري الإلغاء...' : 'تأكيد الإلغاء'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center gap-3">
          <button
            type="button"
            onClick={fetchTracking}
            disabled={loading}
            className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>تحديث مباشر</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition whitespace-nowrap"
          >
            إغلاق
          </button>
        </div>
      </motion.div>
    </div>
  );
};
