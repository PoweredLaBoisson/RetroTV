import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { MediaError } from './media.js';

const CRLF = Buffer.from('\r\n');
const MAX_HEADER = 128 * 1024;
const MAX_FIELD = 1_000_000;

function boundaryOf(req) {
  const type = String(req.headers['content-type'] || '');
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(type);
  if (!match) throw new MediaError(400, 'Requête multipart invalide (boundary absent).');
  return Buffer.from(`--${(match[1] || match[2]).trim()}`);
}

function disposition(headers) {
  const match = /content-disposition:([^\r\n]+)/i.exec(headers);
  return match ? match[1] : '';
}

function dispositionValue(text, key) {
  const quoted = new RegExp(`${key}="([^"]*)"`, 'i').exec(text);
  if (quoted) return quoted[1];
  const star = new RegExp(`${key}\\*=UTF-8''([^;\\r\\n]+)`, 'i').exec(text);
  if (star) {
    try { return decodeURIComponent(star[1]); } catch { return star[1]; }
  }
  return null;
}

function tempFile() {
  return path.join(os.tmpdir(), `retrotv-upload-${crypto.randomBytes(8).toString('hex')}.part`);
}

/**
 * Parseur multipart minimal, sans dépendance. Le fichier est écrit au fil de
 * l'eau dans un fichier temporaire : les gros MP4 ne passent pas en mémoire.
 */
export async function readMultipart(req, { maxBytes = 4 * 1024 * 1024 * 1024 } = {}) {
  const boundary = boundaryOf(req);
  const delimiter = Buffer.concat([CRLF, boundary]);
  const keep = delimiter.length + 2;

  const fields = {};
  let file = null;
  let current = null;
  let buffer = Buffer.alloc(0);
  let state = 'preamble';
  let total = 0;
  let done = false;

  const cleanupCurrent = async () => {
    if (!current) return;
    if (current.handle) await current.handle.close().catch(() => {});
    if (current.temp) await fs.promises.unlink(current.temp).catch(() => {});
    current = null;
  };

  const beginPart = async (headerText) => {
    const disp = disposition(headerText);
    const name = dispositionValue(disp, 'name') || '';
    const filename = dispositionValue(disp, 'filename');
    const typeMatch = /content-type:\s*([^\r\n;]+)/i.exec(headerText);
    const type = typeMatch ? typeMatch[1].trim() : 'application/octet-stream';

    if (filename !== null) {
      const temp = tempFile();
      const handle = await fs.promises.open(temp, 'w');
      current = { name, filename, type, temp, handle, size: 0 };
    } else {
      current = { name, chunks: [], size: 0 };
    }
  };

  const writePart = async (chunk) => {
    if (!current || chunk.length === 0) return;
    if (current.handle) {
      await current.handle.write(chunk);
      current.size += chunk.length;
      return;
    }
    current.size += chunk.length;
    if (current.size > MAX_FIELD) throw new MediaError(413, 'Champ de formulaire trop volumineux.');
    current.chunks.push(Buffer.from(chunk));
  };

  const endPart = async () => {
    if (!current) return;
    if (current.handle) {
      await current.handle.close();
      const finished = {
        path: current.temp,
        name: current.filename || 'fichier',
        type: current.type,
        size: current.size
      };
      if (file) {
        await fs.promises.unlink(file.path).catch(() => {});
      }
      file = finished;
    } else if (current.name) {
      fields[current.name] = Buffer.concat(current.chunks).toString('utf8');
    }
    current = null;
  };

  try {
    for await (const chunk of req) {
      total += chunk.length;
      if (total > maxBytes) throw new MediaError(413, 'Fichier trop volumineux.');
      buffer = Buffer.concat([buffer, chunk]);

      while (!done) {
        if (state === 'preamble') {
          const index = buffer.indexOf(boundary);
          if (index < 0) {
            if (buffer.length > boundary.length) buffer = buffer.subarray(buffer.length - boundary.length);
            break;
          }
          buffer = buffer.subarray(index + boundary.length);
          if (buffer.length < 2) break;
          if (buffer[0] === 45 && buffer[1] === 45) {
            done = true;
            buffer = Buffer.alloc(0);
            break;
          }
          if (buffer[0] !== 13 || buffer[1] !== 10) throw new MediaError(400, 'Multipart invalide.');
          buffer = buffer.subarray(2);
          state = 'headers';
          continue;
        }

        if (state === 'headers') {
          const index = buffer.indexOf('\r\n\r\n');
          if (index < 0) {
            if (buffer.length > MAX_HEADER) throw new MediaError(413, 'En-têtes multipart trop grands.');
            break;
          }
          const headerText = buffer.subarray(0, index).toString('utf8');
          buffer = buffer.subarray(index + 4);
          await beginPart(headerText);
          state = current.handle ? 'file' : 'field';
          continue;
        }

        if (state === 'file' || state === 'field') {
          const index = buffer.indexOf(delimiter);
          if (index >= 0) {
            await writePart(buffer.subarray(0, index));
            buffer = buffer.subarray(index + delimiter.length);
            await endPart();
            state = 'next';
            continue;
          }
          if (buffer.length > keep) {
            await writePart(buffer.subarray(0, buffer.length - keep));
            buffer = buffer.subarray(buffer.length - keep);
          }
          break;
        }

        if (state === 'next') {
          if (buffer.length < 2) break;
          if (buffer[0] === 45 && buffer[1] === 45) {
            done = true;
            buffer = Buffer.alloc(0);
            break;
          }
          if (buffer[0] !== 13 || buffer[1] !== 10) throw new MediaError(400, 'Multipart invalide.');
          buffer = buffer.subarray(2);
          state = 'headers';
          continue;
        }
      }

      if (done) break;
    }

    if (current) throw new MediaError(400, 'Téléversement incomplet.');
    if (!file) throw new MediaError(400, 'Aucun fichier reçu.');
    return { fields, file };
  } catch (err) {
    if (file) await fs.promises.unlink(file.path).catch(() => {});
    file = null;
    throw err;
  } finally {
    await cleanupCurrent();
  }
}
