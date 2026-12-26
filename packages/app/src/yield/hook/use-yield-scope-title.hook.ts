import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { YieldScreenContext } from '../context/yield-screen.context';

import { useYieldScopePosition } from './use-yield-scope-position.hook';

export const useYieldScopeTitle = (): string => {
    const { screenKey } = use(YieldScreenContext);
    const position = useYieldScopePosition();

    return (isDefined(screenKey.key.positionAccountId) ? position?.title : position?.instrumentCode) ?? '';
};
