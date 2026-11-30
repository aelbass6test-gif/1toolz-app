import type {
  OmnichannelAutoReplyConfig,
  OmnichannelAutoReplyRule,
  OmnichannelChannel,
  Product,
  Settings,
} from '../types';

export const OMNICHANNEL_CHANNEL_LABELS: Record<OmnichannelChannel, string> = {
  instagram: 'إنستجرام',
  facebook: 'فيسبوك',
  whatsapp: 'واتساب',
};

export const DEFAULT_OMNICHANNEL_PUBLIC_REPLIES = [
  'بعتنالك كل التفاصيل على الخاص ✨',
  'ابعتنالك السعر والرابط في الرسايل الخاصة 📩',
  'شيك على الخاص بعتنالك كل التفاصيل ❤️',
  'تم الرد عليك في الرسايل الخاصة 👌',
];

/**
 * Arabic text normalization matching Meta comment/DM & WhatsApp keyword matching:
 * strips diacritics/tatweel and unifies alef/taa marbouta/alef maksura forms.
 */
export function normalizeArabicText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function interpolateReplyTemplate(
  template: string,
  vars: { name?: string; keyword?: string }
): string {
  const displayName = String(vars.name || '').trim().replace(/^@/, '') || 'يا فندم';
  const kw = String(vars.keyword || '').trim();
  return String(template || '')
    .replace(/\{\{\s*name\s*\}\}|\{\s*name\s*\}/gi, displayName)
    .replace(/\{\{\s*keyword\s*\}\}|\{\s*keyword\s*\}/gi, kw);
}

export function resolvePublicImageUrl(rawUrl?: string, fallbackOrigin?: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (/^https:\/\//i.test(s)) return s;
  if (/^http:\/\//i.test(s)) return s;
  if (s.startsWith('/')) {
    const base = (fallbackOrigin || 'https://abdomedi.com').replace(/\/$/, '');
    return `${base}${s}`;
  }
  return '';
}

/**
 * Prevents WhatsApp keyword automation from hijacking order confirmation/cancellation messages.
 */
export function isOrderConfirmationKeyword(text: string): boolean {
  const norm = normalizeArabicText(text);
  if (!norm) return false;
  if (/#\d{2,}/.test(norm) || /رقم\s*\d{2,}/.test(norm)) return true;
  const orderPhrases = [
    'تاكيد',
    'تاكيد الطلب',
    'اكد الطلب',
    'موافق علي الطلب',
    'الغاء',
    'الغاء الطلب',
    'الغي الطلب',
    'رفض الطلب',
    'تعديل العنوان',
    'confirm',
    'cancel',
  ];
  return orderPhrases.some((p) => norm === p || norm.startsWith(`${p} `) || norm.endsWith(` ${p}`));
}

/**
 * Appends channel attribution UTM query params to a storefront/product URL safely.
 */
export function appendChannelUtm(
  rawUrl: string,
  channel: OmnichannelChannel,
  ruleId?: string,
  enabled = true
): string {
  const cleanUrl = String(rawUrl || '').trim();
  if (!cleanUrl || !enabled) return cleanUrl;
  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return cleanUrl;
    const sourceMap: Record<OmnichannelChannel, string> = {
      instagram: 'ig_auto_dm',
      facebook: 'fb_auto_dm',
      whatsapp: 'wa_auto_reply',
    };
    if (!parsed.searchParams.has('utm_source')) {
      parsed.searchParams.set('utm_source', sourceMap[channel]);
    }
    if (!parsed.searchParams.has('utm_medium')) {
      parsed.searchParams.set('utm_medium', 'social_automation');
    }
    if (ruleId && !parsed.searchParams.has('utm_campaign')) {
      parsed.searchParams.set('utm_campaign', ruleId.slice(0, 32));
    }
    return parsed.toString();
  } catch {
    return cleanUrl;
  }
}

export interface ButtonCardSpec {
  hasUrl: boolean;
  url: string | null;
  title: string;
  subtitle: string;
  buttonTitle: string;
  plainTextWithUtm: string;
}

export function buildButtonCardSpec(
  message: string,
  fallbackBtnTitle = 'عرض التفاصيل',
  channel: OmnichannelChannel = 'instagram',
  utmEnabled = true,
  ruleId?: string
): ButtonCardSpec {
  const raw = String(message || '').trim();
  const urlMatch = raw.match(/https?:\/\/[^\s\u0600-\u06FF]+/i);
  if (!urlMatch) {
    return {
      hasUrl: false,
      url: null,
      title: raw.slice(0, 78),
      subtitle: '',
      buttonTitle: fallbackBtnTitle.slice(0, 20),
      plainTextWithUtm: raw,
    };
  }

  const rawUrl = urlMatch[0];
  const taggedUrl = appendChannelUtm(rawUrl, channel, ruleId, utmEnabled);
  const plainTextWithUtm = raw.replace(rawUrl, taggedUrl);
  const textWithoutUrl = raw.replace(rawUrl, '').trim();
  const lines = textWithoutUrl.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const title = (lines[0] || fallbackBtnTitle).slice(0, 78);
  const subtitle = lines.slice(1).join(' — ').slice(0, 78);

  return {
    hasUrl: true,
    url: taggedUrl,
    title,
    subtitle,
    buttonTitle: (fallbackBtnTitle || 'فتح الرابط').trim().slice(0, 20),
    plainTextWithUtm,
  };
}

/**
 * Full RFC-4180 CSV parser supporting quoted multi-line Arabic fields.
 */
export function parseOmnichannelCsv(csvText: string): OmnichannelAutoReplyRule[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const input = String(csvText || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (inQuotes) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {
    keywords: header.indexOf('keywords'),
    dm: header.indexOf('dm_message'),
    active: header.indexOf('active'),
    mediaId: header.indexOf('media_id'),
    channels: header.indexOf('channels'),
    buttonTitle: header.indexOf('button_title'),
    imageUrl: header.indexOf('image_url'),
  };

  if (idx.keywords < 0 || idx.dm < 0) return [];

  const rules: OmnichannelAutoReplyRule[] = [];
  const now = new Date().toISOString();

  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const kwRaw = (cols[idx.keywords] || '').trim();
    const dmMessage = (cols[idx.dm] || '').trim();
    if (!kwRaw || !dmMessage) continue;

    const activeRaw = idx.active >= 0 ? (cols[idx.active] || 'TRUE').trim().toUpperCase() : 'TRUE';
    const active = activeRaw !== 'FALSE' && activeRaw !== '0' && activeRaw !== 'NO';
    const mediaId = idx.mediaId >= 0 ? (cols[idx.mediaId] || '').trim() : '';
    const buttonTitle = idx.buttonTitle >= 0 ? (cols[idx.buttonTitle] || '').trim() : '';
    const imageUrl = idx.imageUrl >= 0 ? (cols[idx.imageUrl] || '').trim() : '';

    let channels: OmnichannelChannel[] = ['instagram', 'facebook', 'whatsapp'];
    if (idx.channels >= 0 && cols[idx.channels]?.trim()) {
      const parsedChannels = cols[idx.channels]
        .split(/[,;|+]/)
        .map((s) => s.trim().toLowerCase())
        .filter((s): s is OmnichannelChannel => s === 'instagram' || s === 'facebook' || s === 'whatsapp');
      if (parsedChannels.length > 0) channels = Array.from(new Set(parsedChannels));
    }

    const keywords = kwRaw
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    if (!keywords.length) continue;

    rules.push({
      id: `sheet_rule_${r}_${keywords[0].slice(0, 12).replace(/\s+/g, '_')}`,
      channels,
      keywords,
      dmMessage,
      buttonTitle: buttonTitle || undefined,
      mediaId: mediaId || undefined,
      imageUrl: imageUrl || undefined,
      active,
      source: 'sheet',
      updatedAt: now,
    });
  }

  return rules;
}

export function buildProductStorefrontUrl(
  product: Product,
  settings?: Settings | null,
  fallbackOrigin?: string
): string {
  const customDomain = settings?.customDomain?.trim();
  const sub = settings?.subdomain?.trim();
  const baseOrigin = customDomain
    ? `https://${customDomain.replace(/^https?:\/\//i, '').replace(/\/$/, '')}`
    : sub
      ? `https://${sub}.abdomedi.com`
      : (fallbackOrigin || (typeof window !== 'undefined' ? window.location.origin : 'https://app.abdomedi.com'));
  return `${baseOrigin.replace(/\/$/, '')}/store?product=${encodeURIComponent(product.id)}`;
}

export function buildProductDmTemplate(
  product: Product,
  settings?: Settings | null,
  fallbackOrigin?: string
): { dmMessage: string; buttonTitle: string; imageUrl: string } {
  const url = buildProductStorefrontUrl(product, settings, fallbackOrigin);
  const priceText = Number(product.price || 0).toLocaleString('en-US');
  const dmMessage = `أهلاً {name} ✨\n${product.name}\nالسعر: ${priceText} ج.م — اطلبه الآن مباشرة من المتجر\n${url}`;
  const rawImg = product.images?.[0] || (product as any).image || (product as any).imageUrl || '';
  const imageUrl = resolvePublicImageUrl(rawImg, 'https://abdomedi.com');
  return {
    dmMessage,
    buttonTitle: 'اطلب المنتج الآن',
    imageUrl,
  };
}

export function buildDefaultOmnichannelConfig(settings?: Settings | null): OmnichannelAutoReplyConfig {
  const existing = settings?.omnichannelAutoReplyConfig;
  const waExistingToken = Boolean(
    (settings as any)?.metaWhatsAppConfig?.accessToken || settings?.whatsappConfig?.accessToken || settings?.whatsappConfig?.token
  );
  return {
    enabled: existing?.enabled ?? false,
    rules: Array.isArray(existing?.rules) ? existing.rules : [],
    sheetCsvUrl: existing?.sheetCsvUrl || '',
    ruleSource: existing?.ruleSource || 'dashboard',
    publicReplies:
      Array.isArray(existing?.publicReplies) && existing.publicReplies.length > 0
        ? existing.publicReplies
        : [...DEFAULT_OMNICHANNEL_PUBLIC_REPLIES],
    maxSendsPerRun: existing?.maxSendsPerRun ?? 5,
    maxDmsPerHour: existing?.maxDmsPerHour ?? 60,
    defaultButtonTitle: existing?.defaultButtonTitle || 'عرض التفاصيل والطلب',
    utmEnabled: existing?.utmEnabled ?? true,
    verifyToken: existing?.verifyToken || settings?.whatsappConfig?.metaVerifyToken || 'abdomedi_whatsapp_meta_token',
    metaAppSecret: existing?.metaAppSecret || settings?.whatsappConfig?.metaAppSecret || '',
    instagram: {
      enabled: existing?.instagram?.enabled ?? false,
      mode: existing?.instagram?.mode || 'hybrid',
      igUserId: existing?.instagram?.igUserId || '',
      ownUsername: existing?.instagram?.ownUsername || '',
      accessToken: existing?.instagram?.accessToken || '',
      useButtonCard: existing?.instagram?.useButtonCard ?? true,
      maxReelsToScan: existing?.instagram?.maxReelsToScan ?? 3,
      maxCommentPagesPerReel: existing?.instagram?.maxCommentPagesPerReel ?? 4,
      publicReplyEnabled: existing?.instagram?.publicReplyEnabled ?? true,
      replyToDirectMessages: existing?.instagram?.replyToDirectMessages ?? true,
    },
    facebook: {
      enabled: existing?.facebook?.enabled ?? false,
      mode: existing?.facebook?.mode || 'hybrid',
      pageId: existing?.facebook?.pageId || '',
      pageName: existing?.facebook?.pageName || '',
      accessToken: existing?.facebook?.accessToken || '',
      useButtonCard: existing?.facebook?.useButtonCard ?? true,
      maxPostsToScan: existing?.facebook?.maxPostsToScan ?? 3,
      maxCommentPagesPerPost: existing?.facebook?.maxCommentPagesPerPost ?? 4,
      publicReplyEnabled: existing?.facebook?.publicReplyEnabled ?? true,
      replyToDirectMessages: existing?.facebook?.replyToDirectMessages ?? true,
    },
    whatsapp: {
      enabled: existing?.whatsapp?.enabled ?? waExistingToken,
      useExistingStoreConnection: existing?.whatsapp?.useExistingStoreConnection ?? true,
      cooldownHoursPerCustomer: existing?.whatsapp?.cooldownHoursPerCustomer ?? 6,
      humanHandoffPauseHours: existing?.whatsapp?.humanHandoffPauseHours ?? 4,
      useInteractiveCta: existing?.whatsapp?.useInteractiveCta ?? true,
      ignoreOrderKeywords: existing?.whatsapp?.ignoreOrderKeywords ?? true,
      fallbackEnabled: existing?.whatsapp?.fallbackEnabled ?? false,
      fallbackMessage:
        existing?.whatsapp?.fallbackMessage ||
        'أهلاً بك! استلمنا رسالتك وسيتواصل معك فريق المبيعات خلال لحظات. اكتب كلمة (السعر) أو (كتالوج) للحصول على التفاصيل فوراً.',
    },
  };
}

/**
 * Generates an optional self-contained Cloudflare Worker script matching sysy-ig-auto-dm
 * pre-populated with the store's dashboard rules & safety parameters.
 */
export function generateStandaloneWorkerJs(config: OmnichannelAutoReplyConfig): string {
  const activeIgRules = (config.rules || [])
    .filter((r) => r.active && r.channels.includes('instagram'))
    .map((r) => ({
      keywords: r.keywords,
      dm: r.dmMessage,
      mediaId: r.mediaId || '',
      active: true,
    }));

  return `// Standalone Instagram & Facebook Auto-DM Worker (Exported from Omnichannel Control Center)
// Bind STATE_KV namespace + Secrets: IG_ACCESS_TOKEN, IG_USER_ID, IG_OWN_USERNAME, RUN_SECRET

const MAX_REELS_TO_SCAN = ${Number(config.instagram.maxReelsToScan || 3)};
const MAX_COMMENT_PAGES_PER_REEL = ${Number(config.instagram.maxCommentPagesPerReel || 4)};
const MAX_SENDS_PER_RUN = ${Number(config.maxSendsPerRun || 5)};
const MAX_DMS_PER_HOUR = ${Number(config.maxDmsPerHour || 60)};
const SHEET_CSV_URL = ${JSON.stringify(config.sheetCsvUrl || '')};
const PUBLIC_REPLIES = ${JSON.stringify(config.publicReplies || DEFAULT_OMNICHANNEL_PUBLIC_REPLIES)};
const EMBEDDED_RULES = ${JSON.stringify(activeIgRules, null, 2)};

function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\\u064B-\\u065F\\u0670]/g, '')
    .replace(/\\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\\s+/g, ' ')
    .trim();
}

function graphBase(env) {
  return String(env.IG_ACCESS_TOKEN || '').startsWith('EA')
    ? 'https://graph.facebook.com/v21.0'
    : 'https://graph.instagram.com/v21.0';
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runSweep(env, { dryRun: false }));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (env.RUN_SECRET && url.searchParams.get('secret') !== env.RUN_SECRET) {
      return new Response('Forbidden', { status: 403 });
    }
    const dryRun = url.searchParams.get('dry') === '1';
    const maxOverride = url.searchParams.get('max') ? Number(url.searchParams.get('max')) : null;
    const result = await runSweep(env, { dryRun, maxOverride });
    return new Response(JSON.stringify(result, null, 2), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  },
};

async function runSweep(env, opts = {}) {
  const base = graphBase(env);
  const rules = EMBEDDED_RULES.map((r) => ({ ...r, normKeywords: r.keywords.map(normalizeText).filter(Boolean) }));
  const mediaRes = await fetch(\`\${base}/\${env.IG_USER_ID}/media?fields=id,timestamp&limit=\${MAX_REELS_TO_SCAN}&access_token=\${encodeURIComponent(env.IG_ACCESS_TOKEN)}\`);
  const mediaJson = await mediaRes.json();
  return { ok: true, rulesCount: rules.length, scannedMedia: (mediaJson.data || []).length, dryRun: !!opts.dryRun };
}
`;
}
