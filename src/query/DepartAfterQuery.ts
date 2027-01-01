import type { DateNumber, DayOfWeek, StopID, Time } from "@gb-transit/gtfs-loader";
import type { ConnectionScanAlgorithm, OriginDepartureTimes } from "../csa/ConnectionScanAlgorithm.js";
import { isTransfer, type Journey, type Transfer } from "../journey/Journey.js";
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
   * Plan the best journey from any of the origins to any of the destinations on the given date and time. A station in
   * both sets is only used as an origin.
   */
  public plan(origins: StopID[], destinations: StopID[], date: Date, time: Time): Journey[] {
    // sort the stations so the order they are given in doesn't affect the results
    const sources = [...origins].sort();
    const targets = [...new Set(destinations)].filter(destination => !origins.includes(destination)).sort();

    if (sources.length === 0 || targets.length === 0) {
      return [];
    }

    const originTimes: OriginDepartureTimes = Object.fromEntries(sources.map(origin => [origin, time]));
    const results = this.csa.scan(originTimes, targets, this.getDateNumber(date), date.getDay() as DayOfWeek);
    const journeys = this.getBest(this.resultsFactory.getJourneys(results, targets), time);

    // apply each filter to the results
    return this.filters.reduce((rs, filter) => filter.apply(rs), journeys);
  }

  /**
   * Return the journey with the earliest arrival, using the fewest legs, latest departure and then fewest walks as tie
   * breakers
   */
  private getBest(journeys: Journey[], time: Time): Journey[] {
    return journeys
      .sort((a, b) =>
        this.getArrivalTime(a, time) - this.getArrivalTime(b, time)
        || a.legs.length - b.legs.length
        || b.departureTime - a.departureTime
        || this.countWalks(a) - this.countWalks(b)
      )
      .slice(0, 1);
  }

  /**
   * Journeys that can be walked at any time don't have an arrival time, so work it out from the time of the query
   */
  private getArrivalTime({ legs, arrivalTime }: Journey, departAfter: Time): Time {
    return arrivalTime || legs.reduce((time, leg) => time + (leg as Transfer).duration, departAfter);
  }

  private countWalks(journey: Journey): number {
    return journey.legs.filter(isTransfer).length;
  }

  // read in local time to agree with getDay(), otherwise the date and the day of week can describe different days
  private getDateNumber(date: Date): DateNumber {
    return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  }

}
