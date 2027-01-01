import type { Transfer, Trip } from "@gb-transit/gtfs-loader";
import { describe, expect, it } from "vitest";
import { ConnectionScanAlgorithm } from "../../../src/csa/ConnectionScanAlgorithm.js";
import { ScanResultsFactory } from "../../../src/csa/ScanResultsFactory.js";
import { isTransfer, type Journey, type TimetableLeg } from "../../../src/journey/Journey.js";
import { byOrigin, gtfsOf, queryOver, st, trip, TUESDAY } from "../util.js";

const STATIONS = ["A", "B", "C", "D", "E"];
const DAY = 24 * 60 * 60;

let seed = 1;
const random = (n: number) => {
  seed = (seed * 48271) % 2147483647;

  return seed % n;
};
const station = () => STATIONS[random(STATIONS.length)];
const otherThan = (s: string) => STATIONS[(STATIONS.indexOf(s) + 1 + random(STATIONS.length - 1)) % STATIONS.length];

interface Feed {
  trips: Trip[];
  transfers: Transfer[];
  interchange: Record<string, number>;
}

/** Times are multiples of five minutes, so that a passenger often arrives as a footpath opens or shuts */
const minutes = (from: number, to: number) => (from + random(to - from)) * 300;

/** The Tuesday searched and the Wednesday after it */
const DAYS = [2, 3] as const;

/** Trains run from four in the afternoon into the next morning, footpaths open at any time of day */
function feed(): Feed {
  const trips = Array.from({ length: 12 }, (_, i) => {
    let time = minutes(192, 408);
    let at = station();

    return trip(`${i}`, Array.from({ length: 2 + random(3) }, () => {
      const call = st(at, time);
      time += minutes(2, 12);
      at = otherThan(at);

      return call;
    }));
  });

  const transfers = Array.from({ length: 7 }, () => {
    const origin = station();
    const limited = random(3) !== 0;
    const startTime = limited ? minutes(0, 276) : 0;
    const endTime = limited ? Math.min(startTime + minutes(0, 96), DAY - 1) : Number.MAX_SAFE_INTEGER;
    const transfer: Transfer = { origin, destination: otherThan(origin), duration: minutes(1, 6), startTime, endTime };

    if (random(3) === 0) {
      const open = DAYS[random(2)];
      const both = random(3) === 0;

      transfer.days = { 0: false, 1: false, 2: both || open === 2, 3: both || open === 3, 4: false, 5: false, 6: false };
    }

    return transfer;
  });

  const interchange = Object.fromEntries(STATIONS.map(s => [s, minutes(0, 3)]));

  return { trips, transfers, interchange };
}

/** When a passenger ready at a footpath sets off on it, if they can, trying each moment in turn */
function setOff({ days, startTime, endTime }: Transfer, ready: number): number | undefined {
  for (let time = ready; time <= 2 * DAY; time += 300) {
    const open = days === undefined || (days[2] && (time < DAY || days[3]));
    const clock = time % DAY;
    const allDay = startTime === 0 && endTime >= DAY - 1;

    if (open && (allDay || (clock >= startTime && clock <= endTime))) {
      return time;
    }
  }

  return undefined;
}

/** The soonest arrival at the destination, trying everything from everywhere the passenger can be */
function bruteForce({ trips, transfers, interchange }: Feed, origin: string, destination: string, time: number): number {
  const queue = [{ at: origin, ready: time, started: true }];
  const seen = new Set<string>();
  let soonest = Infinity;

  const reach = (at: string, arrival: number) => {
    if (at === destination) {
      soonest = Math.min(soonest, arrival);
    }

    queue.push({ at, ready: arrival + interchange[at], started: false });
  };

  for (const { at, ready, started } of queue) {
    if (seen.has(`${at} ${ready} ${started}`)) {
      continue;
    }

    seen.add(`${at} ${ready} ${started}`);

    for (const { stopTimes } of trips) {
      stopTimes.forEach((call, i) => {
        if (call.stop === at && call.departureTime >= ready) {
          for (const later of stopTimes.slice(i + 1)) {
            reach(later.stop, later.arrivalTime);
          }
        }
      });
    }

    for (const transfer of transfers) {
      const leaves = setOff(transfer, started ? ready + interchange[at] : ready);

      if (transfer.origin === at && transfer.destination !== origin && leaves !== undefined) {
        reach(transfer.destination, leaves + transfer.duration);
      }
    }
  }

  return soonest;
}

/** Follow the legs step by step, as the scan charges them, and fail where one cannot be made */
function follow({ interchange }: Feed, journey: Journey, time: number): number {
  let ready = time;
  let clock = journey.departureTime || time;

  journey.legs.forEach((leg, i) => {
    if (isTransfer(leg)) {
      const leaves = setOff(leg, i === 0 ? ready + interchange[leg.origin] : ready);

      expect(leaves).toBeDefined();
      ready = (leaves as number) + leg.duration + interchange[leg.destination];
    }
    else {
      const { stopTimes } = leg as TimetableLeg;

      expect(stopTimes[0].departureTime).toBeGreaterThanOrEqual(ready);
      ready = stopTimes[stopTimes.length - 1].arrivalTime + interchange[leg.destination];
    }
  });

  // the times the journey gives, which leave out the interchange time, can be kept to as well
  const trains = journey.legs.filter(leg => !isTransfer(leg)) as TimetableLeg[];

  if (trains.length > 0) {
    expect(journey.departureTime).toBeGreaterThanOrEqual(time);

    for (const leg of journey.legs) {
      if (!isTransfer(leg)) {
        break;
      }

      expect(setOff(leg, clock)).toBeDefined();
      clock = (setOff(leg, clock) as number) + leg.duration;
    }

    expect(trains[0].stopTimes[0].departureTime).toBeGreaterThanOrEqual(clock);
  }

  const last = journey.legs[journey.legs.length - 1];

  if (isTransfer(last) && journey.arrivalTime !== 0) {
    expect(setOff(last, journey.arrivalTime - last.duration)).toBe(journey.arrivalTime - last.duration);
  }

  return ready - interchange[journey.destination];
}

describe("ConnectionScanAlgorithm against a brute force search", () => {

  it("arrives as soon over random feeds with opening hours, by journeys that can be made", () => {
    let found = 0;
    let overnight = 0;

    for (let i = 0; i < 20000; i++) {
      const timetable = feed();
      const gtfs = gtfsOf({
        trips: timetable.trips,
        transfers: byOrigin(...timetable.transfers),
        interchange: timetable.interchange
      });
      const [origin, destination] = [STATIONS[0], STATIONS[1 + random(STATIONS.length - 1)]];
      const time = minutes(192, 312);
      const journeys = queryOver(gtfs).plan([origin], [destination], TUESDAY, time);
      const soonest = bruteForce(timetable, origin, destination, time);

      expect(journeys.length > 0).toBe(soonest < Infinity);

      for (const journey of journeys) {
        found++;
        overnight += soonest > DAY ? 1 : 0;

        expect(follow(timetable, journey, time)).toBe(soonest);
      }

      if (soonest < Infinity) {
        const csa = new ConnectionScanAlgorithm(gtfs, new ScanResultsFactory(gtfs));
        const index = csa.scan({ [origin]: time }, [destination], 20260908, 2);
        const at = gtfs.stopTable.indexOf(destination);
        const arrival = index.boardingTimes[(at + 1) * index.levels - 1] - gtfs.interchange[at];

        expect(arrival).toBe(soonest);
      }
    }

    expect(found).toBeGreaterThan(5000);
    expect(overnight).toBeGreaterThan(1000);
  }, 30_000);

});
