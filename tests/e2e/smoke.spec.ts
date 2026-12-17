/**
 * Sixteen everyday jobs, done the way a person does them, in a real browser on a
 * real build, against a throwaway copy of the database (INF-05). The numbers
 * are checked by the posting suites; here the question is "does it still work".
 *
 * In order on purpose: the receipt settles the invoice made before it, and the
 * health check at the end proves the whole run left the books straight.
 */
import type { Page } from '@playwright/test';
import { totp } from '../integration/_totp';
import { expect, signIn, test } from './fixtures';

const PRODUCT = 'Wireless';   // Wireless Keyboard & Mouse
const main = (page: Page) => page.getByRole('main');

/** Pick an option in one of the app's search-and-pick fields. `name` is part of
 *  the option: a full product name typed out counts as a barcode scan. */
async function pick(page: Page, field: ReturnType<Page['locator']>, name: string) {
  await field.click();
  await page.keyboard.type(name);
  await page.getByRole('listitem').filter({ hasText: name }).last().click();
}

async function stockOf(page: Page, name: string): Promise<number> {
  await page.goto('/products');
  await page.getByRole('searchbox').fill(name);
  const cell = main(page).getByRole('row').filter({ hasText: name }).getByRole('button').last();
  return Number((await cell.innerText()).replace(/,/g, ''));
}

/** Saving confirms and returns to the list, newest first. Gives its first row. */
async function saveAndFindRow(page: Page, list: RegExp) {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(list);
  const row = main(page).getByRole('table').getByRole('row').nth(1);
  await expect(row).toBeVisible();
  return row;
}

test('1. signing in: a wrong password is refused, the right one opens the dashboard', async ({ page }) => {
  await page.goto('/sales/invoices');
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, 'not-the-password');
  await expect(page.getByText(/invalid|incorrect|wrong/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page);
  await expect(page, 'back to the page first asked for').toHaveURL(/\/sales\/invoices$/);
  await page.goto('/dashboard');
  await expect(main(page).getByRole('link', { name: /Inventory value AED [\d,]+\.\d\d/ })).toBeVisible();
});

test('2. a new customer is saved and can be found', async ({ app }) => {
  const name = `Smoke Test Customer ${Date.now()}`;
  await app.goto('/contacts/customers');
  await app.getByRole('button', { name: 'Add Customer' }).click();
  await app.getByRole('textbox', { name: /Name \(English\)/ }).fill(name);
  await app.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(app.getByRole('dialog')).toBeHidden();
  await app.getByRole('searchbox').fill(name);
  await expect(main(app).getByRole('button', { name, exact: true })).toBeVisible();
});

test('3. a supplier bill is confirmed and adds stock', async ({ app }) => {
  const before = await stockOf(app, PRODUCT);
  await app.goto('/purchasing/bills/new');
  await pick(app, app.getByPlaceholder('Select supplier…'), 'TechSource');
  await pick(app, app.getByRole('button', { name: /Select product/ }), PRODUCT);
  await app.getByRole('spinbutton').nth(0).fill('4');
  await app.getByRole('spinbutton').nth(1).fill('50');
  await main(app).getByRole('table').getByRole('combobox').last().selectOption({ label: 'Main Warehouse' });
  await expect(main(app).getByText('AED 210.00').first()).toBeVisible();
  const row = await saveAndFindRow(app, /\/purchasing\/bills$/);
  await expect(row).toContainText('TechSource Distribution');
  await expect(row).toContainText('210.00');
  expect(await stockOf(app, PRODUCT)).toBe(before + 4);
});

