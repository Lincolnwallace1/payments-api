import winston from 'winston';
import Config from '@config/index';

// campos que nunca devem aparecer nos logs
const SENSITIVE_KEYS = ['password', 'authorization', 'token', 'secret', 'pix_code'];

const redact = winston.format((info) => {
  const walk = (obj: Record<string, unknown>, depth = 0): void => {
    if (depth > 5) return;
    for (const key of Object.keys(obj)) {
      const value = obj[key];
      if (SENSITIVE_KEYS.some((s) => key.toLowerCase().includes(s))) obj[key] = '[REDACTED]';
      else if (value && typeof value === 'object') walk(value as Record<string, unknown>, depth + 1);
    }
  };
  walk(info as Record<string, unknown>);
  return info;
});

const Logger = winston.createLogger({
  level: Config.logs.level,
  silent: !Config.logs.enabled,
  defaultMeta: { service: 'payments-api', env: Config.env },
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    redact(),
    winston.format.json(),
  ),
  transports: [new winston.transports.Console()],
});

export default Logger;
