import { type OwnableStatement, movesNetBalance } from './budget-rules';

export type BudgetWindow = { start: Date; end: Date };

export type AssignableStatement = OwnableStatement & {
  createdAt: Date;
  costAmount: number;
  assignedYearId: string | null;
};

export const belongsToYear = (
  statement: Pick<AssignableStatement, 'createdAt' | 'assignedYearId'>,
  yearId: string,
  window: BudgetWindow,
): boolean =>
  statement.assignedYearId === null
    ? statement.createdAt >= window.start && statement.createdAt < window.end
    : statement.assignedYearId === yearId;

export const balanceEffect = (statement: AssignableStatement): number =>
  movesNetBalance(statement) ? -statement.costAmount : 0;

export const balanceShiftAt = (
  statements: AssignableStatement[],
  boundary: Date,
  windowById: ReadonlyMap<string, BudgetWindow>,
): number => {
  let shift = 0;
  for (const statement of statements) {
    const window =
      statement.assignedYearId === null ? undefined : windowById.get(statement.assignedYearId);
    if (window === undefined) {
      continue;
    }
    const isDatedBefore = statement.createdAt < boundary;
    const belongsBefore = window.start < boundary;
    if (belongsBefore && !isDatedBefore) {
      shift += balanceEffect(statement);
    } else if (!belongsBefore && isDatedBefore) {
      shift -= balanceEffect(statement);
    }
  }
  return shift;
};
