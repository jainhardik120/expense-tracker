export type StatementAttributes = {
  emiId?: string;
  installmentNo?: number;
  recurringPaymentId?: string;
  salaryPaymentId?: string;
  interestPeriodStart?: string;
  interestPeriodEnd?: string;
};

export type EmiSplit = { friendId: string; percentage: string };

export type EmiAttributes = { splits?: EmiSplit[] };

export type SmsAttributes = { statementId?: string };

export type AttachmentReading = {
  amount: number | null;
  date: string | null;
  time: string | null;
  cardLast4: string | null;
  reference: string | null;
  merchant: string | null;
  capturedAt: string | null;
};
