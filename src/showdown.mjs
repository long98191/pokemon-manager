export {DEFAULT_FORMAT as FORMAT} from './teams/formats.mjs';
export {showdownValidate} from './teams/validator.mjs';
import {getFormat} from './teams/formats.mjs';
import {showdownBattle as singlesBattle} from './battle/session.mjs';
import {doublesBattle} from './battle/doubles-session.mjs';
export const showdownBattle=opts=>getFormat(opts.formatId).champions?doublesBattle(opts):singlesBattle(opts);
