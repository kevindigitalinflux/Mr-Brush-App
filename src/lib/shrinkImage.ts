const MAX_EDGE = 2048
const JPEG_QUALITY = 0.82
const JPEG_TYPE = 'image/jpeg'

/** Fits the image inside a 2048 px square without upscaling. */
export function shrinkImageDimensions(width: number, height: number) {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** Encodes a smaller JPEG with orientation baked into the pixels. Falls back to the source. */
export async function shrinkImage(source: Blob): Promise<Blob> {
  let bitmap: ImageBitmap | undefined
  let canvas: HTMLCanvasElement | undefined
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
    const { width, height } = shrinkImageDimensions(bitmap.width, bitmap.height)
    const surface = document.createElement('canvas')
    canvas = surface
    surface.width = width
    surface.height = height
    const context = surface.getContext('2d', { alpha: false })
    if (!context) throw new Error('Canvas context unavailable')

    context.fillStyle = 'white'
    context.fillRect(0, 0, width, height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, width, height)

    const jpeg = await new Promise<Blob | null>((resolve) => surface.toBlob(resolve, JPEG_TYPE, JPEG_QUALITY))
    if (!jpeg?.size || jpeg.type !== JPEG_TYPE) throw new Error('JPEG encoding failed')
    return jpeg.size < source.size ? jpeg : source
  } catch (error) {
    console.error('Evidence photo compression failed. Using the original.', error)
    return source
  } finally {
    bitmap?.close()
    if (canvas) canvas.width = canvas.height = 0
  }
}
