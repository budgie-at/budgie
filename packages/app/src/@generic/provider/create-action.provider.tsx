import { ReactNode, useState } from 'react';

import { CreateActionMenuContext } from '../context/create-action-menu.context';
import { CreateActionSetterContext } from '../context/create-action-setter.context';
import { CreateActionContext } from '../context/create-action.context';
import { CreateActionInterface } from '../interface/create-action.interface';

interface Props {
    readonly children: ReactNode;
}

export const CreateActionProvider = ({ children }: Props) => {
    const [createAction, setCreateAction] = useState<CreateActionInterface | null>(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    const openMenu = () => void setIsMenuOpen(true);
    const closeMenu = () => void setIsMenuOpen(false);

    const menu = { isMenuOpen, openMenu, closeMenu };

    return (
        <CreateActionSetterContext value={setCreateAction}>
            <CreateActionMenuContext value={menu}>
                <CreateActionContext value={createAction}>{children}</CreateActionContext>
            </CreateActionMenuContext>
        </CreateActionSetterContext>
    );
};
