import { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Outlet, useNavigate, useParams, Navigate, useLocation, Link } from 'react-router-dom';
import { Loader2, ShieldAlert, Store as StoreIcon, LayoutDashboard, Users, TrendingUp, Settings as SettingsIcon, AlertTriangle, Wallet as WalletIcon, UserCog, Wrench, ArrowRight, BadgeCheck, Layers } from 'lucide-react';

import { User, Store, StoreData, Order, Settings, Wallet, OrderItem, Employee, Product, PlaceOrderData, CustomerProfile, Warehouse, PurchaseReturn, OrderReturn, TreasuryAccount, TreasuryTransaction, Partner, PartnerTransaction, Permission } from './types';
import * as db from './services/databaseService';
import { processOrdersCommerceLifecycle, getCachedPlatformCommercialCatalog } from './utils/commerceEcosystem';
import { getOwnerRouteRequiredPermission, hasEffectiveOwnerPermission } from './utils/ownerPermissions';
import { cfFetch, cfAuthLogin, cfAuthEmployeeLogin, cfAuthLogout, subscribePolling } from './services/cloudflareClient';
import { INITIAL_SETTINGS } from './constants';
import { normalizePhone } from './utils/phoneUtils';
import { verifyPasswordSecure } from './utils/syncIntegrity';
import { oneToolzProducts } from './data/one-toolz-products';
import { migrateLegacyProductMerchantLinks, isDummyMockSupplier, sanitizeSuppliersList } from './utils/merchantProducts';

import { triggerWebhooks } from './utils/webhook';
import { audioSynth } from './utils/audioSynth';
import { setFraudShieldStoreContext, fetchCloudBlacklist } from './utils/fraudShield';
import { setWebhookStoreContext } from './services/webhookDispatcherService';
import { notificationService } from './services/notificationService';
import { lazyWithRetry } from './utils/lazyWithRetry';
import GlobalLoader from './components/GlobalLoader';
import WelcomeLoader from './components/WelcomeLoader';
import SuspendedAccountSupportScreen from './components/SuspendedAccountSupportScreen';
import { computeEnrichedCustomers } from './components/crm/crmUtils';

const getAuthOtpApiBase = () => {
    if (import.meta.env.VITE_AUTH_API_URL) {
        return import.meta.env.VITE_AUTH_API_URL.replace(/\/$/, '');
    }
    if (typeof window !== 'undefined') {
        const host = window.location.hostname.toLowerCase();
        // If in production on abdomedi.com, use official API host
        if (host === 'abdomedi.com' || host.endsWith('.abdomedi.com')) {
            return 'https://api.abdomedi.com';
        }
        // When running in AI Studio (Cloud Run *.run.app) or localhost, use same-origin relative API
        return '';
    }
    return '';
};
const AUTH_OTP_API_BASE = getAuthOtpApiBase();

// Page Components (will be loaded via router with automatic retry on chunk updates)
const SignUpPage = lazyWithRetry(() => import('./components/SignUpPage'));
const EmployeeLoginPage = lazyWithRetry(() => import('./components/EmployeeLoginPage'));
const CreateStorePage = lazyWithRetry(() => import('./components/CreateStorePage'));
const ManageSitesPage = lazyWithRetry(() => import('./components/ManageSitesPage'));
const Dashboard = lazyWithRetry(() => import('./components/Dashboard'));
const OrdersList = lazyWithRetry(() => import('./components/OrdersList'));
const ProductsPage = lazyWithRetry(() => import('./components/ProductsPage'));
const CustomersPage = lazyWithRetry(() => import('./components/CustomersPage'));
const WalletPage = lazyWithRetry(() => import('./components/WalletPage'));
const ShippingWalletPage = lazyWithRetry(() => import('./components/ShippingWalletPage'));
const SettingsPage = lazyWithRetry(() => import('./components/SettingsPage'));
const StorefrontPage = lazyWithRetry(() => import('./components/StorefrontPage'));
const ProductDetailPage = lazyWithRetry(() => import('./components/ProductDetailPage'));
const CheckoutPage = lazyWithRetry(() => import('./components/CheckoutPage'));
const OrderSuccessPage = lazyWithRetry(() => import('./components/OrderSuccessPage'));
const StoreCustomizationPage = lazyWithRetry(() => import('./components/StoreCustomizationPage'));
const ShippingPage = lazyWithRetry(() => import('./components/ShippingPage'));
const ConfirmationQueuePage = lazyWithRetry(() => import('./components/ConfirmationQueuePage'));
const AbandonedCartsPage = lazyWithRetry(() => import('./components/AbandonedCartsPage'));
const DiscountsPage = lazyWithRetry(() => import('./components/DiscountsPage'));
const ReviewsPage = lazyWithRetry(() => import('./components/ReviewsPage'));
const CollectionsPage = lazyWithRetry(() => import('./components/CollectionsPage'));
const ProductOptionsPage = lazyWithRetry(() => import('./components/ProductOptionsPage'));
const ExpensesPage = lazyWithRetry(() => import('./components/ExpensesPage'));
const MarketingPage = lazyWithRetry(() => import('./components/MarketingPage'));
const AnalyticsPage = lazyWithRetry(() => import('./components/AnalyticsPage'));
const AdminPage = lazyWithRetry(() => import('./components/AdminPage'));
const AdminSecretLoginGate = lazyWithRetry(() => import('./components/AdminSecretLoginGate'));
const MaintenancePage = lazyWithRetry(() => import('./src/pages/MaintenancePage'));
const EmployeeLayout = lazyWithRetry(() => import('./components/EmployeeLayout'));
const EmployeeDashboardPage = lazyWithRetry(() => import('./components/EmployeeDashboardPage'));
const EmployeeAccountSettingsPage = lazyWithRetry(() => import('./components/EmployeeAccountSettingsPage'));
const EmployeeActivityPage = lazyWithRetry(() => import('./components/EmployeeActivityPage'));
const AccountSettingsPage = lazyWithRetry(() => import('./components/AccountSettingsPage'));
const CollectionsReportPage = lazyWithRetry(() => import('./components/CollectionsReportPage'));
const ActivityLogsPage = lazyWithRetry(() => import('./components/ActivityLogsPage'));
const SuppliersPage = lazyWithRetry(() => import('./components/SuppliersPage'));
const PartnersPage = lazyWithRetry(() => import('./components/PartnersPage'));
const PartnerProfilePage = lazyWithRetry(() => import('./components/PartnerProfilePage'));
const PartnerPortal = lazyWithRetry(() => import('./components/PartnerPortal'));
const MerchantPortal = lazyWithRetry(() => import('./components/MerchantPortal'));
const MerchantProfilePage = lazyWithRetry(() => import('./components/MerchantProfilePage'));
const MerchantsPage = lazyWithRetry(() => import('./components/MerchantsPage'));
const ExcelReconciliationPage = lazyWithRetry(() => import('./components/ExcelReconciliationPage'));
const PagesManager = lazyWithRetry(() => import('./components/PagesManager'));
const PaymentSettingsPage = lazyWithRetry(() => import('./components/PaymentSettingsPage'));
const DeveloperSettingsPage = lazyWithRetry(() => import('./components/DeveloperSettingsPage'));
const TeamChatPage = lazyWithRetry(() => import('./components/TeamChatPage'));
const WhatsAppPage = lazyWithRetry(() => import('./components/WhatsAppPage'));
const OmnichannelAutoReplyPage = lazyWithRetry(() => import('./components/OmnichannelAutoReplyPage'));
const EmployeesPage = lazyWithRetry(() => import('./components/EmployeesPage'));
const EmployeesPayrollPage = lazyWithRetry(() => import('./components/EmployeesPayrollPage'));
const ReportsPage = lazyWithRetry(() => import('./components/ReportsPage'));
const InventoryTransfers = lazyWithRetry(() => import('./components/InventoryTransfers'));
const MerchantSettlementPage = lazyWithRetry(() => import('./components/MerchantSettlementPage').then(m => ({ default: m.MerchantSettlementPage })));
const AgencyHubPage = lazyWithRetry(() => import('./components/AgencyHubPage'));
const OrderReturnsPage = lazyWithRetry(() => import('./components/OrderReturnsPage'));
const PurchaseReturnsPage = lazyWithRetry(() => import('./components/PurchaseReturnsPage'));
const POSPage = lazyWithRetry(() => import('./components/POSPage'));
const CashManagement = lazyWithRetry(() => import('./components/CashManagement'));
const CreateOrderPage = lazyWithRetry(() => import('./components/CreateOrderPage'));
const EditOrderPage = lazyWithRetry(() => import('./components/EditOrderPage'));
const QuotationsPage = lazyWithRetry(() => import('./components/QuotationsPage'));
const ChatBot = lazyWithRetry(() => import('./components/ChatBot'));
const CongratsModal = lazyWithRetry(() => import('./components/CongratsModal'));
const OrderTrackingPage = lazyWithRetry(() => import('./components/OrderTrackingPage'));
const CustomerOrderActionPage = lazyWithRetry(() => import('./components/CustomerOrderActionPage'));
const CustomerQuoteApprovalPage = lazyWithRetry(() => import('./components/CustomerQuoteApprovalPage'));
const WelcomeLandingPage = lazyWithRetry(() => import('./components/WelcomeLandingPage'));
const OtpVerificationPage = lazyWithRetry(() => import('./components/OtpVerificationPage'));
const FirebaseActionPage = lazyWithRetry(() => import('./components/FirebaseActionPage'));
const IosInstallPrompt = lazyWithRetry(() => import('./components/IosInstallPrompt'));
const ComingSoonPage = lazyWithRetry(() => import('./components/ComingSoonPage'));
const AppsPage = lazyWithRetry(() => import('./components/AppsPage'));
const ApiDocsPage = lazyWithRetry(() => import('./components/ApiDocsPage'));
const UniversalInstallPrompt = lazyWithRetry(() => import('./components/UniversalInstallPrompt'));
const CreateDropshippingOrderPage = lazyWithRetry(() => import('./components/CreateDropshippingOrderPage'));
const WarehouseSubmitPage = lazyWithRetry(() => import('./components/WarehouseSubmitPage'));

const TreasuryPage = lazyWithRetry(() => import('./components/TreasuryPage'), 'TreasuryPage');
const DomainSettingsPage = lazyWithRetry(() => import('./components/DomainSettingsPage'), 'DomainSettingsPage');
const SharedReportView = lazyWithRetry(() => import('./components/SharedReportView'), 'SharedReportView');
const FailedDeliveryCompensationPage = lazyWithRetry(() => import('./components/FailedDeliveryCompensationPage'), 'FailedDeliveryCompensationPage');
const DropshippingPage = lazyWithRetry(() => import('./components/DropshippingPage'), 'DropshippingPage');
const SmartUpdatesWidget = lazyWithRetry(() => import('./components/SmartUpdatesWidget'), 'SmartUpdatesWidget');
const WebhookMonitorPage = lazyWithRetry(() => import('./components/WebhookMonitorPage'));
const CommerceSubscriptionPage = lazyWithRetry(() => import('./components/CommerceSubscriptionPage'));

import Header from './components/Header';
import Sidebar from './components/Sidebar';
import { isStoreVerified, getStoreVerificationTier } from './utils/commerceEcosystem';
import ModuleFeatureGate from './components/ModuleFeatureGate';
import MobileNavigation from './components/MobileNavigation';
import { ShippingCalculatorWidget } from './components/ShippingCalculatorWidget';
import { InAppAlertSystem } from './components/InAppAlertSystem';
import { NewOrderAlertModal } from './components/NewOrderAlertModal';
import { showOrderWebNotification, isPendingOrderStatus } from './utils/webNotification';

interface EmployeeRegisterRequestData {
  fullName: string;
  phone: string;
  password: string;
  storeId: string;
  email: string;
}

