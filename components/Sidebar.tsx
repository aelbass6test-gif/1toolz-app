import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { 
    LayoutDashboard, ShoppingCart, Eye, PhoneForwarded, Plus,
    Archive, Package, ClipboardList, ListOrdered, Star, Grid3x3, Users, Truck, Percent, 
    Wallet as WalletIcon, ArrowRightLeft, LayoutGrid, Brush, FileText, Globe, BarChart2, Shield, ShieldAlert,
    AppWindow, Settings2, CreditCard, Landmark, Users2, Code, Receipt, ChevronRight, ChevronLeft, ChevronsRight, ChevronsLeft, X, UserCog, History, Megaphone, MessageSquare, Wand2, DollarSign, RotateCcw, RotateCw, Monitor, Handshake,
    Search, ChevronDown, Minimize2, Maximize2, Wrench, FileSpreadsheet, Activity, PanelLeftClose, PanelLeftOpen, Building2, Lock, Sparkles, Bot
} from 'lucide-react';
import { Store as StoreType, Settings } from '../types';
import { evaluateStoreModuleAccess, getRouteModuleId, getStoreVerificationTier, isStoreVerified, usePlatformCommercialCatalog } from '../utils/commerceEcosystem';
import { getOwnerRouteRequiredPermission, hasEffectiveOwnerPermission } from '../utils/ownerPermissions';
import { VerifiedStoreBadge } from './VerifiedStoreBadge';

interface SidebarProps {
  activeStore: StoreType | undefined;
  settings?: Settings;
  isOpen?: boolean;
  onClose?: () => void;
  isDesktopCollapsed?: boolean;
  onToggleDesktopCollapse?: () => void;
  pendingRequestsCounts?: { merchants: number, partners: number };
  isAdmin?: boolean;
  isImpersonating?: boolean;
}

