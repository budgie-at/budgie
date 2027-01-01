import { useAtomValue } from '@effect/atom-react/Hooks';

import { todayAtom } from '../constant/today-atom.constant';

export const useToday = (): Date => useAtomValue(todayAtom).date;
