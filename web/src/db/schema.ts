import { desc, sql } from 'drizzle-orm';

import type { AssetClassTagValue } from '@/lib/investments';
import type { StoredBudgetRule } from '@/types/budget';

import { user } from './auth-schema';
import {
  boolean,
  check,
  createTable,
  date,
  enumColumn,
  index,
  integer,
  json,
  numeric,
  primaryKey,
  text,
  textList,
  timestamp,
  uniqueIndex,
  uuid,
  uuidPrimaryKey,
  type AnyColumn,
} from './dialect/columns';
import {
  balanceCheckSources,
  inboundEmailStatuses,
  recurringPaymentFrequencies,
  smsTransactionStatuses,
  statementImportSources,
  statementImportStatuses,
  statementKinds,
} from './enums';

import type {
  AttachmentReading,
  EmiAttributes,
  SmsAttributes,
  StatementAttributes,
} from './attributes';

const DEFAULT_PAY_DAY = 25;

export const statementKindEnum = enumColumn(statementKinds);

export const bankAccount = createTable(
  'bank_account',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    startingBalance: numeric('starting_balance').notNull(),
    accountName: text('account_name').notNull(),
    createdAt: timestamp('created_at').$defaultFn(() => new Date()),
  },
  (table) => [index('bank_account_user_idx').on(table.userId)],
);

export const friendsProfiles = createTable(
  'friends_profiles',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: timestamp('created_at').$defaultFn(() => new Date()),
  },
  (table) => [index('friends_profiles_user_idx').on(table.userId)],
);

export const statements = createTable(
  'statements',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => bankAccount.id, { onDelete: 'no action' }),
    friendId: uuid('friend_id').references(() => friendsProfiles.id, { onDelete: 'no action' }),
    amount: numeric('amount').notNull(),
    category: text('category').notNull(),
    tags: textList('tags').notNull().default([]),
    statementKind: statementKindEnum('statementKind').notNull().default('expense'),
    taxableAmount: numeric('taxable_amount'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
    additionalAttributes: json('additional_attributes')
      .$type<StatementAttributes>()
      .notNull()
      .default({}),
  },
  (table) => [
    check(
      'expense_check',
      sql`
      (${table.statementKind} != 'expense') OR 
      ((${table.accountId} IS NOT NULL AND ${table.friendId} IS NULL) OR 
       (${table.accountId} IS NULL AND ${table.friendId} IS NOT NULL))
    `,
    ),
    check(
      'friend_transaction_check',
      sql`
      (${table.statementKind} != 'friend_transaction') OR 
      (${table.friendId} IS NOT NULL)
    `,
    ),
    check(
      'outside_transaction_check',
      sql`
      (${table.statementKind} != 'outside_transaction') OR 
      (${table.accountId} IS NOT NULL AND ${table.friendId} IS NULL)
    `,
    ),
    check(
      'statement_taxable_amount_check',
      sql`
      (${table.taxableAmount} IS NULL) OR
      (${table.statementKind} = 'outside_transaction' AND
       ${table.amount} > 0 AND
       ${table.taxableAmount} > 0 AND
       ${table.taxableAmount} <= ${table.amount})
    `,
    ),
    index('statements_created_at_idx').on(desc(table.createdAt)),
    index('statements_user_created_id_idx').on(table.userId, desc(table.createdAt), table.id),
    index('statements_user_emi_idx')
      .on(table.userId, sql`(additional_attributes->>'emiId')`)
      .where(sql`additional_attributes->>'emiId' IS NOT NULL`),
    index('statements_user_recurring_idx')
      .on(table.userId)
      .where(sql`additional_attributes->>'recurringPaymentId' IS NOT NULL`),
    index('statements_user_salary_payment_idx')
      .on(table.userId, sql`(additional_attributes->>'salaryPaymentId')`)
      .where(sql`additional_attributes->>'salaryPaymentId' IS NOT NULL`),
    index('statements_account_created_idx')
      .on(table.accountId, table.createdAt)
      .where(sql`account_id IS NOT NULL`),
  ],
);

