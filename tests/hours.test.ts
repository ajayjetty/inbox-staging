import { describe, expect, it } from "vitest";
import { addBusinessMs, businessMsBetween, cleanHours, isOpen, localParts, nextOpening, safeZone, sayWhen, zonedToUtc, type Schedule } from "../src/server/hours";

const H = 3600_000;
const week: Schedule = { timezone: "America/New_York", hours: { mon: [["09:00", "17:00"]], tue: [["09:00", "17:00"]], wed: [["09:00", "17:00"]], thu: [["09:00", "17:00"]], fri: [["09:00", "13:00"], ["14:00", "17:00"]] }, holidays: ["2027-01-01"] };
const d = (iso: string) => new Date(iso);

describe("business hours (task 64)", () => {
  it("knows open from closed in the account's own time zone, including a lunch break, a weekend and a holiday", () => {
    // January: New York is five hours behind UTC.
    expect(isOpen(week, d("2027-01-04T14:00:00Z"))).toBe(true);   // Monday 09:00
    expect(isOpen(week, d("2027-01-04T13:59:00Z"))).toBe(false);  // Monday 08:59
    expect(isOpen(week, d("2027-01-04T22:00:00Z"))).toBe(false);  // Monday 17:00, closing time is closed
    expect(isOpen(week, d("2027-01-08T18:30:00Z"))).toBe(false);  // Friday 13:30, lunch
    expect(isOpen(week, d("2027-01-09T15:00:00Z"))).toBe(false);  // Saturday
    expect(isOpen(week, d("2027-01-01T15:00:00Z"))).toBe(false);  // Friday, but a holiday
    // July: four hours behind.
    expect(isOpen(week, d("2027-07-06T13:00:00Z"))).toBe(true);   // Tuesday 09:00
    expect(isOpen(week, d("2027-07-06T12:59:00Z"))).toBe(false);
  });

  it("with no hours set, every minute is business time", () => {
    const none: Schedule = { timezone: "UTC", hours: null, holidays: [] };
    expect(isOpen(none, d("2027-01-09T03:00:00Z"))).toBe(true);
    expect(businessMsBetween(none, d("2027-01-09T03:00:00Z"), d("2027-01-09T05:30:00Z"))).toBe(2.5 * H);
    expect(addBusinessMs(none, d("2027-01-09T03:00:00Z"), H)!.toISOString()).toBe("2027-01-09T04:00:00.000Z");
    expect(nextOpening(none, d("2027-01-09T03:00:00Z"))).toBeNull();
  });

  it("counts business time across nights, a weekend and a holiday", () => {
    // Thursday 16:00 to the next Monday 10:00, with Friday 1 January a holiday: 1 hour Thursday + 1 hour Monday.
    expect(businessMsBetween(week, d("2026-12-31T21:00:00Z"), d("2027-01-04T15:00:00Z"))).toBe(2 * H);
    // A whole ordinary week is 8+8+8+8+7 hours.
    expect(businessMsBetween(week, d("2027-01-11T00:00:00Z"), d("2027-01-18T00:00:00Z"))).toBe(39 * H);
    expect(businessMsBetween(week, d("2027-01-12T15:00:00Z"), d("2027-01-12T15:00:00Z"))).toBe(0);
    expect(businessMsBetween(week, d("2027-01-12T16:00:00Z"), d("2027-01-12T15:00:00Z"))).toBe(0);
  });

  it("adds business time: a target set late on Friday lands on Monday", () => {
    // Friday 16:30 plus two business hours: 30 minutes on Friday, then Monday 09:00 + 1h30 = 10:30.
    expect(addBusinessMs(week, d("2027-01-08T21:30:00Z"), 2 * H)!.toISOString()).toBe("2027-01-11T15:30:00.000Z");
    // Starting while closed, the clock starts at the next opening.
    expect(addBusinessMs(week, d("2027-01-09T12:00:00Z"), H)!.toISOString()).toBe("2027-01-11T15:00:00.000Z");
    // Across the lunch break.
    expect(addBusinessMs(week, d("2027-01-08T17:30:00Z"), H)!.toISOString()).toBe("2027-01-08T19:30:00.000Z");
    const never: Schedule = { timezone: "UTC", hours: { mon: [["09:00", "10:00"]] }, holidays: Array.from({ length: 4000 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)) };
    expect(addBusinessMs(never, d("2027-01-01T00:00:00Z"), H)).toBeNull();
  });

  it("is right on the days the clocks change", () => {
    const night: Schedule = { timezone: "America/New_York", hours: { sun: [["01:00", "05:00"]] }, holidays: [] };
    // Spring forward, Sunday 14 March 2027: 02:00 becomes 03:00, so 01:00 to 05:00 is three real hours.
    expect(businessMsBetween(night, d("2027-03-14T00:00:00Z"), d("2027-03-15T00:00:00Z"))).toBe(3 * H);
    // Fall back, Sunday 7 November 2027: 02:00 becomes 01:00 again, so 01:00 to 05:00 is five real hours.
    expect(businessMsBetween(night, d("2027-11-07T00:00:00Z"), d("2027-11-08T00:00:00Z"))).toBe(5 * H);
    // An ordinary Sunday is four.
    expect(businessMsBetween(night, d("2027-06-13T00:00:00Z"), d("2027-06-14T00:00:00Z"))).toBe(4 * H);
    // A nine to five day across the spring change is still eight hours, and opens at 13:00 UTC, not 14:00.
    const office: Schedule = { timezone: "America/New_York", hours: { fri: [["09:00", "17:00"]], mon: [["09:00", "17:00"]] }, holidays: [] };
    expect(addBusinessMs(office, d("2027-03-12T21:00:00Z"), 2 * H)!.toISOString()).toBe("2027-03-15T14:00:00.000Z");
    expect(zonedToUtc("2027-03-15", "09:00", "America/New_York").toISOString()).toBe("2027-03-15T13:00:00.000Z");
    expect(zonedToUtc("2027-03-12", "09:00", "America/New_York").toISOString()).toBe("2027-03-12T14:00:00.000Z");
    expect(localParts(d("2027-11-07T06:30:00Z"), "America/New_York")).toEqual({ date: "2027-11-07", minutes: 90, day: "sun" });
  });

  it("works in a zone ahead of UTC and with an interval that runs to midnight", () => {
    const tokyo: Schedule = { timezone: "Asia/Tokyo", hours: { mon: [["20:00", "24:00"]] }, holidays: [] };
    expect(isOpen(tokyo, d("2027-01-04T11:00:00Z"))).toBe(true);    // Monday 20:00 in Tokyo
    expect(isOpen(tokyo, d("2027-01-04T14:59:00Z"))).toBe(true);    // 23:59
    expect(isOpen(tokyo, d("2027-01-04T15:00:00Z"))).toBe(false);   // Tuesday 00:00
    expect(businessMsBetween(tokyo, d("2027-01-04T00:00:00Z"), d("2027-01-05T00:00:00Z"))).toBe(4 * H);
  });

  it("says when it next opens, in words a customer can use", () => {
    const sat = d("2027-01-09T15:00:00Z"), opens = nextOpening(week, sat)!;
    expect(opens.toISOString()).toBe("2027-01-11T14:00:00.000Z");
    expect(sayWhen(opens, week.timezone, sat)).toBe("on Monday at 09:00");
    const early = d("2027-01-11T11:00:00Z");
    expect(sayWhen(nextOpening(week, early)!, week.timezone, early)).toBe("today at 09:00");
    const sunday = d("2027-01-10T20:00:00Z");
    expect(sayWhen(nextOpening(week, sunday)!, week.timezone, sunday)).toBe("tomorrow at 09:00");
    expect(nextOpening(week, d("2027-01-11T15:00:00Z"))).toBeNull();
  });

  it("tidies hours from a form and falls back to UTC for a zone it does not know", () => {
    expect(cleanHours({ mon: [["09:00", "17:00"], ["18:00", "17:00"], ["9am", "5pm"]], tue: "all day", xyz: [["09:00", "10:00"]], wed: [] })).toEqual({ mon: [["09:00", "17:00"]] });
    expect(cleanHours(null)).toBeNull(); expect(cleanHours({})).toBeNull();
    expect(safeZone("Mars/Olympus")).toBe("UTC"); expect(safeZone(null)).toBe("UTC"); expect(safeZone("Europe/Lisbon")).toBe("Europe/Lisbon");
  });
});
