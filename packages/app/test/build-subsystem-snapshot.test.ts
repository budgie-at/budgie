import { describe, expect, it } from '@effect/vitest';

import { AiSubsystemCardStateEnum } from '../src/ai/enum/ai-subsystem-card-state.enum';
import { DrainerStateEnum } from '../src/ai/enum/drainer-state.enum';
import { buildSubsystemSnapshot } from '../src/ai/utils/build-subsystem-snapshot.util';

const labels = { boosting: 'Rebuilding', working: 'Translating', ready: 'Ready' };
const drainer = { state: DrainerStateEnum.IDLE, pending: 3, errorMessage: null };
const progress = { percent: 10, pending: 3, total: 10 };

describe('buildSubsystemSnapshot', () => {
    it('shows the blocked message as an error while rows are pending', () => {
        const snapshot = buildSubsystemSnapshot(drainer, progress, labels, 'Apple Intelligence is unavailable');

        expect(snapshot.state).toBe(AiSubsystemCardStateEnum.ERROR);
        expect(snapshot.statusText).toBe('Apple Intelligence is unavailable');
        expect(snapshot.errorMessage).toBe('Apple Intelligence is unavailable');
    });

    it('keeps the ready state for a blocked model when nothing is pending', () => {
        const snapshot = buildSubsystemSnapshot(drainer, { ...progress, pending: 0 }, labels, 'Apple Intelligence is unavailable');

        expect(snapshot.state).toBe(AiSubsystemCardStateEnum.READY);
    });

    it('shows the working label when the model is not blocked', () => {
        expect(buildSubsystemSnapshot(drainer, progress, labels).state).toBe(AiSubsystemCardStateEnum.WORKING);
    });
});
