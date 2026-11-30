import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Order, OrderItem, Settings, User, CustomerProfile, Store, OrderStatus, MaintenanceRequest, AdvancePaymentHistoryLog } from '../types';
import { OrderForm, NewOrderState } from './OrderForm';
import { INITIAL_SETTINGS } from '../constants';
import { getLatestProductCost, calculateInsuranceFee, getStandardShippingFee, calculateCodFee } from '../utils/financials';
import { OrderPreConfirmationModal } from './OrderPreConfirmationModal';
import { OrderConfirmationSummary } from './OrderConfirmationSummary';
import { triggerWebhooks } from '../utils/webhook';
import { triggerCelebration } from '../utils/celebration';
import { whatsappService } from '../utils/whatsappService';
import { deductOrderStock } from '../utils/inventoryManager';
import { normalizePhone } from '../utils/phoneUtils';
import { cfFetch } from '../services/cloudflareClient';
import { showOrderWebNotification, isPendingOrderStatus } from '../utils/webNotification';
import { buildOrderPlanSnapshot } from '../utils/merchantSubscriptions';
import { ensureOrderMerchantSettlements } from '../utils/merchantAccounting';
import {
    applyShippingPointsDeltaToSettings,
    calculateOrderShippingPointsCost,
    getShippingPointsBalance,
    isShippingPointsPaidOrder
} from '../utils/shippingPointsWallet';
import { inAppToast } from '../utils/inAppAlert';

interface CreateOrderPageProps {
    orders: Order[];
    setOrders: React.Dispatch<React.SetStateAction<Order[]>>;
    settings: Settings;
    setSettings: React.Dispatch<React.SetStateAction<Settings>>;
    customers: CustomerProfile[];
    setCustomers: React.Dispatch<React.SetStateAction<CustomerProfile[]>>;
    activeStore?: Store;
    treasury?: any;
    setTreasury?: React.Dispatch<React.SetStateAction<any>>;
    currentUser: User | null;
    allStoresData?: Record<string, any>;
    forceSync?: (customStoreData?: any, customUsers?: any) => Promise<void>;
}

