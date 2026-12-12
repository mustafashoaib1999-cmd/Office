import { beforeEach } from 'vitest';
import { setPlatform } from '../platform';
import { createMemoryPlatform } from '../platform/memory';

beforeEach(() => {
  setPlatform(createMemoryPlatform());
});
