import type { DiffLine } from './types';

/**
 * Pure line-by-line LCS diff generator with fallback for very large files.
 */
export function computeLineDiff(oldText: string, newText: string, maxMatrixLines = 600): DiffLine[] {
  const oldLines = oldText === '' ? [] : oldText.replace(/\r\n/g, '\n').split('\n');
  const newLines = newText === '' ? [] : newText.replace(/\r\n/g, '\n').split('\n');

  if (oldLines.length === 0 && newLines.length === 0) return [];

  // Trim identical prefix & suffix to reduce DP matrix size dramatically
  let prefixLen = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefixLen < minLen && oldLines[prefixLen] === newLines[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    oldLines[oldLines.length - 1 - suffixLen] === newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const result: DiffLine[] = [];
  for (let i = 0; i < prefixLen; i++) {
    result.push({ type: 'context', oldLineNo: i + 1, newLineNo: i + 1, text: oldLines[i] });
  }

  const midOld = oldLines.slice(prefixLen, oldLines.length - suffixLen);
  const midNew = newLines.slice(prefixLen, newLines.length - suffixLen);

  if (midOld.length * midNew.length <= maxMatrixLines * maxMatrixLines) {
    const m = midOld.length;
    const n = midNew.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        result.push({
          type: 'context',
          oldLineNo: prefixLen + i + 1,
          newLineNo: prefixLen + j + 1,
          text: midOld[i],
        });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        result.push({
          type: 'remove',
          oldLineNo: prefixLen + i + 1,
          newLineNo: null,
          text: midOld[i],
        });
        i++;
      } else {
        result.push({
          type: 'add',
          oldLineNo: null,
          newLineNo: prefixLen + j + 1,
          text: midNew[j],
        });
        j++;
      }
    }
    while (i < m) {
      result.push({ type: 'remove', oldLineNo: prefixLen + i + 1, newLineNo: null, text: midOld[i] });
      i++;
    }
    while (j < n) {
      result.push({ type: 'add', oldLineNo: null, newLineNo: prefixLen + j + 1, text: midNew[j] });
      j++;
    }
  } else {
    // Linear fallback for huge diffs
    for (let i = 0; i < midOld.length; i++) {
      result.push({ type: 'remove', oldLineNo: prefixLen + i + 1, newLineNo: null, text: midOld[i] });
    }
    for (let j = 0; j < midNew.length; j++) {
      result.push({ type: 'add', oldLineNo: null, newLineNo: prefixLen + j + 1, text: midNew[j] });
    }
  }

  for (let k = 0; k < suffixLen; k++) {
    const oIdx = oldLines.length - suffixLen + k;
    const nIdx = newLines.length - suffixLen + k;
    result.push({
      type: 'context',
      oldLineNo: oIdx + 1,
      newLineNo: nIdx + 1,
      text: oldLines[oIdx],
    });
  }

  return result;
}
