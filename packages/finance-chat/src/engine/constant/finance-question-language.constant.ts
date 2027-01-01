import * as Context from 'effect/Context';

import type { LanguageEnum } from '@budgie/contracts';

export const FinanceQuestionLanguage = Context.Reference<LanguageEnum | null>('@budgie/finance-chat/FinanceQuestionLanguage', {
    defaultValue: () => null
});
