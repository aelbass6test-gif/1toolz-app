import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  MessageSquare,
  Plus,
  Printer,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  XCircle
} from 'lucide-react';
import { CodClaimCategory, CodClaimStatus, CodClaimTicket, Settings } from '../types';
import { normalizeTrackingCode, TwoWayCodAuditResult } from '../utils/codReconciliation';
import {
  dispatchWhatsappClaimMessage,
  exportClaimEvidencePackExcel,
  printClaimEvidencePackPdf
} from '../utils/codExecutiveTools';

interface ClaimsTrackerPanelProps {
  tickets: CodClaimTicket[];
  auditResult: TwoWayCodAuditResult;
  searchQuery: string;
  currentUserName?: string;
  storeName?: string;
  whatsappConfig?: Settings['whatsappConfig'];
  onAddTicket: (
    draft: Omit<CodClaimTicket, 'id' | 'ticketNumber' | 'openedAt' | 'updatedAt'>
  ) => void;
  onUpdateTicket: (id: string, patch: Partial<CodClaimTicket>) => void;
  onDeleteTicket: (id: string) => void;
  onAutoCloseTickets: (
    matches: Array<{ ticketId: string; reason: string }>
  ) => void;
  onInspectWaybill?: (trackingKey: string, cashoutId?: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_META: Record<CodClaimStatus, { label: string; colorClass: string }> = {
  new: {
    label: 'جديدة',
    colorClass: 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800'
  },
  sent: {
    label: 'تم الإرسال للشركة',
    colorClass: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60'
  },
  under_review: {
    label: 'تحت المراجعة',
    colorClass: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60'
  },
  compensated: {
    label: 'تم التعويض / الإغلاق',
    colorClass: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60'
  },
  rejected: {
    label: 'مرفوضة',
    colorClass: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60'
  }
};

const CATEGORY_LABELS: Record<CodClaimCategory, string> = {
  untransferred_cod: 'تحصيل غير محوّل',
  cashout_shortfall: 'عجز دفعة تحويل',
  missing_compensation: 'تعويض مفقود / تالف',
  fee_overcharge: 'مصاريف شحن زائدة',
  stuck_return: 'مرتجع عالق بالفرع',
  wrongful_pickup: 'رسوم بيك أب خاطئة',
  bank_missing_deposit: 'تحويل لم يدخل البنك',
  other: 'مطالبة أخرى'
};

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

const daysSince = (iso: string): number => {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / 86400000));
};

