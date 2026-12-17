import { readSessionToken, setSessionCookie } from "@/server/http/session-cookie";
import { clientIp, json, readJson, route } from "@/server/http/route";
import { authService } from "@/server/services/auth.service";
import { loginSchema } from "@/server/validation/auth.schema";

export const POST = route(async (req) => {
  const input = loginSchema.parse(await readJson(req));
  const { token, expiresAt, actor } = await authService.login(input, {
    ip: clientIp(req),
    previousToken: await readSessionToken(),
  });
  await setSessionCookie(token, expiresAt);
  return json({ user: actor });
});
