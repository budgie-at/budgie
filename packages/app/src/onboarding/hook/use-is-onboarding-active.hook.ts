import { AccountEntityTable, AccountRepository } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { bootAtomRuntime } from '../../@generic/runtime/app.runtime';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { settingsAtom } from '../../settings/constants/settings-atoms.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';

export const accountCountAtom = databaseQueryAtom(
    [AccountEntityTable],
    Effect.flatMap(AccountRepository, accountRepository => accountRepository.count),
    bootAtomRuntime
);

const COMPLETED_ACCOUNT_COUNT_RESULT: Atom.Type<typeof accountCountAtom> = AsyncResult.success([]);

export const onboardingAccountCountAtom = Atom.make(get =>
    get(settingsAtom).isOnboardingCompleted ? COMPLETED_ACCOUNT_COUNT_RESULT : get(accountCountAtom)
);

export const useIsOnboardingActive = (): boolean => {
    const isOnboardingCompleted = useSetting('isOnboardingCompleted');
    const onboardingStep = useSetting('onboardingStep');
    const result = useLiveAtomValue(onboardingAccountCountAtom);

    if (AsyncResult.isInitial(result) || isOnboardingCompleted) {
        return false;
    }

    const accountCounts = AsyncResult.getOrElse(result, () => []);

    return isPositiveNumber(onboardingStep) || !isPositiveNumber(accountCounts.at(0)?.count);
};

export const useIsOnboardingPending = (): boolean => {
    const isOnboardingCompleted = useSetting('isOnboardingCompleted');
    const result = useLiveAtomValue(onboardingAccountCountAtom);

    return !isOnboardingCompleted && AsyncResult.isInitial(result);
};
