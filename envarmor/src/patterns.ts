export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type PatternDefinition = {
  type: string;
  regex: RegExp;
  severity: Severity;
};

export interface RiskEstimate {
  low: number;
  high: number;
  basis: string;
}

export function getRiskEstimate(type: string): RiskEstimate {
  const t = type.toUpperCase();

  // Public / zero-risk config values
  if (t === "ENV_CONFIG" || t.includes("LOW") || t === "PORT" || t === "NODE_ENV") {
    return { low: 0, high: 0, basis: "Public configuration, no sensitive data" };
  }
  // AWS / Cloud — compute & storage abuse per leaked key (avg cloud abuse incident)
  if (t.includes("AWS") || t.includes("CLOUD")) {
    return { low: 5, high: 80, basis: "Unauthorized compute/storage abuse per key" };
  }
  // Stripe secret — unauthorized charge per exposed key (Stripe $500 dispute liability cap)
  if (t.includes("STRIPE_SECRET") || t.includes("PAYMENT")) {
    return { low: 10, high: 95, basis: "Unauthorized charge or chargeback per key" };
  }
  // Publishable/client-side Stripe key — minimal risk
  if (t.includes("STRIPE_PUBLISHABLE") || t.includes("PUBLISHABLE")) {
    return { low: 0, high: 15, basis: "Client-side key, limited blast radius" };
  }
  // AI/LLM keys — token quota drain
  if (t.includes("OPENAI") || t.includes("AI_API") || t.includes("ANTHROPIC") || t.includes("GEMINI") || t.includes("MISTRAL") || t.includes("DEEPSEEK")) {
    return { low: 5, high: 75, basis: "Token quota drain before rate-limit kicks in" };
  }
  // GitHub token — public repo / CI abuse (scoped token)
  if (t.includes("GITHUB_TOKEN") || t === "GITHUB_TOKEN") {
    return { low: 0, high: 25, basis: "CI minutes abuse or scoped repo exposure" };
  }
  // GitHub PAT — broader account access
  if (t.includes("GITHUB_PAT") || t === "GITHUB_PAT") {
    return { low: 5, high: 60, basis: "Broader account access, private repo leak" };
  }
  // Database credentials — direct data access risk (no fine included, just ops cost)
  if (t.includes("DATABASE") || t.includes("POSTGRES") || t.includes("MYSQL") || t.includes("MONGO") || t.includes("REDIS")) {
    return { low: 10, high: 90, basis: "Unauthorized data access, ops cleanup cost" };
  }
  // Auth/session secrets — impersonation or session hijack
  if (t.includes("JWT") || t.includes("AUTH") || t.includes("SUPABASE") || t.includes("CLERK") || t.includes("APP_SECRET")) {
    return { low: 5, high: 70, basis: "Auth bypass or session forgery risk" };
  }
  // Email/SMTP — spam relay abuse
  if (t.includes("SENDGRID") || t.includes("EMAIL") || t.includes("SMTP") || t.includes("MAIL")) {
    return { low: 2, high: 40, basis: "Email quota abuse, domain reputation damage" };
  }
  // Twilio / SMS — per-message billing fraud
  if (t.includes("TWILIO") || t.includes("NOTIFICATION")) {
    return { low: 3, high: 50, basis: "SMS/call billing fraud per leaked SID" };
  }
  // Firebase — DB + auth combined
  if (t.includes("FIREBASE")) {
    return { low: 5, high: 65, basis: "Realtime DB or auth namespace access" };
  }
  // Google OAuth — impersonation scope limited to OAuth grants
  if (t.includes("GOOGLE") || t.includes("OAUTH")) {
    return { low: 3, high: 45, basis: "OAuth impersonation within granted scopes" };
  }
  // Cryptographic / security secrets
  if (t.includes("SECURITY")) {
    return { low: 5, high: 85, basis: "Signing/encryption bypass risk" };
  }
  // CMS / analytics / monitoring
  if (t.includes("SERVICE") || t.includes("CMS") || t.includes("MONITORING")) {
    return { low: 0, high: 20, basis: "CMS content exposure or analytics data leak" };
  }

  return { low: 0, high: 30, basis: "Unclassified configuration parameter" };
}

