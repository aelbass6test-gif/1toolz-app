import type { UploadedSheetFile } from './codReconciliation';

export interface ParsedReceiptTransferItem {
  amount: number;
  date: string;
  reference: string;
  cashoutId: string;
  senderName: string;
  receiverBank: string;
  receiverIban: string;
  status: string;
  description: string;
}

export function isReceiptImageFile(file: File): boolean {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  return (
    type.startsWith('image/') ||
    name.endsWith('.png') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.webp')
  );
}

async function fileToCompressedJpegBase64(file: File): Promise<{ base64Data: string; mimeType: string }> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return { base64Data: btoa(bin), mimeType: file.type || 'image/jpeg' };
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1800;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        URL.revokeObjectURL(url);
        resolve({
          base64Data: dataUrl.replace(/^data:image\/jpeg;base64,/, ''),
          mimeType: 'image/jpeg'
        });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تعذر قراءة صورة الإيصال'));
    };
    img.src = url;
  });
}

function toBankSheetRow(
  item: ParsedReceiptTransferItem,
  idx: number,
  sourceType: 'receipt_ocr' | 'bank_sms',
  sheetName: string
): UploadedSheetFile['rows'][number] {
  const amt = Math.round((Number(item.amount) || 0) * 100) / 100;
  const isRejected = String(item.status || '').toLowerCase().includes('reject');
  const desc = [
    item.description || (sourceType === 'receipt_ocr' ? 'إيصال تحويل بنكي / إنستاباي' : 'إشعار رسالة/إيميل بنكي'),
    item.senderName ? `المرسل: ${item.senderName}` : '',
    item.receiverBank ? `البنك: ${item.receiverBank}` : ''
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    sheetName,
    rowIndex: idx + 1,
    raw: {
      'Value Date': item.date || new Date().toISOString().slice(0, 10),
      'Credit Amount': isRejected ? 0 : amt,
      Amount: amt,
      Currency: 'EGP',
      Description: desc,
      Reference: item.reference || '',
      'Cashout ID': item.cashoutId || '',
      Status: item.status || 'Accepted',
      'Creditor IBAN': item.receiverIban || '',
      'Creditor Bank': item.receiverBank || '',
      'Debtor Name': item.senderName || '',
      _sourceType: sourceType,
      _achStatus: item.status || 'Accepted',
      _transactionId: item.reference || '',
      _extractedCashoutId: item.cashoutId || '',
      _creditorIban: item.receiverIban || '',
      _creditorBank: item.receiverBank || '',
      _debtorName: item.senderName || '',
      _rawAmount: amt
    }
  };
}

export async function parsePdfPageImageViaOcr(
  base64Jpeg: string,
  fileName: string,
  pageNumber: number
): Promise<ParsedReceiptTransferItem[]> {
  try {
    const resp = await fetch('/api/ai/parse-bank-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64Data: base64Jpeg,
        mimeType: 'image/jpeg',
        fileName: `${fileName} (page ${pageNumber})`
      })
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success || !Array.isArray(json.items)) return [];
    return json.items.map((it: any) => ({
      amount: Number(it?.amount) || 0,
      date: String(it?.date || '').trim(),
      reference: String(it?.reference || '').trim(),
      cashoutId: String(it?.cashoutId || '').trim(),
      senderName: String(it?.senderName || '').trim(),
      receiverBank: String(it?.receiverBank || '').trim(),
      receiverIban: String(it?.receiverIban || '').trim(),
      status: String(it?.status || 'Accepted').trim(),
      description: String(it?.description || '').trim()
    }));
  } catch {
    return [];
  }
}

