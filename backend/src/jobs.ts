import { runPaymentDeadlines } from "./modules/payments/deadlines";
import { runRent } from "./modules/payments/rent";

// Work that happens by itself, inside the API process. Each job locks what it changes and checks it
// again, so running more than one API at once is safe.

const EVERY_MS = 10 * 60_000;

/** Runs the jobs now and every ten minutes. Returns a function that stops them, after any run in progress. */
export function startJobs() {
  let running: Promise<void> | null = null;

  const run = async () => {
    try {
      const { reminded, cancelled } = await runPaymentDeadlines();
      if (reminded || cancelled) console.info(`[jobs] payment deadlines: ${reminded} reminded, ${cancelled} cancelled`);
    } catch (err) {
      console.error("[jobs] payment deadlines failed:", err);
    }
    try {
      const { billed, chased } = await runRent();
      if (billed || chased) console.info(`[jobs] rent: ${billed} invoices made, ${chased} reminders sent`);
    } catch (err) {
      console.error("[jobs] rent failed:", err);
    }
  };
  const tick = () => {
    running ??= run().finally(() => (running = null));
  };

  tick();
  const timer = setInterval(tick, EVERY_MS);
  return async () => {
    clearInterval(timer);
    await running;
  };
}
