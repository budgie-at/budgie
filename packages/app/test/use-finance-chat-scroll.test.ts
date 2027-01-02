import { vi } from 'bun:test';

import { FinanceChatMessageKindEnum, financeChatMessagesAtom, FinanceChatToolEnum, FinanceInsightKindEnum } from '@budgie/finance-chat';
import { beforeEach, describe, expect, it } from '@effect/vitest';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';

import { readTestAtom } from './fixture/create-test-atom-runtime';

import type { FinanceChatMessage } from '@budgie/finance-chat';

const hookState: { current: unknown }[] = [];
let hookIndex = 0;
const useTestRef = (initial: unknown) => {
    const index = hookIndex;

    hookIndex += 1;
    hookState[index] ??= { current: initial };

    return hookState[index];
};

vi.mock('react', () => ({
    useRef: useTestRef,
    useEffect: (effect: () => void, dependencies: readonly unknown[]) => {
        const key = JSON.stringify(dependencies);
        const previous = useTestRef(null);

        if (previous.current !== key) {
            previous.current = key;
            effect();
        }
    }
}));
vi.mock('@effect/atom-react/Hooks', () => ({ useAtomValue: readTestAtom }));
vi.mock('../src/@generic/hook/use-reduced-motion.hook', () => ({ useReducedMotion: () => false }));

import { useFinanceChatScroll } from '../src/finance-chat/hook/use-finance-chat-scroll.hook';

const LIST_HEIGHT = 500;
const scrollToOffset = vi.fn();
const question: FinanceChatMessage = { kind: FinanceChatMessageKindEnum.USER, id: 'question', text: 'Why am I saving less?' };
const source = { tool: FinanceChatToolEnum.COMPARE_PERIODS, resolvedPeriod: null, periods: [], resolvedNames: [], visual: null };
const answer = { kind: FinanceChatMessageKindEnum.ASSISTANT, id: 'answer', text: 'Savings decreased', isPartial: false } as const;
const insight: FinanceChatMessage = { ...answer, sources: [{ ...source, insightKind: FinanceInsightKindEnum.CHANGE }] };
const ordinary: FinanceChatMessage = { ...answer, sources: [source] };

const render = (messages: readonly FinanceChatMessage[]) => {
    appAtomRegistry.set(financeChatMessagesAtom, messages);
    hookIndex = 0;

    const scroll = useFinanceChatScroll();

    Object.assign(scroll.messagesContainerRef, { current: { scrollToOffset } });

    return {
        ...scroll,
        resizeList: (height: number) =>
            void scroll.handleListLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height } } })
    };
};
const openChat = (messages: readonly FinanceChatMessage[], listHeight = LIST_HEIGHT) => {
    render(messages).resizeList(listHeight);
    scrollToOffset.mockClear();
};

describe('useFinanceChatScroll', () => {
    beforeEach(() => {
        hookState.length = 0;
    });

    it('opens a new overlong insight at its top, once', () => {
        openChat([question]);

        const { handleMessageLayout } = render([question, insight]);

        handleMessageLayout('answer', 800);
        handleMessageLayout('answer', 900);

        expect(scrollToOffset.mock.calls).toEqual([[{ offset: 310, animated: false }]]);
    });

    it('keeps an insight that fits at the end of the chat', () => {
        openChat([question]);
        render([question, insight]).handleMessageLayout('answer', 300);

        expect(scrollToOffset.mock.calls).toEqual([[{ offset: 0, animated: true }]]);
    });

    it('follows the closing keyboard until the reader drags', () => {
        openChat([question], 200);

        const { handleMessageLayout, handleScrollBeginDrag, resizeList } = render([question, insight]);

        handleMessageLayout('answer', 800);
        resizeList(LIST_HEIGHT);
        handleScrollBeginDrag();
        resizeList(600);

        expect(scrollToOffset.mock.calls.map(([{ offset }]) => offset)).toEqual([610, 310]);
    });

    it('leaves the position alone when the keyboard opens and closes again', () => {
        openChat([question]);

        const { handleMessageLayout, resizeList } = render([question, insight]);

        handleMessageLayout('answer', 800);
        scrollToOffset.mockClear();
        resizeList(200);
        resizeList(LIST_HEIGHT);

        expect(scrollToOffset).not.toHaveBeenCalled();
    });

    it('scrolls an ordinary answer to the end whatever its height', () => {
        openChat([question]);
        render([question, ordinary]).handleMessageLayout('answer', 800);

        expect(scrollToOffset.mock.calls).toEqual([[{ offset: 0, animated: true }]]);
    });

    it('does not move an insight that was already there when the chat opened', () => {
        openChat([question, insight]);
        render([question, insight]).handleMessageLayout('answer', 800);

        expect(scrollToOffset).not.toHaveBeenCalled();
    });
});