export const selfTransferStatements = createTable(
  'self_transfer_statements',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    fromAccountId: uuid('from_account_id')
      .notNull()
      .references(() => bankAccount.id, { onDelete: 'no action' }),
    toAccountId: uuid('to_account_id')
      .notNull()
      .references(() => bankAccount.id, { onDelete: 'no action' }),
    amount: numeric('amount').notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index('self_transfer_statements_created_at_idx').on(desc(table.createdAt)),
    index('self_transfer_user_created_id_idx').on(table.userId, desc(table.createdAt), table.id),
  ],
);

export const splits = createTable(
  'splits',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    statementId: uuid('statement_id')
      .notNull()
      .references(() => statements.id, { onDelete: 'cascade' }),
    amount: numeric('amount').notNull(),
    friendId: uuid('friend_id')
      .notNull()
      .references(() => friendsProfiles.id, {
        onDelete: 'no action',
      }),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index('splits_statement_id_idx').on(table.statementId),
    index('splits_user_statement_idx').on(table.userId, table.statementId),
  ],
);

export const reportBoundaries = createTable(
  'report_boundaries',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    boundaryDate: timestamp('boundary_date').notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index('report_boundaries_user_date_idx').on(table.userId, table.boundaryDate)],
);

export const investments = createTable(
  'investments',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    investmentKind: text('investment_kind').notNull(),
    instrumentCode: text('instrument_code'),
    stockMarket: text('stock_market'),
    isRsu: boolean('is_rsu').notNull().default(false),
    investmentDate: timestamp('investment_date').notNull(),
    investmentAmount: numeric('investment_amount').notNull(),
    maturityDate: timestamp('maturity_date'),
    maturityAmount: numeric('maturity_amount'),
    amount: numeric('amount'),
    units: numeric('units'),
    purchaseFxRate: numeric('purchase_fx_rate'),
    annualRate: numeric('annual_rate'),
    isClosed: boolean('is_closed').notNull().default(false),
    closedAt: timestamp('closed_at'),
    salaryPaymentId: uuid('salary_payment_id')
      .unique()
      .references((): AnyColumn => salaryPayments.id, { onDelete: 'set null' }),
    soldFromId: uuid('sold_from_id').references((): AnyColumn => investments.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('investments_user_idx').on(table.userId),
    index('investments_sold_from_idx').on(table.soldFromId),
  ],
);

export const rsuVests = createTable(
  'rsu_vests',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    grantId: uuid('grant_id')
      .notNull()
      .references((): AnyColumn => investments.id, { onDelete: 'cascade' }),
    vestDate: timestamp('vest_date').notNull(),
    units: numeric('units').notNull(),
    isReleased: boolean('is_released').notNull().default(false),
    unitPrice: numeric('unit_price'),
    fxRateToInr: numeric('fx_rate_to_inr'),
    unitsWithheld: numeric('units_withheld'),
    releasedInvestmentId: uuid('released_investment_id')
      .unique()
      .references((): AnyColumn => investments.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index('rsu_vests_grant_date_idx').on(table.grantId, table.vestDate),
    index('rsu_vests_user_idx').on(table.userId),
    check('rsu_vests_units_check', sql`${table.units} > 0`),
  ],
);

export const epfoInterestCredits = createTable(
  'epfo_interest_credits',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    instrumentCode: text('instrument_code').notNull(),
    financialYearStart: integer('financial_year_start').notNull(),
    amount: numeric('amount').notNull(),
  },
  (table) => [
    uniqueIndex('epfo_interest_credits_account_year_idx').on(
      table.userId,
      table.instrumentCode,
      table.financialYearStart,
    ),
  ],
);

export const accountInterestRates = createTable(
  'account_interest_rates',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => bankAccount.id, { onDelete: 'cascade' }),
    effectiveFrom: date('effective_from').notNull(),
    annualRate: numeric('annual_rate').notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex('account_interest_rates_account_from_idx').on(table.accountId, table.effectiveFrom),
    index('account_interest_rates_user_idx').on(table.userId),
    check(
      'account_interest_rates_rate_check',
      sql`${table.annualRate} >= 0 AND ${table.annualRate} < 100`,
    ),
  ],
);

