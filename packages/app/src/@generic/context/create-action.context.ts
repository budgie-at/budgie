import { createContext, use } from 'react';

import type { CreateActionInterface } from '../interface/create-action.interface';

export const CreateActionContext = createContext<CreateActionInterface | null>(null);

export const useCreateActionContext = () => use(CreateActionContext);
