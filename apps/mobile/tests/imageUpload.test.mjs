import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPLIANCE_CATALOG,
  getMobileApplianceSpec,
} from '../src/config/appliances.ts';
import {
  appendValidatedImages,
  MAX_IMAGE_FILE_BYTES,
  MAX_IMAGES_PER_DIAGNOSIS,
  removePhotoById,
  validateAndNormalizeImageAsset,
} from '../src/lib/imageUpload.ts';

test('supports adding 1, 2, and up to 3 valid images from camera and gallery', () => {
  assert.equal(MAX_IMAGES_PER_DIAGNOSIS, 3);

  const first = appendValidatedImages({
    existingPhotos: [],
    incomingAssets: [
      {
        uri: 'file:///cache/washer-1.jpg',
        fileName: 'washer-1.jpg',
        mimeType: 'image/jpg',
        fileSize: 512_000,
      },
    ],
    applianceId: 'washing_machine',
    sourcePrefix: 'camera',
  });
  assert.equal(first.nextPhotos.length, 1);
  assert.equal(first.nextPhotos[0].mimeType, 'image/jpeg');
  assert.equal(first.errorMessage, null);

  const secondAndThird = appendValidatedImages({
    existingPhotos: first.nextPhotos,
    incomingAssets: [
      {
        uri: 'file:///cache/washer-2.png',
        fileName: 'washer-2.png',
        mimeType: 'image/png',
        fileSize: 1_024_000,
      },
      {
        uri: 'file:///cache/washer-3.webp',
        fileName: 'washer-3.webp',
        mimeType: 'image/webp',
        fileSize: 2_048_000,
      },
    ],
    applianceId: 'washing_machine',
    sourcePrefix: 'gallery',
  });
  assert.equal(secondAndThird.nextPhotos.length, 3);
  assert.equal(secondAndThird.addedCount, 2);
  assert.equal(secondAndThird.errorMessage, null);
});

test('caps selections at 3 images and allows individual image removal before adding another', () => {
  const fourAssets = [1, 2, 3, 4].map((idx) => ({
    uri: `file:///cache/fridge-${idx}.jpg`,
    fileName: `fridge-${idx}.jpg`,
    mimeType: 'image/jpeg',
    fileSize: 200_000,
  }));

  const res = appendValidatedImages({
    existingPhotos: [],
    incomingAssets: fourAssets,
    applianceId: 'refrigerator',
    sourcePrefix: 'gallery',
  });

  assert.equal(res.nextPhotos.length, 3);
  assert.equal(res.addedCount, 3);
  assert.equal(res.skippedForLimitCount, 1);
  assert.match(res.errorMessage || '', /up to 3 images/i);

  const removedMiddle = removePhotoById(res.nextPhotos, res.nextPhotos[1].id);
  assert.equal(removedMiddle.length, 2);
  assert.equal(removedMiddle[0].name, 'fridge-1.jpg');
  assert.equal(removedMiddle[1].name, 'fridge-3.jpg');

  const readded = appendValidatedImages({
    existingPhotos: removedMiddle,
    incomingAssets: [
      {
        uri: 'file:///cache/fridge-4.jpg',
        fileName: 'fridge-4.jpg',
        mimeType: 'image/jpeg',
        fileSize: 300_000,
      },
    ],
    applianceId: 'refrigerator',
    sourcePrefix: 'camera',
  });
  assert.equal(readded.nextPhotos.length, 3);
  assert.equal(readded.errorMessage, null);
});

test('rejects invalid image format, empty image, and oversized image (> 8 MB)', () => {
  const badFormat = validateAndNormalizeImageAsset(
    {
      uri: 'file:///cache/anim.gif',
      fileName: 'anim.gif',
      mimeType: 'image/gif',
      fileSize: 10_000,
    },
    'fallback.jpg'
  );
  assert.equal(badFormat.photo, null);
  assert.match(badFormat.errorMessage || '', /Only image files/i);

  const oversized = validateAndNormalizeImageAsset(
    {
      uri: 'file:///cache/huge.jpg',
      fileName: 'huge.jpg',
      mimeType: 'image/jpeg',
      fileSize: MAX_IMAGE_FILE_BYTES + 1,
    },
    'huge.jpg'
  );
  assert.equal(oversized.photo, null);
  assert.match(oversized.errorMessage || '', /larger than 8 MB/i);

  const emptyImg = validateAndNormalizeImageAsset(
    {
      uri: 'file:///cache/empty.jpg',
      fileName: 'empty.jpg',
      mimeType: 'image/jpeg',
      fileSize: 0,
    },
    'empty.jpg'
  );
  assert.equal(emptyImg.photo, null);
  assert.match(emptyImg.errorMessage || '', /empty/i);
});

test('includes Other Appliance in mobile catalog and supports multi-image staging for it', () => {
  const ids = APPLIANCE_CATALOG.map((item) => item.id);
  assert.deepEqual(ids, [
    'washing_machine',
    'refrigerator',
    'air_conditioner',
    'television',
    'other_appliance',
  ]);

  const otherSpec = getMobileApplianceSpec('other_appliance');
  assert.equal(otherSpec.title, 'Other Appliance');
  assert.ok(otherSpec.symptoms.includes('Not heating / not cooling properly'));
  assert.ok(otherSpec.symptoms.includes('Other problem'));

  const staged = appendValidatedImages({
    existingPhotos: [],
    incomingAssets: [
      { uri: 'file:///cache/microwave-1.jpg', fileName: 'microwave-1.jpg', mimeType: 'image/jpeg', fileSize: 400_000 },
      { uri: 'file:///cache/microwave-2.jpg', fileName: 'microwave-2.jpg', mimeType: 'image/jpeg', fileSize: 450_000 },
    ],
    applianceId: 'other_appliance',
    sourcePrefix: 'gallery',
  });
  assert.equal(staged.nextPhotos.length, 2);
  assert.equal(staged.errorMessage, null);
});
