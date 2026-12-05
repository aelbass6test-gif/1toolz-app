import { Order, Settings, Wallet, Treasury, SupplyOrder } from '../types';
import { EGYPT_GOVERNORATES, generateTurboShippingOptions, DEFAULT_INSURANCE_PACKAGES } from '../constants';
import { getVirtualCustodyEntryId, hasMatchingCustodySource } from './custodyLedger';
import { isMerchantOrder } from './merchantProducts';

export const isBosta = (companyName: string): boolean => {
    if (!companyName) return false;
    const norm = companyName.trim().toLowerCase();
    return norm.includes('bosta') || norm.includes('بوسطة') || norm.includes('بوسطه');
};

/**
 * Returns true when an order imported from Bosta reconciliation sheets uses Bosta's
 * single all-inclusive actual carrier fee (instead of itemized store company fee settings).
 */
export const isAllInclusiveSheetOrder = (order: Order | null | undefined): boolean => {
    if (!order) return false;
    if (order.sheetFeeBillingMode === 'store_company_fees') return false;
    if (order.platform === 'bosta_sheet_import') return true;
    if (
        order.codPayoutNetReceived !== undefined &&
        order.codPayoutNetReceived !== null &&
        !isNaN(Number(order.codPayoutNetReceived))
    ) {
        return true;
    }
    return false;
};

/**
 * Extracts Bosta's all-inclusive actual carrier fee (already including 14% VAT, insurance, COD, and zone surcharges)
 * for orders imported from or settled via Bosta reconciliation sheets.
 */
export const getBostaSheetActualCarrierFee = (order: Order): number => {
    const grossCod =
        order.totalAmountOverride !== undefined && order.totalAmountOverride !== null
            ? Math.max(0, Number(order.totalAmountOverride) || 0)
            : order.totalPrice !== undefined && order.totalPrice !== null
            ? Math.max(0, Number(order.totalPrice) || 0)
            : 0;

    // 1. Exact identity from Bosta sheet: Net Payout = COD - Total Bosta Fees
    if (order.codPayoutNetReceived !== undefined && order.codPayoutNetReceived !== null && !isNaN(Number(order.codPayoutNetReceived))) {
        const netPayoutVal = Number(order.codPayoutNetReceived);
        const isUncollectedReturn = ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'ملغي'].includes(order.status);
        if (isUncollectedReturn && netPayoutVal <= 0) {
            return Math.round(Math.abs(netPayoutVal) * 100) / 100;
        }
        const impliedFee = Math.round((grossCod - netPayoutVal) * 100) / 100;
        if (impliedFee > 0) return impliedFee;
    }

    // 2. Parse actual carrier fee stored in internalNotes / notes
    const noteText = `${order.internalNotes || ''} ${order.notes || ''}`;
    const matchActual =
        noteText.match(/شحن بوسطة الفعلي:\s*([\d.,]+)/) ||
        noteText.match(/تكلفة بوسطة\s*([\d.,]+)/);
    if (matchActual && matchActual[1]) {
        const parsed = parseFloat(matchActual[1].replace(/,/g, ''));
        if (Number.isFinite(parsed) && parsed > 0) {
            return Math.round(parsed * 100) / 100;
        }
    }

    // 3. Reconstruct from shippingFee - codPayoutDiff (codPayoutDiff = customerShippingFee - actualCarrierFee)
    if (order.codPayoutDiff !== undefined && order.codPayoutDiff !== null && Number(order.shippingFee) > 0) {
        const reconstructed = Math.round((Number(order.shippingFee) - Number(order.codPayoutDiff)) * 100) / 100;
        if (reconstructed > 0) return reconstructed;
    }

    // 4. Fallback to shippingFee
    return Math.round(Math.max(0, Number(order.shippingFee) || 0) * 100) / 100;
};

/**
 * Shared single source of truth for order collection amount (cod) and full gross revenue (revenue).
 */
export const getOrderCollectionAmount = (
    order: Order,
    settings?: Settings,
    type: 'revenue' | 'cod' = 'revenue'
): number => {
    if (!order) return 0;
    const hasOverride =
        order.totalAmountOverride !== undefined &&
        order.totalAmountOverride !== null &&
        String(order.totalAmountOverride).trim() !== '';
    if (!settings) {
        return Math.max(0, Number(hasOverride ? order.totalAmountOverride : (order.totalPrice ?? 0)) || 0);
    }

    const isMaintenance = order.orderType === 'maintenance';
    const isDeferPickup = order.shipmentType === 'maintenance_pickup' && order.deferPaymentToReturn;
    const safeProductPrice = isMaintenance
        ? (Number((order as any).maintenanceCost) || Number(order.productPrice) || 0)
        : (Number(order.productPrice) || 0);
    const safeShippingFee = Number(order.shippingFee) || 0;
    const safeTax = Number(order.tax) || 0;
    const safeDiscount = Number(order.discount) || 0;
    const safeAdvance = Number(order.advancePayment) || 0;

    const isPosOrder = isPosOrDirectOrder(order);
    const isBostaSheetImport = order.platform === 'bosta_sheet_import';
    const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);
    const allowInspection =
        !isPosOrder &&
        !isAllInclusiveSheet &&
        (order.includeInspectionFee ?? !isBostaSheetImport) &&
        order.allowOpenShipment !== false;
    const inspectionFeeAmount = allowInspection
        ? (order.inspectionFee !== undefined && order.inspectionFee !== null && Number(order.inspectionFee) > 0
            ? Math.max(0, Number(order.inspectionFee) || 0)
            : getEffectiveInspectionFee(order, settings))
        : 0;
    const inspectionFee =
        allowInspection && order.inspectionFeePaidByCustomer !== false
            ? inspectionFeeAmount
            : 0;

    const isExchangeOrReturn =
        order.status === 'تم_الاستبدال' ||
        order.orderType === 'exchange' ||
        ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'ملغي'].includes(order.status);
    const flexConfig = getEffectiveFlexShipConfig(order, settings);
    const flexShipRevenue =
        !isAllInclusiveSheet &&
        !isExchangeOrReturn &&
        !order.flexShipTransactionAdded &&
        flexConfig.enabled &&
        order.flexShipFeePaidByCustomer
            ? flexConfig.flexShipFee
            : 0;

    const safeCredit = Number(order.creditAmount) || 0;
    const safeReturnCash =
        order.returnCashToCustomer && order.cashToReturnAmount
            ? Number(order.cashToReturnAmount)
            : 0;

    const computedCOD = isDeferPickup
        ? 0
        : Math.max(
            0,
            Math.round(
                safeProductPrice +
                safeShippingFee +
                safeTax +
                inspectionFee +
                flexShipRevenue -
                safeDiscount -
                safeAdvance -
                safeCredit -
                safeReturnCash
            )
        );
    const codAmount = hasOverride
        ? Math.max(0, Math.round(Number(order.totalAmountOverride) || 0))
        : computedCOD;
    const displayTotal = hasOverride
        ? codAmount
        : (isBostaSheetImport || isAllInclusiveSheet) && order.totalPrice != null
        ? Math.max(0, Number(order.totalPrice) || 0)
        : order.source === 'synced' && order.totalPrice != null
        ? Math.max(0, Number(order.totalPrice) + inspectionFee + flexShipRevenue)
        : codAmount;

    if (type === 'cod') return displayTotal;

    return (
        displayTotal +
        (isBostaSheetImport || isAllInclusiveSheet || hasOverride || order.source !== 'synced'
            ? safeAdvance + safeCredit + safeReturnCash
            : 0)
    );
};

export const getCompanySpecificFees = (settings?: Settings, companyName?: string) => {
    if (!settings?.companySpecificFees || !companyName) return undefined;
    if (settings.companySpecificFees[companyName]) {
        return settings.companySpecificFees[companyName];
    }
    const norm = (str: string) => str.trim().toLowerCase().replace(/ة/g, 'ه').replace(/أ|إ|آ/g, 'ا');
    const targetNorm = norm(companyName);
    const matchedKey = Object.keys(settings.companySpecificFees).find(k => norm(k) === targetNorm);
    if (matchedKey) {
        return settings.companySpecificFees[matchedKey];
    }
    if (isBosta(companyName)) {
        const bostaKey = Object.keys(settings.companySpecificFees).find(k => isBosta(k));
        if (bostaKey) {
            return settings.companySpecificFees[bostaKey];
        }
    }
    return undefined;
};

export const isPosOrDirectOrder = (order?: Order | null): boolean => {
    if (!order) return false;
    return Boolean(
        order.channel === 'pos' ||
        order.shippingCompany === 'كاشير - بيع مباشر' ||
        order.shippingCompany?.startsWith('كاشير -') ||
        order.shippingArea === 'نقطة البيع' ||
        (order.id && order.id.startsWith('POS-'))
    );
};

export const getEffectiveInsuranceRate = (order: Order, settings?: Settings): number => {
    if (!settings || isPosOrDirectOrder(order) || isAllInclusiveSheetOrder(order)) return 0;
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    if (useCustom) {
        return Number(compFees?.insuranceFeePercent) || 0;
    }
    return settings.enableGlobalFinancials && settings.enableInsurance
        ? (Number(settings.insuranceFeePercent) || 0)
        : 0;
};

export const getEffectiveInspectionFee = (order: Order, settings?: Settings): number => {
    if (!settings || isPosOrDirectOrder(order) || isAllInclusiveSheetOrder(order)) return 0;
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    if (useCustom) {
        return Number(compFees?.inspectionFee) || 0;
    }
    return settings.enableGlobalFinancials && settings.enableInspection
        ? (Number(settings.inspectionFee) || 0)
        : 0;
};

export const getEffectiveReturnShippingFee = (
    order: Order,
    settings?: Settings
): { applyReturnFee: boolean; returnFeeAmount: number } => {
    if (!settings || isPosOrDirectOrder(order) || isAllInclusiveSheetOrder(order)) {
        return { applyReturnFee: false, returnFeeAmount: 0 };
    }
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    if (useCustom) {
        const apply = Boolean(compFees?.enableFixedReturn);
        return {
            applyReturnFee: apply,
            returnFeeAmount: apply ? Math.max(0, Number(compFees?.returnShippingFee) || 0) : 0
        };
    }
    const applyGlobal = Boolean(settings.enableGlobalFinancials) && Boolean(settings.enableReturnShipping);
    return {
        applyReturnFee: applyGlobal,
        returnFeeAmount: applyGlobal ? Math.max(0, Number(settings.returnShippingFee) || 0) : 0
    };
};

export const getEffectiveFlexShipConfig = (
    order: Order,
    settings?: Settings
): { enabled: boolean; flexShipFee: number; flexShipCompanyFee: number } => {
    if (!settings || isPosOrDirectOrder(order)) {
        return { enabled: false, flexShipFee: 0, flexShipCompanyFee: 0 };
    }
    const isSheetOrder = order.platform === 'bosta_sheet_import' || isAllInclusiveSheetOrder(order);
    if (
        isSheetOrder &&
        !order.flexShipFeePaidByCustomer &&
        !order.flexShipTransactionAdded &&
        order.enableFlexShip !== true
    ) {
        return { enabled: false, flexShipFee: 0, flexShipCompanyFee: 0 };
    }
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    const defaultEnabled = useCustom
        ? (compFees?.enableFlexShip ?? false)
        : Boolean(settings.enableGlobalFinancials && settings.enableFlexShip);
    const enabled = order.enableFlexShip !== undefined ? order.enableFlexShip : defaultEnabled;
    if (!enabled) {
        return { enabled: false, flexShipFee: 0, flexShipCompanyFee: 0 };
    }
    const defaultFee = useCustom
        ? (compFees?.flexShipFee ?? 0)
        : (settings.enableGlobalFinancials ? (settings.flexShipFee ?? 0) : 0);
    const defaultCompFee = useCustom
        ? (compFees?.flexShipCompanyFee ?? 0)
        : (settings.enableGlobalFinancials ? (settings.flexShipCompanyFee ?? 0) : 0);
    return {
        enabled: true,
        flexShipFee: order.flexShipFee !== undefined ? order.flexShipFee : defaultFee,
        flexShipCompanyFee: order.flexShipCompanyFee !== undefined ? order.flexShipCompanyFee : defaultCompFee
    };
};

export const findProductInSettings = (item: any, settings?: Settings) => {
    if (!settings?.products || !item) return undefined;
    
    // 1. Try matching by ID or variant ID
    let found = settings.products.find(p => p.id === item.productId || p.variants?.some(v => v.id === item.productId));
    if (found) return found;
    
    // 2. Try matching by exact name (trimming whitespace and normalizing arabic characters)
    const norm = (str: string) => str.trim().toLowerCase().replace(/ة/g, 'ه').replace(/أ|إ|آ/g, 'ا').replace(/\s+/g, ' ');
    if (item.name) {
        const itemNormName = norm(item.name);
        found = settings.products.find(p => p.name && norm(p.name) === itemNormName);
        if (found) return found;
    }
    
    // 3. Try matching by SKU
    if (item.sku || item.skuCode || item.productId) {
        const itemSku = (item.sku || item.skuCode || item.productId).trim().toLowerCase();
        found = settings.products.find(p => (p.sku && p.sku.trim().toLowerCase() === itemSku) || p.variants?.some(v => v.sku && v.sku.trim().toLowerCase() === itemSku));
        if (found) return found;
    }
    
    return undefined;
};