export const instrumentAssetClasses = createTable(
  'instrument_asset_classes',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    investmentKind: text('investment_kind').notNull(),
    instrumentCode: text('instrument_code').notNull(),
    assetClass: text('asset_class').$type<AssetClassTagValue>().notNull(),
  },
  (table) => [
    uniqueIndex('instrument_asset_classes_instrument_idx').on(
      table.userId,
      table.investmentKind,
      table.instrumentCode,
    ),
  ],
);

export const investmentPayments = createTable(
  'investment_payments',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    investmentId: uuid('investment_id')
      .notNull()
      .references(() => investments.id, { onDelete: 'cascade' }),
    statementId: uuid('statement_id')
      .notNull()
      .references(() => statements.id, { onDelete: 'cascade' }),
    amount: numeric('amount').notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex('investment_payments_pair_idx').on(table.investmentId, table.statementId),
    index('investment_payments_statement_idx').on(table.statementId),
    index('investment_payments_user_idx').on(table.userId),
    check('investment_payments_amount_check', sql`${table.amount} > 0`),
  ],
);

export const creditCardAccounts = createTable('credit_card_accounts', {
  id: uuidPrimaryKey(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => bankAccount.id, { onDelete: 'cascade' })
    .unique(),
  cardLimit: numeric('card_limit').notNull(),
  billingDate: integer('billing_date').notNull().default(1),
});

export const emis = createTable(
  'emis',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    creditId: uuid('credit_id')
      .notNull()
      .references(() => creditCardAccounts.id, { onDelete: 'no action' }),
    principal: numeric('principal').notNull(),
    tenure: numeric('tenure').notNull(),
    annualInterestRate: numeric('annual_interest_rate').notNull(),
    processingFees: numeric('processing_fees').notNull(),
    processingFeesGst: numeric('processing_fees_gst').notNull(),
    gst: numeric('gst').notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
    firstInstallmentDate: timestamp('first_installment_date')
      .notNull()
      .$defaultFn(() => new Date()),
    processingFeesDate: timestamp('processing_fees_date')
      .notNull()
      .$defaultFn(() => new Date()),
    iafe: numeric('iafe').notNull().default('0'),
    tags: textList('tags').notNull().default([]),
    additionalAttributes: json('additional_attributes')
      .$type<EmiAttributes>()
      .notNull()
      .default({}),
  },
  (table) => [index('emis_user_idx').on(table.userId)],
);

export const recurringPaymentFrequencyEnum = enumColumn(recurringPaymentFrequencies);

export const smsTransactionTypeEnum = enumColumn([
  'income',
  'expense',
  'credit',
  'transfer',
  'investment',
]);

export const smsTransactionStatusEnum = enumColumn(smsTransactionStatuses);

export const recurringPayments = createTable(
  'recurring_payments',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    amount: numeric('amount').notNull(),
    frequency: recurringPaymentFrequencyEnum('frequency').notNull(),
    frequencyMultiplier: numeric('frequency_multiplier').notNull().default('1'),
    startDate: timestamp('start_date').notNull(),
    endDate: timestamp('end_date'),
    category: text('category').notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index('recurring_payments_user_idx').on(table.userId)],
);

export const smsNotifications = createTable(
  'sms_notifications',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    amount: numeric('amount').notNull(),
    type: smsTransactionTypeEnum('type').notNull(),
    merchant: text('merchant'),
    reference: text('reference'),
    accountLast4: text('account_last_4'),
    smsBody: text('sms_body').notNull(),
    sender: text('sender').notNull(),
    createdAt: timestamp('timestamp').notNull(),
    bankName: text('bank_name').notNull(),
    isFromCard: boolean('is_from_card').notNull().default(false),
    currency: text('currency').notNull().default('INR'),
    fromAccount: text('from_account'),
    toAccount: text('to_account'),
    status: smsTransactionStatusEnum('status').notNull().default('pending'),
    additionalAttributes: json('additional_attributes')
      .$type<SmsAttributes>()
      .notNull()
      .default({}),
  },
  (table) => [index('sms_notifications_user_idx').on(table.userId)],
);

