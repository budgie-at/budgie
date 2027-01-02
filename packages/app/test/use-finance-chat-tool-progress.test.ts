import { vi } from 'bun:test';

import { FinanceChatToolEnum, financeChatLiveInsightKindAtom, financeChatLiveToolAtom, FinanceInsightKindEnum } from '@budgie/finance-chat';
import { expect, it } from '@effect/vitest';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';

import { readTestAtom } from './fixture/create-test-atom-runtime';

vi.mock('@effect/atom-react/Hooks', () => ({ useAtomValue: readTestAtom }));
vi.mock('@lingui/core/macro', () => ({ msg: (strings: TemplateStringsArray) => ({ message: strings.join('') }) }));
vi.mock('@lingui/react/macro', () => ({ useLingui: () => ({ t: (descriptor: { readonly message: string }) => descriptor.message }) }));

import { useFinanceChatToolProgress } from '../src/finance-chat/hook/use-finance-chat-tool-progress.hook';

const readProgress = (tool: FinanceChatToolEnum | null, insightKind: FinanceInsightKindEnum | null) => {
    appAtomRegistry.set(financeChatLiveInsightKindAtom, insightKind);
    appAtomRegistry.set(financeChatLiveToolAtom, tool);

    return useFinanceChatToolProgress();
};

it('shows one neutral label for every insight and keeps the label of an ordinary lookup', () => {
    expect(Object.values(FinanceInsightKindEnum).map(kind => readProgress(FinanceChatToolEnum.SPENDING_TREND, kind))).toEqual(
        Object.values(FinanceInsightKindEnum).map(() => 'Checking your finances…')
    );
    expect(readProgress(FinanceChatToolEnum.SPENDING_TREND, null)).toBe('Comparing monthly spending…');
    expect(readProgress(null, null)).toBeNull();
});
