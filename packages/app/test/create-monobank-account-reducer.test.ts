import { vi } from 'bun:test';

import { SyncHistoryDepthEnum } from '@budgie/sync';
import { expect, it } from '@effect/vitest';

import { CreateMonobankAccountActionTypeEnum } from '../src/sync/enum/create-monobank-account-action-type.enum';
import { SetupStepEnum } from '../src/sync/enum/setup-step.enum';
import { createMonobankAccountReducer } from '../src/sync/utils/create-monobank-account-reducer.util';

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));

const state = {
    step: SetupStepEnum.TOKEN,
    token: ' token-b ',
    historyDepth: SyncHistoryDepthEnum.MONTH_1,
    fetchError: null,
    isTokenRejected: false
};

it('clears the token Monobank rejected', () => {
    expect(
        createMonobankAccountReducer(state, {
            type: CreateMonobankAccountActionTypeEnum.TOKEN_REJECTED,
            message: 'rejected',
            token: 'token-b'
        })
    ).toStrictEqual({ ...state, token: '', fetchError: 'rejected', isTokenRejected: true });
});

it('keeps a newer token when a rejection for an earlier token arrives late', () => {
    expect(
        createMonobankAccountReducer(state, {
            type: CreateMonobankAccountActionTypeEnum.TOKEN_REJECTED,
            message: 'rejected',
            token: 'token-a'
        })
    ).toBe(state);
});
