import assert from 'node:assert/strict';
import {
  autoDetectSheetMapping,
  isExchangeShipmentType,
  pickShipmentTypeCells,
  runTwoWayCodAudit,
  UploadedSheetFile
} from '../utils/codReconciliation';
import {
  isExchangeDeliveryType,
  isExchangedAndReturnedStatusText,
  isExchangedStatusText,
  mapBostaStatus,
  unwrapBostaDeliveryType
} from '../utils/shippingStatus';
import { extractTrackingSummary, translateCarrierStatus } from '../utils/trackingHelpers';
import { Order, Settings } from '../types';

const baseSettings = {
  codExpectedPayoutGraceDays: 5,
  codReconciliationBatches: [],
  products: [
    {
      id: 'prod_1',
      name: 'صاروخ بطارية',
      sellingPrice: 1200,
      price: 1200,
      cost: 700
    }
  ]
} as unknown as Settings;

// Test 1: Unwrapping numeric/object Bosta delivery types & Arabic/English exchange strings
{
  assert.equal(unwrapBostaDeliveryType(30), 'EXCHANGE');
  assert.equal(unwrapBostaDeliveryType({ code: 30, value: 'Exchange' }), 'Exchange');
  assert.equal(unwrapBostaDeliveryType({ code: 30 }), 'EXCHANGE');
  assert.equal(isExchangeDeliveryType('استبدال'), true);
  assert.equal(isExchangeDeliveryType('إستبدال طرد'), true);
  assert.equal(isExchangeDeliveryType('تبديل'), true);
  assert.equal(isExchangeDeliveryType('Return and Replace'), true);
  assert.equal(isExchangeDeliveryType('Return & Replace'), true);
  assert.equal(isExchangeDeliveryType(30), true);
  assert.equal(isExchangeDeliveryType({ code: 30, value: 'Exchange' }), true);
  assert.equal(isExchangeDeliveryType('SEND'), false);

  assert.equal(isExchangedStatusText('Exchanged & Returned'), true);
  assert.equal(isExchangedAndReturnedStatusText('Exchanged & Returned'), true);
  assert.equal(mapBostaStatus('Exchanged & Returned'), 'تم_الاستبدال');
  assert.equal(translateCarrierStatus('Exchanged & Returned').tone, 'success');
  assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 'استبدال' }), 'تم_الاستبدال');
  assert.equal(
    mapBostaStatus('Delivered', 45, { deliveryType: { code: 30, value: 'Exchange' } }),
    'تم_الاستبدال'
  );
  assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 'Return & Replace' }), 'تم_الاستبدال');

  const summaryFromObj = extractTrackingSummary(
    {
      state: { code: 45, value: 'Delivered' },
      type: { code: 30, value: 'Exchange' }
    },
    null,
    false
  );
  assert.equal(summaryFromObj.deliveryType, 'Exchange');
  assert.equal(summaryFromObj.expectedInternalStatus, 'تم_الاستبدال');
}

// Test 2: Payment Type / Package Type columns must NEVER hijack Type/Old Type, and Old Type=EXCHANGE wins over Type=SEND
{
  const picked = pickShipmentTypeCells({
    'Payment Type': 'COD',
    'Package Type': 'Normal',
    Type: 'SEND',
    'Old Type': 'EXCHANGE'
  });
  assert.equal(picked.primaryType, 'SEND');
  assert.equal(picked.oldType, 'EXCHANGE');
  assert.equal(picked.effectiveType, 'EXCHANGE');
  assert.equal(isExchangeShipmentType(picked.effectiveType), true);

  const pickedOnlyPayment = pickShipmentTypeCells({
    'Payment Type': 'COD',
    'Package Type': 'Normal',
    'نوع الشحنة': 'استبدال'
  });
  assert.equal(pickedOnlyPayment.primaryType, 'استبدال');
  assert.equal(isExchangeShipmentType(pickedOnlyPayment.primaryType), true);
}

