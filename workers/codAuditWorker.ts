/// <reference lib="webworker" />
import * as XLSX from 'xlsx';
import { CodCarrierPresetId } from '../types';
import {
  detectUploadedSheetRole,
  runTwoWayCodAudit,
  UploadedSheetFile,
  UploadedSheetRole
} from '../utils/codReconciliation';
import { detectCarrierFromHeadersAndFilename } from '../utils/codCarrierPresets';

export interface WorkerParseFileInput {
  fileName: string;
  buffer: ArrayBuffer;
  forcedRole?: UploadedSheetRole;
  preferredPreset?: CodCarrierPresetId;
}

export type CodWorkerRequest =
  | {
      type: 'parse_files';
      requestId: string;
      files: WorkerParseFileInput[];
    }
  | {
      type: 'run_audit';
      requestId: string;
      auditParams: Parameters<typeof runTwoWayCodAudit>[0];
    };

export type CodWorkerResponse =
  | {
      type: 'progress';
      requestId: string;
      percent: number;
      label: string;
    }
  | {
      type: 'parsed_files';
      requestId: string;
      files: UploadedSheetFile[];
    }
  | {
      type: 'audit_result';
      requestId: string;
      result: ReturnType<typeof runTwoWayCodAudit>;
    }
  | {
      type: 'error';
      requestId: string;
      error: string;
    };

function readWorkbookInWorker(buffer: ArrayBuffer, fileName: string): XLSX.WorkBook {
  const bytes = new Uint8Array(buffer);
  const isZipXlsx = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOleXls =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  const lowerName = fileName.toLowerCase();
  const isTextCsv =
    !isZipXlsx &&
    !isOleXls &&
    (lowerName.endsWith('.csv') ||
      lowerName.endsWith('.tsv') ||
      lowerName.endsWith('.txt') ||
      (!lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')));

  if (isTextCsv) {
    let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (text.includes('\uFFFD')) {
      try {
        text = new TextDecoder('windows-1256').decode(bytes);
      } catch {
        // fallback to utf-8
      }
    }
    return XLSX.read(text, { type: 'string', raw: true });
  }

  return XLSX.read(buffer, { type: 'array' });
}

self.onmessage = (event: MessageEvent<CodWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  try {
    if (msg.type === 'parse_files') {
      const total = Math.max(1, msg.files.length);
      const parsedFiles: UploadedSheetFile[] = [];

      msg.files.forEach((item, idx) => {
        const pct = Math.round(((idx + 0.3) / total) * 90);
        self.postMessage({
          type: 'progress',
          requestId: msg.requestId,
          percent: pct,
          label: `جاري قراءة ${item.fileName} (${idx + 1} من ${total})...`
        } satisfies CodWorkerResponse);

        const workbook = readWorkbookInWorker(item.buffer, item.fileName);
        const headerSet = new Set<string>();
        const combinedRows: UploadedSheetFile['rows'] = [];

        workbook.SheetNames.forEach(sheetName => {
          const ws = workbook.Sheets[sheetName];
          if (!ws) return;
          const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
          if (json.length === 0) return;

          json.forEach((rawRow, rIdx) => {
            Object.keys(rawRow).forEach(k => {
              const cleanKey = String(k).trim();
              if (cleanKey && !cleanKey.startsWith('__EMPTY')) {
                headerSet.add(cleanKey);
              }
            });
            combinedRows.push({
              sheetName,
              rowIndex: rIdx + 2,
              raw: rawRow
            });
          });
        });

        if (combinedRows.length > 0) {
          const headers = Array.from(headerSet);
          const role =
            item.forcedRole || detectUploadedSheetRole(item.fileName, workbook.SheetNames, headers);
          const detectedCarrier =
            role === 'bank_statement'
              ? { presetId: 'auto' as CodCarrierPresetId, carrierName: 'كشف حساب بنكي' }
              : detectCarrierFromHeadersAndFilename(
                  item.fileName,
                  headers,
                  item.preferredPreset || 'auto'
                );

          parsedFiles.push({
            id: `sheet_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            fileName: item.fileName,
            role,
            carrierName: detectedCarrier.carrierName,
            presetId: detectedCarrier.presetId,
            sheetNames: workbook.SheetNames,
            headers,
            rows: combinedRows,
            uploadedAt: new Date().toISOString()
          });
        }
      });

      self.postMessage({
        type: 'progress',
        requestId: msg.requestId,
        percent: 100,
        label: 'تمت قراءة جميع الملفات بنجاح'
      } satisfies CodWorkerResponse);

      self.postMessage({
        type: 'parsed_files',
        requestId: msg.requestId,
        files: parsedFiles
      } satisfies CodWorkerResponse);
      return;
    }

    if (msg.type === 'run_audit') {
      self.postMessage({
        type: 'progress',
        requestId: msg.requestId,
        percent: 45,
        label: 'جاري تشغيل محرك التدقيق والمطابقة...'
      } satisfies CodWorkerResponse);

      const result = runTwoWayCodAudit(msg.auditParams);

      self.postMessage({
        type: 'audit_result',
        requestId: msg.requestId,
        result
      } satisfies CodWorkerResponse);
    }
  } catch (err: unknown) {
    self.postMessage({
      type: 'error',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : 'فشل تنفيذ المعالجة في الخلفية'
    } satisfies CodWorkerResponse);
  }
};
