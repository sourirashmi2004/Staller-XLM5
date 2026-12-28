import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BorrowerLoansPage from "@/app/dashboard/borrower/loans/page";
import BorrowerRepayPage from "@/app/dashboard/borrower/repay/page";

const { recent, lookup } = vi.hoisted(() => ({ recent: vi.fn(), lookup: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/db/queries", () => ({
  getBorrowerLoans: recent,
  getBorrowerLoanById: lookup,
  getProfile: async () => null,
}));
vi.mock("@/lib/auth/session", () => ({
  requireAuthenticatedUser: async () => ({ user: { id: "current-borrower" } }),
}));
vi.mock("@/lib/dashboard/metrics", () => ({
  getBorrowerDashboardMetrics: async () => ({}),
  presentBorrowerMetrics: () => [],
}));
vi.mock("@/components/dashboard/WorkspaceFrame", () => ({
  WorkspaceFrame: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/dashboard/borrower/BorrowerForms", () => ({ BorrowerForms: () => null }));
vi.mock("@/components/dashboard/borrower/BorrowerRepayWidget", () => ({
  BorrowerRepayWidget: ({ loan }: { loan: { id: string } }) => "pay:" + loan.id,
}));

const active = {
  id: "aaaaaaaa-1111-4111-8111-111111111111",
  status: "active", principal_amount: "100", funded_amount: "100",
};
const other = { ...active, id: "bbbbbbbb-1111-4111-8111-111111111111" };

async function render(loanId?: string | string[]) {
  return renderToStaticMarkup(await BorrowerRepayPage({ searchParams: Promise.resolve({ loanId }) }));
}

describe("Borrower repayment links", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recent.mockResolvedValue([active]);
    lookup.mockResolvedValue(null);
  });

  it("defaults to a current loan only when the URL omits loanId", async () => {
    expect(await render()).toContain("pay:" + active.id);
    expect(await render(active.id)).toContain("pay:" + active.id);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("never substitutes a different loan for invalid or ambiguous links", async () => {
    for (const id of ["", "invalid", [active.id, other.id]]) {
      const html = await render(id);
      expect(html).not.toContain("pay:");
      expect(html).toContain("View active loans");
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("does not accept a settled or missing loan", async () => {
    recent.mockResolvedValue([active, { ...other, status: "repaid" }]);
    expect(await render(other.id)).not.toContain("pay:");
    recent.mockResolvedValue([active]);
    expect(await render(other.id)).not.toContain("pay:");
  });

  it("waits for approved loans to be fully funded before showing repayment", async () => {
    recent.mockResolvedValue([{ ...active, status: "approved", funded_amount: "40" }]);
    expect(await render(active.id)).not.toContain("pay:");
    recent.mockResolvedValue([{ ...active, status: "approved" }]);
    expect(await render(active.id)).toContain("pay:" + active.id);
  });

  it("links each funded loan from the application page to the wallet flow", async () => {
    recent.mockResolvedValue([
      active, { ...other, status: "funded" },
      { ...active, id: "partial", status: "approved", funded_amount: "25" },
      { ...active, id: "settled", status: "repaid" },
    ]);
    const html = renderToStaticMarkup(await BorrowerLoansPage());
    expect(html).toContain("/dashboard/borrower/repay?loanId=" + active.id);
    expect(html).toContain("/dashboard/borrower/repay?loanId=" + other.id);
    expect(html).not.toContain("loanId=partial");
    expect(html).not.toContain("loanId=settled");
  });

  it("orders deadlines without changing the selected loan and excludes settled loans", async () => {
    recent.mockResolvedValue([
      { ...active, due_at: "2099-05-10T15:30:00Z" },
      { ...other, due_at: "2099-05-01T12:00:00Z" },
      { ...active, id: "closed", status: "repaid", due_at: "2099-05-11T00:00:00Z" },
    ]);
    const html = await render(active.id);
    expect(html).toContain("pay:" + active.id);
    expect(html.indexOf("2099-05-01T12:00:00.000Z")).toBeLessThan(html.indexOf("2099-05-10T15:30:00.000Z"));
    expect(html).toContain("15:30 UTC");
    expect(html.match(/download="steller-repayment.ics"/g)).toHaveLength(2);
    expect(html).not.toContain("Add to calendar for Loan #closed");
  });

  it("retrieves a requested older loan for the authenticated borrower", async () => {
    lookup.mockResolvedValue(other);
    const html = await render(other.id.toUpperCase());
    expect(lookup).toHaveBeenCalledWith(expect.anything(), "current-borrower", other.id);
    expect(html).toContain("pay:" + other.id);
    expect(html).not.toContain("pay:" + active.id);
  });
});
