# MasRapido: project brief

## Goal

Let runners see their training plan, how each run went against it, and their long-term progress in one place, on a phone.

- **Audience:** runners with years of Garmin data who follow a plan.
- **Problem:** Garmin has the data but does not show cadence and heart rate well over time, Strava keeps many of its stats behind a paid plan, and neither compares a plan with what was run in a clear way.
- **Main task:** open the week, see what to run, and see how the last run went against the plan.
- **Stage:** first public version. The sync, the calculations and the Plan, Progress and Runs screens have been tried with real Garmin data.
- **Success:** a runner follows a whole plan in it, and stops needing a spreadsheet.

## Decisions

The rules that follow from these are in `AGENTS.md`, and the calculations in `docs/how-it-works.md`.

| Decision | Why |
|---|---|
| Built from scratch, not a fork | To stay small. [activity-analysis](https://github.com/KodAgge/activity-analysis) does more and is an alternative |
| Reads a CSV, from Garmin's own export or the sync script | The export needs no key, and the sync saves repeating it. Both give one average per run |
| Everything stays in the browser, or on the runner's own computer | Health data is private, and nothing needs installing to try it |
| Not commercial, and each runner uses their own Garmin key | Garmin's Personal API is for a person's own data, and its terms forbid commercial use (read 31 December 2026). An app that fetched other people's runs would need Garmin's business programme |
| With the service on, the plan is a file on the computer | So every browser there shows the same plan |
| New runs are fetched when the last ones are four hours old, or half an hour when the page opens | Recent enough after a run, without asking Garmin all day |
| Compare at the same pace | Raw heart rate and cadence mostly show how fast each run was |
| A cautious rule for a clear change | Fixed cutoffs often announce changes that are not there. The cost is that real improvements are often missed, so the page says so |
| "All time" compares the same time of year | Otherwise summer heat alone looks like a change in fitness |
| At least six runs on each side of a change | Three runs just after a break could make a large change look clear |
| Point out long breaks, but still show the change | It may be real, but part of it may be getting back into shape |
| One run gets plain averages, and a rating against similar runs only | On averages alone, nearly every fast run looks high |
| No overall score for a run | Pace, heart rate and cadence have no shared good direction |
| No race predicted from a run less than 1/2.5 of its length, and ranges only from similar races | A hard 3 km gave a marathon time, and three 5 km races gave a marathon range two minutes wide (31 December 2026) |
| No distance per heartbeat | It is not adjusted for pace, so it can contradict the heart rate chart |
| Each type of run is judged on what matters for it | An easy run is about effort, a long run about distance |
| The example plan cannot be changed | The first run added starts the runner's own plan, so made-up and real never mix |
| The plan comes first, progress second | The plan is needed every day, long-term trends now and then |
| A quiet, professional look with one typeface | The numbers are the point. Decoration makes them harder to read, and the typeface is already on Macs and iPhones |

## Known gaps

- The page fits phones, but there is no easy way to open it on one yet.
- Not tested on a real iPhone, with a screen reader, or after a full restart of a Mac with the service on.
- The one-run screen has only been tried with made-up runs.
- The clear-change rule was tuned on simulated runners, not on many real ones.
- A prediction still uses one run far better than all others. The page asks the runner to check it, because it may be a real race.

## Next

1. The Garmin export steps on the Runs screen, and a more useful first screen without a plan.
2. Laps from Garmin, so interval and threshold runs can be checked repeat by repeat, and left out of trends.
3. The last six runs together, and the same run a year ago.

## Not now

Second-by-second recordings, hill adjustment, warnings for a new watch, accounts, sleep and AI recommendations.
