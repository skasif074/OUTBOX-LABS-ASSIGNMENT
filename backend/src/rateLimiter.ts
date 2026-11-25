import { redis } from "./redis";
import { config } from "./config";

const HOUR_MS = 3_600_000;

const CONSUME_SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
if n > tonumber(ARGV[1]) then
  redis.call('DECR', KEYS[1])
  return 0
end
return 1
`;

function windowStart(now = Date.now()) {
  return Math.floor(now / HOUR_MS) * HOUR_MS;
}

function keyFor(senderId: string, start: number) {
  return `ratelimit:${senderId}:${start}`;
}

export function limitKey(senderId: string) {
  return `limit:${senderId}`;
}

export async function tryConsume(senderId: string) {
  const start = windowStart();
  const key = keyFor(senderId, start);
  const stored = Number(await redis.get(limitKey(senderId)));
  const limit = stored > 0 ? stored : config.worker.maxEmailsPerHourPerSender;
  const ok = await redis.eval(CONSUME_SCRIPT, 1, key, limit, 2 * 3600);
  return {
    allowed: ok === 1,
    key,
    retryAt: start + HOUR_MS,
  };
}

export async function release(key: string) {
  await redis.decr(key);
}