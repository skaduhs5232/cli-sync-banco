import { structuredPatch } from 'diff';
import chalk from 'chalk';

/**
 * Computes and prints a git-like colored diff of the modifications to the terminal.
 * @param {string} filename Name of the file being compared
 * @param {string} oldStr Original content of the file
 * @param {string} newStr Updated content of the file
 * @returns {boolean} True if differences were found and printed, false otherwise.
 */
export function printDiff(filename, oldStr, newStr) {
  const patch = structuredPatch(filename, filename, oldStr, newStr, '', '', { context: 3 });
  
  if (patch.hunks.length === 0) {
    console.log(chalk.gray(`Nenhuma alteração detectada para ${filename}.`));
    return false;
  }

  console.log(chalk.bold(`\nDiff para ${chalk.cyan(filename)}:`));
  console.log(chalk.gray('--------------------------------------------------'));
  
  for (const hunk of patch.hunks) {
    console.log(
      chalk.cyan(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`)
    );
    for (const line of hunk.lines) {
      if (line.startsWith('+')) {
        console.log(chalk.green(line));
      } else if (line.startsWith('-')) {
        console.log(chalk.red(line));
      } else {
        console.log(line);
      }
    }
  }
  console.log(chalk.gray('--------------------------------------------------\n'));
  return true;
}
