import { useAtomValue } from '@effect/atom-react/Hooks';
import { use } from 'react';

import { decimalPlacesAtom } from '../../settings/constants/settings-atoms.constant';
import { YieldScreenContext } from '../context/yield-screen.context';

export const useYieldDecimalPlaces = () => Math.max(useAtomValue(decimalPlacesAtom), use(YieldScreenContext).decimalPlaces);
