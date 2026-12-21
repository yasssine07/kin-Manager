import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const MAGIC=Buffer.from('KMENC1');
const IV_BYTES=12;
const TAG_BYTES=16;

function encryptionKey(value=process.env.MEDIA_ENCRYPTION_KEY):Buffer|undefined{
  if(!value)return undefined;
  if(!/^[a-f\d]{64}$/i.test(value))throw new Error('MEDIA_ENCRYPTION_KEY must be 64 hexadecimal characters (32 bytes)');
  return Buffer.from(value,'hex');
}

export function assertMediaEncryptionKey(value=process.env.MEDIA_ENCRYPTION_KEY):void{
  if(!encryptionKey(value))throw new Error('MEDIA_ENCRYPTION_KEY must be configured for production');
}

export function isEncryptedMedia(data:Buffer):boolean{return data.length>=MAGIC.length&&data.subarray(0,MAGIC.length).equals(MAGIC);}

/** AES-256-GCM envelope: marker, 12-byte IV, 16-byte auth tag, ciphertext. */
export function encryptMedia(data:Buffer,keyValue=process.env.MEDIA_ENCRYPTION_KEY):Buffer{
  const key=encryptionKey(keyValue);if(!key)return data;
  const iv=randomBytes(IV_BYTES),cipher=createCipheriv('aes-256-gcm',key,iv);
  const ciphertext=Buffer.concat([cipher.update(data),cipher.final()]);
  return Buffer.concat([MAGIC,iv,cipher.getAuthTag(),ciphertext]);
}

/** Legacy plaintext files remain readable for an explicit migration period. */
export function decryptMedia(data:Buffer,keyValue=process.env.MEDIA_ENCRYPTION_KEY):Buffer{
  if(!isEncryptedMedia(data))return data;
  const key=encryptionKey(keyValue);if(!key)throw new Error('MEDIA_ENCRYPTION_KEY is required to read encrypted media');
  if(data.length<MAGIC.length+IV_BYTES+TAG_BYTES)throw new Error('Encrypted media is truncated');
  const iv=data.subarray(MAGIC.length,MAGIC.length+IV_BYTES),tag=data.subarray(MAGIC.length+IV_BYTES,MAGIC.length+IV_BYTES+TAG_BYTES),ciphertext=data.subarray(MAGIC.length+IV_BYTES+TAG_BYTES);
  const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext),decipher.final()]);
}
