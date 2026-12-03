// Only formats explicitly supported by the current singles controller are enabled.
export const DEFAULT_FORMAT = 'gen9ou';
export const FORMATS = Object.freeze({
  gen9ou: Object.freeze({id:'gen9ou', name:'Gen 9 OU', generation:9, gameType:'singles', teamSize:6, informationPolicy:'closed-team-sheet'}),
});
export function getFormat(id=DEFAULT_FORMAT) {
  if (!Object.hasOwn(FORMATS,id)) throw Error('Unsupported battle format: '+id);
  return FORMATS[id];
}
