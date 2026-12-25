import { beforeEach } from 'bun:test';

import { resetTestDb } from '@budgie-at/test-kit';
import * as Effect from 'effect/Effect';

import { testDb } from './test-context';

beforeEach(() => Effect.runPromise(resetTestDb(testDb)));
