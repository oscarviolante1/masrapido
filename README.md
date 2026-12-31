# MasRapido

**See if you're getting faster.**

Follow a training plan, compare each run with your own averages, and see whether you are getting fitter, from years of Garmin runs. It checks each run against your plan by week and month, tracks heart rate and cadence **at the same pace** over time, and predicts race times.

![The Plan screen, one run and Progress on a phone](docs/screenshot.png)

*Made-up runs.*

## Use it

1. On a computer, download this repository (the green **Code** button, then **Download ZIP**) and unzip it. There is no easy way to open it on a phone yet.
2. Open `index.html` in your browser. There is nothing to install, and it starts with made-up runs.
3. In [Garmin Connect](https://connect.garmin.com) on the web, set to English, go to Activities, then Running. Scroll until all your runs have loaded, then choose **Export CSV**.
4. In MasRapido, open **Runs**, press **Load runs or plan** and pick the file. When you have new runs, load a newer CSV; runs you already have are not added twice.

Your file is read in your browser and never uploaded. Your runs and race ticks are kept in that browser until you press **Remove my runs**. Safari may [delete them](https://webkit.org/tracking-prevention/) after about a week without a visit, so keep the CSV. Do not open HTML files you do not trust in the same browser: some browsers let one file on your computer read what another has saved.

To update, download it again and open the new `index.html`. If your runs are not there, load your CSV and plan again.

### Sync from Garmin instead (optional)

This saves exporting by hand. It runs on your own computer and uses Garmin's official Personal API.

**For personal use only.** Garmin offers this API for [your own data and non-commercial use](https://developer.garmin.com/gc-developer-program/personal/personal-faq/), so use your own key, for your own runs. MasRapido is a free personal project: it makes no money from Garmin's API and never receives your key or data.

1. Install [Node](https://nodejs.org) (the version marked LTS, 22 or newer).
2. Create a key on [Garmin's Personal API page](https://connect.garmin.com/app/settings/personalApiToken).
3. Move the unzipped folder, `masrapido-main`, into your home folder. Open Terminal (on Windows, PowerShell), type `cd ~/masrapido-main` and press Enter. Then run:

   ```bash
   node scripts/garmin-sync.js
   ```

4. Paste the key when asked. It stays hidden, is saved only on your computer, and is sent only to Garmin.
5. In MasRapido, open **Runs**, press **Load runs or plan** and choose `masrapido-runs.csv` in the `MasRapido` folder of your home folder.

Run the same command whenever you want newer runs. Runs you marked as a race in Garmin are ticked for you.

Garmin keys expire after 30, 90 or 180 days, or a year, whichever you chose. When yours does, create a new one, delete `garmin-key` in the `.masrapido` folder of your home folder, and run the command again. That folder is hidden: on a Mac, press Cmd+Shift+. in Finder to see it.

To stop using it, delete the `.masrapido` folder in your home folder and remove the key on Garmin's page.

### Let new runs arrive by themselves (Mac)

After the sync has worked once, run this in the project's folder:

```bash
npm run auto:on
```

Then open and bookmark [http://localhost:7223](http://localhost:7223). MasRapido now starts with your Mac and gets new runs every four hours while it is awake, when you open the page if the last sync is over half an hour old, and when you press **Sync now**. Only this computer can open that address, but anyone logged in to it can, under any account.

Your plan is kept in `masrapido-plan.csv` in the `MasRapido` folder of your home folder. Race ticks stay in each browser. If you move the project's folder or change your version of Node, run the command again. Keep the project out of Downloads, Desktop and Documents, where macOS may stop it from starting. If you use `git clone` in your home folder, give the project's folder another name, such as `masrapido-app`: a Mac treats `masrapido` and `MasRapido`, where your runs are kept, as the same folder.

To turn it off, run `npm run auto:off`. Your files stay. On other systems, `npm start` does the same for as long as its window is open.

### Your training plan

Press **Add a run** to build a plan in the page, or make one in a spreadsheet, save it as CSV and load it on the **Runs** screen. It needs these column names, with distance in kilometres and pace per kilometre; the last three can be empty:

```csv
Date,Type,Distance km,Max HR,Pace,Details
2027-05-04,Interval,8,,4:30,5 x 800 m
2027-05-06,Easy run,7,145,,
2027-05-09,Long run,14,145,,
2027-06-20,Race,10,,4:50,Town 10K
```

Types are easy, long, interval, threshold and race. Rest days can be left in. In your own plan, tap a planned run to change, move or delete it. **Save plan as a file** makes a copy you can load in another browser or on another computer. Loading a plan replaces the one you have.

## What it shows

**Plan**

- Your next run, and a chart of planned and run distance for every week up to the race. Tap a week to open it.
- Each week and month: what kind of run, how far, and how much of it you did.
- Easy and long runs are checked on heart rate, if you set a limit, and distance. Interval and threshold runs are checked the same way but never on pace, because one average per run cannot show each repeat. Races are checked against the goal pace.
- Tap a completed run to see how it compares with your averages.
- A run on another day still counts if it is within two days, in the same week, and of similar length.

**One run**

- Pace, heart rate and cadence beside your **6- and 12-month averages**, with how far above or below each one was.
- Whether that was **usual for you**. A fast run raises heart rate and cadence by itself, so these are compared with your runs at a similar pace, and pace with your runs of a similar distance.
- Your last five similar runs, side by side.

**Progress**

- **Heart rate at the same pace.** Average heart rate goes up when you simply run faster. Here that effect is taken out, so a falling line usually means better aerobic fitness.
- **Cadence at the same pace.** The same idea, so a change in form is not confused with a change in speed.
- **Distance per month**.
- **Race predictions** for 5 km to the marathon. Tick your past races, which you can search for by name, month or distance, and each is predicted using only the runs before it, so you can see how far to trust the numbers. A race much longer than your recent runs is not predicted.

## How it works

Each run is compared with your own runs from the same weeks, to measure how much speed alone moves your heart rate and cadence. That part is taken out, and the line is a 42-day average of what is left. A change is only called clear when it is bigger than your usual ups and downs. [How it works](docs/how-it-works.md) has the exact rules.

## Limits

- It uses one average per run, so intervals and hills blur the picture. An interval session is left out of what is usual for you only when its name or your plan says it is one. Doing many more intervals than last year can look like a small change in fitness.
- **No clear change does not mean no improvement.** The rule is cautious, so it misses many small improvements and some larger ones. Now and then it also calls a change clear that is not real.
- Treadmill and trail runs count towards distance but not towards trends or predictions, because their pace is not comparable.
- Heat, hills, and a new watch or chest strap can all shift heart rate.
- A prediction rests on one run, your best. If its distance was recorded wrongly, the prediction is wrong too.
- If you have not run hard in the last 120 days, predictions will be too slow.
- It is not medical advice, and it is not affiliated with Garmin. Garmin is a trademark of Garmin Ltd. or its subsidiaries.

## Problems and ideas

Open an issue, and describe the problem without attaching your runs, plan or Garmin key: issues are public. For a security problem, use [a private report](https://github.com/oscarviolante1/masrapido/security/advisories/new) instead.

## Develop

Plain HTML, CSS and JavaScript with no dependencies. `npm test` runs the tests. [AGENTS.md](AGENTS.md) has the layout and rules, [PROJECT.md](PROJECT.md) the decisions and next steps, and [CHANGELOG.md](CHANGELOG.md) what changed.

## License

[MIT](LICENSE)