export const reportTemplates = createTable('report_templates', {
  id: uuidPrimaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: 'cascade' }),
  inputSchema: json('input_schema').notNull(),
  code: text('code').notNull(),
  outputSchema: json('output_schema').notNull(),
  spec: json('spec').notNull(),
  createdAt: timestamp('created_at')
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: timestamp('updated_at')
    .notNull()
    .$defaultFn(() => new Date()),
});

export const salaryComponentKindEnum = enumColumn(['earning', 'deduction']);

export const salaryComponentFrequencyEnum = enumColumn(['monthly', 'one_time']);

export const salaryComponentClassificationEnum = enumColumn([
  'regular',
  'tax_withholding',
  'provident_fund',
  'other',
]);

export const salaryPayDateRuleEnum = enumColumn(['exact', 'previous_weekday']);

export const salaryComponents = createTable(
  'salary_components',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: salaryComponentKindEnum('kind').notNull(),
    frequency: salaryComponentFrequencyEnum('frequency').notNull().default('monthly'),
    classification: salaryComponentClassificationEnum('classification')
      .notNull()
      .default('regular'),
    affectsTaxableIncome: boolean('affects_taxable_income').notNull().default(false),
    proratable: boolean('proratable').notNull().default(true),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex('salary_components_user_name_idx').on(table.userId, table.name)],
);

export const salaryRevisions = createTable(
  'salary_revisions',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    effectiveFrom: timestamp('effective_from').notNull(),
    payDay: integer('pay_day').notNull().default(DEFAULT_PAY_DAY),
    payDateRule: salaryPayDateRuleEnum('pay_date_rule').notNull().default('previous_weekday'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index('salary_revisions_user_effective_idx').on(table.userId, table.effectiveFrom)],
);

export const salaryRevisionComponents = createTable(
  'salary_revision_components',
  {
    revisionId: uuid('revision_id')
      .notNull()
      .references(() => salaryRevisions.id, { onDelete: 'cascade' }),
    componentId: uuid('component_id')
      .notNull()
      .references(() => salaryComponents.id, { onDelete: 'no action' }),
    amount: numeric('amount').notNull(),
  },
  (table) => [primaryKey({ columns: [table.revisionId, table.componentId] })],
);

export const salaryBonuses = createTable(
  'salary_bonuses',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    componentId: uuid('component_id')
      .notNull()
      .references(() => salaryComponents.id, { onDelete: 'no action' }),
    expectedDate: timestamp('expected_date').notNull(),
    estimatedAmount: numeric('estimated_amount').notNull(),
    actualAmount: numeric('actual_amount'),
    notes: text('notes'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index('salary_bonuses_user_date_idx').on(table.userId, table.expectedDate)],
);

export const salaryPayments = createTable(
  'salary_payments',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    revisionId: uuid('revision_id')
      .notNull()
      .references(() => salaryRevisions.id, { onDelete: 'no action' }),
    statementId: uuid('statement_id')
      .unique()
      .references(() => statements.id, { onDelete: 'set null' }),
    periodStart: timestamp('period_start').notNull(),
    paymentDate: timestamp('payment_date').notNull(),
    daysPaid: integer('days_paid').notNull(),
    daysInPeriod: integer('days_in_period').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex('salary_payments_user_revision_period_idx').on(
      table.userId,
      table.revisionId,
      table.periodStart,
    ),
    index('salary_payments_user_date_idx').on(table.userId, table.paymentDate),
  ],
);

