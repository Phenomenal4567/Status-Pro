import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';
import { clearCapabilitiesCache } from '@/lib/media/capabilities/detect';

afterEach(() => {
  clearCapabilitiesCache();
});
