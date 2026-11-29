import { useSyncExternalStore } from "react";

export type Tab = "home" | "search" | "library";
export type Route = { name: Tab } | { name: "artist"; id: number } | { name: "album"; id: number } | { name: "releases"; artistId: number; kind: "albums" | "singles" | "live" }
  /** "likes" | "u:<user playlist id>" | "c:<collection id>" */
  | { name: "playlist"; id: string };

/** A history stack per tab, like native music apps. */
type State = { tab: Tab; stacks: Record<Tab, Route[]>; sheet: boolean };
let state: State = {
  tab: "home",
  stacks: { home: [{ name: "home" }], search: [{ name: "search" }], library: [{ name: "library" }] },
  sheet: false,
};
const listeners = new Set<() => void>();
const set = (s: State) => {
  state = s;
  listeners.forEach((l) => l());
  window.scrollTo(0, scrollMemory.get(top()) ?? 0);
};

const scrollMemory = new Map<Route, number>();
const top = () => state.stacks[state.tab][state.stacks[state.tab].length - 1]!;

export const useRouter = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
export const currentRoute = (s = state) => s.stacks[s.tab][s.stacks[s.tab].length - 1]!;
export const canGoBack = (s = state) => s.sheet || s.stacks[s.tab].length > 1;

export function go(r: Route) {
  scrollMemory.set(top(), window.scrollY);
  set({ ...state, sheet: false, stacks: { ...state.stacks, [state.tab]: [...state.stacks[state.tab], r] } });
  window.scrollTo(0, 0);
}

export function back() {
  if (state.sheet) return openSheet(false);
  const stack = state.stacks[state.tab];
  if (stack.length < 2) return;
  scrollMemory.delete(top());
  set({ ...state, stacks: { ...state.stacks, [state.tab]: stack.slice(0, -1) } });
}

export function switchTab(tab: Tab) {
  scrollMemory.set(top(), window.scrollY);
  // Tapping the active tab again pops to its root.
  if (tab === state.tab) {
    set({ ...state, sheet: false, stacks: { ...state.stacks, [tab]: state.stacks[tab].slice(0, 1) } });
    window.scrollTo(0, 0);
    return;
  }
  set({ ...state, tab, sheet: false });
}

export function openSheet(open: boolean) {
  state = { ...state, sheet: open };
  listeners.forEach((l) => l());
}
