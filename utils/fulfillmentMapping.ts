import { Order, Settings, StoreBrand, Warehouse } from '../types';
import { resolveBostaBrandMatch, resolveBostaLocationIdForBrand } from './bostaService';

/**
 * Normalizes Arabic / English names for reliable deduplication & matching
 * across internal Warehouses/Brands and external carrier records (Bosta, Turbo, etc.).
 */
export const normalizeEntityName = (value?: string | null): string => {
  if (!value) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const isBostaConnected = (settings?: Settings): boolean => {
  const cfg = settings?.bostaConfig;
  if (!cfg) return false;
  return Boolean(cfg.isActive && (cfg.apiKey || cfg.businessId));
};

export const getBostaBusinessLocations = (settings?: Settings): any[] => {
  const raw = settings?.bostaConfig?.businessLocations;
  return Array.isArray(raw) ? raw.filter(Boolean) : [];
};

export const getActiveBostaBrands = (settings?: Settings): any[] => {
  const raw = settings?.bostaConfig?.bostaBrands;
  return Array.isArray(raw) ? raw.filter((b: any) => b && !b.isArchived) : [];
};

export const getBostaLocationId = (loc: any): string => {
  if (!loc) return '';
  return String(loc._id || loc.id || loc.businessLocationId || '').trim();
};

export const getBostaLocationName = (loc: any): string => {
  if (!loc) return '';
  return String(loc.locationName || loc.name || '').trim();
};

/**
 * Returns the mapped Bosta location ID for a given internal Warehouse.
 * Only resolves when a mapping exists (or exact normalized name match if Bosta is connected).
 */
export const getWarehouseBostaLocation = (
  warehouse?: Warehouse | null,
  settings?: Settings
): { locationId?: string; locationName?: string; city?: string } | null => {
  if (!warehouse) return null;
  const bostaLocations = getBostaBusinessLocations(settings);

  const mappedId = warehouse.carrierMappings?.bosta?.locationId?.trim();
  if (mappedId) {
    const liveLoc = bostaLocations.find((l) => getBostaLocationId(l) === mappedId);
    return {
      locationId: mappedId,
      locationName:
        getBostaLocationName(liveLoc) ||
        warehouse.carrierMappings?.bosta?.locationName ||
        warehouse.name,
      city: liveLoc?.city || warehouse.carrierMappings?.bosta?.city || warehouse.location,
    };
  }

  // Soft name-based fallback only if Bosta is connected and has locations
  if (isBostaConnected(settings) && bostaLocations.length > 0) {
    const whNorm = normalizeEntityName(warehouse.name);
    if (whNorm) {
      const matched = bostaLocations.find(
        (l) => normalizeEntityName(getBostaLocationName(l)) === whNorm
      );
      if (matched) {
        return {
          locationId: getBostaLocationId(matched),
          locationName: getBostaLocationName(matched),
          city: matched.city,
        };
      }
    }
  }

  return null;
};

export interface UnifiedBrandOption {
  id: string;
  name: string;
  displayName: string;
  defaultWarehouseId?: string;
  isDefault: boolean;
  isInternal: boolean;
  bostaBrandId?: string;
  bostaReturnLocationId?: string;
}

/**
 * Produces a unified, deduplicated list of Brands combining:
 * 1. Internal `settings.brands` (source of truth)
 * 2. Connected Bosta brands (if not already present in internal brands)
 * 3. Active store name fallback if no brands exist yet
 */
export const getUnifiedBrands = (
  settings?: Settings,
  extraBrandNames: string[] = []
): UnifiedBrandOption[] => {
  const internalBrands: StoreBrand[] = Array.isArray(settings?.brands) ? settings!.brands! : [];
  const bostaConnected = isBostaConnected(settings);
  const bostaBrands = bostaConnected ? getActiveBostaBrands(settings) : [];
  const warehouses = Array.isArray(settings?.warehouses) ? settings!.warehouses! : [];
  const bostaLocations = bostaConnected ? getBostaBusinessLocations(settings) : [];

  const result: UnifiedBrandOption[] = [];
  const seenNames = new Set<string>();
  const seenBostaIds = new Set<string>();

  const findWarehouseForBostaLocId = (locId?: string): string | undefined => {
    if (!locId) return undefined;
    const direct = warehouses.find((w) => w.carrierMappings?.bosta?.locationId === locId);
    if (direct) return direct.id;
    const locObj = bostaLocations.find((l) => getBostaLocationId(l) === locId);
    const locNorm = normalizeEntityName(getBostaLocationName(locObj));
    if (locNorm) {
      const byName = warehouses.find((w) => normalizeEntityName(w.name) === locNorm);
      if (byName) return byName.id;
    }
    return undefined;
  };

  // 1. Internal Brands first (source of truth)
  internalBrands.forEach((b) => {
    const cleanName = String(b.name || '').trim();
    if (!cleanName) return;
    const norm = normalizeEntityName(cleanName);
    const bostaMapping = b.carrierMappings?.bosta;
    const liveBosta = bostaConnected
      ? resolveBostaBrandMatch(cleanName, bostaBrands, bostaMapping?.brandId)
      : undefined;

    const resolvedBostaId = liveBosta?._id || (bostaConnected ? bostaMapping?.brandId : undefined);
    const resolvedReturnLocId =
      liveBosta?.returnLocationId || (bostaConnected ? bostaMapping?.returnLocationId : undefined);

    const resolvedWhId =
      (b.defaultWarehouseId && warehouses.some((w) => w.id === b.defaultWarehouseId)
        ? b.defaultWarehouseId
        : undefined) || findWarehouseForBostaLocId(resolvedReturnLocId);

    seenNames.add(norm);
    if (resolvedBostaId) seenBostaIds.add(resolvedBostaId);

    result.push({
      id: b.id,
      name: cleanName,
      displayName: String(b.displayName || cleanName).trim(),
      defaultWarehouseId: resolvedWhId,
      isDefault: Boolean(b.isDefault),
      isInternal: true,
      bostaBrandId: resolvedBostaId,
      bostaReturnLocationId: resolvedReturnLocId,
    });
  });

  // 2. Live Bosta Brands (when connected & not yet duplicated in internal list)
  bostaBrands.forEach((bb: any) => {
    const cleanName = String(bb.brandName || '').trim();
    const bbId = String(bb._id || bb.id || '').trim();
    if (!cleanName) return;
    const norm = normalizeEntityName(cleanName);
    if (seenNames.has(norm) || (bbId && seenBostaIds.has(bbId))) return;

    seenNames.add(norm);
    if (bbId) seenBostaIds.add(bbId);

    const returnLocId = bb.returnLocationId ? String(bb.returnLocationId).trim() : undefined;
    const isBostaDefault = Boolean(
      settings?.bostaConfig?.defaultBrandId && settings.bostaConfig.defaultBrandId === bbId
    );

    result.push({
      id: `bosta_brand_${bbId || norm}`,
      name: cleanName,
      displayName: cleanName,
      defaultWarehouseId: findWarehouseForBostaLocId(returnLocId),
      isDefault: isBostaDefault && !result.some((r) => r.isDefault),
      isInternal: false,
      bostaBrandId: bbId || undefined,
      bostaReturnLocationId: returnLocId,
    });
  });

  // 3. Store name & extra legacy names (e.g., existing order brand on edit)
  const candidates = [settings?.storeName, ...extraBrandNames].filter(Boolean) as string[];
  candidates.forEach((raw) => {
    const cleanName = String(raw).trim();
    const norm = normalizeEntityName(cleanName);
    if (!cleanName || !norm || seenNames.has(norm)) return;
    seenNames.add(norm);
    result.push({
      id: `brand_auto_${norm}`,
      name: cleanName,
      displayName: cleanName,
      defaultWarehouseId: warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id,
      isDefault: result.length === 0,
      isInternal: false,
    });
  });

  return result;
};

/**
 * Resolves the default internal warehouse for a given brand option.
 */
export const resolveWarehouseForBrand = (
  brand: UnifiedBrandOption | undefined | null,
  settings?: Settings
): Warehouse | undefined => {
  const warehouses = Array.isArray(settings?.warehouses) ? settings!.warehouses! : [];
  if (warehouses.length === 0) return undefined;

  if (brand?.defaultWarehouseId) {
    const exact = warehouses.find((w) => w.id === brand.defaultWarehouseId);
    if (exact) return exact;
  }

  if (brand?.bostaReturnLocationId) {
    const byBostaLoc = warehouses.find(
      (w) => w.carrierMappings?.bosta?.locationId === brand.bostaReturnLocationId
    );
    if (byBostaLoc) return byBostaLoc;

    const bostaLocs = getBostaBusinessLocations(settings);
    const locObj = bostaLocs.find((l) => getBostaLocationId(l) === brand.bostaReturnLocationId);
    const locNorm = normalizeEntityName(getBostaLocationName(locObj));
    if (locNorm) {
      const byName = warehouses.find((w) => normalizeEntityName(w.name) === locNorm);
      if (byName) return byName;
    }
  }

  return warehouses.find((w) => w.isDefault) || warehouses[0];
};

/**
 * Resolves the single unified Bosta Pickup + Return location for an order.
 * Business rule: Return location is ALWAYS identical to the Pickup location of the chosen Warehouse.
 */
export const resolveUnifiedBostaRoutingForOrder = (
  order: Partial<Order>,
  settings?: Settings
): {
  warehouse?: Warehouse;
  pickupAndReturnLocationId?: string;
  pickupAndReturnLocationName?: string;
  bostaBrandId?: string;
  isWarehouseMappedToBosta: boolean;
} => {
  const warehouses = Array.isArray(settings?.warehouses) ? settings!.warehouses! : [];
  const bostaLocations = getBostaBusinessLocations(settings);
  const bostaBrands = getActiveBostaBrands(settings);

  const selectedWarehouse = order.warehouseId
    ? warehouses.find((w) => w.id === order.warehouseId)
    : undefined;

  const brandName = order.merchantBrandName || order.subSenderName || '';
  const internalBrand = (settings?.brands || []).find(
    (b) =>
      (order.brandId && b.id === order.brandId) ||
      (brandName && normalizeEntityName(b.name) === normalizeEntityName(brandName))
  );

  const matchedBostaBrand = resolveBostaBrandMatch(
    brandName,
    bostaBrands,
    order.bostaBrandId || internalBrand?.carrierMappings?.bosta?.brandId
  );

  // Priority 1: Selected internal warehouse's Bosta carrier mapping (authoritative!)
  const warehouseBosta = getWarehouseBostaLocation(selectedWarehouse, settings);
  if (warehouseBosta?.locationId) {
    return {
      warehouse: selectedWarehouse,
      pickupAndReturnLocationId: warehouseBosta.locationId,
      pickupAndReturnLocationName: warehouseBosta.locationName,
      bostaBrandId: matchedBostaBrand?._id || order.bostaBrandId,
      isWarehouseMappedToBosta: true,
    };
  }

  // Priority 2: Explicit order bostaBusinessLocationId (if user manually picked a Bosta location for an unmapped warehouse)
  if (order.bostaBusinessLocationId) {
    const locObj = bostaLocations.find((l) => getBostaLocationId(l) === order.bostaBusinessLocationId);
    return {
      warehouse: selectedWarehouse,
      pickupAndReturnLocationId: order.bostaBusinessLocationId,
      pickupAndReturnLocationName: getBostaLocationName(locObj) || undefined,
      bostaBrandId: matchedBostaBrand?._id || order.bostaBrandId,
      isWarehouseMappedToBosta: false,
    };
  }

  // Priority 3: Brand's Bosta returnLocationId / name match fallback
  const fallbackLocId =
    matchedBostaBrand?.returnLocationId ||
    resolveBostaLocationIdForBrand(brandName, bostaLocations) ||
    settings?.bostaConfig?.defaultBusinessLocationId ||
    undefined;

  const fallbackLocObj = fallbackLocId
    ? bostaLocations.find((l) => getBostaLocationId(l) === fallbackLocId)
    : undefined;

  return {
    warehouse: selectedWarehouse,
    pickupAndReturnLocationId: fallbackLocId,
    pickupAndReturnLocationName: getBostaLocationName(fallbackLocObj) || undefined,
    bostaBrandId: matchedBostaBrand?._id || order.bostaBrandId,
    isWarehouseMappedToBosta: false,
  };
};

/**
 * Non-destructively imports/re-links Bosta Business Locations as internal Warehouses
 * and Bosta Brands as internal Brands — deduplicating by ID or normalized name so
 * stock & history are ALWAYS preserved on re-sync.
 */
export const buildBostaSyncMerge = (settings: Settings): {
  warehouses: Warehouse[];
  brands: StoreBrand[];
  addedWarehouses: number;
  linkedWarehouses: number;
  addedBrands: number;
  linkedBrands: number;
} => {
  const bostaLocations = getBostaBusinessLocations(settings);
  const bostaBrands = getActiveBostaBrands(settings);

  const warehouses: Warehouse[] = [...(settings.warehouses || [])].map((w) => ({
    ...w,
    carrierMappings: w.carrierMappings ? { ...w.carrierMappings } : undefined,
  }));
  const brands: StoreBrand[] = [...(settings.brands || [])].map((b) => ({
    ...b,
    carrierMappings: b.carrierMappings ? { ...b.carrierMappings } : undefined,
  }));

  let addedWarehouses = 0;
  let linkedWarehouses = 0;
  let addedBrands = 0;
  let linkedBrands = 0;

  const locIdToWarehouseId = new Map<string, string>();
  const nowIso = new Date().toISOString();

  // 1. Merge Bosta Locations -> Internal Warehouses
  bostaLocations.forEach((loc: any, idx: number) => {
    const locId = getBostaLocationId(loc);
    const locName = getBostaLocationName(loc);
    if (!locId || !locName) return;

    const locNorm = normalizeEntityName(locName);
    const cityStr = String(loc.city || loc.address?.city?.name || '').trim();
    const addrStr = String(loc.firstLine || loc.address?.firstLine || cityStr || '').trim();

    // Try matching by existing bosta locationId first, then by normalized name
    let matchIdx = warehouses.findIndex(
      (w) => w.carrierMappings?.bosta?.locationId === locId
    );
    if (matchIdx === -1) {
      matchIdx = warehouses.findIndex((w) => normalizeEntityName(w.name) === locNorm);
    }

    const mapping = {
      locationId: locId,
      locationName: locName,
      city: cityStr || undefined,
      syncedAt: nowIso,
    };

    if (matchIdx >= 0) {
      const existing = warehouses[matchIdx];
      const wasAlreadyLinked = existing.carrierMappings?.bosta?.locationId === locId;
      warehouses[matchIdx] = {
        ...existing,
        location: existing.location || addrStr || undefined,
        carrierMappings: {
          ...(existing.carrierMappings || {}),
          bosta: mapping,
        },
      };
      locIdToWarehouseId.set(locId, existing.id);
      if (!wasAlreadyLinked) linkedWarehouses += 1;
    } else {
      const newWhId = `wh_bosta_${Date.now()}_${idx}`;
      const newWh: Warehouse = {
        id: newWhId,
        name: locName,
        location: addrStr || undefined,
        isDefault: warehouses.length === 0,
        type: 'logistics',
        notes: 'تم استيراده وربطه تلقائياً من مواقع بوسطة',
        carrierMappings: {
          bosta: mapping,
        },
      };
      warehouses.push(newWh);
      locIdToWarehouseId.set(locId, newWhId);
      addedWarehouses += 1;
    }
  });

  // Also map any previously linked warehouses
  warehouses.forEach((w) => {
    if (w.carrierMappings?.bosta?.locationId) {
      locIdToWarehouseId.set(w.carrierMappings.bosta.locationId, w.id);
    }
  });

  // 2. Merge Bosta Brands -> Internal Brands (linked to internal Warehouse)
  bostaBrands.forEach((bb: any, idx: number) => {
    const bbId = String(bb._id || bb.id || '').trim();
    const bbName = String(bb.brandName || '').trim();
    if (!bbName) return;

    const bbNorm = normalizeEntityName(bbName);
    const returnLocId = bb.returnLocationId ? String(bb.returnLocationId).trim() : undefined;
    const mappedWhId = returnLocId ? locIdToWarehouseId.get(returnLocId) : undefined;
    const isBostaDefault = Boolean(
      settings.bostaConfig?.defaultBrandId && settings.bostaConfig.defaultBrandId === bbId
    );

    let matchIdx = brands.findIndex((b) => bbId && b.carrierMappings?.bosta?.brandId === bbId);
    if (matchIdx === -1) {
      matchIdx = brands.findIndex((b) => normalizeEntityName(b.name) === bbNorm);
    }

    const bostaBrandMapping = {
      brandId: bbId,
      brandName: bbName,
      returnLocationId: returnLocId,
    };

    if (matchIdx >= 0) {
      const existing = brands[matchIdx];
      const wasLinked = existing.carrierMappings?.bosta?.brandId === bbId;
      brands[matchIdx] = {
        ...existing,
        defaultWarehouseId: existing.defaultWarehouseId || mappedWhId,
        carrierMappings: {
          ...(existing.carrierMappings || {}),
          bosta: bostaBrandMapping,
        },
      };
      if (!wasLinked) linkedBrands += 1;
    } else {
      brands.push({
        id: `brand_${Date.now()}_${idx}`,
        name: bbName,
        displayName: bbName,
        defaultWarehouseId: mappedWhId || warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id,
        isDefault: isBostaDefault || (brands.length === 0 && idx === 0),
        carrierMappings: {
          bosta: bostaBrandMapping,
        },
      });
      addedBrands += 1;
    }
  });

  return {
    warehouses,
    brands,
    addedWarehouses,
    linkedWarehouses,
    addedBrands,
    linkedBrands,
  };
};

/**
 * Safely detaches ONLY Bosta carrier mappings when disconnecting Bosta.
 * Preserves ALL internal Warehouses, stock, Brands, and Brand->Warehouse links 100%.
 */
export const detachBostaMappings = (prev: Settings): {
  warehouses?: Warehouse[];
  brands?: StoreBrand[];
} => {
  const warehouses = Array.isArray(prev.warehouses)
    ? prev.warehouses.map((w) => {
        if (!w.carrierMappings?.bosta) return w;
        const nextMappings = { ...w.carrierMappings };
        delete nextMappings.bosta;
        return {
          ...w,
          carrierMappings: Object.keys(nextMappings).length > 0 ? nextMappings : undefined,
        };
      })
    : prev.warehouses;

  const brands = Array.isArray(prev.brands)
    ? prev.brands.map((b) => {
        if (!b.carrierMappings?.bosta) return b;
        const nextMappings = { ...b.carrierMappings };
        delete nextMappings.bosta;
        return {
          ...b,
          carrierMappings: Object.keys(nextMappings).length > 0 ? nextMappings : undefined,
        };
      })
    : prev.brands;

  return { warehouses, brands };
};
