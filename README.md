Connection Scan Algorithm
=========================
[![Test](https://github.com/planarnetwork/connection-scan-algorithm/actions/workflows/ci.yml/badge.svg)](https://github.com/planarnetwork/connection-scan-algorithm/actions/workflows/ci.yml) ![npm](https://img.shields.io/npm/v/connection-scan-algorithm.svg?style=flat-square)

Implementation of the [Connection Scan Algorithm](https://arxiv.org/pdf/1703.05997) in TypeScript.

Additional features not in the paper implementation:
 - Various [fixes](https://ljn.io/posts/CSA-workarounds) in order to improve the quality of results.
 - Calendars are checked to ensure services are running on the specified day
 - The origin and destination may be a set of stations, searched as one query for the best journey between them
 - Interchange time at each station is applied
 - Pickup / set down marker of stop times are obeyed
 - Multi-criteria journey filtering
 - Footpaths from `transfers.txt` can be used
 - Journeys are planned between stations, and the platforms are retained for display
 - A vehicle that carries on as another service is planned as one trip rather than a change

## Usage

It will work with any well formed GTFS data set.

Node 22 or later is required for all examples.

```
npm install --save connection-scan-algorithm
```

The package ships both CommonJS and ES modules, so `require` and `import` both work. The examples
below use `require`; the equivalent `import` is the same names from the same place.

Reading the feed is [`@gb-transit/gtfs-loader`](https://www.npmjs.com/package/@gb-transit/gtfs-loader)'s
job, and it is the only runtime dependency.

### Depart After Query

Find the first results that depart after a specific time

```javascript
const fs = require("fs");
const {
  loadGtfs, JourneyFactory, ConnectionScanAlgorithm, ScanResultsFactory, MultipleCriteriaFilter, DepartAfterQuery
} = require("connection-scan-algorithm");

const gtfs = await loadGtfs(fs.createReadStream("gtfs.zip"));
// or toGtfsData(feed) if you already have a feed from @gb-transit/gtfs-loader

const csa = new ConnectionScanAlgorithm(gtfs, new ScanResultsFactory(gtfs));
const query = new DepartAfterQuery(csa, new JourneyFactory(gtfs), [new MultipleCriteriaFilter()]);
const results = query.plan(["TBW"], ["NRW"], new Date(), 9 * 3600);
```

### Group stations

`plan` takes a list of origins and a list of destinations and returns one journey: of those from any
origin to any destination, the one arriving soonest, in the fewest legs.

This differs from [raptor](https://github.com/planarnetwork/raptor), which returns a list for a
group: as well as the soonest arrival it keeps each journey of fewer legs that arrives later. To have
a journey to each destination, plan once per destination and join the results.

- A journey does not walk from one origin to start at another, or finish by walking from one
  destination to another. It may walk to or from a station in neither list.
- A train that calls at several origins is boarded at the last of them, and a journey ends at the
  first destination it reaches.
- Of journeys arriving together in as many legs, the one departing later is returned where the scan
  found both, then the one walking least. The order of the lists makes no difference.
- A station in both lists is not a destination. With no origins or destinations left there is no
  journey.

A journey that ends on foot is compared with the interchange time of the station it walks from
added to it, so a train arriving later can be preferred to it: usually by a few minutes, by 20 or so where
several footpaths follow each other.

### How a scan reads the timetable

The algorithm is the paper's: connections sorted by arrival, read in order, each one taken if it can
be reached and gets somewhere sooner. What makes it quick is what it reads.

`toGtfsData` numbers the stations, and holds the connections as parallel arrays of those numbers and
times rather than as an object each. `ScanResults` keeps a label for each station and number of legs:
the soonest the station is reached in at most that many legs, and the connection achieving it. They
are held in arrays indexed by station and legs, and a connection or footpath is its index, so every
question the scan asks is a few array reads. A scan starts at the first connection arriving after the
departure time and stops once a destination has been reached before the connection it is on
arrives, and whether each trip runs is worked out once per date rather than asked of every connection.

A label per number of legs is what finds the journey with the fewest changes. An arrival a few minutes
later in fewer legs can still make the same onward train, so a station keeps it alongside the sooner
arrival, and a train is boarded from the fewest legs that are in time for it. `JourneyFactory`
returns a destination's earliest arrival, in the fewest legs that arrive then. The labels go up to
`maxLegs`, 8 unless `ScanResultsFactory` is given another. The last holds that many legs or more and
keeps how many, so a longer journey is still found in the fewest legs that arrive as soon, but past
`maxLegs` a later arrival in fewer legs is not kept.

### Stations and platforms

A connection runs between stations, because that is where interchange time and footpaths are
defined and the only place a change of train is possible. A stop that gives a `parent_station` is
read as belonging to it, and a station is named by its `stop_code` where it has one, so that is what
queries are made with and journeys are returned in. `gtfs.stations` maps every feed stop id to the
station it belongs to, which is what `JourneyFactory` needs to cut a leg out of its trip, and
`gtfs.stopTable` numbers the stations.

The stop times of a leg are the feed's own, so a leg between two stations still says which platform
it uses at each end. A call the vehicle only passes through is not somewhere a journey can start or
end, and is left out of the leg.

Footpaths and interchange times come from `transfers.txt`: a row from a stop back to itself is the
interchange time at that station, and a row between two stations is a footpath. A station with no
interchange time is one a change takes no time at.

A footpath is used only on the dates `transfers.txt` allows, by the date searched.
After midnight it must be open on the next date too.

A footpath with a `start_time` and `end_time` can be set off on from the one to the other, which is
checked when the passenger sets off, after the interchange time at the station walked from. One who
is there when it is shut waits for it to open, that day or the next. Hours which leave out no more
than a minute or two at midnight are no limit. The times a journey lists leave out interchange
times: its walks are timed as for someone walking straight on.

A footpath is charged the interchange time at both ends: at the station it starts from, and again at
the station it reaches before a train can be boarded there.

### Joins and splits

A row of `transfer_type` 4 in `transfers.txt` says a vehicle carries on as another trip. The trip a
passenger stays on across that coupling is planned as one trip alongside the two portions, which
still run alone on the days the other does not. A portion that leaves after midnight is moved onto
the day of the trip it continues, so a through journey on a sleeper is planned on the day it departs.

When the through trip and a portion arrive at the same time, the one the passenger is already on is
kept, so a journey never changes trains at a station where the train they are on carries on to the
same place.

## Contributing

Issues and PRs are very welcome. To get the project set up run:

```
git clone git@github.com:planarnetwork/connection-scan-algorithm
npm install
npm test
```

`npm test` lints with [biome](https://biomejs.dev/), typechecks, and runs the unit tests with
[vitest](https://vitest.dev/). `npm run watch-test` reruns them as you edit.

`npm run int -- gtfs.zip TBW NRW 09:00` plans a journey over a real feed, and `npm run perf -- gtfs.zip`
times a set of queries over the GB rail network.

Any change that should reach a user needs a changeset, see [.changeset/README.md](.changeset/README.md).

If you would like to send a pull request please write your contribution in TypeScript and if possible, add a test.

## License

This software is licensed under [GNU GPLv3](https://www.gnu.org/licenses/gpl-3.0.en.html).
