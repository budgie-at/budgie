import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Atom from 'effect/reactivity/Atom';

import { settingsAtom } from '../../settings/constants/settings-atoms.constant';
import { appStateAtom } from '../constant/app-state-atom.constant';

const isAmountProtectedAtom = Atom.make(get => get(settingsAtom).isScreenshotProtectionEnabled && get(appStateAtom) !== 'active');

export const useIsAmountProtected = (): boolean => useAtomValue(isAmountProtectedAtom);
