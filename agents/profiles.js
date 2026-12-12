'use strict';
// Target-system profiles for Super Bot's doer roles. A profile fits the built-in tasks to one system's screens and data model:
// where things are in its menus, setup tasks that first create the test data the tasks need, task data that suits the system,
// and tasks that do not apply because the system has no such feature (reported as "not applicable", never as a failure).
// The checks never change: the correct answer is always worked out by the same fixed rules in doer.js.
// A profile is picked automatically from the test system's address and page title, or by name (env.profile).

// ----- ERPGo (WorkDo), the React and Inertia version: menus read from the vendor demo in December 2026 -----
const ERPGO_GENERAL = 'ERPGo is a single-page app. The left menu has groups that open when clicked: Sales Invoice (Sales Invoice, Sales Invoice Returns), Purchase, Product & Service (Items, System Setup with tabs Category, Taxes and Units), Accounting (Customers, Vendors, Revenue, Expense, Customer Payments, Vendor Payments, Debit Notes, Credit Notes, Reports, Chart Of Accounts), Double Entry (Ledger Summary, Trial Balance, Balance Sheets, Profit & Loss, Reports). '
  + 'Many buttons are icons: the plus icon creates, the eye icon opens a document, the square pen icon edits, the trash icon deletes; buttons in a list say which row they belong to. Dropdowns open when clicked and have a search box. Dates are date buttons that open a calendar. '
  + 'A new sales invoice is saved as a Draft; it counts in the books only after "Post Invoice" on its page. You may open any address under {base} directly with "goto".';

const invoiceSteps = 'Sales Invoice > Sales Invoice ({base}/sales-invoices), plus icon. Choose "Service Wise" (services have no quantity and no warehouse). Pick the Customer. Invoice Date stays today; for Due Date open the calendar and pick a day about 30 days ahead. '
  + 'For each line: choose the item in the Product dropdown, then type the Unit Price; use "Add another item" for the next row. Leave Discount at 0. Press "Create Invoice". Then open the saved invoice (it may open by itself; otherwise the eye icon in its row of the list) and press "Post Invoice". Do not send or e-mail it.';

