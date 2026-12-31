/**
 * Which job a chauffeur is working, and which are behind it.
 *
 * Only ever one job is workable at a time. A finished job drops out of the
 * queue for good: a refresh that has not caught up with the server must never
 * hand a cleared job back with its buttons live again.
 */
export interface QueueJob {
  reference: string;
  driver_status: string | null;
  collection_at?: string | null;
}

export const FINISHED = "clear";

/** Nobody came, so the car stood down without the job ever running. */
export const NO_SHOW = "no_show";

/**
 * A job that will not be worked any further.
 *
 * Cleared and nobody turned up are two different things to tell the office,
 * and two different lines on an invoice, but to the phone they are one fact:
 * the job is over, and the next one is the chauffeur's. Asking that question
 * here rather than at each comparison is what stops a no show sitting live on
 * a screen all day, which is exactly what it did before there was a button
 * for it.
 */
export const isFinished = (status: string | null | undefined) =>
  status === FINISHED || status === NO_SHOW;

/**
 * Whether a job is on today, judged in London rather than wherever the phone
 * happens to think it is.
 *
 * A job with no collection time counts as today. The office is still filling
 * those in, and a chauffeur standing at a kerb with a job in front of him
 * must be able to work it. Refusing him the buttons over a blank field would
 * be a worse fault than the one this guards against.
 */
const dueToday = (iso: string | null | undefined): boolean => {
  if (!iso) return true;
  const london = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
  return london(new Date(iso)) === london(new Date());
};

/**
 * Whether a job is the chauffeur's to work right now.
 *
 * Under way beats the calendar: a job collecting at half eleven at night is
 * still his at one in the morning, and nothing should take the buttons off
 * him halfway through a run because the date rolled over.
 */
export const inHand = <T extends QueueJob>(job: T): boolean =>
  !!job.driver_status || dueToday(job.collection_at);

export const splitJobs = <T extends QueueJob>(jobs: T[], clearedHere: string[] = []) => {
  const finished = (job: T) =>
    isFinished(job.driver_status) || clearedHere.includes(job.reference);
  const live = jobs.filter((j) => !finished(j));
  /*
   * The day's work ends at the day. Until now the earliest unfinished job
   * became the one in hand whatever date it was on, so a chauffeur opening
   * the app on Wednesday was handed Sunday's job with every button live: one
   * mis-tap and the office and the passenger are both told a car is on its
   * way, four days early. The office asked for this the morning they saw it.
   */
  const current = live.find(inHand) ?? null;
  return {
    /** The only job the chauffeur may act on */
    current,
    /** Visible, but not workable until its turn */
    queue: live.filter((j) => j.reference !== current?.reference),
    done: jobs.filter(finished),
  };
};

/** Nothing can be pressed on a job that is not the one in hand. */
export const isWorkable = <T extends QueueJob>(
  job: T,
  jobs: T[],
  clearedHere: string[] = []
): boolean => splitJobs(jobs, clearedHere).current?.reference === job.reference;

/**
 * How often a chauffeur standing by says where they are.
 *
 * Three minutes, not three seconds. The office wants to know who is in town
 * when a job comes in, not to watch anybody drive, and a chauffeur sitting
 * outside the Etihad for two hours should not be paying for it in battery.
 * While a job is running the job's own reporting takes over and this stops.
 */
export const STANDING_BY_EVERY_MS = 3 * 60 * 1000;
