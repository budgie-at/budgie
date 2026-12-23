import { router, useNavigation, useRoute } from 'expo-router';
import { StackActions } from 'expo-router/react-navigation';

import { isDefined } from '@rnw-community/shared';

import type { Href } from 'expo-router';

export const useCloseOwnRoute = (fallbackRoute: Href = '/') => {
    const navigation = useNavigation();
    const route = useRoute();

    return (count = 1) => {
        const state = navigation.getState();

        if (!isDefined(state)) {
            return;
        }

        const index = state.routes.findIndex(stackRoute => stackRoute.key === route.key);

        if (index === 0 && navigation.isFocused()) {
            router.replace(fallbackRoute);
        } else if (index > 0) {
            navigation.dispatch({ ...StackActions.pop(count), source: route.key, target: state.key });
        }
    };
};
