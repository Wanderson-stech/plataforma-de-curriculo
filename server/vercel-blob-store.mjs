import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { SnapshotConflict } from './snapshot-db.mjs';

export function createVercelBlobStore(pathname = 'radar/database.sqlite') {
  const access = 'private';

  async function read() {
    const result = await get(pathname, { access, useCache: false });
    if (!result) return null;
    if (result.statusCode !== 200 || !result.stream || !result.blob.etag) {
      throw new Error('O armazenamento do Radar retornou uma resposta inesperada.');
    }
    return {
      bytes: new Uint8Array(await new Response(result.stream).arrayBuffer()),
      etag: result.blob.etag
    };
  }

  return {
    read,
    async write(bytes, etag) {
      try {
        await put(pathname, bytes, {
          access,
          addRandomSuffix: false,
          allowOverwrite: etag !== null,
          ...(etag !== null ? { ifMatch: etag } : {}),
          contentType: 'application/vnd.sqlite3',
          cacheControlMaxAge: 60
        });
      } catch (error) {
        if (error instanceof BlobPreconditionFailedError || (etag === null && await read())) {
          throw new SnapshotConflict('Outra operação já atualizou o banco.');
        }
        throw error;
      }
    }
  };
}
