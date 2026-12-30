// The one retry: run once, ask `delayFor` how long to wait after that outcome, and run once more after the wait.
// `delayFor({ value })` or `delayFor({ error })` returns milliseconds, or null for no retry. The second outcome is final.

export async function retryOnce(run, { sleep, delayFor }) {
  let outcome;
  try {
    outcome = { value: await run() };
  } catch (error) {
    outcome = { error };
  }
  const ms = delayFor(outcome);
  if (ms === null || ms === undefined) {
    if ('error' in outcome) throw outcome.error;
    return outcome.value;
  }
  await sleep(ms);
  return run();
}
