import { useEffect, useState } from 'react';
import AppMgr, { EventType } from '@/managers/appmgr';

const VISIBLE_MS = 5000;

/**
 * SaveStatus - briefly says where a file was saved, without a dialog to close
 */
export default function SaveStatus() {
    const [message, setMessage] = useState('');

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const show = (text: string) => {
            clearTimeout(timer);
            setMessage(text);
            timer = setTimeout(() => setMessage(''), VISIBLE_MS);
        };
        AppMgr.getInstance().on(EventType.EVENT_SAVED, show);
        return () => {
            clearTimeout(timer);
            AppMgr.getInstance().eventOff(EventType.EVENT_SAVED, show);
        };
    }, []);

    return (
        <div
            role="status"
            className={
                message &&
                'pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-matisse-900 px-4 py-2 text-sm text-mountain-mist-50 shadow-md'
            }
        >
            {message}
        </div>
    );
}
