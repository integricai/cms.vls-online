import assert from 'node:assert/strict';
import { readWorkbookPurchase } from './workbookPurchase';

function run(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('workbook purchase identity');

run('accepts an interactive workbook title and path', () => {
  assert.deepEqual(readWorkbookPurchase({
    productKind: 'interactive_workbook',
    productTitle: '  ACCA TX Interactive Workbook  ',
    productPath: '/workbooks/acca-tx',
  }), {
    kind: 'interactive_workbook',
    title: 'ACCA TX Interactive Workbook',
    path: '/workbooks/acca-tx',
  });
});

run('accepts a bundle', () => {
  const purchase = readWorkbookPurchase({
    productKind: 'interactive_workbook',
    productTitle: 'ACCA TX and FM Interactive Workbooks',
    productPath: '/workbooks/bundle',
  });
  assert.equal(purchase?.title, 'ACCA TX and FM Interactive Workbooks');
  assert.equal(purchase?.path, '/workbooks/bundle');
});

run('ignores a notes course, a PDF title, and a download title', () => {
  assert.equal(readWorkbookPurchase({
    productKind: 'interactive_workbook',
    productTitle: 'ACCA TX Study Notes',
    productPath: '/workbooks/acca-tx',
  }), null);
  assert.equal(readWorkbookPurchase({
    productKind: 'interactive_workbook',
    productTitle: 'ACCA TX Interactive Workbook PDF',
    productPath: '/workbooks/acca-tx',
  }), null);
  assert.equal(readWorkbookPurchase({
    productKind: 'interactive_workbook',
    productTitle: 'Download your ACCA TX Interactive Workbook',
    productPath: '/workbooks/acca-tx',
  }), null);
  assert.equal(readWorkbookPurchase({ productTitle: 'ACCA TX Interactive Workbook' }), null);
  assert.equal(readWorkbookPurchase({
    productKind: 'interactive_workbook',
    productTitle: 'ACCA TX Interactive Workbook',
    productPath: '/courses/acca-tx-notes',
  }), null);
});

console.log('workbook purchase tests passed');