export const STATIC_PATTERNS: PatternDefinition[] = [
  {
    type: "AWS_ACCESS_KEY",
    regex: /AKIA[0-9A-Z]{16}/g,
    severity: "HIGH"
  },
  {
    type: "STRIPE_SECRET",
    regex: /sk_(live|test)_[a-zA-Z0-9]{24,}/g,
    severity: "CRITICAL"
  },
  {
    type: "STRIPE_PUBLISHABLE",
    regex: /pk_(live|test)_[a-zA-Z0-9]{24,}/g,
    severity: "MEDIUM"
  },
  {
    type: "GITHUB_TOKEN",
    regex: /ghp_[a-zA-Z0-9]{36}/g,
    severity: "CRITICAL"
  },
  {
    type: "DATABASE_URL",
    regex: /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@/g,
    severity: "HIGH"
  },
  {
    type: "SENDGRID_KEY",
    regex: /SG\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]{43}/g,
    severity: "HIGH"
  },
  {
    type: "TWILIO_TOKEN",
    regex: /SK[a-fA-F0-9]{32}/g,
    severity: "HIGH"
  },
  {
    type: "OPENAI_KEY",
    regex: /sk-[a-zA-Z0-9]{48}/g,
    severity: "HIGH"
  },
  {
    type: "AWS_SECRET_KEY",
    regex: /(?<![A-Za-z0-9])(?:aws_secret|AWS_SECRET_ACCESS_KEY)[\s:=]+["'`]?[A-Za-z0-9/+=]{40}["'`]?(?![A-Za-z0-9])/g,
    severity: "CRITICAL"
  },
  {
    type: "ANTHROPIC_KEY",
    regex: /sk-ant-[a-zA-Z0-9_-]{95}/g,
    severity: "HIGH"
  },
  {
    type: "SUPABASE_KEY",
    regex: /eyJ[a-zA-Z0-9_-]{100,}/g,
    severity: "HIGH"
  }
];

// =========================
// ENV KEY PATTERNS (Cost Estimation)
// =========================

