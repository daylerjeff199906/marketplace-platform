import { Global, Inject, Injectable, Module, type OnModuleInit } from '@nestjs/common';
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import { APP_CONFIG, LOGGER, type AppConfig } from '../../config/app-config.js';
import type { Logger } from '@marketplace/core';

export interface StoredObject {
  body: Readable;
  contentType: string;
  contentLength: number | undefined;
}

/** Almacenamiento de objetos S3-compatible (MinIO en desarrollo, S3 real en producción). */
@Injectable()
export class ObjectStorage implements OnModuleInit {
  private readonly client: S3Client;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.client = new S3Client({
      region: config.S3_REGION,
      ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT } : {}),
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY },
      // Timeouts explícitos: una red lenta no debe colgar peticiones HTTP (AGENTS.md: timeouts y reintentos).
      maxAttempts: 3,
      requestHandler: { requestTimeout: 10_000, connectionTimeout: 3_000 },
    });
  }

  async onModuleInit(): Promise<void> {
    const auto = this.config.S3_AUTO_CREATE_BUCKET ?? this.config.NODE_ENV !== 'production';
    try {
      await this.ensureBucket(auto);
    } catch (error) {
      // No tumba la API: las imágenes fallarán con un error claro y /health/ready lo reportará.
      this.logger.error({ err: String(error) }, 'almacenamiento S3 no disponible al iniciar');
    }
  }

  private async ensureBucket(createIfMissing: boolean): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.config.S3_BUCKET }));
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata
        ?.httpStatusCode;
      if (status === 404 && createIfMissing) {
        await this.client.send(new CreateBucketCommand({ Bucket: this.config.S3_BUCKET }));
        return;
      }
      throw error;
    }
  }

  /** Para /health/ready. */
  async ping(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.config.S3_BUCKET }));
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async get(key: string): Promise<StoredObject> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key }),
    );
    return {
      body: res.Body as Readable,
      contentType: res.ContentType ?? 'application/octet-stream',
      contentLength: res.ContentLength,
    };
  }
}

@Global()
@Module({ providers: [ObjectStorage], exports: [ObjectStorage] })
export class StorageModule {}
