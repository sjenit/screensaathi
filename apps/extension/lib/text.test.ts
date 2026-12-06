import { plainSnippet } from './text';

describe('plainSnippet', () => {
  it('strips markdown emphasis, bullets, headings and links', () => {
    expect(plainSnippet('## Steps\n- Click **Reports** in the [left menu](/help).\n- Open `More`'))
      .toBe('Steps Click Reports in the left menu. Open More');
  });

  it('truncates long snippets', () => {
    expect(plainSnippet('a'.repeat(300), 10)).toBe(`${'a'.repeat(9)}…`);
  });
});
