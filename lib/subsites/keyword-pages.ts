/**
 * Keyword pages for the subdomains (owner, 2026-12-05: "I need each sitemap to have about 60 keywords and pages each" —
 * chose REAL pages, never doorway clones; "do all subdomains keywords").
 *
 * One record per page: the search it answers (`keyword`, which sits in its title, heading and words), its own lead,
 * two reasons, three tips and its own questions. The shared template (features/subsite/keyword-page.tsx) adds what is
 * LIVE on each site — wallpapers, prices, fees — so a page never repeats another's text and never states a number that
 * is not measured or configured. `keywordPageProblems` is the quality bar every site's test runs.
 */
export interface KeywordPage {
  slug: string;
  group: string;
  keyword: string;
  /** < 70 characters; the layout adds the site name */
  title: string;
  /** 70–170 characters */
  description: string;
  h1: string;
  lead: string;
  why: [string, string];
  tips: [string, string, string];
  faq: { q: string; a: string }[];
}

export interface KeywordGroup {
  id: string;
  title: string;
  lead: string;
}

/** Up to `n` other pages of the same group, starting after this one, so every page links onward and none is orphaned. */
export function relatedKeywordPages<T extends KeywordPage>(pages: readonly T[], page: T, n = 6): T[] {
  const same = pages.filter((p) => p.group === page.group && p.slug !== page.slug);
  const i = pages.indexOf(page);
  const start = same.findIndex((p) => pages.indexOf(p) > i);
  return (start < 0 ? same : [...same.slice(start), ...same.slice(0, start)]).slice(0, n);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Everything wrong with a set of keyword pages — empty when they are all distinct, well-formed and on-keyword. */
export function keywordPageProblems(pages: readonly KeywordPage[], groups: readonly KeywordGroup[]): string[] {
  const out: string[] = [];
  const seen = new Map<string, string>();
  const once = (kind: string, value: string, slug: string) => {
    const k = `${kind}:${norm(value)}`;
    const prev = seen.get(k);
    if (prev) out.push(`${slug}: same ${kind} as ${prev}`);
    else seen.set(k, slug);
  };
  for (const p of pages) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)) out.push(`${p.slug}: bad slug`);
    if (!groups.some((g) => g.id === p.group)) out.push(`${p.slug}: unknown group ${p.group}`);
    if (p.title.length > 70) out.push(`${p.slug}: title ${p.title.length} chars`);
    if (p.description.length < 70 || p.description.length > 170) out.push(`${p.slug}: description ${p.description.length} chars`);
    const kw = norm(p.keyword).split(" ").filter((w) => w.length > 3);
    const head = norm(`${p.title} ${p.h1}`);
    if (!kw.some((w) => head.includes(w))) out.push(`${p.slug}: keyword "${p.keyword}" not in title or heading`);
    if (p.faq.length < 2) out.push(`${p.slug}: fewer than 2 questions`);
    for (const [kind, v] of [["slug", p.slug], ["keyword", p.keyword], ["title", p.title], ["description", p.description], ["h1", p.h1], ["lead", p.lead]] as const) once(kind, v, p.slug);
    for (const s of [...p.why, ...p.tips]) once("sentence", s, p.slug);
    for (const f of p.faq) once("question", f.q, p.slug);
  }
  return out;
}
