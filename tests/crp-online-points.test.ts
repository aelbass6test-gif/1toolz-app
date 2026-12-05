import assert from 'node:assert/strict';
import {
  autoDetectSheetMapping,
  isCustomerReturnPickupShipmentType,
  pickShipmentTypeCells,
  runTwoWayCodAudit,
  UploadedSheetFile
} from '../utils/codReconciliation';
import {
  isCarrierOnlinePaymentMethod,
  isCustomerReturnPickupType,
  mapBostaStatus,
  unwrapBostaDeliveryType
} from '../utils/shippingStatus';
import { Order, Settings } from '../types';

const baseSettings = {
  codExpectedPayoutGraceDays: 5,
  codReconciliationBatches: [],
  products: [
    {
      id: 'prod_1',
      name: 'صاروخ جلخ وتلميع',
      sellingPrice: 1500,
      price: 1500,
      cost: 900
    }
  ]
} as unknown as Settings;

// Test 1: Shipping status & shipment type helpers for CRP (2866116927) and Online Payment (2246786122)
{
  assert.equal(unwrapBostaDeliveryType(25), 'CRP');
  assert.equal(unwrapBostaDeliveryType({ code: 25, value: 'Customer Return Pickup' }), 'Customer Return Pickup');
  assert.equal(isCustomerReturnPickupType('CRP'), true);
  assert.equal(isCustomerReturnPickupType('Customer Return Pickup'), true);
  assert.equal(isCustomerReturnPickupType('Return Pickup'), true);
  assert.equal(isCustomerReturnPickupType('استرجاع'), true);
  assert.equal(isCustomerReturnPickupType('إسترجاع من العميل'), true);
  assert.equal(isCustomerReturnPickupType('سحب للصيانة'), true);
  assert.equal(isCustomerReturnPickupType('maintenance_pickup'), true);
  assert.equal(isCustomerReturnPickupType(25), true);
  assert.equal(isCustomerReturnPickupType('SEND'), false);
  assert.equal(isCustomerReturnPickupType('EXCHANGE'), false);

  assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 'Customer Return Pickup' }), 'مرتجع');
  assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 'استرجاع من العميل' }), 'مرتجع');

  // 'Pickup Type' must NOT be excluded by SHIPMENT_TYPE_EXCLUDE_SUBSTRINGS
  const pickedFromPickupType = pickShipmentTypeCells({
    'Pickup Type': 'Customer Return Pickup',
    'Payment Type': 'COD'
  });
  assert.equal(pickedFromPickupType.primaryType, 'Customer Return Pickup');
  assert.equal(isCustomerReturnPickupShipmentType(pickedFromPickupType.effectiveType), true);

  // Old Type = CRP wins over Type = SEND
  const pickedOldCrp = pickShipmentTypeCells({
    Type: 'SEND',
    'Old Type': 'CRP'
  });
  assert.equal(pickedOldCrp.effectiveType, 'CRP');
  assert.equal(isCustomerReturnPickupShipmentType(pickedOldCrp.effectiveType), true);

  assert.equal(isCarrierOnlinePaymentMethod('Online'), true);
  assert.equal(isCarrierOnlinePaymentMethod('Card'), true);
  assert.equal(isCarrierOnlinePaymentMethod('Visa'), true);
  assert.equal(isCarrierOnlinePaymentMethod('InstaPay'), true);
  assert.equal(isCarrierOnlinePaymentMethod('دفع أونلاين'), true);
  assert.equal(isCarrierOnlinePaymentMethod('COD'), false);
  assert.equal(isCarrierOnlinePaymentMethod('Cash on Delivery'), false);
}

