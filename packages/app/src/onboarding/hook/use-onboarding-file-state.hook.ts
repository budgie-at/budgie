import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { searchAccountsSortedAtom } from '../../account/query/use-search-accounts-sorted.query';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { OnboardingFileLockEnum } from '../enum/onboarding-file-lock.enum';

import type { OnboardingFileStateInterface } from '../interface/onboarding-file-state.interface';

export const useOnboardingFileState = (): OnboardingFileStateInterface => {
    const { t } = useLingui();
    const isPinEnabled = useSetting('isPinEnabled');
    const accountCount = AsyncResult.getOrElse(useLiveAtomValue(searchAccountsSortedAtom(['', { onlyActive: true }])), () => []).length;

    const state = isPinEnabled ? t`PIN protected` : t`Phone lock`;

    return {
        state,
        lock: isPinEnabled ? OnboardingFileLockEnum.SEALED : OnboardingFileLockEnum.PHONE,
        ...(isPositiveNumber(accountCount) && { detail: t({ message: plural(accountCount, { one: '# account', other: '# accounts' }) }) })
    };
};
