import { useSyncExternalStore } from "react";

/** Bottom sheets over the app: track actions, «add to playlist», naming a playlist, playlist actions. */
export type Menu =
  | { kind: "track"; trackId: number; playlistId?: string }
  | { kind: "add"; trackIds: number[]; title?: string }
  | { kind: "name"; playlistId?: string; trackIds?: number[]; openAfter?: boolean }
  | { kind: "playlist"; playlistId: string }
  /** A release, collection or shared list: add all to a playlist, share. */
  | { kind: "list"; title: string; subtitle?: string; ids: number[]; cover?: string; share?: { param: string; text: string } };

type State = { menu: Menu | null; toast: string | null };
let state: State = { menu: null, toast: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const useMenus = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
export const menuOpen = () => state.menu !== null;
export const openMenu = (menu: Menu) => set({ menu });
export const closeMenu = () => set({ menu: null });

let toastTimer = 0;
export function showToast(text: string) {
  clearTimeout(toastTimer);
  set({ toast: text });
  toastTimer = window.setTimeout(() => set({ toast: null }), 2200);
}
