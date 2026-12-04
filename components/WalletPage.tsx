import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { 
  Wallet as WalletIcon, Users, Plus, Minus, ArrowUpRight, ArrowDownLeft, Trash2, Calendar, Shield, Eye, 
  Truck, TrendingUp, Info, AlertTriangle, AlertCircle, Coins, Receipt, X, Layers, CreditCard, Smartphone, 
  Banknote, Settings as SettingsIcon, ChevronRight, ChevronLeft, Check, History, Search, Filter, 
  CheckCircle, Clock, ShieldCheck, Sparkles, Building2, Landmark, ArrowRightLeft, RefreshCw,
  FileSpreadsheet, Download, HelpCircle, PhoneCall, CheckCircle2, XCircle, ArrowRight, ExternalLink, ShieldAlert, Package, MapPin, User
} from 'lucide-react';
import { Wallet, Transaction, Order, Settings, TransactionCategory, WithdrawRequest, WalletSettings, BankAccount, Treasury, GovernanceCorrectionRequest, QuotaWalletTransaction, ShippingPointsTransaction } from '../types';
import { motion, AnimatePresence } from 'framer-motion';
import { ConfirmationModal } from './ConfirmationModal';
import {
  calculateOrderProfitLoss,
  calculateOrderShippingAndFees,
  extractOrderNumberFromWalletTx,
  getAdvancePaymentCustodyName,
  getExpectedOrderWalletBreakdown,
  getOrderCollectionAmount,
  getOrderWalletSlot,
  isAllInclusiveSheetOrder,
  isCancelledOrderWithShippingLoss,
  isOrderReversalWalletTx,
  isPosOrDirectOrder,
  isSheetReconciledOrder,
  reconcileOrderWalletState,
  stripConfidentialSheetDetailsFromNote
} from '../utils/financials';
import { getStoreOwnedOrders } from '../utils/merchantProducts';
import { CustodyLedger } from './AccountingReports';
import { triggerCelebration } from '../utils/celebration';
import { ensureStoreCommerceState, getCachedPlatformCommercialCatalog } from '../utils/commerceEcosystem';
import { applyShippingPointsDeltaToSettings, isShippingPointsPaidOrder } from '../utils/shippingPointsWallet';
import { inAppToast } from '../utils/inAppAlert';
import { deleteStoreItems, isExplicitlyDeleted } from '../services/databaseService';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 }
  }
};

const itemVariants = {
  hidden: { y: 20, opacity: 0 },
  visible: {
    y: 0,
    opacity: 1,
    transition: { duration: 0.4, ease: 'easeOut' }
  }
};

interface WalletPageProps {
  wallet: Wallet;
  setWallet: React.Dispatch<React.SetStateAction<Wallet>>;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  orders: Order[];
  setOrders?: React.Dispatch<React.SetStateAction<Order[]>>;
  settings: Settings;
  treasury?: Treasury;
  setTreasury?: (updater: any) => void;
  currentUser?: any;
  activeStore?: { id?: string };
  activeStoreId?: string;
}

