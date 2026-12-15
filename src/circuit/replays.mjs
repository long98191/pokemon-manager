// Replays of fully simulated circuit games, kept outside the season state
// (design doc, "Season cost": about 1.3 KB a game gzipped). One gzipped
// JSON-lines file per event, <dir>/<event id>.jsonl.gz, one game a line:
// {event, wave, index, match, game, seed, p1, p2, winner, turns, forfeit,
// teams: {id: team title}, log: [protocol lines]}. Lines are in play order
// (wave, then pairing index, then game), whatever order the games finished in.
//
// An event played over several sittings (the human's) can be written a wave
// at a time: flushWave writes <event>.w<wave>.jsonl.gz, and the event's flush
// merges those parts into the event's file. Writing a wave again replaces its
// part, so a wave played again after a restart is not kept twice.
import {mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync, gunzipSync} from 'node:zlib';

export function replayArchive(dir) {
  mkdirSync(dir, {recursive: true});
  const pending = new Map();
  return {
    dir,
    add(record) {
      if (!pending.has(record.event)) pending.set(record.event, []);
      pending.get(record.event).push(record);
    },
    // Writes one wave's games of an event to its part file.
    flushWave(event, wave) {
      const all = pending.get(event) || [];
      const games = all.filter(g => g.wave === wave);
      pending.set(event, all.filter(g => g.wave !== wave));
      return write(join(dir, `${event}.w${wave}.jsonl.gz`), games);
    },
    // Writes an event's games (none: no file), with any parts written by
    // flushWave, and returns {file, games, bytes}.
    flush(event) {
      const parts = partFiles(dir, event);
      const games = parts.flatMap(part => readReplays(join(dir, part)));
      // A wave in memory replaces the same wave's part.
      const mine = pending.get(event) || [];
      const fresh = new Set(mine.map(g => g.wave));
      const kept = games.filter(g => !fresh.has(g.wave)).concat(mine);
      pending.delete(event);
      const out = write(join(dir, `${event}.jsonl.gz`), kept);
      for (const part of parts) rmSync(join(dir, part), {force: true});
      return out;
    },
  };
}

const byPlayOrder = (x, y) => x.wave - y.wave || x.index - y.index || x.game - y.game;

function write(file, games) {
  if (!games.length) return {file: null, games: 0, bytes: 0};
  games.sort(byPlayOrder);
  const data = gzipSync(games.map(g => JSON.stringify(g)).join('\n') + '\n');
  writeFileSync(file + '.tmp', data);
  renameSync(file + '.tmp', file);
  return {file, games: games.length, bytes: data.length};
}

function partFiles(dir, event) {
  if (!existsSync(dir)) return [];
  const prefix = event + '.w';
  return readdirSync(dir).filter(f => f.startsWith(prefix) && /^\d+\.jsonl\.gz$/.test(f.slice(prefix.length)))
    .sort((a, b) => Number(a.slice(prefix.length).split('.')[0]) - Number(b.slice(prefix.length).split('.')[0]));
}

// The games of one event in an archive directory, merged with any parts not
// merged yet (an event still being played). Empty when there are none.
export function eventReplays(dir, event) {
  const file = join(dir, `${event}.jsonl.gz`);
  if (existsSync(file)) return readReplays(file);
  return partFiles(dir, event).flatMap(part => readReplays(join(dir, part))).sort(byPlayOrder);
}

export function readReplays(file) {
  return gunzipSync(readFileSync(file)).toString('utf8').trimEnd().split('\n').filter(Boolean).map(l => JSON.parse(l));
}
