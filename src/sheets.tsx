import { useEffect, useRef, useState } from "react";
import { albumOf, artistsLine, library, plural } from "./catalog";
import { Cover, Explicit, PlaylistCover } from "./components";
import { Ban, Check, Disc, Edit, Heart, Person, Plus, QueueNext, Share, Trash } from "./icons";
import { toggleLike, useLikes } from "./likes";
import { closeMenu, openMenu, showToast, useMenus, type Menu } from "./menus";
import { getPlayer, next, playNext, WAVE } from "./player";
import { setDisliked, useDislikes } from "./dislikes";
import { encodePlaylist, share } from "./share";
import { addTracks, createPlaylist, deletePlaylist, getPlaylist, MAX_NAME, MAX_PLAYLISTS, removeTrack, renamePlaylist, usePlaylists } from "./playlists";
import { back, currentRoute, go } from "./router";
import { confirmDialog, haptic } from "./telegram";

/** Bottom sheets (menus) and the toast — rendered once, over everything. */
export function Sheets() {
  const { menu, toast } = useMenus();
  // Keep the last menu while the close animation runs.
  const [shown, setShown] = useState<Menu | null>(menu);
  useEffect(() => {
    if (menu) return setShown(menu);
    const t = setTimeout(() => setShown(null), 250);
    return () => clearTimeout(t);
  }, [menu]);

  return (
    <>
      <div className={`menu-backdrop${menu ? " open" : ""}`} onClick={closeMenu} />
      <div className={`menu${menu ? " open" : ""}`} role="dialog" aria-hidden={!menu}>
        {shown?.kind === "track" && <TrackMenu key={shown.trackId} trackId={shown.trackId} playlistId={shown.playlistId} />}
        {shown?.kind === "add" && <AddMenu trackIds={shown.trackIds} title={shown.title} />}
        {shown?.kind === "name" && <NameMenu key={`${shown.playlistId}`} {...shown} />}
        {shown?.kind === "playlist" && <PlaylistMenu id={shown.playlistId} />}
        {shown?.kind === "list" && <ListMenu {...shown} />}
      </div>
      <div className={`toast${toast ? " show" : ""}`} role="status">
        {toast}
      </div>
    </>
  );
}

function Item({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button className={`menu-item${danger ? " danger" : ""}`} onClick={() => (haptic.tap(), onClick())}>
      <span className="menu-icon">{icon}</span>
      {label}
    </button>
  );
}

function TrackMenu({ trackId, playlistId }: { trackId: number; playlistId?: string }) {
  const l = library();
  const likes = useLikes();
  const dislikes = useDislikes();
  const t = l.track.get(trackId);
  if (!t) return null;
  const album = albumOf(t);
  const artist = l.artist.get(album.artistId);
  const liked = likes.includes(t.id);
  const pl = playlistId ? getPlaylist(playlistId) : undefined;
  const hidden = dislikes.includes(t.id);
  return (
    <>
      <div className="menu-head">
        <Cover src={album.coverSmall} size={52} radius={7} />
        <div className="row-meta">
          <div className="row-title">
            <span className="ellipsis">{t.title}</span>
            {t.explicit && <Explicit />}
          </div>
          <div className="row-sub ellipsis">{artistsLine(t)}</div>
        </div>
      </div>
      <Item icon={<Plus />} label="Добавить в плейлист" onClick={() => openMenu({ kind: "add", trackIds: [t.id] })} />
      <Item icon={<QueueNext />} label="Играть следующим" onClick={() => (playNext(t.id), closeMenu(), showToast("Сыграет следующим"))} />
      <Item
        icon={<Heart size={20} filled={liked} />}
        label={liked ? "Убрать из «Мне нравится»" : "Мне нравится"}
        onClick={() => (toggleLike(t.id), closeMenu(), showToast(liked ? "Убрано из «Мне нравится»" : "Добавлено в «Мне нравится»"))}
      />
      <Item icon={<Share />} label="Поделиться" onClick={() => (closeMenu(), void share(`track_${t.id}`, `«${t.title}» — ${artistsLine(t)}`))} />
      <Item
        icon={<Ban />}
        label={hidden ? "Снова рекомендовать" : "Не рекомендовать в Моей волне"}
        onClick={() => {
          setDisliked(t.id, !hidden);
          closeMenu();
          showToast(hidden ? "Снова будет в рекомендациях" : "Больше не будем это предлагать");
          const p = getPlayer();
          if (!hidden && p.context === WAVE && p.queue[p.index] === t.id) next();
        }}
      />
      {pl && <Item icon={<Trash />} label="Убрать из плейлиста" danger onClick={() => (removeTrack(pl.id, t.id), closeMenu(), showToast(`Убрано из «${pl.name}»`))} />}
      <Item icon={<Disc />} label="Перейти к релизу" onClick={() => (closeMenu(), go({ name: "album", id: album.id }))} />
      {artist && <Item icon={<Person />} label="Перейти к артисту" onClick={() => (closeMenu(), go({ name: "artist", id: artist.id }))} />}
    </>
  );
}

