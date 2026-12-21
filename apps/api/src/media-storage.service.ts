import { Injectable } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Medical media is encrypted before it leaves the API and is never written to local disk in production. */
@Injectable()
export class MediaStorageService {
  private readonly bucket = process.env.S3_BUCKET;
  private readonly client = this.bucket ? new S3Client({
    region: process.env.S3_REGION || 'auto',
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    credentials: process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY ? {
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    } : undefined,
  }) : undefined;

  static assertProductionConfiguration(): void {
    if (!process.env.S3_BUCKET || !process.env.S3_REGION) throw new Error('S3_BUCKET and S3_REGION must be configured in production');
    if (!!process.env.S3_ACCESS_KEY_ID !== !!process.env.S3_SECRET_ACCESS_KEY) throw new Error('Configure both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither to use the provider role');
  }

  async put(key: string, encrypted: Buffer): Promise<void> {
    if (this.client && this.bucket) {
      await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: encrypted, ServerSideEncryption: 'AES256', ContentType: 'application/octet-stream' }));
      return;
    }
    if (process.env.NODE_ENV === 'production') throw new Error('Private object storage is required in production');
    const { promises: fs } = await import('fs');
    const path = await import('path');
    const location = path.join(process.cwd(), 'uploads', ...key.split('/'));
    await fs.mkdir(path.dirname(location), { recursive: true });
    await fs.writeFile(location, encrypted, { flag: 'wx' });
  }

  async get(key: string): Promise<Buffer> {
    if (this.client && this.bucket) {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      if (!result.Body) throw new Error('Object storage returned an empty object');
      return Buffer.from(await result.Body.transformToByteArray());
    }
    if (process.env.NODE_ENV === 'production') throw new Error('Private object storage is required in production');
    const { promises: fs } = await import('fs');
    const path = await import('path');
    return fs.readFile(path.join(process.cwd(), 'uploads', ...key.split('/')));
  }

  async delete(key: string): Promise<void> {
    if (this.client && this.bucket) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
      return;
    }
    if (process.env.NODE_ENV === 'production') throw new Error('Private object storage is required in production');
    const { promises: fs } = await import('fs');
    const path = await import('path');
    await fs.rm(path.join(process.cwd(), 'uploads', ...key.split('/')), { force: true });
  }
}
