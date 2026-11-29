import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { objectKey, Storage } from "../server/storage";

test("Private storage rejects traversal and never issues links to masters or playlists", async () => {
  for (const path of ["media/../secret", "media//file", "media/./file", "/etc/passwd", "masters/../../secret"]) assert.throws(() => objectKey(path));
  const store = new Storage("local");
  await assert.rejects(store.mediaLink("masters/recording.flac", 60));
  await assert.rejects(store.mediaLink("media/a/aa/aaaaaaaaaaaaaaaa/aac256.m3u8", 60));
});
test("Local backend preserves files and detects missing objects", async () => {
  const dir = await mkdtemp(join(tmpdir(), "music-storage-"));
  const previous = process.env.MEDIA_DIR;
  process.env.MEDIA_DIR = join(dir, "media");
  try {
    const store = new Storage("local");
    await writeFile(join(dir, "source"), "playlist-content");
    assert.equal(await store.exists("media/a/aa/test.m3u8"), false);
    await store.putFile("media/a/aa/test.m3u8", join(dir, "source"));
    assert.equal(await store.text("media/a/aa/test.m3u8"), "playlist-content");
    assert.equal(await readFile(join(dir, "media/a/aa/test.m3u8"), "utf8"), "playlist-content");
  } finally {
    if (previous === undefined) delete process.env.MEDIA_DIR; else process.env.MEDIA_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  }
});
