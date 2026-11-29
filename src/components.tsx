import { memo } from "react";
import { albumOf, artistsLine, coverOf, formatTime, TYPE_LABEL, year } from "./catalog";
import { Heart, Pause, Play } from "./icons";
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

type RowProps = { track: Track; list: number[]; context: string; index?: number; showCover?: boolean };

/** One track in a list. Tap → plays `list` from this track. */
export const TrackRow = memo(function TrackRow({ track, list, context, index, showCover = true }: RowProps) {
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
    </div>
  );
});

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

export function PlayButtons({ ids, context, compact = false }: { ids: number[]; context: string; compact?: boolean }) {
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
    </div>
  );
}

export const albumSubtitle = (a: Album) => `${TYPE_LABEL[a.type]} · ${year(a)}`;
export { albumOf };