// Test 3: End-to-end audit with tracking 2693700792 + Arabic استبدال + Old Type EXCHANGE + linked store order (no false fraud/0-COD alerts!)
{
  const bostaDeliveries: UploadedSheetFile = {
    id: 'bosta_del_1',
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
      'Return Attempts Count'
    ],
    uploadedAt: '2026-12-04T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Deliveries',
        rowIndex: 2,
        raw: {
          'Tracking Number': '2693700792',
          'Business Reference Number': '727700',
          Type: 'SEND',
          'Old Type': 'EXCHANGE',
          'Delivery State': 'Delivered',
          'COD Amount': 0,
          'Dropoff City': 'Cairo',
          'Package Description': 'صاروخ بطارية',
          'Consignee Name': 'أحمد علي',
          'Consignee Phone': '01012345678',
          'Return Attempts Count': 0
        }
      },
      {
        sheetName: 'Deliveries',
        rowIndex: 3,
        raw: {
          'Tracking Number': '9988776655',
          'Business Reference Number': '727701',
          Type: 'استبدال',
          'Old Type': '',
          'Delivery State': 'In transit',
          'COD Amount': 0,
          'Dropoff City': 'Alexandria',
          'Package Description': 'ماكينة لحام',
          'Consignee Name': 'محمد حسن',
          'Consignee Phone': '01098765432',
          'Return Attempts Count': 0
        }
      },
      {
        sheetName: 'Deliveries',
        rowIndex: 4,
        raw: {
          'Tracking Number': '5544332211',
          'Business Reference Number': '727702',
          Type: 'Return & Replace',
          'Old Type': '',
          'Delivery State': 'In transit',
          'COD Amount': 0,
          'Dropoff City': 'Giza',
          'Package Description': 'دريل شحن',
          'Consignee Name': 'سعيد محمود',
          'Consignee Phone': '01122334455',
          'Return Attempts Count': 0
        }
      }
    ]
  };

  const cashCycles: UploadedSheetFile = {
    id: 'cc_1',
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
      'Shipping Fees',
      'VAT',
      'Total Fees',
      'Net Value',
      'Payment Status',
      'Cash-out ID',
      'Paid at'
    ],
    uploadedAt: '2026-12-04T11:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '2693700792',
          'Order Type': 'SEND',
          'Order Status': 'Delivered',
          'Package Size': 'Normal',
          'Dropoff City': 'Cairo',
          COD: 0,
          'Shipping Fees': 60,
          VAT: 8.4,
          'Total Fees': 68.4,
          'Net Value': -68.4,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD04DEC26',
          'Paid at': '2026-12-04'
        }
      }
    ]
  };

  // Also verify a shipment whose sheet column says SEND everywhere, but linked store order is orderType='exchange'
  const storeOrders = [
    {
      id: 'ord_store_exch',
      orderNumber: '727703',
      waybillNumber: '1122334455',
      bostaTrackingNumber: '1122334455',
      customerName: 'كريم عادل',
      customerPhone: '01234567890',
      shippingCompany: 'بوسطة',
      shipmentType: 'exchange',
      orderType: 'exchange',
      status: 'تم_الارسال',
      paymentStatus: 'بانتظار الدفع',
      productPrice: 0,
      shippingFee: 0,
      totalPrice: 0,
      date: '2026-12-03',
      items: []
    }
  ] as unknown as Order[];

  const deliveryWithStoreExchange: UploadedSheetFile = {
    ...bostaDeliveries,
    id: 'bosta_del_2',
    rows: [
      ...bostaDeliveries.rows,
      {
        sheetName: 'Deliveries',
        rowIndex: 5,
        raw: {
          'Tracking Number': '1122334455',
          'Business Reference Number': '727703',
          Type: 'Package Delivery',
          'Old Type': '',
          'Delivery State': 'In transit',
          'COD Amount': 0,
          'Dropoff City': 'Cairo',
          'Package Description': 'صاروخ بطارية',
          'Consignee Name': 'كريم عادل',
          'Consignee Phone': '01234567890',
          'Return Attempts Count': 0
        }
      }
    ]
  };

  const files = [deliveryWithStoreExchange, cashCycles];
  const mapping = autoDetectSheetMapping(
    Array.from(new Set(files.flatMap(f => f.headers)))
  );
  const result = runTwoWayCodAudit({
    orders: storeOrders,
    settings: baseSettings,
    uploadedFiles: files,
    mapping,
    toleranceEgp: 5,
    graceDaysForInTransit: 4,
    matchWithStoreOrders: true,
    carrierPreset: 'bosta',
    nowMs: Date.parse('2026-12-04T12:00:00Z')
  });

  const row269 = result.sheetRows.find(r => r.trackingKey === '2693700792');
  assert.ok(row269, '2693700792 must exist in sheetRows');
  assert.equal(row269.isExchangeShipment, true, '2693700792 must be flagged isExchangeShipment');
  assert.equal(row269.oldType, 'EXCHANGE');

  const rowArabic = result.sheetRows.find(r => r.trackingKey === '9988776655');
  assert.ok(rowArabic?.isExchangeShipment, 'Arabic استبدال row must be flagged isExchangeShipment');

  const rowReturnReplace = result.sheetRows.find(r => r.trackingKey === '5544332211');
  assert.ok(rowReturnReplace?.isExchangeShipment, 'Return & Replace row must be flagged isExchangeShipment');

  const rowStoreExch = result.sheetRows.find(r => r.trackingKey === '1122334455');
  assert.ok(rowStoreExch?.isExchangeShipment, 'Linked store exchange order must promote row to isExchangeShipment');

  // All 4 must be present in exchangeAudits
  const exchKeys = new Set(result.exchangeAudits.map(a => a.trackingKey));
  assert.ok(exchKeys.has('2693700792'), '2693700792 must appear in exchangeAudits');
  assert.ok(exchKeys.has('9988776655'), 'Arabic استبدال must appear in exchangeAudits');
  assert.ok(exchKeys.has('5544332211'), 'Return & Replace must appear in exchangeAudits');
  assert.ok(exchKeys.has('1122334455'), 'Linked store exchange must appear in exchangeAudits');

  // Must NOT raise false 0-COD fraud or fee_anomaly 0-COD alerts for 2693700792
  assert.equal(
    result.internalFraudAlerts.some(a => a.trackingKey === '2693700792'),
    false,
    'Exchange shipment 2693700792 must not trigger false 0-COD fraud alert'
  );
  const fee269 = result.feeAnomalies.find(f => f.trackingKey === '2693700792');
  assert.equal(fee269?.isZeroCodDeliveredAnomaly || false, false, 'Exchange 2693700792 must not flag 0-COD anomaly');
}

