import { type DateNumber, getTransferHours, isTransferOpen } from "@gb-transit/gtfs-loader";
import type { DatedTransfers, Transfers } from "./GtfsLoader.js";

/**
 * Finds the footpaths that are open on a date. Each date is only worked out once.
 */
export class TransferCalendar {

  private readonly transfersByDate = new Map<DateNumber, DatedTransfers>();

  constructor(
    private readonly transfers: Transfers
  ) {}

  /**
   * Return the footpaths open on the given date, with the hours of each
   */
  public getTransfers(date: DateNumber): DatedTransfers {
    let transfers = this.transfersByDate.get(date);

    if (transfers === undefined) {
      transfers = this.isDated(this.transfers) ? this.transfers : this.filterByDate(date);
      this.transfersByDate.set(date, transfers);
    }

    return transfers;
  }

  /**
   * Footpaths shared with another thread have already been filtered
   */
  private isDated(transfers: Transfers): transfers is DatedTransfers {
    return "hours" in transfers;
  }

  private filterByDate(date: DateNumber): DatedTransfers {
    const { origin, destination, duration, transfer, id } = this.transfers;
    const open = Array.from(transfer.keys()).filter(t => isTransferOpen(transfer[t], date));
    const hours = open.map(t => getTransferHours(transfer[t], date));

    // most dates have every footpath, so there is no need to copy the arrays
    if (open.length === transfer.length) {
      return { ...this.transfers, hours };
    }

    return {
      offsets: this.getOffsets(open),
      origin: Int32Array.from(open, t => origin[t]),
      destination: Int32Array.from(open, t => destination[t]),
      duration: Int32Array.from(open, t => duration[t]),
      transfer: open.map(t => transfer[t]),
      hours,
      id: Int32Array.from(open, t => id?.[t] ?? t)
    };
  }

  /**
   * Work out the bounds of each station's footpaths once only the open ones are left
   */
  private getOffsets(open: number[]): Int32Array {
    const { offsets } = this.transfers;
    const openOffsets = new Int32Array(offsets.length);

    for (let station = 0, i = 0; station < offsets.length - 1; station++) {
      while (i < open.length && open[i] < offsets[station + 1]) {
        i++;
      }

      openOffsets[station + 1] = i;
    }

    return openOffsets;
  }

}

/**
 * @deprecated use TransferCalendar, which remembers the footpaths of each date
 */
export function transfersOn(transfers: Transfers, date: DateNumber): DatedTransfers {
  return new TransferCalendar(transfers).getTransfers(date);
}
