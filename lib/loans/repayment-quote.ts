import { formatNumber } from "@/lib/utils/formatting";

export type RepaymentQuote = {
  principal: number;
  interest: number;
  platformFee: number;
  platformFeePct: number;
  platformWallet: string | null;
  totalDue: number;
  alreadyPaid: number;
  remainingDue: number;
  durationDays: number;
  aprPct: number;
};

export function formatRepayment(value: number) {
  return formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 7 }) + " XLM";
}

// The server settles the full-term balance. Hypothetical early-interest
// estimates must never feed a payment operation.
export function readRepaymentQuote(data: { loanId?: string; breakdown?: RepaymentQuote }, id: string) {
  const quote = data?.breakdown;
  if (data?.loanId !== id || !quote || ![
    quote.principal, quote.interest, quote.platformFee, quote.platformFeePct, quote.totalDue,
    quote.alreadyPaid, quote.remainingDue, quote.durationDays, quote.aprPct,
  ].every((n) => Number.isFinite(n) && n >= 0) || quote.totalDue <= 0 ||
    Math.abs(quote.principal + quote.interest + quote.platformFee - quote.totalDue) > 1e-7 ||
    Math.abs(Math.max(0, quote.totalDue - quote.alreadyPaid) - quote.remainingDue) > 1e-7) {
    throw new Error("Could not verify the repayment quote. Please refresh.");
  }
  return quote;
}

export function quoteChanged(current: RepaymentQuote, next: RepaymentQuote) {
  return current.remainingDue !== next.remainingDue || current.totalDue !== next.totalDue ||
    current.platformFee !== next.platformFee || current.platformWallet !== next.platformWallet ||
    current.interest !== next.interest || current.principal !== next.principal ||
    current.aprPct !== next.aprPct || current.durationDays !== next.durationDays ||
    current.platformFeePct !== next.platformFeePct || current.alreadyPaid !== next.alreadyPaid;
}

export function quarterPayment(remaining: number) {
  return Number((remaining / 4).toFixed(7));
}
