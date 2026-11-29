import { useSyncExternalStore } from "react";
import { storage } from "./telegram";

/** Liked track ids, newest first. Stored per Telegram user in CloudStorage (4 KB per key → split into chunks). */
let likes: number[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const CHUNK = 350; // ~11 chars per id → under 4096

export async function loadLikes() {
  const out: number[] = [];
  for (let i = 0; i < 20; i++) {
    const v = await storage.get(`likes${i}`);
    if (!v) break;
    out.push(...v.split(",").map(Number).filter(Boolean));
  }
  likes = [...new Set(out)];
  emit();
}

function save() {
  const n = Math.ceil(likes.length / CHUNK);
  for (let i = 0; i < n; i++) storage.set(`likes${i}`, likes.slice(i * CHUNK, (i + 1) * CHUNK).join(","));
  storage.set(`likes${n}`, ""); // terminator: drops leftovers of a longer list
}

export function toggleLike(id: number) {
  likes = likes.includes(id) ? likes.filter((x) => x !== id) : [id, ...likes];
  save();
  emit();
}

export const useLikes = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => likes,
  );
export const getLikes = () => likes;
