/** Consistent French-friendly word counting for Writer status and cloud metadata. */
export function countWriterWords(value: string): number {
  return (value.match(/[\p{L}\p{N}]+(?:['’\u2010-\u2015-][\p{L}\p{N}]+)*/gu) ?? []).length;
}