// Test 4: Exchanged & Returned terminal state (9867519518 with COD=820, 3177818092 with COD=0)
// Must NOT appear in stuckReturns, must NOT be classified as not_collected_customer, and must be confirmed returned in exchangeAudits!
{
  const deliveriesExchangedReturned: UploadedSheetFile = {
    id: 'bosta_exch_ret',
    fileName: 'Bosta_Deliveries.xlsx',
    role: 'bosta_orders',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Deliveries'],
    headers: [
      'Tracking Number',
      'Business Reference Number',
      'Type',
      'Delivery State',
      'Current Hub',
      'COD Amount',
      'Dropoff City',
      'Package Description',
      'Consignee Name',
      'Consignee Phone',
      'Expected Return Date',
      'Return Attempts Count',
      'Latest Exception Reason',
      'Picked-up Date'
    ],
    uploadedAt: '2026-12-04T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Deliveries',
        rowIndex: 2,
        raw: {
          'Tracking Number': '9867519518',
          'Business Reference Number': '800101',
          Type: 'EXCHANGE',
          'Delivery State': 'Exchanged & Returned',
          'Current Hub': 'Kafrelsheikh Hub',
          'COD Amount': 820,
          'Dropoff City': 'Cairo',
          'Package Description': 'شنيور إكس باور برشليس 55 نيوتن 21 فولت',
          'Consignee Name': 'احمد الحنفي',
          'Consignee Phone': '01011112222',
          'Expected Return Date': '2026-06-08',
          'Return Attempts Count': 1,
          'Latest Exception Reason': 'Postponed - the customer requested postponement for another day.',
          'Picked-up Date': '2026-06-01'
        }
      },
      {
        sheetName: 'Deliveries',
        rowIndex: 3,
        raw: {
          'Tracking Number': '3177818092',
          'Business Reference Number': '800102',
          Type: 'EXCHANGE',
          'Delivery State': 'Exchanged & Returned',
          'Current Hub': 'Kafrelsheikh Hub',
          'COD Amount': 0,
          'Dropoff City': 'Giza',
          'Package Description': 'شنيور بطارية ماكس 12v بالاكسسوارات',
          'Consignee Name': 'كابتن محمد السيد يونس',
          'Consignee Phone': '01033334444',
          'Expected Return Date': '2026-06-29',
          'Return Attempts Count': 1,
          'Latest Exception Reason': '',
          'Picked-up Date': '2026-06-20'
        }
      }
    ]
  };

  const cashCyclesExchangedReturned: UploadedSheetFile = {
    id: 'cc_exch_ret',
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
      'Shipping Fees',
      'VAT',
      'Total Fees',
      'Net Value',
      'Payment Status',
      'Cash-out ID',
      'Paid at'
    ],
    uploadedAt: '2026-12-04T11:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '9867519518',
          'Order Type': 'EXCHANGE',
          'Order Status': 'Exchanged & Returned',
          'Package Size': 'Normal',
          'Dropoff City': 'Cairo',
          COD: 820,
          'Shipping Fees': 60,
          VAT: 8.4,
          'Total Fees': 68.4,
          'Net Value': 751.6,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD15JUN26',
          'Paid at': '2026-06-15'
        }
      },
      {
        sheetName: 'Sheet1',
        rowIndex: 3,
        raw: {
          'Order ID': '3177818092',
          'Order Type': 'EXCHANGE',
          'Order Status': 'Exchanged & Returned',
          'Package Size': 'Normal',
          'Dropoff City': 'Giza',
          COD: 0,
          'Shipping Fees': 60,
          VAT: 8.4,
          'Total Fees': 68.4,
          'Net Value': -68.4,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD05JUL26',
          'Paid at': '2026-07-05'
        }
      }
    ]
  };

  const files = [deliveriesExchangedReturned, cashCyclesExchangedReturned];
  const mapping = autoDetectSheetMapping(
    Array.from(new Set(files.flatMap(f => f.headers)))
  );
  const res = runTwoWayCodAudit({
    orders: [],
    settings: baseSettings,
    uploadedFiles: files,
    mapping,
    toleranceEgp: 5,
    graceDaysForInTransit: 4,
    matchWithStoreOrders: false,
    carrierPreset: 'bosta',
    nowMs: Date.parse('2026-12-04T12:00:00Z')
  });

  // 1. Neither 9867519518 nor 3177818092 should be in stuckReturns!
  assert.equal(
    res.stuckReturns.some(s => s.trackingKey === '9867519518' || s.trackingKey === '3177818092'),
    false,
    'Exchanged & Returned shipments must NOT appear in stuckReturns'
  );

  // 2. Both must be in exchangeAudits with oldItemStatusFlag === 'exchange_ok' (NOT 'old_item_unreturned')
  const exch986 = res.exchangeAudits.find(a => a.trackingKey === '9867519518');
  const exch317 = res.exchangeAudits.find(a => a.trackingKey === '3177818092');
  assert.ok(exch986, '9867519518 must appear in exchangeAudits');
  assert.ok(exch317, '3177818092 must appear in exchangeAudits');
  assert.equal(exch986.oldItemStatusFlag, 'exchange_ok', '9867519518 oldItemStatusFlag must be exchange_ok');
  assert.equal(exch317.oldItemStatusFlag, 'exchange_ok', '3177818092 oldItemStatusFlag must be exchange_ok');

  // 3. Sheet rows must be matched_ready (not not_collected_customer) and have warehouseReturnStatus === 'returned_to_merchant_confirmed'
  const row986 = res.sheetRows.find(r => r.trackingKey === '9867519518' && r.category !== 'duplicate');
  assert.ok(row986);
  assert.equal(row986.category, 'matched_ready', '9867519518 must be matched_ready (not not_collected_customer)');
  assert.equal(row986.warehouseReturnStatus, 'returned_to_merchant_confirmed');
}

