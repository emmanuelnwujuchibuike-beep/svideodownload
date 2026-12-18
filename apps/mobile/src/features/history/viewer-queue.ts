/**
 * The list History's viewer steps through: History hands over the ids on screen just before it opens the viewer,
 * and the viewer takes them once. Opened any other way, the viewer plays the one item it was given.
 */
let pending: { startId: string; ids: string[] } | null = null;

export function setViewerQueue(startId: string, ids: string[]): void {
  pending = { startId, ids };
}

export function takeViewerQueue(startId: string): string[] {
  const q = pending;
  pending = null;
  return q && q.startId === startId && q.ids.includes(startId) ? q.ids : [startId];
}
