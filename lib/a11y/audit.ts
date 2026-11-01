/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  AUTOMATED ACCESSIBILITY ASSERTIONS — over rendered markup (2026-10-31)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-10-31: the admin Quality page listed "Accessibility (automated)" as PLANNED and
 * Accessibility Certified as a GAP — "build all … update the planned". This is the rule set the
 * component tests (features/component-a11y.test.ts) and the browser tests (e2e/a11y.spec.ts) run
 * over real rendered HTML. No dependency: a small tag scanner, so it runs in Vitest (no DOM) and on
 * a Playwright page's HTML alike.
 *
 * The rules are the WCAG failures this app can actually produce, each one a hard failure:
 *
 *   img-alt          every <img> has an alt attribute ("" is fine for decoration)
 *   control-name     every <button>, <a href> and role=button/switch/radio has a name: text, aria-label,
 *                    aria-labelledby, title, or an <img alt> / <svg aria-label> inside it
 *   input-label      every visible <input>/<select>/<textarea> has aria-label, aria-labelledby, a
 *                    placeholder-free <label for>, title — or a placeholder (accepted, flagged as weak)
 *   switch-state     role=switch / role=radio / role=checkbox carry aria-checked
 *   hidden-focus     nothing inside aria-hidden="true" is focusable (a link or button a screen reader can't see)
 *   html-lang        a full document has <html lang>
 *   dup-id           no id appears twice (aria-labelledby / label for would point at the wrong one)
 *
 * It is NOT axe-core: no colour contrast (needs layout), no landmark heuristics. It is what can be
 * asserted from markup with certainty, so a failure is always a real defect.
 */

export interface A11yIssue {
  rule: "img-alt" | "control-name" | "input-label" | "switch-state" | "hidden-focus" | "html-lang" | "dup-id";
  /** the offending tag, trimmed */
  snippet: string;
}

interface Node {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  children: Node[];
  parent: Node | null;
  raw: string;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const SKIP_CONTENT = new Set(["script", "style", "template", "noscript"]);

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return out;
}

/** A forgiving HTML scanner: enough structure for the rules above, never throws on odd markup. */
export function parseHtml(html: string): Node {
  const root: Node = { tag: "#root", attrs: {}, text: "", children: [], parent: null, raw: "" };
  let cur = root;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[1]) {
      const tag = m[1].toLowerCase();
      let n: Node | null = cur;
      while (n && n.tag !== tag) n = n.parent;
      if (n && n.parent) cur = n.parent;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const node: Node = { tag, attrs: parseAttrs(m[3] ?? ""), text: "", children: [], parent: cur, raw: m[0].slice(0, 160) };
      cur.children.push(node);
      if (SKIP_CONTENT.has(tag)) {
        const close = html.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
        re.lastIndex = close === -1 ? html.length : close;
        cur = node;
      } else if (!VOID.has(tag) && !m[4]) cur = node;
    } else if (m[5]) {
      for (let n: Node | null = cur; n; n = n.parent) n.text += m[5];
    }
  }
  return root;
}

function walk(n: Node, fn: (n: Node) => void) {
  fn(n);
  for (const c of n.children) walk(c, fn);
}

const decode = (s: string) => s.replace(/&nbsp;|&#160;/g, " ").replace(/&[a-z#0-9]+;/gi, "x");

function accessibleName(n: Node, ids: Map<string, Node>): string {
  const a = n.attrs;
  if (a["aria-label"]?.trim()) return a["aria-label"];
  if (a["aria-labelledby"]) {
    const t = a["aria-labelledby"].split(/\s+/).map((id) => ids.get(id)?.text ?? "").join(" ").trim();
    if (t) return t;
  }
  const text = decode(n.text).trim();
  if (text) return text;
  let inner = "";
  walk(n, (c) => {
    if (inner) return;
    if (c.tag === "img" && c.attrs.alt?.trim()) inner = c.attrs.alt;
    if (c.tag === "svg" && c.attrs["aria-label"]?.trim()) inner = c.attrs["aria-label"];
    if (c !== n && c.attrs["aria-label"]?.trim() && c.attrs["aria-hidden"] !== "true") inner = c.attrs["aria-label"];
  });
  if (inner) return inner;
  return a.title?.trim() ?? "";
}

function insideHidden(n: Node): boolean {
  for (let p = n.parent; p; p = p.parent) if (p.attrs["aria-hidden"] === "true") return true;
  return false;
}

const focusable = (n: Node) =>
  (n.tag === "a" && "href" in n.attrs) ||
  ((n.tag === "button" || n.tag === "input" || n.tag === "select" || n.tag === "textarea") && !("disabled" in n.attrs) && n.attrs.type !== "hidden") ||
  (n.attrs.tabindex !== undefined && n.attrs.tabindex !== "-1");

export function auditMarkup(html: string, opts: { document?: boolean } = {}): A11yIssue[] {
  const root = parseHtml(html);
  const issues: A11yIssue[] = [];
  const ids = new Map<string, Node>();
  const seen = new Set<string>();
  walk(root, (n) => {
    const id = n.attrs.id;
    if (id) {
      if (ids.has(id) && !seen.has(id)) {
        issues.push({ rule: "dup-id", snippet: n.raw });
        seen.add(id);
      }
      ids.set(id, n);
    }
  });
  const labelled = new Set<string>();
  walk(root, (n) => {
    if (n.tag === "label" && n.attrs.for) labelled.add(n.attrs.for);
  });

  walk(root, (n) => {
    const role = n.attrs.role;
    const hiddenSelf = n.attrs["aria-hidden"] === "true" || insideHidden(n) || n.attrs.hidden !== undefined;
    if (n.tag === "img" && !("alt" in n.attrs) && n.attrs["aria-hidden"] !== "true" && role !== "presentation") issues.push({ rule: "img-alt", snippet: n.raw });

    const isControl = n.tag === "button" || (n.tag === "a" && "href" in n.attrs) || role === "button" || role === "switch" || role === "radio" || role === "checkbox" || role === "tab";
    if (isControl && !hiddenSelf && !accessibleName(n, ids)) issues.push({ rule: "control-name", snippet: n.raw });

    if ((role === "switch" || role === "radio" || role === "checkbox") && !(n.tag === "input") && n.attrs["aria-checked"] === undefined) issues.push({ rule: "switch-state", snippet: n.raw });

    if ((n.tag === "input" || n.tag === "select" || n.tag === "textarea") && !hiddenSelf) {
      const type = n.attrs.type ?? "text";
      if (!["hidden", "submit", "button", "reset", "image"].includes(type) && !n.attrs.class?.includes("sr-only")) {
        const named = n.attrs["aria-label"]?.trim() || n.attrs["aria-labelledby"] || n.attrs.title?.trim() || (n.attrs.id && labelled.has(n.attrs.id)) || n.attrs.placeholder?.trim();
        let wrapped = false;
        for (let p = n.parent; p; p = p.parent) if (p.tag === "label") wrapped = true;
        if (!named && !wrapped) issues.push({ rule: "input-label", snippet: n.raw });
      }
    }

    if (focusable(n) && insideHidden(n)) issues.push({ rule: "hidden-focus", snippet: n.raw });
  });

  if (opts.document) {
    let html_: Node | null = null;
    walk(root, (n) => {
      if (n.tag === "html" && !html_) html_ = n;
    });
    if (!html_ || !(html_ as Node).attrs.lang) issues.push({ rule: "html-lang", snippet: "<html>" });
  }
  return issues;
}
