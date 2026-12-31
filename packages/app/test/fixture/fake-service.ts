import * as Context from 'effect/Context';

export const fakeService = (name: string) => ({ [name]: Context.Service<object>(`test/${name}`) });
