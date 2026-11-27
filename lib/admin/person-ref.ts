import type { PersonRef } from "./person";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An analytics visitor id: the shape the browser mints (lib/analytics), never a free string into a query. */
const VISITOR = /^[A-Za-z0-9_-]{6,64}$/;

/** `user` wins when both are given. Null when neither is a valid id. */
export function personRefFrom(input: { user?: unknown; visitor?: unknown }): PersonRef | null {
  if (typeof input.user === "string" && UUID.test(input.user)) return { kind: "user", id: input.user.toLowerCase() };
  if (typeof input.visitor === "string" && VISITOR.test(input.visitor)) return { kind: "visitor", id: input.visitor };
  return null;
}
