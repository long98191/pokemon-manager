// Replays of fully simulated circuit games, kept outside the season state
// (design doc, "Season cost": about 1.3 KB a game gzipped). One gzipped
// JSON-lines file per event, <dir>/<event id>.jsonl.gz, one game a line:
// {event, wave, index, match, game, seed, p1, p2, winner, turns, forfeit,
// teams: {id: team title}, log: [protocol lines]}. Lines are in play order
// (wave, then pairing index, then game), whatever order the games finished in.
import {mkdirSync, readFileSync, writeFileSync, renameSync} from 'node:fs';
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
    // Writes an event's games (none: no file) and returns {file, games, bytes}.
    flush(event) {
      const games = (pending.get(event) || []).sort((x, y) => x.wave - y.wave || x.index - y.index || x.game - y.game);
      pending.delete(event);
      if (!games.length) return {file: null, games: 0, bytes: 0};
      const file = join(dir, `${event}.jsonl.gz`), data = gzipSync(games.map(g => JSON.stringify(g)).join('\n') + '\n');
      writeFileSync(file + '.tmp', data);
      renameSync(file + '.tmp', file);
      return {file, games: games.length, bytes: data.length};
    },
  };
}

export function readReplays(file) {
  return gunzipSync(readFileSync(file)).toString('utf8').trimEnd().split('\n').filter(Boolean).map(l => JSON.parse(l));
}
