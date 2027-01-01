---
"connection-scan-algorithm": minor
---

Use a footpath only on the dates it is open.

A walk or link in `transfers.txt` may be limited to some dates and days of the week, which a scan
ignored. It now walks only the footpaths open on the date it scans. `transfersOn` gives those of a
date, and `ScanResultsFactory.create` takes them as an optional third argument. This needs
`@gb-transit/gtfs-loader` 1.8.0, which keeps those columns.
