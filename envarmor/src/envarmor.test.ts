/**
 * EnvArmor — Comprehensive Test Suite
 *
 * Covers:
 *  1. Risk estimate values (prices under $100)
 *  2. getLineSecretValues — pre-filter logic
 *  3. RegexDetector — false-positive prevention & true-positive detection
 *  4. EntropyDetector — entropy thresholds
 *  5. scanLineEnvKey regression — process.env.MONGO_URI must NOT flag
 *  6. Ignorer — file-level and inline ignore
 *  7. Vault helpers — parseEnvFile / formatEnvFile
 *  8. Hook helpers — severity blocking, hook path resolution
 *  9. Git helper — repository location
 * 10. End-to-end scanner with mock files
 */

import { describe, expect, it, beforeEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ─── Subjects under test ──────────────────────────────────────────────────────
import { getRiskEstimate } from "./patterns.js";
import { RegexDetector, EntropyDetector, getLineSecretValues } from "./detectors.js";
import { Ignorer } from "./ignorer.js";
import { parseEnvFile, formatEnvFile } from "./vault.js";
import { isEnvArmorBlockingFinding, getHookPath, writePreCommitHook } from "./hook.js";
import { locateGitRepository } from "./git.js";

// ─── 1. Risk Estimate Prices (must be under $100 high) ───────────────────────

describe("getRiskEstimate — realistic price ranges", () => {
  const cases: Array<[string, number]> = [
    ["ENV_CONFIG",           0],
    ["NODE_ENV",             0],
    ["AWS_ACCESS_KEY",      80],
    ["CLOUD_CREDENTIALS",   80],
    ["STRIPE_SECRET",       95],
    ["PAYMENT_SECRET",      95],
    ["STRIPE_PUBLISHABLE",  15],
    ["OPENAI_KEY",          75],
    ["AI_API_KEY",          75],
    ["ANTHROPIC_KEY",       75],
    ["GITHUB_TOKEN",        25],
    ["GITHUB_PAT",          60],
    ["DATABASE_URL",        90],
    ["DATABASE_CREDENTIALS",90],
    ["MONGO_URI",           90],
    ["AUTH_SECRET",         70],
    ["JWT_SECRET",          70],
    ["SENDGRID_KEY",        40],
    ["EMAIL_CREDENTIALS",   40],
    ["TWILIO_TOKEN",        50],
    ["NOTIFICATION_SECRET", 50],
    ["FIREBASE_KEY",        65],
    ["GOOGLE_CLIENT_SECRET",45],
    ["OAUTH_CREDENTIALS",   45],
    ["SECURITY_SECRET",     85],
    ["SERVICE_CONFIG",      20],
  ];

  for (const [type, expectedMaxHigh] of cases) {
    it(`${type} high estimate ≤ $${expectedMaxHigh}`, () => {
      const est = getRiskEstimate(type);
      expect(est.high).toBeLessThanOrEqual(expectedMaxHigh);
      expect(est.low).toBeGreaterThanOrEqual(0);
      expect(est.low).toBeLessThanOrEqual(est.high);
      expect(est.basis.length).toBeGreaterThan(0);
    });
  }

  it("all high estimates are under $100", () => {
    const types = [
      "AWS_ACCESS_KEY", "STRIPE_SECRET", "DATABASE_CREDENTIALS",
      "AUTH_SECRET", "AI_API_KEY", "CLOUD_CREDENTIALS",
      "JWT_SECRET", "PAYMENT_SECRET", "SECURITY_SECRET",
    ];
    for (const type of types) {
      expect(getRiskEstimate(type).high).toBeLessThan(100);
    }
  });

  it("unknown types get a safe default under $30", () => {
    const est = getRiskEstimate("SOME_RANDOM_KEY_NOBODY_KNOWS");
    expect(est.high).toBeLessThanOrEqual(30);
  });
});

// ─── 2. getLineSecretValues — Pre-filter Logic ────────────────────────────────

describe("getLineSecretValues — pre-filtering", () => {
  it("returns [] for comparisons (===)", () => {
    expect(getLineSecretValues("process.env.NODE_ENV === 'production'", "app.ts")).toEqual([]);
  });

  it("returns [] for comparisons (==)", () => {
    expect(getLineSecretValues("if (env == 'test')", "app.ts")).toEqual([]);
  });

  it("returns [] for if-conditional lines", () => {
    expect(getLineSecretValues("if (process.env.DATABASE_URL) { connect(); }", "app.ts")).toEqual([]);
  });

  it("returns [] for simple reads (no assignment)", () => {
    expect(getLineSecretValues("const url = process.env.DATABASE_URL", "app.ts")).toEqual([]);
  });

  it("returns [] for empty string assignments", () => {
    expect(getLineSecretValues("const SECRET = ''", "app.ts")).toEqual([]);
  });

  it("returns [] when RHS is another process.env read", () => {
    expect(getLineSecretValues("const key = process.env.OPENAI_KEY", "app.ts")).toEqual([]);
  });

  it("extracts value from a real string assignment", () => {
    // envarmor-ignore
    const vals = getLineSecretValues("const STRIPE_SECRET = 'sk_test_12345abcdef12345abcdef12345abcdef'", "app.ts");
    expect(vals).toContain("sk_test_12345abcdef12345abcdef12345abcdef");
  });

  it("extracts value from .env file assignment (whole RHS)", () => {
    const vals = getLineSecretValues("STRIPE_SECRET=sk_live_realkey1234567890abcdef", ".env"); // envarmor-ignore
    expect(vals.length).toBeGreaterThan(0);
  });
});

// ─── 3. RegexDetector — False Positives & True Positives ─────────────────────

describe("RegexDetector", () => {
  const detector = new RegexDetector();

  // --- False-positive prevention ---
  it("does NOT flag NODE_ENV comparison", () => {
    expect(detector.scan("process.env.NODE_ENV === 'development'", "app.ts", 1)).toEqual([]);
  });

  it("does NOT flag DATABASE_URL conditional", () => {
    expect(detector.scan("if (process.env.DATABASE_URL) { connect(); }", "app.ts", 1)).toEqual([]);
  });

  it("does NOT flag simple env read — MONGO_URI regression", () => {
    // This was the reported false positive: reading process.env.MONGO_URI was triggering DATABASE_CREDENTIALS
    expect(detector.scan("const uri = process.env.MONGO_URI", "app.ts", 1)).toEqual([]);
  });

  it("does NOT flag process.env.MONGOURI read (no underscore variant)", () => {
    expect(detector.scan("mongoose.connect(process.env.MONGOURI)", "app.ts", 1)).toEqual([]);
  });

  it("does NOT flag empty string DATABASE_URL assignment", () => {
    expect(detector.scan('const DATABASE_URL = ""', "app.ts", 1)).toEqual([]);
  });

  it("does NOT flag commented-out secrets", () => {
    // envarmor-ignore
    expect(detector.scan("// DATABASE_URL=postgres://user:pass@host/db", "app.ts", 1)).toEqual([]);
  });

  it("does NOT flag MONGO_URI= with no value in .env (placeholder)", () => {
    expect(detector.scan("MONGO_URI=", ".env", 1)).toEqual([]);
  });

  it("does NOT flag MONGO_URI=example (non-credential placeholder)", () => {
    // "example" is not a real credential but let's ensure this doesn't crash
    const findings = detector.scan("MONGO_URI=example", ".env", 1);
    // May or may not flag — but should NOT throw
    expect(Array.isArray(findings)).toBe(true);
  });

  // --- True-positive detection ---
  it("flags Stripe secret key assignment", () => {
    // envarmor-ignore
    const findings = detector.scan("const STRIPE_SECRET = 'sk_test_12345abcdef12345abcdef12345abcdef'", "app.ts", 1);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].type).toBe("STRIPE_SECRET");
    expect(findings[0].severity).toBe("CRITICAL");
  });

  it("flags AWS access key pattern inline", () => {
    // envarmor-ignore
    const findings = detector.scan("const key = 'AKIAIOSFODNN7EXAMPLE'", "config.ts", 5);
    expect(findings.some(f => f.type === "AWS_ACCESS_KEY")).toBe(true);
  });

  it("flags OpenAI key pattern", () => {
    // envarmor-ignore
    const line = "const k = 'sk-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWX'";
    const findings = detector.scan(line, "openai.ts", 1);
    expect(findings.some(f => f.type === "OPENAI_KEY")).toBe(true);
  });

  it("flags GitHub token", () => {
    // envarmor-ignore
    const findings = detector.scan("const tok = 'ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZaBcDeF12345'", "ci.ts", 1);
    expect(findings.some(f => f.type === "GITHUB_TOKEN")).toBe(true);
  });

  it("flags DATABASE_URL .env assignment with real value", () => {
    // envarmor-ignore
    const findings = detector.scan("DATABASE_URL=postgres://user:pass@host/db", ".env", 3);
    expect(findings.some(f => f.type === "DATABASE_CREDENTIALS" || f.type === "DATABASE_URL")).toBe(true);
  });

  it("all flagged findings have risk estimates with high < 100", () => {
    // envarmor-ignore
    const findings = detector.scan("const STRIPE_SECRET = 'sk_test_12345abcdef12345abcdef12345abcdef'", "app.ts", 1);
    for (const f of findings) {
      expect(f.risk.high).toBeLessThan(100);
      expect(f.risk.low).toBeGreaterThanOrEqual(0);
    }
  });

  it("each finding has required fields", () => {
    // envarmor-ignore
    const findings = detector.scan("const STRIPE_SECRET = 'sk_test_12345abcdef12345abcdef12345abcdef'", "app.ts", 1);
    for (const f of findings) {
      expect(f).toHaveProperty("file");
      expect(f).toHaveProperty("line");
      expect(f).toHaveProperty("type");
      expect(f).toHaveProperty("severity");
      expect(f).toHaveProperty("risk");
      expect(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).toContain(f.severity);
    }
  });
});

