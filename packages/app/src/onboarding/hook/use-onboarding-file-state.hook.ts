import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { accountCountAtom } from '../../account/query/use-search-accounts-grouped.query';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { OnboardingFileLockEnum } from '../enum/onboarding-file-lock.enum';

import type { OnboardingFileStateInterface } from '../interface/onboarding-file-state.interface';

export const useOnboardingFileState = (): OnboardingFileStateInterface => {
    const { t } = useLingui();
    const isPinEnabled = useSetting('isPinEnabled');
    const accountCount = AsyncResult.getOrElse(useLiveAtomValue(accountCountAtom), () => []).at(0)?.count ?? 0;

    const detail = isPositiveNumber(accountCount)
        ? t({ message: plural(accountCount, { one: '# account', other: '# accounts' }) })
        : t`no accounts yet`;
    const state = isPinEnabled ? t`Sealed` : t`Phone lock`;

    return { state, detail, lock: isPinEnabled ? OnboardingFileLockEnum.SEALED : OnboardingFileLockEnum.PHONE };
};