export const getOrderProductCost = (order: Order, settings?: Settings): number => {
    if (order.maintenanceItemValue && order.maintenanceItemValue > 0) {
        return order.maintenanceItemValue;
    }
    
    // First, check items and product settings catalog if items are present
    if (order.items && order.items.length > 0) {
        const itemsCost = order.items.reduce((sum, item) => {
            const isExternalItem = (item as any).isExternal || item.productId?.startsWith('external-') || item.productId?.startsWith('custom-');
            let cost = 0;
            const catalogCost = settings ? getLatestProductCost(item.productId, settings) : 0;
            
            if (catalogCost > 0 && (item.cost === undefined || item.cost === null || item.cost === 0 || item.cost === item.price)) {
                cost = catalogCost;
            } else if (item.cost !== undefined && item.cost !== null && (item.cost > 0 || isExternalItem)) {
                cost = item.cost;
            } else if (settings) {
                cost = catalogCost || item.cost || 0;
            } else {
                cost = item.cost || 0;
            }
            return sum + (cost * (item.quantity || 1));
        }, 0);
        
        if (itemsCost > 0) {
            return itemsCost;
        }
    }
    
    // Fallback to order level productCost if present and valid (and not mistakenly set equal to productPrice when price > 0)
    if (order.productCost && order.productCost > 0) {
        if (order.productPrice && order.productPrice > 0 && order.productCost === order.productPrice && order.items && order.items.length > 0) {
            // Likely placeholder/default where cost was set to price
            return 0;
        }
        return order.productCost;
    }
    
    return 0;
};

export const getStandardShippingFee = (order: Order, settings?: Settings): number => {
    if (!settings) return order.shippingFee || 0;
    
    const company = order.shippingCompany;
    let userOptions = (company && settings.shippingOptions?.[company]) || [];
    if ((!userOptions || userOptions.length === 0) && company && (company.includes('تربو') || company.toLowerCase().includes('turbo'))) {
        userOptions = generateTurboShippingOptions();
    }
    
    // Fallback options
    const options = [...userOptions];
    EGYPT_GOVERNORATES.forEach((gov, index) => {
        const exists = options.some(o => o.label === gov.name);
        if (!exists) {
            options.push({
                id: `gov_fallback_${index}`,
                label: gov.name,
                details: 'شحن قياسي',
                deliveryPrice: 55,
                baseWeight: 1,
                extraKgPrice: 5,
                returnPrice: 30,
                exchangePrice: 35,
                cashCollectionPrice: 0,
                returnToSenderPrice: 0,
                active: true,
                cities: gov.cities.map((city, cIndex) => ({ 
                    id: `city_fallback_${index}_${cIndex}`, 
                    name: city,
                    deliveryPrice: 55,
                    extraKgPrice: 5,
                    returnPrice: 30,
                    exchangePrice: 35,
                    cashCollectionPrice: 0,
                    returnToSenderPrice: 0,
                    useParentFees: true,
                    active: true
                }))
            });
        }
    });

    const selectedOption = options.find(opt => opt.label === (order.governorate || order.shippingArea));
    if (!selectedOption) {
        return order.shippingFee || 0; // fallback if no gov matched
    }

    const getPriceKey = (type?: string): 'deliveryPrice' | 'exchangePrice' | 'returnPrice' | 'cashCollectionPrice' | 'returnToSenderPrice' | 'maintenancePickupPrice' | 'maintenanceReturnPrice' => {
        if (type === 'exchange') return 'exchangePrice';
        if (type === 'return') return 'returnPrice';
        if (type === 'maintenance_pickup') return 'returnPrice';
        if (type === 'maintenance_return') return 'maintenanceReturnPrice' as any;
        if (type === 'cash_collection') return 'cashCollectionPrice';
        return 'deliveryPrice';
    };
    
    const priceKey = getPriceKey(order.shipmentType);
    let fee = (selectedOption[priceKey] as number) || selectedOption.deliveryPrice || 0;
    let extraKgPrice = selectedOption.extraKgPrice || 0;
    
    if (order.city) {
        const cityOpt = selectedOption.cities?.find(c => c.name === order.city);
        if (cityOpt) {
            if (cityOpt.useParentFees) {
                fee = (selectedOption[priceKey] as number) || selectedOption.deliveryPrice || 0;
                extraKgPrice = selectedOption.extraKgPrice || 0;
            } else {
                const cityFee = cityOpt[priceKey] !== undefined && cityOpt[priceKey] !== null ? cityOpt[priceKey] : cityOpt.deliveryPrice;
                if (cityFee !== undefined && cityFee !== null) {
                    fee = cityFee;
                    extraKgPrice = cityOpt.extraKgPrice || 0;
                }
            }
        }
    }
    
    const compFees = getCompanySpecificFees(settings, company);
    const baseWeight = compFees?.useCustomFees && compFees.baseWeight !== undefined 
        ? compFees.baseWeight 
        : (settings.baseWeight !== undefined ? settings.baseWeight : 5);
        
    const totalWeight = order.items?.reduce((sum: number, item: any) => {
        const itemWeight = parseFloat(item.weight?.toString() || '0');
        const itemQuantity = parseInt(item.quantity?.toString() || '1');
        return sum + (itemWeight * itemQuantity);
    }, 0) || 0;
    
    const extraWeight = Math.max(0, totalWeight - baseWeight);
    const totalFee = fee + (Math.ceil(extraWeight) * extraKgPrice);
    
    return totalFee;
};

export const resolveItemCatalogPrice = (item: any, product: any, actualCost: number): number => {
    if (item.basePrice !== undefined && item.basePrice > 0) {
        return Number(item.basePrice);
    }
    const comm = Number(item.commissionPercentage ?? product?.commissionPercentage ?? 0);
    const isComm = item.profitMode === 'commission' || product?.profitMode === 'commission' || (comm > 0 && comm < 100);
    if (isComm && actualCost > 0 && comm > 0 && comm < 100) {
        const calcBase = Math.round((actualCost / (1 - comm / 100)) * 100) / 100;
        if (item.price >= calcBase) {
            return calcBase;
        }
    }
    const variant = product?.variants?.find((v: any) => v.id === item.productId || v.id === item.variantId);
    if (product?.profitMode === 'commission' && product.basePrice !== undefined && product.basePrice > 0) {
        return Number(product.basePrice);
    }
    if (product?.basePrice !== undefined && product.basePrice > 0) {
        return Number(product.basePrice);
    }
    if (variant && variant.price !== undefined && variant.price > 0) {
        return Number(variant.price);
    }
    if (product && product.price !== undefined && product.price > 0) {
        return Number(product.price);
    }
    return Number(item.price || 0);
};

export const getOrderBasePrice = (order: Order, settings?: Settings): number => {
    if (order.maintenanceItemValue && order.maintenanceItemValue > 0) {
        return order.maintenanceItemValue;
    }
    if (order.items && order.items.length > 0 && settings?.products) {
        return order.items.reduce((sum, item) => {
            const product = findProductInSettings(item, settings);
            const actualCost = (item.cost !== undefined && item.cost !== null && item.cost > 0) ? item.cost : (getLatestProductCost(item.productId, settings) || item.cost || 0);
            const base = resolveItemCatalogPrice(item, product, actualCost);
            return sum + (base * (item.quantity || 1));
        }, 0);
    }
    
    if (settings?.products) {
        const product = settings.products.find(p => p.name === order.productName || p.sku === order.productName);
        if (product) {
            return product.basePrice ?? product.price;
        }
    }
    
    return order.productPrice;
};

export const calculateInsuranceFee = (order: Order, insuranceRate: number, settings?: Settings): number => {
    if (order.channel === 'pos' || order.shippingCompany === 'كاشير - بيع مباشر') return 0;
    const isInsured = order.isInsured ?? true;
    if (!isInsured) return 0;
    
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    
    // Check if a custom insurance package is selected
    const packages = (settings?.insurancePackages && settings.insurancePackages.length > 0)
        ? settings.insurancePackages
        : DEFAULT_INSURANCE_PACKAGES;
    const selectedPkg = order.insurancePackageId && packages.find(p => p.id === order.insurancePackageId);
    
    let result = 0;
    
    if (selectedPkg) {
        if (selectedPkg.type === 'flat') {
            result = selectedPkg.value;
        } else {
            const pkgRate = selectedPkg.value;
            if (order.insuranceBaseValue && order.insuranceBaseValue > 0) {
                result = (order.insuranceBaseValue * pkgRate) / 100;
            } else {
                const isCompanyBosta = isBosta(order.shippingCompany);
                const defaultBasis = isCompanyBosta ? 'cost' : (settings?.insuranceBasis || 'total');
                const basis = useCustom ? (compFees?.insuranceBasis ?? defaultBasis) : (settings?.insuranceBasis ?? defaultBasis);
                
                if (basis === 'cost') {
                    const productCost = getOrderProductCost(order, settings);
                    result = (productCost * pkgRate) / 100;
                } else if (basis === 'price') {
                    result = (order.productPrice * pkgRate) / 100;
                } else if (basis === 'base') {
                    const basePrice = getOrderBasePrice(order, settings);
                    result = (basePrice * pkgRate) / 100;
                } else {
                    // total basis: (Price + Shipping - Discount)
                    const shippingFeeForInsurance = settings ? getStandardShippingFee(order, settings) : (order.shippingFee || 0);
                    const discountAmount = (order.discountAffectsInsurance ?? true) ? (Number(order.discount) || 0) : 0;
                    const totalAmount = (Number(order.productPrice) || 0) + (Number(shippingFeeForInsurance) || 0) - discountAmount;
                    result = (Math.max(0, totalAmount) * pkgRate) / 100;
                }
            }
        }
        
        // Apply package min/max boundaries, with fallback to company specific/global settings if not specified on the package
        const minAmount = selectedPkg.minAmount !== undefined && selectedPkg.minAmount !== null 
            ? selectedPkg.minAmount 
            : (useCustom ? compFees?.insuranceMinAmount : settings?.insuranceMinAmount);
        const maxAmount = selectedPkg.maxAmount !== undefined && selectedPkg.maxAmount !== null 
            ? selectedPkg.maxAmount 
            : (useCustom ? compFees?.insuranceMaxAmount : settings?.insuranceMaxAmount);
            
        if (typeof minAmount === 'number' && minAmount > 0) {
            if (result < minAmount) {
                result = minAmount;
            }
        }
        if (typeof maxAmount === 'number' && maxAmount > 0) {
            if (result > maxAmount) {
                result = maxAmount;
            }
        }
    } else {
        // Standard insurance rate calculation
        if (order.insuranceBaseValue && order.insuranceBaseValue > 0) {
            result = (order.insuranceBaseValue * insuranceRate) / 100;
        } else {
            const isCompanyBosta = isBosta(order.shippingCompany);
            const defaultBasis = isCompanyBosta ? 'cost' : (settings?.insuranceBasis || 'total');
            const basis = useCustom ? (compFees?.insuranceBasis ?? defaultBasis) : (settings?.insuranceBasis ?? defaultBasis);
            
            if (basis === 'cost') {
                const productCost = getOrderProductCost(order, settings);
                result = (productCost * insuranceRate) / 100;
            } else if (basis === 'price') {
                result = (order.productPrice * insuranceRate) / 100;
            } else if (basis === 'base') {
                const basePrice = getOrderBasePrice(order, settings);
                result = (basePrice * insuranceRate) / 100;
            } else {
                // total basis: (Price + Shipping - Discount)
                const shippingFeeForInsurance = settings ? getStandardShippingFee(order, settings) : (order.shippingFee || 0);
                const discountAmount = (order.discountAffectsInsurance ?? true) ? (Number(order.discount) || 0) : 0;
                const totalAmount = (Number(order.productPrice) || 0) + (Number(shippingFeeForInsurance) || 0) - discountAmount;
                result = (Math.max(0, totalAmount) * insuranceRate) / 100;
            }
        }
        
        // Apply min/max boundaries if configured
        const minAmount = useCustom ? compFees?.insuranceMinAmount : settings?.insuranceMinAmount;
        const maxAmount = useCustom ? compFees?.insuranceMaxAmount : settings?.insuranceMaxAmount;
        
        if (typeof minAmount === 'number' && minAmount > 0) {
            if (result < minAmount) {
                result = minAmount;
            }
        }
        if (typeof maxAmount === 'number' && maxAmount > 0) {
            if (result > maxAmount) {
                result = maxAmount;
            }
        }
    }
    
    return Math.round(result * 100) / 100;
};