export const ENV_KEY_PATTERNS: PatternDefinition[] = [
  // DATABASES ($10 - $90)
  {
    type: "DATABASE_CREDENTIALS",
    regex: /\b(?:DATABASE|POSTGRES|MYSQL|MONGO|REDIS|TURSO|UPSTASH)_(?:URL|PASSWORD|TOKEN|URI|HOST|PRISMA_URL)\b/gi,
    severity: "HIGH"
  },
  // AUTHENTICATION ($5 - $70)
  {
    type: "AUTH_SECRET",
    regex: /\b(?:NEXTAUTH|AUTH|JWT|ACCESS|REFRESH|SESSION|COOKIE|CLERK|SUPABASE|FIREBASE)_(?:SECRET|KEY|TOKEN|URL|ANON_KEY|ROLE_KEY|API_KEY)\b/gi,
    severity: "CRITICAL"
  },
  // OAUTH CLIENTS ($3 - $45)
  {
    type: "OAUTH_CREDENTIALS",
    regex: /\b(?:GOOGLE|GITHUB|FACEBOOK|DISCORD|TWITTER|LINKEDIN|APPLE|MICROSOFT|AZURE)_(?:CLIENT_ID|CLIENT_SECRET)\b/gi,
    severity: "HIGH"
  },
  // PAYMENT GATEWAYS ($10 - $95)
  {
    type: "PAYMENT_SECRET",
    regex: /\b(?:STRIPE|PAYPAL|RAZORPAY|PADDLE|LEMONSQUEEZY|BRAINTREE|COINBASE|XPAY|POSTEX|JAZZCASH|EASYPAISA)_(?:SECRET|KEY|PRIVATE|API_KEY|TOKEN)\b/gi,
    severity: "CRITICAL"
  },
  // CLOUD / STORAGE ($5 - $80)
  {
    type: "CLOUD_CREDENTIALS",
    regex: /\b(?:AWS|CLOUDFLARE|CLOUDINARY|VERCEL|NETLIFY|DIGITALOCEAN|AZURE|GCP)_(?:ACCESS|SECRET|TOKEN|ID|KEY|CONNECTION)\b/gi,
    severity: "CRITICAL"
  },
  // AI / LLM ($5 - $75)
  {
    type: "AI_API_KEY",
    regex: /\b(?:OPENAI|ANTHROPIC|GEMINI|MISTRAL|GROQ|TOGETHER|DEEPSEEK|HUGGINGFACE|COHERE|PERPLEXITY|XAI|PINECONE|WEAVIATE)_(?:API_KEY|TOKEN|ID|ORG_ID)\b/gi,
    severity: "HIGH"
  },
  // EMAIL / SMTP ($2 - $40)
  {
    type: "EMAIL_CREDENTIALS",
    regex: /\b(?:SMTP|MAIL|SENDGRID|MAILGUN|POSTMARK|RESEND|BREVO)_(?:PASSWORD|KEY|TOKEN|HOST|USER)\b/gi,
    severity: "MEDIUM"
  },
  // SECURITY / WEB3
  {
    type: "SECURITY_SECRET",
    regex: /\b(?:VAULT|SIEM|WAF|HMAC|SIGNING|PRIVATE|SSH|ALCHEMY|INFURA|MORALIS|WALLET)_(?:TOKEN|KEY|ADDR|SECRET|PRIVATE_KEY)\b/gi,
    severity: "CRITICAL"
  },
  // CMS / ANALYTICS
  {
    type: "SERVICE_CONFIG",
    regex: /\b(?:SANITY|CONTENTFUL|STRAPI|HYGRAPH|WORDPRESS|SENTRY|LOGTAIL|DATADOG|MIXPANEL|AMPLITUDE|POSTHOG|GA|HOTJAR)_(?:ID|KEY|TOKEN|DSN|PROJECT_ID)\b/gi,
    severity: "MEDIUM"
  },
  // REALTIME / NOTIFICATIONS
  {
    type: "NOTIFICATION_SECRET",
    regex: /\b(?:PUSHER|ABLY|TWILIO|VONAGE|SLACK|TELEGRAM|DISCORD)_(?:SECRET|KEY|TOKEN|SID|SIGNING)\b/gi,
    severity: "HIGH"
  },
  // CUSTOM / APP SECRETS
  {
    type: "APP_SECRET",
    regex: /\b(?:APP|BASE|API|CLIENT|SERVER|SECRET|JWT|SESSION|COOKIE|ENCRYPTION|AES|HASH|CRON|WEBHOOK|ENVARMOR)_(?:SECRET|KEY|TOKEN)\b/gi,
    severity: "HIGH"
  },
  // GENERAL CONFIG (LOW RISK)
  {
    type: "ENV_CONFIG",
    regex: /\b(?:NODE_ENV|PORT|HOST|APP_NAME|APP_URL|BASE_URL|API_URL|PUBLIC_URL|FRONTEND_URL|BACKEND_URL|NEXT_PUBLIC_APP_URL|NEXT_PUBLIC_API_URL|CLIENT_URL|SERVER_URL|DEBUG|LOG_LEVEL|MAX_FILE_SIZE|UPLOAD_DIR)\b/gi,
    severity: "LOW"
  }
];

export const CONTEXTUAL_PATTERNS = {
  awsSecret: {
    type: "AWS_SECRET_KEY",
    contextRegex: /aws_secret|awsSecret|AWS_SECRET_ACCESS_KEY/i,
    valueRegex: /["'`]([A-Za-z0-9/+=]{40})["'`]/,
    severity: "CRITICAL" as const
  },
  jwtSecret: {
    type: "JWT_SECRET",
    contextRegex: /JWT_SECRET\s*=|jwtSecret\s*=|jwt_secret\s*=/i,
    valueRegex: /["'`]([A-Za-z0-9+/_=-]{24,})["'`]/,
    severity: "HIGH" as const
  }
};
