const AVATAR_SIZE = 512

/** Returns the centered square within the EXIF-oriented source dimensions. */
export function avatarCrop(width: number, height: number) {
  const size = Math.min(width, height)
  return { x: (width - size) / 2, y: (height - size) / 2, size }
}

/** Crops a photo to a 512 px square JPEG before preview and upload. */
export async function shrinkAvatar(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const canvas = document.createElement('canvas')
  try {
    canvas.width = canvas.height = AVATAR_SIZE
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Canvas unavailable')
    context.fillStyle = 'white'
    context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
    context.imageSmoothingQuality = 'high'
    const { x, y, size } = avatarCrop(image.width, image.height)
    context.drawImage(image, x, y, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
    if (!jpeg?.size || jpeg.type !== 'image/jpeg') throw new Error('JPEG encoding failed')
    return jpeg
  } finally {
    image.close()
    canvas.width = canvas.height = 0
  }
}
