import * as Context from 'effect/Context';

export const RecurringDetectorVersion = Context.Reference<string>('@budgie/recurring/RecurringDetectorVersion', {
    defaultValue: () => ''
});
