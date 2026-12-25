import { vi } from 'bun:test';

import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';

const dimensionsState = vi.hoisted(() => ({
    fontScale: 1,
    addListenerCalls: 0,
    removeListenerCalls: 0,
    listeners: new Set<(event: { readonly window: { readonly fontScale: number } }) => void>()
}));

vi.mock('react-native', () => ({
    Dimensions: {
        get: () => ({ fontScale: dimensionsState.fontScale }),
        addEventListener: (_event: string, listener: (event: { readonly window: { readonly fontScale: number } }) => void) => {
            dimensionsState.addListenerCalls += 1;
            dimensionsState.listeners.add(listener);

            return {
                remove: () => {
                    dimensionsState.removeListenerCalls += 1;
                    dimensionsState.listeners.delete(listener);
                }
            };
        }
    }
}));

import { fontScaleAtom, isAccessibilityTextSizeAtom } from '../src/@generic/constant/font-scale-atom.constant';

const emitFontScale = (nextFontScale: number): void => {
    dimensionsState.fontScale = nextFontScale;
    for (const listener of dimensionsState.listeners) {
        listener({ window: { fontScale: nextFontScale } });
    }
};

describe('fontScaleAtom and isAccessibilityTextSizeAtom', () => {
    let registry: AtomRegistry.AtomRegistry;

    beforeEach(() => {
        dimensionsState.fontScale = 1;
        dimensionsState.addListenerCalls = 0;
        dimensionsState.removeListenerCalls = 0;
        dimensionsState.listeners.clear();
        registry = AtomRegistry.make();
    });

    afterEach(() => {
        registry.dispose();
    });

    it.effect('registers a single Dimensions listener and updates only on threshold crossings', () =>
        Effect.sync(() => {
            let accessibilityNotifications = 0;
            const unsubscribeAccessibility = registry.subscribe(isAccessibilityTextSizeAtom, () => {
                accessibilityNotifications += 1;
            });

            expect(registry.get(fontScaleAtom)).toBe(1);
            expect(registry.get(isAccessibilityTextSizeAtom)).toBe(false);
            expect(dimensionsState.addListenerCalls).toBe(1);

            emitFontScale(1.5);
            expect(registry.get(fontScaleAtom)).toBe(1.5);
            expect(registry.get(isAccessibilityTextSizeAtom)).toBe(false);
            expect(accessibilityNotifications).toBe(0);

            emitFontScale(1.6);
            expect(registry.get(fontScaleAtom)).toBe(1.6);
            expect(registry.get(isAccessibilityTextSizeAtom)).toBe(true);
            expect(accessibilityNotifications).toBe(1);

            emitFontScale(2);
            expect(registry.get(isAccessibilityTextSizeAtom)).toBe(true);
            expect(accessibilityNotifications).toBe(1);

            emitFontScale(1.2);
            expect(registry.get(isAccessibilityTextSizeAtom)).toBe(false);
            expect(accessibilityNotifications).toBe(2);

            unsubscribeAccessibility();
            registry.dispose();
            expect(dimensionsState.removeListenerCalls).toBe(1);
        })
    );
});
