import { useSyncExternalStore } from "react";
import { albumOf, artistsLine, library } from "./catalog";
import { API } from "./catalog";
import { createFileSource, createPreviewSource, createStreamSource, createYouTubeSource, type Source, type SourceEvents } from "./sources";
import { tg } from "./telegram";
import type { Track } from "./types";

export type Repeat = "off" | "all" | "one";
export type SourceName = "file" | "stream" | "youtube" | "preview";
export type PlayerState = {
  queue: number[];
  index: number;
  /** Name of what is playing: album title, «Популярное», «Моя музыка»… */
  context: string;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  source: SourceName | null;
  shuffle: boolean;
  repeat: Repeat;
  error: string | null;
};

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem("player") ?? "{}") as Partial<PlayerState>;
  } catch {
    return {};
  }
})();

let state: PlayerState = {
  queue: [],
  index: -1,
  context: "",
  playing: false,
  loading: false,
  position: 0,
  duration: 0,
  source: null,
  shuffle: saved.shuffle ?? false,
  repeat: saved.repeat ?? "off",
  error: null,
};
/** The queue in its original order, to restore when shuffle is turned off. */
let ordered: number[] = [];

const listeners = new Set<() => void>();
function set(patch: Partial<PlayerState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const usePlayer = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
export const getPlayer = () => state;
export const currentTrack = (s = state): Track | undefined => library().track.get(s.queue[s.index] ?? -1);

// ───────────── sources ─────────────

let active: Source | null = null;
let preview: Source | null = null;
let stream: Source | null = null;
let file: Source | null = null;
let youtube: Source | null = null;

const events = (name: SourceName): SourceEvents => ({
  time: (position, duration) => state.source === name && set({ position, duration: duration || currentTrack()?.duration || 0 }),
  playing: (playing) => state.source === name && set({ playing }),
  loading: (loading) => state.source === name && set({ loading }),
  ended: () => state.source === name && onEnded(),
  error: (kind) => {
    if (state.source !== name) return;
    const t = currentTrack();
    // Full version unavailable (not on our server / blocked for embedding) → fall back to the preview.
    if (name !== "preview" && kind === "unavailable" && t) return start(t, true, "preview");
    set({ error: kind === "network" ? "Нет соединения — не удалось загрузить трек" : "Трек недоступен", playing: false, loading: false });
  },
});

export function mountSources(audio: HTMLAudioElement, ytHost: HTMLElement) {
  preview = createPreviewSource(audio, events("preview"));
  stream = createStreamSource(audio, events("stream"), { api: API, initData: () => tg?.initData ?? null });
  file = createFileSource(audio, events("file"));
  const makeYouTube = () => (youtube ??= createYouTubeSource(ytHost, events("youtube")));
  if (library().tracks.some((t) => t.yt)) makeYouTube();
  getYouTube = makeYouTube;
  setupMediaSession();
}
let getYouTube: () => Source = () => {
  throw new Error("sources not mounted");
};

function start(t: Track, autoplay: boolean, force?: "preview", startAt = 0) {
  const kind: SourceName = force === "preview" ? "preview" : t.audioUrl ? "file" : t.audio ? "stream" : t.yt ? "youtube" : "preview";
  const next = kind === "youtube" ? getYouTube() : kind === "stream" ? stream! : kind === "file" ? file! : preview!;
  if (active && active !== next) active.stop();
  active = next;
  set({ source: kind, error: null, position: startAt, duration: kind === "preview" ? 30 : t.duration, playing: false });
  next.load(kind === "file" ? `${import.meta.env.BASE_URL}${t.audioUrl}` : kind === "youtube" ? t.yt! : String(t.id), autoplay, startAt);
  updateMediaSession(t);
  persist();
}

// ───────────── queue ─────────────

function shuffled(ids: number[], first?: number) {
  const a = ids.filter((id) => id !== first);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return first !== undefined ? [first, ...a] : a;
}

/** Play `ids` starting at `startId` (or the first / a random one). */
export function playList(ids: number[], context: string, startId?: number, opts: { shuffle?: boolean } = {}) {
  if (!ids.length) return;
  const sh = opts.shuffle ?? state.shuffle;
  ordered = ids;
  const queue = sh ? shuffled(ids, startId) : ids;
  const index = startId !== undefined ? Math.max(0, queue.indexOf(startId)) : 0;
  set({ queue, index, context, shuffle: sh });
  start(currentTrack()!, true);
}

export function playTrackIn(ids: number[], id: number, context: string) {
  const cur = currentTrack();
  if (cur?.id === id) return toggle();
  playList(ids, context, id);
}

/** Put a track right after the current one (or start it when nothing is queued). */
export function playNext(id: number) {
  if (!currentTrack()) return playList([id], "Очередь");
  const queue = [...state.queue];
  queue.splice(state.index + 1, 0, id);
  const cur = state.queue[state.index];
  const at = ordered.indexOf(cur ?? -1);
  ordered = at >= 0 ? [...ordered.slice(0, at + 1), id, ...ordered.slice(at + 1)] : [...ordered, id];
  set({ queue });
  persist();
}

export function toggle() {
  if (!active || !currentTrack()) return;
  if (state.error) return start(currentTrack()!, true, undefined, state.position);
  if (state.playing) active.pause();
  else active.play();
}

export function next(auto = false) {
  if (!state.queue.length) return;
  let i = state.index + 1;
  if (i >= state.queue.length) {
    if (auto && state.repeat === "off") {
      active?.pause();
      return set({ playing: false });
    }
    i = 0;
  }
  set({ index: i });
  start(currentTrack()!, true);
}

export function prev() {
  if (!state.queue.length) return;
  if (state.position > 3) return seek(0);
  set({ index: (state.index - 1 + state.queue.length) % state.queue.length });
  start(currentTrack()!, true);
}

export function seek(s: number) {
  active?.seek(s);
  set({ position: s });
}

function onEnded() {
  if (state.repeat === "one") return start(currentTrack()!, true);
  next(true);
}

export function toggleShuffle() {
  const cur = state.queue[state.index];
  if (!state.shuffle) {
    const queue = shuffled(ordered.length ? ordered : state.queue, cur);
    set({ shuffle: true, queue, index: 0 });
  } else {
    const queue = ordered.length ? ordered : state.queue;
    set({ shuffle: false, queue, index: Math.max(0, queue.indexOf(cur ?? -1)) });
  }
  persist();
}

export function cycleRepeat() {
  set({ repeat: ({ off: "all", all: "one", one: "off" } as const)[state.repeat] });
  persist();
}

/** The next few tracks, for the «Далее» list. */
export const upNext = (n = 20) => state.queue.slice(state.index + 1, state.index + 1 + n);

export function jumpTo(queueIndex: number) {
  set({ index: queueIndex });
  start(currentTrack()!, true);
}

// ───────────── persistence ─────────────

function persist() {
  try {
    localStorage.setItem(
      "player",
      JSON.stringify({ queue: state.queue.slice(0, 500), index: state.index, context: state.context, shuffle: state.shuffle, repeat: state.repeat, position: state.position, ordered: ordered.slice(0, 500) }),
    );
  } catch {
    /* ignore */
  }
}
setInterval(() => state.playing && persist(), 5000);

/** Put back the last queue (paused) after the app reopens. */
export function restore() {
  const s = saved as Partial<PlayerState> & { ordered?: number[] };
  const ids = (s.queue ?? []).filter((id) => library().track.has(id));
  if (!ids.length || s.index === undefined || s.index < 0 || s.index >= ids.length) return;
  ordered = (s.ordered ?? ids).filter((id) => library().track.has(id));
  set({ queue: ids, index: s.index, context: s.context ?? "" });
  start(currentTrack()!, false, undefined, s.position ?? 0);
}

// ───────────── lock screen ─────────────

function updateMediaSession(t: Track) {
  if (!("mediaSession" in navigator)) return;
  const a = albumOf(t);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: artistsLine(t),
    album: a.title,
    artwork: [
      { src: a.coverSmall, sizes: "250x250", type: "image/jpeg" },
      { src: a.cover, sizes: "1000x1000", type: "image/jpeg" },
    ],
  });
}

function setupMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => active?.play());
  ms.setActionHandler("pause", () => active?.pause());
  ms.setActionHandler("previoustrack", prev);
  ms.setActionHandler("nexttrack", () => next());
  try {
    ms.setActionHandler("seekto", (d) => d.seekTime !== undefined && seek(d.seekTime));
  } catch {
    /* unsupported */
  }
}
