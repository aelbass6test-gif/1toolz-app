import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquare,
  Package,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  OmnichannelAutoLogEntry,
  OmnichannelAutoReplyConfig,
  OmnichannelAutoReplyRule,
  OmnichannelChannel,
  Product,
  Settings,
  StoreData,
} from '../types';
import { cfFetch } from '../services/cloudflareClient';
import { inAppAlert, inAppConfirm } from '../utils/inAppAlert';
import {
  buildButtonCardSpec,
  buildDefaultOmnichannelConfig,
  buildProductDmTemplate,
  DEFAULT_OMNICHANNEL_PUBLIC_REPLIES,
  generateStandaloneWorkerJs,
  interpolateReplyTemplate,
  OMNICHANNEL_CHANNEL_LABELS,
} from '../utils/omnichannelAutoReply';

interface OmnichannelAutoReplyPageProps {
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  products?: Product[];
  activeStoreId?: string | null;
  storeData?: StoreData;
  forceSync?: (customStoreData?: any, customUsers?: any) => Promise<any>;
}

interface StatusPayload {
  sentLastHour?: {
    instagram: number;
    facebook: number;
    whatsapp: number;
    total: number;
  };
  sent24h?: {
    instagram: number;
    facebook: number;
    whatsapp: number;
  };
  channels?: {
    instagram?: {
      lastSweptAt?: string | null;
      cooldownUntil?: number;
      tokenError?: { message: string; code?: number; at: string } | null;
      lastRun?: any;
      maskedToken?: string;
    };
    facebook?: {
      lastSweptAt?: string | null;
      cooldownUntil?: number;
      tokenError?: { message: string; code?: number; at: string } | null;
      lastRun?: any;
      maskedToken?: string;
    };
    whatsapp?: {
      lastSweptAt?: string | null;
      cooldownUntil?: number;
      tokenError?: { message: string; code?: number; at: string } | null;
      lastRun?: any;
    };
  };
}

const ALL_CHANNELS: OmnichannelChannel[] = ['instagram', 'facebook', 'whatsapp'];

