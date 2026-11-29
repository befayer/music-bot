/**
 * Playback sources. Each one plays a catalog track and reports time/state through callbacks.
 *  - file: full AAC audio file from static hosting, using the native audio player
 *  - stream: full track from our server (HLS: AAC 256/128, signed links — see server/main.ts)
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

/** Direct files need no API or player library, and start inside the original tap gesture. */
export function createFileSource(audio: HTMLAudioElement, on: SourceEvents): Source {
  let url: string | null = null;
  let startAt = 0;
  const current = () => url !== null && audio.currentSrc === url;
  const time = () => on.time(audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : 0);
  const play = () => {
    const requested = url;
    void audio.play().catch(() => {
      if (url !== requested || !current()) return;
      on.loading(false);
      on.playing(false);
    });
  };
  audio.addEventListener("loadedmetadata", () => {
    if (!current()) return;
    if (startAt) audio.currentTime = Math.min(startAt, Math.max(0, audio.duration - 0.1));
    startAt = 0;
    time();
    on.loading(false);
  });
  audio.addEventListener("timeupdate", () => current() && time());
  audio.addEventListener("playing", () => current() && (on.loading(false), on.playing(true)));
  audio.addEventListener("pause", () => current() && on.playing(false));
  audio.addEventListener("waiting", () => current() && on.loading(true));
  audio.addEventListener("canplay", () => current() && on.loading(false));
  audio.addEventListener("ended", () => current() && on.ended());
  audio.addEventListener("error", () => {
    if (!current()) return;
    on.loading(false);
    on.error(audio.error?.code === 2 ? "network" : "unavailable");
  });
  return {
    load(id, autoplay, position = 0) {
      url = new URL(id, location.href).href;
      startAt = Math.max(0, position);
      on.loading(true);
      on.time(startAt, 0);
      audio.volume = 1;
      audio.src = url;
      audio.load();
      if (autoplay) play();
    },
    play,
    pause: () => audio.pause(),
    seek(seconds) {
      if (audio.readyState < 1) startAt = Math.max(0, seconds);
      else audio.currentTime = Math.max(0, Math.min(seconds, audio.duration));
    },
    stop() {
      url = null;
      startAt = 0;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    },
  };
}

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
          if (startAt) audio.addEventListener("loadedmetadata", () => { if (my === token) audio.currentTime = startAt; }, { once: true });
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

// ───────────── our server (HLS) ─────────────

type HlsInstance = { loadSource(u: string): void; attachMedia(a: HTMLMediaElement): void; destroy(): void; on(e: string, cb: (e: unknown, d: { fatal?: boolean }) => void): void };

export function createStreamSource(audio: HTMLAudioElement, on: SourceEvents, opts: { api: string; initData: () => string | null }): Source {
  let token = 0;
  let mine = false; // the shared <audio> currently plays our stream (not the preview)
  let hls: HlsInstance | null = null;
  let play: { t: string; listened: number; last: number } | null = null;
  const native = !!audio.canPlayType("application/vnd.apple.mpegurl");

  /** Report how long the current track was listened to (server keeps the max, so repeating is fine). */
  const flush = (completed = false) => {
    if (!play || play.listened < 1) return;
    const body = JSON.stringify({ t: play.t, seconds: Math.round(play.listened), completed });
    if (!navigator.sendBeacon?.(`${opts.api}/plays`, body)) void fetch(`${opts.api}/plays`, { method: "POST", body, keepalive: true }).catch(() => {});
  };
  addEventListener("pagehide", () => flush());
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  setInterval(() => mine && play && flush(), 15000);

  audio.addEventListener("timeupdate", () => {
    if (!mine || !play) return;
    const d = audio.currentTime - play.last;
    if (!audio.paused && d > 0 && d < 2) play.listened += d;
    play.last = audio.currentTime;
  });
  const real = () => mine && audio.src !== SILENCE;
  audio.addEventListener("timeupdate", () => real() && on.time(audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : 0));
  audio.addEventListener("playing", () => real() && (on.loading(false), on.playing(true)));
  audio.addEventListener("pause", () => mine && (flush(), on.playing(false)));
  audio.addEventListener("waiting", () => real() && on.loading(true));
  audio.addEventListener("ended", () => real() && (flush(true), on.ended()));
  audio.addEventListener("error", () => real() && !hls && !!audio.src && (on.loading(false), on.error("network")));

  const detach = () => {
    hls?.destroy();
    hls = null;
  };

  return {
    load(id, autoplay, startAt = 0) {
      flush();
      const my = ++token;
      mine = true;
      play = null;
      detach();
      on.loading(true);
      on.time(startAt, 0);
      // iOS only lets a gesture start audio: start silence now, swap in the stream when the link arrives.
      if (autoplay) {
        audio.src = SILENCE;
        audio.play().catch(() => {});
      }
      const initData = opts.initData();
      fetch(`${opts.api}/play`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(initData ? { "x-telegram-init-data": initData } : {}) },
        body: JSON.stringify({ trackId: Number(id) }),
      })
        .then(async (res) => {
          if (my !== token) return;
          if (!res.ok) return on.loading(false), on.error(res.status >= 500 ? "network" : "unavailable");
          const r = (await res.json()) as { url: string; gain: number; playToken: string };
          if (my !== token) return;
          play = { t: r.playToken, listened: 0, last: startAt };
          // Loudness: only turn loud masters down (boosting would need Web Audio, which breaks iOS background play).
          audio.volume = r.gain < 0 ? Math.max(0.1, 10 ** (r.gain / 20)) : 1;
          const url = new URL(r.url, location.href).href;
          if (native) {
            audio.src = url;
            if (startAt) audio.addEventListener("loadedmetadata", () => { if (my === token) audio.currentTime = startAt; }, { once: true });
          } else {
            const { default: Hls } = await import("hls.js");
            if (my !== token) return;
            if (!Hls.isSupported()) return on.loading(false), on.error("unavailable");
            const h = new Hls({ startPosition: startAt || -1 }) as unknown as HlsInstance;
            hls = h;
            h.on(Hls.Events.ERROR, (_e, d) => d.fatal && my === token && (on.loading(false), on.error("network")));
            h.loadSource(url);
            h.attachMedia(audio);
          }
          if (autoplay) audio.play().catch(() => on.playing(false));
          else on.loading(false);
        })
        .catch(() => my === token && (on.loading(false), on.error("network")));
    },
    play: () => void audio.play().catch(() => {}),
    pause: () => audio.pause(),
    seek: (s) => void (audio.currentTime = s),
    stop() {
      flush();
      token++;
      mine = false;
      play = null;
      detach();
      audio.pause();
      audio.volume = 1;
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
