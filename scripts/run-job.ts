/** Usage: pnpm jobs:run <job>   (jobs: see JOB_NAMES) */
import "./lib/env";
import { isJobName, JOB_NAMES, runJob } from "../src/server/services/jobs";
import { runMain } from "./lib/shutdown";

runMain(async () => {
  const name = process.argv[2] ?? "";
  if (!isJobName(name)) {
    console.error(`Usage: pnpm jobs:run <${JOB_NAMES.join("|")}>`);
    process.exitCode = 2;
    return;
  }
  const started = Date.now();
  const result = await runJob(name);
  console.log(JSON.stringify({ job: name, ms: Date.now() - started, result }, null, 2));
});
