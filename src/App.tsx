import { useEffect, useRef, useState } from "react";
import { albumOf, artistsLine, formatTime, library } from "./catalog";
import { Cover, Explicit } from "./components";
import { Ban, Down, Heart, Home, Library, More, Next, Pause, Play, Plus, Prev, Repeat, Search, Shuffle } from "./icons";
import { setDisliked } from "./dislikes";
import { showToast } from "./menus";
import { toggleLike, useLikes } from "./likes";
import { currentTrack, cycleRepeat, jumpTo, next, prev, seek, toggle, toggleShuffle, upNext, usePlayer, WAVE } from "./player";
import { back, canGoBack, currentRoute, go, openSheet, switchTab, useRouter, type Tab } from "./router";
import { AlbumScreen, ArtistScreen, HomeScreen, LibraryScreen, PlaylistScreen, ReleasesScreen, SearchScreen } from "./screens";
import { closeMenu, menuOpen, openMenu, useMenus } from "./menus";
import { Sheets } from "./sheets";
import { useCoverTones, type Tones } from "./palette";
import { haptic, setChrome, tg } from "./telegram";

export function App() {
  const r = useRouter();
  const p = usePlayer();
  const route = currentRoute(r);
  const hasTrack = !!currentTrack(p);
  const { menu } = useMenus();
  const cur = currentTrack(p);
  // Colours of the playing track's cover: the player background follows them.
  const tones = useCoverTones(cur ? albumOf(cur).coverSmall : undefined);
  useEffect(() => setChrome(r.sheet && tones ? tones.deepHex : null), [r.sheet, tones]);
  useEffect(() => {
    const root = document.documentElement.style;
    if (tones) (root.setProperty("--tint-light", tones.light), root.setProperty("--tint-dark", tones.dark));
    document.documentElement.classList.toggle("tinted", !!tones);
  }, [tones]);

  // Telegram's native Back button mirrors our history.
  useEffect(() => {
    if (!tg) return;
    if (canGoBack(r) || menu) tg.BackButton.show();
    else tg.BackButton.hide();
  }, [r, menu]);
  useEffect(() => {
    if (!tg) return;
    const onBack = () => (haptic.tap(), menuOpen() ? closeMenu() : back());
    tg.BackButton.onClick(onBack);
    return () => tg!.BackButton.offClick(onBack);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("yt-on", p.source === "youtube" && hasTrack);
    document.body.classList.toggle("sheet-open", r.sheet);
    document.body.classList.toggle("has-mini", hasTrack);
  }, [p.source, hasTrack, r.sheet]);

  return (
    <>
      <main className="app">
        {route.name === "home" && <HomeScreen />}
        {route.name === "search" && <SearchScreen />}
        {route.name === "library" && <LibraryScreen />}
        {route.name === "artist" && <ArtistScreen key={route.id} id={route.id} />}
        {route.name === "album" && <AlbumScreen key={route.id} id={route.id} />}
        {route.name === "releases" && <ReleasesScreen artistId={route.artistId} kind={route.kind} />}
        {route.name === "playlist" && <PlaylistScreen key={route.id} id={route.id} />}
      </main>
      {hasTrack && <MiniPlayer />}
      <TabBar active={r.tab} />
      {hasTrack && <NowPlaying open={r.sheet} tones={tones} />}
      <Sheets />
    </>
  );
}

