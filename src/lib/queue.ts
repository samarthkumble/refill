import type { Db } from "./db";

export type Job = { id: number; clinic_id: string | null; kind: string; payload: Record<string, unknown>; attempts: number; max_attempts: number };

export async function enqueue(db: Db, j: { clinicId: string; kind: string; payload: Record<string, unknown>; runAt?: Date; dedupeKey?: string }) {
  await db.q(
    `insert into jobs (clinic_id, kind, payload, run_at, dedupe_key) values ($1, $2, $3, coalesce($4::timestamptz, now()), $5)
     on conflict (dedupe_key) do nothing`,
    [j.clinicId, j.kind, JSON.stringify(j.payload), j.runAt?.toISOString() ?? null, j.dedupeKey ?? null],
  );
}

/**
 * Claims due jobs. FOR UPDATE SKIP LOCKED lets any number of serverless instances drain the same queue
 * without taking the same job; a job whose worker died is picked up again once its lease runs out.
 */
export async function claim(db: Db, limit: number, clinicId?: string): Promise<Job[]> {
  const jobs = await db.q<Job & { run_at: Date }>(
    `update jobs set status = 'running', attempts = attempts + 1, locked_until = now() + interval '60 seconds'
     where id in (
       select id from jobs
       where ((status = 'queued' and run_at <= now()) or (status = 'running' and locked_until < now()))
         and ($2::uuid is null or clinic_id = $2::uuid)
       order by run_at, id
       limit $1
       for update skip locked)
     returning id, clinic_id, kind, payload, attempts, max_attempts, run_at`,
    [limit, clinicId ?? null],
  );
  // UPDATE ... RETURNING has no defined order: process in arrival order, so the first patient to reply is the first served.
  return jobs.sort((a, b) => new Date(a.run_at).getTime() - new Date(b.run_at).getTime() || Number(a.id) - Number(b.id));
}

export async function finish(db: Db, id: number) {
  await db.q("update jobs set status = 'done', finished_at = now(), locked_until = null where id = $1", [id]);
}

/** Failed attempts go back on the queue with exponential backoff until max_attempts, then stay failed for a person to see. */
export async function fail(db: Db, job: Job, error: string) {
  const last = job.attempts >= job.max_attempts;
  const delaySec = Math.min(2 ** job.attempts, 60);
  await db.q(
    `update jobs set status = $2, last_error = $3, locked_until = null,
       run_at = case when $2 = 'queued' then now() + make_interval(secs => $4) else run_at end,
       finished_at = case when $2 = 'failed' then now() else null end
     where id = $1`,
    [job.id, last ? "failed" : "queued", error.slice(0, 500), delaySec],
  );
  return last;
}