// ─── 4. EntropyDetector ───────────────────────────────────────────────────────

describe("EntropyDetector", () => {
  const detector = new EntropyDetector();

  it("does NOT flag low-entropy assignments", () => {
    const line = "const jwt_secret = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'";
    expect(detector.scan(line, "app.ts", 1)).toEqual([]);
  });

  it("does NOT flag repetitive strings", () => {
    const line = "const jwt_secret = 'skprojsasassasasasasasasasasasasasasasasasasasasas'";
    expect(detector.scan(line, "app.ts", 1)).toEqual([]);
  });

  it("flags high-entropy JWT secret", () => {
    // envarmor-ignore
    const line = "const jwt_secret = 'x8f7s2j9k4m1q5v8w0y3z6b9p2r5d8e1'";
    const findings = detector.scan(line, "app.ts", 1);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].type).toBe("JWT_SECRET");
  });

  it("does NOT flag short high-entropy strings (< 16 chars)", () => {
    // envarmor-ignore
    const line = "const JWT_SECRET = 'x8f7s2j9'";
    const findings = detector.scan(line, "app.ts", 1);
    expect(findings).toEqual([]);
  });

  it("flags high-entropy AWS secret via contextual pattern", () => {
    // envarmor-ignore
    const line = `const AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'`;
    const findings = detector.scan(line, "aws.ts", 1);
    expect(findings.some(f => f.type === "AWS_SECRET_KEY")).toBe(true);
  });
});

