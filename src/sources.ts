/**
 * Playback sources. Each one plays a catalog track and reports time/state through callbacks.
 *  - youtube: full official version, YouTube IFrame player (must stay visible, ≥200×200 px — see .yt-host in CSS)
 *  - preview: 30-second Deezer preview in an <audio> element
 * Swap or add a source (licensed files, another provider) here without touching the UI.
 */

export type SourceEvents = {
  time(position: number, duration: number): void;
  playing(isPlaying: boolean): void;
  loading(isLoading: boolean): void;
  ended(): void;
  error(kind: "unavailable" | "network"): void;
};

export interface Source {
  load(id: string, autoplay: boolean, startAt?: number): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  stop(): void;
}

// ───────────── Deezer preview ─────────────

function jsonp<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const cb = `dz_${Math.random().toString(36).slice(2)}`;
    const s = document.createElement("script");
    const w = window as unknown as Record<string, unknown>;
    const done = () => {
      delete w[cb];
      s.remove();
      clearTimeout(timer);
    };
    const timer = setTimeout(() => (done(), reject(new Error("timeout"))), 10000);
    w[cb] = (data: T) => (done(), resolve(data));
    s.onerror = () => (done(), reject(new Error("network")));
    s.src = `${url}${url.includes("?") ? "&" : "?"}output=jsonp&callback=${cb}`;
    document.head.append(s);
  });
}

/** Preview links are signed and expire (~30 min) — fetched fresh and cached until shortly before expiry. */
const previewCache = new Map<string, { url: string; exp: number }>();
export async function previewUrl(trackId: string): Promise<string | null> {
  const c = previewCache.get(trackId);
  if (c && c.exp - 60 > Date.now() / 1000) return c.url;
  const t = await jsonp<{ preview?: string; error?: unknown }>(`https://api.deezer.com/track/${trackId}`);
  if (!t.preview) return null;
  const exp = Number(t.preview.match(/exp=(\d+)/)?.[1] ?? Date.now() / 1000 + 600);
  previewCache.set(trackId, { url: t.preview, exp });
  return t.preview;
}

const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YQAAAAA=";

export function createPreviewSource(audio: HTMLAudioElement, on: SourceEvents): Source {
  let token = 0;
  audio.addEventListener("timeupdate", () => on.time(audio.currentTime, audio.duration || 30));
  audio.addEventListener("playing", () => (on.loading(false), on.playing(true)));
  audio.addEventListener("pause", () => on.playing(false));
  audio.addEventListener("waiting", () => on.loading(true));
  audio.addEventListener("ended", () => audio.src !== SILENCE && on.ended());
  audio.addEventListener("error", () => audio.src && audio.src !== SILENCE && (on.loading(false), on.error("network")));

  return {
    load(id, autoplay, startAt = 0) {
      const my = ++token;
      on.loading(true);
      on.time(0, 30);
      // iOS only lets a gesture start audio: start silence now, swap in the real link when it arrives.
      if (autoplay) {
        audio.src = SILENCE;
        audio.play().catch(() => {});
      }
      previewUrl(id)
        .then((url) => {
          if (my !== token) return;
          if (!url) return on.loading(false), on.error("unavailable");
          audio.src = url;
          if (startAt) audio.addEventListener("loadedmetadata", () => (audio.currentTime = startAt), { once: true });
          if (autoplay) audio.play().catch(() => on.playing(false));
          else on.loading(false);
        })
        .catch(() => my === token && (on.loading(false), on.error("network")));
    },
    play: () => void audio.play().catch(() => {}),
    pause: () => audio.pause(),
    seek: (s) => void (audio.currentTime = s),
    stop() {
      token++;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    },
  };
}

// ───────────── YouTube ─────────────

type YTPlayer = {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
};
type YTNamespace = {
  Player: new (
    el: HTMLElement,
    o: {
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: { onReady(): void; onStateChange(e: { data: number }): void; onError(e: { data: number }): void };
    },
  ) => YTPlayer;
};

let apiPromise: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
  apiPromise ??= new Promise((resolve, reject) => {
    const w = window as unknown as { YT?: YTNamespace & { loaded?: number }; onYouTubeIframeAPIReady?: () => void };
    w.onYouTubeIframeAPIReady = () => resolve(w.YT!);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => reject(new Error("YouTube API failed to load"));
    document.head.append(s);
  });
  return apiPromise;
}

export function createYouTubeSource(host: HTMLElement, on: SourceEvents): Source {
  let player: YTPlayer | null = null;
  let pending: (() => void) | null = null;
  let timer = 0;
  const tick = () => player && on.time(player.getCurrentTime(), player.getDuration());

  const ready = loadYouTubeApi().then(
    (YT) =>
      new Promise<void>((resolve) => {
        const el = document.createElement("div");
        host.append(el);
        player = new YT.Player(el, {
          width: "100%",
          height: "100%",
          playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 1, fs: 0, iv_load_policy: 3 },
          events: {
            onReady: () => {
              resolve();
              pending?.();
              pending = null;
            },
            onStateChange: ({ data }) => {
              // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
              if (data === 1) {
                on.loading(false);
                on.playing(true);
                clearInterval(timer);
                timer = window.setInterval(tick, 250);
              } else {
                clearInterval(timer);
                tick();
              }
              if (data === 2 || data === 5) (on.playing(false), on.loading(false));
              if (data === 3) on.loading(true);
              if (data === 0) (on.playing(false), on.ended());
            },
            // 2 bad id, 5 html5 error, 100 removed, 101/150 embedding disabled
            onError: ({ data }) => (on.loading(false), on.error(data === 5 ? "network" : "unavailable")),
          },
        });
      }),
  );
  ready.catch(() => {});

  const whenReady = (fn: () => void) => (player && !pending ? fn() : ((pending = fn), ready.catch(() => on.error("network"))));

  return {
    load(id, autoplay, startAt = 0) {
      on.loading(true);
      on.time(startAt, 0);
      whenReady(() => (autoplay ? player!.loadVideoById({ videoId: id, startSeconds: startAt }) : (player!.cueVideoById({ videoId: id, startSeconds: startAt }), on.loading(false))));
    },
    play: () => whenReady(() => player!.playVideo()),
    pause: () => player?.pauseVideo(),
    seek: (s) => (player?.seekTo(s, true), on.time(s, player?.getDuration() ?? 0)),
    stop() {
      pending = null;
      clearInterval(timer);
      player?.stopVideo();
    },
  };
}

/** Load the IFrame API early, so the first tap can start playback synchronously (iOS gesture rules). */
export const warmUpYouTube = () => void loadYouTubeApi().catch(() => {});
