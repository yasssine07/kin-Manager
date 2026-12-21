import { assertMediaEncryptionKey, decryptMedia, encryptMedia, isEncryptedMedia } from './media-encryption';

describe('medical media at-rest encryption', () => {
  const key='0123456789abcdef'.repeat(4);

  it('encrypts and decrypts media with authenticated AES-256-GCM', () => {
    const original=Buffer.from('patient media fixture'),encrypted=encryptMedia(original,key);
    expect(isEncryptedMedia(encrypted)).toBe(true);
    expect(encrypted.toString('hex')).not.toContain(original.toString('hex'));
    expect(decryptMedia(encrypted,key)).toEqual(original);
  });

  it('rejects a changed encryption key or modified ciphertext', () => {
    const encrypted=encryptMedia(Buffer.from('clinical media'),key);
    expect(()=>decryptMedia(encrypted,'fedcba9876543210'.repeat(4))).toThrow();
    encrypted[encrypted.length-1]^=1;
    expect(()=>decryptMedia(encrypted,key)).toThrow();
  });

  it('keeps legacy plaintext readable until the explicit migration runs and validates key format', () => {
    const legacy=Buffer.from('legacy upload');
    expect(isEncryptedMedia(legacy)).toBe(false);
    expect(decryptMedia(legacy)).toEqual(legacy);
    expect(()=>assertMediaEncryptionKey('too-short')).toThrow();
    expect(()=>assertMediaEncryptionKey(undefined)).toThrow();
  });
});
