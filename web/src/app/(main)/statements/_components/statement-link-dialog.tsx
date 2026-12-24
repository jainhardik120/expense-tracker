'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import { AssignedBudgetYear, BudgetYearDialog } from '@/components/budget-year-dialog';
import DeleteConfirmationDialog from '@/components/delete-confirmation-dialog';
import Modal from '@/components/modal';
import { Button } from '@/components/ui/button';
import { ZonedDate } from '@/components/zoned-date';
import { formatCurrency, DATE_FORMAT } from '@/lib/format';
import { api } from '@/server/react';
import type { Statement } from '@/types';

import { StatementInvestmentLinks } from './statement-investment-links';
import { TaxableIncomeLinkOption } from './taxable-income-link-option';

type LinkType = 'recurring' | 'emi' | 'salary';

const isAlreadyLinked = (
  statement: Statement,
): { isLinked: true; type: LinkType } | { isLinked: false } => {
  const attributes = statement.additionalAttributes;
  const isRecurring = attributes.recurringPaymentId !== undefined;
  if (isRecurring) {
    return { isLinked: true, type: 'recurring' };
  }
  const isEmi = attributes.emiId !== undefined;
  if (isEmi) {
    return { isLinked: true, type: 'emi' };
  }
  const isSalary = attributes.salaryPaymentId !== undefined;
  if (isSalary) {
    return { isLinked: true, type: 'salary' };
  }
  return { isLinked: false };
};

const assignedYearOf = (statement: Statement) => {
  const { budgetYearId } = statement.additionalAttributes;
  return typeof budgetYearId === 'string' ? budgetYearId : null;
};

export const StatementBudgetYearNote = ({ statement }: { statement: Statement }) => {
  const budgetYearId = assignedYearOf(statement);
  return budgetYearId === null ? null : <AssignedBudgetYear budgetYearId={budgetYearId} />;
};

export const StatementBudgetYear = ({
  statement,
  onRefresh,
  trigger,
}: {
  statement: Statement;
  onRefresh: () => void;
  trigger: React.ReactNode;
}) => (
  <BudgetYearDialog
    budgetYearId={assignedYearOf(statement)}
    id={statement.id}
    kind="statement"
    name={statement.category}
    trigger={trigger}
    onSaved={onRefresh}
  />
);

export const StatementLinkDialog = ({
  statement,
  onRefresh,
  trigger,
}: {
  statement: Statement;
  onRefresh: () => void;
  trigger: React.ReactNode;
}) => {
  const alreadyLinked = isAlreadyLinked(statement);
  return (
    <LinkDialog
      alreadyLinked={alreadyLinked}
      statement={statement}
      trigger={trigger}
      onRefresh={onRefresh}
    />
  );
};

const LinkDialog = ({
  statement,
  onRefresh,
  alreadyLinked,
  trigger,
}: {
  statement: Statement;
  onRefresh: () => void;
  trigger: React.ReactNode;
  alreadyLinked: ReturnType<typeof isAlreadyLinked>;
}) => {
  const [open, setOpen] = useState(false);
  const canLinkSalary =
    statement.statementKind === 'outside_transaction' && Number(statement.amount) > 0;
  const canManageTaxableIncome =
    canLinkSalary && (!alreadyLinked.isLinked || alreadyLinked.type !== 'salary');
  const canLinkInvestments = statement.category === 'Investment' && Number(statement.amount) !== 0;
  const { data: investmentLinks } = api.investments.payments.getForStatement.useQuery(
    { statementId: statement.id },
    { enabled: open && canLinkInvestments },
  );
  const hasInvestmentLinks = (investmentLinks?.links.length ?? 0) > 0;
  const finish = () => {
    setOpen(false);
    onRefresh();
  };
  const linkRecurring = hasInvestmentLinks ? null : (
    <LinkToRecurringPaymentContent
      canLinkSalary={canLinkSalary}
      statementDate={statement.createdAt}
      statementId={statement.id}
      onSuccess={finish}
    />
  );
  const primaryContent = alreadyLinked.isLinked ? (
    <UnlinkContent statement={statement} type={alreadyLinked.type} onSuccess={finish} />
  ) : (
    linkRecurring
  );
  return (
    <Modal
      className="sm:max-w-fit"
      description="Manage recurring payment, EMI, salary, investment, and taxable-income associations."
      open={open}
      setOpen={setOpen}
      title="Link Statement"
      trigger={trigger}
    >
      <div className="space-y-4">
        {primaryContent}
        {canManageTaxableIncome ? (
          <TaxableIncomeLinkOption statement={statement} onSaved={finish} />
        ) : null}
        {canLinkInvestments && open ? (
          <StatementInvestmentLinks statementId={statement.id} onChanged={onRefresh} />
        ) : null}
      </div>
    </Modal>
  );
};

const UnlinkContent = ({
  statement,
  onSuccess,
  type,
}: {
  statement: Statement;
  onSuccess: () => void;
  type: LinkType;
}) => {
  const unlinkRecurringMutation = api.recurringPayments.unlinkStatement.useMutation();
  const unlinkEmiMutation = api.emis.unlinkStatement.useMutation();
  const unlinkSalaryMutation = api.salary.unlinkStatement.useMutation();
  const mutationByType = {
    recurring: unlinkRecurringMutation,
    emi: unlinkEmiMutation,
    salary: unlinkSalaryMutation,
  };
  const mutation = mutationByType[type];
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
      <div>
        <div className="font-medium">Linked statement</div>
        <div className="text-muted-foreground text-sm capitalize">{type}</div>
      </div>
      <DeleteConfirmationDialog
        actionLabel="Unlink"
        description="The statement itself stays in your ledger."
        mutation={mutation}
        mutationInput={{
          statementId: statement.id,
        }}
        pendingLabel="Unlinking…"
        refresh={onSuccess}
        successToast={() => 'Unlinked'}
        title="Unlink this statement?"
      >
        <Button variant="outline">Unlink</Button>
      </DeleteConfirmationDialog>
    </div>
  );
};

