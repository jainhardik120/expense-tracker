import { createHash } from 'node:crypto';

const UUID_PARTS = /^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/;

export const idFromContent = (parts: string[]) =>
  createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex')
    .replace(UUID_PARTS, '$1-$2-8$3-8$4-$5');
