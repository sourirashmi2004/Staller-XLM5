import { describe, expect, it } from "vitest";
import { formatRepayment, quarterPayment, quoteChanged, readRepaymentQuote } from "@/lib/loans/repayment-quote";

const quote = {
  principal: 100, interest: 4, platformFee: 2.5, platformFeePct: 2.5,
  platformWallet: "treasury", totalDue: 106.5, alreadyPaid: 100,
  remainingDue: 6.5, durationDays: 365, aprPct: 4,
};

describe("repayment quote", () => {
  it("keeps fees and full interest in the outstanding balance even after principal is paid", () => {
    const breakdown = { ...quote, earlyRepayment: { adjustedRemainingDue: 3 } };
    const result = readRepaymentQuote({ loanId: "a", breakdown }, "a");
    expect(result.remainingDue).toBe(6.5);
    expect(result.platformFeePct).toBe(2.5);
  });

  it("rejects wrong loans and inconsistent or missing balances", () => {
    expect(() => readRepaymentQuote({ loanId: "b", breakdown: quote }, "a")).toThrow();
    expect(() => readRepaymentQuote({ loanId: "a" }, "a")).toThrow();
    for (const remainingDue of [0, 100, -5, NaN, Infinity]) {
      expect(() => readRepaymentQuote({ loanId: "a", breakdown: { ...quote, remainingDue } }, "a")).toThrow();
    }
  });

  it("requires another review if terms or destination change before signing", () => {
    expect(quoteChanged(quote, { ...quote })).toBe(false);
    for (const change of [{ remainingDue: 5 }, { platformFee: 1 }, { platformWallet: "other" }]) {
      expect(quoteChanged(quote, { ...quote, ...change })).toBe(true);
    }
  });

  it("shows exact sub-cent amounts and never rounds a quarter up to a cent", () => {
    expect(formatRepayment(0.0000001)).toBe("0.0000001 XLM");
    expect(quarterPayment(0.001)).toBe(0.00025);
    expect(quarterPayment(0.0000001)).toBe(0);
  });
});
