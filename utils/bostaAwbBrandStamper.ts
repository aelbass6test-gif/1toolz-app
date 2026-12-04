import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { jsPDF } from 'jspdf';
import type { Order, BostaBrand, BostaConfig } from '../types';

let workerConfigured = false;
function ensurePdfWorker(): void {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export interface MerchantCellBounds {
  topBorder: number;
  bottomBorder: number;
  leftBorder: number;
  rightBorder: number;
  labelBottomY?: number;
}

interface PositionedTextItem {
  str: string;
  norm: string;
  vx: number;
  vy: number;
  widthPx: number;
  fontPx: number;
}

/**
 * Resolves the configured default Bosta brand name from BostaConfig and optional store name fallback.
 */
export function resolveConfiguredDefaultBrandName(
  bostaConfig?: Partial<BostaConfig> | null,
  bostaBrands?: BostaBrand[],
  storeNameFallback?: string
): string {
  const activeBrands = (
    Array.isArray(bostaBrands) && bostaBrands.length > 0
      ? bostaBrands
      : Array.isArray(bostaConfig?.bostaBrands)
        ? bostaConfig!.bostaBrands!
        : []
  ).filter((b) => b && !b.isArchived);

  if (bostaConfig?.defaultBrandId) {
    const matchedDefault = activeBrands.find(
      (b) => b._id === bostaConfig.defaultBrandId || b.id === bostaConfig.defaultBrandId
    );
    if (matchedDefault?.brandName) return matchedDefault.brandName.trim();
  }

  if (bostaConfig?.defaultBrandName && bostaConfig.defaultBrandName.trim()) {
    return bostaConfig.defaultBrandName.trim();
  }

  if (storeNameFallback && storeNameFallback.trim()) {
    return storeNameFallback.trim();
  }

  if (activeBrands[0]?.brandName) {
    return activeBrands[0].brandName.trim();
  }

  return '';
}

/**
 * Resolves the merchant/brand display name for a Bosta order using explicit sub-sender/brand fields,
 * Bosta Brand Manager ID lookup, order storeName, configured Bosta default brand, or workspace fallback.
 */
export function resolveOrderBrandName(
  order?: Partial<Order> | null,
  bostaBrands?: BostaBrand[],
  fallbackBrand?: string,
  bostaConfig?: Partial<BostaConfig> | null
): string {
  const effectiveDefault = resolveConfiguredDefaultBrandName(
    bostaConfig,
    bostaBrands,
    fallbackBrand
  );
  if (!order) return effectiveDefault;

  const direct = String(
    order.subSenderName ||
    order.merchantBrandName ||
    order.merchantName ||
    ''
  ).trim();
  if (direct) return direct;

  if (order.bostaBrandId && Array.isArray(bostaBrands)) {
    const matched = bostaBrands.find(
      (b) => b && !b.isArchived && (b._id === order.bostaBrandId || b.id === order.bostaBrandId)
    );
    if (matched?.brandName) return matched.brandName.trim();
  }

  const orderStoreName = String((order as any).storeName || '').trim();
  if (orderStoreName) return orderStoreName;

  return effectiveDefault;
}

function normalizePdfArabicText(val: string): string {
  return String(val || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isMerchantHeaderLabel(str: string): boolean {
  const compact = normalizePdfArabicText(str)
    .replace(/[\s:：\-|]/g, '')
    .toLowerCase();
  if (!compact) return false;
  return (
    compact === 'التاجر' ||
    compact === 'رجاتلا' ||
    compact.includes('التاجر') ||
    compact.includes('رجاتلا') ||
    compact === 'merchant' ||
    compact === 'seller' ||
    compact === 'shipper'
  );
}

/**
 * Given a point (probeX, probeY) inside the merchant label on the rendered canvas,
 * scans outward along pixel darkness lines to locate the exact 4 enclosing cell border lines.
 */
function scanCellAroundPoint(
  isDark: (x: number, y: number) => boolean,
  w: number,
  h: number,
  probeX: number,
  probeY: number,
  labelBottomY?: number
): MerchantCellBounds | null {
  const segLeft = Math.max(0, Math.round(probeX - 10));
  const segRight = Math.min(w - 1, Math.round(probeX + 10));
  if (segRight - segLeft < 8) return null;

  const isHorizAt = (y: number, x1 = segLeft, x2 = segRight, ratio = 0.65): boolean => {
    if (y < 0 || y >= h) return false;
    let dark = 0;
    for (let x = x1; x <= x2; x++) {
      if (isDark(x, y)) dark++;
    }
    return dark >= (x2 - x1 + 1) * ratio;
  };

  let topBorder = -1;
  const minTopY = Math.max(0, Math.round(probeY - h * 0.14));
  for (let y = Math.round(probeY) - 2; y >= minTopY; y--) {
    if (isHorizAt(y)) {
      topBorder = y;
      break;
    }
  }
  if (topBorder === -1) return null;

  let bottomBorder = -1;
  const minBotY = Math.max(Math.round(probeY) + 8, topBorder + 28);
  const maxBotY = Math.min(h - 1, topBorder + Math.round(h * 0.28));
  for (let y = minBotY; y <= maxBotY; y++) {
    if (isHorizAt(y)) {
      bottomBorder = y;
      break;
    }
  }
  if (bottomBorder === -1 || bottomBorder - topBorder < 28) return null;

  const cellH = bottomBorder - topBorder;
  const yVertStart = topBorder + Math.max(3, Math.floor(cellH * 0.08));
  const yVertEnd = bottomBorder - Math.max(3, Math.floor(cellH * 0.08));
  const isVertAt = (x: number): boolean => {
    if (x < 0 || x >= w || yVertEnd <= yVertStart) return false;
    let dark = 0;
    for (let y = yVertStart; y <= yVertEnd; y++) {
      if (isDark(x, y) || isDark(x - 1, y) || isDark(x + 1, y)) dark++;
    }
    return dark >= (yVertEnd - yVertStart + 1) * 0.72;
  };

  let leftBorder = -1;
  const minLeftX = Math.max(0, Math.round(probeX - w * 0.42));
  for (let x = Math.round(probeX) - 4; x >= minLeftX; x--) {
    if (isVertAt(x)) {
      leftBorder = x + 1;
      break;
    }
  }

  let rightBorder = -1;
  const maxRightX = Math.min(w - 1, Math.round(probeX + w * 0.42));
  for (let x = Math.round(probeX) + 4; x <= maxRightX; x++) {
    if (isVertAt(x)) {
      rightBorder = x;
      break;
    }
  }

  const cellW = rightBorder - leftBorder;
  // Merchant cell in both A4 and A6 is always 14%..46% of page width (reject oversized neighbor cells)
  if (leftBorder === -1 || rightBorder === -1 || cellW < w * 0.14 || cellW > w * 0.46) {
    return null;
  }

  // Re-verify bottomBorder across full interior cell width to prevent stopping early on a thick glyph stroke
  const innerX1 = leftBorder + Math.max(6, Math.round(cellW * 0.15));
  const innerX2 = rightBorder - Math.max(6, Math.round(cellW * 0.15));
  if (innerX2 > innerX1 + 20 && !isHorizAt(bottomBorder, innerX1, innerX2, 0.7)) {
    for (let y = bottomBorder + 1; y <= maxBotY; y++) {
      if (isHorizAt(y, innerX1, innerX2, 0.7)) {
        bottomBorder = y;
        break;
      }
    }
  }

  return { topBorder, bottomBorder, leftBorder, rightBorder, labelBottomY };
}

/**
 * Collapses consecutive dark line indices into center line coordinates.
 */
function collapseBorderBands(indices: number[]): number[] {
  if (indices.length === 0) return [];
  const bands: number[] = [];
  let start = indices[0];
  let prev = indices[0];
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] - prev <= 3) {
      prev = indices[i];
    } else {
      bands.push(Math.round((start + prev) / 2));
      start = indices[i];
      prev = indices[i];
    }
  }
  bands.push(Math.round((start + prev) / 2));
  return bands;
}

