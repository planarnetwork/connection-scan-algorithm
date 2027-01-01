---
"connection-scan-algorithm": minor
---

Use a footpath only on the dates and within the hours it is open.

A scan walked every link in `transfers.txt` on any date at any hour. It now walks those open on the
date it scans, and sets off on one between its `start_time` and `end_time`: where it is shut it waits
for it to open, that day or the next, after midnight only on a link open the next date too. A journey's
times allow for this. `transfersOn` gives the footpaths of a date, which `ScanResultsFactory.create`
now takes as its third argument. This needs `@gb-transit/gtfs-loader` 1.9.0.
