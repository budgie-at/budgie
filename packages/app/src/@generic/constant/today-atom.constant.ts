import { format } from 'date-fns/format';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { todayChanges } from './today-changes.constant';

export const todayAtom = Atom.make(todayChanges).pipe(
    Atom.map(result => {
        const date = AsyncResult.getOrElse(result, () => new Date());

        return { date, days: `${format(date, 'yyyy-MM-dd xxx')} ${date.getUTCDate()}` };
    }),
    Atom.withEquality<{ readonly date: Date; readonly days: string }>((left, right) => left.days === right.days)
);