const LinkToRecurringPaymentContent = ({
  statementDate,
  statementId,
  onSuccess,
  canLinkSalary,
}: {
  statementDate: Date;
  statementId: string;
  onSuccess: () => void;
  canLinkSalary: boolean;
}) => {
  const { data: recurringCandidates, isLoading: recurringLoading } =
    api.recurringPayments.getLinkCandidates.useQuery({ statementDate });
  const { data: emiCandidates, isLoading: emisLoading } = api.emis.getLinkCandidates.useQuery({
    statementId,
  });

  const linkRecurringMutation = api.recurringPayments.linkStatement.useMutation();
  const linkEmiMutation = api.emis.linkStatement.useMutation();
  const { data: salaryCandidates, isLoading: salaryLoading } =
    api.salary.getLinkCandidates.useQuery({ statementDate }, { enabled: canLinkSalary });
  const linkSalaryMutation = api.salary.linkStatement.useMutation();
  const addToPaymentMutation = api.salary.addStatementToPayment.useMutation();

  if (recurringLoading || emisLoading || (canLinkSalary && salaryLoading)) {
    return (
      <div className="text-muted-foreground py-8 text-center text-sm">Loading payments...</div>
    );
  }

  const candidateCount =
    (recurringCandidates?.length ?? 0) +
    (emiCandidates?.length ?? 0) +
    (salaryCandidates?.length ?? 0);
  if (candidateCount === 0) {
    return (
      <div className="text-muted-foreground py-8 text-center text-sm">
        No payment is due around this statement&apos;s date and amount. Completed EMIs, ended
        recurring payments, and instalments already settled are not shown.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {salaryCandidates?.map((candidate) => (
        <div
          key={`${candidate.revisionId}-${candidate.periodStart.toISOString()}`}
          className="hover:bg-muted/50 flex items-center justify-between gap-4 rounded-lg border p-4"
        >
          <div className="space-y-1">
            <div className="font-medium">{candidate.revisionName}</div>
            <div className="text-muted-foreground text-sm">
              <ZonedDate pattern={DATE_FORMAT.month} value={candidate.periodStart} /> ·{' '}
              {candidate.paymentId === null ? (
                `${formatCurrency(candidate.totals.net)} estimated net`
              ) : (
                <>
                  {formatCurrency(candidate.statementAmount ?? 0)} of{' '}
                  {formatCurrency(candidate.totals.net)} net already linked
                </>
              )}
            </div>
          </div>
          <Button
            disabled={linkSalaryMutation.isPending || addToPaymentMutation.isPending}
            onClick={async () => {
              try {
                if (candidate.paymentId === null) {
                  await linkSalaryMutation.mutateAsync({
                    statementId,
                    revisionId: candidate.revisionId,
                    periodStart: candidate.periodStart,
                  });
                  toast.success('Statement linked to salary period');
                } else {
                  await addToPaymentMutation.mutateAsync({
                    statementId,
                    paymentId: candidate.paymentId,
                  });
                  toast.success("Statement added to this month's pay");
                }
                onSuccess();
              } catch (error) {
                toast.error((error as Error).message);
              }
            }}
          >
            {candidate.paymentId === null ? 'Link salary' : 'Add to pay'}
          </Button>
        </div>
      ))}
      {emiCandidates?.map((candidate) => (
        <div
          key={candidate.id}
          className="hover:bg-muted/50 flex items-center justify-between gap-4 rounded-lg border p-4"
        >
          <div className="space-y-1">
            <div className="font-medium">{candidate.name}</div>
            <div className="text-muted-foreground text-sm">
              Instalment {candidate.installmentNo} of {candidate.tenure}
              {candidate.amount === null ? null : ` · ${formatCurrency(candidate.amount)}`}
              {candidate.scheduledDate === null ? null : (
                <>
                  {' '}
                  · due <ZonedDate value={candidate.scheduledDate} />
                </>
              )}
            </div>
          </div>
          <Button
            disabled={linkEmiMutation.isPending}
            onClick={async () => {
              try {
                await linkEmiMutation.mutateAsync({ emiId: candidate.id, statementId });
                toast.success('Statement linked successfully');
                onSuccess();
              } catch (error) {
                toast.error((error as Error).message);
              }
            }}
          >
            Link
          </Button>
        </div>
      ))}
      {recurringCandidates?.map((candidate) => (
        <div
          key={candidate.id}
          className="hover:bg-muted/50 flex items-center justify-between gap-4 rounded-lg border p-4"
        >
          <div className="space-y-1">
            <div className="font-medium">{candidate.name}</div>
            <div className="text-muted-foreground text-sm">
              {candidate.category} · {formatCurrency(Number(candidate.amount))} · due{' '}
              <ZonedDate value={candidate.scheduledDate} />
            </div>
          </div>
          <Button
            disabled={linkRecurringMutation.isPending}
            onClick={async () => {
              try {
                await linkRecurringMutation.mutateAsync({
                  recurringPaymentId: candidate.id,
                  statementId,
                });
                toast.success('Statement linked successfully');
                onSuccess();
              } catch (error) {
                toast.error((error as Error).message);
              }
            }}
          >
            Link
          </Button>
        </div>
      ))}
    </div>
  );
};
