import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import * as SystemUI from 'expo-system-ui';
import { useLayoutEffect, useRef } from 'react';
import { StatusBar, View } from 'react-native';
import { useResolveClassNames, useUniwind } from 'uniwind';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { appRuntime } from '../../@generic/runtime/app.runtime';
import { activeThemeResultAtom } from '../constant/active-theme-atom.constant';
import { BOOT_THEME } from '../constant/boot-theme.constant';
import { ThemeBootCacheService } from '../service/theme-boot-cache.service';
import { applyResolvedTheme } from '../utils/apply-resolved-theme.util';

import type { ReactNode } from 'react';

const BOOT_THEME_KEY = JSON.stringify(BOOT_THEME);

interface Props {
    readonly children: ReactNode;
}

export const ThemeProvider = ({ children }: Props) => {
    const resolvedTheme = AsyncResult.getOrElse(useLiveAtomValue(activeThemeResultAtom), () => null);
    const lastAppliedThemeKey = useRef(BOOT_THEME_KEY);
    const { theme: activeTheme } = useUniwind();
    const { backgroundColor } = useResolveClassNames('bg-primary-reverse');

    const isDark = activeTheme === 'dark';
    const barStyle = isDark ? 'light-content' : 'dark-content';
    const baseNavigationTheme = isDark ? DarkTheme : DefaultTheme;
    const background = backgroundColor ?? baseNavigationTheme.colors.background;
    const navigationTheme = {
        ...baseNavigationTheme,
        colors: { ...baseNavigationTheme.colors, background, card: background }
    };

    useLayoutEffect(() => {
        const resolvedThemeKey = JSON.stringify(resolvedTheme);

        if (isDefined(resolvedTheme) && resolvedThemeKey !== lastAppliedThemeKey.current) {
            lastAppliedThemeKey.current = resolvedThemeKey;
            applyResolvedTheme(resolvedTheme);
            appRuntime.runFork(
                logAndContinue(Effect.flatMap(ThemeBootCacheService, themeBootCacheService => themeBootCacheService.write(resolvedTheme)))
            );
        }
    }, [resolvedTheme]);

    useLayoutEffect(() => {
        appRuntime.runFork(Effect.promise(() => SystemUI.setBackgroundColorAsync(background)));
    }, [background]);

    return (
        <NavigationThemeProvider value={navigationTheme}>
            <StatusBar barStyle={barStyle} />
            <View className="flex-1">{children}</View>
        </NavigationThemeProvider>
    );
};
