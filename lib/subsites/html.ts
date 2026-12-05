import { Fragment, isValidElement, type ReactElement, type ReactNode } from "react";

/**
 * Our own components → plain HTML, with NO React runtime in the page (owner, 2026-12-05: the subdomain pages must load
 * in under 1.6 s, under 2 s on slow 4G, and weigh under 100 KB — the app's shared JavaScript alone was ~540 KB).
 *
 * A deliberately small renderer for markup-only components: host elements, function components, forwardRef components
 * (lucide icons), fragments and arrays. No state, no effects, no context — a component that needs those has no place on
 * these pages (the forms are plain HTML with a few lines of inline script). Every text and attribute value is escaped.
 */

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** SVG presentation attributes React writes camelCase and the markup spells with hyphens. */
const SVG_HYPHENATED = new Set(["strokeWidth", "strokeLinecap", "strokeLinejoin", "strokeDasharray", "strokeDashoffset", "strokeOpacity", "fillRule", "fillOpacity", "clipRule", "clipPath", "stopColor", "stopOpacity", "textAnchor", "dominantBaseline"]);

/** React prop names whose HTML attribute is not simply the lowercased name. */
const RENAMED: Readonly<Record<string, string>> = { className: "class", htmlFor: "for", defaultValue: "value", defaultChecked: "checked" };

/** Kept exactly as written (the HTML parser would adjust them anyway; writing them right costs nothing). */
const KEEP_CASE = new Set(["viewBox", "preserveAspectRatio"]);

const SKIP = new Set(["children", "key", "ref", "dangerouslySetInnerHTML", "suppressHydrationWarning", "prefetch"]);

const UNITLESS = new Set(["opacity", "zIndex", "fontWeight", "lineHeight", "flex", "flexGrow", "flexShrink", "order", "zoom"]);

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function attrName(prop: string): string {
  if (RENAMED[prop]) return RENAMED[prop]!;
  if (prop.startsWith("aria-") || prop.startsWith("data-") || KEEP_CASE.has(prop)) return prop;
  if (SVG_HYPHENATED.has(prop)) return prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return prop.toLowerCase();
}

function styleText(style: Record<string, unknown>): string {
  return Object.entries(style)
    .filter(([, v]) => v !== null && v !== undefined && v !== false && v !== "")
    .map(([k, v]) => {
      const name = k.startsWith("--") ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      const value = typeof v === "number" && v !== 0 && !UNITLESS.has(k) ? `${v}px` : String(v);
      return `${name}:${value}`;
    })
    .join(";");
}

function attrs(props: Record<string, unknown>): string {
  let out = "";
  for (const [k, v] of Object.entries(props)) {
    // ARIA and data attributes carry the WORD: aria-hidden="true", aria-pressed="false" (a bare attribute is not "true")
    if ((k.startsWith("aria-") || k.startsWith("data-")) && typeof v === "boolean") {
      out += ` ${k}="${v}"`;
      continue;
    }
    if (SKIP.has(k) || v === null || v === undefined || v === false || typeof v === "function") continue;
    if (/^on[A-Z]/.test(k)) continue;
    const name = attrName(k);
    if (k === "style" && typeof v === "object") {
      const css = styleText(v as Record<string, unknown>);
      if (css) out += ` style="${escapeHtml(css)}"`;
      continue;
    }
    out += v === true ? ` ${name}` : ` ${name}="${escapeHtml(String(v))}"`;
  }
  return out;
}

type Renderable = ReactNode | ReactElement;

/** Render a markup-only React tree to an HTML string. Throws on anything that needs the React runtime. */
export function renderToHtml(node: Renderable): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string") return escapeHtml(node);
  if (typeof node === "number" || typeof node === "bigint") return String(node);
  if (Array.isArray(node)) return node.map((n) => renderToHtml(n as Renderable)).join("");
  if (!isValidElement(node)) throw new Error("renderToHtml: unsupported node");
  const el = node as ReactElement<Record<string, unknown>>;
  const { type, props } = el;
  if (type === Fragment) return renderToHtml(props.children as Renderable);
  if (typeof type === "string") {
    const inner = props.dangerouslySetInnerHTML as { __html?: string } | undefined;
    const open = `<${type}${attrs(props)}>`;
    if (VOID.has(type)) return open;
    return `${open}${inner?.__html ?? renderToHtml(props.children as Renderable)}</${type}>`;
  }
  if (typeof type === "function") return renderToHtml((type as (p: unknown) => Renderable)(props));
  // forwardRef (lucide icons) and memo wrappers: call the inner render
  const t = type as { render?: (p: unknown, ref: unknown) => Renderable; type?: unknown };
  if (typeof t.render === "function") return renderToHtml(t.render(props, null));
  if (t.type) return renderToHtml({ ...el, type: t.type } as ReactElement);
  throw new Error("renderToHtml: unsupported component type");
}
