export interface Collector {
  id: string;
  /** Stable signals are mixed into visitorId. Volatile ones (IPs, battery, viewport) are only reported. */
  stable: boolean;
  /** Rough entropy estimate in bits, used for the confidence model. Heuristic, signals are correlated. */
  bits: number;
  timeoutMs?: number;
  /** Not run unless explicitly listed in options.include (may trigger browser UI or be invasive). */
  optIn?: boolean;
  /** Measures timing, so it runs alone after all other collectors instead of competing with them for the CPU. */
  exclusive?: boolean;
  /**
   * Costs 0.5 s or more (one-time browser init, DRM or network round trips). Skipped by options.fast.
   * Slow collectors are never mixed into visitorId, so `fast: true` yields the same ID.
   */
  slow?: boolean;
  /**
   * Projection of the collected value onto the parts that are reproducible across page loads,
   * zoom levels, window sizes and tab visibility. Only this is hashed into visitorId; the full
   * value is still reported in `components`. Defaults to the whole value.
   * Return `undefined` to contribute nothing for this run (e.g. an unsupported API).
   */
  fingerprint?: (value: any) => unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
  run: () => unknown | Promise<unknown>;
}
