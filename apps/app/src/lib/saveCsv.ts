/** Native: write the CSV to the cache directory and open the share sheet (save, print, send). */
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function saveCsv(filename: string, content: string): Promise<void> {
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: filename });
  }
}
