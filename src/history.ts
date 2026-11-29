import { useSyncExternalStore } from "react";
import { storage } from "./telegram";

/** Recently played track ids, newest first. Stored per Telegram user (CloudStorage), so phone and computer share it. */
const MAX = 40;
let recent: number[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function loadRecent() {
  const v = await storage.get("recent");
  recent = v ? v.split(",").map(Number).filter(Boolean) : [];
  emit();
}

export function pushRecent(id: number) {
  if (recent[0] === id) return;
  recent = [id, ...recent.filter((x) => x !== id)].slice(0, MAX);
  storage.set("recent", recent.join(","));
  emit();
}

export const getRecent = () => recent;
export const useRecent = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => recent,
  );
