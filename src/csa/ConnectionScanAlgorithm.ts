import type { DateNumber, DayOfWeek, StopID, Time } from "@gb-transit/gtfs-loader";
import { type Connections, firstArrivingAt } from "../gtfs/Connections.js";
import type { DatedTransfers, GtfsData } from "../gtfs/GtfsLoader.js";
import type { StopIdx } from "../gtfs/StopTable.js";
import { TransferCalendar } from "../gtfs/TransferCalendar.js";
import type { TripCalendar } from "../gtfs/TripCalendar.js";
import type { ScanResults } from "./ScanResults.js";
import type { ScanResultsFactory } from "./ScanResultsFactory.js";

/**
 * Implementation of the connection scan algorithm.
 */
export class ConnectionScanAlgorithm {
  private readonly connections: Connections;
  private readonly transferCalendar: TransferCalendar;
  private readonly calendar: TripCalendar;

  constructor(
    gtfs: GtfsData,
    private readonly resultsFactory: ScanResultsFactory
  ) {
    this.connections = gtfs.connections;
    this.transferCalendar = new TransferCalendar(gtfs.transfers);
    this.calendar = gtfs.calendar;
  }

  /**
   * Return an index of how each station was reached soonest in each number of legs.
   *
   * The scan stops as soon as the first destination has been reached, so the results for every other
   * destination are incomplete.
   */
  public scan(
    origins: OriginDepartureTimes,
    destinations: StopID[],
    date: DateNumber,
    dow: DayOfWeek
  ): ConnectionIndex {
    const transfers = this.transferCalendar.getTransfers(date);
    const results = this.resultsFactory.create(origins, destinations, transfers);
    const running = this.calendar.runningOn(date, dow);
    const departureTime = Math.min(...Object.values(origins));

    for (const origin of results.getOrigins()) {
      this.scanTransfers(results, transfers, origin, 0);
    }

    for (let c = firstArrivingAt(this.connections, departureTime); c < this.connections.length; c++) {
      if (running[this.connections.trip[c]]) {
        // arrival times never fall, so it is enough to ask this of the connections that run
        if (results.isFinished(c)) {
          break;
        }
        if (results.isReachable(c) && results.isBetter(c)) {
          const legs = results.setConnection(c);

          if (legs !== 0) {
            this.scanTransfers(results, transfers, this.connections.arrivalStation[c], legs);
          }
        }
      }
    }

    return { ...results.getConnectionIndex(), date };
  }

  /**
   * Scan the footpaths of a station each time it is reached sooner, or in fewer legs.
   *
   * Every footpath from the station is set before continuing from any of them, otherwise a station may
   * be scanned once via its neighbour and then again when it is reached directly.
   */
  private scanTransfers(results: ScanResults, transfers: DatedTransfers, origin: StopIdx, legs: number): void {
    const start = transfers.offsets[origin];
    const end = transfers.offsets[origin + 1];

    for (let t = start; t < end; t++) {
      if (results.isTransferBetter(t, legs)) {
        results.setTransfer(t, legs);
      }
    }

    for (let t = start; t < end; t++) {
      if (results.isReachedByTransfer(t, legs)) {
        this.scanTransfers(results, transfers, transfers.destination[t], results.getLegsAfterWalking(legs));
      }
    }
  }

}

/**
 * How each station was reached soonest in each number of legs. A station has a row of `levels` labels,
 * so the label of a station in some legs is at `station * levels + legs`: the soonest it was reached
 * in at most that many. The first label is the origins, reached in none, and the only label an origin's
 * departure time is in. The last holds that many legs or more.
 */
export interface ConnectionIndex {
  levels: number;
  /**
   * When a passenger reaching the station by the label can board a trip there: the arrival plus the
   * station's interchange time, or the departure time at an origin. NOT_REACHED where nothing reaches
   * it in so few legs.
   */
  boardingTimes: Int32Array;
  /**
   * The connection the last leg's trip was boarded from, or the footpath, or NO_CONNECTION at an origin
   * or where nothing reaches the station. Each is one leg.
   */
  connections: Int32Array;
  /** The date scanned, whose footpath hours the labels were reached within */
  date?: DateNumber;
}

/**
 * Index of departure stations and their departure time
 */
export type OriginDepartureTimes = Record<StopID, Time>;
