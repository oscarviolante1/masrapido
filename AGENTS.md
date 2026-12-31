# Working on MasRapido

MasRapido shows runners their training plan against what they ran, and their long-term progress, from Garmin data that stays on their own computer. `PROJECT.md` says who it is for, what was decided and what comes next.

## Commands

```bash
npm test             # calculations, plan, sync and service; no dependencies
npm run test:phone   # the page at phone sizes with real taps
BROWSER=webkit npm run test:phone   # the same in Safari's engine
```

`test:phone` needs Playwright in this folder: `npm install --no-save playwright`, then `npx playwright install chromium webkit`. Add a folder to save screenshots: `npm run test:phone -- shots`.

To see the app, open `index.html`. It starts with made-up runs.

**Never run `npm start`, `npm run sync`, `npm run auto:on` or `npm run auto:off` to test a change.** They use the runner's real key, runs and plan, and can contact Garmin or change what starts with their Mac. Test the service through `createMasRapido` with a temporary home and a stand-in for Garmin, as `test/server.test.js` does.

## Layout

| File | What it holds |
|---|---|
| `index.html` | The page, and the order the scripts load in. Each script uses only those before it, or waits until the page runs |
| `src/analysis.js` | Reading the CSV and every calculation. No page code, so Node can test it |
| `src/plan.js` | Reading a plan, matching runs to it and judging them. No page code either |
| `src/app.js` | The Progress and Runs screens, switching screens, saving runs in the browser |
| `src/plan-view.js` | The Plan screen, and changing a planned run |
| `src/run-view.js` | The screen for one run, and the latest run on the Plan screen |
| `src/charts.js` | SVG charts, tooltips, tap and keyboard handling |
| `src/home.js` | The page's connection to `scripts/server.js`. Does nothing when the page is opened any other way |
| `src/demo.js` | The made-up runs, as Garmin CSV text, and the example plan |
| `scripts/garmin-sync.js` | Downloads runs from Garmin's Personal API to a CSV |
| `scripts/server.js` | MasRapido's own service: serves the page to this computer, syncs by itself, keeps the plan in a file |
| `scripts/places.js` | Where the files are on the runner's computer |
| `scripts/autostart.js` | Turns the service on and off as a Mac background program |
| `scripts/phone-check.js` | The phone test, and the README picture |

## Privacy and safety

- **Never commit anyone's running data or training plan**, including in tests, screenshots or issues. Use `src/demo.js` or invented rows.
- **The page talks to nobody but its own service.** Opened as a file or from a website, it makes no requests. Only `scripts/garmin-sync.js` goes online, and only to Garmin.
- **No hosting that stores runs, plans or keys.**
- **Keep the service closed.** It listens on `127.0.0.1`, checks the `Host` header, wants `X-MasRapido` on every change, serves only listed files, and sends a strict content policy, so no inline scripts or styles. Opening it to a phone needs a passcode first.
- **Never print, commit or log a Garmin key or token**, or put one in an error message.
- **A cloud session cannot sync with Garmin.** Sign-in swaps the key for a token on the same address, and the cloud's stored secrets overwrite the token. Ask the runner to run it on their computer.
- **Text from a CSV is untrusted.** Put it in with `textContent`, never `innerHTML`.
- **Keep the storage keys** `running-performance-v1` and `masrapido-plan-v1`, or convert what is saved. Renaming them loses people's runs and plans.

## What it may say

- **Do not overstate.** A change is announced only when `change()` marks it `clear`. If you touch that rule, keep the false-alarm test passing. Equally, never put "no clear change" as no improvement.
- **Never call one run fitter, better or worse**, or add up a score. Its rating says only where it falls in the runner's usual range.
- **Never predict a race from itself**, from that day or from later runs.
- **Never judge a real plan on made-up runs**, or mix the example into a real plan. Never say an interval or threshold run was on plan without lap data.
- Plain, short wording that someone who does not code can follow. No headline.

## How it looks and works

- **No dependencies or build step** in the app. It must work by opening `index.html` from a folder, so use plain scripts, not ES modules.
- **A professional tool, not a game.** White panels on light grey, no dark backgrounds, gradients, shadows or opening animations. One typeface, Avenir Next, at moderate sizes.
- **Colour only where it carries information.** Solid blue means run, pale means planned. Run types are told by name.
- **Phones first:** the next run shows without scrolling, no sideways scrolling of the page at 320 px, controls at least 44 px high, and sizes in `rem` so that large text fits.
- **Do not use `confirm`, `alert` or `prompt`.** Some phone and embedded browsers block them.

## Before finishing a change

1. Add a test for any calculation, plan, sync or service change, and a check in `scripts/phone-check.js` for new screen behaviour.
2. Run the commands above, and look at the page if its appearance changed.
3. Add a line for runners under "Unreleased" in `CHANGELOG.md`, and update `PROJECT.md` if a decision or the next step changed.
4. If the look changed, remake the README picture: `npm run test:phone -- picture`.

To release, move "Unreleased" under a new number and date, and set the same number in `package.json`. Fixes raise the last number, new features the middle one.