// Test 5: 4008705353 (PICK_AND_CHOOSE / توصيل جزئي + خارج نطاق التغطية / Out of coverage + 0 forward attempts + Returned to origin + 98.41 EGP)
// When Bosta transitions a PICK_AND_CHOOSE shipment to Returned to origin, it overwrites Type = 'RTO' (moving PICK_AND_CHOOSE to Old Type)
// and may clear Latest Exception Reason to 'N/A' or '' in newer sheets.
{
  const earlierDeliveries4008: UploadedSheetFile = {
    id: 'bosta_4008_early',
    fileName: 'Bosta_Deliveries_July03.xlsx',
    role: 'bosta_orders',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Deliveries'],
    headers: [
      'Tracking Number',
      'Type',
      'Old Type',
      'Delivery State',
      'Consignee Name',
      'Consignee Phone',
      'Dropoff City',
      'Brand Name',
      'Forward Attempts Count',
      'Return Attempts Count',
      'Number of Attempts',
      'Latest Exception Reason'
    ],
    uploadedAt: '2026-07-03T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Deliveries',
        rowIndex: 2,
        raw: {
          'Tracking Number': '4008705353',
          Type: 'PICK_AND_CHOOSE',
          'Old Type': '',
          'Delivery State': 'Returning to origin',
          'Consignee Name': 'مصطفي احمد محمد',
          'Consignee Phone': '01037604568',
          'Dropoff City': 'Alexandria',
          'Brand Name': 'وان تولز للعدد',
          'Forward Attempts Count': 0,
          'Return Attempts Count': 0,
          'Number of Attempts': 0,
          'Latest Exception Reason': 'Out of coverage'
        }
      }
    ]
  };

  const finalDeliveries4008: UploadedSheetFile = {
    id: 'bosta_4008_final',
    fileName: 'Bosta_Deliveries_July06.xlsx',
    role: 'bosta_orders',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Deliveries'],
    headers: [
      'Tracking Number',
      'Type',
      'Old Type',
      'Delivery State',
      'Consignee Name',
      'Consignee Phone',
      'Dropoff City',
      'Brand Name',
      'Forward Attempts Count',
      'Return Attempts Count',
      'Number of Attempts',
      'Latest Exception Reason'
    ],
    uploadedAt: '2026-07-06T12:00:00.000Z',
    rows: [
      {
        sheetName: 'Deliveries',
        rowIndex: 2,
        raw: {
          'Tracking Number': '4008705353',
          Type: 'RTO',
          'Old Type': 'PICK_AND_CHOOSE',
          'Delivery State': 'Returned to origin',
          'Consignee Name': 'مصطفي احمد محمد',
          'Consignee Phone': '01037604568',
          'Dropoff City': 'Alexandria',
          'Brand Name': 'وان تولز للعدد',
          'Forward Attempts Count': 0,
          'Return Attempts Count': 1,
          'Number of Attempts': 1,
          'Latest Exception Reason': 'N/A'
        }
      }
    ]
  };

  const cashCycles4008: UploadedSheetFile = {
    id: 'cc_4008',
    fileName: 'Cash_Cycles_MONCOD06JUL26.xlsx',
    role: 'cash_cycles',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Sheet1'],
    headers: [
      'Order ID',
      'Order Type',
      'Order Status',
      'Dropoff City',
      'COD',
      'Shipping Fees',
      'VAT',
      'Total Fees',
      'Net Value',
      'Payment Status',
      'Cash-out ID',
      'Paid at'
    ],
    uploadedAt: '2026-07-07T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '4008705353',
          'Order Type': 'RTO',
          'Order Status': 'Returned to origin',
          'Dropoff City': 'Alexandria',
          COD: 0,
          'Shipping Fees': 86.32,
          VAT: 12.09,
          'Total Fees': 98.41,
          'Net Value': -98.41,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD06JUL26',
          'Paid at': '2026-07-06'
        }
      }
    ]
  };

  const files = [earlierDeliveries4008, finalDeliveries4008, cashCycles4008];
  const mapping = autoDetectSheetMapping(
    Array.from(new Set(files.flatMap(f => f.headers)))
  );
  const res = runTwoWayCodAudit({
    orders: [],
    settings: baseSettings,
    uploadedFiles: files,
    mapping,
    toleranceEgp: 5,
    graceDaysForInTransit: 4,
    matchWithStoreOrders: false,
    carrierPreset: 'bosta',
    nowMs: Date.parse('2026-07-10T12:00:00Z')
  });

  const zero4008 = res.zeroAttemptReturns.find(z => z.trackingKey === '4008705353');
  assert.ok(zero4008, '4008705353 must appear in zeroAttemptReturns');
  assert.equal(zero4008.isPickAndChoose, true, '4008705353 must be identified as PICK_AND_CHOOSE (توصيل جزئي)');
  assert.equal(zero4008.isOutOfCoverage, true, '4008705353 must be identified as Out of coverage (خارج نطاق التغطية)');
  assert.ok(
    zero4008.reasonSummary.includes('توصيل جزئي') && zero4008.reasonSummary.includes('خارج نطاق التغطية'),
    `4008705353 reasonSummary must include توصيل جزئي and خارج نطاق التغطية, got: ${zero4008.reasonSummary}`
  );

  const exch4008 = res.exchangeAudits.find(a => a.trackingKey === '4008705353');
  assert.ok(exch4008, '4008705353 must also appear in exchangeAudits as a PICK_AND_CHOOSE shipment');
  assert.equal(exch4008.isPickAndChoose, true);
  assert.ok(
    exch4008.reasonSummary.includes('توصيل جزئي') && exch4008.reasonSummary.includes('خارج نطاق التغطية'),
    `4008705353 exchangeAudits reasonSummary must include توصيل جزئي and خارج نطاق التغطية, got: ${exch4008.reasonSummary}`
  );
}

console.log('ALL EXCHANGE DETECTION TESTS PASSED');
