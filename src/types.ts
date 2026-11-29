/** Shape of public/catalog.json — produced by scripts/catalog.ts, read by the app. */
export type Catalog = {
  updatedAt: string;
  artists: Artist[];
  albums: Album[];
  tracks: Track[];
};

export type Artist = {
  id: number;
  name: string;
  picture: string;
  fans: number;
  /** Most popular track ids (Deezer ranking), best first. */
  top: number[];
};

export type AlbumType = "album" | "ep" | "single" | "compile";

export type Album = {
  id: number;
  artistId: number;
  title: string;
  type: AlbumType;
  /** ISO date. */
  released: string;
  cover: string;
  coverSmall: string;
  explicit: boolean;
  label: string | null;
  live: boolean;
  trackIds: number[];
};

export type Track = {
  id: number;
  albumId: number;
  title: string;
  /** Names of all artists on the track, main first. */
  artists: string[];
  /** Seconds. */
  duration: number;
  explicit: boolean;
  rank: number;
  /** International Standard Recording Code — matches audio files to catalog tracks. */
  isrc?: string;
  /** Full track is on our server (set by the API from the database). */
  audio?: boolean;
  /** Full audio file, relative to the app root; also works on static hosting. */
  audioUrl?: string;
  /** Full official version on YouTube (Topic/official channel), if found. */
  yt?: string;
};