function TabBar({ active }: { active: Tab }) {
  const tabs: [Tab, string, React.ReactNode][] = [
    ["home", "Главная", <Home />],
    ["search", "Поиск", <Search />],
    ["library", "Моя музыка", <Library />],
  ];
  return (
    <nav className="tabbar">
      {tabs.map(([t, label, icon]) => (
        <button key={t} className={`tab${active === t ? " on" : ""}`} onClick={() => (haptic.tap(), switchTab(t))}>
          {icon}
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

function MiniPlayer() {
  const p = usePlayer();
  const t = currentTrack(p)!;
  const pct = p.duration ? (p.position / p.duration) * 100 : 0;
  return (
    <div className="mini">
      <button className="mini-open" onClick={() => (haptic.tap(), openSheet(true))} aria-label="Открыть плеер">
        <Cover src={albumOf(t).coverSmall} size={42} radius={6} />
        <div className="mini-meta">
          <div className="mini-title ellipsis">{t.title}</div>
          <div className="mini-sub ellipsis">{p.error ?? artistsLine(t)}</div>
        </div>
      </button>
      <button className="icon-btn big" onClick={() => (haptic.impact(), toggle())} aria-label={p.playing ? "Пауза" : "Играть"}>
        {p.loading ? <span className="spinner" /> : p.playing ? <Pause size={26} /> : <Play size={26} />}
      </button>
      <button className="icon-btn big" onClick={() => (haptic.tap(), next())} aria-label="Следующий">
        <Next size={24} />
      </button>
      <div className="mini-progress">
        <div style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function NowPlaying({ open, tones }: { open: boolean; tones: Tones | null }) {
  const p = usePlayer();
  const likes = useLikes();
  const t = currentTrack(p)!;
  const album = albumOf(t);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? p.position;
  const pct = p.duration ? Math.min(100, (shown / p.duration) * 100) : 0;
  const liked = likes.includes(t.id);
  const queue = upNext(8).map((id) => library().track.get(id)!);

  // Swipe down to close.
  const y0 = useRef<number | null>(null);
  const sheet = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={sheet}
      className={`sheet${open ? " open" : ""}${tones ? " tinted" : ""}`}
      style={tones ? ({ "--np-bg": tones.deep, "--np-bg2": tones.deeper } as React.CSSProperties) : undefined}
      aria-hidden={!open}
      onTouchStart={(e) => {
        if ((e.target as HTMLElement).closest("input, .yt-slot") || (sheet.current?.scrollTop ?? 0) > 0) return;
        y0.current = e.touches[0]!.clientY;
      }}
      onTouchEnd={(e) => {
        if (y0.current !== null && e.changedTouches[0]!.clientY - y0.current > 90) openSheet(false);
        y0.current = null;
      }}
    >
      <div className="sheet-inner">
        <div className="sheet-head">
          <button className="icon-btn" onClick={() => openSheet(false)} aria-label="Свернуть">
            <Down />
          </button>
          <button
            className="sheet-context ellipsis"
            onClick={() => {
              openSheet(false);
              go({ name: "album", id: album.id });
            }}
          >
            <span>Играет из</span>
            {p.context || album.title}
          </button>
          <button className="icon-btn" onClick={() => (haptic.tap(), openMenu({ kind: "track", trackId: t.id }))} aria-label="Ещё">
            <More />
          </button>
        </div>

        {p.source === "youtube" ? (
          <div className="yt-slot" />
        ) : (
          <Cover src={album.cover} radius={14} className={`np-cover${p.playing ? " playing" : ""}`} />
        )}

        <div className="np-meta">
          <div className="np-text">
            <div className="np-title">
              <span className="ellipsis">{t.title}</span>
              {t.explicit && <Explicit />}
            </div>
            <div className="np-artist ellipsis">{artistsLine(t)}</div>
          </div>
          {p.context === WAVE && (
            <button
              className="icon-btn"
              aria-label="Не нравится"
              onClick={() => {
                haptic.impact();
                setDisliked(t.id, true);
                showToast("Больше не будем это предлагать");
                next();
              }}
            >
              <Ban size={24} />
            </button>
          )}
          <button className="icon-btn" onClick={() => (haptic.tap(), openMenu({ kind: "add", trackIds: [t.id] }))} aria-label="Добавить в плейлист">
            <Plus size={26} />
          </button>
          <button className={`icon-btn like${liked ? " on" : ""}`} onClick={() => (haptic.impact(), toggleLike(t.id))} aria-label="Нравится">
            <Heart size={26} filled={liked} />
          </button>
        </div>

        <div className="np-seek">
          <input
            type="range"
            min={0}
            max={p.duration || 1}
            step={0.5}
            value={shown}
            style={{ ["--pct" as string]: `${pct}%` }}
            onChange={(e) => setDrag(Number(e.target.value))}
            onPointerUp={() => drag !== null && (seek(drag), setDrag(null))}
            onKeyUp={() => drag !== null && (seek(drag), setDrag(null))}
            onTouchEnd={() => drag !== null && (seek(drag), setDrag(null))}
            aria-label="Позиция"
          />
          <div className="np-times">
            <span>{formatTime(shown)}</span>
            <span>-{formatTime((p.duration || 0) - shown)}</span>
          </div>
        </div>

        <div className="np-controls">
          <button className={`icon-btn toggle${p.shuffle ? " on" : ""}`} onClick={() => (haptic.tap(), toggleShuffle())} aria-label="Перемешать">
            <Shuffle />
          </button>
          <button className="icon-btn huge" onClick={() => (haptic.tap(), prev())} aria-label="Предыдущий">
            <Prev size={34} />
          </button>
          <button className="play-main" onClick={() => (haptic.impact(), toggle())} aria-label={p.playing ? "Пауза" : "Играть"}>
            {p.loading ? <span className="spinner light" /> : p.playing ? <Pause size={34} /> : <Play size={34} />}
          </button>
          <button className="icon-btn huge" onClick={() => (haptic.tap(), next())} aria-label="Следующий">
            <Next size={34} />
          </button>
          <button className={`icon-btn toggle${p.repeat !== "off" ? " on" : ""}`} onClick={() => (haptic.tap(), cycleRepeat())} aria-label="Повтор">
            <Repeat />
            {p.repeat === "one" && <span className="repeat-one">1</span>}
          </button>
        </div>

        <div className={`np-source${p.error ? " err" : ""}`}>
          {p.error ?? (p.source === "stream" || p.source === "file" ? "Полная версия" : p.source === "youtube" ? "Полная версия · официальный YouTube" : "Фрагмент 30 секунд · Deezer")}
        </div>

        {queue.length > 0 && (
          <section className="np-queue">
            <h3>Далее</h3>
            {queue.map((q, i) => (
              <button key={`${q.id}-${i}`} className="queue-row" onClick={() => (haptic.tap(), jumpTo(p.index + 1 + i))}>
                <Cover src={albumOf(q).coverSmall} size={40} radius={5} />
                <div className="row-meta">
                  <div className="row-title ellipsis">{q.title}</div>
                  <div className="row-sub ellipsis">{artistsLine(q)}</div>
                </div>
                <span className="row-dur">{formatTime(q.duration)}</span>
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