export const salaryPaymentComponents = createTable(
  'salary_payment_components',
  {
    id: uuidPrimaryKey(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => salaryPayments.id, { onDelete: 'cascade' }),
    componentId: uuid('component_id').references(() => salaryComponents.id, {
      onDelete: 'set null',
    }),
    bonusId: uuid('bonus_id').references(() => salaryBonuses.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    kind: salaryComponentKindEnum('kind').notNull(),
    classification: salaryComponentClassificationEnum('classification')
      .notNull()
      .default('regular'),
    affectsTaxableIncome: boolean('affects_taxable_income').notNull().default(false),
    amount: numeric('amount').notNull(),
  },
  (table) => [index('salary_payment_components_payment_idx').on(table.paymentId)],
);

export const salaryTaxSettings = createTable(
  'salary_tax_settings',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    financialYearStart: integer('financial_year_start').notNull(),
    standardDeduction: numeric('standard_deduction').notNull().default('75000'),
    otherTaxableIncome: numeric('other_taxable_income').notNull().default('0'),
    otherDeductions: numeric('other_deductions').notNull().default('0'),
    updatedAt: timestamp('updated_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [primaryKey({ columns: [table.userId, table.financialYearStart] })],
);

export const budgetIncomeDestinationEnum = enumColumn(['waterfall', 'line', 'excluded']);

export const budgetYears = createTable(
  'budget_years',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    startDate: timestamp('start_date').notNull(),
    endDate: timestamp('end_date').notNull(),
    openingBalanceLineId: uuid('opening_balance_line_id'),
    openingBalanceDestination: budgetIncomeDestinationEnum('opening_balance_destination')
      .notNull()
      .default('waterfall'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index('budget_years_user_idx').on(table.userId)],
);

export const budgetAllocationKindEnum = enumColumn([
  'monthly',
  'annual',
  'residual',
  'earmarked',
  'schedule',
]);

export const budgetLines = createTable(
  'budget_lines',
  {
    id: uuidPrimaryKey(),
    budgetYearId: uuid('budget_year_id')
      .notNull()
      .references(() => budgetYears.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    rule: json('rule').$type<StoredBudgetRule>().notNull().default({}),
    allocationKind: budgetAllocationKindEnum('allocation_kind').notNull(),
    allocationAmount: numeric('allocation_amount').notNull().default('0'),
    discretionary: boolean('discretionary').notNull().default(true),
    closed: boolean('closed').notNull().default(false),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index('budget_lines_year_position_idx').on(table.budgetYearId, table.position)],
);

export const budgetIncomeSourceEnum = enumColumn(['statements', 'pending_salary', 'pending_bonus']);

export const budgetIncomeLines = createTable('budget_income_lines', {
  id: uuidPrimaryKey(),
  budgetYearId: uuid('budget_year_id')
    .notNull()
    .references(() => budgetYears.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  rule: json('rule').$type<StoredBudgetRule>().notNull().default({}),
  source: budgetIncomeSourceEnum('source').notNull().default('statements'),
  destination: budgetIncomeDestinationEnum('destination').notNull(),
  destinationLineId: uuid('destination_line_id').references(() => budgetLines.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at')
    .notNull()
    .$defaultFn(() => new Date()),
});

export const balanceCheckSourceEnum = enumColumn(balanceCheckSources);

export const accountBalanceChecks = createTable(
  'account_balance_checks',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => bankAccount.id, { onDelete: 'cascade' }),
    checkedAt: timestamp('checked_at').notNull(),
    balance: numeric('balance').notNull(),
    note: text('note'),
    source: balanceCheckSourceEnum('source').notNull().default('manual'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex('account_balance_checks_account_time_idx').on(table.accountId, table.checkedAt),
    index('account_balance_checks_user_idx').on(table.userId),
  ],
);

export const emailInboxes = createTable(
  'email_inboxes',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
    revokedAt: timestamp('revoked_at'),
    confirmationCode: text('confirmation_code'),
    confirmationUrl: text('confirmation_url'),
    confirmationReceivedAt: timestamp('confirmation_received_at'),
  },
  (table) => [
    uniqueIndex('email_inboxes_token_idx').on(table.token),
    uniqueIndex('email_inboxes_active_user_idx')
      .on(table.userId)
      .where(sql`revoked_at IS NULL`),
  ],
);

export const inboundEmailStatusEnum = enumColumn(inboundEmailStatuses);

export type EmailImportOutcome =
  'imported' | 'duplicate' | 'password' | 'account' | 'not_statement' | 'failed';

export type InboundEmailAttachment = {
  filename: string;
  mimeType: string;
  size: number;
  importOutcome?: EmailImportOutcome;
  importId?: string;
};

export const inboundEmails = createTable(
  'inbound_emails',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    inboxId: uuid('inbox_id')
      .notNull()
      .references(() => emailInboxes.id, { onDelete: 'cascade' }),
    sesMessageId: text('ses_message_id').notNull(),
    receivedAt: timestamp('received_at').notNull(),
    fromAddress: text('from_address').notNull(),
    fromDomain: text('from_domain').notNull(),
    subject: text('subject').notNull(),
    dkimVerdict: text('dkim_verdict').notNull(),
    dmarcVerdict: text('dmarc_verdict').notNull(),
    spamVerdict: text('spam_verdict').notNull(),
    virusVerdict: text('virus_verdict').notNull(),
    status: inboundEmailStatusEnum('status').notNull(),
    rejectReason: text('reject_reason'),
    attachments: json('attachments').$type<InboundEmailAttachment[]>().notNull().default([]),
    objectKey: text('object_key'),
  },
  (table) => [
    uniqueIndex('inbound_emails_ses_message_idx').on(table.sesMessageId),
    index('inbound_emails_user_received_idx').on(table.userId, desc(table.receivedAt)),
  ],
);

export const statementImportSourceEnum = enumColumn(statementImportSources);

export const statementImportStatusEnum = enumColumn(statementImportStatuses);

export type StatementImportRow = {
  date: string;
  description: string;
  amount: number;
  direction: 'debit' | 'credit';
  emi: 'installment' | 'conversion' | null;
};

export type StatementImportSummary = {
  kind?: 'credit_card' | 'bank_account';
  dueDate: string | null;
  minimumDue: number | null;
  creditLimit: number | null;
  cardLast4: string | null;
  declared: { debits: number; credits: number } | null;
  totals: { debits: number; credits: number };
};

export type StatementImportOutcome = {
  matches: Array<{ rows: number[]; ledger: string[] }>;
  added: number;
  adjusted: number;
  redated: number;
};

export type StatementImportCheck = {
  computedAt: string;
  gap: number | null;
  add: number;
  adjust: number;
  redate: number;
  outside?: number;
  notOnStatement: number;
  elsewhere: number;
  likelyNext: number;
};

export const statementImports = createTable(
  'statement_imports',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => bankAccount.id, { onDelete: 'cascade' }),
    source: statementImportSourceEnum('source').notNull(),
    inboundEmailId: uuid('inbound_email_id').references(() => inboundEmails.id, {
      onDelete: 'set null',
    }),
    fileName: text('file_name').notNull(),
    fileHash: text('file_hash').notNull(),
    issuer: text('issuer').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    statementDate: date('statement_date'),
    openingBalance: numeric('opening_balance'),
    closingBalance: numeric('closing_balance'),
    totalDue: numeric('total_due'),
    rows: json('rows').$type<StatementImportRow[]>().notNull(),
    summary: json('summary').$type<StatementImportSummary>().notNull(),
    outcome: json('outcome').$type<StatementImportOutcome>(),
    check: json('check').$type<StatementImportCheck>(),
    status: statementImportStatusEnum('status').notNull().default('review'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
    appliedAt: timestamp('applied_at'),
  },
  (table) => [
    uniqueIndex('statement_imports_user_file_idx').on(table.userId, table.fileHash),
    index('statement_imports_account_period_idx').on(table.accountId, table.periodStart),
    index('statement_imports_user_status_idx').on(table.userId, table.status),
  ],
);

export const statementImportLinks = createTable(
  'statement_import_links',
  {
    id: uuidPrimaryKey(),
    importId: uuid('import_id')
      .notNull()
      .references(() => statementImports.id, { onDelete: 'cascade' }),
    statementId: uuid('statement_id').references(() => statements.id, { onDelete: 'cascade' }),
    selfTransferId: uuid('self_transfer_id').references(() => selfTransferStatements.id, {
      onDelete: 'cascade',
    }),
  },
  (table) => [
    index('statement_import_links_import_idx').on(table.importId),
    index('statement_import_links_statement_idx').on(table.statementId),
    index('statement_import_links_self_transfer_idx').on(table.selfTransferId),
    check(
      'statement_import_links_one_target',
      sql`(${table.statementId} IS NULL) <> (${table.selfTransferId} IS NULL)`,
    ),
  ],
);

export const statementSources = createTable('statement_sources', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => bankAccount.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  issuer: text('issuer').notNull(),
  cardLast4: text('card_last4'),
  password: text('password'),
  updatedAt: timestamp('updated_at')
    .notNull()
    .$defaultFn(() => new Date()),
});

