import { IdStamper, extractPageMap } from './extract';
import { fakeLayout } from '@/tests/fakeLayout';
import { accessibleName } from './accessibleName';

function render(html: string, title = 'Customer · ERPNext') {
  document.title = title;
  document.body.innerHTML = html;
}

function extract() {
  return extractPageMap(document, { stamper: new IdStamper(document), layout: fakeLayout, now: () => 42 });
}

describe('extractPageMap', () => {
  it('reports visible toasts and alerts as notices, deduplicated', () => {
    render(`
      <h1>Settings</h1>
      <div role="status">Settings saved</div>
      <div role="alert">GSTIN state code does not match the selected State</div>
      <p aria-live="polite">Settings saved</p>
      <div role="status" hidden>Old toast</div>`);
    expect(extract().notices).toEqual([
      'Settings saved',
      'GSTIN state code does not match the selected State',
    ]);
  });

  it('omits notices when none are visible', () => {
    render('<h1>Settings</h1>');
    expect(extract().notices).toBeUndefined();
  });

  it('builds the settings form map with labels, values, options and sections', () => {
    render(`
      <nav aria-label="Main"><a href="/reports?x=1">Reports</a></nav>
      <main>
        <h1>Settings</h1>
        <section><h2>Business profile</h2>
          <label for="legal">Legal business name</label><input id="legal" value="Shah Traders" required>
          <label>GSTIN <input name="gstin" placeholder="15 characters"></label>
          <label for="state">State</label>
          <select id="state"><option value="GJ" selected>Gujarat</option><option value="MH">Maharashtra</option></select>
          <label for="addr">Business address</label><textarea id="addr">CG Road</textarea>
          <button type="submit">Save changes</button>
        </section>
      </main>`);
    const map = extract();
    expect(map.title).toBe('Customer · ERPNext');
    expect(map.headings).toEqual(['Settings', 'Business profile']);
    expect(map.capturedAt).toBe(42);
    expect(map.elements.map((e) => [e.role, e.label])).toEqual([
      ['link', 'Reports'],
      ['textbox', 'Legal business name'],
      ['textbox', 'GSTIN'],
      ['select', 'State'],
      ['textarea', 'Business address'],
      ['button', 'Save changes'],
    ]);
    expect(map.elements[0]).toMatchObject({ href: '/reports?x=1', section: 'Main', tag: 'a' });
    expect(map.elements[1]).toMatchObject({ value: 'Shah Traders', required: true, type: 'text', section: 'Business profile' });
    expect(map.elements[2]).toMatchObject({ value: '', placeholder: '15 characters' });
    expect(map.elements[3]).toMatchObject({ value: 'Gujarat', options: ['Gujarat', 'Maharashtra'] });
    expect(map.elements[4]).toMatchObject({ value: 'CG Road' });
  });

  it('stamps data-ss-id once and keeps ids stable across extractions', () => {
    render('<button>One</button><button>Two</button>');
    const stamper = new IdStamper(document);
    const first = extractPageMap(document, { stamper, layout: fakeLayout });
    document.body.insertAdjacentHTML('afterbegin', '<button>Zero</button>');
    const second = extractPageMap(document, { stamper, layout: fakeLayout });
    expect(first.elements.map((e) => e.id)).toEqual(['ss-1', 'ss-2']);
    expect(second.elements.map((e) => [e.label, e.id])).toEqual([['Zero', 'ss-3'], ['One', 'ss-1'], ['Two', 'ss-2']]);
    expect(document.querySelector('button')?.getAttribute('data-ss-id')).toBe('ss-3');
  });

  it('continues numbering after stamps left by an earlier injection', () => {
    render('<button data-ss-id="ss-7">Old</button><button>New</button>');
    expect(extract().elements.map((e) => e.id)).toEqual(['ss-7', 'ss-8']);
  });

  it('never sends password values', () => {
    render('<label>Password <input type="password" value="secret123"></label>');
    const el = extract().elements[0]!;
    expect(el).toMatchObject({ label: 'Password', type: 'password' });
    expect(el).not.toHaveProperty('value');
    expect(JSON.stringify(extract())).not.toContain('secret123');
  });

  it('excludes hidden elements', () => {
    render(`
      <button hidden>Hidden attr</button>
      <div style="display:none"><button>In display none</button></div>
      <button style="visibility:hidden">Invisible</button>
      <div aria-hidden="true"><button>Aria hidden</button></div>
      <button data-test-nobox>Zero size</button>
      <input type="hidden" value="csrf">
      <div id="screensaathi-overlay-host"><button>Overlay</button></div>
      <button>Visible</button>`);
    expect(extract().elements.map((e) => e.label)).toEqual(['Visible']);
  });

  it('marks off-screen elements', () => {
    render('<button>Top</button><div data-test-offscreen><button>Bottom</button></div>');
    expect(extract().elements.map((e) => e.inViewport)).toEqual([true, false]);
  });

  it('maps aria roles, checkboxes and disabled state', () => {
    render(`
      <button aria-haspopup="menu" aria-expanded="true" aria-controls="m">More</button>
      <div role="menu" id="m">
        <div role="menuitem">Export CSV</div><div role="menuitem" aria-disabled="true">Print report</div>
      </div>
      <label><input type="checkbox" checked> Send SMS</label>
      <div role="switch" aria-checked="false" aria-label="Dark mode"></div>
      <button disabled>Save</button>`);
    const map = extract();
    expect(map.dialogs).toEqual(['More menu']);
    expect(map.elements.map((e) => [e.role, e.label])).toEqual([
      ['button', 'More'], ['menuitem', 'Export CSV'], ['menuitem', 'Print report'],
      ['checkbox', 'Send SMS'], ['checkbox', 'Dark mode'], ['button', 'Save'],
    ]);
    expect(map.elements[1]!.section).toBe('Menu');
    expect(map.elements[2]!.disabled).toBe(true);
    expect(map.elements[3]!.checked).toBe(true);
    expect(map.elements[4]!.checked).toBe(false);
    expect(map.elements[5]!.disabled).toBe(true);
  });

  it('names dialogs by aria-labelledby or heading', () => {
    render(`<div role="dialog" aria-labelledby="t"><h2 id="t">Delete invoice?</h2><button>Cancel</button></div>`);
    const map = extract();
    expect(map.dialogs).toEqual(['Delete invoice?']);
    expect(map.elements[0]!.section).toBe('Delete invoice?');
  });

  it('lists only the open modal\'s controls while it is open', () => {
    render(`
      <input aria-label="Customer Name" placeholder="filter">
      <button>Add Customer</button>
      <div class="modal" role="dialog" aria-modal="true" aria-label="New Customer">
        <label>Customer Name <input></label>
        <button>Save</button>
      </div>`);
    const map = extract();
    expect(map.elements.map((e) => [e.role, e.label, e.section])).toEqual([
      ['textbox', 'Customer Name', 'New Customer'],
      ['button', 'Save', 'New Customer'],
    ]);
  });

  it('lists the whole page again once the modal is closed', () => {
    render(`
      <button>Add Customer</button>
      <div role="dialog" aria-modal="true" hidden><button>Save</button></div>`);
    expect(extract().elements.map((e) => e.label)).toEqual(['Add Customer']);
  });

  it('caps the element count at 150', () => {
    render(Array.from({ length: 200 }, (_, i) => `<button>B${i}</button>`).join(''));
    expect(extract().elements).toHaveLength(150);
  });

  it('truncates long labels to 80 characters', () => {
    render(`<button>${'x'.repeat(200)}</button>`);
    expect(extract().elements[0]!.label).toHaveLength(80);
  });
});

