export function getClipboardImages(clipboard: DataTransfer): File[] {
  const clipboardFiles = Array.from(clipboard.files);
  const files = clipboardFiles.length ? clipboardFiles : Array.from(clipboard.items).flatMap(item => {
    const file = item.kind === "file" ? item.getAsFile() : null;
    return file ? [file] : [];
  });
  return files.filter(file => file.type.startsWith("image/"));
}
