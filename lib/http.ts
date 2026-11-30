import "server-only";
import { NextResponse } from "next/server";
import { currentUser, type User } from "./auth";

/** An error that becomes an HTTP response with this status and message. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const forbidden = (msg = "You don't have permission to do that.") => new HttpError(403, msg);
export const notFound = (msg = "Not found.") => new HttpError(404, msg);
export const badRequest = (msg: string) => new HttpError(400, msg);

/**
 * Wraps a Route Handler: requires a signed-in user and turns thrown
 * HttpErrors into JSON responses ({ error }).
 */
export function api<Ctx>(handler: (req: Request, user: User, ctx: Ctx) => Promise<Response | object>) {
  return async (req: Request, ctx: Ctx) => {
    try {
      const user = await currentUser();
      if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
      const out = await handler(req, user, ctx);
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "Something went wrong on the server." }, { status: 500 });
    }
  };
}

/** Reads a JSON body, or throws 400. */
export async function jsonBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw badRequest("Expected a JSON body.");
  }
}

export function str(v: unknown, field: string, { required = true, max = 2000 } = {}): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (required && !s) throw badRequest(`${field} is required.`);
  if (s.length > max) throw badRequest(`${field} is too long (max ${max} characters).`);
  return s;
}

export function id(v: unknown, field = "id"): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${field}.`);
  return n;
}
