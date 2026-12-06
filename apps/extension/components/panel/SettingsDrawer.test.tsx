import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsDrawer } from './SettingsDrawer';

const settings = { agentUrl: 'ws://localhost:8080', product: 'ERPNext', accessKey: '', allowedSites: ['http://localhost:8090'] };

describe('SettingsDrawer', () => {
  it('edits the allowed sites as a comma or newline separated list', async () => {
    const onSave = vi.fn(async () => {});
    const onClose = vi.fn();
    render(<SettingsDrawer settings={settings} onSave={onSave} onClose={onClose} />);
    const field = screen.getByLabelText('Works on these sites');
    expect(field).toHaveValue('http://localhost:8090');
    fireEvent.change(field, { target: { value: 'http://localhost:8090\nhttps://shop.example, https://b.example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith({
      ...settings, allowedSites: ['http://localhost:8090', 'https://shop.example', 'https://b.example'],
    });
  });

  it('rejects entries that are not http(s) sites', () => {
    const onSave = vi.fn(async () => {});
    render(<SettingsDrawer settings={settings} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Works on these sites'), { target: { value: 'localhost:8090' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('localhost:8090');
    expect(onSave).not.toHaveBeenCalled();
  });
});
