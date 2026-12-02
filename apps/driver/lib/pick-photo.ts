/**
 * Getting a document photo from the camera or the phone's gallery, ready to
 * upload. Photos are re-encoded as JPEG at a moderate quality, which keeps
 * them readable and well under the 10 MB the bucket accepts.
 *
 * The file is read with expo-file-system, not fetch(): on a phone, fetch() of
 * the picker's local file answered "File not found", and those 14 bytes were
 * uploaded as the photo (D68). Whatever is read is checked to really be a
 * photo before it is offered for upload.
 */
import { BRAND, KYC_MAX_FILE_BYTES, type KycFileType, sniffKycFileType } from '@routo/shared';
import { File } from 'expo-file-system';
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

const TOO_LARGE = 'That photo is too large. Take it again, or choose a smaller one.';
const UNREADABLE = 'That photo could not be read. Take it again.';

async function toPicked(result: ImagePicker.ImagePickerResult): Promise<PickResult> {
  // Cancelled: nothing to say.
  if (result.canceled) return { ok: false, message: null };
  const asset = result.assets[0];
  if (asset === undefined) return { ok: false, message: null };
  if (asset.fileSize !== undefined && asset.fileSize > KYC_MAX_FILE_BYTES) return { ok: false, message: TOO_LARGE };

  let body: ArrayBuffer;
  try {
    body = await new File(asset.uri).arrayBuffer();
  } catch {
    return { ok: false, message: UNREADABLE };
  }
  if (body.byteLength > KYC_MAX_FILE_BYTES) return { ok: false, message: TOO_LARGE };
  // The bytes decide the type: a JPEG labelled PNG, or something that is no photo at all, is caught here.
  const contentType = sniffKycFileType(new Uint8Array(body));
  if (contentType === null) return { ok: false, message: UNREADABLE };
  return { ok: true, photo: { uri: asset.uri, body, contentType } };
}

/** Front camera for the driver's own photo, back camera for papers. */
export async function takePhoto(selfie: boolean): Promise<PickResult> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return {
      ok: false,
      message: selfie
        ? `${BRAND.partnerName} needs the camera to take your photo. Allow it in your phone's settings.`
        : `${BRAND.partnerName} needs the camera for this. Allow it in your phone's settings, or choose a photo instead.`,
    };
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