/**
 * Geometric fallback detector for both A4 (landscape waybill inside portrait/landscape page)
 * and A6 (portrait thermal label) when PDF text layer lacks readable Arabic glyph labels.
 */
function findMerchantCellsFallback(
  isDark: (x: number, y: number) => boolean,
  w: number,
  h: number,
  basePtWidth: number
): MerchantCellBounds[] {
  let wbTop = -1;
  let wbBottom = -1;
  let wbLeft = w;
  let wbRight = 0;

  for (let y = 0; y < h; y++) {
    let run = 0;
    let maxRun = 0;
    let runStart = 0;
    let bestStart = 0;
    let bestEnd = 0;
    for (let x = 0; x < w; x++) {
      if (isDark(x, y)) {
        if (run === 0) runStart = x;
        run++;
        if (run > maxRun) {
          maxRun = run;
          bestStart = runStart;
          bestEnd = x;
        }
      } else {
        run = 0;
      }
    }
    if (maxRun > w * 0.42) {
      if (wbTop === -1) wbTop = y;
      wbBottom = y;
      if (bestStart < wbLeft) wbLeft = bestStart;
      if (bestEnd > wbRight) wbRight = bestEnd;
    }
  }

  if (wbTop === -1 || wbBottom <= wbTop || wbRight <= wbLeft) {
    return [];
  }

  const wbW = wbRight - wbLeft;
  const wbH = wbBottom - wbTop;
  // Genuine A6 thermal labels are narrow (~283pt x 425pt); A4 portrait pages are 595pt x 842pt
  const isPortraitA6 = basePtWidth < 380 && h > w;

  if (isPortraitA6) {
    // Structural detection on A6 portrait: find the 3-column row in the upper half (QR | التاجر | توصيل إلى)
    const hx1 = wbLeft + Math.floor(wbW * 0.08);
    const hx2 = wbRight - Math.floor(wbW * 0.08);
    const yStart = wbTop + Math.floor(wbH * 0.14);
    const yEnd = wbTop + Math.floor(wbH * 0.52);

    const rawHorizYs: number[] = [];
    for (let y = yStart; y <= yEnd; y++) {
      let dark = 0;
      for (let x = hx1; x <= hx2; x++) {
        if (isDark(x, y)) dark++;
      }
      if (dark >= (hx2 - hx1 + 1) * 0.65) {
        rawHorizYs.push(y);
      }
    }
    const horizLines = collapseBorderBands(rawHorizYs);

    for (let i = 0; i < horizLines.length - 1; i++) {
      const topBorder = horizLines[i];
      const bottomBorder = horizLines[i + 1];
      const rowH = bottomBorder - topBorder;
      if (rowH < wbH * 0.055 || rowH > wbH * 0.24) continue;

      const yMid1 = topBorder + Math.floor(rowH * 0.25);
      const yMid2 = topBorder + Math.floor(rowH * 0.75);
      const vMinX = wbLeft + Math.floor(wbW * 0.10);
      const vMaxX = wbLeft + Math.floor(wbW * 0.66);

      const rawVertXs: number[] = [];
      for (let x = vMinX; x <= vMaxX; x++) {
        let dark = 0;
        for (let y = yMid1; y <= yMid2; y++) {
          if (isDark(x, y)) dark++;
        }
        if (dark >= (yMid2 - yMid1 + 1) * 0.6) {
          rawVertXs.push(x);
        }
      }
      const vertLines = collapseBorderBands(rawVertXs);

      // In A6 Bosta labels, QR|التاجر divider sits around 13%..29% wbW and التاجر|توصيل إلى sits around 39%..62% wbW
      const leftBorder = vertLines.find(
        (vx) => vx >= wbLeft + wbW * 0.12 && vx <= wbLeft + wbW * 0.29
      );
      const rightBorder = vertLines.find(
        (vx) => vx >= wbLeft + wbW * 0.39 && vx <= wbLeft + wbW * 0.62
      );

      if (
        leftBorder !== undefined &&
        rightBorder !== undefined &&
        rightBorder - leftBorder >= wbW * 0.16 &&
        rightBorder - leftBorder <= wbW * 0.44
      ) {
        return [{ topBorder, bottomBorder, leftBorder, rightBorder }];
      }
    }

    return [];
  }

  // A4 layout: may contain 1 landscape waybill (wbH <= wbW * 1.05) or 2 stacked landscape waybills
  const regions: Array<{ top: number; height: number }> =
    wbH > wbW * 1.1
      ? [
          { top: wbTop, height: Math.floor(wbH * 0.48) },
          { top: wbTop + Math.floor(wbH * 0.5), height: Math.floor(wbH * 0.48) },
        ]
      : [{ top: wbTop, height: wbH }];

  const results: MerchantCellBounds[] = [];
  const xScan1 = wbLeft + Math.floor(wbW * 0.76);
  const xScan2 = wbLeft + Math.floor(wbW * 0.92);

  for (const reg of regions) {
    const isHorizLine = (y: number): boolean => {
      let dark = 0;
      for (let x = xScan1; x <= xScan2; x++) {
        if (isDark(x, y)) dark++;
      }
      return dark > (xScan2 - xScan1) * 0.65;
    };

    const yAnchor = reg.top + Math.floor(reg.height * 0.56);
    let topBorder = reg.top + Math.floor(reg.height * 0.505);
    for (let y = yAnchor; y >= reg.top + Math.floor(reg.height * 0.36); y--) {
      if (isHorizLine(y)) {
        topBorder = y;
        break;
      }
    }

    let bottomBorder = reg.top + Math.floor(reg.height * 0.64);
    for (let y = yAnchor; y <= reg.top + Math.floor(reg.height * 0.72); y++) {
      if (isHorizLine(y)) {
        bottomBorder = y;
        break;
      }
    }

    if (bottomBorder - topBorder < reg.height * 0.05) continue;

    const yMid1 = topBorder + Math.floor((bottomBorder - topBorder) * 0.25);
    const yMid2 = topBorder + Math.floor((bottomBorder - topBorder) * 0.75);
    const isVertLine = (x: number): boolean => {
      let dark = 0;
      for (let y = yMid1; y <= yMid2; y++) {
        if (isDark(x, y)) dark++;
      }
      return dark > (yMid2 - yMid1) * 0.65;
    };

    const xAnchor = wbLeft + Math.floor(wbW * 0.83);
    let leftBorder = wbLeft + Math.floor(wbW * 0.722);
    for (let x = xAnchor; x >= wbLeft + Math.floor(wbW * 0.63); x--) {
      if (isVertLine(x)) {
        leftBorder = x;
        break;
      }
    }

    let rightBorder = wbRight;
    for (let x = xAnchor; x <= Math.min(w - 1, wbRight + 6); x++) {
      if (isVertLine(x)) {
        rightBorder = x;
        break;
      }
    }

    if (rightBorder - leftBorder >= wbW * 0.15) {
      results.push({ topBorder, bottomBorder, leftBorder, rightBorder });
    }
  }

  return results;
}

