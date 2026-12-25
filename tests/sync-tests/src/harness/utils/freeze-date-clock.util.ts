import { afterEach, beforeEach, vi } from 'bun:test';

export const freezeDateClock = (now: Date) => {
    beforeEach(() => {
        vi.useFakeTimers({ now, toFake: ['Date'] });
    });
    afterEach(() => {
        vi.useRealTimers();
    });
};
