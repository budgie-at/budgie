import * as Order from 'effect/Order';

export const isLaterSyncStamp = Order.isGreaterThan(Order.Tuple([Order.Number, Order.Number, Order.String]));
