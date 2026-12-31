export interface ResizeResult {
  width: number
  height: number
}

/**
 * 计算图片在限定矩形内的等比缩放尺寸
 */
export function resize(
  originalWidth: number,
  originalHeight: number,
  maxWidth: number,
  maxHeight: number,
): ResizeResult {
  if (originalWidth <= 0 || originalHeight <= 0 || maxWidth <= 0 || maxHeight <= 0)
    return { width: 0, height: 0 }

  const scale = Math.min(maxWidth / originalWidth, maxHeight / originalHeight, 1)
  if (scale >= 1)
    return { width: originalWidth, height: originalHeight }

  return {
    width: Math.max(1, Math.round(originalWidth * scale)),
    height: Math.max(1, Math.round(originalHeight * scale)),
  }
}
