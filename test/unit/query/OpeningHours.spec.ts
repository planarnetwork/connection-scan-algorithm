import type { Transfer, Trip } from "@gb-transit/gtfs-loader";
import { describe, expect, it } from "vitest";
import { byOrigin, gtfsOf, legsOf, queryOver, st, trip, TUESDAY, walk } from "../util.js";

const HOUR = 3600;
const at = (hours: number, minutes = 0) => hours * HOUR + minutes * 60;

/** A footpath of ten minutes open between two times */
function open(origin: string, destination: string, from: number, until: number): Transfer {
  return { ...walk(origin, destination, at(0, 10)), startTime: from, endTime: until };
}

const morning = open("A", "B", at(6), at(7));

/** 2026-09-12, a Saturday, and the footpaths it has that Sunday does not */
const SATURDAY = new Date("2026-09-12T09:00");
const saturdays = (transfer: Transfer): Transfer => ({
  ...transfer,
  days: { 0: false, 1: false, 2: false, 3: false, 4: false, 5: false, 6: true }
});

/** Trains from B to C every half hour until 32:00 */
const onward = Array.from({ length: 64 }, (_, i) => trip(`t${i}`, [st("B", i * 1800), st("C", i * 1800 + 600)]));

function journeys(
  transfers: Transfer[], time: number, origins = ["A"], destinations = ["C"], trips = onward, date = TUESDAY
) {
  return queryOver(gtfsOf({ trips, transfers: byOrigin(...transfers) })).plan(origins, destinations, date, time);
}

function summary(transfers: Transfer[], time: number) {
  return journeys(transfers, time).map(j => [legsOf(j).join(" "), j.departureTime, j.arrivalTime]);
}

