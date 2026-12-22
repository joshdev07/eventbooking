/**
 * Native CSV export.
 * - save on Android: write the file into a folder on the phone. The first time (or after "Change
 *   folder") Android's folder picker opens at Downloads; the chosen folder is remembered.
 * - share, and save on iOS: open the share sheet (iOS offers "Save to Files" there).
 */
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getPref, setPref } from './prefs';

export type CsvMode = 'save' | 'share';
export type CsvResult = { status: 'saved'; folder?: string } | { status: 'shared' } | { status: 'cancelled' };

/** Whether a separate "share" action makes sense on this device. */
export function canShareCsv(): boolean {
  return true;
}

/** Android only: a "save" goes into a folder the user picked, so they can change it. */
export const CSV_FOLDER_CHOICE = Platform.OS === 'android';

const FOLDER_KEY = 'csvFolder';
const DOWNLOADS = 'content://com.android.externalstorage.documents/document/primary%3ADownload';

export async function saveCsv(
  filename: string,
  content: string,
  mode: CsvMode = 'save',
  opts: { pickFolder?: boolean } = {},
): Promise<CsvResult> {
  if (mode === 'save' && Platform.OS === 'android') return saveToFolder(filename, content, !!opts.pickFolder);

  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create();
  file.write(content);
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing_unavailable');
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: filename });
  return { status: 'shared' };
}

async function saveToFolder(filename: string, content: string, pickFolder: boolean): Promise<CsvResult> {
  const saved = await getPref(FOLDER_KEY).catch(() => null);
  if (saved && !pickFolder) {
    try {
      return write(new Directory(saved), filename, content);
    } catch {
      // Folder deleted or access taken back: ask again below.
      await setPref(FOLDER_KEY, null).catch(() => undefined);
    }
  }
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync(saved ?? DOWNLOADS);
  } catch (e) {
    if (e instanceof Error && /cancel/i.test(e.message)) return { status: 'cancelled' };
    throw e;
  }
  const result = write(dir, filename, content);
  await setPref(FOLDER_KEY, dir.uri).catch(() => undefined);
  return result;
}

function write(dir: Directory, filename: string, content: string): CsvResult {
  const file = dir.createFile(filename, 'text/csv');
  file.write(content);
  return { status: 'saved', folder: folderName(dir) };
}

/** "primary:Download" / "…/Download" -> "Download". */
function folderName(dir: Directory): string | undefined {
  let name: string;
  try {
    name = dir.name;
  } catch {
    name = decodeURIComponent(dir.uri);
  }
  return decodeURIComponent(name).split(/[:/]/).filter(Boolean).pop();
}
