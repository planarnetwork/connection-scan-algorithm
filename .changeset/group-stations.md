---
"connection-scan-algorithm": major
---

Plan a group of stations as one place.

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
