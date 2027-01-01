import { setOffTime, type StopID, type Time } from "@gb-transit/gtfs-loader";
import type { Connections } from "../gtfs/Connections.js";
import type { DatedTransfers, GtfsData } from "../gtfs/GtfsLoader.js";
import { type StopIdx, UNKNOWN_STOP } from "../gtfs/StopTable.js";
import { type Connection, isChangeRequired, NO_CONNECTION, transferConnection } from "../journey/Connection.js";
import type { ConnectionIndex, OriginDepartureTimes } from "./ConnectionScanAlgorithm.js";

/**
 * Boarding time of a station that has not been reached. Larger than any real time, so it loses every
 * `<` comparison without needing a special case.
 */
export const NOT_REACHED = 0x7fffffff;

/** The trip has carried the passenger to none of its calls */
export const NOT_CARRIED = 0x7fffffff;

const LEG_BITS = 16;

/** More calls than any trip has, so that one fewer leg outranks any later call */
const CALLS_PER_LEG = 1 << LEG_BITS;

/** The connection is not in time to be boarded from any label of its station */
const NOT_BOARDABLE = 0;

/**
 * Mutable object that stores the earliest arrival and best connection at each station as the connections
 * are being scanned.
 *
 * Each station has a label for every number of legs, as a later arrival in fewer legs may still catch
 * the same onward trip. A label holds the earliest time the passenger can board at the station having
 * taken at most that many legs, so the labels of a station never get later as the number of legs goes up.
 * The last label is for `maxLegs` or more, and the actual number is stored separately.
 *
 * The departure time of an origin is stored in its label for no legs.
 */
export class ScanResults {
  private readonly connections: Connections;
  private readonly transfers: DatedTransfers;
  private readonly interchange: Int32Array;
  private readonly levels: number;
  private readonly origins: StopIdx[] = [];
  private readonly isOrigin: Uint8Array;
  private readonly isDestination: Uint8Array;
  /** The soonest any destination is reached, which is when the scan can stop */
  private soonestArrival: Time = -1;

  /**
   * The arrays are reused by every scan. The factory resets the boarding times, connections and trip
   * arrivals, the others are only read after they have been set.
   */
  constructor(
    gtfs: GtfsData & { transfers: DatedTransfers },
    origins: OriginDepartureTimes,
    destinations: StopID[],
    private readonly maxLegs: number,
    private readonly boardingTimes: Int32Array,
    private readonly connectionIndex: Int32Array,
    private readonly tripArrivals: Int32Array,
    private readonly tripBoardings: Int32Array,
    private readonly tripBoardingRanks: Int32Array,
    private readonly lastLabelLegs: Int32Array
  ) {
    this.connections = gtfs.connections;
    this.transfers = gtfs.transfers;
    this.interchange = gtfs.interchange;
    this.levels = maxLegs + 1;
    this.isOrigin = new Uint8Array(gtfs.stopTable.size);
    this.isDestination = new Uint8Array(gtfs.stopTable.size);

    for (const code of Object.keys(origins)) {
      const origin = gtfs.stopTable.indexOf(code);

      if (origin !== UNKNOWN_STOP) {
        this.origins.push(origin);
        this.isOrigin[origin] = 1;
        this.boardingTimes[origin * this.levels] = origins[code];
      }
    }

    // if there are no destinations the scan is already finished
    for (const code of destinations) {
      const destination = gtfs.stopTable.indexOf(code);

      if (destination !== UNKNOWN_STOP && this.isOrigin[destination] === 0) {
        this.isDestination[destination] = 1;
        this.soonestArrival = NOT_REACHED;
      }
    }
  }

  /**
   * Returns true if the connection can be boarded, or the passenger is already on the trip.
   *
   * A trip is boarded at the station reached in the fewest legs, and then at the latest call so that the
   * passenger does not travel back through a station they have already been to. The rank combines both.
   */
  public isReachable(c: Connection): boolean {
    const trip = this.connections.trip[c];
    const legs = this.getBoardingLegs(c);

    if (legs !== NOT_BOARDABLE) {
      const rank = legs * CALLS_PER_LEG - this.connections.board[c];

      if (this.tripArrivals[trip] === NOT_CARRIED || rank < this.tripBoardingRanks[trip]) {
        this.tripBoardings[trip] = c;
        this.tripBoardingRanks[trip] = rank;
      }
    }
    else if (!this.isReachableFromSameService(c)) {
      return false;
    }

    this.tripArrivals[trip] = Math.min(this.tripArrivals[trip], this.connections.alight[c]);

    return true;
  }

  private isReachableFromSameService(c: Connection): boolean {
    return this.tripArrivals[this.connections.trip[c]] <= this.connections.board[c];
  }

  /**
   * Return the fewest legs that the connection can be boarded in, including the connection itself
   */
  private getBoardingLegs(c: Connection): number {
    const station = this.connections.departureStation[c];
    const row = station * this.levels;
    const departureTime = this.connections.departureTime[c];

    if (this.boardingTimes[row + this.maxLegs] > departureTime && this.boardingTimes[row] > departureTime) {
      return NOT_BOARDABLE;
    }

    let level = 0;

    while (this.boardingTimes[row + level] > departureTime) {
      level++;
    }

    return (level === this.maxLegs ? this.lastLabelLegs[station] : level) + 1;
  }

  /**
   * Returns true if the connection arrives sooner than any other in the same number of legs. If it arrives
   * at the same time it is better if it has fewer legs or avoids a change.
   */
  public isBetter(c: Connection): boolean {
    const legs = this.getLegs(c);
    const label = this.getLabel(this.connections.arrivalStation[c], legs);
    const boardingTime = this.getBoardingTime(c);

    return boardingTime < this.boardingTimes[label]
      || (boardingTime === this.boardingTimes[label] && (this.hasFewerLegs(label, legs) || this.staysAboard(c, label, legs)));
  }

