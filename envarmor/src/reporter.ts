import chalk from "chalk";
import type { ScanFinding, ScanResult } from "./scanner.js";

function colorizeSeverity(severity: ScanFinding["severity"]): string {
  if (severity === "CRITICAL") return chalk.redBright(severity);
  if (severity === "HIGH") return chalk.red(severity);
  if (severity === "MEDIUM") return chalk.yellow(severity);
  return chalk.green(severity);
}

export function printScanResult(result: ScanResult): void {
  if (result.findings.length === 0) {
    console.log(chalk.green("✓ No secrets detected. Your tree is clean."));
    console.log(chalk.gray(`  Scanned files: ${result.scannedFiles}`));
    return;
  }

  console.log(chalk.bold.red(`\n⚠  Found ${result.findings.length} potential secret(s)`));
  console.log(chalk.gray(`   Scanned files: ${result.scannedFiles}\n`));

  const headers = ["#", "File", "Line", "Type", "Severity", "Risk Range", "Basis"];
  const colWidths = [4, 55, 6, 24, 10, 16, 44];

  console.log(
    chalk.bgWhite.black(
      headers.map((h, i) => h.padEnd(colWidths[i])).join(" ")
    )
  );

  result.findings.forEach((finding, idx) => {
    const cwd = process.cwd();
    const relativePath = finding.file.startsWith(cwd)
      ? finding.file.slice(cwd.length + 1).replace(/\\/g, "/")
      : finding.file;

    // Smart truncation: keep start of path + always show full filename
    let displayPath = relativePath;
    if (relativePath.length > colWidths[1]) {
      const parts = relativePath.split("/");
      const filename = parts[parts.length - 1];
      const budget = colWidths[1] - filename.length - 4;
      const prefix = budget > 0 ? relativePath.slice(0, budget) : "";
      displayPath = `${prefix}.../${filename}`;
    }

    const rangeStr = `$${finding.risk.low}–$${finding.risk.high}`;
    const severityStr = colorizeSeverity(finding.severity);
    const severityPad = colWidths[4] + (severityStr.length - finding.severity.length);

    const row = [
      String(idx + 1).padEnd(colWidths[0]),
      displayPath.padEnd(colWidths[1]),
      String(finding.line).padEnd(colWidths[2]),
      finding.type.padEnd(colWidths[3]),
      severityStr.padEnd(severityPad),
      rangeStr.padEnd(colWidths[5]),
      finding.risk.basis.slice(0, colWidths[6])
    ];
    console.log(row.join(" "));
  });

  const separator = colWidths.reduce((a, b) => a + b, 0) + colWidths.length;
  console.log(chalk.gray("─".repeat(separator)));
  console.log(
    chalk.bold(
      `  Exposure range: $${result.totalExposureLow}–$${result.totalExposureHigh} (per-incident estimates)`
    )
  );
  console.log(chalk.gray("  Estimates reflect direct per-key abuse cost, not regulatory fines."));
}


export function printHistoryResult(findings: any[]): void {
  if (findings.length === 0) {
    console.log(chalk.green("✓ No secrets detected in git history."));
    return;
  }

  console.log(chalk.bold.red(`⚠ Found ${findings.length} leaked secrets in git history!`));
  console.log(chalk.gray("--------------------------------------------------------------------------------"));

  findings.forEach((finding, idx) => {
    console.log(`${chalk.bold(idx + 1)}. ${colorizeSeverity(finding.severity)} ${chalk.bold(finding.type)}`);
    console.log(`   Commit: ${chalk.cyan(finding.commitHash.slice(0, 8))} by ${chalk.yellow(finding.author)}`);
    console.log(`   Date:   ${chalk.gray(finding.timestamp)}`);
    console.log(`   Range:  ${chalk.red(`$${finding.risk.low.toLocaleString()}–$${finding.risk.high.toLocaleString()} (${finding.risk.basis})`)}`);
    console.log("");
  });

  const totalLow = findings.reduce((sum, f) => sum + f.risk.low, 0);
  const totalHigh = findings.reduce((sum, f) => sum + f.risk.high, 0);
  console.log(
    chalk.bold.bgRed.white(
      ` TOTAL HISTORICAL EXPOSURE RANGE: $${totalLow.toLocaleString()}–$${totalHigh.toLocaleString()} `
    )
  );
  console.log(chalk.gray(" Estimates reflect typical abuse scenarios, not guaranteed losses."));
}

export function printBlockingFindings(findings: any[]): void {
  console.error(chalk.redBright("EnvArmor blocked the commit because high-risk secrets were detected."));
  for (const finding of findings) {
    console.error(
      chalk.redBright(
        `${finding.severity} ${finding.type} in ${finding.file}:${finding.line} - exposure range $${finding.risk.low.toLocaleString()}–$${finding.risk.high.toLocaleString()} (${finding.risk.basis})`
      )
    );
  }
}

export function exportToJson(result: any): string {
  return JSON.stringify(result, null, 2);
}
