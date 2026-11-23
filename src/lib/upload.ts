import { randomUUID } from 'crypto';
import { db } from './db';

const MAX_FILES = 10;

/** Загружает все файлы из поля в Supabase Storage и возвращает публичные URL. */
export async function uploadPhotos(fd: FormData, field = 'photos'): Promise<string[]> {
  const files = fd.getAll(field).filter((f): f is File => f instanceof File && f.size > 0);
  const urls: string[] = [];
  const day = new Date().toISOString().slice(0, 10);
  for (const file of files.slice(0, MAX_FILES)) {
    if (!file.type.startsWith('image/')) continue;
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `${day}/${randomUUID()}.${ext}`;
    const { error } = await db()
      .storage.from('photos')
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type });
    if (error) throw new Error('Не удалось загрузить фото: ' + error.message);
    urls.push(db().storage.from('photos').getPublicUrl(path).data.publicUrl);
  }
  return urls;
}