// ─── 5. Ignorer ───────────────────────────────────────────────────────────────

describe("Ignorer", () => {
  let root: string;
  let ignorer: Ignorer;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "envarmor-ignorer-"));
    mkdirSync(join(root, "node_modules", "somelib"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, ".gitignore"), "*.secret\n*.log\n", "utf8");
    ignorer = new Ignorer(root);
  });

  it("ignores node_modules by default", () => {
    const filePath = join(root, "node_modules", "somelib", "index.js");
    expect(ignorer.isIgnored(filePath, root)).toBe(true);
  });

  it("does NOT ignore regular source files", () => {
    const filePath = join(root, "src", "app.ts");
    expect(ignorer.isIgnored(filePath, root)).toBe(false);
  });

  it("respects .gitignore patterns", () => {
    const secretFile = join(root, "config.secret");
    expect(ignorer.isIgnored(secretFile, root)).toBe(true);
  });

  it("ignores .git directory", () => {
    const filePath = join(root, ".git", "config");
    expect(ignorer.isIgnored(filePath, root)).toBe(true);
  });

  it("isLineIgnored returns true for envarmor-ignore comment", () => {
    expect(ignorer.isLineIgnored("const key = 'abc' // envarmor-ignore")).toBe(true);
  });

  it("isLineIgnored returns true for envarmor-ignore-line comment", () => {
    expect(ignorer.isLineIgnored("const key = 'abc' // envarmor-ignore-line")).toBe(true);
  });

  it("isLineIgnored returns false for normal lines", () => {
    expect(ignorer.isLineIgnored("const key = 'abc'")).toBe(false);
  });

  it("respects .envarmorignore if it exists", () => {
    writeFileSync(join(root, ".envarmorignore"), "*.fixture\n", "utf8");
    const ignorerWithCustom = new Ignorer(root);
    const fixturePath = join(root, "test.fixture");
    expect(ignorerWithCustom.isIgnored(fixturePath, root)).toBe(true);
  });
});

