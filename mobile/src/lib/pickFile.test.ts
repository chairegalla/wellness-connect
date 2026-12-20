import { convertFormDataAsync } from 'expo/src/winter/fetch/convertFormData';
import { files } from '@/testing/fakeFiles';
import { appendFile } from './pickFile';

jest.mock('expo-file-system', () => jest.requireActual('@/testing/fakeFiles'));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-document-picker', () => ({}));

// The app's `fetch` is the one of Expo, and it refuses files that it does not know how to read.
it('adds a file in a way that the phone can send', async () => {
  files.set('file:///cache/ImagePicker/ravi-policy.jpg', 'the photo');
  const parts: [string, unknown][] = [];
  const form = {
    append: (name: string, value: unknown) => void parts.push([name, value]),
    entries: () => parts,
  } as unknown as FormData;
  appendFile(form, 'front', {
    uri: 'file:///cache/ImagePicker/ravi-policy.jpg',
    type: 'image/jpeg',
  });
  const { body } = await convertFormDataAsync(form, 'border');
  expect(new TextDecoder().decode(body)).toBe(
    [
      '--border',
      'content-disposition: form-data; name="front"; filename="front.jpg"',
      'content-type: image/jpeg',
      '',
      'the photo',
      '--border--',
      '',
    ].join('\r\n'),
  );
});
