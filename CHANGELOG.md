# Changelog

## Unreleased

- Choosing miles or kilometres now shows the same runs in that unit. Before, 8 km became 8 miles.
- A marathon is no longer predicted from a much shorter run, and each range uses only races of similar length. A prediction resting on one run far faster than your others says so.
- A file saved again by a spreadsheet no longer adds every run twice.
- A race marked in Garmin is ticked even if the run was loaded before.
- With MasRapido open in two tabs, one no longer undoes the other's changes to your runs or plan.
- A plan row that cannot be read is named by its number, with what to write instead. Rest days are left out quietly.
- With MasRapido's own service, rows it cannot read in your plan file are pointed out, and the file is kept before it is changed.
- Heart rates such as "145 bpm" or "<145", and paces a spreadsheet wrote as 00:05:40, are understood in a plan.
- With two runs planned on one day, a run counts for the one it fits best.
- In Safari, a half-finished **Remove my runs** or **Remove plan** is taken back when you tap elsewhere. Before, one later tap removed everything.
- After removing runs or the plan, the page shows that it was done.
- On tablets, the month shows its weekly totals in full. Pale grey text is darker, and keyboard focus no longer hides behind the bottom bar.
- A file with an impossible cadence no longer freezes Progress.
- The README explains the terminal steps, updating, and where to keep the folder on a Mac.
- Works with high-contrast colours, and screen readers hear what the trend charts say.
- A change to the plan that could not be saved is taken back, and the reason stays in view.
- A month that began before the plan, or ended after it, no longer counts those runs against the plan.
- In a week without a plan, screen readers hear only the distance run.

## 0.1.0 (31 December 2026)

First version.

- **Plan:** your next run, every week up to the race, and each run checked against what you ran. Build the plan in the page or load it from a CSV.
- **One run:** pace, heart rate and cadence beside your 6- and 12-month averages, and whether each was usual for you in similar runs.
- **Progress:** heart rate and cadence at the same pace over 12 months, 2 years or all time. A change is called clear only when it is bigger than your usual ups and downs.
- **Race predictions** from 5 km to the marathon, checked against your past races.
- **Your runs** from Garmin Connect's CSV, in kilometres or miles, or from an optional sync on your own computer. On a Mac, new runs can arrive by themselves.
- Fits phone and computer screens, by tap, mouse or keyboard. Nothing is uploaded.
