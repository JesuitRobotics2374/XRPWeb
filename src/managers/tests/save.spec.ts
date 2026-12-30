import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppMgr, { EventType } from '@/managers/appmgr';
import EditorMgr, { EditorSession } from '@/managers/editormgr';
import { CommandToXRPMgr } from '@/managers/commandstoxrpmgr';
import { EditorType } from '@/utils/types';
import '@/utils/i18n';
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

    it('closing a tab removes its own handlers', () => {
        openTab('a');
        const saveA = vi.fn();
        editorMgr.subscribe('a', EventType.EVENT_SAVE_EDITOR, saveA);
        editorMgr.RemoveEditor('a');
        appMgr.emit(EventType.EVENT_SAVE_EDITOR, '');
        expect(saveA).not.toHaveBeenCalled();
    });

    describe('what the user is told', () => {
        const alert = vi.fn();
        const saved = vi.fn();
        const done = vi.fn();

        beforeEach(() => {
            vi.clearAllMocks();
            appMgr.on(EventType.EVENT_ALERT, alert);
            appMgr.on(EventType.EVENT_SAVED, saved);
            appMgr.on(EventType.EVENT_UPLOAD_DONE, done);
            vi.spyOn(console, 'error').mockImplementation(() => {});
            vi.spyOn(appMgr, 'getXrpName').mockReturnValue('XRP-1234');
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        async function expectFailure(text: string) {
            const session = openTab('a');
            const result = editorMgr.saveEditor('a', NEW.repeat(100));
            if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(60_000);
            expect(await result).toBe(false);
            expect(alert).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(text));
            expect(alert).toHaveBeenCalledWith(expect.stringContaining('still in this tab'));
            expect(saved).not.toHaveBeenCalled();
            expect(done).toHaveBeenCalledOnce(); // the progress dialog closes
            expect(session.isModified).toBe(true);
            expect(xrp.text(PATH)).toBe(OLD);
        }

        it('where the file was saved', async () => {
            openTab('a');
            expect(await editorMgr.saveEditor('a', NEW)).toBe(true);
            expect(saved).toHaveBeenCalledExactlyOnceWith('Saved to XRP-1234');
            expect(alert).not.toHaveBeenCalled();
        });

        it('that the XRP is full', async () => {
            xrp.openError = '28';
            await expectFailure('out of storage space');
        });

        it('that the connection was lost, and saving works after reconnecting', async () => {
            xrp.disconnectAfterBlocks = 1;
            await expectFailure('connection to the XRP was lost');
            const again = new FakeXRP();
            cmd.setConnection(again);
            vi.spyOn(appMgr, 'getConnection').mockReturnValue(again);
            expect(await editorMgr.saveEditor('a', NEW)).toBe(true);
            expect(again.text(PATH)).toBe(NEW);
        });

        it('that data was lost, and the XRP is not left waiting for it', async () => {
            vi.useFakeTimers();
            xrp.loseBlock = 2;
            await expectFailure('lost on the way');
            const again = editorMgr.saveEditor('a', NEW);
            await vi.advanceTimersByTimeAsync(5000);
            expect(await again).toBe(true);
        });

        it('that the XRP stopped answering, instead of waiting forever', async () => {
            vi.useFakeTimers();
            xrp.neverConfirm = true;
            await expectFailure('did not confirm');
            expect(cmd.BUSY).toBe(false);
        });

        it('that the XRP is busy, if it stays busy', async () => {
            vi.useFakeTimers();
            cmd.BUSY = true;
            await expectFailure('is busy');
        });

        it('nothing, if the XRP is only busy for a moment', async () => {
            vi.useFakeTimers();
            const session = openTab('a');
            cmd.BUSY = true;
            const result = editorMgr.saveEditor('a', NEW);
            await vi.advanceTimersByTimeAsync(1000);
            cmd.BUSY = false;
            await vi.advanceTimersByTimeAsync(5000);
            expect(await result).toBe(true);
            expect(session.isModified).toBe(false);
        });

        it('that a program is running', async () => {
            const run = cmd.executeLines('while True: pass\n');
            await expectFailure('a program is running');
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (xrp as any).isRunBusy = false;
            xrp.finishProgram();
            await run;
        });
    });

    it('stops RUN from using old code when a save fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        openTab('a');
        xrp.openError = '28';
        expect(await editorMgr.saveAllUnsavedEditors('a')).toBe(false);
        xrp.openError = undefined;
        expect(await editorMgr.saveAllUnsavedEditors('a')).toBe(true);
        expect(xrp.text(PATH)).toBe(NEW);
    });

    it('keeps edits made during a save marked as changed', async () => {
        const session = openTab('a');
        const result = editorMgr.saveEditor('a', NEW);
        session.content = NEW + '# more\n';
        await result;
        expect(session.isModified).toBe(true);
    });

    describe('Google Drive files', () => {
        const alert = vi.fn();
        const saved = vi.fn();

        beforeEach(() => {
            vi.clearAllMocks();
            appMgr.on(EventType.EVENT_ALERT, alert);
            appMgr.on(EventType.EVENT_SAVED, saved);
            vi.spyOn(console, 'error').mockImplementation(() => {});
            vi.spyOn(appMgr, 'getXrpName').mockReturnValue('XRP-1234');
            appMgr.authService.isLogin = true;
        });

        function mockUpsert(ok: boolean) {
            return vi
                .spyOn(appMgr.driveService, 'upsertFileToGoogleDrive')
                .mockResolvedValue(ok ? { id: 'g', name: 'lesson.py', mimeType: '', kind: '' } : null);
        }

        it('says it was saved to Google Drive', async () => {
            await xrp.disconnect();
            mockUpsert(true);
            const session = openTab('a', { gpath: 'g' });
            expect(await editorMgr.saveEditor('a', NEW)).toBe(true);
            expect(saved).toHaveBeenCalledExactlyOnceWith('Saved to Google Drive');
            expect(session.isModified).toBe(false);
        });

        it('stays marked as changed when Google Drive refuses it', async () => {
            mockUpsert(false);
            const session = openTab('a', { gpath: 'g' });
            expect(await editorMgr.saveEditor('a', NEW)).toBe(false);
            expect(alert).toHaveBeenCalledExactlyOnceWith(
                expect.stringContaining('was not saved to Google Drive'),
            );
            expect(saved).not.toHaveBeenCalled();
            expect(session.isModified).toBe(true);
        });

        it('updates an outdated copy on the XRP before the next RUN', async () => {
            mockUpsert(true);
            xrp.openError = '5';
            const session = openTab('a', { gpath: 'g' });
            expect(await editorMgr.saveEditor('a', NEW)).toBe(true);
            expect(saved).toHaveBeenCalledWith(expect.stringContaining('next time you press RUN'));
            expect(session.isModified).toBe(false);
            expect(xrp.text(PATH)).toBe(OLD);

            xrp.openError = undefined;
            expect(await editorMgr.saveAllUnsavedEditors('a')).toBe(true);
            expect(xrp.text(PATH)).toBe(NEW);
        });

        // Upstream issue #229: after an hour every Drive request was refused
        it('uses the refreshed access token', async () => {
            const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
                Response.json(
                    String(url).includes('refresh-token')
                        ? { access_token: 'second-token', expires_in: 3600 }
                        : { id: 'g' },
                ),
            );
            Object.assign(appMgr.authService, { _handshakeToken: 'h', _refreshToken: 'r' });
            appMgr.driveService.setAccessToken('first-token');
            await appMgr.authService.getAccessToken();
            await appMgr.driveService.upsertFileToGoogleDrive(new Blob(['x']), 'a.py', 'text/x-python', 'g');
            expect(fetch.mock.lastCall![1]!.headers).toMatchObject({
                Authorization: 'Bearer second-token',
            });
        });
    });
});