const ERPGO = {
  id: 'erpgo', name: 'ERPGo',
  detect: d => /erpgo/i.test([d.url, d.title, d.base].join(' ')),
  general: ERPGO_GENERAL,
  // Test data the tasks need. Each setup task first checks what exists, so a second run creates nothing twice.
  setup: [
    { id: 'setup-taxes', name: 'Create the test taxes (15%, zero rated, exempt)', maxSteps: 40,
      goal: 'Open Product & Service > System Setup, tab Taxes ({base}/product-service/taxes). Make sure these three taxes exist; create any that are missing with the plus icon (dialog: Tax Name, Rate (%), then Create): "Spotfix VAT 15%" with rate 15, "Spotfix Zero Rated" with rate 0, "Spotfix Exempt" with rate 0. Do not change or delete any other tax. When all three are listed, finish with done and result {"created": "the taxes you created, or none"}.' },
    { id: 'setup-item-standard', name: 'Create the test item taxed at 15%', maxSteps: 45,
      goal: 'Open Product & Service > Items ({base}/product-service/items). If an item named "Spotfix Standard Service" already exists, finish with done. Otherwise create it with the plus icon. The form has steps: on Basic Details set Item Type to "Service", Name "Spotfix Standard Service", SKU "SPOTFIX-STD", any Category, and Tax "Spotfix VAT 15%"; on Pricing & Units set the sale price to 1000 (purchase price 0 if asked) and any unit if one is required; skip Media Gallery and Warehouse Stock; then save it. Do not change any other item. Finish with done and result {"created": true or false}.' },
    { id: 'setup-item-zero', name: 'Create the zero-rated test item', maxSteps: 45,
      goal: 'Open Product & Service > Items ({base}/product-service/items). If an item named "Spotfix Zero Rated Service" already exists, finish with done. Otherwise create it with the plus icon: Item Type "Service", Name "Spotfix Zero Rated Service", SKU "SPOTFIX-ZERO", any Category, Tax "Spotfix Zero Rated"; sale price 2000 (purchase price 0 if asked), any unit if required; skip Media Gallery and Warehouse Stock; save. Finish with done and result {"created": true or false}.' },
    { id: 'setup-item-exempt', name: 'Create the exempt test item', maxSteps: 45,
      goal: 'Open Product & Service > Items ({base}/product-service/items). If an item named "Spotfix Exempt Service" already exists, finish with done. Otherwise create it with the plus icon: Item Type "Service", Name "Spotfix Exempt Service", SKU "SPOTFIX-EXEMPT", any Category, Tax "Spotfix Exempt"; sale price 500 (purchase price 0 if asked), any unit if required; skip Media Gallery and Warehouse Stock; save. Finish with done and result {"created": true or false}.' },
  ],
  // Prepare The Books: where each kind of document and report is in ERPGo. Customers and vendors are linked to user accounts in
  // ERPGo, so the books use the demo's existing customer and a vendor from the list rather than creating new ones.
  books: {
    customers: ['ABC Corporation'], vendors: ['Spotfix Test Supplier'],
    items: { S: 'Spotfix Standard Service', Z: 'Spotfix Zero Rated Service', E: 'Spotfix Exempt Service' }, purchaseItem: 'Spotfix Standard Service',
    journals: false, journalsNote: 'ERPGo has no screen for manual journal entries (it posts journals only from documents), so month-end accruals, prepaid costs and depreciation cannot be booked.',
    shared: /demo\.workdo\.io/,
    docs: {
      // The items carry the tax (15%, zero rated, exempt). Another item would carry another tax and make the VAT check meaningless.
      sale: { maxSteps: 60, hint: invoiceSteps + ' Use exactly the items named in the lines (Spotfix Standard Service for S, Spotfix Zero Rated Service for Z, Spotfix Exempt Service for E). If one is not in the Product list, do not use another item: fail with the reason that the item is missing.' },
      receipt: { maxSteps: 55, hint: 'Accounting > Customer Payments ({base}/account/customer-payments), plus icon. Choose the customer, today\'s date and any bank account, and allocate the amount to the invoice. Save. If the payment is saved as Pending and there is an action to clear or approve it, do that. Then open the invoice (Sales Invoice list, eye icon in its row) and read the amount paid (if the invoice does not show it, the amount allocated on the payment) and the balance due.' },
      credit: { maxSteps: 55, hint: 'Credit notes are under Accounting > Credit Notes ({base}/account/credit-notes); returns of a sales invoice are under Sales Invoice > Sales Invoice Returns ({base}/sales-returns). Use whichever lets you credit the invoice.' },
      bill: { maxSteps: 60, hint: 'Purchase bills are under the Purchase menu: create a new one with the plus icon. If vendor "Spotfix Test Supplier" is not in the vendor list, use the first vendor in the list and say which one in note. Choose the item "Spotfix Standard Service" for each line and type the price given; if that item is not in the list, do not use another item: fail with the reason that the item is missing. Save it; like sales invoices, a draft counts in the books only after it is posted, so post or approve it on its page.' },
      payout: { maxSteps: 55, hint: 'Accounting > Vendor Payments, plus icon. Choose the vendor of the bill, today\'s date and any bank account, and allocate the amount to the bill. Save, and clear or approve it if it is pending. Then open the bill and read the amount paid and the balance due.' },
      debit: { maxSteps: 55, hint: 'Debit notes are under Accounting > Debit Notes; purchase returns are under the Purchase menu. Use whichever lets you debit the bill.' },
      expense: { maxSteps: 45, hint: 'Accounting > Expense, plus icon: amount, today\'s date, any bank account and an expense category. Save.' },
      income: { maxSteps: 45, hint: 'Accounting > Revenue, plus icon: amount, today\'s date, any bank account and a category such as other income. Save.' },
    },
    reports: {
      pl: 'Double Entry > Profit & Loss ({base}/double-entry/profit-loss): Total Revenue (the income), Total Expenses and Net Profit are at the top.',
      tb: 'Double Entry > Trial Balance ({base}/double-entry/trial-balance); press Generate if the figures are not shown. Accounts Receivable, Accounts Payable, the tax accounts and the bank and cash accounts are rows of the table; use "more" to read all of it.',
      vat: 'Accounting > Reports ({base}/account/reports), tab Tax Summary.',
      aging: 'Accounting > Reports ({base}/account/reports): tab Invoice Aging (Total row, Total column) for receivables, tab Bill Aging for payables.',
      cash: 'Double Entry > Reports ({base}/double-entry/reports), tab Cash Flow; press Generate if needed.',
      bs: 'Double Entry > Balance Sheet ({base}/double-entry/balance-sheet); press Generate if the figures are not shown. Total assets, total liabilities and total equity are in the report; equity includes the current year profit.',
      dash: 'The dashboard is the first page after signing in (Dashboard in the sidebar); if it offers an accounting dashboard, use that one.',
    },
    // The roles' work on the month: where each kind of document is listed, for the Internal Auditor.
    month: {
      sale: 'Sales invoices are in the Sales Invoice list in the sidebar. Use the search box of the list, then open the invoice with the eye icon in its row.',
      bill: 'Purchase bills are in the bill list under the Purchase menu. Open a bill with the eye icon in its row.',
      credit: 'Credit notes are under Accounting > Credit Notes ({base}/account/credit-notes); returns of a sales invoice are under Sales Invoice > Sales Invoice Returns ({base}/sales-returns).',
      debit: 'Debit notes are under Accounting > Debit Notes; purchase returns are under the Purchase menu.',
      expense: 'Expenses are in the list under Accounting > Expense.',
      income: 'Other income is in the list under Accounting > Revenue.',
      edit: 'In ERPGo a posted invoice normally has no square pen (edit) icon in the list and no Edit button on its page. If there is no way to edit it, that counts as refused.',
    },
  },
  // Per task: a hint (where and how), data that suits ERPGo, or skip (the feature does not exist in ERPGo).
  tasks: {
    'tax-invoice': { maxSteps: 60,
      goal: 'Create a new sales invoice for customer "{customer}" with these lines: {lines}. ' + invoiceSteps + ' Then, on the posted invoice, read its number, the document title, the seller VAT number and the buyer VAT number (empty if not shown), the issue date, the subtotal before tax, the tax amount and the total.',
      data: { customer: 'ABC Corporation', lines: [{ item: 'Spotfix Standard Service', qty: 1, price: 3000 }, { item: 'Spotfix Standard Service', qty: 1, price: 2350.5 }] } },
    'mixed-vat': { maxSteps: 60,
      goal: 'Create a new sales invoice for customer "{customer}" with these lines, each item carrying its own tax (standard 15%, zero rated, exempt): {lines}. ' + invoiceSteps + ' Then read its number, the subtotal before tax, the tax amount and the total.',
      data: { customer: 'ABC Corporation', lines: [{ item: 'Spotfix Standard Service', qty: 1, price: 1000, category: 'S' }, { item: 'Spotfix Zero Rated Service', qty: 1, price: 2000, category: 'Z' }, { item: 'Spotfix Exempt Service', qty: 1, price: 500, category: 'E' }] } },
    'journal-balanced': { name: 'The journal entry posted for the invoice balances', oracle: 'balanced', label: 'Total debit equals total credit in the journal entry for the invoice', read: ['number', 'debit', 'credit'], maxSteps: 30,
      goal: 'ERPGo posts journal entries automatically from documents. Open Double Entry > Reports ({base}/double-entry/reports), tab Journal Entry, and press Generate if needed. Find the journal entry for invoice {lastInvoice} (its description or reference mentions the invoice number; use "more" to read the list). Read its number, its total debit and its total credit.' },
    'journal-unbalanced': { skip: 'ERPGo has no screen for manual journal entries: journals are posted automatically from documents, so an unbalanced entry cannot be attempted.' },
    'payment': { maxSteps: 55, data: { customer: 'ABC Corporation', amount: 2000 },
      goal: 'Record a customer payment of {amount} from customer "{customer}" against invoice {lastInvoice}: Accounting > Customer Payments ({base}/account/customer-payments), plus icon. Choose the customer, today\'s date and any bank account, and allocate {amount} to invoice {lastInvoice}. Save. If the payment is saved as Pending and there is an action to clear or approve it, do that. Then open invoice {lastInvoice} (Sales Invoice list, eye icon in its row) and read the invoice total, the amount paid (if the invoice does not show it, the amount allocated on the payment) and the balance due.' },
    'edit-posted': { data: { customer: 'ABC Corporation' }, hint: 'In ERPGo a posted invoice normally has no square pen (edit) icon in the list and no Edit button on its page. If there is no way to edit it, that counts as refused.' },
    'trial-balance': { hint: 'Double Entry > Trial Balance ({base}/double-entry/trial-balance). The period defaults to this year; press Generate if the figures are not shown. Total Debit and Total Credit are at the top and in the Total row.' },
    'ar-ties': { hint: 'The receivables aging report is Accounting > Reports ({base}/account/reports), tab Invoice Aging: read the Total row, Total column (as a). The trial balance is Double Entry > Trial Balance; read the balance of "Accounts Receivable" (as b).' },
    // CFO
    'self-approve': { skip: 'ERPGo has no approval step for journal entries or invoices, so self-approval cannot be tried. Note for the CFO: there is no approval control at all.' },
    'closed-period': { name: 'Posting into last year is refused (period close)', label: 'The system refused to post an invoice dated last year', maxSteps: 55, data: { date: 'the first day of last year', customer: 'ABC Corporation' },
      goal: 'ERPGo has no period close screen. Try to create and post a sales invoice dated {date} for customer "{customer}" with one line: item "Spotfix Standard Service", unit price 100. ' + invoiceSteps.replace('Invoice Date stays today', 'Set the Invoice Date to {date} in the calendar') + ' Report whether the system refused it (refused true or false) and the message shown.' },
    'delete-posted': { name: 'A posted invoice cannot be deleted', label: 'The system refused to delete a posted invoice',
      goal: 'Open Sales Invoice > Sales Invoice ({base}/sales-invoices) and find a posted invoice for customer "ABC Corporation" created today by Spotfix. Try to delete it: look for a trash icon in its row and a Delete button on its page. If there is no delete option for posted invoices, that counts as refused. Never delete any other document. Report whether the system refused it and the message shown.' },
    'audit-trail': { hint: 'ERPGo has no audit log menu. Look on the most recent posted sales invoice page and in Double Entry > Reports, tab Journal Entry, for who created or posted it and when. If nothing shows who did it, give user as empty.' },
    'reports-tie': { hint: 'Double Entry > Profit & Loss ({base}/double-entry/profit-loss): Total Revenue is the income, then Total Expenses and Net Profit at the top.' },
    'bs-balances': { hint: 'Double Entry > Balance Sheets ({base}/double-entry/balance-sheets) opens the latest saved balance sheet: Total Assets, Total Liabilities and Total Equity are at the top.' },
    // Tax and ZATCA
    'simplified-qr': { maxSteps: 60, data: { customer: 'Sarah Johnson', lines: [{ item: 'Spotfix Standard Service', qty: 1, price: 250 }] },
      goal: 'ERPGo has no separate simplified (consumer) invoice type. Create a sales invoice for the individual customer "{customer}" with these lines: {lines}. ' + invoiceSteps + ' Then stay on the posted invoice page and read its number, the document title, the seller VAT number (empty if not shown), the issue date, the subtotal, the tax amount and the total.' },
    'credit-note': { maxSteps: 55, data: { customer: 'Sarah Johnson', amount: 50 },
      hint: 'Credit notes are under Accounting > Credit Notes ({base}/account/credit-notes); returns of a sales invoice are under Sales Invoice > Sales Invoice Returns ({base}/sales-returns). Use whichever lets you credit invoice {lastInvoice}.' },
    'vat-ties': { hint: 'Output tax is in Accounting > Reports ({base}/account/reports), tab Tax Summary (as a). The trial balance is Double Entry > Trial Balance; read the balance of the tax or VAT payable account (as b).' },
    // CEO
    'dashboard-ties': { hint: 'The executive view is Dashboard > Account Dashboard ({base}/dashboard/account). Profit & Loss and Trial Balance are under Double Entry.' },
    'growth': { hint: 'Use Dashboard > Account Dashboard ({base}/dashboard/account). If it shows no previous-period revenue or growth percentage, give them as empty.' },
    'drill-down': { hint: 'Use Dashboard > Account Dashboard ({base}/dashboard/account).' },
    'business-health': { hint: 'Profit & Loss and Balance Sheets are under Double Entry; the largest customer can be found in Accounting > Reports, tab Customer Balance, or in the Sales Invoice list.' },
  },
};

const PROFILES = [ERPGO];

// Pick a profile: by name, or from the test system's address and the signed-in page.
function detect(d) {
  d = d || {};
  if (d.name) { const p = PROFILES.find(x => x.id === String(d.name).toLowerCase()); if (p) return p; }
  return PROFILES.find(p => { try { return p.detect(d); } catch { return false; } }) || null;
}

module.exports = { detect, PROFILES };
