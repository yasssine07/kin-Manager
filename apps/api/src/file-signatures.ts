export type UploadMimeType =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'video/mp4'
  | 'video/webm'
  | 'video/quicktime';

/** Check the container signature so a client supplied Content-Type is not trusted. */
export function matchesFileSignature(mimeType: string, data: Buffer): boolean {
  if (!Buffer.isBuffer(data) || data.length < 4) return false;
  const ascii = (start: number, end: number) => data.toString('ascii', start, end);
  switch (mimeType as UploadMimeType) {
    case 'application/pdf': return ascii(0, 5) === '%PDF-';
    case 'image/jpeg': return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
    case 'image/png': return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/webp': return data.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'video/mp4': return data.length >= 12 && ascii(4, 8) === 'ftyp' && !ascii(8, 12).startsWith('qt');
    case 'video/quicktime': return data.length >= 12 && ascii(4, 8) === 'ftyp' && ascii(8, 12).startsWith('qt');
    case 'video/webm': return data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    default: return false;
  }
}

export function assertFileSignature(mimeType: string, data: Buffer): void {
  if (!matchesFileSignature(mimeType, data)) throw new Error('File contents do not match the declared media type');
}
