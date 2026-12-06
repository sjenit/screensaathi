import { fireEvent, render, screen } from '@testing-library/react';
import { IdleView, isProductTab } from './IdleView';

const tab = { tabId: 1, windowId: 1, url: 'http://localhost:8090/settings', title: 'Customer · ERPNext' };

describe('IdleView', () => {
  it('detects the product from the tab title', () => {
    expect(isProductTab(tab, 'ERPNext')).toBe(true);
    expect(isProductTab({ ...tab, title: 'Gmail' }, 'ERPNext')).toBe(false);
    expect(isProductTab(null, 'ERPNext')).toBe(false);
    // ERPNext titles name the record, not the product: the site decides.
    const record = { ...tab, title: 'Sharma Electricals - Sharma Electricals' };
    expect(isProductTab(record, 'ERPNext')).toBe(false);
    expect(isProductTab(record, 'ERPNext', ['http://localhost:8090'])).toBe(true);
    expect(isProductTab({ ...record, url: 'https://mail.example/' }, 'ERPNext', ['http://localhost:8090'])).toBe(false);
  });

  it('offers the call button with the product name and languages', () => {
    const onCall = vi.fn();
    render(<IdleView product="ERPNext" tab={tab} ready needsMicPermission={false} onCall={onCall} onOpenPermission={vi.fn()} />);
    expect(screen.getByText('ERPNext detected on this tab')).toBeInTheDocument();
    expect(screen.getByText('Speaks Hindi, Gujarati, Hinglish, English')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Call ERPNext support' }));
    expect(onCall).toHaveBeenCalled();
  });

  it('explains the one-time microphone step and shows errors inline', () => {
    const onOpen = vi.fn();
    render(<IdleView product="ERPNext" tab={tab} ready needsMicPermission error="Agent offline" onCall={vi.fn()} onOpenPermission={onOpen} />);
    expect(screen.getByRole('status')).toHaveTextContent('Allow the microphone');
    expect(screen.getByRole('alert')).toHaveTextContent('Agent offline');
    fireEvent.click(screen.getByRole('button', { name: 'Open it again' }));
    expect(onOpen).toHaveBeenCalled();
  });
});
