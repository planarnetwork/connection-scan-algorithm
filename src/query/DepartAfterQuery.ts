import type { DateNumber, DayOfWeek, StopID, Time } from "@gb-transit/gtfs-loader";
import type { ConnectionScanAlgorithm, OriginDepartureTimes } from "../csa/ConnectionScanAlgorithm.js";
import { type AnyLeg, isTransfer, type Journey, type TimetableLeg } from "../journey/Journey.js";
import type { JourneyFactory } from "../journey/JourneyFactory.js";
import type { JourneyFilter } from "./JourneyFilter.js";

/**
 * Implementation of CSA that searches for journeys between a set of origin and destinations.
 */
export class DepartAfterQuery {

  constructor(
    private readonly csa: ConnectionScanAlgorithm,
    private readonly resultsFactory: JourneyFactory,
    private readonly filters: JourneyFilter[] = []
  ) { }

  /**
   * Plan a journey from any of the origins to any of the destinations on the given date and time: the
   * one arriving soonest, in the fewest legs. Of those equal on both it is the one departing latest,
   * then the one walking least. The order the stations are given in makes no difference.
   *
   * A journey does not walk from one origin to start at another, and ends at the first destination it
   * reaches. A station in both lists is not a destination.
   */
  public plan(origins: StopID[], destinations: StopID[], date: Date, time: Time): Journey[] {
    const originTimes: OriginDepartureTimes = {};
    // in an order of their own, so that which of two equal journeys is found does not depend on the
    // order the caller listed the stations in
    const ends = [...new Set(destinations)].filter(destination => !origins.includes(destination)).sort();

    if (origins.length === 0 || ends.length === 0) {
      return [];
    }

    for (const origin of [...origins].sort()) {
      originTimes[origin] = time;
    }

    const results = this.csa.scan(originTimes, ends, this.getDateNumber(date), date.getDay() as DayOfWeek);
    const journeys = this.getBest(this.resultsFactory.getJourneys(results, ends), time);

    // apply each filter to the results
    return this.filters.reduce((rs, filter) => filter.apply(rs), journeys);
  }

  /**
   * The best of the journeys to each destination, or none if no destination was reached
   */
  private getBest(journeys: Journey[], departAfter: Time): Journey[] {
    return journeys
      .map(journey => ({ journey, arrival: this.getArrival(journey.legs, departAfter) }))
      .sort((a, b) =>
        a.arrival - b.arrival
        || a.journey.legs.length - b.journey.legs.length
        || b.journey.departureTime - a.journey.departureTime
        || this.countWalks(a.journey) - this.countWalks(b.journey)
      )
      .slice(0, 1)
      .map(({ journey }) => journey);
  }

  /**
   * When the last train arrives, plus the walks after it. A journey made only of walks has no times of
   * its own, so it sets off when the query does.
   */
  private getArrival(legs: AnyLeg[], departAfter: Time): Time {
    return legs.reduce(
      (time, leg) => isTransfer(leg) ? time + leg.duration : (leg as TimetableLeg).stopTimes.at(-1)!.arrivalTime,
      departAfter
    );
  }

  private countWalks(journey: Journey): number {
    return journey.legs.filter(isTransfer).length;
  }

  // read in local time to agree with getDay(), otherwise the date and the day of week can describe different days
  private getDateNumber(date: Date): DateNumber {
    return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  }

}
