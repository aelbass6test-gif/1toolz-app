import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  PackageCheck,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import { CodScannedReturnRecord } from '../types';
import {
  normalizeTrackingCode,
  SheetAuditRow,
  TwoWayCodAuditResult
} from '../utils/codReconciliation';
import { formatEgp } from '../utils/codExecutiveTools';

interface CodBarcodeReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  auditResult: TwoWayCodAuditResult;
  scannedReturnAwbs: Record<string, CodScannedReturnRecord>;
  currentUserName?: string;
  onSaveScannedAwbs: (next: Record<string, CodScannedReturnRecord>) => void;
  onConfirmHealReturns?: (
    items: Array<{ orderId: string; targetStatus: 'مرتجع'; row: SheetAuditRow }>
  ) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export const CodBarcodeReturnModal: React.FC<CodBarcodeReturnModalProps> = ({
  isOpen,
  onClose,
  auditResult,
  scannedReturnAwbs,
  currentUserName,
  onSaveScannedAwbs,
  onConfirmHealReturns,
  onNotify
}) => {
  const [scanInput, setScanInput] = useState('');
  const [bulkInput, setBulkInput] = useState('');
  const [showBulkBox, setShowBulkBox] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const rowByTracking = useMemo(() => {
    const map = new Map<string, SheetAuditRow>();
    for (const r of auditResult.sheetRows) {
      if (r.trackingKey) map.set(r.trackingKey, r);
    }
    return map;
  }, [auditResult.sheetRows]);

  const bostaReturnedRows = useMemo(() => {
    return auditResult.sheetRows.filter(
      r =>
        r.warehouseReturnStatus === 'returned_to_merchant_confirmed' ||
        r.warehouseReturnStatus === 'returned_stock_not_restored' ||
        (r.sheetStatus || '').toLowerCase().includes('returned to merchant') ||
        (r.sheetStatus || '').includes('تم الإرجاع للتاجر')
    );
  }, [auditResult.sheetRows]);

  const reconciliation = useMemo(() => {
    const scannedKeys = Object.keys(scannedReturnAwbs);
    const matched: Array<{ rec: CodScannedReturnRecord; row: SheetAuditRow }> = [];
    const unknown: CodScannedReturnRecord[] = [];
    for (const k of scannedKeys) {
      const rec = scannedReturnAwbs[k];
      const row = rowByTracking.get(k);
      if (row) matched.push({ rec, row });
      else unknown.push(rec);
    }
    const scannedSet = new Set(scannedKeys);
    const physicallyMissing = bostaReturnedRows.filter(r => !scannedSet.has(r.trackingKey));
    const readyToHeal = matched.filter(
      ({ row }) =>
        row.matchedOrder &&
        row.matchedOrder.status !== 'مرتجع' &&
        row.matchedOrder.status !== 'ملغي'
    );
    return { matched, unknown, physicallyMissing, readyToHeal };
  }, [scannedReturnAwbs, rowByTracking, bostaReturnedRows]);

  if (!isOpen) return null;

  const addTrackingCodes = (rawList: string[]) => {
    const next = { ...scannedReturnAwbs };
    let added = 0;
    const nowIso = new Date().toISOString();
    for (const raw of rawList) {
      const key = normalizeTrackingCode(raw);
      if (!key) continue;
      const matchedRow = rowByTracking.get(key);
      next[key] = {
        trackingKey: key,
        scannedAt: nowIso,
        scannedBy: currentUserName || 'أمين المخزن',
        status: matchedRow ? 'matched' : 'unknown',
        orderNumber: matchedRow?.matchedOrder?.orderNumber
      };
      added += 1;
    }
    if (added > 0) {
      onSaveScannedAwbs(next);
      onNotify?.(`تم تسجيل ${added} باركود مرتجع في الجرد.`);
    }
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    addTrackingCodes([scanInput]);
    setScanInput('');
    inputRef.current?.focus();
  };

  const handleBulkSubmit = () => {
    const lines = bulkInput
      .split(/[\s,;،\n]+/)
      .map(s => s.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    addTrackingCodes(lines);
    setBulkInput('');
    setShowBulkBox(false);
  };

  const handleHealScannedToInventory = () => {
    if (!onConfirmHealReturns || reconciliation.readyToHeal.length === 0) return;
    const items = reconciliation.readyToHeal
      .filter(x => x.row.matchedOrder)
      .map(x => ({
        orderId: x.row.matchedOrder!.id,
        targetStatus: 'مرتجع' as const,
        row: x.row
      }));
    onConfirmHealReturns(items);
    const updated = { ...scannedReturnAwbs };
    for (const item of items) {
      if (updated[item.row.trackingKey]) {
        updated[item.row.trackingKey] = {
          ...updated[item.row.trackingKey],
          status: 'healed'
        };
      }
    }
    onSaveScannedAwbs(updated);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5" dir="rtl">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center">
              <Barcode className="w-5 h-5 text-amber-700 dark:text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">
                جرد المرتجع الوارد بالباركود (Physical Return Verification)
              </h2>
              <p className="text-[11px] text-slate-500">
                امسح بوالص المرتجع الواردة للمخزن بالاسكانر لمطابقتها مع المرتجعات المعلنة بالشيت واكتشاف أي طرد مفقود فعلياً.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scanner Input & Stats */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          <form onSubmit={handleScanSubmit} className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type="text"
                autoFocus
                value={scanInput}
                onChange={e => setScanInput(e.target.value)}
                placeholder="وجّه قارئ الباركود هنا أو اكتب رقم البوليصة واضغط Enter..."
                className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono font-bold focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              إضافة للجرد
            </button>
            <button
              type="button"
              onClick={() => setShowBulkBox(v => !v)}
              className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              لصق قائمة بوالص
            </button>
            {Object.keys(scannedReturnAwbs).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onSaveScannedAwbs({});
                  onNotify?.('تم تصفير جلسة الجرد الحالية.');
                }}
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 text-xs font-bold hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>تصفير الجرد</span>
              </button>
            )}
          </form>

          {showBulkBox && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
              <textarea
                rows={3}
                value={bulkInput}
                onChange={e => setBulkInput(e.target.value)}
                placeholder="الصق أرقام البوالص مفصولة بمسافة أو سطر جديد..."
                className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleBulkSubmit}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
              >
                اعتماد القائمة
              </button>
            </div>
          )}

          {/* 3 Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                طرود ممسوحة ومطابقة
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {reconciliation.matched.length}
              </div>
              <div className="text-[10px] text-slate-500">
                منها {reconciliation.readyToHeal.length} بانتظار إرجاعها للمخزون بالمتجر
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 p-3">
              <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                مفقود فعلياً (مرتجع بالشيت ولم يُمسح)
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
                {reconciliation.physicallyMissing.length}
              </div>
              <div className="text-[10px] text-slate-500">
                تعلن الشركة إرجاعها للتاجر ولم تصل بيدك
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3">
              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                باركود غير موجود بالشيت
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {reconciliation.unknown.length}
              </div>
              <div className="text-[10px] text-slate-500">ربما تتبع براند أو شيت غير مرفوع</div>
            </div>
          </div>

          {onConfirmHealReturns && reconciliation.readyToHeal.length > 0 && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                <PackageCheck className="w-4 h-4 shrink-0" />
                <span>
                  يوجد {reconciliation.readyToHeal.length} طرد مرتجع تم مسحه ولم يُسجل «مرتجع» بالمخزون بعد.
                </span>
              </div>
              <button
                type="button"
                onClick={handleHealScannedToInventory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>تأكيد استلام وإرجاع المخزون ({reconciliation.readyToHeal.length})</span>
              </button>
            </div>
          )}

          {/* Missing Physical Returns Alert Table */}
          {reconciliation.physicallyMissing.length > 0 && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 overflow-hidden">
              <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-xs font-black text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>مفقودات الاستلام: طرود مكتوبة «تم الإرجاع للتاجر» بالشيت ولم تُمسح ({reconciliation.physicallyMissing.length})</span>
              </div>
              <div className="max-h-48 overflow-y-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <tr>
                      <th className="py-2 px-3">البوليصة</th>
                      <th className="py-2 px-3">العميل</th>
                      <th className="py-2 px-3">المنتج</th>
                      <th className="py-2 px-3">القيمة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {reconciliation.physicallyMissing.slice(0, 40).map(r => (
                      <tr key={r.id}>
                        <td className="py-1.5 px-3 font-black text-rose-700 dark:text-rose-400">{r.trackingKey}</td>
                        <td className="py-1.5 px-3 font-sans">{r.customerName || '-'}</td>
                        <td className="py-1.5 px-3 font-sans truncate max-w-[200px]">{r.packageDescription || '-'}</td>
                        <td className="py-1.5 px-3">{formatEgp(r.sheetGrossAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Scanned List */}
          {reconciliation.matched.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>الطرود الممسوحة والمطابقة ({reconciliation.matched.length})</span>
              </div>
              <div className="max-h-48 overflow-y-auto">
                <table className="w-full text-right text-xs">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {reconciliation.matched.map(({ rec, row }) => (
                      <tr key={rec.trackingKey}>
                        <td className="py-1.5 px-3 font-black">{rec.trackingKey}</td>
                        <td className="py-1.5 px-3 font-sans">{row.customerName || '-'}</td>
                        <td className="py-1.5 px-3 font-sans text-[11px]">{row.sheetStatus}</td>
                        <td className="py-1.5 px-3">
                          {rec.status === 'healed' || row.matchedOrder?.status === 'مرتجع' ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                              تم الاستلام للمخزن ✓
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700 text-[10px] font-bold">
                              بانتظار التأكيد
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CodBarcodeReturnModal;
