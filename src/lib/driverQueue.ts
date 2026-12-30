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

export const splitJobs = <T extends QueueJob>(jobs: T[], clearedHere: string[] = []) => {
  const finished = (job: T) =>
    isFinished(job.driver_status) || clearedHere.includes(job.reference);
  const live = jobs.filter((j) => !finished(j));
  return {
    /** The only job the chauffeur may act on */
    current: live[0] ?? null,
    /** Visible, but not workable until its turn */
    queue: live.slice(1),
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