export async function parseReceiptImagesToBankSheets(
  files: File[],
  onProgress?: (pct: number, label: string) => void
): Promise<UploadedSheetFile[]> {
  const resultFiles: UploadedSheetFile[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(
      Math.round(((i + 0.3) / Math.max(1, files.length)) * 100),
      `قراءة إيصال البنك بالذكاء الاصطناعي (${file.name})...`
    );

    const { base64Data, mimeType } = await fileToCompressedJpegBase64(file);
    const resp = await fetch('/api/ai/parse-bank-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64Data,
        mimeType,
        fileName: file.name
      })
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success) {
      throw new Error(json?.error || `تعذر قراءة الإيصال ${file.name}`);
    }

    const items: ParsedReceiptTransferItem[] = (Array.isArray(json.items) ? json.items : []).map(
      (it: any) => ({
        amount: Number(it?.amount) || 0,
        date: String(it?.date || '').trim(),
        reference: String(it?.reference || '').trim(),
        cashoutId: String(it?.cashoutId || '').trim(),
        senderName: String(it?.senderName || '').trim(),
        receiverBank: String(it?.receiverBank || '').trim(),
        receiverIban: String(it?.receiverIban || '').trim(),
        status: String(it?.status || 'Accepted').trim(),
        description: String(it?.description || '').trim()
      })
    );

    if (items.length > 0) {
      resultFiles.push({
        id: `sheet_ocr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        fileName: file.name,
        role: 'bank_statement',
        carrierName: 'إيصال بنكي / إنستاباي (OCR)',
        sheetNames: ['OCR Receipt'],
        headers: [
          'Value Date',
          'Credit Amount',
          'Description',
          'Reference',
          'Cashout ID',
          'Status',
          'Creditor IBAN',
          'Creditor Bank',
          'Debtor Name'
        ],
        rows: items.map((it, idx) => toBankSheetRow(it, idx, 'receipt_ocr', 'OCR_Receipt')),
        attachmentDataUrl: `data:${mimeType};base64,${base64Data}`,
        attachmentMimeType: mimeType,
        uploadedAt: new Date().toISOString()
      });
    }
  }

  return resultFiles;
}

function quickRegexParseBankSmsLines(rawText: string): ParsedReceiptTransferItem[] {
  const chunks = rawText
    .split(/\n{2,}|(?=Dear\s|تم\s+(?:إيداع|ايداع|تحويل|استلام)|Credit\s+Alert|InstaPay)/i)
    .map(c => c.trim())
    .filter(c => c.length >= 10);

  const items: ParsedReceiptTransferItem[] = [];
  for (const chunk of chunks) {
    // Only extract credit/incoming deposits cleanly
    const isDebit =
      /(?:debited|withdrawn|purchase|خصم|سحب|شراء)\s+(?:by|of|مبلغ)?/i.test(chunk) &&
      !/(?:credited|deposit|received|إيداع|ايداع|استلام|تحويل وارد|تم إضافة)/i.test(chunk);
    if (isDebit) continue;

    const amtMatch =
      /(?:EGP|ج\.?م\.?|جنيه)\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:EGP|LE|ج\.?م\.?|جنيه)/i.exec(
        chunk
      );
    const numStr = (amtMatch?.[1] || amtMatch?.[2] || '').replace(/,/g, '');
    const amount = parseFloat(numStr);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const dateMatch = /(\d{4}-\d{2}-\d{2})|(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/.exec(chunk);
    let date = new Date().toISOString().slice(0, 10);
    if (dateMatch?.[1]) {
      date = dateMatch[1];
    } else if (dateMatch?.[2]) {
      const parts = dateMatch[2].split(/[/-]/);
      if (parts.length === 3) {
        const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
        date = `${y}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      }
    }

    const refMatch = /(?:ref(?:erence)?|txn|ipn|مرجع|رقم العملية)\s*[:#]?\s*([A-Z0-9\-]{4,24})/i.exec(
      chunk
    );
    const cashoutMatch = /(?:bosta\s+cods?[^0-9]*|cashout\s*[:#]?\s*|دفعة\s*[:#]?\s*)(\d{5,9})/i.exec(
      chunk
    );
    const senderMatch = /(?:from|من)\s+([A-Za-z\u0600-\u06FF\s]{3,32})(?:on|بتاريخ|\.|\n|$)/i.exec(
      chunk
    );

    items.push({
      amount: Math.round(amount * 100) / 100,
      date,
      reference: refMatch?.[1]?.trim() || '',
      cashoutId: cashoutMatch?.[1]?.trim() || '',
      senderName: senderMatch?.[1]?.trim() || (/bosta|بوسطة/i.test(chunk) ? 'Bosta' : ''),
      receiverBank: /instapay|إنستاباي/i.test(chunk)
        ? 'InstaPay'
        : /cib/i.test(chunk)
        ? 'CIB'
        : /nbe|الأهلي|الاهلي/i.test(chunk)
        ? 'الأهلي المصري'
        : /misr|مصر/i.test(chunk)
        ? 'بنك مصر'
        : '',
      receiverIban: '',
      status: /reject|مرفوض|فشل/i.test(chunk) ? 'Rejected' : 'Accepted',
      description: chunk.replace(/\s+/g, ' ').slice(0, 180)
    });
  }

  return items;
}

export async function parseBankSmsOrEmailText(rawText: string): Promise<UploadedSheetFile | null> {
  const clean = (rawText || '').trim();
  if (!clean) return null;

  let items = quickRegexParseBankSmsLines(clean);

  // If regex missed or text is complex multi-line email/SMS, ask Gemini server endpoint
  if (items.length === 0) {
    const resp = await fetch('/api/ai/parse-bank-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: clean })
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success) {
      throw new Error(json?.error || 'تعذر استخراج بيانات الإيداع من النص.');
    }
    items = (Array.isArray(json.items) ? json.items : []).map((it: any) => ({
      amount: Number(it?.amount) || 0,
      date: String(it?.date || '').trim(),
      reference: String(it?.reference || '').trim(),
      cashoutId: String(it?.cashoutId || '').trim(),
      senderName: String(it?.senderName || '').trim(),
      receiverBank: String(it?.receiverBank || '').trim(),
      receiverIban: String(it?.receiverIban || '').trim(),
      status: String(it?.status || 'Accepted').trim(),
      description: String(it?.description || '').trim()
    }));
  }

  if (items.length === 0) return null;

  const stamp = new Date().toISOString().slice(11, 16).replace(':', '-');
  return {
    id: `sheet_sms_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    fileName: `Bank_Alert_${stamp}.txt`,
    role: 'bank_statement',
    carrierName: 'رسالة / إيميل بنكي',
    sheetNames: ['Bank Alert'],
    headers: [
      'Value Date',
      'Credit Amount',
      'Description',
      'Reference',
      'Cashout ID',
      'Status',
      'Creditor IBAN',
      'Creditor Bank',
      'Debtor Name'
    ],
    rows: items.map((it, idx) => toBankSheetRow(it, idx, 'bank_sms', 'Bank_Alert')),
    uploadedAt: new Date().toISOString()
  };
}
