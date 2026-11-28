// `pnpm docker:dictionary-import [--source <url|file>]`: (re)loads the Quick dictionary's reference data (ADR 0014)
// from Wiktionary's English extract (~530 MB compressed, downloaded to a temporary file, then deleted) and ipa-dict.
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { createGunzip } from "node:zlib";
import { parseArgs } from "node:util";
import { databaseUrl, parseEnv } from "@english/config/env";
import { createDatabase } from "@english/database";
import { z } from "zod";
import { importReference, ipaDict, IPA_DICT_URLS, KAIKKI_URL } from "../modules/dictionary/reference";

const env = parseEnv(z.object({ DATABASE_URL: databaseUrl }), process.env);
const { values } = parseArgs({
  options: {
    source: { type: "string", default: KAIKKI_URL },
    "ipa-uk": { type: "string", default: IPA_DICT_URLS.uk },
    "ipa-us": { type: "string", default: IPA_DICT_URLS.us },
  },
});
const log = (msg: string, extra: object = {}) =>
  console.log(JSON.stringify({ level: "info", service: "dictionary-import", msg, ...extra }));

const isUrl = (s: string) => /^https?:\/\//.test(s);
/**
 * A source's lines. A URL is downloaded whole first: the server closes a connection that waits while rows are
 * written, so reading must never hold the download up.
 */
async function open(source: string, temp: string): Promise<Readable> {
  let file = source;
  if (isUrl(source)) {
    const res = await fetch(source);
    if (!res.ok || !res.body) throw new Error(`Couldn't download ${source}: ${res.status}`);
    file = join(temp, "source");
    log("downloading", { source });
    await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(file));
    log("downloaded");
  }
  const stream = createReadStream(file);
  return source.endsWith(".gz") ? stream.pipe(createGunzip()) : stream;
}
async function text(source: string) {
  if (!isUrl(source)) return readFile(source, "utf8");
  const res = await fetch(source);
  if (!res.ok) throw new Error(`Couldn't download ${source}: ${res.status}`);
  return res.text();
}

const database = createDatabase(env.DATABASE_URL, { max: 1, applicationName: "dictionary-import" });
const temp = await mkdtemp(join(tmpdir(), "dictionary-"));
try {
  const ipa = { uk: ipaDict(await text(values["ipa-uk"])), us: ipaDict(await text(values["ipa-us"])) };
  log("ipa-dict read", { uk: ipa.uk.size, us: ipa.us.size });
  const started = Date.now();
  const result = await importReference(database.db, await open(values.source, temp), ipa, (n) =>
    log("reading Wiktionary", { entries: n })
  );
  log("done", { ...result, seconds: Math.round((Date.now() - started) / 1000) });
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await rm(temp, { recursive: true, force: true });
  await database.close();
}
