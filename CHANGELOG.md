# connection-scan-algorithm

## 4.0.0

### Major Changes

- 8af4432: Plan a group of stations as one place.
  
  `DepartAfterQuery.plan` returned a journey to every destination. It now returns one: of the journeys
  from any origin to any destination, the one arriving soonest in the fewest legs. To have a journey to
  each destination, plan once per destination and join the results.
  
  - A station that is both an origin and a destination is not a destination.
  - A journey does not walk from one origin to start at another, which it could before.
  - The order the stations are listed in makes no difference.
  
  The scan stops as soon as any destination is reached, which is much faster for a group. After
  `ConnectionScanAlgorithm.scan` with several destinations only the soonest of them can be relied on,
  so `JourneyFactory.getJourneys` may leave out or return a later journey for the others.
  
  Queries between single stations return the same journeys.

### Minor Changes

- f67c179: Use a footpath only on the dates and within the hours it is open.
  
  A scan walked every link in `transfers.txt` on any date at any hour. It now walks those open on the
  date it scans, and sets off on one between its `start_time` and `end_time`: where it is shut it waits
  for it to open, that day or the next, after midnight only on a link open the next date too. A journey's
  times allow for this. `transfersOn` gives the footpaths of a date, which `ScanResultsFactory.create`
  now takes as its third argument. This needs `@gb-transit/gtfs-loader` 1.9.0.

### Patch Changes

- 6930a3f: Ask whether the scan has finished only of connections whose trip runs that day. Arrival times never
  fall, so the journeys are the same, and a scan reads less of the connections it skips.

## 3.1.0

### Minor Changes

- 01a7c03: Return each destination's earliest arrival in the fewest legs. The scan kept one label per station,
  its earliest arrival, so an arrival a few minutes later in fewer legs was thrown away even when it
  made the same onward train, and every journey on from it took the extra legs. A station now keeps a
  label for each number of legs, up to `maxLegs` (8 unless `ScanResultsFactory` is given another, the
  last holding that many or more and keeping how many), and a trip is boarded from the fewest legs that
  are in time for it. With `maxLegs` of 1 the journeys are 3.0.1's.
  Over the GB rail benchmark queries the arrivals are unchanged and 172 of 5,643 journeys take fewer
  legs. `JourneyFactory` no longer rewrites the legs of a journey after the scan.
  
  Footpaths out of a station are all taken before any is walked on from, and the labels are allocated
  once per `ScanResultsFactory` rather than per scan, so point to point scans are about 25% faster.
  
  `ConnectionIndex` is now the labels: `levels` per station, with `boardingTimes` and `connections`
  at `station * levels + legs`. It is reused by the next scan from the same `ScanResultsFactory`.
  `ScanResults.setConnection` returns the legs a station was reached sooner in, or 0.
  `isTransferBetter`, `setTransfer` and `isReachedByTransfer` take the legs of the station the footpath
  is walked from.

## 3.0.1

### Patch Changes

- 28cd827: Return the journey the scan made. A journey could change trains at a station where another trip
  happened to arrive first, with less than the station's interchange time, when the passenger had
  really boarded that trip at an earlier call. The arrival times were right, the legs were not.
  
  The scan now records the connection each trip is boarded from, and the connection index holds that
  connection for each station rather than the last connection into it, so each entry is one leg. A trip
  that can be boarded at more than one call is boarded where the passenger has taken the fewest legs to
  reach, then at the latest call, so a passenger is not taken past a call of the trip only to ride back
  through it. Reaching a station at the same time in fewer legs now replaces how it was reached, and
  the footpaths from it are walked again. Where the trip before still passes a later call of the next
  one in time to change there, the journey changes there. `ScanResults.setConnection` has to follow
  `isReachable` for the same connection, as the scan does.

## 3.0.0

### Major Changes

- c03d451: Scan connections held as arrays of numbers, 30 to 90 times faster.
  
  The algorithm and its classes are as they were: `toGtfsData`, `ConnectionScanAlgorithm` asking
  `ScanResults` whether each connection is reachable and better, and `JourneyFactory` building legs
  from the connection index. What they read changes. Stations are numbered, connections are parallel
  typed arrays sorted by arrival rather than an object each, `ScanResults` holds arrays indexed by
  station, and a connection or footpath is its index. A scan starts at the first connection arriving
  after the departure time rather than at midnight, stops once every destination has been reached,
  and whether each trip runs is worked out once per date by a `TripCalendar`.
  
  Over the GB rail feed, planning Tuesday 15 September, across repeated runs: 32 standard queries (the
  24 of `npm run perf` and eight more) take 3.1-3.5ms each on average rather than 115-117ms, 268
  journeys through couplings 1.7ms rather than 130ms, and 400 random station pairs 4.4-5.3ms rather
  than 170-174ms. Building takes 305-360ms rather than 570-630ms, and holds 83MB rather than 195MB. All
  1,100 answers are the same journeys 2.0.0 returns, trip for trip.
  
  `DepartAfterQuery`, `loadGtfs` and `toGtfsData` are called as before. What changes:
  
  - `new ConnectionScanAlgorithm(gtfs, new ScanResultsFactory(gtfs))` and `new JourneyFactory(gtfs)`
  - `GtfsData` holds `Connections` and `Transfers` as arrays, an `Int32Array` of interchange times, a
    `TripCalendar`, the `trips` and a `stopTable` numbering the stations
  - `scan` returns a `ConnectionIndex` of `Int32Array`, and a `Connection` is a number: `TimetableConnection`
    and `TransfersByOrigin` are gone, and `isTransfer` checks a leg while `isTransferConnection` checks
    a connection

## 2.0.0

### Major Changes

- 3919aa3: Read feeds with `@gb-transit/gtfs-loader`, and plan over the GB rail feed as it is published now.
  
  `GtfsLoader`, `TimeParser`, `Service` and this package's own GTFS types are replaced by the loader:
  `loadGtfs(source)` reads a zip, stream, `Response` or bytes, and `toGtfsData(feed)` accepts a feed
  already loaded. The loader's types and `loadGTFS`, `loadGTFSFromUrl`, `Service` and `TimeParser`
  are re-exported.
  
  - Connections run between stations rather than platforms, named by `stop_code`. `JourneyFactory`
    now takes `gtfs.stations` so a leg can be cut from its trip, and legs keep the platform stop times.
  - Passing points are no longer somewhere a journey can start or end.
  - A `transfer_type` 4 coupling is planned as one trip, and the scan prefers staying aboard over
    changing onto a trip that arrives at the same time.
  - A station with no interchange time, and an origin with no footpaths, no longer break the scan.
  - Footpaths out of a station are walked again whenever it is reached sooner, not only the first time
    it is reached, so a station first reached on foot no longer holds back everything beyond it.
  - `DepartAfterQuery` reads the date in local time, agreeing with the day of week.
  - The mysql transfer pattern generator is removed; transfer-pattern-planner generates patterns now.
  
  Node 22 or later is required, and the package ships both CommonJS and ES modules.
