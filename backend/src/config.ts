import 'dotenv/config';

/**
 * Central security configuration.
 * The server refuses to start without a strong JWT secret so tokens can never
 * be signed with a guessable fallback value.
 */
const rawJwtSecret = process.env.JWT_SECRET;

if (!rawJwtSecret || rawJwtSecret.length < 32) {
  console.error(
    '❌ JWT_SECRET is missing or too short (min 32 chars). ' +
    "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
  );
  process.exit(1);
}

export const jwtSecret: string = rawJwtSecret;
export const jwtExpiresIn: string = process.env.JWT_EXPIRES_IN || '7d';
export const jwtAlgorithm = 'HS256' as const;
