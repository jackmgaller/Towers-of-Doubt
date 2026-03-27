import { handleTowersWebSocket } from "./game.ts";

export function handleRequest(req: Request, url: URL): Response | null {
  if (url.pathname === "/towers-ws" && req.headers.get("upgrade") === "websocket") {
    return handleTowersWebSocket(req);
  }
  return null;
}