export const mutualFundSchemes = createTable('mutual_fund_schemes', {
  schemeCode: text('scheme_code').primaryKey(),
  providerId: text('provider_id'),
  schemeName: text('scheme_name').notNull(),
  fundHouse: text('fund_house'),
  category: text('category'),
  subCategory: text('sub_category'),
  expenseRatio: numeric('expense_ratio'),
  aumCrore: numeric('aum_crore'),
  benchmark: text('benchmark'),
  portfolioTurnover: numeric('portfolio_turnover'),
  returnStats: json('return_stats'),
  portfolioDate: timestamp('portfolio_date'),
  fetchedAt: timestamp('fetched_at').notNull(),
});

export const mutualFundHoldings = createTable(
  'mutual_fund_holdings',
  {
    id: uuidPrimaryKey(),
    schemeCode: text('scheme_code')
      .notNull()
      .references(() => mutualFundSchemes.schemeCode, { onDelete: 'cascade' }),
    companyName: text('company_name').notNull(),
    stockRef: text('stock_ref'),
    sector: text('sector'),
    assetType: text('asset_type'),
    instrument: text('instrument'),
    rating: text('rating'),
    weightPercent: numeric('weight_percent').notNull(),
    marketValueCrore: numeric('market_value_crore'),
  },
  (table) => [index('mutual_fund_holdings_scheme_idx').on(table.schemeCode)],
);

