import { useRef } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useCloseOwnRoute } from './use-close-own-route.hook';

export const useMorphingSheetResult = <TResult>(resolve: (result: TResult) => void) => {
    const resolveCommittedRef = useRef<(() => void) | null>(null);
    const closeOwnRoute = useCloseOwnRoute();

    const handleCommit = (result: TResult) => {
        if (isDefined(resolveCommittedRef.current)) {
            return;
        }

        resolveCommittedRef.current = () => {
            resolve(result);
        };
    };

    const handleDismissed = () => {
        if (isDefined(resolveCommittedRef.current)) {
            resolveCommittedRef.current();

            return;
        }

        closeOwnRoute();
    };

    return { handleCommit, handleDismissed };
};
