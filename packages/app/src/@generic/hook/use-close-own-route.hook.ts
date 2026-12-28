import { Href, router, useNavigation } from 'expo-router';
import { StackActions } from 'expo-router/react-navigation';

import { isDefined } from '@rnw-community/shared';

import { useRunWhenFocused } from './use-run-when-focused.hook';

export const useCloseOwnRoute = (fallbackRoute: Href = '/') => {
    const navigation = useNavigation();
    const runWhenFocused = useRunWhenFocused();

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

    return (count = 1) => runWhenFocused(() => void closeFocusedRoute(count));
};