export const calculateBostaVat = (order: Order, insuranceFee: number, settings?: Settings): number => {
    if (order.channel === 'pos' || order.shippingCompany === 'كاشير - بيع مباشر') return 0;
    // Bosta sheet imports using carrier all-inclusive mode already include VAT in sheet fee — never add a second 14% VAT
    if (isAllInclusiveSheetOrder(order)) return 0;
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    
    // Check if VAT is completely disabled for this shipping company
    if (useCustom && compFees?.enableVat === false) return 0;
    
    const isCompanyBosta = isBosta(order.shippingCompany);
    const defaultVatRate = isCompanyBosta ? 0.14 : 0;
    const vatRate = useCustom
        ? (compFees?.shippingVatRate ?? defaultVatRate)
        : (settings?.enableGlobalFinancials ? (settings?.shippingVatRate ?? defaultVatRate) : 0);
    if (vatRate <= 0) return 0;
    
    const useStandard = order.vatOnStandardShipping === true; 
    const hasManualFee = typeof order.shippingFee === 'number';
    const manualShippingFee = (order.isManualShippingOverride && order.shippingFee !== undefined) ? order.shippingFee : null;
    const baseShippingFee = manualShippingFee !== null ? manualShippingFee : (
        (Number(order.shippingFee) > 0)
            ? Number(order.shippingFee)
            : (settings ? getStandardShippingFee(order, settings) : 0)
    );
        
    const defaultVatBasis = isCompanyBosta ? 'shipping_and_insurance' : 'shipping_only';
    const vatBasis = useCustom ? (compFees?.vatBasis || defaultVatBasis) : (settings?.vatBasis || defaultVatBasis);
    const insuranceValue = (vatBasis === 'shipping_and_insurance' || vatBasis === 'shipping_insurance_and_cod') ? insuranceFee : 0;
    const codValue = (vatBasis === 'shipping_insurance_and_cod' && settings) ? calculateCodFee(order, settings) : 0;
    
    const isMaintenance = order.orderType === 'maintenance';
    const serviceBase = isMaintenance ? (Number((order as any).maintenanceCost) || 0) : 0;
    
    // Auto-calculate inspection fee internally
    const defaultInspection = isCompanyBosta ? 7 : 0;
    const inspectionFeeParams = !isMaintenance && (order.includeInspectionFee ?? true) 
         ? (useCustom
             ? (compFees?.inspectionFee ?? defaultInspection)
             : (settings?.enableGlobalFinancials && settings?.enableInspection ? (settings?.inspectionFee ?? defaultInspection) : 0)) 
         : 0;
    
    const result = (baseShippingFee + insuranceValue + codValue + inspectionFeeParams + serviceBase) * vatRate;
    return Math.round(result * 100) / 100;
};

export const calculateCodFee = (order: Order, settings: Settings): number => {
    if (!settings || order.channel === 'pos' || order.shippingCompany === 'كاشير - بيع مباشر' || isAllInclusiveSheetOrder(order)) return 0;
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;
    const enabled = useCustom ? (compFees?.enableCodFees ?? true) : settings.enableGlobalCod;
    if (!enabled) return 0;

    let threshold = useCustom ? (compFees?.codThreshold ?? settings.codThreshold) : settings.codThreshold;
    const rate = useCustom ? (compFees?.codFeeRate ?? settings.codFeeRate) : settings.codFeeRate;
    const tax = useCustom ? (compFees?.codTaxRate ?? settings.codTaxRate) : settings.codTaxRate;

    const totalAmount = getOrderCollectionAmount(order, settings, 'cod');

    if (totalAmount <= threshold && threshold > 0) return 0;
    const taxableAmount = threshold > 0 ? Math.max(0, totalAmount - threshold) : Math.max(0, totalAmount);
    
    // rate and tax are percentages (e.g. 1 for 1%, 14 for 14%)
    const actualRate = rate / 100;
    const actualTax = tax / 100;
    
    const fee = taxableAmount * actualRate;
    const result = fee * (1 + actualTax);
    
    return Math.round(result * 100) / 100;
};

export const getLatestProductCost = (productId: string, settings: Settings, method?: 'catalog' | 'last_purchase' | 'weighted_average'): number => {
    if (!settings) return 0;
    
    const completedSupplyItems = (settings.supplyOrders || [])
        .filter(so => so && so.status === 'completed')
        .flatMap(so => (so.items || []).map(item => ({ ...item, date: so.date })))
        .filter(item => item && item.productId === productId);

    // System 1: Catalog Cost (Fixed in product settings)
    const getCatalogCost = () => {
        const parentProduct = settings.products?.find(p => p.id === productId || p.variants?.some(v => v.id === productId));
        if (parentProduct) {
            if (parentProduct.id !== productId) {
                const variant = parentProduct.variants?.find(v => v.id === productId);
                if (variant && variant.costPrice !== undefined && variant.costPrice !== null) {
                    return variant.costPrice;
                }
            }
            return parentProduct.costPrice || 0;
        }
        return 0;
    };

    // System 2: Latest Purchase Cost
    const getLastPurchaseCost = () => {
        if (completedSupplyItems.length === 0) return 0;
        const latestItem = [...completedSupplyItems].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
        let cost = latestItem.cost;
        if (latestItem.discountValue) {
            if (latestItem.discountType === 'percentage') {
                cost = cost * (1 - latestItem.discountValue / 100);
            } else {
                cost = cost - latestItem.discountValue;
            }
        }
        return cost;
    };

    // System 3: Weighted Average Cost
    const getWeightedAverageCost = () => {
        if (completedSupplyItems.length === 0) return 0;
        let totalCost = 0;
        let totalQty = 0;
        completedSupplyItems.forEach(item => {
            let itemCost = item.cost;
            if (item.discountValue) {
                if (item.discountType === 'percentage') {
                    itemCost = itemCost * (1 - item.discountValue / 100);
                } else {
                    itemCost = itemCost - item.discountValue;
                }
            }
            totalCost += itemCost * (item.quantity || 1);
            totalQty += (item.quantity || 1);
        });
        return totalQty > 0 ? totalCost / totalQty : 0;
    };

    if (method === 'catalog') return getCatalogCost();
    if (method === 'last_purchase') return getLastPurchaseCost() || getCatalogCost();
    if (method === 'weighted_average') return getWeightedAverageCost() || getCatalogCost();

    // Default: Try Weighted Average -> Last Purchase -> Catalog
    const wa = getWeightedAverageCost();
    if (wa > 0) return wa;
    const lp = getLastPurchaseCost();
    if (lp > 0) return lp;
    return getCatalogCost();
};

