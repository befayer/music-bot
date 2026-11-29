import { memo } from "react";
import { albumOf, artistsLine, coverOf, formatTime, library, TYPE_LABEL, year } from "./catalog";
import { Heart, More, Note, Pause, Play } from "./icons";
import { openMenu } from "./menus";
import { toggleLike, useLikes } from "./likes";
import { currentTrack, playList, playTrackIn, toggle, usePlayer } from "./player";
import { haptic } from "./telegram";
import type { Album, Track } from "./types";
import { go } from "./router";

export function Cover({ src, size, radius = 8, className = "" }: { src: string; size?: number; radius?: number; className?: string }) {
  return (
    <div className={`cover ${className}`} style={{ width: size, height: size, borderRadius: radius }}>
      <img src={src} alt="" loading="lazy" decoding="async" />
    </div>
  );
}

export const Explicit = () => (
  <span className="explicit" title="Ненормативная лексика — оригинальная версия">
    E
  </span>
);

export function Equalizer() {
  return (
    <span className="eq" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  );
}

type RowProps = { track: Track; list: number[]; context: string; index?: number; showCover?: boolean; playlistId?: string };

/** One track in a list. Tap → plays `list` from this track. */
export const TrackRow = memo(function TrackRow({ track, list, context, index, showCover = true, playlistId }: RowProps) {
  const p = usePlayer();
  const likes = useLikes();
  const isCurrent = currentTrack(p)?.id === track.id;
  const liked = likes.includes(track.id);
  return (
    <div
      className={`row${isCurrent ? " current" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => (haptic.tap(), playTrackIn(list, track.id, context))}
      onKeyDown={(e) => e.key === "Enter" && playTrackIn(list, track.id, context)}
    >
      {showCover ? (
        <div className="row-cover">
          <Cover src={coverOf(track)} size={46} radius={6} />
          {isCurrent && <div className="row-cover-state">{p.playing ? <Equalizer /> : <Play size={18} />}</div>}
        </div>
      ) : (
        <div className="row-num">{isCurrent ? p.playing ? <Equalizer /> : <Play size={14} /> : index}</div>
      )}
      <div className="row-meta">
        <div className="row-title">
          <span className="ellipsis">{track.title}</span>
          {track.explicit && <Explicit />}
        </div>
        <div className="row-sub ellipsis">
          {!track.audioUrl && !track.audio && !track.yt && <span className="badge">30 с</span>}
          {artistsLine(track)}
        </div>
      </div>
      <span className="row-dur">{formatTime(track.duration)}</span>
      <button
        className={`icon-btn like${liked ? " on" : ""}`}
        aria-label={liked ? "Убрать из моей музыки" : "В мою музыку"}
        onClick={(e) => {
          e.stopPropagation();
          haptic.impact();
          toggleLike(track.id);
        }}
      >
        <Heart size={20} filled={liked} />
      </button>
      <button
        className="icon-btn more"
        aria-label="Ещё"
        onClick={(e) => {
          e.stopPropagation();
          haptic.tap();
          openMenu({ kind: "track", trackId: track.id, playlistId });
        }}
      >
        <More size={20} />
      </button>
    </div>
  );
});

/** Distinct album covers of the first tracks: a 2×2 collage, one cover, or a gradient with a note. */
export function PlaylistCover({ ids, size, radius = 10, colors, label, className = "" }: { ids: number[]; size?: number; radius?: number; colors?: [string, string]; label?: string; className?: string }) {
  const l = library();
  const style = { width: size, height: size, borderRadius: radius };
  if (colors)
    return (
      <div className={`cover pl-cover gradient ${className}`} style={{ ...style, background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})` }}>
        {label && <span className="pl-cover-label">{label}</span>}
      </div>
    );
  const covers: string[] = [];
  for (const id of ids) {
    const t = l.track.get(id);
    if (!t) continue;
    const c = albumOf(t).coverSmall;
    if (!covers.includes(c)) covers.push(c);
    if (covers.length === 4) break;
  }
  if (!covers.length)
    return (
      <div className={`cover pl-cover empty-cover ${className}`} style={style}>
        <Note />
      </div>
    );
  if (covers.length < 4) return <Cover src={covers[0]!} size={size} radius={radius} className={className} />;
  return (
    <div className={`cover pl-cover collage ${className}`} style={style}>
      {covers.map((c) => (
        <img key={c} src={c} alt="" loading="lazy" decoding="async" />
      ))}
    </div>
  );
}

export function PlaylistCard({ id, title, subtitle, ids, colors }: { id: string; title: string; subtitle: string; ids: number[]; colors?: [string, string] }) {
  return (
    <button className="album-card" onClick={() => (haptic.tap(), go({ name: "playlist", id }))}>
      <PlaylistCover ids={ids} colors={colors} label={colors ? title : undefined} className="album-card-cover" />
      <div className="album-card-title ellipsis">{title}</div>
      <div className="album-card-sub ellipsis">{subtitle}</div>
    </button>
  );
}

export function AlbumCard({ album, subtitle }: { album: Album; subtitle?: string }) {
  return (
    <button className="album-card" onClick={() => (haptic.tap(), go({ name: "album", id: album.id }))}>
      <Cover src={album.cover} radius={10} className="album-card-cover" />
      <div className="album-card-title ellipsis">
        {album.title} {album.explicit && <Explicit />}
      </div>
      <div className="album-card-sub ellipsis">{subtitle ?? `${TYPE_LABEL[album.type]} · ${year(album)}`}</div>
    </button>
  );
}

export function Shelf({ title, onAll, children }: { title: string; onAll?: () => void; children: React.ReactNode }) {
  return (
    <section className="shelf">
      <div className="shelf-head">
        <h2>{title}</h2>
        {onAll && (
          <button className="link" onClick={onAll}>
            Все
          </button>
        )}
      </div>
      <div className="shelf-scroll">{children}</div>
    </section>
  );
}

export function PlayButtons({ ids, context, compact = false, onMore }: { ids: number[]; context: string; compact?: boolean; onMore?: () => void }) {
  const p = usePlayer();
  const cur = currentTrack(p);
  const playingHere = p.context === context && cur && ids.includes(cur.id);
  return (
    <div className={`play-buttons${compact ? " compact" : ""}`}>
      <button
        className="btn primary"
        onClick={() => {
          haptic.impact();
          if (playingHere) return toggle();
          playList(ids, context, undefined, { shuffle: false });
        }}
      >
        {playingHere && p.playing ? <Pause size={18} /> : <Play size={18} />}
        {playingHere && p.playing ? "Пауза" : "Слушать"}
      </button>
      <button
        className="btn"
        onClick={() => {
          haptic.impact();
          playList(ids, context, undefined, { shuffle: true });
        }}
      >
        Вперемешку
      </button>
      {onMore && (
        <button className="btn round" aria-label="Ещё" onClick={() => (haptic.tap(), onMore())}>
          <More size={20} />
        </button>
      )}
    </div>
  );
}

export const albumSubtitle = (a: Album) => `${TYPE_LABEL[a.type]} · ${year(a)}`;
export { albumOf };
