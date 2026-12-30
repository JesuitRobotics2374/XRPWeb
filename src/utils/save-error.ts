import i18n from '@/utils/i18n';

/** Why a file could not be saved. Each has a message under `save.failed`. */
export type SaveFailure =
    | 'running' // a program is running on the XRP
    | 'busy' // the XRP is doing something else and did not finish in time
    | 'not-connected'
    | 'interrupted' // the connection dropped during the save
    | 'not-confirmed' // the XRP never said the file was saved
    | 'damaged' // the data that arrived is not what was sent
    | 'no-space'
    | 'too-large'
    | 'xrp-error' // the XRP's filesystem refused
    | 'drive' // Google Drive did not accept the file
    | 'drive-read'; // Google Drive did not return the file

/**
 * SaveError - thrown whenever a file was not saved, so that a caller cannot
 * mistake a failed save for a good one.
 */
export class SaveError extends Error {
    constructor(
        readonly reason: SaveFailure,
        detail?: string,
    ) {
        super(detail ? `${reason}: ${detail}` : reason);
        this.name = 'SaveError';
    }
}

/**
 * saveErrorMessage - what to tell the user about a failed save
 * @param error - what was thrown
 * @param name - the file's name
 * @param inTab - the unsaved work is still open in a tab, so say so
 */
export function saveErrorMessage(error: unknown, name: string, inTab = false): string {
    const reason: SaveFailure = error instanceof SaveError ? error.reason : 'not-confirmed';
    const message = i18n.t(`save.failed.${reason}`, { name, interpolation: { escapeValue: false } });
    return inTab ? `${message} ${i18n.t('save.changesKept')}` : message;
}