function formatDateTimeAr(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const OmnichannelAutoReplyPage: React.FC<OmnichannelAutoReplyPageProps> = ({
  settings,
  setSettings,
  products: propProducts,
  activeStoreId,
  storeData,
  forceSync,
}) => {
  const navigate = useNavigate();
  const storeId = activeStoreId || 'main_store';
  const storeProducts = propProducts || settings.products || [];

  const [config, setConfig] = useState<OmnichannelAutoReplyConfig>(() =>
    buildDefaultOmnichannelConfig(settings)
  );
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [activeTab, setActiveTab] = useState<'rules' | 'channels' | 'logs'>('rules');

  // Rules filtering & search
  const [ruleChannelFilter, setRuleChannelFilter] = useState<'all' | OmnichannelChannel>('all');
  const [ruleSearch, setRuleSearch] = useState('');

  // Rule add/edit modal
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleChannels, setRuleChannels] = useState<OmnichannelChannel[]>(['instagram', 'facebook', 'whatsapp']);
  const [ruleKeywordsInput, setRuleKeywordsInput] = useState('');
  const [ruleDmMessage, setRuleDmMessage] = useState('');
  const [ruleButtonTitle, setRuleButtonTitle] = useState('');
  const [ruleImageUrl, setRuleImageUrl] = useState('');
  const [ruleMediaId, setRuleMediaId] = useState('');
  const [ruleProductId, setRuleProductId] = useState('');
  const [ruleProductName, setRuleProductName] = useState('');
  const [ruleActive, setRuleActive] = useState(true);

  // Visual post/reel picker inside Rule Modal
  const [mediaPickerChannel, setMediaPickerChannel] = useState<'instagram' | 'facebook' | null>(null);
  const [mediaPickerItems, setMediaPickerItems] = useState<
    Array<{ id: string; caption: string; mediaType: string; thumbnailUrl: string; timestamp: string }>
  >([]);
  const [isLoadingMediaPicker, setIsLoadingMediaPicker] = useState(false);
  const [mediaPickerError, setMediaPickerError] = useState<string | null>(null);

  // Sheet sync modal
  const [showSheetModal, setShowSheetModal] = useState(false);
  const [sheetUrlInput, setSheetUrlInput] = useState(config.sheetCsvUrl || '');
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [sheetPreviewRules, setSheetPreviewRules] = useState<OmnichannelAutoReplyRule[]>([]);

  // Standalone Worker export modal
  const [showWorkerExportModal, setShowWorkerExportModal] = useState(false);
  const [copiedWorkerCode, setCopiedWorkerCode] = useState(false);

  // Live Worker status & logs
  const [statusData, setStatusData] = useState<StatusPayload | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [logs, setLogs] = useState<OmnichannelAutoLogEntry[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [logChannelFilter, setLogChannelFilter] = useState<'all' | OmnichannelChannel>('all');
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'sent' | 'dry_run' | 'skipped' | 'error'>('all');
  const [logSearch, setLogSearch] = useState('');

  // Verify & Test Runner states
  const [verifyingChannel, setVerifyingChannel] = useState<OmnichannelChannel | null>(null);
  const [verifyFeedback, setVerifyFeedback] = useState<
    Partial<Record<OmnichannelChannel, { ok: boolean; text: string }>>
  >({});

  const [testChannel, setTestChannel] = useState<OmnichannelChannel>('instagram');
  const [waTestText, setWaTestText] = useState('السعر كام؟');
  const [waTestPhone, setWaTestPhone] = useState('201000000000');
  const [isRunningTest, setIsRunningTest] = useState(false);
  const [testRunResult, setTestRunResult] = useState<any>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [newPublicReplyText, setNewPublicReplyText] = useState('');

  // Keep local draft aligned when store changes and user hasn't edited yet
  useEffect(() => {
    if (!hasUnsavedChanges) {
      setConfig(buildDefaultOmnichannelConfig(settings));
    }
  }, [settings, hasUnsavedChanges]);

  const updateDraft = useCallback(
    (updater: (prev: OmnichannelAutoReplyConfig) => OmnichannelAutoReplyConfig) => {
      setConfig((prev) => updater(prev));
      setHasUnsavedChanges(true);
    },
    []
  );

  const persistConfigToStore = useCallback(
    async (nextCfg: OmnichannelAutoReplyConfig, silent = false) => {
      setIsSaving(true);
      try {
        setSettings((prev) => ({
          ...prev,
          omnichannelAutoReplyConfig: nextCfg,
        }));
        // Pass updated storeData directly to forceSync so D1 immediately reflects changes before verify/run calls
        if (forceSync) {
          const customStoreData = storeData
            ? {
                ...storeData,
                settings: {
                  ...storeData.settings,
                  omnichannelAutoReplyConfig: nextCfg,
                },
              }
            : undefined;
          await forceSync(customStoreData);
        }
        setHasUnsavedChanges(false);
        if (!silent) {
          await inAppAlert('تم حفظ إعدادات وقواعد الرد التلقائي الموحّدة ومزامنتها سحابياً بنجاح', {
            title: 'تم الحفظ',
            type: 'success',
          });
        }
      } catch (err: any) {
        if (!silent) {
          await inAppAlert(err?.message || 'حدث خطأ أثناء حفظ الإعدادات', {
            title: 'خطأ في الحفظ',
            type: 'danger',
          });
        }
      } finally {
        setIsSaving(false);
      }
    },
    [forceSync, setSettings, storeData]
  );

  const fetchStatus = useCallback(async () => {
    setIsLoadingStatus(true);
    setStatusError(null);
    try {
      const res = await cfFetch<{ success: boolean } & StatusPayload>(
        `/api/omnichannel-auto/status?storeId=${encodeURIComponent(storeId)}`
      );
      setStatusData(res);
    } catch (err: any) {
      setStatusError(err?.message || 'تعذر قراءة حالة المحرك السحابي');
    } finally {
      setIsLoadingStatus(false);
    }
  }, [storeId]);

  const fetchLogs = useCallback(async () => {
    setIsLoadingLogs(true);
    setLogsError(null);
    try {
      const params = new URLSearchParams({
        storeId,
        channel: logChannelFilter,
        status: logStatusFilter,
        limit: '150',
      });
      const res = await cfFetch<{ success: boolean; logs: OmnichannelAutoLogEntry[] }>(
        `/api/omnichannel-auto/logs?${params.toString()}`
      );
      setLogs(Array.isArray(res?.logs) ? res.logs : []);
    } catch (err: any) {
      setLogsError(err?.message || 'تعذر تحميل سجل التنفيذ');
    } finally {
      setIsLoadingLogs(false);
    }
  }, [logChannelFilter, logStatusFilter, storeId]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (activeTab === 'logs') {
      fetchLogs();
    }
  }, [activeTab, fetchLogs]);

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Existing store WhatsApp connection status
  const waConnectedInfo = useMemo(() => {
    const metaWa = ((settings as any)?.metaWhatsAppConfig || {}) as Record<string, any>;
    const legacyWa = (settings?.whatsappConfig || {}) as Record<string, any>;
    if (metaWa.phoneNumberId && metaWa.accessToken) {
      return {
        connected: true,
        typeLabel: 'Meta WhatsApp Cloud API',
        identifier: metaWa.phoneNumberId,
      };
    }
    if (legacyWa.phoneNumberId && legacyWa.accessToken) {
      return {
        connected: true,
        typeLabel: 'Meta WhatsApp Cloud API',
        identifier: legacyWa.phoneNumberId,
      };
    }
    if (legacyWa.apiUrl && legacyWa.instanceId && legacyWa.token) {
      return {
        connected: true,
        typeLabel: 'بوابة واتساب المباشرة',
        identifier: legacyWa.instanceId,
      };
    }
    return { connected: false, typeLabel: 'غير مربوط بعد', identifier: '' };
  }, [settings]);

  const appOrigin = useMemo(() => {
    if (settings.customAppDomain?.trim()) {
      return `https://${settings.customAppDomain.replace(/^https?:\/\//i, '').replace(/\/$/, '')}`;
    }
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin;
    }
    return 'https://app.abdomedi.com';
  }, [settings.customAppDomain]);

  // Rule modal helpers
  const openCreateRuleModal = () => {
    setEditingRuleId(null);
    setRuleChannels(['instagram', 'facebook', 'whatsapp']);
    setRuleKeywordsInput('');
    setRuleDmMessage('');
    setRuleButtonTitle(config.defaultButtonTitle || 'عرض التفاصيل');
    setRuleImageUrl('');
    setRuleMediaId('');
    setRuleProductId('');
    setRuleProductName('');
    setRuleActive(true);
    setMediaPickerChannel(null);
    setMediaPickerItems([]);
    setMediaPickerError(null);
    setShowRuleModal(true);
  };

  const openEditRuleModal = (rule: OmnichannelAutoReplyRule) => {
    setEditingRuleId(rule.id);
    setRuleChannels(rule.channels?.length ? rule.channels : ['instagram', 'facebook', 'whatsapp']);
    setRuleKeywordsInput((rule.keywords || []).join(', '));
    setRuleDmMessage(rule.dmMessage || '');
    setRuleButtonTitle(rule.buttonTitle || config.defaultButtonTitle || 'عرض التفاصيل');
    setRuleImageUrl(rule.imageUrl || '');
    setRuleMediaId(rule.mediaId || '');
    setRuleProductId(rule.productId || '');
    setRuleProductName(rule.productName || '');
    setRuleActive(rule.active !== false);
    setMediaPickerChannel(null);
    setMediaPickerItems([]);
    setMediaPickerError(null);
    setShowRuleModal(true);
  };

  const toggleRuleModalChannel = (ch: OmnichannelChannel) => {
    setRuleChannels((prev) => {
      if (prev.includes(ch)) {
        return prev.length > 1 ? prev.filter((c) => c !== ch) : prev;
      }
      return [...prev, ch];
    });
  };

  const handlePickCatalogProduct = (productId: string) => {
    setRuleProductId(productId);
    const found = storeProducts.find((p) => p.id === productId);
    if (!found) {
      setRuleProductName('');
      return;
    }
    setRuleProductName(found.name);
    const tpl = buildProductDmTemplate(found, settings, appOrigin);
    setRuleDmMessage(tpl.dmMessage);
    setRuleButtonTitle(tpl.buttonTitle);
    if (tpl.imageUrl) {
      setRuleImageUrl(tpl.imageUrl);
    }
    if (!ruleKeywordsInput.trim()) {
      setRuleKeywordsInput(`السعر, تفاصيل, ${found.name}`);
    }
  };

  const handleLoadVisualMedia = async (channel: 'instagram' | 'facebook') => {
    if (hasUnsavedChanges) {
      await persistConfigToStore(config, true);
    }
    setMediaPickerChannel(channel);
    setIsLoadingMediaPicker(true);
    setMediaPickerError(null);
    try {
      const res = await cfFetch<{
        success: boolean;
        items: Array<{ id: string; caption: string; mediaType: string; thumbnailUrl: string; timestamp: string }>;
      }>(`/api/omnichannel-auto/media?storeId=${encodeURIComponent(storeId)}&channel=${channel}`);
      setMediaPickerItems(Array.isArray(res?.items) ? res.items : []);
    } catch (err: any) {
      setMediaPickerItems([]);
      setMediaPickerError(err?.message || 'تعذر جلب منشورات القناة');
    } finally {
      setIsLoadingMediaPicker(false);
    }
  };

  const handleSaveRuleModal = async () => {
    const keywords = ruleKeywordsInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    if (!keywords.length) {
      await inAppAlert('أدخل كلمة مفتاحية واحدة على الأقل (مفصولة بفاصلة)', { type: 'warning' });
      return;
    }
    if (!ruleDmMessage.trim()) {
      await inAppAlert('أدخل نص الرد التلقائي الذي سيصل للعميل', { type: 'warning' });
      return;
    }

    const nextRule: OmnichannelAutoReplyRule = {
      id: editingRuleId || `omni_rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      channels: ruleChannels,
      keywords,
      dmMessage: ruleDmMessage.trim(),
      buttonTitle: ruleButtonTitle.trim() || undefined,
      imageUrl: ruleImageUrl.trim() || undefined,
      mediaId: ruleMediaId.trim() || undefined,
      productId: ruleProductId || undefined,
      productName: ruleProductName || undefined,
      active: ruleActive,
      source: 'dashboard',
      updatedAt: new Date().toISOString(),
    };

    const nextRules = editingRuleId
      ? config.rules.map((r) => (r.id === editingRuleId ? nextRule : r))
      : [nextRule, ...config.rules];

    const nextCfg = { ...config, rules: nextRules };
    setConfig(nextCfg);
    setShowRuleModal(false);
    await persistConfigToStore(nextCfg, true);
  };

  const handleDeleteRule = async (ruleId: string) => {
    const ok = await inAppConfirm('هل تريد حذف هذه القاعدة نهائياً؟', {
      title: 'حذف قاعدة الرد',
      type: 'danger',
      confirmText: 'حذف',
    });
    if (!ok) return;
    const nextCfg = { ...config, rules: config.rules.filter((r) => r.id !== ruleId) };
    setConfig(nextCfg);
    await persistConfigToStore(nextCfg, true);
  };

  const handleToggleRuleActive = async (ruleId: string) => {
    const nextCfg = {
      ...config,
      rules: config.rules.map((r) => (r.id === ruleId ? { ...r, active: !r.active } : r)),
    };
    setConfig(nextCfg);
    await persistConfigToStore(nextCfg, true);
  };

  // Sheet sync handlers
  const handleFetchSheetPreview = async () => {
    if (!sheetUrlInput.trim()) {
      await inAppAlert('أدخل رابط Google Sheet المنشور بصيغة CSV أولاً', { type: 'warning' });
      return;
    }
    setIsSyncingSheet(true);
    try {
      const res = await cfFetch<{ success: boolean; rulesCount: number; rules: OmnichannelAutoReplyRule[] }>(
        `/api/omnichannel-auto/sync-sheet?storeId=${encodeURIComponent(storeId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ storeId, sheetCsvUrl: sheetUrlInput.trim() }),
        }
      );
      setSheetPreviewRules(res.rules || []);
      if (!(res.rules || []).length) {
        await inAppAlert('لم يتم العثور على قواعد صالحة. تأكد من وجود أعمدة keywords و dm_message.', {
          type: 'warning',
        });
      }
    } catch (err: any) {
      await inAppAlert(err?.message || 'فشل قراءة ملف Google Sheet', { type: 'danger' });
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const handleImportSheetRules = async (mode: 'merge' | 'replace_sheet') => {
    const dashboardOnly = config.rules.filter((r) => r.source !== 'sheet');
    const mergedRules =
      mode === 'replace_sheet'
        ? [...dashboardOnly, ...sheetPreviewRules]
        : [...config.rules, ...sheetPreviewRules.filter((nr) => !config.rules.some((er) => er.id === nr.id))];

    const nextCfg: OmnichannelAutoReplyConfig = {
      ...config,
      sheetCsvUrl: sheetUrlInput.trim(),
      ruleSource: dashboardOnly.length > 0 ? 'both' : 'sheet',
      rules: mergedRules,
    };
    setConfig(nextCfg);
    setShowSheetModal(false);
    await persistConfigToStore(nextCfg, false);
  };

  // Channel verification
  const handleVerifyChannel = async (channel: OmnichannelChannel) => {
    if (hasUnsavedChanges) {
      await persistConfigToStore(config, true);
    }
    setVerifyingChannel(channel);
    try {
      const accountId =
        channel === 'instagram'
          ? config.instagram.igUserId
          : channel === 'facebook'
            ? config.facebook.pageId
            : '';
      const accessToken =
        channel === 'instagram'
          ? config.instagram.accessToken
          : channel === 'facebook'
            ? config.facebook.accessToken
            : '';

      const res = await cfFetch<{
        success: boolean;
        account?: { id: string; username?: string; name?: string };
      }>(`/api/omnichannel-auto/verify?storeId=${encodeURIComponent(storeId)}`, {
        method: 'POST',
        body: JSON.stringify({ storeId, channel, accountId, accessToken }),
      });

      const label = res?.account?.username
        ? `@${res.account.username}`
        : res?.account?.name || res?.account?.id || 'متصل';

      setVerifyFeedback((prev) => ({
        ...prev,
        [channel]: { ok: true, text: `الاتصال سليم (${label})` },
      }));

      // Auto-populate discovered username / pageName
      if (channel === 'instagram' && res?.account?.username && !config.instagram.ownUsername) {
        updateDraft((c) => ({
          ...c,
          instagram: { ...c.instagram, ownUsername: res.account!.username! },
        }));
      }
      if (channel === 'facebook' && res?.account?.name && !config.facebook.pageName) {
        updateDraft((c) => ({
          ...c,
          facebook: { ...c.facebook, pageName: res.account!.name! },
        }));
      }
    } catch (err: any) {
      setVerifyFeedback((prev) => ({
        ...prev,
        [channel]: { ok: false, text: err?.message || 'فشل التحقق من بيانات الربط' },
      }));
    } finally {
      setVerifyingChannel(null);
    }
  };

  // Run Test / Dry-Run / Sweep Now
  const handleRunEngine = async (opts: { dryRun: boolean; maxOverride?: number }) => {
    if (hasUnsavedChanges) {
      await persistConfigToStore(config, true);
    }
    setIsRunningTest(true);
    setTestRunResult(null);
    try {
      const res = await cfFetch<{ success: boolean; result: any }>(
        `/api/omnichannel-auto/run?storeId=${encodeURIComponent(storeId)}`,
        {
          method: 'POST',
          body: JSON.stringify({
            storeId,
            channel: testChannel,
            dryRun: opts.dryRun,
            maxOverride: opts.maxOverride ?? null,
            sampleText: waTestText,
            samplePhone: waTestPhone,
          }),
        }
      );
      setTestRunResult(res.result);
      await Promise.all([fetchStatus(), fetchLogs()]);
    } catch (err: any) {
      setTestRunResult({ ok: false, error: err?.message || 'تعذر تنفيذ الفحص' });
    } finally {
      setIsRunningTest(false);
    }
  };

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return (config.rules || []).filter((rule) => {
      if (ruleChannelFilter !== 'all' && !(rule.channels || []).includes(ruleChannelFilter)) return false;
      if (!q) return true;
      const hay = `${(rule.keywords || []).join(' ')} ${rule.dmMessage || ''} ${rule.productName || ''} ${rule.mediaId || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [config.rules, ruleChannelFilter, ruleSearch]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) => {
      const hay = `${l.sender_name || ''} ${l.sender_id || ''} ${l.inbound_text || ''} ${l.matched_keyword || ''} ${l.action_detail || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [logs, logSearch]);

  const cardPreview = useMemo(() => {
    const sampleKeyword =
      ruleKeywordsInput
        .split(',')
        .map((k) => k.trim())
        .find(Boolean) || 'السعر';
    const renderedPreview = interpolateReplyTemplate(ruleDmMessage, {
      name: 'أحمد',
      keyword: sampleKeyword,
    });
    return buildButtonCardSpec(
      renderedPreview,
      ruleButtonTitle || config.defaultButtonTitle || 'عرض التفاصيل',
      ruleChannels[0] || 'instagram',
      config.utmEnabled !== false,
      editingRuleId || 'preview'
    );
  }, [
    ruleDmMessage,
    ruleKeywordsInput,
    ruleButtonTitle,
    config.defaultButtonTitle,
    config.utmEnabled,
    ruleChannels,
    editingRuleId,
  ]);

  const activeRulesCount = useMemo(
    () => (config.rules || []).filter((r) => r.active !== false).length,
    [config.rules]
  );

  const totalSent24h =
    (statusData?.sent24h?.instagram || 0) +
    (statusData?.sent24h?.facebook || 0) +
    (statusData?.sent24h?.whatsapp || 0);

  const sentThisHour = statusData?.sentLastHour?.total || 0;
  const maxPerHour = Math.max(1, Number(config.maxDmsPerHour || 60));
  const hourlyRatio = Math.min(100, Math.round((sentThisHour / maxPerHour) * 100));

  const standaloneCode = useMemo(() => generateStandaloneWorkerJs(config), [config]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6" dir="rtl">
      {/* Top Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>التسويق وعلاقات العملاء</span>
            <span>/</span>
            <span className="font-semibold text-slate-700 dark:text-slate-200">أتمتة الردود والتعليقات</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <Bot className="w-6 h-6 text-indigo-600 dark:text-indigo-400 shrink-0" />
            أتمتة الردود الموحّدة (إنستجرام · فيسبوك · واتساب)
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            محرك هجين فائق الأداء: استجابة لحظية عبر Webhooks + مسح احتياطي كل 5 دقائق + ربط مباشر بمنتجات المتجر
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => updateDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap ${
              config.enabled
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                : 'bg-white border-slate-200 text-slate-600 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${config.enabled ? 'bg-emerald-500' : 'bg-slate-400'}`}
            />
            {config.enabled ? 'المحرك مفعّل' : 'المحرك متوقف'}
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => persistConfigToStore(config, false)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold transition-all whitespace-nowrap shadow-sm"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {hasUnsavedChanges ? 'حفظ التغييرات' : 'تم الحفظ'}
          </button>
        </div>
      </div>

      {/* KPI Summary Strip (Single Elevation Hairline Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>القواعد النشطة</span>
            <Sliders className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {activeRulesCount}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">من أصل {config.rules.length}</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            المصدر:{' '}
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {config.ruleSource === 'sheet'
                ? 'Google Sheet'
                : config.ruleSource === 'both'
                  ? 'لوحة التحكم · Google Sheet'
                  : 'لوحة التحكم'}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الردود آخر 24 ساعة</span>
            <Send className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {isLoadingStatus ? '—' : totalSent24h}
            </span>
            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">رسالة مرسلة</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            IG: {statusData?.sent24h?.instagram ?? 0} · FB: {statusData?.sent24h?.facebook ?? 0} · WA:{' '}
            {statusData?.sent24h?.whatsapp ?? 0}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>السقف الآمن (آخر ساعة)</span>
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {sentThisHour}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">/ {maxPerHour} رسالة</span>
          </div>
          <div className="mt-2.5 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${
                hourlyRatio > 85 ? 'bg-amber-500' : 'bg-indigo-600'
              }`}
              style={{ width: `${hourlyRatio}%` }}
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>جاهزية القنوات</span>
            <Zap className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300">إنستجرام</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusData?.channels?.instagram?.tokenError
                      ? 'bg-rose-500'
                      : config.instagram.enabled && config.instagram.igUserId
                        ? 'bg-emerald-500'
                        : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                {statusData?.channels?.instagram?.tokenError
                  ? 'تنبيه توكن'
                  : config.instagram.enabled && config.instagram.igUserId
                    ? 'متصل'
                    : 'غير مفعّل'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300">فيسبوك</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusData?.channels?.facebook?.tokenError
                      ? 'bg-rose-500'
                      : config.facebook.enabled && config.facebook.pageId
                        ? 'bg-emerald-500'
                        : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                {statusData?.channels?.facebook?.tokenError
                  ? 'تنبيه توكن'
                  : config.facebook.enabled && config.facebook.pageId
                    ? 'متصل'
                    : 'غير مفعّل'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300">واتساب</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    config.whatsapp.enabled && waConnectedInfo.connected
                      ? 'bg-emerald-500'
                      : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                {config.whatsapp.enabled && waConnectedInfo.connected ? 'متصل' : 'بانتظار الربط'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Token Health or Worker Warning Alert */}
      {(statusError ||
        statusData?.channels?.instagram?.tokenError ||
        statusData?.channels?.facebook?.tokenError) && (
        <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 rounded-xl p-3.5 flex items-start gap-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1 flex-1">
            {statusError && <p>{statusError}</p>}
            {statusData?.channels?.instagram?.tokenError && (
              <p>
                <strong>تنبيه توكن إنستجرام:</strong> {statusData.channels.instagram.tokenError.message}
              </p>
            )}
            {statusData?.channels?.facebook?.tokenError && (
              <p>
                <strong>تنبيه توكن فيسبوك:</strong> {statusData.channels.facebook.tokenError.message}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={fetchStatus}
            className="text-xs font-semibold underline hover:no-underline whitespace-nowrap"
          >
            إعادة الفحص
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {[
          { id: 'rules' as const, label: 'قواعد الكلمات المفتاحية', icon: Sliders },
          { id: 'channels' as const, label: 'ربط القنوات والـ Webhooks والأمان', icon: Globe },
          { id: 'logs' as const, label: 'المختبر الفوري وسجل التنفيذ', icon: MessageSquare },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-all whitespace-nowrap ${
                active
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: UNIFIED RULES BUILDER */}
      {activeTab === 'rules' && (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={ruleSearch}
                  onChange={(e) => setRuleSearch(e.target.value)}
                  placeholder="بحث بالكلمة أو المنتج أو الرسالة..."
                  className="pr-9 pl-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 w-64"
                />
              </div>

              <div className="inline-flex bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5 text-xs">
                {(['all', ...ALL_CHANNELS] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setRuleChannelFilter(ch)}
                    className={`px-3 py-1.5 rounded-md font-medium transition-all whitespace-nowrap ${
                      ruleChannelFilter === ch
                        ? 'bg-slate-900 text-white dark:bg-indigo-600'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {ch === 'all' ? 'الكل' : OMNICHANNEL_CHANNEL_LABELS[ch]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSheetUrlInput(config.sheetCsvUrl || '');
                  setSheetPreviewRules([]);
                  setShowSheetModal(true);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg transition-all whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                مزامنة Google Sheet
              </button>

              <button
                type="button"
                onClick={openCreateRuleModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-all whitespace-nowrap shadow-sm"
              >
                <Plus className="w-4 h-4" />
                إضافة قاعدة جديدة
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {filteredRules.length === 0 ? (
              <div className="py-14 px-4 text-center space-y-3">
                <Bot className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    لا توجد قواعد ردود مطابقة حالياً
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    أضف قاعدة كلمات مفتاحية (مثل: السعر، التفاصيل، الحجز) واربطها بمنتج من المتجر لتصل للعميل بطاقة زر على إنستجرام وفيسبوك وواتساب تلقائياً.
                  </p>
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={openCreateRuleModal}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-all"
                  >
                    <Plus className="w-4 h-4" />
                    إضافة أول قاعدة
                  </button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4">الكلمات المفتاحية</th>
                      <th className="py-2.5 px-4">القنوات المشمولة</th>
                      <th className="py-2.5 px-4">محتوى الرد والمنتج</th>
                      <th className="py-2.5 px-4">الحالة</th>
                      <th className="py-2.5 px-4 text-left">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredRules.map((rule) => {
                      const hasUrl = /https?:\/\//i.test(rule.dmMessage || '');
                      return (
                        <tr
                          key={rule.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-4 align-top">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {(rule.keywords || []).join(' ، ')}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                              {rule.mediaId ? `منشور: ${rule.mediaId}` : 'كل المنشورات والرسائل'}
                              {rule.source === 'sheet' ? ' · شيت CSV' : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top whitespace-nowrap text-slate-700 dark:text-slate-300 font-medium">
                            {(rule.channels || ALL_CHANNELS)
                              .map((ch) => OMNICHANNEL_CHANNEL_LABELS[ch])
                              .join(' · ')}
                          </td>
                          <td className="py-3 px-4 align-top max-w-md">
                            <div className="flex items-start gap-2.5">
                              {rule.imageUrl && (
                                <img
                                  src={rule.imageUrl}
                                  alt={rule.productName || 'صورة الرد'}
                                  className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <p className="text-slate-700 dark:text-slate-300 line-clamp-2 whitespace-pre-line">
                                  {rule.dmMessage}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                  <span className="font-medium text-indigo-600 dark:text-indigo-400">
                                    {hasUrl ? 'بطاقة زر (Button Card)' : 'رسالة نصية'}
                                  </span>
                                  {rule.imageUrl && <span>· بصورة</span>}
                                  {rule.productName && <span>· منتج: {rule.productName}</span>}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleRuleActive(rule.id)}
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                                rule.active !== false
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  rule.active !== false ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                              />
                              {rule.active !== false ? 'نشطة' : 'متوقفة'}
                            </button>
                          </td>
                          <td className="py-3 px-4 align-top text-left whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditRuleModal(rule)}
                                className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
                              >
                                تعديل
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRule(rule.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors"
                                title="حذف القاعدة"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CHANNELS, WEBHOOKS & SAFETY */}
      {activeTab === 'channels' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 1. Instagram Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">إنستجرام للأعمال</h3>
                  <p className="text-[11px] text-slate-500">Comments → Private DM + Public Reply</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((c) => ({
                      ...c,
                      instagram: { ...c.instagram, enabled: !c.instagram.enabled },
                    }))
                  }
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                    config.instagram.enabled
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                      : 'bg-slate-50 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700'
                  }`}
                >
                  {config.instagram.enabled ? 'مفعّل' : 'معطّل'}
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    وضع التشغيل
                  </label>
                  <select
                    value={config.instagram.mode}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        instagram: { ...c.instagram, mode: e.target.value as any },
                      }))
                    }
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="hybrid">هجين (Webhook لحظي + Cron احتياطي)</option>
                    <option value="webhook">Webhook لحظي فقط</option>
                    <option value="polling">Cron كل 5 دقائق فقط (Polling)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    IG User ID
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={config.instagram.igUserId}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        instagram: { ...c.instagram, igUserId: e.target.value },
                      }))
                    }
                    placeholder="17841400000000000"
                    className="w-full px-3 py-2 font-mono tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    اسم المستخدم (@username) لتجاهل تعليقاتك
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={config.instagram.ownUsername}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        instagram: { ...c.instagram, ownUsername: e.target.value },
                      }))
                    }
                    placeholder="your_store_ig"
                    className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-medium text-slate-600 dark:text-slate-300">
                      Access Token (EA... أو IG...)
                    </label>
                    {config.instagram.accessToken && (
                      <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                        {config.instagram.accessToken.trim().startsWith('EA')
                          ? 'graph.facebook.com'
                          : 'graph.instagram.com'}
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    dir="ltr"
                    value={config.instagram.accessToken}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        instagram: { ...c.instagram, accessToken: e.target.value },
                      }))
                    }
                    placeholder={
                      statusData?.channels?.instagram?.maskedToken || 'IGQ... أو EAA...'
                    }
                    className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.instagram.useButtonCard}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          instagram: { ...c.instagram, useButtonCard: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    بطاقة زر للمنتج
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.instagram.publicReplyEnabled}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          instagram: { ...c.instagram, publicReplyEnabled: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    رد عام تحت التعليق
                  </label>
                  <label className="col-span-2 flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.instagram.replyToDirectMessages !== false}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          instagram: { ...c.instagram, replyToDirectMessages: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    الرد على رسائل الخاص المباشرة (DM / Story / Click-to-DM)
                  </label>
                </div>

                <button
                  type="button"
                  disabled={verifyingChannel === 'instagram'}
                  onClick={() => handleVerifyChannel('instagram')}
                  className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  {verifyingChannel === 'instagram' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  فحص اتصال إنستجرام
                </button>

                {verifyFeedback.instagram && (
                  <p
                    className={`text-[11px] font-medium ${
                      verifyFeedback.instagram.ok ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {verifyFeedback.instagram.text}
                  </p>
                )}
              </div>
            </div>

            {/* 2. Facebook Page Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">صفحة فيسبوك</h3>
                  <p className="text-[11px] text-slate-500">Page Comments → Messenger Private Reply</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((c) => ({
                      ...c,
                      facebook: { ...c.facebook, enabled: !c.facebook.enabled },
                    }))
                  }
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                    config.facebook.enabled
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                      : 'bg-slate-50 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700'
                  }`}
                >
                  {config.facebook.enabled ? 'مفعّل' : 'معطّل'}
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    وضع التشغيل
                  </label>
                  <select
                    value={config.facebook.mode}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        facebook: { ...c.facebook, mode: e.target.value as any },
                      }))
                    }
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="hybrid">هجين (Webhook لحظي + Cron احتياطي)</option>
                    <option value="webhook">Webhook لحظي فقط</option>
                    <option value="polling">Cron كل 5 دقائق فقط</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Facebook Page ID
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={config.facebook.pageId}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        facebook: { ...c.facebook, pageId: e.target.value },
                      }))
                    }
                    placeholder="109283746500112"
                    className="w-full px-3 py-2 font-mono tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    اسم الصفحة (اختياري)
                  </label>
                  <input
                    type="text"
                    value={config.facebook.pageName}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        facebook: { ...c.facebook, pageName: e.target.value },
                      }))
                    }
                    placeholder="يُجلب تلقائياً عند الفحص"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-medium text-slate-600 dark:text-slate-300">
                      Page Access Token
                    </label>
                    {config.instagram.accessToken.startsWith('EA') && !config.facebook.accessToken && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((c) => ({
                            ...c,
                            facebook: { ...c.facebook, accessToken: c.instagram.accessToken },
                          }))
                        }
                        className="text-[10px] font-semibold text-indigo-600 hover:underline"
                      >
                        استخدام نفس توكن EA
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    dir="ltr"
                    value={config.facebook.accessToken}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        facebook: { ...c.facebook, accessToken: e.target.value },
                      }))
                    }
                    placeholder={statusData?.channels?.facebook?.maskedToken || 'EAA...'}
                    className="w-full px-3 py-2 font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.facebook.useButtonCard}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          facebook: { ...c.facebook, useButtonCard: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    بطاقة ماسنجر بزر
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.facebook.publicReplyEnabled}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          facebook: { ...c.facebook, publicReplyEnabled: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    رد عام تحت التعليق
                  </label>
                  <label className="col-span-2 flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.facebook.replyToDirectMessages !== false}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          facebook: { ...c.facebook, replyToDirectMessages: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    الرد على رسائل الماسنجر المباشرة (Page Inbox / Ads)
                  </label>
                </div>

                <button
                  type="button"
                  disabled={verifyingChannel === 'facebook'}
                  onClick={() => handleVerifyChannel('facebook')}
                  className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  {verifyingChannel === 'facebook' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  فحص اتصال صفحة فيسبوك
                </button>

                {verifyFeedback.facebook && (
                  <p
                    className={`text-[11px] font-medium ${
                      verifyFeedback.facebook.ok ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {verifyFeedback.facebook.text}
                  </p>
                )}
              </div>
            </div>

            {/* 3. WhatsApp Business Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">واتساب للأعمال</h3>
                  <p className="text-[11px] text-slate-500">Real-Time Inbound Auto-Reply & CTA</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((c) => ({
                      ...c,
                      whatsapp: { ...c.whatsapp, enabled: !c.whatsapp.enabled },
                    }))
                  }
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                    config.whatsapp.enabled
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                      : 'bg-slate-50 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700'
                  }`}
                >
                  {config.whatsapp.enabled ? 'مفعّل' : 'معطّل'}
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {waConnectedInfo.typeLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/store/${storeId}/whatsapp`)}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                    >
                      إعدادات واتساب
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {waConnectedInfo.connected
                      ? `ID: ${waConnectedInfo.identifier} (مستخدم تلقائياً)`
                      : 'اربط واتساب من صفحة شات واتساب أو متجر التطبيقات'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      منع التكرار للعميل (ساعة)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={72}
                      value={config.whatsapp.cooldownHoursPerCustomer}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          whatsapp: {
                            ...c.whatsapp,
                            cooldownHoursPerCustomer: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="w-full px-3 py-2 tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      تعليق عند رد الموظف (ساعة)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={48}
                      value={config.whatsapp.humanHandoffPauseHours}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          whatsapp: {
                            ...c.whatsapp,
                            humanHandoffPauseHours: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="w-full px-3 py-2 tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.whatsapp.useInteractiveCta}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          whatsapp: { ...c.whatsapp, useInteractiveCta: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    إرسال زر رابط تفاعلي (Interactive CTA URL)
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.whatsapp.ignoreOrderKeywords}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          whatsapp: { ...c.whatsapp, ignoreOrderKeywords: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    استثناء كلمات تأكيد وإلغاء الطلبات (#رقم / تأكيد / إلغاء)
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.whatsapp.fallbackEnabled}
                      onChange={(e) =>
                        updateDraft((c) => ({
                          ...c,
                          whatsapp: { ...c.whatsapp, fallbackEnabled: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    رسالة ترحيب عند عدم تطابق أي كلمة مفتاحية
                  </label>
                </div>

                {config.whatsapp.fallbackEnabled && (
                  <textarea
                    rows={2}
                    value={config.whatsapp.fallbackMessage}
                    onChange={(e) =>
                      updateDraft((c) => ({
                        ...c,
                        whatsapp: { ...c.whatsapp, fallbackMessage: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                    placeholder="رسالة الترحيب الافتراضية..."
                  />
                )}

                <button
                  type="button"
                  disabled={verifyingChannel === 'whatsapp'}
                  onClick={() => handleVerifyChannel('whatsapp')}
                  className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  {verifyingChannel === 'whatsapp' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  فحص جاهزية واتساب
                </button>

                {verifyFeedback.whatsapp && (
                  <p
                    className={`text-[11px] font-medium ${
                      verifyFeedback.whatsapp.ok ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {verifyFeedback.whatsapp.text}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Webhooks & Global Safety Settings */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-indigo-600" />
                  روابط Meta Webhooks للاستجابة الفورية
                </h3>
                <button
                  type="button"
                  onClick={() => setShowWorkerExportModal(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  تصدير Worker مستقل
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                {[
                  { id: 'meta', label: 'Meta Webhook موحّد (IG + FB)', url: `${appOrigin}/api/webhook/meta` },
                  { id: 'ig', label: 'Instagram Webhook', url: `${appOrigin}/api/webhook/instagram` },
                  { id: 'fb', label: 'Facebook Page Webhook', url: `${appOrigin}/api/webhook/facebook` },
                  { id: 'wa', label: 'WhatsApp Cloud Webhook', url: `${appOrigin}/api/webhook/whatsapp` },
                ].map((item) => (
                  <div key={item.id} className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-500">{item.label}</span>
                    <div className="flex border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden bg-slate-50 dark:bg-slate-800">
                      <input
                        readOnly
                        dir="ltr"
                        value={item.url}
                        className="flex-1 px-3 py-1.5 font-mono text-[11px] bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => copyText(item.url, item.id)}
                        className="px-3 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1"
                      >
                        {copiedKey === item.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedKey === item.id ? 'نُسخ' : 'نسخ'}
                      </button>
                    </div>
                  </div>
                ))}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Verify Token
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={config.verifyToken || ''}
                      onChange={(e) => updateDraft((c) => ({ ...c, verifyToken: e.target.value }))}
                      className="w-full px-3 py-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Meta App Secret (للتحقق X-Hub-Signature)
                    </label>
                    <input
                      type="password"
                      dir="ltr"
                      value={config.metaAppSecret || ''}
                      onChange={(e) => updateDraft((c) => ({ ...c, metaAppSecret: e.target.value }))}
                      placeholder="اختياري — يعزز أمان الـ Webhook"
                      className="w-full px-3 py-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                ضوابط الحماية والردود العامة العشوائية
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    أقصى إرسال / دورة Cron
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={config.maxSendsPerRun}
                    onChange={(e) =>
                      updateDraft((c) => ({ ...c, maxSendsPerRun: Number(e.target.value) || 5 }))
                    }
                    className="w-full px-3 py-2 tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    السقف الساعي الآمن (DM/hr)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={200}
                    value={config.maxDmsPerHour}
                    onChange={(e) =>
                      updateDraft((c) => ({ ...c, maxDmsPerHour: Number(e.target.value) || 60 }))
                    }
                    className="w-full px-3 py-2 tabular-nums bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    عنوان الزر الافتراضي
                  </label>
                  <input
                    type="text"
                    value={config.defaultButtonTitle}
                    onChange={(e) =>
                      updateDraft((c) => ({ ...c, defaultButtonTitle: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.utmEnabled !== false}
                  onChange={(e) => updateDraft((c) => ({ ...c, utmEnabled: e.target.checked }))}
                  className="rounded border-slate-300 text-indigo-600"
                />
                إرفاق وسوم تتبع التحويلات (UTM) تلقائياً بروابط المنتجات لقياس مبيعات الأتمتة
              </label>

              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    الردود العامة العشوائية أسفل تعليقات إنستجرام وفيسبوك
                  </label>
                  <span className="text-[10px] text-slate-400">
                    يمكنك استخدام <code className="font-mono">{'{name}'}</code> لذكر اسم المعلّق
                  </span>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {(config.publicReplies || DEFAULT_OMNICHANNEL_PUBLIC_REPLIES).map((rep, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={rep}
                        onChange={(e) =>
                          updateDraft((c) => ({
                            ...c,
                            publicReplies: c.publicReplies.map((r, i) =>
                              i === idx ? e.target.value : r
                            ),
                          }))
                        }
                        className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((c) => ({
                            ...c,
                            publicReplies: c.publicReplies.filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newPublicReplyText}
                    onChange={(e) => setNewPublicReplyText(e.target.value)}
                    placeholder="أضف صيغة رد عام جديدة..."
                    className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newPublicReplyText.trim()) return;
                      updateDraft((c) => ({
                        ...c,
                        publicReplies: [...c.publicReplies, newPublicReplyText.trim()],
                      }));
                      setNewPublicReplyText('');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg"
                  >
                    إضافة
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TESTER & OMNICHANNEL LOGS */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          {/* Interactive Tester Panel */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Play className="w-4 h-4 text-indigo-600" />
                  المختبر الفوري (Dry-Run & Live Single-Send)
                </h3>
                <p className="text-xs text-slate-500">
                  اختبر مطابقة القواعد بدون إرسال فعلي أولاً، أو أرسل رسالة اختبارية واحدة قبل التفعيل الكامل
                </p>
              </div>

              <div className="inline-flex bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 text-xs">
                {ALL_CHANNELS.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setTestChannel(ch);
                      setTestRunResult(null);
                    }}
                    className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                      testChannel === ch
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {OMNICHANNEL_CHANNEL_LABELS[ch]}
                  </button>
                ))}
              </div>
            </div>

            {testChannel === 'whatsapp' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    رسالة العميل الافتراضية للاختبار
                  </label>
                  <input
                    type="text"
                    value={waTestText}
                    onChange={(e) => setWaTestText(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    رقم الهاتف (للإرسال الفعلي الاختباري)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={waTestPhone}
                    onChange={(e) => setWaTestPhone(e.target.value)}
                    className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isRunningTest}
                onClick={() => handleRunEngine({ dryRun: true })}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-lg transition-all disabled:opacity-50"
              >
                {isRunningTest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                معاينة تجريبية (Dry-Run)
              </button>

              <button
                type="button"
                disabled={isRunningTest}
                onClick={() => handleRunEngine({ dryRun: false, maxOverride: 1 })}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-all disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                إرسال اختباري لرسالة واحدة
              </button>

              {testChannel !== 'whatsapp' && (
                <button
                  type="button"
                  disabled={isRunningTest}
                  onClick={() => handleRunEngine({ dryRun: false })}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg transition-all disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  مسح وإرسال فوري الآن
                </button>
              )}
            </div>

            {testRunResult && (
              <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-700 dark:text-slate-200 overflow-x-auto" dir="ltr">
                {JSON.stringify(testRunResult)}
              </div>
            )}
          </div>

          {/* Unified Activity Logs */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="بحث باسم العميل أو التعليق..."
                    className="pr-8 pl-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg w-56"
                  />
                </div>

                <select
                  value={logChannelFilter}
                  onChange={(e) => setLogChannelFilter(e.target.value as any)}
                  className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">كل القنوات</option>
                  <option value="instagram">إنستجرام</option>
                  <option value="facebook">فيسبوك</option>
                  <option value="whatsapp">واتساب</option>
                </select>

                <select
                  value={logStatusFilter}
                  onChange={(e) => setLogStatusFilter(e.target.value as any)}
                  className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">كل الحالات</option>
                  <option value="sent">تم الإرسال</option>
                  <option value="dry_run">معاينة تجريبية</option>
                  <option value="skipped">تم التخطي</option>
                  <option value="error">خطأ</option>
                </select>
              </div>

              <button
                type="button"
                onClick={fetchLogs}
                disabled={isLoadingLogs}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 self-start"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`} />
                تحديث السجل
              </button>
            </div>

            {logsError ? (
              <div className="p-8 text-center space-y-2 text-xs text-rose-600">
                <p>{logsError}</p>
                <button type="button" onClick={fetchLogs} className="underline font-semibold">
                  إعادة المحاولة
                </button>
              </div>
            ) : isLoadingLogs ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3, 4].map((row) => (
                  <div
                    key={row}
                    className="h-10 bg-slate-100 dark:bg-slate-800 rounded-lg animate-pulse"
                  />
                ))}
              </div>
            ) : filteredLogs.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-1">
                <Filter className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  لا توجد سجلات تنفيذ مطابقة حالياً
                </p>
                <p className="text-xs text-slate-500">
                  جرب تشغيل «معاينة تجريبية (Dry-Run)» أو انتظر وصول تعليق/رسالة عميل.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-[11px] font-semibold text-slate-500">
                      <th className="py-2.5 px-4">التوقيت</th>
                      <th className="py-2.5 px-4">القناة</th>
                      <th className="py-2.5 px-4">العميل</th>
                      <th className="py-2.5 px-4">النص الوارد والكلمة</th>
                      <th className="py-2.5 px-4">الحالة</th>
                      <th className="py-2.5 px-4">التفاصيل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 whitespace-nowrap text-[11px] text-slate-500 font-mono tabular-nums">
                          {formatDateTimeAr(log.created_at)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-semibold text-slate-700 dark:text-slate-200">
                          {OMNICHANNEL_CHANNEL_LABELS[log.channel] || log.channel}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          {log.sender_name || log.sender_id || '—'}
                        </td>
                        <td className="py-2.5 px-4 max-w-xs">
                          <div className="truncate text-slate-800 dark:text-slate-200">
                            {log.inbound_text || '—'}
                          </div>
                          {log.matched_keyword && (
                            <div className="text-[11px] text-indigo-600 dark:text-indigo-400">
                              طابق: {log.matched_keyword}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold text-[11px] ${
                              log.status === 'sent'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : log.status === 'dry_run'
                                  ? 'text-indigo-600 dark:text-indigo-400'
                                  : log.status === 'skipped'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                log.status === 'sent'
                                  ? 'bg-emerald-500'
                                  : log.status === 'dry_run'
                                    ? 'bg-indigo-500'
                                    : log.status === 'skipped'
                                      ? 'bg-amber-500'
                                      : 'bg-rose-500'
                              }`}
                            />
                            {log.status === 'sent'
                              ? 'تم الإرسال'
                              : log.status === 'dry_run'
                                ? 'تجريبي'
                                : log.status === 'skipped'
                                  ? 'تم التخطي'
                                  : 'خطأ'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-slate-500 dark:text-slate-400 max-w-xs truncate">
                          {log.action_detail || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: ADD / EDIT RULE + PRODUCT LINKING */}
      {showRuleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingRuleId ? 'تعديل قاعدة الرد التلقائي' : 'إنشاء قاعدة رد تلقائي جديدة'}
              </h3>
              <button
                type="button"
                onClick={() => setShowRuleModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  القنوات المشمولة لهذه القاعدة
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALL_CHANNELS.map((ch) => {
                    const selected = ruleChannels.includes(ch);
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => toggleRuleModalChannel(ch)}
                        className={`px-3.5 py-2 rounded-lg border font-semibold transition-all flex items-center gap-2 ${
                          selected
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-700 dark:text-indigo-300'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${selected ? 'bg-indigo-600' : 'bg-slate-300'}`}
                        />
                        {OMNICHANNEL_CHANNEL_LABELS[ch]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {storeProducts.length > 0 && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1.5">
                  <label className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-indigo-600" />
                    إدراج منتج من كتالوج المتجر تلقائياً (اختياري)
                  </label>
                  <select
                    value={ruleProductId}
                    onChange={(e) => handlePickCatalogProduct(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">— اختر منتجاً لتجهيز بطاقة الشراء ورابطه فوراً —</option>
                    {storeProducts.slice(0, 120).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {Number(p.price || 0).toLocaleString('en-US')} ج.م
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  الكلمات المفتاحية (مفصولة بفاصلة إنجليزية ,) *
                </label>
                <input
                  type="text"
                  value={ruleKeywordsInput}
                  onChange={(e) => setRuleKeywordsInput(e.target.value)}
                  placeholder="السعر, تفاصيل, بكام, لينك, الحجز"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  يتم تطبيع الهمزات والتاء المربوطة والياء والتشكيل تلقائياً عند المطابقة.
                </p>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    نص الرسالة الخاصة (DM / Messenger / WhatsApp) *
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRuleDmMessage((prev) => `${prev}${prev && !prev.endsWith(' ') && !prev.endsWith('\n') ? ' ' : ''}{name}`)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md"
                    >
                      <Sparkles className="w-2.5 h-2.5 text-indigo-500" />
                      + {'{name}'} اسم العميل
                    </button>
                    <button
                      type="button"
                      onClick={() => setRuleDmMessage((prev) => `${prev}${prev && !prev.endsWith(' ') && !prev.endsWith('\n') ? ' ' : ''}{keyword}`)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md"
                    >
                      + {'{keyword}'} الكلمة
                    </button>
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={ruleDmMessage}
                  onChange={(e) => setRuleDmMessage(e.target.value)}
                  placeholder={'أهلاً {name} ✨\nاسم المنتج والمميزات\nالسعر: 450 ج.م\nhttps://yourstore.com/store?product=123'}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
                {cardPreview.hasUrl && (
                  <div className="mt-2 p-3 bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900 rounded-lg flex items-start gap-3 text-[11px]">
                    {ruleImageUrl.trim() && (
                      <img
                        src={ruleImageUrl.trim()}
                        alt="معاينة صورة البطاقة"
                        className="w-14 h-14 rounded-lg object-cover border border-indigo-200 dark:border-indigo-800 shrink-0"
                      />
                    )}
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="font-semibold text-indigo-700 dark:text-indigo-300">
                        معاينة بطاقة الزر التلقائية (Button Card / CTA):
                      </div>
                      <div className="text-slate-700 dark:text-slate-200 font-medium">{cardPreview.title}</div>
                      {cardPreview.subtitle && (
                        <div className="text-slate-500">{cardPreview.subtitle}</div>
                      )}
                      <div className="text-indigo-600 dark:text-indigo-400 font-mono truncate" dir="ltr">
                        [{cardPreview.buttonTitle}] → {cardPreview.url}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    عنوان الزر (حتى 20 حرف)
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={ruleButtonTitle}
                    onChange={(e) => setRuleButtonTitle(e.target.value)}
                    placeholder="عرض التفاصيل"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                    رابط صورة المنتج في البطاقة (HTTPS - اختياري)
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={ruleImageUrl}
                    onChange={(e) => setRuleImageUrl(e.target.value)}
                    placeholder="https://example.com/product.jpg"
                    className="w-full px-3 py-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              {/* Visual Post / Reel Picker + Media ID Input */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    تخصيص لمنشور أو ريلز معيّن (Media / Post ID - اختياري)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isLoadingMediaPicker}
                      onClick={() => handleLoadVisualMedia('instagram')}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 rounded-md text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      جلب منشورات إنستجرام
                    </button>
                    <button
                      type="button"
                      disabled={isLoadingMediaPicker}
                      onClick={() => handleLoadVisualMedia('facebook')}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 rounded-md text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      جلب منشورات فيسبوك
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={ruleMediaId}
                    onChange={(e) => setRuleMediaId(e.target.value)}
                    placeholder="اتركه فارغاً للتطبيق على كل المنشورات ورسائل الخاص"
                    className="flex-1 px-3 py-2 font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                  {ruleMediaId && (
                    <button
                      type="button"
                      onClick={() => setRuleMediaId('')}
                      className="px-3 py-2 text-[11px] font-semibold border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500 hover:text-rose-600 bg-white dark:bg-slate-900"
                    >
                      مسح
                    </button>
                  )}
                </div>

                {mediaPickerChannel && (
                  <div className="pt-1 space-y-2">
                    {isLoadingMediaPicker ? (
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 py-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        جاري جلب آخر المنشورات من {OMNICHANNEL_CHANNEL_LABELS[mediaPickerChannel]}...
                      </div>
                    ) : mediaPickerError ? (
                      <p className="text-[11px] text-rose-600">{mediaPickerError}</p>
                    ) : mediaPickerItems.length === 0 ? (
                      <p className="text-[11px] text-slate-500">لا توجد منشورات حديثة على هذا الحساب.</p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-0.5">
                        {mediaPickerItems.map((item) => {
                          const selected = ruleMediaId === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setRuleMediaId(item.id)}
                              className={`text-right p-1.5 rounded-lg border transition-all flex items-center gap-2 ${
                                selected
                                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300'
                              }`}
                            >
                              {item.thumbnailUrl ? (
                                <img
                                  src={item.thumbnailUrl}
                                  alt={item.mediaType}
                                  className="w-10 h-10 rounded object-cover shrink-0 bg-slate-100"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-[10px] font-mono text-slate-400">
                                  {item.mediaType.slice(0, 4)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                                  {item.caption || 'بدون وصف'}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 truncate tabular-nums">
                                  {item.id}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ruleActive}
                  onChange={(e) => setRuleActive(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                تفعيل القاعدة فوراً بعد الحفظ
              </label>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRuleModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveRuleModal}
                className="px-5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
              >
                حفظ القاعدة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: GOOGLE SHEET CSV SYNC */}
      {showSheetModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xl shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                استيراد ومزامنة قواعد Google Sheet CSV
              </h3>
              <button
                type="button"
                onClick={() => setShowSheetModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                انشر جدول Google Sheet بصيغة CSV، بحيث يحتوي الصف الأول على الأعمدة:{' '}
                <code className="font-mono text-indigo-600">keywords, dm_message, active, media_id</code>{' '}
                (ويمكن إضافة أعمدة <code className="font-mono">channels, button_title, image_url</code> اختيارياً).
              </p>

              <div className="flex gap-2">
                <input
                  type="url"
                  dir="ltr"
                  value={sheetUrlInput}
                  onChange={(e) => setSheetUrlInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/.../pub?output=csv"
                  className="flex-1 px-3 py-2 font-mono text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="button"
                  disabled={isSyncingSheet}
                  onClick={handleFetchSheetPreview}
                  className="px-4 py-2 font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg whitespace-nowrap disabled:opacity-50"
                >
                  {isSyncingSheet ? 'جاري الجلب...' : 'جلب ومعاينة'}
                </button>
              </div>

              {sheetPreviewRules.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {sheetPreviewRules.map((r) => (
                    <div key={r.id} className="p-2.5 flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {r.keywords.join(' ، ')}
                        </div>
                        <div className="text-[11px] text-slate-500 line-clamp-1">{r.dmMessage}</div>
                      </div>
                      <span className="text-[11px] font-medium text-emerald-600 shrink-0">
                        {r.active ? 'نشط' : 'متوقف'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSheetModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                إغلاق
              </button>
              {sheetPreviewRules.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleImportSheetRules('merge')}
                    className="px-4 py-2 text-xs font-semibold border border-indigo-200 text-indigo-700 bg-indigo-50 rounded-lg"
                  >
                    دمج مع القواعد الحالية ({sheetPreviewRules.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleImportSheetRules('replace_sheet')}
                    className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
                  >
                    تحديث قواعد الشيت فقط
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: STANDALONE WORKER EXPORTER */}
      {showWorkerExportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-indigo-600" />
                تصدير نسخة Cloudflare Worker مستقلة (اختياري)
              </h3>
              <button
                type="button"
                onClick={() => setShowWorkerExportModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-500">
                النظام يعمل مدمجاً بالفعل على خادم المنصة السحابي، لكن لو رغبت في نسخة <code className="font-mono">worker.js</code> منفصلة على حساب Cloudflare خاص بك يمكنك نسخ الكود الجاهز بالأسفل:
              </p>
              <pre
                dir="ltr"
                className="p-3 bg-slate-950 text-slate-100 rounded-lg font-mono text-[11px] max-h-72 overflow-auto"
              >
                {standaloneCode}
              </pre>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowWorkerExportModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(standaloneCode);
                  setCopiedWorkerCode(true);
                  setTimeout(() => setCopiedWorkerCode(false), 2000);
                }}
                className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg flex items-center gap-1.5"
              >
                {copiedWorkerCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedWorkerCode ? 'تم نسخ الكود' : 'نسخ worker.js'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OmnichannelAutoReplyPage;
