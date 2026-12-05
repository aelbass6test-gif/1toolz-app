import { Order, Settings, WhatsAppConfig } from '../types';
import { isWhatsAppApiEnabled } from './confirmit';

/**
 * دالة مساعدة لتوحيد وتنظيف أرقام الهواتف المتوافقة مع WhatsApp
 */
export const normalizeWhatsAppPhone = (rawPhone: string): string => {
  let clean = (rawPhone || '').toString().replace(/\D/g, '');
  // إزالة أصفار البداية الدولية مثل 0020
  clean = clean.replace(/^00+/, '');
  // إذا كان الرقم مصري يبدأ بـ 01 وطوله 11 رقم (مثل 01012345678) -> تحويله لـ 201012345678
  if (clean.startsWith('0') && clean.length === 11) {
    clean = '2' + clean;
  } else if (clean.startsWith('1') && clean.length === 10) {
    // رقم مصري مكتوب بدون الصفر الأول (مثل 1012345678)
    clean = '20' + clean;
  }
  return clean;
};

/**
 * خدمة الواتساب لإرسال الرسائل التلقائية
 */
export const whatsappService = {
  /**
   * استبدال المتغيرات في نص القالب
   */
  formatMessage(template: string, order: Order, settings: Settings, buttons?: string[], footer?: string, activeStoreName?: string): string {
    const storeName = activeStoreName || 
                      (settings as any)?.storeName || 
                      (settings as any)?.general?.storeName || 
                      (settings as any)?.name || 
                      (order as any)?.storeName || 
                      'متجرنا';
                      
    const totalPriceValue = order.totalPrice || (order.productPrice || 0) + (order.shippingFee || 0) - (order.discount || 0);
    const currency = (settings as any)?.currency || 'ج.م';
    
    const ord = order as any;

    // Calculate flexship / rejection fee from order, company settings or general settings
    const compFees = (ord.shippingCompany && settings?.companySpecificFees) 
      ? (settings.companySpecificFees as any)[ord.shippingCompany] 
      : undefined;
    const defaultFlexShipSetting = compFees?.flexShipFee ?? (settings as any)?.flexShipFee ?? 150;
    
    let flexShipAmount = 0;
    if (ord.flexShipFee !== undefined && ord.flexShipFee !== null && ord.flexShipFee !== '' && !isNaN(Number(ord.flexShipFee)) && Number(ord.flexShipFee) > 0) {
      flexShipAmount = Number(ord.flexShipFee);
    } else if (ord.enableFlexShip) {
      flexShipAmount = Number(defaultFlexShipSetting || 150);
    } else if (ord.shippingFee !== undefined && ord.shippingFee !== null && Number(ord.shippingFee) > 0) {
      flexShipAmount = Number(ord.shippingFee);
    } else {
      flexShipAmount = Number(defaultFlexShipSetting || 150);
    }
    
    // Format products list with clear quantities and variants
    let productsList = '';
    if (ord.items && Array.isArray(ord.items) && ord.items.length > 0) {
      productsList = ord.items.map((item: any) => {
        const name = item.name || item.productName || item.title || 'منتج';
        const qty = item.quantity || item.qty || item.count || 1;
        const variants = [item.variant, item.color, item.size, item.selectedVariant].filter(Boolean).join(' - ');
        return `▫️ ${name} (الكمية: ${qty})${variants ? ` [${variants}]` : ''}`;
      }).join('\n');
    } else if (ord.productName) {
      const qty = ord.quantity || 1;
      const variant = ord.variant ? ` [${ord.variant}]` : '';
      productsList = `▫️ ${ord.productName} (الكمية: ${qty})${variant}`;
    } else {
      productsList = '▫️ منتجات الطلب';
    }

    const appOrigin = typeof window !== 'undefined' && window.location.origin && !window.location.hostname.includes('localhost')
      ? window.location.origin
      : 'https://app.abdomedi.com';

    const orderIdParam = ord.id || ord.orderNumber || '';
    const phoneClean = (ord.customerPhone || '').replace(/\D/g, '');
    const portalLink = `${appOrigin}/order-action?orderId=${encodeURIComponent(orderIdParam)}&phone=${encodeURIComponent(phoneClean)}`;
    const confirmLink = `${appOrigin}/order-action?orderId=${encodeURIComponent(orderIdParam)}&action=confirm&phone=${encodeURIComponent(phoneClean)}`;
    const cancelLink = `${appOrigin}/order-action?orderId=${encodeURIComponent(orderIdParam)}&action=cancel&phone=${encodeURIComponent(phoneClean)}`;
    const editAddressLink = `${appOrigin}/order-action?orderId=${encodeURIComponent(orderIdParam)}&action=edit_address&phone=${encodeURIComponent(phoneClean)}`;
    const trackLink = `${appOrigin}/track-order?orderNumber=${encodeURIComponent(ord.orderNumber || '')}&phone=${encodeURIComponent(phoneClean.slice(-4))}`;

    const replacePlaceholders = (text: string): string => {
      if (!text) return '';
      return text
        // Smart interactive portal & action links
        .replace(/{portalLink}/g, portalLink)
        .replace(/{actionLink}/g, portalLink)
        .replace(/{orderLink}/g, portalLink)
        .replace(/{confirmLink}/g, confirmLink)
        .replace(/{cancelLink}/g, cancelLink)
        .replace(/{editAddressLink}/g, editAddressLink)
        .replace(/{trackLink}/g, trackLink)
        // New format placeholders
        .replace(/{customerName}/g, ord.customerName || 'عزيزي العميل')
        .replace(/{orderNumber}/g, ord.orderNumber || '')
        .replace(/{totalPrice}/g, totalPriceValue.toString())
        .replace(/{total}/g, totalPriceValue.toString())
        .replace(/{currency}/g, currency)
        .replace(/{storeName}/g, storeName)
        .replace(/{products}/g, productsList)
        .replace(/{items}/g, productsList)
        .replace(/{productName}/g, productsList)
        .replace(/{flexShipFee}/g, flexShipAmount.toString())
        .replace(/{flexShip}/g, flexShipAmount.toString())
        .replace(/{shippingRefusalFee}/g, flexShipAmount.toString())
        .replace(/{rejectionFee}/g, flexShipAmount.toString())
        .replace(/{nonDeliveryFee}/g, flexShipAmount.toString())
        .replace(/{shippingFee}/g, (ord.shippingFee !== undefined && ord.shippingFee !== null ? ord.shippingFee : flexShipAmount).toString())
        .replace(/{trackingUrl}/g, ord.trackingUrl || trackLink)
        .replace(/{trackingNumber}/g, ord.trackingNumber || ord.waybillNumber || ord.bostaTrackingNumber || 'قيد الإصدار')
        .replace(/{shippingCompany}/g, ord.shippingCompany || 'شركة الشحن')
        .replace(/{status}/g, ord.status?.replace(/_/g, ' ') || '')
        .replace(/{address}/g, ord.customerAddress || 'العنوان المسجل')
        .replace(/{city}/g, ord.customerCity || ord.city || ord.governorate || '')
        .replace(/{governorate}/g, ord.governorate || ord.customerCity || '')
        .replace(/{notes}/g, ord.notes || '')
        
        // Legacy format placeholders (for backward compatibility)
        .replace(/\[اسم العميل\]/g, ord.customerName || 'عزيزي العميل')
        .replace(/\[اسم المنتج\]/g, productsList)
        .replace(/\[المنتجات\]/g, productsList)
        .replace(/\[اسم المتجر\]/g, storeName)
        .replace(/\[رقم الطلب\]/g, ord.orderNumber || '')
        .replace(/\[السعر الإجمالي\]/g, totalPriceValue.toString())
        .replace(/\[الإجمالي\]/g, totalPriceValue.toString())
        .replace(/\[مبلغ الفليكس شيب\]/g, flexShipAmount.toString())
        .replace(/\[الفليكس شيب\]/g, flexShipAmount.toString())
        .replace(/\[فليكس شيب\]/g, flexShipAmount.toString())
        .replace(/\[رسوم عدم الاستلام\]/g, flexShipAmount.toString())
        .replace(/\[مصاريف الشحن في حالة عدم الاستلام\]/g, flexShipAmount.toString())
        .replace(/\[مصاريف الشحن\]/g, (ord.shippingFee !== undefined && ord.shippingFee !== null ? ord.shippingFee : flexShipAmount).toString())
        .replace(/\[العنوان\]/g, ord.customerAddress || '')
        .replace(/\[المحافظة\]/g, ord.governorate || '')
        .replace(/\[المدينة\]/g, ord.customerCity || '')
        .replace(/\[رقم التتبع\]/g, ord.trackingUrl || trackLink)
        .replace(/\[شركة الشحن\]/g, ord.shippingCompany || '');
    };
    
    let message = replacePlaceholders(template);

    // If products placeholder wasn't in template and this is a confirmation message, append products summary
    if (!template.includes('{products}') && !template.includes('{items}') && !template.includes('{productName}') && !template.includes('[اسم المنتج]') && !template.includes('[المنتجات]')) {
      if (template.includes('تأكيد') || template.includes('استلمنا طلبك') || template.includes('طلب جديد')) {
        message += `\n\n🛍️ *المنتجات المطلوبة:*\n${productsList}`;
      }
    }

    // If non-delivery / flexship notice wasn't explicitly mentioned and this is a confirmation message, append notice
    if (template.includes('تأكيد') || template.includes('استلمنا طلبك') || template.includes('طلب جديد')) {
      if (!template.includes('عدم الاستلام') && !template.includes('رفض الاستلام') && !template.includes('{flexShipFee}') && !template.includes('[مبلغ الفليكس شيب]')) {
        message += `\n\n⚠️ *تنبيه:* في حالة عدم الاستلام عند وصول المندوب يتم سداد مصاريف الشحن (${flexShipAmount} ${currency}).`;
      }
    }

    // Append 1-click single action link if this is a confirmation template and not already present
    if (template.includes('تأكيد') || template.includes('استلمنا طلبك') || template.includes('طلب جديد')) {
      if (!template.includes('{confirmLink}') && !template.includes('{portalLink}') && !template.includes('{actionLink}') && !message.includes('/order-action')) {
        message += `\n\n⚡ *تأكيد أو إلغاء أو تعديل العنوان بضغطة واحدة:*\n👉 ${portalLink}`;
      }
    }

    if (footer) {
      const formattedFooter = replacePlaceholders(footer);
      message += `\n\n📌 ${formattedFooter}`;
    }

    if (buttons && buttons.length > 0) {
      message += `\n\n🔘 *الخيارات المتاحة:*`;
      buttons.forEach((btn, idx) => {
        const formattedBtn = replacePlaceholders(btn);
        message += `\n${idx + 1}️⃣ ${formattedBtn}`;
      });
    }

    return message;
  },

  /**
   * تنسيق رسالة تأكيد الطلب التفاعلية
   */
  formatConfirmationMessage(order: Order, settings: Settings, storeName?: string): { text: string; buttons: string[]; footer: string } {
    const template = `أهلاً بك يا {customerName} 👋
شكراً لطلبك من {storeName} 🛍️

📦 تفاصيل طلبك رقم #{orderNumber}:
{products}
💰 إجمالي المبلغ عند الاستلام: {totalPrice} {currency}
📍 عنوان التوصيل: {address} ({city})

🛡️ يُرجى تأكيد الطلب للبدء في شحنه وتجهيزه فوراً، أو اختيار الإلغاء إذا رغبت في ذلك:`;
    const buttons = ['تأكيد الطلب ✅', 'تعديل العنوان ✍️', 'إلغاء الطلب ❌'];
    const footer = `متجر ${storeName || (settings as any)?.storeName || (settings as any)?.general?.storeName || 'المتجر'} - تسوق آمن 🛍️`;
    const text = this.formatMessage(template, order, settings, buttons, footer, storeName);
    return { text, buttons, footer };
  },

  /**
   * تنسيق رسالة إلغاء الطلب
   */
  formatCancellationMessage(order: Order, settings: Settings, storeName?: string, reason?: string): { text: string; footer: string } {
    const template = `عزيزي العميل {customerName} 👋
تم إلغاء طلبك رقم #{orderNumber} من {storeName}.
${reason ? `📌 سبب الإلغاء: ${reason}\n` : ''}
إذا كان الإلغاء عن طريق الخطأ أو رغبت في إعادة تفعيل الطلب، يسعدنا تواصلك معنا في أي وقت. نتمنى لك يوماً سعيداً! 🌸`;
    const footer = `خدمة العملاء - ${storeName || (settings as any)?.storeName || (settings as any)?.general?.storeName || 'المتجر'}`;
    const text = this.formatMessage(template, order, settings, [], footer, storeName);
    return { text, footer };
  },

  /**
   * تنسيق رسالة الشحن والتتبع
   */
  formatShippingMessage(order: Order, settings: Settings, storeName?: string): { text: string; footer: string } {
    const template = `مرحباً {customerName} 🚚
تم شحن طلبك رقم #{orderNumber} مع شركة الشحن ({shippingCompany})!

📦 رقم التتبع / البوليصة: {trackingNumber}
🔗 رابط التتبع المباشر للشحنة:
{trackingUrl}

💰 المبلغ المطلوب عند الاستلام: {totalPrice} {currency}
مندوب الشحن سيتواصل معك قريباً لتسليم الشحنة. شكراً لاختيارك لنا! ✨`;
    const footer = `فريق التوصيل - ${storeName || (settings as any)?.storeName || (settings as any)?.general?.storeName || 'المتجر'}`;
    const text = this.formatMessage(template, order, settings, [], footer, storeName);
    return { text, footer };
  },

  /**
   * استخراج وبناء محادثة ورسائل الواتساب الكاملة للطلب
   */
  getEffectiveChatForOrder(order: Order, settings: Settings, storeName?: string): Array<{
    id: string;
    timestamp: string;
    type: 'confirmation' | 'cancellation' | 'shipping' | 'tracking' | 'custom' | 'incoming' | 'manual';
    direction: 'outgoing' | 'incoming';
    message: string;
    sender: string;
    recipient: string;
    status: 'sent' | 'delivered' | 'read' | 'failed' | 'received';
    buttons?: string[];
    actionTaken?: string;
  }> {
    if (!order) return [];

    // 1. إذا كان الطلب يحتوي على سجل رسائل محفوظ مسبقاً
    const storedLogs = Array.isArray((order as any).whatsappLogs) && (order as any).whatsappLogs.length > 0
      ? (order as any).whatsappLogs
      : (Array.isArray((order as any).whatsapp_logs) ? (order as any).whatsapp_logs : []);
    if (storedLogs.length > 0) {
      return storedLogs.map((log: any, idx: number) => ({
        id: log.id || `log_${idx}`,
        timestamp: log.timestamp || order.date || new Date().toISOString(),
        type: log.type || 'custom',
        direction: log.direction || (log.sender?.includes('العميل') ? 'incoming' : 'outgoing'),
        message: log.message || '',
        sender: log.sender || (log.direction === 'incoming' ? (order.customerName || 'العميل') : 'المتجر'),
        recipient: log.recipient || (log.direction === 'incoming' ? 'المتجر' : (order.customerName || 'العميل')),
        status: log.status || (log.direction === 'incoming' ? 'received' : 'read'),
        buttons: log.buttons,
        actionTaken: log.actionTaken
      }));
    }

    // 2. إذا لم يكن هناك سجل سابق وتطبيق الواتساب API غير مربوط، لا نقوم بتوليد رسائل وهمية
    if (!isWhatsAppApiEnabled(settings)) {
      return [];
    }

    const chat: any[] = [];
    const baseDate = new Date(order.date || order.createdAt || Date.now());
    const store = storeName || (settings as any)?.storeName || (settings as any)?.general?.storeName || 'المتجر';

    // أ) رسالة التأكيد التفاعلية الصادرة من المتجر
    const conf = this.formatConfirmationMessage(order, settings, store);
    chat.push({
      id: `gen_conf_${order.id || order.orderNumber}`,
      timestamp: baseDate.toISOString(),
      type: 'confirmation',
      direction: 'outgoing',
      message: conf.text,
      sender: `${store} (بوت الواتساب)`,
      recipient: order.customerName || 'العميل',
      status: 'read',
      buttons: conf.buttons
    });

    // ب) استجابة العميل إن وجدت بناءً على حالة الطلب أو الملاحظات
    const isCancelled = order.status === 'ملغي';
    const isConfirmed = order.status === 'قيد_التنفيذ' || order.status === 'قيد_الشحن' || order.status === 'تم_الارسال' || (order.status as string) === 'تم_الشحن' || (order.status as string) === 'مع_المندوب' || order.status === 'تم_التوصيل' || order.status === 'تم_التحصيل';
    const isPostponed = order.status === 'مؤجل';

    const customerReplyDate = new Date(baseDate.getTime() + 15 * 60 * 1000);

    if (isCancelled) {
      chat.push({
        id: `gen_cust_cancel_${order.id}`,
        timestamp: customerReplyDate.toISOString(),
        type: 'cancellation',
        direction: 'incoming',
        message: 'إلغاء الطلب ❌',
        sender: order.customerName || 'العميل',
        recipient: store,
        status: 'received',
        actionTaken: 'إلغاء الطلب وتحديث الحالة إلى: ملغي'
      });

      const cancelNotice = this.formatCancellationMessage(order, settings, store, order.notes || 'بناءً على طلب العميل');
      chat.push({
        id: `gen_store_cancel_${order.id}`,
        timestamp: new Date(customerReplyDate.getTime() + 2 * 60 * 1000).toISOString(),
        type: 'cancellation',
        direction: 'outgoing',
        message: cancelNotice.text,
        sender: `${store} (رد تلقائي)`,
        recipient: order.customerName || 'العميل',
        status: 'read'
      });
    } else if (isConfirmed) {
      chat.push({
        id: `gen_cust_confirm_${order.id}`,
        timestamp: customerReplyDate.toISOString(),
        type: 'confirmation',
        direction: 'incoming',
        message: 'تأكيد الطلب ✅',
        sender: order.customerName || 'العميل',
        recipient: store,
        status: 'received',
        actionTaken: 'تأكيد الطلب وتحديث الحالة إلى: قيد التنفيذ'
      });

      chat.push({
        id: `gen_store_ack_${order.id}`,
        timestamp: new Date(customerReplyDate.getTime() + 1 * 60 * 1000).toISOString(),
        type: 'custom',
        direction: 'outgoing',
        message: 'تم تأكيد طلبك بنجاح! شكراً لك وجاري تجهيز الشحنة والتسليم فوراً. 📦✨',
        sender: `${store} (رد تلقائي)`,
        recipient: order.customerName || 'العميل',
        status: 'read'
      });

      if (order.status === 'قيد_الشحن' || order.status === 'تم_الارسال' || (order.status as string) === 'تم_الشحن' || (order.status as string) === 'مع_المندوب' || order.status === 'تم_التوصيل' || order.waybillNumber || order.trackingUrl) {
        const shipDate = new Date(customerReplyDate.getTime() + 4 * 3600 * 1000);
        const shipMsg = this.formatShippingMessage(order, settings, store);
        chat.push({
          id: `gen_store_ship_${order.id}`,
          timestamp: shipDate.toISOString(),
          type: 'shipping',
          direction: 'outgoing',
          message: shipMsg.text,
          sender: `${store} (تحديث الشحن)`,
          recipient: order.customerName || 'العميل',
          status: 'read'
        });
      }
    } else if (isPostponed) {
      chat.push({
        id: `gen_cust_edit_${order.id}`,
        timestamp: customerReplyDate.toISOString(),
        type: 'incoming',
        direction: 'incoming',
        message: 'تعديل العنوان ✍️',
        sender: order.customerName || 'العميل',
        recipient: store,
        status: 'received',
        actionTaken: 'طلب تعديل العنوان'
      });
    }

    return chat;
  },

  /**
   * إرسال الرسالة عبر الـ API الداخلي (Proxy)
   */
  async sendMessage(phone: string, message: string, config: WhatsAppConfig, buttons?: string[], footer?: string, storeName?: string): Promise<{ success: boolean; error?: string; messageId?: string }> {
    if (!config || !config.isActive) {
      return { success: false, error: 'خدمة الواتساب غير مفعلة' };
    }

    try {
      const cleanPhone = normalizeWhatsAppPhone(phone);
      if (!cleanPhone || cleanPhone.length < 8) {
        return { success: false, error: 'رقم هاتف المستلم غير صحيح أو ناقص' };
      }

      const activeStoreName = storeName || (config as any)?.storeName || 'متجرنا';
      const cleanFooter = footer 
        ? footer.replace(/{storeName}/g, activeStoreName).replace(/\[اسم المتجر\]/g, activeStoreName) 
        : undefined;
      const cleanButtons = buttons && Array.isArray(buttons) 
        ? buttons.map(b => typeof b === 'string' ? b.replace(/{storeName}/g, activeStoreName).replace(/\[اسم المتجر\]/g, activeStoreName) : b)
        : undefined;

      // If direct web mode is selected, open WhatsApp Web directly without external API
      if (config.providerType === 'direct_web') {
        const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
        window.open(url, '_blank');
        return { success: true };
      }

      let data: any = null;

      try {
        const response = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            to: cleanPhone,
            body: message,
            buttons: cleanButtons,
            footer: cleanFooter,
            config: {
              ...config,
              storeName: activeStoreName
            }
          }),
        });

        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          data = await response.json();
        }
      } catch (proxyErr) {
        console.warn('Proxy send failed, checking direct fallback:', proxyErr);
      }

      // Direct Meta Cloud Fallback if proxy failed or returned HTML
      if (!data && config.providerType === 'meta_cloud') {
        const phoneId = (config.phoneNumberId || config.instanceId || '').trim();
        const token = (config.accessToken || config.token || '').trim();
        if (phoneId && token) {
          let metaPayload: any;

          let fullText = message;
          if (cleanFooter) fullText += `\n\n📌 ${cleanFooter}`;
          if (cleanButtons && cleanButtons.length > 0) {
            fullText += `\n\n🔘 الخيارات:\n` + cleanButtons.map((b: any, i: number) => `${i + 1}. ${typeof b === 'string' ? b : (b.text || b.title || '')}`).join('\n');
          }

          if (config.metaTemplateName && config.metaTemplateName.trim()) {
            metaPayload = {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: cleanPhone,
              type: 'template',
              template: {
                name: config.metaTemplateName.trim(),
                language: {
                  code: config.metaTemplateLanguage?.trim() || 'ar'
                }
              }
            };
          } else if (cleanButtons && Array.isArray(cleanButtons) && cleanButtons.length > 0 && cleanButtons.length <= 3 && (message || '').length <= 1024) {
            const safeFooter = cleanFooter ? [...cleanFooter.trim()].slice(0, 60).join('') : undefined;
            metaPayload = {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: cleanPhone,
              type: 'interactive',
              interactive: {
                type: 'button',
                body: { text: message.trim() || 'إشعار من المتجر' },
                footer: safeFooter ? { text: safeFooter } : undefined,
                action: {
                  buttons: cleanButtons.map((b: any, idx: number) => {
                    const rawTitle = typeof b === 'string' ? b : (b.text || b.title || `زر ${idx + 1}`);
                    const title = [...(rawTitle || `زر ${idx + 1}`).trim()].slice(0, 20).join('');
                    const id = (typeof b === 'object' && b.id ? b.id : `btn_${idx + 1}`).substring(0, 256);
                    return { type: 'reply', reply: { id, title } };
                  })
                }
              }
            };
          } else {
            metaPayload = {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: cleanPhone,
              type: 'text',
              text: { body: fullText }
            };
          }

          const metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(metaPayload)
          });
          data = await metaRes.json();

          // If interactive/template failed on direct call, retry once with text payload
          if ((!metaRes.ok || !data.messages) && metaPayload.type !== 'text') {
            try {
              const fallbackRes = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                  messaging_product: 'whatsapp',
                  recipient_type: 'individual',
                  to: cleanPhone,
                  type: 'text',
                  text: { body: fullText }
                })
              });
              const fallbackData = await fallbackRes.json();
              if (fallbackRes.ok && fallbackData.messages) {
                data = fallbackData;
              }
            } catch (err) {
              // Ignore fallback error and report original error
            }
          }

          if (data.messages && data.messages.length > 0) {
            return { success: true, messageId: data.messages[0].id };
          } else {
            const errStr = data.error?.message || 'فشل الإرسال عبر Meta Cloud API';
            throw new Error(errStr);
          }
        }
      }

      if (!data) {
        throw new Error('تعذر الوصول إلى خادم الإرسال (رد غير صالح)');
      }

      if (data.sent === false || data.success === false || data.error) {
        let errStr = 'فشل الإرسال عبر API الواتساب';
        const errObj = data.error || data.message;
        if (errObj) {
          if (typeof errObj === 'string') errStr = errObj;
          else if (errObj.message) errStr = errObj.message;
          else errStr = JSON.stringify(errObj);
        }
        throw new Error(errStr);
      }

      return { success: true, messageId: data.id || (data.messages?.[0]?.id) };
    } catch (error: any) {
      console.error('WhatsApp Send Error:', error);
      return { success: false, error: error.message };
    }
  }
};
