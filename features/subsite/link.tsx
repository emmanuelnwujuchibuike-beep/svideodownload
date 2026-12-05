import type { AnchorHTMLAttributes, ReactNode } from "react";

/**
 * The subdomain pages are plain HTML with no React runtime (lib/subsites/html.ts), so a link is just an anchor — there
 * is no client router to hand a navigation to. Same props as next/link where these pages use them.
 */
export default function Link({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode; prefetch?: boolean }) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
