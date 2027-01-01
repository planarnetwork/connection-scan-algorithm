import { describe, expect, it } from "vitest";
import type { Transfer } from "@gb-transit/gtfs-loader";
import { TransferCalendar } from "../../../src/gtfs/TransferCalendar.js";
import { byOrigin, gtfsOf, legsOf, queryOver, st, trip, walk } from "../util.js";

const weekend = { 0: true, 1: false, 2: false, 3: false, 4: false, 5: false, 6: true };

// 8 September 2026 is a Tuesday and the 12th a Saturday
const tuesday = "2026-09-08";
const saturday = "2026-09-12";

/** A train from B to C, reached from A on foot by whichever of the transfers is open */
function walkThenTrain(...transfers: Transfer[]) {
  return gtfsOf({ trips: [trip("t", [st("B", 1000), st("C", 1100)])], transfers: byOrigin(...transfers) });
}

const queries = {
  "one station": ["A"],
  "a group of stations": ["A", "Z"]
};

describe.each(Object.entries(queries))("transfers limited to some dates, planning from %s", (_, origins) => {

  /** The seconds walked by each journey found, which says which row was taken */
  const walked = (gtfs: ReturnType<typeof walkThenTrain>, date: string) => queryOver(gtfs)
    .plan(origins, ["C"], new Date(`${date}T09:00:00`), 500)
    .map(journey => (journey.legs[0] as Transfer).duration);

  it("uses a weekend transfer on a Saturday and not on a Tuesday", () => {
    const gtfs = walkThenTrain({ ...walk("A", "B", 100), days: weekend });

    expect(walked(gtfs, tuesday)).toEqual([]);
    expect(walked(gtfs, saturday)).toEqual([100]);
    expect(walked(gtfs, tuesday)).toEqual([]);
  });

  it("uses a transfer from its first date to its last", () => {
    const gtfs = walkThenTrain({ ...walk("A", "B", 100), startDate: 20260908, endDate: 20260910 });

    expect(walked(gtfs, "2026-09-07")).toEqual([]);
    expect(walked(gtfs, "2026-09-08")).toEqual([100]);
    expect(walked(gtfs, "2026-09-10")).toEqual([100]);
    expect(walked(gtfs, "2026-09-11")).toEqual([]);
  });

  it("takes the row open on the date where a pair has several", () => {
    const gtfs = walkThenTrain(
      { ...walk("A", "B", 100), endDate: 20260909 },
      { ...walk("A", "B", 200), startDate: 20260910 }
    );

    expect(walked(gtfs, tuesday)).toEqual([100]);
    expect(walked(gtfs, saturday)).toEqual([200]);
  });

  it("uses an unlimited transfer on any date", () => {
    const gtfs = walkThenTrain(walk("A", "B", 100));

    expect(walked(gtfs, tuesday)).toEqual([100]);
    expect(walked(gtfs, saturday)).toEqual([100]);
  });

});

describe("TransferCalendar", () => {

  it("walks on from the footpaths open on the date, skipping those shut", () => {
    const gtfs = walkThenTrain(
      { ...walk("A", "D", 10), days: weekend },
      walk("A", "E", 20),
      walk("E", "B", 30)
    );
    const [journey] = queryOver(gtfs).plan(["A"], ["C"], new Date(`${tuesday}T09:00:00`), 500);

    expect(legsOf(journey)).toEqual(["walk:A-E", "walk:E-B", "t:B-C"]);
  });

  it("keeps the feed's own footpaths where all are open", () => {
    const { transfers } = walkThenTrain(walk("A", "B", 100));

    expect(new TransferCalendar(transfers).getTransfers(20260908).origin).toBe(transfers.origin);
  });

  it("filters once for a date", () => {
    const { transfers } = walkThenTrain({ ...walk("A", "B", 100), days: weekend });

    const calendar = new TransferCalendar(transfers);

    expect(calendar.getTransfers(20260908)).toBe(calendar.getTransfers(20260908));
  });

});