const normalizeName = (name: string): string => {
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

const MainLayout = ({ 
    currentUser, 
    handleLogout, 
    isSidebarOpen, 
    setSidebarOpen, 
    activeStore, 
    settings,
    orders = [],
    theme, 
    setTheme,
    forceSync,
    saveStatus,
    saveMessage,
    isShippingCalculatorOpen,
    setIsShippingCalculatorOpen,
    pendingRequestsCounts,
    impersonatingFromAdmin,
    onExitImpersonation
}: any) => {
    const location = useLocation();

    // Desktop Screen Expansion & Sidebar Collapse State (persisted locally)
    const [isDesktopCollapsed, setIsDesktopCollapsed] = useState<boolean>(() => {
        try {
            return localStorage.getItem('sidebar_desktop_collapsed') === 'true';
        } catch {
            return false;
        }
    });

    const toggleDesktopSidebar = useCallback(() => {
        setIsDesktopCollapsed(prev => {
            const next = !prev;
            try {
                localStorage.setItem('sidebar_desktop_collapsed', String(next));
            } catch {}
            return next;
        });
    }, []);

    // Global keyboard shortcut: Ctrl+B / Cmd+B to toggle sidebar & expand screen
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
                const target = e.target as HTMLElement;
                const tag = target?.tagName?.toLowerCase();
                if (tag !== 'input' && tag !== 'textarea' && !target?.isContentEditable) {
                    e.preventDefault();
                    toggleDesktopSidebar();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [toggleDesktopSidebar]);

    const isStoreManagementOrCreationPage = useMemo(() => {
        const path = location.pathname;
        return (
            path === '/' ||
            path === '/select-store' ||
            path === '/projects' ||
            path === '/manage-stores' ||
            path === '/create-store' ||
            path === '/saeed/manage-stores' ||
            path.endsWith('/select-store') ||
            path.endsWith('/projects') ||
            path.endsWith('/manage-stores') ||
            path.endsWith('/create-store')
        );
    }, [location.pathname]);

    const effectiveActiveStore = isStoreManagementOrCreationPage ? undefined : activeStore;

    const [sharedAudits, setSharedAudits] = useState<any[]>([]);
    const [chatMessages, setChatMessages] = useState<any[]>([]);

    useEffect(() => {
        if (!activeStore?.id) {
            setSharedAudits([]);
            setChatMessages([]);
            return;
        }

        const storeKey = encodeURIComponent(activeStore.id);

        const unsubAudit = subscribePolling(
            () => cfFetch<{ success: boolean; audits: any[] }>(`/api/db/audits/${storeKey}`),
            (res) => {
                if (Array.isArray(res?.audits)) {
                    setSharedAudits(res.audits);
                }
            },
            30000,
            (err) => console.warn('[Notification] shared_audits polling notice:', err?.message || err)
        );

        const unsubChat = subscribePolling(
            () => cfFetch<{ success: boolean; messages: any[] }>(`/api/db/chat/${storeKey}`),
            (res) => {
                const list = (res?.messages || []).map((d: any) => ({
                    id: d.id,
                    senderId: d.sender_id ?? d.senderId,
                    receiverId: d.receiver_id ?? d.receiverId,
                    content: d.content,
                    createdAt: d.created_at ?? d.createdAt ?? new Date().toISOString()
                }));
                setChatMessages(list);
            },
            20000,
            (err) => console.warn('[Notification] chat_messages polling notice:', err?.message || err)
        );

        return () => {
            unsubAudit();
            unsubChat();
        };
    }, [activeStore?.id]);

    const inventoryAlerts = useMemo(() => {
        if (!settings) return [];
        
        const alerts: any[] = [];
        const products = settings.products || [];
        const auditAlertDays = settings.auditAlertDays || 30;
        const suppliers = settings.suppliers || [];
        
        const now = new Date();

        // 0. Shared Audit Sessions & Warehouse Responses (Category: 'audit', Link: '/inventory-audit')
        sharedAudits.forEach(audit => {
            if (audit.status === 'submitted') {
                alerts.push({
                    type: 'shared_audit_submitted',
                    category: 'audit',
                    id: `shared-audit-submitted-${audit.id}`,
                    title: `📬 تم تسليم جرد ميداني: ${audit.title || 'جلسة جرد'}`,
                    message: `قام مسؤول الجرد (${audit.managerName || 'المسؤول'}) بتسليم الكميات الفعلية للمستودع (${audit.warehouseName || 'الرئيسي'}). بانتظار مراجعتك والاعتماد المالي.`,
                    severity: 'warning',
                    link: '/inventory-audit',
                    date: audit.submittedAt || audit.createdAt || now.toISOString()
                });
            } else if (audit.status === 'rejected') {
                alerts.push({
                    type: 'shared_audit_rejected',
                    category: 'audit',
                    id: `shared-audit-rejected-${audit.id}`,
                    title: `❌ جلسة جرد مرفوضة: ${audit.title || 'جلسة جرد'}`,
                    message: `تم رفض الجرد وتسجيل السبب: ${audit.rejectReason || 'يرجى إعادة العد الفعلي'}.`,
                    severity: 'critical',
                    link: '/inventory-audit',
                    date: audit.rejectedAt || audit.createdAt || now.toISOString()
                });
            } else if (audit.status === 'pending') {
                alerts.push({
                    type: 'shared_audit_pending',
                    category: 'audit',
                    id: `shared-audit-pending-${audit.id}`,
                    title: `📋 جرد مفتوح بالمستودع: ${audit.title || 'جلسة جرد'}`,
                    message: `رابط الجرد النشط يعمل الآن في المستودع (${audit.warehouseName || 'الرئيسي'}) لحصر ${audit.items?.length || 0} صنف.`,
                    severity: 'info',
                    link: '/inventory-audit',
                    date: audit.createdAt || now.toISOString()
                });
            }
        });

        // 1. Check Low Stock, Audits & Expiry (Category: 'audit', Link: '/inventory-audit')
        products.forEach(p => {
            if (p.hasVariants && p.variants) {
                p.variants.forEach(v => {
                    const stock = v.stockQuantity ?? 0;
                    const minStock = v.minStockLevel || 0;
                    if (minStock > 0 && stock <= minStock) {
                        alerts.push({
                            type: 'low_stock',
                            category: 'audit',
                            id: `lowstock-${p.id}-${v.id}`,
                            title: 'مخزون منخفض',
                            message: `المنتج "${p.name} - ${Object.values(v.options || {}).join(' ')}" وصل للحد الأدنى (المتاح: ${stock})`,
                            severity: stock === 0 ? 'critical' : 'warning',
                            link: '/inventory-audit'
                        });
                    }
                    
                    // Expiry check for variants
                    if (v.expiryDate) {
                        const expDate = new Date(v.expiryDate);
                        const daysToExpiry = Math.ceil((expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                        if (daysToExpiry <= 30 && daysToExpiry > 0) {
                            alerts.push({
                                type: 'expiry',
                                category: 'audit',
                                id: `expiry-${p.id}-${v.id}`,
                                title: 'اقتراب تاريخ الانتهاء',
                                message: `المنتج "${p.name} - ${Object.values(v.options || {}).join(' ')}" سينتهي خلال ${daysToExpiry} يوم.`,
                                severity: daysToExpiry <= 7 ? 'critical' : 'warning',
                                link: '/inventory-audit'
                            });
                        } else if (daysToExpiry <= 0) {
                            alerts.push({
                                type: 'expiry_expired',
                                category: 'audit',
                                id: `expired-${p.id}-${v.id}`,
                                title: 'منتج منتهي الصلاحية',
                                message: `المنتج "${p.name} - ${Object.values(v.options || {}).join(' ')}" منتهي الصلاحية منذ ${Math.abs(daysToExpiry)} يوم.`,
                                severity: 'critical',
                                link: '/inventory-audit'
                            });
                        }
                    }
                });
            } else {
                const stock = p.stockQuantity ?? 0;
                const minStock = p.minStockLevel || 0;
                if (minStock > 0 && stock <= minStock) {
                    alerts.push({
                        type: 'low_stock',
                        category: 'audit',
                        id: `lowstock-${p.id}`,
                        title: 'مخزون منخفض',
                        message: `المنتج "${p.name}" وصل للحد الأدنى (المتاح: ${stock})`,
                        severity: stock === 0 ? 'critical' : 'warning',
                        link: '/inventory-audit'
                    });
                }

                // Expiry check for products
                if (p.expiryDate) {
                    const expDate = new Date(p.expiryDate);
                    const daysToExpiry = Math.ceil((expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                    if (daysToExpiry <= 30 && daysToExpiry > 0) {
                        alerts.push({
                            type: 'expiry',
                            category: 'audit',
                            id: `expiry-${p.id}`,
                            title: 'اقتراب تاريخ الانتهاء',
                            message: `المنتج "${p.name}" سينتهي خلال ${daysToExpiry} يوم.`,
                            severity: daysToExpiry <= 7 ? 'critical' : 'warning',
                            link: '/inventory-audit'
                        });
                    } else if (daysToExpiry <= 0) {
                        alerts.push({
                            type: 'expiry_expired',
                            category: 'audit',
                            id: `expired-${p.id}`,
                            title: 'منتج منتهي الصلاحية',
                            message: `المنتج "${p.name}" منتهي الصلاحية منذ ${Math.abs(daysToExpiry)} يوم.`,
                            severity: 'critical',
                            link: '/inventory-audit'
                        });
                    }
                }
            }

            const audits = p.lastAudited || {};
            const lastAuditDateStr = audits['all'] || Object.values(audits)[0];
            if (lastAuditDateStr) {
                const lastAuditDate = new Date(lastAuditDateStr);
                const diffTime = Math.abs(now.getTime() - lastAuditDate.getTime());
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                
                if (diffDays >= auditAlertDays) {
                    alerts.push({
                        type: 'audit_overdue',
                        category: 'audit',
                        id: `audit-${p.id}`,
                        title: 'جرد متأخر',
                        message: `المنتج "${p.name}" لم يتم جرده منذ ${diffDays} يوم.`,
                        severity: 'info',
                        link: '/inventory-audit'
                    });
                }
            }
        });

        // 2. Check Pending Orders (Category: 'orders', Link: '/orders')
        orders.forEach(order => {
            if (order.status === 'pending') {
                const orderDate = new Date(order.date);
                const hoursDiff = Math.abs(now.getTime() - orderDate.getTime()) / 36e5;
                if (hoursDiff >= 24) {
                    alerts.push({
                        type: 'pending_order',
                        category: 'orders',
                        id: `pending-${order.id}`,
                        title: 'أوردر معلق متأخر',
                        message: `الأوردر #${order.orderNumber || order.id.slice(-6)} ينتظر التأكيد منذ ${Math.floor(hoursDiff)} ساعة.`,
                        severity: 'warning',
                        link: '/orders'
                    });
                }
            }
        });

        // 3. Check High Supplier Debts (Category: 'finance', Link: '/treasury')
        suppliers.forEach(sup => {
            if ((sup.balance || 0) >= 5000) {
                alerts.push({
                    type: 'supplier_debt',
                    category: 'finance',
                    id: `debt-${sup.id}`,
                    title: 'مديونية مورد مرتفعة',
                    message: `المورد "${sup.name}" لديه مديونية مستحقة بقيمة ${(sup.balance ?? 0).toLocaleString()} ج.م`,
                    severity: 'warning',
                    link: '/treasury'
                });
            }
        });

        // 4. Check High Cash Holder Balances (Category: 'finance', Link: '/treasury')
        const cashHolders = settings.cashHolders || [];
        const groupedHolders = new Map<string, { userName: string, totalBalance: number, ids: string[] }>();
        cashHolders.forEach(ch => {
            const norm = normalizeName(ch.userName);
            const current = groupedHolders.get(norm);
            if (current) {
                current.totalBalance += (ch.currentBalance || 0);
                current.ids.push(ch.userId);
            } else {
                groupedHolders.set(norm, {
                    userName: ch.userName,
                    totalBalance: ch.currentBalance || 0,
                    ids: [ch.userId]
                });
            }
        });

        groupedHolders.forEach((data, normName) => {
            if (data.totalBalance >= 5000) {
                const isPartner = settings.partners?.some(p => normalizeName(p.name) === normName);
                const titleRole = isPartner ? 'الشريك' : 'الموظف';
                alerts.push({
                    type: 'cash_balance',
                    category: 'finance',
                    id: `cash-group-${normName}`,
                    title: 'عهدة نقدية مرتفعة',
                    message: `${titleRole} "${data.userName.replace(/\s*\((شريك|موظف|المدير|شريكه|partner|employee|admin)\)/gi, '')}" يحمل عهدة نقدية كبيرة بقيمة ${(data.totalBalance ?? 0).toLocaleString()} ج.م`,
                    severity: 'warning',
                    link: '/treasury'
                });
            }
        });

        // 5. Check Abandoned Carts (Category: 'orders', Link: '/orders')
        const abandonedCarts = settings.abandonedCarts || [];
        abandonedCarts.forEach(cart => {
            if ((cart.totalValue || 0) >= 2000) {
                const cartDate = new Date(cart.date);
                const hoursDiff = Math.abs(now.getTime() - cartDate.getTime()) / 36e5;
                if (hoursDiff <= 48) { // Only alert for recent ones
                    alerts.push({
                        type: 'abandoned_cart',
                        category: 'orders',
                        id: `abandoned-${cart.id}`,
                        title: 'سلة متروكة هامة',
                        message: `العميل "${cart.customerName}" ترك سلة بقيمة ${(cart.totalValue ?? 0).toLocaleString()} ج.م`,
                        severity: 'info',
                        link: '/orders'
                    });
                }
            }
        });

        // 6. Check Team Chat Messages (Category: 'messages', Link: '/team-chat')
        if (chatMessages && chatMessages.length > 0) {
            const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
            const recentTeamMsgs = chatMessages.filter(m => {
                const mDate = new Date(m.createdAt);
                return mDate >= last24h && m.senderId !== currentUser?.phone;
            });

            if (recentTeamMsgs.length > 0) {
                const sortedMsgs = [...recentTeamMsgs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                sortedMsgs.slice(0, 5).forEach((msg, idx) => {
                    alerts.push({
                        type: 'team_message',
                        category: 'messages',
                        id: `chat-msg-${msg.id || idx}`,
                        title: '💬 رسالة جديدة من طاقم العمل',
                        message: msg.content ? (msg.content.length > 60 ? msg.content.substring(0, 60) + '...' : msg.content) : 'رسالة جديدة في دردشة الفريق',
                        severity: 'info',
                        link: '/team-chat',
                        date: msg.createdAt
                    });
                });
            }
        }

        return alerts;
    }, [settings, orders, sharedAudits, chatMessages, currentUser]);

    const mainLocation = useLocation();
    const requiredOwnerPerm = getOwnerRouteRequiredPermission(mainLocation.pathname);
    const isOwnerRestrictedOnRoute = !hasEffectiveOwnerPermission(
        settings,
        requiredOwnerPerm,
        Boolean(currentUser?.isAdmin || impersonatingFromAdmin)
    );

    return (
        <div className="flex flex-col h-screen bg-[#f6f7f5] dark:bg-[#0b1210] text-slate-900 dark:text-slate-50 transition-colors duration-300 overflow-hidden relative" dir="rtl">
            {/* Immersive Floating Ambient Glow Elements */}
            <div className="absolute top-[-12%] right-[-8%] w-[42vw] h-[42vw] rounded-full bg-emerald-500/5 dark:bg-emerald-500/10 blur-[130px] pointer-events-none z-0" />
            <div className="absolute bottom-[-16%] left-[-10%] w-[38vw] h-[38vw] rounded-full bg-lime-500/5 dark:bg-lime-500/8 blur-[140px] pointer-events-none z-0" />

            <div className="relative z-10 flex flex-col h-full min-h-0 overflow-hidden">
                {impersonatingFromAdmin && (
                    <div className="no-print shrink-0 bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950 text-white px-4 py-2 border-b border-indigo-400/30 flex items-center justify-between gap-3 flex-wrap text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/30 font-black shrink-0">
                                <Wrench size={12} />
                                وضع الدعم الفني
                            </span>
                            <span className="font-bold truncate">
                                تتصفح الآن حساب: <strong className="text-emerald-300">{currentUser?.fullName}</strong>
                                {activeStore?.name ? ` — متجر: ${activeStore.name}` : ''}
                            </span>
                            {(currentUser?.isBanned || activeStore?.isBanned) && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/30 text-rose-200 border border-rose-400/40 font-black shrink-0">
                                    ⛔ {currentUser?.isBanned ? 'حساب المالك محظور' : 'المتجر موقوف إدارياً'}
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => onExitImpersonation(`/saeed?tab=support${activeStore?.id ? `&storeId=${encodeURIComponent(activeStore.id)}` : ''}`)}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-black transition-all cursor-pointer"
                            >
                                <Wrench size={12} />
                                <span>تشخيص وإصلاح هذا المتجر</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => onExitImpersonation('/saeed/manage-stores')}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black transition-all cursor-pointer"
                            >
                                <ArrowRight size={12} />
                                <span>العودة للوحة الإدارة</span>
                            </button>
                        </div>
                    </div>
                )}
                <div className="no-print shrink-0">
                    <Header 
                        currentUser={currentUser} 
                        onLogout={handleLogout} 
                        onToggleSidebar={() => setSidebarOpen(true)} 
                        isDesktopSidebarCollapsed={isDesktopCollapsed}
                        onToggleDesktopSidebar={toggleDesktopSidebar}
                        theme={theme} 
                        setTheme={setTheme} 
                        activeStore={effectiveActiveStore} 
                        forceSync={forceSync}
                        saveStatus={saveStatus}
                        saveMessage={saveMessage}
                        inventoryAlerts={isStoreManagementOrCreationPage ? [] : inventoryAlerts}
                        onOpenShippingCalculator={() => setIsShippingCalculatorOpen(true)}
                        isStoreVerified={isStoreVerified(settings)}
                        verificationTier={getStoreVerificationTier(settings)}
                    />
                </div>
                <div className="flex flex-1 min-h-0 overflow-hidden relative">
                    {!isStoreManagementOrCreationPage && (
                        <div className="no-print h-full flex shrink-0">
                            <Sidebar 
                                activeStore={activeStore} 
                                settings={settings} 
                                isOpen={isSidebarOpen} 
                                onClose={() => setSidebarOpen(false)} 
                                isDesktopCollapsed={isDesktopCollapsed}
                                onToggleDesktopCollapse={toggleDesktopSidebar}
                                pendingRequestsCounts={pendingRequestsCounts}
                                isAdmin={Boolean(currentUser?.isAdmin)}
                                isImpersonating={Boolean(impersonatingFromAdmin)}
                            />
                        </div>
                    )}
                    <main className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6 pb-24 md:pb-6 no-scrollbar relative print:overflow-visible print:h-auto print:static">
                        {isOwnerRestrictedOnRoute ? (
                            <div className="max-w-lg mx-auto my-12 p-8 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 shadow-sm text-center space-y-4">
                                <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center">
                                    <ShieldAlert size={28} />
                                </div>
                                <h2 className="text-lg font-black text-slate-900 dark:text-white">تم تقييد الوصول لهذا القسم من إدارة المنصة</h2>
                                <p className="text-xs font-bold text-slate-500 dark:text-slate-400 leading-relaxed">
                                    صلاحية الوصول إلى هذه الشاشة غير مفعلة حالياً لحساب المالك على متجر «{activeStore?.name || ''}». تواصل مع إدارة المنصة لإعادة تفعيلها.
                                </p>
                                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                                    <Link
                                        to="/select-store"
                                        className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-black"
                                    >
                                        قائمة المتاجر
                                    </Link>
                                    {activeStore?.id && (
                                        <Link
                                            to={`/store/${activeStore.id}/subscription`}
                                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black"
                                        >
                                            الاشتراك والتوثيق
                                        </Link>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <Outlet />
                        )}
                    </main>
                    {!isStoreManagementOrCreationPage && (
                        <div className="no-print">
                            <MobileNavigation activeStoreId={activeStore?.id} />
                        </div>
                    )}
                </div>
            </div>
            {settings && !isStoreManagementOrCreationPage && (
                <ShippingCalculatorWidget 
                    settings={settings} 
                    isOpen={isShippingCalculatorOpen} 
                    onClose={() => setIsShippingCalculatorOpen(false)} 
                />
            )}
        </div>
    );
};

const AdminLayout = ({ currentUser, handleLogout, theme, setTheme, isInitialLoad, allStoresData, users, impersonatingFromAdmin, activeStoreId, onAdminPasswordSuccess }: any) => {
    const location = useLocation();
    const searchParams = new URLSearchParams(location.search);
    const currentTab = searchParams.get('tab') || 'dashboard';

    const validStoreIds = useMemo(() => {
        const ids = new Set<string>();
        (users || []).forEach((u: any) => {
            (u.stores || []).forEach((s: any) => {
                if (s?.id) ids.add(s.id);
            });
        });
        return ids;
    }, [users]);

    const pendingFinancialCount = useMemo(() => {
        let count = 0;
        Object.entries(allStoresData || {}).forEach(([storeId, storeData]: [string, any]) => {
            if (validStoreIds.size > 0 && !validStoreIds.has(storeId)) return;
            storeData?.wallet?.transactions?.forEach((t: any) => {
                if (t?.status === 'pending' && !String(t?.id || '').startsWith('WF-')) {
                    count++;
                }
            });
        });
        return count;
    }, [allStoresData, validStoreIds]);

    const pendingVerificationCount = useMemo(() => {
        let count = 0;
        Object.entries(allStoresData || {}).forEach(([storeId, storeData]: [string, any]) => {
            if (validStoreIds.size > 0 && !validStoreIds.has(storeId)) return;
            if (storeData?.settings?.commerceState?.verification?.status === 'pending') {
                count++;
            }
        });
        return count;
    }, [allStoresData, validStoreIds]);

    if (isInitialLoad) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-100 dark:bg-[#030712] text-slate-900 dark:text-slate-100" dir="rtl">
                <div className="flex flex-col items-center gap-3">
                    <Loader2 className="animate-spin text-indigo-500" size={36} />
                    <p className="text-sm font-bold text-slate-500 dark:text-slate-400">جاري تحميل لوحة الإدارة...</p>
                </div>
            </div>
        );
    }
    if (!currentUser) {
        return <AdminSecretLoginGate onPasswordSuccess={onAdminPasswordSuccess} />;
    }
    if (!currentUser.isAdmin) {
        if (impersonatingFromAdmin) {
            return <Navigate to={activeStoreId ? `/store/${activeStoreId}/dashboard` : '/manage-stores'} replace />;
        }
        return <AdminSecretLoginGate onPasswordSuccess={onAdminPasswordSuccess} currentMerchantUser={currentUser} />;
    }

    const isStoresHub = location.pathname === '/saeed/manage-stores' || location.pathname === '/saeed/select-store' || location.pathname === '/saeed/projects';
    const isAdminRoot = location.pathname === '/saeed';
    const isAccountSettings = location.pathname === '/saeed/account-settings';

    const currentSubTab = searchParams.get('subtab') || '';

    const navItems = [
        { label: 'متاجر المنصة', to: '/saeed/manage-stores', icon: <StoreIcon size={14} />, active: isStoresHub },
        { label: 'نظرة عامة والتحليلات', to: '/saeed?tab=dashboard', icon: <LayoutDashboard size={14} />, active: isAdminRoot && currentTab === 'dashboard' },
        { label: 'توثيق المتاجر (مدى الحياة)', to: '/saeed?tab=commercial&subtab=verification', icon: <BadgeCheck size={14} />, active: isAdminRoot && currentTab === 'commercial' && currentSubTab === 'verification', badge: pendingVerificationCount },
        { label: 'الباقات والكوتا والباقات الخاصة', to: '/saeed?tab=commercial&subtab=pricing', icon: <Layers size={14} />, active: isAdminRoot && currentTab === 'commercial' && currentSubTab !== 'verification' },
        { label: 'الصلاحيات الحصرية والرقابة', to: '/saeed?tab=exclusive_controls', icon: <ShieldAlert size={14} />, active: isAdminRoot && currentTab === 'exclusive_controls', badge: pendingFinancialCount },
        { label: 'المستخدمين والتجار', to: '/saeed?tab=users', icon: <Users size={14} />, active: isAdminRoot && currentTab === 'users' },
        { label: 'المحافظ والأرصدة', to: '/saeed?tab=stores', icon: <WalletIcon size={14} />, active: isAdminRoot && currentTab === 'stores' },
        { label: 'الطلبات المالية', to: '/saeed?tab=financial', icon: <TrendingUp size={14} />, active: isAdminRoot && currentTab === 'financial', badge: pendingFinancialCount },
        { label: 'الرسوم والعمولات', to: '/saeed?tab=fee_settings', icon: <SettingsIcon size={14} />, active: isAdminRoot && currentTab === 'fee_settings' },
        { label: 'البريد والبنية السحابية', to: '/saeed?tab=infrastructure', icon: <SettingsIcon size={14} />, active: isAdminRoot && currentTab === 'infrastructure' },
        { label: 'الدعم الفني وحل المشاكل', to: '/saeed?tab=support', icon: <Wrench size={14} />, active: isAdminRoot && currentTab === 'support' },
        { label: 'ترحيل المستخدمين', to: '/saeed?tab=user_migration', icon: <ShieldAlert size={14} />, active: isAdminRoot && currentTab === 'user_migration' },
        { label: 'صيانة وإبادة البيانات', to: '/saeed?tab=danger_zone', icon: <AlertTriangle size={14} />, active: isAdminRoot && currentTab === 'danger_zone', danger: true },
        { label: 'إعدادات الحساب', to: '/saeed/account-settings', icon: <UserCog size={14} />, active: isAccountSettings },
    ];

    return (
        <div className="flex flex-col h-screen bg-slate-100 dark:bg-[#030712] text-slate-900 dark:text-slate-50 overflow-hidden relative" dir="rtl">
            {/* Floating Ambient Glow Elements */}
            <div className="absolute top-[-5%] right-[-5%] w-[45vw] h-[45vw] rounded-full bg-indigo-500/10 dark:bg-indigo-500/15 blur-[120px] pointer-events-none z-0 animate-ambient-pulse" />
            <div className="absolute bottom-[-10%] left-[-10%] w-[50vw] h-[50vw] rounded-full bg-purple-500/8 dark:bg-purple-500/12 blur-[140px] pointer-events-none z-0 animate-ambient-pulse-slow" />
            
            <div className="relative z-10 flex flex-col h-full overflow-hidden">
                <Header currentUser={currentUser} onLogout={handleLogout} theme={theme} setTheme={setTheme} onToggleSidebar={() => {}} />
                
                {/* System-Wide Admin Command Navigation Bar */}
                <nav aria-label="تنقل تحكم المنظومة" className="bg-white/90 dark:bg-slate-950/90 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.08] px-4 md:px-6 py-2.5 shrink-0">
                    <div className="max-w-7xl mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
                        <span className="hidden lg:inline-flex items-center gap-1.5 text-[11px] font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/60 px-2.5 py-1.5 rounded-xl shrink-0">
                            <ShieldAlert size={13} />
                            تحكم المنظومة
                        </span>
                        {navItems.map((item) => (
                            <Link
                                key={item.to}
                                to={item.to}
                                className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 border ${
                                    item.active
                                        ? item.danger
                                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                            : 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600 shadow-sm'
                                        : item.danger
                                            ? 'bg-rose-50/70 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300 border-rose-200/70 dark:border-rose-900/40 hover:bg-rose-100 dark:hover:bg-rose-900/40'
                                            : 'bg-slate-50/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {item.icon}
                                <span>{item.label}</span>
                                {item.badge !== undefined && item.badge > 0 && (
                                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-black tabular-nums rounded-full bg-rose-500 text-white shadow-xs">
                                        {item.badge}
                                    </span>
                                )}
                            </Link>
                        ))}
                    </div>
                </nav>

                <main className="flex-1 overflow-y-auto p-4 md:p-6 no-scrollbar relative">
                    <Outlet />
                </main>
            </div>
        </div>
    );
};

const EmployeeLayoutWrapper = ({ children, isEmployeeSession, ...props }: any) => {
    if (!props.currentUser || !isEmployeeSession) {
        return <Navigate to="/employee-login" replace />;
    }
    const storeInOwner = props.storeOwner?.stores?.find((s: any) => s.id === props.activeStoreId);
    if (props.storeOwner?.isBanned || storeInOwner?.isBanned) {
        return (
            <SuspendedAccountSupportScreen
                mode="employee"
                currentUser={props.currentUser}
                activeStore={storeInOwner}
                onLogout={props.onLogout}
            />
        );
    }
    return <EmployeeLayout currentUser={props.currentUser} {...props}>{children}</EmployeeLayout>;
};
const EmployeePermissionRoute = ({ currentUser, permission, children }: { currentUser: User | null; permission: Permission; children: React.ReactNode }) => {
    const hasPermission = Boolean(currentUser?.isAdmin || currentUser?.permissions?.includes(permission));
    if (!currentUser) return <Navigate to="/employee-login" replace />;
    if (!hasPermission) return <Navigate to="/employee/dashboard" replace />;
    return <>{children}</>;
};
function autoHealProducts(products: Product[] = [], warehouses: Warehouse[] = []): Product[] {
    const warehouseIds = warehouses.map(w => w.id);
    const defaultWhId = warehouseIds[0];
    if (!defaultWhId || !products || products.length === 0) return products;

    let arrayChanged = false;
    const updated = products.map(p => {
        if (p.hasVariants && p.variants) {
            let varArrayChanged = false;
            const updatedVariants = p.variants.map(v => {
                let whStock = { ...(v.warehouseStock || {}) };
                let whChanged = false;
                Object.keys(whStock).forEach(whId => {
                    if (!warehouseIds.includes(whId)) {
                        delete whStock[whId];
                        whChanged = true;
                    }
                });
                const dist = Object.values(whStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
                const target = Number(v.stockQuantity !== undefined ? v.stockQuantity : (v.stock || 0));
                if (dist !== target || !v.warehouseStock || Object.keys(v.warehouseStock).length === 0 || whChanged) {
                    const gap = target - dist;
                    whStock[defaultWhId] = Math.max(0, (Number(whStock[defaultWhId]) || 0) + gap);
                    const newDist = Object.values(whStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
                    return {
                        ...v,
                        warehouseStock: whStock,
                        stockQuantity: newDist,
                        stock: newDist
                    };
                }
                return v;
            });
            varArrayChanged = updatedVariants.some((v, i) => v !== p.variants![i]);
            if (varArrayChanged) {
                arrayChanged = true;
                const totalFromVariants = updatedVariants.reduce((t, v) => t + (v.stockQuantity || 0), 0);
                return {
                    ...p,
                    variants: updatedVariants,
                    stockQuantity: totalFromVariants,
                    stock: totalFromVariants,
                    inStock: totalFromVariants > 0
                };
            }
            return p;
        } else {
            let whStock = { ...(p.warehouseStock || {}) };
            let whChanged = false;
            Object.keys(whStock).forEach(whId => {
                if (!warehouseIds.includes(whId)) {
                    delete whStock[whId];
                    whChanged = true;
                }
            });
            const dist = Object.values(whStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
            const target = Number(p.stockQuantity !== undefined ? p.stockQuantity : (p.stock || 0));
            if (dist !== target || !p.warehouseStock || Object.keys(p.warehouseStock).length === 0 || whChanged) {
                const gap = target - dist;
                whStock[defaultWhId] = Math.max(0, (Number(whStock[defaultWhId]) || 0) + gap);
                const newDist = Object.values(whStock).reduce((sum, val) => sum + (Number(val) || 0), 0);
                arrayChanged = true;
                return {
                    ...p,
                    warehouseStock: whStock,
                    stockQuantity: newDist,
                    stock: newDist,
                    inStock: newDist > 0
                };
            }
            return p;
        }
    });

    return arrayChanged ? updated : products;
}

function sanitizeData(storeData: StoreData): StoreData {
    if (!storeData) return storeData;

    const isoDateRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/; 
    let hasChanges = false;

    let sanitizedSettings = storeData.settings;
    if (sanitizedSettings?.products) {
        const migrated = migrateLegacyProductMerchantLinks(
            sanitizedSettings.products,
            sanitizedSettings.suppliers,
            sanitizedSettings.partners
        );
        if (migrated.changed) {
            hasChanges = true;
            sanitizedSettings = { ...sanitizedSettings, products: migrated.products };
        }
        const healedProducts = autoHealProducts(sanitizedSettings.products, sanitizedSettings.warehouses || []);
        let mediaNormalized = false;
        const normalizedProducts = healedProducts.map(p => {
            const finalThumb = p.thumbnail || (Array.isArray(p.images) && p.images[0]) || '';
            const finalImages = (Array.isArray(p.images) && p.images.length > 0) ? p.images : (finalThumb ? [finalThumb] : []);
            if (p.thumbnail !== finalThumb || (Array.isArray(p.images) && p.images.length !== finalImages.length)) {
                mediaNormalized = true;
                return { ...p, thumbnail: finalThumb, images: finalImages };
            }
            return p;
        });
        if (healedProducts !== sanitizedSettings.products || mediaNormalized) {
            hasChanges = true;
            sanitizedSettings = { ...sanitizedSettings, products: normalizedProducts };
        }
    }

    if (sanitizedSettings?.suppliers) {
        const rawSuppliers = sanitizedSettings.suppliers;
        const cleanedSuppliers = sanitizeSuppliersList(rawSuppliers);
        if (cleanedSuppliers.length !== rawSuppliers.length) {
            hasChanges = true;
            sanitizedSettings = { ...sanitizedSettings, suppliers: cleanedSuppliers };
        }
    }

    const fixDate = (dateString: string): string | null => {
        if (!dateString || typeof dateString !== 'string') return null;
        if (isoDateRegex.test(dateString)) return null;
        
        const parsedDate = new Date(dateString);
        if (isNaN(parsedDate.getTime()) || /[٠-٩]/.test(dateString)) {
            hasChanges = true;
            return new Date().toISOString();
        } else {
            hasChanges = true;
            return parsedDate.toISOString();
        }
    };
    
    const sanitizedTransactions = storeData.wallet?.transactions?.map(tx => {
        const fixedDate = fixDate(tx.date);
        return fixedDate ? { ...tx, date: fixedDate } : tx;
    });

    const sanitizedOrders = storeData.orders?.map(order => {
        const fixedDate = fixDate(order.date);
        return fixedDate ? { ...order, date: fixedDate } : order;
    });

    if (hasChanges) {
        return {
            ...storeData,
            settings: sanitizedSettings || storeData.settings || INITIAL_SETTINGS,
            wallet: {
                ...(storeData.wallet || {balance: 0, transactions: []}),
                transactions: sanitizedTransactions || storeData.wallet?.transactions || []
            },
            orders: sanitizedOrders || storeData.orders || [],
            quotations: storeData.quotations || [],
        };
    }

    return storeData;
}

// -------------------------------------------------------------------------------------------------
// تم سحب المكونات الداخلية للخارج لمنع إعادة البناء وتدمير واجهة المستخدم (The Flicker Fix)
// -------------------------------------------------------------------------------------------------
const OwnerLayoutWrapper = ({
    currentUser,
    setCurrentUser,
    users,
    setUsers,
    isEmployeeSession,
    welcomeScreenShown,
    setWelcomeScreenShown,
    handleLogout,
    isSidebarOpen,
    setIsSidebarOpen,
    activeStore,
    activeStoreId,
    handleSetActiveStore,
    settings,
    orders = [],
    theme,
    setTheme,
    forceSync,
    saveStatus,
    saveMessage,
    isShippingCalculatorOpen,
    setIsShippingCalculatorOpen,
    isInitialLoad,
    impersonatingFromAdmin,
    onExitImpersonation
}: any) => {
    const location = useLocation();
    const { storeId: urlStoreId } = useParams();

    const [allPartnerRequests, setAllPartnerRequests] = useState<db.PartnerPortalRequest[]>([]);

    useEffect(() => {
        if (!activeStoreId) {
            setAllPartnerRequests([]);
            return;
        }
        const unsub = subscribePolling(
            () => db.getPartnerRequests(activeStoreId),
            (list) => {
                setAllPartnerRequests(
                    (list || []).map((r) => ({
                        ...r,
                        partnerId: String(r.partnerId || (r as any).merchantId || ''),
                        partnerName: String(r.partnerName || (r as any).merchantName || '')
                    }))
                );
            },
            12000,
            (err) => console.warn('[Notification] request polling error:', err?.message || err)
        );
        return () => unsub();
    }, [activeStoreId]);

    const pendingRequestsCounts = useMemo(() => {
        const merchantReqs = allPartnerRequests.filter(r => {
            return r.status === 'pending' && (
                r.id?.startsWith('REQ-M-') || 
                r.isMerchantRequest === true || 
                (r.typeArabic && r.typeArabic.includes('الموكل')) ||
                (r.partnerId && (r.partnerId.startsWith('m_') || r.partnerId.startsWith('sup_')))
            );
        });
        
        const partnerReqs = allPartnerRequests.filter(r => {
            const isMerchant = r.id?.startsWith('REQ-M-') || 
                               r.isMerchantRequest === true || 
                               (r.typeArabic && r.typeArabic.includes('الموكل')) ||
                               (r.partnerId && (r.partnerId.startsWith('m_') || r.partnerId.startsWith('sup_')));
            return r.status === 'pending' && !isMerchant;
        });

        return {
            merchants: merchantReqs.length,
            partners: partnerReqs.length
        };
    }, [allPartnerRequests]);

    useEffect(() => {
        if (urlStoreId && urlStoreId !== activeStoreId) {
            handleSetActiveStore(urlStoreId);
        }
    }, [urlStoreId, activeStoreId, handleSetActiveStore]);

    useEffect(() => {
        if (!welcomeScreenShown && settings && !isInitialLoad && currentUser) {
            // Preload the sound immediately when settings are available
            const confettiSettings = settings?.confettiSettings;
            const soundMap: any = {
                standard: 'https://assets.mixkit.co/active_storage/sfx/2013/2013-preview.mp3',
                cash: 'https://assets.mixkit.co/active_storage/sfx/133/133-preview.mp3',
                success: 'https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3',
                trumpet: 'https://assets.mixkit.co/active_storage/sfx/2017/2017-preview.mp3',
                fireworks: 'https://assets.mixkit.co/active_storage/sfx/619/619-preview.mp3',
                magic: 'https://assets.mixkit.co/active_storage/sfx/2571/2571-preview.mp3',
                modern_shine: 'https://assets.mixkit.co/active_storage/sfx/2567/2567-preview.mp3',
                pro_chime: 'https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3',
                future_ui: 'https://assets.mixkit.co/active_storage/sfx/2357/2357-preview.mp3',
                soft_welcome: 'https://assets.mixkit.co/active_storage/sfx/2003/2003-preview.mp3',
                tech_rise: 'https://assets.mixkit.co/active_storage/sfx/611/611-preview.mp3'
            };
            const selectedType = confettiSettings?.welcomeSoundType || 'standard';
            const soundUrl = soundMap[selectedType] || soundMap.standard;
            const welcomeAudio = new Audio(soundUrl);
            welcomeAudio.preload = 'auto';
            welcomeAudio.volume = confettiSettings?.soundVolume ?? 0.3;

            // Loading sound logic
            let loadingAudio: HTMLAudioElement | null = null;
            if (confettiSettings?.enableLoadingSound !== false) {
                loadingAudio = new Audio('https://assets.mixkit.co/active_storage/sfx/2569/2569-preview.mp3');
                loadingAudio.volume = (confettiSettings?.soundVolume ?? 0.3) * 0.5; // Slightly quieter
                loadingAudio.loop = true;
                loadingAudio.play().catch(() => {
                    // Fallback play if blocked
                    const playOnInteract = () => {
                        if (loadingAudio) loadingAudio.play().catch(() => {});
                        window.removeEventListener('mousedown', playOnInteract);
                    };
                    window.addEventListener('mousedown', playOnInteract);
                });
            }

            const timer = setTimeout(() => {
                // Stop loading sound
                if (loadingAudio) {
                    loadingAudio.pause();
                    loadingAudio = null;
                }

                setWelcomeScreenShown(true);
                
                if (confettiSettings?.enableWelcomeSound !== false && currentUser) {
                    const playWelcome = () => {
                        welcomeAudio.play().catch(() => {
                            // Fallback: play on first user interaction if blocked
                            const playOnInteract = () => {
                                welcomeAudio.play().catch(() => {});
                                window.removeEventListener('click', playOnInteract);
                            };
                            window.addEventListener('click', playOnInteract);
                        });
                    };
                    playWelcome();
                }
            }, 1800); // Slightly longer to ensure loading and visual impact
            
            return () => {
                clearTimeout(timer);
                if (loadingAudio) {
                    loadingAudio.pause();
                    loadingAudio = null;
                }
            };
        }
    }, [welcomeScreenShown, setWelcomeScreenShown, settings, currentUser, isInitialLoad]);

    // 1. While initial session load is in progress, show WelcomeLoader smoothly without redirecting prematurely
    if (isInitialLoad) {
        return (
            <WelcomeLoader 
                userName={currentUser?.fullName || ''} 
                userRole="جاري تحضير بيئة العمل..."
                storeName={activeStore?.name}
                storeSubdomain={activeStore?.subdomain}
                onFastPass={() => setWelcomeScreenShown(true)}
            />
        );
    }

    // 2. Routing checks after initial session resolution
    if (isEmployeeSession) {
        return <Navigate to="/employee/dashboard" replace />;
    }
    if (!currentUser) {
        return <Navigate to="/welcome" replace />;
    }

    // Enforce Merchant Account Ban (unless Platform Admin is impersonating for support)
    if (currentUser.isBanned && !currentUser.isAdmin && !impersonatingFromAdmin) {
        return (
            <SuspendedAccountSupportScreen
                mode="account"
                currentUser={currentUser}
                activeStore={activeStore}
                users={users}
                setCurrentUser={setCurrentUser}
                setUsers={setUsers}
                onLogout={handleLogout}
            />
        );
    }

    // Enforce Single Store Ban when inside a specific store route (unless Platform Admin)
    const isStoreSwitchRoute =
        location.pathname === '/manage-stores' ||
        location.pathname === '/select-store' ||
        location.pathname === '/projects' ||
        location.pathname === '/create-store' ||
        location.pathname === '/account-settings';

    if (activeStore?.isBanned && !isStoreSwitchRoute && !currentUser.isAdmin && !impersonatingFromAdmin) {
        return (
            <SuspendedAccountSupportScreen
                mode="store"
                currentUser={currentUser}
                activeStore={activeStore}
                users={users}
                setCurrentUser={setCurrentUser}
                setUsers={setUsers}
                onLogout={handleLogout}
            />
        );
    }

    const hasNoStores = !currentUser.stores || currentUser.stores.length === 0;

    if (hasNoStores && !currentUser.isAdmin) {
        if (location.pathname !== '/create-store') {
            return <Navigate to="/create-store" replace />;
        }
        return (
            <div className="bg-slate-100/70 dark:bg-gradient-to-b dark:from-slate-950 dark:to-[#111827] text-slate-800 dark:text-slate-200 min-h-screen" dir="rtl">
                <Header currentUser={currentUser} onLogout={handleLogout} onToggleSidebar={() => {}} theme={theme} setTheme={setTheme} />
                <main className="flex-1 p-4 md:p-6">
                    <Outlet />
                </main>
            </div>
        );
    }

    // 3. Render WelcomeLoader ONCE per user session
    if (!welcomeScreenShown) {
        return (
            <WelcomeLoader 
                userName={currentUser?.fullName || ''} 
                userRole={currentUser?.isAdmin ? 'المدير العام للمنصة' : (isEmployeeSession ? 'فريق العمليات' : 'مالك المتجر')}
                storeName={activeStore?.name}
                storeSubdomain={activeStore?.subdomain}
                onFastPass={() => setWelcomeScreenShown(true)}
            />
        );
    }

    return (
        <MainLayout 
            currentUser={currentUser} 
            handleLogout={handleLogout} 
            isSidebarOpen={isSidebarOpen} 
            setSidebarOpen={setIsSidebarOpen} 
            activeStore={activeStore} 
            settings={settings}
            orders={orders}
            theme={theme} 
            setTheme={setTheme} 
            forceSync={forceSync}
            saveStatus={saveStatus}
            saveMessage={saveMessage}
            isShippingCalculatorOpen={isShippingCalculatorOpen}
            setIsShippingCalculatorOpen={setIsShippingCalculatorOpen}
            pendingRequestsCounts={pendingRequestsCounts}
            impersonatingFromAdmin={impersonatingFromAdmin}
            onExitImpersonation={onExitImpersonation}
        />
    );
};

const CatchAllRedirect = ({ currentUser, isEmployeeSession, activeStoreId }: any) => {
    if (!currentUser) return <Navigate to="/owner-login" replace />;
    if (isEmployeeSession) return <Navigate to="/employee/dashboard" replace />;
    if (currentUser.isAdmin) return <Navigate to="/saeed" replace />;
    
    if (activeStoreId) {
        return <Navigate to={`/store/${activeStoreId}/dashboard`} replace />;
    }
    
    return <Navigate to="/select-store" replace />;
};
// -------------------------------------------------------------------------------------------------


export const AppComponent = () => {
    const [users, setUsers] = useState<User[]>([]);
    const [allStoresData, setAllStoresData] = useState<Record<string, StoreData>>({});
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [impersonatingFromAdmin, setImpersonatingFromAdmin] = useState<User | null>(() => {
        try {
            const raw = localStorage.getItem('admin_impersonation_origin');
            return raw ? (JSON.parse(raw) as User) : null;
        } catch {
            return null;
        }
    });
    const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
    const [isInitialLoad, setIsInitialLoad] = useState<boolean>(true);
    const [syncedSnapshot, setSyncedSnapshot] = useState<{ users: User[]; allStoresData: Record<string, StoreData>; } | null>(null);
    const [authChecked, setAuthChecked] = useState<boolean>(false);
    const [cart, setCart] = useState<OrderItem[]>(() => {
        try {
            const saved = localStorage.getItem('storefront_cart');
            return saved ? JSON.parse(saved) : [];
        } catch {
            return [];
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem('storefront_cart', JSON.stringify(cart));
        } catch (e) {}
    }, [cart]);
    const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
    const [isEmployeeSession, setIsEmployeeSession] = useState<boolean>(false);
    const enrichedCustomers = useMemo(() => {
        if (!activeStoreId || !allStoresData[activeStoreId]) return [];
        const store = allStoresData[activeStoreId];
        return computeEnrichedCustomers(store.orders || [], {}, store.customers || []);
    }, [activeStoreId, allStoresData]);
    const [theme, setTheme] = useState<string>(() => localStorage.getItem('theme') || 'light');
    const [showCongratsModal, setShowCongratsModal] = useState<boolean>(false);
    const [welcomeScreenShown, setWelcomeScreenShownState] = useState<boolean>(() => {
        try {
            return sessionStorage.getItem('welcomeScreenShown') === 'true';
        } catch {
            return false;
        }
    });

    const setWelcomeScreenShown = useCallback((shown: boolean) => {
        setWelcomeScreenShownState(shown);
        try {
            if (shown) {
                sessionStorage.setItem('welcomeScreenShown', 'true');
            } else {
                sessionStorage.removeItem('welcomeScreenShown');
            }
        } catch (e) {}
    }, []);
    const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'local_saved' | 'success' | 'pending' | 'error'>('idle');
    const [saveMessage, setSaveMessage] = useState('');
    const [isStandaloneStorefront, setIsStandaloneStorefront] = useState<boolean>(false);
    const [isStoreNotFound, setIsStoreNotFound] = useState<boolean>(false);
    const [isShippingCalculatorOpen, setIsShippingCalculatorOpen] = useState<boolean>(false);
    
    const [dbSyncMode, setDbSyncModeState] = useState<'manual' | 'auto'>(() => {
        const value = localStorage.getItem('dbSyncMode');
        return (value === 'auto' || value === 'manual') ? value : 'auto';
    });

    const setDbSyncMode = (mode: 'manual' | 'auto') => {
        localStorage.setItem('dbSyncMode', mode);
        setDbSyncModeState(mode);
        // Force state update to trigger listener changes
        window.dispatchEvent(new Event('storage'));
    };
    
    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const refreshDebounceTimers = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});
    const isRefreshing = useRef(false);
    const notifiedWhatsAppMessagesRef = useRef<Set<string>>(new Set());
    
    // Stable refs for unstable dependencies
    const refreshStoreDataRef = useRef<any>(null);
    const refreshGlobalDataRef = useRef<any>(null);
    const activeStoreRef = useRef<any>(null);
    const allStoresDataRef = useRef<any>(null);
    const knownOrderIdsRef = useRef<Set<string>>(new Set());
    const hasInitialOrdersLoadedRef = useRef<boolean>(false);
    const lastSyncedUsersSigRef = useRef<string | null>(null);
    const lastSyncedStoreSigRef = useRef<{ storeId: string; sig: string } | null>(null);
    const lastStoreMetaVersionRef = useRef<number | null>(null);
    const lastFullStoreRefreshAtRef = useRef<number>(0);
    
    // 2FA State
    const [userForOtp, setUserForOtp] = useState<User | null>(null);
    const [sessionInfoForOtp, setSessionInfoForOtp] = useState<{isEmployee: boolean, storeId: string} | null>(null);
    const [otpError, setOtpError] = useState<string>('');
    const [otpTargetEmail, setOtpTargetEmail] = useState<string>('');

    // PWA Install State
    const [installPrompt, setInstallPrompt] = useState<any>(null);
    const [isStandalone, setIsStandalone] = useState(window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true);
    const [isIos, setIsIos] = useState(false);
    
    const navigate = useNavigate();
    const location = useLocation();

    // تشغيل أصوات المأثرات التفاعلية لجميع أزار وتبويبات اللوحة تلقائياً وبشكل شيك جداً
    useEffect(() => {
        const handleGlobalClick = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            if (!target) return;

            // البحث عن أقرب عنصر قابل للنقر
            const clickable = target.closest('button, [role="button"], a, input[type="submit"], input[type="button"], select');
            if (!clickable) return;

            const textContent = (clickable.textContent || '').trim();
            const classList = clickable.className || '';
            
            // تصنيف الصوت ومستوى التفاعل
            const isDelete = classList.includes('delete') || 
                             classList.includes('trash') || 
                             classList.includes('remove') || 
                             classList.includes('clear') || 
                             textContent.includes('مسح') || 
                             textContent.includes('حذف') || 
                             textContent.includes('إلغاء');

            const isSuccess = classList.includes('success') || 
                              textContent.includes('حفظ') || 
                              textContent.includes('تأكيد') || 
                              textContent.includes('إضافة') || 
                              textContent.includes('نشر') ||
                              textContent.includes('إرسال') ||
                              textContent.includes('تفعيل') ||
                              textContent.includes('دفع') ||
                              textContent.includes('شحن');

            const isTabOrNav = classList.includes('tab') || 
                               classList.includes('nav') || 
                               clickable.tagName === 'A' || 
                               clickable.getAttribute('role') === 'tab' ||
                               clickable.closest('nav') ||
                               classList.includes('sidebar-link');

            if (isDelete) {
                audioSynth.playTone('warning');
            } else if (isSuccess) {
                audioSynth.playTone('success');
            } else if (isTabOrNav) {
                audioSynth.playTone('info'); // نغمة انسيابية وناعمة للتبويبات
            } else {
                audioSynth.playTone('click'); // نقرة هادئة للأزرار العادية
            }
        };

        document.addEventListener('click', handleGlobalClick, { capture: true });
        return () => {
            document.removeEventListener('click', handleGlobalClick, { capture: true });
        };
    }, []);

    // إغلاق القائمة تلقائياً عند تغيير المسار في الموبايل
    useEffect(() => {
        setIsSidebarOpen(false);
    }, [location.pathname]);

    // تتبع حالة الحفظ لمنع تداخل التحديثات اللحظية وحماية طابور الحفظ
    const isSavingRef = useRef(false);
    const isDirtyRef = useRef(false);
    const isFirstSyncAfterLoadRef = useRef(true);
    const pendingCloudSaveRef = useRef(false);
    const latestStateRef = useRef<{ users: User[], allStoresData: Record<string, StoreData>, activeStore: Store | undefined, activeStoreId: string }>({
        users,
        allStoresData,
        activeStore: undefined,
        activeStoreId
    });

    useEffect(() => {
        isSavingRef.current = (saveStatus === 'saving');
    }, [saveStatus]);

    const activeStore = useMemo(() => {
        if (!activeStoreId) return undefined;
        const owner = users.find(u => u.stores?.some(s => s.id === activeStoreId));
        return owner?.stores?.find(s => s.id === activeStoreId);
    }, [activeStoreId, users]);

    // Capture/update synced snapshot
    useEffect(() => {
        if (isInitialLoad) return;
        
        // When initial load is done, set the initial snapshot
        if (!syncedSnapshot && users.length > 0) {
            setSyncedSnapshot({
                users: JSON.parse(JSON.stringify(users)),
                allStoresData: JSON.parse(JSON.stringify(allStoresData))
            });
        }
    }, [isInitialLoad, users, allStoresData, syncedSnapshot]);

    useEffect(() => {
        if (saveStatus === 'success') {
            setSyncedSnapshot({
                users: JSON.parse(JSON.stringify(users)),
                allStoresData: JSON.parse(JSON.stringify(allStoresData))
            });
        }
    }, [saveStatus, users, allStoresData]);

    const getUnsavedChanges = (): any[] => {
        if (!syncedSnapshot || !activeStoreId) return [];

        const currentStore = allStoresData[activeStoreId];
        const snapStore = syncedSnapshot.allStoresData[activeStoreId];

        if (!currentStore) return [];

        const changes: any[] = [];

        const oldProducts = snapStore?.settings?.products || [];
        const newProducts = currentStore.settings?.products || [];

        const oldOrders = snapStore?.orders || [];
        const newOrders = currentStore.orders || [];

        const oldSuppliers = snapStore?.settings?.suppliers || [];
        const newSuppliers = currentStore.settings?.suppliers || [];

        const oldSupplyOrders = snapStore?.settings?.supplyOrders || [];
        const newSupplyOrders = currentStore.settings?.supplyOrders || [];

        const oldDiscountCodes = snapStore?.settings?.discountCodes || [];
        const newDiscountCodes = currentStore.settings?.discountCodes || [];

        const oldReviews = snapStore?.settings?.reviews || [];
        const newReviews = currentStore.settings?.reviews || [];

        const oldTreasury = snapStore?.treasury?.accounts || [];
        const newTreasury = currentStore.treasury?.accounts || [];

        const oldPartners = snapStore?.settings?.partners || [];
        const newPartners = currentStore.settings?.partners || [];

        const oldUsers = syncedSnapshot.users || [];
        const newUsers = users || [];

        // Products comparison
        newProducts.forEach(p => {
            const oldP = oldProducts.find(o => o.id === p.id);
            if (!oldP) {
                changes.push({ type: 'product', action: 'add', name: p.name });
            } else {
                if (oldP.name !== p.name || oldP.price !== p.price || oldP.costPrice !== p.costPrice || oldP.stockQuantity !== p.stockQuantity) {
                    changes.push({ type: 'product', action: 'modify', name: p.name });
                }
            }
        });
        oldProducts.forEach(p => {
            if (!newProducts.some(n => n.id === p.id)) {
                changes.push({ type: 'product', action: 'delete', name: p.name });
            }
        });

        // Orders comparison
        newOrders.forEach(o => {
            const oldO = oldOrders.find(oldItem => oldItem.id === o.id);
            if (!oldO) {
                changes.push({ type: 'order', action: 'add', name: `طلب #${o.id.slice(-6)}` });
            } else {
                if (oldO.status !== o.status || oldO.totalPrice !== o.totalPrice || (oldO.items || []).length !== (o.items || []).length) {
                    changes.push({ type: 'order', action: 'modify', name: `طلب #${o.id.slice(-6)}` });
                }
            }
        });
        oldOrders.forEach(o => {
            if (!newOrders.some(n => n.id === o.id)) {
                changes.push({ type: 'order', action: 'delete', name: `طلب #${o.id.slice(-6)}` });
            }
        });

        // Suppliers comparison
        newSuppliers.forEach(s => {
            const oldS = oldSuppliers.find(o => o.id === s.id);
            if (!oldS) {
                changes.push({ type: 'supplier', action: 'add', name: s.name });
            } else {
                if (oldS.name !== s.name || oldS.balance !== s.balance || oldS.phone !== s.phone) {
                    changes.push({ type: 'supplier', action: 'modify', name: s.name });
                }
            }
        });
        oldSuppliers.forEach(s => {
            if (!newSuppliers.some(n => n.id === s.id)) {
                changes.push({ type: 'supplier', action: 'delete', name: s.name });
            }
        });

        // Supply Orders comparison
        newSupplyOrders.forEach(so => {
            const oldSo = oldSupplyOrders.find(o => o.id === so.id);
            if (!oldSo) {
                changes.push({ type: 'supply_order', action: 'add', name: `فاتورة شراء #${so.orderNumber || so.id.slice(-6)}` });
            } else {
                if (oldSo.status !== so.status || oldSo.totalCost !== so.totalCost) {
                    changes.push({ type: 'supply_order', action: 'modify', name: `فاتورة شراء #${so.orderNumber || so.id.slice(-6)}` });
                }
            }
        });
        oldSupplyOrders.forEach(so => {
            if (!newSupplyOrders.some(n => n.id === so.id)) {
                changes.push({ type: 'supply_order', action: 'delete', name: `فاتورة شراء #${so.orderNumber || so.id.slice(-6)}` });
            }
        });

        // Discount Codes comparison
        newDiscountCodes.forEach(d => {
            const oldD = oldDiscountCodes.find(o => o.id === d.id);
            if (!oldD) {
                changes.push({ type: 'discount', action: 'add', name: d.code });
            } else {
                if (oldD.code !== d.code || oldD.value !== d.value || oldD.active !== d.active) {
                    changes.push({ type: 'discount', action: 'modify', name: d.code });
                }
            }
        });
        oldDiscountCodes.forEach(d => {
            if (!newDiscountCodes.some(n => n.id === d.id)) {
                changes.push({ type: 'discount', action: 'delete', name: d.code });
            }
        });

        // Reviews comparison
        newReviews.forEach(r => {
            const oldR = oldReviews.find(o => o.id === r.id);
            if (!oldR) {
                changes.push({ type: 'review', action: 'add', name: r.comment || `تقييم العميل ${r.customerName}` });
            } else {
                if (oldR.status !== r.status || oldR.rating !== r.rating) {
                    changes.push({ type: 'review', action: 'modify', name: r.comment || `تقييم العميل ${r.customerName}` });
                }
            }
        });
        oldReviews.forEach(r => {
            if (!newReviews.some(n => n.id === r.id)) {
                changes.push({ type: 'review', action: 'delete', name: r.comment || `تقييم العميل ${r.customerName}` });
            }
        });

        // Treasury comparison
        newTreasury.forEach(a => {
            const oldA = oldTreasury.find(o => o.id === a.id);
            if (!oldA) {
                changes.push({ type: 'treasury', action: 'add', name: a.name });
            } else if (oldA.balance !== a.balance) {
                changes.push({ type: 'treasury', action: 'modify', name: a.name });
            }
        });

        // Partners comparison
        newPartners.forEach(p => {
            const oldP = oldPartners.find(o => o.id === p.id);
            if (!oldP) {
                changes.push({ type: 'partner', action: 'add', name: p.name });
            } else if (oldP.balance !== p.balance) {
                changes.push({ type: 'partner', action: 'modify', name: p.name });
            }
        });

        // Users comparison
        newUsers.forEach(u => {
            const oldU = oldUsers.find(o => o.phone === u.phone);
            if (!oldU) {
                changes.push({ type: 'user', action: 'add', name: u.fullName });
            } else {
                if (oldU.fullName !== u.fullName || oldU.email !== u.email || oldU.isAdmin !== u.isAdmin || JSON.stringify(oldU.stores) !== JSON.stringify(u.stores)) {
                    changes.push({ type: 'user', action: 'modify', name: u.fullName });
                }
            }
        });
        oldUsers.forEach(u => {
            if (!newUsers.some(n => n.phone === u.phone)) {
                changes.push({ type: 'user', action: 'delete', name: u.fullName });
            }
        });

        // Settings comparison
        if (snapStore) {
            const keysToCompare = [
                'store_name', 'phone', 'address', 'currency', 'taxNumber', 'commercialRegister', 'shippingVatRate',
                'enableInsurance', 'enableInspection', 'enableReturnShipping', 'enableFlexShip', 'flexShipFee', 'flexShipCompanyFee',
                'enableReturnAfterPrice', 'enableExchangePrice', 'enableGlobalCod', 'insuranceFeePercent'
            ];
            const settingsChanged = keysToCompare.some(k => currentStore.settings?.[k as keyof Settings] !== snapStore.settings?.[k as keyof Settings]);
            if (settingsChanged) {
                changes.push({ type: 'settings', action: 'modify', name: 'الإعدادات العامة للمتجر' });
            }
        }

        return changes;
    };

    const normalizeAppSubdomain = (raw: unknown, fallbackStoreId: string): string => {
        const cleaned = String(raw || '')
            .trim()
            .toLowerCase()
            .replace(/\.abdomedi\.com.*$/i, '')
            .replace(/^https?:\/\//i, '')
            .replace(/[^a-z0-9-]/g, '')
            .replace(/-+/g, '-')
            .replace(/^-+|-+$/g, '');
        if (!cleaned) {
            const suffix = String(fallbackStoreId || '').replace(/[^a-z0-9]/gi, '').slice(-6).toLowerCase() || Math.floor(1000 + Math.random() * 9000).toString();
            return `store-${suffix}`;
        }
        if (/^\d+$/.test(cleaned) || cleaned.length < 3) {
            return `store-${cleaned}`;
        }
        return cleaned.slice(0, 30).replace(/-+$/g, '');
    };

    const isInvalidAppSubdomain = (raw: unknown): boolean => {
        const s = String(raw || '').trim();
        if (!s) return true;
        return /^-+|-+$|--|^\d+$/.test(s) || s.length < 3 || !/^[a-z0-9]([a-z0-9-]{1,28}[a-z0-9])?$/.test(s);
    };

    // Ensure every store has a valid subdomain and heal malformed ones (e.g. ---1128 -> store-1128)
    useEffect(() => {
        if (isInitialLoad || isRefreshing.current) return;
        
        let changed = false;
        const newAllStoresData = { ...allStoresData };
        
        Object.keys(newAllStoresData).forEach(storeId => {
            const data = newAllStoresData[storeId];
            if (!data || !data.settings) return;
            const currentSub = data.settings.subdomain;
            if ((!currentSub && !data.settings.isSubdomainFixed) || (currentSub && isInvalidAppSubdomain(currentSub))) {
                const owner = users.find(u => u.stores?.some(s => s.id === storeId));
                const storeMeta = owner?.stores?.find(s => s.id === storeId);
                const candidate = currentSub || storeMeta?.subdomain || '';
                const generatedSubdomain = normalizeAppSubdomain(candidate, storeId);
                
                if (generatedSubdomain && generatedSubdomain !== currentSub) {
                    newAllStoresData[storeId] = {
                        ...data,
                        settings: {
                            ...data.settings,
                            subdomain: generatedSubdomain,
                            isSubdomainFixed: true
                        }
                    };
                    changed = true;
                }
            }
        });
        
        if (changed) {
            setAllStoresData(newAllStoresData);
        }
    }, [allStoresData, isInitialLoad, users]);

    // Sync domains to users for ALL stores that have loaded data
    useEffect(() => {
        if (isInitialLoad || isRefreshing.current) return;

        const updateTimeout = setTimeout(() => {
            setUsers(prevUsers => {
                let changed = false;
                const newUsers = prevUsers.map(user => {
                    if (!user.stores) return user;
                    
                    let storesChanged = false;
                    const newStores = user.stores.map(store => {
                        const storeData = allStoresData[store.id];
                        
                        let currentCustomDomain = store.customDomain;
                        let currentSubdomain = store.subdomain;
                        
                        if (storeData && storeData.settings) {
                            currentCustomDomain = storeData.settings.customAppDomain || currentCustomDomain;
                            currentSubdomain = storeData.settings.subdomain || currentSubdomain;
                            if (storeData.settings.isSubdomainFixed && storeData.settings.subdomain) {
                                currentSubdomain = storeData.settings.subdomain;
                            }
                        }

                        if (!currentSubdomain || isInvalidAppSubdomain(currentSubdomain) || (!store.url || store.url.includes('wuitstore') || store.url.includes('---'))) {
                            currentSubdomain = normalizeAppSubdomain(currentSubdomain || store.name, store.id);
                        }
                        
                        let bestUrl = store.url;
                        if (currentCustomDomain) {
                            bestUrl = currentCustomDomain;
                        } else if (currentSubdomain) {
                            bestUrl = `${currentSubdomain}.abdomedi.com`;
                        }

                        if (
                            store.customDomain !== currentCustomDomain || 
                            store.subdomain !== currentSubdomain ||
                            store.url !== bestUrl
                        ) {
                            changed = true;
                            storesChanged = true;
                            return { 
                                ...store, 
                                customDomain: currentCustomDomain, 
                                subdomain: currentSubdomain,
                                url: bestUrl
                            };
                        }
                        return store;
                    });
                    
                    if (storesChanged) return { ...user, stores: newStores };
                    return user;
                });
                
                return changed ? newUsers : prevUsers;
            });
        }, 1000);

        return () => clearTimeout(updateTimeout);
    }, [allStoresData, isInitialLoad]);

    // Update browser tab title dynamically based on active store and current route
    useEffect(() => {
        const path = location.pathname;
        const isStorefrontRoute = isStandaloneStorefront || 
            path === '/' ||
            path.startsWith('/store') || 
            path.startsWith('/product') || 
            path.startsWith('/products') || 
            path.startsWith('/p/') || 
            path.startsWith('/cart') || 
            path.startsWith('/checkout') || 
            path.startsWith('/order-success');

        const currentSettings = (activeStoreId && allStoresData[activeStoreId]?.settings) || INITIAL_SETTINGS;
        const storeName = activeStore?.name || (currentSettings as any)?.storeName || (activeStore as any)?.settings?.storeName || 'المتجر الإلكتروني';

        if (isStorefrontRoute) {
            if (path.includes('/checkout')) {
                document.title = `إتمام الطلب | ${storeName}`;
            } else if (path.includes('/cart')) {
                document.title = `سلة المشتريات | ${storeName}`;
            } else if (path.includes('/order-success')) {
                document.title = `تم تأكيد طلبك بنجاح 🎉 | ${storeName}`;
            } else if (!path.includes('/product') && !path.includes('/p/')) {
                document.title = `${storeName} | المتجر الإلكتروني`;
            }
            return;
        }

        if (activeStore?.name) {
            document.title = `${activeStore.name} | لوحة التحكم`;
        } else {
            document.title = `لوحة التحكم | ${storeName}`;
        }
    }, [activeStore?.name, activeStoreId, allStoresData, isStandaloneStorefront, location.pathname]);

    const lastSyncedFraudStoreRef = useRef<string | null>(null);
    useEffect(() => {
        const currentBlacklist = activeStoreId
            ? ((allStoresData[activeStoreId]?.settings as any)?.fraudBlacklist as any[] | undefined)
            : undefined;
        setFraudShieldStoreContext(activeStoreId, currentBlacklist);
        setWebhookStoreContext(activeStoreId);
        void notificationService.setStoreContext(activeStoreId);

        if (activeStoreId && lastSyncedFraudStoreRef.current !== activeStoreId) {
            lastSyncedFraudStoreRef.current = activeStoreId;
            if (!Array.isArray(currentBlacklist)) {
                void fetchCloudBlacklist(activeStoreId);
            }
        } else if (!activeStoreId) {
            lastSyncedFraudStoreRef.current = null;
        }
    }, [activeStoreId, allStoresData]);

    // --- Aggressive Auto-Save Logic ---
    // 1. Instant local persistence to IndexedDB
    useEffect(() => {
        if (isInitialLoad || isRefreshing.current) return;

        const fastLocalSave = async () => {
            try {
                // Always save global users immediately locally
                await db.saveLocal('global', { users, loyaltyData: {} });
                
                // Save active store data immediately locally
                if (activeStoreId && allStoresData[activeStoreId]) {
                    await db.saveLocal(activeStoreId, allStoresData[activeStoreId]);
                }
                
                // Set status to local_saved to reassure the user, but don't overwrite if we are currently cloud-saving or in error
                setSaveStatus(prev => {
                    if (prev === 'saving' || prev === 'error') return prev;
                    return 'local_saved';
                });
            } catch (err) {
                console.warn('[LOCAL-SAVE] Quick local save failed:', err);
            }
        };

        const timer = setTimeout(fastLocalSave, 200); // 200ms for responsiveness
        return () => clearTimeout(timer);
    }, [users, allStoresData, activeStoreId, isInitialLoad]);

    // 2. Network sync debounce (Cloudflare D1)
    useEffect(() => {
        if (isInitialLoad) {
            isFirstSyncAfterLoadRef.current = true;
            return;
        }
        
        latestStateRef.current = { users, allStoresData, activeStore, activeStoreId };

        // Do not trigger a dirty cloud sync immediately on the first render when initial load completes
        if (isFirstSyncAfterLoadRef.current) {
            isFirstSyncAfterLoadRef.current = false;
            lastSyncedUsersSigRef.current = JSON.stringify(users);
            if (activeStoreId && allStoresData[activeStoreId]) {
                lastSyncedStoreSigRef.current = {
                    storeId: activeStoreId,
                    sig: JSON.stringify(allStoresData[activeStoreId])
                };
            }
            return;
        }

        if (isRefreshing.current) {
            isRefreshing.current = false; 
            return;
        }

        // Bypasses auto-cloud writes when in manual (local desktop) mode.
        if (dbSyncMode === 'manual') {
            setSaveStatus('local_saved');
            setSaveMessage('محفوظ محلياً (ديسك توب)');
            return;
        }

        if (saveStatus !== 'saving') {
            setSaveStatus('pending');
            setSaveMessage('تغييرات غير محفوظة...');
        }

        isDirtyRef.current = true;
        if (debounceTimer.current) clearTimeout(debounceTimer.current);

        const executeCloudSync = async () => {
            if (isSavingRef.current) {
                // If save is already in-flight, mark pending so the next batch is queued and never lost
                pendingCloudSaveRef.current = true;
                return;
            }

            const { users: curUsers, allStoresData: curAllStoresData, activeStore: curActiveStore, activeStoreId: curActiveStoreId } = latestStateRef.current;

            const usersSig = JSON.stringify(curUsers);
            const shouldSyncUsers = curUsers.length > 0 && usersSig !== lastSyncedUsersSigRef.current;

            let storeSig: string | null = null;
            let shouldSyncStore = false;
            const storeDataToSync = curActiveStoreId ? curAllStoresData[curActiveStoreId] : undefined;
            if (curActiveStoreId && storeDataToSync && curActiveStore) {
                const isUninitializedShell = !storeDataToSync.settings?.storeName &&
                    (!storeDataToSync.settings?.products || storeDataToSync.settings.products.length === 0) &&
                    (!storeDataToSync.orders || storeDataToSync.orders.length === 0);

                if (!isUninitializedShell) {
                    storeSig = JSON.stringify(storeDataToSync);
                    shouldSyncStore =
                        lastSyncedStoreSigRef.current?.storeId !== curActiveStoreId ||
                        lastSyncedStoreSigRef.current?.sig !== storeSig;
                }
            }

            if (!shouldSyncUsers && !shouldSyncStore) {
                isDirtyRef.current = false;
                setSaveStatus('idle');
                return;
            }

            isSavingRef.current = true;
            setSaveStatus('saving');
            setSaveMessage('جاري المزامنة مع السحاب...');

            try {
                const syncTasks: { kind: 'users' | 'store'; promise: Promise<{ success: boolean; version?: number; error?: string }> }[] = [];
                if (shouldSyncUsers) {
                    syncTasks.push({ kind: 'users', promise: db.saveGlobalData({ users: curUsers, loyaltyData: {} }) });
                }
                if (shouldSyncStore && curActiveStore && storeDataToSync) {
                    syncTasks.push({ kind: 'store', promise: db.saveStoreData(curActiveStore, storeDataToSync) });
                }

                const results = await Promise.all(syncTasks.map(t => t.promise));
                const quotaExceeded = results.some(r => r.error === 'QUOTA_EXCEEDED');
                
                if (quotaExceeded) {
                    setDbSyncMode('manual');
                    setSaveStatus('error');
                    setSaveMessage('تم استهلاك حصة الاستخدام اليومية. تم التحويل للعمل دون اتصال.');
                    return;
                }

                results.forEach((res, idx) => {
                    if (!res.success) return;
                    const task = syncTasks[idx];
                    if (task.kind === 'users') {
                        lastSyncedUsersSigRef.current = usersSig;
                    } else if (task.kind === 'store' && curActiveStoreId && storeSig !== null) {
                        lastSyncedStoreSigRef.current = { storeId: curActiveStoreId, sig: storeSig };
                        if (typeof res.version === 'number') {
                            lastStoreMetaVersionRef.current = res.version;
                        }
                        lastFullStoreRefreshAtRef.current = Date.now();
                    }
                });

                const failed = results.find(r => !r.success);
                
                if (failed) {
                    console.warn('[AUTO-SYNC] Cloud sync failed partially:', failed.error);
                    setSaveStatus('local_saved');
                    return;
                }

                isDirtyRef.current = false;
                setSaveStatus('success');
                setSaveMessage('تمت المزامنة بنجاح!');
                setTimeout(() => {
                    setSaveStatus(prev => prev === 'success' ? 'idle' : prev);
                }, 3000);
            } catch (e: any) {
                if (e?.message === 'QUOTA_EXCEEDED' || e === 'QUOTA_EXCEEDED') {
                    setDbSyncMode('manual');
                    setSaveStatus('error');
                    setSaveMessage('تم استهلاك حصة الاستخدام اليومية. تم التحويل للعمل دون اتصال.');
                    return;
                }
                console.error('[AUTO-SYNC] Error during cloud sync:', e);
                setSaveStatus('local_saved');
                setSaveMessage('محفوظ محلياً (المزامنة معطلة مؤقتاً)');
            } finally {
                isSavingRef.current = false;
                // If newer changes arrived while the network request was in-flight, execute them now
                if (pendingCloudSaveRef.current) {
                    pendingCloudSaveRef.current = false;
                    setTimeout(() => {
                        executeCloudSync();
                    }, 500);
                }
            }
        };

        debounceTimer.current = setTimeout(() => {
            executeCloudSync();
        }, 3000); // 3000ms debounce to batch rapid UI edits efficiently before Cloudflare D1 sync

        return () => {
            if (debounceTimer.current) clearTimeout(debounceTimer.current);
        };
    }, [users, allStoresData, activeStore, activeStoreId, isInitialLoad, dbSyncMode]);

    // 3. Emergency save on close/visibility change
    useEffect(() => {
        const handleEmergencySave = () => {
            if (activeStoreId && allStoresData[activeStoreId]) {
                db.saveLocal('global', { users, loyaltyData: {} });
                db.saveLocal(activeStoreId, allStoresData[activeStoreId]);
            }
        };

        window.addEventListener('beforeunload', handleEmergencySave);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                handleEmergencySave();
            }
        });

        return () => {
            window.removeEventListener('beforeunload', handleEmergencySave);
            document.removeEventListener('visibilitychange', handleEmergencySave);
        };
    }, [users, allStoresData, activeStoreId]);


    useEffect(() => {
        const applyTheme = () => {
            // If we are on a storefront page, we ALWAYS want light mode (no 'dark' class on element)
            const isStorefrontPath = isStandaloneStorefront || 
                location.pathname === '/store' || 
                location.pathname === '/cart' || 
                location.pathname === '/checkout' || 
                location.pathname.startsWith('/order-success');

            if (isStorefrontPath) {
                document.documentElement.classList.remove('dark');
                return;
            }

            const themeToApply = theme === 'dark' ? 'dark' : 'light';

            if (themeToApply === 'dark') {
                document.documentElement.classList.add('dark');
            } else {
                document.documentElement.classList.remove('dark');
            }
        };
        applyTheme();
        localStorage.setItem('theme', theme);
    }, [theme, location.pathname, isStandaloneStorefront]);

    const loadData = async () => {
        setIsInitialLoad(true);
        isRefreshing.current = true;
        try {
            // Users list is loaded via global endpoint when needed or for admin sessions.
            setUsers([]);
            
            // Check if there is a store ID in the path (e.g. /store/:storeId/partner-portal or /store/:storeId)
            const pathParts = window.location.pathname.split('/');
            let pathStoreId = '';
            let pathStoreSlug = '';
            if (pathParts[1] === 'store' && pathParts[2] && pathParts[2].startsWith('store-')) {
                pathStoreId = pathParts[2];
            } else if (pathParts[1] === 's' && pathParts[2]) {
                pathStoreSlug = decodeURIComponent(pathParts[2]).trim();
            }

            if (pathStoreId) {
                console.log('[STORE-PATH-LOOKUP] Preloading store data from URL path:', pathStoreId);
                const storeData = await db.getStoreData(pathStoreId, dbSyncMode === 'auto') as StoreData | null;
                if (storeData) {
                    const sanitizedStoreData = sanitizeData(storeData);
                    setAllStoresData(prev => ({ ...prev, [pathStoreId]: sanitizedStoreData }));
                    setActiveStoreId(pathStoreId);
                }
            }

            const host = window.location.hostname.toLowerCase();
            const hostNoWww = host.replace(/^www\./, '');
            // Reserved system hostname: shipping is a separate app, not a tenant storefront.
            const mainDomains = ['app.abdomedi.com', 'abdomedi.com', 'fallback.abdomedi.com', 'shipping.abdomedi.com', 'localhost', '127.0.0.1'];
            
            // Refined isMainDomain check: exact match for root domains or the dev/preview pages
            const isExactMainDomain = mainDomains.includes(hostNoWww) || hostNoWww.includes('run.app') || hostNoWww.includes('pages.dev') || hostNoWww.includes('aistudio.google') || hostNoWww.includes('web-preview');
            
            // Support for forcing storefront view via query param (?preview_store= or ?store=) or /s/:slug path
            const urlParams = new URLSearchParams(window.location.search);
            const previewParam = urlParams.get('preview_store') || urlParams.get('store') || pathStoreSlug;

            let foundStoreId: string | null = null;
            if (previewParam) {
                if (/^store-\d{6,}/.test(previewParam)) {
                    foundStoreId = previewParam;
                } else {
                    try {
                        const lookupRes = await cfFetch<any>(
                            `/api/db/stores/resolve-domain?subdomain=${encodeURIComponent(previewParam)}`,
                            { timeoutMs: 5000 }
                        );
                        if (lookupRes?.found && lookupRes.storeId) {
                            foundStoreId = lookupRes.storeId;
                        } else {
                            foundStoreId = previewParam;
                        }
                    } catch {
                        foundStoreId = previewParam;
                    }
                }
            }
            
            if (!foundStoreId && !isExactMainDomain) {
                // High-performance domain/subdomain lookup in Cloudflare D1 stores_data table
                try {
                    console.log('[STOREFRONT-LOOKUP] Attempting Cloudflare D1 stores_data query for:', host);
                    const hostSub = host.endsWith('.abdomedi.com') ? host.split('.')[0].toLowerCase() : '';
                    const subParam = (hostSub && !['www', 'app', 'api', 'fallback', 'shipping'].includes(hostSub)) ? hostSub : '';
                    const lookupRes = await cfFetch<any>(
                        `/api/db/stores/resolve-domain?host=${encodeURIComponent(host)}&subdomain=${encodeURIComponent(subParam)}`,
                        { timeoutMs: 5000 }
                    );
                    if (lookupRes?.found && lookupRes.storeId) {
                        foundStoreId = lookupRes.storeId;
                        console.log('[STOREFRONT-LOOKUP] Matched store ID via Cloudflare D1:', foundStoreId);
                    }
                } catch (lookupErr) {
                    console.error('[STOREFRONT-LOOKUP] Error in Cloudflare D1 domain lookup:', lookupErr);
                }
            }
            
            if (foundStoreId) {
                setIsStandaloneStorefront(true);
                setActiveStoreId(foundStoreId);
                const storeData = await db.getStoreData(foundStoreId, dbSyncMode === 'auto') as StoreData | null;
                if (storeData) {
                    const sanitizedStoreData = sanitizeData(storeData);
                    setAllStoresData(prev => ({ ...prev, [foundStoreId!]: sanitizedStoreData }));
                } else if (!isExactMainDomain || previewParam) {
                    setIsStoreNotFound(true);
                }
            } else if (!isExactMainDomain) {
                // Not a main domain and no store matched by domain/subdomain
                setIsStoreNotFound(true);
            } else {
                // Normal Dashboard flow (no match found or it is the main domain)
                const savedUserPhone = localStorage.getItem('currentUserPhone');
                const savedStoreId = localStorage.getItem('lastActiveStoreId');
                const savedSessionType = localStorage.getItem('sessionType');
                
                if (savedUserPhone) {
                    try {
                        let user = await db.getUserByPhone(savedUserPhone);
                        
                        if (user) {
                            const userStoreIds = new Set((user.stores || []).map(s => s.id));
                            const localDefault = localStorage.getItem('defaultStoreId');
                            if (savedSessionType !== 'employee') {
                                if (localDefault && !userStoreIds.has(localDefault)) {
                                    localStorage.removeItem('defaultStoreId');
                                }
                                if (user.defaultStoreId && !userStoreIds.has(user.defaultStoreId)) {
                                    user.defaultStoreId = undefined;
                                    user.autoLaunchDefaultStore = false;
                                    void db.createUserDoc(user).catch(() => {});
                                }
                                if (savedStoreId && !userStoreIds.has(savedStoreId)) {
                                    localStorage.removeItem('lastActiveStoreId');
                                }
                            }
                            const validLocalDefault = localDefault && userStoreIds.has(localDefault) ? localDefault : null;
                            if (!user.defaultStoreId && validLocalDefault) {
                                user.defaultStoreId = validLocalDefault;
                                user.autoLaunchDefaultStore = true;
                            }
                            setUsers(prev => prev.some(u => u.phone === user!.phone) ? prev : [...prev, user!]);
                            setCurrentUser(user);
                            if (savedSessionType === 'employee') {
                                setIsEmployeeSession(true);
                            }
                            const validSavedStoreId = (savedSessionType === 'employee' || (savedStoreId && userStoreIds.has(savedStoreId)))
                                ? savedStoreId
                                : null;
                            const storeId = user.defaultStoreId || validSavedStoreId || (user.stores && user.stores.length > 0 ? user.stores[0].id : null);
                            if (storeId) {
                                setActiveStoreId(storeId);
                                localStorage.setItem('lastActiveStoreId', storeId);
                                
                                const storeData = await db.getStoreData(storeId, false) as StoreData | null;
                                if (storeData) {
                                    const sanitizedStoreData = sanitizeData(storeData);
                                    setAllStoresData(prev => ({ ...prev, [storeId]: sanitizedStoreData }));
                                }
                            } else {
                                setActiveStoreId(null);
                                localStorage.removeItem('lastActiveStoreId');
                            }
                        } else {
                            // Invalid session or doc not found
                            localStorage.removeItem('currentUserPhone');
                            localStorage.removeItem('lastActiveStoreId');
                            localStorage.removeItem('sessionType');
                        }
                    } catch (sessionErr) {
                        console.warn('Could not restore user session:', sessionErr);
                    }
                } else {
                    // Preload store data for merchant portal or direct sessions without main user phone
                    const fallbackStoreId = savedStoreId || (() => {
                        try {
                            const raw = localStorage.getItem('authenticated_merchant');
                            return raw ? JSON.parse(raw)?._storeId : null;
                        } catch { return null; }
                    })();
                    if (fallbackStoreId) {
                        try {
                            const storeData = await db.getStoreData(fallbackStoreId, false) as StoreData | null;
                            if (storeData) {
                                const sanitizedStoreData = sanitizeData(storeData);
                                setAllStoresData(prev => ({ ...prev, [fallbackStoreId]: sanitizedStoreData }));
                                setActiveStoreId(fallbackStoreId);
                            }
                        } catch (e) {
                            console.warn('Could not preload store data for fallbackStoreId:', e);
                        }
                    }
                }
            }
        } catch (error) {
            console.error("Failed to load initial data:", error);
        } finally {
            setAuthChecked(true);
            setIsInitialLoad(false);
        }
    };

    useEffect(() => {
        const handleBeforeInstallPrompt = (e: Event) => {
            e.preventDefault();
            setInstallPrompt(e);
        };
        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

        const mediaQuery = window.matchMedia('(display-mode: standalone)');
        const handleDisplayModeChange = (e: MediaQueryListEvent) => setIsStandalone(e.matches);
        mediaQuery.addEventListener('change', handleDisplayModeChange);
        setIsIos(/iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream);

        loadData();

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            mediaQuery.removeEventListener('change', handleDisplayModeChange);
        };
    }, []);

    const handleLogout = () => {
        void cfAuthLogout();
        setCurrentUser(null);
        setImpersonatingFromAdmin(null);
        setActiveStoreId(null);
        setIsEmployeeSession(false);
        localStorage.removeItem('currentUserPhone');
        localStorage.removeItem('lastActiveStoreId');
        localStorage.removeItem('sessionType');
        localStorage.removeItem('admin_impersonation_origin');
        setWelcomeScreenShown(false);
        navigate('/welcome');
    };

    const startOtpFlow = async (user: User, sessionInfo: { isEmployee: boolean, storeId: string } | null, password?: string) => {
        setUserForOtp(user);
        setSessionInfoForOtp(sessionInfo);
        setOtpError('');
        setOtpTargetEmail(user.email || '');

        const payload = JSON.stringify({
            phone: user.phone,
            email: user.email,
            userName: user.fullName
        });

        const sendReq = async (url: string) => {
            const resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: payload
            });
            const data = await resp.json().catch(() => ({}));
            return { ok: resp.ok, status: resp.status, data };
        };

        try {
            const primaryUrl = AUTH_OTP_API_BASE ? `${AUTH_OTP_API_BASE}/api/send-otp` : '/api/send-otp';
            let res = await sendReq(primaryUrl);

            // If primary remote endpoint rejected origin (403 / "مصدر الطلب غير مسموح") or network failed, fallback to local backend
            if ((!res.ok || res.status === 403 || res.data?.error?.includes('مصدر الطلب')) && primaryUrl !== '/api/send-otp') {
                console.warn('[AUTH] Primary OTP URL rejected or failed. Trying same-origin fallback...');
                const fallbackRes = await sendReq('/api/send-otp').catch(() => null);
                if (fallbackRes && (fallbackRes.ok || !fallbackRes.data?.error?.includes('مصدر الطلب'))) {
                    res = fallbackRes;
                }
            }

            if (res.data?.email) {
                setOtpTargetEmail(res.data.email);
            }
            if (!res.ok || !res.data?.success) {
                setOtpError(res.data?.error || 'تعذر إرسال رمز التحقق إلى البريد الإلكتروني.');
            }
        } catch (err: any) {
            console.warn('[AUTH] Error sending OTP:', err);
            try {
                const fbRes = await sendReq('/api/send-otp');
                if (fbRes.data?.email) setOtpTargetEmail(fbRes.data.email);
                if (!fbRes.ok || !fbRes.data?.success) {
                    setOtpError(fbRes.data?.error || 'تعذر إرسال رمز التحقق إلى البريد الإلكتروني.');
                }
            } catch (fbErr: any) {
                setOtpError('تعذر الاتصال بخادم إرسال الرمز.');
            }
        }
    };

    const handleOtpVerification = async (otp: string) => {
        if (!userForOtp) return;
        setOtpError('');

        const payload = JSON.stringify({ 
            phone: userForOtp.phone,
            email: userForOtp.email || otpTargetEmail, 
            otp 
        });

        const verifyReq = async (url: string) => {
            const resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: payload
            });
            const data = await resp.json().catch(() => ({}));
            return { ok: resp.ok, status: resp.status, data };
        };

        try {
            const primaryUrl = AUTH_OTP_API_BASE ? `${AUTH_OTP_API_BASE}/api/verify-otp` : '/api/verify-otp';
            let res = await verifyReq(primaryUrl);

            if ((!res.ok || res.status === 403 || res.data?.error?.includes('مصدر الطلب')) && primaryUrl !== '/api/verify-otp') {
                const fallbackRes = await verifyReq('/api/verify-otp').catch(() => null);
                if (fallbackRes && (fallbackRes.ok || fallbackRes.data?.valid)) {
                    res = fallbackRes;
                }
            }

            if (res.ok && res.data?.valid) {
                completeLogin(userForOtp, sessionInfoForOtp);
            } else {
                setOtpError(res.data?.message || res.data?.error || 'رمز التحقق غير صحيح أو منتهي الصلاحية.');
            }
        } catch (err: any) {
            console.error('Error verifying OTP:', err);
            try {
                const fbRes = await verifyReq('/api/verify-otp');
                if (fbRes.ok && fbRes.data?.valid) {
                    completeLogin(userForOtp, sessionInfoForOtp);
                    return;
                }
                setOtpError(fbRes.data?.message || fbRes.data?.error || 'حدث خطأ أثناء التحقق من الرمز.');
            } catch {
                setOtpError('حدث خطأ أثناء التحقق من الرمز. يرجى المحاولة مرة أخرى.');
            }
        }
    };

    const handleOtpCancel = () => {
        setUserForOtp(null);
        setSessionInfoForOtp(null);
        setOtpError('');
        setOtpTargetEmail('');
    };
    
    const completeLogin = (user: User, sessionInfo: {isEmployee: boolean, storeId: string} | null, _password?: string) => {
        setUsers(prev => {
            if (!prev.some(u => u.phone === user.phone)) {
                return [...prev, user];
            }
            return prev.map(u => u.phone === user.phone ? user : u);
        });

        if (sessionInfo?.isEmployee) {
            setCurrentUser(user);
            setIsEmployeeSession(true);
            setActiveStoreId(sessionInfo.storeId);
            localStorage.setItem('currentUserPhone', user.phone);
            localStorage.setItem('lastActiveStoreId', sessionInfo.storeId);
            localStorage.setItem('sessionType', 'employee');
            navigate('/employee/dashboard');
        } else {
            setCurrentUser(user);
            setIsEmployeeSession(false);
            localStorage.setItem('currentUserPhone', user.phone);
            
            if (user.isAdmin) {
                localStorage.setItem('sessionType', 'admin');
                setActiveStoreId(null);
                localStorage.removeItem('lastActiveStoreId');
                navigate('/saeed/manage-stores?welcome=true');
            } else {
                localStorage.setItem('sessionType', 'owner');
                const targetStoreId = user.defaultStoreId || localStorage.getItem('defaultStoreId');
                
                // If user has a pinned/default store, launch directly into it:
                if (targetStoreId && user.stores?.some(s => s.id === targetStoreId)) {
                    handleSetActiveStore(targetStoreId);
                    navigate(`/store/${targetStoreId}/dashboard`);
                } else if (user.stores && user.stores.length === 1) {
                    handleSetActiveStore(user.stores[0].id);
                    navigate(`/store/${user.stores[0].id}/dashboard`);
                } else if (user.stores && user.stores.length > 0) {
                    // Navigate to the Store Management Hub
                    navigate('/manage-stores?welcome=true');
                } else {
                    setActiveStoreId(null); 
                    navigate('/create-store');
                }
            }
        }
    
        setUserForOtp(null);
        setSessionInfoForOtp(null);
        setOtpError('');
    };

    const handleSetActiveStore = async (storeId: string) => {
        setActiveStoreId(storeId);
        localStorage.setItem('lastActiveStoreId', storeId);
        setCart([]); 
        if (!allStoresData[storeId]) {
            const storeData = await db.getStoreData(storeId, dbSyncMode === 'auto') as StoreData | null;
            if (storeData) {
                const sanitizedStoreData = sanitizeData(storeData);
                setAllStoresData(prev => ({ ...prev, [storeId]: sanitizedStoreData }));
            }
        }
    };

    const handleEmployeeLogin = async ({ storeId, phone, password }: { storeId: string; phone: string; password: string }) => {
        let storeData = allStoresData[storeId];
        if (!storeData) {
            const data = await db.getStoreData(storeId, dbSyncMode === 'auto') as StoreData | null;
            if (data) {
                const sanitizedData = sanitizeData(data);
                setAllStoresData(prev => ({ ...prev, [storeId]: sanitizedData }));
                storeData = sanitizedData;
            } else {
                 throw new Error("كود المتجر غير صحيح أو لا يمكن تحميل بياناته.");
            }
        }
        
        const normalizePhoneForMatch = (p: string): string => {
            if (!p) return '';
            let clean = p.replace(/\D/g, '');
            if (clean.startsWith('20') && clean.length === 12) {
                clean = clean.substring(2);
            } else if (clean.startsWith('0020') && clean.length === 14) {
                clean = clean.substring(4);
            }
            return clean.replace(/^0+/, '');
        };

        const inputNormalized = normalizePhoneForMatch(phone);
        const employeeRecord = storeData.settings.employees.find(e => {
            const idNormalized = normalizePhoneForMatch(e.id);
            const phoneNormalized = e.phone ? normalizePhoneForMatch(e.phone) : '';
            return e.id === phone || 
                   idNormalized === inputNormalized || 
                   (phoneNormalized && phoneNormalized === inputNormalized);
        });

        let isOwnerSession = false;
        let recognizedOwnerUser: User | null = null;

        if (!employeeRecord) {
            // Check if user is the Owner of this store or Admin (تمييز المالك عن الموظف)
            const matchedUser = users.find(u => {
                const uPhoneNorm = normalizePhoneForMatch(u.phone);
                return u.phone === phone || uPhoneNorm === inputNormalized;
            });

            let candidateUser = matchedUser;
            if (!candidateUser) {
                try {
                    const dbCandidate = await db.getUserByPhone(phone);
                    if (dbCandidate) candidateUser = dbCandidate;
                } catch {
                    // Ignore DB lookup error
                }
            }

            if (candidateUser) {
                const ownsStore = Boolean(
                    candidateUser.isAdmin || 
                    candidateUser.defaultStoreId === storeId || 
                    candidateUser.ownedStoreIds?.includes(storeId) || 
                    candidateUser.stores?.some(s => s.id === storeId)
                );
                if (ownsStore) {
                    isOwnerSession = true;
                    recognizedOwnerUser = candidateUser;
                }
            }

            if (!isOwnerSession) {
                throw new Error("هذا الرقم غير مسجل كموظف في هذا المتجر. إذا كنت مالك المتجر، يرجى استخدام بوابة دخول المالك (بدون الحاجة لكود متجر).");
            }
        }

        if (employeeRecord && employeeRecord.status !== 'active') {
            const statusMap: Record<string, string> = { 'invited': 'في انتظار القبول', 'pending': 'معلق' };
            const statusText = statusMap[employeeRecord.status || ''] || employeeRecord.status;
            throw new Error(`حالة حسابك هي "${statusText}". يرجى التواصل مع مدير المتجر.`);
        }

        const authPhone = (isOwnerSession && recognizedOwnerUser ? recognizedOwnerUser.phone : (employeeRecord?.phone || employeeRecord?.id || phone)).trim();
        console.log('[AUTH] Cloudflare D1 login attempt for phone:', authPhone, isOwnerSession ? '(Owner Mode)' : '(Employee Mode)');

        let authenticatedUser: User | null = null;
        try {
            if (isOwnerSession) {
                const loginRes = await cfAuthLogin(authPhone, password);
                authenticatedUser = loginRes.user;
            } else {
                const empRes = await cfAuthEmployeeLogin(storeId, authPhone, password);
                authenticatedUser = empRes.user || (empRes.employee ? {
                    fullName: empRes.employee.name || authPhone,
                    phone: empRes.employee.phone || empRes.employee.id || authPhone,
                    email: empRes.employee.email || '',
                    stores: [],
                    joinDate: new Date().toISOString()
                } : null);
            }
        } catch (authErr: any) {
            // Fallback check for locally imported/hashed records not yet hashed on Worker
            const d1User = await db.getUserByPhone(authPhone);
            if (d1User && d1User.password && (await verifyPasswordSecure(password, d1User.password)).valid) {
                authenticatedUser = d1User;
            } else {
                const msg = String(authErr?.message || '');
                if (msg.includes('Failed to fetch') || msg.includes('Network')) {
                    throw new Error("فشل الاتصال بخادم Cloudflare. يرجى التحقق من اتصال الإنترنت.");
                }
                throw new Error(msg || "رقم الهاتف أو كلمة المرور غير صحيحة.");
            }
        }

        const targetUser = (isOwnerSession && recognizedOwnerUser) ? recognizedOwnerUser : (authenticatedUser || await db.getUserByPhone(authPhone));
        if (!targetUser) {
            throw new Error(isOwnerSession ? "لم يتم العثور على بيانات المالك." : "لم يتم العثور على بيانات الموظف.");
        }

        if (isOwnerSession) {
            console.log('[AUTH] Owner recognized on portal. Starting full Owner session for:', targetUser.fullName);
            startOtpFlow(targetUser, null, password);
        } else {
            startOtpFlow(targetUser, { isEmployee: true, storeId: storeId }, password);
        }
    };

    const handleEmployeeRegisterRequest = async (data: EmployeeRegisterRequestData) => {
        const { fullName, phone, password, storeId, email } = data;
        
        let storeData = allStoresData[storeId];
        if (!storeData) {
            const data = await db.getStoreData(storeId, dbSyncMode === 'auto') as StoreData | null;
            if (data) {
                const sanitizedData = sanitizeData(data);
                setAllStoresData(prev => ({ ...prev, [storeId]: sanitizedData }));
                storeData = sanitizedData;
            } else {
                 throw new Error("لا يمكن تحميل بيانات المتجر.");
            }
        }
        if (storeData.settings.employees.some(e => e.id === phone)) {
            throw new Error("لديك بالفعل طلب انضمام معلق أو أنت موظف في هذا المتجر.");
        }

        try {
            await cfFetch('/api/auth/signup', {
                method: 'POST',
                body: JSON.stringify({
                    fullName,
                    phone: phone.trim(),
                    email: email || `${phone.trim()}@abdomedi.com`,
                    password
                })
            });
        } catch (err: any) {
            if (err?.code === 'auth/email-already-in-use' || err?.status === 409) {
                throw new Error("هذا الرقم مسجل بالفعل في نظام المصادقة.");
            }
            throw new Error(err?.message || "حدث خطأ أثناء التسجيل.");
        }

        const newUser: User = { fullName, phone, email, joinDate: new Date().toISOString() };
        const success = await db.createUserDoc(newUser);
        if (!success) {
            throw new Error("فشل إنشاء حساب الموظف في قاعدة البيانات.");
        }
        setUsers(prev => [...prev, newUser]);

        const newEmployee: Employee = { id: phone, name: fullName, email, permissions: [], status: 'pending' };
        
        const updatedStoreData: StoreData = {
            ...storeData,
            settings: {
                ...storeData.settings,
                employees: [...storeData.settings.employees, newEmployee]
            }
        };

        setAllStoresData(p => ({
            ...p, 
            [storeId]: updatedStoreData
        }));

        await db.saveStoreData({
            id: storeId,
            name: (storeData.settings as any).storeName || storeId,
            specialization: '',
            language: 'ar',
            currency: 'EGP',
            url: '',
            creationDate: new Date().toISOString()
        }, updatedStoreData);
    };

    const handleStoreCreated = (newStore: Store, initialCustomization?: any, initialSettingsOverride?: any) => {
        if (!currentUser) return;

        const newStoreData: StoreData = {
            orders: [],
            settings: {
                ...INITIAL_SETTINGS,
                subdomain: newStore.subdomain,
                isSubdomainFixed: true,
                products: initialSettingsOverride?.products || oneToolzProducts,
                customization: initialCustomization ? {
                    ...INITIAL_SETTINGS.customization,
                    ...initialCustomization
                } : INITIAL_SETTINGS.customization,
                ...(initialSettingsOverride || {})
            },
            wallet: { balance: 0, transactions: [] },
            cart: [],
            customers: [],
        };
        
        const updatedUsers = users.map(user => {
            if (user.phone === currentUser.phone) {
                return { ...user, stores: [...(user.stores || []), newStore] };
            }
            return user;
        });

        setUsers(updatedUsers);
        setCurrentUser(prevUser => prevUser ? { ...prevUser, stores: [...(prevUser.stores || []), newStore] } : null);
        
        setAllStoresData(prevData => ({
            ...prevData,
            [newStore.id]: newStoreData
        }));
        
        handleSetActiveStore(newStore.id);

        // Persist to local & Cloudflare D1 database immediately
        db.saveStoreData(newStore, newStoreData).catch(err => {
            console.warn('[NEW-STORE-SYNC] Failed to save new store to DB:', err);
        });
        db.saveGlobalData({ users: updatedUsers, loyaltyData: {} }).catch(console.warn);
    };

    const handleManualMigration = async () => {
        const result = await db.migrateAllLegacyDataToRelational(users);
        if (!result.success && result.error) {
            alert(`فشل النقل!\nالخطأ: ${result.error}\nالملخص: ${result.summary}`);
        } else {
            alert(`اكتمل النقل!\nالملخص: ${result.summary}`);
        }
        return { success: result.success, error: result.error };
    };

    const handleImpersonate = (userToImpersonate: User, targetStoreId?: string) => {
        console.log(`Impersonating user: ${userToImpersonate.fullName}`, targetStoreId || '');
        if (currentUser?.isAdmin) {
            setImpersonatingFromAdmin(currentUser);
            try {
                localStorage.setItem('admin_impersonation_origin', JSON.stringify(currentUser));
            } catch {}
        }

        const resolvedStoreId =
            targetStoreId ||
            userToImpersonate.defaultStoreId ||
            userToImpersonate.stores?.[0]?.id ||
            null;

        let effectiveUser = userToImpersonate;
        if (resolvedStoreId && !(userToImpersonate.stores || []).some(s => s.id === resolvedStoreId)) {
            const storeSnap = allStoresData[resolvedStoreId];
            effectiveUser = {
                ...userToImpersonate,
                stores: [
                    ...(userToImpersonate.stores || []),
                    {
                        id: resolvedStoreId,
                        name: storeSnap?.settings?.storeName || resolvedStoreId,
                        subdomain: storeSnap?.settings?.subdomain || resolvedStoreId,
                        url: '',
                        currency: 'EGP'
                    } as Store
                ]
            };
        }

        setUsers(prev => {
            if (!prev.some(u => u.phone === effectiveUser.phone)) return [...prev, effectiveUser];
            return prev.map(u => (u.phone === effectiveUser.phone ? effectiveUser : u));
        });

        try {
            localStorage.setItem('currentUserPhone', effectiveUser.phone);
            localStorage.setItem('sessionType', 'owner');
            if (resolvedStoreId) {
                localStorage.setItem('lastActiveStoreId', resolvedStoreId);
            } else {
                localStorage.removeItem('lastActiveStoreId');
            }
        } catch {}

        setIsEmployeeSession(false);
        setWelcomeScreenShown(true);
        setUserForOtp(null);
        setSessionInfoForOtp(null);
        setOtpError('');

        if (resolvedStoreId) {
            void handleSetActiveStore(resolvedStoreId);
        } else {
            setActiveStoreId(null);
        }

        setCurrentUser(effectiveUser);
        navigate(resolvedStoreId ? `/store/${resolvedStoreId}/dashboard` : '/manage-stores');
    };

    const handleExitImpersonation = (redirectPath?: string) => {
        let adminOrigin = impersonatingFromAdmin;
        if (!adminOrigin) {
            try {
                const raw = localStorage.getItem('admin_impersonation_origin');
                if (raw) adminOrigin = JSON.parse(raw) as User;
            } catch {}
        }
        if (!adminOrigin) {
            navigate('/saeed/manage-stores');
            return;
        }

        setImpersonatingFromAdmin(null);
        try {
            localStorage.removeItem('admin_impersonation_origin');
            localStorage.setItem('currentUserPhone', adminOrigin.phone);
            localStorage.setItem('sessionType', 'admin');
            localStorage.removeItem('lastActiveStoreId');
        } catch {}

        setIsEmployeeSession(false);
        setActiveStoreId(null);
        setCurrentUser(adminOrigin);
        setWelcomeScreenShown(true);
        navigate(redirectPath || '/saeed/manage-stores');
    };

    const refreshStoreData = (storeId: string): Promise<void> => {
        if (isSavingRef.current || isDirtyRef.current) {
            console.log(`[REALTIME] Ignoring refresh to prevent flicker during active save or pending changes.`);
            return Promise.resolve();
        }

        if (!storeId || storeId !== activeStoreId) {
            if (storeId !== activeStoreId) console.log(`[REALTIME] Ignoring refresh for non-active store: ${storeId}`);
            return Promise.resolve();
        }

        if (refreshDebounceTimers.current[storeId]) {
            clearTimeout(refreshDebounceTimers.current[storeId]!);
        }

        return new Promise((resolve) => {
            refreshDebounceTimers.current[storeId] = setTimeout(async () => {
                console.log(`[REALTIME] Debounced refresh executing for store: ${storeId}`);
                const storeData = await db.getStoreData(storeId, true) as StoreData | null;
                if (storeData) {
                    const sanitizedStoreData = sanitizeData(storeData);
                    const sig = JSON.stringify(sanitizedStoreData);
                    lastSyncedStoreSigRef.current = { storeId, sig };
                    lastFullStoreRefreshAtRef.current = Date.now();
                    
                    setAllStoresData(prev => {
                        const isIdentical = JSON.stringify(prev[storeId]) === sig;
                        if (isIdentical) {
                            resolve();
                            return prev;
                        }
                        
                        isRefreshing.current = true;
                        return { ...prev, [storeId]: sanitizedStoreData };
                    });
                    console.log(`[REALTIME] Store ${storeId} data updated via debounce.`);
                }
                refreshDebounceTimers.current[storeId] = null;
                resolve();
            }, 500);
        });
    };

    const refreshGlobalData = () => {
        if (isSavingRef.current || isDirtyRef.current) {
            console.log(`[REALTIME] Ignoring global refresh to prevent flicker during active save or pending changes.`);
            return;
        }
        const key = 'global';
        if (refreshDebounceTimers.current[key]) {
            clearTimeout(refreshDebounceTimers.current[key]!);
        }
        refreshDebounceTimers.current[key] = setTimeout(async () => {
            console.log('[REALTIME] Debounced global refresh executing.');
            const globalData = await db.getGlobalData(true);
            if (globalData?.users) {
                lastSyncedUsersSigRef.current = JSON.stringify(globalData.users);
                isRefreshing.current = true;
                setUsers(globalData.users);
                setCurrentUser(prevUser => {
                    if (!prevUser) return null;
                    const updatedCurrentUser = globalData.users.find(u => u.phone === prevUser.phone);
                    return updatedCurrentUser || prevUser;
                });
                console.log('[REALTIME] Global user data updated via debounce.');
            }
            refreshDebounceTimers.current[key] = null;
        }, 1500);
    };

    useEffect(() => {
        if (dbSyncMode === 'manual') {
            console.log('[REALTIME] Manual desktop database mode active: Live cloud listeners and background intervals are paused.');
            return () => {};
        }

        console.log('[REALTIME] Setting up Cloudflare D1 live sync polling...');

        refreshStoreDataRef.current = refreshStoreData;
        refreshGlobalDataRef.current = refreshGlobalData;
        activeStoreRef.current = activeStore;
        allStoresDataRef.current = allStoresData;

        const notifyWhatsAppMessage = (message: any) => {
            if (message?.direction !== 'incoming') return;
            const messageKey = String(message.provider_message_id || message.id || '');
            if (!messageKey || notifiedWhatsAppMessagesRef.current.has(messageKey)) return;
            notifiedWhatsAppMessagesRef.current.add(messageKey);
            if (notifiedWhatsAppMessagesRef.current.size > 250) {
                const oldest = notifiedWhatsAppMessagesRef.current.values().next().value;
                if (oldest) notifiedWhatsAppMessagesRef.current.delete(oldest);
            }
            const action = message.metadata?.action;
            const title = action === 'confirm' ? 'تأكيد طلب جديد عبر واتساب' : action === 'cancel' ? 'إلغاء طلب عبر واتساب' : 'رسالة جديدة من عميل';
            const body = message.body || 'وصلت رسالة جديدة من العميل.';
            audioSynth.playTone(action === 'confirm' ? 'success' : action === 'cancel' ? 'warning' : 'info');
            if ('Notification' in window) {
                if (Notification.permission === 'granted') {
                    new Notification(title, { body, tag: `whatsapp-${message.id}` });
                } else if (Notification.permission === 'default') {
                    void Notification.requestPermission().then(permission => {
                        if (permission === 'granted') new Notification(title, { body, tag: `whatsapp-${message.id}` });
                    });
                }
            }
        };

        const unsubscribers: (() => void)[] = [];
        lastStoreMetaVersionRef.current = null;
        lastFullStoreRefreshAtRef.current = 0;

        if (activeStoreId) {
            const unsubStorePoll = subscribePolling(
                async () => {
                    if (isSavingRef.current || isDirtyRef.current) return null;
                    const now = Date.now();
                    const meta = await cfFetch<{ success: boolean; exists?: boolean; version?: number }>(
                        `/api/db/stores/${encodeURIComponent(activeStoreId)}/meta`
                    );
                    const remoteVersion = typeof meta?.version === 'number' ? meta.version : null;
                    const shouldFetchFull =
                        lastStoreMetaVersionRef.current === null ||
                        (remoteVersion !== null && remoteVersion !== lastStoreMetaVersionRef.current) ||
                        now - lastFullStoreRefreshAtRef.current >= 600000;
                    if (!shouldFetchFull) {
                        return null;
                    }
                    const fullStoreData = await db.getStoreData(activeStoreId, true);
                    if (remoteVersion !== null) {
                        lastStoreMetaVersionRef.current = remoteVersion;
                    }
                    lastFullStoreRefreshAtRef.current = Date.now();
                    return fullStoreData;
                },
                (remoteStoreData) => {
                    if (!remoteStoreData || isSavingRef.current || isDirtyRef.current) return;
                    const sanitizedStore = sanitizeData(remoteStoreData as StoreData);
                    const sig = JSON.stringify(sanitizedStore);
                    lastSyncedStoreSigRef.current = { storeId: activeStoreId, sig };
                    const newOrders = sanitizedStore.orders || [];

                    if (!hasInitialOrdersLoadedRef.current) {
                        knownOrderIdsRef.current = new Set(newOrders.map(o => o.id));
                        hasInitialOrdersLoadedRef.current = true;
                    } else {
                        newOrders.forEach(order => {
                            if (!knownOrderIdsRef.current.has(order.id)) {
                                knownOrderIdsRef.current.add(order.id);
                                if (isPendingOrderStatus(order.status)) {
                                    showOrderWebNotification(order, {
                                        storeName: activeStoreRef.current?.name || 'متجري'
                                    });
                                }
                            }
                        });
                    }

                    setAllStoresData(prev => {
                        const existing = prev[activeStoreId];
                        if (existing && JSON.stringify(existing) === sig) {
                            return prev;
                        }
                        isRefreshing.current = true;
                        return { ...prev, [activeStoreId]: sanitizedStore };
                    });
                },
                25000
            );
            unsubscribers.push(unsubStorePoll);

            const unsubWaPoll = subscribePolling(
                async () => {
                    if (isSavingRef.current || isDirtyRef.current) return [];
                    const res = await cfFetch<{ success: boolean; messages: any[] }>(`/api/db/whatsapp/${encodeURIComponent(activeStoreId)}/messages?limit=20`);
                    return res?.messages || [];
                },
                (messages) => {
                    if (!Array.isArray(messages)) return;
                    messages.slice(-10).forEach(notifyWhatsAppMessage);
                },
                45000
            );
            unsubscribers.push(unsubWaPoll);
        }

        if (currentUser?.isAdmin) {
            const unsubUsersPoll = subscribePolling(
                async () => {
                    if (isSavingRef.current || isDirtyRef.current) return null;
                    return await db.getGlobalData(true);
                },
                (globalData) => {
                    if (!globalData?.users || isSavingRef.current || isDirtyRef.current) return;
                    const sig = JSON.stringify(globalData.users);
                    lastSyncedUsersSigRef.current = sig;
                    isRefreshing.current = true;
                    setUsers(prev => JSON.stringify(prev) === sig ? prev : globalData.users);
                },
                120000
            );
            unsubscribers.push(unsubUsersPoll);
        }

        // Background Auto-Sync for Platforms (Wuilt, etc.)
        const autoSyncInterval = setInterval(async () => {
            if (activeStoreId && !isSavingRef.current && activeStoreRef.current) {
                const connectedPlatforms = allStoresDataRef.current[activeStoreId]?.settings?.connectedPlatforms || [];
                const platformConfigs = (allStoresDataRef.current[activeStoreId]?.settings as any)?.platformConfigs || {};

                const PULL_SYNC_PLATFORMS = new Set(['wuilt', 'shopify', 'salla', 'zid', 'taager']);
                for (const platformId of connectedPlatforms) {
                    if (!PULL_SYNC_PLATFORMS.has(platformId)) continue;
                    const config = platformConfigs[platformId];
                    if (config?.isActive) {
                        console.log(`[AUTO-SYNC] Triggering background sync for ${platformId}...`);
                        try {
                            isRefreshing.current = true;
                            const response = await fetch(`/api/sync/platform/${platformId}/${activeStoreId}?type=orders`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' }
                            });
                            if (response.ok) {
                                console.log(`[AUTO-SYNC] Successfully synced orders for ${platformId}`);
                                await refreshStoreDataRef.current(activeStoreId);
                            } else {
                                isRefreshing.current = false;
                            }
                        } catch (err) {
                            console.error(`[AUTO-SYNC] Failed to sync ${platformId}:`, err);
                            isRefreshing.current = false;
                        }
                    }
                }

            }
        }, 120000); // Every 2 minutes

        return () => {
            console.log('[REALTIME] Stopping Cloudflare D1 live sync polling.');
            unsubscribers.forEach(unsub => unsub());
            clearInterval(autoSyncInterval);
        };
    }, [activeStoreId, dbSyncMode, currentUser?.isAdmin]);

    // 🔔 Global Manager Alert Actions Listener (Web Notification Click & Status Updates)
    useEffect(() => {
        const handleNavToOrder = (e: Event) => {
            const { orderId } = (e as CustomEvent)?.detail || {};
            if (orderId) {
                if (activeStoreId) {
                    navigate(`/store/${activeStoreId}/orders?search=${encodeURIComponent(orderId)}`);
                } else if (isEmployeeSession) {
                    navigate('/employee/confirmation-queue');
                }
            }
        };

        const handleStatusUpdateEvent = (e: Event) => {
            const { orderId, status } = (e as CustomEvent)?.detail || {};
            if (orderId && status && activeStoreId) {
                setAllStoresData(p => {
                    const currentOrders = p[activeStoreId]?.orders || [];
                    return {
                        ...p,
                        [activeStoreId]: {
                            ...(p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] }),
                            orders: currentOrders.map(o => o.id === orderId ? { ...o, status } : o)
                        }
                    };
                });
            }
        };

        const handleOrderSyncUpdateEvent = (e: Event) => {
            const { storeId, orderId, orderNumber, patch } = (e as CustomEvent)?.detail || {};
            const targetStoreId = storeId || activeStoreId;
            if (!targetStoreId || !patch || (!orderId && !orderNumber)) return;
            setAllStoresData(p => {
                const storeBucket = p[targetStoreId];
                if (!storeBucket || !Array.isArray(storeBucket.orders)) return p;
                let changed = false;
                const nextOrders = storeBucket.orders.map(o => {
                    const matched =
                        (orderId && o.id === orderId) ||
                        (orderNumber && String(o.orderNumber) === String(orderNumber));
                    if (!matched) return o;
                    changed = true;
                    return {
                        ...o,
                        ...patch,
                        ...(patch.confirmItSync
                            ? { confirmItSync: { ...(o.confirmItSync || {}), ...patch.confirmItSync } }
                            : {}),
                        ...(patch.akkedSync
                            ? { akkedSync: { ...(o.akkedSync || {}), ...patch.akkedSync } }
                            : {}),
                    };
                });
                if (!changed) return p;
                return {
                    ...p,
                    [targetStoreId]: {
                        ...storeBucket,
                        orders: nextOrders
                    }
                };
            });
        };

        window.addEventListener('NAVIGATE_TO_ORDER', handleNavToOrder);
        window.addEventListener('UPDATE_ORDER_STATUS_EVENT', handleStatusUpdateEvent);
        window.addEventListener('UPDATE_ORDER_SYNC_EVENT', handleOrderSyncUpdateEvent);
        return () => {
            window.removeEventListener('NAVIGATE_TO_ORDER', handleNavToOrder);
            window.removeEventListener('UPDATE_ORDER_STATUS_EVENT', handleStatusUpdateEvent);
            window.removeEventListener('UPDATE_ORDER_SYNC_EVENT', handleOrderSyncUpdateEvent);
        };
    }, [activeStoreId, isEmployeeSession, navigate]);

    if (!authChecked) {
        return <GlobalLoader message="جاري التحقق من أمان الجلسة والربط السحابي..." />;
    }

    if (userForOtp) {
        return <OtpVerificationPage 
            user={userForOtp} 
            onVerifyAttempt={handleOtpVerification}
            onCancel={handleOtpCancel}
            error={otpError}
            targetEmail={otpTargetEmail}
        />;
    }
    
    const forceSync = async (customStoreData?: any, customUsers?: any) => {
        if (debounceTimer.current) clearTimeout(debounceTimer.current);
        setSaveStatus('saving');
        setSaveMessage('جاري الحفظ والمزامنة...');
        try {
            isSavingRef.current = true;
            
            if (activeStoreId && customStoreData) {
                setAllStoresData(p => ({
                    ...p,
                    [activeStoreId]: customStoreData
                }));
            }

            // 1. Sync custom domains up to users
            let updatedUsers = customUsers || [...users];
            const storeDataToSync = customStoreData || allStoresDataRef.current?.[activeStoreId!] || allStoresData[activeStoreId!];
            if (activeStoreId && storeDataToSync) {
                const storeSettings = storeDataToSync.settings;
                updatedUsers = updatedUsers.map(user => {
                    if (user.stores) {
                        return {
                            ...user,
                            stores: user.stores.map(store => {
                                if (store.id === activeStoreId) {
                                    return {
                                        ...store,
                                        customDomain: storeSettings.customDomain,
                                        subdomain: storeSettings.subdomain
                                    };
                                }
                                return store;
                            })
                        }
                    }
                    return user;
                });
                
                // Update users state if it's different
                if (JSON.stringify(users) !== JSON.stringify(updatedUsers)) {
                    setUsers(updatedUsers);
                }
            }
            
            // 2. Local backup (Instant)
            await db.saveLocal('global', { users: updatedUsers, loyaltyData: {} });
            if (activeStoreId && storeDataToSync) {
                await db.saveLocal(activeStoreId, storeDataToSync);
            }

            // 3. Cloud sync (Parallel with Timeout)
            const usersSig = JSON.stringify(updatedUsers);
            const storeSig = activeStoreId && storeDataToSync ? JSON.stringify(storeDataToSync) : null;
            const syncTasks: { kind: 'users' | 'store'; promise: Promise<{ success: boolean; version?: number; error?: string }> }[] = [];
            if (updatedUsers.length > 0 && (customUsers || usersSig !== lastSyncedUsersSigRef.current)) {
                syncTasks.push({ kind: 'users', promise: db.saveGlobalData({ users: updatedUsers, loyaltyData: {} }) });
            }
            if (activeStoreId && storeDataToSync && activeStore) {
                // Must pass updated version of store!
                const updatedStore = updatedUsers.find(u => u.stores?.some(s => s.id === activeStoreId))?.stores?.find(s => s.id === activeStoreId) || activeStore;
                syncTasks.push({ kind: 'store', promise: db.saveStoreData(updatedStore, storeDataToSync) });
            }

            const results = await Promise.all(syncTasks.map(t => t.promise));
            results.forEach((res, idx) => {
                if (!res.success) return;
                const task = syncTasks[idx];
                if (task.kind === 'users') {
                    lastSyncedUsersSigRef.current = usersSig;
                } else if (task.kind === 'store' && activeStoreId && storeSig !== null) {
                    lastSyncedStoreSigRef.current = { storeId: activeStoreId, sig: storeSig };
                    if (typeof res.version === 'number') {
                        lastStoreMetaVersionRef.current = res.version;
                    }
                    lastFullStoreRefreshAtRef.current = Date.now();
                }
            });
            const failed = results.find(r => !r.success);
            
            if (failed) {
                console.warn('[MANUAL-SYNC] Cloud failed, but data saved locally:', failed.error);
                setSaveStatus('local_saved');
                setSaveMessage('تم الحفظ محلياً (فشل المزامنة السحابية)');
                return;
            }

            setSaveStatus('success');
            setSaveMessage('تم الحفظ والمزامنة بنجاح!');
            setTimeout(() => setSaveStatus(prev => prev === 'success' ? 'idle' : prev), 3000);
        } catch (e: any) {
            console.error('[MANUAL-SAVE] Save failed:', e);
            // Even if everything fails, we likely have it in fastLocalSave already, 
            // but let's at least show local_saved if we think we got it.
            setSaveStatus('local_saved');
            setSaveMessage('محفوظ على هذا الجهاز (خطأ سحابي)');
        } finally {
            isSavingRef.current = false;
        }
    };

    const forcePullFromCloud = async () => {
        if (!activeStoreId || !activeStore) {
            return { success: false, error: 'لم يتم اختيار متجر نشط' };
        }
        setSaveStatus('saving');
        setSaveMessage('جاري سحب البيانات كلياً من السحاب للمحلي...');
        try {
            isSavingRef.current = true;
            // Force pull remote data directly from Cloudflare D1 bypassing local cache
            const remoteData = await db.getStoreData(activeStoreId, true);
            if (remoteData) {
                setAllStoresData(prev => ({
                    ...prev,
                    [activeStoreId]: remoteData
                }));
                // Save immediately to IndexedDB
                await db.saveLocal(activeStoreId, remoteData);
                
                setSaveStatus('success');
                setSaveMessage('تم سحب وتزامن البيانات المحلية بنجاح!');
                setTimeout(() => setSaveStatus('idle'), 3000);
                return { success: true };
            } else {
                throw new Error('فشل استيراد البيانات: لم يتم العثور على أي سجلات في السحابة لهذا المتجر');
            }
        } catch (e: any) {
            console.error('[CLOUD-PULL] cloud pull failed:', e);
            setSaveStatus('error');
            setSaveMessage('فشل سحب البيانات: ' + (e.message || String(e)));
            setTimeout(() => setSaveStatus('idle'), 4000);
            return { success: false, error: e.message || String(e) };
        } finally {
            isSavingRef.current = false;
        }
    };

    const pageProps = {
        users, setUsers, allStoresData, setAllStoresData, currentUser, activeStore, activeStoreId,
        orders: activeStoreId ? allStoresData[activeStoreId]?.orders || [] : [],
        products: activeStoreId ? allStoresData[activeStoreId]?.settings?.products || [] : [],
        settings: (() => {
            const rawSettings = activeStoreId ? allStoresData[activeStoreId]?.settings || INITIAL_SETTINGS : INITIAL_SETTINGS;
            
            // Deep merge essential configs from INITIAL_SETTINGS if missing
            let finalSettings = { 
                ...rawSettings,
                whatsappConfig: {
                    ...INITIAL_SETTINGS.whatsappConfig,
                    ...(rawSettings.whatsappConfig || {})
                },
                whatsappTemplates: rawSettings.whatsappTemplates || INITIAL_SETTINGS.whatsappTemplates,
                callScripts: rawSettings.callScripts || INITIAL_SETTINGS.callScripts,
                employeeDashboardSettings: {
                    ...INITIAL_SETTINGS.employeeDashboardSettings,
                    ...(rawSettings.employeeDashboardSettings || {})
                }
            };
            
            return finalSettings;
        })(),
        wallet: (() => {
            const rawWallet = activeStoreId ? allStoresData[activeStoreId]?.wallet || { balance: 0, transactions: [] } : { balance: 0, transactions: [] };
            const rawTreasury = activeStoreId ? allStoresData[activeStoreId]?.treasury || { accounts: [], transactions: [] } : { accounts: [], transactions: [] };
            const txs = rawWallet.transactions || [];
            const liveBalance = txs.length > 0 ? txs.reduce((sum: number, t: any) => {
                const amount = Number(t.amount) || 0;
                if (t.category === 'supply_purchase' || t.category === 'supply_deposit' || t.category?.startsWith('supply_expense_')) return sum;
                if ((t.details?.paidByPartnerId || t.details?.expensePaidBy || t.note?.includes('دفعهم') || t.note?.includes('شريك')) && !t.note?.includes('المحفظة المركزية')) return sum;
                if (t.type === 'إيداع') {
                    if (t.status === 'cancelled') return sum;
                    if (t.status === 'pending' && (t.category === 'wallet_charge' || t.category === 'charge')) return sum;
                    return sum + amount;
                }
                if (t.type === 'سحب') {
                    if (t.details?.treasuryAccountId && t.details.treasuryAccountId !== 'main_wallet') return sum;
                    return t.status === 'cancelled' ? sum : sum - amount;
                }
                if (t.type === 'تحويل') {
                    if (t.category === 'treasury_sync') {
                        const treasuryTxId = t.id.replace('TR-', '');
                        const tTx = rawTreasury.transactions?.find((x: any) => x.id === treasuryTxId);
                        if (tTx) {
                            if (tTx.toAccountId === 'main_wallet') return sum + amount;
                            if (tTx.fromAccountId === 'main_wallet') return sum - amount;
                        } else if (t.note?.includes('إنستاباي') || t.note?.includes('بنك') || t.note?.includes('إيداع') || t.note?.includes('تحويل')) {
                            return sum + amount;
                        }
                    }
                    return sum;
                }
                return sum;
            }, 0) : (Number(rawWallet.balance) || 0);
            return {
                ...rawWallet,
                balance: liveBalance
            };
        })(),
        treasury: activeStoreId ? allStoresData[activeStoreId]?.treasury || { accounts: [{ id: '1', name: 'الخزينة الرئيسية', type: 'safe', balance: 0, currency: 'EGP' }, { id: '2', name: 'فودافون كاش', type: 'wallet', balance: 0, currency: 'EGP' }, { id: '3', name: 'الحساب البنكي', type: 'bank', balance: 0, currency: 'EGP' }], transactions: [] } : undefined,
        cart,
        forceSync,
        forcePullFromCloud,
        dbSyncMode,
        setDbSyncMode,
        saveStatus,
        saveMessage,
        onRefresh: async () => { if (activeStoreId) await refreshStoreData(activeStoreId); },
        customers: enrichedCustomers,
        setCustomers: (updater: any) => {
            if(activeStoreId) {
                setAllStoresData(p => {
                    const currentCustomers = p[activeStoreId]?.customers || [];
                    const newCustomers = typeof updater === 'function' ? updater(currentCustomers) : updater;
                    
                    if (currentCustomers === newCustomers) return p;

                    return {
                        ...p, 
                        [activeStoreId]: {
                            ...(p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] }),
                            customers: newCustomers
                        }
                    };
                });
            }
        },
        onUpdateCustomer: (phone: string, updates: Partial<CustomerProfile>) => {
          const normalizedPhone = normalizePhone(phone);
          if (!normalizedPhone || !activeStoreId) return;
          
          setAllStoresData(p => {
              const store = p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] };
              const currentCustomers = store.customers || [];
              const exists = currentCustomers.some(customer => normalizePhone(customer.phone) === normalizedPhone);
              
              let newCustomers: CustomerProfile[];
              if (exists) {
                newCustomers = currentCustomers.map(customer => normalizePhone(customer.phone) === normalizedPhone ? { ...customer, ...updates } : customer);
              } else {
                const savedCustomer = currentCustomers.find((customer: CustomerProfile) => normalizePhone(customer.phone) === normalizedPhone);
                const sourceOrder = store.orders.find((order: Order) => normalizePhone(order.customerPhone) === normalizedPhone);
                const baseCustomer: CustomerProfile = {
                  id: savedCustomer?.id || normalizedPhone,
                  name: savedCustomer?.name || sourceOrder?.customerName || '',
                  phone: savedCustomer?.phone || sourceOrder?.customerPhone || phone,
                  address: savedCustomer?.address || sourceOrder?.customerAddress || '',
                  totalOrders: savedCustomer?.totalOrders || 0,
                  successfulOrders: savedCustomer?.successfulOrders || 0,
                  returnedOrders: savedCustomer?.returnedOrders || 0,
                  totalSpent: savedCustomer?.totalSpent || 0,
                  lastOrderDate: savedCustomer?.lastOrderDate || sourceOrder?.date || new Date().toISOString(),
                  firstOrderDate: savedCustomer?.firstOrderDate || sourceOrder?.date || new Date().toISOString(),
                  averageOrderValue: savedCustomer?.averageOrderValue || 0,
                  loyaltyPoints: savedCustomer?.loyaltyPoints || 0,
                  ...updates
                };
                newCustomers = [...currentCustomers, baseCustomer];
              }

              return {
                ...p,
                [activeStoreId]: {
                  ...store,
                  customers: newCustomers
                }
              };
          });
        },
        quotations: activeStoreId ? allStoresData[activeStoreId]?.quotations || [] : [],
        setQuotations: (updater: any) => {
            if(activeStoreId) {
                setAllStoresData(p => {
                    const currentQuotations = p[activeStoreId]?.quotations || [];
                    const newQuotations = typeof updater === 'function' ? updater(currentQuotations) : updater;
                    
                    if (currentQuotations === newQuotations) return p;

                    return {
                        ...p, 
                        [activeStoreId]: {
                            ...(p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] }),
                            quotations: newQuotations
                        }
                    };
                });
            }
        },
        setOrders: (updater: any) => {
            if(activeStoreId) {
                setAllStoresData(p => {
                    const currentStore = p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] };
                    const currentOrders = currentStore.orders || [];
                    const rawNewOrders = typeof updater === 'function' ? updater(currentOrders) : updater;
                    
                    if (currentOrders === rawNewOrders || !Array.isArray(rawNewOrders)) return p;

                    let currentSettings = currentStore.settings || INITIAL_SETTINGS;
                    let settingsChanged = false;
                    let nextSuppliers: any[] = Array.isArray(currentSettings.suppliers) ? [...currentSettings.suppliers] : [];
                    let nextMerchantTxs: any[] = Array.isArray(currentSettings.merchantTransactions) ? [...currentSettings.merchantTransactions] : [];

                    const deductionTriggerStatuses = ['قيد_التنفيذ', 'تم_الارسال', 'قيد_الشحن'];

                    const processedOrders = rawNewOrders.map((order: any) => {
                        if (!order || order.managerFeeDeducted || order.quotaConsumedAt) return order;
                        if (!deductionTriggerStatuses.includes(order.status)) return order;

                        // Audit Fix #7: Respect the plan mode stamped at creation; never re-price historical self-service orders
                        if (order.planModeAtCreation === 'self_service') {
                            return {
                                ...order,
                                quotaConsumedAt: new Date().toISOString(),
                                managerFeeDeducted: true,
                                managerFeeAmount: 0
                            };
                        }

                        const mId = String(order.merchantId || '').trim();
                        if (!mId) return order;

                        const matchedSupIdx = nextSuppliers.findIndex(s => String(s?.id || '').trim() === mId);
                        const matchedSup = matchedSupIdx >= 0 ? nextSuppliers[matchedSupIdx] : null;
                        const mgrPlan = matchedSup?.managerPlan;

                        if (!mgrPlan || mgrPlan.status !== 'active') return order;
                        if (mgrPlan.endDate && new Date(mgrPlan.endDate).getTime() <= Date.now()) return order;

                        const effectivePlanId = order.planIdAtCreation || mgrPlan.planId;
                        const effectiveCycleId = order.planCycleId || mgrPlan.cycleId || `MGR-${effectivePlanId}`;
                        const nowIso = new Date().toISOString();

                        // Count already-consumed orders in this cycle
                        const consumedInCycle = rawNewOrders.filter((o: any) => {
                            if (!o || o.id === order.id || o.status === 'ملغي') return false;
                            const sameMerchant = String(o.merchantId || '').trim() === mId;
                            if (!sameMerchant) return false;
                            const sameCycle = (o.planCycleId || mgrPlan.cycleId || `MGR-${effectivePlanId}`) === effectiveCycleId;
                            return sameCycle && Boolean(o.quotaConsumedAt || o.managerFeeDeducted);
                        }).length;

                        const cycleOrderNumber = consumedInCycle + 1;
                        let feeToDeduct = 0;
                        let quotaIncludedOrder = false;

                        if (effectivePlanId === 'monthly_1000' || effectivePlanId === 'monthly_700') {
                            const includedQuota = Number(mgrPlan.includedOrdersQuota ?? 50);
                            if (consumedInCycle < includedQuota) {
                                feeToDeduct = 0;
                                quotaIncludedOrder = true;
                            } else {
                                feeToDeduct = Number(mgrPlan.extraOrderFee ?? 20);
                                quotaIncludedOrder = false;
                            }
                        } else if (effectivePlanId === 'per_order_20') {
                            feeToDeduct = Number(order.lockedManagerFee ?? mgrPlan.orderFee ?? 20);
                        } else if (effectivePlanId === 'custom_manager' && !mgrPlan.customPrepaidQuota) {
                            feeToDeduct = Number(order.lockedManagerFee ?? mgrPlan.customOrderFee ?? mgrPlan.orderFee ?? 20);
                        }

                        // Deterministic financial key: merchantId + orderId + feeType
                        const deterministicTxId = `MGR-FEE-${matchedSup.id}-${order.id}`;
                        const existingTxs = Array.isArray(matchedSup.transactions) ? matchedSup.transactions : [];
                        const alreadyChargedInLedger = existingTxs.some(
                            (tx: any) => tx.id === deterministicTxId || (tx.type === 'manager_order_fee' && tx.referenceId === String(order.id))
                        );

                        if (feeToDeduct > 0 && !alreadyChargedInLedger) {
                            settingsChanged = true;
                            const prevBalPiasters = Math.round(Number(matchedSup.balance || 0) * 100);
                            const feePiasters = Math.round(feeToDeduct * 100);
                            const newBal = Number(((prevBalPiasters - feePiasters) / 100).toFixed(2));
                            const orderRef = order.orderNumber || order.id;
                            const feeTx = {
                                id: deterministicTxId,
                                merchantId: matchedSup.id,
                                merchantName: matchedSup.name,
                                date: nowIso,
                                type: 'manager_order_fee',
                                amount: -feeToDeduct,
                                balanceAfter: newBal,
                                referenceId: String(order.id || ''),
                                notes:
                                    effectivePlanId === 'monthly_1000' || effectivePlanId === 'monthly_700'
                                        ? `رسوم أوردر إضافي بعد كوتة الـ 50 المجانية (${feeToDeduct} ج.م) للأوردر #${orderRef} (ترتيب #${cycleOrderNumber})`
                                        : `خصم رسوم المدير المخصص (${feeToDeduct} ج.م) للأوردر #${orderRef}`
                            };

                            nextSuppliers[matchedSupIdx] = {
                                ...matchedSup,
                                balance: newBal,
                                transactions: [feeTx, ...existingTxs]
                            };

                            nextMerchantTxs = [feeTx, ...nextMerchantTxs.filter((tx: any) => tx.id !== deterministicTxId)];
                        }

                        return {
                            ...order,
                            quotaConsumedAt: nowIso,
                            quotaIncludedOrder,
                            cycleOrderNumber,
                            managerFeeDeducted: true,
                            managerFeeAmount: feeToDeduct,
                            lockedManagerFee: feeToDeduct
                        };
                    });

                    if (settingsChanged) {
                        currentSettings = {
                            ...currentSettings,
                            suppliers: nextSuppliers,
                            merchantTransactions: nextMerchantTxs
                        };
                    }

                    // Commerce Ecosystem: Fair-Quota consumption, Cancellation refunds & Pay-Per-Delivered billing
                    const commerceResult = processOrdersCommerceLifecycle(
                        currentOrders,
                        processedOrders,
                        currentSettings,
                        getCachedPlatformCommercialCatalog(),
                        activeStoreId
                    );

                    return {
                        ...p, 
                        [activeStoreId]: {
                            ...currentStore,
                            orders: commerceResult.orders,
                            settings: commerceResult.settings
                        }
                    };
                });
            }
        },
        setSettings: (updater: any) => {
            if(activeStoreId) {
                setAllStoresData(p => {
                    const currentSettings = p[activeStoreId]?.settings || INITIAL_SETTINGS;
                    let newSettings = typeof updater === 'function' ? updater(currentSettings) : updater;
                    
                    if (currentSettings === newSettings) return p;

                    if (newSettings.products && newSettings.products !== currentSettings.products) {
                        const migrated = migrateLegacyProductMerchantLinks(
                            newSettings.products,
                            newSettings.suppliers,
                            newSettings.partners
                        );
                        if (migrated.changed) {
                            newSettings = { ...newSettings, products: migrated.products };
                        }
                        const healed = autoHealProducts(newSettings.products, newSettings.warehouses || []);
                        if (healed !== newSettings.products) {
                            newSettings = { ...newSettings, products: healed };
                        }
                    }

                    const updatedStoreData = {
                        ...(p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] }),
                        settings: newSettings
                    };

                    // Immediate local persistence ensures quick reloads never lose freshly added products or images
                    db.saveLocal(activeStoreId, updatedStoreData);

                    return {
                        ...p, 
                        [activeStoreId]: updatedStoreData
                    };
                });
            }
        },
        setWallet: (updater: any) => {
             if(activeStoreId) {
                setAllStoresData(p => {
                    const currentWallet = p[activeStoreId]?.wallet || { balance: 0, transactions: [] };
                    const newWallet = typeof updater === 'function' ? updater(currentWallet) : updater;
                    
                    if (currentWallet === newWallet) return p;

                    if (newWallet && Array.isArray(newWallet.transactions)) {
                        const txs = newWallet.transactions;
                        newWallet.balance = txs.reduce((sum: number, t: any) => {
                            const amount = Number(t.amount) || 0;
                            if (t.category === 'supply_purchase' || t.category === 'supply_deposit' || t.category?.startsWith('supply_expense_')) return sum;
                            if ((t.details?.paidByPartnerId || t.details?.expensePaidBy || t.note?.includes('دفعهم') || t.note?.includes('شريك')) && !t.note?.includes('المحفظة المركزية')) return sum;
                            if (t.type === 'إيداع') {
                                if (t.status === 'cancelled') return sum;
                                if (t.status === 'pending' && (t.category === 'wallet_charge' || t.category === 'charge')) return sum;
                                return sum + amount;
                            }
                            if (t.type === 'سحب') return t.status === 'cancelled' ? sum : sum - amount;
                            return sum;
                        }, 0);
                    }

                    const updatedStoreData = {
                        ...(p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] }),
                        wallet: newWallet
                    };

                    // Immediate local persistence ensures quick reloads never restore deleted/edited wallet transactions
                    db.saveLocal(activeStoreId, updatedStoreData);

                    return {
                        ...p, 
                        [activeStoreId]: updatedStoreData
                    };
                });
            }
        },
        setTreasury: (updater: any) => {
             if(activeStoreId) {
                setAllStoresData(p => {
                    const currentTreasury = p[activeStoreId]?.treasury || { accounts: [{ id: '1', name: 'الخزينة الرئيسية', type: 'safe', balance: 0, currency: 'EGP' }, { id: '2', name: 'فودافون كاش', type: 'wallet', balance: 0, currency: 'EGP' }, { id: '3', name: 'الحساب البنكي', type: 'bank', balance: 0, currency: 'EGP' }], transactions: [] };
                    const newTreasury = typeof updater === 'function' ? updater(currentTreasury) : updater;
                    
                    if (currentTreasury === newTreasury) return p;

                    return {
                        ...p,
                        [activeStoreId]: {
                            ...(p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] }),
                            treasury: newTreasury
                        }
                    };
                });
            }
        },
        setCart: (updater: any) => {
            if(activeStoreId) {
                setAllStoresData(p => {
                    const currentCart = p[activeStoreId]?.cart || [];
                    const newCart = typeof updater === 'function' ? updater(currentCart) : updater;
                    
                    if (currentCart === newCart) return p;

                    return {
                        ...p, 
                        [activeStoreId]: {
                            ...(p[activeStoreId] || { orders: [], settings: INITIAL_SETTINGS, wallet: { balance: 0, transactions: [] }, cart: [], customers: [] }),
                            cart: newCart
                        }
                    };
                });
            }
        },
        onSave: forceSync,
    };

    const getNextOrderNumber = (orders: Order[]) => {
        const nums = orders
            .map(o => {
                const match = (o.orderNumber || '').match(/\d+/);
                return match ? parseInt(match[0]) : null;
            })
            .filter((n): n is number => n !== null);
        return nums.length > 0 ? Math.max(...nums) + 1 : 1;
    };

    const handlePlaceOrder = (orderData: any) => {
        if (!activeStoreId) return '123';
        const nextNum = getNextOrderNumber(pageProps.orders);
        const newOrder: Order = {
            id: `order-${Date.now()}`,
            orderNumber: `${nextNum}`,
            customerName: orderData.customerName,
            customerPhone: orderData.customerPhone,
            customerEmail: orderData.customerEmail,
            customerAddress: orderData.customerAddress,
            buildingNumber: orderData.buildingNumber,
            floorNumber: orderData.floorNumber,
            apartmentNumber: orderData.apartmentNumber,
            shippingCompany: orderData.shippingCompany,
            shippingArea: orderData.shippingArea,
            shippingFee: orderData.shippingFee,
            notes: orderData.notes,
            status: 'في_انتظار_المكالمة',
            date: new Date().toISOString(),
            items: pageProps.cart.map((item: any) => ({
                productId: item.productId || item.id,
                name: item.name,
                quantity: item.quantity,
                price: item.price,
                cost: item.cost || 0,
                weight: item.weight || 0,
            })),
            productPrice: (pageProps.cart || []).reduce((sum: number, item: any) => sum + ((item.price || 0) * (item.quantity || 1)), 0),
            productCost: (pageProps.cart || []).reduce((sum: number, item: any) => sum + ((item.cost || 0) * (item.quantity || 1)), 0),
            weight: (pageProps.cart || []).reduce((sum: number, item: any) => sum + ((item.weight || 0) * (item.quantity || 1)), 0),
            discount: orderData.discount || 0,
            orderType: 'standard',
            paymentMethod: orderData.paymentMethod || 'cash_on_delivery',
            productName: pageProps.cart.map((i: any) => i.name).join(', '),
            includeInspectionFee: false,
            isInsured: false,
            paymentStatus: 'بانتظار الدفع',
            preparationStatus: 'بانتظار التجهيز',
        };
        
        pageProps.setOrders((prev: Order[]) => [newOrder, ...prev]);
        knownOrderIdsRef.current.add(newOrder.id);

        // 🔔 Trigger Web Notification & In-App Alert Window for new pending order
        showOrderWebNotification(newOrder, {
            storeName: activeStore?.name || pageProps.settings?.storeName || 'متجري'
        });

        // Auto-register or update customer in store CRM
        if (orderData.customerPhone) {
            const normalizedPhone = normalizePhone(orderData.customerPhone);
            pageProps.setCustomers((prev: CustomerProfile[]) => {
                const exists = prev.find(c => normalizePhone(c.phone) === normalizedPhone);
                if (exists) {
                    return prev.map(c => normalizePhone(c.phone) === normalizedPhone ? {
                        ...c,
                        email: orderData.customerEmail || c.email,
                        totalOrders: (c.totalOrders || 0) + 1,
                        lastOrderDate: new Date().toISOString(),
                        loyaltyPoints: (c.loyaltyPoints || 0) + 10
                    } : c);
                }
                const newProfile: CustomerProfile = {
                    id: normalizedPhone,
                    name: orderData.customerName || 'عميل المتجر',
                    phone: orderData.customerPhone,
                    email: orderData.customerEmail || '',
                    address: orderData.customerAddress || '',
                    governorate: orderData.shippingArea || '',
                    city: '',
                    totalOrders: 1,
                    successfulOrders: 0,
                    returnedOrders: 0,
                    totalSpent: (newOrder.productPrice || 0) + (newOrder.shippingFee || 0) - (newOrder.discount || 0),
                    lastOrderDate: new Date().toISOString(),
                    firstOrderDate: new Date().toISOString(),
                    averageOrderValue: newOrder.productPrice || 0,
                    loyaltyPoints: 10
                };
                return [newProfile, ...prev];
            });
        }

        pageProps.setCart([]); // Clear cart
        try { localStorage.removeItem('storefront_cart'); } catch (e) {}
        triggerWebhooks(newOrder, pageProps.settings, activeStoreId || newOrder.store_id);
        return newOrder.id;
    };

    const handleAddToCart = (product: any, quantity: number = 1) => {
        const qtyToAdd = Math.max(1, Number(quantity) || 1);
        pageProps.setCart((prev: any[]) => {
            const existing = prev.find(item => (item.productId || item.id) === product.id);
            if (existing) {
                return prev.map(item => (item.productId || item.id) === product.id ? { ...item, quantity: (item.quantity || 1) + qtyToAdd } : item);
            }
            const newItem: OrderItem = {
                productId: product.id,
                name: product.name,
                price: product.price,
                cost: product.costPrice || 0,
                weight: product.weight || 0,
                thumbnail: product.thumbnail,
                quantity: qtyToAdd
            };
            return [...prev, newItem];
        });
    };

    const handleUpdateCartQuantity = (productId: string, quantity: number) => {
        if (quantity < 1) {
            handleRemoveFromCart(productId);
            return;
        }
        pageProps.setCart((prev: any[]) => prev.map(item => (item.productId || item.id) === productId ? { ...item, quantity } : item));
    };

    const handleRemoveFromCart = (productId: string) => {
        pageProps.setCart((prev: any[]) => prev.filter(item => (item.productId || item.id) !== productId));
    };

    if (isStoreNotFound) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-100/70 text-slate-800" dir="rtl">
                <div className="text-center space-y-4">
                    <h1 className="text-4xl font-bold">404</h1>
                    <p className="text-lg">هذا المتجر غير موجود أو غير مفعل.</p>
                </div>
            </div>
        );
    }

    if (isStandaloneStorefront) {
        if (!activeStoreId || isInitialLoad) return <WelcomeLoader userName="" />;
        
        return (
            <Suspense fallback={<WelcomeLoader userName="" />}>
                <Routes>
                    <Route path="/" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                    <Route path="/s/:storeSlug" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                    <Route path="/store" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                    <Route path="/products" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                    <Route path="/product/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                    <Route path="/products/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                    <Route path="/p/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                    <Route path="/cart" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                    <Route path="/checkout" element={<CheckoutPage {...pageProps} onPlaceOrder={handlePlaceOrder} />} />
                    <Route path="/order-success/:orderId" element={<OrderSuccessPage {...pageProps} />} />
                    <Route path="/track-order" element={<OrderTrackingPage orders={pageProps.orders} settings={pageProps.settings} />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </Suspense>
        );
    }

    return (
        <Suspense fallback={<GlobalLoader />}>
            <Routes>
                <Route path="/owner-login" element={<SignUpPage onPasswordSuccess={(user, password) => startOtpFlow(user, null, password)} users={users} setUsers={setUsers} />} />
                <Route path="/employee-login" element={<EmployeeLoginPage allStoresData={allStoresData} users={users} onLoginAttempt={handleEmployeeLogin} onRegisterRequest={handleEmployeeRegisterRequest} />} />
                <Route path="/auth/action" element={<FirebaseActionPage />} />
                <Route path="/auth/action/" element={<FirebaseActionPage />} />
                <Route path="/track-order" element={<OrderTrackingPage orders={pageProps.orders} settings={pageProps.settings} />} />
                <Route path="/order-action" element={<CustomerOrderActionPage orders={pageProps.orders} allStoresData={allStoresData} activeStore={pageProps.activeStore} setOrders={pageProps.setOrders} setAllStoresData={setAllStoresData} />} />
                <Route path="/order-action/" element={<CustomerOrderActionPage orders={pageProps.orders} allStoresData={allStoresData} activeStore={pageProps.activeStore} setOrders={pageProps.setOrders} setAllStoresData={setAllStoresData} />} />
                <Route path="/confirm-order/:id" element={<CustomerOrderActionPage orders={pageProps.orders} allStoresData={allStoresData} activeStore={pageProps.activeStore} setOrders={pageProps.setOrders} setAllStoresData={setAllStoresData} />} />
                <Route path="/cancel-order/:id" element={<CustomerOrderActionPage orders={pageProps.orders} allStoresData={allStoresData} activeStore={pageProps.activeStore} setOrders={pageProps.setOrders} setAllStoresData={setAllStoresData} />} />
                <Route path="/shared-report/:id" element={<SharedReportView />} />
                <Route path="/shared-audit/:auditId" element={<WarehouseSubmitPage />} />
                <Route path="/quote-approval/:id" element={<CustomerQuoteApprovalPage allStoresData={allStoresData} setAllStoresData={setAllStoresData} forceSync={forceSync} />} />
                <Route path="/quote-approval" element={<CustomerQuoteApprovalPage allStoresData={allStoresData} setAllStoresData={setAllStoresData} forceSync={forceSync} />} />
                <Route path="/welcome" element={<WelcomeLandingPage />} />
                <Route path="/landing" element={<WelcomeLandingPage />} />
                
                <Route path="/saeed" element={<AdminLayout currentUser={currentUser} handleLogout={handleLogout} theme={theme} setTheme={setTheme} isInitialLoad={isInitialLoad} allStoresData={allStoresData} users={users} impersonatingFromAdmin={impersonatingFromAdmin} activeStoreId={activeStoreId} onAdminPasswordSuccess={(user: User, password?: string) => startOtpFlow(user, null, password)} />}>
                    <Route index element={<AdminPage {...pageProps} onImpersonate={handleImpersonate} currentUser={currentUser as User} />} />
                    <Route path="select-store" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} onImpersonate={handleImpersonate} {...pageProps} />} />
                    <Route path="manage-stores" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} onImpersonate={handleImpersonate} {...pageProps} />} />
                    <Route path="projects" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} onImpersonate={handleImpersonate} {...pageProps} />} />
                    <Route path="account-settings" element={<AccountSettingsPage currentUser={currentUser} setCurrentUser={setCurrentUser} users={users} setUsers={setUsers} />} />
                </Route>

                <Route path="/employee" element={
                    <EmployeeLayoutWrapper 
                        currentUser={currentUser} onLogout={handleLogout}
                        isEmployeeSession={isEmployeeSession}
                        storeOwner={users.find(u => u.stores?.some(s => s.id === activeStoreId))}
                        activeStoreId={activeStoreId}
                        theme={theme} setTheme={setTheme}
                        allStoresData={allStoresData} users={users}
                        handleSetActiveStore={handleSetActiveStore}
                        installPrompt={installPrompt} onInstall={() => installPrompt?.prompt()}
                        isStandalone={isStandalone} isIos={isIos}
                    >
                        <Outlet/>
                    </EmployeeLayoutWrapper>
                }>
                    <Route index element={<EmployeeDashboardPage currentUser={currentUser} orders={pageProps.orders} setOrders={pageProps.setOrders} settings={pageProps.settings} activeStore={pageProps.activeStore} />} />
                    <Route path="dashboard" element={<EmployeeDashboardPage currentUser={currentUser} orders={pageProps.orders} setOrders={pageProps.setOrders} settings={pageProps.settings} activeStore={pageProps.activeStore} />} />
                    <Route path="confirmation-queue" element={
                        <EmployeePermissionRoute currentUser={currentUser} permission="ORDERS_MANAGE">
                            <ConfirmationQueuePage currentUser={currentUser} orders={pageProps.orders} setOrders={pageProps.setOrders} settings={pageProps.settings} setSettings={pageProps.setSettings} activeStore={pageProps.activeStore} onRefresh={() => pageProps.activeStore?.id && refreshStoreData(pageProps.activeStore.id)} forceSync={pageProps.forceSync} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} />
                        </EmployeePermissionRoute>
                    } />
                    <Route path="pos" element={
                        <EmployeePermissionRoute currentUser={currentUser} permission="POS_VIEW">
                            <POSPage settings={pageProps.settings} updateSettings={pageProps.setSettings} orders={pageProps.orders} wallet={pageProps.wallet} treasury={pageProps.treasury} updateStoreData={(data) => setAllStoresData(p => ({ ...p, [activeStoreId!]: { ...p[activeStoreId!], ...data } }))} currentUser={currentUser} activeStore={pageProps.activeStore} customers={pageProps.customers} />
                        </EmployeePermissionRoute>
                    } />
                    <Route path="quotations" element={<QuotationsPage {...pageProps} />} />
                    <Route path="my-activity" element={<EmployeeActivityPage currentUser={currentUser} orders={pageProps.orders} />} />
                    <Route path="customers" element={
                        <EmployeePermissionRoute currentUser={currentUser} permission="CUSTOMERS_VIEW">
                            <CustomersPage 
                                orders={pageProps.orders} 
                                loyaltyData={{}} 
                                customers={pageProps.customers}
                                settings={pageProps.settings}
                                onUpdateCustomer={pageProps.onUpdateCustomer}
                            />
                        </EmployeePermissionRoute>
                    } />
                    <Route path="products" element={
                        <EmployeePermissionRoute currentUser={currentUser} permission="PRODUCTS_VIEW">
                            <ProductsPage {...pageProps} orders={pageProps.orders} />
                        </EmployeePermissionRoute>
                    } />
                    <Route path="inventory-transfers" element={
                        <EmployeePermissionRoute currentUser={currentUser} permission="INVENTORY_MANAGE">
                            <InventoryTransfers settings={pageProps.settings} updateSettings={pageProps.setSettings} currentUser={currentUser} />
                        </EmployeePermissionRoute>
                    } />
                    <Route path="account-settings" element={<EmployeeAccountSettingsPage currentUser={currentUser} setCurrentUser={setCurrentUser} users={users} setUsers={setUsers} />} />
                </Route>

                <Route path="/" element={
                    <OwnerLayoutWrapper
                        currentUser={currentUser}
                        setCurrentUser={setCurrentUser}
                        users={users}
                        setUsers={setUsers}
                        isEmployeeSession={isEmployeeSession}
                        welcomeScreenShown={welcomeScreenShown}
                        setWelcomeScreenShown={setWelcomeScreenShown}
                        handleLogout={handleLogout}
                        isSidebarOpen={isSidebarOpen}
                        setIsSidebarOpen={setIsSidebarOpen}
                        activeStore={activeStore}
                        activeStoreId={activeStoreId}
                        handleSetActiveStore={handleSetActiveStore}
                        settings={pageProps.settings}
                        orders={pageProps.orders}
                        theme={theme}
                        setTheme={setTheme}
                        dbSyncMode={dbSyncMode}
                        setDbSyncMode={setDbSyncMode}
                        forceSync={forceSync}
                        forcePullFromCloud={forcePullFromCloud}
                        saveStatus={saveStatus}
                        saveMessage={saveMessage}
                        unsavedChanges={getUnsavedChanges()}
                        isShippingCalculatorOpen={isShippingCalculatorOpen}
                        setIsShippingCalculatorOpen={setIsShippingCalculatorOpen}
                        isInitialLoad={isInitialLoad}
                        impersonatingFromAdmin={impersonatingFromAdmin}
                        onExitImpersonation={handleExitImpersonation}
                    />
                }>
                    <Route index element={
                        (currentUser?.defaultStoreId && currentUser.stores?.some(s => s.id === currentUser.defaultStoreId))
                            ? <Navigate to={`/store/${currentUser.defaultStoreId}/dashboard`} replace />
                            : (currentUser?.stores && currentUser.stores.length === 1)
                                ? <Navigate to={`/store/${currentUser.stores[0].id}/dashboard`} replace />
                                : <Navigate to="/select-store" replace />
                    } />
                    <Route path="select-store" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} {...pageProps} />} />
                    <Route path="manage-stores" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} {...pageProps} />} />
                    <Route path="projects" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} {...pageProps} />} />
                    <Route path="create-store" element={<CreateStorePage currentUser={currentUser} onStoreCreated={handleStoreCreated} />} />
                    <Route path="account-settings" element={<AccountSettingsPage currentUser={currentUser} setCurrentUser={setCurrentUser} users={users} setUsers={setUsers} />} />
                </Route>

                <Route path="/store/:storeId" element={
                    <OwnerLayoutWrapper
                        currentUser={currentUser}
                        setCurrentUser={setCurrentUser}
                        users={users}
                        setUsers={setUsers}
                        isEmployeeSession={isEmployeeSession}
                        welcomeScreenShown={welcomeScreenShown}
                        setWelcomeScreenShown={setWelcomeScreenShown}
                        handleLogout={handleLogout}
                        isSidebarOpen={isSidebarOpen}
                        setIsSidebarOpen={setIsSidebarOpen}
                        activeStore={activeStore}
                        activeStoreId={activeStoreId}
                        handleSetActiveStore={handleSetActiveStore}
                        settings={pageProps.settings}
                        orders={pageProps.orders}
                        theme={theme}
                        setTheme={setTheme}
                        dbSyncMode={dbSyncMode}
                        setDbSyncMode={setDbSyncMode}
                        forceSync={forceSync}
                        forcePullFromCloud={forcePullFromCloud}
                        saveStatus={saveStatus}
                        saveMessage={saveMessage}
                        unsavedChanges={getUnsavedChanges()}
                        isShippingCalculatorOpen={isShippingCalculatorOpen}
                        setIsShippingCalculatorOpen={setIsShippingCalculatorOpen}
                        isInitialLoad={isInitialLoad}
                        impersonatingFromAdmin={impersonatingFromAdmin}
                        onExitImpersonation={handleExitImpersonation}
                    />
                }>
                    <Route index element={<Navigate to="dashboard" replace />} />
                    <Route path="dashboard" element={<Dashboard {...pageProps} />} />
                    <Route path="maintenance" element={<MaintenancePage currentStoreId={activeStoreId!} settings={pageProps.settings} setSettings={pageProps.setSettings} customers={pageProps.customers} setCustomers={pageProps.setCustomers} products={pageProps.products} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} setOrders={pageProps.setOrders} />} />
                    <Route path="confirmation-queue" element={<ConfirmationQueuePage currentUser={currentUser} orders={pageProps.orders} setOrders={pageProps.setOrders} settings={pageProps.settings} setSettings={pageProps.setSettings} activeStore={pageProps.activeStore} onRefresh={() => pageProps.activeStore?.id && refreshStoreData(pageProps.activeStore.id)} forceSync={pageProps.forceSync} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} />} />
                    <Route path="orders" element={<OrdersList {...pageProps} currentUser={currentUser} addLoyaltyPointsForOrder={() => {}} />} />
                    <Route path="quotations" element={<QuotationsPage {...pageProps} />} />
                    <Route path="agency-hub" element={<ModuleFeatureGate moduleId="agency_hub" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><AgencyHubPage storeId={activeStoreId} settings={pageProps.settings} updateSettings={pageProps.setSettings} orders={pageProps.orders} setOrders={pageProps.setOrders} wallet={pageProps.wallet} setWallet={pageProps.setWallet} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} customers={pageProps.customers} currentUser={currentUser} allStoresData={allStoresData} /></ModuleFeatureGate>} />
                    <Route path="agency" element={<Navigate to="../agency-hub" replace />} />
                    <Route path="merchant-settlement" element={<Navigate to="../agency-hub?tab=settlements" replace />} />
                    <Route path="dropshipping/new" element={<ModuleFeatureGate moduleId="dropshipping" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><CreateDropshippingOrderPage {...pageProps} /></ModuleFeatureGate>} />
                    <Route path="returns" element={<OrderReturnsPage settings={pageProps.settings} updateSettings={pageProps.setSettings} orders={pageProps.orders} updateStoreData={(data) => setAllStoresData(p => ({ ...p, [activeStoreId!]: { ...p[activeStoreId!], ...data } }))} currentUser={currentUser} />} />
                    <Route path="pos" element={<ModuleFeatureGate moduleId="pos" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><POSPage settings={pageProps.settings} updateSettings={pageProps.setSettings} orders={pageProps.orders} wallet={pageProps.wallet} treasury={pageProps.treasury} updateStoreData={(data) => setAllStoresData(p => ({ ...p, [activeStoreId!]: { ...p[activeStoreId!], ...data } }))} currentUser={currentUser} activeStore={pageProps.activeStore} customers={pageProps.customers} /></ModuleFeatureGate>} />
                    <Route path="cash-management" element={<ModuleFeatureGate moduleId="advanced_finance" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><CashManagement settings={pageProps.settings} updateSettings={pageProps.setSettings} currentUser={currentUser} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} wallet={pageProps.wallet} setWallet={pageProps.setWallet} orders={pageProps.orders} /></ModuleFeatureGate>} />
                    <Route path="purchase-returns" element={<ModuleFeatureGate moduleId="dropshipping" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><PurchaseReturnsPage settings={pageProps.settings} updateSettings={pageProps.setSettings} currentUser={currentUser} /></ModuleFeatureGate>} />
                    <Route path="orders/new" element={<CreateOrderPage {...pageProps} />} />
                    <Route path="orders/edit/:id" element={<EditOrderPage {...pageProps} />} />
                    <Route path="create-order" element={<Navigate to="../orders/new" replace />} />
                    <Route path="products" element={<ProductsPage {...pageProps} orders={pageProps.orders} />} />
                    <Route path="inventory-transfers" element={<InventoryTransfers settings={pageProps.settings} updateSettings={pageProps.setSettings} currentUser={currentUser} />} />
                    <Route path="customers" element={
                      <CustomersPage 
                        orders={pageProps.orders} 
                        loyaltyData={{}} 
                        customers={pageProps.customers}
                        settings={pageProps.settings}
                        onUpdateCustomer={pageProps.onUpdateCustomer}
                      />
                    } />
                    <Route path="wallet" element={<WalletPage {...pageProps} activeStoreId={activeStoreId || undefined} />} />
                    <Route path="shipping-wallet" element={<ShippingWalletPage {...pageProps} activeStoreId={activeStoreId || undefined} />} />
                    <Route path="subscription" element={<CommerceSubscriptionPage storeId={activeStoreId!} orders={pageProps.orders} settings={pageProps.settings} setSettings={pageProps.setSettings} wallet={pageProps.wallet} setWallet={pageProps.setWallet} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData} />} />
                    <Route path="settings" element={<SettingsPage {...pageProps} onManualSave={currentUser?.isAdmin ? handleManualMigration : undefined} />} />
                    <Route path="customize-store" element={<StoreCustomizationPage {...pageProps} initialSection="colors" />} />
                    <Route path="shipping" element={<ShippingPage {...pageProps} />} />
                    <Route path="failed-delivery-compensation" element={<FailedDeliveryCompensationPage orders={pageProps.orders} setOrders={pageProps.setOrders} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} settings={pageProps.settings} updateSettings={pageProps.setSettings} forceSync={pageProps.forceSync} wallet={pageProps.wallet} setWallet={pageProps.setWallet} customers={pageProps.customers} currentUser={currentUser} />} />
                    <Route path="abandoned-carts" element={<AbandonedCartsPage {...pageProps} />} />
                    <Route path="discounts" element={<DiscountsPage {...pageProps} />} />
                    <Route path="reviews" element={<ReviewsPage {...pageProps} />} />
                    <Route path="collections" element={<CollectionsPage {...pageProps} />} />
                    <Route path="product-options" element={<ProductOptionsPage {...pageProps} />} />
                    <Route path="expenses" element={<ExpensesPage {...pageProps} settings={pageProps.settings} updateSettings={pageProps.setSettings} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} />} />
                    <Route path="marketing" element={<MarketingPage {...pageProps} />} />
                    <Route path="ai-assistant" element={<ModuleFeatureGate moduleId="ai_assistant" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><ChatBot {...pageProps} /></ModuleFeatureGate>} />
                    <Route path="reports" element={<AnalyticsPage {...pageProps} />} />
                    <Route path="standard-reports" element={<ReportsPage {...pageProps} />} />
                    <Route path="collections-report" element={<CollectionsReportPage {...pageProps} />} />
                    <Route path="activity-logs" element={<ActivityLogsPage logs={pageProps.settings?.activityLogs || []} />} />
                    <Route path="suppliers" element={<ModuleFeatureGate moduleId="dropshipping" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><SuppliersPage {...pageProps} orders={pageProps.orders} /></ModuleFeatureGate>} />
                    <Route path="merchants" element={<Navigate to="../agency-hub?tab=merchants" replace />} />
                    <Route path="partners" element={<ModuleFeatureGate moduleId="agency_hub" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><PartnersPage settings={pageProps.settings} updateSettings={pageProps.setSettings} wallet={pageProps.wallet} setWallet={pageProps.setWallet} orders={pageProps.orders} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} /></ModuleFeatureGate>} />
                    <Route path="partners/:partnerId" element={<ModuleFeatureGate moduleId="agency_hub" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><PartnerProfilePage settings={pageProps.settings} updateSettings={pageProps.setSettings} wallet={pageProps.wallet} setWallet={pageProps.setWallet} orders={pageProps.orders} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} /></ModuleFeatureGate>} />
                    <Route path="suppliers/:supplierId" element={<ModuleFeatureGate moduleId="dropshipping" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><MerchantProfilePage settings={pageProps.settings} updateSettings={pageProps.setSettings} orders={pageProps.orders} setOrders={pageProps.setOrders} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} customers={pageProps.customers} currentUser={currentUser} /></ModuleFeatureGate>} />
                    <Route path="reconciliation" element={<ModuleFeatureGate moduleId="advanced_finance" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><ExcelReconciliationPage allStoresData={allStoresData} updateStoreData={(id, updater) => { setAllStoresData(p => { const draft = { ...p }; if(draft[id]) { const cloned = JSON.parse(JSON.stringify(draft[id])); updater(cloned); draft[id] = cloned; db.saveLocal(id, cloned); } return draft; }); }} currentUserName={currentUser?.name} /></ModuleFeatureGate>} />
                    <Route path="pages" element={<PagesManager {...pageProps} />} />
                    <Route path="settings/payment" element={<PaymentSettingsPage {...pageProps} />} />
                    <Route path="settings/employees" element={<EmployeesPage {...pageProps} activeStoreId={activeStoreId} />} />
                    <Route path="employees-payroll" element={<ModuleFeatureGate moduleId="advanced_finance" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><EmployeesPayrollPage {...pageProps} /></ModuleFeatureGate>} />
                    <Route path="team-chat" element={<TeamChatPage {...pageProps} activeStoreId={activeStoreId} />} />
                    <Route path="whatsapp" element={<ModuleFeatureGate moduleId="whatsapp_api" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><WhatsAppPage {...pageProps} onRefresh={() => activeStoreId ? refreshStoreData(activeStoreId) : Promise.resolve()} /></ModuleFeatureGate>} />
                    <Route path="omnichannel-auto" element={<OmnichannelAutoReplyPage settings={pageProps.settings} setSettings={pageProps.setSettings} products={pageProps.products} activeStoreId={activeStoreId} storeData={activeStoreId ? allStoresData[activeStoreId] : undefined} forceSync={pageProps.forceSync} />} />
                    <Route path="treasury" element={<ModuleFeatureGate moduleId="advanced_finance" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><TreasuryPage settings={pageProps.settings} setSettings={pageProps.setSettings} treasury={pageProps.treasury} setTreasury={pageProps.setTreasury} wallet={pageProps.wallet} setWallet={pageProps.setWallet} orders={pageProps.orders} currentUser={currentUser} /></ModuleFeatureGate>} />
                    
                    {/* Coming Soon Routes */}
                    <Route path="product-attributes" element={<ComingSoonPage />} />
                    <Route path="withdrawals" element={<ComingSoonPage />} />
                    <Route path="design-templates" element={<StoreCustomizationPage {...pageProps} initialSection="templates" />} />
                    <Route path="domain" element={<ModuleFeatureGate moduleId="custom_domain" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><DomainSettingsPage activeStoreId={activeStoreId} storeData={allStoresData[activeStoreId] || null} settings={pageProps.settings} setSettings={pageProps.setSettings} users={users} /></ModuleFeatureGate>} />
                    <Route path="legal-pages" element={<ComingSoonPage />} />
                    <Route path="apps" element={<ModuleFeatureGate moduleId="api_webhooks" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><AppsPage storeId={activeStoreId} storeData={allStoresData[activeStoreId] || null} onUpdateSettings={pageProps.setSettings} onPersistStoreData={pageProps.forceSync} onUpdateOrders={pageProps.setOrders} onRefresh={pageProps.onRefresh} hostUrl={pageProps.settings.customAppDomain || window.location.origin} /></ModuleFeatureGate>} />
                    <Route path="settings/tax" element={<ComingSoonPage />} />
                    <Route path="settings/developer" element={
                        <ModuleFeatureGate moduleId="api_webhooks" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}>
                        <DeveloperSettingsPage 
                            settings={pageProps.settings} 
                            setSettings={pageProps.setSettings} 
                            activeStoreId={activeStoreId} 
                            activeStore={activeStore}
                            hostUrl={pageProps.settings.customAppDomain || window.location.origin}
                            dbSyncMode={dbSyncMode}
                            setDbSyncMode={setDbSyncMode}
                            forcePullFromCloud={pageProps.forcePullFromCloud}
                            forceSync={pageProps.forceSync}
                            saveStatus={saveStatus}
                            saveMessage={saveMessage}
                            allStoresData={allStoresData}
                            setAllStoresData={setAllStoresData}
                        />
                        </ModuleFeatureGate>
                    } />
                    <Route path="webhook-monitor" element={<ModuleFeatureGate moduleId="api_webhooks" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><WebhookMonitorPage settings={pageProps.settings} setSettings={pageProps.setSettings} orders={pageProps.orders} activeStoreId={activeStoreId} currentUser={currentUser} /></ModuleFeatureGate>} />
                    <Route path="docs" element={<ModuleFeatureGate moduleId="api_webhooks" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><ApiDocsPage activeStore={activeStore} settings={pageProps.settings} currentUser={currentUser} /></ModuleFeatureGate>} />
                    <Route path="api-docs" element={<ModuleFeatureGate moduleId="api_webhooks" settings={pageProps.settings} setSettings={pageProps.setSettings} currentUser={currentUser} users={users} allStoresData={allStoresData} setAllStoresData={setAllStoresData}><ApiDocsPage activeStore={activeStore} settings={pageProps.settings} currentUser={currentUser} /></ModuleFeatureGate>} />
                    <Route path="tracking" element={<OrderTrackingPage orders={pageProps.orders} settings={pageProps.settings} />} />
                    <Route path="track-order" element={<OrderTrackingPage orders={pageProps.orders} settings={pageProps.settings} />} />
                    <Route path="select-store" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} {...pageProps} />} />
                    <Route path="manage-stores" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} {...pageProps} />} />
                    <Route path="projects" element={<ManageSitesPage ownedStores={currentUser?.stores || []} collaboratingStores={[]} setActiveStoreId={handleSetActiveStore} currentUser={currentUser} setCurrentUser={setCurrentUser} {...pageProps} />} />
                    <Route path="account-settings" element={<AccountSettingsPage currentUser={currentUser} setCurrentUser={setCurrentUser} users={users} setUsers={setUsers} />} />
                    <Route path="saeed" element={<Navigate to="/saeed" replace />} />
                </Route>

                {/* Standalone Public Docs Route */}
                <Route path="/docs" element={<ApiDocsPage activeStore={activeStore} settings={allStoresData[activeStoreId || '']?.settings || INITIAL_SETTINGS} currentUser={currentUser} />} />
                <Route path="/api-docs" element={<ApiDocsPage activeStore={activeStore} settings={allStoresData[activeStoreId || '']?.settings || INITIAL_SETTINGS} currentUser={currentUser} />} />

                <Route path="/store/:storeId/partner-portal" element={
                    <PartnerPortal 
                        allStoresData={allStoresData} 
                        portalMode="partner"
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />
                <Route path="/store/:storeId/partner-portal/:tab" element={
                    <PartnerPortal 
                        allStoresData={allStoresData} 
                        portalMode="partner"
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />
                <Route path="/store/:storeId/merchant-portal" element={
                    <MerchantPortal 
                        allStoresData={allStoresData} 
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />
                <Route path="/store/:storeId/merchant-portal/:tab" element={
                    <MerchantPortal 
                        allStoresData={allStoresData} 
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />
                <Route path="/merchant-portal" element={
                    <MerchantPortal 
                        allStoresData={allStoresData} 
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />
                <Route path="/merchant-portal/:tab" element={
                    <MerchantPortal 
                        allStoresData={allStoresData} 
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />
                <Route path="/partner-portal" element={
                    <PartnerPortal 
                        allStoresData={allStoresData} 
                        portalMode="partner"
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />
                <Route path="/partner-portal/:tab" element={
                    <PartnerPortal 
                        allStoresData={allStoresData} 
                        portalMode="partner"
                        updateSettings={(newSettings) => {
                            setAllStoresData(p => {
                                const draft = { ...p };
                                return draft;
                            });
                        }} 
                        showToast={(msg, type) => {}} 
                    />
                } />

                <Route path="store" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                <Route path="products" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                <Route path="product/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="products/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="p/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="cart" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                <Route path="checkout" element={<CheckoutPage {...pageProps} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="order-success/:orderId" element={<OrderSuccessPage {...pageProps} />} />

                {/* Path with store ID or slug */}
                <Route path="/s/:storeSlug" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                <Route path="/store/:storeId/store" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                <Route path="/store/:storeId/catalog" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                <Route path="/store/:storeId/product/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="/store/:storeId/products/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="/store/:storeId/p/:slug" element={<ProductDetailPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="/store/:storeId/cart" element={<StorefrontPage {...pageProps} onAddToCart={handleAddToCart} onUpdateCartQuantity={handleUpdateCartQuantity} onRemoveFromCart={handleRemoveFromCart} />} />
                <Route path="/store/:storeId/checkout" element={<CheckoutPage {...pageProps} onPlaceOrder={handlePlaceOrder} />} />
                <Route path="/store/:storeId/order-success/:orderId" element={<OrderSuccessPage {...pageProps} />} />
                <Route path="*" element={<CatchAllRedirect currentUser={currentUser} isEmployeeSession={isEmployeeSession} activeStoreId={activeStoreId} />} />
            </Routes>
            {showCongratsModal && (
                <CongratsModal 
                    isOpen={showCongratsModal}
                    onClose={() => setShowCongratsModal(false)}
                    title="تهانينا!"
                    message="تم تفعيل المتجر الخاص بك بنجاح. يمكنك الآن البدء في استقبال الطلبات وإدارة منتجاتك بسهولة."
                />
            )}
            <UniversalInstallPrompt 
                installPrompt={installPrompt} 
                onInstall={() => installPrompt?.prompt()} 
                isStandalone={isStandalone} 
                isIos={isIos} 
            />
            {currentUser && !isStandaloneStorefront && (
                <SmartUpdatesWidget isAdminView={true} primaryColor="#6366f1" />
            )}
            <InAppAlertSystem />
            <NewOrderAlertModal 
                activeStoreId={activeStoreId}
                storeName={activeStore?.name}
                onUpdateOrderStatus={(orderId, newStatus) => {
                    pageProps.setOrders((prev: Order[]) =>
                        prev.map(o => o.id === orderId ? { ...o, status: newStatus as any } : o)
                    );
                }}
                onNavigateToOrder={(orderId) => {
                    if (activeStoreId) {
                        navigate(`/store/${activeStoreId}/orders?search=${encodeURIComponent(orderId)}`);
                    } else if (isEmployeeSession) {
                        navigate('/employee/confirmation-queue');
                    }
                }}
            />
        </Suspense>
    );
};

export const AppWrapper = () => (
    <BrowserRouter future={{ v7_relativeSplatPath: true, v7_startTransition: true }}>
        <Suspense fallback={<GlobalLoader />}>
            <AppComponent />
        </Suspense>
    </BrowserRouter>
);

export default AppWrapper;
