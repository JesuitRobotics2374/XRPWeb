import Connection, { ConnectionState } from '@/connections/connection';
import { crc32 } from 'node:zlib';

/** Python string literal ('…' or "…") to its value. */
function literal(source: string): string {
    const body = source.trim().slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"');
    return JSON.parse(`"${body}"`);
}

type Upload = {
    /** File the script is writing into. */
    writing: string;
    /** Where it moves that file once verified; undefined = writes in place. */
    target?: string;
    size: number;
    blockSize: number;
    crc?: number;
    received: number[];
};

/**
 * FakeXRP - a Connection that behaves like the XRP's raw REPL and filesystem,
 * closely enough to run the real upload code against it. It follows what the
 * upload script asks for: 'wb' empties a file at once, blocks are written as
 * they arrive, and an interrupted transfer leaves whatever was written so far.
 */
export class FakeXRP extends Connection {
    files = new Map<string, Uint8Array>();
    /** Pull the cable after this many data blocks. */
    disconnectAfterBlocks = Infinity;
    /** Lose this data block (0-based) on the way to the XRP. */
    loseBlock = -1;
    /** Flip a bit in this data block (0-based). */
    corruptBlock = -1;
    /** Refuse to open files for writing, e.g. 'ENOSPC'. */
    openError: string | undefined;
    /** Go quiet after receiving the data, never confirming the save. */
    neverConfirm = false;
    blocksSent = 0;

    private input = '';
    private upload: Upload | undefined;
    private hung = false;

    constructor() {
        super();
        this.connectionStates = ConnectionState.Connected;
        this.onData = () => {};
    }

    async connect() {}
    async disconnect() {
        this.connectionStates = ConnectionState.Disconnected;
    }
    isConnected() {
        return this.connectionStates === ConnectionState.Connected;
    }

    setText(path: string, text: string) {
        this.files.set(path, new TextEncoder().encode(text));
    }

    text(path: string): string | undefined {
        const data = this.files.get(path);
        return data && new TextDecoder().decode(data);
    }

    /** End the "user program" started by a script containing `while True`. */
    finishProgram() {
        this.print('\x04\x04>');
    }

    async writeToDevice(data: string | Uint8Array) {
        if (!this.isConnected() || this.hung) return;
        if (this.upload) {
            this.receive(typeof data === 'string' ? new TextEncoder().encode(data) : data);
            return;
        }
        for (const char of typeof data === 'string' ? data : new TextDecoder().decode(data)) {
            if (char === '\x01') this.print('raw REPL; CTRL-B to exit\r\n>');
            else if (char === '\x02') this.print('\r\nMicroPython\r\nType help\r\n>>> ');
            else if (char === '\x03') this.input = '';
            else if (char === '\x04') this.run();
            else this.input += char;
        }
    }

    private print(text: string) {
        this.readData(new TextEncoder().encode(text));
    }

    private run() {
        const script = this.input;
        this.input = '';
        if (script.includes('while True') && !script.includes('readinto')) {
            this.print('OK');
            return;
        }
        if (!script.includes('readinto')) {
            this.print('OK\x04\x04>');
            return;
        }
        const find = (pattern: RegExp) => script.match(pattern)?.[1];
        const target = find(/^target = (.+)$/m);
        const writing = find(/^temp = (.+)$/m) ?? find(/open\((.+?),\s*'wb'\)/);
        if (this.openError) {
            this.print(`OKfailed ${this.openError} ##XRPSAVE##\r\n\x04\x04>`);
            return;
        }
        const crc = find(/^expected_crc = (\d+)$/m);
        this.upload = {
            writing: literal(writing!),
            target: target && literal(target),
            size: Number(find(/^byte_count_to_read = (\d+)$/m)),
            blockSize: Number(find(/^blocksize = (\d+)$/m)),
            crc: crc === undefined ? undefined : Number(crc),
            received: [],
        };
        this.files.set(this.upload.writing, new Uint8Array(0));
        this.print('OKstarted ##XRPSAVE##\r\n');
        if (this.upload.size === 0 && target === undefined) this.finishUpload();
    }

    private receive(data: Uint8Array) {
        const upload = this.upload!;
        const block = this.blocksSent++;
        if (block >= this.disconnectAfterBlocks) {
            this.connectionStates = ConnectionState.Disconnected;
            return;
        }
        if (block === this.loseBlock) return;
        const bytes = Array.from(data);
        if (block === this.corruptBlock) bytes[0] ^= 1;
        upload.received.push(...bytes);
        this.files.set(upload.writing, new Uint8Array(upload.received.slice(0, upload.size)));
        // readinto() only returns once it has a whole block
        if (upload.received.length >= Math.max(1, Math.ceil(upload.size / upload.blockSize)) * upload.blockSize) {
            this.finishUpload();
        }
    }

    private finishUpload() {
        const { writing, target, crc } = this.upload!;
        this.upload = undefined;
        if (this.neverConfirm) {
            this.hung = true;
            return;
        }
        if (target === undefined) {
            this.print('\x04\x04>');
            return;
        }
        const written = this.files.get(writing)!;
        this.files.delete(writing);
        if (crc32(written) === crc) {
            this.files.set(target, written);
            this.print('saved ##XRPSAVE##\r\n\x04\x04>');
        } else {
            this.print('failed checksum ##XRPSAVE##\r\n\x04\x04>');
        }
    }
}
