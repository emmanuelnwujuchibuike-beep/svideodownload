/**
 * The composer's emoji sheet: the common emoji, by group, and putting one where the cursor is.
 */
export const EMOJI_GROUPS: { label: string; emoji: string[] }[] = [
  { label: "Smileys", emoji: ["😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "😉", "😊", "😇", "🥰", "😍", "🤩", "😘", "😋", "😛", "😜", "🤪", "🤗", "🤭", "🤫", "🤔", "😐", "😏", "😒", "🙄", "😬", "😌", "😔", "😴", "😷", "🥵", "🥶", "🤯", "🥳", "😎", "🤓", "😕", "😟", "😮", "😲", "🥺", "😢", "😭", "😱", "😤", "😡", "🤬", "💀", "🤡", "👻", "👽", "🤖", "💩"] },
  { label: "Gestures", emoji: ["👍", "👎", "👌", "🤌", "✌️", "🤞", "🤟", "🤙", "👋", "👏", "🙌", "👐", "🤲", "🙏", "🤝", "💪", "👀", "🫶", "☝️", "👉", "👈", "👇", "✊", "👊"] },
  { label: "Hearts", emoji: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❤️‍🔥", "💕", "💞", "💓", "💗", "💖", "💘", "💝"] },
  { label: "Celebrate", emoji: ["🎉", "🎊", "🎂", "🎁", "🎈", "✨", "🔥", "💯", "⭐", "🌟", "⚡", "🏆", "🥇", "👑", "💎", "💰"] },
  { label: "Things", emoji: ["☕", "🍕", "🍔", "🍟", "🍿", "🍩", "🍫", "🍻", "🥂", "⚽", "🏀", "🎮", "🎧", "🎵", "📸", "🎬", "📱", "💻", "✈️", "🚗", "🏖️", "🌍", "🌙", "☀️", "🌈", "🌸", "🌹", "🐶", "🐱", "🦁"] },
];

/** Put `insert` into `text` over the selection [start, end) — at the end when there's no selection yet — and say
 * where the cursor goes. Refuses (returns null) when the result would pass `max` characters. */
export function insertAt(text: string, insert: string, sel: { start: number; end: number } | null, max: number): { text: string; cursor: number } | null {
  const start = Math.min(sel?.start ?? text.length, text.length);
  const end = Math.min(Math.max(sel?.end ?? start, start), text.length);
  const next = text.slice(0, start) + insert + text.slice(end);
  if (next.length > max) return null;
  return { text: next, cursor: start + insert.length };
}
