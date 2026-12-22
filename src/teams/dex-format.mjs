// Which regulation a Champions dex belongs to. The AI is handed a dex and looks
// up the rules (banned moves, legal species) it needs here, without loading a
// simulator itself. A dex nobody registered counts as Regulation M-A.
import {DEVELOPMENT_FORMAT} from './formats.mjs';
const formats=new WeakMap();
export const registerDex=(dex,formatId)=>{formats.set(dex,formatId);};
export const dexFormat=dex=>formats.get(dex)||DEVELOPMENT_FORMAT;
