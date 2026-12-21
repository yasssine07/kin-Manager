import { Injectable } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Medical media is encrypted before it leaves the API and is never written to local disk in production. */
@Injectable()
export class MediaStorageService {
  private readonly endpoint = process.env.S3_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3 || undefined;
  private readonly region = process.env.S3_REGION || process.env.AWS_REGION || 'auto';
  private readonly bucket = process.env.S3_BUCKET || (process.env.AWS_ENDPOINT_URL_S3 ? 'uploads' : undefined);
  private readonly accessKeyId = process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
  private readonly secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
  private readonly neonStorage = !!process.env.AWS_ENDPOINT_URL_S3 && !process.env.S3_ENDPOINT;
  private readonly client = this.bucket ? new S3Client({
    region: this.region,
    endpoint: this.endpoint,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true' || this.neonStorage,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: this.accessKeyId && this.secretAccessKey ? {
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
    } : undefined,
  }) : undefined;

  static assertProductionConfiguration(): void {
    const bucket = process.env.S3_BUCKET || (process.env.AWS_ENDPOINT_URL_S3 ? 'uploads' : undefined);
    const region = process.env.S3_REGION || process.env.AWS_REGION;
    const accessKeyId = process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
    if (!bucket || !region) throw new Error('Configure a private object-storage bucket and region in production');
    if (!!accessKeyId !== !!secretAccessKey) throw new Error('Configure both object-storage access keys, or neither to use the provider role');
  }

  async put(key: string, encrypted: Buffer): Promise<void> {
    if (this.client && this.bucket) {
      await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: encrypted, ...(!this.neonStorage ? { ServerSideEncryption: 'AES256' as const } : {}), ContentType: 'application/octet-stream' }));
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
