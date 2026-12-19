/**
 * Multiple links in Scan & Rewatch — the app's take on the website's Multiple Links
 * (features/downloader/multi-link/*). Several links at once, each read for its items, every item chosen until
 * untoggled, then all saved to Photos one after another.
 *
 * The limits are the website's: how many links this plan may add and how many are read at once come from the admin's
 * batch policy (lib/downloads/multi-link.ts, read through GET /api/v1/app/config). Each file is still charged like a
 * single save (0359: Pro, or the free saves of this account and phone), so there is no reward ad and no daily batch
 * count — a save the member could not make one at a time, they cannot make here either.
 */
import type { SaveFormat } from "./save-plan";

/** Until the policy answers: the website's free defaults (DEFAULT_MULTI_LINK). */
export const FALLBACK_LINK_LIMIT = 3;
export const FALLBACK_CONCURRENCY = 2;
/** Fields shown when the screen opens (never more than the plan allows). */
export const START_FIELDS = 2;

/** Pasted text → the links in it, in order, each once. Text that is plainly not a link is left out. */
export function linksFromText(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const t = raw.trim().replace(/^[<("']+|[>)"'.]+$/g, "");
    if (!t) continue;
    const looksLike = /^https?:\/\//i.test(t) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t);
    if (looksLike && !out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * Pasted links into the fields: empty fields first, then new fields up to the plan's limit. A link already in a field
 * is not added twice. `dropped` is how many did not fit — the screen says so, never silently loses them.
 */
export function fillFields(fields: string[], incoming: string[], limit: number): { fields: string[]; dropped: number } {
  const next = [...fields];
  const have = new Set(next.map((f) => f.trim()).filter(Boolean));
  let dropped = 0;
  for (const link of incoming) {
    if (have.has(link)) continue;
    const empty = next.findIndex((f) => !f.trim());
    if (empty >= 0) next[empty] = link;
    else if (next.length < limit) next.push(link);
    else {
      dropped += 1;
      continue;
    }
    have.add(link);
  }
  return { fields: next, dropped };
}

/** Runs `fn` over `items` with at most `limit` at once; results keep the items' order. */
export async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const lanes = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]!, i);
      }
    }),
  );
  return results;
}

/** One item's key across every link (the same format id can appear in two links). */
export function itemKey(sourceIndex: number, formatId: string): string {
  return `${sourceIndex}:${formatId}`;
}

/** The items still chosen, link by link, in the order they will be saved; links with none chosen are left out. */
export function chosenPlan<S extends { items: SaveFormat[] }>(sources: readonly (S | null)[], unpicked: ReadonlySet<string>): { index: number; source: S; items: SaveFormat[] }[] {
  const plan: { index: number; source: S; items: SaveFormat[] }[] = [];
  sources.forEach((source, index) => {
    if (!source) return;
    const items = source.items.filter((f) => !unpicked.has(itemKey(index, f.formatId)));
    if (items.length > 0) plan.push({ index, source, items });
  });
  return plan;
}

/** The line above the bar while a batch saves: "Link 2 of 3 · 1 of 4 · 40%". */
export function linkLabel(position: number, total: number, inner: string): string {
  return total <= 1 ? inner : `Link ${position + 1} of ${total} · ${inner}`;
}
