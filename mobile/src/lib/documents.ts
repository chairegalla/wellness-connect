import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { z } from 'zod';
import { apiDownload } from './api';
import { readSecure, writeSecure } from './secureStorage';

const PDF = 'application/pdf';
/** Android's FLAG_GRANT_READ_URI_PERMISSION: the viewer may read this one file. */
const MAY_READ = 1;
const WARNING_KEY = 'share-warning';

/** One PDF of the active profile. */
export type Document = {
  path: string;
  profileId: string;
  /** Without anything about its content, because other apps show the name. */
  fileName: string;
};

const folder = () => new Directory(Paths.cache, 'documents');

/**
 * Another app can only open a saved file, so there is one copy at a time. It is removed before the
 * next one, when the app starts or locks, and on sign-out.
 */
export function removeDocuments(): void {
  try {
    if (folder().exists) folder().delete();
  } catch {
    // The next time will work, or the phone empties the folder itself.
  }
}

async function save({ path, profileId, fileName }: Document): Promise<File> {
  const bytes = await apiDownload(path, { profileId });
  removeDocuments();
  folder().create({ intermediates: true });
  const file = new File(folder(), fileName);
  file.create();
  await file.write(bytes);
  return file;
}

/** Thrown when no app on the phone can show a PDF. */
export class NoViewerError extends Error {}

/** An iPhone shows a PDF in the share sheet, so opening one needs the same warning as sharing it. */
export const opensInShareSheet = () => Platform.OS !== 'android';

/** Shows it in the phone's own PDF viewer. */
export async function openDocument(document: Document): Promise<void> {
  const file = await save(document);
  if (opensInShareSheet()) return Sharing.shareAsync(file.uri, { mimeType: PDF });
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: file.contentUri,
      flags: MAY_READ,
      type: PDF,
    });
  } catch {
    throw new NoViewerError();
  }
}

export async function shareDocument(document: Document): Promise<void> {
  const file = await save(document);
  await Sharing.shareAsync(file.uri, { mimeType: PDF });
}

const warningSchema = z.object({ isHidden: z.boolean() });

/** Whether the patient has asked not to be warned again before sharing. */
export async function isShareWarningHidden(): Promise<boolean> {
  return (await readSecure(WARNING_KEY, warningSchema).catch(() => null))?.isHidden ?? false;
}

export async function hideShareWarning(): Promise<void> {
  await writeSecure(WARNING_KEY, { isHidden: true }).catch(() => undefined);
}
