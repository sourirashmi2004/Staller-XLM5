import { describe, expect, it } from "vitest";
import { repaymentSchedule } from "@/lib/loans/repayment-calendar";

const now = new Date("2026-12-31T23:00:00Z");
const loan = { id: "private-id", due_at: "2027-01-02T12:30:00+05:30", principal_amount: "12345" };

describe("Repayment calendar", () => {
  it("keeps overdue and undated entries visible without scheduling past alarms", () => {
    const loans = [null, loan.due_at, "invalid", now.toISOString(), "2026-12-01T00:00:00Z"]
      .map((due_at, i) => ({ ...loan, due_at, id: String(i) }));
    const entries = repaymentSchedule(loans, now);
    expect(entries.map((entry) => entry.status)).toEqual([
      "Overdue", "Overdue", "Due within 48h", "No due date", "No due date",
    ]);
    expect(entries.filter((entry) => entry.calendar).map((entry) => entry.id)).toEqual(["1"]);
    expect(loans[0].due_at).toBeNull();
  });

  it("emits a private calendar event in UTC with a stable opaque identifier", () => {
    const event = repaymentSchedule([loan], now)[0].calendar!;
    expect(event).toContain("DTSTAMP:20261231T230000Z\r\nDTSTART:20270102T070000Z");
    expect(event).toContain("CLASS:PRIVATE");
    expect(event).toContain("TRIGGER:-P1D");
    expect(event).toMatch(/END:VCALENDAR\r\n$/);
    expect(event.split("\r\n").every(line => line.length <= 75)).toBe(true);
    expect(event).not.toContain(loan.id);
    expect(event).not.toContain(loan.principal_amount);
    const uid = (calendar: string) => calendar.match(/UID:[a-f0-9]{64}/)?.[0];
    expect(uid(event)).toBeDefined();
    expect(uid(repaymentSchedule([loan], new Date("2027-01-01"))[0].calendar!)).toBe(uid(event));
    expect(uid(repaymentSchedule([{ ...loan, id: "second" }], now)[0].calendar!)).not.toBe(uid(event));
  });

  it.each([
    [72, "Upcoming", "-P1D"],
    [48, "Due within 48h", "-P1D"],
    [24, "Due within 48h", "-PT1H"],
    [1, "Due within 48h", "PT0S"],
  ])("uses a future alarm for a deadline %i hours away", (hours, status, alarm) => {
    const due_at = new Date(now.getTime() + Number(hours) * 3600000).toISOString();
    const [entry] = repaymentSchedule([{ ...loan, due_at }], now);
    expect(entry.status).toBe(status);
    expect(entry.calendar).toContain("TRIGGER:" + alarm + "\r\n");
  });
});