/**
 * Finds the horizontal whitespace gap row separating the "التاجر:" header label from the printed
 * business value beneath it, guaranteeing the label remains intact while the value is cleanly replaced.
 */
function findHeaderValueSplitY(
  isDark: (x: number, y: number) => boolean,
  cell: MerchantCellBounds
): number {
  const cellW = cell.rightBorder - cell.leftBorder;
  const cellH = cell.bottomBorder - cell.topBorder;
  const xStart = cell.leftBorder + Math.max(6, Math.round(cellW * 0.06));
  const xEnd = cell.rightBorder - Math.max(6, Math.round(cellW * 0.06));

  const scanStartY = cell.topBorder + Math.round(cellH * 0.24);
  const scanEndY = cell.topBorder + Math.round(cellH * 0.48);

  if (xEnd > xStart + 10 && scanEndY > scanStartY + 4) {
    let sawLabelInk = false;
    let emptyGapStart = -1;

    // Confirm label ink exists in the top ~26% first
    const labelCheckStart = cell.topBorder + Math.max(3, Math.round(cellH * 0.08));
    for (let y = labelCheckStart; y < scanStartY; y++) {
      let rowDark = 0;
      for (let x = xStart; x <= xEnd; x++) {
        if (isDark(x, y)) rowDark++;
      }
      if (rowDark >= 3) {
        sawLabelInk = true;
        break;
      }
    }

    if (sawLabelInk) {
      let lastInkY = scanStartY - 1;
      for (let y = scanStartY; y <= scanEndY; y++) {
        let rowDark = 0;
        for (let x = xStart; x <= xEnd; x++) {
          if (isDark(x, y)) rowDark++;
        }
        if (rowDark === 0) {
          if (emptyGapStart === -1) emptyGapStart = y;
        } else {
          if (emptyGapStart !== -1 && y - emptyGapStart >= 3) {
            // Return midpoint of the pure-white gap so both the 'ر' descender above and value below stay cleanly separated
            return Math.min(y - 1, Math.max(lastInkY + 3, Math.round((emptyGapStart + y) / 2)));
          }
          emptyGapStart = -1;
          lastInkY = y;
        }
      }
      if (emptyGapStart !== -1) {
        return Math.min(scanEndY, Math.max(lastInkY + 3, emptyGapStart + 3));
      }
    }
  }

  if (cell.labelBottomY) {
    const minTop = cell.topBorder + Math.ceil(cellH * 0.32);
    const maxTop = cell.topBorder + Math.ceil(cellH * 0.44);
    return Math.max(minTop, Math.min(maxTop, cell.labelBottomY + 4));
  }

  return cell.topBorder + Math.ceil(cellH * 0.37);
}

