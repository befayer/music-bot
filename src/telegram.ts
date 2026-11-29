/** Thin wrapper over Telegram.WebApp — everything also works in a plain browser. */

type CloudStorage = {
  getItem(key: string, cb: (err: string | null, value?: string) => void): void;
  setItem(key: string, value: string, cb?: (err: string | null, ok?: boolean) => void): void;
};
type WebApp = {
  initData: string;
  initDataUnsafe: { start_param?: string; user?: { first_name?: string } };
  version: string;
  colorScheme: "light" | "dark";
  ready(): void;
  expand(): void;
  disableVerticalSwipes?(): void;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  setBottomBarColor?(c: string): void;
  isVersionAtLeast(v: string): boolean;
  onEvent(e: string, cb: () => void): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback: { impactOccurred(s: "light" | "medium"): void; selectionChanged(): void; notificationOccurred(t: "success"): void };
  CloudStorage?: CloudStorage;
  showConfirm?(message: string, cb: (ok: boolean) => void): void;
  openTelegramLink?(url: string): void;
};

export const tg: WebApp | null = (() => {
  const w = (window as unknown as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp;
  return w && w.initData ? w : null;
})();

let themeBg = "#ffffff";

/** Paint Telegram's header and bottom bars — the theme background, or a cover colour while the player is open. */
export function setChrome(color: string | null) {
  if (!tg) return;
  const c = color ?? themeBg;
  try {
    tg.setHeaderColor?.(c);
    tg.setBackgroundColor?.(c);
    tg.setBottomBarColor?.(c);
  } catch {
    /* older clients */
  }
}

export function initTelegram(bg: string) {
  themeBg = bg;
  if (!tg) return;
  tg.ready();
  tg.expand();
  try {
    tg.disableVerticalSwipes?.();
    tg.setHeaderColor?.(bg);
    tg.setBackgroundColor?.(bg);
    tg.setBottomBarColor?.(bg);
  } catch {
    /* older clients */
  }
}

export const haptic = {
  tap: () => tg?.HapticFeedback.selectionChanged(),
  impact: () => tg?.HapticFeedback.impactOccurred("light"),
  success: () => tg?.HapticFeedback.notificationOccurred("success"),
};

export const startParam = () => tg?.initDataUnsafe.start_param ?? new URLSearchParams(location.search).get("startapp") ?? null;

/** Per-user storage: Telegram CloudStorage (synced across the user's devices) with localStorage as fallback. */
export const storage = {
  get(key: string): Promise<string | null> {
    const local = () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    };
    const cs = tg?.isVersionAtLeast("6.9") ? tg.CloudStorage : undefined;
    if (!cs) return Promise.resolve(local());
    // Some clients never call back — don't let that block the app.
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(local()), 1500);
      cs.getItem(key, (err, v) => (clearTimeout(t), resolve(err ? local() : v || local())));
    });
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private mode */
    }
    const cs = tg?.isVersionAtLeast("6.9") ? tg.CloudStorage : undefined;
    cs?.setItem(key, value);
  },
};

/** Native Telegram confirmation dialog (falls back to the browser's). */
export function confirmDialog(message: string): Promise<boolean> {
  if (tg?.showConfirm && tg.isVersionAtLeast("6.2")) return new Promise((resolve) => tg!.showConfirm!(message, resolve));
  return Promise.resolve(window.confirm(message));
}
