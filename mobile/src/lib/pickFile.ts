import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

/** What the backend takes. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const JPEG = 'image/jpeg';
const PDF = 'application/pdf';
/** Also turns the photos of an iPhone into JPEG, which the backend can read. */
const PHOTO: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };

export const FILE_SOURCES = ['camera', 'photos', 'pdf'] as const;
export type FileSource = (typeof FILE_SOURCES)[number];

/** A copy that the phone made for this app. */
export type PickedFile = { uri: string; type: string };

/** Thrown when the patient does not let the app use the camera. */
export class CameraRefusedError extends Error {}
export class FileTooLargeError extends Error {}

/** Null when the patient changes their mind. */
export async function pickFile(source: FileSource): Promise<PickedFile | null> {
  const picked = source === 'pdf' ? await pickPdf() : await pickPhoto(source);
  if (picked && new File(picked.uri).size > MAX_FILE_BYTES) {
    removePicked(picked);
    throw new FileTooLargeError();
  }
  return picked;
}

async function pickPhoto(source: 'camera' | 'photos'): Promise<PickedFile | null> {
  if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new CameraRefusedError();
  }
  const { assets } =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(PHOTO)
      : await ImagePicker.launchImageLibraryAsync(PHOTO);
  const photo = assets?.[0];
  return photo ? { uri: photo.uri, type: photo.mimeType ?? JPEG } : null;
}

async function pickPdf(): Promise<PickedFile | null> {
  const { assets } = await DocumentPicker.getDocumentAsync({ type: PDF });
  return assets?.[0] ? { uri: assets[0].uri, type: PDF } : null;
}

/** Adds a file to a form. Its own name can say something private, so it is not sent. */
export function appendFile(form: FormData, field: string, { uri, type }: PickedFile): void {
  const name = `${field}.${type === PDF ? 'pdf' : type === 'image/png' ? 'png' : 'jpg'}`;
  // Expo's `fetch` does not take React Native's `{ uri, type, name }`: it asks for the bytes.
  const bytes = () => new File(uri).bytes();
  form.append(field, { name, type, bytes } as unknown as Blob);
}

/** Once it has been sent, or is no longer needed, no copy stays on the phone. */
export function removePicked(file: PickedFile | null | undefined): void {
  try {
    if (file) new File(file.uri).delete();
  } catch {
    // The copies that are left are removed when the app starts.
  }
}

/** Where the phone's pickers keep their copies. */
export function removeAllPicked(): void {
  for (const name of ['ImagePicker', 'DocumentPicker']) {
    try {
      const folder = new Directory(Paths.cache, name);
      if (folder.exists) folder.delete();
    } catch {
      // The next time will work, or the phone empties the folder itself.
    }
  }
}
