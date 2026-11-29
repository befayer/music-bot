import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { albumOf, formatFans, formatTotal, isStudio, library, plural, search, TYPE_LABEL, year } from "./catalog";
import { AlbumCard, Cover, Explicit, PlayButtons, Shelf, TrackRow } from "./components";
import { Back, Chevron, Close, Search as SearchIcon } from "./icons";
import { useLikes } from "./likes";
import { back, canGoBack, go, useRouter } from "./router";
import { tg } from "./telegram";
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
        <button className="mix-card" onClick={() => go({ name: "library" })}>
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
        <PlayButtons ids={album.trackIds} context={album.title} />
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
  const dq = useDeferredValue(q);
  const res = useMemo(() => search(dq), [dq]);
  const input = useRef<HTMLInputElement>(null);
  const l = library();
  const suggestions = useMemo(() => l.artists.flatMap((a) => a.top.slice(0, 8).map((id) => l.track.get(id)!.title)), [l]);
  const ids = res.tracks.map((t) => t.id);

  useEffect(() => {
    if (!tg) input.current?.focus(); // On phones the keyboard would cover the suggestions.
  }, []);

  return (
    <div className="screen">
      <header className="search-head">
        <h1>Поиск</h1>
        <label className="search-box">
          <SearchIcon size={18} />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Треки, альбомы" enterKeyHint="search" autoComplete="off" />
          {q && (
            <button className="icon-btn" onClick={() => (setQ(""), input.current?.focus())} aria-label="Очистить">
              <Close />
            </button>
          )}
        </label>
      </header>

      {!dq.trim() ? (
        <section className="block">
          <h2 className="pad">Часто ищут</h2>
          <div className="chips">
            {suggestions.map((s) => (
              <button key={s} className="chip" onClick={() => setQ(s.replace(/\s*\(.*$/, ""))}>
                {s.replace(/\s*\(.*$/, "")}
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
      ) : res.tracks.length + res.albums.length === 0 ? (
        <div className="empty">
          <b>Ничего не нашлось</b>
          Пока в каталоге только {l.artists.map((a) => a.name).join(", ")} — скоро будет больше.
        </div>
      ) : (
        <>
          {res.albums.length > 0 && (
            <Shelf title="Релизы">
              {res.albums.map((a) => (
                <AlbumCard key={a.id} album={a} />
              ))}
            </Shelf>
          )}
          {res.tracks.length > 0 && (
            <section className="block">
              <h2 className="pad">Треки</h2>
              {res.tracks.map((t) => (
                <TrackRow key={t.id} track={t} list={ids} context={`Поиск: ${dq}`} />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}

// ───────────── Library ─────────────

export function LibraryScreen() {
  const likes = useLikes();
  const l = library();
  const ids = likes.filter((id) => l.track.has(id));
  const total = ids.reduce((s, id) => s + l.track.get(id)!.duration, 0);
  return (
    <div className="screen">
      <header className="search-head">
        <h1>Моя музыка</h1>
      </header>
      {ids.length === 0 ? (
        <div className="empty">
          <div className="empty-heart">♡</div>
          <b>Здесь будут любимые треки</b>
          Нажми ♡ у песни — она сохранится в твоём Telegram и будет доступна на телефоне и компьютере.
        </div>
      ) : (
        <>
          <div className="lib-head">
            <div className="lib-art">♥</div>
            <div>
              <div className="lib-title">Мне нравится</div>
              <div className="lib-sub">
                {ids.length} {plural(ids.length, "трек", "трека", "треков")} · {formatTotal(total)}
              </div>
            </div>
          </div>
          <div className="pad">
            <PlayButtons ids={ids} context="Мне нравится" />
          </div>
          <section className="block">
            {ids.map((id) => (
              <TrackRow key={id} track={l.track.get(id)!} list={ids} context="Мне нравится" />
            ))}
          </section>
        </>
      )}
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
