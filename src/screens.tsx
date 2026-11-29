import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { albumOf, formatFans, formatTime, formatTotal, isStudio, library, plural, TYPE_LABEL, year } from "./catalog";
import { AlbumCard, Cover, Explicit, PlayButtons, PlaylistCard, PlaylistCover, Shelf, TrackRow } from "./components";
import { collections, getCollection } from "./collections";
import { openMenu, showToast } from "./menus";
import { createPlaylist, getPlaylist, moveTrack, removeTrack, usePlaylists } from "./playlists";
import { decodePlaylist, encodePlaylist } from "./share";
import { useDislikes } from "./dislikes";
import { clearSearches, rememberSearch, searchCatalog, useSearches, type Results } from "./search";
import { ArrowDown, ArrowUp, Back, Chevron, Clock, Close, Pause, Play, Plus, Search as SearchIcon } from "./icons";
import { useLikes } from "./likes";
import { useRecent } from "./history";
import { currentTrack, playList, playTrackIn, toggle, usePlayer } from "./player";
import { isFull, wave } from "./recommend";
import { back, canGoBack, go, openSheet, switchTab, useRouter } from "./router";
import { haptic, tg } from "./telegram";
import type { Album, Artist } from "./types";

// ───────────── helpers ─────────────

function releasesOf(artistId: number) {
  const all = library().albums.filter((a) => a.artistId === artistId);
  return {
    all,
    albums: all.filter((a) => (a.type === "album" || a.type === "ep" || a.type === "compile") && !a.live),
    singles: all.filter((a) => a.type === "single" && !a.live),
    live: all.filter((a) => a.live),
  };
}

/** Every studio song once (album version preferred over the single). */
function studioSongs(artistId: number) {
  const { albums, singles } = releasesOf(artistId);
  const seen = new Set<string>();
  const out: number[] = [];
  for (const a of [...albums, ...singles])
    for (const id of a.trackIds) {
      const t = library().track.get(id)!;
      const k = t.title.toLowerCase();
      if (isStudio(t) && !seen.has(k)) (seen.add(k), out.push(id));
    }
  return out;
}

function PageHeader({ title, transparent = false }: { title?: string; transparent?: boolean }) {
  const r = useRouter();
  // Inside Telegram the native Back button is used instead.
  if (tg || !canGoBack(r)) return null;
  return (
    <div className={`page-header${transparent ? " transparent" : ""}`}>
      <button className="icon-btn" onClick={back} aria-label="Назад">
        <Back />
      </button>
      {title && <div className="page-header-title ellipsis">{title}</div>}
    </div>
  );
}

// ───────────── Home ─────────────

