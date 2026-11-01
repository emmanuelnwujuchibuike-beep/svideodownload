/**
 * Cut a compiled stylesheet down to the rules a page can use (lib/perf/critical-css.ts, scripts/critical-css.mjs).
 *
 * A rule is removed when every one of its selectors names a class the page's files never mention — the same contract
 * Tailwind applies to utilities ("a class built from a template string at runtime is invisible"), extended to the
 * hand-written rules in globals.css, which Tailwind never purges. Nothing is ever reordered, so every rule that stays
 * cascades exactly as it does in the full sheet.
 *
 * Conservative by construction — a selector is kept when:
 *   · it names no class at all (element, attribute, :root, `*`);
 *   · every class it requires is mentioned by the page (plain classes by whole word, escaped ones such as
 *     `md:p-4` / `w-[3px]` / `dark:bg-x` by their unescaped text);
 *   · its only unknown classes sit inside parentheses (`:not(.x)`, `:is(.dark *)`, `:has(.x)`) — those do not require
 *     the element to carry them.
 * @keyframes no remaining rule or source names are dropped; @font-face, @property and @import are never touched.
 */

/** `has(className)` over a page's source text: whole-word tokens for plain names, substring for escaped ones. */
export function classIndex(text) {
  const tokens = new Set(text.match(/[A-Za-z_][\w-]*/g) ?? []);
  return {
    tokens,
    has: (cls) => (/^-?[A-Za-z_][\w-]*$/.test(cls) ? tokens.has(cls.replace(/^-/, "")) || tokens.has(cls) : text.includes(cls)),
  };
}

/**
 * Drop parenthesised groups (balanced) so classes inside :not()/:is()/:where()/:has() are not treated as required.
 * An ESCAPED paren is part of a class name (`.pt-\[calc\(var\(--x\)\+1rem\)\]`), never a group — counting those cut
 * such classes short and dropped every calc()/var()/clamp()/rgb() utility (caught 2026-11-01 by the computed-style diff).
 */
function outsideParens(selector) {
  let out = "";
  let depth = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "\\") {
      if (depth === 0) out += ch + (selector[i + 1] ?? "");
      i++;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  return out;
}

const CLASS = /\.((?:\\[0-9a-fA-F]{1,6}\s?|\\[^0-9a-fA-F\s]|[\w-])+)/g;

function unescapeCss(name) {
  return name.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (_, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch));
}

/** the classes a selector requires (outside parentheses), unescaped */
export function requiredClasses(selector) {
  return [...outsideParens(selector).matchAll(CLASS)].map((m) => unescapeCss(m[1]));
}

/** true when the selector can only match an element carrying a class the page never names */
export function deadSelector(selector, has) {
  return requiredClasses(selector).some((c) => !has(c));
}

function splitSelectors(selector) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "\\") {
      cur += ch + (selector[i + 1] ?? "");
      i++;
      continue;
    }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Remove, in place, every rule `has` says the page cannot use. `tokens` also keeps @keyframes named in the source. */
export function pruneRoot(root, has, tokens = new Set()) {
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
    const parts = splitSelectors(rule.selector);
    const alive = parts.filter((s) => !deadSelector(s, has));
    if (alive.length === 0) rule.remove();
    else if (alive.length !== parts.length) rule.selector = alive.join(",");
  });
  // empty @media / @supports / @layer / @container left behind
  let changed = true;
  while (changed) {
    changed = false;
    root.walkAtRules((at) => {
      if (/^(media|supports|layer|container)$/i.test(at.name) && at.nodes && at.nodes.length === 0) {
        at.remove();
        changed = true;
      }
    });
  }
  const used = new Set();
  root.walkDecls(/^(-webkit-)?animation(-name)?$/i, (d) => {
    for (const w of d.value.match(/[A-Za-z_][\w-]*/g) ?? []) used.add(w);
  });
  root.walkAtRules(/keyframes$/i, (at) => {
    const name = at.params.trim().replace(/^["']|["']$/g, "");
    if (!used.has(name) && !tokens.has(name)) at.remove();
  });
}
