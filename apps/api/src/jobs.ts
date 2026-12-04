// Durable profile build jobs (D3): state lives in SQLite so a sleeping or restarted service resumes its work.
// One build at a time (0.5 GB RAM). A restarted build replays finished steps from the response cache.
import type { DatabaseSync } from "node:sqlite";
import type { Profile, ProfileStep } from "@mood-mirror/engine/pipeline";

export type BuildFn = (wallet: string, onStep: (s: ProfileStep) => void) => Promise<Profile>;
export type JobState =
  | { status: "ready"; profile: Profile }
  | { status: "building"; step: ProfileStep | null; startedAt: string }
  | { status: "error"; message: string };

interface JobRow {
  wallet: string;
  status: "queued" | "running" | "done" | "error";
  step: ProfileStep | null;
  attempts: number;
  created_at: number;
  error: string | null;
}

export interface JobsOptions {
  maxAttempts?: number;
  maxAgeMs?: number;
  now?: () => number;
  onBuilt?: () => void;
}

export class ProfileJobs {
  private maxAttempts: number;
  private maxAgeMs: number;
  private now: () => number;
  private working: Promise<void> | null = null;

  constructor(private db: DatabaseSync, private build: BuildFn, private opts: JobsOptions = {}) {
    this.maxAttempts = opts.maxAttempts ?? 3;
    this.maxAgeMs = opts.maxAgeMs ?? 24 * 3_600_000;
    this.now = opts.now ?? Date.now;
  }

  /** Boot: jobs that were running when the process stopped go back to the queue. */
  recover(): number {
    const r = this.db.prepare("UPDATE profile_jobs SET status = 'queued', updated_at = ? WHERE status = 'running'").run(this.now());
    return Number(r.changes);
  }

  start(): void {
    this.kick();
  }

  get(wallet: string): JobState {
    const p = this.db.prepare("SELECT json, built_at FROM profiles WHERE wallet = ?").get(wallet) as { json: string; built_at: number } | undefined;
    const job = this.job(wallet);
    if (p) {
      if (this.now() - p.built_at > this.maxAgeMs && (!job || job.status === "done" || job.status === "error")) this.enqueue(wallet);
      return { status: "ready", profile: JSON.parse(p.json) };
    }
    if (job && (job.status === "queued" || job.status === "running")) {
      return { status: "building", step: job.step, startedAt: new Date(job.created_at).toISOString() };
    }
    if (job && job.status === "error") {
      this.enqueue(wallet); // retried on the next request (D3)
      return { status: "error", message: job.error ?? "build failed" };
    }
    this.enqueue(wallet);
    return { status: "building", step: null, startedAt: new Date(this.now()).toISOString() };
  }

  counts(): { queued: number; running: number; error: number } {
    const rows = this.db.prepare("SELECT status, count(*) AS n FROM profile_jobs GROUP BY status").all() as { status: string; n: number }[];
    const n = (s: string) => Number(rows.find((r) => r.status === s)?.n ?? 0);
    return { queued: n("queued"), running: n("running"), error: n("error") };
  }

  /** Resolves when the queue is empty (tests, graceful shutdown). */
  async drain(): Promise<void> {
    while (this.working) await this.working;
  }

  private job(wallet: string): JobRow | undefined {
    return this.db.prepare("SELECT * FROM profile_jobs WHERE wallet = ?").get(wallet) as JobRow | undefined;
  }

  private enqueue(wallet: string): void {
    const t = this.now();
    this.db
      .prepare(
        `INSERT INTO profile_jobs (wallet, status, step, attempts, created_at, updated_at, error) VALUES (?, 'queued', NULL, 0, ?, ?, NULL)
         ON CONFLICT(wallet) DO UPDATE SET status = 'queued', step = NULL, attempts = 0, created_at = excluded.created_at,
           updated_at = excluded.updated_at, error = NULL`,
      )
      .run(wallet, t, t);
    this.kick();
  }

  private kick(): void {
    if (this.working) return;
    this.working = this.loop().finally(() => {
      this.working = null;
    });
  }

  private async loop(): Promise<void> {
    for (;;) {
      const next = this.db.prepare("SELECT * FROM profile_jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1").get() as JobRow | undefined;
      if (!next) return;
      const w = next.wallet;
      this.db.prepare("UPDATE profile_jobs SET status = 'running', attempts = attempts + 1, updated_at = ? WHERE wallet = ?").run(this.now(), w);
      try {
        const profile = await this.build(w, (s) => this.db.prepare("UPDATE profile_jobs SET step = ?, updated_at = ? WHERE wallet = ?").run(s, this.now(), w));
        this.db
          .prepare("INSERT INTO profiles (wallet, json, built_at) VALUES (?, ?, ?) ON CONFLICT(wallet) DO UPDATE SET json = excluded.json, built_at = excluded.built_at")
          .run(w, JSON.stringify(profile), this.now());
        this.db.prepare("UPDATE profile_jobs SET status = 'done', step = NULL, error = NULL, updated_at = ? WHERE wallet = ?").run(this.now(), w);
        this.opts.onBuilt?.();
      } catch (e) {
        const attempts = (this.job(w)?.attempts ?? this.maxAttempts);
        const status = attempts >= this.maxAttempts ? "error" : "queued";
        this.db.prepare("UPDATE profile_jobs SET status = ?, error = ?, updated_at = ? WHERE wallet = ?").run(status, String((e as Error).message ?? e), this.now(), w);
      }
    }
  }
}