export const stockProfiles = createTable('stock_profiles', {
  stockRef: text('stock_ref').primaryKey(),
  name: text('name'),
  industry: text('industry'),
  marketCapCrore: numeric('market_cap_crore'),
  nseSymbol: text('nse_symbol'),
  bseCode: text('bse_code'),
  fetchedAt: timestamp('fetched_at').notNull(),
});

export const marketInstruments = createTable('market_instruments', {
  instrumentKey: text('instrument_key').primaryKey(),
  name: text('name'),
  nameFetchedAt: timestamp('name_fetched_at'),
  quote: json('quote'),
  quoteFetchedAt: timestamp('quote_fetched_at'),
  historyStart: date('history_start'),
  historyEnd: date('history_end'),
  historySyncedAt: timestamp('history_synced_at'),
});

export const marketPrices = createTable(
  'market_prices',
  {
    instrumentKey: text('instrument_key').notNull(),
    day: date('day').notNull(),
    price: numeric('price').notNull(),
  },
  (table) => [primaryKey({ columns: [table.instrumentKey, table.day] })],
);

export const dataImports = createTable(
  'data_imports',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    exportId: uuid('export_id').notNull(),
    exportedAt: timestamp('exported_at').notNull(),
    counts: json('counts').$type<Record<string, number>>().notNull(),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex('data_imports_user_export_idx').on(table.userId, table.exportId)],
);

export const attachments = createTable(
  'attachments',
  {
    id: uuidPrimaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    statementId: uuid('statement_id').references(() => statements.id, { onDelete: 'cascade' }),
    smsNotificationId: uuid('sms_notification_id').references(() => smsNotifications.id, {
      onDelete: 'cascade',
    }),
    objectKey: text('object_key').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    reading: json('reading').$type<AttachmentReading>(),
    text: text('text'),
    createdAt: timestamp('created_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index('attachments_statement_idx').on(table.statementId),
    index('attachments_sms_idx').on(table.smsNotificationId),
    uniqueIndex('attachments_user_sha_idx').on(table.userId, table.sha256),
    check(
      'attachments_target_check',
      sql`${table.statementId} IS NOT NULL OR ${table.smsNotificationId} IS NOT NULL`,
    ),
  ],
);

export const writeVersions = createTable('write_versions', {
  userId: text('user_id').primaryKey(),
  version: integer('version').notNull(),
});