const Sidebar: React.FC<SidebarProps> = ({ 
    activeStore, 
    settings, 
    isOpen, 
    onClose,
    isDesktopCollapsed = false,
    onToggleDesktopCollapse,
    pendingRequestsCounts = { merchants: 0, partners: 0 },
    isAdmin = false,
    isImpersonating = false
}) => {
    const location = useLocation();
    const { catalog } = usePlatformCommercialCatalog();
    const isPosEnabled = settings?.isPosEnabled !== false;
    const storePrefix = activeStore ? `/store/${activeStore.id}` : '';
    const prevPathnameRef = useRef(location.pathname);
    
    // Close sidebar on route change (for mobile)
    useEffect(() => {
        if (prevPathnameRef.current !== location.pathname) {
            if (onClose) {
                onClose();
            }
        }
        prevPathnameRef.current = location.pathname;
    }, [location.pathname, onClose]);

    // Define Navigation Items (clean executive labels — only real operational counters shown as badges)
    const navItems: Array<{
        type: 'group';
        title: string;
        links: Array<{
            to: string;
            label: string;
            icon: React.ReactNode;
            external?: boolean;
            badge?: { text: string; color: string };
        }>;
    }> = [
        { 
            type: 'group', 
            title: 'الرئيسية والمتابعة العامة', 
            links: [
                { to: `${storePrefix}/dashboard`, label: 'لوحة التحكم الرئيسية', icon: <LayoutDashboard size={17} /> },
                { to: `${storePrefix}/store`, label: 'معاينة المتجر المباشر', icon: <Eye size={17} />, external: true },
                { to: `${storePrefix}/reports`, label: 'تحليلات الأداء الذكية', icon: <BarChart2 size={17} /> },
                { to: `${storePrefix}/standard-reports`, label: 'تقارير المبيعات التفصيلية', icon: <FileSpreadsheet size={17} /> },
                { to: `${storePrefix}/activity-logs`, label: 'سجل نشاط النظام والعمليات', icon: <Activity size={17} /> },
                { to: `${storePrefix}/webhook-monitor`, label: 'مراقب الربط البرمجي Webhooks', icon: <Activity size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'إدارة المبيعات والطلبيات',
            links: [
                ...(isPosEnabled ? [{ 
                    to: `${storePrefix}/pos`, 
                    label: 'كاشير - نقطة البيع (POS)', 
                    icon: <Monitor size={17} />
                }] : []),
                { to: `${storePrefix}/create-order`, label: 'إنشاء طلب جديد', icon: <Plus size={17} /> },
                { to: `${storePrefix}/orders`, label: 'سجل الطلبيات والمبيعات', icon: <ShoppingCart size={17} /> },
                { to: `${storePrefix}/quotations`, label: 'عروض الأسعار والفواتير', icon: <FileSpreadsheet size={17} /> },
                { to: `${storePrefix}/confirmation-queue`, label: 'تأكيد الطلبات والمعالجة', icon: <PhoneForwarded size={17} /> },
                { to: `${storePrefix}/dropshipping`, label: 'إدارة الدروب شيبينغ والتوريد', icon: <Package size={17} /> },
                { to: `${storePrefix}/returns`, label: 'إدارة مرتجعات المبيعات', icon: <RotateCcw size={17} /> },
                { to: `${storePrefix}/abandoned-carts`, label: 'السلات الشرائية المتروكة', icon: <Archive size={17} /> },
                { to: `${storePrefix}/failed-delivery-compensation`, label: 'تعويضات الشحن الفاشل', icon: <ShieldAlert size={17} /> },
                { to: `${storePrefix}/tracking`, label: 'تتبع الشحنات الموحد', icon: <Search size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'كتالوج المنتجات والمخزون',
            links: [
                { to: `${storePrefix}/products`, label: 'المنظومة والمخزون الموحد', icon: <Package size={17} /> },
                { to: `${storePrefix}/collections`, label: 'مجموعات وتصنيفات المنتجات', icon: <Grid3x3 size={17} /> },
                { to: `${storePrefix}/collections-report`, label: 'تقرير مبيعات المجموعات', icon: <BarChart2 size={16} /> },
                { to: `${storePrefix}/product-options`, label: 'خيارات ومتغيرات المنتجات', icon: <ClipboardList size={17} /> },
                { to: `${storePrefix}/reviews`, label: 'تقييمات وآراء العملاء', icon: <Star size={17} /> },
                { to: `${storePrefix}/inventory-transfers`, label: 'تحويلات المخزون الداخلية', icon: <ArrowRightLeft size={17} /> },
                { to: `${storePrefix}/purchase-returns`, label: 'مرتجعات المشتريات (موردين)', icon: <RotateCw size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'التسويق وعلاقات العملاء CRM',
            links: [
                { to: `${storePrefix}/customers`, label: 'قاعدة بيانات العملاء', icon: <Users size={17} /> },
                { to: `${storePrefix}/whatsapp`, label: 'شات ورسائل واتساب للعملاء', icon: <MessageSquare size={17} /> },
                { to: `${storePrefix}/omnichannel-auto`, label: 'أتمتة الردود (IG · FB · WA)', icon: <Bot size={17} /> },
                { to: `${storePrefix}/ai-assistant`, label: 'مستشار الذكاء الاصطناعي (AI)', icon: <Wand2 size={17} /> },
                { to: `${storePrefix}/marketing`, label: 'الحملات التسويقية والترويج', icon: <Megaphone size={17} /> },
                { to: `${storePrefix}/discounts`, label: 'قسائم التخفيض وكوبونات الترويج', icon: <Percent size={17} /> },
                { to: `${storePrefix}/team-chat`, label: 'الدردشة الداخلية للفريق', icon: <MessageSquare size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'منظومة الموكلين والشركاء',
            links: [
                { 
                    to: `${storePrefix}/agency-hub`, 
                    label: 'إدارة منظومة الموكلين الشاملة', 
                    icon: <Building2 size={17} />,
                    badge: pendingRequestsCounts.merchants > 0 
                      ? { text: `${pendingRequestsCounts.merchants}`, color: "bg-rose-500 text-white font-mono tabular-nums text-[10px] font-black" }
                      : undefined
                },
                { to: `${storePrefix}/suppliers`, label: 'إدارة الموردين والمخازن المباشرة', icon: <Handshake size={17} /> },
                { 
                    to: `${storePrefix}/partners`, 
                    label: 'إدارة الشركاء والمسوقين', 
                    icon: <Users2 size={17} />,
                    badge: pendingRequestsCounts.partners > 0
                      ? { text: `${pendingRequestsCounts.partners}`, color: "bg-rose-500 text-white font-mono tabular-nums text-[10px] font-black" }
                      : undefined
                },
                { to: `${storePrefix}/purchase-returns`, label: 'مرتجعات المشتريات (موردين)', icon: <RotateCw size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'نظام الإدارة المالية الشاملة',
            links: [
                { to: `${storePrefix}/wallet`, label: 'المحفظة الماليّة المركزيّة', icon: <WalletIcon size={17} /> },
                { to: `${storePrefix}/shipping-wallet`, label: 'محفظة مصاريف الشحن المقدم', icon: <Truck size={17} /> },
                { to: `${storePrefix}/subscription`, label: 'الاشتراك ومحفظة الكوتا والموديولات', icon: <Sparkles size={17} /> },
                { to: `${storePrefix}/treasury`, label: 'الخزائن وصناديق السيولة المالية', icon: <Landmark size={17} /> },
                { to: `${storePrefix}/expenses`, label: 'المصروفات والتكاليف العامة', icon: <DollarSign size={17} /> },
                { to: `${storePrefix}/employees-payroll`, label: 'كشوف المرتبات والأجور', icon: <Receipt size={17} /> },
                { to: `${storePrefix}/reconciliation`, label: 'كاشف التحصيلات ومطابقة الإكسيل', icon: <FileSpreadsheet size={17} /> },
                { to: `${storePrefix}/cash-management`, label: 'إدارة العهد النقدية', icon: <Landmark size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'الشحن والتوصيل اللوجستي',
            links: [
                { to: `${storePrefix}/shipping`, label: 'شركات وقنوات الشحن اللوجستي', icon: <Truck size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'مظهر المتجر والتطبيقات',
            links: [
                { to: `${storePrefix}/customize-store`, label: 'تنسيق الخطوط والألوان والمظهر', icon: <Brush size={17} /> },
                { to: `${storePrefix}/design-templates`, label: 'قوالب وثيمات المتجر الجاهزة', icon: <LayoutGrid size={17} /> },
                { to: `${storePrefix}/domain`, label: 'ربط النطاق المخصص والدومين', icon: <Globe size={17} /> },
                { to: `${storePrefix}/pages`, label: 'الصفحات الإضافية والمدونة', icon: <FileText size={17} /> },
                { to: `${storePrefix}/apps`, label: 'متجر التطبيقات والربط البرمجي', icon: <AppWindow size={17} /> },
            ]
        },
        {
            type: 'group',
            title: 'النظام وإعدادات التحكم الشاملة',
            links: [
                { to: `${storePrefix}/settings`, label: 'الإعدادات العامة وإدارة المتجر', icon: <Settings2 size={17} /> },
                { to: `${storePrefix}/settings/payment`, label: 'بوابات وطرق الدفع والتحصيل', icon: <CreditCard size={17} /> },
                { to: `${storePrefix}/settings/employees`, label: 'سجل صلاحيات طاقم العمل والـ CRM', icon: <Users2 size={17} /> },
                { to: `${storePrefix}/settings/developer`, label: 'إعدادات المطورين والربط التقني', icon: <Code size={17} /> },
                { to: `${storePrefix}/api-docs`, label: 'وثائق المطورين API Docs', icon: <FileText size={17} /> },
                { to: `${storePrefix}/maintenance`, label: 'صيانة وفحص سلامة البيانات', icon: <Wrench size={17} /> },
                { to: `/select-store`, label: 'إدارة واختيار المتاجر والمشاريع', icon: <LayoutGrid size={17} /> },
                { to: `${storePrefix}/account-settings`, label: 'إعدادات حساب المالك', icon: <UserCog size={17} /> },
                ...(isAdmin ? [{ to: '/saeed', label: 'لوحة تحكم النظام (أدمن)', icon: <Shield size={17} /> }] : []),
            ]
        }
    ];

    // Flatten all links to determine most specific match
    const allLinks = useMemo(() => {
        return navItems.flatMap(group => (group.type === 'group' ? group.links : []));
    }, [navItems]);

    // Precise link active evaluator - prevents parent/prefix overlaps (e.g. /store vs /store/:id/dashboard)
    const isLinkActive = useCallback((link: { to: string; external?: boolean }) => {
        if (link.external) {
            // External preview or standalone links should only highlight on exact path
            return location.pathname === link.to;
        }
        if (location.pathname === link.to) {
            return true;
        }
        // Subroutes check (e.g. /orders/ORD-123 under /orders)
        // Strictly prevent generic root paths or store prefixes from highlighting on nested pages
        if (
            link.to !== '/' && 
            link.to !== '/store' && 
            link.to !== storePrefix && 
            link.to !== `${storePrefix}/dashboard` &&
            location.pathname.startsWith(link.to + '/')
        ) {
            // Verify there is no other link in navItems that provides a more specific match
            const hasMoreSpecific = allLinks.some(other => 
                other.to !== link.to && 
                other.to.startsWith(link.to) && 
                (location.pathname === other.to || location.pathname.startsWith(other.to + '/'))
            );
            return !hasMoreSpecific;
        }
        return false;
    }, [location.pathname, storePrefix, allLinks]);

    // --- State Management ---
    const [searchQuery, setSearchQuery] = useState('');
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
        try {
            const saved = localStorage.getItem('sidebar_collapsed_groups_v4');
            if (saved) return JSON.parse(saved);
        } catch (e) {
            console.error('Error loading sidebar settings', e);
        }
        // Keep all dashboard sections visible on first load so no navigation items
        // appear to be missing. Users can still collapse individual sections.
        return {
            'الرئيسية والمتابعة العامة': false,
            'إدارة المبيعات والطلبيات': false,
            'كتالوج المنتجات والمخزون': false,
            'التسويق وعلاقات العملاء CRM': false,
            'المالية والشركاء والرواتب': false,
            'الشحن والتوصيل اللوجستي': false,
            'مظهر المتجر والتطبيقات': false,
            'النظام وإعدادات التحكم الشاملة': false,
        };
    });

    const saveCollapsedState = (newState: Record<string, boolean>) => {
        setCollapsedGroups(newState);
        localStorage.setItem('sidebar_collapsed_groups_v4', JSON.stringify(newState));
    };

    const toggleGroup = (title: string) => {
        const newState = {
            ...collapsedGroups,
            [title]: !collapsedGroups[title]
        };
        saveCollapsedState(newState);
    };

    const expandAll = () => {
        const newState = navItems.reduce((acc, item) => {
            if (item.type === 'group') {
                acc[item.title] = false;
            }
            return acc;
        }, {} as Record<string, boolean>);
        saveCollapsedState(newState);
    };

    const collapseAll = () => {
        const newState = navItems.reduce((acc, item) => {
            if (item.type === 'group') {
                acc[item.title] = true;
            }
            return acc;
        }, {} as Record<string, boolean>);
        saveCollapsedState(newState);
    };

    // Auto-expand group carrying the current route
    useEffect(() => {
        const currentPath = location.pathname;
        let changed = false;
        const updated = { ...collapsedGroups };

        navItems.forEach(group => {
            if (group.type === 'group') {
                const hasActiveRoute = group.links.some(l => isLinkActive(l));
                if (hasActiveRoute && updated[group.title] !== false) {
                    updated[group.title] = false; // Expand
                    changed = true;
                }
            }
        });

        if (changed) {
            saveCollapsedState(updated);
        }
    }, [location.pathname]);

    // Filtering items based on search query (Fuzzy Arabic/English text search)
    const filteredNavItems = navItems.map(item => {
        if (item.type === 'group') {
            const query = searchQuery.trim().toLowerCase();
            if (!query) return item;

            const matchedLinks = item.links.filter(link => 
                link.label.toLowerCase().includes(query) || 
                item.title.toLowerCase().includes(query)
            );

            if (matchedLinks.length > 0) {
                return {
                    ...item,
                    links: matchedLinks
                };
            }
            return null;
        }
        return item;
    }).filter(Boolean) as typeof navItems;

    const hasActiveSearch = searchQuery.trim().length > 0;

    const sidebarContentJSX = (
        <div className="h-full flex-1 min-h-0 flex flex-col px-3 py-3 bg-white dark:bg-[#080d17] border-l border-slate-200/80 dark:border-white/[0.07] font-sans text-right select-none" dir="rtl">
            
            {/* Store Identity Header (Clean Linear/Stripe Workspace Switcher Style) */}
            <div className="px-2 py-2 mb-2.5 flex justify-between items-center gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-emerald-600 flex items-center justify-center text-white shrink-0 shadow-xs">
                        <ShoppingCart size={15} />
                    </div>
                    <div className="overflow-hidden min-w-0">
                        <div className="flex items-center gap-1.5">
                            <h2 className="text-[13px] font-black text-slate-900 dark:text-white truncate" title={activeStore?.name}>
                                {activeStore?.name || 'منظومة التشغيل'}
                            </h2>
                            <VerifiedStoreBadge verified={isStoreVerified(settings)} tier={getStoreVerificationTier(settings)} size="xs" />
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            <span className="font-semibold">الإدارة المركزية</span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                                {activeStore?.id ? activeStore.id.slice(-8) : 'm-media'}
                            </span>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                    {onToggleDesktopCollapse && (
                        <button 
                            onClick={onToggleDesktopCollapse}
                            className="hidden md:flex p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                            title="طي القائمة وتوسيع مساحة العمل (Ctrl + B)"
                        >
                            <PanelLeftClose size={15} />
                        </button>
                    )}
                    {onClose && (
                        <button onClick={onClose} className="md:hidden p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer">
                            <X size={16}/>
                        </button>
                    )}
                </div>
            </div>

            {/* Clean Search Filter */}
            <div className="mb-3 px-0.5">
                <div className="relative">
                    <input 
                        type="text"
                        placeholder="بحث سريع في القائمة..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-slate-100/80 dark:bg-white/[0.04] text-xs border border-slate-200/70 dark:border-white/[0.07] rounded-xl py-2 pl-7 pr-8 text-right focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500/50 transition-all text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                    />
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                        <Search size={13} />
                    </div>
                    {searchQuery ? (
                        <button 
                            onClick={() => setSearchQuery('')}
                            className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                        >
                            <X size={13} />
                        </button>
                    ) : null}
                </div>

                {/* Collapse / Expand all quiet triggers */}
                {!hasActiveSearch && (
                    <div className="flex justify-between items-center mt-1.5 px-1.5 text-[10px] text-slate-400 dark:text-slate-500 font-semibold">
                        <button 
                            onClick={expandAll}
                            className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                        >
                            توسيع الكل
                        </button>
                        <button 
                            onClick={collapseAll}
                            className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                        >
                            طي الكل
                        </button>
                    </div>
                )}
            </div>
            
            {/* Flat, Airy Grouped Navigation */}
            <nav className="flex-1 space-y-3 overflow-y-auto pb-6 no-scrollbar px-0.5">
                {filteredNavItems.length === 0 ? (
                    <div className="text-center py-8 px-2 text-xs font-semibold text-slate-400">
                        لا توجد نتائج مطابقة لبحثك
                    </div>
                ) : (
                    filteredNavItems.map((item, groupIndex) => {
                        if (item.type === 'group') {
                            const isCollapsed = hasActiveSearch ? false : !!collapsedGroups[item.title];
                            const containsActivePath = item.links.some(link => isLinkActive(link));

                            return (
                                <div
                                    key={item.title}
                                    className={groupIndex > 0 ? 'pt-2.5 border-t border-slate-100 dark:border-white/[0.05]' : ''}
                                >
                                    {/* Quiet Section Header */}
                                    <button 
                                        onClick={() => toggleGroup(item.title)}
                                        className="w-full flex items-center justify-between px-2 py-1 mb-1 text-right rounded-lg hover:bg-slate-100/70 dark:hover:bg-white/[0.03] transition-colors cursor-pointer group"
                                    >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 truncate">
                                                {item.title}
                                            </span>
                                            {containsActivePath && isCollapsed && (
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" title="الصفحة الحالية داخل هذا القسم" />
                                            )}
                                        </div>
                                        
                                        {!hasActiveSearch && (
                                            <ChevronDown 
                                                size={12} 
                                                className={`text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-transform duration-150 shrink-0 ${
                                                    !isCollapsed ? 'rotate-180' : ''
                                                }`} 
                                            />
                                        )}
                                    </button>

                                    {/* Navigation Links */}
                                    {!isCollapsed && (
                                        <div className="space-y-0.5">
                                            {item.links.map(link => {
                                                const active = isLinkActive(link);
                                                const modId = getRouteModuleId(link.to);
                                                const isModLocked = modId ? evaluateStoreModuleAccess(settings, modId, catalog, isAdmin).isReadOnly : false;
                                                const reqOwnerPerm = getOwnerRouteRequiredPermission(link.to);
                                                const isOwnerPermRestricted = !hasEffectiveOwnerPermission(
                                                    settings,
                                                    reqOwnerPerm,
                                                    Boolean(isAdmin || isImpersonating)
                                                );
                                                return (
                                                    <NavLink 
                                                        to={link.to} 
                                                        key={link.to + link.label}
                                                        end={true}
                                                        target={link.external ? "_blank" : undefined}
                                                        rel={link.external ? "noopener noreferrer" : undefined}
                                                        className={`group/item relative flex items-center justify-between px-2.5 py-2 rounded-xl transition-all duration-150 text-xs ${
                                                            active 
                                                                ? 'bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-200 font-bold' 
                                                                : isOwnerPermRestricted
                                                                ? 'text-slate-400 dark:text-slate-600 opacity-70 hover:bg-rose-50/50 dark:hover:bg-rose-950/10 font-medium'
                                                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-slate-100 font-semibold'
                                                        }`}
                                                    >
                                                        {() => (
                                                            <>
                                                                {active && (
                                                                    <span className="absolute right-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                                                                )}
                                                                <div className="flex items-center gap-2.5 min-w-0 pr-0.5">
                                                                    <span className={`shrink-0 transition-colors duration-150 ${
                                                                        active 
                                                                            ? 'text-emerald-600 dark:text-emerald-400' 
                                                                            : 'text-slate-400 dark:text-slate-500 group-hover/item:text-slate-700 dark:group-hover/item:text-slate-200'
                                                                    }`}>
                                                                        {link.icon}
                                                                    </span>
                                                                    <span className="truncate">{link.label}</span>
                                                                </div>

                                                                {isOwnerPermRestricted ? (
                                                                    <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 dark:text-rose-400" title="مقيّد من صلاحيات المالك بواسطة إدارة المنصة">
                                                                        <Lock size={11} />
                                                                    </span>
                                                                ) : isModLocked ? (
                                                                    <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400" title="وضع القراءة فقط — اضغط للتفعيل من محفظة الكوتا">
                                                                        <Lock size={11} />
                                                                    </span>
                                                                ) : link.badge ? (
                                                                    <span className={`shrink-0 min-w-[18px] h-[18px] px-1.5 inline-flex items-center justify-center rounded-full leading-none ${link.badge.color}`}>
                                                                        {link.badge.text}
                                                                    </span>
                                                                ) : null}
                                                            </>
                                                        )}
                                                    </NavLink>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        }
                        return null;
                    })
                )}
            </nav>

            {/* Quiet Footer */}
            <div className="mt-auto pt-2.5 border-t border-slate-100 dark:border-white/[0.05] text-center shrink-0">
                <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-600">
                    منظومة التجارة المتكاملة · 2026
                </span>
            </div>
        </div>
    );

    const sidebarCollapsedRailJSX = (
        <div className="h-full flex-1 min-h-0 flex flex-col items-center py-3 px-1.5 bg-white/95 dark:bg-[#070c14]/95 backdrop-blur-2xl border-l border-slate-200/80 dark:border-white/[0.08] font-sans select-none relative" dir="rtl">
            {/* Store Icon & Quick Expand */}
            <div className="flex flex-col items-center gap-2 mb-2 pb-2.5 border-b border-slate-200/60 dark:border-white/[0.06] w-full">
                <div 
                    className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 via-teal-700 to-slate-900 border border-emerald-400/30 flex items-center justify-center text-white shadow-xs shrink-0 cursor-pointer group relative ring-1 ring-emerald-500/20"
                    title={activeStore?.name || 'منظومة التشغيل'}
                    onClick={onToggleDesktopCollapse}
                >
                    <ShoppingCart size={18} />
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-900" />
                </div>

                {/* Main Expand Button */}
                {onToggleDesktopCollapse && (
                    <button
                        onClick={onToggleDesktopCollapse}
                        className="w-10 h-8 rounded-xl flex items-center justify-center text-slate-500 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 bg-slate-100/70 hover:bg-slate-200/70 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-slate-200/80 dark:border-white/[0.08] transition-all cursor-pointer group shadow-2xs"
                        title="توسيع القائمة بالكامل (Ctrl + B)"
                    >
                        <PanelLeftOpen size={15} className="group-hover:scale-110 transition-transform" />
                    </button>
                )}
            </div>

            {/* Scrollable Icon Rail */}
            <nav className="flex-1 w-full overflow-y-auto no-scrollbar space-y-1 py-1">
                {navItems.map((group, groupIdx) => {
                    if (group.type === 'group') {
                        return (
                            <div key={group.title} className="space-y-1">
                                {groupIdx > 0 && (
                                    <div className="w-5 h-px bg-slate-200/60 dark:border-white/[0.06] mx-auto my-2" />
                                )}
                                {group.links.map(link => {
                                    const active = isLinkActive(link);
                                    return (
                                        <NavLink
                                            key={link.to}
                                            to={link.to}
                                            end={true}
                                            target={link.external ? "_blank" : undefined}
                                            rel={link.external ? "noopener noreferrer" : undefined}
                                            className={`w-10 h-10 mx-auto rounded-xl flex items-center justify-center transition-all duration-150 relative group cursor-pointer ${
                                                active
                                                    ? 'bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 dark:border-emerald-500/35 shadow-2xs font-black'
                                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                        >
                                            {() => (
                                                <>
                                                    <span className={`shrink-0 transition-transform ${active ? 'scale-105' : 'group-hover:scale-110'}`}>
                                                        {link.icon}
                                                    </span>

                                                    {/* Sleek Floating Hover Tooltip (Left side in RTL) */}
                                                    <div className="absolute right-full mr-3 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-2 px-3 py-1.5 bg-[#0b101b] text-white text-xs font-bold rounded-xl shadow-2xl border border-white/[0.1] z-50 pointer-events-none whitespace-nowrap animate-in fade-in zoom-in-95 duration-150">
                                                        <span>{link.label}</span>
                                                        {link.badge && (
                                                            <span className={`px-1.5 py-0.5 text-[8px] font-mono font-bold rounded-md ${link.badge.color}`}>
                                                                {link.badge.text}
                                                            </span>
                                                        )}
                                                        {/* Little arrow pointing right toward icon */}
                                                        <div className="absolute -right-1 top-1/2 -translate-y-1/2 w-2 h-2 bg-[#0b101b] rotate-45 border-t border-r border-white/[0.1]" />
                                                    </div>
                                                </>
                                            )}
                                        </NavLink>
                                    );
                                })}
                            </div>
                        );
                    }
                    return null;
                })}
            </nav>

            {/* Bottom Expand Button */}
            {onToggleDesktopCollapse && (
                <div className="pt-2 border-t border-slate-200/60 dark:border-white/[0.06] w-full flex flex-col items-center">
                    <button
                        onClick={onToggleDesktopCollapse}
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors cursor-pointer group"
                        title="توسيع القائمة بالكامل (Ctrl + B)"
                    >
                        <Maximize2 size={15} className="group-hover:scale-110 transition-transform" />
                    </button>
                </div>
            )}
        </div>
    );

    return (
        <>
            {/* Desktop Sidebar with Expand / Collapse Screen System */}
            <div 
                className={`hidden md:flex ${
                    isDesktopCollapsed ? 'w-20' : 'w-72'
                } bg-white/70 dark:bg-[#0b0f19]/75 backdrop-blur-2xl border-l border-slate-200/45 dark:border-white/5 h-full min-h-full flex-col sticky top-0 shadow-xl shadow-slate-200/10 dark:shadow-none relative z-20 transition-all duration-300 ease-in-out shrink-0`}
            >
                {/* Floating Edge Toggle Handle on Left Border (in RTL) */}
                {onToggleDesktopCollapse && (
                    <button
                        onClick={onToggleDesktopCollapse}
                        className="hidden md:flex absolute top-16 -left-3.5 z-40 w-7 h-7 bg-white dark:bg-[#090d16] border border-slate-200 dark:border-slate-700/80 shadow-md rounded-full items-center justify-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-all cursor-pointer hover:scale-110 active:scale-95 group"
                        title={isDesktopCollapsed ? "توسيع الشريط الجانبي (Ctrl + B)" : "طي الشريط الجانبي وتوسيع الشاشة (Ctrl + B)"}
                    >
                        {isDesktopCollapsed ? (
                            <ChevronLeft size={15} className="group-hover:translate-x-[-1px] transition-transform text-indigo-600 dark:text-indigo-400" />
                        ) : (
                            <ChevronRight size={15} className="group-hover:translate-x-[1px] transition-transform" />
                        )}
                    </button>
                )}

                {isDesktopCollapsed ? sidebarCollapsedRailJSX : sidebarContentJSX}
            </div>

            {/* Mobile Sidebar */}
            <div 
                className={`fixed inset-0 z-50 md:hidden transition-opacity duration-300 ease-in-out ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
                aria-hidden={!isOpen}
            >
                <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-md" onClick={onClose} tabIndex={-1}></div>
                <div 
                    className={`absolute top-0 right-0 h-full w-72 bg-white/85 dark:bg-[#0b0f19]/90 backdrop-blur-2xl shadow-2xl transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : 'translate-x-[100%]'}`}
                >
                    {isOpen && sidebarContentJSX}
                </div>
            </div>
        </>
    );
};

export default Sidebar;
