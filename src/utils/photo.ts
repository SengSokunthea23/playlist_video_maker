/** Photos from phones can be huge; nothing above 4K is ever visible. */
export const openPhoto = async (blob: Blob) => {
  const full = await createImageBitmap(blob);
  const ratio = Math.min(1, 3840 / Math.max(full.width, full.height));
  return ratio === 1
    ? full
    : createImageBitmap(full, { resizeWidth: Math.round(full.width * ratio), resizeQuality: "high" });
};
