/* Where the runs, the plan and the Garmin key live on the runner's computer. */
'use strict';
const path = require('node:path');

function places(home) {
  const folder = path.join(home, 'MasRapido'), secret = path.join(home, '.masrapido');
  return { folder, secret, runs: path.join(folder, 'masrapido-runs.csv'), plan: path.join(folder, 'masrapido-plan.csv'),
    planBefore: path.join(folder, 'masrapido-plan-before.csv'), removedPlan: path.join(folder, 'masrapido-plan-removed.csv'), key: path.join(secret, 'garmin-key'), log: path.join(secret, 'server.log') };
}

module.exports = { places };
