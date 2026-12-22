/**
 * Web CSV export.
 * - save: a normal file download.
 * - share: the system share sheet (phones and tablets); a download where the browser cannot share files.
 */
export type CsvMode = 'save' | 'share';
export type CsvResult = { status: 'saved'; folder?: string } | { status: 'shared' } | { status: 'cancelled' };

/** Folders are the browser's business on the web. */
export const CSV_FOLDER_CHOICE = false;

/** Whether this browser can hand a CSV file to the share sheet (most phone browsers; few computers). */
export function canShareCsv(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [new File(['x'], 'x.csv', { type: 'text/csv' })] });
  } catch {
    return false;
  }
}

export async function saveCsv(filename: string, content: string, mode: CsvMode = 'save', _opts: { pickFolder?: boolean } = {}): Promise<CsvResult> {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  if (mode === 'share') {
    const shared = await shareFile(filename, blob);
    if (shared) return shared;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { status: 'saved' };
}

/** null: the browser cannot share it, so download instead. */
async function shareFile(filename: string, blob: Blob): Promise<CsvResult | null> {
  if (!canShareCsv()) return null;
  try {
    await navigator.share({ files: [new File([blob], filename, { type: 'text/csv' })], title: filename });
    return { status: 'shared' };
  } catch (e) {
    // Closed by the user: done. Anything else (e.g. the browser wants a fresh tap): download instead.
    return e instanceof DOMException && e.name === 'AbortError' ? { status: 'cancelled' } : null;
  }
}
