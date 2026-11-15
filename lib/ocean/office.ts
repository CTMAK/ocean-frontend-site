export function officeType(path: string) {
  const extension = path.split(".").at(-1)?.toLowerCase()
  if (extension === "docx" || extension === "xlsx" || extension === "pptx")
    return extension
  return undefined
}
