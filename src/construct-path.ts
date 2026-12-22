export function withinStackPath(constructPath: string, stackName: string): string {
  const segs = constructPath.split('/');
  for (let k = segs.length - 1; k >= 1; k--) {
    if (segs.slice(0, k).join('-') === stackName) return segs.slice(k).join('/');
  }
  return constructPath;
}
