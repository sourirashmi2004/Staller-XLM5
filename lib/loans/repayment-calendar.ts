import { createHash } from "node:crypto";

type ScheduledLoan = {
  id: string;
  due_at: string | null;
  principal_amount: string | number;
};

const HOUR = 60 * 60 * 1000;

function calendarDate(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// Calendar apps may sync to shared devices. Keep loan IDs, amounts,
// wallet addresses and authenticated dashboard URLs out of the export.
function reminder(loanId: string, due: Date, now: Date) {
  const uid = createHash("sha256").update("repayment:" + loanId).digest("hex");
  const left = due.getTime() - now.getTime();
  const trigger = left > 24 * HOUR ? "-P1D" : left > HOUR ? "-PT1H" : "PT0S";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Steller-XLM//Repayment calendar//EN",
    "BEGIN:VEVENT",
    "UID:" + uid,
    "DTSTAMP:" + calendarDate(now),
    "DTSTART:" + calendarDate(due),
    "SUMMARY:Steller-XLM repayment due",
    "CLASS:PRIVATE",
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Review your Steller-XLM repayment",
    "TRIGGER:" + trigger,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

// The caller passes only loans eligible for repayment. Sorting never changes
// which loan is selected for signing.
export function repaymentSchedule(loans: readonly ScheduledLoan[], now: Date) {
  return loans.map((loan) => {
    const timestamp = loan.due_at ? Date.parse(loan.due_at) : NaN;
    const due = Number.isFinite(timestamp) ? new Date(timestamp) : null;
    const left = timestamp - now.getTime();
    const status = !due ? "No due date" : left <= 0 ? "Overdue" :
      left <= 48 * HOUR ? "Due within 48h" : "Upcoming";
    return {
      id: loan.id,
      principal: Number(loan.principal_amount),
      due,
      status,
      calendar: due && left > 0 ? reminder(loan.id, due, now) : null,
    };
  }).sort((a, b) => {
    if (!a.due) return b.due ? 1 : 0;
    return b.due ? a.due.getTime() - b.due.getTime() : -1;
  });
}
