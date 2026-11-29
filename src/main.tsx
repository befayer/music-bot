import { createRoot } from "react-dom/client";
import { App } from "./App";
import { library, loadCatalog } from "./catalog";
import { loadLikes } from "./likes";
import { loadPlaylists } from "./playlists";
import { loadRecent } from "./history";
import { loadLastPlay, mountSources, recommend, restore } from "./player";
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
  await Promise.all([loadCatalog(), loadLikes(), loadPlaylists(), loadRecent(), loadLastPlay()]);
  mountSources(document.getElementById("audio") as HTMLAudioElement, document.getElementById("yt-host")!);
  if (!restore()) recommend();

  // Deep links: t.me/<bot>/<app>?startapp=album_123 | artist_456
  const m = startParam()?.match(/^(album|artist)_(\d+)$/);
  if (m) {
    const id = Number(m[2]);
    if (m[1] === "album" && library().album.has(id)) go({ name: "album", id });
    if (m[1] === "artist" && library().artist.has(id)) go({ name: "artist", id });
  }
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
