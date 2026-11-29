import { createRoot } from "react-dom/client";
import { App } from "./App";
import { library, loadCatalog } from "./catalog";
import { loadLikes } from "./likes";
import { loadPlaylists } from "./playlists";
import { loadRecent } from "./history";
import { loadDislikes } from "./dislikes";
import { loadSearches } from "./search";
import { getCollection } from "./collections";
import { decodePlaylist } from "./share";
import { openSheet } from "./router";
import { cueTrack, loadLastPlay, mountSources, recommend, restore } from "./player";
import { go } from "./router";
import { initTelegram, startParam, tg } from "./telegram";
import "./styles.css";

const root = createRoot(document.getElementById("root")!);

// Theme: follow Telegram's light/dark choice; the palette itself is ours.
const applyTheme = () => {
  const dark = tg ? tg.colorScheme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  initTelegram(dark ? "#0e0e10" : "#ffffff");
};
applyTheme();
tg?.onEvent("themeChanged", applyTheme);

// No top-level await: older Telegram WebViews (Safari 14 / Chrome 87) don't support it.
void (async () => {
try {
  await Promise.all([loadCatalog(), loadLikes(), loadPlaylists(), loadRecent(), loadLastPlay(), loadDislikes(), loadSearches()]);
  mountSources(document.getElementById("audio") as HTMLAudioElement, document.getElementById("yt-host")!);
  if (!restore()) recommend();

  // Deep links: t.me/<bot>/<app>?startapp=album_123 | artist_456
  // Shared links: t.me/<bot>?startapp=track_1 | album_2 | artist_3 | c_<artist>_<slug> | p<playlist>
  const param = startParam() ?? "";
  const l = library();
  const m = param.match(/^(album|artist|track)_(\d+)$/);
  if (m) {
    const id = Number(m[2]);
    if (m[1] === "album" && l.album.has(id)) go({ name: "album", id });
    if (m[1] === "artist" && l.artist.has(id)) go({ name: "artist", id });
    const t = m[1] === "track" ? l.track.get(id) : undefined;
    if (t) {
      const album = l.album.get(t.albumId)!;
      go({ name: "album", id: album.id });
      cueTrack(album.trackIds, t.id, album.title); // ready to play — a tap starts it
      openSheet(true);
    }
  }
  const c = param.match(/^c_(\d+)_(\w+)$/);
  if (c && getCollection(`c:${c[1]}:${c[2]}`)) go({ name: "playlist", id: `c:${c[1]}:${c[2]}` });
  if (/^p[\w-]+$/.test(param) && decodePlaylist(param)?.ids.length) go({ name: "playlist", id: `s:${param}` });
  root.render(<App />);
} catch (e) {
  console.error(e);
  root.render(
    <div className="empty">
      <b>Не удалось загрузить каталог</b>Проверь интернет и открой приложение ещё раз.
    </div>,
  );
}
})();
