import { CalendarDays, CalendarPlus, Check } from "lucide-react";
import { repaymentSchedule } from "@/lib/loans/repayment-calendar";
import { formatCurrency, formatDateUtc, formatTimeUtc } from "@/lib/utils/formatting";
import styles from "./RepaymentCalendar.module.css";

export function RepaymentCalendar({ loans, selectedId }: {
  loans: Parameters<typeof repaymentSchedule>[0];
  selectedId: string;
}) {
  const schedule = repaymentSchedule(loans, new Date());
  return (
    <section className="workspace-card workspace-card--full" aria-labelledby="repayment-schedule">
      <h2 id="repayment-schedule" className={`workspace-card-title ${styles.heading}`}>
        <CalendarDays size={19} aria-hidden /> Repayment calendar
      </h2>
      <p className="workspace-card-copy">
        Due dates for the loans shown on this page. Select a loan to review its balance.
      </p>
      <ul className={styles.list}>
        {schedule.map(({ id, principal, due, status, calendar }) => {
          const selected = selectedId === id;
          const label = "Loan #" + id.slice(0, 8);
          return (
            <li key={id} className={styles.row} data-selected={selected}>
              <div>
                {due && (
                  <time dateTime={due.toISOString()} className={styles.date}>
                    {formatDateUtc(due, { month: "short", day: "numeric", year: "numeric" })}
                    {" "}&middot; {formatTimeUtc(due, { hour: "2-digit", minute: "2-digit", hour12: false })} UTC
                  </time>
                )}
                <span className={styles.status} data-status={status}>{status}</span>
              </div>
              <div>
                <a className={styles.loan} aria-current={selected ? "true" : undefined}
                  href={`/dashboard/borrower/repay?loanId=${id}`}>
                  {label}
                  {selected && <span className={styles.selected}><Check size={14} aria-hidden /> Selected</span>}
                </a>
                <span className={styles.principal}>Principal {formatCurrency(principal)}</span>
              </div>
              {calendar && (
                <a className="workspace-button workspace-button--secondary"
                  href={`data:text/calendar;charset=utf-8,${encodeURIComponent(calendar)}`}
                  download="steller-repayment.ics" aria-label={`Add to calendar for ${label}`}>
                  <CalendarPlus size={16} aria-hidden /> Add to calendar
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {schedule.some((entry) => entry.calendar) && (
        <p className="workspace-card-copy">
          Import the .ics file into your calendar for a reminder. It won&rsquo;t update automatically
          after a payment or a due date change.
        </p>
      )}
    </section>
  );
}
