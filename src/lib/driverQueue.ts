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
 * The seats the chauffeur has to fit, in one phrase, or nothing at all.
 *
 * Asked for by the office on New Year's Day, who until then had been typing
 * "2 baby seats" into the note. A note is read by whoever happens to read it;
 * a seat has to be fitted before the car leaves, which makes it the one thing
 * on a job that is work rather than information.
 *
 * Empty when there are none, so the card says nothing rather than saying no,
 * which is what a chauffeur scanning his day wants: silence means the car is
 * already right.
 */
export const seatsNeeded = (j: {
  child_seats?: number | null;
  booster_seats?: number | null;
}): string => {
  const child = j.child_seats ?? 0;
  const booster = j.booster_seats ?? 0;
  const parts: string[] = [];
  if (child > 0) parts.push(`${child} child seat${child === 1 ? "" : "s"}`);
  if (booster > 0) parts.push(`${booster} booster seat${booster === 1 ? "" : "s"}`);
  return parts.join(" and ");
};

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
 * The steps that mean a chauffeur is actually working the job.
 *
 * Deliberately not "has any status at all". Being sent a job and saying yes
 * to it are answers about a future day, not the start of a run.
 */
const UNDER_WAY = ["en_route", "arrived", "pob", "waiting"];

/**
 * Whether a job is the chauffeur's to work right now.
 *
 * Under way beats the calendar: a job collecting at half eleven at night is
 * still his at one in the morning, and nothing should take the buttons off
 * him halfway through a run because the date rolled over.
 *
 * Accepting is not starting. Faz accepted Sunday's job on the Wednesday,
 * which is precisely what the accept button is for, and because any status
 * at all counted as under way it handed the job straight back to him with
 * every step button live: the exact thing the day boundary exists to stop.
 */
export const inHand = <T extends QueueJob>(job: T): boolean =>
  UNDER_WAY.includes(job.driver_status ?? "") || dueToday(job.collection_at);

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

/**
 * How far ahead a chauffeur is looking.
 *
 * Faz, 31 December: "you've got on the concourse today, this week, and this
 * month. Can you do the same on the drivers' app?" The job in hand is already
 * its own section at the top, so these narrow what is still to come.
 */
export type Span = "week" | "month" | "all";

/** Midnight in London at the start of the day this instant falls in. */
const londonMidnight = (at: Date): Date => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(at);
  return new Date(`${parts}T00:00:00Z`);
};

/** The London day a job collects on, as YYYY-MM-DD, for grouping and counting. */
export const londonDay = (iso: string | null | undefined, now = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(iso ? new Date(iso) : now);

/**
 * Whether a job falls inside the span being looked at.
 *
 * Counted in whole days from today rather than to the end of a calendar week,
 * because a chauffeur asking "this week" on a Saturday means the next seven
 * days and not the fourteen hours left of this one. A job with no collection
 * time is always shown: the office is still filling those in and hiding one
 * behind a date it does not have is how a job goes unnoticed.
 */
export const withinSpan = (
  iso: string | null | undefined,
  span: Span,
  now = new Date(),
): boolean => {
  if (span === "all" || !iso) return true;
  const days = span === "week" ? 7 : 31;
  const start = londonMidnight(now);
  const at = londonMidnight(new Date(iso));
  if (at.getTime() < start.getTime()) return true;
  return (at.getTime() - start.getTime()) / 86400000 < days;
};

/**
 * The jobs still to come, gathered under the day they collect on.
 *
 * Faz's other idea was a calendar highlighting the days with jobs on them. A
 * month grid on a phone costs most of the screen to say what a list of days
 * says in a line each, so the days themselves are the headings and a day with
 * nothing on it simply is not there.
 */
export const byDay = <T extends QueueJob>(jobs: T[], now = new Date()) => {
  const days = new Map<string, T[]>();
  for (const job of jobs) {
    const key = job.collection_at ? londonDay(job.collection_at, now) : "no-date";
    const held = days.get(key);
    if (held) held.push(job);
    else days.set(key, [job]);
  }
  // A job with no time yet sits at the end rather than at some imagined date
  return [...days.entries()].sort(([a], [b]) =>
    a === "no-date" ? 1 : b === "no-date" ? -1 : a.localeCompare(b),
  );
};

/**
 * Has this passenger been in the car on this job yet?
 *
 * The one question that decides whether the next pickup is a pickup or a
 * return. Read from what is recorded against the job rather than from the
 * status, because a job can be sitting in "waiting" with no pickup behind
 * it, and a button that says "back on board" to a chauffeur who has not met
 * the passenger is telling him he has already done something he has not.
 */
export const hasBeenAboard = (
  waypoints: { booking_reference: string; kind: string }[],
  reference: string,
): boolean =>
  waypoints.some((w) => w.booking_reference === reference && w.kind === "pob");

/**
 * The shortest thing that says where a job starts.
 *
 * For the one line in the week ahead, which carries the time, the passenger
 * and a hint of where. A postcode is the hint; where a job has none, because
 * it came in with the postcode written into the address, the town will do.
 * The whole address never will: it is the passenger's name that the line is
 * for, and a long address in this slot pushes the name off it.
 */
export const whereShort = (
  where: { line1?: string; town?: string; postcode?: string } | null | undefined,
): string => {
  // Trimmed before choosing, not after: a field holding only spaces is
  // present enough to win an `||` and then leaves the slot blank.
  const first = [where?.postcode, where?.town, where?.line1]
    .map((v) => (v ?? "").trim())
    .find((v) => v !== "");
  return first ?? "";
};
