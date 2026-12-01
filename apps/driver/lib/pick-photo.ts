/**
 * Getting a document photo from the camera or the phone's gallery, ready to
 * upload. Photos are re-encoded as JPEG at a moderate quality, which keeps
 * them readable and well under the 10 MB the bucket accepts.
 */
import { KYC_FILE_TYPES, KYC_MAX_FILE_BYTES, type KycFileType } from '@routo/shared';
import * as ImagePicker from 'expo-image-picker';

export interface PickedPhoto {
  uri: string;
  body: ArrayBuffer;
  contentType: KycFileType;
}

export type PickResult = { ok: true; photo: PickedPhoto } | { ok: false; message: string | null };

const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  quality: 0.7,
  allowsEditing: false,
  exif: false,
};

function isKycFileType(value: string | undefined): value is KycFileType {
  return value !== undefined && value in KYC_FILE_TYPES;
}

async function toPicked(result: ImagePicker.ImagePickerResult): Promise<PickResult> {
  // Cancelled: nothing to say.
  if (result.canceled) return { ok: false, message: null };
  const asset = result.assets[0];
  if (asset === undefined) return { ok: false, message: null };

  const contentType = isKycFileType(asset.mimeType) ? asset.mimeType : /\.png$/i.test(asset.uri) ? 'image/png' : 'image/jpeg';
  if (asset.fileSize !== undefined && asset.fileSize > KYC_MAX_FILE_BYTES) {
    return { ok: false, message: 'That photo is too large. Take it again, or choose a smaller one.' };
  }
  try {
    const body = await (await fetch(asset.uri)).arrayBuffer();
    if (body.byteLength > KYC_MAX_FILE_BYTES) {
      return { ok: false, message: 'That photo is too large. Take it again, or choose a smaller one.' };
    }
    return { ok: true, photo: { uri: asset.uri, body, contentType } };
  } catch {
    return { ok: false, message: 'Could not read that photo. Try again.' };
  }
}

/** Front camera for the driver's own photo, back camera for papers. */
export async function takePhoto(selfie: boolean): Promise<PickResult> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return { ok: false, message: 'Routo Partner needs the camera for this. Allow it in your phone\'s settings, or choose a photo instead.' };
  }
  return toPicked(
    await ImagePicker.launchCameraAsync({
      ...OPTIONS,
      cameraType: selfie ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
    }),
  );
}

export async function choosePhoto(): Promise<PickResult> {
  return toPicked(await ImagePicker.launchImageLibraryAsync(OPTIONS));
}
