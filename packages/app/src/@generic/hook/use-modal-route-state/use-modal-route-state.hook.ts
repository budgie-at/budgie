import { useEffect, useEffectEvent, useRef } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useCloseOwnRoute } from '../use-close-own-route.hook';

export const useModalRouteState = (currentParams: unknown) => {
    const closeOwnRoute = useCloseOwnRoute();
    const hadParamsRef = useRef(isDefined(currentParams));
    const handleMissingParams = useEffectEvent(closeOwnRoute);

    useEffect(() => {
        if (isDefined(currentParams)) {
            hadParamsRef.current = true;

            return;
        }

        if (!hadParamsRef.current) {
            handleMissingParams();
        }
    }, [currentParams]);
};
