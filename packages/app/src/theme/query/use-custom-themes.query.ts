import { UiThemeEntityTable, UiThemeRepository } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';

const customThemesAtom = databaseQueryAtom(
    [UiThemeEntityTable],
    Effect.flatMap(UiThemeRepository, uiThemeRepository => uiThemeRepository.findAll)
);

export const useCustomThemesQuery = () => AsyncResult.getOrElse(useLiveAtomValue(customThemesAtom), () => []);
