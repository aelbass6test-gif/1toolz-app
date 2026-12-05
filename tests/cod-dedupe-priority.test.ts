import assert from 'node:assert/strict';
import {
  autoDetectSheetMapping,
  runTwoWayCodAudit,
  UploadedSheetFile
} from '../utils/codReconciliation';
import { Order, Settings } from '../types';

const baseSettings = {
  codExpectedPayoutGraceDays: 5,
  codReconciliationBatches: [],
  products: []
} as unknown as Settings;

const makeTxFile = (): UploadedSheetFile => ({
  id: 'tx_1',
  fileName: 'Transactions.csv',
  role: 'transactions',
  carrierName: 'بوسطة',
  presetId: 'bosta',
  sheetNames: ['Sheet1'],
  headers: ['Transactions ID', 'Date', 'Category', 'Amount', 'Balance', 'Cashout ID', 'Cashout Amount'],
  uploadedAt: '2026-12-03T10:00:00.000Z',
  rows: [
    {
      sheetName: 'Sheet1',
      rowIndex: 2,
      raw: {
        'Transactions ID': 'TX_CASHOUT_1',
        Date: '2026-11-23',
        Category: 'Cash Out',
        Amount: -3000,
        Balance: 0,
        'Cashout ID': 'MONCOD23NOV26',
        'Cashout Amount': 3000
      }
    }
  ]
});

// Test 1: Older Cash Cycles has Order A (Not Paid) + Order B (Paid), newer file updates Order A -> Paid MONCOD23NOV26 and adds Order C
{
  const oldCycles: UploadedSheetFile = {
    id: 'cc_old',
    fileName: 'Cash_Cycles_Old.csv',
    role: 'cash_cycles',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Sheet1'],
    headers: ['Order ID', 'Brand Name', 'Order Status', 'COD', 'Total Fees', 'Net Value', 'Payment Status', 'Cash-out ID', 'Paid at'],
    uploadedAt: '2026-11-20T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '6553714103',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 1600,
          'Total Fees': 100,
          'Net Value': 1500,
          'Payment Status': 'Not Paid',
          'Cash-out ID': '',
          'Paid at': ''
        }
      },
      {
        sheetName: 'Sheet1',
        rowIndex: 3,
        raw: {
          'Order ID': '9999999999',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 500,
          'Total Fees': 50,
          'Net Value': 450,
          'Payment Status': 'Not Paid',
          'Cash-out ID': '',
          'Paid at': ''
        }
      }
    ]
  };

  const newCycles: UploadedSheetFile = {
    id: 'cc_new',
    fileName: 'Cash_Cycles_New.csv',
    role: 'cash_cycles',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Sheet1'],
    headers: ['Order ID', 'Brand Name', 'Order Status', 'COD', 'Total Fees', 'Net Value', 'Payment Status', 'Cash-out ID', 'Paid at'],
    uploadedAt: '2026-11-25T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '6553714103',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 1600,
          'Total Fees': 100,
          'Net Value': 1500,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD23NOV26',
          'Paid at': '2026-11-23'
        }
      },
      {
        sheetName: 'Sheet1',
        rowIndex: 3,
        raw: {
          'Order ID': '6908031681',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 1600,
          'Total Fees': 100,
          'Net Value': 1500,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD23NOV26',
          'Paid at': '2026-11-23'
        }
      }
    ]
  };

  const mapping = autoDetectSheetMapping(newCycles.headers);
  const res = runTwoWayCodAudit({
    orders: [],
    settings: baseSettings,
    uploadedFiles: [oldCycles, newCycles, makeTxFile()],
    mapping,
    toleranceEgp: 2,
    graceDaysForInTransit: 5,
    matchWithStoreOrders: false
  });

  const audit = res.cashoutForensicSummary.cashoutAudits.find(a => a.cashoutId === 'MONCOD23NOV26');
  assert.ok(audit, 'MONCOD23NOV26 cashout audit should exist');
  assert.equal(audit.linkedOrderCount, 2, 'Updated Order A + new Order C must both link to MONCOD23NOV26');
  assert.equal(audit.linkedNetTotal, 3000);
  assert.equal(audit.verdict, 'verified_exact');
  assert.deepEqual(audit.linkedBrandNames, ['دكتور الصنعة للعدد']);

  // Order B (9999999999) from older file is still preserved as untransferred!
  assert.equal(res.collectedUntransferred.length, 1);
  assert.equal(res.collectedUntransferred[0].trackingKey, '9999999999');

  // Stale old row for 6553714103 should be in duplicates as superseded, NOT blocking new row
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.duplicates[0].trackingKey, '6553714103');
  assert.equal(res.duplicates[0].moneyStatusLabel, 'نسخة أقدم مستبدلة');
}