let invoice = '';
test('4. a sales invoice is confirmed and takes stock', async ({ app }) => {
  const before = await stockOf(app, PRODUCT);
  await app.goto('/sales/invoices/new');
  await pick(app, app.getByPlaceholder('Select customer…'), 'Harbor');
  await pick(app, app.getByRole('button', { name: 'Select salesperson' }), 'Sara');
  await pick(app, app.getByPlaceholder('Select product'), PRODUCT);
  await app.getByRole('spinbutton').nth(0).fill('2');
  await app.getByRole('spinbutton').nth(1).fill('100');
  await expect(main(app).getByText('AED 210.00').first()).toBeVisible();
  const row = await saveAndFindRow(app, /\/sales\/invoices$/);
  await expect(row).toContainText('Harbor View Cafe');
  await expect(row).toContainText('Unpaid');
  invoice = /INV-\d+/.exec(await row.innerText())![0];
  expect(await stockOf(app, PRODUCT)).toBe(before - 2);
});

test('5. the customer pays that invoice', async ({ app }) => {
  await app.goto('/sales/payments/new');
  await pick(app, app.getByPlaceholder('Select customer…'), 'Harbor');
  await app.getByLabel(/^Amount/).fill('210');
  await app.getByLabel(/Bank \/ Cash Account/).selectOption({ label: 'Petty Cash · Cash' });
  // The money goes to the oldest invoice by default, however fast it is typed.
  const apply = (inv: string) => main(app).getByRole('row').filter({ hasText: inv }).getByRole('spinbutton').first();
  await expect(apply('INV-1008')).toHaveValue('210.00');
  await apply('INV-1008').fill('0');
  await apply(invoice).fill('210');
  await saveAndFindRow(app, /\/sales\/payments$/);
  await expect(main(app).getByRole('row').filter({ hasText: 'AED 210.00' }).filter({ hasText: 'Fully applied' }).first()).toBeVisible();
  await app.goto('/sales/invoices');
  await expect(main(app).getByRole('row').filter({ hasText: invoice })).toContainText(/Paid/);
});

test('6. a manual journal posts, and a receivable line without a customer is refused', async ({ app }) => {
  await app.goto('/accounting/journal-entries/new');
  const line = (n: number) => main(app).getByRole('table').getByRole('row').nth(n);
  const description = `Smoke test journal ${Date.now()}`;
  await app.getByPlaceholder('Description').first().fill(description);
  await pick(app, line(1).getByRole('button').first(), '1200');
  await line(1).getByRole('spinbutton').first().fill('25');
  await pick(app, line(2).getByRole('button').first(), '1100');
  await line(2).getByRole('spinbutton').last().fill('25');
  await app.getByRole('button', { name: 'Post journal entry' }).click();
  await expect(app.getByText(/Choose a customer or supplier for every line/)).toBeVisible();

  await pick(app, line(1).getByRole('button').first(), '6600');
  await app.getByRole('button', { name: 'Post journal entry' }).click();
  await expect(app).not.toHaveURL(/\/new$/);
  await app.goto('/accounting/journal-entries');
  await expect(main(app).getByRole('row').filter({ hasText: description })).toBeVisible();
});

test('7. the trial balance balances', async ({ app }) => {
  await app.goto('/reports/trial-balance');
  await expect(main(app).getByText('Balanced', { exact: true })).toBeVisible();
  await expect(main(app).getByRole('row', { name: /^1300 Inventory/ })).toBeVisible();
});

test('8. receivables ageing and the VAT return agree with the books', async ({ app }) => {
  await app.goto('/reports/ar-aging');
  await expect(main(app).getByRole('link', { name: 'Greenleaf Clinic' })).toBeVisible();
  await app.goto('/accounting/tax-return');
  await expect(main(app).getByText('Matched', { exact: true })).toBeVisible();
});

