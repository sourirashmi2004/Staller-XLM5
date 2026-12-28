import { WorkspaceFrame } from "@/components/dashboard/WorkspaceFrame";
import { BorrowerForms } from "@/components/dashboard/borrower/BorrowerForms";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { getBorrowerDashboardMetrics, presentBorrowerMetrics } from "@/lib/dashboard/metrics";
import { borrowerNavLinks } from "@/lib/dashboard/borrower-links";
import { getDb } from "@/lib/db/client";
import { getBorrowerLoans, getProfile } from "@/lib/db/queries";
import { formatCurrency, formatDateUtc } from "@/lib/utils/formatting";
import { getFundingProgress } from "@/lib/loans/funding";

export default async function BorrowerLoansPage() {
  const { user } = await requireAuthenticatedUser("borrower");
  const metrics  = await getBorrowerDashboardMetrics(user.id);

  const db = getDb();
  const [loans, profile] = await Promise.all([getBorrowerLoans(db, user.id, 20), getProfile(db, user.id)]);

  // Funding progress drives the status shown to the borrower (Issue #269).
  // A request is only "funded" once contributions cover the full principal —
  // a partially filled loan stays "requested" and is NOT repayable yet.
  const normalizedLoans = loans.map((loan) => {
    const status = String(loan.status ?? "requested");
    const progress = getFundingProgress(loan.principal_amount, loan.funded_amount);
    const effectiveStatus =
      (status === "requested" || status === "approved") && progress.isFullyFunded ? "funded" : status;

    return {
      id: loan.id,
      status: effectiveStatus,
      principal_amount: progress.principal,
      funded_amount: progress.funded,
      repaid_amount: Number(loan.repaid_amount),
      due_at: loan.due_at,
      created_at: loan.created_at,
    };
  });

  const isKycVerified = profile?.kyc_status === "verified";
  const canApplyLoan  = isKycVerified;
  const maxLoanAmount = canApplyLoan ? metrics.availableCredit : 0;

  const activeLoans = normalizedLoans.filter((loan) => ["active", "funded"].includes(loan.status));

  return (
    <WorkspaceFrame
      roleLabel="Borrower Dashboard"
      heading="Apply for a Loan"
      description="Submit a new loan request or make a repayment on your active loan."
      email={user.email ?? null}
      userName={String(user.fullName ?? profile?.full_name ?? "")}
      metrics={presentBorrowerMetrics(metrics)}
      currentPath="/dashboard/borrower/loans"
      links={borrowerNavLinks}
    >
      <div className="workspace-stack">
        {!canApplyLoan && (
          <article className="workspace-card workspace-card--full" style={{ background: "color-mix(in srgb, var(--warning) 4%, transparent)", borderColor: "color-mix(in srgb, var(--warning) 25%, transparent)" }}>
            <h2 className="workspace-card-title">⚠️ KYC Required</h2>
            <p className="workspace-card-copy" style={{ marginTop: "0.4rem" }}>
              Your KYC status is currently <strong>{profile?.kyc_status ?? "pending"}</strong>.{" "}
              {profile?.kyc_status === "submitted"
                ? "Your documents are under admin review. You'll be notified once approved."
                : "Please complete your profile and submit government ID to apply for loans."}
            </p>
            <a href="/dashboard/borrower/profile" style={{ display: "inline-block", marginTop: "0.75rem", fontSize: "0.82rem", color: "var(--primary)", fontWeight: 600 }}>
              Go to Profile →
            </a>
          </article>
        )}

        <BorrowerForms
          canApplyLoan={canApplyLoan}
          maxLoanAmount={maxLoanAmount}
          loans={normalizedLoans}
        />

        {activeLoans.length > 0 && (
          <article className="workspace-card workspace-card--full">
            <h2 className="workspace-card-title">Make a repayment</h2>
            <p className="workspace-card-copy">Choose a loan to review the balance and sign with your wallet.</p>
            {activeLoans.map((loan) => (
              <div key={loan.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginTop: "1rem" }}>
                <div>
                  <strong>Loan #{loan.id.slice(0, 8)}</strong>
                  <p className="workspace-card-copy">
                    Principal {formatCurrency(loan.principal_amount)}
                    {loan.due_at && <> &middot; Due {formatDateUtc(loan.due_at)}</>}
                  </p>
                </div>
                <a
                  className="workspace-button workspace-button--primary"
                  href={`/dashboard/borrower/repay?loanId=${loan.id}`}
                  aria-label={`Review repayment for loan ${loan.id.slice(0, 8)}`}
                >
                  Review repayment
                </a>
              </div>
            ))}
          </article>
        )}
      </div>
    </WorkspaceFrame>
  );
}
