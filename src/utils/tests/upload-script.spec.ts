import { crc32 as zlibCrc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, pythonString, uploadScript } from '@/utils/upload-script';

describe('upload script', () => {
    it('computes the same checksum as the XRP', () => {
        const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
        expect(crc32(bytes)).toBe(zlibCrc32(bytes));
        expect(crc32(new Uint8Array(0))).toBe(0);
    });

    it('quotes any file name using only ASCII', () => {
        expect(pythonString("/Nate's.py")).toBe('"/Nate\'s.py"');
        expect(pythonString('/ñ🤖.py')).toBe('"/\\U000000f1\\U0001f916.py"');
    });

    it('replaces the real file only after checking the temporary one', () => {
        const script = uploadScript('/a.py', new Uint8Array(1), 250);
        expect(script).not.toContain("open(target, 'wb')");
        expect(script.indexOf('if verified()')).toBeLessThan(script.indexOf('os.rename'));
    });
});
