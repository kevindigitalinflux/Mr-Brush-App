export type GuidePhotoBytes = { bytes: ArrayBuffer; mime: string; size: number }

const raster = /^image\/(jpeg|png|webp|gif|avif|bmp|heic|heif)$/i

export function guidePhotoBlob(photo: GuidePhotoBytes | undefined) {
  if (!photo || !(photo.bytes instanceof ArrayBuffer) || !raster.test(photo.mime)
    || photo.bytes.byteLength === 0 || photo.size !== photo.bytes.byteLength) return null
  return new Blob([photo.bytes], { type: photo.mime })
}

export async function readGuidePhotoBytes(response: Response): Promise<GuidePhotoBytes> {
  const bytes = await response.arrayBuffer()
  return { bytes, size: bytes.byteLength, mime: response.headers.get('content-type')?.split(';')[0].trim() ?? '' }
}

/** Creates a temporary image source for engines that cannot read an object URL offline. */
export function guidePhotoDataUrl(photo: GuidePhotoBytes) {
  const bytes = new Uint8Array(photo.bytes)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  }
  return `data:${photo.mime};base64,${btoa(binary)}`
}

export async function verifyGuidePhoto(photo: GuidePhotoBytes | undefined, decode = decodeImage) {
  const blob = guidePhotoBlob(photo)
  if (!blob || !photo) return false
  try {
    return await decode(blob, photo)
  } catch {
    return false
  }
}

async function decodeImage(blob: Blob, photo: GuidePhotoBytes) {
  const url = URL.createObjectURL(blob)
  try {
    return await decodeUrl(url)
  } catch {
    return await decodeUrl(guidePhotoDataUrl(photo))
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function decodeUrl(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image.naturalWidth > 0 && image.naturalHeight > 0
}

export async function eachGuidePhoto<T>(items: T[], work: (item: T) => Promise<void>) {
  let index = 0
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, async () => {
    while (index < items.length) await work(items[index++])
  }))
}
