import { useSyncExternalStore } from "react";
import { storage } from "./telegram";

/** Tracks the user doesn't want recommended («Не нравится» in Моя волна). Per user, CloudStorage, chunked. */
let hidden: number[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const CHUNK = 350;

export async function loadDislikes() {
  const out: number[] = [];
  for (let i = 0; i < 10; i++) {
    const v = await storage.get(`dislikes${i}`);
    if (!v) break;
    out.push(...v.split(",").map(Number).filter(Boolean));
  }
  hidden = [...new Set(out)];
  emit();
}

function save() {
  const n = Math.ceil(hidden.length / CHUNK);
  for (let i = 0; i < n; i++) storage.set(`dislikes${i}`, hidden.slice(i * CHUNK, (i + 1) * CHUNK).join(","));
  storage.set(`dislikes${n}`, "");
}

export function setDisliked(id: number, on: boolean) {
  if (on === hidden.includes(id)) return;
  hidden = on ? [id, ...hidden] : hidden.filter((x) => x !== id);
  save();
  emit();
}

export const isDisliked = (id: number) => hidden.includes(id);
export const getDislikes = () => hidden;
export const useDislikes = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => hidden,
  );
