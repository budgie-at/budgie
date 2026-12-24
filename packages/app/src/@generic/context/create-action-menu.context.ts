import { createContext, use } from 'react';

import { emptyFn } from '@rnw-community/shared';

import type { CreateActionMenuContextInterface } from '../interface/create-action-menu-context.interface';

export const CreateActionMenuContext = createContext<CreateActionMenuContextInterface>({
    isMenuOpen: false,
    openMenu: emptyFn,
    closeMenu: emptyFn
});

export const useCreateActionMenuContext = () => use(CreateActionMenuContext);