const CreateOrderPage: React.FC<CreateOrderPageProps> = ({ 
    orders, 
    setOrders, 
    settings, 
    setSettings,
    customers, 
    setCustomers,
    activeStore, 
    treasury,
    setTreasury,
    currentUser,
    allStoresData,
    forceSync
}) => {
    const navigate = useNavigate();
    const location = useLocation();

    const [orderToConfirm, setOrderToConfirm] = useState<Omit<Order, 'id'> | null>(null);
    const [showSummaryModal, setShowSummaryModal] = useState<Order | null>(null);
    const confirmingOrderRef = useRef(false);

    const [newOrder, setNewOrder] = useState<NewOrderState>({
        customerName: '',
        customerPhone: '',
        customerAddress: '',
        buildingNumber: '',
        floorNumber: '',
        apartmentNumber: '',
        items: [],
        shippingCompany: '',
        governorate: '',
        city: '',
        customerPhone2: '',
        shippingFee: 0,
        discount: 0,
        merchantBrandName: activeStore?.name || settings?.storeName || 'عبده ميديا برايم',
        subSenderName: activeStore?.name || settings?.storeName || 'عبده ميديا برايم',
        shippingNotes: '',
        deliveryNotes: '',
        paymentStatus: 'بانتظار الدفع',
        status: 'جاري_المراجعة' as OrderStatus,
        preparationStatus: 'بانتظار التجهيز',
        date: new Date().toISOString(),
        orderType: 'standard',
        shipmentType: 'delivery',
        warehouseId: settings?.warehouses?.find((w: any) => w.isDefault)?.id || settings?.warehouses?.[0]?.id || '',
        includeInspectionFee: settings?.enableInspection ?? true,
        allowOpenShipment: settings?.enableInspection ?? true,
        isInsured: true,
        vatOnStandardShipping: false,
        source: 'manual',
    });

    if (!settings) return null;

    useEffect(() => {
        const state = location.state as { exchangeData?: any };
        if (state?.exchangeData) {
            setNewOrder(prev => ({
                ...prev,
                ...state.exchangeData
            }));
        }
    }, [location.state]);

    const getNextOrderNumber = () => {
        const nums = orders
            .map(o => {
                const match = o.orderNumber.match(/\d+/);
                return match ? parseInt(match[0]) : null;
            })
            .filter((n): n is number => n !== null);
        return nums.length > 0 ? Math.max(...nums) + 1 : 1;
    };

    const handleAddOrder = (e: React.FormEvent) => {
        e.preventDefault();
        const orderData = newOrder;
        
        const isExchangeCustom = orderData.shipmentType === 'exchange' && orderData.useProductsForShipment === false;
        const isReturn = orderData.shipmentType === 'return';
        const isCashCollection = orderData.shipmentType === 'cash_collection';
        const isMaintenance = orderData.orderType === 'maintenance' || orderData.shipmentType?.startsWith('maintenance_');
        
        let items: any[] = [];
        if (isExchangeCustom) {
            items = [{
                productId: 'custom-shipment',
                name: orderData.shipmentDescription || 'شحنة تبديل مرسلة',
                quantity: orderData.shipmentQuantity || 1,
                price: orderData.customShipmentPrice || 0,
                cost: 0,
                weight: 1,
                thumbnail: ''
            }];
        } else if (isReturn) {
            if (orderData.useProductsForReturn && orderData.returnProductId) {
                const prod = settings?.products?.find((p: any) => p.id === orderData.returnProductId);
                const variant = prod && orderData.returnVariantId
                    ? prod.variants?.find((v: any) => v.id === orderData.returnVariantId)
                    : null;
                items = [{
                    productId: orderData.returnProductId,
                    variantId: orderData.returnVariantId || undefined,
                    name: orderData.returnDescription || prod?.name || 'طلب إرجاع شحنة',
                    quantity: orderData.returnQuantity || 1,
                    price: 0,
                    cost: Number(variant?.costPrice || prod?.costPrice || 0),
                    weight: Number(prod?.weight || 1),
                    thumbnail: prod?.thumbnail || orderData.returnImage || ''
                }];
            } else {
                items = [{
                    productId: 'return-shipment',
                    name: orderData.returnDescription || 'طلب إرجاع شحنة',
                    quantity: orderData.returnQuantity || 1,
                    price: 0,
                    cost: 0,
                    weight: 1,
                    thumbnail: orderData.returnImage || ''
                }];
            }
        } else if (isCashCollection) {
            items = [{
                productId: 'cash-collection',
                name: 'طلب تحصيل نقدي',
                quantity: 1,
                price: orderData.customShipmentPrice || 0,
                cost: 0,
                weight: 1,
                thumbnail: ''
            }];
        } else if (isMaintenance) {
            items = [{
                productId: 'maintenance-item',
                name: orderData.maintenanceItemDescription || 'منتج صيانة',
                quantity: 1,
                price: orderData.maintenanceCost || 0,
                cost: 0,
                weight: 1,
                thumbnail: ''
            }];
        } else {
            items = Array.isArray(orderData.items) ? orderData.items : (orderData.items && typeof orderData.items === 'object' ? Object.values(orderData.items) : []);
        }
        
        if (items.length === 0) {
            alert("يجب إضافة منتج واحد على الأقل.");
            return;
        }
        
        const finalNotes = orderData.notes || '';

        const totalProductPrice = items.reduce((sum, item) => sum + (item.price || 0) * (item.quantity || 1), 0);
        const totalProductCost = items.reduce((sum, item) => sum + (item.cost || 0) * (item.quantity || 1), 0);
        const totalWeight = items.reduce((sum, item) => sum + (item.weight || 0) * (item.quantity || 1), 0);
        const productNames = items.map(item => item.name).join(', ');

        const totalBeforeAdvance = totalProductPrice + (orderData.shippingFee || 0) - (orderData.discount || 0);
        if ((orderData.advancePayment || 0) > totalBeforeAdvance) {
            alert("عفواً، لا يمكن أن يكون مبلغ العربون أكبر من إجمالي الطلب.");
            return;
        }

        const orderToAdd: Omit<Order, 'id'> = {
            ...(orderData as any),
            items,
            customerAddress: orderData.customerAddress,
            buildingNumber: orderData.buildingNumber,
            floorNumber: orderData.floorNumber,
            apartmentNumber: orderData.apartmentNumber,
            notes: finalNotes,
            orderNumber: orderData.orderNumber || `${getNextOrderNumber()}`,
            productPrice: totalProductPrice,
            productCost: totalProductCost,
            weight: totalWeight,
            productName: productNames,
            storeId: activeStore?.id || '',
            createdBy: currentUser?.fullName || 'النظام'
        };

        const creditAmount = orderData.creditAmount || 0;
        if (orderData.orderType === 'exchange' && creditAmount > 0) {
            const newTotal = (orderToAdd.productPrice + orderToAdd.shippingFee) - (orderToAdd.discount || 0);
            const finalAmount = newTotal - creditAmount;
            
            (orderToAdd as any).totalAmountOverride = finalAmount;
            
            if (finalAmount <= 0) {
                orderToAdd.paymentStatus = 'مدفوع';
            } else {
                orderToAdd.paymentStatus = 'بانتظار الدفع';
            }
            
            const exchangedItemNames = (orderData.exchangedItems || [])
                .filter((item: any) => item && item.selected)
                .map((item: any) => `${item.name} (كمية: ${item.quantity})`)
                .join('، ');
            const exchangeDetail = exchangedItemNames ? ` [المرتجع: ${exchangedItemNames}]` : '';
            orderToAdd.notes = `طلب استبدال للطلب #${orderData.originalOrderId}${exchangeDetail}. تم تطبيق رصيد بقيمة ${(creditAmount ?? 0).toLocaleString()} ج.م.\n${orderToAdd.notes || ''}`.trim();
            
            // Persist exchange details in database fields
            (orderToAdd as any).creditAmount = creditAmount;
            (orderToAdd as any).originalOrderItems = orderData.originalOrderItems || [];
            (orderToAdd as any).exchangedItems = orderData.exchangedItems || [];
        }

        setOrderToConfirm(orderToAdd);
    };

    const handleConfirmAddOrder = async () => {
        if (!orderToConfirm || confirmingOrderRef.current) return;
        confirmingOrderRef.current = true;
        const orderToAdd = orderToConfirm;
        
        // Calculate exact customer billing/collection amount to save in totalPrice
        const compFees = settings?.companySpecificFees?.[orderToAdd.shippingCompany];
        const inspectionFee = (orderToAdd.includeInspectionFee !== false && orderToAdd.allowOpenShipment !== false) ? (compFees?.useCustomFees ? compFees.inspectionFee : settings.inspectionFee) : 0;
        const insuranceRate = orderToAdd.isInsured ? (compFees?.useCustomFees ? compFees.insuranceFeePercent : settings.insuranceFeePercent) : 0;
        const insuranceFee = calculateInsuranceFee(orderToAdd as Order, insuranceRate, settings);
        const safeAdvance = Number((orderToAdd as any).advancePayment) || 0;
        
        const useCustom = compFees?.useCustomFees ?? false;
        const isCompanyBosta = orderToAdd.shippingCompany ? (orderToAdd.shippingCompany.toLowerCase().includes('bosta') || orderToAdd.shippingCompany.includes('بوسطة') || orderToAdd.shippingCompany.includes('بوسطه')) : false;
        const defaultVatRate = isCompanyBosta ? 0.14 : 0;
        const vatRate = useCustom ? (compFees?.shippingVatRate ?? defaultVatRate) : (settings.shippingVatRate ?? defaultVatRate);
        const vatBasis = useCustom ? (compFees?.vatBasis || 'shipping_only') : (settings?.vatBasis || 'shipping_only');
        const hasVat = useCustom ? (compFees?.enableVat !== false) : true;
        const insuranceValueForVat = (vatBasis === 'shipping_and_insurance' || vatBasis === 'shipping_insurance_and_cod') ? insuranceFee : 0;
        const codFee = calculateCodFee(orderToAdd as Order, settings);
        const codValueForVat = vatBasis === 'shipping_insurance_and_cod' ? codFee : 0;
        const useStandard = orderToAdd.vatOnStandardShipping === true;
        const standardShippingFee = useStandard ? getStandardShippingFee(orderToAdd as Order, settings) : (orderToAdd.shippingFee || 0);
        const taxableBase = standardShippingFee + inspectionFee + insuranceValueForVat + codValueForVat;
        const vatValue = hasVat ? (Math.round(taxableBase * vatRate * 100) / 100) : 0;
        
  const isMaintenance = orderToAdd.orderType === 'maintenance';
        const basePrice = isMaintenance ? (Number((orderToAdd as any).maintenanceCost) || 0) : (orderToAdd.productPrice - (orderToAdd.discount || 0));
        const baseTotal = basePrice + orderToAdd.shippingFee - safeAdvance + inspectionFee + insuranceFee + vatValue;
        const returnCash = (orderToAdd.returnCashToCustomer && orderToAdd.cashToReturnAmount) ? Number(orderToAdd.cashToReturnAmount) : 0;
        const finalCollectedTotal = orderToAdd.totalAmountOverride !== undefined && orderToAdd.totalAmountOverride !== null
            ? Math.max(0, Math.round(Number(orderToAdd.totalAmountOverride)))
            : baseTotal;

        const id = `order-${Date.now()}`;
        
        // --- Helper for Unifying Names ---
        const normalizeName = (name: string) => {
          if (!name) return name;
          let normalized = name.trim().replace(/\s+/g, ' ');
          normalized = normalized.replace(/\s*\((شريك|موظف|المدير|شريكه|partner|employee|admin)\)/gi, '');
          normalized = normalized.replace(/\s+(شريك|موظف|المدير|شريكه|partner|employee|admin)$/gi, '');
          normalized = normalized.trim();
          if (/^(زهره|زهرة)/.test(normalized)) {
              return 'زهره';
          }
          return normalized;
        };

        // Add history log if advance payment exists
        const advanceHistory: AdvancePaymentHistoryLog[] = [];
        const diffValue = orderToAdd.advancePayment || 0;
        if (diffValue > 0) {
            let rType: 'partner' | 'treasury' | 'employee' | undefined;
            let rId: string | undefined;
            if ((orderToAdd as any).advancePaymentPartnerId) {
                rType = 'partner';
                rId = (orderToAdd as any).advancePaymentPartnerId;
            } else if ((orderToAdd as any).advancePaymentTreasuryId) {
                rType = 'treasury';
                rId = (orderToAdd as any).advancePaymentTreasuryId;
            } else if ((orderToAdd as any).advancePaymentEmployeeId) {
                rType = 'employee';
                rId = (orderToAdd as any).advancePaymentEmployeeId;
            }

            advanceHistory.push({
                id: `log-${Date.now()}`,
                timestamp: new Date().toISOString(),
                amount: diffValue,
                userId: currentUser?.phone || 'unknown',
                userName: currentUser?.fullName || 'النظام',
                recipientType: rType,
                recipientId: rId,
                recipientPhone: (orderToAdd as any).advancePaymentRecipientPhone,
                senderDetails: (orderToAdd as any).advancePaymentSenderDetails,
                action: 'created'
            });
        }

        let orderWithId: Order = { 
            ...orderToAdd, 
            id,
            insuranceFee: Number(insuranceFee.toFixed(2)),
            inspectionFee: Number(inspectionFee.toFixed(2)),
            codFee: Number(codFee.toFixed(2)),
            vatValue: Number(vatValue.toFixed(2)),
            insurancePackageId: orderToAdd.insurancePackageId,
            insurancePackageName: orderToAdd.insurancePackageName,
            date: orderToAdd.date || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            totalPrice: Math.round(finalCollectedTotal),
            advancePaymentHistory: advanceHistory.length > 0 ? advanceHistory : undefined
        } as Order;

        // Shipping Points Wallet upfront deduction (if merchant/store selected shipping_points mode)
        let latestCommerceState = settings.commerceState;
        if (isShippingPointsPaidOrder(orderWithId)) {
            const pointsBreakdown = calculateOrderShippingPointsCost(orderWithId, settings);
            const currentPtsBalance = getShippingPointsBalance(settings, activeStore?.id);
            if (pointsBreakdown.totalPoints > currentPtsBalance) {
                inAppToast(
                    `رصيد محفظة الشحن المقدم (${currentPtsBalance.toLocaleString()} ج.م) غير كافٍ لسداد (${pointsBreakdown.totalPoints.toLocaleString()} ج.م).`,
                    'error'
                );
                confirmingOrderRef.current = false;
                return;
            }
            const deductionNowIso = new Date().toISOString();
            const { nextSettings } = applyShippingPointsDeltaToSettings({
                settings,
                storeId: activeStore?.id,
                deltaPoints: -pointsBreakdown.totalPoints,
                type: 'order_deduction',
                orderId: orderWithId.id,
                orderNumber: orderWithId.orderNumber,
                titleAr: `خصم مصاريف شحن مقدم للأوردر #${orderWithId.orderNumber}`,
                notes: `حسب إعدادات شركة الشحن: الشحن (${pointsBreakdown.baseShipping}) والتأمين (${pointsBreakdown.insuranceFee}) والمعاينة (${pointsBreakdown.inspectionFee}) والضريبة (${pointsBreakdown.vatValue}) وCOD (${pointsBreakdown.codFee})`,
                performedBy: currentUser?.fullName || 'النظام',
                txId: `SPT-ORD-${orderWithId.id}`,
                breakdown: pointsBreakdown
            });
            latestCommerceState = nextSettings.commerceState;
            orderWithId = {
                ...orderWithId,
                shippingBillingMode: 'shipping_points',
                payWithBostaPoints: true,
                shippingPointsDeducted: pointsBreakdown.totalPoints,
                shippingPointsDeductedAt: deductionNowIso,
                shippingAndInsuranceDeducted: true,
                inspectionFeeDeducted: pointsBreakdown.inspectionFee > 0
            };
            setSettings(prev => ({
                ...prev,
                commerceState: latestCommerceState
            }));
        } else {
            orderWithId = {
                ...orderWithId,
                shippingBillingMode: 'postpaid_cod',
                payWithBostaPoints: false
            };
        }

        // Stamp merchant order with creation-time plan snapshot & deduct per-order manager fee if applicable
        if (orderWithId.merchantId || orderWithId.merchantName) {
            const supplierList: any[] = Array.isArray(settings.suppliers) ? settings.suppliers : Object.values(settings.suppliers || {});
            const targetMId = String(orderWithId.merchantId || '').trim().toLowerCase();
            const targetMName = normalizeName(orderWithId.merchantName || '').toLowerCase();
            const matchedMerchant = supplierList.find(s =>
                (targetMId && String(s?.id || '').toLowerCase() === targetMId) ||
                (targetMName && normalizeName(s?.name || '').toLowerCase() === targetMName)
            );

            if (matchedMerchant) {
                const planSnap = buildOrderPlanSnapshot(matchedMerchant);
                orderWithId = { ...orderWithId, ...planSnap };

                const activeMgr = matchedMerchant.managerPlan;
                let managerFeeToDeduct = 0;
                let isQuotaIncluded = false;
                const isConfirmedAtCreation = orderWithId.status === 'مؤكد';

                if (isConfirmedAtCreation && activeMgr && activeMgr.status === 'active' && activeMgr.planId && activeMgr.planId !== 'none') {
                    if (activeMgr.planId === 'monthly_1000' || activeMgr.planId === 'monthly_700') {
                        // Count existing confirmed orders in current cycle
                        const cycleId = activeMgr.cycleId || orderWithId.planCycleId;
                        const existingConfirmedInCycle = (orders || []).filter((o: any) => {
                            if (o.status === 'ملغي') return false;
                            const matchCycle = o.planCycleId === cycleId || (!o.planCycleId && o.planModeAtCreation === 'manager');
                            return matchCycle && Boolean(o.quotaConsumedAt || o.status === 'مؤكد');
                        });
                        const cycleLimit = activeMgr.includedOrdersQuota ?? 50;
                        if (existingConfirmedInCycle.length < cycleLimit) {
                            managerFeeToDeduct = 0;
                            isQuotaIncluded = true;
                        } else {
                            managerFeeToDeduct = activeMgr.extraOrderFee ?? 20;
                            isQuotaIncluded = false;
                        }
                    } else if (activeMgr.planId === 'per_order_20') {
                        managerFeeToDeduct = Number(activeMgr.orderFee) || 20;
                    } else if (activeMgr.planId === 'custom_manager' && !activeMgr.customPrepaidQuota) {
                        managerFeeToDeduct = Number(activeMgr.customOrderFee ?? activeMgr.orderFee ?? 20);
                    }
                }

                if (isConfirmedAtCreation) {
                    (orderWithId as any).managerFeeDeducted = managerFeeToDeduct > 0;
                    (orderWithId as any).managerFeeAmount = managerFeeToDeduct;
                    (orderWithId as any).quotaIncludedOrder = isQuotaIncluded;
                    (orderWithId as any).quotaConsumedAt = new Date().toISOString();
                    orderWithId.lockedManagerFee = managerFeeToDeduct;

                    // منع الاحتساب المزدوج: إذا كان الأوردر مشمولاً في كوتة الباقة أو تم خصم رسوم المدير مسبقاً، تصبح عمولة التسوية 0
                    if (isQuotaIncluded || managerFeeToDeduct > 0) {
                        orderWithId.serviceFeePerOrder = 0;
                    }

                    if (managerFeeToDeduct > 0) {
                        const curWallet = Number(matchedMerchant.balance || 0);
                        const nextWallet = Number((curWallet - managerFeeToDeduct).toFixed(2));
                        const feeTx = {
                            id: `MGR-FEE-${Date.now()}`,
                            merchantId: matchedMerchant.id,
                            merchantName: matchedMerchant.name,
                            date: new Date().toISOString(),
                            type: 'manager_order_fee' as const,
                            amount: -managerFeeToDeduct,
                            balanceAfter: nextWallet,
                            referenceId: orderWithId.id,
                            notes: `خصم رسوم المدير المخصص (${managerFeeToDeduct} ج.م) عند تأكيد الأوردر #${orderWithId.orderNumber}`
                        };

                        setSettings(prev => ({
                            ...prev,
                            suppliers: (Array.isArray(prev.suppliers) ? prev.suppliers : Object.values(prev.suppliers || {})).map((s: any) =>
                                s.id === matchedMerchant.id ? { ...s, balance: nextWallet, transactions: [feeTx, ...(s.transactions || [])] } : s
                            )
                        }));
                    }
                } else {
                    // Draft/Pending: Zero fee deducted, quota unconsumed
                    (orderWithId as any).managerFeeDeducted = false;
                    (orderWithId as any).managerFeeAmount = 0;
                    (orderWithId as any).quotaIncludedOrder = isQuotaIncluded;
                    if (isQuotaIncluded) {
                        orderWithId.serviceFeePerOrder = 0;
                    }
                }
            }
        }

        const senderInfo = (orderWithId as any).advancePaymentSenderDetails ? ` | بيانات المحول: ${(orderWithId as any).advancePaymentSenderDetails}` : '';
        const phoneInfo = (orderWithId as any).advancePaymentRecipientPhone ? ` | هاتف المستلم: ${(orderWithId as any).advancePaymentRecipientPhone}` : '';
        const fullNote = `عربون / دفع مقدم للطلب #${orderWithId.orderNumber}${senderInfo}${phoneInfo}`;

        // Process Treasury / Partner / Employee updates
        const difference = orderWithId.advancePayment || 0;
        let updatedHandovers = [...(settings.cashHandovers || [])];

        if (difference !== 0 && (orderWithId as any).advancePaymentPartnerId) {
            const partnerId = (orderWithId as any).advancePaymentPartnerId;
            const partner = (settings.partners || []).find(p => p.id === partnerId);
            const partnerName = normalizeName(partner?.name || 'شريك');
            const partnerTx = {
                id: `adv-${Date.now()}`,
                partnerId: partnerId,
                type: 'customer_advance',
                amount: Math.abs(difference),
                date: new Date().toISOString(),
                note: fullNote,
                orderId: orderWithId.id,
                orderNumber: orderWithId.orderNumber
            } as any;
            
            // Record in Cash Handovers log
            updatedHandovers.unshift({
                id: `hd-p-${Date.now()}`,
                orderId: orderWithId.id,
                orderNumber: orderWithId.orderNumber,
                fromUserId: 'customer',
                fromUserName: orderWithId.customerName || 'العميل',
                toUserId: `part_${partnerId}`,
                toUserName: partnerName,
                amount: Math.abs(difference),
                date: new Date().toISOString(),
                notes: fullNote,
                status: 'completed'
            } as any);

            setSettings(prev => ({
                ...prev,
                partnerTransactions: [...(prev.partnerTransactions || []), partnerTx],
                partners: (prev.partners || []).map(p => p.id === partnerId ? { ...p, balance: (p.balance || 0) - difference } : p),
                cashHandovers: updatedHandovers
            }));
        } else if (difference !== 0 && (orderWithId as any).advancePaymentTreasuryId && setTreasury) {
            const treasuryId = (orderWithId as any).advancePaymentTreasuryId;
            const treasuryTxId = `tx-${Date.now()}`;
            const targetAccount = (treasury?.accounts || []).find((a: any) => a.id === treasuryId);
            const accountName = normalizeName(targetAccount?.name || 'الخزينة');

            // Record in Cash Handovers log
            updatedHandovers.unshift({
                id: `hd-t-${Date.now()}`,
                orderId: orderWithId.id,
                orderNumber: orderWithId.orderNumber,
                fromUserId: 'customer',
                fromUserName: orderWithId.customerName || 'العميل',
                toUserId: `treas_${treasuryId}`,
                toUserName: accountName,
                amount: Math.abs(difference),
                date: new Date().toISOString(),
                notes: fullNote,
                status: 'completed'
            } as any);

            setSettings(prev => ({ ...prev, cashHandovers: updatedHandovers }));

            setTreasury((prev: any) => {
                const currentTreasury = prev || { accounts: [], transactions: [] };
                const accountsArray = Array.isArray(currentTreasury.accounts) ? currentTreasury.accounts : Object.values(currentTreasury.accounts || {});
                const updatedAccounts = accountsArray.map((acc: any) => 
                    acc.id === treasuryId ? { ...acc, balance: acc.balance + difference } : acc
                );
                const newTx = {
                    id: treasuryTxId,
                    date: new Date().toISOString(),
                    type: difference > 0 ? 'deposit' : 'withdrawal',
                    amount: Math.abs(difference),
                    description: fullNote,
                    orderId: orderWithId.id,
                    orderNumber: orderWithId.orderNumber,
                    toAccountId: difference > 0 ? treasuryId : undefined,
                    fromAccountId: difference < 0 ? treasuryId : undefined,
                };
                return {
                    accounts: updatedAccounts,
                    transactions: [newTx, ...currentTreasury.transactions]
                };
            });
        } else if (difference !== 0 && (orderWithId as any).advancePaymentEmployeeId) {
            const empId = (orderWithId as any).advancePaymentEmployeeId;
            const empName = normalizeName(empId === 'admin' 
                ? 'المدير (أنت)' 
                : (((settings.employees || []).find(e => e.id === empId)?.name) || ((settings.partners || []).find(p => p.id === empId)?.name) || 'المسؤول'));
            
            const curHolders = settings.cashHolders || [];
            const exists = curHolders.find(h => h.userId === empId);
            
            let updatedHolders;
            if (exists) {
                updatedHolders = curHolders.map(h => h.userId === empId ? { ...h, currentBalance: (h.currentBalance || 0) + difference, lastUpdated: new Date().toISOString() } : h);
            } else {
                updatedHolders = [...curHolders, {
                    userId: empId,
                    userName: empName,
                    currentBalance: difference,
                    lastUpdated: new Date().toISOString()
                }];
            }
            
            const handoverTx = {
                id: `hd-${Date.now()}`,
                orderId: orderWithId.id,
                orderNumber: orderWithId.orderNumber,
                fromUserId: 'customer',
                fromUserName: orderWithId.customerName || 'العميل',
                toUserId: empId,
                toUserName: empName,
                amount: Math.abs(difference),
                date: new Date().toISOString(),
                notes: fullNote,
                status: 'completed'
            } as any;

            setSettings(prev => ({
                ...prev,
                cashHolders: updatedHolders,
                cashHandovers: [handoverTx, ...(prev.cashHandovers || [])]
            }));
        }

        // Customer Logic
        const cleanPhone = normalizePhone(orderToAdd.customerPhone);
        if (cleanPhone) {
            setCustomers(prev => {
                const existing = prev.find(customer => normalizePhone(customer.phone) === cleanPhone);
                const debtToAdd = (orderWithId as any).recordedAsDebt ? (orderWithId.totalAmountOverride || (orderWithId.productPrice + orderWithId.shippingFee - (orderWithId.discount || 0))) : 0;

                if (existing) {
                    return prev.map(c => c.id === existing.id ? { 
                        ...c, 
                        name: orderToAdd.customerName || c.name,
                        address: orderToAdd.customerAddress || c.address,
                        governorate: orderToAdd.governorate || orderToAdd.shippingArea || c.governorate,
                        city: orderToAdd.city || c.city,
                        phone2: orderToAdd.customerPhone2 || c.phone2,
                        shippingFee: (typeof orderToAdd.shippingFee === 'number' && orderToAdd.shippingFee > 0) ? orderToAdd.shippingFee : c.shippingFee,
                        lastOrderDate: new Date().toISOString(),
                        debtBalance: (c.debtBalance || 0) + debtToAdd,
                        debtHistory: debtToAdd > 0 ? [...(c.debtHistory || []), {
                            amount: debtToAdd,
                            type: 'increase' as const,
                            reason: `دين مسجل من الطلب #${orderWithId.orderNumber}`,
                            date: new Date().toISOString(),
                            orderId: orderWithId.id
                        }] : c.debtHistory
                    } : c);
                } else {
                    const newCustomer: CustomerProfile = {
                        id: `cust-${Date.now()}`,
                        name: orderToAdd.customerName || '',
                        phone: orderToAdd.customerPhone || '',
                        address: orderToAdd.customerAddress || '',
                        governorate: orderToAdd.governorate || orderToAdd.shippingArea || '',
                        city: orderToAdd.city || '',
                        phone2: orderToAdd.customerPhone2 || '',
                        shippingFee: orderToAdd.shippingFee || 0,
                        totalOrders: 1,
                        successfulOrders: 0,
                        returnedOrders: 0,
                        totalSpent: 0,
                        lastOrderDate: new Date().toISOString(),
                        firstOrderDate: new Date().toISOString(),
                        averageOrderValue: 0,
                        loyaltyPoints: 0,
                        debtBalance: debtToAdd,
                        debtHistory: debtToAdd > 0 ? [{
                            amount: debtToAdd,
                            type: 'increase' as const,
                            reason: `دين مسجل من الطلب #${orderWithId.orderNumber}`,
                            date: new Date().toISOString(),
                            orderId: orderWithId.id
                        }] : []
                    };
                    return [newCustomer, ...prev];
                }
            });
        }

        // Orders update
        if (orderWithId.orderType === 'exchange' && orderWithId.originalOrderId) {
            setOrders(prevOrders => {
                const updated = prevOrders.map(o => 
                    o.id === orderWithId.originalOrderId ? { 
                        ...o, 
                        status: 'تم_الاستبدال' as OrderStatus,
                        customerPaidOriginalShipping: orderWithId.customerPaidOriginalShipping !== false
                    } : o
                );
                return [orderWithId, ...updated];
            });
        } else {
            setOrders(prev => [orderWithId, ...prev]);
        }

        // Independent, deterministic per-order/per-merchant settlement rows make retries idempotent.
        setSettings(prev => ({
            ...prev,
            merchantSettlements: ensureOrderMerchantSettlements(
                prev.merchantSettlements || [],
                String(activeStore?.id || localStorage.getItem('activeStoreId') || 'default'),
                orderWithId
            )
        }));

        // --- 1. Intelligent Stock Allocation & Deduction ---
        // طلبات الموكل/المورد والدروبشيب يتم تنفيذها لحساب طرف خارجي؛
        // لا تخصم أي كمية من مخزون المتجر، ولا تدخل في تكلفة مخزوننا.
        const isExternalFulfillment = Boolean(orderWithId.merchantId || orderWithId.isExternalDropship);
        if (!isExternalFulfillment && Array.isArray(settings.products) && settings.products.length > 0) {
            setSettings(prev => {
                const updatedProducts = deductOrderStock(orderWithId, prev.products || [], prev.defaultWarehouseId);
                return {
                    ...prev,
                    products: updatedProducts
                };
            });
        } else if (isExternalFulfillment) {
            setOrders(prev => prev.map(existing => existing.id === orderWithId.id
                ? { ...existing, stockDeducted: false }
                : existing));
        }

        // --- LINK TO MAINTENANCE CENTER ---
        const isMaintenanceAction = orderWithId.orderType === 'maintenance' || orderWithId.shipmentType?.startsWith('maintenance_');
        if (isMaintenanceAction && orderWithId.shipmentType === 'maintenance_pickup') {
            const maintenanceRequest: Partial<MaintenanceRequest> = {
                storeId: activeStore?.id || '',
                orderNumber: orderWithId.orderNumber,
                customerName: orderWithId.customerName,
                customerPhone: orderWithId.customerPhone,
                customerAddress: orderWithId.customerAddress,
                governorate: orderWithId.governorate,
                city: orderWithId.city,
                itemDescription: (orderWithId as any).maintenanceItemDescription || 'منتج صيانة من شحنة',
                itemSerial: (orderWithId as any).maintenanceItemSerial || '',
                itemValue: (orderWithId as any).maintenanceItemValue || 0,
                initialProblemDescription: (orderWithId as any).maintenanceTechnicalReport || 'تم السحب من العميل',
                status: 'received',
                priority: (orderWithId as any).priority || 'medium',
                receivedDate: new Date().toISOString().split('T')[0],
                totalCost: (orderWithId as any).maintenanceCost || 0,
                internalNotes: `تم إنشاء الطلب تلقائياً من شحنة سحب صيانة #${orderWithId.orderNumber}`,
                parts: [],
                laborCost: 0
            };

            cfFetch('/api/db/maintenance', {
                method: 'POST',
                body: JSON.stringify({ request: maintenanceRequest })
            }).catch(err => console.error("Error creating linked maintenance request:", err));
        }
        // ----------------------------------

        triggerWebhooks(orderWithId, settings, activeStore?.id);
        
        // Sync with forceSync using complete updated state to bypass React async delay
        const currentStoreId = activeStore?.id;
        if (forceSync && allStoresData && currentStoreId && allStoresData[currentStoreId]) {
            const storeData = allStoresData[currentStoreId];
            let updatedOrders = [...(storeData.orders || [])];
            if (orderWithId.orderType === 'exchange' && orderWithId.originalOrderId) {
                updatedOrders = updatedOrders.map(o => 
                    o.id === orderWithId.originalOrderId ? { 
                        ...o, 
                        status: 'تم_الاستبدال' as OrderStatus,
                        customerPaidOriginalShipping: orderWithId.customerPaidOriginalShipping !== false
                    } : o
                );
            }
            updatedOrders = [orderWithId, ...updatedOrders];

            const updatedStoreData = {
                ...storeData,
                orders: updatedOrders,
                settings: {
                    ...(storeData.settings || settings),
                    ...(latestCommerceState ? { commerceState: latestCommerceState } : {}),
                    cashHandovers: updatedHandovers
                }
            };
            await forceSync(updatedStoreData);
        } else if (forceSync) {
            await forceSync();
        }

        // --- 2. Interactive WhatsApp Automation Message ---
        // The message must be persisted in the same order record after a successful send;
        // otherwise the customer receives it but the conversation loses it on reload.
        if (settings.whatsappConfig?.isActive && settings.whatsappConfig?.providerType !== 'direct_web') {
            const template = (settings.whatsappTemplates || []).find(t => t.id === 'new_order_interactive' || t.id === 'confirm' || t.label?.includes('تأكيد') || t.label?.includes('جديد'));
            const textToUse = template?.text || "مرحباً بك {customerName} 🌸\nنشكرك على طلبك من متجر {storeName}! 🎉\n\n📦 تفاصيل الطلب: رقم #{orderNumber}\n🛍️ المنتجات المطلوبة:\n{products}\n\n💰 إجمالي المبلغ: {totalPrice} {currency}\n📍 عنوان التوصيل: {address} - {city}\n\n⚠️ ملاحظة: في حالة عدم الاستلام عند وصول المندوب يتم سداد مصاريف الشحن ({flexShipFee} {currency}).\n\nنرجو منك الضغط على أحد الأزرار التفاعلية بالأسفل لمباشرة التجهيز والشحن فوراً 🚚";
            const buttonsToUse = template?.buttons && template.buttons.length > 0
                ? template.buttons
                : ['تأكيد الطلب ✅', 'تعديل العنوان 📍', 'إلغاء الطلب ❌'];
            const footerToUse = template?.footer || "خدمة عملاء {storeName}";
            const formattedMsg = whatsappService.formatMessage(textToUse, orderWithId, settings, buttonsToUse, footerToUse, activeStore?.name);
            try {
                const sendResult = await whatsappService.sendMessage(orderWithId.customerPhone || '', formattedMsg, settings.whatsappConfig, buttonsToUse, footerToUse, activeStore?.name);
                if (activeStore?.id) {
                    try {
                        const convRes = await cfFetch<{ conversations?: any[] }>(
                            `/api/db/whatsapp/${encodeURIComponent(activeStore.id)}/conversations?orderId=${encodeURIComponent(orderWithId.id)}`
                        );
                        let conversation = convRes?.conversations?.[0];
                        if (!conversation?.id) {
                            const created = await cfFetch<{ conversation?: any }>(
                                `/api/db/whatsapp/${encodeURIComponent(activeStore.id)}/conversations`,
                                {
                                    method: 'POST',
                                    body: JSON.stringify({
                                        conversation: {
                                            store_id: activeStore.id,
                                            order_id: orderWithId.id,
                                            customer_phone: orderWithId.customerPhone || '',
                                            customer_name: orderWithId.customerName || ''
                                        }
                                    })
                                }
                            );
                            conversation = created?.conversation;
                        }
                        if (conversation?.id) {
                            await cfFetch(`/api/db/whatsapp/${encodeURIComponent(activeStore.id)}/messages`, {
                                method: 'POST',
                                body: JSON.stringify({
                                    message: {
                                        conversation_id: conversation.id,
                                        store_id: activeStore.id,
                                        order_id: orderWithId.id,
                                        customer_phone: orderWithId.customerPhone || '',
                                        provider: (settings.whatsappConfig?.providerType as any) === 'direct_web' ? 'direct_web' : 'meta_cloud',
                                        provider_message_id: sendResult.messageId || `local_${Date.now()}`,
                                        direction: 'outgoing',
                                        message_type: 'interactive',
                                        body: formattedMsg,
                                        sender_name: `${activeStore.name || 'المتجر'} (المتجر)`,
                                        recipient_phone: orderWithId.customerPhone || '',
                                        status: sendResult.success ? 'sent' : 'failed',
                                        occurred_at: new Date().toISOString(),
                                        sent_at: sendResult.success ? new Date().toISOString() : null,
                                        metadata: { source: 'new_order_automation', buttons: buttonsToUse }
                                    }
                                })
                            });
                        }
                    } catch (waErr) {
                        console.warn('[CreateOrderPage] Cloudflare D1 whatsapp log warning:', waErr);
                    }
                }
                const automaticLog = {
                    id: sendResult.messageId || `wa_auto_${Date.now()}`,
                    timestamp: new Date().toISOString(),
                    type: 'confirmation',
                    direction: 'outgoing',
                    message: formattedMsg,
                    sender: `${activeStore?.name || 'المتجر'} (المتجر)`,
                    recipient: orderWithId.customerName || orderWithId.customerPhone || 'العميل',
                    status: sendResult.success ? 'sent' : 'failed',
                    errorReason: sendResult.error
                } as any;
                const currentLogs = Array.isArray((orderWithId as any).whatsappLogs)
                    ? (orderWithId as any).whatsappLogs
                    : (Array.isArray((orderWithId as any).whatsapp_logs) ? (orderWithId as any).whatsapp_logs : []);
                const orderWithMessage = {
                    ...orderWithId,
                    whatsappLogs: [...currentLogs, automaticLog],
                    whatsapp_logs: [...currentLogs, automaticLog],
                    updatedAt: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                } as Order;

                setOrders(prev => prev.map(existing => existing.id === orderWithId.id ? orderWithMessage : existing));
                orderWithId = orderWithMessage;
                if (forceSync && currentStoreId && allStoresData?.[currentStoreId]) {
                    const savedStore = allStoresData[currentStoreId];
                    const hasOrder = (savedStore.orders || []).some(existing => existing.id === orderWithId.id);
                    const savedOrders = hasOrder
                        ? (savedStore.orders || []).map(existing => existing.id === orderWithId.id ? orderWithMessage : existing)
                        : [orderWithMessage, ...(savedStore.orders || [])];
                    await forceSync({ ...savedStore, orders: savedOrders });
                }
            } catch (_err) {
                // Handled gracefully in OrderConfirmationSummary
            }
        }
        
        // تشغيل صوت واحتفالات نجاح تسجيل الطلب
        triggerCelebration('create_order', settings);
        
        // إشعار المتصفح وتنبيه نافذة المدير الفورية للأوردرات الجديدة Pending
        if (isPendingOrderStatus(orderWithId.status)) {
            showOrderWebNotification(orderWithId, {
                storeName: activeStore?.name || 'متجري'
            });
        }

        // إرسال الـ Webhooks لحظياً للأنظمة المربوطة (مثل Akked أو Zapier)
        void triggerWebhooks(orderWithId, settings, activeStore?.id);
        
        setOrderToConfirm(null);
        setShowSummaryModal(orderWithId);
        confirmingOrderRef.current = false;
    };

    const uniqueCustomers = useMemo(() => {
        const byPhone = new Map<string, CustomerProfile>();
        const withoutPhone: CustomerProfile[] = [];
        const completeness = (customer: CustomerProfile) =>
            Number(Boolean(customer.name)) + Number(Boolean(customer.address)) +
            Number(Boolean(customer.governorate)) + Number(Boolean(customer.city));

        customers.forEach(customer => {
            const normalizedPhone = normalizePhone(customer.phone);
            if (!normalizedPhone) {
                withoutPhone.push(customer);
                return;
            }
            const current = byPhone.get(normalizedPhone);
            if (!current || completeness(customer) > completeness(current)) {
                byPhone.set(normalizedPhone, customer);
            }
        });

        return [...byPhone.values(), ...withoutPhone];
    }, [customers]);

    return (
        <>
            <OrderForm 
                orderData={newOrder}
                setOrderData={setNewOrder}
                settings={settings}
                setSettings={setSettings}
                isEditing={false}
                customers={uniqueCustomers}
                orders={orders}
                onSubmit={handleAddOrder}
                onCancel={() => navigate(activeStore ? `/store/${activeStore.id}/orders` : '/orders')}
                treasury={treasury}
                allStoresData={allStoresData}
            />

            {orderToConfirm && (
                <OrderPreConfirmationModal 
                    order={orderToConfirm}
                    settings={settings}
                    onConfirm={handleConfirmAddOrder}
                    onCancel={() => setOrderToConfirm(null)}
                />
            )}

            {showSummaryModal && (
                <OrderConfirmationSummary 
                    order={showSummaryModal}
                    settings={settings}
                    storeName={activeStore?.name || 'متجري'}
                    onClose={() => {
                        setShowSummaryModal(null);
                        navigate(activeStore ? `/store/${activeStore.id}/orders` : '/orders');
                    }}
                />
            )}
        </>
    );
};

export default CreateOrderPage;
