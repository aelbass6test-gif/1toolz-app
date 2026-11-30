import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { UploadedSheetFile } from './codReconciliation';
import { parsePdfPageImageViaOcr } from './receiptBankParser';

let workerConfigured = false;
function ensurePdfWorker(): void {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export interface ParsedAchAdvicePage {
  pageNumber: number;
  reportCreationDate: string;
  batchId: string;
  sendingDate: string;
  settlementDate: string;
  currency: string;
  transactionId: string;
  endToEndId: string;
  instructionId: string;
  amount: number;
  status: string;
  reason: string;
  remittanceInfo: string;
  extractedCashoutId: string;
  extractedBrand: string;
  extractedExternalId: string;
  debtorBankName: string;
  debtorName: string;
  debtorIban: string;
  creditorBankName: string;
  creditorName: string;
  creditorIban: string;
}

export function isPdfFile(file: File): boolean {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  return name.endsWith('.pdf') || type === 'application/pdf';
}

function arrayBufferToPdfDataUrl(input: ArrayBuffer | Uint8Array): string | undefined {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  // Guard against empty or overly massive files (>12MB) to keep IndexedDB fast
  if (bytes.byteLength === 0 || bytes.byteLength > 12 * 1024 * 1024) return undefined;
  const chunkSize = 0x4000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:application/pdf;base64,${btoa(binary)}`;
}

export async function renderPdfDataUrlPageToImage(
  pdfDataUrl: string,
  pageNumber: number = 1,
  scale: number = 1.8
): Promise<{ dataUrl: string; totalPages: number; renderedPage: number }> {
  ensurePdfWorker();
  const base64 = pdfDataUrl.includes(',') ? pdfDataUrl.split(',')[1] : pdfDataUrl;
  const binaryStr = atob(base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdfDoc = await loadingTask.promise;
  try {
    const totalPages = pdfDoc.numPages;
    const safePage = Math.max(1, Math.min(totalPages, Math.round(pageNumber) || 1));
    const page = await pdfDoc.getPage(safePage);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذر تهيئة شاشة عرض PDF');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const dataUrl = canvas.toDataURL('image/png');
    return { dataUrl, totalPages, renderedPage: safePage };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

function normalizeAchDateToIso(raw: string): string {
  const s = (raw || '').trim();
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = m[3];
    // Egyptian ACH reports use DD/MM/YYYY
    const day = mo > 12 ? mo : d;
    const month = mo > 12 ? d : mo;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return s;
}

function parseAmountSafe(raw: string): number {
  const cleaned = (raw || '').replace(/[^\d.,-]/g, '').replace(/,/g, '');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
}

const ARABIC_WORD_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

/**
 * PDF.js extracts Arabic tokens in visual left-to-right X order, which reverses
 * multi-word Arabic phrases (e.g. "تولز وان" instead of "وان تولز", or
 * "مراد رجب م رجب شيماء" instead of "شيماء رجب م رجب مراد").
 * Reverses each contiguous run of 2+ Arabic tokens while preserving Latin/numeric order.
 */
export function fixPdfVisualArabicOrder(text: string): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean || !ARABIC_WORD_RE.test(clean)) return clean;

  const tokens = clean.split(' ');
  const out: string[] = [];
  let arabicRun: string[] = [];

  const flushArabic = () => {
    if (arabicRun.length > 1) {
      out.push(...arabicRun.reverse());
    } else if (arabicRun.length === 1) {
      out.push(arabicRun[0]);
    }
    arabicRun = [];
  };

  for (const tok of tokens) {
    if (ARABIC_WORD_RE.test(tok) && !/[A-Za-z0-9]/.test(tok)) {
      arabicRun.push(tok);
    } else {
      flushArabic();
      out.push(tok);
    }
  }
  flushArabic();

  return out.join(' ').replace(/\s+/g, ' ').trim();
}

export function extractBostaProofPdfUrls(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/https:\/\/[^\s"'<>]+/gi) || [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const cleaned = raw.replace(/[),.;]+$/, '');
    try {
      const parsed = new URL(cleaned);
      const host = parsed.hostname.toLowerCase();
      const pathLower = parsed.pathname.toLowerCase();
      const isBostaGcs =
        host === 'storage.googleapis.com' &&
        pathLower.startsWith('/businesses_cashout_ach_production/') &&
        pathLower.endsWith('.pdf');
      const isBostaHost =
        (host === 'bosta.co' || host.endsWith('.bosta.co')) &&
        pathLower.endsWith('.pdf');
      if (isBostaGcs || isBostaHost) {
        unique.add(cleaned);
      }
    } catch {
      // ignore invalid URLs
    }
  }
  return Array.from(unique);
}

export async function fetchBostaProofPdfFromUrl(url: string): Promise<File> {
  const res = await fetch('/api/cod/fetch-bosta-proof-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success || typeof json.base64Pdf !== 'string') {
    throw new Error(json?.error || 'تعذر تحميل ملف إثبات التحويل من رابط بوسطة (قد يكون الرابط منتهي الصلاحية).');
  }
  const binaryStr = atob(json.base64Pdf);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const fileName =
    typeof json.fileName === 'string' && json.fileName.trim()
      ? json.fileName.trim()
      : 'bosta-transfer-proof.pdf';
  return new File([bytes], fileName, { type: 'application/pdf' });
}

function extractCashoutAndBrandFromRemittance(remit: string): {
  cashoutId: string;
  brand: string;
  externalId: string;
} {
  const clean = (remit || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { cashoutId: '', brand: '', externalId: '' };

  let externalId = '';
  const extMatch = /\(ID:\s*([^)]+)\)/i.exec(clean);
  if (extMatch) {
    externalId = extMatch[1].trim();
  }

  // Example: "Bosta CODs 23-11-26 224003 I OneToolz وان تولز . - (ID: BuJFR6UGPTuGnL85LZUbK)"
  const bostaMatch = /bosta\s+cods?\s+\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\s+(\d{4,10})\s*(?:[I|/\-]\s*(.+?))?(?:\s*-\s*\(ID:|\(ID:|$)/i.exec(
    clean
  );
  if (bostaMatch) {
    return {
      cashoutId: bostaMatch[1].trim(),
      brand: (bostaMatch[2] || '').replace(/[.\-]+$/, '').trim(),
      externalId
    };
  }

  // Generic fallback: look for 5-9 digit number right after a date or keyword
  const genericAfterDate = /\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\s+(\d{5,9})\b/.exec(clean);
  const cashoutId = genericAfterDate ? genericAfterDate[1] : '';
  return { cashoutId, brand: '', externalId };
}

function groupPdfTextItemsToLines(
  items: Array<{ str?: string; transform?: number[] }>
): string[] {
  interface PlacedToken {
    x: number;
    y: number;
    text: string;
  }
  const tokens: PlacedToken[] = [];
  for (const item of items) {
    const text = String(item.str || '');
    if (!text.trim()) continue;
    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    tokens.push({
      x: Number(tx[4]) || 0,
      y: Number(tx[5]) || 0,
      text
    });
  }

  // Sort top-to-bottom (higher y first in PDF coordinate space), then left-to-right
  tokens.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: Array<{ y: number; tokens: PlacedToken[] }> = [];
  for (const tok of tokens) {
    const existingRow = rows.find(r => Math.abs(r.y - tok.y) <= 3.5);
    if (existingRow) {
      existingRow.tokens.push(tok);
    } else {
      rows.push({ y: tok.y, tokens: [tok] });
    }
  }

  return rows
    .map(r => {
      r.tokens.sort((a, b) => a.x - b.x);
      return r.tokens
        .map(t => t.text.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    })
    .filter(Boolean);
}

export function parseEgAchLines(lines: string[], pageNumber: number): ParsedAchAdvicePage | null {
  const joined = lines.join('\n');
  const isAchReport =
    /EG-ACH|Transaction Advice Report|Batch Information|Transaction ID:|Creditor Information/i.test(
      joined
    );
  if (!isAchReport && !/Amount:\s*[\d,.]+/i.test(joined)) {
    return null;
  }

  let reportCreationDate = '';
  let batchId = '';
  let sendingDate = '';
  let settlementDate = '';
  let currency = 'EGP';
  let transactionId = '';
  let endToEndId = '';
  let instructionId = '';
  let amount = 0;
  let status = '';
  let reason = '';
  let remittanceInfo = '';
  let debtorBankName = '';
  let debtorName = '';
  let debtorIban = '';
  let creditorBankName = '';
  let creditorName = '';
  let creditorIban = '';

  let inRemittanceBlock = false;
  const remitParts: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^Debtor Information/i.test(line) || /^Bank Name:/i.test(line)) {
      inRemittanceBlock = false;
    }

    if (inRemittanceBlock) {
      remitParts.push(line);
      continue;
    }

    if (/Report Creation Date:/i.test(line)) {
      const m = /Report Creation Date:\s*([\d/-]+)/i.exec(line);
      if (m) reportCreationDate = normalizeAchDateToIso(m[1]);
    }
    if (/Batch ID:/i.test(line)) {
      const m = /Batch ID:\s*([A-Z0-9-]+)/i.exec(line);
      if (m) batchId = m[1].trim();
    }
    if (/Sending Date:/i.test(line)) {
      const m = /Sending Date:\s*([\d/-]+)/i.exec(line);
      if (m) sendingDate = normalizeAchDateToIso(m[1]);
    }
    if (/Settlement Date:/i.test(line)) {
      const m = /Settlement Date:\s*([\d/-]+)/i.exec(line);
      if (m) settlementDate = normalizeAchDateToIso(m[1]);
    }
    if (/Currency:/i.test(line)) {
      const m = /Currency:\s*([A-Z]{3})/i.exec(line);
      if (m) currency = m[1].toUpperCase();
    }
    if (/Transaction ID:/i.test(line)) {
      const m = /Transaction ID:\s*([A-Z0-9-]+)/i.exec(line);
      if (m) transactionId = m[1].trim();
    }
    if (/End To End ID:/i.test(line)) {
      const m = /End To End ID:\s*([A-Z0-9-]+)/i.exec(line);
      if (m) endToEndId = m[1].trim();
    }
    if (/Instruction ID:/i.test(line)) {
      const m = /Instruction ID:\s*([A-Z0-9-]+)/i.exec(line);
      if (m) instructionId = m[1].trim();
    }
    if (/^Amount:/i.test(line) || /\bAmount:\s*[\d,.]+/i.test(line)) {
      const m = /Amount:\s*([\d,.]+)/i.exec(line);
      if (m) amount = parseAmountSafe(m[1]);
    }
    if (/Status:/i.test(line)) {
      const m = /Status:\s*([A-Za-z]+)/i.exec(line);
      if (m) status = m[1].trim();
    }
    if (/^Reason:/i.test(line)) {
      const m = /^Reason:\s*(.*)$/i.exec(line);
      if (m) reason = m[1].trim();
    }
    if (/Remittance Information:/i.test(line)) {
      const after = line.replace(/.*Remittance Information:\s*/i, '').trim();
      if (after) remitParts.push(after);
      inRemittanceBlock = true;
    }

    // Two-column Debtor (left) & Creditor (right) rows
    if (/Bank Name:/i.test(line)) {
      const twoCols = /Bank Name:\s*(.+?)\s+Bank Name:\s*(.+)$/i.exec(line);
      if (twoCols) {
        debtorBankName = twoCols[1].trim();
        creditorBankName = twoCols[2].trim();
      } else {
        const single = /Bank Name:\s*(.+)$/i.exec(line);
        if (single) {
          if (!debtorBankName) debtorBankName = single[1].trim();
          else if (!creditorBankName) creditorBankName = single[1].trim();
        }
      }
    } else if (/^Name:/i.test(line) || /\bName:\s*/i.test(line)) {
      const twoCols = /Name:\s*(.+?)\s+Name:\s*(.+)$/i.exec(line);
      if (twoCols) {
        debtorName = twoCols[1].trim();
        creditorName = twoCols[2].trim();
      } else {
        const single = /Name:\s*(.+)$/i.exec(line);
        if (single && !/Bank Name:/i.test(line)) {
          if (!debtorName) debtorName = single[1].trim();
          else if (!creditorName) creditorName = single[1].trim();
        }
      }
    } else if (/Acc\.\s*No\.?:/i.test(line)) {
      const twoCols = /Acc\.\s*No\.?:\s*([A-Z0-9-]+).*?Acc\.\s*No\.?:\s*([A-Z0-9-]+)/i.exec(line);
      if (twoCols) {
        debtorIban = twoCols[1].trim();
        creditorIban = twoCols[2].trim();
      } else {
        const single = /Acc\.\s*No\.?:\s*([A-Z0-9-]+)/i.exec(line);
        if (single) {
          if (!debtorIban) debtorIban = single[1].trim();
          else if (!creditorIban) creditorIban = single[1].trim();
        }
      }
    }
  }

  remittanceInfo = fixPdfVisualArabicOrder(remitParts.join(' ').replace(/\s+/g, ' ').trim());
  if (amount <= 0 && !transactionId && !remittanceInfo) {
    return null;
  }

  const { cashoutId, brand, externalId } = extractCashoutAndBrandFromRemittance(remittanceInfo);

  return {
    pageNumber,
    reportCreationDate,
    batchId,
    sendingDate,
    settlementDate: settlementDate || sendingDate || reportCreationDate,
    currency,
    transactionId,
    endToEndId,
    instructionId,
    amount,
    status: status || 'Accepted',
    reason: fixPdfVisualArabicOrder(reason),
    remittanceInfo,
    extractedCashoutId: cashoutId,
    extractedBrand: brand,
    extractedExternalId: externalId,
    debtorBankName: fixPdfVisualArabicOrder(debtorBankName),
    debtorName: fixPdfVisualArabicOrder(debtorName),
    debtorIban,
    creditorBankName: fixPdfVisualArabicOrder(creditorBankName),
    creditorName: fixPdfVisualArabicOrder(creditorName),
    creditorIban
  };
}

export async function parsePdfBankAdviceFiles(
  files: File[],
  onProgress?: (pct: number, label: string) => void
): Promise<UploadedSheetFile[]> {
  ensurePdfWorker();
  const parsedFiles: UploadedSheetFile[] = [];

  for (let fIdx = 0; fIdx < files.length; fIdx++) {
    const file = files[fIdx];
    const arrayBuffer = await file.arrayBuffer();
    // Keep an untouched copy because pdf.js transfers/detaches the buffer passed to its worker
    const originalBytes = new Uint8Array(arrayBuffer);
    const workerBytes = originalBytes.slice();
    const loadingTask = pdfjsLib.getDocument({ data: workerBytes });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;
    const adviceRows: UploadedSheetFile['rows'] = [];

    try {
      for (let p = 1; p <= totalPages; p++) {
      if (onProgress) {
        const pct = Math.round((((fIdx + p / Math.max(1, totalPages)) / files.length) * 100));
        onProgress(pct, `قراءة إشعار البنك PDF (${file.name}) — صفحة ${p} من ${totalPages}`);
      }

      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      const lines = groupPdfTextItemsToLines(
        textContent.items as Array<{ str?: string; transform?: number[] }>
      );
      const advice = parseEgAchLines(lines, p);
      if (!advice) {
        // Scanned / Image-based PDF fallback via Gemini OCR
        const textLen = lines.join(' ').trim().length;
        if (textLen < 40 && typeof document !== 'undefined') {
          try {
            const viewport = page.getViewport({ scale: 1.7 });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(viewport.width));
            canvas.height = Math.max(1, Math.round(viewport.height));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              await page.render({ canvasContext: ctx, viewport, canvas }).promise;
              const base64Jpeg = canvas
                .toDataURL('image/jpeg', 0.88)
                .replace(/^data:image\/jpeg;base64,/, '');
              const ocrItems = await parsePdfPageImageViaOcr(base64Jpeg, file.name, p);
              for (const oItem of ocrItems) {
                const oRejected = String(oItem.status || '').toLowerCase().includes('reject');
                adviceRows.push({
                  sheetName: `PDF_OCR_Page_${p}`,
                  rowIndex: p,
                  raw: {
                    'Value Date': oItem.date || new Date().toISOString().slice(0, 10),
                    'Credit Amount': oRejected ? 0 : oItem.amount,
                    Amount: oItem.amount,
                    Currency: 'EGP',
                    Description: oItem.description || `إشعار بنكي PDF ممسوح ضوئياً (صفحة ${p})`,
                    Reference: oItem.reference || '',
                    'Cashout ID': oItem.cashoutId || '',
                    Status: oItem.status || 'Accepted',
                    'Creditor IBAN': oItem.receiverIban || '',
                    'Creditor Bank': oItem.receiverBank || '',
                    'Debtor Name': oItem.senderName || '',
                    _sourceType: 'receipt_ocr',
                    _achStatus: oItem.status || 'Accepted',
                    _transactionId: oItem.reference || '',
                    _extractedCashoutId: oItem.cashoutId || '',
                    _creditorIban: oItem.receiverIban || '',
                    _creditorBank: oItem.receiverBank || '',
                    _debtorName: oItem.senderName || '',
                    _rawAmount: oItem.amount,
                    _attachmentPageNumber: p
                  }
                });
              }
            }
          } catch {
            // ignore canvas/OCR failure on non-bank pages
          }
        }
        continue;
      }

      const isRejected = advice.status.toLowerCase().includes('reject');
      const descParts = [
        advice.remittanceInfo || `${advice.debtorName || 'Bank Transfer'}`,
        advice.extractedBrand ? `البراند: ${advice.extractedBrand}` : '',
        advice.creditorBankName ? `إلى: ${advice.creditorBankName}` : '',
        isRejected ? `[مرفوض: ${advice.reason || advice.status}]` : ''
      ].filter(Boolean);

      adviceRows.push({
        sheetName: `PDF_Page_${p}`,
        rowIndex: p,
        raw: {
          'Value Date': advice.settlementDate,
          'Credit Amount': isRejected ? 0 : advice.amount,
          'Amount': advice.amount,
          'Currency': advice.currency,
          'Description': descParts.join(' · '),
          'Reference': advice.transactionId || advice.endToEndId || advice.batchId,
          'Cashout ID': advice.extractedCashoutId,
          'Status': advice.status,
          'Reason': advice.reason,
          'Creditor IBAN': advice.creditorIban,
          'Creditor Bank': advice.creditorBankName,
          'Creditor Name': advice.creditorName,
          'Debtor Name': advice.debtorName,
          'Debtor IBAN': advice.debtorIban,
          'Batch ID': advice.batchId,
          'Brand': advice.extractedBrand,
          _sourceType: 'pdf_ach',
          _achStatus: advice.status,
          _achReason: advice.reason,
          _transactionId: advice.transactionId,
          _batchId: advice.batchId,
          _endToEndId: advice.endToEndId,
          _extractedCashoutId: advice.extractedCashoutId,
          _extractedBrand: advice.extractedBrand,
          _extractedExternalId: advice.extractedExternalId,
          _creditorIban: advice.creditorIban,
          _creditorName: advice.creditorName,
          _creditorBank: advice.creditorBankName,
          _debtorName: advice.debtorName,
          _debtorIban: advice.debtorIban,
          _debtorBank: advice.debtorBankName,
          _rawAmount: advice.amount,
          _attachmentPageNumber: p
        }
      });
      }
    } finally {
      await loadingTask.destroy().catch(() => {});
    }

    if (adviceRows.length > 0) {
      const pdfAttachmentDataUrl = arrayBufferToPdfDataUrl(originalBytes);
      parsedFiles.push({
        id: `sheet_pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        fileName: file.name,
        role: 'bank_statement',
        carrierName: 'EG-ACH Bank PDF',
        sheetNames: [`PDF (${totalPages} صفحة)`],
        headers: [
          'Value Date',
          'Credit Amount',
          'Description',
          'Reference',
          'Cashout ID',
          'Status',
          'Creditor IBAN',
          'Creditor Bank',
          'Debtor Name',
          'Brand'
        ],
        rows: adviceRows,
        attachmentDataUrl: pdfAttachmentDataUrl,
        attachmentMimeType: pdfAttachmentDataUrl ? 'application/pdf' : undefined,
        uploadedAt: new Date().toISOString()
      });
    }
  }

  return parsedFiles;
}
