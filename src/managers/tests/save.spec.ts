import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppMgr, { EventType } from '@/managers/appmgr';
import EditorMgr, { EditorSession } from '@/managers/editormgr';
import { CommandToXRPMgr } from '@/managers/commandstoxrpmgr';
import { EditorType } from '@/utils/types';
import { FakeXRP } from './fake-xrp';

const PATH = '/lesson.py';
const OLD = 'print("old")\n';
const NEW = 'print("new")\n';

describe('saving', () => {
    const appMgr = AppMgr.getInstance();
    const editorMgr = EditorMgr.getInstance();
    const cmd = CommandToXRPMgr.getInstance();
    let xrp: FakeXRP;

    function openTab(id: string, changes: Partial<EditorSession> = {}): EditorSession {
        const session: EditorSession = {
            id,
            name: 'lesson.py',
            path: PATH,
            type: EditorType.PYTHON,
            isSubscribed: false,
            isModified: true,
            fontsize: 14,
            content: NEW,
            ...changes,
        };
        editorMgr.AddEditor(session);
        return session;
    }

    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        xrp = new FakeXRP();
        xrp.setText(PATH, OLD);
        cmd.BUSY = false;
        cmd.setConnection(xrp);
        vi.spyOn(cmd, 'getOnBoardFSTree').mockResolvedValue('');
        vi.spyOn(appMgr, 'getConnection').mockReturnValue(xrp);
        appMgr.authService.isLogin = false;
    });

    afterEach(() => {
        for (const id of editorMgr.getAllEditorSessions().keys()) editorMgr.RemoveEditor(id);
        appMgr.off();
        localStorage.clear();
        vi.restoreAllMocks();
    });

    it('writes the file and marks it saved', async () => {
        const session = openTab('a');
        await editorMgr.saveEditor('a', NEW);
        expect(xrp.text(PATH)).toBe(NEW);
        expect(session.isModified).toBe(false);
    });

    describe('while a program is running', () => {
        let run: Promise<void>;

        beforeEach(async () => {
            run = cmd.executeLines('while True: pass\n');
            await vi.waitFor(() => expect(cmd.BUSY).toBe(true));
        });

        afterEach(async () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (xrp as any).isRunBusy = false;
            xrp.finishProgram();
            await run;
        });

        it('saveEditor keeps the file marked as changed', async () => {
            const session = openTab('a');
            await editorMgr.saveEditor('a', NEW);
            expect(xrp.text(PATH)).toBe(OLD);
            expect(session.isModified).toBe(true);
        });

        it('saveAllUnsavedEditors keeps the file marked as changed', async () => {
            const session = openTab('a');
            await editorMgr.saveAllUnsavedEditors('a');
            expect(xrp.text(PATH)).toBe(OLD);
            expect(session.isModified).toBe(true);
        });
    });

    it('keeps the old copy when the cable is pulled during a save', async () => {
        const session = openTab('a');
        xrp.disconnectAfterBlocks = 1;
        await editorMgr.saveEditor('a', NEW.repeat(100));
        expect(xrp.text(PATH)).toBe(OLD);
        expect(session.isModified).toBe(true);
    });

    it('does not replace the old copy with data damaged on the way', async () => {
        const session = openTab('a');
        xrp.corruptBlock = 1;
        await editorMgr.saveEditor('a', NEW.repeat(100));
        expect(xrp.text(PATH)).toBe(OLD);
        expect(session.isModified).toBe(true);
    });

    it('writes non-ASCII text as UTF-8', async () => {
        const text = '# señal → 🤖\n';
        openTab('a');
        await editorMgr.saveEditor('a', text);
        expect(xrp.text(PATH)).toBe(text);
    });

    it('closing one tab leaves File > Save working for the others', () => {
        openTab('a');
        openTab('b');
        const saveB = vi.fn();
        appMgr.on(EventType.EVENT_SAVE_EDITOR, vi.fn());
        appMgr.on(EventType.EVENT_SAVE_EDITOR, saveB);
        editorMgr.RemoveEditor('a');
        appMgr.emit(EventType.EVENT_SAVE_EDITOR, '');
        expect(saveB).toHaveBeenCalledOnce();
    });
});
