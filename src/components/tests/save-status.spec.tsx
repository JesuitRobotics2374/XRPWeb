import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppMgr, { EventType } from '@/managers/appmgr';
import SaveStatus from '@/components/save-status';

describe('SaveStatus', () => {
    afterEach(() => vi.useRealTimers());

    it('shows where a file was saved, then goes away', () => {
        vi.useFakeTimers();
        render(<SaveStatus />);
        act(() => AppMgr.getInstance().emit(EventType.EVENT_SAVED, 'Saved to XRP-1234'));
        expect(screen.getByRole('status')).toHaveTextContent('Saved to XRP-1234');
        act(() => vi.advanceTimersByTime(5000));
        expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });
});
