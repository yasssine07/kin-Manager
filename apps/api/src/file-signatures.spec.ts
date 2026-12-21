import { matchesFileSignature } from './file-signatures';

describe('upload file signature checks', () => {
  it('recognizes allowed image, document and video container headers', () => {
    expect(matchesFileSignature('application/pdf', Buffer.from('%PDF-1.7'))).toBe(true);
    expect(matchesFileSignature('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(matchesFileSignature('image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
    expect(matchesFileSignature('image/webp', Buffer.from('RIFFxxxxWEBP', 'ascii'))).toBe(true);
    expect(matchesFileSignature('video/mp4', Buffer.from('0000ftypisom', 'ascii'))).toBe(true);
    expect(matchesFileSignature('video/quicktime', Buffer.from('0000ftypqt  ', 'ascii'))).toBe(true);
    expect(matchesFileSignature('video/webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))).toBe(true);
  });

  it('rejects mismatched, unknown and undersized content', () => {
    expect(matchesFileSignature('image/png', Buffer.from('<script>alert(1)</script>'))).toBe(false);
    expect(matchesFileSignature('image/jpeg', Buffer.from([0xff, 0xd8]))).toBe(false);
    expect(matchesFileSignature('application/javascript', Buffer.from('data'))).toBe(false);
  });
});
