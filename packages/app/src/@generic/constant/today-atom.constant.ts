import { isSameDay } from 'date-fns/isSameDay';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { todayChanges } from './today-changes.constant';

export const todayAtom = Atom.make(todayChanges).pipe(
    Atom.map(result => AsyncResult.getOrElse(result, () => new Date())),
    Atom.withEquality((left: Date, right: Date) => isSameDay(left, right) && left.getUTCDate() === right.getUTCDate())
);
