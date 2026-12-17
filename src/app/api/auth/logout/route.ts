import { clearSessionCookie, readSessionToken } from "@/server/http/session-cookie";
import { json, route } from "@/server/http/route";
import { authService } from "@/server/services/auth.service";

export const POST = route(async () => {
  await authService.logout(await readSessionToken());
  await clearSessionCookie();
  return json({ ok: true });
});
