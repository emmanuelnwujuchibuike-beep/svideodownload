import { ArrowRight } from "lucide-react";
import { createElement as h, Fragment, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { escapeHtml, renderToHtml } from "./html";

function Card({ title, children }: { title: string; children?: ReactNode }) {
  return h("section", { className: "card", "aria-labelledby": "t" }, h("h2", { id: "t" }, title), children);
}

describe("the subdomain HTML renderer", () => {
  it("renders elements, components, fragments, arrays and numbers", () => {
    const html = renderToHtml(h(Card, { title: "Hi" }, h(Fragment, null, [1, 2].map((n) => h("span", { key: n }, n)), false, null)));
    expect(html).toBe('<section class="card" aria-labelledby="t"><h2 id="t">Hi</h2><span>1</span><span>2</span></section>');
  });

  it("maps React props to HTML attributes and styles", () => {
    expect(renderToHtml(h("label", { htmlFor: "e", tabIndex: -1 }))).toBe('<label for="e" tabindex="-1"></label>');
    expect(renderToHtml(h("input", { type: "checkbox", required: true, disabled: false, maxLength: 4 }))).toBe('<input type="checkbox" required maxlength="4">');
    expect(renderToHtml(h("div", { style: { aspectRatio: "9 / 16", maxHeight: "28rem", width: 0, zIndex: 3 } }))).toBe('<div style="aspect-ratio:9 / 16;max-height:28rem;width:0;z-index:3"></div>');
    expect(renderToHtml(h("a", { href: "/x", onClick: () => {}, prefetch: false }, "x"))).toBe('<a href="/x">x</a>');
  });

  it("renders lucide icons (forwardRef) as SVG with hyphenated presentation attributes", () => {
    const svg = renderToHtml(h(ArrowRight, { className: "h-4 w-4", "aria-hidden": true }));
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('stroke-width="2"');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).not.toContain("strokeWidth");
  });

  it("teeth: text and attributes are always escaped; only dangerouslySetInnerHTML passes through", () => {
    expect(renderToHtml(h("p", { title: '"><script>x</script>' }, "<img src=x onerror=alert(1)>"))).toBe(
      '<p title="&quot;&gt;&lt;script&gt;x&lt;/script&gt;">&lt;img src=x onerror=alert(1)&gt;</p>',
    );
    expect(renderToHtml(h("script", { dangerouslySetInnerHTML: { __html: "a<b" } }))).toBe("<script>a<b</script>");
    expect(escapeHtml("'&")).toBe("&#39;&amp;");
  });

  it("teeth: a component that needs the React runtime fails loudly instead of rendering wrong", () => {
    const Bad = { $$typeof: Symbol.for("react.context") } as unknown as () => null;
    expect(() => renderToHtml(h(Bad))).toThrow();
  });
});
