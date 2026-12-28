import { useFocusEffect } from 'expo-router';

import { useCloseOwnRoute } from './use-close-own-route.hook';

export const useCloseMissingRoute = (isMissing: boolean) => {
    const closeOwnRoute = useCloseOwnRoute();

    useFocusEffect(() => {
        if (isMissing) {
            closeOwnRoute();
        }
    });
};