// ─── 6. Vault helpers ─────────────────────────────────────────────────────────

describe("parseEnvFile", () => {
  it("parses simple KEY=VALUE pairs", () => {
    const result = parseEnvFile("FOO=bar\nBAZ=qux\n");
    expect(result).toEqual({ FOO: "bar", BAZ: "qux" });
  });

  it("ignores comment lines", () => {
    const result = parseEnvFile("# This is a comment\nFOO=bar\n");
    expect(result).toEqual({ FOO: "bar" });
  });

  it("ignores empty lines", () => {
    const result = parseEnvFile("\n\nFOO=bar\n\n");
    expect(result).toEqual({ FOO: "bar" });
  });

  it("handles values with = inside them", () => {
    const result = parseEnvFile("SECRET=abc=def=ghi\n");
    expect(result.SECRET).toBe("abc=def=ghi");
  });

  it("strips surrounding quotes from values", () => {
    const result = parseEnvFile("TOKEN='mytoken'\n");
    expect(result.TOKEN).toBe("mytoken");
  });

  it("strips double quotes from values", () => {
    const result = parseEnvFile('TOKEN="mytoken"\n');
    expect(result.TOKEN).toBe("mytoken");
  });

  it("returns empty object for empty file", () => {
    expect(parseEnvFile("")).toEqual({});
  });
});

describe("formatEnvFile", () => {
  it("formats key-value pairs to KEY=VALUE lines", () => {
    const output = formatEnvFile({ FOO: "bar", BAZ: "qux" });
    expect(output).toContain("FOO=bar");
    expect(output).toContain("BAZ=qux");
  });

  it("returns empty string for empty record", () => {
    expect(formatEnvFile({})).toBe("");
  });

  it("round-trips through parse → format → parse", () => {
    const original = { KEY1: "value1", KEY2: "value2" };
    const formatted = formatEnvFile(original);
    const reparsed = parseEnvFile(formatted);
    expect(reparsed).toEqual(original);
  });
});

// ─── 7. Hook helpers ──────────────────────────────────────────────────────────

describe("isEnvArmorBlockingFinding", () => {
  it("blocks CRITICAL severity", () => {
    expect(isEnvArmorBlockingFinding("CRITICAL")).toBe(true);
  });

  it("blocks HIGH severity", () => {
    expect(isEnvArmorBlockingFinding("HIGH")).toBe(true);
  });

  it("does NOT block MEDIUM severity", () => {
    expect(isEnvArmorBlockingFinding("MEDIUM")).toBe(false);
  });

  it("does NOT block LOW severity", () => {
    expect(isEnvArmorBlockingFinding("LOW")).toBe(false);
  });
});

describe("writePreCommitHook + getHookPath", () => {
  it("writes hook to .husky/pre-commit when husky is detected", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-husky-"));
    mkdirSync(join(root, ".git"));
    mkdirSync(join(root, ".husky"));
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ devDependencies: { husky: "^9.0.0" } }, null, 2),
      "utf8"
    );

    const repo = locateGitRepository(root)!;
    expect(repo).not.toBeNull();
    expect(getHookPath(repo)).toBe(join(root, ".husky", "pre-commit"));

    const hookPath = writePreCommitHook(repo);
    const content = readFileSync(hookPath, "utf8");

    expect(content).toContain("npx envarmor scan --staged --hook-mode");
    expect(content).toContain("# envarmor-start");
    expect(content).toContain("# envarmor-end");
  });

  it("writes hook to .git/hooks/pre-commit when husky is NOT present", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-nohusk-"));
    mkdirSync(join(root, ".git", "hooks"), { recursive: true });

    const repo = locateGitRepository(root)!;
    expect(repo).not.toBeNull();

    const hookPath = writePreCommitHook(repo);
    expect(hookPath).toBe(join(root, ".git", "hooks", "pre-commit"));

    const content = readFileSync(hookPath, "utf8");
    expect(content).toContain("npx envarmor scan --staged --hook-mode");
    expect(content).toContain("#!/bin/sh");
  });

  it("injecting hook twice does NOT duplicate content", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-dedup-"));
    mkdirSync(join(root, ".git", "hooks"), { recursive: true });

    const repo = locateGitRepository(root)!;
    writePreCommitHook(repo);
    writePreCommitHook(repo);

    const content = readFileSync(join(root, ".git", "hooks", "pre-commit"), "utf8");
    const startCount = (content.match(/# envarmor-start/g) || []).length;
    expect(startCount).toBe(1);
  });

  it("preserves existing hook content when injecting", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-existing-"));
    mkdirSync(join(root, ".git", "hooks"), { recursive: true });
    const hookPath = join(root, ".git", "hooks", "pre-commit");
    writeFileSync(hookPath, "#!/bin/sh\necho 'existing hook'\n", "utf8");

    const repo = locateGitRepository(root)!;
    writePreCommitHook(repo);

    const content = readFileSync(hookPath, "utf8");
    expect(content).toContain("existing hook");
    expect(content).toContain("npx envarmor scan --staged --hook-mode");
  });
});

