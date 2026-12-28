"use client";
import { BRAND_NAME } from "@/lib/brand";
import { PAYMENT_MEMO } from "@/lib/stellar/verify-payment";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  getConnectedWallet,
  getWalletProviderLabel,
  signTransactionWithWallet,
} from "@/lib/stellar/wallet";
import { formatDateUtc, formatTimeUtc } from "@/lib/utils/formatting";
import {
  splitRepaymentAcrossLenders,
  type LenderContribution,
} from "@/lib/loans/funding";
import {
  formatRepayment,
  quarterPayment,
  quoteChanged,
  readRepaymentQuote,
  type RepaymentQuote,
} from "@/lib/loans/repayment-quote";

interface RepaymentRecord {
  id: string;
  amount: number;
  created_at: string;
  repayment_id: string;
}

interface SuccessData {
  amount: number;
  repaymentId: string;
  txHash: string;
}

type Step =
  | "idle"
  | "preflight"
  | "connecting"
  | "building"
  | "signing"
  | "submitting"
  | "recording";

function SuccessOverlay({
  data,
  onClose,
}: {
  data: SuccessData;
  onClose: () => void;
}) {
  return (
    <div
      className="borrower-success-overlay"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "color-mix(in srgb, var(--fg) 55%, transparent)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
        animation: "fadeIn 0.2s ease",
      }}
    >
      <div
        className="borrower-success-card"
        style={{
          background: "var(--surface)",
          borderRadius: "1.25rem",
          padding: "2.5rem 2rem",
          maxWidth: "420px",
          width: "100%",
          boxShadow: "0 25px 60px rgba(0,0,0,0.2)",
          textAlign: "center",
          animation: "slideUp 0.25s ease",
        }}
      >
        <div
          style={{ fontSize: "3.5rem", marginBottom: "0.75rem", lineHeight: 1 }}
        >
          ✅
        </div>
        <h2
          style={{
            fontSize: "1.3rem",
            fontWeight: 800,
            color: "var(--fg)",
            margin: "0 0 0.5rem",
          }}
        >
          On-chain Payment Successful!
        </h2>
        <p
          style={{
            color: "var(--fg-muted)",
            fontSize: "0.9rem",
            margin: "0 0 0.25rem",
          }}
        >
          <strong style={{ color: "var(--accent)" }}>
            {formatRepayment(data.amount)}
          </strong>{" "}
          has been sent and recorded.
        </p>

        {data.txHash && (
          <a
            href={`https://stellar.expert/explorer/testnet/tx/${data.txHash}`}
            target="_blank"
            rel="noreferrer"
            style={{
              display: "inline-block",
              margin: "0.5rem 0 1.5rem",
              color: "var(--primary)",
              fontSize: "0.85rem",
              fontWeight: 700,
            }}
          >
            View on Stellar ↗
          </a>
        )}

        <div
          className="borrower-success-actions"
          style={{ display: "flex", gap: "0.75rem", justifyContent: "center" }}
        >
          <button
            onClick={onClose}
            style={{
              flex: 1,
              padding: "0.7rem 1.25rem",
              background: "linear-gradient(135deg,var(--primary),var(--primary-hover))",
              color: "var(--primary-fg)",
              border: "none",
              borderRadius: "0.6rem",
              fontSize: "0.9rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Done
          </button>
        </div>

        <p style={{ marginTop: "1rem", fontSize: "0.75rem", color: "var(--fg-subtle)" }}>
          📋 Repayment recorded in {BRAND_NAME} ledger. Your trust score has been
          updated.
        </p>
      </div>
      <style>{`
        @keyframes fadeIn { from { opacity:0 } to { opacity:1 } }
        @keyframes slideUp { from { transform:translateY(24px); opacity:0 } to { transform:translateY(0); opacity:1 } }
      `}</style>
    </div>
  );
}

const STEP_LABELS: Record<Step, string> = {
  idle: "",
  preflight: "Fetching details...",
  connecting: "Connecting wallet...",
  building: "Building TX...",
  signing: "Waiting for signature...",
  submitting: "Submitting to network...",
  recording: "Recording repayment...",
};

