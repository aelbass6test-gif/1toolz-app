import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Package, Plus, Trash2, Edit3, Save, XCircle, Search, AlertCircle, Barcode, DollarSign, Scale, Wallet, RefreshCw, ServerOff, Image as ImageIcon, CheckCircle, Clock, Download, Layers, Grid3x3, Wand2, FileText, Copy, ChevronsUpDown, Percent, Upload, FileUp, ListChecks, FileWarning, HandCoins, Info, Calendar, ChevronLeft, ChevronRight, Eye, EyeOff, Sparkles, TrendingUp, Box, Sliders, Tag, Zap, Check, Share2, Globe, ShieldCheck, LayoutGrid, Calculator, HelpCircle, Lightbulb, ArrowRight, ArrowLeft, ArrowUp, ArrowDown, Printer, ExternalLink, Truck } from 'lucide-react';
import { Settings, Product, ProductVariant, Order } from '../types';
import { motion, Variants, AnimatePresence } from 'framer-motion';
import { audioSynth } from '../utils/audioSynth';
import { generateProductDescription, generateSocialMediaPost } from '../services/geminiService';
import { compressProductImages, uploadProductImages, deleteProductImage, deleteProductImages } from '../services/mediaUploadService';
import { getLatestProductCost } from '../utils/financials';
import { triggerCelebration } from '../utils/celebration';
import { useInventoryVisibility } from '../utils/useInventoryVisibility';
import { SmartInventoryHubNav, SmartInventoryHubContent, InventoryHubTab } from './inventory/SmartInventoryHub';
import { ProductSalesLogModal } from './ProductSalesLogModal';
import { generateSlug, getProductUrl } from '../utils/slugUtils';
import { ProductImage } from './ProductImage';
import { MediaLibraryModal } from './MediaLibraryModal';
import { Images } from 'lucide-react';
import { getProductsNeedingMerchantReview, productBelongsToMerchant } from '../utils/merchantProducts';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 }
  }
};

const itemVariants: Variants = {
  hidden: { y: 20, opacity: 0 },
  visible: {
    y: 0,
    opacity: 1,
    transition: { duration: 0.4, ease: 'easeOut' }
  }
};

interface ProductsPageProps {
  settings: Settings;
  setSettings: (updater: React.SetStateAction<Settings>) => void;
  orders: Order[];
  activeStoreId: string | null;
  onRefresh?: () => void;
  forceSync?: (customStoreData?: any, customUsers?: any) => Promise<any>;
}

