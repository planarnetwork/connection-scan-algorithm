import { type DateNumber, isTransferOpen } from "@gb-transit/gtfs-loader";
import type { Transfers } from "./GtfsLoader.js";

const filtered = new WeakMap<Transfers, Map<DateNumber, Transfers>>();

/**
 * The footpaths open on a date. They are picked out the first time a date is asked for, and where
 * all of them are open they are the ones given.
 */
export function transfersOn(transfers: Transfers, date: DateNumber): Transfers {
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

function openTransfers(transfers: Transfers, date: DateNumber): Transfers {
  const kept: number[] = [];
  const offsets = new Int32Array(transfers.offsets.length);

  for (let station = 0; station < offsets.length - 1; station++) {
    for (let t = transfers.offsets[station]; t < transfers.offsets[station + 1]; t++) {
      // footpaths shared with another thread come without the feed's rows, and are already a date's
      if (t >= transfers.transfer.length || isTransferOpen(transfers.transfer[t], date)) {
        kept.push(t);
      }
    }

    offsets[station + 1] = kept.length;
  }

  if (kept.length === transfers.origin.length) {
    return transfers;
  }

  const pick = (array: Int32Array) => Int32Array.from(kept, t => array[t]);

  return {
    offsets,
    origin: pick(transfers.origin),
    destination: pick(transfers.destination),
    duration: pick(transfers.duration),
    transfer: kept.map(t => transfers.transfer[t]),
    id: Int32Array.from(kept, t => transfers.id?.[t] ?? t)
  };
}
