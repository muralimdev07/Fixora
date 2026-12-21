import type { ChatAttachment } from '@fixora/shared';
import type { ApplianceId } from '../config/appliances';

export const MAX_IMAGES_PER_DIAGNOSIS = 3;
export const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const EXT_TO_IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

export interface SelectedAppliancePhoto extends ChatAttachment {
  mimeType: string;
  sizeBytes?: number;
}

export interface IncomingImageAsset {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
}

export function resolveNormalizedImageMime(
  rawMime?: string | null,
  fileName?: string | null,
  uri?: string | null
): string | null {
  const cleanMime = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (cleanMime && cleanMime !== 'application/octet-stream' && cleanMime !== 'image/*') {
    if (!ALLOWED_IMAGE_MIMES.has(cleanMime)) {
      return null;
    }
    return cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime;
  }

  const candidateName = String(fileName || uri || '').split('?')[0].toLowerCase();
  const matchedExt = Object.entries(EXT_TO_IMAGE_MIME).find(([ext]) =>
    candidateName.endsWith(ext)
  );
  if (matchedExt) {
    return matchedExt[1];
  }

  // Camera / gallery assets on mobile without explicit extension default to JPEG when mime is missing/wildcard.
  return !cleanMime || cleanMime === 'image/*' ? 'image/jpeg' : null;
}

export function validateAndNormalizeImageAsset(
  asset: IncomingImageAsset,
  fallbackName: string
): { photo: SelectedAppliancePhoto | null; errorMessage?: string } {
  if (!asset || !asset.uri || !String(asset.uri).trim()) {
    return { photo: null, errorMessage: 'Selected image has an empty URI.' };
  }

  if (typeof asset.fileSize === 'number') {
    if (asset.fileSize <= 0) {
      return { photo: null, errorMessage: 'Selected image file is empty.' };
    }
    if (asset.fileSize > MAX_IMAGE_FILE_BYTES) {
      return {
        photo: null,
        errorMessage:
          'Selected image is larger than 8 MB. Please choose a smaller photo or take a new photo.',
      };
    }
  }

  const normalizedMime = resolveNormalizedImageMime(
    asset.mimeType,
    asset.fileName,
    asset.uri
  );
  if (!normalizedMime) {
    return {
      photo: null,
      errorMessage: 'Only image files (JPEG, PNG, WEBP, HEIC) are supported.',
    };
  }

  return {
    photo: {
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      uri: asset.uri,
      name: asset.fileName || fallbackName,
      mimeType: normalizedMime,
      sizeBytes: typeof asset.fileSize === 'number' ? asset.fileSize : undefined,
    },
  };
}

export function appendValidatedImages({
  existingPhotos,
  incomingAssets,
  applianceId,
  sourcePrefix,
  maxImages = MAX_IMAGES_PER_DIAGNOSIS,
  excludedUris = [],
}: {
  existingPhotos: SelectedAppliancePhoto[];
  incomingAssets: IncomingImageAsset[];
  applianceId: ApplianceId;
  sourcePrefix: 'camera' | 'gallery';
  maxImages?: number;
  excludedUris?: string[];
}): {
  nextPhotos: SelectedAppliancePhoto[];
  addedCount: number;
  skippedForLimitCount: number;
  errorMessage: string | null;
} {
  const effectiveMax = Math.max(0, maxImages);
  if (existingPhotos.length >= effectiveMax) {
    return {
      nextPhotos: existingPhotos,
      addedCount: 0,
      skippedForLimitCount: incomingAssets.length,
      errorMessage:
        effectiveMax === 0
          ? `Maximum ${MAX_IMAGES_PER_DIAGNOSIS} images allowed per diagnosis. Remove an existing photo before adding another.`
          : `Maximum ${MAX_IMAGES_PER_DIAGNOSIS} images allowed per diagnosis. Remove an existing photo before adding another.`,
    };
  }

  const nextPhotos = [...existingPhotos];
  const existingUris = new Set([...existingPhotos.map((p) => p.uri), ...excludedUris]);
  let addedCount = 0;
  let skippedForLimitCount = 0;
  let firstError: string | null = null;

  incomingAssets.forEach((asset, index) => {
    if (existingUris.has(asset.uri)) {
      return;
    }

    if (nextPhotos.length >= effectiveMax) {
      skippedForLimitCount += 1;
      return;
    }

    const fallbackName = `${applianceId}-${sourcePrefix}-${nextPhotos.length + 1 + index}.jpg`;
    const { photo, errorMessage } = validateAndNormalizeImageAsset(asset, fallbackName);
    if (!photo) {
      if (!firstError && errorMessage) {
        firstError = errorMessage;
      }
      return;
    }

    nextPhotos.push(photo);
    existingUris.add(photo.uri);
    addedCount += 1;
  });

  if (skippedForLimitCount > 0 && !firstError) {
    firstError = `Only up to ${MAX_IMAGES_PER_DIAGNOSIS} images can be attached per diagnosis; ${skippedForLimitCount} extra ${skippedForLimitCount === 1 ? 'photo was' : 'photos were'} skipped.`;
  }

  return {
    nextPhotos,
    addedCount,
    skippedForLimitCount,
    errorMessage: firstError,
  };
}

export function removePhotoById(
  existingPhotos: SelectedAppliancePhoto[],
  photoId: string
): SelectedAppliancePhoto[] {
  return existingPhotos.filter((item) => item.id !== photoId);
}
