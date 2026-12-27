import { LanguageEnum } from '@budgie/contracts';

import { getVoiceNumberTable } from './get-voice-number-tables.util';
import { normalizeNumberWord } from './normalize-number-word.util';

export const isNumberWord = (word: string): boolean =>
    Object.values(LanguageEnum).some(language => getVoiceNumberTable(language).vocabulary.has(normalizeNumberWord(word, language)));