// Test 2: Full end-to-end audit for all 4 real user scenarios:
// - 2866116927: Customer Return Pickup (CRP / maintenance item returned from customer)
// - 2246786122: Customer paid the shipping company online
// - 4477489825: Carrier deducted from Points AND deducted the remaining fee difference from collected COD
// - 6872300143: Carrier deducted the shipment's shipping fees from Points
{
  const bostaDeliveries: UploadedSheetFile = {
    id: 'bosta_del_crp_online_pts',
    fileName: 'Bosta_Deliveries_Export.xlsx',
    role: 'bosta_orders',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Deliveries'],
    headers: [
      'Tracking Number',
      'Business Reference Number',
      'Type',
      'Old Type',
      'Delivery State',
      'COD Amount',
      'Dropoff City',
      'Package Description',
      'Consignee Name',
      'Consignee Phone',
      'Notes',
      'Forward Attempts Count',
      'Return Attempts Count'
    ],
    uploadedAt: '2026-12-04T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Deliveries',
        rowIndex: 2,
        raw: {
          'Tracking Number': '2866116927',
          'Business Reference Number': '727801',
          Type: 'Customer Return Pickup',
          'Old Type': '',
          'Delivery State': 'Delivered',
          'COD Amount': 0,
          'Dropoff City': 'Cairo',
          'Package Description': 'صاروخ جلخ وتلميع (صيانة)',
          'Consignee Name': 'محمود عبد الفتاح',
          'Consignee Phone': '01011112222',
          Notes: 'سحب منتج صيانة من العميل',
          'Forward Attempts Count': 0,
          'Return Attempts Count': 1
        }
      },
      {
        sheetName: 'Deliveries',
        rowIndex: 3,
        raw: {
          'Tracking Number': '2246786122',
          'Business Reference Number': '727802',
          Type: 'SEND',
          'Old Type': '',
          'Delivery State': 'Delivered',
          'COD Amount': 1500,
          'Dropoff City': 'Giza',
          'Package Description': 'صاروخ جلخ وتلميع',
          'Consignee Name': 'إبراهيم السيد',
          'Consignee Phone': '01022223333',
          Notes: '',
          'Forward Attempts Count': 1,
          'Return Attempts Count': 0
        }
      },
      {
        sheetName: 'Deliveries',
        rowIndex: 4,
        raw: {
          'Tracking Number': '4477489825',
          'Business Reference Number': '727803',
          Type: 'SEND',
          'Old Type': '',
          'Delivery State': 'Delivered',
          'COD Amount': 1000,
          'Dropoff City': 'Alexandria',
          'Package Description': 'ماكينة لحام',
          'Consignee Name': 'طارق شوقي',
          'Consignee Phone': '01033334444',
          Notes: '',
          'Forward Attempts Count': 1,
          'Return Attempts Count': 0
        }
      },
      {
        sheetName: 'Deliveries',
        rowIndex: 5,
        raw: {
          'Tracking Number': '6872300143',
          'Business Reference Number': '727804',
          Type: 'SEND',
          'Old Type': '',
          'Delivery State': 'Delivered',
          'COD Amount': 1000,
          'Dropoff City': 'Dakahlia',
          'Package Description': 'ماكينة لحام',
          'Consignee Name': 'خالد منصور',
          'Consignee Phone': '01044445555',
          Notes: '',
          'Forward Attempts Count': 1,
          'Return Attempts Count': 0
        }
      }
    ]
  };

  const cashCycles: UploadedSheetFile = {
    id: 'cc_crp_online_pts',
    fileName: 'Cash_Cycles.xlsx',
    role: 'cash_cycles',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Sheet1'],
    headers: [
      'Order ID',
      'Order Type',
      'Order Status',
      'Package Size',
      'Dropoff City',
      'COD',
      'Online Payment Amount',
      'Shipping Fees',
      'VAT',
      'Total Fees',
      'Bosta Credits',
      'Net Value',
      'Payment Status',
      'Cash-out ID',
      'Paid at'
    ],
    uploadedAt: '2026-12-04T11:00:00.000Z',
    rows: [
      // 1) 2866116927: Customer Return Pickup (Delivered to merchant with 0 COD, shipping fees deducted)
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '2866116927',
          'Order Type': 'SEND', // Even if Cash Cycles exported 'SEND', Deliveries Export has 'Customer Return Pickup'
          'Order Status': 'Delivered',
          'Package Size': 'Normal',
          'Dropoff City': 'Cairo',
          COD: 0,
          'Online Payment Amount': 0,
          'Shipping Fees': 60,
          VAT: 8.4,
          'Total Fees': 68.4,
          'Bosta Credits': 0,
          'Net Value': -68.4,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD04DEC26',
          'Paid at': '2026-12-04'
        }
      },
      // 2) 2246786122: Customer paid Bosta online (COD = 0, Online Payment Amount = 1500, Total Fees = 110, Net Value = 1390)
      {
        sheetName: 'Sheet1',
        rowIndex: 3,
        raw: {
          'Order ID': '2246786122',
          'Order Type': 'SEND',
          'Order Status': 'Delivered',
          'Package Size': 'Normal',
          'Dropoff City': 'Giza',
          COD: 0,
          'Online Payment Amount': 1500,
          'Shipping Fees': 96.49,
          VAT: 13.51,
          'Total Fees': 110,
          'Bosta Credits': 0,
          'Net Value': 1390,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD04DEC26',
          'Paid at': '2026-12-04'
        }
      },
      // 3) 4477489825: Partial points (80 EGP) + fee difference (35 EGP) deducted from collected COD (1000 EGP) -> Net = 965 EGP
      {
        sheetName: 'Sheet1',
        rowIndex: 4,
        raw: {
          'Order ID': '4477489825',
          'Order Type': 'SEND',
          'Order Status': 'Delivered',
          'Package Size': 'Normal',
          'Dropoff City': 'Alexandria',
          COD: 1000,
          'Online Payment Amount': 0,
          'Shipping Fees': 100.88,
          VAT: 14.12,
          'Total Fees': 115,
          'Bosta Credits': 80,
          'Net Value': 965,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD04DEC26',
          'Paid at': '2026-12-04'
        }
      },
      // 4) 6872300143: Full shipping fees (105 EGP) deducted from Points (via Bosta Credits CSV negative row even if Cash Cycles column is 0) -> Net = 1000 EGP
      {
        sheetName: 'Sheet1',
        rowIndex: 5,
        raw: {
          'Order ID': '6872300143',
          'Order Type': 'SEND',
          'Order Status': 'Delivered',
          'Package Size': 'Normal',
          'Dropoff City': 'Dakahlia',
          COD: 1000,
          'Online Payment Amount': 0,
          'Shipping Fees': 92.11,
          VAT: 12.89,
          'Total Fees': 105,
          'Bosta Credits': 0, // Covered via Bosta Credits CSV below!
          'Net Value': 1000,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD04DEC26',
          'Paid at': '2026-12-04'
        }
      }
    ]
  };

  const bostaCreditsFile: UploadedSheetFile = {
    id: 'credits_1',
    fileName: 'Bosta_Credits.csv',
    role: 'bosta_credits',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Credits'],
    headers: ['transaction_id', 'tracking_number', 'category', 'amount', 'balance', 'created_at'],
    uploadedAt: '2026-12-04T11:30:00.000Z',
    rows: [
      {
        sheetName: 'Credits',
        rowIndex: 2,
        raw: {
          transaction_id: 'CR_TX_6872300143',
          tracking_number: '6872300143',
          category: 'Shipping Fees Payment',
          amount: -105,
          balance: 245,
          created_at: '2026-12-04'
        }
      }
    ]
  };

  const storeOrders: Order[] = [
    {
      id: 'ord_2866116927',
      orderNumber: '727801',
      waybillNumber: '2866116927',
      bostaTrackingNumber: '2866116927',
      customerName: 'محمود عبد الفتاح',
      customerPhone: '01011112222',
      shippingCompany: 'بوسطة',
      status: 'تم_الارسال',
      paymentStatus: 'بانتظار الدفع',
      productPrice: 0,
      shippingFee: 0,
      totalPrice: 0,
      date: '2026-12-02',
      items: []
    },
    {
      id: 'ord_2246786122',
      orderNumber: '727802',
      waybillNumber: '2246786122',
      bostaTrackingNumber: '2246786122',
      customerName: 'إبراهيم السيد',
      customerPhone: '01022223333',
      shippingCompany: 'بوسطة',
      status: 'تم_توصيلها',
      paymentStatus: 'بانتظار الدفع',
      productPrice: 1390,
      shippingFee: 110,
      totalPrice: 1500,
      date: '2026-12-02',
      items: []
    },
    {
      id: 'ord_4477489825',
      orderNumber: '727803',
      waybillNumber: '4477489825',
      bostaTrackingNumber: '4477489825',
      customerName: 'طارق شوقي',
      customerPhone: '01033334444',
      shippingCompany: 'بوسطة',
      status: 'تم_توصيلها',
      paymentStatus: 'بانتظار الدفع',
      productPrice: 885,
      shippingFee: 115,
      totalPrice: 1000,
      date: '2026-12-02',
      items: []
    },
    {
      id: 'ord_6872300143',
      orderNumber: '727804',
      waybillNumber: '6872300143',
      bostaTrackingNumber: '6872300143',
      customerName: 'خالد منصور',
      customerPhone: '01044445555',
      shippingCompany: 'بوسطة',
      status: 'تم_توصيلها',
      paymentStatus: 'بانتظار الدفع',
      productPrice: 895,
      shippingFee: 105,
      totalPrice: 1000,
      date: '2026-12-02',
      items: []
    }
  ] as unknown as Order[];

  const files = [bostaDeliveries, cashCycles, bostaCreditsFile];
  const mapping = autoDetectSheetMapping(
    Array.from(new Set(files.flatMap(f => f.headers)))
  );

  for (const matchWithStoreOrders of [false, true]) {
    const result = runTwoWayCodAudit({
      orders: storeOrders,
      settings: baseSettings,
      uploadedFiles: files,
      mapping,
      toleranceEgp: 5,
      graceDaysForInTransit: 4,
      matchWithStoreOrders,
      carrierPreset: 'bosta',
      nowMs: Date.parse('2026-12-04T12:00:00Z')
    });

    // --- 1. Check 2866116927 (Customer Return Pickup / Maintenance Return) ---
    const rowCrp = result.sheetRows.find(r => r.trackingKey === '2866116927');
    assert.ok(rowCrp, `[match=${matchWithStoreOrders}] 2866116927 must exist`);
    assert.equal(rowCrp.isCustomerReturnPickup, true, `[match=${matchWithStoreOrders}] 2866116927 must be flagged isCustomerReturnPickup`);
    assert.equal(rowCrp.category, 'not_collected_customer', `[match=${matchWithStoreOrders}] CRP 2866116927 must be categorized as not_collected_customer`);
    assert.equal(rowCrp.warehouseReturnStatus, 'returned_to_merchant_confirmed', `[match=${matchWithStoreOrders}] Delivered CRP 2866116927 must confirm return to merchant warehouse`);
    assert.ok(rowCrp.moneyStatusLabel.includes('استرجاع من العميل'), `[match=${matchWithStoreOrders}] CRP moneyStatusLabel must mention استرجاع من العميل`);
    assert.equal(
      result.zeroAttemptReturns.some(z => z.trackingKey === '2866116927'),
      false,
      `[match=${matchWithStoreOrders}] CRP 2866116927 must not trigger false zeroAttemptReturn alert`
    );
    assert.equal(
      result.internalFraudAlerts.some(f => f.trackingKey === '2866116927'),
      false,
      `[match=${matchWithStoreOrders}] CRP 2866116927 must not trigger false 0-COD fraud alert`
    );

    // --- 2. Check 2246786122 (Online Payment to Shipping Company) ---
    const rowOnline = result.sheetRows.find(r => r.trackingKey === '2246786122');
    assert.ok(rowOnline, `[match=${matchWithStoreOrders}] 2246786122 must exist`);
    assert.equal(rowOnline.isCarrierOnlinePayment, true, `[match=${matchWithStoreOrders}] 2246786122 must be flagged isCarrierOnlinePayment`);
    assert.equal(rowOnline.onlinePaymentAmount, 1500, `[match=${matchWithStoreOrders}] 2246786122 onlinePaymentAmount must be 1500`);
    assert.equal(rowOnline.sheetGrossAmount, 1500, `[match=${matchWithStoreOrders}] 2246786122 sheetGrossAmount must reflect 1500 collected online`);
    assert.equal(rowOnline.category, 'matched_ready', `[match=${matchWithStoreOrders}] Online payment 2246786122 must be matched_ready (not over_paid!)`);
    assert.ok(rowOnline.reasonSummary.includes('أونلاين'), `[match=${matchWithStoreOrders}] 2246786122 reasonSummary must explain online payment`);
    assert.equal(
      result.cashoutForensicSummary.deliveriesVsCyclesMismatches.some(m => m.trackingKey === '2246786122'),
      false,
      `[match=${matchWithStoreOrders}] Online payment 2246786122 must NOT trigger false cod_zero_in_cycles mismatch`
    );
    assert.equal(
      result.internalFraudAlerts.some(f => f.trackingKey === '2246786122'),
      false,
      `[match=${matchWithStoreOrders}] Online payment 2246786122 must NOT trigger false 0-COD fraud alert`
    );

    // --- 3. Check 4477489825 (Partial Points + Remaining Fee Difference from Collected COD) ---
    const rowPartialPts = result.sheetRows.find(r => r.trackingKey === '4477489825');
    assert.ok(rowPartialPts, `[match=${matchWithStoreOrders}] 4477489825 must exist`);
    assert.equal(rowPartialPts.pointsCreditsUsed, 80, `[match=${matchWithStoreOrders}] 4477489825 pointsCreditsUsed must be 80`);
    assert.equal(rowPartialPts.codFeeDifferenceDeducted, 35, `[match=${matchWithStoreOrders}] 4477489825 codFeeDifferenceDeducted must be 35`);
    assert.equal(rowPartialPts.pointsUsageMode, 'partial_points_cod_diff', `[match=${matchWithStoreOrders}] 4477489825 pointsUsageMode must be partial_points_cod_diff`);
    assert.equal(rowPartialPts.category, 'matched_ready', `[match=${matchWithStoreOrders}] 4477489825 must be matched_ready (not over_paid!)`);
    assert.ok(
      rowPartialPts.reasonSummary.includes('النقاط') && rowPartialPts.reasonSummary.includes('فرق المصاريف'),
      `[match=${matchWithStoreOrders}] 4477489825 reasonSummary must explain split points + COD fee difference`
    );

    // --- 4. Check 6872300143 (Full Shipping Fees Deducted from Points) ---
    const rowFullPts = result.sheetRows.find(r => r.trackingKey === '6872300143');
    assert.ok(rowFullPts, `[match=${matchWithStoreOrders}] 6872300143 must exist`);
    assert.equal(rowFullPts.pointsCreditsUsed, 105, `[match=${matchWithStoreOrders}] 6872300143 pointsCreditsUsed must be 105 (from Bosta Credits CSV)`);
    assert.equal(rowFullPts.codFeeDifferenceDeducted, 0, `[match=${matchWithStoreOrders}] 6872300143 codFeeDifferenceDeducted must be 0`);
    assert.equal(rowFullPts.pointsUsageMode, 'full_points', `[match=${matchWithStoreOrders}] 6872300143 pointsUsageMode must be full_points`);
    assert.equal(rowFullPts.category, 'matched_ready', `[match=${matchWithStoreOrders}] 6872300143 must be matched_ready (not over_paid!)`);
    assert.ok(
      rowFullPts.reasonSummary.includes('النقاط'),
      `[match=${matchWithStoreOrders}] 6872300143 reasonSummary must explain full points deduction`
    );

    // Also verify Bosta Credits entry reason is shipping fee deduction, NOT packaging
    const creditEntry = result.bostaCreditsSummary.entries.find(e => e.trackingNumber === '6872300143');
    assert.ok(creditEntry, '6872300143 credit entry must exist');
    assert.ok(
      creditEntry.inferredReasonAr?.includes('خصم مصاريف شحن من رصيد النقاط'),
      `Expected shipping fee points deduction reason, got: ${creditEntry.inferredReasonAr}`
    );
  }
}

console.log('ALL CRP, ONLINE PAYMENT & POINTS DEDUCTION TESTS PASSED');
