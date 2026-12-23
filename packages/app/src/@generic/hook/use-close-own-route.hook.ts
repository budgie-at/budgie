import { Href, router, useFocusEffect, useNavigation } from 'expo-router';
import { StackActions } from 'expo-router/react-navigation';
import { useRef } from 'react';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

export const useCloseOwnRoute = (fallbackRoute: Href = '/') => {
    const navigation = useNavigation();
    const deferredCountRef = useRef(0);

    const closeFocusedRoute = (count: number) => {
        const state = navigation.getState();

        if (!isDefined(state)) {
            return;
        }

        if (state.index === 0) {
            router.replace(fallbackRoute);
        } else {
            navigation.dispatch({ ...StackActions.pop(count), target: state.key });
        }
    };

    useFocusEffect(() => {
        if (isPositiveNumber(deferredCountRef.current)) {
            closeFocusedRoute(deferredCountRef.current);
            deferredCountRef.current = 0;
        }
    });

    return (count = 1) => {
        if (navigation.isFocused()) {
            closeFocusedRoute(count);

            return true;
        }

        deferredCountRef.current = count;

        return false;
    };
};
