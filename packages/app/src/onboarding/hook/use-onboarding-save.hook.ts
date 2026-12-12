import { logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type * as Fiber from 'effect/Fiber';

export const useOnboardingSave = () => {
    const { t } = useLingui();
    const navigation = useNavigation();
    const [isSaving, setIsSaving] = useState(false);
    const saveFiber = useRef<Fiber.Fiber<void> | null>(null);

    useFocusEffect(useCallback(() => () => saveFiber.current?.interruptUnsafe(), []));

    const canProceed = () => navigation.isFocused() && !isSaving && !isDefined(saveFiber.current);
    const save = <E>(action: Effect.Effect<void, E, AppServices>, onSuccess?: () => void) => {
        if (!canProceed()) {
            return;
        }

        setIsSaving(true);
        saveFiber.current = appRuntime.runFork(
            logAndContinue(
                action.pipe(
                    toastOnFailure(t`Something went wrong`),
                    Effect.andThen(
                        Effect.sync(() => {
                            if (navigation.isFocused()) {
                                onSuccess?.();
                            }
                        })
                    )
                )
            )
        );
        saveFiber.current.addObserver(() => {
            saveFiber.current = null;
            setIsSaving(false);
        });
    };

    return { isSaving, canProceed, save };
};