/**
 * Resolves which brand name belongs to a specific AWB cell/page by matching tracking number
 * or order reference near the cell (when multiple AWBs share one A4 sheet) or across the page.
 */
function resolveBrandForCell(
  items: PositionedTextItem[],
  pageTextNorm: string,
  cellCenterY: number,
  pageHeight: number,
  defaultBrandName?: string,
  orders?: Order[],
  bostaBrands?: BostaBrand[],
  bostaConfig?: Partial<BostaConfig> | null
): string {
  if (Array.isArray(orders) && orders.length > 0) {
    // Prefer matching tracking number / order ref within the same half of the page (handles 2 AWBs per A4 page)
    const nearbyText = items
      .filter((it) => Math.abs(it.vy - cellCenterY) <= pageHeight * 0.45)
      .map((it) => it.norm)
      .join(' ')
      .replace(/\s+/g, ' ');

    const searchScopes = nearbyText ? [nearbyText, pageTextNorm] : [pageTextNorm];
    for (const scope of searchScopes) {
      if (!scope) continue;
      for (const o of orders) {
        const brand = resolveOrderBrandName(o, bostaBrands, undefined, bostaConfig);
        if (!brand) continue;
        const tracking = String(o.bostaTrackingNumber || o.waybillNumber || '').trim();
        const orderRef = String(o.orderNumber || o.id || '').trim();
        if (
          (tracking && tracking.length >= 5 && scope.includes(tracking)) ||
          (orderRef && orderRef.length >= 4 && scope.includes(orderRef))
        ) {
          return brand;
        }
      }
    }
  }
  return resolveConfiguredDefaultBrandName(bostaConfig, bostaBrands, defaultBrandName);
}