describe('accessibleName', () => {
  const name = (html: string) => {
    document.body.innerHTML = html;
    return accessibleName(document.querySelector('[data-t]')!);
  };

  it('follows the precedence order', () => {
    expect(name('<span id="a">From labelledby</span><button data-t aria-labelledby="a" aria-label="x">t</button>')).toBe('From labelledby');
    expect(name('<button data-t aria-label="Close dialog">×</button>')).toBe('Close dialog');
    expect(name('<label for="q">Search invoices</label><input data-t id="q" placeholder="number">')).toBe('Search invoices');
    expect(name('<input data-t placeholder="Search invoices">')).toBe('Search invoices');
    expect(name('<a data-t href="/"><img alt="Home"></a>')).toBe('Home');
    expect(name('<input data-t type="submit" value="Save item">')).toBe('Save item');
    expect(name('<button data-t title="Settings"></button>')).toBe('Settings');
  });

  it('uses a label that sits next to the field in the same wrapper', () => {
    const field = (label: string, input: string) =>
      `<div class="control"><div><label>${label}</label></div><div><div>${input}</div></div></div>`;
    expect(name(field('Customer', '<input data-t role="combobox">'))).toBe('Customer');
    expect(name(field('Tax ID', '<input data-t>'))).toBe('Tax ID');
    expect(name(field('Series', '<select data-t><option>ACC</option></select>'))).toBe('Series');
    // aria-label and placeholder-free fields still prefer explicit names.
    expect(name(field('Customer', '<input data-t aria-label="Party">'))).toBe('Party');
  });

  it('never borrows the label of a neighbouring field', () => {
    expect(name('<div><label>First name</label><input><input data-t></div>')).toBe('');
    expect(name('<div><label for="other">Other</label><div><input data-t></div></div><input id="other">')).toBe('');
  });

  it('names icon-only buttons after their sprite icon, as a last resort', () => {
    expect(name('<button data-t><svg><use href="#icon-dot-horizontal"></use></svg></button>')).toBe('dot horizontal icon');
    expect(name('<button data-t title="More"><svg><use href="#icon-dots"></use></svg></button>')).toBe('More');
    expect(name('<button data-t><svg><use href="/sprite.svg#x"></use></svg></button>')).toBe('');
  });

  it('skips text hidden with CSS', () => {
    expect(name('<button data-t><span style="display:none">Saving...</span><span>Save</span></button>')).toBe('Save');
  });

  it('does not use select option text as a label', () => {
    expect(name('<label>Status <select data-t><option>All</option><option>Paid</option></select></label>')).toBe('Status');
  });

  it('handles Devanagari and Gujarati labels', () => {
    expect(name('<button data-t>बिल बनाएं</button>')).toBe('बिल बनाएं');
    expect(name('<button data-t aria-label="સાચવો">x</button>')).toBe('સાચવો');
  });
});
