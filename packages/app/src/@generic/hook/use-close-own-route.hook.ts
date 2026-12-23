import { Href, router, useNavigation } from 'expo-router';
import { StackActions } from 'expo-router/react-navigation';

import { isDefined } from '@rnw-community/shared';

export const useCloseOwnRoute = (fallbackRoute: Href = '/') => {
    const navigation = useNavigation();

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

    return (count = 1) => {
        if (navigation.isFocused()) {
            closeFocusedRoute(count);

            return true;
        }

        const unsubscribe = navigation.addListener('focus', () => {
            unsubscribe();
            closeFocusedRoute(count);
        });

        return false;
    };
};