/**
 * Takes a Base64-encoded Bosta AWB PDF, replaces the static Bosta business name inside the "التاجر:" cell
 * on each AWB with the order's selected brand name (or configured store default), and returns a PDF Blob.
 */
export async function buildBostaAwbPdfBlobWithBrand(
  rawBase64Pdf: string,
  defaultBrandName?: string,
  ordersForLookup?: Order[],
  bostaBrands?: BostaBrand[],
  bostaConfig?: Partial<BostaConfig> | null
): Promise<Blob> {
  const cleanBase64 = rawBase64Pdf.startsWith('data:application/pdf;base64,')
    ? rawBase64Pdf.replace('data:application/pdf;base64,', '')
    : rawBase64Pdf;

  const byteCharacters = atob(cleanBase64);
  const byteNumbers = new Uint8Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const fallbackBlob = new Blob([byteNumbers], { type: 'application/pdf' });

  const resolvedDefault = resolveConfiguredDefaultBrandName(bostaConfig, bostaBrands, defaultBrandName);
  const hasAnyBrand =
    Boolean(resolvedDefault) ||
    Boolean(ordersForLookup?.some((o) => Boolean(resolveOrderBrandName(o, bostaBrands, resolvedDefault, bostaConfig))));

  if (!hasAnyBrand || typeof document === 'undefined') {
    return fallbackBlob;
  }

  try {
    ensurePdfWorker();
    const loadingTask = pdfjsLib.getDocument({ data: byteNumbers.slice(0) });
    const pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages;
    if (numPages < 1) return fallbackBlob;

    let outPdf: jsPDF | null = null;
    const renderScale = 3; // ~300 DPI crisp barcode & text quality

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const scaledViewport = page.getViewport({ scale: renderScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(scaledViewport.width);
      canvas.height = Math.round(scaledViewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return fallbackBlob;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        viewport: scaledViewport,
        canvas,
      } as any).promise;

      const positionedItems: PositionedTextItem[] = [];
      let pageTextNorm = '';
      try {
        const textContent = await page.getTextContent();
        const rawParts: string[] = [];
        for (const rawItem of textContent.items || []) {
          const item: any = rawItem;
          const str = String(item?.str || '');
          const norm = normalizePdfArabicText(str);
          if (norm) rawParts.push(norm);

          if (Array.isArray(item?.transform) && item.transform.length >= 6) {
            const [vx, vy] = scaledViewport.convertToViewportPoint(
              Number(item.transform[4]) || 0,
              Number(item.transform[5]) || 0
            );
            const widthPx = Math.abs((Number(item.width) || 0) * renderScale);
            const fontPx = Math.max(
              8,
              Math.abs((Number(item.height) || Math.hypot(item.transform[2] || 0, item.transform[3] || 0)) * renderScale)
            );
            positionedItems.push({ str, norm, vx, vy, widthPx, fontPx });
          }
        }
        pageTextNorm = rawParts.join(' ').replace(/\s+/g, ' ');
      } catch {
        // Ignore text extraction errors; fallback detector handles it
      }

      const w = canvas.width;
      const h = canvas.height;
      const imgData = ctx.getImageData(0, 0, w, h);
      const pixels = imgData.data;
      const isDark = (x: number, y: number): boolean => {
        if (x < 0 || x >= w || y < 0 || y >= h) return false;
        const idx = (y * w + x) * 4;
        return pixels[idx + 3] > 90 && pixels[idx] < 185 && pixels[idx + 1] < 185 && pixels[idx + 2] < 185;
      };

      // 1. Primary detection: anchor directly on "التاجر:" / "Merchant:" PDF text coordinates
      const detectedCells: MerchantCellBounds[] = [];
      const candidateAnchors: Array<{ vx: number; vy: number; widthPx: number; fontPx: number }> = [];

      for (let idx = 0; idx < positionedItems.length; idx++) {
        const it = positionedItems[idx];
        if (isMerchantHeaderLabel(it.str)) {
          candidateAnchors.push(it);
          continue;
        }
        // Handle split text runs on the same baseline (e.g. "التا" + "جر")
        if (idx + 1 < positionedItems.length) {
          const next = positionedItems[idx + 1];
          if (
            Math.abs(it.vy - next.vy) <= Math.max(it.fontPx, next.fontPx) * 0.6 &&
            Math.abs(it.vx - next.vx) <= 140 &&
            (isMerchantHeaderLabel(it.norm + next.norm) || isMerchantHeaderLabel(next.norm + it.norm))
          ) {
            candidateAnchors.push({
              vx: Math.min(it.vx, next.vx),
              vy: (it.vy + next.vy) / 2,
              widthPx: Math.max(it.widthPx + next.widthPx, Math.abs(next.vx - it.vx) + 12),
              fontPx: Math.max(it.fontPx, next.fontPx),
            });
          }
        }
      }

      for (const anchor of candidateAnchors) {
        const probeY = Math.min(h - 5, Math.max(5, Math.round(anchor.vy - anchor.fontPx * 0.35)));
        const candidateProbeXs = [
          Math.min(w - 5, Math.max(5, Math.round(anchor.vx + Math.max(anchor.widthPx * 0.5, 10)))),
          Math.min(w - 5, Math.max(5, Math.round(anchor.vx - Math.max(anchor.widthPx * 0.5, 16)))),
        ];

        for (const probeX of candidateProbeXs) {
          const duplicate = detectedCells.some(
            (c) =>
              probeX >= c.leftBorder &&
              probeX <= c.rightBorder &&
              probeY >= c.topBorder &&
              probeY <= c.bottomBorder
          );
          if (duplicate) break;

          const cell = scanCellAroundPoint(isDark, w, h, probeX, probeY, Math.round(anchor.vy + anchor.fontPx * 0.25));
          if (cell) {
            detectedCells.push(cell);
            break;
          }
        }
      }

      // 2. Fallback detection if text layer didn't expose readable merchant labels or cell scan failed
      if (detectedCells.length === 0) {
        const fallbackCells = findMerchantCellsFallback(isDark, w, h, baseViewport.width);
        detectedCells.push(...fallbackCells);
      }

      for (const cell of detectedCells) {
        const cellCenterY = (cell.topBorder + cell.bottomBorder) / 2;
        const brandForCell = resolveBrandForCell(
          positionedItems,
          pageTextNorm,
          cellCenterY,
          h,
          resolvedDefault,
          ordersForLookup,
          bostaBrands,
          bostaConfig
        );
        if (!brandForCell) continue;

        // Check ONLY text inside this merchant cell to see if Bosta already rendered the exact brand natively
        const normBrand = normalizePdfArabicText(brandForCell);
        const reversedBrandWords = normBrand.split(' ').reverse().join(' ');
        const cellText = positionedItems
          .filter(
            (it) =>
              it.vx >= cell.leftBorder - 12 &&
              it.vx <= cell.rightBorder + 12 &&
              it.vy >= cell.topBorder - 6 &&
              it.vy <= cell.bottomBorder + 12
          )
          .map((it) => it.norm)
          .join(' ');
        if (
          cellText &&
          (cellText.includes(normBrand) || (reversedBrandWords && cellText.includes(reversedBrandWords)))
        ) {
          continue;
        }

        const cellW = cell.rightBorder - cell.leftBorder;
        const cellH = cell.bottomBorder - cell.topBorder;

        // Guard against thin/subpixel divider borders by scanning inward-to-outward along full cell height
        const borderScanY1 = cell.topBorder + Math.max(3, Math.round(cellH * 0.08));
        const borderScanY2 = cell.bottomBorder - Math.max(3, Math.round(cellH * 0.08));
        const hasFullVertStroke = (x: number): boolean => {
          if (x < 0 || x >= w || borderScanY2 <= borderScanY1) return false;
          let darkCount = 0;
          for (let y = borderScanY1; y <= borderScanY2; y++) {
            const pIdx = (y * w + x) * 4;
            if (pixels[pIdx + 3] > 80 && pixels[pIdx] < 195 && pixels[pIdx + 1] < 195 && pixels[pIdx + 2] < 195) {
              darkCount++;
            }
          }
          return darkCount >= (borderScanY2 - borderScanY1 + 1) * 0.7;
        };

        let safeLeftEdge = cell.leftBorder;
        const leftProbeEnd = Math.min(cell.rightBorder - 10, cell.leftBorder + Math.round(cellW * 0.22));
        for (let x = leftProbeEnd; x >= Math.max(0, cell.leftBorder - 4); x--) {
          if (hasFullVertStroke(x)) {
            safeLeftEdge = x;
            break;
          }
        }

        let safeRightEdge = cell.rightBorder;
        const rightProbeStart = Math.max(cell.leftBorder + 10, cell.rightBorder - Math.round(cellW * 0.22));
        for (let x = rightProbeStart; x <= Math.min(w - 1, cell.rightBorder + 4); x++) {
          if (hasFullVertStroke(x)) {
            safeRightEdge = x;
            break;
          }
        }

        // Clear only the merchant value area below "التاجر:" while preserving the "التاجر:" label and black cell borders
        const maskLeft = Math.max(cell.leftBorder + Math.max(6, Math.round(cellW * 0.03)), safeLeftEdge + 5);
        const maskRight = Math.min(cell.rightBorder - Math.max(6, Math.round(cellW * 0.03)), safeRightEdge - 5);
        const maskTop = findHeaderValueSplitY(isDark, cell);
        const maskBottom = cell.bottomBorder - Math.max(5, Math.round(cellH * 0.06));

        if (maskRight > maskLeft && maskBottom > maskTop) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(maskLeft, maskTop, maskRight - maskLeft, maskBottom - maskTop);

          // Measure Bosta's native merchant value text height inside the cell if exposed by PDF.js
          const nativeValueItems = positionedItems.filter(
            (it) =>
              it.vx >= cell.leftBorder - 8 &&
              it.vx <= cell.rightBorder + 8 &&
              it.vy >= maskTop - 4 &&
              it.vy <= cell.bottomBorder + 8 &&
              !isMerchantHeaderLabel(it.str) &&
              it.norm.length > 0
          );
          const detectedNativeFontPx = nativeValueItems.reduce(
            (best, it) => (it.fontPx > best && it.fontPx <= cellH * 0.22 ? it.fontPx : best),
            0
          );

          // Match Bosta's native value text size & weight (~0.145 * cellH, medium weight, crisp sans-serif)
          const maxTextWidth = (maskRight - maskLeft) * 0.90;
          const baseFontSize =
            detectedNativeFontPx >= 14
              ? Math.min(Math.round(cellH * 0.16), Math.round(detectedNativeFontPx * 0.96))
              : Math.round(cellH * 0.145);
          let fontSize = Math.max(9, baseFontSize);
          const fontFamily = '"Segoe UI", Tahoma, Arial, "Cairo", sans-serif';

          ctx.save();
          ctx.direction = 'rtl';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#0f172a';

          while (fontSize > 8) {
            ctx.font = `500 ${fontSize}px ${fontFamily}`;
            if (ctx.measureText(brandForCell).width <= maxTextWidth) {
              break;
            }
            fontSize -= 1;
          }

          const textX = cell.rightBorder - Math.round(cellW * 0.06);
          const availH = maskBottom - maskTop;
          const textY = Math.round(maskTop + Math.min(availH * 0.34, fontSize * 0.85));
          ctx.fillText(brandForCell, textX, textY);
          ctx.restore();
        }
      }

      const ptW = baseViewport.width;
      const ptH = baseViewport.height;
      const orientation = ptW > ptH ? 'l' : 'p';

      if (!outPdf) {
        outPdf = new jsPDF({
          orientation,
          unit: 'pt',
          format: [ptW, ptH],
          compress: true,
        });
      } else {
        outPdf.addPage([ptW, ptH], orientation);
      }

      const imgDataUrl = canvas.toDataURL('image/jpeg', 0.96);
      outPdf.addImage(imgDataUrl, 'JPEG', 0, 0, ptW, ptH, undefined, 'FAST');
    }

    if (!outPdf) return fallbackBlob;
    return outPdf.output('blob');
  } catch (err) {
    console.warn('[BOSTA-AWB-BRAND-STAMP] Falling back to raw Bosta PDF:', err);
    return fallbackBlob;
  }
}