export function HomeScreen() {
  const l = library();
  const likes = useLikes();
  const playlists = usePlaylists();
  const recentIds = useRecent().filter((id) => l.track.has(id));
  const latest = useMemo(() => [...l.albums].sort((a, b) => b.released.localeCompare(a.released)).slice(0, 12), [l]);
  const fullTracks = useMemo(() => {
    const seen = new Set<string>();
    return l.tracks.filter((t) => {
      const key = t.audioUrl ?? (t.audio ? `${t.title}|${t.artists.join(",")}` : null);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [l]);
  const hour = new Date().getHours();
  const hello = hour < 5 ? "Доброй ночи" : hour < 12 ? "Доброе утро" : hour < 18 ? "Добрый день" : "Добрый вечер";
  const name = tg?.initDataUnsafe.user?.first_name;

  return (
    <div className="screen">
      <header className="home-head">
        <h1>{name ? `${hello}, ${name}` : hello}</h1>
      </header>

      <NowCard />

      {recentIds.length > 1 && (
        <Shelf title="Недавно слушали">
          {recentIds.slice(0, 15).map((id) => (
            <TrackCard key={id} id={id} list={recentIds} context="Недавно слушали" />
          ))}
        </Shelf>
      )}

      <Shelf title="Подборки">
        {collections().map((c) => (
          <PlaylistCard key={c.id} id={c.id} title={c.title} subtitle={c.subtitle} ids={c.trackIds} colors={c.colors} />
        ))}
      </Shelf>

      {playlists.length > 0 && (
        <Shelf title="Мои плейлисты" onAll={() => switchTab("library")}>
          {playlists.map((p) => (
            <PlaylistCard key={p.id} id={`u:${p.id}`} title={p.name} subtitle={`${p.trackIds.length} ${plural(p.trackIds.length, "трек", "трека", "треков")}`} ids={p.trackIds} />
          ))}
        </Shelf>
      )}

      {l.artists.map((artist) => (
        <ArtistHero key={artist.id} artist={artist} />
      ))}

      {fullTracks.length > 0 && (
        <section className="block">
          <div className="shelf-head"><h2>Полные треки</h2></div>
          <div className="pad"><PlayButtons ids={fullTracks.map((t) => t.id)} context="Полные треки" /></div>
          {fullTracks.map((t) => (
            <TrackRow key={t.id} track={t} list={fullTracks.map((t) => t.id)} context="Полные треки" />
          ))}
        </section>
      )}

      {likes.length > 0 && (
        <button className="mix-card" onClick={() => go({ name: "playlist", id: "likes" })}>
          <div className="mix-card-art">♥</div>
          <div>
            <div className="mix-card-title">Моя музыка</div>
            <div className="mix-card-sub">
              {likes.length} {plural(likes.length, "трек", "трека", "треков")}
            </div>
          </div>
          <Chevron />
        </button>
      )}

      {l.artists.map((artist) => (
        <PopularBlock key={artist.id} artist={artist} limit={5} />
      ))}

      <Shelf title="Новые релизы">
        {latest.map((a) => (
          <AlbumCard key={a.id} album={a} subtitle={`${TYPE_LABEL[a.type]} · ${new Date(a.released).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" })}`} />
        ))}
      </Shelf>

      {l.artists.map((artist) => {
        const r = releasesOf(artist.id);
        return (
          <div key={artist.id}>
            <Shelf title="Альбомы" onAll={() => go({ name: "releases", artistId: artist.id, kind: "albums" })}>
              {r.albums.map((a) => (
                <AlbumCard key={a.id} album={a} />
              ))}
            </Shelf>
            {r.live.length > 0 && (
              <Shelf title="Концерты" onAll={() => go({ name: "releases", artistId: artist.id, kind: "live" })}>
                {r.live.map((a) => (
                  <AlbumCard key={a.id} album={a} />
                ))}
              </Shelf>
            )}
          </div>
        );
      })}
      <Footer />
    </div>
  );
}

/** Top of the home screen: the last track listened to (or today's pick), ready to continue. */
function NowCard() {
  const p = usePlayer();
  const t = currentTrack(p);
  if (!t) return null;
  const album = albumOf(t);
  const started = p.position > 1;
  const kicker = p.playing ? "Сейчас играет" : p.origin === "pick" ? "Трек дня · рекомендуем" : p.origin === "last" ? "Вы слушали последним" : "На паузе";
  const label = p.playing ? "Пауза" : started ? "Продолжить" : "Слушать";
  const pct = p.duration ? Math.min(100, (p.position / p.duration) * 100) : 0;
  return (
    <section className="now-card">
      <div className="now-bg" style={{ backgroundImage: `url(${album.cover})` }} />
      <div className="now-kicker">{kicker}</div>
      <button className="now-main" onClick={() => (haptic.tap(), openSheet(true))}>
        <Cover src={album.cover} size={112} radius={10} className={`now-cover${p.playing ? " playing" : ""}`} />
        <div className="now-text">
          <div className="now-title">
            <span>{t.title}</span>
            {t.explicit && <Explicit />}
          </div>
          <div className="now-artist ellipsis">{t.artists.join(", ")}</div>
          {p.context && <div className="now-context ellipsis">{p.origin === "pick" ? "Дальше — Моя волна" : `Из «${p.context}»`}</div>}
          {!isFull(t) && <span className="badge now-badge">30 с</span>}
        </div>
      </button>
      {started && (
        <div className="now-progress">
          <div className="now-bar">
            <div style={{ width: `${pct}%` }} />
          </div>
          <span>осталось {formatTime(Math.max(0, p.duration - p.position))}</span>
        </div>
      )}
      <div className="play-buttons">
        <button className="btn primary" onClick={() => (haptic.impact(), toggle())}>
          {p.loading && p.playing ? <span className="spinner light" /> : p.playing ? <Pause size={18} /> : <Play size={18} />}
          {label}
        </button>
        <button
          className="btn"
          onClick={() => {
            haptic.impact();
            playList(wave(), "Моя волна", undefined, { shuffle: false });
          }}
        >
          Моя волна
        </button>
      </div>
    </section>
  );
}

function TrackCard({ id, list, context }: { id: number; list: number[]; context: string }) {
  const t = library().track.get(id)!;
  return (
    <button className="album-card" onClick={() => (haptic.tap(), playTrackIn(list, id, context))}>
      <Cover src={albumOf(t).cover} radius={10} className="album-card-cover" />
      <div className="album-card-title ellipsis">{t.title}</div>
      <div className="album-card-sub ellipsis">{t.artists.join(", ")}</div>
    </button>
  );
}

function ArtistHero({ artist, big = false }: { artist: Artist; big?: boolean }) {
  const songs = useMemo(() => studioSongs(artist.id), [artist.id]);
  const content = (
    <>
      <img className="hero-img" src={artist.picture} alt="" />
      <div className="hero-shade" />
      <div className="hero-body">
        <div className="hero-kicker">Артист</div>
        <div className="hero-name">{artist.name}</div>
        <div className="hero-sub">
          {formatFans(artist.fans)} поклонников · {songs.length} {plural(songs.length, "песня", "песни", "песен")}
        </div>
      </div>
    </>
  );
  return (
    <div className={`hero${big ? " big" : ""}`}>
      {big ? content : <button className="hero-link" onClick={() => go({ name: "artist", id: artist.id })}>{content}</button>}
      <div className="hero-actions">
        <PlayButtons ids={artist.top.length ? artist.top : songs} context={`${artist.name}: популярное`} />
      </div>
    </div>
  );
}

function PopularBlock({ artist, limit }: { artist: Artist; limit: number }) {
  const [all, setAll] = useState(false);
  const ids = artist.top;
  const shown = all ? ids : ids.slice(0, limit);
  const context = `${artist.name}: популярное`;
  return (
    <section className="block">
      <div className="shelf-head">
        <h2>Популярное</h2>
        {ids.length > limit && (
          <button className="link" onClick={() => setAll(!all)}>
            {all ? "Свернуть" : "Все"}
          </button>
        )}
      </div>
      {shown.map((id) => (
        <TrackRow key={id} track={library().track.get(id)!} list={ids} context={context} />
      ))}
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer">
      Каталог и 30-секундные фрагменты — Deezer. Полные версии — загруженные аудиофайлы или официальные каналы артистов на YouTube.
      <br />
      Все права на музыку принадлежат правообладателям.
      <br />
      <a href={`${import.meta.env.BASE_URL}privacy.html`}>Политика конфиденциальности</a>
    </footer>
  );
}

// ───────────── Artist ─────────────

export function ArtistScreen({ id }: { id: number }) {
  const artist = library().artist.get(id);
  if (!artist) return <NotFound />;
  const r = releasesOf(id);
  return (
    <div className="screen">
      <PageHeader transparent />
      <ArtistHero artist={artist} big />
      <PopularBlock artist={artist} limit={10} />
      <ReleaseGrid title="Альбомы" list={r.albums} onAll={() => go({ name: "releases", artistId: id, kind: "albums" })} />
      <ReleaseGrid title="Синглы" list={r.singles} limit={6} onAll={() => go({ name: "releases", artistId: id, kind: "singles" })} />
      <ReleaseGrid title="Концерты" list={r.live} onAll={() => go({ name: "releases", artistId: id, kind: "live" })} />
      <Footer />
    </div>
  );
}

function ReleaseGrid({ title, list, limit = 4, onAll }: { title: string; list: Album[]; limit?: number; onAll?: () => void }) {
  if (!list.length) return null;
  return (
    <section className="block">
      <div className="shelf-head">
        <h2>
          {title} <span className="count">{list.length}</span>
        </h2>
        {onAll && list.length > limit && (
          <button className="link" onClick={onAll}>
            Все
          </button>
        )}
      </div>
      <div className="grid">
        {list.slice(0, limit).map((a) => (
          <AlbumCard key={a.id} album={a} />
        ))}
      </div>
    </section>
  );
}

export function ReleasesScreen({ artistId, kind }: { artistId: number; kind: "albums" | "singles" | "live" }) {
  const r = releasesOf(artistId);
  const title = { albums: "Альбомы", singles: "Синглы", live: "Концерты" }[kind];
  return (
    <div className="screen">
      <PageHeader title={title} />
      <h1 className="page-title">{title}</h1>
      <div className="grid pad">
        {r[kind].map((a) => (
          <AlbumCard key={a.id} album={a} />
        ))}
      </div>
    </div>
  );
}

// ───────────── Album ─────────────

export function AlbumScreen({ id }: { id: number }) {
  const l = library();
  const album = l.album.get(id);
  if (!album) return <NotFound />;
  const tracks = album.trackIds.map((t) => l.track.get(t)!);
  const total = tracks.reduce((s, t) => s + t.duration, 0);
  const artist = l.artist.get(album.artistId);
  const others = l.albums.filter((a) => a.artistId === album.artistId && a.id !== album.id && a.type === album.type && a.live === album.live).slice(0, 12);
  return (
    <div className="screen">
      <PageHeader transparent />
      <div className="album-head">
        <div className="album-bg" style={{ backgroundImage: `url(${album.cover})` }} />
        <Cover src={album.cover} radius={12} className="album-cover" />
        <div className="album-type">
          {TYPE_LABEL[album.type]} · {year(album)}
        </div>
        <h1 className="album-title">
          {album.title} {album.explicit && <Explicit />}
        </h1>
        {artist && (
          <button className="album-artist" onClick={() => go({ name: "artist", id: artist.id })}>
            <img src={artist.picture} alt="" />
            {artist.name}
          </button>
        )}
        <PlayButtons ids={album.trackIds} context={album.title} onMore={() =>
            openMenu({
              kind: "list",
              title: album.title,
              subtitle: `${TYPE_LABEL[album.type]} · ${year(album)}`,
              ids: album.trackIds,
              cover: album.coverSmall,
              share: { param: `album_${album.id}`, text: `${TYPE_LABEL[album.type]} «${album.title}»${artist ? ` — ${artist.name}` : ""}` },
            })
          } />
      </div>
      <section className="block">
        {tracks.map((t, i) => (
          <TrackRow key={t.id} track={t} list={album.trackIds} context={album.title} index={i + 1} showCover={false} />
        ))}
        <div className="album-foot">
          {tracks.length} {plural(tracks.length, "трек", "трека", "треков")}, {formatTotal(total)}
          <br />
          {new Date(album.released).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}
          {album.label && <> · © {album.label}</>}
        </div>
      </section>
      {others.length > 0 && (
        <Shelf title={`Ещё ${album.type === "single" ? "синглы" : album.live ? "концерты" : "альбомы"}`}>
          {others.map((a) => (
            <AlbumCard key={a.id} album={a} />
          ))}
        </Shelf>
      )}
    </div>
  );
}

// ───────────── Search ─────────────

export function SearchScreen() {
  const [q, setQ] = useState("");
  const [allTracks, setAllTracks] = useState(false);
  const dq = useDeferredValue(q);
  const res = useMemo(() => searchCatalog(dq), [dq]);
  const recentQueries = useSearches();
  const input = useRef<HTMLInputElement>(null);
  const l = library();
  const suggestions = useMemo(() => [...new Set(l.artists.flatMap((a) => a.top.slice(0, 8).map((id) => l.track.get(id)!.title.replace(/\s*\(.*$/, ""))))], [l]);
  const ids = res.tracks.map((t) => t.id);
  const context = `Поиск: ${dq}`;
  const remember = () => rememberSearch(dq);
  const total = res.tracks.length + res.albums.length + res.artists.length;

  useEffect(() => {
    if (!tg) input.current?.focus(); // On phones the keyboard would cover the suggestions.
  }, []);
  useEffect(() => setAllTracks(false), [dq]);

  return (
    <div className="screen">
      <header className="search-head">
        <h1>Поиск</h1>
        <form
          className="search-box"
          onSubmit={(e) => {
            e.preventDefault();
            remember();
            input.current?.blur();
          }}
        >
          <SearchIcon size={18} />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Треки, альбомы, артисты" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} />
          {q && (
            <button type="button" className="icon-btn" onClick={() => (setQ(""), input.current?.focus())} aria-label="Очистить">
              <Close />
            </button>
          )}
        </form>
      </header>

      {!dq.trim() ? (
        <section className="block">
          {recentQueries.length > 0 && (
            <>
              <div className="shelf-head">
                <h2>Недавние запросы</h2>
                <button className="link" onClick={clearSearches}>
                  Очистить
                </button>
              </div>
              {recentQueries.map((r) => (
                <button key={r} className="recent-query" onClick={() => setQ(r)}>
                  <Clock />
                  <span className="ellipsis">{r}</span>
                </button>
              ))}
            </>
          )}
          <h2 className="pad section-gap">Часто ищут</h2>
          <div className="chips">
            {suggestions.map((t) => (
              <button key={t} className="chip" onClick={() => setQ(t)}>
                {t}
              </button>
            ))}
          </div>
          <h2 className="pad">Артисты</h2>
          <div className="grid pad">
            {l.artists.map((a) => (
              <button key={a.id} className="artist-card" onClick={() => go({ name: "artist", id: a.id })}>
                <img src={a.picture} alt="" />
                <span>{a.name}</span>
              </button>
            ))}
          </div>
        </section>
      ) : total === 0 ? (
        <div className="empty">
          <b>Ничего не нашлось</b>
          Проверь написание. Пока в каталоге только {l.artists.map((a) => a.name).join(", ")} — скоро будет больше.
        </div>
      ) : (
        <div onClickCapture={remember}>
          {res.understood && (
            <p className="search-understood">
              Показаны результаты для «<b>{res.understood}</b>»
            </p>
          )}
          {res.top && <TopResult top={res.top} list={ids} context={context} />}
          {res.artists.length > 0 && res.top?.kind !== "artist" && (
            <section className="block">
              <h2 className="pad">Артисты</h2>
              <div className="grid pad">
                {res.artists.map((a) => (
                  <button key={a.id} className="artist-card" onClick={() => go({ name: "artist", id: a.id })}>
                    <img src={a.picture} alt="" />
                    <span>{a.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {res.tracks.length > 0 && (
            <section className="block">
              <div className="shelf-head">
                <h2>
                  Треки <span className="count">{res.tracks.length}</span>
                </h2>
                {res.tracks.length > 8 && (
                  <button className="link" onClick={() => setAllTracks(!allTracks)}>
                    {allTracks ? "Свернуть" : "Все"}
                  </button>
                )}
              </div>
              {(allTracks ? res.tracks : res.tracks.slice(0, 8)).map((t) => (
                <TrackRow key={t.id} track={t} list={ids} context={context} />
              ))}
            </section>
          )}
          {res.albums.length > 0 && (
            <Shelf title="Релизы">
              {res.albums.map((a) => (
                <AlbumCard key={a.id} album={a} />
              ))}
            </Shelf>
          )}
        </div>
      )}
    </div>
  );
}

function TopResult({ top, list, context }: { top: NonNullable<Results["top"]>; list: number[]; context: string }) {
  const p = usePlayer();
  if (top.kind === "artist")
    return (
      <button className="top-result" onClick={() => (haptic.tap(), go({ name: "artist", id: top.artist.id }))}>
        <img className="top-art round" src={top.artist.picture} alt="" />
        <div className="row-meta">
          <div className="top-kicker">Лучший результат · Артист</div>
          <div className="top-title ellipsis">{top.artist.name}</div>
          <div className="row-sub">{formatFans(top.artist.fans)} поклонников</div>
        </div>
        <Chevron />
      </button>
    );
  if (top.kind === "album")
    return (
      <button className="top-result" onClick={() => (haptic.tap(), go({ name: "album", id: top.album.id }))}>
        <Cover src={top.album.coverSmall} size={72} radius={8} />
        <div className="row-meta">
          <div className="top-kicker">Лучший результат · {TYPE_LABEL[top.album.type]}</div>
          <div className="top-title ellipsis">{top.album.title}</div>
          <div className="row-sub">{year(top.album)}</div>
        </div>
        <Chevron />
      </button>
    );
  const t = top.track;
  const playing = currentTrack(p)?.id === t.id && p.playing;
  return (
    <button className="top-result" onClick={() => (haptic.tap(), playTrackIn(list, t.id, context))}>
      <Cover src={albumOf(t).coverSmall} size={72} radius={8} />
      <div className="row-meta">
        <div className="top-kicker">Лучший результат · Трек</div>
        <div className="top-title ellipsis">{t.title}</div>
        <div className="row-sub ellipsis">{t.artists.join(", ")}</div>
      </div>
      <span className="top-play">{playing ? <Pause size={20} /> : <Play size={20} />}</span>
    </button>
  );
}

// ───────────── Library ─────────────

export function LibraryScreen() {
  const likes = useLikes();
  const playlists = usePlaylists();
  const l = library();
  const liked = likes.filter((id) => l.track.has(id)).length;
  const hiddenCount = useDislikes().filter((id) => l.track.has(id)).length;
  return (
    <div className="screen">
      <header className="search-head">
        <h1>Моя музыка</h1>
      </header>
      <p className="privacy-link"><a href={`${import.meta.env.BASE_URL}privacy.html`}>Политика конфиденциальности</a></p>
      <button className="lib-row" onClick={() => (haptic.tap(), go({ name: "playlist", id: "likes" }))}>
        <div className="lib-art small">♥</div>
        <div className="row-meta">
          <div className="lib-row-title">Мне нравится</div>
          <div className="row-sub">{liked ? `${liked} ${plural(liked, "трек", "трека", "треков")}` : "Нажми ♡ у песни, чтобы сохранить её"}</div>
        </div>
        <Chevron />
      </button>

      {hiddenCount > 0 && (
        <button className="lib-row" onClick={() => (haptic.tap(), go({ name: "playlist", id: "hidden" }))}>
          <div className="lib-art small hidden-art">⦸</div>
          <div className="row-meta">
            <div className="lib-row-title">Не рекомендовать</div>
            <div className="row-sub">
              {hiddenCount} {plural(hiddenCount, "трек скрыт", "трека скрыто", "треков скрыто")} из Моей волны
            </div>
          </div>
          <Chevron />
        </button>
      )}

      <div className="shelf-head lib-section">
        <h2>
          Плейлисты {playlists.length > 0 && <span className="count">{playlists.length}</span>}
        </h2>
      </div>
      <button className="lib-row" onClick={() => (haptic.tap(), openMenu({ kind: "name", openAfter: true }))}>
        <div className="pl-new big">
          <Plus size={28} />
        </div>
        <div className="row-meta">
          <div className="lib-row-title">Создать плейлист</div>
        </div>
      </button>
      {playlists.map((p) => (
        <button key={p.id} className="lib-row" onClick={() => (haptic.tap(), go({ name: "playlist", id: `u:${p.id}` }))}>
          <PlaylistCover ids={p.trackIds} size={56} radius={8} />
          <div className="row-meta">
            <div className="lib-row-title ellipsis">{p.name}</div>
            <div className="row-sub">
              {p.trackIds.length} {plural(p.trackIds.length, "трек", "трека", "треков")}
            </div>
          </div>
          <Chevron />
        </button>
      ))}
      {playlists.length === 0 && <p className="lib-hint">Собирай свои плейлисты: нажми ⋯ у любой песни → «Добавить в плейлист». Они сохранятся в твоём Telegram — на телефоне и компьютере.</p>}

      <Shelf title="Подборки">
        {collections().map((c) => (
          <PlaylistCard key={c.id} id={c.id} title={c.title} subtitle={c.subtitle} ids={c.trackIds} colors={c.colors} />
        ))}
      </Shelf>
    </div>
  );
}

// ───────────── Playlist ─────────────

export function PlaylistScreen({ id }: { id: string }) {
  const likes = useLikes();
  usePlaylists(); // re-render on changes
  const [editing, setEditing] = useState(false);
  const l = library();

  const userId = id.startsWith("u:") ? id.slice(2) : null;
  const user = userId ? getPlaylist(userId) : undefined;
  const coll = id.startsWith("c:") ? getCollection(id) : undefined;
  const shared = id.startsWith("s:") ? decodePlaylist(id.slice(2)) : null;
  const hiddenIds = useDislikes();
  const view =
    id === "likes"
      ? { kind: "Плейлист", title: "Мне нравится", sub: undefined, ids: likes, cover: <div className="lib-art playlist-cover">♥</div> }
      : user
        ? { kind: "Плейлист", title: user.name, sub: undefined, ids: user.trackIds, cover: <PlaylistCover ids={user.trackIds} radius={12} className="playlist-cover" /> }
        : coll
          ? { kind: "Подборка", title: coll.title, sub: coll.subtitle, ids: coll.trackIds, cover: <PlaylistCover ids={coll.trackIds} colors={coll.colors} label={coll.title} radius={12} className="playlist-cover" /> }
          : shared
            ? { kind: "Плейлист", title: shared.name || "Плейлист", sub: "прислали по ссылке", ids: shared.ids, cover: <PlaylistCover ids={shared.ids} radius={12} className="playlist-cover" /> }
            : id === "hidden"
              ? { kind: "Скрыто из Моей волны", title: "Не рекомендовать", sub: undefined, ids: hiddenIds, cover: <div className="lib-art playlist-cover hidden-art">⦸</div> }
              : null;
  if (!view) return <NotFound />;

  const ids = view.ids.filter((t) => l.track.has(t));
  const total = ids.reduce((s, t) => s + l.track.get(t)!.duration, 0);
  const isEditing = editing && !!user && ids.length > 0;

  return (
    <div className="screen">
      <PageHeader transparent />
      <div className="album-head">
        {view.cover}
        <div className="album-type">{view.kind}{view.sub ? ` · ${view.sub}` : ""}</div>
        <h1 className="album-title">{view.title}</h1>
        <div className="pl-meta">
          {ids.length} {plural(ids.length, "трек", "трека", "треков")}
          {ids.length > 0 && `, ${formatTotal(total)}`}
        </div>
        {ids.length > 0 && (
          <PlayButtons
            ids={ids}
            context={view.title}
            onMore={() => {
              if (user) return openMenu({ kind: "playlist", playlistId: user.id });
              const shareTarget = coll
                ? { param: coll.id.replace(/^c:/, "c_").replace(":", "_"), text: `Подборка «${coll.title}» — ${coll.subtitle}` }
                : id === "hidden"
                  ? undefined
                  : (() => {
                      const { param, count } = encodePlaylist(view.title, ids);
                      return { param, text: `Плейлист «${view.title}» · ${count} ${plural(count, "трек", "трека", "треков")}` };
                    })();
              openMenu({ kind: "list", title: view.title, ids, share: shareTarget });
            }}
          />
        )}
        {shared && ids.length > 0 && (
          <button
            className="link save-shared"
            onClick={() => {
              const p = createPlaylist(shared.name || "Плейлист от друга", ids);
              if (!p) return showToast("Можно создать не больше 40 плейлистов");
              haptic.success();
              showToast("Сохранено в «Мою музыку»");
              go({ name: "playlist", id: `u:${p.id}` });
            }}
          >
            + Сохранить к себе
          </button>
        )}
        {user && ids.length === 0 && (
          <div className="play-buttons">
            <button className="btn primary" onClick={() => switchTab("search")}>
              Найти треки
            </button>
            <button className="btn round" aria-label="Ещё" onClick={() => openMenu({ kind: "playlist", playlistId: user.id })}>
              ⋯
            </button>
          </div>
        )}
      </div>

      {user && ids.length > 0 && (
        <div className="pl-toolbar">
          <button className="link" onClick={() => (haptic.tap(), setEditing(!editing))}>
            {isEditing ? "Готово" : "Изменить"}
          </button>
        </div>
      )}

      {ids.length === 0 ? (
        <div className="empty">
          {id === "likes" ? (
            <>
              <b>Здесь будут любимые треки</b>Нажми ♡ у песни — она сохранится в твоём Telegram.
            </>
          ) : id === "hidden" ? (
            <>
              <b>Ничего не скрыто</b>В Моей волне нажми ⦸, и трек больше не попадётся.
            </>
          ) : (
            <>
              <b>Плейлист пуст</b>Нажми ⋯ у любой песни → «Добавить в плейлист».
            </>
          )}
        </div>
      ) : isEditing ? (
        <section className="block">
          {ids.map((t, i) => (
            <EditRow key={t} trackId={t} first={i === 0} last={i === ids.length - 1} onUp={() => moveTrack(user!.id, i, i - 1)} onDown={() => moveTrack(user!.id, i, i + 1)} onRemove={() => removeTrack(user!.id, t)} />
          ))}
        </section>
      ) : (
        <section className="block">
          {ids.map((t) => (
            <TrackRow key={t} track={l.track.get(t)!} list={ids} context={view.title} playlistId={user?.id} />
          ))}
        </section>
      )}
    </div>
  );
}

function EditRow({ trackId, first, last, onUp, onDown, onRemove }: { trackId: number; first: boolean; last: boolean; onUp: () => void; onDown: () => void; onRemove: () => void }) {
  const t = library().track.get(trackId)!;
  return (
    <div className="row edit-row">
      <button className="icon-btn remove" aria-label="Убрать из плейлиста" onClick={() => (haptic.impact(), onRemove())}>
        <span className="remove-dot" />
      </button>
      <Cover src={albumOf(t).coverSmall} size={40} radius={5} />
      <div className="row-meta">
        <div className="row-title ellipsis">{t.title}</div>
        <div className="row-sub ellipsis">{t.artists.join(", ")}</div>
      </div>
      <button className="icon-btn" disabled={first} aria-label="Выше" onClick={() => (haptic.tap(), onUp())}>
        <ArrowUp />
      </button>
      <button className="icon-btn" disabled={last} aria-label="Ниже" onClick={() => (haptic.tap(), onDown())}>
        <ArrowDown />
      </button>
    </div>
  );
}

function NotFound() {
  return (
    <div className="screen">
      <PageHeader />
      <div className="empty">
        <b>Не найдено</b>Возможно, релиз убрали из каталога.
      </div>
    </div>
  );
}

export { albumOf };