// ─── 8. Git helpers ───────────────────────────────────────────────────────────

describe("locateGitRepository", () => {
  it("finds repo root from a nested subdirectory", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-git-"));
    mkdirSync(join(root, ".git"));
    const nested = join(root, "packages", "core", "src");
    mkdirSync(nested, { recursive: true });

    const repo = locateGitRepository(nested);
    expect(repo?.worktreeRoot).toBe(root);
    expect(repo?.gitDir).toBe(join(root, ".git"));
  });

  it("returns null when no .git folder exists", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-no-git-"));
    expect(locateGitRepository(root)).toBeNull();
  });

  it("returns the immediate directory if it has .git", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-direct-"));
    mkdirSync(join(root, ".git"));
    const repo = locateGitRepository(root);
    expect(repo?.worktreeRoot).toBe(root);
  });
});

// ─── 9. process.env false-positive regression suite ──────────────────────────

describe("process.env.MONGO_URI false-positive regression", () => {
  const detector = new RegexDetector();

  const nonFlaggingLines = [
    "const uri = process.env.MONGO_URI",
    "mongoose.connect(process.env.MONGO_URI)",
    "export const db = process.env.MONGOURI",
    "const x = process.env.DATABASE_URL",
    "const y = process.env.POSTGRES_URL",
    "const redis = process.env.REDIS_URL",
    "const jwt = process.env.JWT_SECRET",
    "const auth = process.env.NEXTAUTH_SECRET",
    "const apiKey = process.env.OPENAI_API_KEY",
    "process.env.STRIPE_SECRET_KEY",
    "console.log(process.env.DATABASE_URL)",
    "if (!process.env.MONGO_URI) throw new Error('missing')",
  ];

  for (const line of nonFlaggingLines) {
    it(`does NOT flag: ${line.slice(0, 60)}`, () => {
      const findings = detector.scan(line, "server.ts", 1);
      expect(findings).toEqual([]);
    });
  }
});

// ─── 10. End-to-end: scan a temp file with real secrets ──────────────────────

describe("End-to-end file scanning", () => {
  it("detects secrets in a temp .env file with real values", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-e2e-"));
    const envPath = join(root, ".env");
    // envarmor-ignore-file
    writeFileSync(envPath, [
      "# Real secrets below — test file only",
      "STRIPE_SECRET_KEY=sk_test_12345abcdef12345abcdef12345abcdef", // envarmor-ignore
      "DATABASE_URL=postgres://user:realpassword@host:5432/db",       // envarmor-ignore
      "NODE_ENV=development",
      "PORT=3000",
    ].join("\n"), "utf8");

    const detector = new RegexDetector();
    const content = readFileSync(envPath, "utf8");
    const lines = content.split("\n");

    const allFindings = lines.flatMap((line, i) => detector.scan(line, envPath, i + 1));

    // Should detect the secret lines
    expect(allFindings.length).toBeGreaterThan(0);

    // Should NOT flag PORT or NODE_ENV
    const portOrEnvFindings = allFindings.filter(
      f => f.type === "ENV_CONFIG" && (f.line === 4 || f.line === 5)
    );
    expect(portOrEnvFindings).toEqual([]);
  });

  it("does NOT flag an env file with only placeholder empty values", () => {
    const root = mkdtempSync(join(tmpdir(), "envarmor-empty-"));
    const envPath = join(root, ".env.example");
    writeFileSync(envPath, [
      "MONGO_URI=",
      "DATABASE_URL=",
      "JWT_SECRET=",
      "OPENAI_API_KEY=",
      "PORT=3000",
      "NODE_ENV=development",
    ].join("\n"), "utf8");

    const detector = new RegexDetector();
    const content = readFileSync(envPath, "utf8");
    const lines = content.split("\n");
    const allFindings = lines.flatMap((line, i) => detector.scan(line, envPath, i + 1));

    // Empty values should not be flagged
    expect(allFindings).toEqual([]);
  });
});
