import { createContext, use } from 'react';

import { emptyFn } from '@rnw-community/shared';

export interface AuthContextInterface {
    readonly isUnlocked: boolean;
    readonly isPinEnabled: boolean;
    readonly setIsUnlocked: (unlocked: boolean) => void;
}

export const AuthContext = createContext<AuthContextInterface>({
    isUnlocked: false,
    isPinEnabled: false,
    setIsUnlocked: emptyFn
});

export const useAuthContext = () => use(AuthContext);
