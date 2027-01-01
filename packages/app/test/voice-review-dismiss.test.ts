import { vi } from 'bun:test';

import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { emptyFn } from '@rnw-community/shared';

vi.mock('@lingui/react/macro', () => ({ useLingui: () => ({ t: (strings: TemplateStringsArray) => strings.join('') }) }));
vi.mock('../src/account/query/use-get-account-by-id.query', () => ({ useGetAccountByIdQuery: () => ({ account: null }) }));
vi.mock('../src/category/hooks/use-category-picker-steps.hook', () => ({
    useCategoryPickerSteps: () => ({ category: null, createCategory: null })
}));
vi.mock('../src/settings/hook/use-setting.hook', () => ({ useSetting: () => 1 }));
vi.mock('../src/ai/component/voice-review-step/voice-review-step', () => ({ VoiceReviewStep: () => null }));
vi.mock('../src/ai/hook/use-voice-review-step-navigation.hook', () => ({
    useVoiceReviewStepNavigation: () => ({ step: 'REVIEW', editingRowId: null })
}));

import { useMorphingSheetBack } from '../src/@generic/hook/use-morphing-sheet-back.hook';
import { VoiceReviewStepEnum } from '../src/ai/enum/voice-review-step.enum';
import { useVoiceReviewSteps } from '../src/ai/hook/use-voice-review-steps.hook';

const closeWithEveryGesture = (isSaving: boolean) => {
    const calls = { dismiss: 0, settle: 0, swipeDismiss: 0 };
    const { steps } = useVoiceReviewSteps({
        review: {
            rows: [],
            isSaving,
            canSave: true,
            hasInvalidAmounts: false,
            hasMissingCategories: false,
            editAmount: emptyFn,
            setCategory: emptyFn,
            deleteRow: emptyFn,
            saveAll: () => Effect.succeed(null)
        },
        originalText: '',
        onCommit: emptyFn
    });
    const back = useMorphingSheetBack(steps[VoiceReviewStepEnum.REVIEW].onBack, {
        isDismissing: {
            value: false,
            get: () => false,
            set: emptyFn,
            addListener: emptyFn,
            removeListener: emptyFn,
            modify: emptyFn
        },
        handleDismiss: () => void (calls.dismiss += 1),
        handleSettle: () => void (calls.settle += 1),
        handleSwipeDismiss: () => void (calls.swipeDismiss += 1)
    });

    back.handleBack();
    back.handleSwipeBack(900);

    return calls;
};

describe('voice review dismissal', () => {
    it.effect('ignores scrim, escape and swipe while saving, and closes otherwise', () =>
        Effect.sync(() => {
            expect(closeWithEveryGesture(true)).toEqual({ dismiss: 0, settle: 1, swipeDismiss: 0 });
            expect(closeWithEveryGesture(false)).toEqual({ dismiss: 1, settle: 0, swipeDismiss: 1 });
        })
    );
});
