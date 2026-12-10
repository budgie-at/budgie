import { createContext, use } from 'react';

import { emptyFn } from '@rnw-community/shared';

import type { CreateActionInterface } from '../interface/create-action.interface';

export const CreateActionSetterContext = createContext<(action: CreateActionInterface | null) => void>(emptyFn);

export const useSetCreateAction = () => use(CreateActionSetterContext);