function AddMenu({ trackIds, title }: { trackIds: number[]; title?: string }) {
  const playlists = usePlaylists();
  const n = trackIds.length;
  return (
    <>
      <div className="menu-title">
        {title ?? "Добавить в плейлист"}
        {n > 1 && (
          <span>
            {n} {plural(n, "трек", "трека", "треков")}
          </span>
        )}
      </div>
      <button className="menu-item pl-item" onClick={() => (haptic.tap(), openMenu({ kind: "name", trackIds }))}>
        <span className="pl-new">
          <Plus size={24} />
        </span>
        Новый плейлист
      </button>
      <div className="menu-scroll">
        {playlists.map((p) => {
          const has = trackIds.every((id) => p.trackIds.includes(id));
          return (
            <button
              key={p.id}
              className="menu-item pl-item"
              onClick={() => {
                haptic.impact();
                const added = addTracks(p.id, trackIds);
                closeMenu();
                showToast(added ? `Добавлено в «${p.name}»` : `Уже есть в «${p.name}»`);
              }}
            >
              <PlaylistCover ids={p.trackIds} size={44} radius={6} />
              <div className="row-meta">
                <div className="row-title ellipsis">{p.name}</div>
                <div className="row-sub">
                  {p.trackIds.length} {plural(p.trackIds.length, "трек", "трека", "треков")}
                </div>
              </div>
              {has && (
                <span className="menu-check">
                  <Check />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

function NameMenu({ playlistId, trackIds, openAfter }: { playlistId?: string; trackIds?: number[]; openAfter?: boolean }) {
  const existing = playlistId ? getPlaylist(playlistId) : undefined;
  const count = usePlaylists().length;
  const [name, setName] = useState(existing?.name ?? "");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 280);
    return () => clearTimeout(t);
  }, []);

  const submit = () => {
    if (existing) {
      renamePlaylist(existing.id, name);
      closeMenu();
      return;
    }
    if (count >= MAX_PLAYLISTS) return closeMenu(), showToast(`Можно создать не больше ${MAX_PLAYLISTS} плейлистов`);
    const p = createPlaylist(name || "Новый плейлист", trackIds ?? []);
    haptic.success();
    closeMenu();
    if (!p) return;
    showToast(trackIds?.length ? `Добавлено в «${p.name}»` : `Плейлист «${p.name}» создан`);
    if (openAfter) go({ name: "playlist", id: `u:${p.id}` });
  };

  return (
    <form
      className="name-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="menu-title">{existing ? "Переименовать плейлист" : "Новый плейлист"}</div>
      <input ref={input} className="name-input" value={name} maxLength={MAX_NAME} placeholder="Название" enterKeyHint="done" onChange={(e) => setName(e.target.value)} />
      <div className="play-buttons">
        <button type="button" className="btn" onClick={closeMenu}>
          Отмена
        </button>
        <button type="submit" className="btn primary" disabled={!!existing && !name.trim()}>
          {existing ? "Сохранить" : "Создать"}
        </button>
      </div>
    </form>
  );
}

function PlaylistMenu({ id }: { id: string }) {
  const p = getPlaylist(id);
  if (!p) return null;
  return (
    <>
      <div className="menu-head">
        <PlaylistCover ids={p.trackIds} size={52} radius={7} />
        <div className="row-meta">
          <div className="row-title ellipsis">{p.name}</div>
          <div className="row-sub">
            Плейлист · {p.trackIds.length} {plural(p.trackIds.length, "трек", "трека", "треков")}
          </div>
        </div>
      </div>
      {p.trackIds.length > 0 && <Item icon={<Share />} label="Поделиться" onClick={() => (closeMenu(), sharePlaylist(p.name, p.trackIds))} />}
      <Item icon={<Edit />} label="Переименовать" onClick={() => openMenu({ kind: "name", playlistId: id })} />
      <Item
        icon={<Trash />}
        label="Удалить плейлист"
        danger
        onClick={async () => {
          closeMenu();
          if (!(await confirmDialog(`Удалить плейлист «${p.name}»? Треки останутся в каталоге.`))) return;
          deletePlaylist(id);
          const r = currentRoute();
          if (r.name === "playlist" && r.id === `u:${id}`) back();
          showToast("Плейлист удалён");
        }}
      />
    </>
  );
}

/** Share a playlist as a self-contained link (the recipient can save it as their own). */
export function sharePlaylist(name: string, ids: number[]) {
  const { param, count } = encodePlaylist(name, ids);
  if (count < ids.length) showToast(`В ссылку поместились первые ${count} ${plural(count, "трек", "трека", "треков")}`);
  void share(param, `Плейлист «${name}» · ${count} ${plural(count, "трек", "трека", "треков")}`);
}

function ListMenu({ title, subtitle, ids, cover, share: target }: Extract<Menu, { kind: "list" }>) {
  return (
    <>
      <div className="menu-head">
        {cover ? <Cover src={cover} size={52} radius={7} /> : <PlaylistCover ids={ids} size={52} radius={7} />}
        <div className="row-meta">
          <div className="row-title ellipsis">{title}</div>
          <div className="row-sub ellipsis">{subtitle ?? `${ids.length} ${plural(ids.length, "трек", "трека", "треков")}`}</div>
        </div>
      </div>
      <Item icon={<Plus />} label="Добавить в плейлист" onClick={() => openMenu({ kind: "add", trackIds: ids, title: "Добавить все треки в плейлист" })} />
      {target && <Item icon={<Share />} label="Поделиться" onClick={() => (closeMenu(), void share(target.param, target.text))} />}
    </>
  );
}
