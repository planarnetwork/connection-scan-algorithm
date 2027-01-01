import { type DateNumber, getTransferHours, isTransferOpen } from "@gb-transit/gtfs-loader";
import type { DatedTransfers, Transfers } from "./GtfsLoader.js";

const filtered = new WeakMap<Transfers, Map<DateNumber, DatedTransfers>>();

/**
 * The footpaths open on a date, with the hours of each on it. They are picked out the first time a
 * date is asked for.
 */
export function transfersOn(transfers: Transfers, date: DateNumber): DatedTransfers {
  let dates = filtered.get(transfers);

  if (dates === undefined) {
    dates = new Map();
    filtered.set(transfers, dates);
  }

  let open = dates.get(date);

  if (open === undefined) {
    open = openTransfers(transfers, date);
    dates.set(date, open);
  }

  return open;
}

function openTransfers(transfers: Transfers, date: DateNumber): DatedTransfers {
  // footpaths shared with another thread come without the feed's rows, and are already a date's
  if ("hours" in transfers) {
    return transfers as DatedTransfers;
  }

  const kept: number[] = [];
  const offsets = new Int32Array(transfers.offsets.length);

  for (let station = 0; station < offsets.length - 1; station++) {
    for (let t = transfers.offsets[station]; t < transfers.offsets[station + 1]; t++) {
      if (isTransferOpen(transfers.transfer[t], date)) {
        kept.push(t);
      }
    }

    offsets[station + 1] = kept.length;
  }

  const transfer = kept.map(t => transfers.transfer[t]);
  const hours = transfer.map(row => getTransferHours(row, date));

  if (kept.length === transfers.origin.length) {
    return { ...transfers, hours };
  }

  const pick = (array: Int32Array) => Int32Array.from(kept, t => array[t]);

  return {
    offsets,
    origin: pick(transfers.origin),
    destination: pick(transfers.destination),
    duration: pick(transfers.duration),
    transfer,
    hours,
    id: Int32Array.from(kept, t => transfers.id?.[t] ?? t)
  };
}
