import { getTableColumns } from 'drizzle-orm';

import {
  type AnyColumn,
  type AnyTable,
  columnKind,
  type ColumnKind,
  getTableConfig,
} from '@/db/dialect';
import {
  accountBalanceChecks,
  accountInterestRates,
  bankAccount,
  budgetIncomeLines,
  budgetLines,
  budgetYears,
  creditCardAccounts,
  emis,
  epfoInterestCredits,
  friendsProfiles,
  instrumentAssetClasses,
  investmentPayments,
  investments,
  recurringPayments,
  reportBoundaries,
  reportTemplates,
  rsuVests,
  salaryBonuses,
  salaryComponents,
  salaryPaymentComponents,
  salaryPayments,
  salaryRevisionComponents,
  salaryRevisions,
  salaryTaxSettings,
  selfTransferStatements,
  smsNotifications,
  splits,
  statementImportLinks,
  statementImports,
  statements,
} from '@/db/schema';

export type TransferColumn = {
  key: string;
  column: AnyColumn;
  name: string;
  kind: ColumnKind;
  notNull: boolean;
  isId: boolean;
};

type ConflictRule = { key: string[]; onConflict: 'reuse' | 'skip' };

export type TransferTable = {
  table: AnyTable;
  name: string;
  columns: TransferColumn[];
  ownedByUser: boolean;
  scope: { column: AnyColumn; parentId: AnyColumn; parentUserId: AnyColumn } | null;
  userColumn: AnyColumn | null;
  conflict: ConflictRule | null;
  orderBy: AnyColumn | null;
};

const USER_COLUMN = 'user_id';

const columnNamed = (table: AnyTable, name: string): AnyColumn | null =>
  Object.values(getTableColumns(table)).find((column) => column.name === name) ?? null;

const requireColumn = (table: AnyTable, name: string): AnyColumn => {
  const column = columnNamed(table, name);
  if (column === null) {
    throw new Error(`${getTableConfig(table).name} has no ${name} column`);
  }
  return column;
};

const describe = (
  table: AnyTable,
  options: { scope?: { column: string; parent: AnyTable }; conflict?: ConflictRule } = {},
): TransferTable => ({
  table,
  name: getTableConfig(table).name,
  columns: Object.entries(getTableColumns(table))
    .filter(([, column]) => column.name !== USER_COLUMN)
    .map(([key, column]) => ({
      key,
      column,
      name: column.name,
      kind: columnKind(String(column.columnType)),
      notNull: column.notNull,
      isId: column.primary && column.name === 'id',
    })),
  ownedByUser: columnNamed(table, USER_COLUMN) !== null,
  userColumn: columnNamed(table, USER_COLUMN),
  scope:
    options.scope === undefined
      ? null
      : {
          column: requireColumn(table, options.scope.column),
          parentId: requireColumn(options.scope.parent, 'id'),
          parentUserId: requireColumn(options.scope.parent, USER_COLUMN),
        },
  conflict: options.conflict ?? null,
  orderBy: columnNamed(table, 'created_at'),
});

export const transferTables: TransferTable[] = [
  describe(friendsProfiles),
  describe(bankAccount),
  describe(creditCardAccounts, { scope: { column: 'account_id', parent: bankAccount } }),
  describe(accountBalanceChecks),
  describe(accountInterestRates),
  describe(recurringPayments),
  describe(emis),
  describe(salaryComponents, { conflict: { key: ['name'], onConflict: 'reuse' } }),
  describe(salaryRevisions),
  describe(salaryRevisionComponents, {
    scope: { column: 'revision_id', parent: salaryRevisions },
  }),
  describe(salaryBonuses),
  describe(statements),
  describe(selfTransferStatements),
  describe(splits),
  describe(salaryPayments),
  describe(salaryPaymentComponents, { scope: { column: 'payment_id', parent: salaryPayments } }),
  describe(salaryTaxSettings, {
    conflict: { key: ['financial_year_start'], onConflict: 'skip' },
  }),
  describe(investments),
  describe(investmentPayments),
  describe(rsuVests),
  describe(epfoInterestCredits, {
    conflict: { key: ['instrument_code', 'financial_year_start'], onConflict: 'skip' },
  }),
  describe(instrumentAssetClasses, {
    conflict: { key: ['investment_kind', 'instrument_code'], onConflict: 'skip' },
  }),
  describe(budgetYears, { conflict: { key: ['start_date'], onConflict: 'skip' } }),
  describe(budgetLines, { scope: { column: 'budget_year_id', parent: budgetYears } }),
  describe(budgetIncomeLines, { scope: { column: 'budget_year_id', parent: budgetYears } }),
  describe(reportBoundaries),
  describe(reportTemplates, { conflict: { key: [], onConflict: 'skip' } }),
  describe(smsNotifications),
  describe(statementImports, { conflict: { key: ['file_hash'], onConflict: 'skip' } }),
  describe(statementImportLinks, { scope: { column: 'import_id', parent: statementImports } }),
];

const LOGIN_STATE = 'login state';
const APP_REGISTRATION = 'app registration';
const MARKET_CACHE = 'shared market cache';

export const excludedTables: Record<string, string> = {
  user: 'the account itself',
  session: LOGIN_STATE,
  account: 'login providers',
  verification: LOGIN_STATE,
  jwks: 'server signing keys',
  passkey: 'device credentials',
  two_factor: 'security secret',
  apikey: 'secret',
  oauth_client: APP_REGISTRATION,
  oauth_resource: APP_REGISTRATION,
  oauth_client_resource: APP_REGISTRATION,
  oauth_refresh_token: LOGIN_STATE,
  oauth_access_token: LOGIN_STATE,
  oauth_consent: LOGIN_STATE,
  oauth_client_assertion: LOGIN_STATE,
  email_inboxes: 'forwarding address is unique to the account',
  inbound_emails: 'raw emails live in S3',
  statement_sources: 'passwords are encrypted with this server secret',
  data_imports: 'import history of this account',
  write_versions: 'write ordering counter',
  attachments: 'files live in S3 and stay out of exports',
  mutual_fund_schemes: MARKET_CACHE,
  mutual_fund_holdings: MARKET_CACHE,
  stock_profiles: MARKET_CACHE,
  market_instruments: MARKET_CACHE,
  market_prices: MARKET_CACHE,
};

export const findTransferTable = (name: string) =>
  transferTables.find((table) => table.name === name);