export const ClaimsTrackerPanel: React.FC<ClaimsTrackerPanelProps> = ({
  tickets,
  auditResult,
  searchQuery,
  currentUserName,
  storeName = 'المتجر',
  whatsappConfig,
  onAddTicket,
  onUpdateTicket,
  onDeleteTicket,
  onAutoCloseTickets,
  onInspectWaybill,
  onNotify
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'open_only' | CodClaimStatus>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [showNewForm, setShowNewForm] = useState(false);
  const [copiedTicketId, setCopiedTicketId] = useState<string | null>(null);
  const [waTargetTicketId, setWaTargetTicketId] = useState<string | null>(null);
  const [waSupportPhone, setWaSupportPhone] = useState<string>('');
  const [isSendingWa, setIsSendingWa] = useState(false);

  // Manual new ticket form state
  const [formCategory, setFormCategory] = useState<CodClaimCategory>('missing_compensation');
  const [formCarrier, setFormCarrier] = useState('بوسطة');
  const [formTracking, setFormTracking] = useState('');
  const [formCashoutId, setFormCashoutId] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // Auto-Close Radar: detect open claims that now appear compensated or settled in current uploaded sheets
  const autoCloseCandidates = useMemo(() => {
    const compensatedTrackingSet = new Map<string, number>();
    auditResult.compensationsSummary.entries.forEach(c => {
      const k = normalizeTrackingCode(c.orderId || c.orderReference);
      if (k && c.compensationAmount > 0) {
        compensatedTrackingSet.set(k, (compensatedTrackingSet.get(k) || 0) + c.compensationAmount);
      }
    });
    auditResult.bostaCreditsSummary.entries.forEach(c => {
      const k = normalizeTrackingCode(c.trackingNumber);
      if (k && c.amount > 0) {
        compensatedTrackingSet.set(k, (compensatedTrackingSet.get(k) || 0) + c.amount);
      }
    });

    const settledCashoutsBankExact = new Set<string>();
    auditResult.cashoutForensicSummary.cashoutAudits.forEach(ca => {
      if (ca.bankMatchStatus === 'bank_matched_exact' && ca.cashoutId) {
        settledCashoutsBankExact.add(ca.cashoutId.trim().toUpperCase());
      }
    });

    const settledTrackingSet = new Set<string>();
    auditResult.matchedReady.forEach(r => {
      const k = normalizeTrackingCode(r.trackingKey);
      if (k) settledTrackingSet.add(k);
    });

    const hits: Array<{ ticketId: string; ticketNumber: string; reason: string }> = [];

    tickets.forEach(t => {
      if (t.status === 'compensated' || t.status === 'rejected') return;
      const trackNorm = normalizeTrackingCode(t.trackingKey);
      const cashNorm = (t.cashoutId || '').trim().toUpperCase();

      if (trackNorm && compensatedTrackingSet.has(trackNorm)) {
        const compAmt = compensatedTrackingSet.get(trackNorm)!;
        hits.push({
          ticketId: t.id,
          ticketNumber: t.ticketNumber,
          reason: `ظهر تعويض تلقائي للبوليصة ${t.trackingKey} بقيمة ${formatEgp(compAmt)} في شيتات التعويضات / المحفظة`
        });
        return;
      }

      if (
        (t.category === 'bank_missing_deposit' || t.category === 'cashout_shortfall') &&
        cashNorm &&
        settledCashoutsBankExact.has(cashNorm)
      ) {
        hits.push({
          ticketId: t.id,
          ticketNumber: t.ticketNumber,
          reason: `الدفعة ${t.cashoutId} تطابقت بالكامل في كشف البنك المرفوع`
        });
        return;
      }

      if (t.category === 'untransferred_cod' && trackNorm && settledTrackingSet.has(trackNorm)) {
        hits.push({
          ticketId: t.id,
          ticketNumber: t.ticketNumber,
          reason: `البوليصة ${t.trackingKey} انتقلت لحالة «مثبت ومطابق» وتم تحويلها`
        });
      }
    });

    return hits;
  }, [tickets, auditResult]);

  const metrics = useMemo(() => {
    let openCount = 0;
    let openAmount = 0;
    let overdueCount = 0;
    let compensatedAmount = 0;

    tickets.forEach(t => {
      const isOpen = t.status === 'new' || t.status === 'sent' || t.status === 'under_review';
      if (isOpen) {
        openCount += 1;
        openAmount += Number(t.amount) || 0;
        if (daysSince(t.openedAt) >= 3) {
          overdueCount += 1;
        }
      } else if (t.status === 'compensated') {
        compensatedAmount += Number(t.amount) || 0;
      }
    });

    return { openCount, openAmount, overdueCount, compensatedAmount };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = (localSearch || searchQuery || '').trim().toLowerCase();
    return tickets.filter(t => {
      if (statusFilter === 'open_only') {
        if (t.status === 'compensated' || t.status === 'rejected') return false;
      } else if (statusFilter !== 'all' && t.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        (t.trackingKey || '').toLowerCase().includes(q) ||
        (t.cashoutId || '').toLowerCase().includes(q) ||
        t.carrierName.toLowerCase().includes(q) ||
        (t.notes || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, localSearch, searchQuery]);

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0, parseFloat(formAmount) || 0);
    if (!formTitle.trim() && !formTracking.trim() && !formCashoutId.trim()) {
      if (onNotify) onNotify('يرجى إدخال عنوان المطالبة أو رقم البوليصة/الدفعة.', 'error');
      return;
    }
    onAddTicket({
      category: formCategory,
      status: 'new',
      carrierName: formCarrier.trim() || 'بوسطة',
      trackingKey: formTracking.trim() || undefined,
      cashoutId: formCashoutId.trim() || undefined,
      amount: Math.round(amt * 100) / 100,
      title: formTitle.trim() || `${CATEGORY_LABELS[formCategory]} ${formTracking || formCashoutId}`,
      notes: formNotes.trim() || undefined,
      openedBy: currentUserName
    });
    setFormTitle('');
    setFormTracking('');
    setFormCashoutId('');
    setFormAmount('');
    setFormNotes('');
    setShowNewForm(false);
  };

  const buildTicketText = (t: CodClaimTicket) =>
    [
      `مطالبة مالية رقم ${t.ticketNumber} (${t.carrierName})`,
      `البند: ${CATEGORY_LABELS[t.category]}`,
      t.trackingKey ? `رقم البوليصة: ${t.trackingKey}` : '',
      t.cashoutId ? `رقم الدفعة: ${t.cashoutId}` : '',
      `المبلغ المطالب به: ${formatEgp(t.amount)}`,
      `التفاصيل: ${t.title}`,
      t.notes ? `ملاحظات: ${t.notes}` : '',
      `برجاء المراجعة والإفادة بتاريخ التسوية.`
    ]
      .filter(Boolean)
      .join('\n');

  const handleCopyTicketWhatsapp = async (t: CodClaimTicket) => {
    try {
      await navigator.clipboard.writeText(buildTicketText(t));
      setCopiedTicketId(t.id);
      window.setTimeout(() => setCopiedTicketId(null), 2000);
      if (onNotify) onNotify(`تم نسخ نص مطالبة ${t.ticketNumber} لإرسالها للشركة.`);
    } catch {
      if (onNotify) onNotify('تعذر النسخ التلقائي للحافظة.', 'error');
    }
  };

  const handleDirectWhatsappSend = async (t: CodClaimTicket) => {
    if (!waSupportPhone.trim()) {
      onNotify?.('يرجى إدخال رقم واتساب الدعم الخاص بشركة الشحن.', 'error');
      return;
    }
    setIsSendingWa(true);
    try {
      const msg = buildTicketText(t);
      const res = await dispatchWhatsappClaimMessage({
        phone: waSupportPhone.trim(),
        message: msg,
        whatsappConfig
      });
      if (res.ok) {
        onUpdateTicket(t.id, {
          status: t.status === 'new' ? 'sent' : t.status,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUserName
        });
        setWaTargetTicketId(null);
        onNotify?.(`تم إرسال مطالبة ${t.ticketNumber} عبر واتساب وتحديث حالتها إلى «تم الإرسال».`);
      } else {
        await navigator.clipboard?.writeText(msg).catch(() => {});
        onNotify?.(
          `${res.error || 'تعذر الإرسال المباشر'} — تم نسخ نص المطالبة للحافظة.`,
          'error'
        );
      }
    } finally {
      setIsSendingWa(false);
    }
  };

  return (
    <div className="p-4 space-y-4">
      {/* Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            مطالبات مفتوحة قيد التحصيل
          </div>
          <div className="mt-1.5 text-xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {formatEgp(metrics.openAmount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {metrics.openCount} تذكرة مفتوحة
          </div>
        </div>

        <div
          className={`rounded-2xl border p-3.5 ${
            metrics.overdueCount > 0
              ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/20'
              : 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>تذاكر متأخرة (+3 أيام)</span>
            <Clock className={`w-4 h-4 ${metrics.overdueCount > 0 ? 'text-rose-600' : 'text-slate-400'}`} />
          </div>
          <div
            className={`mt-1.5 text-xl font-black font-mono tabular-nums ${
              metrics.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-white'
            }`}
          >
            {metrics.overdueCount} تذكرة
          </div>
          <div className="mt-1 text-[11px] text-slate-500">تحتاج متابعة عاجلة مع الشركة</div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            إجمالي مسترد / تم تعويضه
          </div>
          <div className="mt-1.5 text-xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatEgp(metrics.compensatedAmount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {tickets.filter(t => t.status === 'compensated').length} تذكرة مغلقة بنجاح
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5 flex flex-col justify-between">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            إجراءات السجل والمزامنة
          </div>
          <button
            type="button"
            onClick={() => setShowNewForm(v => !v)}
            className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold hover:opacity-90 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showNewForm ? 'إخفاء النموذج' : 'فتح مطالبة جديدة يدوياً'}</span>
          </button>
        </div>
      </div>

      {/* Auto-Close Radar Banner */}
      {autoCloseCandidates.length > 0 && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                رادار الإغلاق التلقائي: تم رصد {autoCloseCandidates.length} مطالبة نزل تعويضها أو تسويتها في الشيتات المرفوعة!
              </span>
            </div>
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
              {autoCloseCandidates[0].ticketNumber}: {autoCloseCandidates[0].reason}
              {autoCloseCandidates.length > 1 ? ` (و ${autoCloseCandidates.length - 1} تذاكر أخرى)` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onAutoCloseTickets(
                autoCloseCandidates.map(c => ({ ticketId: c.ticketId, reason: c.reason }))
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>إغلاق الكل كـ «تم التعويض» ({autoCloseCandidates.length})</span>
          </button>
        </div>
      )}

      {/* New Ticket Form */}
      {showNewForm && (
        <form
          onSubmit={handleSubmitNew}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 p-4 space-y-3"
        >
          <div className="text-xs font-black text-slate-800 dark:text-slate-100">
            تسجيل تذكرة مطالبة جديدة لشركة الشحن
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                نوع المطالبة
              </label>
              <select
                value={formCategory}
                onChange={e => setFormCategory(e.target.value as CodClaimCategory)}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                شركة الشحن
              </label>
              <input
                type="text"
                value={formCarrier}
                onChange={e => setFormCarrier(e.target.value)}
                placeholder="بوسطة / تيربو / أرامكس..."
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                رقم البوليصة (اختياري)
              </label>
              <input
                type="text"
                value={formTracking}
                onChange={e => setFormTracking(e.target.value)}
                placeholder="مثال: 8500877172"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                المبلغ المطالب به (ج.م)
              </label>
              <input
                type="number"
                step="0.01"
                value={formAmount}
                onChange={e => setFormAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                عنوان / وصف المطالبة
              </label>
              <input
                type="text"
                value={formTitle}
                onChange={e => setFormTitle(e.target.value)}
                placeholder="وصف المشكلة أو السبب المالي..."
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                رقم الدفعة Cashout (اختياري)
              </label>
              <input
                type="text"
                value={formCashoutId}
                onChange={e => setFormCashoutId(e.target.value)}
                placeholder="مثال: 224003"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                ملاحظات التذكرة
              </label>
              <input
                type="text"
                value={formNotes}
                onChange={e => setFormNotes(e.target.value)}
                placeholder="اسم الموظف / رابط التذكرة..."
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              حفظ وفتح المطالبة
            </button>
          </div>
        </form>
      )}

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `الكل (${tickets.length})` },
              { id: 'open_only', label: `المفتوحة (${metrics.openCount})` },
              { id: 'new', label: 'جديدة' },
              { id: 'sent', label: 'مرسلة' },
              { id: 'under_review', label: 'تحت المراجعة' },
              { id: 'compensated', label: 'تم التعويض' },
              { id: 'rejected', label: 'مرفوضة' }
            ] as const
          ).map(btn => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setStatusFilter(btn.id)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                statusFilter === btn.id
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={localSearch}
            onChange={e => setLocalSearch(e.target.value)}
            placeholder="بحث برقم التذكرة أو البوليصة..."
            className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
          />
        </div>
      </div>

      {/* Tickets Table */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
        {filteredTickets.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <ShieldAlert className="w-9 h-9 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              لا توجد تذاكر مطالبات مسجلة في هذا التصنيف.
            </p>
            <p className="text-xs text-slate-500">
              يمكنك فتح مطالبة مباشرة من مركز الأخطاء أو تدقيق الدفعات أو من الزر بالأعلى — وستتم مزامنتها مع فريقك سحابياً.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                  <th className="py-2.5 px-3 font-bold">التذكرة والتاريخ</th>
                  <th className="py-2.5 px-3 font-bold">الشركة والمرجع</th>
                  <th className="py-2.5 px-3 font-bold">تفاصيل المطالبة</th>
                  <th className="py-2.5 px-3 font-bold text-left">المبلغ</th>
                  <th className="py-2.5 px-3 font-bold">الحالة والتحديث</th>
                  <th className="py-2.5 px-3 font-bold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTickets.map(t => {
                  const isOpen =
                    t.status === 'new' || t.status === 'sent' || t.status === 'under_review';
                  const age = daysSince(t.openedAt);
                  const isOverdue = isOpen && age >= 3;
                  const meta = STATUS_META[t.status] || STATUS_META.new;

                  return (
                    <tr
                      key={t.id}
                      className={
                        isOverdue
                          ? 'bg-rose-50/35 dark:bg-rose-950/15 hover:bg-rose-50/60'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white">
                          {t.ticketNumber}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                          {t.openedAt.slice(0, 10)} ({age === 0 ? 'اليوم' : `منذ ${age} يوم`})
                        </div>
                        {isOverdue && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-black text-rose-600 dark:text-rose-400 mt-0.5">
                            <AlertTriangle className="w-3 h-3" />
                            <span>متأخرة!</span>
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {t.carrierName}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {CATEGORY_LABELS[t.category] || t.category}
                        </div>
                        {t.trackingKey && (
                          <button
                            type="button"
                            onClick={() =>
                              onInspectWaybill && onInspectWaybill(t.trackingKey!, t.cashoutId)
                            }
                            className="font-mono tabular-nums text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline mt-0.5 block cursor-pointer"
                          >
                            {t.trackingKey}
                          </button>
                        )}
                        {t.cashoutId && (
                          <div className="font-mono tabular-nums text-[10px] text-slate-500">
                            Cashout: {t.cashoutId}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 max-w-[280px]">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {t.title}
                        </div>
                        {t.notes && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {t.notes}
                          </div>
                        )}
                        {t.autoClosedReason && (
                          <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                            إغلاق تلقائي: {t.autoClosedReason}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-left font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                        {formatEgp(t.amount)}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <select
                          value={t.status}
                          onChange={e =>
                            onUpdateTicket(t.id, {
                              status: e.target.value as CodClaimStatus,
                              updatedAt: new Date().toISOString(),
                              updatedBy: currentUserName
                            })
                          }
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 cursor-pointer ${meta.colorClass}`}
                        >
                          <option value="new">جديدة</option>
                          <option value="sent">تم الإرسال للشركة</option>
                          <option value="under_review">تحت المراجعة</option>
                          <option value="compensated">تم التعويض / الإغلاق</option>
                          <option value="rejected">مرفوضة</option>
                        </select>
                        {t.updatedBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            بواسطة: {t.updatedBy}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const count = exportClaimEvidencePackExcel(t, auditResult, storeName);
                              onNotify?.(`تم تنزيل حزمة إثبات Excel (${count} بوليصة مرتبطة).`);
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-indigo-50 text-indigo-600 cursor-pointer"
                            title="تصدير حزمة إثبات Excel"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const ok = printClaimEvidencePackPdf(t, auditResult, storeName);
                              if (!ok) onNotify?.('تعذر تجهيز طباعة حزمة الإثبات.', 'error');
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-600 dark:text-slate-300 cursor-pointer"
                            title="طباعة PDF حزمة الإثبات"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyTicketWhatsapp(t)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 cursor-pointer"
                            title="نسخ نص مطالبة واتساب"
                          >
                            {copiedTicketId === t.id ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <MessageSquare className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setWaTargetTicketId(prev => (prev === t.id ? null : t.id))}
                            className={`p-1.5 rounded-lg border cursor-pointer ${
                              waTargetTicketId === t.id
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-emerald-50 text-emerald-700'
                            }`}
                            title="إرسال مباشر عبر بوابة واتساب"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                          {t.status !== 'compensated' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateTicket(t.id, {
                                  status: 'compensated',
                                  updatedAt: new Date().toISOString(),
                                  updatedBy: currentUserName
                                })
                              }
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-emerald-50 text-emerald-600 cursor-pointer"
                              title="تعليم كمُعوّضة وإغلاق"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteTicket(t.id)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 text-rose-500 cursor-pointer"
                            title="حذف التذكرة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {waTargetTicketId === t.id && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              type="text"
                              value={waSupportPhone}
                              onChange={e => setWaSupportPhone(e.target.value)}
                              placeholder="رقم دعم الشركة 01..."
                              className="px-2 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-[11px] font-mono w-32"
                            />
                            <button
                              type="button"
                              disabled={isSendingWa}
                              onClick={() => handleDirectWhatsappSend(t)}
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                            >
                              {isSendingWa ? '...' : 'إرسال'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default ClaimsTrackerPanel;