describe("a footpath with opening hours", () => {

  it.each([
    ["waits for it to open", at(5), "walk:A-B t13:B-C", at(6, 20), at(6, 40)],
    ["sets off as it opens", at(6), "walk:A-B t13:B-C", at(6, 20), at(6, 40)],
    ["sets off while it is open", at(6, 30), "walk:A-B t14:B-C", at(6, 50), at(7, 10)],
    ["sets off as it closes", at(7), "walk:A-B t15:B-C", at(7), at(7, 40)],
    ["opens again the next morning", at(30, 10), "walk:A-B t61:B-C", at(30, 20), at(30, 40)],
    ["waits for the next morning's opening", at(29), "walk:A-B t61:B-C", at(30, 20), at(30, 40)]
  ])("%s", (_, time, legs, departureTime, arrivalTime) => {
    expect(summary([morning], time)).toEqual([[legs, departureTime, arrivalTime]]);
  });

  it.each([at(7, 1), at(8)])("waits for the next morning when it has closed, from %i", time => {
    expect(summary([morning], time)).toEqual([["walk:A-B t61:B-C", at(30, 20), at(30, 40)]]);
  });

  it("is set off on as it closes for a train long after", () => {
    const late = [trip("late", [st("B", at(12)), st("C", at(13))])];
    const [journey] = journeys([morning], at(5), ["A"], ["C"], late);

    expect([journey.departureTime, journey.arrivalTime]).toEqual([at(7), at(13)]);
  });

  it("cannot be walked for a train leaving before it opens", () => {
    const early = [trip("early", [st("B", at(5, 30)), st("C", at(6))])];

    expect(journeys([morning], at(5), ["A"], ["C"], early)).toEqual([]);
  });

  it("is checked against when the passenger sets off, with the interchange time", () => {
    const departures = (time: number) => queryOver(gtfsOf({
      trips: onward,
      transfers: byOrigin(morning),
      interchange: { A: at(0, 5) }
    })).plan(["A"], ["C"], TUESDAY, time).map(j => j.arrivalTime);

    expect(departures(at(6, 55))).toEqual([at(7, 40)]);
    expect(departures(at(6, 56))).toEqual([at(30, 40)]);
  });

  it("includes the waiting in a journey that only walks", () => {
    const [journey] = journeys([morning], at(5), ["A"], ["B"]);

    expect([journey.departureTime, journey.arrivalTime]).toEqual([at(5), at(6, 10)]);
  });

  it("waits along a chain of footpaths, leaving as late as it can for a train", () => {
    const chain = [walk("A", "D", at(0, 10)), open("D", "B", at(6), at(7))];
    const [journey] = journeys(chain, at(5), ["A"], ["B"]);

    expect(legsOf(journey)).toEqual(["walk:A-D", "walk:D-B"]);
    expect([journey.departureTime, journey.arrivalTime]).toEqual([at(5), at(6, 10)]);
    expect(summary(chain, at(5))).toEqual([["walk:A-D walk:D-B t13:B-C", at(6, 10), at(6, 40)]]);
  });

  it("takes whichever row of a pair is open", () => {
    const rows = [
      { ...open("A", "B", at(6), at(7)), duration: at(0, 10) },
      { ...open("A", "B", at(8), at(9)), duration: at(0, 20) }
    ];

    expect(summary(rows, at(6, 30))).toEqual([["walk:A-B t14:B-C", at(6, 50), at(7, 10)]]);
    expect(summary(rows, at(7, 30))).toEqual([["walk:A-B t17:B-C", at(8, 10), at(8, 40)]]);
  });

  it("is waited for from any of a group of origins to any of a group of destinations", () => {
    const transfers = [morning, open("Z", "B", at(5, 30), at(7))];
    const [journey] = journeys(transfers, at(5), ["A", "Z"], ["C", "Y"]);

    expect(legsOf(journey)).toEqual(["walk:Z-B", "t12:B-C"]);
    expect([journey.departureTime, journey.arrivalTime]).toEqual([at(5, 50), at(6, 10)]);
  });

  it("is not shut to an earlier arrival than one which waits for the morning", () => {
    const trips = [
      trip("evening", [st("X", at(22)), st("B", at(23, 30))]),
      trip("first", [st("X", at(22)), st("P", at(23))]),
      trip("night", [st("P", at(23, 30)), st("B", at(24, 10))])
    ];

    for (const run of [trips, trips.slice(1)]) {
      expect(journeys([open("B", "C", at(6), at(7))], at(21), ["X"], ["C"], run).map(j => j.arrivalTime)).toEqual([at(30, 10)]);
    }
  });

  it("leaves a journey that can be made where a walk after midnight is bettered by a train before it", () => {
    const transfers = [walk("A", "B", at(0, 15)), open("B", "C", at(6), at(7))];
    const trips = [
      trip("walker", [st("X", at(22)), st("A", at(24))]),
      trip("direct", [st("X", at(22, 30)), st("B", at(23, 58))])
    ];
    const [journey] = journeys(transfers, at(21), ["X"], ["C"], trips);

    expect(legsOf(journey)).toEqual(["direct:X-B", "walk:B-C"]);
    expect([journey.departureTime, journey.arrivalTime]).toEqual([at(22, 30), at(30, 10)]);
  });

  describe("open on Saturdays and not Sundays", () => {
    const allDay = saturdays(walk("B", "C", at(0, 10)));
    const hourly = saturdays(open("B", "C", at(6), at(23)));
    const arriving = (time: number): Trip[] => [trip("in", [st("A", at(5)), st("B", time)])];

    const arrivals = (transfer: Transfer, time: number) =>
      journeys([transfer], at(4), ["A"], ["C"], arriving(time), SATURDAY).map(j => j.arrivalTime);

    it.each([["with", hourly], ["without", allDay]])("is walked before midnight %s hours", (_, transfer) => {
      expect(arrivals(transfer, at(22))).toEqual([at(22, 10)]);
    });

    it.each([["with", hourly], ["without", allDay]])("is shut after midnight %s hours", (_, transfer) => {
      expect(arrivals(transfer, at(24, 10))).toEqual([]);
    });

    it("is not waited for into Sunday", () => {
      expect(arrivals(hourly, at(23, 30))).toEqual([]);
    });

    it("is walked after midnight into a Sunday it is open on", () => {
      const weekend = { ...allDay, days: { ...allDay.days!, 0: true } };

      expect(arrivals(weekend, at(24, 10))).toEqual([at(24, 20)]);
    });
  });

  it("is shut past the end of the next day", () => {
    const late = [trip("late", [st("A", at(5)), st("B", at(48, 10))])];

    expect(journeys([walk("B", "C", at(0, 10))], at(4), ["A"], ["C"], late)).toEqual([]);
  });

});
