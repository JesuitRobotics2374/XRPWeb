import { expect, it } from 'vitest';
import '@/managers/appmgr'; // first: connection.ts and the managers import each other
import { FakeXRP } from './fake-xrp';

it('keeps characters that are split across two reads', async () => {
    const xrp = new FakeXRP();
    const bytes = new TextEncoder().encode('señal 🤖 END');
    xrp.startReaduntil('END');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const byte of bytes) (xrp as any).readData(Uint8Array.of(byte));
    expect(await xrp.haltUntilRead(1)).toEqual(['señal 🤖 END']);
});
