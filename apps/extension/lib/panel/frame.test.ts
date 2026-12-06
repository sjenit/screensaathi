import { fitWidth, stripDataUrl } from './frame';

describe('frame helpers', () => {
  it('strips the data URL prefix', () => {
    expect(stripDataUrl('data:image/jpeg;base64,QUJD')).toBe('QUJD');
    expect(stripDataUrl('QUJD')).toBe('QUJD');
  });

  it('scales to at most 1280 px wide, keeping aspect ratio', () => {
    expect(fitWidth(2880, 1800)).toEqual({ width: 1280, height: 800 });
    expect(fitWidth(1024, 700)).toEqual({ width: 1024, height: 700 });
  });
});