export const hasRealCarrierWaybill = (order: Order | null | undefined): boolean => {
  if (!order) return false;
  const candidates = [
    order.waybillNumber,
    order.bostaTrackingNumber,
    order.bostaDeliveryId,
    order.turboTrackingNumber,
    order.turboDeliveryId,
    (order as any).waybill,
  ];
  return candidates.some((raw) => {
    const val = String(raw || '').trim();
    if (!val) return false;
    const lower = val.toLowerCase();
    if (['-', '—', 'null', 'undefined', 'none', 'n/a', 'na', 'بدون'].includes(lower)) return false;
    if (/^https?:\/\//i.test(val)) return false;
    return true;
  });
};

export const isCancelledOrderWithShippingLoss = (order: Order | null | undefined): boolean => {
  if (!order || order.status !== 'ملغي') return false;
  if (order.shippingPointsRefundedAt) return false;
  if ((order as any).bostaTerminatedBeforePickup) return false;

  const hasWaybill = hasRealCarrierWaybill(order);

  const hasNegativeSheetPayout =
    order.codPayoutNetReceived !== undefined &&
    order.codPayoutNetReceived !== null &&
    !isNaN(Number(order.codPayoutNetReceived)) &&
    Number(order.codPayoutNetReceived) < 0;

  return hasWaybill || hasNegativeSheetPayout;
};

export const calculateOrderProfitLoss = (order: Order, settings?: Settings): { 
  profit: number; 
  loss: number; 
  net: number;
  carrierFees: number;
  productCost: number;
  netRevenue: number;
  closingDifference: number;
} => {
  let profit = 0;
  let loss = 0;
  let carrierFees = 0;
  const isShipmentExchange = order.shipmentType === 'exchange' || order.orderType === 'exchange';
  
  let productCostCalculated = 0;
  if (order.status === 'تم_الاستبدال') {
    productCostCalculated = 0;
  } else {
    productCostCalculated = getOrderProductCost(order, settings) || 0;
  }
  let netRevenue = 0;
  let closingDifference = 0;

  const isCancelledWithLoss = isCancelledOrderWithShippingLoss(order);
  
  if (!settings || (order.status === 'ملغي' && !isCancelledWithLoss) || ['جاري_المراجعة', 'قيد_التنفيذ', 'في_انتظار_المكالمة'].includes(order.status)) {
    return {
      profit: 0,
      loss: 0,
      net: 0,
      carrierFees: 0,
      productCost: order.status === 'ملغي' ? 0 : productCostCalculated,
      netRevenue: 0,
      closingDifference: 0
    };
  }

  const isExchange = order.status === 'تم_الاستبدال';
  const isPos = order.channel === 'pos' || 
                order.shippingCompany === 'كاشير - بيع مباشر' || 
                order.shippingArea === 'نقطة البيع' ||
                (order.id && order.id.startsWith('POS-'));

  const compFees = getCompanySpecificFees(settings, order.shippingCompany);
  const useCustom = compFees?.useCustomFees ?? false;
  
  const isBostaSheetImport = order.platform === 'bosta_sheet_import';
  const isAllInclusiveSheet = isAllInclusiveSheetOrder(order);

  const insuranceRate = isPos || isAllInclusiveSheet ? 0 : getEffectiveInsuranceRate(order, settings);
  const inspectionCost = isPos || isAllInclusiveSheet ? 0 : getEffectiveInspectionFee(order, settings);
  
  const isInsured = isPos || isAllInclusiveSheet ? false : (order.isInsured ?? true);
  const insuranceFee = isPos || isAllInclusiveSheet
    ? 0
    : (order.insuranceFee !== undefined && order.insuranceFee !== null
        ? Math.max(0, Number(order.insuranceFee) || 0)
        : (isInsured ? calculateInsuranceFee(order, insuranceRate, settings) : 0));
  const effectiveInspectionCost = isPos || isAllInclusiveSheet
    ? 0
    : (order.inspectionFee !== undefined && order.inspectionFee !== null
        ? Math.max(0, Number(order.inspectionFee) || 0)
        : (!(order.includeInspectionFee ?? true) ? 0 : inspectionCost));
  const bostaVat = isPos || isAllInclusiveSheet
    ? 0
    : (order.vatValue !== undefined && order.vatValue !== null
        ? Math.max(0, Number(order.vatValue) || 0)
        : calculateBostaVat(order, insuranceFee, settings));

  const isFinanciallySettledSuccess = order.status === 'تم_التحصيل' || 
                                      order.status === 'مدفوعة' || 
                                      order.status === 'تم_توصيلها' || 
                                      order.status === 'تم_التوصيل' ||
                                      order.status === 'تم_الاستبدال';

  const isReturnStatus = ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي', 'ملغي'].includes(order.status);
  const isInTransitStatus = ['قيد_الشحن', 'تم_الارسال', 'تم_تحويلها', 'جاري_الاسترجاع', 'فشل_التوصيل_معالجة'].includes(order.status);

  if (isFinanciallySettledSuccess || ((order.paymentStatus === 'مدفوع' || order.collectionProcessed === true) && !isReturnStatus)) {
    const isPos = order.channel === 'pos' || order.shippingCompany === 'كاشير - بيع مباشر' || order.shippingArea === 'نقطة البيع' || (order.id && order.id.startsWith('POS-'));
    const compFees = getCompanySpecificFees(settings, order.shippingCompany);
    const useCustom = compFees?.useCustomFees ?? false;

    const inspectionExpense = (!isPos && !isAllInclusiveSheet && (order.includeInspectionFee !== false)) ? effectiveInspectionCost : 0;
    const inspectionRevenue = (!isPos && !isAllInclusiveSheet && (order.includeInspectionFee !== false) && (order.inspectionFeePaidByCustomer !== false)) ? effectiveInspectionCost : 0;

    const codFee = (order.status === 'مدفوعة' || isPos || isExchange || isAllInclusiveSheet)
      ? 0
      : (order.codFee !== undefined && order.codFee !== null
          ? Math.max(0, Number(order.codFee) || 0)
          : calculateCodFee(order, settings));

    const itemsPriceSum = (order.items || []).reduce((sum, item) => sum + (Number(item.price || 0) * Number(item.quantity || 1)), 0);
    const safeProductPrice = order.status === 'تم_الاستبدال' ? 0 : ((Number(order.productPrice) && Number(order.productPrice) > 0) ? Number(order.productPrice) : itemsPriceSum);
    const flexConfig = getEffectiveFlexShipConfig(order, settings);
    const flexShipFeeValue = flexConfig.flexShipFee;
    const safeShippingFee = order.status === 'تم_الاستبدال' ? 
        (flexConfig.enabled ? flexShipFeeValue : (order.customerPaidOriginalShipping === false ? 0 : (Number(order.shippingFee) || 0))) 
        : (Number(order.shippingFee) || 0);
    const safeTax = Number(order.tax) || 0;
    const safeDiscount = order.status === 'تم_الاستبدال' ? 0 : (Number(order.discount) || 0);
    const safeAdvance = Number(order.advancePayment) || 0;
    const safeAdminFee = Number(order.adminFee) || 0;
    const safeCredit = Number((order as any).creditAmount) || 0;
    const safeReturnCash = order.returnCashToCustomer && (order as any).cashToReturnAmount ? Number((order as any).cashToReturnAmount) : 0;

    const flexShipRevenue = (!isAllInclusiveSheet && !isExchange && flexConfig.enabled && order.flexShipFeePaidByCustomer) ? flexConfig.flexShipFee : 0;
    const flexShipCompanyDeduction = (!isAllInclusiveSheet && !isExchange && flexConfig.enabled && order.flexShipFeePaidByCustomer) ? flexConfig.flexShipCompanyFee : 0;

    const baseExpectedRevenue = safeProductPrice + safeShippingFee + safeTax - safeDiscount + inspectionRevenue + flexShipRevenue + safeAdminFee;
    const extraMarkup = Number((order as any).externalProfitMarkup) || Number((order as any).dropshipCommission) || 0;

    if (isBostaSheetImport || isAllInclusiveSheet) {
      // Exact sheet reconciliation math:
      // Gross Revenue = actual COD collected from customer (+ any advance).
      // Carrier Fees = Bosta's all-inclusive sheet fee OR itemized store shipping company fees if store_company_fees is selected.
      const grossCod =
        order.totalAmountOverride !== undefined && order.totalAmountOverride !== null && String(order.totalAmountOverride).trim() !== ''
          ? Math.max(0, Number(order.totalAmountOverride) || 0)
          : order.totalPrice !== undefined && order.totalPrice !== null
          ? Math.max(0, Number(order.totalPrice) || 0)
          : 0;
      const actualGrossRevenue = grossCod + safeAdvance;
      const manualShippingFee = (order.isManualShippingOverride && order.shippingFee !== undefined) ? Number(order.shippingFee) : null;
      const storeBaseShipping = manualShippingFee !== null ? manualShippingFee : (Number(order.shippingFee) || 0);
      const actualCarrierFees = isAllInclusiveSheet
        ? getBostaSheetActualCarrierFee(order)
        : (isPos ? 0 : storeBaseShipping) + insuranceFee + inspectionExpense + codFee + bostaVat + safeTax + flexShipCompanyDeduction;

      carrierFees = actualCarrierFees;
      netRevenue = actualGrossRevenue;
      closingDifference = actualGrossRevenue - (baseExpectedRevenue - safeCredit - safeReturnCash);

      const rawNet = actualGrossRevenue - carrierFees - productCostCalculated + extraMarkup;
      if (rawNet >= 0) {
        profit = rawNet;
        loss = 0;
      } else {
        profit = 0;
        loss = Math.abs(rawNet);
      }
    } else {
      let grossCollectedRevenue = 0;
      if (order.status === 'تم_الاستبدال') {
          grossCollectedRevenue = baseExpectedRevenue;
      } else if (order.netRevenue != null && !isNaN(Number(order.netRevenue)) && Number(order.netRevenue) > 0) {
          grossCollectedRevenue = Number(order.netRevenue);
      } else if (order.totalAmountOverride !== undefined && order.totalAmountOverride !== null && String(order.totalAmountOverride).trim() !== '') {
          // totalAmountOverride is the COD cash amount. For exchange orders, Gross Revenue = COD + Advance + Credit Applied from returned product.
          const overrideVal = Number(order.totalAmountOverride);
          grossCollectedRevenue = overrideVal + safeAdvance + (isShipmentExchange || safeCredit > 0 ? safeCredit : 0);
      } else if (order.source === 'synced' && order.totalPrice != null && Number(order.totalPrice) > 0) {
          grossCollectedRevenue = Number(order.totalPrice) + inspectionRevenue + flexShipRevenue;
      } else {
          const canonicalCod = getOrderCollectionAmount(order, settings, 'cod');
          grossCollectedRevenue = canonicalCod + safeAdvance + (isShipmentExchange || safeCredit > 0 ? safeCredit : 0) + safeReturnCash;
      }

      let netRevenueCollected = grossCollectedRevenue > 0 ? grossCollectedRevenue : baseExpectedRevenue;
      let totalRevenueForProfit = Math.max(baseExpectedRevenue, netRevenueCollected);
          
      const manualShippingFee = (order.isManualShippingOverride && order.shippingFee !== undefined) ? order.shippingFee : null;
      const standardShippingFee = manualShippingFee !== null ? manualShippingFee : getStandardShippingFee(order, settings);
      carrierFees = (isPos ? 0 : standardShippingFee) + insuranceFee + inspectionExpense + codFee + bostaVat + safeTax + flexShipCompanyDeduction;
      
      netRevenue = netRevenueCollected;
      const baseExpectedRevenueWithFees = baseExpectedRevenue - safeCredit - safeReturnCash;
      closingDifference = netRevenueCollected - baseExpectedRevenueWithFees;

      // Calculate profit based on the max of expected or collected revenue
      profit = totalRevenueForProfit - carrierFees - productCostCalculated + extraMarkup;

      // If there is manual settlement/closure and closing difference is negative, deduct it from profit
      const isManualSettlement = order.totalAmountOverride !== undefined && 
                                order.totalAmountOverride !== null && 
                                String(order.totalAmountOverride).trim() !== '';
      if (isManualSettlement && closingDifference < 0) {
          profit += closingDifference; // Since closingDifference is negative, adding it deducts it
      }
      if (profit < 0) {
          loss = Math.abs(profit);
          profit = 0;
      }
    }
  } else {
    const isReturn = ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي', 'ملغي'].includes(order.status);
    
    if (isReturn) {
      const { returnFeeAmount: resolvedReturnFee } = getEffectiveReturnShippingFee(order, settings);
      const returnFeeAmount = (order.status === 'مرتجع' || order.status === 'فشل_التوصيل' || order.status === 'تمت_الاعادة_لشركة_الشحن' || order.status === 'مرتجع_بعد_الاستلام' || order.status === 'ملغي') ? resolvedReturnFee : 0;
      
      const manualShippingFee = (order.isManualShippingOverride && order.shippingFee !== undefined) ? order.shippingFee : null;
      const standardShippingFee = manualShippingFee !== null ? manualShippingFee : getStandardShippingFee(order, settings);
      
      const flexConfig = getEffectiveFlexShipConfig(order, settings);
      const isFlexShipEnabled = flexConfig.enabled;
      const flexShipCompanyDeduction = (!isAllInclusiveSheet && isFlexShipEnabled && order.flexShipFeePaidByCustomer) ? flexConfig.flexShipCompanyFee : 0;
      
      // For failed/returned orders, we assume nothing was collected from the customer 
      // UNLESS the flex ship transaction was actually added/processed.
      // For all-inclusive sheet orders, codPayoutNetReceived already nets FlexShip payout & company fees.
      const inspectionFeeCollected = 0;
      const flexShipCollected = (!isAllInclusiveSheet && isFlexShipEnabled && (order.flexShipFeePaidByCustomer || order.flexShipTransactionAdded)) ? flexConfig.flexShipFee : 0;
      
      const codFee = (order.status === 'مرتجع_بعد_الاستلام' && !isPos) ? calculateCodFee(order, settings) : 0;
      
      const hasPositiveSheetReturnNet =
        isAllInclusiveSheet &&
        order.codPayoutNetReceived !== undefined &&
        order.codPayoutNetReceived !== null &&
        !isNaN(Number(order.codPayoutNetReceived)) &&
        Number(order.codPayoutNetReceived) > 0;

      if (hasPositiveSheetReturnNet) {
        const netPayoutVal = Math.round(Number(order.codPayoutNetReceived) * 100) / 100;
        const flexAmt = Math.max(0, Number(order.flexShipFee) || flexConfig.flexShipFee || 0);
        carrierFees = flexAmt > netPayoutVal ? Math.round((flexAmt - netPayoutVal) * 100) / 100 : 0;
        profit = netPayoutVal;
        loss = 0;
      } else {
        // Basic carrier fee components (or exact Bosta sheet fee if all-inclusive sheet mode)
        carrierFees = isAllInclusiveSheet
          ? getBostaSheetActualCarrierFee(order)
          : (insuranceFee + (isPos ? 0 : standardShippingFee) + effectiveInspectionCost + returnFeeAmount + codFee + bostaVat + flexShipCompanyDeduction);
        
        // Net loss is carrier fees reduced by FlexShip fees collected
        let calculatedLoss = Math.max(0, carrierFees - flexShipCollected);
        
        const compStatus = (order as any).compensationStatus;
        const compAmount = Number((order as any).compensationAmount) || 0;
        
        if (compStatus === 'compensated' && compAmount > 0) {
            calculatedLoss -= compAmount;
            if (calculatedLoss < 0) {
                profit = Math.abs(calculatedLoss);
                calculatedLoss = 0;
            }
        }
        
        loss = calculatedLoss;
      }
    } else if (isInTransitStatus) {
      // Order has been dispatched to the carrier (قيد_الشحن / تم_الارسال), so estimated carrier fees apply,
      // but the customer has NOT paid yet (بانتظار الدفع), so realized profit and loss remain 0 until delivered/collected.
      const inspectionExpense = (!isPos && !isAllInclusiveSheet && (order.includeInspectionFee !== false)) ? effectiveInspectionCost : 0;
      const codFee = (order.status === 'مدفوعة' || isPos || isExchange || isAllInclusiveSheet)
        ? 0
        : (order.codFee !== undefined && order.codFee !== null
            ? Math.max(0, Number(order.codFee) || 0)
            : calculateCodFee(order, settings));
      const flexConfig = getEffectiveFlexShipConfig(order, settings);
      const flexShipCompanyDeduction = (!isAllInclusiveSheet && !isExchange && flexConfig.enabled && order.flexShipFeePaidByCustomer)
        ? flexConfig.flexShipCompanyFee
        : 0;
      const safeTax = Number(order.tax) || 0;
      const manualShippingFee = (order.isManualShippingOverride && order.shippingFee !== undefined) ? Number(order.shippingFee) : null;
      const standardShippingFee = manualShippingFee !== null ? manualShippingFee : getStandardShippingFee(order, settings);

      carrierFees = isAllInclusiveSheet
        ? getBostaSheetActualCarrierFee(order)
        : (isPos ? 0 : standardShippingFee) + insuranceFee + inspectionExpense + codFee + bostaVat + safeTax + flexShipCompanyDeduction;
    }
  }
  
  return { 
    profit: Math.round(profit * 100) / 100, 
    loss: Math.round(loss * 100) / 100, 
    net: Math.round((profit - loss) * 100) / 100,
    carrierFees: Math.round(carrierFees * 100) / 100,
    productCost: Math.round(productCostCalculated * 100) / 100,
    netRevenue: Math.round(netRevenue * 100) / 100,
    closingDifference: Math.round(closingDifference * 100) / 100
  };
}

export const calculateOrderShippingAndFees = (o: Order, settings: Settings): number => {
  if (!settings) return o.shippingFee || 0;
  const isPos = o.channel === 'pos' || 
                o.shippingCompany === 'كاشير - بيع مباشر' || 
                o.shippingArea === 'نقطة البيع' ||
                (o.id && o.id.startsWith('POS-'));
  if (isPos) return 0;
  if (o.status === 'ملغي' && !isCancelledOrderWithShippingLoss(o)) {
    return 0;
  }
  if (isAllInclusiveSheetOrder(o)) {
    return getBostaSheetActualCarrierFee(o);
  }

  const compFees = getCompanySpecificFees(settings, o.shippingCompany);
  const useCustom = compFees?.useCustomFees ?? false;
  
  const isExchange = o.status === 'تم_الاستبدال';
  const insuranceRate = getEffectiveInsuranceRate(o, settings);
  const inspectionCost = getEffectiveInspectionFee(o, settings);
  
  const isInsured = o.isInsured ?? true;
  const insuranceFee = (o.insuranceFee !== undefined && o.insuranceFee !== null)
    ? Math.max(0, Number(o.insuranceFee) || 0)
    : (isInsured ? calculateInsuranceFee(o, insuranceRate, settings) : 0);
  const effectiveInspectionCost = (o.inspectionFee !== undefined && o.inspectionFee !== null)
    ? Math.max(0, Number(o.inspectionFee) || 0)
    : (o.includeInspectionFee === false ? 0 : inspectionCost);
  const bostaVat = (o.vatValue !== undefined && o.vatValue !== null)
    ? Math.max(0, Number(o.vatValue) || 0)
    : calculateBostaVat(o, insuranceFee, settings);
  
  const manualShippingFee = (o.isManualShippingOverride && o.shippingFee !== undefined) ? o.shippingFee : null;
  const baseShippingFee = manualShippingFee !== null ? manualShippingFee : getStandardShippingFee(o, settings);

  const inspectionExpense = (!isPos && (o.includeInspectionFee !== false)) ? effectiveInspectionCost : 0;
  // Inspection is only revenue if the customer is the one paying for it
  const inspectionRevenue = (!isPos && (o.includeInspectionFee !== false) && (o.inspectionFeePaidByCustomer !== false)) ? effectiveInspectionCost : 0;
  
  let totalFees = baseShippingFee + insuranceFee + bostaVat + inspectionExpense;
  const flexConfig = getEffectiveFlexShipConfig(o, settings);

  if (o.status === 'تم_الاستبدال' || o.status === 'تم_التحصيل' || o.status === 'مدفوعة' || o.status === 'تم_توصيلها' || o.status === 'تم_التوصيل') {
    const codFee = (o.status === 'مدفوعة' || isPos)
      ? 0
      : (o.codFee !== undefined && o.codFee !== null
          ? Math.max(0, Number(o.codFee) || 0)
          : calculateCodFee(o, settings));
    const flexShipCompanyDeduction = (flexConfig.enabled && o.flexShipFeePaidByCustomer) ? flexConfig.flexShipCompanyFee : 0;
    const flexShipCollected = (flexConfig.enabled && o.flexShipFeePaidByCustomer) ? flexConfig.flexShipFee : 0;
    
    totalFees += codFee + flexShipCompanyDeduction - flexShipCollected;
  } else if (['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'ملغي'].includes(o.status)) {
    const { returnFeeAmount } = getEffectiveReturnShippingFee(o, settings);
    
    const flexShipCompanyDeduction = (flexConfig.enabled && o.flexShipFeePaidByCustomer) ? flexConfig.flexShipCompanyFee : 0;
    const flexShipCollected = (flexConfig.enabled && o.flexShipFeePaidByCustomer) ? flexConfig.flexShipFee : 0;

    totalFees = baseShippingFee + insuranceFee + inspectionExpense + returnFeeAmount + bostaVat + flexShipCompanyDeduction - flexShipCollected;
  } else if (o.status === 'مرتجع_جزئي') {
    totalFees = insuranceFee + inspectionExpense + bostaVat;
  } else if (o.status === 'مرتجع_بعد_الاستلام') {
    const { returnFeeAmount } = getEffectiveReturnShippingFee(o, settings);
    
    totalFees = baseShippingFee + insuranceFee + inspectionExpense + returnFeeAmount + bostaVat;
  } else {
    // For pending statuses, we can assume standard delivery fees
    const codFee = calculateCodFee(o, settings);
    totalFees += codFee;
  }
  
  return Math.max(0, Math.round(totalFees * 100) / 100);
};

export const resolveCashHolderName = (order: Order, settings: Settings): string => {
  if (order.channel === 'pos' && !order.cashHolderId) return 'نقطة البيع';
  if (order.cashHolderId === 'credit') return 'حساب آجل';
  if (order.cashHolderId === 'wallet') return 'المحفظة العامة';
  if (order.cashHolderName) return order.cashHolderName;
  
  if (!order.cashHolderId) return 'غير محدد';
  
  const id = order.cashHolderId;
  
  // Try to find in settings.cashHolders
  if (settings.cashHolders) {
    const holder = settings.cashHolders.find(h => h.userId === id);
    if (holder) return holder.userName;
  }
  
  // Handle prefixed IDs or raw IDs
  const rawId = id.replace(/^(emp_|part_|treas_)/, '');
  
  // Try to find in employees
  if (settings.employees) {
    const emp = settings.employees.find(e => e.id === id || e.id === rawId || (id === 'admin' && e.id === 'admin'));
    if (emp) return emp.name;
  }
  
  // Try to find in partners
  if (settings.partners) {
    const partner = settings.partners.find(p => p.id === id || p.id === rawId);
    if (partner) return `${partner.name} (شريك)`;
  }

  // Try to find in treasury accounts
  const s = settings as any;
  if (s.treasury?.accounts) {
    const acc = (s.treasury.accounts as any[]).find((a: any) => a.id === id || a.id === rawId);
    if (acc) return `${acc.name} (${acc.type === 'custody' ? 'عهدة' : 'حساب'})`;
  }
  
  return id === 'admin' ? 'المدير' : `عهدة (#${id})`;
};

export const getAdvancePaymentCustodyName = (order: any, settings?: any, treasury?: any): string => {
  if (!order) return "---";

  if (order.cashHolderId === 'wallet') return "أودعت في المحفظة العامة";

  const isPos = order.channel === 'pos' || order.shippingCompany?.includes('كاشير');
  const hasAdvance = (Number(order.advancePayment) || 0) > 0;

  if (!hasAdvance && !isPos) return "---";

  let tId = order.advancePaymentTreasuryId;
  let pId = order.advancePaymentPartnerId;
  let eId = order.advancePaymentEmployeeId;

  // For POS orders, if custody fields are not set, try cashHolderId
  if (isPos && !tId && !pId && !eId && order.cashHolderId) {
    const cid = order.cashHolderId;
    if (cid.startsWith('part_')) pId = cid.substring(5);
    else if (cid.startsWith('emp_')) eId = cid.substring(4);
    else if (cid.startsWith('treas_')) tId = cid.substring(6);
    else if (cid === 'admin') eId = 'admin';
  }

  // Fallback to history log if root IDs are not set
  if (!tId && !pId && !eId && Array.isArray(order.advancePaymentHistory) && order.advancePaymentHistory.length > 0) {
    const lastLog = order.advancePaymentHistory.slice().reverse().find((l: any) => (l.amount > 0) && (l.recipientId || l.recipientName || l.recipientType));
    if (lastLog) {
      if (lastLog.recipientName) {
        const prefix = lastLog.recipientType === 'partner' ? '🤝 عهدة شريك' : lastLog.recipientType === 'treasury' ? '🏦 خزينة / بنك' : '👤 عهدة';
        return `${prefix}: ${lastLog.recipientName}`;
      }
      if (lastLog.recipientType === 'treasury') tId = lastLog.recipientId;
      else if (lastLog.recipientType === 'partner') pId = lastLog.recipientId;
      else if (lastLog.recipientType === 'employee') eId = lastLog.recipientId;
    }
  }

  // Check Treasury
  if (tId && treasury?.accounts) {
    const accList = Array.isArray(treasury.accounts)
      ? treasury.accounts
      : Object.values(treasury.accounts || {});
    const acc: any = accList.find((a: any) => String(a.id) === String(tId));
    if (acc) {
      return `🏦 خزينة / بنك: ${acc.name} (${acc.type || "خزينة"})`;
    }
    return `🏦 حساب بنكي/خزينة (#${tId})`;
  }

  // Check Partner
  if (pId && settings?.partners) {
    const partnerList = Array.isArray(settings.partners)
      ? settings.partners
      : Object.values(settings.partners || {});
    const p: any = partnerList.find((pt: any) => String(pt.id) === String(pId));
    if (p) {
      return `🤝 عهدة شريك: ${p.name}`;
    }
    return `🤝 عهدة شريك (#${pId})`;
  }

  // Check Employee / Admin
  if (eId) {
    if (String(eId) === "admin") {
      return "👤 عهدة المدير (أنت)";
    }
    // Check in partners first (sometimes partners are selected under employees optgroup)
    if (settings?.partners) {
      const partnerList = Array.isArray(settings.partners)
        ? settings.partners
        : Object.values(settings.partners || {});
      const p: any = partnerList.find((pt: any) => String(pt.id) === String(eId));
      if (p) return `🤝 عهدة شريك: ${p.name}`;
    }
    if (settings?.employees) {
      const empList = Array.isArray(settings.employees)
        ? settings.employees
        : Object.values(settings.employees || {});
      const emp: any = empList.find((e: any) => String(e.id) === String(eId));
      if (emp) {
        return `👤 عهدة موظف: ${emp.name}`;
      }
    }
    return `👤 عهدة موظف (#${eId})`;
  }

  if (order.cashHolderName) {
    let cleanName = order.cashHolderName.replace(/\s*\((شريك|موظف|المدير|شريكه|partner|employee|admin)\)/gi, '').replace(/\s+(شريك|موظف|المدير|شريكه|partner|employee|admin)$/gi, '').trim();
    if (order.cashHolderName.includes('شريك') || order.cashHolderName.includes('partner')) {
      return `🤝 عهدة شريك: ${cleanName}`;
    }
    return `👤 عهدة: ${cleanName}`;
  }

  return "⚠️ غير محدد (لم يتم اختيار جهة استلام)";
};


export const calculateWalletLiveBalance = (wallet?: Wallet, treasury?: Treasury): number => {
    return (wallet?.transactions || []).reduce((sum, t) => {
        const amount = Number(t.amount) || 0;
        
        // Exclude all transactions belonging to supply wallet from main wallet balance
        const catStr = String(t.category || '');
        const typeStr = String(t.type || '');
        if (
          catStr.startsWith('supply_') ||
          catStr === 'supply_purchase' ||
          catStr === 'supply_deposit' ||
          catStr === 'supply_funding' ||
          catStr === 'supply_withdrawal' ||
          catStr === 'supplier_payment' ||
          catStr === 'inventory_purchase' ||
          t.details?.destinationType === 'supply_wallet' ||
          (t.id && String(t.id).endsWith('-in') && (t.note?.includes('محفظة التوريد') || t.note?.includes('التوريد')))
        ) {
          return sum;
        }

        // Exclude partner personal expenses from the global wallet balance unless explicitly via central wallet
        if ((t.details?.paidByPartnerId || t.details?.expensePaidBy || t.note?.includes('دفعهم') || t.note?.includes('شريك')) && !t.note?.includes('المحفظة المركزية')) return sum;
        // Custody expenses were already deducted from the holder's balance, not the central wallet.
        if (t.details?.cashHolderId || (t.details?.expensePaidBy && t.note?.includes('عهدة'))) return sum;

        // Handle treasury synchronization & transfers FIRST (before generic deposit/withdrawal check)
        if (catStr === 'treasury_sync' || typeStr === 'تحويل' || (t.id && String(t.id).startsWith('TR-'))) {
            const treasuryTxId = (t.details?.treasuryTxId || String(t.id).replace('TR-', '').replace('-out', '').replace('-in', ''));
            const tTx = treasury?.transactions?.find((x: any) => x.id === treasuryTxId);
            if (tTx) {
                // Direct transfer between main_wallet and supply_wallet
                if (tTx.fromAccountId === 'main_wallet' && tTx.toAccountId === 'supply_wallet') {
                    return sum - amount;
                }
                if (tTx.fromAccountId === 'supply_wallet' && tTx.toAccountId === 'main_wallet') {
                    return sum + amount;
                }
                // Main wallet to other treasury accounts
                if (tTx.fromAccountId === 'main_wallet') {
                    return sum - amount;
                }
                if (tTx.toAccountId === 'main_wallet') {
                    return sum + amount;
                }
                // Transfer did not involve main_wallet (e.g., bank -> supply_wallet)
                return sum;
            }

            // Fallback heuristics for unlinked or legacy transactions
            if (t.details?.toAccountId === 'supply_wallet' || t.note?.includes('إلى محفظة التوريد') || t.note?.includes('إلى التوريد') || (t.id && String(t.id).endsWith('-out'))) {
                return sum - amount;
            }
            if (t.details?.fromAccountId === 'supply_wallet' || t.note?.includes('من محفظة التوريد') || t.note?.includes('من التوريد')) {
                return sum + amount;
            }
            if (t.details?.fromAccountId === 'main_wallet' || t.type === 'سحب') {
                return sum - amount;
            }
            if (t.details?.toAccountId === 'main_wallet' || t.type === 'إيداع') {
                return sum + amount;
            }
            if (t.note?.includes('إنستاباي') || t.note?.includes('بنك') || t.note?.includes('إيداع')) {
                return sum + amount;
            }
            return sum;
        }

        // Deposits: include completed, approved, or implicit deposits (exclude pending charge requests and cancelled)
        if (t.type === 'إيداع') {
             if (t.status === 'cancelled') return sum;
             if (t.status === 'pending' && (t.category === 'wallet_charge' || t.category === 'charge')) return sum;
             return sum + amount;
        }
        
        // Withdrawals: include both completed AND pending (reserve them)
        if (t.type === 'سحب') {
             if (t.details?.treasuryAccountId && t.details.treasuryAccountId !== 'main_wallet') return sum;
             return t.status === 'cancelled' ? sum : sum - amount;
        }
        
        return sum;
    }, 0);
};

export const generateSupplyOrderInvoiceHTML = (order: SupplyOrder, settings: Settings, autoPaidOrdersMap?: Map<string, boolean>): string => {
  const supplierList = Array.isArray(settings?.suppliers) ? settings.suppliers : Object.values(settings?.suppliers || {});
  const supplier: any = supplierList.find((s: any) => String(s.id) === String(order.supplierId));
  
  const warehouseList = Array.isArray(settings?.warehouses) ? settings.warehouses : Object.values(settings?.warehouses || {});
  const warehouse: any = warehouseList.find((w: any) => String(w.id) === String(order.warehouseId));
  
  const partnerList = Array.isArray(settings?.partners) ? settings.partners : Object.values(settings?.partners || {});
  const treasuryList = Array.isArray((settings as any)?.treasuryAccounts) ? (settings as any).treasuryAccounts : Object.values((settings as any)?.treasuryAccounts || {});
  const cashHolderList = Array.isArray(settings?.cashHolders) ? settings.cashHolders : Object.values(settings?.cashHolders || {});
  const productList = Array.isArray(settings?.products) ? settings.products : Object.values(settings?.products || {});

  const dateStr = new Date(order.date).toLocaleDateString('ar-EG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  // Calculate payment protocol details
  let paymentText = 'نقدي (كاش)';
  const isPaid = order.isPaid || (autoPaidOrdersMap && autoPaidOrdersMap.get(order.id));
  
  if (order.paymentMethod === 'credit') {
    paymentText = `آجل مديونية (${isPaid ? 'مسددة بالكامل' : 'غير مسددة / قائمة'})`;
  } else if (order.paymentMethod === 'partner') {
    const parts = order.partnerPayments?.map((p: any) => {
      const pt: any = partnerList.find((x: any) => String(x.id) === String(p.partnerId));
      return `${pt?.name || 'شريك'}: ${Number(p.amount || 0).toLocaleString()} ج.م`;
    }).join(' + ');
    paymentText = `تمويل شركاء ${parts ? `[${parts}]` : ''}`;
  } else if (order.paymentMethod === 'treasury') {
    const tr: any = treasuryList.find((t: any) => String(t.id) === String(order.treasuryAccountId));
    paymentText = `تمويل الخزينة / البنك ${tr ? `[${tr.name}]` : ''}`;
  } else if (order.paymentMethod === 'custody') {
    const custs = order.custodyPayments?.map((c: any) => {
      const h: any = cashHolderList.find((x: any) => String(x.id) === String(c.cashHolderId));
      return `${h?.name || 'عهدة'}: ${Number(c.amount || 0).toLocaleString()} ج.م`;
    }).join(' + ');
    paymentText = `سداد عهدة شخصية ${custs ? `[${custs}]` : ''}`;
  } else if (order.paymentMethod === 'supply_wallet') {
    paymentText = 'خصم من محفظة التوريد الخاصة بالمورد';
  }

  // Items table generation
  let grossPurchases = 0;
  let purchaseDiscounts = 0;
  let totalReturnsDeducted = 0;

  const itemRowsHTML = (order.items || []).map((item: any, idx: number) => {
    const prod: any = productList.find((p: any) => String(p.id) === String(item.productId));
    const sku = item.sku || prod?.sku || '';
    const qty = (item.receivedQuantity !== undefined && item.receivedQuantity !== null)
      ? Number(item.receivedQuantity)
      : (Number(item.quantity) || 0);
    const bonus = Number(item.bonusQuantity) || 0;
    const totalQty = qty + bonus;
    const unitCost = Number(item.cost) || 0;

    const discountVal = Number(item.discountValue) || 0;
    const discountAmt = discountVal ? (item.discountType === 'percentage' ? (unitCost * discountVal / 100) : discountVal) : 0;
    const netUnitCost = Math.max(0, unitCost - discountAmt);

    const isInvoiceReturn = Boolean(item.isReturn);
    const returnedQty = isInvoiceReturn ? totalQty : (Number(item.returnedQuantity) || 0);

    let lineNet = 0;
    if (isInvoiceReturn) {
      lineNet = -(totalQty * netUnitCost);
      totalReturnsDeducted += totalQty * netUnitCost;
    } else {
      grossPurchases += totalQty * unitCost;
      purchaseDiscounts += discountAmt * totalQty;
      totalReturnsDeducted += returnedQty * netUnitCost;
      const billableQty = Math.max(0, totalQty - returnedQty);
      lineNet = billableQty * netUnitCost;
    }

    return `
      <tr style="${isInvoiceReturn ? 'background-color: #fff1f2;' : (idx % 2 === 1 ? 'background-color: #f8fafc;' : '')}">
        <td style="text-align: center; font-weight: bold; color: #64748b;">${idx + 1}</td>
        <td>
          <div style="font-weight: 800; color: #0f172a; font-size: 13px;">${item.name || prod?.name || 'منتج'}</div>
          ${sku ? `<div style="font-size: 10px; color: #64748b; font-family: monospace;">كود الصنف: ${sku}</div>` : ''}
          ${isInvoiceReturn ? `<span style="display:inline-block; padding: 2px 6px; background:#fecdd3; color:#9f1239; font-size:10px; font-weight:bold; border-radius:4px; margin-top:3px;">صنف مرتجع بالكامل</span>` : ''}
          ${!isInvoiceReturn && returnedQty > 0 ? `<span style="display:inline-block; padding: 2px 6px; background:#fef3c7; color:#92400e; font-size:10px; font-weight:bold; border-radius:4px; margin-top:3px;">مرتجع جزئي: ${returnedQty} قطعة</span>` : ''}
        </td>
        <td style="text-align: center; font-weight: bold; color: #1e293b;">${qty} قطعة</td>
        <td style="text-align: center;">${bonus > 0 ? `<strong style="color:#059669;">+${bonus}</strong>` : '<span style="color:#cbd5e1;">0</span>'}</td>
        <td style="text-align: center; font-family: monospace; font-weight: 700;">${unitCost.toLocaleString()} ج.م</td>
        <td style="text-align: center;">
          ${discountVal > 0 ? `
            <span style="color: #059669; font-weight: bold;">${discountVal}${item.discountType === 'percentage' ? '%' : ' ج.م'}</span>
            <div style="font-size: 10px; color: #94a3b8; font-family: monospace;">(-${(discountAmt * totalQty).toLocaleString()} ج.م)</div>
          ` : '<span style="color:#cbd5e1;">-</span>'}
        </td>
        <td style="text-align: center;">
          ${returnedQty > 0 || isInvoiceReturn ? `
            <span style="color: #e11d48; font-weight: bold;">${returnedQty} قطعة</span>
            <div style="font-size: 10px; color: #e11d48; font-family: monospace;">(-${(returnedQty * netUnitCost).toLocaleString()} ج.م)</div>
          ` : '<span style="color:#cbd5e1;">-</span>'}
        </td>
        <td style="text-align: left; font-family: monospace; font-weight: 900; ${lineNet < 0 ? 'color: #e11d48;' : 'color: #4338ca;'}">
          ${lineNet.toLocaleString()} ج.م
        </td>
      </tr>
    `;
  }).join('');

  const shipping = Number(order.shippingFees || 0);
  const shippingNote = order.shippingFeesNote;
  const shippingPayment = order.shippingFeesPaymentMethod === 'wallet' ? 'يدفع من المحفظة (غير محمل على دين الفاتورة)' : 'مضاف على قيمة الفاتورة';
  const otherFees = Number(order.otherFees || 0);
  const otherFeesNote = order.otherFeesNote;
  const tax = Number(order.taxAmount || 0);

  const netItemsSubtotal = grossPurchases - purchaseDiscounts - totalReturnsDeducted;
  const calculatedSubtotal = Math.max(0, netItemsSubtotal + shipping + otherFees + tax);
  const finalGrandTotal = order.grandTotal || order.totalCost || calculatedSubtotal;

  const unallocatedExpenses = Math.max(0, finalGrandTotal - calculatedSubtotal);
  const unallocatedDiscount = Math.max(0, calculatedSubtotal - finalGrandTotal);

  return `
    <!DOCTYPE html>
    <html dir="rtl" lang="ar">
    <head>
      <meta charset="utf-8">
      <title>فاتورة شراء توريد - #${order.referenceNumber || order.orderNumber || order.id}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap');
        body { font-family: 'Cairo', system-ui, -apple-system, sans-serif; padding: 30px; color: #0f172a; line-height: 1.6; background-color: #f8fafc; }
        .invoice-card { max-width: 920px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 20px; padding: 35px; box-shadow: 0 10px 30px rgba(0,0,0,0.06); }
        .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #f1f5f9; padding-bottom: 20px; margin-bottom: 25px; }
        .header-info h1 { font-size: 24px; font-weight: 900; margin: 0; color: #0f172a; letter-spacing: -0.5px; }
        .header-info p { margin: 4px 0 0; font-size: 13px; color: #64748b; font-weight: 700; }
        .meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-bottom: 25px; }
        .meta-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; }
        .meta-label { font-size: 11px; font-weight: 900; color: #64748b; text-transform: uppercase; margin-bottom: 4px; }
        .meta-val { font-size: 13px; font-weight: 800; color: #0f172a; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; margin-bottom: 25px; }
        th { background: #f1f5f9; border: 1px solid #cbd5e1; padding: 10px 8px; text-align: right; font-size: 11px; font-weight: 900; color: #334155; }
        td { border: 1px solid #e2e8f0; padding: 10px 8px; font-size: 12px; }
        .footer-stats { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 14px; padding: 22px; margin-top: 20px; }
        .stat-row { display: flex; justify-content: space-between; align-items: center; padding: 6px 0; font-size: 13px; }
        .stat-label { font-weight: 700; color: #475569; }
        .stat-val { font-weight: 900; color: #0f172a; font-family: monospace; font-size: 14px; }
        .grand-total { border-top: 2px solid #0f172a; margin-top: 12px; padding-top: 14px; }
        .grand-total .stat-label { font-size: 16px; color: #0f172a; font-weight: 900; }
        .grand-total .stat-val { color: #4338ca; font-size: 22px; font-weight: 900; }
        .notes-box { background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px; padding: 14px; margin-top: 20px; font-size: 12px; color: #92400e; }
        .signatures { margin-top: 50px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 30px; font-size: 12px; text-align: center; }
        .sig-line { border-top: 1px dashed #94a3b8; width: 80%; margin: 45px auto 0; }
        @media print {
          body { padding: 0; background: #ffffff; }
          .invoice-card { border: none; box-shadow: none; padding: 0; max-width: 100%; }
        }
      </style>
    </head>
    <body>
      <div class="invoice-card">
        <div class="header">
          <div class="header-info">
            <h1>فاتورة شراء بضائع / إذن استلام مخزني</h1>
            <p>نظام إدارة المخازن والتوريد والمالية الذكي</p>
          </div>
          <div style="text-align: left;">
            <div style="font-weight: 900; font-size: 20px; color: #4338ca;"># ${order.referenceNumber || order.orderNumber || order.id}</div>
            <div style="font-size: 11px; color: #64748b; font-weight: 700; margin-top: 4px;">تاريخ التوريد: ${dateStr}</div>
          </div>
        </div>

        <div class="meta-grid">
          <div class="meta-box">
            <div class="meta-label">بيانات المورد والشريك المالي:</div>
            <div class="meta-val">${supplier?.name || 'مورد عام'}</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 3px;">الهاتف: ${supplier?.phone || '-'}</div>
            ${supplier?.address ? `<div style="font-size: 11px; color: #64748b;">العنوان: ${supplier.address}</div>` : ''}
          </div>
          <div class="meta-box">
            <div class="meta-label">المخزن المستلم والحالة:</div>
            <div class="meta-val">${warehouse?.name || 'المخزن الرئيسي'}</div>
            <div style="font-size: 11px; color: #059669; font-weight: 800; margin-top: 3px;">الحالة: مُعتمدة ومُرحلة للمخازن</div>
          </div>
          <div class="meta-box">
            <div class="meta-label">بروتوكول السداد ومصدر التمويل:</div>
            <div class="meta-val" style="font-size: 12px;">${paymentText}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 35px; text-align: center;">م</th>
              <th>اسم الصنف / المنتج</th>
              <th style="text-align: center;">الكمية المستلمة</th>
              <th style="text-align: center;">بونص</th>
              <th style="text-align: center;">سعر التكلفة</th>
              <th style="text-align: center;">الخصم</th>
              <th style="text-align: center;">المرتجع</th>
              <th style="text-align: left;">الإجمالي الصافي</th>
            </tr>
          </thead>
          <tbody>
            ${itemRowsHTML}
          </tbody>
        </table>

        <div class="footer-stats">
          <div class="stat-row">
            <span class="stat-label">إجمالي قيمة المشتريات (قبل الخصم والمرتجع):</span>
            <span class="stat-val">${grossPurchases.toLocaleString()} ج.م</span>
          </div>

          ${purchaseDiscounts > 0 ? `
            <div class="stat-row" style="color: #059669;">
              <span class="stat-label" style="color: #059669;">إجمالي الخصومات المطبقة على الأصناف:</span>
              <span class="stat-val">- ${purchaseDiscounts.toLocaleString()} ج.م</span>
            </div>
          ` : ''}

          ${totalReturnsDeducted > 0 ? `
            <div class="stat-row" style="color: #e11d48;">
              <span class="stat-label" style="color: #e11d48;">إجمالي قيمة المرتجعات المخصومة من الفاتورة:</span>
              <span class="stat-val">- ${totalReturnsDeducted.toLocaleString()} ج.م</span>
            </div>
          ` : ''}

          <div class="stat-row" style="border-top: 1px dashed #cbd5e1; padding-top: 8px;">
            <span class="stat-label">صافي قيمة الأصناف والمنتجات:</span>
            <span class="stat-val">${netItemsSubtotal.toLocaleString()} ج.م</span>
          </div>

          ${shipping > 0 ? `
            <div class="stat-row">
              <span class="stat-label">مصاريف الشحن والنقل ${shippingNote ? `(${shippingNote})` : ''} - [${shippingPayment}]:</span>
              <span class="stat-val">+ ${shipping.toLocaleString()} ج.م</span>
            </div>
          ` : ''}

          ${otherFees > 0 ? `
            <div class="stat-row" style="color: #d97706;">
              <span class="stat-label" style="color: #d97706;">مصاريف أخرى / إضافية ${otherFeesNote ? `(${otherFeesNote})` : ''}:</span>
              <span class="stat-val">+ ${otherFees.toLocaleString()} ج.م</span>
            </div>
          ` : ''}

          ${unallocatedExpenses > 0 ? `
            <div class="stat-row" style="color: #d97706;">
              <span class="stat-label" style="color: #d97706;">مصاريف إضافية محملة على الفاتورة:</span>
              <span class="stat-val">+ ${unallocatedExpenses.toLocaleString()} ج.م</span>
            </div>
          ` : ''}

          ${unallocatedDiscount > 0 ? `
            <div class="stat-row" style="color: #059669;">
              <span class="stat-label" style="color: #059669;">خصم إضافي شامل على الفاتورة:</span>
              <span class="stat-val">- ${unallocatedDiscount.toLocaleString()} ج.م</span>
            </div>
          ` : ''}

          ${tax > 0 ? `
            <div class="stat-row">
              <span class="stat-label">الضرائب المضافة والرسوم (${order.taxRate || 0}%):</span>
              <span class="stat-val">+ ${tax.toLocaleString()} ج.م</span>
            </div>
          ` : ''}

          <div class="stat-row grand-total">
            <span class="stat-label">الإجمالي الصافي النهائي المستحق للفاتورة:</span>
            <span class="stat-val">${finalGrandTotal.toLocaleString()} ج.م</span>
          </div>
        </div>

        ${order.notes || order.shippingFeesNote || order.otherFeesNote ? `
          <div class="notes-box">
            <strong style="display:block; margin-bottom:4px;">ملاحظات وتفاصيل إضافية:</strong>
            ${order.notes ? `<div>- ${order.notes}</div>` : ''}
            ${order.shippingFeesNote ? `<div>- ملاحظة الشحن والنقل: ${order.shippingFeesNote}</div>` : ''}
            ${order.otherFeesNote ? `<div>- ملاحظة المصاريف الإضافية: ${order.otherFeesNote}</div>` : ''}
          </div>
        ` : ''}

        <div class="signatures">
          <div>
            <div style="font-weight: 800; color: #334155;">توقيع مأمور الاستلام (المخازن)</div>
            <div class="sig-line"></div>
          </div>
          <div>
            <div style="font-weight: 800; color: #334155;">توقيع المحاسب / المراجع</div>
            <div class="sig-line"></div>
          </div>
          <div>
            <div style="font-weight: 800; color: #334155;">اعتماد المدير المالي / المالك</div>
            <div class="sig-line"></div>
          </div>
        </div>

        <div style="margin-top: 40px; text-align: center; color: #94a3b8; font-size: 10px; font-weight: bold; border-top: 1px solid #f1f5f9; padding-top: 15px;">
          تم استخراج هذه الفاتورة الشاملة آلياً بواسطة نظام إدارة المشتريات والمخازن الذكي بتاريخ ${dateStr}
        </div>
      </div>
    </body>
    </html>
  `;
};

export const getVirtualOrderHandovers = (orders: any[] = [], settings?: any, treasury?: any): any[] => {
  if (!Array.isArray(orders) || orders.length === 0) return [];
  
  const existingHandovers = Array.isArray(settings?.cashHandovers) ? settings.cashHandovers : [];
  const virtualHandovers: any[] = [];

  const isBankOrTreasuryAccount = (name: string): boolean => {
    if (!name) return false;
    const norm = name.toLowerCase().trim();

    if (treasury?.accounts && Array.isArray(treasury.accounts)) {
      const found = treasury.accounts.find((a: any) => {
        const aNorm = (a.name || '').toLowerCase().trim();
        return (a.id === name || aNorm === norm || (aNorm && norm.includes(aNorm)) || (aNorm && aNorm.includes(norm))) && a.type !== 'custody';
      });
      if (found) return true;
    }

    const bankKeywords = [
      'بنك', 'bank', 'cib', 'qnb', 'hsbc', 'faisal', 'فيصل', 'الاهلي', 'الأهلي', 'مصر',
      'القاهرة', 'القاهره', 'الاسكندرية', 'الإسكندرية', 'البركة', 'بركة', 'ابوظبي', 'أبوظبي',
      'الراجحي', 'راجحي', 'خزنة', 'خزينة', 'خزينه', 'المحفظة', 'محفظة', 'فودافون كاش',
      'فودافون', 'اورنج', 'أورنج', 'اتصالات', 'وي كاش', 'we cash', 'انستا باي', 'انستاباي',
      'instapay', 'حساب بنكي', 'الخزينة العامة', 'الخزينة', 'درج', 'كاشير'
    ];
    return bankKeywords.some(kw => norm.includes(kw));
  };

  orders.forEach((o: any) => {
    // Merchant-owned sales settle in the merchant account and cannot create
    // partner/store custody entries.
    if (isMerchantOrder(o)) return;
    const advance = Number(o.advancePayment) || 0;
    const isPosOrder = o.channel === 'pos' || o.shippingCompany === 'كاشير - بيع مباشر' || (typeof o.shippingCompany === 'string' && o.shippingCompany.includes('كاشير'));
    const isCollectedPos = isPosOrder && ['تم_التحصيل', 'مدفوعة', 'تم_توصيلها', 'تم_التوصيل'].includes(o.status);

    if (advance > 0 || isCollectedPos) {
      if (o.advancePaymentTreasuryId || (o.cashHolderId && (o.cashHolderId === 'wallet' || o.cashHolderId.startsWith('treas_')))) {
        return;
      }

      const holderLabel = getAdvancePaymentCustodyName(o, settings, treasury);
      if (!holderLabel || holderLabel === "---" || holderLabel.startsWith('🏦') || holderLabel.includes("أودعت في المحفظة العامة") || holderLabel.includes('خزينة') || holderLabel.includes('بنك')) return;

      let recipientName = "";
      if (holderLabel.includes(': ')) {
        const parts = holderLabel.split(': ')[1].split(' (');
        recipientName = parts[0].trim();
      } else if (holderLabel.includes('المدير')) {
        recipientName = "المدير";
      } else {
        recipientName = holderLabel.replace(/^(🤝 عهدة شريك:|👤 عهدة موظف:|👤 عهدة:|🏦 خزينة \/ بنك:)/g, '').trim();
      }

      if (!recipientName || isBankOrTreasuryAccount(recipientName)) return;

      const orderNumStr = String(o.orderNumber || o.id || '').trim();

      // Check by stable source (order id first, order number as legacy fallback)
      // rather than matching arbitrary text fragments in the notes.
      const existsInHandovers = hasMatchingCustodySource(existingHandovers, {
        orderId: o.id,
        orderNumber: orderNumStr,
        kind: advance > 0 ? 'advance' : 'pos_collection'
      });

      if (!existsInHandovers) {
        const amountToReport = advance > 0 ? advance : ((Number(o.productPrice) || 0) + (Number(o.shippingFee) || 0) + (Number(o.tax) || 0) - (Number(o.discount) || 0));
        
        let toId = o.advancePaymentPartnerId ? `part_${o.advancePaymentPartnerId}` :
                   o.advancePaymentEmployeeId ? `emp_${o.advancePaymentEmployeeId}` :
                   o.advancePaymentTreasuryId ? `treas_${o.advancePaymentTreasuryId}` :
                   o.cashHolderId || `custody_${recipientName}`;

        virtualHandovers.push({
          id: getVirtualCustodyEntryId(o.id, orderNumStr),
          fromUserId: 'customer',
          fromUserName: o.customerName || 'العميل',
          toUserId: toId,
          toUserName: recipientName,
          amount: amountToReport,
          date: o.date || o.createdAt || new Date().toISOString(),
          notes: advance > 0 ? `عربون / دفع مقدم للطلب #${orderNumStr}` : `مبيعات كاشير - طلب #${orderNumStr}`,
          status: 'completed',
          isVirtual: true,
          orderId: o.id,
          orderNumber: orderNumStr
        });
      }
    }
  });

  return virtualHandovers;
};

/**
 * Returns true when an order was imported from or settled/linked via the Bosta Excel Sheet
 * reconciliation workspace. Such orders are locked from deletion on the store owner's Orders page
 * and must be unlinked/deleted strictly from the Bosta Sheet Reconciliation screen.
 */
export const isSheetReconciledOrder = (order: Order | null | undefined): boolean => {
  if (!order) return false;
  if (order.platform === 'bosta_sheet_import') return true;
  if (order.codPayoutBatchId || order.codPayoutSheetRef || order.codPayoutSettledAt) return true;
  if (order.codPayoutNetReceived !== undefined && order.codPayoutNetReceived !== null) return true;
  const notes = `${order.internalNotes || ''} ${order.notes || ''}`;
  if (
    notes.includes('تسوية الشحن (') ||
    notes.includes('شحن بوسطة الفعلي:') ||
    notes.includes('تم التنزيل من شيت بوسطة')
  ) {
    return true;
  }
  return false;
};

/**
 * Strips confidential reconciliation text (shipping profit spread, actual carrier cost, and
 * internal sheet markers) from order notes before rendering in store-facing views.
 * Leaves customer & operational notes untouched.
 */
export const stripConfidentialSheetDetailsFromNote = (text?: string | null): string => {
  if (!text || typeof text !== 'string') return '';
  const isConfidentialSegment = (seg: string): boolean => {
    const s = seg.trim();
    if (!s) return true;
    return (
      /تسوية\s*الشحن\s*[:(]/.test(s) ||
      /شحن\s*بوسطة\s*الفعلي/.test(s) ||
      /فرق\s*التسوية/.test(s) ||
      /فرق\s*الشحن/.test(s) ||
      /تكلفة\s*بوسطة\s*[\d.,]+/.test(s) ||
      /تم\s*التنزيل\s*من\s*شيت/.test(s) ||
      /شيت\s*(?:بوسطة|التسوية)/.test(s) ||
      /تبع\s*الشيت/.test(s) ||
      (/بوليصة:\s*[A-Za-z0-9_-]+/.test(s) && /تحصيل\s*COD/.test(s)) ||
      /^شحن\s*العميل:\s*[\d.,]+/.test(s)
    );
  };

  const cleanedLines = text
    .split(/\r?\n/)
    .map(line => {
      const parts = line
        .split(/\s*\|\s*/)
        .map(p => p.trim())
        .filter(p => p && !isConfidentialSegment(p));
      return parts.join(' | ').trim();
    })
    .filter(Boolean);

  return cleanedLines.join('\n').trim();
};

export type OrderWalletSlot =
  | 'shipping_fee'
  | 'shipping_overage'
  | 'insurance_fee'
  | 'vat_fee'
  | 'inspection_fee'
  | 'collection_deposit'
  | 'cod_fee'
  | 'return_fee'
  | 'flexship_company_fee'
  | 'flexship_fee';

export const extractOrderNumberFromWalletTx = (tx?: {
  orderNumber?: string;
  note?: string;
} | null): string => {
  if (!tx) return '';
  const direct = String(tx.orderNumber || '').trim();
  if (direct) return direct.toUpperCase();
  const note = String(tx.note || '');
  const match = note.match(/#([^\s()\[\]]+)/);
  return match && match[1] ? match[1].trim().toUpperCase() : '';
};

export const isOrderReversalWalletTx = (tx?: {
  id?: string;
  note?: string;
} | null): boolean => {
  if (!tx) return false;
  const id = String(tx.id || '');
  const note = String(tx.note || '');
  return id.startsWith('revert_') || note.includes('عكس') || note.includes('إعادة');
};

export const getOrderWalletSlot = (tx?: {
  id?: string;
  note?: string;
  orderNumber?: string;
  orderId?: string;
  category?: string;
} | null): { slot: OrderWalletSlot; orderNumberKey: string; compositeKey: string } | null => {
  if (!tx || !tx.id) return null;
  const id = String(tx.id);
  if (id.startsWith('revert_') || isOrderReversalWalletTx(tx)) return null;

  let slot: OrderWalletSlot | null = null;
  if (id.startsWith('ship_diff_')) slot = 'shipping_overage';
  else if (id.startsWith('ship_')) slot = 'shipping_fee';
  else if (id.startsWith('insure_')) slot = 'insurance_fee';
  else if (id.startsWith('vat_')) slot = 'vat_fee';
  else if (id.startsWith('insp_expense_')) slot = 'inspection_fee';
  else if (id.startsWith('collect_heal_') || id.startsWith('collect_')) slot = 'collection_deposit';
  else if (id.startsWith('cod_')) slot = 'cod_fee';
  else if (id.startsWith('return_')) slot = 'return_fee';
  else if (id.startsWith('flexship_company_')) slot = 'flexship_company_fee';
  else if (id.startsWith('flexship_')) slot = 'flexship_fee';

  if (!slot) return null;
  const orderNumberKey = extractOrderNumberFromWalletTx(tx);
  if (!orderNumberKey) return null;
  return {
    slot,
    orderNumberKey,
    compositeKey: `${slot}::${orderNumberKey}`
  };
};

export interface ExpectedOrderWalletBreakdown {
  isEligible: boolean;
  isSheetAllInclusive: boolean;
  isPrepaidPoints: boolean;
  isDispatched: boolean;
  isCollected: boolean;
  isReturned: boolean;
  expectedCod: number;
  shippingFee: number;
  insuranceFee: number;
  vatFee: number;
  inspectionFee: number;
  codFee: number;
  returnFee: number;
  shippingOverage: number;
  flexShipDeposit: number;
  flexShipCompanyFee: number;
  totalCarrierFees: number;
  expectedNet: number;
}

export const getExpectedOrderWalletBreakdown = (
  order: Order,
  settings?: Settings
): ExpectedOrderWalletBreakdown => {
  const empty: ExpectedOrderWalletBreakdown = {
    isEligible: false,
    isSheetAllInclusive: false,
    isPrepaidPoints: false,
    isDispatched: false,
    isCollected: false,
    isReturned: false,
    expectedCod: 0,
    shippingFee: 0,
    insuranceFee: 0,
    vatFee: 0,
    inspectionFee: 0,
    codFee: 0,
    returnFee: 0,
    shippingOverage: 0,
    flexShipDeposit: 0,
    flexShipCompanyFee: 0,
    totalCarrierFees: 0,
    expectedNet: 0,
  };
  if (!order || !settings || isPosOrDirectOrder(order) || isMerchantOrder(order)) {
    return empty;
  }

  const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  const isSheetAllInclusive = isAllInclusiveSheetOrder(order);
  const isPrepaidPoints =
    (order.shippingBillingMode === 'shipping_points' || order.payWithBostaPoints === true) &&
    !order.shippingPointsRefundedAt;

  const dispatchedStatuses = [
    'تم_الارسال',
    'قيد_الشحن',
    'تم_توصيلها',
    'تم_التوصيل',
    'تم_التحصيل',
    'تم_الاستبدال',
    'مرتجع',
    'فشل_التوصيل',
    'مرتجع_جزئي',
    'مرتجع_بعد_الاستلام',
    'تمت_الاعادة_لشركة_الشحن',
    'مدفوعة',
  ];
  const hasWaybill = hasRealCarrierWaybill(order);
  const isCancelledWithLoss = order.status === 'ملغي' ? isCancelledOrderWithShippingLoss(order) : false;
  const isDispatched =
    order.status === 'ملغي'
      ? isCancelledWithLoss
      : Boolean(
          order.shippingAndInsuranceDeducted ||
          order.collectionProcessed ||
          hasWaybill ||
          dispatchedStatuses.includes(String(order.status || ''))
        );
  const isCollected = Boolean(
    order.status !== 'ملغي' && (
      order.collectionProcessed ||
      order.status === 'تم_التحصيل' ||
      order.status === 'تم_الاستبدال'
    )
  );
  const isReturned = Boolean(
    ['مرتجع', 'فشل_التوصيل'].includes(order.status) ||
    isCancelledWithLoss
  );
  const shouldSettlePostpaidCarrierFees = Boolean(
    !isPrepaidPoints && (
      (isSheetAllInclusive && isDispatched) ||
      isCollected ||
      isReturned ||
      (isDispatched && order.status === ('مدفوعة' as any))
    )
  );

  const expectedCod = isCollected ? r2(getOrderCollectionAmount(order, settings, 'cod')) : 0;

  if (isSheetAllInclusive) {
    const shippingFee = isDispatched && !isPrepaidPoints ? r2(getBostaSheetActualCarrierFee(order)) : 0;
    return {
      isEligible: true,
      isSheetAllInclusive: true,
      isPrepaidPoints,
      isDispatched,
      isCollected,
      isReturned,
      expectedCod,
      shippingFee,
      insuranceFee: 0,
      vatFee: 0,
      inspectionFee: 0,
      codFee: 0,
      returnFee: 0,
      shippingOverage: 0,
      flexShipDeposit: 0,
      flexShipCompanyFee: 0,
      totalCarrierFees: shippingFee,
      expectedNet: r2(expectedCod - shippingFee),
    };
  }

  let shippingFee = 0;
  let insuranceFee = 0;
  let vatFee = 0;
  let inspectionFee = 0;
  let codFee = 0;
  let returnFee = 0;
  let shippingOverage = 0;
  let flexShipDeposit = 0;
  let flexShipCompanyFee = 0;

  if (shouldSettlePostpaidCarrierFees) {
    const manualShippingFee =
      order.isManualShippingOverride && order.shippingFee !== undefined
        ? Number(order.shippingFee)
        : null;
    shippingFee = r2(
      manualShippingFee !== null
        ? Math.max(0, manualShippingFee)
        : getStandardShippingFee(order, settings)
    );

    const insuranceRate = getEffectiveInsuranceRate(order, settings);
    if ((order.isInsured ?? true) && insuranceRate > 0) {
      insuranceFee = r2(calculateInsuranceFee(order, insuranceRate, settings));
    }

    vatFee = r2(calculateBostaVat(order, insuranceFee, settings));

    const allowInspection =
      (order.includeInspectionFee ?? order.platform !== 'bosta_sheet_import') &&
      order.allowOpenShipment !== false;
    if (allowInspection) {
      inspectionFee = r2(getEffectiveInspectionFee(order, settings));
    }

    if (isCollected && order.status !== ('مدفوعة' as any)) {
      codFee = r2(calculateCodFee(order, settings));
    }

    if (isReturned) {
      const { applyReturnFee, returnFeeAmount } = getEffectiveReturnShippingFee(order, settings);
      if (applyReturnFee && returnFeeAmount > 0) {
        returnFee = r2(returnFeeAmount);
      }
    }
  } else if (isCollected && isPrepaidPoints) {
    shippingOverage = r2(Math.max(0, Number(order.shippingOverageDeducted || 0)));
  }

  if ((isReturned || order.flexShipTransactionAdded) && order.flexShipFeePaidByCustomer) {
    const flexConfig = getEffectiveFlexShipConfig(order, settings);
    const feeVal = Number(order.flexShipFee ?? flexConfig.flexShipFee) || 0;
    const compVal = Number(order.flexShipCompanyFee ?? flexConfig.flexShipCompanyFee) || 0;
    if (feeVal > 0) {
      flexShipDeposit = r2(feeVal);
      if (compVal > 0) {
        flexShipCompanyFee = r2(compVal);
      }
    }
  }

  const totalCarrierFees = r2(
    shippingFee +
    insuranceFee +
    vatFee +
    inspectionFee +
    codFee +
    returnFee +
    shippingOverage +
    flexShipCompanyFee
  );
  const expectedNet = r2(expectedCod + flexShipDeposit - totalCarrierFees);

  return {
    isEligible: true,
    isSheetAllInclusive: false,
    isPrepaidPoints,
    isDispatched,
    isCollected,
    isReturned,
    expectedCod,
    shippingFee,
    insuranceFee,
    vatFee,
    inspectionFee,
    codFee,
    returnFee,
    shippingOverage,
    flexShipDeposit,
    flexShipCompanyFee,
    totalCarrierFees,
    expectedNet,
  };
};

export const reconcileOrderWalletState = (
  wallet: Wallet,
  order: Order,
  settings?: Settings
): { wallet: Wallet; changed: boolean; removedIds: string[] } => {
  if (!wallet || !order || !settings) {
    return { wallet, changed: false, removedIds: [] };
  }
  const breakdown = getExpectedOrderWalletBreakdown(order, settings);
  if (!breakdown.isEligible) {
    return { wallet, changed: false, removedIds: [] };
  }

  const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  const currentTxs = wallet.transactions || [];
  const orderNumUpper = String(order.orderNumber || '').trim().toUpperCase();

  const matchesOrder = (t: any): boolean => {
    if (!t) return false;
    if (t.orderId && String(t.orderId) === String(order.id)) return true;
    const txNum = extractOrderNumberFromWalletTx(t);
    return Boolean(orderNumUpper && txNum && txNum === orderNumUpper);
  };

  const isAutomatedOrderSlotOrReversal = (t: any): boolean => {
    if (!t) return false;
    if (isOrderReversalWalletTx(t)) return true;
    return getOrderWalletSlot(t) !== null;
  };

  const orderAutoTxs: any[] = [];
  const remainingTxs: any[] = [];
  const slotDateMap = new Map<string, string>();

  for (const tx of currentTxs) {
    if (matchesOrder(tx) && isAutomatedOrderSlotOrReversal(tx)) {
      orderAutoTxs.push(tx);
      const slotInfo = getOrderWalletSlot(tx);
      if (slotInfo && tx.date && !slotDateMap.has(slotInfo.slot)) {
        slotDateMap.set(slotInfo.slot, tx.date);
      }
    } else {
      remainingTxs.push(tx);
    }
  }

  const fallbackDate = order.updatedAt || order.createdAt || new Date().toISOString();
  const desiredTxs: any[] = [];

  if (breakdown.expectedCod > 0) {
    desiredTxs.push({
      id: `collect_${order.id}`,
      type: 'إيداع',
      amount: breakdown.expectedCod,
      date: slotDateMap.get('collection_deposit') || fallbackDate,
      note:
        Number(order.advancePayment) > 0
          ? `رصيد من الدفع عند الاستلام أوردر #${order.orderNumber} (بعد خصم عربون ${Number(order.advancePayment)} ج.م)`
          : `رصيد من الدفع عند الاستلام أوردر #${order.orderNumber}`,
      category: 'collection',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.flexShipDeposit > 0) {
    desiredTxs.push({
      id: `flexship_${order.id}`,
      type: 'إيداع',
      amount: breakdown.flexShipDeposit,
      date: slotDateMap.get('flexship_fee') || fallbackDate,
      note: `تحصيل رسوم خدمة فليكس شيب أوردر #${order.orderNumber}`,
      category: 'collection',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.shippingFee > 0) {
    desiredTxs.push({
      id: `ship_${order.id}`,
      type: 'سحب',
      amount: breakdown.shippingFee,
      date: slotDateMap.get('shipping_fee') || fallbackDate,
      note: breakdown.isSheetAllInclusive
        ? `مصاريف شحن أوردر #${order.orderNumber} (شامل الضريبة والرسوم)`
        : `مصاريف شحن أوردر #${order.orderNumber}`,
      category: 'shipping',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.insuranceFee > 0) {
    desiredTxs.push({
      id: `insure_${order.id}`,
      type: 'سحب',
      amount: breakdown.insuranceFee,
      date: slotDateMap.get('insurance_fee') || fallbackDate,
      note: `خصم رسوم تأمين أوردر #${order.orderNumber}`,
      category: 'insurance',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.vatFee > 0) {
    desiredTxs.push({
      id: `vat_${order.id}`,
      type: 'سحب',
      amount: breakdown.vatFee,
      date: slotDateMap.get('vat_fee') || fallbackDate,
      note: `خصم ضريبة القيمة المضافة لطلب شحن أوردر #${order.orderNumber}`,
      category: 'vat',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.inspectionFee > 0) {
    desiredTxs.push({
      id: `insp_expense_${order.id}`,
      type: 'سحب',
      amount: breakdown.inspectionFee,
      date: slotDateMap.get('inspection_fee') || fallbackDate,
      note: `خصم رسوم معاينة أوردر #${order.orderNumber}`,
      category: 'inspection',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.codFee > 0) {
    desiredTxs.push({
      id: `cod_${order.id}`,
      type: 'سحب',
      amount: breakdown.codFee,
      date: slotDateMap.get('cod_fee') || fallbackDate,
      note: `خصم رسوم COD أوردر #${order.orderNumber}`,
      category: 'cod',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.returnFee > 0) {
    desiredTxs.push({
      id: `return_${order.id}`,
      type: 'سحب',
      amount: breakdown.returnFee,
      date: slotDateMap.get('return_fee') || fallbackDate,
      note: `خصم مصاريف مرتجع أوردر #${order.orderNumber}`,
      category: 'return',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.shippingOverage > 0) {
    desiredTxs.push({
      id: `ship_diff_${order.id}`,
      type: 'سحب',
      amount: breakdown.shippingOverage,
      date: slotDateMap.get('shipping_overage') || fallbackDate,
      note: `خصم فرق وزن/حجم شركة الشحن عن الشحن المقدم أوردر #${order.orderNumber}`,
      category: 'shipping',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  if (breakdown.flexShipCompanyFee > 0) {
    desiredTxs.push({
      id: `flexship_company_${order.id}`,
      type: 'سحب',
      amount: breakdown.flexShipCompanyFee,
      date: slotDateMap.get('flexship_company_fee') || fallbackDate,
      note: `خصم حصة شركة الشحن من خدمة فليكس شيب أوردر #${order.orderNumber}`,
      category: 'expense_other',
      status: 'completed',
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  const calcNet = (list: any[]) =>
    r2(
      list.reduce((sum, tx) => {
        if (tx.status === 'cancelled') return sum;
        const amt = Number(tx.amount) || 0;
        return sum + (tx.type === 'إيداع' ? amt : tx.type === 'سحب' ? -amt : 0);
      }, 0)
    );

  const oldNet = calcNet(orderAutoTxs);
  const newNet = calcNet(desiredTxs);
  const hasReversalsInOld = orderAutoTxs.some(tx => isOrderReversalWalletTx(tx));
  const sameShape =
    !hasReversalsInOld &&
    orderAutoTxs.length === desiredTxs.length &&
    desiredTxs.every(d =>
      orderAutoTxs.some(
        o => o.id === d.id && o.type === d.type && Math.abs(Number(o.amount) - Number(d.amount)) <= 0.01
      )
    );

  if (sameShape) {
    return { wallet, changed: false, removedIds: [] };
  }

  const desiredIds = new Set(desiredTxs.map(t => t.id));
  const removedIds = orderAutoTxs
    .map(t => String(t.id || ''))
    .filter(id => Boolean(id) && !desiredIds.has(id));

  const nextTransactions = [...desiredTxs, ...remainingTxs];
  const nextBalance = r2((Number(wallet.balance) || 0) + (newNet - oldNet));

  return {
    wallet: {
      ...wallet,
      balance: nextBalance,
      transactions: nextTransactions,
    },
    changed: true,
    removedIds,
  };
};