  /**
   * Returns true if the passenger can stay on the trip rather than change to the one currently stored. Trains
   * that join run as a trip of their own alongside both portions, so they arrive at the same time.
   */
  private staysAboard(c: Connection, label: number, legs: number): boolean {
    const current = this.connectionIndex[label];

    return this.isExactLegs(label, legs)
      && current !== NO_CONNECTION
      && isChangeRequired(this.connections, current, c)
      && this.isReachableFromSameService(c);
  }

  /**
   * Returns true if the label was reached in the given number of legs, rather than copied from fewer legs
   */
  private isExactLegs(label: number, legs: number): boolean {
    const level = label % this.levels;

    return level === this.maxLegs
      ? this.lastLabelLegs[(label - level) / this.levels] === legs
      : level === 1 || this.boardingTimes[label - 1] !== this.boardingTimes[label];
  }

  private hasFewerLegs(label: number, legs: number): boolean {
    const level = label % this.levels;

    return level === this.maxLegs && legs < this.lastLabelLegs[(label - level) / this.levels];
  }

  /**
   * Set the connection and return the number of legs it took, or 0 if the station was not reached any sooner
   */
  public setConnection(c: Connection): number {
    const legs = this.getLegs(c);
    const station = this.connections.arrivalStation[c];
    const label = this.getLabel(station, legs);
    const boardingTime = this.getBoardingTime(c);
    const isImproved = boardingTime < this.boardingTimes[label] || this.hasFewerLegs(label, legs);

    this.reach(station, legs, boardingTime, this.tripBoardings[this.connections.trip[c]]);

    return isImproved ? legs : 0;
  }

  /**
   * Return the number of legs the trip was boarded in, which is its rank rounded up
   */
  private getLegs(c: Connection): number {
    return (this.tripBoardingRanks[this.connections.trip[c]] + CALLS_PER_LEG - 1) >> LEG_BITS;
  }

  private getLabel(station: StopIdx, legs: number): number {
    return station * this.levels + Math.min(legs, this.maxLegs);
  }

  private getBoardingTime(c: Connection): Time {
    return this.connections.arrivalTime[c] + this.interchange[this.connections.arrivalStation[c]];
  }

  /**
   * Set the label for the number of legs, and every label with more legs that is not already sooner
   */
  private reach(station: StopIdx, legs: number, boardingTime: Time, connection: Connection): void {
    const end = (station + 1) * this.levels;
    let label = this.getLabel(station, legs);

    for (; label < end && this.boardingTimes[label] >= boardingTime; label++) {
      this.boardingTimes[label] = boardingTime;
      this.connectionIndex[label] = connection;
    }

    if (label === end) {
      this.lastLabelLegs[station] = legs;
    }

    if (this.isDestination[station] === 1) {
      this.soonestArrival = Math.min(this.soonestArrival, boardingTime - this.interchange[station]);
    }
  }

  /**
   * Returns true if the footpath arrives sooner than any other connection in the same number of legs, or at the
   * same time in fewer. Journeys never walk to an origin.
   */
  public isTransferBetter(t: number, legs: number): boolean {
    if (this.isOrigin[this.transfers.destination[t]] === 1) {
      return false;
    }

    const boardingTime = this.getTransferBoardingTime(t, legs);
    const label = this.getTransferLabel(t, legs);

    return boardingTime < this.boardingTimes[label]
      || (boardingTime === this.boardingTimes[label] && this.hasFewerLegs(label, legs + 1));
  }

  public setTransfer(t: number, legs: number): void {
    this.reach(this.transfers.destination[t], this.getLegsAfterWalking(legs), this.getTransferBoardingTime(t, legs), this.getTransferConnection(t));
  }

  /**
   * Returns true if the footpath is the best way to reach its destination in the next number of legs. A label
   * copied from fewer legs has already been scanned, and scanning it again could walk back and forth.
   */
  public isReachedByTransfer(t: number, legs: number): boolean {
    const label = this.getTransferLabel(t, legs);

    return this.connectionIndex[label] === this.getTransferConnection(t) && this.isExactLegs(label, legs + 1);
  }

  /**
   * A footpath is a leg of its own
   */
  public getLegsAfterWalking(legs: number): number {
    return legs + 1;
  }

  private getTransferConnection(t: number): Connection {
    return transferConnection(this.transfers.id?.[t] ?? t);
  }

  private getTransferLabel(t: number, legs: number): number {
    return this.getLabel(this.transfers.destination[t], legs + 1);
  }

  /**
   * Return the time the passenger can board at the end of the footpath, waiting for it to open if necessary.
   * Interchange time is added at both ends, an origin's label does not include it so it is added here.
   */
  private getTransferBoardingTime(t: number, legs: number): Time {
    const origin = this.transfers.origin[t];
    const ready = this.boardingTimes[this.getLabel(origin, legs)] + (legs === 0 ? this.interchange[origin] : 0);
    const setOff = setOffTime(this.transfers.hours[t], ready);

    return setOff + this.transfers.duration[t] + this.interchange[this.transfers.destination[t]];
  }

  public getOrigins(): StopIdx[] {
    return this.origins;
  }

  public getConnectionIndex(): ConnectionIndex {
    return { levels: this.levels, boardingTimes: this.boardingTimes, connections: this.connectionIndex };
  }

  /**
   * Returns true once the connections arrive later than the best arrival at any destination
   */
  public isFinished(c: Connection): boolean {
    return this.connections.arrivalTime[c] > this.soonestArrival;
  }
}