export function BorrowerRepayWidget({ loan }: {
  loan: { id: string; due_at: string | null };
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("idle");
  const [customAmount, setCustomAmount] = useState("");
  const [error, setError] = useState("");
  const [successData, setSuccessData] = useState<SuccessData | null>(null);
  const [repayments, setRepayments] = useState<RepaymentRecord[]>([]);
  const [quote, setQuote] = useState<RepaymentQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [activeWalletLabel, setActiveWalletLabel] = useState("wallet");

  const fetchRepayments = useCallback(async () => {
    try {
      const res = await fetch(`/api/loans/repayments?loanId=${loan.id}`);
      if (res.ok) {
        const json = await res.json();
        setRepayments(json.repayments ?? []);
      }
    } catch {
      /* non-fatal */
    }
  }, [loan.id]);

  const fetchPreflight = useCallback(async () => {
    setQuote(null);
    setQuoteError("");
    try {
      const res = await fetch(`/api/loans/repay/preflight?loanId=${loan.id}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setQuote(readRepaymentQuote(await res.json(), loan.id));
    } catch {
      setQuoteError("Payment details unavailable. Refresh the quote before paying.");
    }
  }, [loan.id]);

  useEffect(() => {
    fetchRepayments();
    fetchPreflight();
  }, [fetchRepayments, fetchPreflight]);

  const handleRepayOnChain = async (amount: number) => {
    if (!quote || amount <= 0 || amount > quote.remainingDue || !Number.isFinite(amount)) return;
    setError("");
    setStep("preflight");

    try {
      // 1. Fetch preflight to get lender address
      const prefRes = await fetch(
        `/api/loans/repay/preflight?loanId=${loan.id}`, { cache: "no-store" },
      );
      const prefData = await prefRes.json();
      if (!prefRes.ok)
        throw new Error(prefData.error ?? "Failed to fetch repayment details");

      const fresh = readRepaymentQuote(prefData, loan.id);
      if (quoteChanged(quote, fresh)) {
        setQuote(fresh);
        setCustomAmount("");
        throw new Error("The repayment quote changed. Review the new amounts before signing.");
      }

      const lenderAddress = prefData.lenderAddress;
      const platformWallet = prefData.breakdown.platformWallet;

      if (!lenderAddress)
        throw new Error("Could not find lender wallet structure!");

      // A loan may have been filled by several lenders (Issue #269); each is
      // owed a slice of this repayment. Older responses carry only a single
      // lenderAddress, so fall back to treating that as the sole contributor.
      const lenderContributions: LenderContribution[] =
        Array.isArray(prefData.lenders) && prefData.lenders.length > 0
          ? prefData.lenders.map(
              (entry: { address: string; lenderUserId?: string; contribution?: number }) => ({
                lenderId: String(entry.lenderUserId ?? ""),
                address: String(entry.address),
                contribution: Number(entry.contribution ?? 0),
              }),
            )
          : [{ lenderId: "", address: String(lenderAddress), contribution: 1 }];

      // 2. Wallet Connection
      setStep("connecting");
      const wallet = await getConnectedWallet();
      setActiveWalletLabel(getWalletProviderLabel(wallet.provider));
      const borrowerAddress = wallet.address;
      if (prefData.borrowerAddress && borrowerAddress !== prefData.borrowerAddress) {
        throw new Error("Connect the wallet linked to this borrower account before signing.");
      }

      // 3. Build the Transaction
      setStep("building");
      const { TransactionBuilder, Networks, Operation, Asset, Memo, Account } =
        await import("@stellar/stellar-sdk");
      const horizonUrl =
        process.env.NEXT_PUBLIC_STELLAR_HORIZON_URL ??
        "https://horizon-testnet.stellar.org";

      const accountRes = await fetch(
        `${horizonUrl}/accounts/${borrowerAddress}`,
      );
      if (!accountRes.ok)
        throw new Error("Your account needs to be funded on Stellar testnet.");
      const accountData = await accountRes.json();
      const account = new Account(borrowerAddress, accountData.sequence);

      const builder = new TransactionBuilder(account, {
        fee: "10000",
        networkPassphrase: Networks.TESTNET,
      });

      const totalDueGross = prefData.breakdown.totalDue;
      const platformFee = prefData.breakdown.platformFee;

      // Work out what goes to the lenders vs. the platform, then split the
      // lender portion pro-rata across everyone who funded the loan.
      let lenderCut = amount;
      let platformCut = 0;

      if (platformWallet && platformFee > 0 && totalDueGross > 0) {
        // Split proportionally based on what they are paying right now
        const ratio = amount / totalDueGross;
        platformCut = +(platformFee * ratio).toFixed(7);
        lenderCut = +(amount - platformCut).toFixed(7);
      }

      const payouts = splitRepaymentAcrossLenders(lenderCut, lenderContributions);

      if (payouts.length === 0) {
        throw new Error("Could not determine how to split this repayment.");
      }

      for (const payout of payouts) {
        builder.addOperation(
          Operation.payment({
            destination: payout.address,
            asset: Asset.native(),
            amount: payout.payout.toFixed(7),
          }),
        );
      }

      if (platformCut > 0 && platformWallet) {
        builder.addOperation(
          Operation.payment({
            destination: platformWallet,
            asset: Asset.native(),
            amount: platformCut.toFixed(7),
          }),
        );
      }

      builder.addMemo(Memo.text(PAYMENT_MEMO.repay(loan.id)));
      builder.setTimeout(180);

      const tx = builder.build();
      const txXdr = tx.toXdr();

      // 4. Sign
      setStep("signing");
      const signResult = await signTransactionWithWallet({
        xdr: txXdr,
        networkPassphrase: Networks.TESTNET,
        address: borrowerAddress,
        provider: wallet.provider,
      });

      // 5. Submit
      setStep("submitting");
      const submitRes = await fetch(`${horizonUrl}/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `tx=${encodeURIComponent(signResult.signedTxXdr)}`,
      });

      const submitData = await submitRes.json();
      if (!submitRes.ok || !submitData.hash) {
        throw new Error(
          `Stellar submission failed: ${submitData?.detail ?? "Unknown error"}`,
        );
      }
      const txHash: string = submitData.hash;

      // 6. Record on Steller-XLM
      setStep("recording");
      const apiRes = await fetch("/api/loans/repay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loanId: loan.id,
          amount,
          txHash,
          borrowerAddress,
        }),
      });
      const apiJson = await apiRes.json();
      if (!apiRes.ok)
        throw new Error(apiJson.error ?? "Failed to record payment");

      setSuccessData({
        amount,
        repaymentId: apiJson.repayment?.id ?? loan.id,
        txHash,
      });
      setCustomAmount("");
      fetchRepayments();
      if (apiJson.loanStatus === "repaid") {
        setQuote({ ...fresh, alreadyPaid: fresh.totalDue, remainingDue: 0 });
      } else {
        fetchPreflight();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setStep("idle");
    }
  };

  const handleClose = () => {
    setSuccessData(null);
    router.refresh();
  };

  const isBusy = step !== "idle";
  if (!quote) {
    return (
      <article className="workspace-card workspace-card--full">
        {successData && <SuccessOverlay data={successData} onClose={handleClose} />}
        <h2 className="workspace-card-title">Loan #{loan.id.slice(0, 8)}</h2>
        {quoteError ? (
          <>
            <p role="alert">{quoteError}</p>
            <button type="button" onClick={fetchPreflight}>Refresh quote</button>
          </>
        ) : <p role="status">Loading repayment details...</p>}
      </article>
    );
  }

  const effectiveDueAmount = quote.remainingDue;
  const quarter = quarterPayment(effectiveDueAmount);
  const pct = effectiveDueAmount === 0 ? 100 : Math.min(99, Math.floor(100 * quote.alreadyPaid / quote.totalDue));
  return (
    <>
      {successData && <SuccessOverlay data={successData} onClose={handleClose} />}
      <article className="workspace-card workspace-card--full">
        <div className="borrower-repay-header" style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
          <div>
            <h2 className="workspace-card-title">Loan #{loan.id.slice(0, 8)}</h2>
            <p className="workspace-card-copy">Due {loan.due_at ? formatDateUtc(loan.due_at) : "date unavailable"}</p>
          </div>
          <div aria-live="polite">
            <span style={{ color: "var(--fg-muted)", fontSize: "0.85rem" }}>Remaining balance</span>
            <strong style={{ display: "block", fontSize: "1.25rem" }}>{formatRepayment(effectiveDueAmount)}</strong>
          </div>
        </div>
        <details style={{ margin: "1rem 0", padding: "1rem", background: "var(--surface-2)", borderRadius: "0.75rem" }}>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>Payment breakdown</summary>
          <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.5rem", fontSize: "0.875rem" }}>
            <dt>Principal</dt><dd style={{ margin: 0 }}>{formatRepayment(quote.principal)}</dd>
            <dt>Interest ({quote.aprPct}% APR, {quote.durationDays} days)</dt><dd style={{ margin: 0 }}>{formatRepayment(quote.interest)}</dd>
            <dt>Platform fee ({quote.platformFeePct}%)</dt><dd style={{ margin: 0 }}>{formatRepayment(quote.platformFee)}</dd>
            <dt>Total due</dt><dd style={{ margin: 0 }}>{formatRepayment(quote.totalDue)}</dd>
            <dt>Already paid</dt><dd style={{ margin: 0 }}>{formatRepayment(quote.alreadyPaid)}</dd>
          </dl>
          <p className="workspace-card-copy">The balance includes full-term interest. Your wallet shows the network fee separately.</p>
        </details>
        {error && <p role="alert" style={{ color: "var(--danger)" }}>{error}</p>}

        {/* Progress bar */}
        <div style={{ marginBottom: "1.5rem" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "0.75rem",
              color: "var(--fg-subtle)",
              marginBottom: "0.4rem",
            }}
          >
            <span>
              Repaid:{" "}
              <strong style={{ color: "var(--accent)" }}>
                {formatRepayment(quote.alreadyPaid)}
              </strong>
            </span>
            <span style={{ fontWeight: 700 }}>{pct}%</span>
          </div>
          <div
            style={{
              height: "10px",
              borderRadius: "9999px",
              background: "var(--surface-2)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${pct}%`,
                background: "linear-gradient(90deg,var(--primary),var(--accent))",
                borderRadius: "9999px",
                transition: "width 0.5s ease",
              }}
            />
          </div>
        </div>

        {effectiveDueAmount > 0 ? (
          <>
            {/* Quick pay buttons */}
            <div
              className="borrower-repay-actions"
              style={{
                display: "flex",
                gap: "0.75rem",
                marginBottom: "1rem",
                flexWrap: "wrap",
              }}
            >
              <button
                onClick={() => handleRepayOnChain(effectiveDueAmount)}
                disabled={isBusy}
                style={{
                  flex: 2,
                  minWidth: "160px",
                  padding: "0.75rem 1.25rem",
                  background: isBusy
                    ? "var(--primary-muted)"
                    : "linear-gradient(135deg,var(--primary),var(--primary-hover))",
                  color: "var(--fg)",
                  border: "none",
                  borderRadius: "0.6rem",
                  fontSize: "0.9rem",
                  fontWeight: 800,
                  cursor: isBusy ? "not-allowed" : "pointer",
                  boxShadow: isBusy
                    ? "none"
                    : "0 4px 14px color-mix(in srgb, var(--primary) 40%, transparent)",
                  transition: "all 0.2s ease",
                  letterSpacing: "0.01em",
                }}
              >
                {isBusy
                  ? step === "connecting"
                    ? `Connecting ${activeWalletLabel}...`
                    : STEP_LABELS[step]
                  : `Pay full balance - ${formatRepayment(effectiveDueAmount)}`}
              </button>
              <button
                onClick={() => handleRepayOnChain(quarter)}
                disabled={isBusy || quarter === 0}
                style={{
                  flex: 1,
                  minWidth: "110px",
                  padding: "0.75rem 1rem",
                  background: "var(--surface)",
                  color: "var(--primary)",
                  border: "2px solid color-mix(in srgb, var(--primary) 35%, transparent)",
                  borderRadius: "0.6rem",
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  cursor: isBusy ? "not-allowed" : "pointer",
                  transition: "border-color 0.2s",
                }}
              >
                Pay 25% ({formatRepayment(quarter)})
              </button>
            </div>

            {/* Custom amount */}
            <div
              className="borrower-repay-custom-row"
              style={{ display: "flex", gap: "0.5rem", alignItems: "stretch" }}
            >
              <input
                type="number"
                aria-label="Custom repayment amount in XLM"
                step="0.01"
                min="0.01"
                max={effectiveDueAmount}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder={`Custom amount (max ${formatRepayment(effectiveDueAmount)})`}
                disabled={isBusy || effectiveDueAmount < 0.01}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "0.7rem 0.9rem",
                  border: "2px solid var(--border)",
                  borderRadius: "0.6rem",
                  fontSize: "0.875rem",
                  outline: "none",
                  transition: "border-color 0.2s",
                }}
                onFocus={(e) => (e.target.style.borderColor = "var(--primary)")}
                onBlur={(e) => (e.target.style.borderColor = "var(--border)")}
              />
              <button
                onClick={() => {
                  const n = parseFloat(customAmount);
                  if (!Number.isFinite(n) || n < 0.01 || n > effectiveDueAmount || Number(n.toFixed(2)) !== n) {
                    setError(
                      `Enter an amount with up to two decimals between 0.01 and ${formatRepayment(effectiveDueAmount)}`,
                    );
                    return;
                  }
                  setError("");
                  handleRepayOnChain(n);
                }}
                disabled={isBusy || !customAmount}
                style={{
                  padding: "0.7rem 1.5rem",
                  background:
                    customAmount && !isBusy
                      ? "linear-gradient(135deg,var(--primary),var(--primary-hover))"
                      : "var(--border)",
                  color: customAmount && !isBusy ? "var(--surface)" : "var(--fg-subtle)",
                  border: "none",
                  borderRadius: "0.6rem",
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  cursor: isBusy || !customAmount ? "not-allowed" : "pointer",
                  transition: "all 0.2s ease",
                  whiteSpace: "nowrap",
                }}
              >
                Pay Custom
              </button>
            </div>


          </>
        ) : (
          <div
            style={{
              textAlign: "center",
              padding: "1rem 0",
              color: "var(--accent)",
              fontWeight: 700,
              fontSize: "1rem",
            }}
          >
            🎉 Loan fully repaid! Your trust score has been updated.
          </div>
        )}

        {/* Repayment History */}
        {repayments.length > 0 && (
          <div
            style={{
              marginTop: "1.5rem",
              paddingTop: "1.25rem",
              borderTop: "1px solid var(--surface-2)",
            }}
          >
            <h3
              style={{
                fontSize: "0.82rem",
                fontWeight: 700,
                color: "var(--fg-muted)",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                marginBottom: "0.75rem",
              }}
            >
              Payment History
            </h3>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "0.5rem",
              }}
            >
              {repayments.map((r) => (
                <div
                  key={r.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "0.6rem 0.85rem",
                    borderRadius: "0.5rem",
                    background: "color-mix(in srgb, var(--accent) 5%, transparent)",
                    border: "1px solid color-mix(in srgb, var(--accent) 15%, transparent)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "0.1rem",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.82rem",
                        fontWeight: 700,
                        color: "var(--accent)",
                      }}
                    >
                      +{formatRepayment(Number(r.amount))} repaid
                    </span>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        color: "var(--fg-subtle)",
                        fontFamily: "monospace",
                      }}
                    >
                      ID: {r.repayment_id.slice(0, 16)}…
                    </span>
                  </div>
                  <span
                    style={{
                      fontSize: "0.75rem",
                      color: "var(--fg-subtle)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {formatDateUtc(r.created_at)}{" "}
                    {formatTimeUtc(r.created_at)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <style jsx>{`
          @media (max-width: 560px) {
            .borrower-success-overlay {
              align-items: flex-end;
              padding: 0.75rem;
            }

            .borrower-success-card {
              width: 100% !important;
              max-width: none !important;
              max-height: calc(100dvh - 1.5rem);
              overflow-y: auto;
              padding: 1.3rem 1rem !important;
              border-radius: 1rem !important;
            }

            .borrower-success-actions {
              flex-direction: column;
            }

            .borrower-success-actions > button {
              width: 100%;
            }

            .borrower-repay-header {
              flex-direction: column;
              gap: 0.75rem;
            }

            .borrower-repay-actions {
              flex-direction: column;
            }

            .borrower-repay-actions > button {
              width: 100%;
              min-width: 0 !important;
            }

            .borrower-repay-custom-row {
              flex-direction: column;
            }

            .borrower-repay-custom-row > input,
            .borrower-repay-custom-row > button {
              width: 100%;
            }
          }
        `}</style>
      </article>
    </>
  );
}
