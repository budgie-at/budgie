import { vi } from 'bun:test';

import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { ModalStore } from '../src/@generic/store/modal.store';

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));

describe('ModalStore', () => {
    it.effect('hands out one opener per route', () =>
        Effect.sync(() => {
            const modalStore = new ModalStore();

            expect(modalStore.opener('/tag-form')).toBe(modalStore.opener('/tag-form'));
            expect(modalStore.opener('/category-form')).not.toBe(modalStore.opener('/tag-form'));
        })
    );

    it.effect('returns the same params snapshot until the route changes', () =>
        Effect.sync(() => {
            const modalStore = new ModalStore();

            expect(modalStore.getParams('/tag-form')).toBe(modalStore.getParams('/tag-form'));

            modalStore.opener('/tag-form')({ defaultTitle: 'Trip' });

            expect(modalStore.getParams('/tag-form')).toBe(modalStore.getParams('/tag-form'));
            expect(modalStore.getParams('/tag-form')).toEqual({ defaultTitle: 'Trip' });
        })
    );

    it.effect('tells the result callback whether the sheet closed from the top of the stack', () =>
        Effect.sync(() => {
            const modalStore = new ModalStore();
            const onResult = vi.fn();
            const open = () => void modalStore.opener('/account-selector')({}, onResult);

            open();
            modalStore.resolve('/account-selector', 1, () => true);
            open();
            modalStore.resolve('/account-selector', 1, () => false);
            open();
            modalStore.dismiss('/account-selector');

            expect(onResult.mock.calls).toEqual([
                [1, true],
                [1, false],
                [null, false]
            ]);
        })
    );
});