// Test 2: Paid + Cash-out ID wins even if the Not Paid file has a newer uploadedAt timestamp
{
  const paidOlderUpload: UploadedSheetFile = {
    id: 'cc_paid',
    fileName: 'Cash_Cycles_Paid.csv',
    role: 'cash_cycles',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Sheet1'],
    headers: ['Order ID', 'Brand Name', 'Order Status', 'COD', 'Total Fees', 'Net Value', 'Payment Status', 'Cash-out ID', 'Paid at'],
    uploadedAt: '2026-11-24T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '6553714103',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 3100,
          'Total Fees': 100,
          'Net Value': 3000,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD23NOV26',
          'Paid at': '2026-11-23'
        }
      }
    ]
  };
  const staleLaterUpload: UploadedSheetFile = {
    ...paidOlderUpload,
    id: 'cc_stale',
    fileName: 'Cash_Cycles_Stale.csv',
    uploadedAt: '2026-12-01T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '6553714103',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 3100,
          'Total Fees': 100,
          'Net Value': 3000,
          'Payment Status': 'Not Paid',
          'Cash-out ID': '',
          'Paid at': ''
        }
      }
    ]
  };

  const mapping = autoDetectSheetMapping(paidOlderUpload.headers);
  const res = runTwoWayCodAudit({
    orders: [],
    settings: baseSettings,
    uploadedFiles: [staleLaterUpload, paidOlderUpload, makeTxFile()],
    mapping,
    toleranceEgp: 2,
    graceDaysForInTransit: 5,
    matchWithStoreOrders: false
  });
  const audit = res.cashoutForensicSummary.cashoutAudits.find(a => a.cashoutId === 'MONCOD23NOV26');
  assert.ok(audit);
  assert.equal(audit.linkedOrderCount, 1, 'Paid + Cash-out ID row must beat stale Not Paid snapshot');
  assert.equal(audit.verdict, 'verified_exact');
}

// Test 3: Two distinct tracking numbers sharing the same store order phone/ID do not collide into duplicate
{
  const storeOrder = {
    id: 'ord_1',
    orderNumber: 'ORD-100',
    customerName: 'عميل مكرر',
    customerPhone: '01012345678',
    status: 'تم التوصيل',
    totalAmount: 1600,
    totalPrice: 1600,
    shippingFees: 100,
    codAmount: 1600
  } as unknown as Order;

  const multiPkgCycles: UploadedSheetFile = {
    id: 'cc_two_waybills',
    fileName: 'Cash_Cycles_MultiPkg.csv',
    role: 'cash_cycles',
    carrierName: 'بوسطة',
    presetId: 'bosta',
    sheetNames: ['Sheet1'],
    headers: ['Order ID', 'Consignee Phone', 'Brand Name', 'Order Status', 'COD', 'Total Fees', 'Net Value', 'Payment Status', 'Cash-out ID', 'Paid at'],
    uploadedAt: '2026-12-01T10:00:00.000Z',
    rows: [
      {
        sheetName: 'Sheet1',
        rowIndex: 2,
        raw: {
          'Order ID': '1111111111',
          'Consignee Phone': '01012345678',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 1600,
          'Total Fees': 100,
          'Net Value': 1500,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD23NOV26',
          'Paid at': '2026-11-23'
        }
      },
      {
        sheetName: 'Sheet1',
        rowIndex: 3,
        raw: {
          'Order ID': '2222222222',
          'Consignee Phone': '01012345678',
          'Brand Name': 'دكتور الصنعة للعدد',
          'Order Status': 'Delivered',
          COD: 1600,
          'Total Fees': 100,
          'Net Value': 1500,
          'Payment Status': 'Paid',
          'Cash-out ID': 'MONCOD23NOV26',
          'Paid at': '2026-11-23'
        }
      }
    ]
  };

  const mapping = autoDetectSheetMapping(multiPkgCycles.headers);
  const res = runTwoWayCodAudit({
    orders: [storeOrder],
    settings: baseSettings,
    uploadedFiles: [multiPkgCycles, makeTxFile()],
    mapping,
    toleranceEgp: 2,
    graceDaysForInTransit: 5,
    matchWithStoreOrders: true
  });
  const audit = res.cashoutForensicSummary.cashoutAudits.find(a => a.cashoutId === 'MONCOD23NOV26');
  assert.ok(audit);
  assert.equal(audit.linkedOrderCount, 2, 'Two distinct waybills sharing one order phone must both count');
  assert.equal(audit.linkedNetTotal, 3000);
}

console.log('ALL COD DEDUPE & PRIORITY TESTS PASSED');