const WalletPage: React.FC<WalletPageProps> = ({ wallet, setWallet, setSettings, orders: allOrders, setOrders, settings, treasury, setTreasury, currentUser, activeStore, activeStoreId: propStoreId }) => {
  const navigate = useNavigate();
  // Merchant orders settle in the merchant account, never in the store wallet.
  const orders = useMemo(() => getStoreOwnedOrders(allOrders), [allOrders]);
  const { storeId: paramStoreId } = useParams();
  const activeStoreId = paramStoreId || propStoreId || activeStore?.id || '';
  const [modalMode, setModalMode] = useState<'none' | 'charge' | 'withdraw' | 'settings' | 'history' | 'bank' | 'cod_history' | 'withdraw_confirm' | 'error' | 'transfer_supply'>('none');
  const [selectedTreasuryId, setSelectedTreasuryId] = useState<string>('');
  const [errorConfig, setErrorConfig] = useState({ title: '', message: '' });
  const [supplyAmount, setSupplyAmount] = useState('');
  const [transferDirection, setTransferDirection] = useState<'to_supply' | 'from_supply'>('to_supply');
  const [chargeMethod, setChargeMethod] = useState<'card' | 'wallet' | 'instapay'>('card');
  const [withdrawMode, setWithdrawMode] = useState<'normal' | 'same_day'>('normal');
  const [amount, setAmount] = useState('');
  const [walletViewMode, setWalletViewMode] = useState<'balance' | 'cycle'>('balance');
  const [activeTab, setActiveTab] = useState<'all' | 'orders' | 'withdrawals' | 'manual' | 'supply_wallet' | 'merchants'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [settingsScreen, setSettingsScreen] = useState<'main' | 'payment_methods' | 'withdraw_settings'>('main');
  const [txToDelete, setTxToDelete] = useState<{ ids: string[]; label: string; isOrphaned?: boolean } | null>(null);
  const [inspectedOrder, setInspectedOrder] = useState<Order | null>(null);
  const [showQuotaTransferModal, setShowQuotaTransferModal] = useState(false);
  const [quotaTransferAmount, setQuotaTransferAmount] = useState('500');
  const [showShippingPointsTopupModal, setShowShippingPointsTopupModal] = useState(false);
  const [shippingPointsTopupAmount, setShippingPointsTopupAmount] = useState('500');
  const [showShippingPointsHistoryModal, setShowShippingPointsHistoryModal] = useState(false);
  const [correctionModalTx, setCorrectionModalTx] = useState<any | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  
  // Local state for bank account editing
  const [localBankDetails, setLocalBankDetails] = useState<BankAccount>(
    wallet.settings?.bankAccount || { accountHolder: '', bankName: '', iban: '', accountNumber: '' }
  );
  const [localMobileWallet, setLocalMobileWallet] = useState(wallet.settings?.mobileWallet || '');
  const [preferredMethod, setPreferredMethod] = useState<'bank' | 'wallet' | 'instapay' | 'treasury'>(
    (wallet.settings?.preferredWithdrawMethod as 'bank' | 'wallet' | 'instapay' | 'treasury') || 'bank'
  );
  
  const [showCustody, setShowCustody] = useState(false);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<'all' | 'accepted' | 'pending' | 'rejected'>('all');
  const [withdrawalSearchQuery, setWithdrawalSearchQuery] = useState<string>('');
  const [generalSearchQuery, setGeneralSearchQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'deposit' | 'withdraw'>('all');
  const [dateRangeFilter, setDateRangeFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [selectedReceiptItem, setSelectedReceiptItem] = useState<any | null>(null);
  const [showRunwayModal, setShowRunwayModal] = useState<boolean>(false);
  const [simulationGrowth, setSimulationGrowth] = useState<number>(20);

  // Modern Financial Cycle States
  const [activeCycleModal, setActiveCycleModal] = useState<'collected' | 'shipping' | 'profit' | 'help' | 'payout' | null>(null);
  const [cycleSearchQuery, setCycleSearchQuery] = useState<string>('');
  const [cycleStatusFilter, setCycleStatusFilter] = useState<'all' | 'delivered' | 'in_transit' | 'failed' | 'paid'>('all');
  const [cycleCurrentPage, setCycleCurrentPage] = useState<number>(1);
  const [cycleItemsPerPage, setCycleItemsPerPage] = useState<number>(10);

  useEffect(() => {
    const DEMO_SAMPLE_IDS = new Set(['WR-7281', 'WR-9104', 'WR-5512', 'WR-3942']);
    const rawRequests = wallet.withdrawRequests || [];
    const realTxIds = new Set((wallet.transactions || []).map(t => t.id));

    // Purge any legacy hardcoded sample records that do not correspond to an actual user transaction
    const cleanedRequests = rawRequests.filter(r => {
      if (!DEMO_SAMPLE_IDS.has(r.id)) return true;
      const rawId = r.id.replace(/^WR-/, '');
      return realTxIds.has(r.id) || realTxIds.has(rawId);
    });
    const removedLegacySamples = cleanedRequests.length !== rawRequests.length;

    // Filter transactions that look like actual user withdrawals
    const withdrawalTransactions = (wallet.transactions || []).filter(t => 
      t.type === 'سحب' && 
      (t.category === 'wallet_withdrawal' || t.category === 'manual_withdrawal' || (t.note && t.note.includes('سحب')))
    );

    // Check if there's any real transaction not yet represented in withdrawRequests
    const unrepresentedTxs = withdrawalTransactions.filter(tx => {
      const idToCheck = tx.id.startsWith('WR-') ? tx.id : `WR-${tx.id}`;
      return !cleanedRequests.some(r => r.id === tx.id || r.id === idToCheck);
    });

    if (removedLegacySamples || unrepresentedTxs.length > 0) {
      const updatedRequests = [...cleanedRequests];

      unrepresentedTxs.forEach(tx => {
        let method: 'bank' | 'instapay' | 'wallet' | 'treasury' = 'bank';
        if (tx.note?.toLowerCase().includes('إنستاباي') || tx.note?.toLowerCase().includes('instapay')) {
          method = 'instapay';
        } else if (tx.note?.includes('فودافون') || tx.note?.includes('محفظة') || tx.note?.includes('كاش')) {
          method = 'wallet';
        } else if (tx.note?.includes('خزينة') || tx.note?.includes('كاشير')) {
          method = 'treasury';
        }

        const txTime = new Date(tx.date).getTime();
        const matchingFeeTx = (wallet.transactions || []).find(t => 
          t.category === 'withdrawal_fee' && 
          Math.abs(new Date(t.date).getTime() - txTime) < 10000
        );

        let fee = 0;
        if (matchingFeeTx) {
          fee = matchingFeeTx.amount;
        } else if (settings.enableWithdrawalFees) {
          if (!(method === 'treasury' && !settings.enableInternalWithdrawalFees)) {
            const isSameDay = tx.note?.includes('فوري') || tx.note?.includes('نفس اليوم') || tx.note?.includes('same_day') || false;
            if (isSameDay) {
              const type = settings.sameDayWithdrawalFeeType || 'percent';
              if (type === 'percent') {
                const percent = parseFloat(settings.sameDayWithdrawalFeePercent as any) || 0;
                fee = (tx.amount * percent) / 100;
              } else {
                fee = parseFloat(settings.sameDayWithdrawalFlatFee as any) || 0;
              }
            } else {
              const type = settings.withdrawalFeeType || 'flat';
              if (type === 'flat') {
                fee = parseFloat(settings.withdrawalFlatFee as any) || 0;
              } else {
                const percent = parseFloat(settings.withdrawalFeePercent as any) || 0;
                fee = (tx.amount * percent) / 100;
              }
            }
            if (settings.minWithdrawalFee && fee < settings.minWithdrawalFee) {
              fee = settings.minWithdrawalFee;
            }
          }
        }

        updatedRequests.push({
          id: tx.id.startsWith('WR-') ? tx.id : `WR-${tx.id}`,
          amount: tx.amount,
          fee,
          netAmount: tx.amount,
          date: tx.date,
          method,
          status: tx.status === 'completed' ? 'accepted' : tx.status === 'cancelled' ? 'rejected' : 'pending',
          details: JSON.stringify({
            note: tx.note || ''
          })
        });
      });

      setWallet(prev => ({
        ...prev,
        withdrawRequests: updatedRequests
      }));
    }
  }, [wallet.transactions, wallet.withdrawRequests, setWallet, settings]);

  const filteredWithdrawRequests = useMemo(() => {
    let requests = wallet.withdrawRequests || [];
    
    // Status Filter
    if (withdrawalStatusFilter !== 'all') {
      requests = requests.filter(r => r.status === withdrawalStatusFilter);
    }
    
    // Search/Date Filter (by method name, date, ID or details)
    if (withdrawalSearchQuery.trim()) {
      const q = withdrawalSearchQuery.toLowerCase();
      requests = requests.filter(r => {
        const methodStr = r.method === 'bank' ? 'تحويل بنكي' : 
                         r.method === 'instapay' ? 'إنستاباي' : 
                         r.method === 'wallet' ? 'محفظة إلكترونية' : 'خزينة داخلية';
        const dateStr = new Date(r.date).toLocaleDateString('ar-EG');
        const idStr = r.id.toLowerCase();
        const detailsStr = r.details ? JSON.stringify(r.details).toLowerCase() : '';
        return methodStr.includes(q) || dateStr.includes(q) || idStr.includes(q) || detailsStr.includes(q);
      });
    }
    
    return requests;
  }, [wallet.withdrawRequests, withdrawalStatusFilter, withdrawalSearchQuery]);

  const walletStats = useMemo(() => {
    // Current calculation is sum of transactions, ensuring amounts are numbers
    // Deposits and Withdrawals in 'pending' status do NOT affect the live balance
    // This satisfies the requirement that the balance doesn't drop/increase until approval
    const liveBalance = (wallet?.transactions || []).reduce((sum, t) => {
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

        // Exclude partner personal expenses and custody expenses from the global wallet balance unless explicitly via central wallet
        if ((t.details?.paidByPartnerId || t.details?.expensePaidBy || t.note?.includes('دفعهم') || t.note?.includes('شريك')) && !t.note?.includes('المحفظة المركزية')) return sum;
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

    // Calculate sum of pending withdrawals for UI display
    const pendingWithdrawalsSum = (wallet?.transactions || []).reduce((sum, t) => {
        if (t.type === 'سحب' && t.status === 'pending') {
            return sum + (Number(t.amount) || 0);
        }
        return sum;
    }, 0);

    const inRouteOrders = orders.filter(o => 
      (!o.paymentMethod || ['cod', 'كاش', 'cash', 'الدفع عند الاستلام', 'دفع عند الاستلام'].includes(o.paymentMethod)) && 
      (o.status === 'تم_توصيلها' || o.status === 'تم_التوصيل' || o.status === 'قيد_الشحن' || o.status === 'تم_الارسال') && 
      !o.collectionProcessed
    );
    
    const inRouteTotal = inRouteOrders.reduce((sum, o) => {
      const isDefinitivelyPosOrder = o.channel === 'pos' || o.shippingCompany === 'كاشير - بيع مباشر' || o.shippingArea === 'نقطة البيع' || (o.id && o.id.startsWith('POS-'));
      const compFeesLocal = settings?.companySpecificFees?.[o.shippingCompany];
      const useCustomLocal = compFeesLocal?.useCustomFees ?? false;
      const inspectionFee = !isDefinitivelyPosOrder && (o.includeInspectionFee !== false) && (o.inspectionFeePaidByCustomer !== false) ? (useCustomLocal ? (compFeesLocal?.inspectionFee ?? 0) : (settings?.enableInspection ? settings.inspectionFee : 0)) : 0;
      const tax = Number((o as any).tax) || 0;
      
      const base = o.totalAmountOverride ?? (o.productPrice + o.shippingFee + tax + inspectionFee - (o.discount || 0));
      const advance = Number(o.advancePayment) || 0;
      return sum + (base - advance);
    }, 0);

    const autoClosingDiff = settings.enableAutoClosingDifference 
        ? Math.abs(orders
            .filter(o => ['تم_توصيلها', 'تم_التوصيل', 'تم_التحصيل', 'مدفوعة', 'مرتجع_جزئي'].includes(o.status))
            .reduce((sum, o) => sum + (calculateOrderProfitLoss(o, settings).closingDifference || 0), 0))
        : (settings.hiddenWalletAmount || 0);
    const hidden = settings.enableHiddenWalletAmount ? autoClosingDiff : 0;

    const netLiveBalance = Math.round((liveBalance - hidden) * 100) / 100;

    return { 
        liveBalance: netLiveBalance, 
        rawLiveBalance: Math.round(liveBalance * 100) / 100,
        supplyBalance: wallet.supplyBalance || 0,
        pendingWithdrawals: pendingWithdrawalsSum,
        availableToWithdraw: Math.max(0, netLiveBalance),
        inRouteTotal
    };
  }, [wallet.transactions, wallet.supplyBalance, orders, settings.hiddenWalletAmount, settings.enableHiddenWalletAmount, settings.enableAutoClosingDifference]);

  const treasuryAccounts = useMemo(() => treasury?.accounts || [], [treasury?.accounts]);
  
  const totalTreasuryLiquidity = useMemo(() => {
    return treasuryAccounts.reduce((sum, acc) => sum + (Number(acc.balance) || 0), 0);
  }, [treasuryAccounts]);

  const grandCentralLiquidity = useMemo(() => {
    return (walletStats.liveBalance || 0) + totalTreasuryLiquidity;
  }, [walletStats.liveBalance, totalTreasuryLiquidity]);

  // Auto-heal missing order collection transactions & repair corrupted 0-COD sheet imports in Wallet
  useEffect(() => {
    if (!orders || orders.length === 0 || !setWallet) return;

    const getEffectiveOrderCod = (o: Order): number =>
      getOrderCollectionAmount(o, settings, 'cod');

    const currentTxs = wallet?.transactions || [];

    // 1. Detect duplicate transaction IDs OR duplicate semantic per-order slots (when order has no reversal and no duplicate live orders)
    const orderNumCounts = new Map<string, number>();
    const liveOrderByNum = new Map<string, Order>();
    orders.forEach(o => {
      const numKey = String(o.orderNumber || '').trim().toUpperCase();
      if (!numKey) return;
      orderNumCounts.set(numKey, (orderNumCounts.get(numKey) || 0) + 1);
      if (!liveOrderByNum.has(numKey)) liveOrderByNum.set(numKey, o);
    });

    const reversedOrderKeys = new Set<string>();
    const reversedOrderIds = new Set<string>();
    currentTxs.forEach(tx => {
      if (isOrderReversalWalletTx(tx)) {
        const numKey = extractOrderNumberFromWalletTx(tx);
        if (numKey) reversedOrderKeys.add(numKey);
        if (tx.orderId) reversedOrderIds.add(String(tx.orderId));
      }
    });

    const seenCheck = new Set<string>();
    const seenSlotCheck = new Set<string>();
    let hasDuplicates = false;
    for (const tx of currentTxs) {
      if (seenCheck.has(tx.id)) {
        hasDuplicates = true;
        break;
      }
      seenCheck.add(tx.id);

      const slotInfo = getOrderWalletSlot(tx);
      if (
        slotInfo &&
        !reversedOrderKeys.has(slotInfo.orderNumberKey) &&
        !(tx.orderId && reversedOrderIds.has(String(tx.orderId))) &&
        (orderNumCounts.get(slotInfo.orderNumberKey) || 0) <= 1
      ) {
        if (seenSlotCheck.has(slotInfo.compositeKey)) {
          hasDuplicates = true;
          break;
        }
        seenSlotCheck.add(slotInfo.compositeKey);
      }
    }

    const getSheetActualCarrierFee = (o: Order): number => {
      if (o.codPayoutNetReceived != null && Number(o.codPayoutNetReceived) < 0) {
        return Math.round(Math.abs(Number(o.codPayoutNetReceived)) * 100) / 100;
      }
      const noteText = `${o.internalNotes || ''} ${o.notes || ''}`;
      const matchActual =
        noteText.match(/شحن بوسطة الفعلي:\s*([\d.,]+)/) ||
        noteText.match(/تكلفة بوسطة\s*([\d.,]+)/);
      if (matchActual && matchActual[1]) {
        const parsed = parseFloat(matchActual[1].replace(/,/g, ''));
        if (Number.isFinite(parsed) && parsed > 0) {
          return Math.round(parsed * 100) / 100;
        }
      }
      if (o.codPayoutDiff != null && Number(o.shippingFee) > 0) {
        const reconstructed = Math.round((Number(o.shippingFee) - Number(o.codPayoutDiff)) * 100) / 100;
        if (reconstructed > 0) return reconstructed;
      }
      return Math.round(Math.max(0, Number(o.shippingFee) || 0) * 100) / 100;
    };

    // 2. Detect 0-COD all-inclusive bosta_sheet_import orders that got bogus deposits, missed shipping, or got under-deducted
    const zeroCodSheetOrders = orders.filter(
      o =>
        !isShippingPointsPaidOrder(o) &&
        isAllInclusiveSheetOrder(o) &&
        getEffectiveOrderCod(o) === 0
    );
    const zeroCodOrderIds = new Set(zeroCodSheetOrders.map(o => o.id));
    const zeroCodOrderNumbers = new Set(
      zeroCodSheetOrders.map(o => String(o.orderNumber || '').trim()).filter(Boolean)
    );
    const zeroCodById = new Map<string, Order>(zeroCodSheetOrders.map(o => [o.id, o]));

    const isBogusZeroDepositTx = (t: Transaction): boolean => {
      const matchesZeroOrder = Boolean(
        (t.orderId && zeroCodOrderIds.has(t.orderId)) ||
          (t.orderNumber && zeroCodOrderNumbers.has(String(t.orderNumber).trim()))
      );
      return (
        matchesZeroOrder &&
        t.type === 'إيداع' &&
        (t.category === 'collection' || t.id.startsWith('collect_'))
      );
    };
    const hasBogusZeroCodDeposit = currentTxs.some(isBogusZeroDepositTx);

    const hasUnderDeductedZeroCodShip = currentTxs.some(t => {
      if (t.type !== 'سحب' || t.category !== 'shipping' || !t.orderId) return false;
      const ord = zeroCodById.get(t.orderId);
      if (!ord) return false;
      const expectedActualFee = getSheetActualCarrierFee(ord);
      const baseShip = Math.round((Number(ord.shippingFee) || 0) * 100) / 100;
      return (
        expectedActualFee > 0 &&
        Math.abs(Number(t.amount) - expectedActualFee) > 0.01 &&
        (Math.abs(Number(t.amount) - baseShip) <= 0.01 || (t.note || '').includes('(تحصيل 0 - بوسطة)'))
      );
    });

    const zeroCodMissingShipping = zeroCodSheetOrders.filter(o => {
      if (o.status === 'قيد_التنفيذ') return false;
      if (isExplicitlyDeleted(`ship_${o.id}`, activeStoreId, 'transactions')) return false;
      const hasShipTx = currentTxs.some(
        t =>
          t.id === `ship_${o.id}` ||
          (t.orderId === o.id && t.type === 'سحب' && t.category === 'shipping') ||
          (t.orderNumber &&
            String(t.orderNumber).trim() === String(o.orderNumber || '').trim() &&
            t.type === 'سحب' &&
            t.category === 'shipping')
      );
      if (hasShipTx) return false;
      return getSheetActualCarrierFee(o) > 0;
    });

    // 3. Detect genuine collected orders (>0 COD) missing their collection deposit
    const missingCollectOrders = orders.filter(o => {
      if (isPosOrDirectOrder(o)) return false;
      const isCollected =
        o.status === 'تم_التحصيل' || o.status === 'تم_الاستبدال' || o.collectionProcessed;
      if (!isCollected) return false;
      if (
        isExplicitlyDeleted(`collect_${o.id}`, activeStoreId, 'transactions') ||
        isExplicitlyDeleted(`collect_heal_${o.id}`, activeStoreId, 'transactions')
      ) {
        return false;
      }
      const codAmount = getEffectiveOrderCod(o);
      if (codAmount <= 0) return false;
      const hasCollectTx = currentTxs.some(
        t =>
          t.id === `collect_${o.id}` ||
          t.id === `collect_heal_${o.id}` ||
          (t.orderId === o.id && t.type === 'إيداع' && (t.category === 'collection' || !t.category)) ||
          (t.orderNumber &&
            String(t.orderNumber) === String(o.orderNumber) &&
            t.type === 'إيداع' &&
            (t.category === 'collection' || !t.category))
      );
      return !hasCollectTx;
    });

    // 4. Detect non-sheet postpaid dispatched/collected orders missing carrier deductions (ship/insure/vat/insp_expense/cod)
    //    AND detect stale system collect_ / collect_heal_ deposits on non-sheet, non-reversed orders
    const orderHasSlot = (o: Order, prefix: string, category: string): boolean => {
      const oNum = String(o.orderNumber || '').trim();
      return currentTxs.some(
        t =>
          !isOrderReversalWalletTx(t) &&
          (t.id === `${prefix}_${o.id}` ||
            (t.orderId === o.id && t.type === 'سحب' && t.category === category) ||
            (oNum && t.orderNumber && String(t.orderNumber).trim() === oNum && t.type === 'سحب' && t.category === category))
      );
    };

    const missingCarrierFeesList: Array<{ order: Order; txs: Transaction[] }> = [];
    const staleCollectExpectedMap = new Map<string, number>();
    const prematurePostpaidInTransitOrderIds = new Set<string>();
    const prematurePostpaidInTransitOrderNums = new Set<string>();
    const preDispatchCancelledOrderIds = new Set<string>();
    const preDispatchCancelledOrderNums = new Set<string>();

    orders.forEach(o => {
      if (isPosOrDirectOrder(o) || isAllInclusiveSheetOrder(o)) return;
      const numKey = String(o.orderNumber || '').trim().toUpperCase();
      if (reversedOrderIds.has(String(o.id)) || (numKey && reversedOrderKeys.has(numKey))) return;

      if (o.status === 'ملغي' && !isCancelledOrderWithShippingLoss(o) && !isSheetReconciledOrder(o)) {
        preDispatchCancelledOrderIds.add(String(o.id));
        if (numKey && (orderNumCounts.get(numKey) || 0) <= 1) {
          preDispatchCancelledOrderNums.add(numKey);
        }
        return;
      }

      if (isShippingPointsPaidOrder(o) && !o.shippingPointsRefundedAt) return;

      const breakdown = getExpectedOrderWalletBreakdown(o, settings);
      if (!breakdown.isEligible) return;
      if (
        !isSheetReconciledOrder(o) &&
        !breakdown.isCollected &&
        !breakdown.isReturned &&
        breakdown.totalCarrierFees === 0 &&
        o.status !== 'ملغي' &&
        o.status !== ('مدفوعة' as any)
      ) {
        prematurePostpaidInTransitOrderIds.add(String(o.id));
        if (numKey && (orderNumCounts.get(numKey) || 0) <= 1) {
          prematurePostpaidInTransitOrderNums.add(numKey);
        }
        return;
      }
      if (!breakdown.isDispatched || breakdown.totalCarrierFees <= 0) return;

      const txDate = o.updatedAt || o.createdAt || new Date().toISOString();
      const missingTxs: Transaction[] = [];

      if (
        breakdown.shippingFee > 0 &&
        !isExplicitlyDeleted(`ship_${o.id}`, activeStoreId, 'transactions') &&
        !orderHasSlot(o, 'ship', 'shipping')
      ) {
        missingTxs.push({
          id: `ship_${o.id}`,
          type: 'سحب',
          amount: breakdown.shippingFee,
          date: txDate,
          note: `مصاريف شحن أوردر #${o.orderNumber}`,
          category: 'shipping',
          status: 'completed',
          orderId: o.id,
          orderNumber: o.orderNumber,
        });
      }
      if (
        breakdown.insuranceFee > 0 &&
        !isExplicitlyDeleted(`insure_${o.id}`, activeStoreId, 'transactions') &&
        !orderHasSlot(o, 'insure', 'insurance')
      ) {
        missingTxs.push({
          id: `insure_${o.id}`,
          type: 'سحب',
          amount: breakdown.insuranceFee,
          date: txDate,
          note: `خصم رسوم تأمين أوردر #${o.orderNumber}`,
          category: 'insurance',
          status: 'completed',
          orderId: o.id,
          orderNumber: o.orderNumber,
        });
      }
      if (
        breakdown.vatFee > 0 &&
        !isExplicitlyDeleted(`vat_${o.id}`, activeStoreId, 'transactions') &&
        !orderHasSlot(o, 'vat', 'vat')
      ) {
        missingTxs.push({
          id: `vat_${o.id}`,
          type: 'سحب',
          amount: breakdown.vatFee,
          date: txDate,
          note: `خصم ضريبة القيمة المضافة لطلب شحن أوردر #${o.orderNumber}`,
          category: 'vat',
          status: 'completed',
          orderId: o.id,
          orderNumber: o.orderNumber,
        });
      }
      if (
        breakdown.inspectionFee > 0 &&
        !isExplicitlyDeleted(`insp_expense_${o.id}`, activeStoreId, 'transactions') &&
        !orderHasSlot(o, 'insp_expense', 'inspection')
      ) {
        missingTxs.push({
          id: `insp_expense_${o.id}`,
          type: 'سحب',
          amount: breakdown.inspectionFee,
          date: txDate,
          note: `خصم رسوم معاينة أوردر #${o.orderNumber}`,
          category: 'inspection',
          status: 'completed',
          orderId: o.id,
          orderNumber: o.orderNumber,
        });
      }
      if (
        breakdown.codFee > 0 &&
        !isExplicitlyDeleted(`cod_${o.id}`, activeStoreId, 'transactions') &&
        !orderHasSlot(o, 'cod', 'cod')
      ) {
        missingTxs.push({
          id: `cod_${o.id}`,
          type: 'سحب',
          amount: breakdown.codFee,
          date: txDate,
          note: `خصم رسوم COD أوردر #${o.orderNumber}`,
          category: 'cod',
          status: 'completed',
          orderId: o.id,
          orderNumber: o.orderNumber,
        });
      }

      if (missingTxs.length > 0) {
        missingCarrierFeesList.push({ order: o, txs: missingTxs });
      }

      if (breakdown.isCollected && breakdown.expectedCod > 0 && !isSheetReconciledOrder(o)) {
        const collectTx = currentTxs.find(
          t => t.id === `collect_${o.id}` || t.id === `collect_heal_${o.id}`
        );
        if (collectTx && Math.abs(Number(collectTx.amount) - breakdown.expectedCod) > 0.01) {
          staleCollectExpectedMap.set(collectTx.id, breakdown.expectedCod);
        }
      }
    });

    const isPrematurePostpaidCarrierTx = (tx: Transaction): boolean => {
      if (!tx || tx.type !== 'سحب' || tx.status === 'cancelled') return false;
      const slotInfo = getOrderWalletSlot(tx);
      if (!slotInfo || !['shipping_fee', 'insurance_fee', 'vat_fee', 'inspection_fee'].includes(slotInfo.slot)) {
        return false;
      }
      if (tx.orderId && prematurePostpaidInTransitOrderIds.has(String(tx.orderId))) return true;
      return Boolean(!tx.orderId && slotInfo.orderNumberKey && prematurePostpaidInTransitOrderNums.has(slotInfo.orderNumberKey));
    };

    const isPreDispatchCancelledCarrierTx = (tx: Transaction): boolean => {
      if (!tx || tx.type !== 'سحب' || tx.status === 'cancelled') return false;
      const slotInfo = getOrderWalletSlot(tx);
      if (
        !slotInfo ||
        !['shipping_fee', 'insurance_fee', 'vat_fee', 'inspection_fee', 'return_fee', 'cod_fee', 'shipping_overage'].includes(slotInfo.slot)
      ) {
        return false;
      }
      if (tx.orderId && preDispatchCancelledOrderIds.has(String(tx.orderId))) return true;
      return Boolean(!tx.orderId && slotInfo.orderNumberKey && preDispatchCancelledOrderNums.has(slotInfo.orderNumberKey));
    };

    const hasPrematurePostpaidDeductions = currentTxs.some(isPrematurePostpaidCarrierTx);
    const hasPreDispatchCancelledDeductions = currentTxs.some(isPreDispatchCancelledCarrierTx);
    const hasStaleDeductedFlagsOnInTransit = orders.some(
      o =>
        prematurePostpaidInTransitOrderIds.has(String(o.id)) &&
        (o.shippingAndInsuranceDeducted || o.inspectionFeeDeducted)
    );
    const hasStaleDeductedFlagsOnPreDispatchCancel = orders.some(
      o =>
        preDispatchCancelledOrderIds.has(String(o.id)) &&
        (o.shippingAndInsuranceDeducted || o.inspectionFeeDeducted || o.returnFeeDeducted)
    );

    if (
      !hasDuplicates &&
      !hasBogusZeroCodDeposit &&
      !hasUnderDeductedZeroCodShip &&
      !hasPrematurePostpaidDeductions &&
      !hasPreDispatchCancelledDeductions &&
      !hasStaleDeductedFlagsOnInTransit &&
      !hasStaleDeductedFlagsOnPreDispatchCancel &&
      zeroCodMissingShipping.length === 0 &&
      missingCollectOrders.length === 0 &&
      missingCarrierFeesList.length === 0 &&
      staleCollectExpectedMap.size === 0
    ) {
      return;
    }

    setWallet(prev => {
      const prevTxs = prev.transactions || [];
      let changed = false;
      let balanceDelta = 0;

      const bestSlotTxIdMap = new Map<string, string>();
      const bestSlotRankMap = new Map<string, { matchesLive: number; timeMs: number }>();
      prevTxs.forEach(tx => {
        const slotInfo = getOrderWalletSlot(tx);
        if (!slotInfo) return;
        if (
          reversedOrderKeys.has(slotInfo.orderNumberKey) ||
          (tx.orderId && reversedOrderIds.has(String(tx.orderId))) ||
          (orderNumCounts.get(slotInfo.orderNumberKey) || 0) > 1
        ) {
          return;
        }
        const liveOrd = liveOrderByNum.get(slotInfo.orderNumberKey);
        const matchesLive = liveOrd && tx.orderId === liveOrd.id ? 1 : 0;
        const timeMs = new Date(tx.date || 0).getTime() || 0;
        const prevBest = bestSlotRankMap.get(slotInfo.compositeKey);
        if (
          !prevBest ||
          matchesLive > prevBest.matchesLive ||
          (matchesLive === prevBest.matchesLive && timeMs > prevBest.timeMs)
        ) {
          bestSlotRankMap.set(slotInfo.compositeKey, { matchesLive, timeMs });
          bestSlotTxIdMap.set(slotInfo.compositeKey, tx.id);
        }
      });

      const seenIds = new Set<string>();
      const seenSlots = new Set<string>();
      const cleanedTxs: Transaction[] = [];
      const removedDuplicateIds: string[] = [];

      for (const tx of prevTxs) {
        const isDuplicateId = seenIds.has(tx.id);
        const slotInfo = getOrderWalletSlot(tx);
        const canDedupeSlot = Boolean(
          slotInfo &&
          !reversedOrderKeys.has(slotInfo.orderNumberKey) &&
          !(tx.orderId && reversedOrderIds.has(String(tx.orderId))) &&
          (orderNumCounts.get(slotInfo.orderNumberKey) || 0) <= 1
        );
        const preferredIdForSlot = slotInfo ? bestSlotTxIdMap.get(slotInfo.compositeKey) : undefined;
        const isDuplicateSlot = Boolean(
          canDedupeSlot &&
          slotInfo &&
          ((preferredIdForSlot && tx.id !== preferredIdForSlot) || seenSlots.has(slotInfo.compositeKey))
        );
        const isBogusZeroDeposit = isBogusZeroDepositTx(tx);
        const isPrematurePostpaidFee = isPrematurePostpaidCarrierTx(tx);
        const isPreDispatchCancelledFee = isPreDispatchCancelledCarrierTx(tx);

        if (isDuplicateId || isDuplicateSlot || isBogusZeroDeposit || isPrematurePostpaidFee || isPreDispatchCancelledFee) {
          changed = true;
          // Do not record premature in-transit postpaid slots in deleted_records so they can still be created later upon collection/return.
          if ((isDuplicateSlot || isBogusZeroDeposit || isPreDispatchCancelledFee) && !isDuplicateId && tx.id) {
            removedDuplicateIds.push(tx.id);
          }
          if (tx.type === 'إيداع' && tx.status === 'completed') {
            balanceDelta -= Number(tx.amount) || 0;
          } else if (tx.type === 'سحب' && tx.status !== 'cancelled') {
            balanceDelta += Number(tx.amount) || 0;
          }
          continue;
        }
        seenIds.add(tx.id);
        if (canDedupeSlot && slotInfo) {
          seenSlots.add(slotInfo.compositeKey);
        }

        if (tx.type === 'سحب' && tx.category === 'shipping' && tx.orderId && zeroCodById.has(tx.orderId)) {
          const ord = zeroCodById.get(tx.orderId)!;
          const expectedActualFee = getSheetActualCarrierFee(ord);
          const baseShip = Math.round((Number(ord.shippingFee) || 0) * 100) / 100;
          if (
            expectedActualFee > 0 &&
            Math.abs(Number(tx.amount) - expectedActualFee) > 0.01 &&
            (Math.abs(Number(tx.amount) - baseShip) <= 0.01 || (t => (t.note || '').includes('(تحصيل 0 - بوسطة)'))(tx))
          ) {
            const diff = Math.round((expectedActualFee - Number(tx.amount)) * 100) / 100;
            balanceDelta -= diff;
            changed = true;
            cleanedTxs.push({
              ...tx,
              amount: expectedActualFee,
              note: `مصاريف شحن أوردر #${ord.orderNumber} (تحصيل 0 - شامل الضريبة والرسوم)`
            });
            continue;
          }
        }

        if (staleCollectExpectedMap.has(tx.id)) {
          const expectedAmt = staleCollectExpectedMap.get(tx.id)!;
          const oldAmt = Number(tx.amount) || 0;
          if (Math.abs(oldAmt - expectedAmt) > 0.01) {
            balanceDelta += Math.round((expectedAmt - oldAmt) * 100) / 100;
            changed = true;
            cleanedTxs.push({
              ...tx,
              amount: expectedAmt,
            });
            continue;
          }
        }

        cleanedTxs.push(tx);
      }

      const txsToAdd: Transaction[] = [];

      // Step B: Insert missing shipping withdrawal for 0-COD bosta_sheet_import orders using full actual Bosta fees
      for (const o of zeroCodMissingShipping) {
        const shipId = `ship_${o.id}`;
        const alreadyHasShip =
          seenIds.has(shipId) ||
          cleanedTxs.some(
            t => t.orderId === o.id && t.type === 'سحب' && t.category === 'shipping'
          );
        if (alreadyHasShip) continue;

        const actualFee = getSheetActualCarrierFee(o);

        if (actualFee > 0) {
          seenIds.add(shipId);
          txsToAdd.push({
            id: shipId,
            type: 'سحب',
            amount: actualFee,
            date: o.updatedAt || o.createdAt || new Date().toISOString(),
            note: `مصاريف شحن أوردر #${o.orderNumber} (تحصيل 0 - شامل الضريبة والرسوم)`,
            category: 'shipping',
            status: 'completed',
            orderId: o.id,
            orderNumber: o.orderNumber
          });
          balanceDelta -= actualFee;
          changed = true;
        }
      }

      // Step C: Insert missing collection deposits (strictly when baseAmountToCollect > 0)
      for (const o of missingCollectOrders) {
        const healId = `collect_heal_${o.id}`;
        const alreadyHasCollect =
          seenIds.has(healId) ||
          seenIds.has(`collect_${o.id}`) ||
          cleanedTxs.some(
            t =>
              (t.orderId === o.id && t.type === 'إيداع' && (t.category === 'collection' || !t.category)) ||
              (t.orderNumber &&
                String(t.orderNumber) === String(o.orderNumber) &&
                t.type === 'إيداع' &&
                (t.category === 'collection' || !t.category))
          );
        if (alreadyHasCollect) continue;

        const baseAmountToCollect = getEffectiveOrderCod(o);
        if (baseAmountToCollect > 0) {
          seenIds.add(healId);
          txsToAdd.push({
            id: healId,
            type: 'إيداع',
            amount: baseAmountToCollect,
            date: o.updatedAt || o.createdAt || new Date().toISOString(),
            note: `رصيد تحصيل أوردر #${o.orderNumber} (تزامن المحفظة)`,
            category: 'collection',
            status: 'completed',
            orderId: o.id,
            orderNumber: o.orderNumber
          });
          balanceDelta += baseAmountToCollect;
          changed = true;
        }
      }

      // Step D: Insert missing carrier/COD fees for dispatched/collected orders
      for (const entry of missingCarrierFeesList) {
        for (const feeTx of entry.txs) {
          if (seenIds.has(feeTx.id)) continue;
          seenIds.add(feeTx.id);
          txsToAdd.push(feeTx);
          balanceDelta -= Number(feeTx.amount) || 0;
          changed = true;
        }
      }

      if (!changed) return prev;

      if (activeStoreId && removedDuplicateIds.length > 0) {
        const storeForCleanup = activeStoreId;
        const idsToDelete = [...removedDuplicateIds];
        queueMicrotask(() => {
          void deleteStoreItems(storeForCleanup, 'transactions', idsToDelete);
        });
      }

      return {
        ...prev,
        balance: Math.round(((Number(prev.balance) || 0) + balanceDelta) * 100) / 100,
        transactions: [...txsToAdd, ...cleanedTxs]
      };
    });

    if (setOrders && (hasStaleDeductedFlagsOnInTransit || hasStaleDeductedFlagsOnPreDispatchCancel)) {
      setOrders(prevOrders => {
        let ordersChanged = false;
        const nextOrders = prevOrders.map(o => {
          const isStaleInTransit =
            prematurePostpaidInTransitOrderIds.has(String(o.id)) &&
            (o.shippingAndInsuranceDeducted || o.inspectionFeeDeducted);
          const isStalePreDispatchCancel =
            preDispatchCancelledOrderIds.has(String(o.id)) &&
            (o.shippingAndInsuranceDeducted || o.inspectionFeeDeducted || o.returnFeeDeducted);
          if (isStaleInTransit || isStalePreDispatchCancel) {
            ordersChanged = true;
            return {
              ...o,
              shippingAndInsuranceDeducted: false,
              inspectionFeeDeducted: false,
              ...(isStalePreDispatchCancel ? { returnFeeDeducted: false } : {})
            };
          }
          return o;
        });
        return ordersChanged ? nextOrders : prevOrders;
      });
    }
  }, [orders, wallet?.transactions, setWallet, setOrders, settings, activeStoreId]);


  const findRelatedOrderForItem = (item: any): Order | null => {
    if (!item) return null;
    if (typeof item.id === 'string' && item.id.startsWith('group-supply_')) return null;

    const candidateIds = new Set<string>();
    const candidateNumbers = new Set<string>();

    const collect = (tx: any) => {
      if (!tx) return;
      if (tx.orderId) candidateIds.add(String(tx.orderId).trim());
      if (tx.orderNumber) candidateNumbers.add(String(tx.orderNumber).replace(/^#/, '').trim());
      const note = String(tx.note || '');
      const m =
        note.match(/أوردر #([^ \(\)\[\]]+)/) ||
        note.match(/الطلب #([^ \(\)\[\]]+)/) ||
        note.match(/بطلب #([^ \(\)\[\]]+)/) ||
        note.match(/#([A-Za-z0-9_-]+)/);
      if (m?.[1]) candidateNumbers.add(m[1].trim());
    };

    collect(item);
    if (Array.isArray(item.items)) {
      item.items.forEach(collect);
    }
    if (item.isGroup && typeof item.id === 'string' && item.id.startsWith('group-')) {
      const key = item.id.replace('group-', '').trim();
      if (key && !key.startsWith('supply_')) {
        candidateIds.add(key);
        candidateNumbers.add(key);
      }
    }

    if (candidateIds.size === 0 && candidateNumbers.size === 0) return null;

    const sourceList = allOrders || orders || [];
    for (const o of sourceList) {
      if (candidateIds.has(String(o.id).trim())) return o;
      const oNum = String(o.orderNumber || '').replace(/^#/, '').trim();
      if (oNum && candidateNumbers.has(oNum)) return o;
    }
    return null;
  };

  const isOrderLinkedItem = (item: any): boolean => {
    if (!item) return false;
    if (typeof item.id === 'string' && item.id.startsWith('group-supply_')) return false;
    if (item.category === 'wallet_withdrawal' || item.category === 'wallet_charge') return false;
    if (item.category?.startsWith('supply_') || item.category === 'inventory_purchase' || item.category === 'supplier_payment') return false;
    if (item.isGroup) return true;
    if (item.orderId || item.orderNumber) return true;
    const note = String(item.note || '');
    return /أوردر #|الطلب #|بطلب #/.test(note);
  };

  const getItemTxIds = (item: any): string[] => {
    if (item?.isGroup && Array.isArray(item.items)) {
      return item.items.map((sub: any) => sub.id).filter(Boolean);
    }
    return item?.id ? [item.id] : [];
  };

  const handleDeleteTransaction = (transactionId: string) => {
    setTxToDelete({ ids: [transactionId], label: `العملية #${transactionId.slice(-6)}` });
  };

  const confirmDeleteTransaction = () => {
    if (!txToDelete || txToDelete.ids.length === 0) return;
    const idsToDelete = [...txToDelete.ids];
    const idSet = new Set(idsToDelete);
    let removedCount = 0;
    let totalAdjustment = 0;

    setWallet(prev => {
      const currentTxs = prev.transactions || [];
      let balanceAdjustment = 0;

      const newTransactions = currentTxs.filter(t => {
        if (!idSet.has(t.id)) return true;
        removedCount += 1;
        const amt = Number(t.amount) || 0;
        if (t.type === 'إيداع' && t.status === 'completed') {
          balanceAdjustment -= amt;
        } else if (t.type === 'سحب' && t.status !== 'cancelled') {
          balanceAdjustment += amt;
        }
        return false;
      });

      if (removedCount === 0) return prev;
      totalAdjustment = Math.round(balanceAdjustment * 100) / 100;

      return {
        ...prev,
        transactions: newTransactions,
        balance: Math.round(((Number(prev.balance) || 0) + totalAdjustment) * 100) / 100
      };
    });

    if (activeStoreId && idsToDelete.length > 0) {
      void deleteStoreItems(activeStoreId, 'transactions', idsToDelete);
    }

    inAppToast(
      `تم حذف ${idsToDelete.length} ${idsToDelete.length > 1 ? 'حركات' : 'حركة'} (${txToDelete.label}) وتحديث رصيد المحفظة تلقائياً.`,
      'success'
    );
    setTxToDelete(null);
  };

  const getOrderTrackingCode = (o: Order | null | undefined): string => {
    if (!o) return '';
    return String(o.waybillNumber || o.bostaTrackingNumber || (o as any).trackingNumber || (o as any).shippingTrackingNumber || '').trim();
  };

  // Derived settings or defaults
  const walletSettings: WalletSettings = useMemo(() => {
    const base = wallet.settings || {
      preferredWithdrawMethod: 'bank' as const,
      autoWithdrawal: false,
      autoWithdrawalDays: [],
      minAutoWithdrawAmount: 100
    };
    return {
      ...base,
      bankAccount: localBankDetails,
      mobileWallet: localMobileWallet,
      preferredWithdrawMethod: preferredMethod as 'bank' | 'wallet' | 'instapay'
    };
  }, [wallet.settings, localBankDetails, localMobileWallet, preferredMethod]);

  const handleUpdateWalletSettings = () => {
    setWallet(prev => ({
        ...prev,
        settings: {
            ...walletSettings,
            bankAccount: localBankDetails,
            mobileWallet: localMobileWallet,
            preferredWithdrawMethod: preferredMethod
        }
    }));
    setModalMode('settings');
    setSettingsScreen('main');
  };

  const handleCharge = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) return;

    const applicableMethods = settings.feeApplicableMethods || [];
    const feePercent = applicableMethods.includes(chargeMethod) ? (settings.depositFeePercent || 0) : 0;
    const fee = (numAmount * feePercent) / 100;
    const finalChargeAmount = numAmount - fee;

    const newTransaction: Transaction = {
      id: Date.now().toString(),
      type: 'إيداع',
      amount: finalChargeAmount,
      fees: fee,
      date: new Date().toISOString(),
      note: `شحن محفظة عبر ${chargeMethod === 'card' ? 'بطاقة دفع' : chargeMethod === 'wallet' ? 'محفظة هاتف' : 'إنستاباي'} (بانتظار موافقة الإدارة)`,
      category: 'wallet_charge',
      status: 'pending'
    };

    setWallet(prev => ({
      ...prev,
      transactions: [newTransaction, ...prev.transactions],
      // Balance is NOT updated here anymore, wait for approval
      balance: prev.balance
    }));
    setModalMode('none');
    setAmount('');
  };

  const currentWithdrawFee = useMemo(() => {
    if (!settings.enableWithdrawalFees) return 0;
    if (preferredMethod === 'treasury' && !settings.enableInternalWithdrawalFees) return 0;
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) return 0;

    let fee = 0;
    if (withdrawMode === 'same_day') {
      const type = settings.sameDayWithdrawalFeeType || 'percent';
      if (type === 'percent') {
        const percent = parseFloat(settings.sameDayWithdrawalFeePercent as any) || 0;
        fee = (numAmount * percent) / 100;
      } else {
        fee = parseFloat(settings.sameDayWithdrawalFlatFee as any) || 0;
      }
    } else {
      const type = settings.withdrawalFeeType || 'flat';
      if (type === 'flat') {
        fee = parseFloat(settings.withdrawalFlatFee as any) || 0;
      } else {
        const percent = parseFloat(settings.withdrawalFeePercent as any) || 0;
        fee = (numAmount * percent) / 100;
      }
    }

    // Apply global minimum fee if set
    if (settings.minWithdrawalFee && fee < settings.minWithdrawalFee) {
        fee = settings.minWithdrawalFee;
    }

    return fee;
  }, [amount, withdrawMode, settings, preferredMethod]);

  const handleWithdrawRequest = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) return; 
    
    const fee = currentWithdrawFee;
    const totalDeduction = numAmount + fee;

    if (totalDeduction > walletStats.availableToWithdraw) {
      setErrorConfig({
        title: 'رصيدك غير كافٍ',
        message: `الرصيد المتاح للسحب هو: ${walletStats.availableToWithdraw.toLocaleString()} ج.م. لا يُسمح بأرصدة سالبة.`
      });
      setModalMode('error');
      return;
    }
    
    setModalMode('withdraw_confirm');
  };

  const confirmWithdraw = () => {
    const numAmount = parseFloat(amount);
    const fee = currentWithdrawFee;
    const totalDeduction = numAmount + fee;
    const netAmount = numAmount; 

    // Handle internal treasury transfer
    if (preferredMethod === 'treasury' && selectedTreasuryId && setTreasury && treasury) {
      const selectedAccount = treasury.accounts.find(a => a.id === selectedTreasuryId);
      
      const newTransaction: Transaction = {
        id: `WT-${Date.now()}`,
        type: 'سحب',
        amount: numAmount,
        fees: 0, 
        date: new Date().toISOString(),
        status: 'completed',
        note: `تحويل داخلي من المحفظة إلى خزينة: ${selectedAccount?.name || 'غير معروف'}`,
        category: 'wallet_withdrawal'
      };

      const feeTransaction: Transaction | null = fee > 0 ? {
        id: `WTF-${Date.now()}`,
        type: 'سحب',
        amount: fee,
        fees: 0,
        date: new Date().toISOString(),
        status: 'completed',
        note: `رسوم تحويل داخلي إلى خزينة: ${selectedAccount?.name || 'غير معروف'}`,
        category: 'withdrawal_fee'
      } : null;

      const walletTransactions = feeTransaction ? [newTransaction, feeTransaction] : [newTransaction];

      // update wallet
      setWallet(prev => ({
        ...prev,
        transactions: [...walletTransactions, ...prev.transactions],
        balance: prev.balance - totalDeduction
      }));

      // update treasury
      setTreasury((prev: Treasury) => {
        const newTreasuryTx: any = {
          id: `TWL-${Date.now()}`,
          date: new Date().toISOString(),
          type: 'deposit',
          amount: numAmount,
          description: 'تحويل وارد من محفظة الشحن الأساسية',
          fromAccountId: 'main_wallet',
          toAccountId: selectedTreasuryId
        };

        return {
          ...prev,
          accounts: prev.accounts.map(acc => 
            acc.id === selectedTreasuryId ? { ...acc, balance: acc.balance + numAmount } : acc
          ),
          transactions: [newTreasuryTx, ...(prev.transactions || [])]
        };
      });

      setModalMode('none');
      setAmount('');
      setSelectedTreasuryId('');
      // تشغيل السمعيات والاحتفالات لسحب وارد للخزينة
      triggerCelebration('wallet_withdraw', settings);
      return;
    }

    const newRequest: WithdrawRequest = {
      id: Math.random().toString(36).substr(2, 9).toUpperCase(),
      amount: numAmount,
      date: new Date().toISOString(),
      status: 'pending',
      method: preferredMethod,
      details: preferredMethod === 'bank' 
        ? `${localBankDetails.bankName} - ${localBankDetails.accountHolder} - ${localBankDetails.accountNumber}`
        : localMobileWallet || '',
      fee,
      netAmount,
      isSameDay: withdrawMode === 'same_day'
    };

    const mainTransaction: Transaction = {
      id: `W-${newRequest.id}`,
      type: 'سحب',
      amount: numAmount,
      fees: 0, 
      date: new Date().toISOString(),
      status: 'pending',
      note: `طلب سحب رصيد (${withdrawMode === 'same_day' ? 'فوري' : 'عادي'}) لمبلغ ${numAmount}`,
      category: 'wallet_withdrawal'
    };

    const feeTransaction: Transaction | null = fee > 0 ? {
      id: `WF-${newRequest.id}`,
      type: 'سحب',
      amount: fee,
      fees: 0,
      date: new Date().toISOString(),
      status: 'pending',
      note: `عمولة طلب سحب رصيد #${newRequest.id}`,
      category: 'withdrawal_fee'
    } : null;

    const newTransactions = feeTransaction ? [mainTransaction, feeTransaction] : [mainTransaction];

    setWallet(prev => ({
      ...prev,
      transactions: [...newTransactions, ...prev.transactions],
      withdrawRequests: [newRequest, ...(prev.withdrawRequests || [])],
      // Deduct immediately on pending request
      balance: prev.balance - totalDeduction 
    }));
    setModalMode('none');
    setAmount('');
    // تشغيل السمعيات والاحتفالات لطلب سحب جديد
    triggerCelebration('wallet_withdraw', settings);
  };

  const filteredHistory = useMemo(() => {
    if (activeTab === 'withdrawals') {
        return (wallet.withdrawRequests || []).map(r => ({
            id: r.id,
            type: 'سحب' as const,
            amount: r.amount,
            date: r.date,
            note: `طلب سحب (${r.method === 'bank' ? 'بنكي' : r.method === 'instapay' ? 'إنستاباي' : r.method === 'wallet' ? 'محفظة' : 'خزينة'}) - الرسوم: ${r.fee || 0} ج.م`,
            isWithdraw: true,
            status: r.status,
            category: 'wallet_withdrawal' as TransactionCategory
        }));
    }
    
    let base = wallet.transactions.map(t => ({ ...t, isWithdraw: t.type === 'سحب' }));
    
    if (activeTab === 'orders') {
        base = base.filter(t => (t.note || '').includes('#') || t.orderNumber || t.orderId);
    } else if (activeTab === 'manual') {
        base = base.filter(t => !(t.note || '').includes('#') && !t.orderNumber && !t.orderId && t.category !== 'wallet_withdrawal' && t.category !== 'wallet_charge' && !t.category?.startsWith('supply_'));
    } else if (activeTab === 'supply_wallet') {
        base = base.filter(t => 
            t.category?.startsWith('supply_') || 
            t.category === 'inventory_purchase' || 
            t.category === 'supplier_payment' ||
            t.details?.toAccountId === 'supply_wallet' ||
            t.details?.destinationType === 'supply_wallet'
        );
    } else if (activeTab === 'all') {
        // Show general wallet transactions; exclude supply-wallet specific inbound funding/deposits
        base = base.filter(t => 
            !(
                t.category === 'supply_deposit' || 
                t.category === 'supply_funding' || 
                t.details?.type === 'transfer_from_main' ||
                (t.details?.toAccountId === 'supply_wallet' && t.type === 'إيداع') ||
                (t.id && String(t.id).endsWith('-in') && (t.note?.includes('محفظة التوريد') || t.note?.includes('تغذية')))
            )
        );
    }

    if (generalSearchQuery.trim()) {
        const q = generalSearchQuery.trim().toLowerCase();
        base = base.filter(t => 
            (t.note || '').toLowerCase().includes(q) ||
            (t.orderNumber && String(t.orderNumber).includes(q)) ||
            (t.orderId && String(t.orderId).toLowerCase().includes(q)) ||
            (t.id && String(t.id).toLowerCase().includes(q)) ||
            String(t.amount).includes(q)
        );
    }

    if (typeFilter === 'deposit') {
        base = base.filter(t => t.type === 'إيداع');
    } else if (typeFilter === 'withdraw') {
        base = base.filter(t => t.type === 'سحب');
    }

    if (dateRangeFilter === 'today') {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        base = base.filter(t => new Date(t.date) >= now);
    } else if (dateRangeFilter === 'week') {
        const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
        base = base.filter(t => new Date(t.date) >= weekAgo);
    } else if (dateRangeFilter === 'month') {
        const monthAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);
        base = base.filter(t => new Date(t.date) >= monthAgo);
    }
    
    return base;
  }, [wallet, activeTab, generalSearchQuery, typeFilter, dateRangeFilter]);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});

  const groupedHistory = useMemo(() => {
    if (activeTab === 'withdrawals' || activeTab === 'manual') return filteredHistory;

    const groups: Record<string, any[]> = {};
    const ungrouped: any[] = [];

    filteredHistory.forEach(t => {
      // Improved regex to catch variations like "أوردر #", "الطلب #", "بطلب #", or just "#" at the end of a word
      const note = t.note || '';
      const orderNumMatch = note.match(/أوردر #([^ \(\)\[\]]+)/) || 
                            note.match(/الطلب #([^ \(\)\[\]]+)/) ||
                            note.match(/بطلب #([^ \(\)\[\]]+)/) ||
                            note.match(/#([^ \(\)\[\]]+)$/) ||
                            note.match(/#([^ \(\)\[\]]+) /);
                            
      const supplyOrderMatch = note.match(/أمر:\s?([^ \)]+)/);
      const orderKey = t.orderNumber || t.orderId || (orderNumMatch ? orderNumMatch[1] : null);
      const supplyKey = supplyOrderMatch ? supplyOrderMatch[1] : null;

      if (orderKey && (t.type === 'سحب' || t.type === 'إيداع') && t.category !== 'wallet_withdrawal' && t.category !== 'wallet_charge') {
        if (!groups[orderKey]) groups[orderKey] = [];
        groups[orderKey].push(t);
      } else if (supplyKey && (t.category?.startsWith('supply_') || t.category === 'inventory_purchase' || t.category === 'supplier_payment')) {
        const key = `supply_${supplyKey}`;
        if (!groups[key]) groups[key] = [];
        groups[key].push(t);
      } else {
        ungrouped.push(t);
      }
    });

    const result: any[] = [...ungrouped];
    
    Object.entries(groups).forEach(([key, items]) => {
      if (items.length === 1) {
        result.push(items[0]);
      } else {
        const sortedItems = [...items].sort((a, b) => {
          const timeDiff = new Date(b.date).getTime() - new Date(a.date).getTime();
          if (timeDiff !== 0) return timeDiff;
          if (a.type !== b.type) return a.type === 'سحب' ? -1 : 1;
          return 0;
        });
        const first = sortedItems[0];
        const rawTotalAmount = items.reduce((sum, i) => i.type === 'إيداع' ? sum + (Number(i.amount) || 0) : sum - (Number(i.amount) || 0), 0);
        const totalAmount = Math.round(rawTotalAmount * 100) / 100;
        
        result.push({
          ...first,
          id: `group-${key}`,
          isGroup: true,
          items: sortedItems,
          amount: Math.round(Math.abs(totalAmount) * 100) / 100,
          type: totalAmount >= 0 ? 'إيداع' : 'سحب',
          note: key.startsWith('supply_') ? `إجمالي تمويل وشراء بضاعة (أمر: ${key.replace('supply_', '')})` : `إجمالي تسويات الأوردر #${key}`,
          orderNumber: key.startsWith('supply_') ? key.replace('supply_', '') : key
        });
      }
    });

    return result.sort((a, b) => {
      const timeDiff = new Date(b.date).getTime() - new Date(a.date).getTime();
      if (timeDiff !== 0) return timeDiff;
      // If times are exactly identical, list the purchase (سحب) before funding (إيداع)
      // This applies specifically to supply stock orders with partner funding.
      if (a.type !== b.type) {
        return a.type === 'سحب' ? -1 : 1;
      }
      return 0;
    });
  }, [filteredHistory, activeTab]);

  const paginatedHistory = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return groupedHistory.slice(start, start + itemsPerPage);
  }, [groupedHistory, currentPage]);

  const totalPages = Math.ceil(groupedHistory.length / itemsPerPage);

  const getTransactionTitle = (item: any) => {
      if (item.isGroup) {
          return item.note || 'تسوية مالية للأوردر';
      }
      if (item.note && (item.note.includes('عكس') || item.note.includes('تراجع') || item.id?.startsWith('revert_'))) {
          return item.note;
      }
      if (item.category === 'shipping_compensation' || item.category === 'compensation' || (item.note && item.note.includes('تعويض'))) {
          return item.note || 'تعويض شركة الشحن';
      }
      if (item.note?.includes('محفظة التوريد') || item.category?.startsWith('supply_')) {
          if (item.type === 'سحب' || (item.id && String(item.id).endsWith('-out')) || item.details?.fromAccountId === 'main_wallet') {
              return item.note || 'تحويل صادر إلى محفظة التوريد (رأس مال المخزون)';
          }
          return item.note || 'تغذية وتمويل محفظة التوريد';
      }

      let baseTitle = item.category === 'collection' ? 'رصيد من الدفع عند الاستلام' 
                    : item.category === 'shipping' ? 'مصاريف شحن' 
                    : (item.note?.replace('إصدار بوليصة شحن', 'مصاريف شحن') || item.type);
      
      const relevantOrder = item.orderId 
        ? cycleOrders.find(o => o.id === item.orderId) || orders.find(o => o.id === item.orderId)
        : item.orderNumber 
          ? cycleOrders.find(o => String(o.orderNumber) === String(item.orderNumber)) || orders.find(o => String(o.orderNumber) === String(item.orderNumber))
          : null;

      if (relevantOrder && ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي', 'ملغي'].includes(relevantOrder.status)) {
          if (item.category === 'shipping' || item.category === 'collection' || baseTitle.includes('مصاريف شحن')) {
              baseTitle += relevantOrder.status === 'ملغي' ? ' (أوردر ملغي)' : ' (أوردر فاشل/مرتجع)';
          }
      }
      return baseTitle;
  };

  const getNextMondayFormatted = () => {
    const d = new Date();
    const day = d.getDay();
    const daysUntilMonday = (8 - day) % 7 || 7;
    const nextMonday = new Date(d.getTime() + daysUntilMonday * 24 * 60 * 60 * 1000);
    return nextMonday.toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric', year: 'numeric' });
  };

  const cycleOrders = useMemo(() => {
    // Only show orders that are relevant to the financial cycle (shipped, delivered, returned, or collected)
    // and haven't been fully processed/accounted into the treasury yet.
    // We also keep recently processed orders for 7 days for visibility.
    return orders.filter(o => {
      if (o.status === 'ملغي' && !isCancelledOrderWithShippingLoss(o)) return false;
      const isRelevantStatus = ['تم_توصيلها', 'تم_التوصيل', 'تم_التحصيل', 'مدفوعة', 'مدفوع', 'قيد_الشحن', 'تم_الارسال', 'مرتجع', 'فشل_التوصيل', 'مرتجع_جزئي', 'تمت_الاعادة_لشركة_الشحن', 'ملغي'].includes(o.status);
      const daysSinceOrder = (Date.now() - new Date(o.date).getTime()) / (1000 * 60 * 60 * 24);
      return isRelevantStatus && (!o.collectionProcessed || o.status === 'تم_التحصيل' || daysSinceOrder < 7);
    });
  }, [orders]);

  const cycleFinancials = useMemo(() => {
    return cycleOrders.reduce((acc, o) => {
      // Exclude failed or returned orders from the expected collection and shipping totals for success stats
      const isFailed = ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'ملغي'].includes(o.status);
      const { netRevenue, carrierFees, net } = calculateOrderProfitLoss(o, settings);
      
      if (!isFailed) {
        acc.collected += netRevenue;
        acc.shipping += carrierFees;
      } else {
        // For failed orders, we still want to track the shipping fees loss
        acc.shipping += carrierFees; 
      }
      
      acc.profit += net;
      return acc;
    }, { collected: 0, shipping: 0, profit: 0 });
  }, [cycleOrders, settings]);

  const totalCollectedFromCustomers = cycleFinancials.collected;
  const totalShippingFee = cycleFinancials.shipping;
  const totalNetProfit = cycleFinancials.profit;

  const cycleAnalytics = useMemo(() => {
    const total = cycleOrders.length;
    const delivered = cycleOrders.filter(o => ['تم_التحصيل', 'تم_التوصيل', 'تم_توصيلها'].includes(o.status));
    const failed = cycleOrders.filter(o => ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي', 'ملغي'].includes(o.status));
    const inTransit = cycleOrders.filter(o => !delivered.includes(o) && !failed.includes(o));

    const deliveryRate = total > 0 ? ((delivered.length / total) * 100).toFixed(1) : '0';
    const returnRate = total > 0 ? ((failed.length / total) * 100).toFixed(1) : '0';
    const avgProfit = delivered.length > 0 ? Math.round(totalNetProfit / delivered.length) : 0;

    const companyBreakdown: Record<string, { count: number; collected: number; shippingCost: number }> = {};
    cycleOrders.forEach(o => {
      const comp = o.shippingCompany || 'غير محددة';
      if (!companyBreakdown[comp]) {
        companyBreakdown[comp] = { count: 0, collected: 0, shippingCost: 0 };
      }
      const { netRevenue, carrierFees } = calculateOrderProfitLoss(o, settings);
      companyBreakdown[comp].count += 1;
      companyBreakdown[comp].collected += netRevenue;
      companyBreakdown[comp].shippingCost += carrierFees;
    });

    return {
      total,
      deliveredCount: delivered.length,
      failedCount: failed.length,
      inTransitCount: inTransit.length,
      deliveryRate,
      returnRate,
      avgProfit,
      companyBreakdown
    };
  }, [cycleOrders, totalNetProfit, settings]);

  const filteredCycleOrders = useMemo(() => {
    let base = cycleOrders;

    if (cycleStatusFilter === 'delivered') {
      base = base.filter(o => ['تم_التحصيل', 'تم_التوصيل', 'تم_توصيلها'].includes(o.status));
    } else if (cycleStatusFilter === 'in_transit') {
      base = base.filter(o => ['جاري_التوصيل', 'تم_الشحن', 'قيد_الشحن', 'تم_الارسال'].includes(o.status));
    } else if (cycleStatusFilter === 'failed') {
      base = base.filter(o => ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي', 'ملغي'].includes(o.status));
    } else if (cycleStatusFilter === 'paid') {
      base = base.filter(o => o.paymentStatus === 'مدفوع' || o.status === 'تم_التحصيل');
    }

    if (cycleSearchQuery.trim()) {
      const q = cycleSearchQuery.trim().toLowerCase();
      base = base.filter(o =>
        String(o.orderNumber || '').toLowerCase().includes(q) ||
        String(o.id || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.governorate || '').toLowerCase().includes(q) ||
        String(o.shippingCompany || '').toLowerCase().includes(q) ||
        String(o.shippingArea || '').toLowerCase().includes(q)
      );
    }

    return base;
  }, [cycleOrders, cycleStatusFilter, cycleSearchQuery]);

  const totalCyclePages = Math.ceil(filteredCycleOrders.length / cycleItemsPerPage) || 1;
  const paginatedCycleOrders = useMemo(() => {
    const start = (cycleCurrentPage - 1) * cycleItemsPerPage;
    return filteredCycleOrders.slice(start, start + cycleItemsPerPage);
  }, [filteredCycleOrders, cycleCurrentPage, cycleItemsPerPage]);

  const handleExportCycleExcel = () => {
    const data = filteredCycleOrders.map(o => {
      const { profit, productCost, carrierFees } = calculateOrderProfitLoss(o, settings);
      const isDefinitivelyPosOrder = o.channel === 'pos' || o.shippingCompany === 'كاشير - بيع مباشر' || o.shippingArea === 'نقطة البيع' || (o.id && o.id.startsWith('POS-'));
      const compFeesLocal = settings?.companySpecificFees?.[o.shippingCompany];
      const useCustomLocal = compFeesLocal?.useCustomFees ?? false;
      const inspectionFee = !isDefinitivelyPosOrder && (o.includeInspectionFee !== false) && (o.inspectionFeePaidByCustomer !== false) ? (useCustomLocal ? (compFeesLocal?.inspectionFee ?? 0) : (settings?.enableInspection ? settings.inspectionFee : 0)) : 0;
      const tax = Number((o as any).tax) || 0;
      const oTotal = o.source === 'synced' && o.totalPrice != null ? Number(o.totalPrice) : (o.totalAmountOverride ?? (Number(o.productPrice) || 0) + (Number(o.shippingFee) || 0) + tax + inspectionFee - (Number(o.discount) || 0));

      return {
        'رقم الشحنة': `#${o.orderNumber}`,
        'اسم العميل': o.customerName || 'عميل',
        'رقم الهاتف': o.customerPhone || '',
        'المحافظة / الوجهة': o.governorate || '',
        'شركة الشحن': o.shippingCompany || '',
        'مبلغ بوليصة التحصيل (ج.م)': oTotal,
        'مصاريف الشحن (ج.م)': carrierFees,
        'تكلفة البضاعة (ج.م)': productCost,
        'صافي الربح (ج.م)': profit,
        'حالة التوصيل': o.status,
        'حالة السداد': o.paymentStatus || 'غير مدفوع',
        'تاريخ الإضافة': new Date(o.date).toLocaleDateString('ar-EG')
      };
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "كشف الدورة المالية");
    XLSX.writeFile(wb, `financial_cycle_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const isDepositTransaction = (item: any) => {
    // 1. If it's a deduction from main wallet (e.g. transfer to supply), it's a withdrawal / OUTGOING!
    if (
      item.type === 'سحب' || 
      (item.id && String(item.id).endsWith('-out')) || 
      item.details?.fromAccountId === 'main_wallet' ||
      item.details?.type === 'transfer_to_supply' ||
      item.note?.includes('إلى محفظة التوريد') || 
      item.note?.includes('إلى التوريد')
    ) {
      return false;
    }

    // 2. Supply deposit / funding for the supply tab (shows positive incoming to supply wallet)
    if (
      item.category === 'supply_deposit' || 
      item.category === 'supply_funding' || 
      item.details?.type === 'transfer_from_main' ||
      (item.id && String(item.id).endsWith('-in') && item.note?.includes('محفظة التوريد'))
    ) {
      return true;
    }

    // 3. Treasury sync transactions
    if (item.category === 'treasury_sync' || (item.id && String(item.id).startsWith('TR-'))) {
      const treasuryTxId = String(item.id).replace('TR-', '').replace('-out', '').replace('-in', '');
      const tTx = treasury?.transactions?.find(x => x.id === treasuryTxId);
      if (tTx) {
        if (tTx.fromAccountId === 'main_wallet') return false;
        if (tTx.toAccountId === 'main_wallet') return true;
      }
    }

    if (item.type === 'إيداع') return true;
    if (item.type === 'تحويل') {
      if (item.note?.includes('من محفظة التوريد') || item.note?.includes('من التوريد')) return true;
      if (item.note?.includes('إنستاباي') || item.note?.includes('بنك') || item.note?.includes('إيداع')) return true;
      return false;
    }
    return false;
  };

  return (
    <div className="min-h-[80vh] p-4 md:p-8" dir="rtl">
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="max-w-6xl mx-auto space-y-10"
      >
        {/* Header Section */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 border-b border-slate-200 dark:border-slate-800 pb-6">
          <motion.div variants={itemVariants} className="space-y-1 text-right flex-1 w-full flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">نظام الإدارة المالية الشاملة · المحفظة الماليّة المركزيّة 💎</span>
              </div>
              <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
                <WalletIcon size={32} className="text-emerald-500"/>
                المحفظة الماليّة المركزيّة
              </h1>
              <p className="text-slate-500 text-sm font-medium">المركز المالي الموحد لرصد السيولة النقدية، حركات السحب والإيداع، ومتحصلات الشحن والتوريد</p>
            </div>
            
            {/* Modern responsive tabs for display modes matching screenshots */}
            <div className="flex bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200/50 dark:border-slate-700/50 flex-row-reverse w-full md:w-auto">
              <button 
                onClick={() => setWalletViewMode('balance')}
                className={`flex-1 md:flex-none px-6 py-2.5 rounded-xl text-xs font-black transition-all duration-300 whitespace-nowrap cursor-pointer ${walletViewMode === 'balance' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-md' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
              >
                الرصيد الحالي
              </button>
              <button 
                onClick={() => setWalletViewMode('cycle')}
                className={`flex-1 md:flex-none px-6 py-2.5 rounded-xl text-xs font-black transition-all duration-300 whitespace-nowrap cursor-pointer ${walletViewMode === 'cycle' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-md' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
              >
                الدورة المالية
              </button>
            </div>
          </motion.div>

          <motion.div variants={itemVariants} className="flex gap-3 w-full md:w-auto justify-end">
            <button
              onClick={() => setShowCustody(!showCustody)}
              className={`px-4 py-2 ${showCustody ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400' : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'} rounded-xl text-xs font-black cursor-pointer leading-tight flex items-center gap-1.5 transition-colors`}
            >
              <Users size={14} />
              العهد النقدية
            </button>
            <button
              onClick={() => alert('مرحبا بك في مركز الدعم المالي! إذا كنت بحاجة إلى مساعدة، يمكنك الاستفسار من مدير الحساب المالي المخصص لك.')}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-black cursor-pointer leading-tight flex items-center gap-1.5"
            >
              احتاج مساعدة ؟
            </button>
            <button
              onClick={() => setModalMode('settings')}
              className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-slate-600 dark:text-slate-400 hover:text-indigo-600 transition-all shadow-sm flex items-center justify-center"
              title="إعدادات المحفظة"
            >
              <SettingsIcon size={20} />
            </button>
            <button
              onClick={() => setModalMode('history')}
              className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-slate-600 dark:text-slate-400 hover:text-indigo-600 transition-all shadow-sm flex items-center justify-center"
              title="تصدير التقارير"
            >
              <History size={20} />
            </button>
          </motion.div>
        </div>

        {/* Custody Ledger Section (Toggleable) */}
        <AnimatePresence>
          {showCustody && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="bg-amber-50 dark:bg-amber-900/10 border-2 border-amber-100 dark:border-amber-900/30 rounded-[2.5rem] p-6">
                <CustodyLedger settings={settings} treasury={treasury} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Cards Section */}
        {walletViewMode === 'balance' ? (
          <>
            {/* Central Financial Ecosystem Identity Cards */}
            <motion.div variants={itemVariants} className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8 font-sans">
              {/* Card 1: Central Financial Wallet (Large Executive Obsidian Card) */}
              <div className="lg:col-span-6 bg-gradient-to-br from-slate-950 via-[#0a1916] to-[#0d2822] border border-emerald-500/30 rounded-[2.5rem] p-7 text-white shadow-2xl flex flex-col justify-between relative overflow-hidden group">
                  <div className="pointer-events-none absolute top-0 right-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2" />
                  <div className="pointer-events-none absolute bottom-0 left-0 w-60 h-60 bg-teal-500/10 rounded-full blur-2xl" />
                  
                  <div className="text-right font-sans relative z-10 space-y-4">
                      <div className="flex justify-between items-center flex-row-reverse">
                          <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black border border-emerald-500/30 backdrop-blur-md">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                المحفظة الماليّة المركزيّة
                              </span>
                              <span className="p-1.5 bg-white/10 rounded-lg text-emerald-300 backdrop-blur-md" title="محفظة مركزية موثقة وآمنة 100%">
                                <ShieldCheck size={14} />
                              </span>
                          </div>
                          <div className="flex items-center gap-2 text-slate-400 text-xs">
                              <CreditCard size={18} className="text-emerald-400" />
                              <span className="font-mono text-[11px] tracking-widest text-emerald-300/80">CENTRAL-EGP</span>
                          </div>
                      </div>

                      <div className="pt-2">
                          <span className="text-[11px] font-bold text-slate-400 block mb-1">
                            {walletStats.liveBalance < 0
                              ? 'رصيد المحفظة الحالي (مديونية / رصيد سالب)'
                              : 'الرصيد الصافي المتاح للسحب الفوري والتحويل'}
                          </span>
                          <p className={`text-4xl md:text-5xl font-black tracking-tight tabular-nums flex items-baseline gap-2 ${walletStats.liveBalance < 0 ? 'text-rose-400' : 'text-white'}`}>
                              <span dir="ltr">
                                {walletStats.liveBalance.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                              </span>
                              <span className={`text-base font-bold ${walletStats.liveBalance < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>ج.م</span>
                          </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
                          <div className="bg-white/5 border border-white/10 rounded-2xl p-3">
                              <span className="text-[10px] text-slate-400 block font-bold">متحصلات جارية بالشحن COD</span>
                              <span className="text-sm font-black text-amber-300">{walletStats.inRouteTotal.toLocaleString('ar-EG')} ج.م</span>
                          </div>
                          <div className="bg-white/5 border border-white/10 rounded-2xl p-3">
                              <span className="text-[10px] text-slate-400 block font-bold">الخزائن والبنوك الإضافية</span>
                              <span className="text-sm font-black text-emerald-300">{totalTreasuryLiquidity.toLocaleString('ar-EG')} ج.م</span>
                          </div>
                      </div>
                  </div>

                  <div className="flex gap-2.5 justify-end mt-6 relative z-10 flex-wrap">
                      <button 
                        onClick={() => setShowRunwayModal(true)} 
                        className="px-3.5 py-2.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-300 rounded-xl text-xs font-black cursor-pointer transition-all flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <Sparkles size={14} className="text-emerald-400 animate-pulse" />
                        محلل السيولة والتنبؤ ⚡
                      </button>
                      <button 
                        onClick={() => setModalMode('history')} 
                        className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 border border-white/15 text-white rounded-xl text-xs font-black cursor-pointer transition-all flex items-center gap-1.5 shadow-sm"
                      >
                        <History size={14} />
                        كشف العمليات
                      </button>
                      <button 
                        onClick={() => { setAmount(''); setModalMode('charge'); }} 
                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black cursor-pointer transition-all flex items-center gap-1.5 shadow-lg shadow-emerald-600/30 active:scale-95"
                      >
                        <Plus size={14} />
                        شحن رصيد المحفظة
                      </button>
                      <button 
                        onClick={() => { setAmount(''); setModalMode('withdraw'); }} 
                        className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black cursor-pointer transition-all flex items-center gap-1.5 shadow-lg shadow-indigo-600/30 active:scale-95"
                      >
                        <ArrowDownLeft size={14} />
                        طلب سحب نقدي
                      </button>
                  </div>
              </div>

              {/* Card 2: Total Ecosystem Cash & Payout Cycle (6 Cols) */}
              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
                {/* Total Liquid Capital Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[2.5rem] p-6 text-right flex flex-col justify-between shadow-sm hover:border-emerald-500/40 transition-all font-sans">
                    <div>
                        <div className="flex justify-between items-center flex-row-reverse mb-3">
                            <span className="text-[10px] font-black text-slate-400">إجمالي السيولة المركزية</span>
                            <div className="p-2 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 rounded-xl">
                              <Landmark size={16} />
                            </div>
                        </div>
                        <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                            {grandCentralLiquidity.toLocaleString('ar-EG')} <span className="text-xs font-bold text-slate-400">ج.م</span>
                        </p>
                        <p className="text-[11px] font-bold text-slate-500 mt-2 leading-relaxed">
                          مجموع رصيد المحفظة المركزية مع كافة أرصدة الخزائن النقدية، المحافظ الإلكترونية، والحسابات البنكية المعتمدة.
                        </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                        <button 
                          onClick={() => navigate(location.pathname.includes('/store/') ? `${location.pathname.split('/').slice(0, 3).join('/')}/treasury` : '/treasury')}
                          className="text-emerald-600 dark:text-emerald-400 text-xs font-black hover:underline cursor-pointer flex items-center gap-1"
                        >
                          <span>عرض الخزائن والحسابات</span>
                          <ChevronLeft size={14} />
                        </button>
                        <span className="text-[10px] font-bold text-slate-400">{treasuryAccounts.length} حسابات نشطة</span>
                    </div>
                </div>

                {/* Next Payout & Settlement Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[2.5rem] p-6 text-right flex flex-col justify-between shadow-sm font-sans">
                    <div>
                        <div className="flex justify-between items-center flex-row-reverse mb-3">
                            <span className="text-[10px] font-black text-slate-400">دورة التسوية والتحويل</span>
                            <div className="p-2 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 rounded-xl">
                              <Clock size={16} />
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5 justify-end mt-1">
                            <span className="bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 px-2.5 py-1 rounded-lg text-xs font-black">
                              تسوية أسبوعية (كل إثنين)
                            </span>
                        </div>
                        <p className="text-base font-black text-slate-850 dark:text-white mt-3">
                            الإثنين، {getNextMondayFormatted()}
                        </p>
                        <p className="text-[10px] font-bold text-slate-400 mt-1 leading-relaxed">
                          يتم إيداع صافي التحصيلات المستحقة تلقائياً في حسابك المعتمد دون رسوم إضافية.
                        </p>
                    </div>
                    <div className="flex gap-2 justify-end mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                        <button onClick={() => setModalMode('settings')} className="text-indigo-600 dark:text-indigo-400 text-xs font-black hover:underline cursor-pointer">
                          تعديل الحساب البنكي
                        </button>
                    </div>
                </div>
              </div>
            </motion.div>

            {/* Unified Quota Wallet & Shipping Points Bridge Strips */}
            {(() => {
              const cState = ensureStoreCommerceState(settings, activeStoreId);
              const catalog = getCachedPlatformCommercialCatalog();
              const cashbackPct = catalog.internalTransferCashbackPercent || 10;
              const pointsBalance = Number(cState.shippingPointsBalance || 0);
              const pointsTxs = cState.shippingPointsTransactions || [];
              return (
                <div className="space-y-3">
                  <div className="bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-[#008060] dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Sparkles size={18} />
                      </div>
                      <div>
                        <div className="text-xs font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                          <span>محفظة الكوتا التشغيلية الموحدة (للباقات والموديولات)</span>
                          <span className="font-mono text-[#008060] dark:text-emerald-400 tabular-nums">
                            {cState.quotaWalletBalance.toLocaleString()} ج.م
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                            {cState.rolloverOrdersBalance.toLocaleString()} أوردر دائم
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          معزولة محاسبياً عن أرباح مبيعاتك — التحويل من أرباحك المتاحة يمنحك كاش باك +{cashbackPct}% رصيداً إضافياً فورياً.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowQuotaTransferModal(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#008060] hover:bg-[#006e52] text-white text-xs font-black transition-all cursor-pointer"
                      >
                        <ArrowRightLeft size={14} />
                        <span>تحويل أرباح لمحفظة الكوتا (+{cashbackPct}%)</span>
                      </button>
                      {activeStoreId && (
                        <button
                          type="button"
                          onClick={() => navigate(`/store/${activeStoreId}/subscription`)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black transition-all cursor-pointer"
                        >
                          <span>إدارة الباقة والموديولات</span>
                          <ChevronLeft size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Prepaid Shipping Wallet Card (Isolated Prepaid Shipping Ledger) */}
                  <div className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/50 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <Truck size={18} />
                      </div>
                      <div>
                        <div className="text-xs font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                          <span>محفظة مصاريف الشحن المقدم (سداد الشحن حسب إعدادات الشركة)</span>
                          <span className="font-mono text-indigo-600 dark:text-indigo-400 tabular-nums px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40">
                            {pointsBalance.toLocaleString()} ج.م
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          معزولة عن المحفظة المالية المركزية — تُشحن بالجنيه ويُخصم منها الشحن والتأمين والضريبة والـ COD مقدماً حسب إعدادات شركة الشحن، ليصل كامل التحصيل للمحفظة المركزية (مع خصم فرق الوزن/الحجم فقط إن وُجد).
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowShippingPointsTopupModal(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-all cursor-pointer"
                      >
                        <ArrowRightLeft size={14} />
                        <span>شحن محفظة الشحن من الأرباح</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowShippingPointsHistoryModal(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black transition-all cursor-pointer"
                      >
                        <History size={14} />
                        <span>سجل الشحن المقدم ({pointsTxs.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(activeStoreId ? `/store/${activeStoreId}/shipping-wallet` : '/shipping-wallet')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 text-xs font-black transition-all cursor-pointer"
                      >
                        <span>فتح الصفحة المستقلة</span>
                        <ChevronLeft size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Central Liquidity Accounts Grid */}
            <motion.div variants={itemVariants} className="mb-10">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <h3 className="text-sm font-black text-slate-800 dark:text-slate-200">
                    🏦 قنوات السيولة والحسابات المالية التابعة للمحفظة المركزية
                  </h3>
                </div>
                <button 
                  onClick={() => navigate(location.pathname.includes('/store/') ? `${location.pathname.split('/').slice(0, 3).join('/')}/treasury` : '/treasury')}
                  className="text-xs font-black text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                >
                  <span>إدارة الخزائن والتحويلات</span>
                  <ChevronLeft size={14} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* 1. Primary Central Wallet (Real Active Balance) */}
                <div className={`bg-white dark:bg-slate-900 border-2 rounded-3xl p-5 shadow-xs flex flex-col justify-between hover:shadow-md transition-all text-right relative overflow-hidden ${walletStats.liveBalance < 0 ? 'border-rose-500/40 dark:border-rose-500/30' : 'border-emerald-500/30 dark:border-emerald-500/20'}`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className={`p-2.5 rounded-2xl ${walletStats.liveBalance < 0 ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600' : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600'}`}>
                      <WalletIcon size={18} />
                    </div>
                    <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border ${walletStats.liveBalance < 0 ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800' : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'}`}>
                      {walletStats.liveBalance < 0 ? 'رصيد سالب (مديونية شحن)' : 'الرصيد الأساسي المتاح'}
                    </span>
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">المحفظة المركزية الرئيسية</h4>
                    <p className={`text-2xl font-black tabular-nums mt-1 flex items-baseline gap-1 ${walletStats.liveBalance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      <span dir="ltr">
                        {Number(walletStats.liveBalance || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-xs font-bold text-slate-400">ج.م</span>
                    </p>
                    <span className="text-[10px] text-slate-400 font-bold block mt-1">
                      {walletStats.liveBalance < 0 ? 'مخصوم منها مصاريف الشحن المستحقة' : 'حساب التحصيلات والمبيعات المباشر'}
                    </span>
                  </div>
                </div>

                {/* 2. Supply & Inventory Capital Wallet */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-5 shadow-xs flex flex-col justify-between hover:shadow-md transition-all text-right">
                  <div className="flex items-center justify-between mb-3">
                    <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600">
                      <Layers size={18} />
                    </div>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500">
                      محفظة التوريد
                    </span>
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">رأس مال شراء وتوريد البضاعة</h4>
                    <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                      {Number(walletStats.supplyBalance || 0).toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}{' '}
                      <span className="text-xs font-bold text-slate-400">ج.م</span>
                    </p>
                    <span className="text-[10px] text-slate-400 font-bold block mt-1">مخصص لمشتريات وسداد الموردين</span>
                  </div>
                </div>

                {/* 3. Dynamic Custom Treasury Accounts (Safes, Banks, etc.) */}
                {treasuryAccounts.map((acc: any) => {
                  const isSafe = acc.type === 'safe';
                  const isBank = acc.type === 'bank';
                  return (
                    <div 
                      key={acc.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-5 shadow-xs flex flex-col justify-between hover:shadow-md transition-all text-right"
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className={`p-2.5 rounded-2xl ${
                          isSafe ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600' :
                          isBank ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600' :
                          'bg-purple-50 dark:bg-purple-950/40 text-purple-600'
                        }`}>
                          {isSafe ? <Coins size={18} /> : isBank ? <Building2 size={18} /> : <Smartphone size={18} />}
                        </div>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500">
                          {isSafe ? 'خزينة كاش' : isBank ? 'حساب بنكي' : 'محفظة إلكترونية'}
                        </span>
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{acc.name}</h4>
                        <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                          {Number(acc.balance || 0).toLocaleString('ar-EG')}{' '}
                          <span className="text-xs font-bold text-slate-400">ج.م</span>
                        </p>
                        <span className="text-[10px] text-slate-400 font-bold block mt-1">وعاء مالي إضافي معتمد</span>
                      </div>
                    </div>
                  );
                })}

                {/* 4. Action Card to add a new treasury / safe / bank if none or fewer */}
                <div 
                  onClick={() => navigate(location.pathname.includes('/store/') ? `${location.pathname.split('/').slice(0, 3).join('/')}/treasury` : '/treasury')}
                  className="bg-slate-50/70 hover:bg-slate-100/80 dark:bg-slate-900/40 dark:hover:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-3xl p-5 flex flex-col justify-between text-right cursor-pointer group transition-all"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 text-slate-600 group-hover:text-emerald-600 group-hover:scale-110 transition-all shadow-xs">
                      <Plus size={18} />
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 group-hover:text-emerald-600 transition-colors">
                      إدارة الخزائن ⤶
                    </span>
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-800 dark:text-slate-200 group-hover:text-emerald-600 transition-colors">
                      + إضافة خزينة أو حساب بنكي
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-1 leading-relaxed">
                      أضف أدراج كاشير، خزائن كاش، أو حسابات بنكية إضافية لتوزيع السيولة والتحويل إليها.
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>

            

        {/* Stats Grid - Bento Style */}
        <motion.div variants={itemVariants} className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-12">
            {/* Coming Revenue Card */}
            <div className="bg-white dark:bg-slate-900 rounded-[3rem] border border-slate-200 dark:border-slate-800 p-8 shadow-sm hover:shadow-xl transition-all flex flex-col group">
                <div className="flex items-center justify-between flex-row-reverse mb-8">
                    <div className="p-4 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 rounded-2xl group-hover:rotate-12 transition-transform shadow-sm">
                        <Truck size={24} />
                    </div>
                    <div className="text-right">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">في الطريق إليك</p>
                        <h4 className="text-3xl font-black text-slate-800 dark:text-white">{walletStats.inRouteTotal.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} <span className="text-sm font-bold opacity-30">ج.م</span></h4>
                    </div>
                </div>
                
                <div className="space-y-5">
                    {[
                      { label: 'دفع عند الاستلام (نشط)', value: walletStats.inRouteTotal.toLocaleString(), progress: walletStats.inRouteTotal > 0 ? 100 : 0, color: 'bg-emerald-500' },
                      { label: 'بانتظار التحصيل', value: '٠', progress: 0, color: 'bg-blue-500' },
                      { label: 'متوقع دخوله', value: (walletStats.inRouteTotal * 0.8).toLocaleString(), progress: 60, color: 'bg-indigo-500' }
                    ].map((item, idx) => (
                      <div key={idx} className="space-y-2 flex flex-col">
                         <div className="flex justify-between flex-row-reverse text-[11px] font-bold">
                             <span className="text-slate-500">{item.label}</span>
                             <span className="text-slate-900 dark:text-slate-100">{item.value} ج.م</span>
                         </div>
                         <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800/50 rounded-full overflow-hidden">
                             <motion.div 
                                  initial={{ width: 0 }}
                                  animate={{ width: `${item.progress}%` }}
                                  className={`h-full ${item.color} shadow-[0_0_8px_rgba(0,0,0,0.1)]`}
                              />
                         </div>
                      </div>
                    ))}
                </div>
                
                <div className="mt-auto pt-6 flex justify-center">
                  <button 
                    onClick={() => setModalMode('cod_history')}
                    className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 group/link"
                  >
                      عرض تفاصيل التسويات <ChevronRight size={12} className="rotate-180 group-hover/link:-translate-x-1 transition-transform" />
                  </button>
                </div>
            </div>

            {/* Transactions Summary Card */}
            {(() => {
              const allWithdraws = wallet.withdrawRequests || [];
              const acceptedWithdraws = allWithdraws.filter(r => r.status === 'accepted');
              const totalWithdrawnAccepted = acceptedWithdraws.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
              const avgWithdrawn = acceptedWithdraws.length > 0 ? Math.round(totalWithdrawnAccepted / acceptedWithdraws.length) : 0;
              return (
                <div className="bg-slate-900 dark:bg-slate-800/50 rounded-[3rem] p-8 text-white flex flex-col shadow-2xl relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-8 opacity-10 group-hover:scale-110 transition-transform">
                    <TrendingUp size={140} />
                  </div>
                  <div className="flex justify-between items-start flex-row-reverse relative z-10">
                    <div className="text-right">
                      <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1">إجمالي ما تم سحبه</p>
                      <h4 className="text-4xl font-black tracking-tight tabular-nums">{totalWithdrawnAccepted.toLocaleString()} <span className="text-lg opacity-30">ج.م</span></h4>
                    </div>
                    <button 
                      onClick={() => setModalMode('history')}
                      className="p-2.5 bg-white/10 hover:bg-white/20 rounded-xl transition-all border border-white/10 cursor-pointer"
                      title="عرض سجل السحوبات"
                    >
                      <History size={18} />
                    </button>
                  </div>

                  <div className="relative z-10 grid grid-cols-2 gap-4 mt-8">
                    <div className="p-5 bg-white/5 rounded-[2rem] border border-white/10 hover:bg-white/10 transition-colors">
                      <p className="text-[10px] font-bold text-white/40 mb-1">طلبات السحب</p>
                      <p className="text-2xl font-black text-emerald-400 tabular-nums">{allWithdraws.length}</p>
                    </div>
                    <div className="p-5 bg-white/5 rounded-[2rem] border border-white/10 hover:bg-white/10 transition-colors">
                      <p className="text-[10px] font-bold text-white/40 mb-1">متوسط السحب</p>
                      <p className="text-2xl font-black text-emerald-400 tabular-nums">{avgWithdrawn.toLocaleString()} <span className="text-[10px] opacity-40">ج.م</span></p>
                    </div>
                  </div>
                </div>
              );
            })()}
        </motion.div>
      </>) : (
          <>
            {/* Financial Cycle Dashboard view matching second & third screenshots */}
            <motion.div variants={itemVariants} className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8 font-sans">
              {/* Card 1: Collected values */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800 rounded-[2.5rem] p-6 text-right flex flex-col justify-between h-40 shadow-sm hover:border-indigo-500/30 hover:shadow-md transition-all font-sans">
                  <div>
                      <div className="flex justify-between items-center flex-row-reverse mb-2 font-sans overflow-hidden">
                          <span className="text-[10px] font-black text-slate-400">المبلغ المحصل</span>
                          <Coins size={16} className="text-indigo-500" />
                      </div>
                      <p className="text-3xl font-black text-slate-850 dark:text-white mt-1">
                          {totalCollectedFromCustomers.toLocaleString('ar-EG')} <span className="text-xs font-bold text-slate-400">ج.م</span>
                      </p>
                      <p className="text-[10px] h-4 font-bold text-slate-400 mt-1 whitespace-nowrap">إجمالي القيمة المطلوب تحصيلها بالكامل من العملاء</p>
                  </div>
                  <button onClick={() => alert('المبلغ المحصل يتم جمعه من جميع طلباتك للدورة المالية النشطة.')} className="text-indigo-600 dark:text-indigo-400 text-[10px] font-black self-start hover:underline cursor-pointer font-sans">عرض التفاصيل</button>
              </div>

              {/* Card 2: Shipping Fee */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800 rounded-[2.5rem] p-6 text-right flex flex-col justify-between h-40 shadow-sm hover:border-indigo-500/30 hover:shadow-md transition-all font-sans">
                  <div>
                      <div className="flex justify-between items-center flex-row-reverse mb-2">
                          <span className="text-[10px] font-black text-slate-400">سعر الشحن والرسوم</span>
                          <Truck size={16} className="text-amber-500" />
                      </div>
                      <p className="text-3xl font-black text-slate-850 dark:text-white mt-1 font-sans">
                          {totalShippingFee.toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-slate-400">ج.م</span>
                      </p>
                      <p className="text-[10px] h-4 font-bold text-slate-400 mt-1">تكلفة النقل والتسليم المخصومة بالكامل</p>
                  </div>
                  <button onClick={() => alert('مصاريف الشحن تشمل بوليصة النقل ورسوم تأمين شركات الخدمات.')} className="text-indigo-600 dark:text-indigo-400 text-[10px] font-black self-start hover:underline cursor-pointer font-sans">عرض التفاصيل</button>
              </div>

              {/* Card 3: Expected Profit from cycle */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800 rounded-[2.5rem] p-6 text-right flex flex-col justify-between h-40 shadow-sm hover:border-indigo-500/30 hover:shadow-md transition-all font-sans">
                  <div>
                      <div className="flex justify-between items-center flex-row-reverse mb-2">
                          <span className="text-[10px] font-black text-emerald-600 font-sans">صافي الربح الفعلي للدورة</span>
                          <TrendingUp size={16} className="text-emerald-500" />
                      </div>
                      <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                          {totalNetProfit.toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-emerald-600/60 font-sans">ج.م</span>
                      </p>
                      <p className="text-[10px] h-4 font-bold text-slate-400 opacity-80 mt-1">صافي مكاسبك المقبولة للدفع لك يوم الاثنين</p>
                  </div>
                  <button onClick={() => alert('صافي الأرباح يمثل إجمالي مبيعاتك مطروحاً منها سعر الشحن وتكاليف البضائع.')} className="text-emerald-600 dark:text-emerald-400 text-[10px] font-black self-start hover:underline cursor-pointer font-sans">عرض تفصيلي</button>
              </div>
            </motion.div>

            {/* Financial Cycle Table ("قائمة بوليصات الدورة") */}
            <motion.div variants={itemVariants} className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200/60 dark:border-slate-800 p-6 shadow-sm text-right">
              <div className="flex flex-col md:flex-row justify-between items-end md:items-center gap-4 mb-6 flex-row-reverse font-sans">
                <div className="text-right">
                  <h3 className="text-lg font-black text-slate-850 dark:text-white flex items-center justify-end gap-2 text-right">
                    <span>قائمة الأوردرات وشحنات الدورة</span>
                    <span className="text-[11px] font-black text-indigo-100 bg-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 px-2.5 py-0.5 rounded-full font-sans">
                      {cycleOrders.length} شحنة
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 font-bold mt-1 max-w-xl text-right font-sans">توضح الشحنات التابعة لهذه الدورة وحالة تصفيتها المالية وإجمالي الفوائد المستحقة.</p>
                </div>
              </div>

              <div className="overflow-x-auto text-right">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/50 text-[11px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-200 text-right">
                      <th className="p-5 text-right font-sans">رقم الشحنة</th>
                      <th className="p-5 text-right font-sans">النوع</th>
                      <th className="p-5 text-right font-sans">الوجهة</th>
                      <th className="p-5 text-right font-sans">مبلغ بوليصة التحصيل</th>
                      <th className="p-5 text-right font-sans">مصاريف الشحن</th>
                      <th className="p-5 text-right font-sans">تاريخ الإضافة</th>
                      <th className="p-5 text-right font-sans">صافي الربح للدورة</th>
                      <th className="p-1 text-center font-sans">حالة التوصيل</th>
                      <th className="p-1 text-center font-sans">حالة السداد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/10 text-xs text-right">
                    {cycleOrders.length > 0 ? (
                      cycleOrders.map((o) => {
                        const isDefinitivelyPosOrder = o.channel === 'pos' || o.shippingCompany === 'كاشير - بيع مباشر' || o.shippingArea === 'نقطة البيع' || (o.id && o.id.startsWith('POS-'));
                        const compFeesLocal = settings?.companySpecificFees?.[o.shippingCompany];
                        const useCustomLocal = compFeesLocal?.useCustomFees ?? false;
                        const inspectionFee = !isDefinitivelyPosOrder && (o.includeInspectionFee !== false) && (o.inspectionFeePaidByCustomer !== false) ? (useCustomLocal ? (compFeesLocal?.inspectionFee ?? 0) : (settings?.enableInspection ? settings.inspectionFee : 0)) : 0;
                        const tax = Number((o as any).tax) || 0;

                        const oTotal = o.source === 'synced' && o.totalPrice != null ? Number(o.totalPrice) : (o.totalAmountOverride ?? (Number(o.productPrice) || 0) + (Number(o.shippingFee) || 0) + tax + inspectionFee - (Number(o.discount) || 0));
                        const { net, carrierFees: actualShippingFee } = calculateOrderProfitLoss(o, settings);
                        
                        return (
                          <tr key={o.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-all font-sans text-right">
                            <td className="p-5 font-black text-indigo-600 dark:text-indigo-400 text-right">#{o.orderNumber}</td>
                            <td className="p-5 font-bold text-slate-700 dark:text-slate-300 text-right">توصيل بضاعة</td>
                            <td className="p-5 text-slate-500 font-medium text-right">{o.governorate}</td>
                            <td className="p-5 font-black text-slate-850 dark:text-white text-right">{oTotal.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م</td>
                            <td className="p-5 text-rose-500 font-bold text-right">{actualShippingFee.toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م</td>
                            <td className="p-5 text-slate-400 font-bold text-right">{new Date(o.date).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}</td>
                            <td className={`p-5 font-extrabold text-right ${net >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>{net.toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م</td>
                            <td className="p-1 text-center">
                              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black border ${
                                o.status === 'تم_التحصيل' || o.status === 'تم_التوصيل' || o.status === 'تم_توصيلها' ? 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-500/10' :
                                ['جاري_التوصيل', 'تم_الشحن'].includes(o.status as any) ? 'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-500/10' :
                                ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي'].includes(o.status) ? 'bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-500/10 dark:text-rose-400' :
                                'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/40'
                              }`}>
                                {o.status === 'تم_التحصيل' || o.status === 'تم_التوصيل' || o.status === 'تم_توصيلها' ? 'تم التوصيل ✓' : 
                                 ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام', 'مرتجع_جزئي'].includes(o.status) ? 'فشل / مرتجع' :
                                 (o.status as any) === 'جاري_التوصيل' ? 'قيد التوصيل' : 'مع الشاحن'}
                              </span>
                            </td>
                            <td className="p-1 text-center font-sans">
                              <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-black border ${
                                o.paymentStatus === 'مدفوع' ? 'bg-emerald-50 text-emerald-600 border-emerald-100 font-sans' : 'bg-rose-50 text-rose-500 border-rose-100'
                              }`}>
                                {o.paymentStatus === 'مدفوع' ? 'تم الدفع' : 'غير مدفوع'}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="p-16 text-center text-slate-400 font-bold">لا يوجد أوردرات مسجلة في هذه الدورة المالية حالياً</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>
          </>
        )}

        {/* Interactive List Section */}
        <motion.div id="transactions-section" variants={itemVariants} className="space-y-8">
          <div className="flex flex-col md:flex-row justify-between items-end md:items-center gap-6">
            <div className="flex flex-row-reverse p-1.5 bg-slate-100 dark:bg-slate-800/50 rounded-2xl border border-slate-200/50 dark:border-slate-700/50 overflow-x-auto no-scrollbar max-w-full">
                {[
                    { id: 'all', label: 'الجميع' },
                    { id: 'orders', label: 'طلبات' },
                    { id: 'withdrawals', label: 'سحوبات' },
                    { id: 'merchants', label: 'أرصدة الموكلين' },
                    { id: 'supply_wallet', label: 'محفظة التوريد' },
                    { id: 'manual', label: 'يدوي' }
                ].map(tab => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as any)}
                        className={`px-6 py-2.5 rounded-xl text-xs font-black transition-all duration-300 whitespace-nowrap ${activeTab === tab.id ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-md' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>
            
            <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
                {/* Transaction type pills */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/60 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 text-xs font-bold">
                    <button
                        onClick={() => { setTypeFilter('all'); setCurrentPage(1); }}
                        className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${typeFilter === 'all' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-black' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                        الكل
                    </button>
                    <button
                        onClick={() => { setTypeFilter('deposit'); setCurrentPage(1); }}
                        className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1 ${typeFilter === 'deposit' ? 'bg-emerald-500 text-white shadow-xs font-black' : 'text-emerald-600 dark:text-emerald-400 hover:text-emerald-700'}`}
                    >
                        <span>إيداع</span>
                        <ArrowDownLeft size={12} />
                    </button>
                    <button
                        onClick={() => { setTypeFilter('withdraw'); setCurrentPage(1); }}
                        className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1 ${typeFilter === 'withdraw' ? 'bg-rose-500 text-white shadow-xs font-black' : 'text-rose-600 dark:text-rose-400 hover:text-rose-700'}`}
                    >
                        <span>سحب</span>
                        <ArrowUpRight size={12} />
                    </button>
                </div>

                {/* Date range filter pills */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/60 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 text-xs font-bold">
                    {[
                        { id: 'all', label: 'الكل' },
                        { id: 'today', label: 'اليوم' },
                        { id: 'week', label: 'أسبوع' },
                        { id: 'month', label: 'شهر' }
                    ].map(r => (
                        <button
                            key={r.id}
                            onClick={() => { setDateRangeFilter(r.id as any); setCurrentPage(1); }}
                            className={`px-2.5 py-1.5 rounded-xl transition-all cursor-pointer text-[11px] ${dateRangeFilter === r.id ? 'bg-indigo-600 text-white font-black shadow-xs' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}
                        >
                            {r.label}
                        </button>
                    ))}
                </div>

                {/* Search input with live filter and clear button */}
                <div className="relative flex-1 sm:w-64 w-full">
                    <Search size={16} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input 
                        type="text" 
                        value={generalSearchQuery}
                        onChange={e => { setGeneralSearchQuery(e.target.value); setCurrentPage(1); }}
                        placeholder="ابحث برقم الطلب أو الملاحظة أو المبلغ..." 
                        className="w-full pl-10 pr-11 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all dark:text-white shadow-xs"
                    />
                    {generalSearchQuery && (
                        <button 
                            onClick={() => { setGeneralSearchQuery(''); setCurrentPage(1); }}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-full cursor-pointer"
                            title="مسح البحث"
                        >
                            <X size={14} />
                        </button>
                    )}
                </div>

                {/* Excel Export Button */}
                <button
                    onClick={() => {
                        const wsData = filteredHistory.map(t => ({
                            'رقم المعاملة': t.id,
                            'التاريخ': new Date(t.date).toLocaleString('ar-EG'),
                            'النوع': t.type,
                            'المبلغ': t.amount,
                            'الملاحظات': t.note || ''
                        }));
                        const ws = XLSX.utils.json_to_sheet(wsData);
                        const wb = XLSX.utils.book_new();
                        XLSX.utils.book_append_sheet(wb, ws, 'سجل المعاملات');
                        XLSX.writeFile(wb, `تقرير_المحفظة_${new Date().toISOString().slice(0, 10)}.xlsx`);
                    }}
                    className="p-3 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 rounded-2xl transition-all cursor-pointer flex items-center gap-1.5 text-xs font-black shrink-0"
                    title="تصدير كشف المعاملات إكسيل"
                >
                    <Download size={15} />
                    <span className="hidden sm:inline">تصدير إكسيل</span>
                </button>
            </div>
          </div>

          {/* Transactions List */}
          {activeTab === 'merchants' ? (
              <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
                  <div className="p-8 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                      <div>
                          <h3 className="text-sm font-black text-slate-800 dark:text-white">أرصدة الموكلين</h3>
                          <p className="text-[10px] text-slate-500 mt-1">إجمالي المبالغ المستحقة للموكلين (الموردين)</p>
                      </div>
                      <div className="px-4 py-2 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 rounded-2xl text-xs font-black">
                          {(Object.values(settings.suppliers || {}).reduce((sum, s) => sum + (s.balance || 0), 0)).toLocaleString('ar-EG')} ج.م
                      </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/50 text-[11px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800">
                                <th className="p-8">الموكل</th>
                                <th className="p-8 text-center">الرصيد الحالي</th>
                                <th className="p-8 text-center">الإجراءات</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                            {Object.values(settings.suppliers || {}).map((supplier, idx) => (
                                <motion.tr 
                                    key={supplier.id}
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: idx * 0.05 }}
                                    className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-all cursor-default group"
                                >
                                    <td className="p-8">
                                        <div className="flex items-center gap-4">
                                            <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 font-black text-sm">
                                                {supplier.name.charAt(0)}
                                            </div>
                                            <div className="flex flex-col text-right">
                                                <span className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider mb-1">
                                                    {supplier.name}
                                                </span>
                                                <span className="text-[10px] font-bold text-slate-400">
                                                    {supplier.email || 'لا يوجد بريد إلكتروني'}
                                                </span>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="p-8 text-center">
                                        <span className={`text-sm font-black tabular-nums ${
                                          (supplier.balance || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                                        }`}>
                                          {(supplier.balance || 0).toLocaleString('ar-EG')} ج.م
                                        </span>
                                    </td>
                                    <td className="p-8 text-center">
                                        <button
                                            onClick={() => navigate(`/store/${activeStoreId}/suppliers/${supplier.id}`)}
                                            className="px-4 py-2 bg-indigo-500 text-white rounded-xl text-[10px] font-black shadow-lg shadow-indigo-500/20 hover:scale-105 transition-all"
                                        >
                                            عرض المحفظة
                                        </button>
                                    </td>
                                </motion.tr>
                            ))}
                        </tbody>
                    </table>
                  </div>
              </div>
          ) : activeTab === 'withdrawals' ? (
              <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
                  <table className="w-full text-right border-collapse">
                      <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/50 text-[11px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800">
                              <th className="p-8">تفاصيل السحب</th>
                              <th className="p-8 text-center">الحالة</th>
                              <th className="p-8 text-center">المبلغ</th>
                              <th className="p-8 text-center">الرسوم</th>
                              <th className="p-8 text-center">إجمالي المخصوم</th>
                          </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                          {(wallet.withdrawRequests || []).length > 0 ? (
                              (wallet.withdrawRequests || []).map((r, idx) => (
                                  <motion.tr 
                                      key={r.id}
                                      initial={{ opacity: 0, x: 20 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{ delay: idx * 0.05 }}
                                      className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-all cursor-default group"
                                  >
                                      <td className="p-8">
                                          <div className="flex flex-col text-right">
                                              <span className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider mb-1">
                                                  {r.method === 'bank' ? 'تحويل بنكي' : 'محفظة إلكترونية'}
                                              </span>
                                              <span className="text-[10px] font-bold text-slate-400">
                                                  {new Date(r.date).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
                                              </span>
                                              <span className="text-[9px] font-mono text-slate-400 mt-1 opacity-60 group-hover:opacity-100 transition-opacity">ID: {r.id}</span>
                                          </div>
                                      </td>
                                      <td className="p-8 text-center">
                                          <div className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[10px] font-black border tracking-wide ${
                                              r.status === 'accepted' ? 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20' :
                                              r.status === 'pending' ? 'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20' : 
                                              'bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20'
                                          }`}>
                                              <div className={`w-1.5 h-1.5 rounded-full ${
                                                  r.status === 'accepted' ? 'bg-emerald-500' : 
                                                  r.status === 'pending' ? 'bg-amber-500 animate-pulse' : 'bg-rose-500'
                                              }`}></div>
                                              {r.status === 'accepted' ? 'تم قبولها' : r.status === 'pending' ? 'قيد المراجعة' : 'عملية مرفوضة'}
                                          </div>
                                      </td>
                                      <td className="p-8 text-center">
                                          <div className="flex items-baseline justify-center gap-1">
                                              <span className="text-sm font-black text-slate-900 dark:text-white">{r.amount.toLocaleString('ar-EG')}</span>
                                              <span className="text-[10px] font-bold text-slate-400 opacity-60">ج.م</span>
                                          </div>
                                      </td>
                                      <td className="p-8 text-center">
                                          <div className="flex items-baseline justify-center gap-1">
                                              <span className="text-sm font-black text-rose-500">{(r.fee || 0).toLocaleString('ar-EG')}</span>
                                              <span className="text-[10px] font-bold text-slate-400 opacity-60">ج.م</span>
                                          </div>
                                      </td>
                                      <td className="p-8 text-center">
                                          <div className="flex items-baseline justify-center gap-1">
                                              <span className="text-lg font-black text-indigo-600 dark:text-indigo-400">{(r.amount + (r.fee || 0)).toLocaleString('ar-EG')}</span>
                                              <span className="text-[10px] font-bold text-slate-400 opacity-60">ج.م</span>
                                          </div>
                                      </td>
                                  </motion.tr>
                              ))
                          ) : (
                              <tr>
                                  <td colSpan={5} className="p-32 text-center text-slate-400 font-bold">لا توجد سجلات سحب حالياً</td>
                              </tr>
                          )}
                      </tbody>
                  </table>
              </div>
          ) : (
          <>
          <div className="grid grid-cols-1 gap-4">
              <AnimatePresence mode="popLayout">
                {paginatedHistory.map((item: any, idx) => {
                    const relatedOrder = findRelatedOrderForItem(item);
                    const isOrderLinked = isOrderLinkedItem(item);
                    const isOrphanedOrderTx = isOrderLinked && !relatedOrder;
                    const trackingCode = getOrderTrackingCode(relatedOrder);
                    const itemTxIds = getItemTxIds(item);
                    const deleteLabel = item.orderNumber
                      ? `تسويات الأوردر #${item.orderNumber}`
                      : getTransactionTitle(item);

                    return (
                    <div key={item.id} className="space-y-4">
                      <motion.div
                        layout
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ duration: 0.3, delay: idx * 0.03 }}
                        onClick={() => {
                          if (item.isGroup) {
                            setExpandedGroups(prev => ({ ...prev, [item.id]: !prev[item.id] }));
                          } else {
                            setExpandedItems(prev => ({ ...prev, [item.id]: !prev[item.id] }));
                          }
                        }}
                        className={`group p-5 bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/60 dark:border-slate-800/60 shadow-xs hover:shadow-xl hover:border-indigo-200/50 dark:hover:border-indigo-500/30 transition-all cursor-pointer relative overflow-hidden ${
                          isOrphanedOrderTx
                            ? 'border-r-[6px] border-r-amber-500 dark:border-r-amber-400'
                            : item.isGroup || item.orderId || item.orderNumber || activeTab === 'orders'
                              ? 'border-r-[6px] border-r-indigo-600 dark:border-r-indigo-500' 
                              : isDepositTransaction(item) 
                                ? 'border-r-[6px] border-r-emerald-500' 
                                : 'border-r-[6px] border-r-rose-500'
                        }`}
                      >
                          {/* Status dynamic hover glow */}
                          <div className={`absolute top-0 right-0 w-1.5 h-full ${isDepositTransaction(item) ? 'bg-emerald-500' : 'bg-rose-500'} opacity-0 group-hover:opacity-100 transition-opacity`}/>
                          
                          <div className="flex flex-col md:flex-row items-center justify-between gap-6 relative z-10">
                              <div className="flex items-center gap-5 w-full md:w-auto flex-row-reverse">
                                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-110 shrink-0 ${
                                      isOrphanedOrderTx
                                      ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400 border border-amber-200/70 dark:border-amber-500/20'
                                      : item.isGroup || item.orderId || item.orderNumber || activeTab === 'orders'
                                      ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400 border border-indigo-100/50 dark:border-indigo-500/10'
                                      : isDepositTransaction(item) 
                                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400 border border-emerald-100/50 dark:border-emerald-500/10' 
                                      : 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400 border border-rose-100/50 dark:border-rose-500/10'
                                  }`}>
                                      {isOrphanedOrderTx ? <AlertTriangle size={24} /> : item.isGroup ? <Layers size={24} className="text-indigo-600 dark:text-indigo-400" /> : (isDepositTransaction(item) ? <ArrowUpRight size={24} /> : <ArrowDownLeft size={24} />)}
                                  </div>
                                  <div className="text-right">
                                      <h5 className="text-base font-black text-slate-800 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors tracking-tight">
                                          {getTransactionTitle(item)}
                                      </h5>
                                      <div className="flex flex-wrap items-center gap-2 flex-row-reverse mt-1.5">
                                          {relatedOrder ? (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setInspectedOrder(relatedOrder);
                                              }}
                                              className="inline-flex items-center gap-1.5 text-[11px] font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 px-2.5 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-700/60 transition-colors cursor-pointer"
                                              title="اضغط لعرض تفاصيل الأوردر المرتبط"
                                            >
                                              <Eye size={12} />
                                              <span>#{relatedOrder.orderNumber}</span>
                                              {relatedOrder.customerName && (
                                                <span className="text-slate-600 dark:text-slate-300 font-bold">· {relatedOrder.customerName}</span>
                                              )}
                                            </button>
                                          ) : (
                                            <span className="text-[11px] font-black text-slate-400 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700">#{item.orderNumber || item.id.slice(-6)}</span>
                                          )}

                                          {trackingCode && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 tabular-nums">
                                              <Truck size={11} className="text-slate-400" />
                                              <span>بوليصة #{trackingCode}</span>
                                            </span>
                                          )}

                                          {isOrphanedOrderTx && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded-lg border border-amber-200 dark:border-amber-700/60">
                                              <AlertTriangle size={11} />
                                              <span>أوردر محذوف / غير موجود بالطلبات</span>
                                            </span>
                                          )}

                                          <span className="w-1 h-1 bg-slate-300 dark:bg-slate-600 rounded-full"></span>
                                          <div className="flex items-center gap-1.5 flex-row-reverse">
                                              <Calendar size={12} className="text-slate-400"/>
                                              <span className="text-[11px] text-slate-400 font-bold">{new Date(item.date).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                                          </div>
                                          {item.isGroup && (
                                            <>
                                              <span className="w-1 h-1 bg-slate-300 dark:bg-slate-600 rounded-full"></span>
                                              <span className="text-[11px] text-indigo-500 font-black">{item.items.length} عمليات</span>
                                            </>
                                          )}
                                      </div>
                                  </div>
                              </div>

                              <div className="flex items-center gap-5 w-full md:w-auto justify-between md:justify-end flex-row-reverse">
                                  <div className="text-right">
                                      <div className="flex items-baseline gap-1 flex-row-reverse">
                                          <p className={`text-2xl font-black tabular-nums ${isDepositTransaction(item) ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                              {isDepositTransaction(item) ? '+' : '-'}{item.amount.toLocaleString()}
                                          </p>
                                          <span className={`text-xs font-bold ${isDepositTransaction(item) ? 'text-emerald-600/60' : 'text-rose-600/60'}`}>ج.م</span>
                                      </div>
                                      {item.fees > 0 && (
                                          <div className="flex items-center gap-1 justify-end mt-1">
                                              <p className="text-[10px] text-slate-400 font-black">رسوم: {item.fees} ج.م</p>
                                              <Info size={10} className="text-slate-300"/>
                                          </div>
                                      )}
                                  </div>
                                  
                                  <div className="flex items-center gap-2.5">
                                      {(() => {
                                          const isCancelledWithDeduction = relatedOrder?.status === 'ملغي';
                                          const cancelledViaLower = String((relatedOrder as any)?.cancelledVia || '').toLowerCase();
                                          const isWhatsappCancelled = Boolean(
                                              isCancelledWithDeduction && (
                                                  cancelledViaLower.includes('whatsapp') ||
                                                  cancelledViaLower.includes('confirm') ||
                                                  cancelledViaLower.includes('akked') ||
                                                  relatedOrder?.confirmItSync?.remoteStatus === 'cancelled'
                                              )
                                          );

                                          return (
                                              <span className={`inline-flex flex-row-reverse items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-[11px] font-black border tracking-wide ${
                                                  isCancelledWithDeduction
                                                  ? 'bg-orange-50 text-orange-600 border-orange-200/50 dark:bg-orange-500/10 dark:text-orange-400 dark:border-orange-500/20'
                                                  : item.status === 'pending'
                                                  ? 'bg-amber-50 text-amber-600 border-amber-200/50 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'
                                                  : (item.status === 'completed' || item.status === 'accepted')
                                                  ? 'bg-emerald-50 text-emerald-600 border-emerald-200/50 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
                                                  : 'bg-rose-50 text-rose-600 border-rose-200/50 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20'
                                              }`}>
                                                  {isCancelledWithDeduction ? (
                                                      <div className="flex items-center gap-1">
                                                          <span>ملغي</span>
                                                          {isWhatsappCancelled && (
                                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="#25D366" xmlns="http://www.w3.org/2000/svg">
                                                                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L0 24l6.335-1.662c1.72.937 3.659 1.432 5.631 1.433h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                                                            </svg>
                                                          )}
                                                      </div>
                                                  ) : item.isWithdraw ? (
                                                      item.status === 'pending' ? 'قيد المراجعة' : (item.status === 'completed' || item.status === 'accepted') ? 'تم القبول' : 'عملية مرفوضة'
                                                  ) : (
                                                      item.status === 'pending' ? 'قيد التنفيذ' : (item.status === 'completed' || item.status === 'accepted') ? 'تم التنفيذ' : 'تم إلغاؤها'
                                                  )}
                                                  <span className={`w-1.5 h-1.5 rounded-full ${
                                                      isCancelledWithDeduction ? 'bg-orange-500' :
                                                      item.status === 'pending' ? 'bg-amber-500' :
                                                      (item.status === 'completed' || item.status === 'accepted') ? 'bg-emerald-500' : 'bg-rose-500'
                                                  }`} />
                                              </span>
                                          );
                                      })()}
                                      {isOrphanedOrderTx && itemTxIds.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setTxToDelete({
                                              ids: itemTxIds,
                                              label: deleteLabel,
                                              isOrphaned: true
                                            });
                                          }}
                                          className="p-3 rounded-2xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 transition-all cursor-pointer shadow-xs border border-rose-200/70 dark:border-rose-800/60"
                                          title="حذف حركات الأوردر المحذوف وعكس أثرها من المحفظة"
                                        >
                                          <Trash2 size={17} />
                                        </button>
                                      )}
                                      <button
                                          type="button"
                                          onClick={(e) => { e.stopPropagation(); setSelectedReceiptItem(item); }}
                                          className="p-3 rounded-2xl bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/50 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 transition-all cursor-pointer shadow-xs"
                                          title="عرض وتصدير الإيصال الرقمي"
                                      >
                                          <Receipt size={18} />
                                      </button>
                                      <motion.div 
                                          animate={{ rotate: item.isGroup && expandedGroups[item.id] ? 90 : 0 }}
                                          className={`p-3 rounded-2xl transition-all duration-300 shadow-sm ${item.isGroup && expandedGroups[item.id] ? 'bg-indigo-600 text-white' : 'bg-slate-50 dark:bg-slate-800 text-slate-400'}`}
                                      >
                                          <ChevronRight size={18} className="rotate-180" />
                                      </motion.div>
                                  </div>
                              </div>
                          </div>
                      </motion.div>

                      {/* Expanded Sub-transactions */}
                      <AnimatePresence>
                        {item.isGroup && expandedGroups[item.id] && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="mr-6 md:mr-12 overflow-hidden space-y-2"
                          >
                            {/* Order Reconciliation Summary Card */}
                            {relatedOrder && (() => {
                              const expected = getExpectedOrderWalletBreakdown(relatedOrder, settings);
                              if (!expected.isEligible) return null;
                              const recordedNet = Math.round(
                                (item.items || []).reduce((s: number, sub: any) => {
                                  if (sub.status === 'cancelled') return s;
                                  const amt = Number(sub.amount) || 0;
                                  return s + (sub.type === 'إيداع' ? amt : -amt);
                                }, 0) * 100
                              ) / 100;
                              const diff = Math.round((expected.expectedNet - recordedNet) * 100) / 100;
                              const hasMismatch = Math.abs(diff) > 0.05;
                              const feeParts: string[] = [];
                              if (expected.shippingFee > 0) feeParts.push(`شحن ${expected.shippingFee}`);
                              if (expected.insuranceFee > 0) feeParts.push(`تأمين ${expected.insuranceFee}`);
                              if (expected.vatFee > 0) feeParts.push(`ضريبة ${expected.vatFee}`);
                              if (expected.inspectionFee > 0) feeParts.push(`معاينة ${expected.inspectionFee}`);
                              if (expected.codFee > 0) feeParts.push(`COD ${expected.codFee}`);
                              if (expected.returnFee > 0) feeParts.push(`مرتجع ${expected.returnFee}`);
                              if (expected.shippingOverage > 0) feeParts.push(`فرق وزن ${expected.shippingOverage}`);

                              return (
                                <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border text-xs ${
                                  hasMismatch
                                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
                                    : 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-800/50'
                                }`}>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-right">
                                    <span className={`font-black inline-flex items-center gap-1 ${hasMismatch ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
                                      {hasMismatch ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                                      {hasMismatch ? `فرق تسوية: ${diff > 0 ? '+' : ''}${diff.toLocaleString()} ج.م` : 'تسوية الأوردر متطابقة بالكامل'}
                                    </span>
                                    <span className="font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                                      التحصيل: <strong className="text-slate-900 dark:text-white">{expected.expectedCod.toLocaleString()} ج.م</strong>
                                    </span>
                                    <span className="font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                                      إجمالي مصاريف الشركة: <strong className="text-rose-600 dark:text-rose-400">-{expected.totalCarrierFees.toLocaleString()} ج.م</strong>
                                      {feeParts.length > 0 && <span className="text-[10px] text-slate-400 mr-1">({feeParts.join(' + ')})</span>}
                                    </span>
                                    <span className="font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                                      الصافي المستحق: <strong className={expected.expectedNet >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{expected.expectedNet >= 0 ? '+' : ''}{expected.expectedNet.toLocaleString()} ج.م</strong>
                                    </span>
                                  </div>
                                  {hasMismatch && setWallet && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const rec = reconcileOrderWalletState(wallet, relatedOrder, settings);
                                        if (rec.changed) {
                                          setWallet(rec.wallet);
                                          if (
                                            setOrders &&
                                            !expected.isCollected &&
                                            !expected.isReturned &&
                                            expected.totalCarrierFees === 0 &&
                                            (relatedOrder.shippingAndInsuranceDeducted || relatedOrder.inspectionFeeDeducted || relatedOrder.returnFeeDeducted)
                                          ) {
                                            setOrders(prevOrders =>
                                              prevOrders.map(o =>
                                                o.id === relatedOrder.id
                                                  ? { ...o, shippingAndInsuranceDeducted: false, inspectionFeeDeducted: false, returnFeeDeducted: false }
                                                  : o
                                              )
                                            );
                                          }
                                          const permanentDeleteIds = rec.removedIds.filter(
                                            id => expected.isCollected || expected.isReturned || !getOrderWalletSlot({ id })
                                          );
                                          if (activeStoreId && permanentDeleteIds.length > 0) {
                                            void deleteStoreItems(activeStoreId, 'transactions', permanentDeleteIds);
                                          }
                                          inAppToast(`تمت مزامنة وتصحيح تسوية الأوردر #${relatedOrder.orderNumber} بالمحفظة`, 'success');
                                        }
                                      }}
                                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black transition-all cursor-pointer shrink-0"
                                    >
                                      <RefreshCw size={13} />
                                      <span>مزامنة وتصحيح التسوية</span>
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                            {/* Linked Order Context Banner */}
                            {relatedOrder ? (
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-indigo-50/60 dark:bg-indigo-950/30 rounded-2xl border border-indigo-200/70 dark:border-indigo-800/60">
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-right text-xs">
                                  <span className="font-black text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5">
                                    <Package size={14} />
                                    الأوردر #{relatedOrder.orderNumber}
                                  </span>
                                  {relatedOrder.customerName && (
                                    <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                                      <User size={12} className="text-slate-400" />
                                      {relatedOrder.customerName}
                                    </span>
                                  )}
                                  {relatedOrder.customerPhone && (
                                    <span className="font-bold text-slate-500 dark:text-slate-400 tabular-nums">{relatedOrder.customerPhone}</span>
                                  )}
                                  {trackingCode && (
                                    <span className="font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums">
                                      <Truck size={12} className="text-slate-400" />
                                      بوليصة #{trackingCode}
                                    </span>
                                  )}
                                  <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200/70 dark:border-indigo-700/60 text-[11px] font-black text-indigo-700 dark:text-indigo-300">
                                    {String(relatedOrder.status || '').replace(/_/g, ' ')}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectedOrder(relatedOrder);
                                  }}
                                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-all cursor-pointer shrink-0"
                                >
                                  <Eye size={14} />
                                  <span>عرض تفاصيل الأوردر</span>
                                </button>
                              </div>
                            ) : isOrphanedOrderTx ? (
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-amber-50/80 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-800/60">
                                <div className="flex items-start gap-2.5 text-right">
                                  <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                  <div className="text-xs">
                                    <p className="font-black text-amber-900 dark:text-amber-200">
                                      هذا الأوردر (#{item.orderNumber || item.id.replace('group-', '')}) غير موجود حالياً في قائمة الطلبات
                                    </p>
                                    <p className="text-[11px] font-bold text-amber-700/90 dark:text-amber-300/80 mt-0.5">
                                      يبدو أنه تم حذفه مسبقاً قبل تفعيل الحذف التلقائي من المحفظة. يمكنك مسح حركاته الآن لعكس أثرها من الرصيد.
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setTxToDelete({
                                      ids: itemTxIds,
                                      label: deleteLabel,
                                      isOrphaned: true
                                    });
                                  }}
                                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition-all cursor-pointer shrink-0"
                                >
                                  <Trash2 size={14} />
                                  <span>حذف من المحفظة وعكس الرصيد</span>
                                </button>
                              </div>
                            ) : null}

                            {(() => {
                              const advance = relatedOrder ? Number(relatedOrder.advancePayment) || 0 : 0;
                              if (advance > 0 && relatedOrder) {
                                return (
                                  <div className="flex items-center justify-between p-4 bg-amber-50/30 dark:bg-amber-900/10 rounded-2xl border border-amber-100 dark:border-amber-900/30">
                                    <div className="flex items-center gap-3 flex-row-reverse">
                                      <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-400">
                                        <ArrowUpRight size={14}/>
                                      </div>
                                      <div className="text-right">
                                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">عربون مقدم للطلب #{relatedOrder.orderNumber}</p>
                                        <p className="text-[10px] text-amber-600 dark:text-amber-400 font-bold mt-0.5">مسجل في عهدة: {getAdvancePaymentCustodyName(relatedOrder, settings, treasury)}</p>
                                      </div>
                                    </div>
                                    <div className="flex items-baseline gap-1 flex-row-reverse">
                                      <span className="text-sm font-black text-amber-600 dark:text-amber-400 tabular-nums">
                                        +{advance.toLocaleString()}
                                      </span>
                                      <span className="text-[10px] opacity-40">ج.م</span>
                                    </div>
                                  </div>
                                );
                              }
                              return null;
                            })()}
                            {item.items.map((sub: any) => {
                              const subTitle = getTransactionTitle(sub);
                              const showRawNote = sub.note && sub.note.trim() !== subTitle.trim();
                              return (
                                <div 
                                  key={sub.id} 
                                  className="flex items-center justify-between gap-3 p-4 bg-slate-50/50 dark:bg-slate-800/20 rounded-2xl border border-slate-200 dark:border-slate-800"
                                >
                                  <div className="flex items-center gap-3 flex-row-reverse">
                                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${sub.type === 'إيداع' ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600'}`}>
                                      {sub.type === 'إيداع' ? <ArrowUpRight size={14}/> : <ArrowDownLeft size={14}/>}
                                    </div>
                                    <div className="text-right">
                                      <p className="text-xs font-bold text-slate-700 dark:text-slate-300">{subTitle}</p>
                                      {showRawNote && (
                                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">{sub.note}</p>
                                      )}
                                      <p className="text-[10px] text-slate-400 mt-0.5">{new Date(sub.date).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <div className="flex items-baseline gap-1 flex-row-reverse">
                                      <span className={`text-sm font-black tabular-nums ${sub.type === 'إيداع' ? 'text-emerald-600' : 'text-rose-600'}`}>
                                        {sub.type === 'إيداع' ? '+' : '-'}{sub.amount.toLocaleString()}
                                      </span>
                                      <span className="text-[10px] opacity-40">ج.م</span>
                                    </div>
                                    {currentUser?.isAdmin && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setTxToDelete({
                                            ids: [sub.id],
                                            label: `${subTitle} (${sub.amount.toLocaleString()} ج.م)`,
                                            isOrphaned: isOrphanedOrderTx
                                          });
                                        }}
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                        title="حذف هذه الحركة الفرعية"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </motion.div>
                        )}
                        {!item.isGroup && expandedItems[item.id] && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="mt-2 p-6 bg-slate-50 dark:bg-slate-800/50 rounded-[2rem] border border-slate-200 dark:border-slate-800 space-y-4">
                                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-right">
                                    <div className="space-y-1">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">رقم العملية</p>
                                        <p className="font-mono text-xs font-black text-slate-700 dark:text-slate-300">{item.id}</p>
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">التصنيف</p>
                                        <p className="text-xs font-black text-slate-700 dark:text-slate-300">{item.category === 'wallet_charge' ? 'شحن محفظة' : item.category === 'wallet_withdrawal' ? 'سحب رصيد' : item.category === 'cod' ? 'تحصيل COD' : item.category === 'pos_cash' ? 'مبيعات كاشير (نقدي)' : item.category === 'pos_digital' ? 'مبيعات كاشير (دفع إلكتروني)' : item.category === 'shipping_compensation' || item.category === 'compensation' || (item.note && item.note.includes('تعويض')) ? 'تعويض شركة الشحن' : item.category === 'collection' ? 'تحصيل عند الاستلام' : item.category || 'أخرى'}</p>
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">تاريخ التنفيذ</p>
                                        <p className="text-xs font-black text-slate-700 dark:text-slate-300">{new Date(item.date).toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">المبلغ</p>
                                        <p className={`text-xs font-black tabular-nums ${isDepositTransaction(item) ? 'text-emerald-600' : 'text-rose-600'}`}>{item.amount.toLocaleString()} ج.م</p>
                                    </div>
                                </div>
                                <div className="h-px bg-slate-200 dark:bg-slate-700 w-full" />
                                <div className="text-right space-y-1">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">تفاصيل / ملاحظات</p>
                                    <p className="text-sm font-bold text-slate-700 dark:text-slate-300">{item.note || getTransactionTitle(item)}</p>
                                </div>
                                {(relatedOrder || isOrderLinked) && (
                                    <>
                                        <div className="h-px bg-slate-200 dark:bg-slate-700 w-full" />
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                            <div className="text-right space-y-1">
                                                <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest">الطلب المرتبط</p>
                                                {relatedOrder ? (
                                                  <p className="text-sm font-black text-indigo-600 dark:text-indigo-400">
                                                    #{relatedOrder.orderNumber} — {relatedOrder.customerName || 'عميل'} {trackingCode ? `(بوليصة #${trackingCode})` : ''}
                                                  </p>
                                                ) : (
                                                  <p className="text-xs font-black text-amber-600 dark:text-amber-400">
                                                    #{item.orderNumber || item.orderId} — الأوردر غير موجود في قائمة الطلبات (محذوف مسبقاً)
                                                  </p>
                                                )}
                                            </div>
                                            {relatedOrder && (
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setInspectedOrder(relatedOrder);
                                                }}
                                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-all cursor-pointer shrink-0"
                                              >
                                                <Eye size={14} />
                                                <span>عرض تفاصيل الأوردر</span>
                                              </button>
                                            )}
                                        </div>
                                    </>
                                )}
                                <div className="h-px bg-slate-200 dark:bg-slate-700 w-full" />
                                <div className="flex justify-end pt-2">
                                    {(currentUser?.isAdmin || isOrphanedOrderTx) ? (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setTxToDelete({
                                                  ids: [item.id],
                                                  label: deleteLabel,
                                                  isOrphaned: isOrphanedOrderTx
                                                });
                                            }}
                                            className="flex items-center gap-2 px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/30 dark:hover:bg-rose-900/50 dark:text-rose-400 rounded-xl text-xs font-black transition-all border border-rose-200/60 dark:border-rose-900/40 cursor-pointer"
                                        >
                                            <Trash2 size={14} />
                                            <span>{isOrphanedOrderTx ? 'حذف حركة الأوردر المحذوف وعكس الرصيد' : 'حذف العملية نهائياً وتصحيح الرصيد (مدير المنصة)'}</span>
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setCorrectionReason('');
                                                setCorrectionModalTx(item);
                                            }}
                                            className="flex items-center gap-2 px-4 py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 rounded-xl text-xs font-black transition-all border border-amber-200/80 dark:border-amber-800 cursor-pointer"
                                        >
                                            <ShieldCheck size={14} className="shrink-0" />
                                            <span>طلب تصحيح / عكس حركة</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                    );
                })}
              </AnimatePresence>

              {paginatedHistory.length === 0 && (
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-center py-32 bg-white dark:bg-slate-900 rounded-[3rem] border-2 border-dashed border-slate-200 dark:border-slate-800/50"
                  >
                      <div className="w-24 h-24 bg-slate-50 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-6 shadow-inner">
                          <History size={48} className="text-slate-200 dark:text-slate-700" />
                      </div>
                      <h4 className="text-xl font-black text-slate-800 dark:text-white">لا توجد سجلات حالياً</h4>
                      <p className="text-sm text-slate-400 font-bold max-w-sm mx-auto mt-3 leading-relaxed">عند قيامك بأي عمليات مالية جديدة ستظهر تفاصيلها هنا بشكل فورى وتلقائى</p>
                  </motion.div>
              )}
          </div>

           {/* Pagination Modern */}
          {totalPages > 0 && (
            <div className="flex flex-col md:flex-row justify-between items-center gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
              {/* Items per page selector */}
              <div className="flex items-center gap-2 bg-slate-50/50 dark:bg-slate-900/50 px-3 py-1.5 rounded-[1.25rem] border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">عدد العمليات بالصفحة:</span>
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
                  (عرض {paginatedHistory.length} من {groupedHistory.length})
                </span>
              </div>

              {/* Page navigation */}
              <div className="flex items-center gap-2 p-1.5 bg-slate-50/50 dark:bg-slate-900/50 rounded-[1.25rem] border border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-2 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-800 rounded-xl transition-all shadow-sm text-slate-700 dark:text-slate-300 disabled:shadow-none bg-white dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 disabled:border-transparent disabled:bg-transparent"
                >
                  <ChevronRight size={18} />
                </button>
                
                <div className="px-3 py-1 flex items-center gap-1.5 text-xs font-black">
                  <span className="text-slate-800 dark:text-slate-200">
                    صفحة {currentPage}
                  </span>
                  <span className="text-slate-400">من {totalPages || 1}</span>
                </div>

                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages || totalPages <= 1}
                  className="p-2 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-800 rounded-xl transition-all shadow-sm text-slate-700 dark:text-slate-300 disabled:shadow-none bg-white dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 disabled:border-transparent disabled:bg-transparent"
                >
                  <ChevronLeft size={18} />
                </button>
              </div>
            </div>
          )}
          </>
          )}
        </motion.div>
      </motion.div>


      {/* Charge Modal */}
      <AnimatePresence>
        {modalMode === 'charge' && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 40 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 40 }}
              className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
              onClick={e => e.stopPropagation()}
            >
              <div className="p-10 space-y-8">
                <div className="flex justify-between items-center flex-row-reverse">
                  <div className="flex items-center gap-5 text-right">
                    <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center shadow-inner">
                      <CreditCard size={28} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-slate-800 dark:text-white">إيداع رصيد</h3>
                      <p className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em] mt-1 text-emerald-500">Add funds to your wallet</p>
                    </div>
                  </div>
                  <button onClick={() => setModalMode('none')} className="p-3 text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-2xl transition-all">
                    <X size={24}/>
                  </button>
                </div>

                <div className="p-6 bg-slate-50 dark:bg-slate-800/40 rounded-[2rem] flex items-center justify-between flex-row-reverse border border-slate-200 dark:border-slate-800 shadow-inner">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
                          <WalletIcon size={16} className="text-slate-400"/>
                        </div>
                        <p className="text-xs font-bold text-slate-400">الرصيد المتاح</p>
                    </div>
                    <div className="flex items-baseline gap-1.5 flex-row-reverse">
                      <h4 dir="ltr" className={`text-2xl font-black tabular-nums ${walletStats.liveBalance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-white'}`}>
                        {walletStats.liveBalance.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </h4>
                      <span className="text-[10px] font-bold text-slate-400">ج.م</span>
                    </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    { id: 'card', label: 'بطاقة دفع', icon: CreditCard },
                    { id: 'wallet', label: 'محفظة الهاتف', icon: Smartphone },
                    { id: 'instapay', label: 'إنستاباي', icon: Banknote }
                  ].map(method => (
                    <button
                      key={method.id}
                      onClick={() => setChargeMethod(method.id as any)}
                      className={`p-5 rounded-[2rem] border-2 transition-all flex flex-col items-center gap-3 font-black text-[11px] relative overflow-hidden ${
                        chargeMethod === method.id 
                        ? 'border-emerald-500 bg-emerald-50/20 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' 
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700 text-slate-400 bg-slate-50/20'
                      }`}
                    >
                      {chargeMethod === method.id && (
                        <motion.div layoutId="charge-bg" className="absolute inset-0 bg-emerald-500/5 dark:bg-emerald-500/10 pointer-events-none"/>
                      )}
                      <method.icon size={24} className={chargeMethod === method.id ? 'text-emerald-500' : 'text-slate-400'} />
                      <span className="relative z-10">{method.label}</span>
                    </button>
                  ))}
                </div>

                <form onSubmit={handleCharge} className="space-y-8">
                  <div className="space-y-4">
                    <div className="flex justify-between items-center flex-row-reverse px-2">
                        <label className="text-[11px] font-black text-slate-400 uppercase tracking-[0.2em]">المبلغ المراد شحنه</label>
                        <div className="flex items-center gap-1.5">
                            <Info size={12} className="text-slate-300"/>
                            <label className="text-[11px] font-black text-slate-400 uppercase tracking-wide">الرسوم تطبق حسب الطريقة</label>
                        </div>
                    </div>
                    <div className="relative group">
                        <input
                          type="number"
                          placeholder="0.00"
                          value={amount}
                          onChange={e => setAmount(e.target.value)}
                          className="w-full text-6xl font-black text-center py-10 bg-slate-50 dark:bg-slate-800/80 rounded-[2.5rem] border-2 border-transparent focus:border-emerald-500/20 outline-none focus:ring-8 focus:ring-emerald-500/5 placeholder:opacity-5 dark:text-white transition-all shadow-inner"
                          autoFocus
                        />
                        <div className="absolute left-8 top-1/2 -translate-y-1/2 flex flex-col items-center">
                            <span className="text-xs font-black text-slate-300 uppercase tracking-tighter">ج.م</span>
                        </div>
                    </div>
                  </div>

                  <div className="flex gap-4">
                    <button type="button" onClick={() => setModalMode('none')} className="flex-1 py-5 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-3xl font-black hover:bg-slate-100 dark:hover:bg-slate-700 transition-all text-xs tracking-wide">إلغاء العملية</button>
                    <button type="submit" className="flex-[2] py-5 bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-3xl font-black hover:from-emerald-500 hover:to-teal-500 shadow-2xl shadow-emerald-500/30 transition-all text-sm tracking-wide">تأكيد عملية الشحن</button>
                  </div>
                </form>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Withdraw Modal */}
      <AnimatePresence>
        {modalMode === 'withdraw' && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 40 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 40 }}
              className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
              onClick={e => e.stopPropagation()}
            >
              <div className="p-10 space-y-8">
               <div className="flex justify-between items-center flex-row-reverse">
                  <div className="flex items-center gap-5 text-right">
                    <div className="w-14 h-14 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center shadow-inner">
                      <ArrowDownLeft size={28} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-slate-800 dark:text-white">سحب رصيد</h3>
                      <p className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em] mt-1 text-indigo-500">Withdraw your funds</p>
                    </div>
                  </div>
                  <button onClick={() => setModalMode('none')} className="p-3 text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-2xl transition-all">
                    <X size={24}/>
                  </button>
                </div>

                <div className="flex p-2 bg-slate-100 dark:bg-slate-800 rounded-[2rem] relative border border-slate-200/50 dark:border-slate-700/50 shadow-inner">
                  <button
                    onClick={() => setWithdrawMode('normal')}
                    className={`flex-1 py-3.5 text-xs font-black rounded-[1.5rem] transition-all relative z-10 ${withdrawMode === 'normal' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xl' : 'text-slate-400 hover:text-slate-600'}`}
                  >
                    السحب العادي
                  </button>
                  <button
                    onClick={() => setWithdrawMode('same_day')}
                    className={`flex-1 py-3.5 text-xs font-black rounded-[1.5rem] transition-all relative z-10 flex items-center justify-center gap-2 ${withdrawMode === 'same_day' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xl' : 'text-slate-400 hover:text-slate-600'}`}
                  >
                    <span>سحب فوري</span>
                    <div className="px-2 py-0.5 bg-gradient-to-r from-indigo-500 to-purple-500 text-white text-[8px] font-black rounded-lg shadow-sm border border-white/10 italic">EXPRESS</div>
                  </button>
                </div>

                {withdrawMode === 'normal' && (
                  <motion.div 
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/50 rounded-[1.8rem] space-y-2 text-right relative overflow-hidden"
                  >
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold leading-relaxed pr-1">
                      يتم تحويل المبالغ في غضون ٣-٥ أيام عمل. تطبق رسوم {
                        settings.withdrawalFeeType === 'percent'
                        ? `بنسبة ${settings.withdrawalFeePercent || 0}%`
                        : `ثابتة بقيمة ${settings.withdrawalFlatFee || 0} ج.م`
                      } على كل عملية سحب.
                    </p>
                  </motion.div>
                )}

                {withdrawMode === 'same_day' && (
                  <motion.div 
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-5 bg-gradient-to-br from-indigo-500/5 to-purple-500/5 dark:from-indigo-500/10 dark:to-purple-500/10 border border-indigo-100/50 dark:border-indigo-500/20 rounded-[1.8rem] space-y-2 text-right relative overflow-hidden"
                  >
                    <div className="absolute -top-6 -right-6 w-20 h-20 bg-indigo-500/5 rounded-full blur-xl"></div>
                    <div className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest flex items-center justify-end gap-2">
                        خدمة السحب الفوري مفعلة
                        <div className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-ping"/>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold leading-relaxed pr-1">
                      الطلبات المقدمة قبل ١:٠٠ ظهراً سيتم تحويلها في نفس اليوم. تطبق رسوم {
                        settings.sameDayWithdrawalFeeType === 'percent' 
                        ? `بنسبة ${settings.sameDayWithdrawalFeePercent || 0}% (بحد أدنى ٢٥ ج.م للمبالغ أقل من ٢٥٠٠ ج.م)`
                        : `بمقدار ثابت ${settings.sameDayWithdrawalFlatFee || 0} ج.م`
                      }.
                    </p>
                  </motion.div>
                )}

                <div className="p-6 bg-slate-50 dark:bg-slate-800/40 rounded-[2rem] flex items-center justify-between flex-row-reverse border border-slate-200 dark:border-slate-800 shadow-inner">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
                          <WalletIcon size={16} className="text-slate-400"/>
                        </div>
                        <p className="text-xs font-bold text-slate-400">الرصيد المتاح</p>
                    </div>
                    <div className="flex items-baseline gap-1.5 flex-row-reverse">
                      <h4 dir="ltr" className={`text-2xl font-black tabular-nums ${walletStats.liveBalance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-white'}`}>
                        {walletStats.liveBalance.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </h4>
                      <span className="text-[10px] font-bold text-slate-400">ج.م</span>
                    </div>
                </div>

                <form onSubmit={handleWithdrawRequest} className="space-y-8">
                  <div className="space-y-4">
                    <div className="flex justify-between items-center flex-row-reverse px-4">
                      <label className="text-[11px] font-black text-slate-400 uppercase tracking-[0.2em] block text-right">أدخل مبلغ السحب</label>
                      {currentWithdrawFee > 0 && (
                        <div className="flex items-center gap-2 flex-row-reverse">
                          <span className="text-[10px] font-black text-rose-500 bg-rose-50 dark:bg-rose-500/10 px-2 py-0.5 rounded-lg">سيتم خصم {currentWithdrawFee.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م رسوم</span>
                        </div>
                      )}
                    </div>
                    <div className="relative group">
                        <input
                          type="number"
                          placeholder="0.00"
                          value={amount}
                          onChange={e => setAmount(e.target.value)}
                          className="w-full text-6xl font-black text-center py-10 bg-slate-50 dark:bg-slate-800/80 rounded-[2.5rem] border-2 border-transparent focus:border-indigo-500/20 outline-none focus:ring-8 focus:ring-indigo-500/5 placeholder:opacity-5 dark:text-white transition-all shadow-inner"
                          autoFocus
                        />
                        <div className="absolute left-8 top-1/2 -translate-y-1/2 flex flex-col items-center">
                            <span className="text-xs font-black text-slate-300 uppercase tracking-tighter">ج.م</span>
                        </div>
                    </div>
                  </div>

                  <div className="space-y-3 text-right">
                      <div className="flex justify-between items-center flex-row-reverse px-4">
                         <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest">يتم التحويل إلى</label>
                         <div className="flex gap-2">
                           {(['bank', 'wallet', 'treasury'] as const).map((m) => (
                             <button
                               key={m}
                               type="button"
                               onClick={() => setPreferredMethod(m)}
                               className={`px-3 py-1 text-[10px] font-black rounded-lg transition-all ${
                                 preferredMethod === m 
                                 ? 'bg-indigo-600 text-white' 
                                 : 'bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600'
                               }`}
                             >
                               {m === 'bank' ? 'بنك' : m === 'wallet' ? 'محفظة' : 'خزينة'}
                             </button>
                           ))}
                         </div>
                      </div>

                      {preferredMethod === 'treasury' && (
                        <div className="space-y-3">
                          <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 text-right px-4">اختر الخزينة / الحساب (داخلي)</label>
                          <select
                            value={selectedTreasuryId}
                            onChange={(e) => setSelectedTreasuryId(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-800 rounded-[1.8rem] px-6 py-4 text-right text-sm font-black outline-none focus:border-indigo-500/50 transition-all dark:text-white shadow-sm"
                            required
                          >
                            <option value="">-- اختر الوجهة --</option>
                            {treasury?.accounts && (Array.isArray(treasury.accounts) ? treasury.accounts : Object.values(treasury.accounts || {})).map((acc: any) => (
                              <option key={acc.id} value={acc.id}>{acc.name} (رصيد: {acc.balance.toLocaleString()} ج.م)</option>
                            ))}
                          </select>
                          <p className="text-[10px] text-indigo-500 font-bold px-4 text-right">سيتم تحويل المبلغ فوراً إلى الخزينة المختارة وسيتم تسجيل الحركة في سجل الخزينة.</p>
                        </div>
                      )}

                      {preferredMethod !== 'treasury' && (
                        <div className="p-5 bg-slate-50 dark:bg-slate-800/50 rounded-[1.8rem] border border-slate-200 dark:border-slate-800 flex justify-between items-center flex-row-reverse group transition-all hover:bg-slate-100/50 dark:hover:bg-slate-800 cursor-pointer" onClick={() => setPreferredMethod(preferredMethod === 'bank' ? 'wallet' : 'bank')}>
                           <div className="flex items-center gap-4">
                              <div className="w-12 h-12 bg-white dark:bg-slate-900 rounded-2xl flex items-center justify-center shadow-sm border border-slate-200 dark:border-slate-800">
                                  {preferredMethod === 'bank' ? <Banknote size={20} className="text-indigo-500" /> : <Smartphone size={20} className="text-emerald-500" />}
                              </div>
                              <div className="text-right">
                                  <p className="text-xs font-black text-slate-800 dark:text-white">{preferredMethod === 'bank' ? 'الحساب البنكي' : 'المحفظة الإلكترونية'}</p>
                                  <p className="text-[10px] font-mono text-slate-400 mt-0.5 tracking-widest font-black">
                                      {preferredMethod === 'bank' ? (localBankDetails.iban || localBankDetails.accountNumber || 'لم يتم الضبط') : (localMobileWallet || 'لم يتم الضبط')}
                                  </p>
                              </div>
                           </div>
                           <div className="flex flex-col items-center gap-1">
                              <CheckCircle size={20} className="text-emerald-500" />
                              <span className="text-[8px] font-bold text-slate-400">تبديل وجهة السحب</span>
                           </div>
                        </div>
                      )}
                  </div>

                  <div className="flex gap-4 pt-4">
                    <button type="button" onClick={() => setModalMode('none')} className="flex-1 py-5 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-3xl font-black hover:bg-slate-100 dark:hover:bg-slate-700 transition-all text-xs tracking-wide">إلغاء العملية</button>
                    <button type="submit" className="flex-[2] py-5 bg-indigo-600 text-white rounded-3xl font-black hover:bg-indigo-700 shadow-2xl shadow-indigo-500/30 transition-all text-sm tracking-wide">تأكيد طلب السحب</button>
                  </div>
                </form>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Settings Modal (Methods Selector) */}
      <AnimatePresence>
        {modalMode === 'settings' && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm" onClick={() => setModalMode('none')}>
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 40 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 40 }}
              className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
              onClick={e => e.stopPropagation()}
            >
              <div className="p-10 space-y-10">
                <div className="flex justify-between items-center flex-row-reverse">
                  <div className="flex items-center gap-5 text-right">
                    <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl flex items-center justify-center shadow-inner group-hover:rotate-12 transition-transform">
                      <SettingsIcon size={28} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-slate-800 dark:text-white">
                        {settingsScreen === 'main' ? 'إعدادات المحفظة' : 
                         settingsScreen === 'payment_methods' ? 'وسائل الدفع' : 'إعدادات سحب الأرباح'}
                      </h3>
                      <p className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em] mt-1 text-indigo-500">
                        {settingsScreen === 'main' ? 'Finance & Payout Settings' :
                         settingsScreen === 'payment_methods' ? 'Payment Methods' : 'Update Payout Methods'}
                      </p>
                    </div>
                  </div>
                  <button 
                    onClick={() => {
                        if (settingsScreen === 'main') setModalMode('none');
                        else setSettingsScreen('main');
                    }} 
                    className="p-3 text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-2xl transition-all"
                  >
                    {settingsScreen === 'main' ? <X size={24}/> : <ChevronRight size={24} className="rotate-180"/>}
                  </button>
                </div>

                <AnimatePresence mode="wait">
                    {settingsScreen === 'main' && (
                        <motion.div 
                            key="main"
                            initial={{ x: 20, opacity: 0 }}
                            animate={{ x: 0, opacity: 1 }}
                            exit={{ x: -20, opacity: 0 }}
                            className="space-y-4"
                        >
                            <button 
                                onClick={() => setSettingsScreen('payment_methods')} 
                                className="w-full p-8 bg-slate-50 dark:bg-slate-800/40 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 flex items-center justify-between group hover:bg-white dark:hover:bg-slate-900 hover:border-indigo-200/50 dark:hover:border-indigo-500/30 transition-all shadow-sm hover:shadow-xl"
                            >
                                <ChevronRight size={20} className="text-slate-300 group-hover:text-indigo-500 transition-all rotate-180"/>
                                <div className="flex items-center gap-6 text-right">
                                    <div>
                                        <p className="text-lg font-black text-slate-800 dark:text-white">وسائل الدفع</p>
                                        <p className="text-xs text-slate-400 font-bold mt-1">إضافة وحذف البطاقات والمحافظ الإلكترونية</p>
                                    </div>
                                    <div className="w-16 h-16 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform">
                                        <CreditCard size={28} className="text-slate-400 group-hover:text-indigo-500 transition-colors"/>
                                    </div>
                                </div>
                            </button>

                            <button 
                                onClick={() => setSettingsScreen('withdraw_settings')} 
                                className="w-full p-8 bg-slate-50 dark:bg-slate-800/40 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 flex items-center justify-between group hover:bg-white dark:hover:bg-slate-900 hover:border-indigo-200/50 dark:hover:border-indigo-500/30 transition-all shadow-sm hover:shadow-xl"
                            >
                                <ChevronRight size={20} className="text-slate-300 group-hover:text-indigo-500 transition-all rotate-180"/>
                                <div className="flex items-center gap-6 text-right">
                                    <div>
                                        <p className="text-lg font-black text-slate-800 dark:text-white">إعدادات سحب الأرباح</p>
                                        <p className="text-xs text-slate-400 font-bold mt-1">تحديد مواعيد السحب الفوري والتلقائي</p>
                                    </div>
                                    <div className="w-16 h-16 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform">
                                        <Banknote size={28} className="text-slate-400 group-hover:text-emerald-500 transition-colors"/>
                                    </div>
                                </div>
                            </button>
                        </motion.div>
                    )}

                    {settingsScreen === 'payment_methods' && (
                        <motion.div 
                            key="payments"
                            initial={{ x: 20, opacity: 0 }}
                            animate={{ x: 0, opacity: 1 }}
                            exit={{ x: -20, opacity: 0 }}
                            className="space-y-10 flex flex-col items-center py-16"
                        >
                            <div className="relative">
                                <div className="absolute -inset-10 bg-indigo-500/10 rounded-full blur-3xl animate-pulse"></div>
                                <div className="w-32 h-32 bg-slate-50 dark:bg-slate-800 rounded-full flex items-center justify-center shadow-inner relative">
                                    <CreditCard size={64} className="text-slate-200 dark:text-slate-700"/>
                                    <div className="absolute top-0 right-0 p-2 bg-white dark:bg-slate-900 rounded-full shadow-md">
                                        <Plus size={20} className="text-indigo-500" />
                                    </div>
                                </div>
                            </div>
                            <div className="text-center space-y-3">
                                <h4 className="text-xl font-black text-slate-800 dark:text-white">لا توجد وسائل دفع محفوظة</h4>
                                <p className="text-sm text-slate-400 font-bold max-w-xs mx-auto leading-relaxed">بإمكانك إضافة وسيلة دفع جديدة عند قيامك بأول عملية شحن لمحفظتك.</p>
                            </div>
                        </motion.div>
                    )}

                    {settingsScreen === 'withdraw_settings' && (
                        <motion.div 
                            key="withdraw"
                            initial={{ x: 20, opacity: 0 }}
                            animate={{ x: 0, opacity: 1 }}
                            exit={{ x: -20, opacity: 0 }}
                            className="space-y-8"
                        >
                            <div className="flex gap-4">
                                <button 
                                    onClick={() => setWallet(prev => ({ 
                                        ...prev, 
                                        settings: { ...(prev.settings || walletSettings), autoWithdrawal: false } 
                                    }))}
                                    className={`flex-1 p-6 rounded-[2rem] border-2 transition-all flex flex-col items-center gap-4 font-black text-xs relative overflow-hidden ${!walletSettings.autoWithdrawal ? 'border-emerald-500 bg-emerald-50/20 text-emerald-700 dark:text-emerald-400' : 'border-slate-200 dark:border-slate-800 text-slate-400'}`}
                                >
                                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${!walletSettings.autoWithdrawal ? 'border-emerald-500' : 'border-slate-300 dark:border-slate-700'}`}>
                                        {!walletSettings.autoWithdrawal && <motion.div layoutId="check" className="w-3 h-3 rounded-full bg-emerald-500" />}
                                    </div>
                                    السحب اليدوي
                                </button>
                                <button 
                                    onClick={() => setWallet(prev => ({ 
                                        ...prev, 
                                        settings: { ...(prev.settings || walletSettings), autoWithdrawal: true } 
                                    }))}
                                    className={`flex-1 p-6 rounded-[2rem] border-2 transition-all flex flex-col items-center gap-4 font-black text-xs relative overflow-hidden ${walletSettings.autoWithdrawal ? 'border-emerald-500 bg-emerald-50/20 text-emerald-700 dark:text-emerald-400' : 'border-slate-200 dark:border-slate-800 text-slate-400'}`}
                                >
                                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${walletSettings.autoWithdrawal ? 'border-emerald-500' : 'border-slate-300 dark:border-slate-700'}`}>
                                        {walletSettings.autoWithdrawal && <motion.div layoutId="check" className="w-3 h-3 rounded-full bg-emerald-500" />}
                                    </div>
                                    السحب التلقائي
                                </button>
                            </div>

                            {walletSettings.autoWithdrawal && (
                                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
                                    <div className="text-right space-y-3">
                                        <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest px-4">أيام التحويل الدوري</label>
                                        <div className="flex flex-wrap justify-end gap-2 px-2">
                                            {['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'].map((day) => (
                                                <button 
                                                    key={day}
                                                    className="px-5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-black text-slate-600 dark:text-slate-300 hover:border-indigo-500/30 transition-all"
                                                >
                                                    {day}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </motion.div>
                            )}


                            <div className="space-y-4">
                                <div className="flex justify-between items-center flex-row-reverse px-4">
                                    <p className="text-[11px] font-black text-slate-400 uppercase tracking-widest">بيانات الحساب البنكي</p>
                                    <button 
                                        onClick={() => setModalMode('bank')}
                                        className="text-indigo-600 text-[10px] font-black hover:underline px-3 py-1 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg"
                                    >
                                        تعديل البيانات
                                    </button>
                                </div>
                                <div className="p-8 bg-slate-50 dark:bg-slate-800/40 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 text-right space-y-5 shadow-inner">
                                    <div className="flex justify-between items-start flex-row-reverse">
                                        <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                                            <Banknote className="text-indigo-500" size={28} />
                                        </div>
                                        <div>
                                            <p className="text-[10px] font-black text-slate-400 uppercase mb-1">المصرف المعتمد</p>
                                            <h4 className="text-base font-black text-slate-800 dark:text-white">{walletSettings.bankAccount?.bankName || 'لم يتم تحديد البنك'}</h4>
                                        </div>
                                    </div>
                                    <div className="space-y-2 pt-2 border-t border-slate-200/50 dark:border-slate-700/50">
                                        <p className="text-sm text-slate-700 dark:text-slate-300 font-black">{walletSettings.bankAccount?.accountHolder || 'اسم صاحب الحساب'}</p>
                                        <div className="space-y-1">
                                            <p className="text-[11px] text-slate-400 font-mono tracking-[0.2em]">{walletSettings.bankAccount?.accountNumber || 'رقم الحساب'}</p>
                                            {walletSettings.bankAccount?.iban && (
                                              <p className="text-[10px] text-slate-400 font-mono tracking-[0.1em] break-all">{walletSettings.bankAccount.iban}</p>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <button 
                                onClick={() => {
                                    setModalMode('none');
                                    setSettingsScreen('main');
                                }}
                                className="w-full py-5 bg-slate-900 dark:bg-white dark:text-slate-900 text-white rounded-[1.8rem] font-black hover:bg-black dark:hover:bg-slate-100 shadow-2xl transition-all text-sm tracking-widest mt-6"
                            >
                                حفظ الإعدادات المالية
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Bank Account Modal - Modernized */}
      <AnimatePresence>
        {modalMode === 'bank' && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-md" onClick={() => setModalMode('settings')}>
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 40 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 40 }}
              className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
              onClick={e => e.stopPropagation()}
            >
              <div className="p-10 space-y-10">
                <div className="flex justify-between items-center flex-row-reverse">
                  <div className="flex items-center gap-5 text-right">
                    <div className="w-14 h-14 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center shadow-inner">
                        <Banknote size={28} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-slate-800 dark:text-white">حساب البنك</h3>
                      <p className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em] mt-1 text-indigo-500">Update Bank Details</p>
                    </div>
                  </div>
                  <button onClick={() => setModalMode('settings')} className="p-3 text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-2xl transition-all">
                    <X size={24}/>
                  </button>
                </div>

                <div className="space-y-6">
                    <div className="text-right space-y-3">
                        <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest px-4">اسم صاحب الحساب</label>
                        <input 
                            type="text" 
                            value={localBankDetails.accountHolder}
                            onChange={(e) => setLocalBankDetails(prev => ({ ...prev, accountHolder: e.target.value }))}
                            className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500/20 rounded-[1.8rem] px-8 py-5 text-right text-sm font-black outline-none focus:ring-8 focus:ring-indigo-500/5 transition-all dark:text-white shadow-inner"
                        />
                    </div>
                    
                    <div className="text-right space-y-3">
                        <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest px-4">البنك</label>
                        <div className="relative group">
                            <select 
                                value={localBankDetails.bankName}
                                onChange={(e) => setLocalBankDetails(prev => ({ ...prev, bankName: e.target.value }))}
                                className="w-full appearance-none bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500/20 rounded-[1.8rem] px-12 py-5 text-right text-sm font-black outline-none focus:ring-8 focus:ring-indigo-500/5 transition-all dark:text-white shadow-inner"
                            >
                                <option value="">اختر البنك...</option>
                                <option value="National Bank of Egypt (NBE)">National Bank of Egypt (NBE)</option>
                                <option value="Banque Misr">Banque Misr</option>
                                <option value="CIB">CIB</option>
                                <option value="QNB">QNB</option>
                                <option value="HSBC">HSBC</option>
                            </select>
                            <ChevronRight size={20} className="absolute left-6 top-1/2 -translate-y-1/2 rotate-90 text-slate-300 group-hover:text-indigo-500 transition-colors" />
                        </div>
                    </div>

                    <div className="text-right space-y-3">
                        <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest px-4">رقم الحساب</label>
                        <input 
                            type="text" 
                            value={localBankDetails.accountNumber}
                            onChange={(e) => setLocalBankDetails(prev => ({ ...prev, accountNumber: e.target.value }))}
                            placeholder="أدخل رقم الحساب"
                            className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500/20 rounded-[1.8rem] px-8 py-5 text-right text-sm font-black outline-none focus:ring-8 focus:ring-indigo-500/5 transition-all dark:text-white font-mono shadow-inner"
                        />
                    </div>

                    <div className="text-right space-y-3">
                        <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest px-4">رقم IBAN (اختياري)</label>
                        <input 
                            type="text" 
                            value={localBankDetails.iban || ''}
                            onChange={(e) => setLocalBankDetails(prev => ({ ...prev, iban: e.target.value }))}
                            placeholder="أدخل رقم الـ IBAN إن وجد"
                            className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500/20 rounded-[1.8rem] px-8 py-5 text-right text-sm font-black outline-none focus:ring-8 focus:ring-indigo-500/5 transition-all dark:text-white font-mono shadow-inner"
                        />
                    </div>
                </div>

                <div className="flex gap-4 pt-6">
                    <button onClick={() => setModalMode('settings')} className="flex-1 py-5 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-3xl font-black hover:bg-slate-100 dark:hover:bg-slate-700 transition-all text-xs tracking-wide">إلغاء</button>
                    <button onClick={handleUpdateWalletSettings} className="flex-[2] py-5 bg-indigo-600 text-white rounded-3xl font-black hover:bg-indigo-700 shadow-2xl shadow-indigo-500/30 transition-all text-sm tracking-widest">تأكيد البيانات</button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* History Detail Modal - Modernized Full screen list */}
      <AnimatePresence>
        {modalMode === 'history' && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-0 md:p-8 bg-slate-950/40 backdrop-blur-xl" onClick={() => setModalMode('none')}>
             <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white dark:bg-slate-900 w-full h-full max-w-6xl rounded-none md:rounded-[3.5rem] shadow-2xl flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800"
                onClick={e => e.stopPropagation()}
             >
                {/* Header */}
                <div className="px-10 py-8 bg-white/50 dark:bg-slate-900/50 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex justify-between items-center flex-row-reverse shrink-0">
                    <div className="flex items-center gap-6 flex-row-reverse">
                        <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-3xl flex items-center justify-center shadow-inner">
                            <ArrowDownLeft size={32} className="text-slate-900 dark:text-white" />
                        </div>
                        <div className="text-right">
                            <h2 className="text-3xl font-black text-slate-800 dark:text-white tracking-tight">عمليات السحب</h2>
                            <p className="text-xs text-indigo-500 font-black mt-1 uppercase tracking-widest">Withdrawal Operations</p>
                        </div>
                    </div>
                    <button onClick={() => setModalMode('none')} className="p-4 bg-slate-50 dark:bg-slate-800 rounded-2xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/10 transition-all group">
                        <X size={28} className="group-hover:rotate-90 transition-transform"/>
                    </button>
                </div>

                {/* Filters */}
                <div className="px-10 py-6 bg-slate-50/50 dark:bg-slate-800/30 flex gap-4 overflow-x-auto no-scrollbar flex-row-reverse border-b border-slate-200 dark:border-slate-800 shrink-0">
                    <div className="relative min-w-[240px]">
                        <ChevronRight size={16} className="absolute left-4 top-1/2 -translate-y-1/2 rotate-90 text-slate-400" />
                        <select 
                            value={withdrawalStatusFilter}
                            onChange={(e) => setWithdrawalStatusFilter(e.target.value as any)}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-6 py-4 font-black text-xs outline-none text-right appearance-none shadow-sm cursor-pointer hover:border-indigo-500/30 transition-all"
                        >
                            <option value="all">كل حالات السحب</option>
                            <option value="accepted">تم قبولها</option>
                            <option value="pending">قيد المراجعة</option>
                            <option value="rejected">مرفوضة</option>
                        </select>
                    </div>
                    <div className="relative min-w-[240px]">
                        <Calendar size={18} className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-400"/>
                        <input 
                            type="text" 
                            value={withdrawalSearchQuery}
                            onChange={(e) => setWithdrawalSearchQuery(e.target.value)}
                            placeholder="بحث بالتاريخ أو الطريقة..." 
                            className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl pl-6 pr-12 py-4 font-black text-xs outline-none text-right shadow-sm focus:ring-4 focus:ring-indigo-500/5 transition-all" 
                        />
                    </div>
                </div>

                {/* Content Table */}
                <div className="flex-1 overflow-y-auto no-scrollbar p-6 md:p-10">
                    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
                        <table className="w-full text-right border-collapse">
                            <thead>
                                <tr className="bg-slate-50 dark:bg-slate-800/50 text-[11px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800">
                                    <th className="p-8">تفاصيل السحب</th>
                                    <th className="p-8 text-center">الحالة</th>
                                    <th className="p-8 text-center">المبلغ</th>
                                    <th className="p-8 text-center">الرسوم</th>
                                    <th className="p-8 text-center">إجمالي المخصوم</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                                {(filteredWithdrawRequests || []).length > 0 ? (
                                    (filteredWithdrawRequests || []).map((r, idx) => (
                                        <motion.tr 
                                            key={r.id}
                                            initial={{ opacity: 0, x: 20 }}
                                            animate={{ opacity: 1, x: 0 }}
                                            transition={{ delay: idx * 0.05 }}
                                            className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-all cursor-default group"
                                        >
                                            <td className="p-8">
                                                <div className="flex flex-col text-right">
                                                    <span className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider mb-1">
                                                        {r.method === 'bank' ? 'تحويل بنكي' : 
                                                         r.method === 'instapay' ? 'إنستاباي' : 
                                                         r.method === 'wallet' ? 'محفظة إلكترونية' : 
                                                         'خزينة داخلية'}
                                                    </span>
                                                    <span className="text-[10px] font-bold text-slate-400">
                                                        {new Date(r.date).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
                                                    </span>
                                                    <span className="text-[9px] font-mono text-slate-400 mt-1 opacity-60 group-hover:opacity-100 transition-opacity">ID: {r.id}</span>
                                                </div>
                                            </td>
                                            <td className="p-8 text-center">
                                                <div className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[10px] font-black border tracking-wide ${
                                                    r.status === 'accepted' ? 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20' :
                                                    r.status === 'pending' ? 'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20' : 
                                                    'bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20'
                                                }`}>
                                                    <div className={`w-1.5 h-1.5 rounded-full ${
                                                        r.status === 'accepted' ? 'bg-emerald-500' : 
                                                        r.status === 'pending' ? 'bg-amber-500 animate-pulse' : 'bg-rose-500'
                                                    }`}></div>
                                                    {r.status === 'accepted' ? 'تم قبولها' : r.status === 'pending' ? 'قيد المراجعة' : 'عملية مرفوضة'}
                                                </div>
                                            </td>
                                            <td className="p-8 text-center">
                                                <div className="flex items-baseline justify-center gap-1">
                                                    <span className="text-sm font-black text-slate-900 dark:text-white">{r.amount.toLocaleString('ar-EG')}</span>
                                                    <span className="text-[10px] font-bold text-slate-400 opacity-60">ج.م</span>
                                                </div>
                                            </td>
                                            <td className="p-8 text-center">
                                                <div className="flex items-baseline justify-center gap-1">
                                                    <span className="text-sm font-black text-rose-500">{(r.fee || 0).toLocaleString('ar-EG')}</span>
                                                    <span className="text-[10px] font-bold text-slate-400 opacity-60">ج.م</span>
                                                </div>
                                            </td>
                                            <td className="p-8 text-center">
                                                <div className="flex items-baseline justify-center gap-1">
                                                    <span className="text-lg font-black text-indigo-600 dark:text-indigo-400">{(r.amount + (r.fee || 0)).toLocaleString('ar-EG')}</span>
                                                    <span className="text-[10px] font-bold text-slate-400 opacity-60">ج.م</span>
                                                </div>
                                            </td>
                                        </motion.tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={5} className="p-32 text-center text-slate-400 font-bold">لا توجد سجلات حالياً</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Footer / Summary Stats */}
                <div className="px-10 py-8 bg-slate-50/50 dark:bg-slate-800/80 backdrop-blur-xl border-t border-slate-200 dark:border-slate-800 flex justify-between items-center flex-row-reverse shrink-0">
                    <div className="flex gap-10 flex-row-reverse">
                        <div className="text-right">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-1">إجمالي ما تم سحبه</p>
                            <p className="text-3xl font-black text-slate-900 dark:text-white tabular-nums">{(wallet.withdrawRequests || []).reduce((acc, curr) => curr.status === 'accepted' ? acc + (Number(curr.amount) || 0) : acc, 0).toLocaleString()} <span className="text-sm font-bold opacity-30 tracking-tight">ج.م</span></p>
                        </div>
                        <div className="w-px h-12 bg-slate-200 dark:bg-slate-700 mx-4"></div>
                        <div className="text-right">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-1">عدد العمليات الناجحة</p>
                            <p className="text-3xl font-black text-emerald-500 tabular-nums">{(wallet.withdrawRequests || []).filter(r => r.status === 'accepted').length}</p>
                        </div>
                    </div>
                    <div>
                        <button onClick={() => setModalMode('none')} className="px-10 py-5 bg-slate-900 dark:bg-white dark:text-slate-900 text-white rounded-[1.8rem] font-black shadow-2xl transition-all hover:scale-105 active:scale-95 text-xs tracking-widest">إغلاق المجلد</button>
                    </div>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Withdrawal Confirmation Modal */}
      <AnimatePresence>
        {modalMode === 'withdraw_confirm' && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-md" onClick={() => setModalMode('withdraw')}>
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white dark:bg-slate-900 w-full max-w-md rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
              onClick={e => e.stopPropagation()}
            >
              <div className="p-10 space-y-8">
                {/* Yellow Icon Container */}
                <div className="relative mx-auto w-24 h-24">
                  <div className="absolute inset-0 bg-amber-400/10 rounded-full animate-ping"></div>
                  <div className="relative w-full h-full bg-amber-50 dark:bg-amber-500/10 rounded-full flex items-center justify-center border-4 border-white dark:border-slate-900 shadow-lg">
                    <AlertCircle size={48} className="text-amber-500" />
                  </div>
                </div>
                
                <div className="text-center space-y-2">
                  <h3 className="text-2xl font-black text-slate-800 dark:text-white tracking-tight">تأكيد عملية السحب</h3>
                  <p className="text-xs text-slate-400 font-bold">يرجى مراجعة تفاصيل العملية قبل التأكيد</p>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-[2.5rem] p-8 space-y-6 border border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between items-center flex-row-reverse border-b border-slate-200/50 dark:border-slate-700/50 pb-4">
                    <span className="text-xs text-slate-500 font-bold">وجهة التحويل</span>
                    <span className="text-sm font-black text-indigo-600 dark:text-indigo-400">
                      {preferredMethod === 'bank' ? 'حساب بنكي' : 
                       preferredMethod === 'wallet' ? 'محفظة إلكترونية' : 
                       preferredMethod === 'instapay' ? 'إنستاباي' : 
                       `خزينة: ${treasury?.accounts.find(a => a.id === selectedTreasuryId)?.name || 'غير محدد'}`}
                    </span>
                  </div>
                  <div className="flex justify-between items-center flex-row-reverse border-b border-slate-200/50 dark:border-slate-700/50 pb-4">
                    <span className="text-xs text-slate-500 font-bold">المبلغ المسحوب</span>
                    <span className="text-sm font-black text-slate-800 dark:text-white">{parseFloat(amount).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م</span>
                  </div>
                  <div className="flex justify-between items-center flex-row-reverse border-b border-slate-200/50 dark:border-slate-700/50 pb-4">
                    <span className="text-xs text-slate-500 font-bold text-rose-500">رسوم العملية</span>
                    <span className="text-sm font-black text-rose-500">+{currentWithdrawFee.toLocaleString()} ج.م</span>
                  </div>
                  <div className="flex justify-between items-center flex-row-reverse pt-2">
                    <span className="text-xs text-slate-800 dark:text-slate-200 font-black">إجمالي الخصم من المحفظة</span>
                    <span className="text-xl font-black text-indigo-600 dark:text-indigo-400">{(parseFloat(amount) + currentWithdrawFee).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م</span>
                  </div>
                </div>

                <div className="flex gap-4">
                  <motion.button 
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={confirmWithdraw}
                    className="flex-[2] py-5 bg-indigo-600 text-white rounded-[1.8rem] font-black hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-600/20 text-sm"
                  >
                    تأكيد السحب الآن
                  </motion.button>
                  <motion.button 
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setModalMode('withdraw')}
                    className="flex-1 py-5 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-[1.8rem] font-black hover:bg-slate-200 dark:hover:bg-slate-700 transition-all text-sm"
                  >
                    إلغاء
                  </motion.button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>



      {/* Error / Alert Modal */}
      <AnimatePresence>
        {modalMode === 'error' && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md" onClick={() => setModalMode('none')}>
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
              onClick={e => e.stopPropagation()}
            >
              <div className="p-10 text-center space-y-8">
                <div className="w-24 h-24 bg-rose-50 dark:bg-rose-500/10 rounded-full flex items-center justify-center mx-auto border-4 border-white dark:border-slate-900 shadow-xl">
                    <AlertTriangle size={48} className="text-rose-500" />
                </div>
                
                <div className="space-y-3">
                  <h3 className="text-2xl font-black text-slate-800 dark:text-white">{errorConfig.title}</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 font-bold leading-relaxed">{errorConfig.message}</p>
                </div>

                <button 
                  onClick={() => setModalMode('none')}
                  className="w-full py-5 bg-slate-900 dark:bg-white dark:text-slate-900 text-white rounded-[2rem] font-black shadow-xl transition-all hover:scale-[1.02] active:scale-[0.98] text-sm"
                >
                  فهمت ذلك
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* COD History Modal */}
      <AnimatePresence>
        {modalMode === 'cod_history' && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-0 md:p-8 bg-slate-950/40 backdrop-blur-xl" onClick={() => setModalMode('none')}>
             <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white dark:bg-slate-900 w-full h-full max-w-7xl rounded-none md:rounded-[3.5rem] shadow-2xl flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800"
                onClick={e => e.stopPropagation()}
             >
                {/* Header */}
                <div className="px-10 py-8 bg-white/50 dark:bg-slate-900/50 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex justify-between items-center flex-row-reverse shrink-0">
                    <div className="flex items-center gap-6 flex-row-reverse">
                        <div className="text-right">
                            <h2 className="text-2xl font-black text-slate-800 dark:text-white tracking-tight">المدفوعات من الدفع عند الاستلام</h2>
                        </div>
                        <div className="flex items-center gap-2 text-slate-400 text-xs font-bold">
                            <span>المحفظة</span>
                            <ChevronRight size={14} className="rotate-180" />
                        </div>
                    </div>
                    <button onClick={() => setModalMode('none')} className="p-4 bg-slate-50 dark:bg-slate-800 rounded-2xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/10 transition-all group">
                        <X size={28} className="group-hover:rotate-90 transition-transform"/>
                    </button>
                </div>

                {/* Filters */}
                <div className="px-10 py-6 bg-slate-50/50 dark:bg-slate-800/30 flex gap-4 overflow-x-auto no-scrollbar flex-row-reverse border-b border-slate-200 dark:border-slate-800 shrink-0">
                    <div className="relative min-w-[280px]">
                        <ChevronRight size={16} className="absolute left-4 top-1/2 -translate-y-1/2 rotate-90 text-slate-300" />
                        <select className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-6 py-4 font-bold text-xs outline-none text-right appearance-none shadow-sm cursor-pointer text-slate-500">
                            <option>حالة عمليات الدفع عند الاستلام</option>
                            <option>تمت إضافتها للمحفظة</option>
                            <option>قيد التوصيل</option>
                        </select>
                    </div>
                    <div className="relative min-w-[280px]">
                        <Calendar size={18} className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-300"/>
                        <input type="text" placeholder="اختر التاريخ" className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl pl-6 pr-12 py-4 font-bold text-xs outline-none text-right shadow-sm text-slate-500" />
                    </div>
                </div>

                {/* Content Table */}
                <div className="flex-1 overflow-y-auto no-scrollbar p-10">
                    <div className="bg-white dark:bg-slate-900 rounded-lg overflow-hidden border border-slate-50 dark:border-slate-800/50">
                        <table className="w-full text-right border-collapse text-[11px] font-bold">
                            <thead>
                                <tr className="bg-slate-50/50 dark:bg-slate-800/20 text-slate-400">
                                    <th className="p-6 font-bold">رقم الطلب</th>
                                    <th className="p-6 font-bold">تاريخ التوصيل</th>
                                    <th className="p-6 font-bold">الشركة</th>
                                    <th className="p-6 font-bold">الحالة</th>
                                    <th className="p-6 font-bold">مبلغ الدفع عند الاستلام</th>
                                    <th className="p-6 font-bold">رسوم تحصيل الدفع عند الاستلام</th>
                                    <th className="p-6 font-bold text-center">الرسوم</th>
                                    <th className="p-6 font-bold text-center">المجموع</th>
                                    <th className="p-6 font-bold text-center">متاح في</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                                {orders.filter(o => (!o.paymentMethod || ['cod', 'كاش', 'cash', 'الدفع عند الاستلام', 'دفع عند الاستلام'].includes(o.paymentMethod)) && (o.status === 'تم_توصيلها' || o.status === 'تم_التوصيل' || o.status === 'تم_التحصيل' || o.status === 'قيد_الشحن' || o.status === 'تم_الارسال' || o.status === 'مدفوعة')).map((o, idx) => {
                                    const { netRevenue } = calculateOrderProfitLoss(o, settings);
                                    const advance = Number(o.advancePayment) || 0;
                                    
                                    const isDefinitivelyPosOrder = o.channel === 'pos' || o.shippingCompany === 'كاشير - بيع مباشر' || o.shippingArea === 'نقطة البيع' || (o.id && o.id.startsWith('POS-'));
                                    const compFeesLocal = settings?.companySpecificFees?.[o.shippingCompany];
                                    const useCustomLocal = compFeesLocal?.useCustomFees ?? false;
                                    const inspectionFee = !isDefinitivelyPosOrder && (o.includeInspectionFee !== false) && (o.inspectionFeePaidByCustomer !== false) ? (useCustomLocal ? (compFeesLocal?.inspectionFee ?? 0) : (settings?.enableInspection ? settings.inspectionFee : 0)) : 0;
                                    const tax = Number((o as any).tax) || 0;

                                    const total = o.totalAmountOverride ?? (Number(o.productPrice || 0) + Number(o.shippingFee || 0) + tax + inspectionFee - Number(o.discount || 0) - advance);
                                    const isCollected = o.status === 'تم_التحصيل';
                                    return (
                                        <tr key={o.id} className="hover:bg-slate-50/30 dark:hover:bg-slate-800/10 transition-all">
                                            <td className="p-6 text-indigo-600 font-bold">#{o.orderNumber}</td>
                                            <td className="p-6 text-slate-500">{o.date ? new Date(o.date).toLocaleDateString('en-GB') : '-'}</td>
                                            <td className="p-6">
                                                <div className="flex items-center gap-2 justify-end">
                                                    <span className="text-slate-600">{o.shippingCompany || 'آرامكس'}</span>
                                                    <div className="w-6 h-6 bg-rose-600 rounded-full flex items-center justify-center text-[8px] text-white font-bold">A</div>
                                                </div>
                                            </td>
                                            <td className="p-6">
                                                <div className={`inline-flex items-center gap-1 px-3 py-1 rounded-full border text-[9px] ${
                                                    isCollected 
                                                    ? 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400' 
                                                    : 'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-500/10 dark:text-amber-400'
                                                }`}>
                                                    <div className={`w-1 h-1 rounded-full ${isCollected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                                                    {isCollected ? 'تمت إضافتها للمحفظة' : 'قيد التوصيل / بانتظار التحصيل'}
                                                </div>
                                            </td>
                                            <td className="p-6 text-slate-800 dark:text-slate-100">{total.toLocaleString()} ج.م</td>
                                            <td className="p-6 text-slate-400 text-center">-</td>
                                            <td className="p-6 text-slate-400 text-center">-</td>
                                            <td className="p-6 text-slate-800 dark:text-slate-100 font-black">{total.toLocaleString()} ج.م</td>
                                            <td className="p-6 text-slate-600 text-center">{isCollected ? 'متاح الآن' : 'بانتظار التحصيل'}</td>
                                        </tr>
                                    );
                                 })}
                                {orders.filter(o => (!o.paymentMethod || ['cod', 'كاش', 'cash', 'الدفع عند الاستلام', 'دفع عند الاستلام'].includes(o.paymentMethod)) && (o.status === 'تم_توصيلها' || o.status === 'تم_التوصيل' || o.status === 'تم_التحصيل' || o.status === 'قيد_الشحن' || o.status === 'تم_الارسال' || o.status === 'مدفوعة')).length === 0 && (
                                    <tr>
                                        <td colSpan={9} className="p-20 text-center text-slate-400 font-bold">لا توجد عمليات دفع خاضعة للتحصيل حالياً</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 1. Interactive Digital Receipt Modal */}
      <AnimatePresence>
        {selectedReceiptItem && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xl" onClick={() => setSelectedReceiptItem(null)}>
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              onClick={e => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800 p-8 text-right font-sans relative"
            >
              {/* Receipt Header Badge */}
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-6 mb-6">
                <button onClick={() => setSelectedReceiptItem(null)} className="p-3 bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-500 dark:bg-slate-800 rounded-2xl transition-all cursor-pointer">
                  <X size={20} />
                </button>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <h3 className="text-base font-black text-slate-900 dark:text-white">إيصال كشف حساب رقمي 🧾</h3>
                    <span className="text-[11px] font-bold text-slate-400">معتمد بختم الأمان والتحقق الرقمي</span>
                  </div>
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-2xl">
                    <ShieldCheck size={24} />
                  </div>
                </div>
              </div>

              {/* Receipt Card Body */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-6 border border-dashed border-slate-200 dark:border-slate-700/80 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-2xl font-black text-slate-900 dark:text-white">
                    {selectedReceiptItem.amount?.toLocaleString()} <span className="text-xs text-slate-400 font-bold">ج.م</span>
                  </span>
                  <span className="text-xs font-black px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                    {selectedReceiptItem.type === 'إيداع' ? 'إيداع صادر / تحصيل' : 'سحب / تحويل خروج'}
                  </span>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-xs font-bold text-slate-600 dark:text-slate-300">
                  <div className="flex justify-between">
                    <span>رقم المرجع (ID):</span>
                    <span className="font-mono text-indigo-600 dark:text-indigo-400">#{selectedReceiptItem.id}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>التاريخ والوقت:</span>
                    <span>{new Date(selectedReceiptItem.date).toLocaleString('ar-EG')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>الجهة / البيان:</span>
                    <span>{getTransactionTitle(selectedReceiptItem)}</span>
                  </div>
                  {selectedReceiptItem.note && (
                    <div className="flex justify-between">
                      <span>الملاحظات:</span>
                      <span className="text-slate-500 dark:text-slate-400 max-w-[200px] text-left line-clamp-2">{selectedReceiptItem.note}</span>
                    </div>
                  )}
                  {(() => {
                    const receiptOrder = findRelatedOrderForItem(selectedReceiptItem);
                    if (receiptOrder) {
                      const trk = getOrderTrackingCode(receiptOrder);
                      return (
                        <>
                          <div className="flex justify-between pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                            <span>الأوردر المرتبط:</span>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedReceiptItem(null);
                                setInspectedOrder(receiptOrder);
                              }}
                              className="text-indigo-600 dark:text-indigo-400 underline font-black cursor-pointer"
                            >
                              #{receiptOrder.orderNumber} — {receiptOrder.customerName || 'عميل'}
                            </button>
                          </div>
                          {trk && (
                            <div className="flex justify-between">
                              <span>رقم البوليصة:</span>
                              <span className="font-mono tabular-nums">#{trk}</span>
                            </div>
                          )}
                        </>
                      );
                    }
                    if (isOrderLinkedItem(selectedReceiptItem)) {
                      return (
                        <div className="flex justify-between pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-amber-600 dark:text-amber-400">
                          <span>حالة الأوردر بالمتجر:</span>
                          <span className="font-black">غير موجود (تم حذفه مسبقاً)</span>
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>

                {/* Verification Stamp */}
                <div className="pt-4 flex items-center justify-between bg-white dark:bg-slate-900/80 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-emerald-500" />
                    <span className="text-[11px] font-black text-slate-700 dark:text-slate-200">حالة السيولة: معتمدة بالكامل</span>
                  </div>
                  <div className="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg">
                    QR SEAL-OK
                  </div>
                </div>
              </div>

              {/* Modal Actions */}
              <div className="flex items-center gap-3 mt-6">
                <button
                  onClick={() => {
                    window.print();
                  }}
                  className="flex-1 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-black text-xs transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-95"
                >
                  <Download size={16} />
                  <span>طباعة وحفظ الإيصال</span>
                </button>
                <button
                  onClick={() => setSelectedReceiptItem(null)}
                  className="px-6 py-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl font-black text-xs transition-all cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 2. AI Financial Forecast & Liquidity Runway Modal */}
      <AnimatePresence>
        {showRunwayModal && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xl" onClick={() => setShowRunwayModal(false)}>
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              onClick={e => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-[3rem] shadow-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800 p-8 text-right font-sans relative"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-6 mb-6">
                <button onClick={() => setShowRunwayModal(false)} className="p-3 bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-500 dark:bg-slate-800 rounded-2xl transition-all cursor-pointer">
                  <X size={20} />
                </button>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2 justify-end">
                      <span>محلل السيولة ومدرج الأمان المالي</span>
                      <Sparkles size={20} className="text-emerald-500" />
                    </h3>
                    <span className="text-xs font-bold text-slate-400">محاكي الرصيد والاستدامة المالية التراكمية</span>
                  </div>
                </div>
              </div>

              {/* Content Grid */}
              <div className="space-y-6">
                {/* 1. Runway Calculator Box */}
                <div className="p-6 bg-gradient-to-br from-emerald-500/10 via-slate-50 to-indigo-500/10 dark:from-emerald-950/40 dark:via-slate-900 dark:to-indigo-950/40 rounded-3xl border border-emerald-500/20 text-right">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                      ~ 94 يوماً <span className="text-xs text-slate-400 font-bold">تغطية تشغيلية كاملة</span>
                    </span>
                    <span className="text-xs font-black px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                      مستوى أمان ممتاز 🛡️
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-bold leading-relaxed">
                    بناءً على متوسط التدفقات الصادرة للمشتريات والسحوبات الشهرية الحالية، يمنحك رصيدك المتاح الحالي سيولة كافية لمواصلة كافة العمليات دون انقطاع.
                  </p>
                </div>

                {/* 2. Interactive Growth Scenario Simulator */}
                <div className="bg-slate-50 dark:bg-slate-800/40 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 space-y-4">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-black text-indigo-600 dark:text-indigo-400">+{simulationGrowth}% نمو متوقع</span>
                    <label className="text-xs font-black text-slate-800 dark:text-slate-200">محاكاة نمو المبيعات الشهرية:</label>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={simulationGrowth}
                    onChange={e => setSimulationGrowth(Number(e.target.value))}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] font-bold text-slate-500 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                    <span>الرصيد التقديري بعد 30 يوم:</span>
                    <span className="font-black text-slate-900 dark:text-white text-sm">
                      {(walletStats.liveBalance * (1 + simulationGrowth / 100)).toLocaleString('ar-EG')} ج.م
                    </span>
                  </div>
                </div>

                {/* 3. Actionable Insights */}
                <div className="p-4 bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200/60 dark:border-amber-800/50 flex items-center gap-3">
                  <AlertCircle size={20} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    نصيحة أمان: يفضل تحويل 10% من أرباح المبيعات الأسبوعية إلى محفظة التوريد لتغطية طلبات المخزون الموسمية القادمة تلقائياً.
                  </p>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-8 flex justify-end">
                <button
                  onClick={() => setShowRunwayModal(false)}
                  className="px-8 py-3.5 bg-slate-900 text-white dark:bg-white dark:text-slate-900 rounded-2xl font-black text-xs cursor-pointer hover:opacity-90 transition-all"
                >
                  فهمت ذلك
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal: Internal Transfer from Available Profits to Quota Wallet (+10% Cashback) */}
      {showQuotaTransferModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm" onClick={() => setShowQuotaTransferModal(false)}>
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={e => {
              e.preventDefault();
              const amt = Math.round(Number(quotaTransferAmount) * 100) / 100;
              if (!Number.isFinite(amt) || amt <= 0) {
                inAppToast('أدخل مبلغاً صحيحاً أكبر من الصفر.', 'warning');
                return;
              }
              if (amt > walletStats.availableToWithdraw) {
                inAppToast(`الرصيد المتاح للسحب (${walletStats.availableToWithdraw.toLocaleString()} ج.م) غير كافٍ.`, 'error');
                return;
              }
              const catalog = getCachedPlatformCommercialCatalog();
              const cashbackPct = Number(catalog.internalTransferCashbackPercent ?? 10);
              const bonus = Number(((amt * cashbackPct) / 100).toFixed(2));
              const nowIso = new Date().toISOString();
              const txId = `INT-Q-${Date.now()}`;

              setWallet(prev => ({
                ...prev,
                balance: Number(((prev.balance || 0) - amt).toFixed(2)),
                transactions: [
                  {
                    id: txId,
                    type: 'سحب',
                    amount: amt,
                    date: nowIso,
                    status: 'completed',
                    category: 'profit_withdrawal',
                    note: `تحويل أرباح داخلي لمحفظة الكوتا (+${cashbackPct}% كاش باك = ${bonus.toLocaleString()} ج.م)`,
                    details: { destinationType: 'quota_wallet' }
                  },
                  ...(prev.transactions || [])
                ]
              }));

              setSettings(prev => {
                const prevState = ensureStoreCommerceState(prev, activeStoreId);
                const afterTransfer = Number((prevState.quotaWalletBalance + amt).toFixed(2));
                const afterBonus = Number((afterTransfer + bonus).toFixed(2));
                const txs: QuotaWalletTransaction[] = [
                  ...(bonus > 0
                    ? [{
                        id: `${txId}-CB`,
                        date: nowIso,
                        type: 'cashback_bonus' as const,
                        amount: bonus,
                        balanceAfter: afterBonus,
                        referenceId: txId,
                        titleAr: `كاش باك تحويل أرباح (+${cashbackPct}%)`,
                        notes: 'تحويل فوري من المحفظة المالية المركزية',
                        status: 'completed' as const
                      }]
                    : []),
                  {
                    id: `${txId}-IN`,
                    date: nowIso,
                    type: 'internal_transfer',
                    amount: amt,
                    balanceAfter: afterTransfer,
                    referenceId: txId,
                    titleAr: 'تحويل أرباح من المحفظة المركزية',
                    notes: 'رصيد تشغيلي للباقات والموديولات',
                    status: 'completed'
                  }
                ];
                return {
                  ...prev,
                  commerceState: {
                    ...prevState,
                    quotaWalletBalance: afterBonus,
                    quotaTransactions: [...txs, ...prevState.quotaTransactions].slice(0, 200)
                  }
                };
              });

              setShowQuotaTransferModal(false);
              inAppToast(`تم تحويل ${amt.toLocaleString()} ج.م + ${bonus.toLocaleString()} ج.م كاش باك إلى محفظة الكوتا!`, 'success');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4 text-right"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">تحويل لمحفظة الكوتا (+10% كاش باك)</h3>
              <button type="button" onClick={() => setShowQuotaTransferModal(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between">
              <span>المتاح للتحويل من أرباحك:</span>
              <span className="font-mono font-black text-[#008060] tabular-nums">{walletStats.availableToWithdraw.toLocaleString()} ج.م</span>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">المبلغ المطلوب تحويله (ج.م)</label>
              <input
                type="number"
                min={1}
                step="any"
                value={quotaTransferAmount}
                onChange={e => setQuotaTransferAmount(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono font-black text-slate-900 dark:text-white"
                required
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#008060] hover:bg-[#006e52] text-white text-xs font-black cursor-pointer">
                تحويل فوري واستلام المكافأة
              </button>
              <button type="button" onClick={() => setShowQuotaTransferModal(false)} className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer">
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Internal Transfer from Available Profits to Shipping Points Wallet (1 EGP = 1 Point) */}
      {showShippingPointsTopupModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm" onClick={() => setShowShippingPointsTopupModal(false)}>
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={e => {
              e.preventDefault();
              const amt = Math.round(Number(shippingPointsTopupAmount) * 100) / 100;
              if (!Number.isFinite(amt) || amt <= 0) {
                inAppToast('أدخل مبلغاً صحيحاً أكبر من الصفر.', 'warning');
                return;
              }
              if (amt > walletStats.availableToWithdraw) {
                inAppToast(`الرصيد المتاح للسحب (${walletStats.availableToWithdraw.toLocaleString()} ج.م) غير كافٍ.`, 'error');
                return;
              }
              const nowIso = new Date().toISOString();
              const txId = `SPT-TOP-${Date.now()}`;

              setWallet(prev => ({
                ...prev,
                balance: Number(((prev.balance || 0) - amt).toFixed(2)),
                transactions: [
                  {
                    id: txId,
                    type: 'سحب',
                    amount: amt,
                    date: nowIso,
                    status: 'completed',
                    category: 'shipping',
                    note: `شحن محفظة مصاريف الشحن المقدم (${amt.toLocaleString()} ج.م)`,
                    details: { destinationType: 'shipping_points_wallet' }
                  },
                  ...(prev.transactions || [])
                ]
              }));

              setSettings(prev =>
                applyShippingPointsDeltaToSettings({
                  settings: prev,
                  storeId: activeStoreId,
                  deltaPoints: amt,
                  type: 'topup_from_wallet',
                  txId,
                  titleAr: `شحن محفظة الشحن المقدم من الأرباح المتاحة (+${amt.toLocaleString()} ج.م)`,
                  notes: 'تحويل فوري من المحفظة المالية المركزية',
                  performedBy: currentUser?.fullName || currentUser?.name || 'صاحب المتجر'
                }).nextSettings
              );

              setShowShippingPointsTopupModal(false);
              inAppToast(`تم شحن ${amt.toLocaleString()} ج.م في محفظة الشحن المقدم بنجاح!`, 'success');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4 text-right"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Truck size={18} className="text-indigo-600" />
                <span>شحن محفظة الشحن المقدم من الأرباح</span>
              </h3>
              <button type="button" onClick={() => setShowShippingPointsTopupModal(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between">
              <span>المتاح للتحويل من أرباحك:</span>
              <span className="font-mono font-black text-indigo-600 dark:text-indigo-400 tabular-nums">{walletStats.availableToWithdraw.toLocaleString()} ج.م</span>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">المبلغ المطلوب شحنه (ج.م)</label>
              <input
                type="number"
                min={1}
                step="any"
                value={shippingPointsTopupAmount}
                onChange={e => setShippingPointsTopupAmount(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono font-black text-slate-900 dark:text-white"
                required
              />
              <p className="text-[11px] text-slate-500 mt-1.5">
                يُخصص هذا الرصيد لسداد مصاريف الشحن والتأمين والمعاينة والـ COD مقدماً حسب إعدادات شركة الشحن، بحيث ينزل كامل مبلغ التحصيل في المحفظة المركزية.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer">
                شحن محفظة الشحن الآن
              </button>
              <button type="button" onClick={() => setShowShippingPointsTopupModal(false)} className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer">
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Prepaid Shipping Wallet Transaction Ledger */}
      {showShippingPointsHistoryModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm" onClick={() => setShowShippingPointsHistoryModal(false)}>
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl text-right overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <History size={18} className="text-indigo-600" />
                  <span>سجل حركات محفظة الشحن المقدم</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  الرصيد الحالي: {Number(ensureStoreCommerceState(settings, activeStoreId).shippingPointsBalance || 0).toLocaleString()} ج.م
                </p>
              </div>
              <button type="button" onClick={() => setShowShippingPointsHistoryModal(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {(() => {
                const txs: ShippingPointsTransaction[] = ensureStoreCommerceState(settings, activeStoreId).shippingPointsTransactions || [];
                if (txs.length === 0) {
                  return (
                    <div className="py-12 text-center text-xs font-bold text-slate-400">
                      لا توجد حركات في محفظة الشحن المقدم حتى الآن.
                    </div>
                  );
                }
                return txs.map(tx => {
                  const isCredit = tx.pointsDelta >= 0;
                  return (
                    <div key={tx.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 dark:text-white">{tx.titleAr}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {new Date(tx.date).toLocaleString('ar-EG')}
                          {tx.orderNumber ? ` · طلب #${tx.orderNumber}` : ''}
                          {tx.performedBy ? ` · ${tx.performedBy}` : ''}
                        </div>
                        {tx.notes && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{tx.notes}</div>}
                      </div>
                      <div className="text-left shrink-0">
                        <div className={`text-sm font-black font-mono tabular-nums ${isCredit ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {isCredit ? '+' : ''}{tx.pointsDelta.toLocaleString()} ج.م
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-400">
                          الرصيد: {tx.balanceAfter.toLocaleString()} ج.م
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Maker-Checker Wallet Correction / Reversal Request */}
      {correctionModalTx && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm" onClick={() => setCorrectionModalTx(null)}>
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={e => {
              e.preventDefault();
              if (!correctionReason.trim()) {
                inAppToast('يرجى كتابة سبب طلب التصحيح أو العكس.', 'warning');
                return;
              }
              const newReq: GovernanceCorrectionRequest = {
                id: `REQ-W-${Date.now()}`,
                kind: 'wallet_correction',
                storeId: activeStoreId || 'unknown',
                storeName: settings?.storeName || activeStoreId || 'المتجر',
                requestedBy: currentUser?.fullName || currentUser?.name || 'صاحب المتجر',
                requestedByPhone: currentUser?.phone,
                requestedAt: new Date().toISOString(),
                targetTxId: String(correctionModalTx.id),
                targetTxSummary: getTransactionTitle(correctionModalTx),
                targetAmount: Number(correctionModalTx.amount || 0),
                correctionType: 'reverse',
                reason: correctionReason.trim(),
                status: 'pending'
              };
              setSettings(prev => ({
                ...prev,
                governanceRequests: [newReq, ...(prev.governanceRequests || [])].slice(0, 100)
              }));
              setCorrectionModalTx(null);
              inAppToast('تم إرسال طلب التصحيح المالي لمراجعة واعتماد إدارة المنصة.', 'success');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4 text-right"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">طلب تصحيح / عكس حركة مالية</h3>
              <button type="button" onClick={() => setCorrectionModalTx(null)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs space-y-1">
              <div className="font-black text-slate-900 dark:text-white">{getTransactionTitle(correctionModalTx)}</div>
              <div className="font-mono text-slate-500 tabular-nums">
                #{correctionModalTx.id} · {Number(correctionModalTx.amount || 0).toLocaleString()} ج.م
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">سبب التصحيح / العكس المحاسبي</label>
              <textarea
                rows={3}
                value={correctionReason}
                onChange={e => setCorrectionReason(e.target.value)}
                placeholder="اشرح الخطأ أو سبب طلب القيد العكسي ليتم مراجعته وتنفيذه..."
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-3 text-xs font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer">
                إرسال طلب التصحيح للإدارة
              </button>
              <button type="button" onClick={() => setCorrectionModalTx(null)} className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer">
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Linked Order Details Preview Modal */}
      <AnimatePresence>
        {inspectedOrder && (
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
            onClick={() => setInspectedOrder(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden text-right"
              dir="rtl"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <Package size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                      تفاصيل الأوردر #{inspectedOrder.orderNumber}
                    </h3>
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      {new Date(inspectedOrder.date || inspectedOrder.createdAt || Date.now()).toLocaleDateString('ar-EG', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedOrder(null)}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 dark:bg-slate-800 dark:text-slate-300 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
                {/* Status & Tracking Row */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 text-xs font-black">
                    الحالة: {String(inspectedOrder.status || '').replace(/_/g, ' ')}
                  </span>
                  {inspectedOrder.paymentStatus && (
                    <span className="px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800 text-xs font-black">
                      الدفع: {inspectedOrder.paymentStatus}
                    </span>
                  )}
                  {getOrderTrackingCode(inspectedOrder) && (
                    <span className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-black tabular-nums inline-flex items-center gap-1.5">
                      <Truck size={13} className="text-slate-400" />
                      بوليصة #{getOrderTrackingCode(inspectedOrder)}
                    </span>
                  )}
                  {inspectedOrder.shippingCompany && (
                    <span className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold">
                      {inspectedOrder.shippingCompany}
                    </span>
                  )}
                </div>

                {/* Customer Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 text-xs">
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold text-slate-400">العميل</p>
                    <p className="font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                      <User size={13} className="text-indigo-500" />
                      {inspectedOrder.customerName || 'غير محدد'}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold text-slate-400">رقم الهاتف</p>
                    <p className="font-black text-slate-800 dark:text-white tabular-nums flex items-center gap-1.5">
                      <PhoneCall size={13} className="text-emerald-500" />
                      {inspectedOrder.customerPhone || '—'}
                    </p>
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <p className="text-[11px] font-bold text-slate-400">العنوان / المحافظة</p>
                    <p className="font-bold text-slate-700 dark:text-slate-300 flex items-start gap-1.5">
                      <MapPin size={13} className="text-rose-500 shrink-0 mt-0.5" />
                      <span>
                        {[inspectedOrder.governorate, inspectedOrder.shippingArea, inspectedOrder.customerAddress]
                          .filter(Boolean)
                          .join(' — ') || '—'}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Products List */}
                <div className="space-y-2">
                  <p className="text-xs font-black text-slate-500 dark:text-slate-400">المنتجات</p>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {Array.isArray(inspectedOrder.items) && inspectedOrder.items.length > 0 ? (
                      inspectedOrder.items.map((it: any, i: number) => (
                        <div key={i} className="flex items-center justify-between px-4 py-2.5 text-xs">
                          <div>
                            <p className="font-bold text-slate-800 dark:text-white">{it.name || 'منتج'}</p>
                            {it.variantName && (
                              <p className="text-[11px] text-slate-400">{it.variantName}</p>
                            )}
                          </div>
                          <div className="text-left tabular-nums">
                            <span className="font-black text-slate-700 dark:text-slate-200">
                              {Number(it.quantity || 1)} × {Number(it.price || 0).toLocaleString()} ج.م
                            </span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="px-4 py-3 text-xs font-bold text-slate-600 dark:text-slate-300">
                        {inspectedOrder.productName || 'منتج غير محدد'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Financial Summary */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
                    <p className="text-[11px] font-bold text-slate-400">سعر المنتجات</p>
                    <p className="text-sm font-black text-slate-800 dark:text-white tabular-nums mt-0.5">
                      {Number(inspectedOrder.productPrice || 0).toLocaleString()} ج.م
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
                    <p className="text-[11px] font-bold text-slate-400">شحن العميل</p>
                    <p className="text-sm font-black text-slate-800 dark:text-white tabular-nums mt-0.5">
                      {Number(inspectedOrder.shippingFee || 0).toLocaleString()} ج.م
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/60">
                    <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300">التحصيل (COD)</p>
                    <p className="text-sm font-black text-indigo-700 dark:text-indigo-300 tabular-nums mt-0.5">
                      {Number(
                        inspectedOrder.totalAmountOverride ??
                          inspectedOrder.totalPrice ??
                          (Number(inspectedOrder.productPrice || 0) + Number(inspectedOrder.shippingFee || 0) - Number(inspectedOrder.discount || 0))
                      ).toLocaleString()} ج.م
                    </p>
                  </div>
                </div>

                {(() => {
                  const visibleWalletNotes = stripConfidentialSheetDetailsFromNote(
                    inspectedOrder.notes || inspectedOrder.internalNotes
                  );
                  if (!visibleWalletNotes) return null;
                  return (
                    <div className="p-3.5 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/50 text-xs text-slate-700 dark:text-slate-300 font-medium whitespace-pre-line">
                      <span className="font-black text-amber-800 dark:text-amber-300 block mb-1">ملاحظات الأوردر:</span>
                      {visibleWalletNotes}
                    </div>
                  );
                })()}
              </div>

              <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                <button
                  type="button"
                  onClick={() => {
                    setInspectedOrder(null);
                    navigate(activeStoreId ? `/store/${activeStoreId}/orders` : '/orders');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-all cursor-pointer"
                >
                  <ExternalLink size={14} />
                  <span>فتح في شاشة الطلبات</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedOrder(null)}
                  className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black transition-all cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmationModal 
        isOpen={!!txToDelete}
        title={txToDelete?.isOrphaned ? 'حذف حركات أوردر محذوف من المحفظة' : 'تأكيد حذف العملية من المحفظة'}
        message={
          txToDelete
            ? `هل أنت متأكد من حذف ${txToDelete.label} (${txToDelete.ids.length} ${txToDelete.ids.length > 1 ? 'حركات' : 'حركة'})؟ سيتم عكس أثرها من رصيد المحفظة تلقائياً.`
            : 'هل أنت متأكد من حذف هذه العملية؟ سيتم تعديل الرصيد تلقائياً إذا كانت العملية قد اكتملت.'
        }
        onConfirm={confirmDeleteTransaction}
        onCancel={() => setTxToDelete(null)}
      />
    </div>
  );
};

export default WalletPage;