const ProductsPage: React.FC<ProductsPageProps> = React.memo(({ settings, setSettings, orders, activeStoreId, onRefresh, forceSync }) => {
  const { showInventoryValue, toggleInventoryValue } = useInventoryVisibility();
  const [activeTab, setActiveTab] = useState<InventoryHubTab>('catalog');
  const [searchTerm, setSearchTerm] = useState('');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  
  // Pagination State for Products
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  
  // Custom states for warehouse tracking & modern enhancements
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [selectedProductForSalesLog, setSelectedProductForSalesLog] = useState<Product | null>(null);
  const [filterWarehouseId, setFilterWarehouseId] = useState<string>('');
  const [filterMerchantId, setFilterMerchantId] = useState<string>('');

  // Audio synthezier alarm / notify system
  const playAlarmSound = (type: 'success' | 'warning' | 'error' | 'info') => {
    try {
      audioSynth.playTone(type);
    } catch (e) {
      console.error("Audio beep failed:", e);
    }
  };

  // Custom Alarm Dialog Modal
  const [modal, setModal] = useState<{
    show: boolean;
    title: string;
    message: string;
    type: 'success' | 'warning' | 'error' | 'info';
    buttonText: string;
    isConfirm: boolean;
    onConfirm: (() => void) | null;
  }>({
    show: false,
    title: '',
    message: '',
    type: 'info',
    buttonText: 'حسناً',
    isConfirm: false,
    onConfirm: null
  });

  const showAlert = (title: string, message: string, type: 'success' | 'warning' | 'error' | 'info' = 'info') => {
    playAlarmSound(type);
    setModal({
      show: true,
      title,
      message,
      type,
      buttonText: 'حسناً',
      isConfirm: false,
      onConfirm: null
    });
  };

  const showConfirm = (title: string, message: string, onConfirm: () => void, type: 'warning' | 'error' = 'warning') => {
    playAlarmSound(type);
    setModal({
      show: true,
      title,
      message,
      type,
      buttonText: 'تأكيد الإجراء',
      isConfirm: true,
      onConfirm
    });
  };
  const [newProduct, setNewProduct] = useState<Partial<Product>>({ sku: '', name: '', price: 0, weight: 1, costPrice: 0, stockQuantity: 10, collectionId: '', description: '', images: [], thumbnail: '', hasVariants: false, options: [], variants: [], profitMode: 'manual', profitPercentage: 0, basePrice: 0, commissionPercentage: 0 });
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isMediaLibraryOpen, setIsMediaLibraryOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ type: 'success' | 'error' | 'idle', message: string | null }>({ type: 'idle', message: null });
  const [lastSync, setLastSync] = useState<Date | null>(() => {
    const saved = localStorage.getItem('lastProductSync');
    return saved ? new Date(saved) : null;
  });
  const [isGenerating, setIsGenerating] = useState(false);
  
  const invoicesStockMap = useMemo(() => {
    // Basic maps to hold standard calculations
    const rawPMap: Record<string, number> = {};
    const rawVMap: Record<string, number> = {};
    
    // Warehouse-level maps: { [productId]: { [warehouseId]: number } }
    const pWhMap: Record<string, Record<string, number>> = {};
    const vWhMap: Record<string, Record<string, number>> = {};

    // Track supply order returns
    const soReturnedPMap: Record<string, number> = {};
    const soReturnedVMap: Record<string, number> = {};

    // Base maps from latest audits
    const globalAuditTimePMap: Record<string, number> = {};
    const globalAuditTimeVMap: Record<string, number> = {};
    const whAuditTimePMap: Record<string, Record<string, number>> = {};
    const whAuditTimeVMap: Record<string, Record<string, number>> = {};

    // Helper maps to resolve variant IDs to product IDs and check existence
    const variantToProductMap: Record<string, string> = {};
    const historicalVariantToProductMap: Record<string, string> = {}; // Tracks variant-parent relationships from audits and transactions
    const productHasVariantsMap: Record<string, boolean> = {};
    const productVariantsListMap: Record<string, string[]> = {};

    const warehouseIds = (settings.warehouses || []).map(w => String(w.id).trim());
    const defaultWhId = warehouseIds[0] || 'default';

    (settings.products || []).forEach(p => {
        const pId = String(p.id).trim();
        productHasVariantsMap[pId] = !!p.hasVariants;
        pWhMap[pId] = {};
        if (p.warehouseStock) {
            Object.entries(p.warehouseStock).forEach(([wId, qty]) => {
                pWhMap[pId][wId] = Number(qty) || 0;
            });
        }
        if (p.hasVariants && p.variants) {
            productVariantsListMap[pId] = p.variants.map(v => {
                const vId = String(v.id).trim();
                variantToProductMap[vId] = pId;
                vWhMap[vId] = {};
                if (v.warehouseStock) {
                    Object.entries(v.warehouseStock).forEach(([wId, qty]) => {
                        vWhMap[vId][wId] = Number(qty) || 0;
                    });
                }
                return vId;
            });
        }
    });

    // Normalize IDs to handle any spacing, string null/undefined issues
    const normalizeId = (id: any): string | null => {
        if (id === undefined || id === null) return null;
        const s = String(id).trim();
        if (s === '' || s === 'null' || s === 'undefined') return null;
        return s;
    };

    const parseTxTime = (dateVal: any): number => {
        if (!dateVal) return 0;
        if (typeof dateVal === 'number') return dateVal;
        const str = String(dateVal).trim();
        if (!str) return 0;
        if (/^\d{10,13}$/.test(str)) return Number(str);
        let t = new Date(str).getTime();
        if (!isNaN(t)) return t;
        if (str.includes('/') || str.includes('-')) {
            const separator = str.includes('/') ? '/' : '-';
            const parts = str.split(separator);
            if (parts.length === 3) {
                if (parts[0].length === 4) {
                    t = new Date(`${parts[0]}-${parts[1]}-${parts[2]}`).getTime();
                } else if (parts[2].length === 4) {
                    t = new Date(`${parts[2]}-${parts[1]}-${parts[0]}`).getTime();
                }
                if (!isNaN(t)) return t;
            }
        }
        return 0;
    };

    if (settings.inventoryAudits) {
        // Sort ascending by time so latest audit overwrites earlier ones
        const sortedAudits = [...settings.inventoryAudits].sort((a, b) => {
            let timeA = a.timestamp || parseTxTime(a.date);
            let timeB = b.timestamp || parseTxTime(b.date);
            return timeA - timeB;
        });

        sortedAudits.forEach(audit => {
            const auditTime = audit.timestamp || parseTxTime(audit.date);
            const auditWh = audit.warehouseId && audit.warehouseId !== 'all' ? String(audit.warehouseId).trim() : null;

            audit.discrepancies?.forEach(d => {
                const pId = normalizeId(d.productId);
                const vId = normalizeId(d.variantId);
                const countQty = Number(d.actualQty) || 0;
                
                if (pId) {
                    if (vId) {
                        historicalVariantToProductMap[vId] = pId;
                        if (!vWhMap[vId]) vWhMap[vId] = {};
                        if (!whAuditTimeVMap[vId]) whAuditTimeVMap[vId] = {};

                        if (auditWh) {
                            vWhMap[vId][auditWh] = countQty;
                            whAuditTimeVMap[vId][auditWh] = auditTime;
                        } else {
                            rawVMap[vId] = countQty;
                            globalAuditTimeVMap[vId] = auditTime;
                        }
                    } else {
                        if (!pWhMap[pId]) pWhMap[pId] = {};
                        if (!whAuditTimePMap[pId]) whAuditTimePMap[pId] = {};

                        if (auditWh) {
                            pWhMap[pId][auditWh] = countQty;
                            whAuditTimePMap[pId][auditWh] = auditTime;
                        } else {
                            rawPMap[pId] = countQty;
                            globalAuditTimePMap[pId] = auditTime;
                        }
                    }
                }
            });
        });
    }

    const isAfterAudit = (pId: string | null, vId: string | null, txDate: string, txWh?: string | null) => {
        const txTime = parseTxTime(txDate);
        const whId = txWh ? String(txWh).trim() : null;

        if (vId) {
            if (whId && whAuditTimeVMap[vId]?.[whId] !== undefined) {
                return txTime > whAuditTimeVMap[vId][whId];
            }
            if (globalAuditTimeVMap[vId] !== undefined) {
                return txTime > globalAuditTimeVMap[vId];
            }
        }
        if (pId) {
            if (whId && whAuditTimePMap[pId]?.[whId] !== undefined) {
                return txTime > whAuditTimePMap[pId][whId];
            }
            if (globalAuditTimePMap[pId] !== undefined) {
                return txTime > globalAuditTimePMap[pId];
            }
        }
        return true;
    };

    // 1. Supply Orders (Purchases) - Only count 'completed' status!
    (settings.supplyOrders || []).forEach(order => {
        if (order.status !== 'completed') return;
        const orderWh = order.warehouseId ? String(order.warehouseId).trim() : defaultWhId;

        order.items?.forEach(item => {
            const pId = normalizeId(item.productId);
            const vId = normalizeId(item.variantId);
            const itemWh = item.warehouseId ? String(item.warehouseId).trim() : orderWh;
            
            if (!isAfterAudit(pId, vId, order.date, itemWh)) return;

            const qty = (item.receivedQuantity !== undefined && item.receivedQuantity !== null) 
                ? Number(item.receivedQuantity) 
                : (Number(item.quantity) || 0);
            const totalQty = qty + (Number(item.bonusQuantity) || 0);

            if (pId) {
                if (vId) {
                    if (!vWhMap[vId]) vWhMap[vId] = {};
                    if (item.isReturn) {
                        rawVMap[vId] = (rawVMap[vId] || 0) - totalQty;
                        vWhMap[vId][itemWh] = (vWhMap[vId][itemWh] || 0) - totalQty;
                    } else {
                        rawVMap[vId] = (rawVMap[vId] || 0) + totalQty;
                        vWhMap[vId][itemWh] = (vWhMap[vId][itemWh] || 0) + totalQty;
                        if (item.returnedQuantity && item.returnedQuantity > 0) {
                            soReturnedVMap[vId] = (soReturnedVMap[vId] || 0) + Number(item.returnedQuantity);
                        }
                    }
                } else {
                    if (!pWhMap[pId]) pWhMap[pId] = {};
                    if (item.isReturn) {
                        rawPMap[pId] = (rawPMap[pId] || 0) - totalQty;
                        pWhMap[pId][itemWh] = (pWhMap[pId][itemWh] || 0) - totalQty;
                    } else {
                        rawPMap[pId] = (rawPMap[pId] || 0) + totalQty;
                        pWhMap[pId][itemWh] = (pWhMap[pId][itemWh] || 0) + totalQty;
                        if (item.returnedQuantity && item.returnedQuantity > 0) {
                            soReturnedPMap[pId] = (soReturnedPMap[pId] || 0) + Number(item.returnedQuantity);
                        }
                    }
                }
            }
        });
    });

    // 2. Orders (Sales) - Exclude statuses where product is returned/stayed in warehouse
    const excludedStatuses = ['ملغي', 'مرتجع', 'فشل_التوصيل', 'مرتجع_بعد_الاستلام', 'تمت_الاعادة_لشركة_الشحن'];
    orders.forEach(order => {
        if (excludedStatuses.includes(order.status)) return;
        const orderWh = order.warehouseId ? String(order.warehouseId).trim() : defaultWhId;

        order.items?.forEach(item => {
            const pId = normalizeId(item.productId);
            const vId = normalizeId(item.variantId);
            
            if (!isAfterAudit(pId, vId, order.date, orderWh)) return;

            const qty = Number(item.quantity) || 0;

            if (pId) {
                if (vId) {
                    if (!vWhMap[vId]) vWhMap[vId] = {};
                    rawVMap[vId] = (rawVMap[vId] || 0) - qty;
                    vWhMap[vId][orderWh] = (vWhMap[vId][orderWh] || 0) - qty;
                } else {
                    if (!pWhMap[pId]) pWhMap[pId] = {};
                    rawPMap[pId] = (rawPMap[pId] || 0) - qty;
                    pWhMap[pId][orderWh] = (pWhMap[pId][orderWh] || 0) - qty;
                }
            }
        });

        // Add back incoming items for exchange orders
        const isExchange = (order as any).orderType === 'exchange' || (order as any).shipmentType === 'exchange';
        if (isExchange && (order as any).exchangedItems) {
            const exchangedItems = ((order as any).exchangedItems || []).filter((item: any) => item && (item.selected === true || item.selected === undefined));
            exchangedItems.forEach((exItem: any) => {
                const pId = normalizeId(exItem.productId);
                const vId = normalizeId(exItem.variantId);
                
                if (!isAfterAudit(pId, vId, order.date, orderWh)) return;

                const qty = Number(exItem.quantity) || 1;

                if (pId) {
                    if (vId) {
                        if (!vWhMap[vId]) vWhMap[vId] = {};
                        rawVMap[vId] = (rawVMap[vId] || 0) + qty;
                        vWhMap[vId][orderWh] = (vWhMap[vId][orderWh] || 0) + qty;
                    } else {
                        if (!pWhMap[pId]) pWhMap[pId] = {};
                        rawPMap[pId] = (rawPMap[pId] || 0) + qty;
                        pWhMap[pId][orderWh] = (pWhMap[pId][orderWh] || 0) + qty;
                    }
                }
            });
        }
    });

    // 3. Order Returns (Add back items that were previously subtracted)
    (settings.orderReturns || []).forEach(ret => {
        if (ret.status === 'cancelled' || !ret.restockItems) return;
        const retWh = ret.warehouseId ? String(ret.warehouseId).trim() : defaultWhId;
        const originalOrder = orders.find(o => o.id === ret.orderId);
        if (originalOrder && !excludedStatuses.includes(originalOrder.status)) {
            ret.items?.forEach(item => {
                const pId = normalizeId(item.productId);
                const vId = normalizeId(item.variantId);
                
                if (!isAfterAudit(pId, vId, ret.date, retWh)) return;

                const qty = Number(item.quantity) || 0;

                if (pId) {
                    if (vId) {
                        if (!vWhMap[vId]) vWhMap[vId] = {};
                        rawVMap[vId] = (rawVMap[vId] || 0) + qty;
                        vWhMap[vId][retWh] = (vWhMap[vId][retWh] || 0) + qty;
                    } else {
                        if (!pWhMap[pId]) pWhMap[pId] = {};
                        rawPMap[pId] = (rawPMap[pId] || 0) + qty;
                        pWhMap[pId][retWh] = (pWhMap[pId][retWh] || 0) + qty;
                    }
                }
            });
        }
    });

    // 4. Purchase Returns (Subtract items returned to suppliers)
    const prPMap: Record<string, number> = {};
    const prVMap: Record<string, number> = {};

    (settings.purchaseReturns || []).forEach(ret => {
        if (ret.status === 'cancelled') return;
        const prWh = ret.warehouseId ? String(ret.warehouseId).trim() : defaultWhId;

        ret.items?.forEach(item => {
            const pId = normalizeId(item.productId);
            const vId = normalizeId(item.variantId);
            
            if (!isAfterAudit(pId, vId, ret.date, prWh)) return;

            const qty = Number(item.quantity) || 0;

            if (pId) {
                if (vId) {
                    if (!vWhMap[vId]) vWhMap[vId] = {};
                    prVMap[vId] = (prVMap[vId] || 0) + qty;
                    vWhMap[vId][prWh] = (vWhMap[vId][prWh] || 0) - qty;
                } else {
                    if (!pWhMap[pId]) pWhMap[pId] = {};
                    prPMap[pId] = (prPMap[pId] || 0) + qty;
                    pWhMap[pId][prWh] = (pWhMap[pId][prWh] || 0) - qty;
                }
            }
        });
    });

    // 5. Stock Transfers (Move items between warehouses)
    (settings.stockTransfers || []).forEach(transfer => {
        if (transfer.status !== 'completed') return;
        const srcWh = transfer.sourceWarehouseId ? String(transfer.sourceWarehouseId).trim() : null;
        const dstWh = transfer.destinationWarehouseId ? String(transfer.destinationWarehouseId).trim() : null;

        transfer.items?.forEach(item => {
            const pId = normalizeId(item.productId);
            const vId = normalizeId(item.variantId);
            const qty = Number(item.quantity) || 0;

            if (pId) {
                if (vId) {
                    if (!vWhMap[vId]) vWhMap[vId] = {};
                    if (srcWh && isAfterAudit(pId, vId, transfer.date, srcWh)) {
                        vWhMap[vId][srcWh] = (vWhMap[vId][srcWh] || 0) - qty;
                    }
                    if (dstWh && isAfterAudit(pId, vId, transfer.date, dstWh)) {
                        vWhMap[vId][dstWh] = (vWhMap[vId][dstWh] || 0) + qty;
                    }
                } else {
                    if (!pWhMap[pId]) pWhMap[pId] = {};
                    if (srcWh && isAfterAudit(pId, vId, transfer.date, srcWh)) {
                        pWhMap[pId][srcWh] = (pWhMap[pId][srcWh] || 0) - qty;
                    }
                    if (dstWh && isAfterAudit(pId, vId, transfer.date, dstWh)) {
                        pWhMap[pId][dstWh] = (pWhMap[pId][dstWh] || 0) + qty;
                    }
                }
            }
        });
    });

    // Subtract supplier returns taking whichever is higher between purchaseReturns array and supplyOrder line item returns
    const finalPMap: Record<string, number> = {};
    const finalVMap: Record<string, number> = {};
    const finalPWhMap: Record<string, Record<string, number>> = {};
    const finalVWhMap: Record<string, Record<string, number>> = {};

    // Build final product warehouse distributions and total stocks
    (settings.products || []).forEach(p => {
        const pId = String(p.id).trim();

        if (p.hasVariants && p.variants && p.variants.length > 0) {
            finalPWhMap[pId] = {};
            let productTotal = 0;

            p.variants.forEach(v => {
                const vId = String(v.id).trim();
                finalVWhMap[vId] = {};
                const whObj = vWhMap[vId] || {};
                let variantTotal = 0;

                // Calculate for each configured warehouse
                warehouseIds.forEach(whId => {
                    const stockInWh = Math.max(0, whObj[whId] ?? 0);
                    finalVWhMap[vId][whId] = stockInWh;
                    finalPWhMap[pId][whId] = (finalPWhMap[pId][whId] || 0) + stockInWh;
                    variantTotal += stockInWh;
                });

                // If no warehouses are configured or stock was only recorded globally
                if (warehouseIds.length === 0 || (variantTotal === 0 && (rawVMap[vId] || 0) > 0)) {
                    variantTotal = Math.max(0, rawVMap[vId] || 0);
                    if (defaultWhId) finalVWhMap[vId][defaultWhId] = variantTotal;
                }

                finalVMap[vId] = variantTotal;
                productTotal += variantTotal;
            });

            finalPMap[pId] = productTotal;
        } else {
            finalPWhMap[pId] = {};
            const whObj = pWhMap[pId] || {};
            let productTotal = 0;

            warehouseIds.forEach(whId => {
                const stockInWh = Math.max(0, whObj[whId] ?? 0);
                finalPWhMap[pId][whId] = stockInWh;
                productTotal += stockInWh;
            });

            // If no warehouses configured or stock was global
            if (warehouseIds.length === 0 || (productTotal === 0 && (rawPMap[pId] || 0) > 0)) {
                productTotal = Math.max(0, rawPMap[pId] || 0);
                if (defaultWhId) finalPWhMap[pId][defaultWhId] = productTotal;
            }

            finalPMap[pId] = productTotal;
        }
    });

    return { 
        products: finalPMap, 
        variants: finalVMap,
        productWarehouseStock: finalPWhMap,
        variantWarehouseStock: finalVWhMap
    };
  }, [settings.supplyOrders, settings.orderReturns, settings.purchaseReturns, settings.stockTransfers, orders, settings.products, settings.inventoryAudits, settings.warehouses]);

  const restoreAllStockFromInvoices = () => {
    showConfirm(
        "استعادة المخزون من الفواتير",
        "سيقوم هذا الإجراء بإعادة حساب الكميات وتوزيع المستودعات بدقة بناءً على فواتير المشتريات، المبيعات، جلسات الجرد المعتمدة، وتحويلات المخازن. هل أنت متأكد؟",
        () => {
            const warehouseIds = (settings.warehouses || []).map(w => String(w.id).trim());
            const defaultWhId = warehouseIds[0];

            const updatedProducts = (settings.products || []).map(product => {
                const pId = String(product.id).trim();
                let updated = { ...product };

                if (updated.hasVariants && updated.variants && updated.variants.length > 0) {
                    const newVariants = updated.variants.map(v => {
                        const vId = String(v.id).trim();
                        const calculatedWh = invoicesStockMap.variantWarehouseStock?.[vId] || {};
                        const invStock = invoicesStockMap.variants[vId] ?? Object.values(calculatedWh).reduce((s, val) => s + (Number(val) || 0), 0);
                        
                        let vCopy = { ...v, stockQuantity: invStock, stock: invStock };
                        
                        if (warehouseIds.length > 0) {
                            const cleanedWh: Record<string, number> = {};
                            warehouseIds.forEach(id => {
                                cleanedWh[id] = Number(calculatedWh[id] ?? vCopy.warehouseStock?.[id] ?? 0);
                            });
                            vCopy.warehouseStock = cleanedWh;
                        } else if (defaultWhId && invStock > 0) {
                            vCopy.warehouseStock = { [defaultWhId]: invStock };
                        } else {
                            vCopy.warehouseStock = {};
                        }
                        return vCopy;
                    });
                    
                    const totalFromVariants = newVariants.reduce((sum, v) => sum + (v.stockQuantity || 0), 0);
                    updated.variants = newVariants;
                    updated.stockQuantity = totalFromVariants;
                    updated.stock = totalFromVariants;
                    
                    // Combine variant warehouse stock for the parent product
                    const combinedWhStock: Record<string, number> = {};
                    newVariants.forEach(v => {
                        if (v.warehouseStock) {
                            Object.entries(v.warehouseStock).forEach(([whId, qty]) => {
                                combinedWhStock[whId] = (combinedWhStock[whId] || 0) + (Number(qty) || 0);
                            });
                        }
                    });
                    updated.warehouseStock = combinedWhStock;
                } else {
                    const calculatedWh = invoicesStockMap.productWarehouseStock?.[pId] || {};
                    const invStock = invoicesStockMap.products[pId] ?? Object.values(calculatedWh).reduce((s, val) => s + (Number(val) || 0), 0);
                    
                    updated.stockQuantity = invStock;
                    updated.stock = invStock;
                    
                    if (warehouseIds.length > 0) {
                        const cleanedWh: Record<string, number> = {};
                        warehouseIds.forEach(id => {
                            cleanedWh[id] = Number(calculatedWh[id] ?? updated.warehouseStock?.[id] ?? 0);
                        });
                        updated.warehouseStock = cleanedWh;
                    } else if (defaultWhId && invStock > 0) {
                        updated.warehouseStock = { [defaultWhId]: invStock };
                    } else {
                        updated.warehouseStock = {};
                    }
                }
                updated.inStock = (updated.stockQuantity || 0) > 0;
                return updated;
            });

            setSettings(prev => ({ ...prev, products: updatedProducts }));
            showAlert("تمت الاستعادة بنجاح", "تمت إعادة بناء المخزون وتوزيع المستودعات بدقة من واقع جلسات الجرد، الفواتير، وحركات المخازن.", "success");
        }
    );
  };

  const recalculateAllStock = () => {
    showConfirm(
      "مزامنة المخزون الشاملة",
      "سيقوم هذا الإجراء بمطابقة إجمالي المخزون مع توزيع المستودعات. إذا كان هناك منتج غير موزع، سيتم نقله بالكامل للمستودع الأول. هل تريد الاستمرار؟",
      () => {
        const warehouseIds = (settings.warehouses || []).map(w => w.id);
        const defaultWhId = warehouseIds[0];
        
        const updatedProducts = (settings.products || []).map(product => {
          if (warehouseIds.length === 0) return product; // Don't recalculate if no warehouses exist to prevent zeroing stock
          let updatedProduct = { ...product };
          
          if (updatedProduct.hasVariants && updatedProduct.variants) {
            const updatedVariants = updatedProduct.variants.map(variant => {
              const cleanedWhStock: Record<string, number> = {};
              warehouseIds.forEach(id => {
                if (variant.warehouseStock?.[id] !== undefined) {
                  cleanedWhStock[id] = Number(variant.warehouseStock[id]);
                }
              });
              
              let totalFromWarehouses = Object.values(cleanedWhStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
              
              if (totalFromWarehouses === 0 && (Number(variant.stockQuantity) || 0) > 0 && defaultWhId) {
                cleanedWhStock[defaultWhId] = Number(variant.stockQuantity);
                totalFromWarehouses = Number(variant.stockQuantity);
              }

              return {
                ...variant,
                warehouseStock: cleanedWhStock,
                stockQuantity: totalFromWarehouses,
                stock: totalFromWarehouses
              };
            });
            const totalFromVariants = updatedVariants.reduce((sum, v) => sum + (v.stockQuantity || 0), 0);
            return {
              ...updatedProduct,
              variants: updatedVariants,
              stockQuantity: totalFromVariants,
              stock: totalFromVariants,
              inStock: totalFromVariants > 0
            };
          } else {
            const cleanedWhStock: Record<string, number> = {};
            warehouseIds.forEach(id => {
              if (updatedProduct.warehouseStock?.[id] !== undefined) {
                cleanedWhStock[id] = Number(updatedProduct.warehouseStock[id]);
              }
            });

            let totalFromWarehouses = Object.values(cleanedWhStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
            
            if (totalFromWarehouses === 0 && (Number(updatedProduct.stockQuantity) || 0) > 0 && defaultWhId) {
                cleanedWhStock[defaultWhId] = Number(updatedProduct.stockQuantity);
                totalFromWarehouses = Number(updatedProduct.stockQuantity);
            }

            return {
              ...updatedProduct,
              warehouseStock: cleanedWhStock,
              stockQuantity: totalFromWarehouses,
              stock: totalFromWarehouses,
              inStock: totalFromWarehouses > 0
            };
          }
        });

        setSettings(prev => ({ ...prev, products: updatedProducts }));
        showAlert("تمت المزامنة", "تمت موازنة الأرصدة بنجاح وتصحيح التوزيع.", "success");
      }
    );
  };

  const fixProductStock = (productId: string) => {
    const warehouseIds = (settings.warehouses || []).map(w => w.id);
    const defaultWhId = warehouseIds[0];
    
    if (warehouseIds.length === 0) {
        showAlert("خطأ", "يجب إضافة مستودع واحد على الأقل أولاً.", "error");
        return;
    }

    const updatedProducts = settings.products.map(p => {
        if (p.id !== productId) return p;
        let updated = { ...p };
        if (updated.hasVariants && updated.variants) {
            updated.variants = updated.variants.map(v => {
                let vCopy = { ...v, warehouseStock: { ...(v.warehouseStock || {}) } };
                Object.keys(vCopy.warehouseStock).forEach(whId => {
                    if (!warehouseIds.includes(whId)) delete vCopy.warehouseStock![whId];
                });
                let dist = Object.values(vCopy.warehouseStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
                if (dist === 0 && (Number(vCopy.stockQuantity) || 0) > 0) {
                    vCopy.warehouseStock[defaultWhId] = Number(vCopy.stockQuantity);
                    dist = Number(vCopy.stockQuantity);
                }
                vCopy.stockQuantity = dist;
                vCopy.stock = dist;
                return vCopy;
            });
            updated.stockQuantity = updated.variants.reduce((t, v) => t + (v.stockQuantity || 0), 0);
            updated.stock = updated.stockQuantity;
        } else {
            updated.warehouseStock = { ...(updated.warehouseStock || {}) };
            Object.keys(updated.warehouseStock).forEach(whId => {
                if (!warehouseIds.includes(whId)) delete updated.warehouseStock![whId];
            });
            let dist = Object.values(updated.warehouseStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
            if (dist === 0 && (Number(updated.stockQuantity) || 0) > 0) {
                updated.warehouseStock[defaultWhId] = Number(updated.stockQuantity);
                dist = Number(updated.stockQuantity);
            }
            updated.stockQuantity = dist;
            updated.stock = dist;
        }
        updated.inStock = (updated.stockQuantity || 0) > 0;
        return updated;
    });
    setSettings(prev => ({ ...prev, products: updatedProducts }));
    audioSynth.playTone('success');
  };

  const [showPostModal, setShowPostModal] = useState(false);
  const [generatedPost, setGeneratedPost] = useState('');
  
  // States for selective sync
  const [showSelectiveSyncModal, setShowSelectiveSyncModal] = useState(false);
  const [selectableProducts, setSelectableProducts] = useState<Product[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [isFetchingSelectable, setIsFetchingSelectable] = useState(false);

  // States for the new import modal
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<{ products: Product[], errors: string[] } | null>(null);
  const [isParsingCsv, setIsParsingCsv] = useState(false);

  const isPlatformConnected = settings.integration?.platform !== 'none' || Object.values(settings.platformConfigs || {}).some((c: any) => c.isActive);

  const productsNeedingMerchantReview = useMemo(
    () => getProductsNeedingMerchantReview(settings.products, settings.suppliers, settings.partners),
    [settings.products, settings.suppliers, settings.partners]
  );

  const filteredProducts = settings.products.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          p.sku.toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchesSearch) return false;

    if (filterWarehouseId) {
      if (p.hasVariants && p.variants) {
        if (!p.variants.some(v => (v.warehouseStock?.[filterWarehouseId] ?? 0) > 0)) return false;
      } else {
        if ((p.warehouseStock?.[filterWarehouseId] ?? 0) <= 0) return false;
      }
    }

    if (filterMerchantId) {
      if (filterMerchantId === '__store_direct__') {
        if (p.merchantId || (Array.isArray(p.merchantIds) && p.merchantIds.length > 0)) return false;
      } else {
        const merchantObj = (settings.suppliers || []).find(s => s.id === filterMerchantId) || (settings.partners || []).find(p => p.id === filterMerchantId);
        if (!productBelongsToMerchant(p, filterMerchantId, merchantObj?.name)) return false;
      }
    }

    return true;
  });

  // Paginated Products list
  const paginatedProducts = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredProducts, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage);

  // Reset page to 1 when search or warehouse filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterWarehouseId, filterMerchantId]);

  const inventoryFinancials = useMemo(() => {
    let totalStock = 0;
    let totalCostValue = 0;
    let totalSaleValue = 0;

    (settings.products || []).forEach(p => {
      if (p.hasVariants && p.variants && p.variants.length > 0) {
        p.variants.forEach(v => {
          let qty = v.stockQuantity ?? v.stock ?? 0;
          if (filterWarehouseId) {
            qty = v.warehouseStock?.[filterWarehouseId] ?? 0;
          }
          const cost = getLatestProductCost(v.id, settings) || getLatestProductCost(p.id, settings) || (v.costPrice ?? p.costPrice ?? 0);
          const price = v.price ?? p.price ?? 0;
          
          totalStock += qty;
          totalCostValue += qty * cost;
          totalSaleValue += qty * price;
        });
      } else {
        let qty = p.stockQuantity ?? p.stock ?? 0;
        if (filterWarehouseId) {
          qty = p.warehouseStock?.[filterWarehouseId] ?? 0;
        }
        const cost = getLatestProductCost(p.id, settings) || (p.costPrice || 0);
        const price = p.price ?? 0;

        totalStock += qty;
        totalCostValue += qty * cost;
        totalSaleValue += qty * price;
      }
    });

    const potentialProfit = totalSaleValue - totalCostValue;
    const marginPercent = totalSaleValue > 0 ? Math.round((potentialProfit / totalSaleValue) * 100) : 0;

    return {
      totalStock,
      totalCostValue,
      totalSaleValue,
      potentialProfit,
      marginPercent
    };
  }, [settings.products, settings.supplyOrders, filterWarehouseId]);

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const productData = editingProduct || newProduct;

    if (!productData.name || (!productData.hasVariants && !productData.price)) {
        showAlert("بيانات غير مكتملة", "يرجى إدخال اسم المنتج وسعره على الأقل.", "error");
        return;
    }

    // Duplicate Check
    const normalizedName = productData.name.trim().toLowerCase().replace(/\s+/g, ' ');
    const isDuplicate = settings.products.some(p => 
      p.name.trim().toLowerCase().replace(/\s+/g, ' ') === normalizedName && 
      (!editingProduct || p.id !== editingProduct.id)
    );

    if (isDuplicate) {
      showAlert("تكرار المنتج", "يوجد منتج بنفس الاسم بالفعل. يرجى تعديل الاسم أو استخدام المنتج الحالي.", "warning");
      return;
    }

    let finalStock = productData.stockQuantity === undefined ? null : productData.stockQuantity;
    if (productData.hasVariants && productData.variants) {
        finalStock = productData.variants.reduce((sum, v) => sum + (v.stockQuantity || 0), 0);
    }
    
    const finalThumbnail = productData.thumbnail || (productData.images && productData.images[0]) || '';
    // Filter and deduplicate images list, excluding duplicate occurrences of thumbnail
    const rawImages = (productData.images || []).filter(Boolean);
    const uniqueRawImages = Array.from(new Set(rawImages));
    // If user has other gallery images, keep them without repeating the thumbnail
    // If no images exist at all, set empty or finalThumbnail
    const finalImages = uniqueRawImages.length > 0 
        ? uniqueRawImages 
        : (finalThumbnail ? [finalThumbnail] : []);
    const allAvailableImages = Array.from(new Set([finalThumbnail, ...finalImages].filter(Boolean)));
    const rawShippingImages = Array.isArray(productData.shippingImages)
        ? productData.shippingImages.filter(url => allAvailableImages.includes(url))
        : [];
    const finalShippingImages = rawShippingImages.length > 0
        ? Array.from(new Set(rawShippingImages))
        : (finalThumbnail ? [finalThumbnail] : allAvailableImages.slice(0, 1));

    const productToSave: Product = {
        id: productData.id || `prod-${Date.now()}`,
        sku: productData.sku || `SKU-${Date.now()}`,
        name: productData.name!,
        slug: productData.slug?.trim() || generateSlug(productData.name!) || `prod-${Date.now()}`,
        price: productData.price || 0,
        weight: productData.weight || 1,
        costPrice: productData.costPrice || 0,
        stockQuantity: finalStock,
        inStock: finalStock === null || finalStock > 0,
        minStockLevel: productData.minStockLevel || 0,
        collectionId: productData.collectionId || undefined,
        description: productData.description || '',
        images: finalImages,
        thumbnail: finalThumbnail,
        shippingImages: finalShippingImages,
        hasVariants: productData.hasVariants || false,
        options: productData.hasVariants ? (productData.options || []) : [],
        variants: productData.hasVariants ? (productData.variants || []) : [],
        warehouseStock: productData.warehouseStock,
        lastAudited: productData.lastAudited,
        expiryDate: productData.expiryDate,
        
        profitMode: productData.profitMode || 'manual',
        profitPercentage: productData.profitPercentage || 0,
        basePrice: productData.basePrice || 0,
        commissionPercentage: productData.commissionPercentage || 0,
        ownerType: productData.ownerType || (productData.merchantAllocations?.length ? 'shared' : productData.merchantId ? 'merchant' : 'store'),
        merchantId: productData.merchantId || undefined,
        merchantName: (settings.suppliers || []).find(s => s.id === productData.merchantId)?.name || (settings.partners || []).find(p => p.id === productData.merchantId)?.name || productData.merchantName || undefined,
        merchantIds: Array.from(new Set([
          ...(productData.merchantId ? [productData.merchantId] : []),
          ...(Array.isArray(productData.merchantAllocations) ? productData.merchantAllocations.map(a => a.merchantId).filter(Boolean) : []),
          ...(Array.isArray(productData.merchantIds) ? productData.merchantIds.filter(Boolean) : [])
        ])).filter(Boolean),
        merchantAllocations: productData.merchantAllocations || undefined,
        // Legacy support
        useProfitPercentage: productData.profitMode === 'margin',
    };
    
    if (editingProduct) {
        setSettings({ ...settings, products: settings.products.map(p => p.id === editingProduct.id ? productToSave : p) });
        setEditingProduct(null);
        showAlert("تم التحديث", "تم تحديث بيانات المنتج بنجاح!", "success");
    } else {
        setSettings({ ...settings, products: [...settings.products, productToSave] });
        setIsAdding(false);
        // تشغيل الاحتفالات والسمعيات لإضافة منتج جديد
        triggerCelebration('add_product', settings);
        showAlert("تمت الإضافية", "تم إضافة المنتج الجديد إلى القائمة بنجاح!", "success");
    }

    if (forceSync) {
        forceSync();
    }
  };

  const confirmDelete = () => {
    if (productToDelete) {
        // Prevent deletion if linked to orders or supply orders
        const isLinkedToOrders = orders.some(order => order.items?.some(item => item.productId === productToDelete.id));
        const isLinkedToSupplyOrders = settings.supplyOrders?.some(order => order.items?.some(item => item.productId === productToDelete.id));

        if (isLinkedToOrders || isLinkedToSupplyOrders) {
            showAlert(
                "خطأ في الحذف",
                `لا يمكن حذف هذا المنتج لأنه مرتبط بـ ${isLinkedToOrders ? "طلبات عملاء" : ""}${isLinkedToOrders && isLinkedToSupplyOrders ? " و " : ""}${isLinkedToSupplyOrders ? "فواتير توريد" : ""} مسجلة.`,
                "error"
            );
            setProductToDelete(null);
            return;
        }

        // Free storage space by deleting all images associated with this product
        const imagesToDelete = [
            productToDelete.thumbnail,
            ...(productToDelete.images || [])
        ].filter((img): img is string => Boolean(img));

        if (imagesToDelete.length > 0) {
            deleteProductImages(imagesToDelete).catch((err) => {
                console.warn('[STORAGE] Failed to delete product images on delete:', err);
            });
        }

        setSettings({
            ...settings,
            products: settings.products.filter(p => p.id !== productToDelete.id)
        });
        setProductToDelete(null);
        // تشغيل الاحتفالات والسمعيات لحذف منتج
        triggerCelebration('delete_product', settings);
        showAlert("تم الحذف", "تم إزالة المنتج من القائمة وتفريغ صوره من مساحة التخزين بنجاح.", "success");
    }
  };

  const handleGenerateDescription = async (isEdit: boolean) => {
      const targetProduct = isEdit ? editingProduct : newProduct;
      if (!targetProduct?.name || !targetProduct?.price) {
          showAlert("بيانات غير مكتملة", "يرجى إدخال اسم المنتج وسعره أولاً لتتمكن من توليد الوصف بالذكاء الاصطناعي.", "warning");
          return;
      }
      setIsGenerating(true);
      const desc = await generateProductDescription(targetProduct.name, targetProduct.price);
      if (isEdit) {
          setEditingProduct(p => p ? { ...p, description: desc } : null);
      } else {
          setNewProduct(p => ({ ...p, description: desc }));
      }
      setIsGenerating(false);
  };
  
  const handleGeneratePost = async (product: Product) => {
    if (!product.name || !product.price) return;
    setIsGenerating(true);
    const post = await generateSocialMediaPost(product.name, product.description || '', product.price);
    setGeneratedPost(post);
    setShowPostModal(true);
    setIsGenerating(false);
  };

  const handleSync = async () => {
    // Check either the new platformConfigs or the legacy integration settings
    const wuiltConfig = settings.platformConfigs?.['wuilt'] || (settings.integration?.platform === 'wuilt' ? { ...settings.integration, isActive: true } : null);
    
    if (!wuiltConfig || !wuiltConfig.apiKey || wuiltConfig.isActive === false) {
      setSyncStatus({ type: 'error', message: 'بيانات الربط مع Wuilt غير مكتملة أو غير مفعلة. يرجى التحقق من إعدادات الربط في صفحة التطبيقات.' });
      return;
    }

    setIsSyncing(true);
    setSyncStatus({ type: 'idle', message: null });
    try {
      if (!activeStoreId) throw new Error('المتجر النشط غير محدد');
      
      const response = await fetch(`/api/sync/platform/wuilt/${activeStoreId}?type=products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      const result = await response.json();
      
      if (!response.ok) {
        throw new Error(result.error || 'فشلت المزامنة');
      }

      if (result.items && result.items.length > 0) {
          setSettings(prev => {
              const existingMap = new Map(prev.products.map(p => [p.id, p]));
              result.items.forEach((item: any) => existingMap.set(item.id, item as Product));
              return { ...prev, products: Array.from(existingMap.values()) };
          });
      }
      
      const now = new Date();
      setLastSync(now);
      localStorage.setItem('lastProductSync', now.toISOString());

      setSyncStatus({ 
        type: 'success', 
        message: `تمت المزامنة بنجاح! تم معالجة ${result.processed} منتج (تم إضافة ${result.inserted} وتحديث ${result.updated}).` 
      });

      setTimeout(() => {
        setSyncStatus(s => s.type === 'success' ? { ...s, type: 'idle' } : s);
      }, 5000);
    } catch (error: any) {
      setSyncStatus({ type: 'error', message: error.message });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleFetchSelectableProducts = async () => {
    const wuiltConfig = settings.platformConfigs?.['wuilt'] || (settings.integration?.platform === 'wuilt' ? { ...settings.integration, isActive: true } : null);

    if (!wuiltConfig || !wuiltConfig.apiKey || wuiltConfig.isActive === false) {
      showAlert('تعديل الربط مطلوب', 'يرجى ضبط وتفعيل إعدادات الربط مع Wuilt أولاً من صفحة التطبيقات.', 'warning');
      return;
    }

    setIsFetchingSelectable(true);
    setShowSelectiveSyncModal(true);
    try {
      if (!activeStoreId) throw new Error('المتجر النشط غير محدد');
      const response = await fetch(`/api/sync/platform/wuilt/${activeStoreId}/preview?type=products`);
      const text = await response.text();
      
      let result;
      try {
        result = JSON.parse(text);
      } catch (e) {
        console.error(`[DEBUG] JSON parse error in ProductsPage. First 200 chars: ${text.substring(0, 200)}`);
        throw new Error('فشل جلب المنتجات: استجابة غير صالحة من السيرفر');
      }

      if (!response.ok) throw new Error(result.error || 'فشل جلب المنتجات');
      setSelectableProducts(result.items || []);
    } catch (error: any) {
      showAlert('فشل الاتصال', error.message, 'error');
      setShowSelectiveSyncModal(false);
    } finally {
      setIsFetchingSelectable(false);
    }
  };

  const handleImportSelected = async () => {
    if (selectedProductIds.size === 0) {
      showAlert('تنبيه التحديد', 'يرجى اختيار منتج واحد على الأقل للاستيراد.', 'warning');
      return;
    }

    setIsSyncing(true);
    setSyncStatus({ type: 'idle', message: null });
    setShowSelectiveSyncModal(false);

    try {
      if (!activeStoreId) throw new Error('المتجر النشط غير محدد');
      
      const response = await fetch(`/api/sync/platform/wuilt/${activeStoreId}?type=products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          selectedIds: Array.from(selectedProductIds).map(id => id.replace('wuilt-', '')) 
        })
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'فشلت المزامنة');

      if (result.items && result.items.length > 0) {
          setSettings(prev => {
              const existingMap = new Map(prev.products.map(p => [p.id, p]));
              result.items.forEach((item: any) => existingMap.set(item.id, item as Product));
              return { ...prev, products: Array.from(existingMap.values()) };
          });
      }
      
      setSyncStatus({ 
        type: 'success', 
        message: `تم استيراد ${result.processed} منتج بنجاح!` 
      });

      setSelectedProductIds(new Set());
    } catch (error: any) {
      setSyncStatus({ type: 'error', message: error.message });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportCSV = () => {
    const headers = ['name', 'sku', 'price', 'costPrice', 'stockQuantity', 'weight', 'description', 'image_url'];
    const rows = filteredProducts.map(p => [
        `"${p.name.replace(/"/g, '""')}"`,
        p.sku,
        p.price,
        p.costPrice,
        p.stockQuantity,
        p.weight,
        `"${(p.description || '').replace(/"/g, '""').replace(/\n/g, '\\n')}"`,
        `"${(p.images && p.images.length > 0 ? p.images.join('\n') : p.thumbnail || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = "\uFEFF" + headers.join(",") + "\n" + rows.map(e => e.join(",")).join("\n");
    const encodedUri = encodeURI("data:text/csv;charset=utf-8," + csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `products_export_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintInventory = () => {
    let totalStockValue = 0;
    
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    // Filter available stock (quantity > 0)
    const availableStock = filteredProducts.filter(p => (p.stockQuantity || 0) > 0);

    let tableRows = '';
    availableStock.forEach((p, index) => {
        const cost = p.costPrice || 0;
        const qty = p.stockQuantity || 0;
        const itemTotal = cost * qty;
        totalStockValue += itemTotal;
        
        tableRows += `
            <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: center;">${index + 1}</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; font-weight: bold;">${p.name}</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: center; color: #64748b; font-family: monospace;">${p.sku || '-'}</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: #0284c7;">${qty}</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: center;">${cost.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: center; font-weight: bold;">${itemTotal.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
        `;
    });

    const htmlContent = `
        <html dir="rtl" lang="ar">
        <head>
            <title>تقرير جرد المخزون - بسعر التكلفة</title>
            <style>
                body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 30px; color: #334155; margin: 0; }
                .header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid #e2e8f0; padding-bottom: 20px; }
                h1 { color: #0f172a; margin: 0 0 10px 0; font-size: 24px; }
                p.subtitle { color: #64748b; margin: 0; font-size: 14px; }
                table { width: 100%; border-collapse: collapse; margin-bottom: 30px; font-size: 14px; }
                th { background-color: #f8fafc; padding: 12px; border: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: #475569; }
                tbody tr:nth-child(even) { background-color: #f8fafc; }
                .summary-box { background-color: #f1f5f9; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; text-align: left; float: left; min-width: 300px; }
                .summary-box h3 { margin: 0 0 5px 0; color: #0f172a; font-size: 18px; }
                .summary-box p { margin: 0; font-size: 13px; color: #64748b; }
                .footer { clear: both; margin-top: 50px; text-align: center; font-size: 12px; color: #94a3b8; }
                @media print {
                    button { display: none; }
                    body { padding: 0; }
                    .header { margin-top: 0; }
                }
            </style>
        </head>
        <body>
            <div class="header">
                <h1>تقرير البضاعة المتاحة وجرد المخزون (بالتكلفة)</h1>
                <p class="subtitle">تاريخ الطباعة: ${new Date().toLocaleString('ar-EG')}</p>
                <p class="subtitle">عدد الأصناف المتاحة: ${availableStock.length} صنف</p>
            </div>
            
            <table>
                <thead>
                    <tr>
                        <th style="width: 50px;">#</th>
                        <th style="text-align: right;">اسم المنتج / الصنف</th>
                        <th>الباركود / SKU</th>
                        <th>الكمية المتاحة</th>
                        <th>تكلفة الوحدة (ج.م)</th>
                        <th>إجمالي التكلفة (ج.م)</th>
                    </tr>
                </thead>
                <tbody>
                    ${tableRows.length > 0 ? tableRows : '<tr><td colspan="6" style="text-align:center; padding:20px;">لا توجد بضاعة متاحة حالياً</td></tr>'}
                </tbody>
            </table>
            
            <div class="summary-box" dir="rtl">
                <h3>إجمالي قيمة بضاعة المخزون: ${totalStockValue.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م</h3>
                <p>* تم احتساب القيمة بضرب تكلفة كل وحدة في الكمية المتاحة.</p>
            </div>
            
            <div class="footer">
                <button onclick="window.print()" style="padding: 12px 24px; background: #0ea5e9; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 16px; font-weight: bold; margin-bottom: 20px;">🖨️ طباعة التقرير</button>
                <p>تم استخراج هذا التقرير من منظومة عبده ميديا برايم | AbdoMedia Prime</p>
            </div>
            
            <script>
                // Auto trigger print dialog slightly after loading
                setTimeout(() => { window.print(); }, 500);
            </script>
        </body>
        </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  const handleParseCsv = (file: File) => {
    setIsParsingCsv(true);
    setImportPreview(null);
    const reader = new FileReader();

    reader.onload = (event) => {
        const errors: string[] = [];
        const importedProducts: Product[] = [];
        try {
            const text = event.target?.result as string;
            
            // Robust CSV parser to handle newlines in quoted fields
            const parseCSV = (csvText: string) => {
                const result: string[][] = [];
                let row: string[] = [];
                let col = "";
                let inQuotes = false;
                for (let i = 0; i < csvText.length; i++) {
                    const char = csvText[i];
                    if (char === '"') {
                        if (inQuotes && i + 1 < csvText.length && csvText[i + 1] === '"') {
                            col += '"';
                            i++;
                        } else {
                            inQuotes = !inQuotes;
                        }
                    } else if (char === ',' && !inQuotes) {
                        row.push(col);
                        col = "";
                    } else if ((char === '\n' || char === '\r') && !inQuotes) {
                        row.push(col);
                        if (row.length > 0 && row.some(s => s.trim() !== "")) result.push(row);
                        row = [];
                        col = "";
                        if (char === '\r' && i + 1 < csvText.length && csvText[i + 1] === '\n') i++;
                    } else {
                        col += char;
                    }
                }
                if (col || row.length > 0) {
                    row.push(col);
                    if (row.some(s => s.trim() !== "")) result.push(row);
                }
                return result;
            };

            const rows = parseCSV(text);
            
            if (rows.length < 2) {
                setImportPreview({ products: [], errors: ['الملف فارغ أو لا يحتوي على بيانات.'] });
                setIsParsingCsv(false);
                return;
            }

            const headerRow = rows[0].map(h => h.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/"/g, '').replace(/_/g, ''));
            
            const headerMap: { [key: string]: number } = {};
            const fieldMap: { [csvHeader: string]: string } = {
                'productname': 'name', 'name': 'name', 'product_name': 'name',
                'price': 'price', 'productprice': 'price', 'product_price': 'price',
                'sku': 'sku', 'productsku': 'sku', 'product_sku': 'sku',
                'costprice': 'costPrice', 'cost_price': 'costPrice', 'cost': 'costPrice',
                'stockquantity': 'stockQuantity', 'stock_quantity': 'stockQuantity', 'quantity': 'stockQuantity', 'stock': 'stockQuantity',
                'weight': 'weight', 'product_weight': 'weight',
                'description': 'description',
                'imageurl': 'image_url', 'images': 'image_url', 'image_url': 'image_url'
            };

            headerRow.forEach((h, index) => {
                if (fieldMap[h]) {
                    headerMap[fieldMap[h]] = index;
                }
            });

            if (headerMap.name === undefined || headerMap.price === undefined) {
                 errors.push(`الأعمدة المطلوبة (name, price) غير موجودة. الأعمدة المكتشفة: ${headerRow.join(', ')}`);
            } else {
                for (let i = 1; i < rows.length; i++) {
                    const cells = rows[i];
                    
                    const name = cells[headerMap.name]?.trim() || '';
                    const priceStr = cells[headerMap.price]?.trim() || '';

                    if (!name) { errors.push(`الصف ${i + 1}: اسم المنتج مفقود.`); continue; }
                    if (!priceStr) { errors.push(`الصف ${i + 1}: سعر المنتج مفقود.`); continue; }

                    const price = parseFloat(priceStr);
                    if (isNaN(price)) { errors.push(`الصف ${i + 1}: السعر غير صالح.`); continue; }

                    let sku = `SKU-${Date.now()}-${i}`;
                    if (headerMap.sku !== undefined && cells[headerMap.sku]?.trim()) {
                        sku = cells[headerMap.sku].trim();
                    }

                    let costPrice = 0;
                    if (headerMap.costPrice !== undefined && cells[headerMap.costPrice]?.trim()) {
                        const parsedCost = parseFloat(cells[headerMap.costPrice]);
                        if (!isNaN(parsedCost)) costPrice = parsedCost;
                    }

                    let stockQuantity: number | null = 100;
                    if (headerMap.stockQuantity !== undefined && cells[headerMap.stockQuantity]?.trim()) {
                        const parsedStock = parseFloat(cells[headerMap.stockQuantity]);
                        if (!isNaN(parsedStock)) stockQuantity = parsedStock;
                    }

                    let weight = 1;
                    if (headerMap.weight !== undefined && cells[headerMap.weight]?.trim()) {
                        const parsedWeight = parseFloat(cells[headerMap.weight]);
                        if (!isNaN(parsedWeight)) weight = parsedWeight;
                    }

                    let thumbnail = '';
                    let images: string[] = [];
                    const imageUrlIndex = headerMap['image_url'];
                    if (imageUrlIndex !== undefined && cells[imageUrlIndex]) {
                        const urls = cells[imageUrlIndex].split(/\r?\n/).map(u => u.trim()).filter(Boolean);
                        if (urls.length > 0) {
                            thumbnail = urls[0];
                            images = urls;
                        }
                    }

                    importedProducts.push({
                        id: `imported-${Date.now()}-${i}`,
                        name,
                        price,
                        description: headerMap.description !== undefined ? cells[headerMap.description] || '' : '',
                        thumbnail,
                        images,
                        sku,
                        costPrice,
                        stockQuantity,
                        weight,
                        hasVariants: false, options: [], variants: [], inStock: (stockQuantity === null || stockQuantity > 0),
                    });
                }
            }
        } catch (err) {
            console.error(err);
            errors.push('حدث خطأ غير متوقع أثناء تحليل الملف.');
        } finally {
            setImportPreview({ products: importedProducts, errors });
            setIsParsingCsv(false);
        }
    };

    reader.onerror = () => {
      setImportPreview({ products: [], errors: ['لا يمكن قراءة الملف.'] });
      setIsParsingCsv(false);
    };

    reader.readAsText(file, 'UTF-8');
  };
  
  const handleConfirmImport = () => {
    if (!importPreview || importPreview.products.length === 0) return;

    setSettings(prev => ({
        ...prev,
        products: [...prev.products, ...importPreview.products]
    }));

    setIsImportModalOpen(false);
    setImportPreview(null);
    
    setSyncStatus({ type: 'success', message: `تم استيراد ${importPreview.products.length} منتج بنجاح!` });
    setTimeout(() => setSyncStatus(s => s.type === 'success' ? { ...s, type: 'idle' } : s), 5000);
  };
  
  const handleDownloadTemplate = () => {
    const headers = ['name', 'sku', 'price', 'costPrice', 'stockQuantity', 'weight', 'description', 'image_url'];
    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + headers.join(",");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "product_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const openAddModal = () => {
    setNewProduct({
      sku: '',
      name: '',
      price: 0,
      weight: 1,
      costPrice: 0,
      stockQuantity: 10,
      collectionId: '',
      description: '',
      images: [],
      thumbnail: '',
      shippingImages: [],
      hasVariants: false,
      options: [],
      variants: [],
      profitMode: 'manual',
      profitPercentage: 0,
      basePrice: 0,
      commissionPercentage: 0,
      ownerType: (filterMerchantId && filterMerchantId !== '__store_direct__') ? 'merchant' : 'store',
      merchantId: (filterMerchantId && filterMerchantId !== '__store_direct__') ? filterMerchantId : undefined,
      merchantIds: [],
      merchantAllocations: []
    });
    setIsAdding(true);
  };

  const openEditModal = (product: Product) => {
    const allProductImgs = Array.from(new Set([product.thumbnail, ...(product.images || [])].filter(Boolean))) as string[];
    const initialShippingImgs = Array.isArray(product.shippingImages) && product.shippingImages.length > 0
      ? product.shippingImages.filter(u => allProductImgs.includes(u))
      : (product.thumbnail ? [product.thumbnail] : allProductImgs.slice(0, 1));
    const productToEdit = {
        ...product,
        collectionId: product.collectionId ?? '',
        description: product.description ?? '',
        thumbnail: product.thumbnail ?? '',
        images: product.images ?? [],
        shippingImages: initialShippingImgs,
        profitMode: product.profitMode || (product.useProfitPercentage ? 'margin' : 'manual'),
        profitPercentage: product.profitPercentage ?? 0,
        basePrice: product.basePrice ?? 0,
        commissionPercentage: product.commissionPercentage ?? 0,
        merchantId: product.merchantId || undefined,
        merchantIds: product.merchantIds || [],
        merchantAllocations: Array.isArray(product.merchantAllocations) ? product.merchantAllocations : []
    };
    setEditingProduct(productToEdit);
  };
  
  const closeModal = () => {
      setIsAdding(false);
      setEditingProduct(null);
  };


  return (
    <motion.div
      className="space-y-6 text-right pb-12"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* 🚀 Dynamic Premium Products Hero Banner */}
      <motion.div 
        variants={itemVariants} 
        className="relative overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-slate-900 via-[#0f1d2e] to-indigo-950 text-white p-7 sm:p-9 shadow-xl border border-indigo-500/20"
      >
        <div className="absolute top-0 left-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none -translate-x-1/3 -translate-y-1/3" />
        <div className="absolute bottom-0 right-0 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none translate-x-1/4 translate-y-1/4" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 text-xs font-black border border-indigo-500/30 backdrop-blur-md">
                <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                المخزون متصل ومراقب لحظياً
              </span>
              <span className="px-3 py-1 rounded-full bg-white/10 text-slate-200 text-xs font-bold border border-white/10 backdrop-blur-md">
                {(settings.products || []).length} منتج مسجل
              </span>
              {lastSync && (
                <span className="text-xs text-slate-300/80 font-medium flex items-center gap-1">
                  <Clock size={13} className="text-amber-400" />
                  آخر مزامنة: {lastSync.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>

            <div className="space-y-1">
              <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white leading-tight flex items-center gap-3">
                <span>كتالوج المنتجات وإدارة المخزون</span>
              </h1>
              <p className="text-xs sm:text-sm font-medium text-slate-300/90 max-w-2xl leading-relaxed">
                منظومة متكاملة لضبط تكاليف وأسعار الأصناف، تتبع الجرد والمستودعات بدقة، وربط المبيعات بالمخزون لحظياً.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isPlatformConnected ? (
              <button
                onClick={handleSync}
                disabled={isSyncing}
                className="px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs sm:text-sm font-black shadow-lg shadow-emerald-900/30 transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-wait flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw size={16} className={isSyncing ? 'animate-spin' : ''} />
                <span>{isSyncing ? 'جاري المزامنة...' : 'مزامنة المنتجات'}</span>
              </button>
            ) : (
              <button 
                onClick={openAddModal}
                className="px-5 py-3 rounded-2xl bg-indigo-500 hover:bg-indigo-600 text-white text-xs sm:text-sm font-black shadow-lg shadow-indigo-900/30 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus size={18} />
                <span>+ إضافة منتج جديد</span>
              </button>
            )}

            <button 
              onClick={() => setIsMediaLibraryOpen(true)} 
              className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-bold border border-white/10 transition-all backdrop-blur-md flex items-center justify-center gap-2 cursor-pointer"
              title="مكتبة الصور السحابية Cloudflare R2"
            >
              <Images size={16} className="text-indigo-400" />
              <span>مكتبة الصور (R2)</span>
            </button>

            <button 
              onClick={() => setIsImportModalOpen(true)} 
              className="px-3.5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/10 transition-all backdrop-blur-md flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <FileUp size={15} />
              <span>استيراد</span>
            </button>

            <button 
              onClick={handleExportCSV} 
              className="px-3.5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/10 transition-all backdrop-blur-md flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download size={15} />
              <span>تصدير</span>
            </button>

            <button 
              onClick={handlePrintInventory} 
              className="px-3.5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/10 transition-all backdrop-blur-md flex items-center justify-center gap-1.5 cursor-pointer"
              title="طباعة المخزون بسعر التكلفة"
            >
              <Printer size={15} />
              <span>طباعة الجرد</span>
            </button>
          </div>
        </div>
      </motion.div>

      {syncStatus.type !== 'idle' && (
        <motion.div variants={itemVariants} className={`p-4 rounded-lg flex items-center gap-3 ${syncStatus.type === 'success' ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300' : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300'}`}>
          {syncStatus.type === 'success' ? <CheckCircle size={20} /> : <AlertCircle size={20} />}
          <span className="font-bold text-sm">{syncStatus.message}</span>
        </motion.div>
      )}

      {productsNeedingMerchantReview.length > 0 && (
        <motion.div variants={itemVariants} className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle size={20} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-black text-sm">يوجد {productsNeedingMerchantReview.length} منتج يحتاج مراجعة صاحب البضاعة</p>
              <p className="text-xs font-bold mt-1 text-amber-800/80 dark:text-amber-300/80">
                يوجد أكثر من وكيل بنفس الاسم؛ لم يتم الربط تلقائيًا لتجنب خلط المخزون والحسابات. افتح المنتج واختر الوكيل الصحيح يدويًا.
              </p>
              <p className="text-[11px] mt-1 text-amber-700/70 dark:text-amber-300/70 truncate max-w-xl">
                {productsNeedingMerchantReview.slice(0, 3).map(product => product.name).join('، ')}{productsNeedingMerchantReview.length > 3 ? '، ...' : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSearchTerm(productsNeedingMerchantReview[0]?.name || '')}
            className="shrink-0 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black transition-colors"
          >
            عرض أول منتج للمراجعة
          </button>
        </motion.div>
      )}

      <SmartInventoryHubNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        productsCount={(settings.products || []).length}
        criticalCount={(settings.products || []).filter(p => (p.stockQuantity ?? p.stock ?? 0) === 0 || (p.minStockLevel && (p.stockQuantity ?? 0) <= p.minStockLevel)).length}
      />

      {activeTab !== 'catalog' ? (
        <SmartInventoryHubContent
          activeTab={activeTab}
          settings={settings}
          setSettings={setSettings}
          orders={orders || []}
        />
      ) : (
        <>
      {/* Inventory Financial Health Indicators Bento Bar */}
      <motion.div variants={itemVariants} className="grid grid-cols-2 lg:grid-cols-5 gap-4 my-6">
        {/* Total Cost Value / Assets invested */}
        <div className="surface-card p-5 space-y-1 text-right relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-[11px] sm:text-xs font-black text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                <Layers size={14} />
              </span>
              رأس المال المستثمر
            </p>
            <button onClick={toggleInventoryValue} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer" title={showInventoryValue ? "إخفاء التفاصيل المالية" : "إظهار التفاصيل المالية"}>
              {showInventoryValue ? <Eye size={15} className="text-indigo-600 dark:text-indigo-400" /> : <EyeOff size={15} className="text-slate-400" />}
            </button>
          </div>
          {showInventoryValue ? (
            <p className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
              {inventoryFinancials.totalCostValue.toLocaleString()} <span className="text-[11px] font-bold text-slate-400">ج.م</span>
            </p>
          ) : (
            <p className="text-lg sm:text-xl font-black text-slate-400 dark:text-slate-500 tracking-widest">
              •••••• <span className="text-[11px] font-bold">ج.م</span>
            </p>
          )}
          <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-medium">إجمالي تكلفة شراء المخزون الحالي</span>
        </div>

        {/* Total Retail Value */}
        <div className="surface-card p-5 space-y-1 text-right relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-[11px] sm:text-xs font-black text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <DollarSign size={14} />
              </span>
              القيمة البيعية المتوقعة
            </p>
            <button onClick={toggleInventoryValue} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer" title={showInventoryValue ? "إخفاء التفاصيل المالية" : "إظهار التفاصيل المالية"}>
              {showInventoryValue ? <Eye size={15} className="text-emerald-600 dark:text-emerald-400" /> : <EyeOff size={15} className="text-slate-400" />}
            </button>
          </div>
          {showInventoryValue ? (
            <p className="text-lg sm:text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums tracking-tight">
              {inventoryFinancials.totalSaleValue.toLocaleString()} <span className="text-[11px] font-bold text-slate-400">ج.م</span>
            </p>
          ) : (
            <p className="text-lg sm:text-xl font-black text-slate-400 dark:text-slate-500 tracking-widest">
              •••••• <span className="text-[11px] font-bold">ج.م</span>
            </p>
          )}
          <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-medium">إجمالي سعر بيع كافة حبات المخزون</span>
        </div>

        {/* Projected Profit */}
        <div className="surface-card p-5 space-y-1 text-right relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-[11px] sm:text-xs font-black text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <Wand2 size={14} />
              </span>
              الأرباح المتوقعة
            </p>
            <button onClick={toggleInventoryValue} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer" title={showInventoryValue ? "إخفاء التفاصيل المالية" : "إظهار التفاصيل المالية"}>
              {showInventoryValue ? <Eye size={15} className="text-amber-500 dark:text-amber-400" /> : <EyeOff size={15} className="text-slate-400" />}
            </button>
          </div>
          {showInventoryValue ? (
            <p className="text-lg sm:text-xl font-black text-amber-600 dark:text-amber-400 tabular-nums tracking-tight">
              {inventoryFinancials.potentialProfit.toLocaleString()} <span className="text-[11px] font-bold text-slate-400">ج.م</span>
            </p>
          ) : (
            <p className="text-lg sm:text-xl font-black text-slate-400 dark:text-slate-500 tracking-widest">
              •••••• <span className="text-[11px] font-bold">ج.م</span>
            </p>
          )}
          <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-medium">صافي الربح المتوقع عند البيع</span>
        </div>

        {/* Profit Margin Ratio */}
        <div className="surface-card p-5 space-y-1 text-right relative overflow-hidden group">
          <p className="text-[11px] sm:text-xs font-black text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Percent size={14} />
            </span>
            متوسط هامش الربح
          </p>
          <p className="text-lg sm:text-xl font-black text-blue-600 dark:text-blue-400 tabular-nums tracking-tight">
            {inventoryFinancials.marginPercent}%
          </p>
          <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-medium">نسبة الربح من سعر البيع التقديري</span>
        </div>

        {/* Total Stocked Pieces */}
        <button onClick={() => setSearchTerm('')} className="col-span-2 lg:col-span-1 surface-card p-5 space-y-1 text-right hover:border-indigo-400 dark:hover:border-indigo-500/50 transition-all cursor-pointer">
          <p className="text-[11px] sm:text-xs font-black text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
              <Package size={14} />
            </span>
            إجمالي عدد القطع
          </p>
          <p className="text-lg sm:text-xl font-black text-slate-800 dark:text-slate-100 tabular-nums tracking-tight">
            {inventoryFinancials.totalStock.toLocaleString()} <span className="text-[11px] font-bold text-slate-400">قطعة</span>
          </p>
          <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-medium">عدد كل القطع والبدائل في المستودع</span>
        </button>
      </motion.div>

      <motion.div variants={itemVariants} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden transition-colors relative">
         {isSyncing && (
            <div className="absolute inset-0 bg-white/80 dark:bg-slate-900/80 z-20 flex flex-col items-center justify-center gap-4 backdrop-blur-sm animate-in fade-in duration-200">
                <RefreshCw size={40} className="animate-spin text-indigo-500" />
                <p className="font-bold text-lg text-indigo-600 dark:text-indigo-400">جاري تحديث قائمة المنتجات...</p>
                <p className="text-sm text-slate-500">قد يستغرق هذا بضع لحظات</p>
            </div>
        )}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex flex-col sm:flex-row gap-3 justify-between items-center">
          <div className="relative w-full sm:max-w-md">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
            <input
              type="text"
              placeholder="بحث بالاسم أو SKU..."
              className="w-full pr-10 pl-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:focus:ring-indigo-400 transition-all dark:text-white font-medium text-sm text-right"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            {(settings.warehouses || []).length > 0 && (
              <div className="w-full sm:w-auto flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">المخزن:</span>
                <select
                  value={filterWarehouseId}
                  onChange={(e) => setFilterWarehouseId(e.target.value)}
                  className="w-full sm:w-44 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:focus:ring-indigo-400 font-bold text-xs text-slate-700 dark:text-slate-200 select-none cursor-pointer"
                >
                  <option value="">عرض كل المخازن 🏢</option>
                  {(settings.warehouses || []).map(wh => (
                    <option key={wh.id} value={wh.id}>{wh.name}</option>
                  ))}
                </select>
              </div>
            )}

            {((settings.suppliers || []).length > 0 || (settings.partners || []).length > 0) && (
              <div className="w-full sm:w-auto flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">صاحب البضاعة:</span>
                <select
                  value={filterMerchantId}
                  onChange={(e) => setFilterMerchantId(e.target.value)}
                  className="w-full sm:w-48 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400 font-bold text-xs text-slate-700 dark:text-slate-200 select-none cursor-pointer"
                >
                  <option value="">كافة الأصناف (الكل) 📦</option>
                  <option value="__store_direct__">بضاعة المتجر فقط (بدون موكل) 🏬</option>
                  {(settings.suppliers || []).map(s => (
                    <option key={s.id} value={s.id}>موكل: {s.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Table for desktop */}
        <div className="overflow-x-auto hidden md:block">
          <table className="w-full text-right">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-sm font-semibold border-b border-slate-200 dark:border-slate-700">
                <th className="px-6 py-4"></th>
                <th className="px-6 py-4">المنتج</th>
                <th className="px-6 py-4">القسم</th>
                <th className="px-6 py-4">SKU</th>
                <th className="px-6 py-4">
                  {filterWarehouseId 
                    ? `المخزون (${settings.warehouses.find(w => w.id === filterWarehouseId)?.name || ''})` 
                    : 'المخزون (الإجمالي)'
                  }
                </th>
                <th className="px-6 py-4">سعر التكلفة</th>
                <th className="px-6 py-4">سعر البيع</th>
                <th className="px-6 py-4">هامش الربح</th>
                <th className="px-6 py-4 text-left">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-slate-400 dark:text-slate-600">
                    <div className="flex flex-col items-center gap-2">
                      <Package size={40} className="text-slate-205 dark:text-slate-700" />
                      <p>لا توجد منتجات تطابق شروط التصفية الحالية.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedProducts.map(product => {
                  const collection = settings.collections.find(c => c.id === product.collectionId);
                  const isExpanded = expandedProductId === product.id;
                  
                  const isDuplicateName = settings.products.some(p => 
                    p.id !== product.id && 
                    p.name.trim().toLowerCase() !== '' &&
                    p.name.trim().toLowerCase().replace(/\s+/g, ' ') === product.name.trim().toLowerCase().replace(/\s+/g, ' ')
                  );

                  const isDuplicateSKU = settings.products.some(p => 
                    p.id !== product.id && 
                    p.sku && product.sku &&
                    p.sku.trim().toLowerCase() === product.sku.trim().toLowerCase()
                  );

                  const isDuplicate = isDuplicateName || isDuplicateSKU;

                  // Calculate distributed stock vs total (counting only active warehouses)
                  const warehouseIds = (settings.warehouses || []).map(w => w.id);
                  let distributedStock = 0;
                  if (product.hasVariants && product.variants) {
                    distributedStock = product.variants.reduce((total, v) => {
                      return total + warehouseIds.reduce((sum, id) => sum + (v.warehouseStock?.[id] || 0), 0);
                    }, 0);
                  } else {
                    distributedStock = warehouseIds.reduce((sum, id) => sum + (product.warehouseStock?.[id] || 0), 0);
                  }

                  const hasStockInconsistency = Number(product.stockQuantity || 0) !== distributedStock;
                  
                  const displayStock = (() => {
                    if (product.stockQuantity === null || product.stockQuantity === undefined) return null;
                    if (filterWarehouseId) {
                      if (product.hasVariants && product.variants) {
                        return product.variants.reduce((total, v) => total + (v.warehouseStock?.[filterWarehouseId] || 0), 0);
                      } else {
                        return product.warehouseStock?.[filterWarehouseId] ?? 0;
                      }
                    }
                    return product.stockQuantity;
                  })();
                  
                  const costVal = Number(product.costPrice ?? 0);
                  const priceVal = Number(product.price ?? 0);
                  const profitVal = priceVal - costVal;
                  const marginPct = priceVal > 0 ? ((profitVal / priceVal) * 100).toFixed(1) : '0';

                  return (
                  <React.Fragment key={product.id}>
                    <tr className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors group ${isExpanded ? 'bg-indigo-50/20 dark:bg-indigo-900/10' : ''} ${isDuplicate ? 'bg-amber-50/30 dark:bg-amber-900/10' : ''}`}>
                      <td className="px-6 py-2">
                        <ProductImage 
                          src={product.thumbnail || product.images?.[0]} 
                          alt={product.name} 
                          containerClassName="w-12 h-12 rounded-lg border-2 border-slate-200 dark:border-slate-700 shadow-xs" 
                          fallbackIconSize={20} 
                        />
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <div className="font-bold text-slate-800 dark:text-slate-200">{product.name}</div>
                          {(!product.lastAudited || Object.keys(product.lastAudited).length === 0) && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-amber-50 text-amber-600 border border-amber-100 dark:bg-amber-900/30 dark:border-amber-800 dark:text-amber-400 rounded-md font-bold flex items-center gap-1" title="لم يتم جرد هذا المنتج من قبل">
                              <AlertCircle size={10} />
                              جرد مطلوب
                            </span>
                          )}
                          {isDuplicate && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-700 border border-amber-200 dark:bg-amber-900/30 dark:border-amber-800 dark:text-amber-400 rounded-md font-bold flex items-center gap-1" title={isDuplicateSKU ? "مكرر بنفس الكود (SKU)" : "مكرر بنفس الاسم"}>
                              <AlertCircle size={10} />
                              مكرر
                            </span>
                          )}
                          {product.id.startsWith('wuilt-') && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-rose-50 text-rose-600 border border-rose-100 rounded-md font-bold flex items-center gap-1">
                              <img src="https://wuilt.com/favicon.ico" className="w-2.5 h-2.5" referrerPolicy="no-referrer" />
                              ويلت
                            </span>
                          )}
                          {product.merchantId && (() => {
                            const merchant = (settings.suppliers || []).find(s => s.id === product.merchantId) || (settings.partners || []).find(p => p.id === product.merchantId);
                            const mName = merchant?.name || product.merchantId;
                            return (
                              <span className="text-[10px] px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300 rounded-md font-bold flex items-center gap-1">
                                <HandCoins size={10} />
                                موكل: {mName}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {product.hasVariants && <span className="text-[10px] bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 px-1.5 py-0.5 rounded font-bold">{product.variants.length} متغيرات</span>}
                          <button 
                            type="button"
                            onClick={() => setExpandedProductId(isExpanded ? null : product.id)}
                            className={`text-[10px] flex items-center gap-1 px-2 py-0.5 rounded font-extrabold transition-all border ${isExpanded ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-indigo-50 text-indigo-700 border-indigo-100 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-400 dark:border-indigo-900/50 dark:hover:bg-indigo-900'}`}
                          >
                            🏢 مخازن المنتج ({distributedStock})
                          </button>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {collection ? (
                            <span className="text-xs font-bold px-2 py-1 bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 rounded-lg">{collection.name}</span>
                        ) : (
                            <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2 text-sm font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 w-fit px-2 py-1 rounded">
                          <Barcode size={14} />
                          {product.sku}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {displayStock === null ? (
                           <span className="px-2 py-1 text-xs font-bold text-emerald-700 bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-900/50 rounded-full border border-emerald-200 dark:border-emerald-800">متاح دائماً</span>
                        ) : displayStock > 0 ? (
                           <div className="flex flex-col gap-1">
                               <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 min-w-[32px] text-center">{displayStock}</span>
                                  {displayStock < 5 && <span className="text-[10px] text-red-600 bg-red-50 border border-red-100 px-2 py-0.5 rounded-full font-bold">منخفض</span>}
                               </div>
                           </div>
                        ) : (
                           <div className="flex flex-col gap-1">
                              <span className="px-2 py-1 text-xs font-bold text-red-700 bg-red-100 dark:text-red-300 dark:bg-red-900/50 rounded-full border border-red-200 dark:border-red-800 w-fit">نفذ</span>
                           </div>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-slate-700 dark:text-slate-300 font-mono font-bold text-xs">
                          {costVal > 0 ? `${costVal.toLocaleString()} ج.م` : '-'}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-indigo-600 dark:text-indigo-400 font-bold text-sm">{priceVal.toLocaleString()} ج.م</div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-emerald-600 dark:text-emerald-400 font-extrabold text-xs">
                          {profitVal > 0 ? `+${profitVal.toLocaleString()} ج.م (${marginPct}%)` : '-'}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className={`flex items-center gap-2 justify-end opacity-0 group-hover:opacity-100 transition-opacity`}>
                          <button
                            type="button"
                            onClick={() => {
                              const pUrl = `${window.location.origin}${getProductUrl(product, activeStoreId || undefined)}`;
                              navigator.clipboard.writeText(pUrl);
                              alert(`تم نسخ رابط المنتج المباشر بنجاح:\n${pUrl}`);
                            }}
                            className="p-2 text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 rounded-lg transition-all cursor-pointer"
                            title="نسخ رابط صفحة المنتج ومشاركتها مع العملاء"
                          >
                            <ExternalLink size={18} />
                          </button>
                          {(product.thumbnail || product.images?.[0]) && (
                            <button
                              type="button"
                              onClick={() => {
                                const imgUrl = product.thumbnail || product.images?.[0] || '';
                                navigator.clipboard.writeText(imgUrl);
                                showAlert("تم النسخ", `تم نسخ رابط صورة المنتج المباشر بنجاح:\n${imgUrl}`, "success");
                              }}
                              className="p-2 text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded-lg transition-all cursor-pointer"
                              title="نسخ رابط صورة المنتج السحابي"
                            >
                              <Copy size={18} />
                            </button>
                          )}
                          <button onClick={() => handleGeneratePost(product)} disabled={isGenerating} className="p-2 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-lg transition-all" title="إنشاء منشور تسويقي">
                            <Wand2 size={18} />
                          </button>
                          <button 
                            onClick={() => openEditModal(product)}
                            className="p-2 text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded-lg transition-all"
                            title="تعديل المنتج"
                          >
                            <Edit3 size={18} />
                          </button>
                          <button 
                            onClick={() => setProductToDelete(product)}
                            className="p-2 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-all"
                            title="حذف المنتج"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    
                    {/* Warehouse detail expansion */}
                    {isExpanded && (
                      <tr>
                        <td colSpan={9} className="px-6 py-4 bg-slate-50/70 dark:bg-slate-900/30 border-t border-b border-slate-200 dark:border-slate-800 text-right">
                          <motion.div 
                            initial={{ opacity: 0, y: -10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.15 }}
                            className="space-y-4"
                          >
                            <div className="flex items-center justify-between border-b pb-2 border-slate-200 dark:border-slate-800">
                              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                                <span className="bg-indigo-600 w-1.5 h-3 rounded"></span>
                                <span>توزيع مخزون المنتج: {product.name} ({product.sku})</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button 
                                  type="button"
                                  onClick={() => setSelectedProductForSalesLog(product)}
                                  className="text-xs bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-400 px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 border border-emerald-100/50 dark:border-emerald-800/50"
                                >
                                  <FileText size={14} />
                                  سجل المبيعات
                                </button>
                                <button 
                                  type="button"
                                  onClick={() => openEditModal(product)}
                                  className="text-xs bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-400 px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 border border-indigo-100/50 dark:border-indigo-900/50"
                                >
                                  ✏️ تعديل تفصيلي في المستودعات
                                </button>
                              </div>
                            </div>

                            {(!settings.warehouses || settings.warehouses.length === 0) ? (
                              <div className="text-center py-4 text-slate-400 dark:text-slate-500">
                                <p className="text-sm font-bold">⚠️ لم يتم إضافة مستودعات إضافية بعد.</p>
                                <p className="text-xs mt-1">يرجى تسجيل مستودعاتك في صفحة “الموردين والمستودعات” لتتمكن من تعيين مخزون مخصص لكل مستودع.</p>
                              </div>
                            ) : (
                              <div>
                                {!product.hasVariants ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                    {settings.warehouses.map(wh => {
                                      const stock = product.warehouseStock?.[wh.id] ?? 0;
                                      return (
                                        <div key={wh.id} className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between gap-4">
                                          <div className="min-w-0">
                                            <p className="font-bold text-xs text-slate-800 dark:text-slate-200 truncate">{wh.name}</p>
                                            <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">{wh.location || 'بدون تفاصيل عنوان'}</p>
                                          </div>
                                          <div className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${stock > 0 ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-100/50 dark:border-emerald-900/30' : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-600'}`}>
                                            {stock} {stock > 0 ? 'قطعة' : 'فارغ'}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <div className="space-y-2">
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">تفاصيل المتغيرات والألوان والمقاسات حسب كل مستودع:</p>
                                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-850">
                                      <table className="w-full text-xs text-right">
                                        <thead className="bg-slate-100/60 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                          <tr>
                                            <th className="p-2.5 font-extrabold">المتغير</th>
                                            {settings.warehouses.map(wh => (
                                              <th key={wh.id} className="p-2.5 font-extrabold text-center">{wh.name}</th>
                                            ))}
                                            <th className="p-2.5 font-extrabold text-center bg-indigo-50/50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-400">إجمالي كمية المتغير</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                          {(product.variants || []).map((v, idx) => (
                                            <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/10">
                                              <td className="p-2.5 font-bold text-slate-700 dark:text-slate-300">
                                                {Object.values(v.options || {}).join(' / ') || v.sku}
                                              </td>
                                              {settings.warehouses.map(wh => {
                                                const stock = v.warehouseStock?.[wh.id] ?? 0;
                                                return (
                                                  <td key={wh.id} className="p-2.5 text-center">
                                                    <span className={`inline-block px-2.5 py-0.5 rounded-md font-extrabold text-xs ${stock > 0 ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400' : 'text-slate-300 dark:text-slate-700'}`}>
                                                      {stock}
                                                    </span>
                                                  </td>
                                                );
                                              })}
                                              <td className="p-2.5 text-center font-black text-slate-800 dark:text-slate-200 bg-indigo-50/20 dark:bg-indigo-900/5">
                                                {v.stockQuantity}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </motion.div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                )})
              )}
            </tbody>
          </table>
        </div>
        
        {/* Cards for mobile */}
        <div className="md:hidden p-3 space-y-3">
          {filteredProducts.length === 0 ? (
            <div className="px-6 py-12 text-center text-slate-400 dark:text-slate-600">
              <div className="flex flex-col items-center gap-2">
                <Package size={40} className="text-slate-200 dark:text-slate-700" />
                <p>لا توجد منتجات.</p>
              </div>
            </div>
          ) : (
            paginatedProducts.map(product => {
              const collection = settings.collections.find(c => c.id === product.collectionId);
              const isExpanded = expandedProductId === product.id;
              
              const isDuplicateName = settings.products.some(p => 
                p.id !== product.id && 
                p.name.trim().toLowerCase() !== '' &&
                p.name.trim().toLowerCase().replace(/\s+/g, ' ') === product.name.trim().toLowerCase().replace(/\s+/g, ' ')
              );

              const isDuplicateSKU = settings.products.some(p => 
                p.id !== product.id && 
                p.sku && product.sku &&
                p.sku.trim().toLowerCase() === product.sku.trim().toLowerCase()
              );

              const isDuplicate = isDuplicateName || isDuplicateSKU;

              // Calculate distributed stock vs total (counting only active warehouses)
              const warehouseIdsForMobile = (settings.warehouses || []).map(w => w.id);
              let distributedStockForMobile = 0;
              if (product.hasVariants && product.variants) {
                distributedStockForMobile = product.variants.reduce((total, v) => {
                  return total + warehouseIdsForMobile.reduce((sum, id) => sum + (v.warehouseStock?.[id] || 0), 0);
                }, 0);
              } else {
                distributedStockForMobile = warehouseIdsForMobile.reduce((sum, id) => sum + (product.warehouseStock?.[id] || 0), 0);
              }
              const hasStockInconsistencyForMobile = Number(product.stockQuantity || 0) !== distributedStockForMobile;

              const displayStockForMobile = (() => {
                if (product.stockQuantity === null || product.stockQuantity === undefined) return null;
                if (filterWarehouseId) {
                  if (product.hasVariants && product.variants) {
                    return product.variants.reduce((total, v) => total + (v.warehouseStock?.[filterWarehouseId] || 0), 0);
                  } else {
                    return product.warehouseStock?.[filterWarehouseId] ?? 0;
                  }
                }
                return product.stockQuantity;
              })();

              return (
                <div key={product.id} className={`bg-white dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 shadow-sm text-right ${isDuplicate ? 'border-amber-400 bg-amber-50/10 dark:border-amber-900/50 dark:bg-amber-900/10' : ''}`} dir="rtl">
                  <div className="flex gap-3">
                     <div className="relative flex-shrink-0">
                        <ProductImage 
                          src={product.thumbnail || product.images?.[0]} 
                          alt={product.name} 
                          containerClassName="w-16 h-16 rounded-lg border border-slate-200 dark:border-slate-700 shadow-xs" 
                          fallbackIconSize={22} 
                        />
                        {isDuplicate && (
                            <div className="absolute -top-2 -left-2 bg-amber-500 text-white rounded-full p-1 shadow-md z-1">
                                <AlertCircle size={12} />
                            </div>
                        )}
                        {product.id.startsWith('wuilt-') && (
                          <div className="absolute -top-1 -right-1 bg-white dark:bg-slate-900 border border-rose-100 dark:border-rose-900 rounded-full p-0.5 shadow-sm">
                            <img src="https://wuilt.com/favicon.ico" className="w-3 h-3" referrerPolicy="no-referrer" />
                          </div>
                        )}
                     </div>
                    <div className="flex-1 min-w-0">
                       <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm line-clamp-2 leading-tight">{product.name}</h3>
                       <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {isDuplicateName && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-700 border border-amber-200 dark:bg-amber-900/30 dark:border-amber-800 dark:text-amber-400 rounded-md font-bold flex items-center gap-1" title="مكرر بنفس الاسم">
                              <AlertCircle size={10} />
                              مكرر
                            </span>
                          )}
                          <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate bg-slate-50 dark:bg-slate-800 px-1 rounded">#{product.sku}</span>
                          {product.merchantId && (() => {
                            const merchant = (settings.suppliers || []).find(s => s.id === product.merchantId) || (settings.partners || []).find(p => p.id === product.merchantId);
                            const mName = merchant?.name || product.merchantId;
                            return (
                              <span className="text-[10px] px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300 rounded-md font-bold flex items-center gap-1">
                                <HandCoins size={10} />
                                {mName}
                              </span>
                            );
                          })()}
                       </div>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800/50">
                    <div className="bg-slate-50 dark:bg-slate-800/30 p-2 rounded-lg">
                      <p className="text-[10px] font-bold text-slate-500 mb-0.5">سعر البيع</p>
                      <p className="text-sm font-black text-indigo-600 dark:text-indigo-400">{(product.price || 0).toLocaleString()} ج.م</p>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/30 p-2 rounded-lg">
                      <p className="text-[10px] font-bold text-slate-500 mb-0.5">سعر التكلفة</p>
                      <p className="text-sm font-black text-slate-700 dark:text-slate-300">{(product.costPrice ?? 0).toLocaleString()} ج.م</p>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/30 p-2 rounded-lg">
                      <p className="text-[10px] font-bold text-slate-500 mb-0.5">هامش الربح</p>
                      <p className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                        {(() => {
                          const c = Number(product.costPrice ?? 0);
                          const p = Number(product.price ?? 0);
                          const profit = p - c;
                          const m = p > 0 ? ((profit / p) * 100).toFixed(0) : '0';
                          return profit > 0 ? `+${profit.toLocaleString()} ج.م (${m}%)` : '-';
                        })()}
                      </p>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/30 p-2 rounded-lg">
                      <p className="text-[10px] font-bold text-slate-500 mb-0.5">
                        {filterWarehouseId 
                          ? `المخزون (${settings.warehouses.find(w => w.id === filterWarehouseId)?.name || ''})` 
                          : 'المخزون'
                        }
                      </p>
                      {displayStockForMobile === null ? (
                         <p className="text-xs font-black text-emerald-600 dark:text-emerald-400">متاح دائماً</p>
                      ) : (
                         <div className="flex items-center gap-1.5">
                            <p className={`text-sm font-black ${displayStockForMobile > 0 ? 'text-slate-900 dark:text-slate-100' : 'text-red-600 dark:text-red-400'}`}>{displayStockForMobile} قطعة</p>
                            {displayStockForMobile < 5 && displayStockForMobile > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>}
                         </div>
                      )}
                    </div>
                  </div>

                  {/* Mobile warehouse stock overview */}
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="pt-2 border-t border-slate-200 dark:border-slate-800/50 space-y-2 text-right overflow-hidden"
                      >
                        <div className="flex items-center justify-between">
                          <div className="text-xs font-bold text-slate-700 dark:text-slate-300">مخزون المستودعات ({distributedStockForMobile}):</div>
                          <button 
                            type="button"
                            onClick={() => setSelectedProductForSalesLog(product)}
                            className="text-[10px] bg-emerald-50 hover:bg-emerald-100 text-emerald-700 px-2 py-1 rounded font-bold transition-all flex items-center gap-1 border border-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800/50"
                          >
                            <FileText size={12} />
                            سجل المبيعات
                          </button>
                        </div>
                        {(!settings.warehouses || settings.warehouses.length === 0) ? (
                          <p className="text-[10px] text-slate-400">⚠️ لم يتم إضافة مستودعات إضافية بعد.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {!product.hasVariants ? (
                              settings.warehouses.map(wh => {
                                const stock = product.warehouseStock?.[wh.id] ?? 0;
                                return (
                                  <div key={wh.id} className="flex justify-between items-center bg-slate-50 dark:bg-slate-800/50 px-2 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700">
                                    <span className="font-semibold text-slate-600 dark:text-slate-400">{wh.name}</span>
                                    <span className={`font-black ${stock > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`}>{stock} قطعة</span>
                                  </div>
                                );
                              })
                            ) : (
                              (product.variants || []).map((v, idx) => (
                                <div key={idx} className="bg-slate-50/70 dark:bg-slate-800/40 p-2 rounded-lg text-xs space-y-1 border border-slate-200 dark:border-slate-700">
                                  <div className="font-black text-slate-700 dark:text-slate-300 border-b border-dashed border-slate-200 dark:border-slate-700/50 pb-0.5 text-right">
                                    {Object.values(v.options || {}).join(' / ') || v.sku}
                                  </div>
                                  {settings.warehouses.map(wh => {
                                    const stock = v.warehouseStock?.[wh.id] ?? 0;
                                    return (
                                      <div key={wh.id} className="flex justify-between items-center text-[10px] pr-2">
                                        <span className="text-slate-500">{wh.name}</span>
                                        <span className={`font-bold ${stock > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`}>{stock} قطعة</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="flex items-center justify-between pt-1">
                    <div className="flex gap-1">
                       <button onClick={() => handleGeneratePost(product)} disabled={isGenerating} className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-lg transition-all" title="منشور تسويقي">
                        <Wand2 size={16} />
                       </button>
                       {(product.thumbnail || product.images?.[0]) && (
                         <button 
                           type="button"
                           onClick={() => {
                             const imgUrl = product.thumbnail || product.images?.[0] || '';
                             navigator.clipboard.writeText(imgUrl);
                             showAlert("تم النسخ", `تم نسخ رابط صورة المنتج المباشر بنجاح:\n${imgUrl}`, "success");
                           }}
                           className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-all" 
                           title="نسخ رابط صورة المنتج السحابي"
                         >
                           <Copy size={16} />
                         </button>
                       )}
                       <button 
                         type="button"
                         onClick={() => setExpandedProductId(isExpanded ? null : product.id)}
                         className={`p-2 rounded-lg transition-all flex items-center gap-1 text-xs font-bold ${isExpanded ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/40'}`}
                         title="توزيع المستودعات"
                       >
                         🏢 المخازن
                       </button>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => setProductToDelete(product)} className="px-3 py-1.5 text-red-600 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-all border border-red-100 dark:border-red-900/30">
                        حذف
                      </button>
                      <button onClick={() => openEditModal(product)} className="px-4 py-1.5 bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold rounded-lg transition-all shadow-sm">
                        تعديل
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination Modern */}
        {filteredProducts.length > 0 && (
          <div className="mx-3 mt-4 mb-6 px-6 py-4 bg-white/70 dark:bg-[#0b0f19]/70 backdrop-blur-xl rounded-[2rem] border border-slate-200/50 dark:border-white/5 shadow-2xl flex flex-col md:flex-row justify-between items-center gap-4 transition-all">
            {/* Items Per Page Selector */}
            <div className="flex items-center gap-2 bg-slate-50/50 dark:bg-slate-900/50 px-3 py-1.5 rounded-[1.25rem] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">عدد المنتجات بالصفحة:</span>
              <select
                value={itemsPerPage}
                onChange={(e) => {
                  setItemsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="text-xs font-black bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-800 dark:text-slate-200 outline-none cursor-pointer"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
              </select>
              <span className="text-[11px] font-bold text-slate-400 mr-2">
                (عرض {paginatedProducts.length} من {filteredProducts.length})
              </span>
            </div>

            {/* Pagination Flow */}
            <div className="flex items-center gap-1.5 bg-slate-50/50 dark:bg-slate-900/50 p-1.5 rounded-[1.25rem] border border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-2.5 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-800 rounded-xl transition-all shadow-sm text-slate-700 dark:text-slate-300 disabled:shadow-none bg-white dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 disabled:border-transparent disabled:bg-transparent"
              >
                <ChevronRight size={18} />
              </button>
              <div className="px-4 py-1 flex items-center gap-1.5 text-xs font-black">
                <span className="text-slate-800 dark:text-slate-200">
                  صفحة {currentPage}
                </span>
                <span className="text-slate-400">من {totalPages || 1}</span>
              </div>
              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages || totalPages <= 1}
                className="p-2.5 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-800 rounded-xl transition-all shadow-sm text-slate-700 dark:text-slate-300 disabled:shadow-none bg-white dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 disabled:border-transparent disabled:bg-transparent"
              >
                <ChevronLeft size={18} />
              </button>
            </div>
          </div>
        )}

      </motion.div>
        </>
      )}

      {(isAdding || editingProduct) && (
        <ProductFormModal 
            isOpen={isAdding || !!editingProduct}
            onClose={closeModal}
            onSave={handleSaveProduct}
            productData={editingProduct || newProduct}
            setProductData={editingProduct ? setEditingProduct : setNewProduct}
            settings={settings}
            isEditing={!!editingProduct}
            onGenerateDescription={handleGenerateDescription}
            isGenerating={isGenerating}
            activeStoreId={activeStoreId}
        />
      )}
      
      {selectedProductForSalesLog && (
        <ProductSalesLogModal
          product={selectedProductForSalesLog}
          orders={orders}
          settings={settings}
          onClose={() => setSelectedProductForSalesLog(null)}
        />
      )}
      
      {isImportModalOpen && (
        <ProductImportModal 
            isOpen={isImportModalOpen}
            onClose={() => { setIsImportModalOpen(false); setImportPreview(null); }}
            onFileParse={handleParseCsv}
            isParsing={isParsingCsv}
            previewData={importPreview}
            onConfirmImport={handleConfirmImport}
            onDownloadTemplate={handleDownloadTemplate}
        />
      )}

      {productToDelete && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-xl p-6 text-center">
                <div className="w-16 h-16 bg-red-50 dark:bg-red-950 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
                    <AlertCircle size={32}/>
                </div>
                <h3 className="text-xl font-bold text-slate-800 dark:text-white">حذف المنتج؟</h3>
                <p className="text-slate-500 dark:text-slate-400 mt-2">هل أنت متأكد من حذف "{productToDelete.name}"؟ لا يمكن التراجع عن هذا الإجراء.</p>
                <div className="flex gap-3 mt-6">
                    <button onClick={() => setProductToDelete(null)} className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-bold">إلغاء</button>
                    <button onClick={confirmDelete} className="flex-1 py-2.5 bg-red-600 text-white rounded-lg font-bold">تأكيد الحذف</button>
                </div>
            </div>
        </div>
      )}

      {showPostModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-xl p-6 relative">
                 <button onClick={() => setShowPostModal(false)} className="absolute top-4 right-4 text-slate-400 hover:text-red-500"><XCircle/></button>
                 <h3 className="font-bold text-lg mb-4 text-slate-800 dark:text-white">منشور تسويقي مقترح</h3>
                 <div className="prose prose-sm dark:prose-invert max-w-none whitespace-pre-wrap text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 p-4 rounded-lg border border-slate-200 dark:border-slate-700">
                    {generatedPost}
                 </div>
                 <button onClick={() => { navigator.clipboard.writeText(generatedPost); alert('تم النسخ!'); }} className="mt-4 w-full flex items-center justify-center gap-2 bg-indigo-100 text-indigo-700 px-4 py-2 rounded-lg font-bold"><Copy size={16}/> نسخ المنشور</button>
            </div>
        </div>
      )}

      {showSelectiveSyncModal && (
        <SelectiveSyncModal 
            isOpen={showSelectiveSyncModal}
            onClose={() => setShowSelectiveSyncModal(false)}
            products={selectableProducts}
            selectedIds={selectedProductIds}
            setSelectedIds={setSelectedProductIds}
            onConfirm={handleImportSelected}
            isSyncing={isSyncing}
        />
      )}

      {/* Centralized Cloudflare R2 Media Library Modal */}
      {isMediaLibraryOpen && (
        <MediaLibraryModal
          isOpen={isMediaLibraryOpen}
          onClose={() => setIsMediaLibraryOpen(false)}
          settings={settings}
          setSettings={setSettings}
          activeStoreId={activeStoreId}
        />
      )}

      {/* Custom Alarm / Prompt Sound Alert Modal */}
      <AnimatePresence>
        {modal && modal.show && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!modal.isConfirm) setModal(prev => ({ ...prev, show: false }));
              }}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-md"
            />
            
            {/* Alarm Dialog Card */}
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              transition={{ type: "spring", duration: 0.5, bounce: 0.3 }}
              className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-[32px] p-6 shadow-2xl border border-slate-200/80 dark:border-slate-800/80 overflow-hidden text-right font-sans"
            >
              {/* Sound Ring Pulse Decorator with Premium Adaptive Gradient */}
              <div className={`absolute top-0 right-0 left-0 h-2 bg-gradient-to-r ${
                modal.type === 'success' ? 'from-emerald-400 via-teal-500 to-indigo-500' :
                modal.type === 'error' ? 'from-rose-400 via-red-500 to-amber-500' :
                modal.type === 'warning' ? 'from-amber-400 via-orange-500 to-red-500' :
                'from-sky-400 via-blue-500 to-indigo-500'
              }`} />
              
              <div className="flex flex-col items-center text-center mt-3">
                {/* Visual Icon based on Alarm TYPE */}
                <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 shadow-lg ${
                  modal.type === 'success' ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400' :
                  modal.type === 'error' ? 'bg-red-100 text-red-600 dark:bg-red-950/40 dark:text-red-400' :
                  modal.type === 'warning' ? 'bg-amber-100 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 font-bold' :
                  'bg-blue-100 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                }`}>
                  {modal.type === 'success' && <CheckCircle size={32} />}
                  {modal.type === 'error' && <AlertCircle size={32} />}
                  {modal.type === 'warning' && <AlertCircle size={32} />}
                  {modal.type === 'info' && <Info size={32} />}
                </div>

                {/* Alarm Ringing Animation Indicator with Custom Sprung Bell */}
                <div className="flex items-center gap-1.5 mb-2 px-3.5 py-1.5 rounded-full bg-slate-50 dark:bg-slate-800/60 text-[10.5px] text-slate-500 dark:text-slate-400 font-black tracking-wider border border-slate-200 dark:border-slate-800 shadow-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-ping"></span>
                  <span>تنبيه داخلي نشط</span>
                  <motion.span
                    animate={{ rotate: [0, -18, 15, -12, 10, -5, 0] }}
                    transition={{
                      repeat: Infinity,
                      repeatDelay: 1.2,
                      duration: 0.85,
                      type: "tween",
                      ease: "easeInOut"
                    }}
                    className="inline-block origin-top"
                  >
                    🔔
                  </motion.span>
                </div>

                <h3 className="text-lg font-black text-slate-900 dark:text-white mt-1 leading-tight">
                  {modal.title}
                </h3>
                
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed whitespace-pre-line text-center px-2">
                  {modal.message}
                </p>
              </div>

              {/* Confirm / Cancel Actions */}
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => {
                    const onConf = modal.onConfirm;
                    setModal(prev => ({ ...prev, show: false }));
                    if (onConf) onConf();
                  }}
                  className={`flex-1 px-5 py-3 rounded-2xl text-xs font-black text-white hover:scale-[1.02] active:scale-[0.98] transition-all shadow-md cursor-pointer ${
                    modal.type === 'success' ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/10' :
                    modal.type === 'error' ? 'bg-red-600 hover:bg-red-700 shadow-red-500/10' :
                    modal.type === 'warning' ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/10' :
                    'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/10'
                  }`}
                >
                  {modal.buttonText}
                </button>
                
                {modal.isConfirm && (
                  <button
                    onClick={() => setModal(prev => ({ ...prev, show: false }))}
                    className="flex-1 px-5 py-3 rounded-2xl text-xs font-black bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    إلغاء
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
});


// --- New Component: ProductImportModal ---
interface ProductImportModalProps {
    isOpen: boolean;
    onClose: () => void;
    onFileParse: (file: File) => void;
    isParsing: boolean;
    previewData: { products: Product[], errors: string[] } | null;
    onConfirmImport: () => void;
    onDownloadTemplate: () => void;
}

const ProductImportModal: React.FC<ProductImportModalProps> = ({ isOpen, onClose, onFileParse, isParsing, previewData, onConfirmImport, onDownloadTemplate }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            onFileParse(e.target.files[0]);
        }
    };
    
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-slate-200 dark:border-slate-800 max-h-[90vh] flex flex-col">
            <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-shrink-0">
              <h3 className="text-xl font-bold dark:text-white flex items-center gap-2"><FileUp size={20} className="text-indigo-500" /> استيراد المنتجات</h3>
              <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"><XCircle size={24} className="text-slate-400 dark:text-slate-600" /></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-6">
                {isParsing ? (
                    <div className="flex flex-col items-center justify-center h-full text-slate-500"><RefreshCw size={32} className="animate-spin mb-4" /><p className="font-bold">جاري تحليل الملف...</p></div>
                ) : !previewData ? (
                    <div className="text-center">
                        <h4 className="font-bold text-lg text-slate-800 dark:text-white">الخطوة 1: تجهيز الملف</h4>
                        <p className="text-sm text-slate-500 mt-1 mb-6">قم بتنزيل القالب واملأه ببيانات منتجاتك ثم ارفعه هنا. يمكنك الحصول على الملف من Google Sheets عبر File &gt; Download &gt; CSV.</p>
                        <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700">
                            <button onClick={onDownloadTemplate} className="w-full text-center py-3 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg font-bold text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-all flex items-center justify-center gap-2">
                                <Download size={16}/> تحميل القالب (CSV)
                            </button>
                            <input type="file" ref={fileInputRef} onChange={handleFileChange} accept=".csv" className="hidden" />
                            <button onClick={() => fileInputRef.current?.click()} className="w-full mt-3 py-4 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-slate-500 hover:border-indigo-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-all font-bold">
                                اختر ملف CSV أو اسحبه هنا
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <h4 className="font-bold text-lg text-slate-800 dark:text-white">الخطوة 2: مراجعة وتأكيد</h4>
                        <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                           <div className="flex justify-between items-center bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300 p-3 rounded-lg font-bold">
                               <div className="flex items-center gap-2"><ListChecks size={20}/><span>تم العثور على {previewData.products.length} منتج صالح للاستيراد.</span></div>
                           </div>
                           {previewData.errors.length > 0 && (
                                <div className="bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-300 p-3 rounded-lg font-bold">
                                    <div className="flex items-center gap-2 mb-2"><FileWarning size={20}/><span>تم العثور على {previewData.errors.length} أخطاء:</span></div>
                                    <ul className="list-disc pr-5 text-sm space-y-1 max-h-24 overflow-y-auto">
                                        {previewData.errors.map((err, i) => <li key={i}>{err}</li>)}
                                    </ul>
                                </div>
                           )}
                        </div>
                        {previewData.products.length > 0 && (
                            <div>
                                <h5 className="font-bold text-slate-600 dark:text-slate-400 mb-2">معاينة أول 5 منتجات:</h5>
                                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                                    <table className="w-full text-xs text-right">
                                        <thead className="bg-slate-100 dark:bg-slate-800"><tr><th className="p-2">الاسم</th><th className="p-2">السعر</th><th className="p-2">الكمية</th></tr></thead>
                                        <tbody>
                                            {previewData.products.slice(0, 5).map((p, i) => (
                                                <tr key={i} className="border-t border-slate-200 dark:border-slate-800">
                                                    <td className="p-2 font-bold">{p.name}</td>
                                                    <td className="p-2">{p.price}</td>
                                                    <td className="p-2">{p.stockQuantity}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 border-t dark:border-slate-800 flex justify-end gap-3 flex-shrink-0">
                <button type="button" onClick={onClose} className="px-6 py-2.5 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-300 rounded-xl font-bold border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-600 transition-all">إغلاق</button>
                {previewData && (
                    <button type="button" onClick={onConfirmImport} disabled={previewData.products.length === 0} className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 disabled:bg-slate-400">
                        <Save size={18} /> تأكيد واستيراد {previewData.products.length} منتج
                    </button>
                )}
            </div>
          </div>
        </div>
    );
};


export default ProductsPage;

// --- Upgraded Ultra-Modern Component: ProductFormModal ---

interface ProductFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (e: React.FormEvent) => void;
    productData: Partial<Product>;
    setProductData: React.Dispatch<React.SetStateAction<any>>;
    settings: Settings;
    isEditing: boolean;
    onGenerateDescription: (isEdit: boolean) => void;
    isGenerating: boolean;
    activeStoreId: string | null;
}

const ProductFormModal: React.FC<ProductFormModalProps> = ({ isOpen, onClose, onSave, productData, setProductData, settings, isEditing, onGenerateDescription, isGenerating, activeStoreId }) => {
    const [isSaving, setIsSaving] = useState(false);
    
    // Track modes: 'simple' (منتج مباشر), 'variant' (متغيرات ومقاسات), 'digital' (خدمة / منتج رقمي بدون مخزون)
    const [activeTrack, setActiveTrack] = useState<'simple' | 'variant' | 'digital'>(() => {
        if (productData.hasVariants) return 'variant';
        if (productData.stockQuantity === null && isEditing) return 'digital';
        return 'simple';
    });

    // Step wizard state: 0: البيانات والمسار, 1: التسعير ومحاكي الربحية, 2: المخزون والخيارات, 3: المعرض والذكاء الاصطناعي
    const [activeStep, setActiveStep] = useState<number>(0);
    const [showUrlInput, setShowUrlInput] = useState(false);
    const [newImageUrl, setNewImageUrl] = useState('');
    const [isUploadingProductImages, setIsUploadingProductImages] = useState(false);
    const [uploadingImageCount, setUploadingImageCount] = useState(0);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [isPreparingImages, setIsPreparingImages] = useState(false);
    const [draggedGalleryImageIndex, setDraggedGalleryImageIndex] = useState<number | null>(null);
    const [copiedImageUrl, setCopiedImageUrl] = useState<string | null>(null);

    const copyImageUrlToClipboard = (url: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        if (!url) return;
        navigator.clipboard.writeText(url);
        setCopiedImageUrl(url);
        setTimeout(() => setCopiedImageUrl(null), 2500);
    };

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSaving(true);
        await new Promise(resolve => setTimeout(resolve, 500));
        onSave(e);
        setIsSaving(false);
    };
    
    const thumbnailInputRef = useRef<HTMLInputElement>(null);
    const galleryInputRef = useRef<HTMLInputElement>(null);

    // Auto-calculate cost based on profit mode
    useEffect(() => {
        const { profitMode, price, profitPercentage, basePrice, commissionPercentage, costPrice } = productData;
        let newCost = costPrice || 0;

        if (profitMode === 'margin') {
            const margin = profitPercentage || 0;
            const currentPrice = price || 0;
            newCost = currentPrice * (1 - (margin / 100));
        } else if (profitMode === 'commission') {
            const commission = commissionPercentage || 0;
            const currentBasePrice = basePrice || 0;
            newCost = currentBasePrice * (1 - (commission / 100));
        }
        
        if (Math.abs(newCost - (costPrice || 0)) > 0.001) {
            setProductData((prev: any) => ({ ...prev, costPrice: newCost }));
        }
    }, [productData.profitMode, productData.price, productData.profitPercentage, productData.basePrice, productData.commissionPercentage, productData.costPrice, setProductData]);

    const updateField = (field: keyof Product, value: any) => {
        setProductData((prev: Product) => ({ ...prev, [field]: value }));
    };

    const handleTrackChange = (track: 'simple' | 'variant' | 'digital') => {
        setActiveTrack(track);
        if (track === 'variant') {
            setProductData((prev: Product) => ({
                ...prev,
                hasVariants: true,
                options: prev.options || [],
                variants: prev.variants || [],
                stockQuantity: prev.variants?.reduce((s, v) => s + (v.stockQuantity || 0), 0) || 0
            }));
        } else if (track === 'digital') {
            setProductData((prev: Product) => ({
                ...prev,
                hasVariants: false,
                stockQuantity: null, // Mapped to unlimited / service
                weight: 0
            }));
        } else {
            setProductData((prev: Product) => ({
                ...prev,
                hasVariants: false,
                stockQuantity: prev.stockQuantity === null ? 10 : (prev.stockQuantity || 10)
            }));
        }
    };

    const convertToBase64 = (file: File): Promise<string> => {
        return new Promise((resolve, reject) => {
            if (!file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.readAsDataURL(file);
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = error => reject(error);
                return;
            }

            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                URL.revokeObjectURL(url);
                try {
                    const canvas = document.createElement('canvas');
                    let width = img.width;
                    let height = img.height;
                    const maxDim = 800;

                    if (width > maxDim || height > maxDim) {
                        if (width > height) {
                            height = Math.round((height * maxDim) / width);
                            width = maxDim;
                        } else {
                            width = Math.round((width * maxDim) / height);
                            height = maxDim;
                        }
                    }

                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.drawImage(img, 0, 0, width, height);
                        // Compact high-quality JPEG (~30KB-60KB) for fast Cloudflare D1 & IndexedDB sync
                        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
                        resolve(dataUrl);
                        return;
                    }
                } catch (e) {
                    console.warn('[Image Compress] Canvas error, fallback to raw reader:', e);
                }

                const reader = new FileReader();
                reader.readAsDataURL(file);
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = error => reject(error);
            };

            img.onerror = () => {
                URL.revokeObjectURL(url);
                const reader = new FileReader();
                reader.readAsDataURL(file);
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = error => reject(error);
            };

            img.src = url;
        });
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, target: 'thumbnail' | 'images') => {
        const files = e.target.files;
        if (!files || files.length === 0) return;

        setUploadingImageCount(files.length);
        setUploadProgress(0);
        setIsPreparingImages(true);
        setIsUploadingProductImages(true);
        try {
            if (!activeStoreId) throw new Error('لا يوجد متجر نشط لرفع الصورة إليه');
            const optimizedFiles = await compressProductImages(Array.from(files));
            setIsPreparingImages(false);
            const uploaded = await uploadProductImages(optimizedFiles, {
                storeId: activeStoreId,
                productId: productData.id || `draft-${Date.now()}`
            }, setUploadProgress);
            if (target === 'thumbnail') {
                const thumbUrl = uploaded[0]?.url || '';
                setProductData((prev: Product) => {
                    const prevShipping = Array.isArray(prev.shippingImages) ? prev.shippingImages : [];
                    const nextShipping = prevShipping.length > 0
                        ? prevShipping
                        : (thumbUrl ? [thumbUrl] : []);
                    return {
                        ...prev,
                        thumbnail: thumbUrl,
                        images: prev.images || [],
                        shippingImages: nextShipping
                    };
                });
            } else {
                const uploadedUrls = uploaded.map(item => item.url).filter(Boolean);
                setProductData((prev: Product) => {
                    const nextImages = [...(prev.images || []), ...uploadedUrls];
                    const nextThumb = prev.thumbnail || nextImages[0] || '';
                    const prevShipping = Array.isArray(prev.shippingImages) ? prev.shippingImages : [];
                    const nextShipping = prevShipping.length > 0
                        ? prevShipping
                        : (nextThumb ? [nextThumb] : []);
                    return {
                        ...prev,
                        images: nextImages,
                        thumbnail: nextThumb,
                        shippingImages: nextShipping
                    };
                });
            }
        } catch (error) {
            console.error("File upload error:", error);
            alert(error instanceof Error ? error.message : "حدث خطأ أثناء رفع الصورة.");
        } finally {
            e.target.value = '';
            setIsUploadingProductImages(false);
            setUploadingImageCount(0);
            setUploadProgress(0);
            setIsPreparingImages(false);
        }
    };

    const removeImage = (index: number) => {
        let removedUrl = '';
        setProductData((prev: Product) => {
            const currentImages = [...(prev.images || [])];
            const removed = currentImages.splice(index, 1)[0];
            removedUrl = removed || '';
            let nextThumb = prev.thumbnail;
            if (nextThumb === removed) {
                nextThumb = currentImages[0] || '';
            }
            const remainingPool = Array.from(new Set([nextThumb, ...currentImages].filter(Boolean))) as string[];
            const filteredShipping = (prev.shippingImages || []).filter(u => remainingPool.includes(u));
            return {
                ...prev,
                images: currentImages,
                thumbnail: nextThumb,
                shippingImages: filteredShipping.length > 0 ? filteredShipping : (nextThumb ? [nextThumb] : [])
            };
        });
        if (removedUrl) {
            deleteProductImage(removedUrl).catch((err) => {
                console.warn('[STORAGE] Failed to delete image from R2 storage:', err);
            });
        }
    };

    const toggleShippingImage = (imgUrl: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        if (!imgUrl) return;
        setProductData((prev: Product) => {
            const allImgs = Array.from(new Set([prev.thumbnail, ...(prev.images || [])].filter(Boolean))) as string[];
            const currentSelected = Array.isArray(prev.shippingImages) && prev.shippingImages.length > 0
                ? prev.shippingImages.filter(u => allImgs.includes(u))
                : (prev.thumbnail ? [prev.thumbnail] : allImgs.slice(0, 1));
            const exists = currentSelected.includes(imgUrl);
            let nextSelected: string[];
            if (exists) {
                nextSelected = currentSelected.filter(u => u !== imgUrl);
            } else {
                nextSelected = [...currentSelected, imgUrl].slice(0, 10);
            }
            return {
                ...prev,
                shippingImages: nextSelected
            };
        });
    };

    const reorderGalleryImage = (fromIndex: number, toIndex: number) => {
        const images = [...(productData.images || [])];
        if (fromIndex < 0 || fromIndex >= images.length || toIndex < 0 || toIndex >= images.length || fromIndex === toIndex) return;
        const [image] = images.splice(fromIndex, 1);
        images.splice(toIndex, 0, image);
        updateField('images', images);
    };

    const moveGalleryImage = (index: number, offset: -1 | 1) => {
        reorderGalleryImage(index, index + offset);
    };

    const addImageUrl = () => {
        if (!newImageUrl || !newImageUrl.trim().startsWith('http')) return alert('يرجى إدخال رابط صورة صحيح يبدأ بـ http');
        const trimmed = newImageUrl.trim();
        setProductData((prev: Product) => {
            const nextImages = [...(prev.images || []), trimmed];
            const nextThumb = prev.thumbnail || nextImages[0] || '';
            const prevShipping = Array.isArray(prev.shippingImages) ? prev.shippingImages : [];
            return {
                ...prev,
                images: nextImages,
                thumbnail: nextThumb,
                shippingImages: prevShipping.length > 0 ? prevShipping : (nextThumb ? [nextThumb] : [])
            };
        });
        setNewImageUrl('');
        setShowUrlInput(false);
    };

    // Smart Profit Simulator calculations
    const currentPrice = Number(productData.price) || 0;
    const currentCost = Number(productData.costPrice) || 0;
    const netProfit = currentPrice - currentCost;
    const profitMarginPercent = currentPrice > 0 ? ((netProfit / currentPrice) * 100).toFixed(1) : '0.0';
    const roiPercent = currentCost > 0 ? ((netProfit / currentCost) * 100).toFixed(1) : '0.0';
    const isProfitHealthy = netProfit > 0 && Number(profitMarginPercent) >= 20;

    // Smart warehouse distribution
    const distributeStockEqually = () => {
        const warehouses = settings.warehouses || [];
        if (warehouses.length === 0) return;
        const total = Number(productData.stockQuantity) || 0;
        const each = Math.floor(total / warehouses.length);
        const remainder = total % warehouses.length;
        const newWhStock: { [key: string]: number } = {};
        warehouses.forEach((w, i) => {
            newWhStock[w.id] = each + (i === 0 ? remainder : 0);
        });
        updateField('warehouseStock', newWhStock);
    };

    const focusStockInDefault = () => {
        const warehouses = settings.warehouses || [];
        if (warehouses.length === 0) return;
        const total = Number(productData.stockQuantity) || 0;
        const defaultWhId = warehouses[0].id;
        const newWhStock: { [key: string]: number } = { [defaultWhId]: total };
        warehouses.slice(1).forEach(w => newWhStock[w.id] = 0);
        updateField('warehouseStock', newWhStock);
    };

    const steps = [
        { id: 0, title: 'المسار والبيانات', icon: <Box size={18} /> },
        { id: 1, title: 'التسعير والربحية', icon: <Calculator size={18} /> },
        { id: 2, title: activeTrack === 'variant' ? 'المتغيرات والمقاسات' : 'المخزون والمستودعات', icon: <Layers size={18} /> },
        { id: 3, title: 'المعرض ووصف AI', icon: <Sparkles size={18} /> },
    ];

    return (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300">
            <div className="bg-white dark:bg-slate-900 w-full max-w-5xl rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col">
                
                {/* Sleek Header */}
                <div className="p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between flex-shrink-0 border-b border-indigo-500/20">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400 shadow-inner">
                            {isEditing ? <Edit3 size={22} /> : <Plus size={22} />}
                        </div>
                        <div>
                            <h3 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2">
                                {isEditing ? 'تعديل بيانات المنتج' : 'إضافة منتج جديد'}
                                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/30 border border-indigo-400/30 text-indigo-200">
                                    {activeTrack === 'simple' ? 'مسار قياسي مباشر' : activeTrack === 'variant' ? 'مسار متعدد المتغيرات' : 'مسار باقات وخدمات رقمية'}
                                </span>
                            </h3>
                            <p className="text-xs text-slate-400 mt-0.5">قم بتكوين المنتج واختيار المسار الأمثل وإدارة الجدوى الاقتصادية</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400 hover:text-white">
                        <XCircle size={26} />
                    </button>
                </div>

                {/* Step Wizard Bar */}
                <div className="bg-slate-50 dark:bg-slate-950/80 px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 overflow-x-auto">
                    {steps.map((step, idx) => (
                        <button
                            key={step.id}
                            type="button"
                            onClick={() => setActiveStep(step.id)}
                            className={`flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex-1 justify-center whitespace-nowrap ${
                                activeStep === step.id
                                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30 scale-[1.02]'
                                    : activeStep > step.id
                                    ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                                    : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${activeStep === step.id ? 'bg-white/20' : activeStep > step.id ? 'bg-emerald-500/20' : 'bg-slate-200 dark:bg-slate-800'}`}>
                                {activeStep > step.id ? <Check size={12} /> : step.id + 1}
                            </span>
                            {step.title}
                        </button>
                    ))}
                </div>

                {/* Modal Form Content */}
                <form onSubmit={handleFormSubmit} id="product-form" className="flex-1 overflow-y-auto p-5 sm:p-8 space-y-6">
                    
                    {/* STEP 0: Track Selection & Basic Information */}
                    {activeStep === 0 && (
                        <div className="space-y-6 animate-in fade-in duration-300">
                            {/* Track Selector Cards */}
                            <div>
                                <label className="text-sm font-black text-slate-700 dark:text-slate-300 mb-3 block flex items-center gap-2">
                                    <Sliders size={16} className="text-indigo-500" />
                                    1. اختر مسار تكوين المنتج (Product Track Workflow)
                                </label>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                                    <div 
                                        onClick={() => handleTrackChange('simple')}
                                        className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                                            activeTrack === 'simple'
                                                ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-600 shadow-md shadow-indigo-500/10'
                                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-slate-700'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between">
                                            <div className="p-2.5 rounded-xl bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                                                <Box size={20} />
                                            </div>
                                            <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${activeTrack === 'simple' ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-slate-700'}`}>
                                                {activeTrack === 'simple' && <Check size={12} />}
                                            </span>
                                        </div>
                                        <div className="mt-3">
                                            <h4 className="font-extrabold text-sm text-slate-900 dark:text-white">منتج قياسي مباشر</h4>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">سلعة مادية بمخزون وسعر موحد وسريع الإدخال بدون متغيرات معقدة.</p>
                                        </div>
                                    </div>

                                    <div 
                                        onClick={() => handleTrackChange('variant')}
                                        className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                                            activeTrack === 'variant'
                                                ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-600 shadow-md shadow-indigo-500/10'
                                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-slate-700'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between">
                                            <div className="p-2.5 rounded-xl bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400">
                                                <LayoutGrid size={20} />
                                            </div>
                                            <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${activeTrack === 'variant' ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-slate-700'}`}>
                                                {activeTrack === 'variant' && <Check size={12} />}
                                            </span>
                                        </div>
                                        <div className="mt-3">
                                            <h4 className="font-extrabold text-sm text-slate-900 dark:text-white">منتج بمتغيرات ومقاسات</h4>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">ألوان، مقاسات، وخامات مختلفة لكل منها كود SKU ورصيد مخزن منفصل.</p>
                                        </div>
                                    </div>

                                    <div 
                                        onClick={() => handleTrackChange('digital')}
                                        className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                                            activeTrack === 'digital'
                                                ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-600 shadow-md shadow-indigo-500/10'
                                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-slate-700'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between">
                                            <div className="p-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400">
                                                <Zap size={20} />
                                            </div>
                                            <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${activeTrack === 'digital' ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-slate-700'}`}>
                                                {activeTrack === 'digital' && <Check size={12} />}
                                            </span>
                                        </div>
                                        <div className="mt-3">
                                            <h4 className="font-extrabold text-sm text-slate-900 dark:text-white">خدمة أو منتج رقمي / باقة</h4>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">خدمات، استشارات، اشتراكات، أو منتجات رقمية (مخزون لا نهائي وبدون شحن).</p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="border-t border-slate-200 dark:border-slate-800 pt-5">
                                <h4 className="text-sm font-black text-slate-700 dark:text-slate-300 mb-4 flex items-center gap-2">
                                    <Tag size={16} className="text-indigo-500" />
                                    2. البيانات التعريفية الأساسية
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                    <FormInput 
                                        label="اسم المنتج / الخدمة" 
                                        icon={<Package size={16}/>} 
                                        value={productData.name || ''} 
                                        onChange={e => {
                                            const newName = e.target.value;
                                            updateField('name', newName);
                                            if (!productData.slug || productData.slug === generateSlug(productData.name || '')) {
                                                updateField('slug', generateSlug(newName));
                                            }
                                        }} 
                                        placeholder="مثال: قميص قطني فاخر / باقة تسويق شاملة"
                                        required 
                                    />
                                    <FormInput 
                                        label="كود المنتج (SKU / Barcode)" 
                                        icon={<Barcode size={16}/>} 
                                        value={productData.sku || ''} 
                                        onChange={e => updateField('sku', e.target.value)} 
                                        placeholder="مثال: PRD-2026-X01"
                                        required 
                                    />
                                    <FormInput 
                                        label="رابط ومسار المنتج المباشر (SEO Slug)" 
                                        icon={<Globe size={16}/>} 
                                        value={productData.slug || ''} 
                                        onChange={e => updateField('slug', e.target.value.toLowerCase().replace(/\s+/g, '-'))} 
                                        placeholder="مثال: smart-watch-ultra"
                                    />
                                    <FormInput 
                                        label="تصنيف المنتج (القسم)" 
                                        icon={<Grid3x3 size={16}/>} 
                                        value={productData.collectionId || ''} 
                                        onChange={e => updateField('collectionId', e.target.value)} 
                                        as="select"
                                    >
                                        <option value="">بدون قسم (عام)</option>
                                        {settings.collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                    </FormInput>
                                    <FormInput 
                                        label="صاحب البضاعة الأساسي (الموكل الرئيسي)" 
                                        icon={<HandCoins size={16} className="text-emerald-500" />} 
                                        value={productData.merchantId || ''} 
                                        onChange={e => {
                                            const val = e.target.value || undefined;
                                            const found = (settings.suppliers || []).find(s => s.id === val) || (settings.partners || []).find(p => p.id === val);
                                            updateField('merchantId', val);
                                            updateField('merchantName', found?.name || undefined);
                                        }} 
                                        as="select"
                                    >
                                        <option value="">بضاعة المتجر الخاصة (بدون موكل حصري)</option>
                                        {(() => {
                                            const combined = [...(settings.suppliers || [])];
                                            (settings.partners || []).forEach(p => {
                                                if (!combined.some(s => s.id === p.id || s.name === p.name)) {
                                                    combined.push(p as any);
                                                }
                                            });
                                            return combined.map(s => (
                                                <option key={s.id} value={s.id}>موكل رئيسي: {s.name}</option>
                                            ));
                                        })()}
                                    </FormInput>

                                    {activeTrack !== 'digital' && (
                                        <FormInput 
                                            label="الوزن التقريبي للشحن (كجم)" 
                                            icon={<Scale size={16}/>} 
                                            type="number" 
                                            step="0.01"
                                            value={productData.weight || ''} 
                                            onChange={e => updateField('weight', Number(e.target.value))} 
                                            placeholder="0.5"
                                        />
                                    )}

                                    {/* Option B: Multi-merchant linkage with custom stock & cost per merchant */}
                                    {(() => {
                                        const norm = (s) => (s || "").trim().replace(/\s+/g, " ").replace(/عبد\s+/g, "عبد").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
                                        const combinedMerchants = [];
                                        (settings.suppliers || []).forEach(s => {
                                            if (s?.id && !combinedMerchants.some(c => c.id === s.id)) {
                                                combinedMerchants.push(s);
                                            }
                                        });
                                        (settings.partners || []).forEach(p => {
                                            if (p?.id && !combinedMerchants.some(c => c.id === p.id)) {
                                                combinedMerchants.push(p);
                                            }
                                        });

                                        if (combinedMerchants.length === 0) return null;

                                        const currentAllocations = Array.isArray(productData.merchantAllocations) ? [...productData.merchantAllocations] : [];

                                        return (
                                            <div className="col-span-full p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-4">
                                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-slate-200/80 dark:border-slate-700/80 pb-3">
                                                    <div>
                                                        <div className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                                            <HandCoins size={16} className="text-indigo-500" />
                                                            <span>الموكلون المشتركون في نفس الصنف (الخيار ب: رصيد وتكلفة خاصة لكل موكل)</span>
                                                        </div>
                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                                                            تعدد الموردين دون تكرار المنتج — يظهر الصنف في بوابات الموكلين برصيد أمانة وتكلفة مستقلة لكل وكيل.
                                                        </p>
                                                    </div>
                                                    <span className="px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-[10px] font-black border border-indigo-500/20 shrink-0">
                                                        {currentAllocations.length} موكل مشترك
                                                    </span>
                                                </div>

                                                {/* Merchant Toggle Selector Pills */}
                                                <div>
                                                    <label className="block text-[10px] font-black text-slate-500 mb-1.5">
                                                        اختر الوكلاء المشتركين لإضافتهم لهذا الصنف:
                                                    </label>
                                                    <div className="flex flex-wrap gap-2">
                                                        {combinedMerchants.map(m => {
                                                            const isPrimary = productData.merchantId === m.id;
                                                            const existingAllocIndex = currentAllocations.findIndex(a => a.merchantId === m.id);
                                                            const isLinked = existingAllocIndex >= 0;

                                                            if (isPrimary) {
                                                                return (
                                                                    <span key={m.id} className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                                                                        <span>👑</span>
                                                                        <span>{m.name} (الموكل الرئيسي)</span>
                                                                    </span>
                                                                );
                                                            }

                                                            return (
                                                                <button
                                                                    type="button"
                                                                    key={m.id}
                                                                    onClick={() => {
                                                                        let updatedAlloc = [...currentAllocations];
                                                                        if (isLinked) {
                                                                            updatedAlloc = updatedAlloc.filter((_, idx) => idx !== existingAllocIndex);
                                                                        } else {
                                                                            updatedAlloc.push({
                                                                                merchantId: m.id,
                                                                                merchantName: m.name,
                                                                                stock: null,
                                                                                costPrice: Number(productData.costPrice) || 0,
                                                                                sellingPrice: Number(productData.price) || 0
                                                                            });
                                                                        }
                                                                        updateField("merchantAllocations", updatedAlloc);
                                                                        updateField("merchantIds", updatedAlloc.map(a => a.merchantId));
                                                                    }}
                                                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 cursor-pointer ${
                                                                        isLinked
                                                                            ? "bg-indigo-600 text-white border-indigo-600 shadow-xs ring-2 ring-indigo-500/20"
                                                                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400"
                                                                    }`}
                                                                >
                                                                    <span>{isLinked ? "✓ مشترك مع" : "+ إضافة مشترك:"}</span>
                                                                    <span>{m.name}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                {/* Option B: Individual Stock & Cost Cards */}
                                                {currentAllocations.length > 0 && (
                                                    <div className="space-y-2.5 pt-1">
                                                        <div className="text-[11px] font-black text-slate-700 dark:text-slate-300 flex items-center gap-1">
                                                            <span>📦</span>
                                                            <span>تفاصيل رصيد بضاعة الأمانة وسعر التكلفة لكل وكيل مشترك:</span>
                                                        </div>
                                                        <p className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">اترك رصيد الأمانة فارغًا ليظهر المنتج للوكيل كمتاح دائمًا. الرقم المحدد يضع حدًا لكمية الوكيل ولا يكشف مخزون المتجر.</p>
                                                        <div className="grid grid-cols-1 gap-2.5">
                                                            {currentAllocations.map((alloc, idx) => (
                                                                <div 
                                                                    key={alloc.merchantId || idx}
                                                                    className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-950/60 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3"
                                                                >
                                                                    <div className="flex items-center gap-2 min-w-[160px]">
                                                                        <div className="w-7 h-7 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-black text-xs shrink-0">
                                                                            {idx + 1}
                                                                        </div>
                                                                        <div>
                                                                            <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                                                                                {alloc.merchantName}
                                                                            </div>
                                                                            <span className="text-[10px] text-slate-400 font-bold">وكيل أمانة مشترك</span>
                                                                        </div>
                                                                    </div>

                                                                    <div className="grid grid-cols-3 gap-2 flex-1">
                                                                        <div>
                                                                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                                                رصيد الأمانة (قطع)
                                                                            </label>
                                                                            <input
                                                                                type="number"
                                                                                min="0"
                                                                                value={alloc.stock ?? ''}
                                                                                onChange={e => {
                                                                                    const val = e.target.value === '' ? null : Math.max(0, parseInt(e.target.value, 10) || 0);
                                                                                    const updated = [...currentAllocations];
                                                                                    updated[idx] = { ...updated[idx], stock: val };
                                                                                    updateField("merchantAllocations", updated);
                                                                                }}
                                                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-black"
                                                                                placeholder="فارغ = متاح دائمًا"
                                                                            />
                                                                        </div>

                                                                        <div>
                                                                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                                                سعر التكلفة (ج.م)
                                                                            </label>
                                                                            <input
                                                                                type="number"
                                                                                min="0"
                                                                                step="0.5"
                                                                                value={alloc.costPrice ?? ""}
                                                                                onChange={e => {
                                                                                    const val = Math.max(0, parseFloat(e.target.value) || 0);
                                                                                    const updated = [...currentAllocations];
                                                                                    updated[idx] = { ...updated[idx], costPrice: val };
                                                                                    updateField("merchantAllocations", updated);
                                                                                }}
                                                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-black"
                                                                                placeholder={String(productData.costPrice || 0)}
                                                                            />
                                                                        </div>

                                                                        <div>
                                                                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                                                سعر البيع المقترح (ج.م)
                                                                            </label>
                                                                            <input
                                                                                type="number"
                                                                                min="0"
                                                                                step="0.5"
                                                                                value={alloc.sellingPrice ?? ""}
                                                                                onChange={e => {
                                                                                    const val = Math.max(0, parseFloat(e.target.value) || 0);
                                                                                    const updated = [...currentAllocations];
                                                                                    updated[idx] = { ...updated[idx], sellingPrice: val };
                                                                                    updateField("merchantAllocations", updated);
                                                                                }}
                                                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-black"
                                                                                placeholder={String(productData.price || 0)}
                                                                            />
                                                                        </div>
                                                                    </div>

                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            const updated = currentAllocations.filter((_, i) => i !== idx);
                                                                            updateField("merchantAllocations", updated);
                                                                            updateField("merchantIds", updated.map(a => a.merchantId));
                                                                        }}
                                                                        className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg text-xs font-bold transition-all cursor-pointer self-end md:self-center"
                                                                        title="إلغاء اشتراك هذا الموكل"
                                                                    >
                                                                        ✕ إزالة
                                                                    </button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* STEP 1: Pricing & Smart Profitability Simulator */}
                    {activeStep === 1 && (
                        <div className="space-y-6 animate-in fade-in duration-300">
                            {/* Smart Profitability Simulator Card */}
                            <div className="p-5 rounded-3xl bg-gradient-to-br from-indigo-900 via-slate-900 to-indigo-950 text-white border border-indigo-500/30 shadow-xl relative overflow-hidden">
                                <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
                                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-5 relative z-10">
                                    <div>
                                        <span className="text-[10px] font-black uppercase tracking-wider text-indigo-300 bg-indigo-500/20 px-2.5 py-1 rounded-lg border border-indigo-400/30">
                                            محاكي الجدوى الاقتصادية والربحية المباشر
                                        </span>
                                        <h4 className="text-lg font-black mt-2">تحليل الربح الصافي للعنصر الواحد</h4>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <div className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 border ${
                                            isProfitHealthy 
                                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
                                                : netProfit > 0 
                                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' 
                                                : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                                        }`}>
                                            <TrendingUp size={14} />
                                            {isProfitHealthy ? 'هامش ربح ممتاز (صحي)' : netProfit > 0 ? 'هامش ربح متوسط' : 'تحذير: لا يوجد ربح أو خسارة'}
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 relative z-10">
                                    <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-sm">
                                        <span className="text-xs text-slate-300 block">سعر البيع للجمهور</span>
                                        <span className="text-xl font-black text-white mt-1 block">{currentPrice.toLocaleString()} <span className="text-xs font-normal">ج.م</span></span>
                                    </div>
                                    <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-sm">
                                        <span className="text-xs text-slate-300 block">تكلفة العنصر (الشراء)</span>
                                        <span className="text-xl font-black text-rose-300 mt-1 block">{currentCost.toLocaleString()} <span className="text-xs font-normal">ج.م</span></span>
                                    </div>
                                    <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-sm">
                                        <span className="text-xs text-slate-300 block">الربح الصافي للقطعة</span>
                                        <span className={`text-xl font-black mt-1 block ${netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            {netProfit >= 0 ? '+' : ''}{netProfit.toLocaleString()} <span className="text-xs font-normal">ج.م</span>
                                        </span>
                                    </div>
                                    <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-sm">
                                        <span className="text-xs text-slate-300 block">نسبة هامش الربح %</span>
                                        <span className="text-xl font-black text-amber-300 mt-1 block">{profitMarginPercent}% <span className="text-[10px] text-slate-400 block sm:inline font-normal">(ROI: {roiPercent}%)</span></span>
                                    </div>
                                </div>

                                {/* Visual Ratio Bar */}
                                {currentPrice > 0 && (
                                    <div className="mt-4 pt-4 border-t border-white/10 relative z-10">
                                        <div className="flex justify-between text-[11px] text-slate-300 mb-1 font-bold">
                                            <span>نسبة التكلفة: {((currentCost / currentPrice) * 100).toFixed(0)}%</span>
                                            <span>نسبة الربح الصافي: {profitMarginPercent}%</span>
                                        </div>
                                        <div className="h-2.5 w-full bg-rose-500/30 rounded-full overflow-hidden flex">
                                            <div 
                                                style={{ width: `${Math.min(100, Math.max(0, (currentCost / currentPrice) * 100))}%` }} 
                                                className="bg-rose-500 h-full transition-all duration-300"
                                                title="التكلفة"
                                            ></div>
                                            <div 
                                                style={{ width: `${Math.min(100, Math.max(0, (netProfit / currentPrice) * 100))}%` }} 
                                                className="bg-emerald-500 h-full transition-all duration-300"
                                                title="الربح"
                                            ></div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {productData.merchantId && (() => {
                                const merchant = (settings.suppliers || []).find(s => s.id === productData.merchantId);
                                return (
                                    <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 flex items-center justify-between gap-3 text-xs">
                                        <div className="flex items-center gap-2.5">
                                            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                                                <HandCoins size={18} />
                                            </div>
                                            <div>
                                                <p className="font-black text-emerald-900 dark:text-emerald-200">
                                                    منتج تابع للموكل: {merchant?.name || productData.merchantId}
                                                </p>
                                                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                                                    سعر التكلفة هو المبلغ الذي سيتم اعتماده كمستحق للموكل عند تسوية الأوردر بعد خصم العمولة ومصاريف الشحن.
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Pricing Strategy Selector */}
                            <div className="bg-slate-50 dark:bg-slate-900/60 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-4">
                                <div>
                                    <label className="text-sm font-black text-slate-700 dark:text-slate-300 mb-2 block flex items-center gap-1.5">
                                        <Sliders size={16} className="text-indigo-500" />
                                        استراتيجية احتساب التكلفة والربح
                                    </label>
                                    <div className="grid grid-cols-3 gap-2 bg-slate-200/60 dark:bg-slate-800 p-1.5 rounded-2xl">
                                        <button 
                                            type="button" 
                                            onClick={() => updateField('profitMode', 'manual')} 
                                            className={`flex justify-center items-center gap-2 py-2.5 rounded-xl text-xs font-black transition-all ${productData.profitMode === 'manual' || !productData.profitMode ? 'bg-white dark:bg-slate-700 shadow text-indigo-600 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}
                                        >
                                            <Wallet size={14}/> يدوي (مباشر)
                                        </button>
                                        <button 
                                            type="button" 
                                            onClick={() => updateField('profitMode', 'margin')} 
                                            className={`flex justify-center items-center gap-2 py-2.5 rounded-xl text-xs font-black transition-all ${productData.profitMode === 'margin' ? 'bg-white dark:bg-slate-700 shadow text-indigo-600 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}
                                        >
                                            <Percent size={14}/> هامش ربح %
                                        </button>
                                        <button 
                                            type="button" 
                                            onClick={() => updateField('profitMode', 'commission')} 
                                            className={`flex justify-center items-center gap-2 py-2.5 rounded-xl text-xs font-black transition-all ${productData.profitMode === 'commission' ? 'bg-white dark:bg-slate-700 shadow text-indigo-600 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}
                                        >
                                            <HandCoins size={14}/> عمولة مسوقين
                                        </button>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
                                    <FormInput 
                                        label="سعر البيع الأساسي (ج.م)" 
                                        icon={<DollarSign size={16} className="text-emerald-500"/>} 
                                        type="number" 
                                        value={productData.price || ''} 
                                        onChange={e => updateField('price', Number(e.target.value))} 
                                        disabled={activeTrack === 'variant'}
                                        tooltip={activeTrack === 'variant' ? "يتم احتساب السعر من خلال جدول المتغيرات والمقاسات بالخطوة التالية" : undefined}
                                        placeholder="0.00" 
                                    />

                                    <FormInput 
                                        label="تكلفة العنصر (ج.م)" 
                                        icon={<Wallet size={16} className="text-rose-500"/>} 
                                        type="number" 
                                        value={productData.costPrice?.toFixed(2) || '0.00'} 
                                        onChange={e => updateField('costPrice', Number(e.target.value))} 
                                        disabled={productData.profitMode !== 'manual' && !!productData.profitMode} 
                                        readOnly={productData.profitMode !== 'manual' && !!productData.profitMode}
                                        placeholder="0.00" 
                                    />
                                </div>

                                {productData.profitMode === 'margin' && (
                                    <div className="p-4 bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/40 rounded-2xl animate-in fade-in duration-200">
                                        <FormInput 
                                            label="نسبة هامش الربح المستهدفة (%)" 
                                            icon={<Percent size={16} className="text-indigo-600"/>} 
                                            type="number" 
                                            value={productData.profitPercentage || ''} 
                                            onChange={e => updateField('profitPercentage', Number(e.target.value))} 
                                            placeholder="25" 
                                        />
                                        <p className="text-[11px] text-indigo-700 dark:text-indigo-400 mt-1.5 font-medium">سيقوم النظام باحتساب التكلفة تلقائياً بخصم هذه النسبة من سعر البيع.</p>
                                    </div>
                                )}

                                {productData.profitMode === 'commission' && (
                                    <div className="grid grid-cols-2 gap-4 p-4 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-2xl animate-in fade-in duration-200">
                                        <FormInput label="سعر البيع الأساسي (بدون عمولة)" icon={<DollarSign size={16}/>} type="number" value={productData.basePrice || ''} onChange={e => updateField('basePrice', Number(e.target.value))} />
                                        <FormInput label="نسبة عمولة المسوق / الشريك (%)" icon={<Percent size={16}/>} type="number" value={productData.commissionPercentage || ''} onChange={e => updateField('commissionPercentage', Number(e.target.value))} />
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* STEP 2: Stock & Warehouse Distribution OR Variant Matrix */}
                    {activeStep === 2 && (
                        <div className="space-y-6 animate-in fade-in duration-300">
                            {activeTrack === 'variant' ? (
                                <VariantManager productData={productData} setProductData={setProductData} settings={settings} />
                            ) : activeTrack === 'digital' ? (
                                <div className="p-8 text-center bg-slate-50 dark:bg-slate-900/50 rounded-3xl border border-slate-200 dark:border-slate-800">
                                    <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-3">
                                        <Zap size={28} />
                                    </div>
                                    <h4 className="font-extrabold text-base text-slate-800 dark:text-white">مسار الباقات والخدمات الرقمية</h4>
                                    <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">هذا المنتج لا يتطلب تتبع مخزون مادي أو شحن عبر شركات التوصيل. سيكون متاحاً دائماً للبيع (مخزون لا نهائي).</p>
                                </div>
                            ) : (
                                <div className="space-y-6">
                                    {/* General Stock Info */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                        <FormInput 
                                            label="إجمالي المخزون المتاح (جميع المستودعات)" 
                                            icon={<Package size={16} className="text-indigo-500"/>} 
                                            type="number" 
                                            value={productData.stockQuantity === null || productData.stockQuantity === undefined ? '' : productData.stockQuantity} 
                                            onChange={e => updateField('stockQuantity', e.target.value === '' ? null : Number(e.target.value))} 
                                            placeholder="100" 
                                            tooltip="اترك الخانة فارغة في حال كان المخزون غير محدود"
                                        />
                                        <FormInput 
                                            label="حد التنبيه عند النقص (Minimum Stock Level)" 
                                            icon={<AlertCircle size={16} className="text-amber-500"/>} 
                                            type="number" 
                                            value={productData.minStockLevel || ''} 
                                            onChange={e => updateField('minStockLevel', Number(e.target.value))}
                                            placeholder="5" 
                                            tooltip="سيتم إرسال تنبيه آلي عندما يصل رصيد هذا المنتج إلى هذا الرقم أو أقل"
                                        />
                                    </div>

                                    {/* Smart Warehouse Distribution Box */}
                                    {(settings.warehouses || []).length > 0 && productData.stockQuantity !== null && (
                                        <div className="p-5 bg-gradient-to-br from-amber-50/70 via-white to-amber-50/30 dark:from-amber-950/20 dark:via-slate-900 dark:to-slate-900 border border-amber-200/70 dark:border-amber-900/40 rounded-3xl space-y-4">
                                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                                                <div>
                                                    <h5 className="text-sm font-black text-amber-800 dark:text-amber-300 flex items-center gap-2">
                                                        <Layers size={16} className="text-amber-600"/>
                                                        توزيع المخزون على المستودعات والفروع
                                                    </h5>
                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">حدد رصيد كل مستودع بدقة أو استخدم التوزيع الآلي السريع</p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button 
                                                        type="button" 
                                                        onClick={distributeStockEqually}
                                                        className="text-[11px] font-black px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 border border-amber-300/40 transition-colors"
                                                    >
                                                        ⚡ توزيع بالتساوي
                                                    </button>
                                                    <button 
                                                        type="button" 
                                                        onClick={focusStockInDefault}
                                                        className="text-[11px] font-black px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 border border-slate-300/40 transition-colors"
                                                    >
                                                        🏢 تركيز بالمخزن الرئيسي
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                                {(settings.warehouses || []).map((wh, idx) => {
                                                    const currentWhStock = productData.warehouseStock?.[wh.id] ?? 0;
                                                    return (
                                                        <div key={wh.id} className="p-3 bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm flex items-center justify-between gap-3">
                                                            <div className="min-w-0">
                                                                <span className="text-xs font-bold text-slate-800 dark:text-white block truncate flex items-center gap-1.5">
                                                                    <span className={`w-2 h-2 rounded-full ${idx === 0 ? 'bg-indigo-500' : 'bg-slate-400'}`}></span>
                                                                    {wh.name}
                                                                </span>
                                                                <span className="text-[10px] text-slate-400 block truncate">{wh.isDefault ? 'المستودع الرئيسي' : 'فرع إضافي'}</span>
                                                            </div>
                                                            <input 
                                                                type="number" 
                                                                value={currentWhStock || ''} 
                                                                onChange={(e) => {
                                                                    const val = e.target.value === '' ? 0 : Number(e.target.value);
                                                                    const currentStock = productData.warehouseStock || {};
                                                                    const newWhStock = { ...currentStock, [wh.id]: val };
                                                                    const newTotal = Object.values(newWhStock).reduce((sum, v) => sum + (Number(v) || 0), 0);
                                                                    updateField('warehouseStock', newWhStock);
                                                                    updateField('stockQuantity', newTotal);
                                                                }}
                                                                className="w-20 p-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-black text-center outline-none focus:ring-2 focus:ring-amber-500/30"
                                                                placeholder="0"
                                                            />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    <FormInput 
                                        label="تاريخ انتهاء الصلاحية (إن وجد)" 
                                        icon={<Calendar size={16} className="text-rose-500"/>} 
                                        type="date" 
                                        value={productData.expiryDate || ''} 
                                        onChange={e => updateField('expiryDate', e.target.value)} 
                                        tooltip="يساعد النظام في إصدار تنبيهات قبل موعد انتهاء الصلاحية بـ 30 يوماً"
                                    />
                                </div>
                            )}
                        </div>
                    )}

                    {/* STEP 3: Gallery & AI Content Assistant */}
                    {activeStep === 3 && (
                        <div className="space-y-6 animate-in fade-in duration-300">
                            
                            {/* AI Content Assistant Banner */}
                            <div className="p-5 rounded-3xl bg-gradient-to-r from-purple-900 via-indigo-950 to-slate-900 text-white border border-purple-500/30 shadow-lg relative overflow-hidden">
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative z-10">
                                    <div className="flex items-center gap-3">
                                        <div className="w-12 h-12 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300 shrink-0">
                                            <Wand2 size={24} className={isGenerating ? "animate-spin" : ""} />
                                        </div>
                                        <div>
                                            <h4 className="font-extrabold text-base sm:text-lg flex items-center gap-2">
                                                المساعد الذكي لصياغة الوصف والـ SEO (Gemini AI)
                                                <span className="text-[9px] bg-purple-500/30 text-purple-200 px-2 py-0.5 rounded-full border border-purple-400/30">AI Powered</span>
                                            </h4>
                                            <p className="text-xs text-purple-200/80 mt-0.5">اصنع وصفاً تسويقياً جذاباً ومحسناً لمحركات البحث بضغطة زر واحدة</p>
                                        </div>
                                    </div>
                                    <button 
                                        type="button" 
                                        onClick={() => onGenerateDescription(isEditing)} 
                                        disabled={isGenerating} 
                                        className="px-5 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-purple-900/50 transition-all active:scale-95 disabled:opacity-50 shrink-0 cursor-pointer"
                                    >
                                        {isGenerating ? <RefreshCw size={16} className="animate-spin"/> : <Sparkles size={16}/>}
                                        {isGenerating ? 'جاري الصياغة الذكية...' : 'توليد وصف تسويقي الآن'}
                                    </button>
                                </div>
                            </div>

                            {/* Description textarea */}
                            <div>
                                <FormInput 
                                    as="textarea" 
                                    label="الوصف التفصيلي والمميزات التسويقية" 
                                    icon={<FileText size={16} className="text-indigo-500"/>} 
                                    value={productData.description || ''} 
                                    onChange={e => updateField('description', e.target.value)} 
                                    placeholder="اكتب وصفاً جذاباً لمنتجك يوضح مميزاته، خاماته، وفوائده للعميل..." 
                                    className="h-36 leading-relaxed" 
                                />
                            </div>

                            {/* Modern Photo Gallery Uploader */}
                            <div className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-6">
                                <div className="flex items-center justify-between">
                                    <label className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                        <ImageIcon size={18} className="text-indigo-500" />
                                        معرض صور المنتج (الرئيسية والإضافية)
                                    </label>
                                    <div className="flex items-center gap-2">
                                        <button 
                                            type="button" 
                                            onClick={() => setShowUrlInput(!showUrlInput)}
                                            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-1.5 rounded-xl hover:bg-indigo-100 transition-colors flex items-center gap-1"
                                        >
                                            <Globe size={14} /> إضافة برابط URL
                                        </button>
                                        <button 
                                            type="button" 
                                            onClick={() => galleryInputRef.current?.click()}
                                            disabled={isUploadingProductImages}
                                            className="text-xs font-bold text-white bg-indigo-600 px-3.5 py-1.5 rounded-xl hover:bg-indigo-700 transition-colors flex items-center gap-1 shadow-sm disabled:opacity-60 disabled:cursor-wait"
                                        >
                                            {isUploadingProductImages ? <RefreshCw size={14} className="animate-spin" /> : <Upload size={14} />}
                                            {isPreparingImages ? 'جاري تجهيز وضغط الصور...' : isUploadingProductImages ? 'جاري رفع الصور...' : 'رفع عدة صور دفعة واحدة'}
                                        </button>
                                    </div>
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    حدّد حتى 20 صورة مرة واحدة؛ تُضغط صور JPEG وPNG وWebP تلقائيًا (حتى 1920 بكسل وجودة 82%) قبل الرفع. كل صورة بحد أقصى 10 ميجابايت، وروابطها تبدأ بـ https://abdomedi.com/images/.
                                </p>
                                <p className="text-[11px] text-indigo-600 dark:text-indigo-300">اسحب صور المعرض لتغيير ترتيبها، أو استخدم السهمين على كل صورة؛ يُحفظ الترتيب عند حفظ المنتج.</p>
                                {isUploadingProductImages && (
                                    <motion.div
                                        role="status"
                                        aria-live="polite"
                                        initial={{ opacity: 0, y: -4 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-3 shadow-sm"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className="w-9 h-9 shrink-0 rounded-xl bg-white dark:bg-indigo-900 flex items-center justify-center text-indigo-600 dark:text-indigo-300 shadow-sm">
                                                <RefreshCw size={18} className="animate-spin" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-xs font-extrabold text-indigo-900 dark:text-indigo-100">
                                                    {isPreparingImages
                                                        ? `جاري ضغط وتجهيز ${uploadingImageCount === 1 ? 'صورة واحدة' : `${uploadingImageCount} صور`} قبل الرفع`
                                                        : uploadProgress < 100
                                                            ? `جاري رفع ${uploadingImageCount === 1 ? 'صورة واحدة' : `${uploadingImageCount} صور`} إلى المنصة`
                                                            : 'اكتمل إرسال الملفات؛ جارٍ تأكيد حفظها'}
                                                </p>
                                                <p className="text-[10px] text-indigo-700/80 dark:text-indigo-200/80 mt-0.5">
                                                    {isPreparingImages
                                                        ? 'يتم تجهيز الصور على جهازك؛ سيبدأ شريط النسبة عند إرسالها.'
                                                        : uploadProgress < 100 ? 'النسبة محسوبة من البيانات المرسلة فعليًا.' : 'تُضاف الصور للمعرض فور تأكيد الخادم.'}
                                                </p>
                                            </div>
                                            {!isPreparingImages && (
                                                <span className="shrink-0 text-sm font-black tabular-nums text-indigo-700 dark:text-indigo-200" dir="ltr">
                                                    {uploadProgress}%
                                                </span>
                                            )}
                                        </div>
                                        {isPreparingImages ? (
                                            <div className="mt-3 h-2 overflow-hidden rounded-full bg-indigo-200 dark:bg-indigo-900">
                                                <motion.div className="h-full w-1/3 rounded-full bg-indigo-600 dark:bg-indigo-400" animate={{ x: ['-100%', '300%'] }} transition={{ repeat: Infinity, duration: 1.25, ease: 'linear' }} />
                                            </div>
                                        ) : (
                                            <div
                                                className="mt-3 h-2 overflow-hidden rounded-full bg-indigo-200 dark:bg-indigo-900"
                                                role="progressbar"
                                                aria-label="نسبة إرسال صور المنتج"
                                                aria-valuemin={0}
                                                aria-valuemax={100}
                                                aria-valuenow={uploadProgress}
                                                aria-valuetext={`${uploadProgress}%`}
                                            >
                                                <motion.div
                                                    className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
                                                    animate={{ width: `${uploadProgress}%` }}
                                                    transition={{ duration: 0.15, ease: 'linear' }}
                                                />
                                            </div>
                                        )}
                                    </motion.div>
                                )}

                                {showUrlInput && (
                                    <div className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700 flex gap-2 animate-in slide-in-from-top-2 duration-200">
                                        <input 
                                            type="url" 
                                            value={newImageUrl} 
                                            onChange={e => setNewImageUrl(e.target.value)} 
                                            placeholder="https://example.com/image.jpg" 
                                            className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 text-xs font-bold outline-none"
                                        />
                                        <button type="button" onClick={addImageUrl} className="px-4 py-2 bg-emerald-600 text-white text-xs font-black rounded-xl hover:bg-emerald-700 transition-colors">إضافة الصورة</button>
                                    </div>
                                )}

                                <input 
                                    type="file" 
                                    ref={galleryInputRef} 
                                    className="hidden" 
                                    accept="image/*" 
                                    multiple
                                    onChange={(e) => handleFileUpload(e, 'images')} 
                                />
                                <input 
                                    type="file" 
                                    ref={thumbnailInputRef} 
                                    className="hidden" 
                                    accept="image/*" 
                                    onChange={(e) => handleFileUpload(e, 'thumbnail')} 
                                />

                                {/* Visual Image Grid */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                                    {/* Thumbnail Cover Card */}
                                    {(() => {
                                        const allProductImages = Array.from(new Set([productData.thumbnail, ...(productData.images || [])].filter(Boolean))) as string[];
                                        const activeShippingImages = Array.isArray(productData.shippingImages) && productData.shippingImages.length > 0
                                            ? productData.shippingImages.filter(u => allProductImages.includes(u))
                                            : (productData.thumbnail ? [productData.thumbnail] : allProductImages.slice(0, 1));
                                        const isThumbSelectedForShipping = Boolean(productData.thumbnail && activeShippingImages.includes(productData.thumbnail));

                                        return (
                                            <>
                                                <div 
                                                    onClick={() => thumbnailInputRef.current?.click()}
                                                    className={`aspect-square rounded-2xl border-2 ${isThumbSelectedForShipping ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-dashed border-indigo-300 dark:border-indigo-800'} bg-indigo-50/30 dark:bg-indigo-950/10 hover:bg-indigo-50/80 transition-all cursor-pointer relative overflow-hidden flex flex-col items-center justify-center p-2 group`}
                                                >
                                                    {productData.thumbnail ? (
                                                        <>
                                                            <ProductImage 
                                                              src={productData.thumbnail} 
                                                              alt="الصورة الرئيسية" 
                                                              containerClassName="w-full h-full rounded-xl" 
                                                              fallbackIconSize={24} 
                                                            />
                                                            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[11px] font-black pointer-events-none">
                                                                تغيير الصورة الرئيسية
                                                            </div>
                                                            <span className="absolute bottom-1.5 right-1.5 bg-indigo-600 text-white text-[9px] font-black px-2 py-0.5 rounded-md shadow z-10">الرئيسية</span>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => toggleShippingImage(productData.thumbnail!, e)}
                                                                className={`absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-md text-[9px] font-black shadow z-10 flex items-center gap-1 transition-all ${
                                                                    isThumbSelectedForShipping
                                                                        ? 'bg-emerald-600 text-white'
                                                                        : 'bg-black/70 text-slate-200 hover:bg-emerald-600 hover:text-white'
                                                                }`}
                                                                title="تحديد / إلغاء تحديد الصورة لإرسالها لشركة الشحن عند فتح الشحنة"
                                                            >
                                                                <Truck size={10} />
                                                                {isThumbSelectedForShipping ? 'تُرسل للشحن ✓' : 'تحديد للشحن'}
                                                            </button>
                                                            <div className="absolute top-1.5 left-1.5 flex gap-1 z-10">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        const oldThumb = productData.thumbnail;
                                                                        updateField('thumbnail', '');
                                                                        if (oldThumb) {
                                                                            updateField('shippingImages', (productData.shippingImages || []).filter(u => u !== oldThumb));
                                                                            deleteProductImage(oldThumb).catch((err) => {
                                                                                console.warn('[STORAGE] Failed to delete thumbnail from R2:', err);
                                                                            });
                                                                        }
                                                                    }}
                                                                    className="w-7 h-7 rounded-lg bg-red-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:bg-red-700 shadow-lg"
                                                                    title="حذف الصورة الرئيسية وتفريغها من التخزين"
                                                                >
                                                                    <Trash2 size={12} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => copyImageUrlToClipboard(productData.thumbnail!, e)}
                                                                    className="w-7 h-7 rounded-lg bg-black/75 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:bg-indigo-600 shadow-lg"
                                                                    title="نسخ رابط الصورة المباشر"
                                                                >
                                                                    {copiedImageUrl === productData.thumbnail ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                                                                </button>
                                                            </div>
                                                        </>
                                                    ) : (
                                                        <div className="text-center text-indigo-500">
                                                            <FileUp size={24} className="mx-auto mb-1 group-hover:scale-110 transition-transform" />
                                                            <span className="text-[11px] font-extrabold block">الصورة الرئيسية</span>
                                                            <span className="text-[9px] text-slate-400 block mt-0.5">اضغط للرفع</span>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Gallery Images */}
                                                {(productData.images || []).map((imgUrl, index) => {
                                                    const isSelectedForShipping = activeShippingImages.includes(imgUrl);
                                                    return (
                                                        <div
                                                            key={`${imgUrl}-${index}`}
                                                            draggable={!isUploadingProductImages}
                                                            onDragStart={(event) => {
                                                                setDraggedGalleryImageIndex(index);
                                                                event.dataTransfer.effectAllowed = 'move';
                                                                event.dataTransfer.setData('text/plain', String(index));
                                                            }}
                                                            onDragOver={(event) => {
                                                                event.preventDefault();
                                                                event.dataTransfer.dropEffect = 'move';
                                                            }}
                                                            onDrop={(event) => {
                                                                event.preventDefault();
                                                                const fromIndex = draggedGalleryImageIndex ?? Number(event.dataTransfer.getData('text/plain'));
                                                                if (Number.isInteger(fromIndex)) reorderGalleryImage(fromIndex, index);
                                                                setDraggedGalleryImageIndex(null);
                                                            }}
                                                            onDragEnd={() => setDraggedGalleryImageIndex(null)}
                                                            title="اسحب لترتيب الصورة"
                                                            className={`aspect-square rounded-2xl border-2 ${isSelectedForShipping ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-800'} bg-slate-100 dark:bg-slate-800 relative overflow-hidden group shadow-sm cursor-grab active:cursor-grabbing transition-all ${draggedGalleryImageIndex === index ? 'opacity-50 scale-95' : ''}`}
                                                        >
                                                            <ProductImage 
                                                              src={imgUrl} 
                                                              alt={`صورة المعرض ${index + 1}`} 
                                                              containerClassName="w-full h-full rounded-2xl" 
                                                              fallbackIconSize={20} 
                                                            />
                                                            <button 
                                                                type="button" 
                                                                onClick={() => removeImage(index)}
                                                                className="absolute top-1.5 left-1.5 w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:scale-110 shadow-lg z-10"
                                                                title="حذف الصورة"
                                                            >
                                                                <Trash2 size={13} />
                                                            </button>
                                                            <div className="absolute top-1.5 right-1.5 flex gap-1 z-10">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => copyImageUrlToClipboard(imgUrl, e)}
                                                                    className="w-7 h-7 rounded-lg bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-indigo-600"
                                                                    title="نسخ رابط الصورة المباشر"
                                                                >
                                                                    {copiedImageUrl === imgUrl ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => moveGalleryImage(index, -1)}
                                                                    disabled={index === 0 || isUploadingProductImages}
                                                                    className="w-7 h-7 rounded-lg bg-black/70 text-white flex items-center justify-center disabled:opacity-40 hover:bg-indigo-600"
                                                                    title="نقل الصورة إلى موضع أسبق"
                                                                    aria-label="نقل الصورة إلى موضع أسبق"
                                                                >
                                                                    <ArrowUp size={13} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => moveGalleryImage(index, 1)}
                                                                    disabled={index === (productData.images || []).length - 1 || isUploadingProductImages}
                                                                    className="w-7 h-7 rounded-lg bg-black/70 text-white flex items-center justify-center disabled:opacity-40 hover:bg-indigo-600"
                                                                    title="نقل الصورة إلى موضع لاحق"
                                                                    aria-label="نقل الصورة إلى موضع لاحق"
                                                                >
                                                                    <ArrowDown size={13} />
                                                                </button>
                                                            </div>
                                                            <div className="absolute bottom-1.5 inset-x-1.5 flex items-center justify-between gap-1 z-10">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => toggleShippingImage(imgUrl, e)}
                                                                    className={`px-2 py-1 rounded-lg text-[9px] font-black shadow flex items-center gap-1 transition-all ${
                                                                        isSelectedForShipping
                                                                            ? 'bg-emerald-600 text-white'
                                                                            : 'bg-black/75 text-slate-200 hover:bg-emerald-600 hover:text-white'
                                                                    }`}
                                                                    title="تحديد / إلغاء تحديد الصورة لإرسالها لشركة الشحن"
                                                                >
                                                                    <Truck size={10} />
                                                                    {isSelectedForShipping ? 'للشحن ✓' : 'تحديد للشحن'}
                                                                </button>
                                                                <button 
                                                                    type="button" 
                                                                    onClick={() => updateField('thumbnail', imgUrl)}
                                                                    className="px-2 py-1 bg-black/75 text-white text-[9px] font-extrabold rounded-lg opacity-0 group-hover:opacity-100 transition-opacity text-center hover:bg-indigo-600"
                                                                >
                                                                    كرئيسية
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </>
                                        );
                                    })()}

                                    {/* Add More Photo Box */}
                                    <div 
                                        onClick={() => galleryInputRef.current?.click()}
                                        className="aspect-square rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 hover:border-slate-400 transition-all cursor-pointer flex flex-col items-center justify-center p-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 group"
                                    >
                                        <Plus size={24} className="group-hover:scale-110 transition-transform mb-1" />
                                        <span className="text-[11px] font-bold">إضافة المزيد</span>
                                    </div>
                                </div>

                                {/* Default Shipping Carrier Images Control Box */}
                                {(() => {
                                    const allProductImages = Array.from(new Set([productData.thumbnail, ...(productData.images || [])].filter(Boolean))) as string[];
                                    if (allProductImages.length === 0) return null;
                                    const activeShippingImages = Array.isArray(productData.shippingImages) && productData.shippingImages.length > 0
                                        ? productData.shippingImages.filter(u => allProductImages.includes(u))
                                        : (productData.thumbnail ? [productData.thumbnail] : allProductImages.slice(0, 1));
                                    return (
                                        <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                            <div className="flex items-start gap-2.5">
                                                <div className="p-2 rounded-xl bg-emerald-600 text-white shrink-0 mt-0.5">
                                                    <Truck size={15} />
                                                </div>
                                                <div>
                                                    <h5 className="text-xs font-black text-emerald-950 dark:text-emerald-200 flex items-center gap-2">
                                                        <span>صور المعاينة المرسلة تلقائياً لشركة الشحن (بوسطة)</span>
                                                        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black">
                                                            محدد {activeShippingImages.length} من {allProductImages.length}
                                                        </span>
                                                    </h5>
                                                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                                                        اضغط على زر «تحديد للشحن» أسفل أي صورة أعلاه لاختيار صورة أو أكثر تُرسل تلقائياً لشركة الشحن عند إنشاء أي أوردر لهذا المنتج (مع إمكانية تغييرها داخل الأوردر نفسه).
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => updateField('shippingImages', allProductImages.slice(0, 10))}
                                                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black transition-colors cursor-pointer"
                                                >
                                                    تحديد كل الصور ({Math.min(10, allProductImages.length)})
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => updateField('shippingImages', productData.thumbnail ? [productData.thumbnail] : allProductImages.slice(0, 1))}
                                                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold transition-colors cursor-pointer"
                                                >
                                                    الرئيسية فقط
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                        </div>
                    )}

                </form>

                {/* Footer Navigation & Save */}
                <div className="p-4 sm:p-5 bg-slate-50 dark:bg-slate-950/90 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-shrink-0">
                    <div className="flex items-center gap-2">
                        {activeStep > 0 && (
                            <button 
                                type="button" 
                                onClick={() => setActiveStep(prev => prev - 1)} 
                                className="px-4 py-2.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-2xl font-bold text-xs sm:text-sm border border-slate-200 dark:border-slate-700 hover:bg-slate-100 transition-all flex items-center gap-1.5"
                            >
                                <ArrowRight size={16} /> السابق
                            </button>
                        )}
                        <button 
                            type="button" 
                            onClick={onClose} 
                            disabled={isSaving} 
                            className="px-4 py-2.5 bg-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 rounded-2xl font-bold text-xs sm:text-sm transition-all"
                        >
                            إلغاء
                        </button>
                    </div>

                    <div className="flex items-center gap-2.5">
                        {activeStep < 3 ? (
                            <button 
                                type="button" 
                                onClick={() => setActiveStep(prev => prev + 1)} 
                                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-xs sm:text-sm transition-all flex items-center gap-2 shadow-lg shadow-indigo-600/25 active:scale-95"
                            >
                                التالي <ArrowLeft size={16} />
                            </button>
                        ) : (
                            <button 
                                type="submit" 
                                form="product-form" 
                                disabled={isSaving} 
                                className="px-8 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl font-black text-sm transition-all flex items-center justify-center gap-2.5 shadow-xl shadow-emerald-600/30 active:scale-95 disabled:opacity-50 cursor-pointer"
                            >
                                {isSaving ? <RefreshCw size={18} className="animate-spin" /> : <Save size={18} />} 
                                {isSaving ? 'جاري الحفظ...' : (isEditing ? 'حفظ التعديلات' : 'اعتماد وحفظ المنتج')}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};


// --- Upgraded Component: VariantManager ---
const VariantManager = ({ productData, setProductData, settings }: any) => {
    const handleOptionToggle = (optionName: string, isChecked: boolean) => {
        const currentOptions = productData.options || [];
        const newOptions = isChecked ? [...currentOptions, optionName] : currentOptions.filter((o: string) => o !== optionName);
        setProductData((prev: Product) => ({ ...prev, options: newOptions }));
    };

    const generateVariants = () => {
        const selectedGlobalOptions = (settings.globalOptions || []).filter((go: any) => (productData.options || []).includes(go.name));
        if (selectedGlobalOptions.length === 0) return;

        const valueArrays = selectedGlobalOptions.map((go: any) => go.values);
        const cartesian = (...a: any[]) => a.reduce((a, b) => a.flatMap((d: any) => b.map((e: any) => [d, e].flat())));
        const combinations = cartesian(...valueArrays);
        
        const newVariants: ProductVariant[] = combinations.map((combo: string | string[], index: number) => {
            const comboArray = Array.isArray(combo) ? combo : [combo];
            const options: { [key: string]: string } = {};
            selectedGlobalOptions.forEach((opt: any, i: number) => {
                options[opt.name] = comboArray[i];
            });

            const existingVariant = (productData.variants || []).find((v: any) => {
                return JSON.stringify(v.options) === JSON.stringify(options);
            });

            return {
                id: existingVariant?.id || `${Date.now()}-${index}`,
                options: options,
                sku: existingVariant?.sku || `${productData.sku || 'SKU'}-${comboArray.join('-')}`,
                price: existingVariant?.price || productData.price || 0,
                stockQuantity: existingVariant?.stockQuantity || 0,
                warehouseStock: existingVariant?.warehouseStock || {}
            };
        });

        const totalStock = newVariants.reduce((sum, v) => sum + (v.stockQuantity || 0), 0);
        setProductData((prev: Product) => ({ ...prev, variants: newVariants, stockQuantity: totalStock }));
    };

    const updateVariant = (variantId: string, field: keyof ProductVariant | 'warehouseStock', value: any) => {
        const updatedVariants = productData.variants.map((v: ProductVariant) => {
            if (v.id === variantId) {
                if (field === 'warehouseStock') {
                    return { ...v, warehouseStock: value };
                }
                return { ...v, [field]: value };
            }
            return v;
        });
        const totalStock = updatedVariants.reduce((sum: number, v: ProductVariant) => sum + (v.stockQuantity || 0), 0);
        setProductData((prev: Product) => ({ ...prev, variants: updatedVariants, stockQuantity: totalStock }));
    };

    const applyBulkPrice = (val: number) => {
        const updated = (productData.variants || []).map((v: ProductVariant) => ({ ...v, price: val }));
        setProductData((prev: Product) => ({ ...prev, variants: updated }));
    };

    const applyBulkStock = (val: number) => {
        const updated = (productData.variants || []).map((v: ProductVariant) => ({ ...v, stockQuantity: val }));
        const totalStock = updated.reduce((sum: number, v: ProductVariant) => sum + (v.stockQuantity || 0), 0);
        setProductData((prev: Product) => ({ ...prev, variants: updated, stockQuantity: totalStock }));
    };

    return (
        <div className="p-5 bg-gradient-to-br from-slate-50 via-white to-slate-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-center justify-between">
                <div>
                    <h4 className="font-extrabold text-base text-slate-900 dark:text-white flex items-center gap-2">
                        <LayoutGrid size={18} className="text-purple-600" />
                        منشئ مصفوفة المتغيرات والمقاسات
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">قم باختيار الخصائص المتوفرة وتوليد الأصناف تلقائياً مع تخصيص الأرصدة</p>
                </div>
            </div>

            <div className="space-y-4">
                <div>
                    <label className="text-xs font-black text-slate-700 dark:text-slate-300 mb-2.5 block">1. اختر الخصائص المتوفرة لهذا المنتج:</label>
                    <div className="flex flex-wrap gap-2.5">
                        {(settings.globalOptions || []).map((opt: any) => {
                            const isSelected = (productData.options || []).includes(opt.name);
                            return (
                                <label key={opt.id} className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl border-2 transition-all cursor-pointer select-none ${isSelected ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-600 text-purple-700 dark:text-purple-300 font-extrabold shadow-sm' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 font-bold hover:border-purple-300'}`}>
                                    <input type="checkbox" checked={isSelected} onChange={e => handleOptionToggle(opt.name, e.target.checked)} className="rounded text-purple-600 h-4 w-4 focus:ring-purple-500" />
                                    <span>{opt.name}</span>
                                    <span className="text-[10px] bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 rounded-md font-normal">{(opt.values || []).length} قيم</span>
                                </label>
                            );
                        })}
                    </div>
                </div>

                <button 
                    type="button" 
                    onClick={generateVariants} 
                    disabled={(productData.options || []).length === 0} 
                    className="w-full py-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-600/25 transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                >
                    <ChevronsUpDown size={18} /> 2. توليد وتحديث مصفوفة المتغيرات
                </button>

                {(productData.variants || []).length > 0 && (
                    <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                            <label className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                <CheckCircle size={14} className="text-emerald-500" /> 3. قائمة المتغيرات المولدة ({(productData.variants || []).length} صنف)
                            </label>
                            <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-400">تطبيق سريع للكل:</span>
                                <input 
                                    type="number" 
                                    placeholder="سعر موحد" 
                                    onBlur={(e) => { if(e.target.value) applyBulkPrice(Number(e.target.value)); e.target.value = ''; }} 
                                    className="w-24 p-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold text-center" 
                                />
                                <input 
                                    type="number" 
                                    placeholder="رصيد موحد" 
                                    onBlur={(e) => { if(e.target.value) applyBulkStock(Number(e.target.value)); e.target.value = ''; }} 
                                    className="w-24 p-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold text-center" 
                                />
                            </div>
                        </div>

                        <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                            {productData.variants.map((variant: ProductVariant) => (
                                <div key={variant.id} className="p-3.5 bg-white dark:bg-slate-800/90 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm space-y-2.5 hover:border-purple-300 transition-all">
                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                                        <div className="sm:col-span-3 flex items-center gap-2">
                                            {/* Variant Specific Image Picker */}
                                            <div className="relative group/vimg shrink-0">
                                                {variant.image ? (
                                                    <div className="w-10 h-10 rounded-xl overflow-hidden border border-purple-300 dark:border-purple-700 relative">
                                                        <img src={variant.image} alt="" className="w-full h-full object-cover" />
                                                        <button
                                                            type="button"
                                                            onClick={() => updateVariant(variant.id, 'image', '')}
                                                            className="absolute inset-0 bg-red-600/80 text-white flex items-center justify-center opacity-0 group-hover/vimg:opacity-100 transition-opacity"
                                                            title="إلغاء صورة التنوع"
                                                        >
                                                            <Trash2 size={12} />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="w-10 h-10 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-400 bg-slate-50 dark:bg-slate-900">
                                                        <ImageIcon size={16} />
                                                    </div>
                                                )}
                                                <select
                                                    value={variant.image || ''}
                                                    onChange={e => updateVariant(variant.id, 'image', e.target.value)}
                                                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                                                    title="اختر صورة لهذا التنوع من صور المنتج"
                                                >
                                                    <option value="">بدون صورة محددة</option>
                                                    {Array.from(new Set([productData.thumbnail, ...(productData.images || [])].filter(Boolean))).map((u, ui) => (
                                                        <option key={ui} value={u}>صورة #{ui + 1}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="min-w-0 flex-1 font-extrabold text-xs text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 px-2.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800/60 text-center truncate" title={Object.values(variant.options).join(' - ')}>
                                                {Object.values(variant.options).join(' - ')}
                                            </div>
                                        </div>
                                        <div className="sm:col-span-3 relative">
                                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[9px] text-slate-400 font-bold">SKU</span>
                                            <input type="text" value={variant.sku} onChange={e => updateVariant(variant.id, 'sku', e.target.value)} placeholder="SKU" className="w-full text-xs font-bold pr-10 pl-3 py-2 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 outline-none focus:border-purple-500" />
                                        </div>
                                        <div className="sm:col-span-3 relative">
                                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[9px] text-slate-400 font-bold">السعر</span>
                                            <input type="number" value={variant.price} onChange={e => updateVariant(variant.id, 'price', Number(e.target.value))} placeholder="السعر" className="w-full text-xs font-black pr-11 pl-3 py-2 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 outline-none focus:border-purple-500" />
                                        </div>
                                        <div className="sm:col-span-3 relative">
                                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[9px] text-slate-400 font-bold">الكمية</span>
                                            <input type="number" value={variant.stockQuantity === null || variant.stockQuantity === undefined ? '' : variant.stockQuantity} onChange={e => updateVariant(variant.id, 'stockQuantity', e.target.value === '' ? null : Number(e.target.value))} placeholder="الكمية" className="w-full text-xs font-black pr-11 pl-3 py-2 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 outline-none focus:border-purple-500" />
                                        </div>
                                    </div>

                                    {(settings.warehouses || []).length > 0 && (
                                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                                            <span className="text-[10px] font-extrabold text-slate-400">توزيع المستودعات:</span>
                                            {(settings.warehouses || []).map(wh => (
                                                <div key={wh.id} className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 rounded-xl border border-slate-200/60 dark:border-slate-800">
                                                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 truncate max-w-[80px]">{wh.name}:</span>
                                                    <input 
                                                        type="number" 
                                                        value={variant.warehouseStock?.[wh.id] ?? ''} 
                                                        onChange={(e) => {
                                                            const val = e.target.value === '' ? 0 : Number(e.target.value);
                                                            const currentStock = variant.warehouseStock || {};
                                                            const newWhStock = { ...currentStock, [wh.id]: val };
                                                            updateVariant(variant.id, 'warehouseStock', newWhStock);
                                                            const totalVarStock = Object.values(newWhStock).reduce((sum: number, v: any) => sum + (Number(v) || 0), 0);
                                                            updateVariant(variant.id, 'stockQuantity', totalVarStock);
                                                        }}
                                                        className="w-12 bg-transparent text-xs font-black border-none outline-none p-0 text-center text-indigo-600 dark:text-indigo-400"
                                                        placeholder="0"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

const FormInput = ({ label, icon, as = 'input', actionButton, tooltip, ...props }: any) => {
    const Component = as;
    return (
        <div>
            <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                    {icon} {label}
                    {tooltip && (
                        <div className="relative group inline-flex">
                            <Info size={14} className="text-slate-400 hover:text-indigo-500 cursor-help transition-colors" />
                            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block w-56 p-2.5 bg-slate-900 text-white text-[11px] rounded-xl shadow-2xl z-50 text-center font-normal leading-relaxed border border-slate-700">
                                {tooltip}
                                <div className="absolute top-full left-1/2 -translate-x-1/2 border-8 border-transparent border-t-slate-900"></div>
                            </div>
                        </div>
                    )}
                </label>
                {actionButton}
            </div>
            <Component {...props} className={`block w-full px-4 py-3 bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 dark:text-white transition-all font-bold text-xs sm:text-sm disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400 ${props.className || ''}`} />
        </div>
    );
};

interface SelectiveSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  selectedIds: Set<string>;
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  onConfirm: () => void;
  isSyncing: boolean;
}

const SelectiveSyncModal: React.FC<SelectiveSyncModalProps> = ({ 
  isOpen, onClose, products, selectedIds, setSelectedIds, onConfirm, isSyncing 
}) => {
  if (!isOpen) return null;

  const toggleProduct = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  const toggleAll = () => {
    if (selectedIds.size === products.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(products.map(p => p.id)));
    }
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-slate-200 dark:border-slate-800 flex flex-col max-h-[85vh]">
        <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-xl font-bold dark:text-white flex items-center gap-2"><ListChecks size={20} className="text-indigo-500" /> اختيار منتجات للمزامنة</h3>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"><XCircle size={24} className="text-slate-400 dark:text-slate-600" /></button>
        </div>
        
        <div className="p-4 bg-slate-50 dark:bg-slate-800/50 border-b dark:border-slate-800 flex justify-between items-center px-6">
          <button onClick={toggleAll} className="text-sm font-bold text-indigo-600 dark:text-indigo-400 hover:underline">
            {selectedIds.size === products.length ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
          </button>
          <span className="text-sm font-bold text-slate-500">{selectedIds.size} من {products.length} تم اختيارهم</span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2 text-right" dir="rtl">
          {products.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-400">
               <Package size={48} className="mb-4 opacity-20"/>
               <p className="font-bold">لا توجد منتجات متاحة للمزامنة</p>
            </div>
          ) : (
            products.map(product => (
              <div 
                key={product.id} 
                onClick={() => toggleProduct(product.id)}
                className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${selectedIds.has(product.id) ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-900/20' : 'border-slate-200 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700'}`}
              >
                <div className={`w-5 h-5 rounded border flex items-center justify-center transition-all ${selectedIds.has(product.id) ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 dark:border-slate-600'}`}>
                  {selectedIds.has(product.id) && <CheckCircle size={14} />}
                </div>
                <ProductImage 
                  src={product.thumbnail || product.images?.[0]} 
                  alt={product.name} 
                  containerClassName="w-10 h-10 rounded-lg shrink-0" 
                  fallbackIconSize={18} 
                />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm dark:text-white truncate">{product.name}</p>
                  <p className="text-xs text-slate-500">{product.sku}</p>
                </div>
                <div className="text-left">
                  <p className="font-bold text-indigo-600 dark:text-indigo-400 text-sm">{product.price.toLocaleString()} ج.م</p>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-6 bg-slate-50 dark:bg-slate-800/50 border-t dark:border-slate-800 flex justify-end gap-3 px-6 pb-6">
          <button onClick={onClose} className="px-6 py-2.5 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-300 rounded-xl font-bold border border-slate-200 dark:border-slate-600">إلغاء</button>
          <button 
            onClick={onConfirm} 
            disabled={selectedIds.size === 0 || isSyncing}
            className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 disabled:bg-slate-400 flex items-center gap-2"
          >
            {isSyncing ? <RefreshCw size={18} className="animate-spin" /> : <Save size={18} />}
            {isSyncing ? 'جاري الاستيراد...' : `استيراد المختار (${selectedIds.size})`}
          </button>
        </div>
      </div>
    </div>
  );
};
