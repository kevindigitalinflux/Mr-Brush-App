export type CameraProblem = 'blocked' | 'busy' | 'missing' | 'unsupported' | 'unknown'
export type CameraHelpKind = 'ios-safari' | 'ios-chrome' | 'android' | 'other'
export type CameraResult = { stream: MediaStream } | { problem: CameraProblem }

/** Turns a browser camera error name into the problem the cleaner is shown. */
export function problemFromError(name: string): CameraProblem {
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'blocked'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'missing'
  return 'unknown'
}

/** Picks which set of "how to allow the camera" steps fits this phone and browser. */
export function cameraHelpKind(userAgent: string, maxTouchPoints = 0): CameraHelpKind {
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(userAgent) ? 'ios-chrome' : 'ios-safari'
  return /Android/.test(userAgent) ? 'android' : 'other'
}

/** Reads the saved camera permission when the browser can tell us; never throws. */
export async function readCameraPermission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
    return status.state
  } catch {
    return 'unknown' // Safari and older browsers cannot answer; asking for the camera is then the only test.
  }
}

/**
 * Asks the browser for the back camera. This is what makes Safari show its own "Allow camera?" prompt.
 * Resolves with a live stream or the problem to explain; it never throws.
 */
export async function openCamera(): Promise<CameraResult> {
  if (!navigator.mediaDevices?.getUserMedia) return { problem: 'unsupported' }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    })
    return { stream }
  } catch (error) {
    const name = error instanceof DOMException ? error.name : 'UnknownError'
    console.error('Camera request failed:', name, error)
    return { problem: problemFromError(name) }
  }
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop())
}
