import { useFocusEffect } from 'expo-router';

import { useSetCreateAction } from '../context/create-action-setter.context';
import { CreateActionInterface } from '../interface/create-action.interface';

export const useCreateAction = (action: CreateActionInterface): void => {
    const setCreateAction = useSetCreateAction();

    useFocusEffect(() => {
        setCreateAction(action);

        return () => void setCreateAction(null);
    });
};