test('9. in Arabic the app reads right to left, with no untranslated labels', async ({ app }) => {
  await app.getByRole('button', { name: 'User menu' }).click();
  await app.getByRole('button', { name: 'Toggle language' }).click();
  await expect(app.locator('html')).toHaveAttribute('dir', 'rtl');
  for (const path of ['/dashboard', '/sales/invoices', '/reports/trial-balance']) {
    await app.goto(path);
    await expect(app.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(main(app).getByRole('heading', { level: 1 })).toBeVisible();
    // A missing translation shows its key, e.g. "invoice.list.title".
    expect(await main(app).innerText()).not.toMatch(/(^|\s)[a-z]+(_[a-z]+)*\.[a-z_]+(\.[a-z_]+)*(\s|$)/);
  }
});

test('10. a sales order is confirmed, partly delivered and invoiced', async ({ app }) => {
  const before = await stockOf(app, PRODUCT);
  await app.goto('/sales/orders/new');
  await pick(app, app.getByPlaceholder('Select customer…'), 'Harbor');
  await pick(app, app.getByRole('button', { name: 'Select salesperson' }), 'Sara');
  await pick(app, main(app).getByRole('table').getByRole('button').first(), PRODUCT);
  await app.getByLabel('Qty').fill('3');
  await app.getByLabel('Unit price').fill('100');
  await app.getByRole('button', { name: 'Save and confirm' }).click();
  const progress = main(app).getByRole('table').first().getByRole('row').filter({ hasText: PRODUCT }).getByRole('cell');
  await expect(progress).toHaveText([/Wireless/, '3', '0', '0', '3']);
  const order = app.url();

  await app.getByRole('button', { name: 'Deliver', exact: true }).click();
  await expect(app.getByTestId('delivery-qty')).toHaveValue('3');
  await app.getByTestId('delivery-qty').fill('4');
  await app.getByRole('button', { name: 'Mark as delivered' }).click();
  await expect(app.getByRole('alert')).toContainText('more than is still to deliver');
  await app.getByTestId('delivery-qty').fill('1');
  await app.getByRole('button', { name: 'Mark as delivered' }).click();
  await expect(app.getByTestId('delivery-view')).toContainText(/DLV-\d+/);
  expect(await stockOf(app, PRODUCT), 'stock waits for the invoice').toBe(before);

  await app.goto(order);
  await expect(progress).toHaveText([/Wireless/, '3', '1', '0', '3']);
  await app.getByRole('button', { name: 'Make invoice' }).click();
  await expect(app).toHaveURL(/\/sales\/invoices\/new$/);
  await expect(main(app).getByText('AED 315.00').first()).toBeVisible();
  await saveAndFindRow(app, /\/sales\/invoices$/);
  expect(await stockOf(app, PRODUCT)).toBe(before - 3);
  await app.goto(order);
  await expect(progress).toHaveText([/Wireless/, '3', '1', '3', '0']);
});

test('11. a confirmed bill is voided and its stock goes back', async ({ app }) => {
  const before = await stockOf(app, PRODUCT);
  await app.goto('/purchasing/bills');
  await main(app).getByRole('table').getByRole('row').nth(1).click();
  await app.getByTestId('void-open').click();
  await app.getByTestId('void-reason').fill('Entered twice');
  await app.getByTestId('void-go').click();
  await expect(app.getByTestId('voided-note')).toContainText('Entered twice');
  expect(await stockOf(app, PRODUCT)).toBe(before - 4);
});

test('12. leaving a half-written credit note asks first', async ({ app }) => {
  await app.goto('/sales/credit-notes/new');
  await app.getByLabel('Notes').first().fill('Half written');
  const answers = ['dismiss', 'accept'] as const;
  let asked = 0;
  app.on('dialog', (d) => void d[answers[asked++]!]());
  await app.getByRole('link', { name: 'Dashboard' }).click();
  await expect.poll(() => asked).toBe(1);
  await expect(app).toHaveURL(/credit-notes\/new$/);
  await app.getByRole('link', { name: 'Dashboard' }).click();
  await expect(app).toHaveURL(/\/dashboard/);
});

test('13. an invoice opens an email with everything filled in', async ({ app }) => {
  await app.goto('/sales/invoices');
  await main(app).getByRole('row').filter({ hasText: invoice }).click();
  await app.getByTestId('email-open').click();
  await app.getByTestId('email-to').fill('buyer@example.com');
  const href = decodeURIComponent((await app.getByTestId('email-go').getAttribute('href'))!);
  expect(href).toMatch(/^mailto:buyer@example\.com\?subject=Invoice INV-/);
  expect(href).toContain(invoice);
  expect(href).toContain('AED 210.00');
  expect(href).not.toContain('{{');
});

test('14. a bank statement file ticks what matches and lists what is missing', async ({ app }) => {
  await app.goto('/banking/reconciliation');
  await pick(app, app.getByRole('button', { name: 'Select account' }), 'Business Current');
  const entry = main(app).getByRole('table').first().getByRole('row').nth(1).getByRole('cell');
  const [date, money_in, money_out] = [await entry.nth(1).innerText(), await entry.nth(5).innerText(), await entry.nth(6).innerText()];
  const amount = (x: string) => (/\d/.test(x) ? x.replace(/,/g, '') : '');
  const balance = Number(amount(money_in) || 0) - Number(amount(money_out) || 0);
  await app.getByTestId('statement-file').setInputFiles({
    name: 'statement.csv', mimeType: 'text/csv',
    buffer: Buffer.from(`Demo Bank,,,,\nTransaction Date,Description,Debit,Credit,Balance\n${date},From the books,${amount(money_out)},${amount(money_in)},${balance.toFixed(2)}\n${date},Bank charge,12.34,,${(balance - 12.34).toFixed(2)}\n`),
  });
  await expect(app.getByTestId('statement-matched')).toContainText('1');
  await expect(app.getByTestId('statement-missing')).toContainText('1');
  await app.getByTestId('statement-tick').click();
  await expect(main(app).getByText('-12.34').first()).toBeVisible();
  const popup = app.waitForEvent('popup');
  await app.getByRole('link', { name: 'Add expense' }).click();
  const expense = await popup;
  await expect(expense.getByRole('spinbutton').first()).toHaveValue('12.34');
});

test('15. after all of that, every health check passes', async ({ app }) => {
  await app.goto('/settings/system-health');
  await app.getByRole('button', { name: 'Run health check' }).click();
  await expect(main(app).getByRole('cell', { name: 'Pass' }).first()).toBeVisible();
  expect(await main(app).getByRole('cell', { name: 'Pass' }).count()).toBeGreaterThanOrEqual(9);
  await expect(main(app).getByRole('cell', { name: 'Fail' })).toHaveCount(0);
});

test('16. two-step sign-in: on, asked for at the next sign-in, and off again', async ({ app }) => {
  test.setTimeout(120_000);
  await app.goto('/settings/security');
  await expect(app.getByTestId('two-step-state')).toHaveText('Two-step sign-in is off.');
  await app.getByRole('button', { name: 'Turn on' }).click();
  const secret = await app.getByTestId('authenticator-secret').innerText();
  const form = app.locator('form').filter({ has: app.getByTestId('authenticator-secret') });
  await form.locator('input[name=code]').fill('000000');
  await form.getByRole('button', { name: 'Turn on' }).click();
  await expect(form.getByRole('alert')).toContainText('not right');
  await form.locator('input[name=code]').fill(totp(secret));
  await form.getByRole('button', { name: 'Turn on' }).click();
  await expect(app.getByTestId('two-step-state')).toHaveText('Two-step sign-in is on.');

  // A new visitor with the right password: no screen opens without the code.
  await app.evaluate(() => localStorage.clear());
  await app.goto('/sales/invoices');
  await signIn(app);
  await expect(app.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await app.reload();
  await expect(app.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  // The same code is refused twice, so wait for the next one if need be.
  await expect(async () => {
    await app.locator('input[name=code]').fill(totp(secret));
    await app.getByRole('button', { name: 'Continue' }).click();
    await expect(app.getByRole('navigation', { name: 'Main menu' })).toBeVisible({ timeout: 12_000 });
  }).toPass({ timeout: 50_000 });

  await app.goto('/settings/security');
  await app.getByRole('button', { name: /^Remove / }).click();
  await app.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(app.getByTestId('two-step-state')).toHaveText('Two-step sign-in is off.');
});
